import { createHash, randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { detectDeepfake } from "../services/aiService.js";
import { generateHash } from "../services/hashService.js";
import {
  submitToBlockchain,
  waitForTransactionConfirmation,
} from "../services/blockchainService.js";
import {
  finalizeLateConfirmation,
  finalizeLateRevert,
  getOwnedReport,
  persistLateTxHash,
  saveHistory,
  updateBlockchainStatus,
} from "../services/historyService.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_TOKEN_EXPIRES_IN = "30m";

const CLIENT_ERROR_MESSAGES = {
  UNSUPPORTED_MIME_TYPE: null, // uses safe validation message on err.message
  INVALID_MEDIA: null,         // uses safe validation message on err.message
  PROVIDER_FILE_TOO_LARGE:
    "Image exceeds the AI provider's size or resolution limit (12 MB / 64 MP).",
  MISSING_CREDENTIALS: "AI service temporarily unavailable.",
  TIMEOUT:             "AI service timed out. Please try again.",
  PROVIDER_RATE_LIMIT: "AI service rate limit reached. Please try again later.",
};

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  return typeof secret === "string" && secret.trim() ? secret.trim() : null;
}

function defaultSignGuestToken(payload) {
  const secret = getJwtSecret();
  if (!secret) {
    const err = new Error("JWT_SECRET is not configured.");
    err.code = "SERVER_MISCONFIGURED";
    throw err;
  }
  return jwt.sign(
    {
      jti: randomUUID(),
      type: "guest_analysis",
      hash: payload.hash,
      result: payload.result,
      confidence: payload.confidence,
    },
    secret,
    { algorithm: "HS256", expiresIn: GUEST_TOKEN_EXPIRES_IN }
  );
}

function defaultVerifyGuestToken(token) {
  const secret = getJwtSecret();
  if (!secret) {
    const err = new Error("JWT_SECRET is not configured.");
    err.code = "SERVER_MISCONFIGURED";
    throw err;
  }
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (
    !decoded ||
    decoded.type !== "guest_analysis" ||
    typeof decoded.hash !== "string" ||
    !/^[0-9a-f]{64}$/i.test(decoded.hash) ||
    (decoded.result !== "Real" && decoded.result !== "Fake") ||
    typeof decoded.confidence !== "number" ||
    !Number.isFinite(decoded.confidence) ||
    decoded.confidence < 0 ||
    decoded.confidence > 1
  ) {
    const err = new Error("Invalid guest analysis attestation payload.");
    err.code = "INVALID_GUEST_TOKEN";
    throw err;
  }
  return {
    jti: typeof decoded.jti === "string" && decoded.jti.trim() ? decoded.jti.trim() : null,
    expMs: typeof decoded.exp === "number" ? decoded.exp * 1000 : null,
    hash: decoded.hash,
    result: decoded.result,
    confidence: decoded.confidence,
  };
}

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
    case "SERVER_MISCONFIGURED":
      return {
        status: 500,
        message: "Server configuration error",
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

/**
 * Shared blockchain submission + DB reconciliation helper used by both
 * authenticated uploads (`POST /api/upload`) and guest-to-account promotion
 * (`POST /api/reports/save`).
 */
async function anchorVerificationRecord({
  verificationId,
  hash,
  aiResult,
  submitToBlockchainFn,
  waitForConfirmationFn,
  updateBlockchainStatusFn,
  persistLateTxHashFn,
  finalizeLateConfirmationFn,
  finalizeLateRevertFn,
}) {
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

  const payload = {
    verificationId,
    ai: aiResult,
    hash,
    txHash,
    blockchainStatus,
    dbSynced,
  };
  if (persistenceWarning) {
    payload.persistenceWarning = persistenceWarning;
  }
  return payload;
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

      const originalBuffer = file.buffer;
      const userId = req.user?.id;

      const aiResult = await detectDeepfakeFn(originalBuffer, file.mimetype);
      const hash = generateHashFn(originalBuffer);

      const verificationId = await saveHistoryFn({
        userId,
        hash,
        result: aiResult.result,
        confidence: aiResult.confidence,
        time: new Date().toISOString(),
      });

      const responsePayload = await anchorVerificationRecord({
        verificationId,
        hash,
        aiResult,
        submitToBlockchainFn,
        waitForConfirmationFn,
        updateBlockchainStatusFn,
        persistLateTxHashFn,
        finalizeLateConfirmationFn,
        finalizeLateRevertFn,
      });

      return res.json(responsePayload);
    } catch (error) {
      console.error("UPLOAD ERROR:", error?.code || "UNKNOWN", error?.message);

      const mapped = mapUploadErrorToHttp(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  };
}

/**
 * Guest AI analysis handler (`POST /api/analyze/guest`).
 * Runs AI detection and SHA-256 hashing without saving to PostgreSQL or writing to blockchain.
 * Returns a short-lived server-signed `guestToken` so an authenticated user can promote
 * this exact analysis later via `POST /api/reports/save`.
 */
export function createGuestAnalyzeHandler(deps = {}) {
  const detectDeepfakeFn = deps.detectDeepfake || detectDeepfake;
  const generateHashFn = deps.generateHash || generateHash;
  const signGuestTokenFn = deps.signGuestToken || defaultSignGuestToken;

  return async (req, res) => {
    try {
      const file = req.file;

      if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const originalBuffer = file.buffer;
      const aiResult = await detectDeepfakeFn(originalBuffer, file.mimetype);
      const hash = generateHashFn(originalBuffer);

      const guestToken = signGuestTokenFn({
        hash,
        result: aiResult.result,
        confidence: aiResult.confidence,
      });

      return res.json({
        guest: true,
        temporary: true,
        verificationId: null,
        ai: aiResult,
        hash,
        txHash: null,
        blockchainStatus: "not_recorded",
        guestToken,
      });
    } catch (error) {
      console.error("GUEST ANALYZE ERROR:", error?.code || "UNKNOWN", error?.message);

      const mapped = mapUploadErrorToHttp(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  };
}

/**
 * Authenticated handler (`POST /api/reports/save`) that promotes a server-signed
 * temporary guest analysis (`guestToken`) into the authenticated user's history
 * and anchors it on-chain under strictly `req.user.id`.
 */
export function createSaveReportHandler(deps = {}) {
  const verifyGuestTokenFn = deps.verifyGuestToken || defaultVerifyGuestToken;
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
  const consumedTokens = deps.consumedTokens || new Map();

  const pruneExpiredTokens = (now) => {
    for (const [key, entry] of consumedTokens.entries()) {
      if (entry.expiresAt <= now) {
        consumedTokens.delete(key);
      }
    }
  };

  return async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const rawToken = req.body?.guestToken;
    if (typeof rawToken !== "string" || !rawToken.trim()) {
      return res.status(400).json({ error: "Valid guest analysis token is required" });
    }

    const trimmedToken = rawToken.trim();
    let attested;
    try {
      attested = verifyGuestTokenFn(trimmedToken);
    } catch (tokenErr) {
      if (tokenErr?.code === "SERVER_MISCONFIGURED") {
        return res.status(500).json({ error: "Server configuration error" });
      }
      return res.status(403).json({
        error: "Guest analysis session expired or invalid. Please re-analyze the image.",
      });
    }

    const now = Date.now();
    if (consumedTokens.size > 500) {
      pruneExpiredTokens(now);
    }

    const replayKey =
      attested.jti || createHash("sha256").update(trimmedToken).digest("hex");
    const expiresAt =
      Number.isFinite(attested.expMs) && attested.expMs > now
        ? attested.expMs
        : now + 30 * 60 * 1000;

    const existing = consumedTokens.get(replayKey);
    if (existing && existing.expiresAt > now) {
      if (existing.userId !== userId) {
        return res.status(403).json({
          error: "Guest analysis token cannot be used by another account.",
        });
      }
      if (existing.status === "in_flight") {
        return res.status(409).json({
          error: "This analysis is already being saved. Please wait.",
        });
      }
      return res.status(409).json({
        error: "This guest analysis has already been saved to your account.",
      });
    }

    consumedTokens.set(replayKey, { status: "in_flight", userId, expiresAt });

    let verificationId;
    try {
      verificationId = await saveHistoryFn({
        userId,
        hash: attested.hash,
        result: attested.result,
        confidence: attested.confidence,
        time: new Date().toISOString(),
      });
      // Once persisted in PostgreSQL, mark token permanently consumed so retries
      // never create duplicate DB records or duplicate Sepolia transactions.
      consumedTokens.set(replayKey, {
        status: "saved",
        userId,
        expiresAt,
        verificationId,
      });

      const responsePayload = await anchorVerificationRecord({
        verificationId,
        hash: attested.hash,
        aiResult: {
          result: attested.result,
          confidence: attested.confidence,
        },
        submitToBlockchainFn,
        waitForConfirmationFn,
        updateBlockchainStatusFn,
        persistLateTxHashFn,
        finalizeLateConfirmationFn,
        finalizeLateRevertFn,
      });

      return res.status(201).json(responsePayload);
    } catch (error) {
      if (!verificationId) {
        consumedTokens.delete(replayKey);
      }
      console.error("SAVE REPORT ERROR:", error?.code || "UNKNOWN", error?.message);
      return res.status(500).json({ error: "Failed to save verification report" });
    }
  };
}

/**
 * Private user-scoped report endpoint (`GET /api/reports/:verificationId`).
 * Enforces both JWT authentication and ownership (user_id === req.user.id).
 */
export function createGetReportHandler(deps = {}) {
  const getOwnedReportFn = deps.getOwnedReport || getOwnedReport;

  return async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { verificationId } = req.params;
    if (!verificationId || !UUID_REGEX.test(verificationId)) {
      return res.status(400).json({ error: "Invalid verification ID format" });
    }

    try {
      const report = await getOwnedReportFn(verificationId, userId);
      if (!report) {
        return res.status(404).json({ error: "Report not found" });
      }

      return res.json({
        ...report,
        owned: true,
      });
    } catch (error) {
      console.error("GET REPORT ERROR:", error?.message);
      return res.status(500).json({ error: "Failed to load verification report" });
    }
  };
}

export const uploadFile = createUploadHandler();
export const guestAnalyzeFile = createGuestAnalyzeHandler();
export const saveGuestReport = createSaveReportHandler();
export const getOwnedReportById = createGetReportHandler();
