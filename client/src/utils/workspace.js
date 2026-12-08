/**
 * Pure helpers for the Upload & Analysis workspace.
 * Constraints match server/middleware/multerConfig.js and server/controllers/uploadController.js.
 */

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_FILE_SIZE_LABEL = "20 MB";
export const PENDING_GUEST_SESSION_KEY = "verix_pending_guest_session";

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

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

export function buildPdfReportMetadata(result, verifyResult, confidencePct) {
  let blockchainStatus = "Not Found";
  if (
    verifyResult?.status === "Verified" ||
    verifyResult?.verified === true ||
    result?.blockchainStatus === "confirmed"
  ) {
    blockchainStatus = "Verified";
  } else if (result?.blockchainStatus === "pending") {
    blockchainStatus = "Pending";
  } else if (result?.blockchainStatus === "not_recorded") {
    blockchainStatus = "Not recorded";
  }

  return {
    resultText: `Result: ${result?.ai?.result || "Unknown"}`,
    scoreText: `AI-Generated Score: ${confidencePct !== null ? `${confidencePct}%` : "Unavailable"}`,
    blockchainText: `Blockchain: ${blockchainStatus}`,
    hashText: `Hash: ${result?.hash || "Unavailable"}`,
  };
}

/**
 * Shared PDF certificate generator used by both Workspace and History views.
 */
export async function generateVerificationPdf({
  report,
  verifyResult = null,
  confidencePct = null,
  timestampText = "",
  origin = typeof window !== "undefined" ? window.location.origin : "",
  jsPDF,
  QRCode,
  filename = "verix-report.pdf",
}) {
  const reportLines = buildPdfReportMetadata(report, verifyResult, confidencePct);
  const doc = new jsPDF();
  doc.setFontSize(18);
  doc.text("Verix AI Verification Report", 20, 20);

  doc.setFontSize(12);
  doc.text(reportLines.resultText, 20, 40);
  doc.text(reportLines.scoreText, 20, 50);
  doc.text(reportLines.blockchainText, 20, 60);
  doc.text(reportLines.hashText, 20, 70);
  if (timestampText) {
    doc.text(timestampText, 20, 80);
  }

  if (report?.verificationId && origin) {
    const verificationUrl = `${origin}/verify/${report.verificationId}`;
    const qrImage = await QRCode.toDataURL(verificationUrl);
    doc.addImage(qrImage, "PNG", 140, 40, 50, 50);
  }

  doc.save(filename);
}

/**
 * Persist temporary guest analysis state across auth navigation using sessionStorage.
 * Never persists to permanent localStorage history.
 */
export function savePendingGuestSession(
  payload,
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null
) {
  try {
    if (!storage || !payload || !payload.result) return;
    storage.setItem(
      PENDING_GUEST_SESSION_KEY,
      JSON.stringify({
        result: payload.result,
        action: payload.action || "save_history",
      })
    );
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
}

export function readPendingGuestSession(
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null
) {
  try {
    if (!storage) return null;
    const raw = storage.getItem(PENDING_GUEST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.result?.ai) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingGuestSession(
  storage = typeof sessionStorage !== "undefined" ? sessionStorage : null
) {
  try {
    storage?.removeItem(PENDING_GUEST_SESSION_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Promote a temporary guest analysis into the newly authenticated user's account
 * and continue their intended gated action (`save_history` or `download_pdf`).
 */
export async function continueAuthenticatedAction({
  pendingAction,
  result,
  token,
  saveReportFn,
  onSavedResult,
  onDownloadPdf,
}) {
  if (!token || !result) return null;

  let activeResult = result;
  if (result.guest && result.guestToken && !result.verificationId) {
    const res = await saveReportFn(result.guestToken, token);
    const saved = res?.data;
    if (!saved || !saved.verificationId) {
      throw new Error("Could not save analysis to your account.");
    }
    activeResult = saved;
    onSavedResult?.(saved);
  }

  clearPendingGuestSession();

  if (pendingAction === "download_pdf") {
    await onDownloadPdf?.(activeResult);
  }

  return activeResult;
}

/**
 * Execute an analysis upload.
 * - Authenticated users (`token` present): calls `uploadFn(formData, token)` -> saves & anchors.
 * - Guests (`!token`): calls `guestAnalyzeFn(formData)` -> temporary AI + SHA-256 without DB write.
 */
export async function executeAnalyzeUpload({
  file,
  token,
  uploadFn,
  guestAnalyzeFn,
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

    const res = token
      ? await uploadFn(formData, token)
      : await guestAnalyzeFn(formData);
    const data = res?.data;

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

    if (status === 401 && token) {
      onUnauthorized?.();
    } else if (status === 413) {
      setUploadError(
        serverMsg || "File exceeds the maximum allowed upload or AI processing size."
      );
    } else if (status === 400 || status === 422) {
      setUploadError(
        serverMsg || "Invalid or unsupported image file. Please choose a valid image."
      );
    } else if (status === 429) {
      setUploadError(
        serverMsg || "Too many analysis requests. Please wait a moment and try again."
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
