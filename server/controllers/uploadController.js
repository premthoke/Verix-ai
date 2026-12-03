import { detectDeepfake }       from "../services/aiService.js";
import { generateHash }          from "../services/hashService.js";
import { submitToBlockchain }    from "../services/blockchainService.js";
import {
  saveHistory,
  updateBlockchainStatus
}                                from "../services/historyService.js";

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

export const uploadFile = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    console.log("FILE RECEIVED:", file.originalname);

    // Keep original uploaded bytes strictly immutable for SHA-256 and blockchain.
    const originalBuffer = file.buffer;

    // userId comes exclusively from the verified JWT via authMiddleware.
    // NEVER read from req.body, req.query, or any client-supplied source.
    const userId = req.user.id;

    // ── Step 1: AI detection ─────────────────────────────────────────────────
    // aiService prepares a separate derived aiBuffer only when originalBuffer
    // exceeds Sightengine limits; originalBuffer itself is never altered.
    const aiResult = await detectDeepfake(originalBuffer, file.mimetype);

    // ── Step 2: SHA-256 hash — always computed from originalBuffer ───────────
    const hash = generateHash(originalBuffer);

    // ── Step 3: PostgreSQL INSERT — status = 'pending' ───────────────────────
    // Record is created in DB BEFORE the blockchain write.
    // This guarantees the verificationId exists even if blockchain fails.
    const verificationId = await saveHistory({
      userId,
      hash,
      result:     aiResult.result,
      confidence: aiResult.confidence,
      time:       new Date().toISOString()
    });

    // ── Step 4: Blockchain write with status tracking ─────────────────────────
    let txHash          = null;
    let blockchainStatus = "failed"; // default — overwritten on success

    try {
      const tx = await submitToBlockchain(hash, aiResult.result);
      txHash = tx.hash;

      await updateBlockchainStatus(verificationId, txHash, "pending");
      await tx.wait();

      blockchainStatus = "confirmed";
      await updateBlockchainStatus(verificationId, txHash, "confirmed");
    } catch (blockchainErr) {
      console.error("❌ BLOCKCHAIN ERROR:", blockchainErr.message);

      await updateBlockchainStatus(verificationId, txHash, "failed").catch((dbErr) => {
        console.error("❌ Failed to update blockchain status:", dbErr.message);
      });
    }

    // ── Step 5: Response ──────────────────────────────────────────────────────
    res.json({
      verificationId,
      ai:               aiResult,
      hash,
      txHash,
      blockchainStatus
    });

  } catch (error) {
    console.error("UPLOAD ERROR:", error?.code || "UNKNOWN", error?.message);

    const mapped = mapUploadErrorToHttp(error);
    return res.status(mapped.status).json({ error: mapped.message });
  }
};
