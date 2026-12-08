/**
 * Pure helpers for the Upload & Analysis workspace.
 * Constraints match server/middleware/multerConfig.js and server/controllers/uploadController.js.
 */

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_FILE_SIZE_LABEL = "20 MB";

export const SUPPORTED_IMAGE_FORMATS = [
  "JPEG",
  "PNG",
  "WebP",
  "GIF",
  "AVIF",
  "BMP",
  "TIFF",
];

export const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/tiff",
]);

export const DROPZONE_ACCEPT = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/gif": [".gif"],
  "image/avif": [".avif"],
  "image/bmp": [".bmp"],
  "image/tiff": [".tif", ".tiff"],
};

const DEFAULT_EXPLORER_TX_BASE = "https://sepolia.etherscan.io/tx/";

/**
 * Format a byte count into a human-readable file size string.
 */
export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Validate a selected file client-side against the 20 MB limit and supported image MIME types.
 */
export function validateSelectedFile(file) {
  if (!file) {
    return { valid: false, error: "Please select an image file first." };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File is too large (${formatFileSize(file.size)}). Maximum allowed file size is ${MAX_FILE_SIZE_LABEL}.`,
    };
  }

  if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      valid: false,
      error: `Unsupported file format (${file.type}). Accepted formats: ${SUPPORTED_IMAGE_FORMATS.join(", ")}.`,
    };
  }

  return { valid: true, error: null };
}

/**
 * Build an explorer transaction URL only when a real 0x transaction hash is available.
 */
export function getTxExplorerUrl(txHash, explorerBase = DEFAULT_EXPLORER_TX_BASE) {
  if (typeof txHash !== "string") return null;
  const trimmed = txHash.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return null;
  const normalizedBase = explorerBase.endsWith("/") ? explorerBase : `${explorerBase}/`;
  return `${normalizedBase}${trimmed}`;
}

export const DEFAULT_PERSISTENCE_WARNING =
  "Verification completed, but the record could not be fully synchronized with your database history.";

const UNSAFE_PERSISTENCE_TEXT_PATTERN =
  /\b(select|insert|update|delete|where|from|join|relation|syntax error|constraint|pg_|postgres(?:ql)?|econnrefused|etimedout|enotfound|password|secret|token|jwt|private_key|database_url|rpc_url)\b|postgresql:\/\/|postgres:\/\/|https?:\/\/|at\s+\S+\s+\(|:\d+:\d+|\r|\n/i;

/**
 * Return a safe user-facing persistence warning ONLY when `result.dbSynced === false`.
 * Returns null when `dbSynced` is true or omitted, and suppresses SQL/stack/credential
 * leaks behind a safe fallback message.
 */
export function getSafePersistenceWarning(result) {
  if (!result || result.dbSynced !== false) {
    return null;
  }

  const raw =
    typeof result.persistenceWarning === "string"
      ? result.persistenceWarning.trim()
      : "";

  if (!raw || raw.length > 200 || UNSAFE_PERSISTENCE_TEXT_PATTERN.test(raw)) {
    return DEFAULT_PERSISTENCE_WARNING;
  }

  return raw;
}

/**
 * Normalize POST /api/verify responses (supports both current controller
 * `{ verified, result, message }` and legacy `{ status, result }`).
 */
export function interpretVerifyResponse(verifyResult) {
  if (!verifyResult || typeof verifyResult !== "object") return null;

  if (typeof verifyResult.verified === "boolean") {
    return {
      found: verifyResult.verified,
      statusLabel: verifyResult.verified ? "Verified" : "Not Found",
      resultText: verifyResult.result ? String(verifyResult.result) : null,
      message: verifyResult.message || null,
    };
  }

  if (typeof verifyResult.status === "string") {
    const found = verifyResult.status.toLowerCase() === "verified";
    return {
      found,
      statusLabel: verifyResult.status,
      resultText: verifyResult.result ? String(verifyResult.result) : null,
      message: null,
    };
  }

  return null;
}

/**
 * Build deterministic report lines for the client-side PDF certificate.
 */
export function buildPdfReportMetadata(result, verifyResult, confidencePct) {
  const blockchainStatus =
    verifyResult?.status === "Verified" ||
    verifyResult?.verified === true ||
    result?.blockchainStatus === "confirmed"
      ? "Verified"
      : "Not Found";

  return {
    resultText: `Result: ${result?.ai?.result || "Unknown"}`,
    scoreText: `AI-Generated Score: ${confidencePct !== null ? `${confidencePct}%` : "Unavailable"}`,
    blockchainText: `Blockchain: ${blockchainStatus}`,
    hashText: `Hash: ${result?.hash || "Unavailable"}`,
  };
}

/**
 * Execute an authenticated media analysis upload while clearing any stale
 * analysis result, verification result, and verification error before the request starts.
 */
export async function executeAnalyzeUpload({
  file,
  token,
  uploadFn,
  setLoading,
  setResult,
  setUploadError,
  setVerifyResult,
  setVerifyError,
  onUnauthorized,
}) {
  const validation = validateSelectedFile(file);
  if (!validation.valid) {
    setUploadError(validation.error);
    return;
  }

  setUploadError(null);
  setResult?.(null);
  setVerifyResult?.(null);
  setVerifyError?.(null);

  try {
    setLoading(true);

    const formData = new FormData();
    formData.append("file", file);

    const res = await uploadFn(formData, token);
    const data = res.data;

    if (data?.ai) {
      setResult(data);
    } else {
      setUploadError(data?.error || "Upload failed");
    }
  } catch (err) {
    console.error("UPLOAD ERROR:", err.message);
    const status = err.response?.status;
    const serverMsg =
      typeof err.response?.data?.error === "string"
        ? err.response.data.error
        : null;

    if (status === 401) {
      onUnauthorized?.();
    } else if (status === 413) {
      setUploadError(
        serverMsg || "File exceeds the maximum allowed upload or AI processing size."
      );
    } else if (status === 400 || status === 422) {
      setUploadError(
        serverMsg || "Invalid or unsupported image file. Please choose a valid image."
      );
    } else if (status === 503) {
      setUploadError(
        serverMsg || "AI service temporarily unavailable. Please try again."
      );
    } else {
      setUploadError("Upload failed. Please try again.");
    }
  } finally {
    setLoading(false);
  }
}

/**
 * Execute a public on-chain hash verification lookup while clearing any stale
 * verification result and verification error before the request starts.
 */
export async function executeVerifyLookup({
  file,
  verifyFn,
  setVerifying,
  setUploadError,
  setVerifyResult,
  setVerifyError,
}) {
  const validation = validateSelectedFile(file);
  if (!validation.valid) {
    setUploadError(validation.error);
    return;
  }

  setUploadError(null);
  setVerifyResult?.(null);
  setVerifyError?.(null);

  const formData = new FormData();
  formData.append("file", file);

  try {
    setVerifying?.(true);
    const res = await verifyFn(formData);
    const payload = res?.data;
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      setVerifyResult?.(payload);
    } else {
      const msg = "Invalid verification response received.";
      setVerifyError?.(msg);
      setUploadError(msg);
    }
  } catch (err) {
    console.error("VERIFY ERROR:", err.message);
    const msg =
      typeof err.response?.data?.error === "string"
        ? err.response.data.error
        : "Blockchain verification lookup failed. Please try again.";
    setVerifyError?.(msg);
    setUploadError(msg);
  } finally {
    setVerifying?.(false);
  }
}
