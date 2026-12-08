import { detectDeepfake } from "../services/aiService.js";
import { generateHash } from "../services/hashService.js";
import {
  submitToBlockchain,
  waitForTransactionConfirmation,
} from "../services/blockchainService.js";
import {
  finalizeLateConfirmation,
  finalizeLateRevert,
  persistLateTxHash,
  saveHistory,
  updateBlockchainStatus,
} from "../services/historyService.js";

const CLIENT_ERROR_MESSAGES = {
  UNSUPPORTED_MIME_TYPE: null, // uses safe validation message on err.message
  INVALID_MEDIA: null,         // uses safe validation message on err.message
  PROVIDER_FILE_TOO_LARGE:
    "Image exceeds the AI provider's size or resolution limit (12 MB / 64 MP).",
  MISSING_CREDENTIALS: "AI service temporarily unavailable.",
  TIMEOUT:             "AI service timed out. Please try again.",
  PROVIDER_RATE_LIMIT: "AI service rate limit reached. Please try again later.",
};

/**
 * Map a service error code (and optional status hint) into a safe HTTP response.
 * Never exposes internal error details or upstream credentials to the client.
 */
export function mapUploadErrorToHttp(error) {
  switch (error?.code) {
    case "UNSUPPORTED_MIME_TYPE":
      return { status: 400, message: error.message };
    case "INVALID_MEDIA":
      return {
        status: 422,
        message: error.message || "Invalid or corrupted image file.",
      };
    case "PROVIDER_FILE_TOO_LARGE":
      return {
        status: 413,
        message: CLIENT_ERROR_MESSAGES.PROVIDER_FILE_TOO_LARGE,
      };
    case "MISSING_CREDENTIALS":
    case "TIMEOUT":
    case "PROVIDER_RATE_LIMIT":
      return {
        status: 503,
        message: CLIENT_ERROR_MESSAGES[error.code],
      };
    case "PROVIDER_ERROR":
      return {
        status: error.status === 503 ? 503 : 500,
        message:
          error.status === 503
            ? "AI service temporarily unavailable."
            : "Upload failed",
      };
    default:
      return { status: 500, message: "Upload failed" };
  }
}

export function createUploadHandler(deps = {}) {
  const detectDeepfakeFn = deps.detectDeepfake || detectDeepfake;
  const generateHashFn = deps.generateHash || generateHash;
  const saveHistoryFn = deps.saveHistory || saveHistory;
  const submitToBlockchainFn = deps.submitToBlockchain || submitToBlockchain;
  const waitForConfirmationFn =
    deps.waitForTransactionConfirmation || waitForTransactionConfirmation;
  const updateBlockchainStatusFn =
    deps.updateBlockchainStatus || updateBlockchainStatus;
  const persistLateTxHashFn = deps.persistLateTxHash || persistLateTxHash;
  const finalizeLateConfirmationFn =
    deps.finalizeLateConfirmation || finalizeLateConfirmation;
  const finalizeLateRevertFn = deps.finalizeLateRevert || finalizeLateRevert;

  return async (req, res) => {
    try {
      const file = req.file;

      if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      console.log("FILE RECEIVED:", file.originalname);

      // Keep original uploaded bytes strictly immutable for SHA-256 and blockchain.
      const originalBuffer = file.buffer;

      // userId comes exclusively from the verified JWT via authMiddleware.
      const userId = req.user?.id;

      // ── Step 1: AI detection ───────────────────────────────────────────────
      const aiResult = await detectDeepfakeFn(originalBuffer, file.mimetype);

      // ── Step 2: SHA-256 hash — always computed from originalBuffer ─────────
      const hash = generateHashFn(originalBuffer);

      // ── Step 3: PostgreSQL INSERT — status = 'pending' ─────────────────────
      // Record is created in DB BEFORE blockchain submission so verificationId
      // exists even if the chain write fails or times out.
      const verificationId = await saveHistoryFn({
        userId,
        hash,
        result:     aiResult.result,
        confidence: aiResult.confidence,
        time:       new Date().toISOString(),
      });

      // Guards ensure normal and late confirmation paths can never launch two
      // independent watchers or double-finalize the same upload record.
      let confirmationWatcherStarted = false;
      let terminalFinalized = false;

      const finalizeOutcome = async (status, targetHash) => {
        if (!targetHash || terminalFinalized) return;
        terminalFinalized = true;
        if (status === "confirmed") {
          await finalizeLateConfirmationFn(verificationId, targetHash).catch((dbErr) => {
            console.error("❌ Failed to finalize late confirmation:", dbErr.message);
          });
        } else if (status === "failed") {
          await finalizeLateRevertFn(verificationId, targetHash).catch((dbErr) => {
            console.error("❌ Failed to finalize late revert:", dbErr.message);
          });
        }
      };

      const applyLateConfirmationOutcome = async (outcome) => {
        await finalizeOutcome(outcome?.status, outcome?.txHash || null);
      };

      // ── Step 4: Blockchain write with safe status & hash preservation ──────
      let txHash = null;
      let blockchainStatus = "pending";
      let dbSynced = true;
      let persistenceWarning = null;

      try {
        const tx = await submitToBlockchainFn(hash, aiResult.result, {
          onLateBroadcast: async (lateTx, lateContext = {}) => {
            if (!lateTx || typeof lateTx.hash !== "string" || !lateTx.hash.trim()) {
              return;
            }
            if (confirmationWatcherStarted) {
              return;
            }
            confirmationWatcherStarted = true;

            let persistedRows;
            try {
              persistedRows = await persistLateTxHashFn(verificationId, lateTx.hash);
            } catch (dbErr) {
              console.error("❌ Failed to persist late txHash:", dbErr.message);
            }

            // Explicitly 0 affected rows means the record is no longer 'pending'
            // (already terminal or mismatched); do not poll or alter state.
            if (persistedRows === 0) {
              return;
            }

            try {
              const receipt = await waitForConfirmationFn(lateTx, {
                provider: lateContext?.provider,
                onLateConfirmation: applyLateConfirmationOutcome,
              });
              if (receipt && (receipt.status === undefined || Number(receipt.status) !== 0)) {
                await finalizeOutcome("confirmed", lateTx.hash);
              } else {
                await finalizeOutcome("failed", lateTx.hash);
              }
            } catch (lateWaitErr) {
              if (lateWaitErr?.uncertain) {
                return;
              }
              if (lateWaitErr?.code === "TX_CONFIRMATION_FAILED") {
                await finalizeOutcome("failed", lateTx.hash);
              }
            }
          },
        });
        txHash = tx.hash;

        try {
          await updateBlockchainStatusFn(verificationId, txHash, "pending");
        } catch (dbErr) {
          dbSynced = false;
          persistenceWarning =
            "Verification record could not be fully synchronized with the database.";
          console.error("❌ Failed to persist pending txHash:", dbErr.message);
        }

        if (!confirmationWatcherStarted) {
          confirmationWatcherStarted = true;
          await waitForConfirmationFn(tx, {
            onLateConfirmation: applyLateConfirmationOutcome,
          });
        }

        terminalFinalized = true;
        blockchainStatus = "confirmed";
        try {
          await updateBlockchainStatusFn(verificationId, txHash, "confirmed");
          dbSynced = true;
          persistenceWarning = null;
        } catch (dbErr) {
          dbSynced = false;
          persistenceWarning =
            "Transaction confirmed on-chain, but database synchronization failed.";
          console.error("❌ Failed to update confirmed blockchain status:", dbErr.message);
        }
      } catch (blockchainErr) {
        const preservedTxHash = blockchainErr?.txHash || txHash || null;
        txHash = preservedTxHash;

        if (blockchainErr?.uncertain) {
          // Only TX_SUBMISSION_UNCERTAIN / TX_CONFIRMATION_UNCERTAIN represent an
          // in-flight or unconfirmed tx that may succeed on-chain; pre-broadcast
          // rejections such as WRITE_QUEUE_BLOCKED (uncertain: false) were never
          // submitted and fall through to the failed branch below.
          blockchainStatus = "pending";
          console.warn(
            `⚠️ BLOCKCHAIN UNCERTAIN (${blockchainErr.code || "TIMEOUT"}):`,
            blockchainErr.message,
            preservedTxHash ? `tx=${preservedTxHash}` : "tx=unknown"
          );
          try {
            await updateBlockchainStatusFn(verificationId, preservedTxHash, "pending");
            dbSynced = true;
            persistenceWarning = null;
          } catch (dbErr) {
            dbSynced = false;
            persistenceWarning =
              "Verification pending, but database synchronization failed.";
            console.error("❌ Failed to preserve pending blockchain status:", dbErr.message);
          }
        } else {
          blockchainStatus = "failed";
          console.error(
            `❌ BLOCKCHAIN ERROR (${blockchainErr?.code || "UNKNOWN"}):`,
            blockchainErr?.message || "Blockchain submission failed"
          );
          try {
            await updateBlockchainStatusFn(verificationId, preservedTxHash, "failed");
            dbSynced = true;
            persistenceWarning = null;
          } catch (dbErr) {
            dbSynced = false;
            persistenceWarning =
              "Blockchain failed, and database synchronization failed.";
            console.error("❌ Failed to update failed blockchain status:", dbErr.message);
          }
        }
      }

      // ── Step 5: Response ────────────────────────────────────────────────────
      const responsePayload = {
        verificationId,
        ai: aiResult,
        hash,
        txHash,
        blockchainStatus,
        dbSynced,
      };
      if (persistenceWarning) {
        responsePayload.persistenceWarning = persistenceWarning;
      }

      return res.json(responsePayload);
    } catch (error) {
      console.error("UPLOAD ERROR:", error?.code || "UNKNOWN", error?.message);

      const mapped = mapUploadErrorToHttp(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  };
}

export const uploadFile = createUploadHandler();
