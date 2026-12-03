import FormData from "form-data";
import fetch from "node-fetch";
import { prepareImageForAI } from "./imagePrepareService.js";

// ── Supported MIME types (Sightengine documented support) ─────────────────────
// Source: https://sightengine.com/docs/image-formats
const SUPPORTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/tiff",
]);

// Map MIME type → filename extension for the multipart upload field.
// Sightengine uses the filename extension to assist format detection.
const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png":  "png",
  "image/webp": "webp",
  "image/gif":  "gif",
  "image/avif": "avif",
  "image/bmp":  "bmp",
  "image/tiff": "tiff",
};

const TIMEOUT_MS = 15_000;

function createServiceError(code, message, statusHint = undefined) {
  const err = new Error(message);
  err.code = code;
  if (statusHint !== undefined) {
    err.status = statusHint;
  }
  return err;
}

/**
 * Map a Sightengine structured error payload + HTTP status into a safe, typed
 * internal error without exposing credentials or raw upstream payloads.
 */
export function classifySightengineError(httpStatus, parsedBody) {
  const errObj = parsedBody?.error;
  const errType = typeof errObj?.type === "string" ? errObj.type : "";
  const errCode = errObj?.code ?? null;
  const errMsg = typeof errObj?.message === "string" ? errObj.message : "";

  // Log only safe category/code metadata server-side.
  console.error(
    `❌ AI provider error [http=${httpStatus}, type=${errType || "none"}, code=${errCode ?? "none"}]`
  );

  // 1. Rate / usage quota limits (429 or structured usage/rate type)
  if (
    httpStatus === 429 ||
    errType === "usage_limit" ||
    errType === "rate_limit" ||
    /rate.?limit|usage.?limit|quota|operations limit|too many requests/i.test(errMsg)
  ) {
    return createServiceError(
      "PROVIDER_RATE_LIMIT",
      "AI service rate or usage limit reached. Please try again later.",
      503
    );
  }

  // 2. Size or megapixel limits (code 14, request_error size messages, or payload 413)
  if (
    errCode === 14 ||
    (errType === "request_error" && (httpStatus === 413 || /too large|size|payload/i.test(errMsg))) ||
    (errType === "media_error" && /too large|megapixel|dimension/i.test(errMsg)) ||
    (httpStatus === 413 && !errType)
  ) {
    return createServiceError(
      "PROVIDER_FILE_TOO_LARGE",
      "Image exceeds the AI provider's size or resolution limit (12 MB / 64 MP).",
      413
    );
  }

  // 3. Invalid / corrupt / too-small media (code 16 or other media_error)
  if (errCode === 16 || errType === "media_error") {
    return createServiceError(
      "INVALID_MEDIA",
      errCode === 16
        ? "Image dimensions are too small for AI analysis (minimum 8x8 pixels)."
        : "Image could not be decoded by the AI provider.",
      422
    );
  }

  // 4. Upstream 5xx service unavailability
  if (httpStatus >= 500) {
    return createServiceError(
      "PROVIDER_ERROR",
      "AI service temporarily unavailable.",
      503
    );
  }

  // 5. Fallback provider error (never expose raw upstream messages or credentials)
  return createServiceError(
    "PROVIDER_ERROR",
    "AI verification failed due to an upstream provider error.",
    500
  );
}

// ── Confidence contract ────────────────────────────────────────────────────────
// `confidence` stored in the DB and returned in API responses is the raw
// Sightengine `type.ai_generated` score: a float in [0.0, 1.0] representing
// the probability that the image is AI-generated.
//   score → 1.0  : almost certainly AI-generated  → classified as "Fake"
//   score → 0.0  : almost certainly real/authentic → classified as "Real"
// Threshold: score > 0.5 → "Fake", else "Real".
// This contract is preserved from the original implementation.

/**
 * Detect whether a media buffer is AI-generated using Sightengine.
 *
 * Accepts an immutable `fileBuffer`; when the original exceeds Sightengine's
 * 12 MB / 64 MP limits, `prepareImageForAI` creates a separate `aiBuffer` for
 * analysis while leaving `fileBuffer` completely untouched.
 *
 * @param {Buffer} fileBuffer  - Raw original file bytes (from multer memoryStorage).
 * @param {string} mimeType    - Actual MIME type of the uploaded file.
 * @param {object} [deps]      - Optional dependency overrides for unit testing.
 * @returns {Promise<{ result: "Real"|"Fake", confidence: number }>}
 */
export const detectDeepfake = async (fileBuffer, mimeType, deps = {}) => {
  const fetchFn = deps.fetchImpl || fetch;
  const prepareFn = deps.prepareImageFn || prepareImageForAI;

  // ── 1. Validate MIME type before touching image prep or network ────────────
  if (!mimeType || !SUPPORTED_MIME_TYPES.has(mimeType)) {
    throw createServiceError(
      "UNSUPPORTED_MIME_TYPE",
      `Unsupported file type: ${mimeType || "(none)"}. ` +
      `Accepted types: ${[...SUPPORTED_MIME_TYPES].join(", ")}`
    );
  }

  // ── 2. Validate credentials are present (fail fast, no network round-trip) ─
  if (!process.env.SIGHTENGINE_USER || !process.env.SIGHTENGINE_SECRET) {
    throw createServiceError("MISSING_CREDENTIALS", "AI service credentials are not configured");
  }

  // ── 3. Prepare AI buffer (returns fileBuffer unchanged when within limits) ─
  const prepared = await prepareFn(fileBuffer, mimeType);
  const aiBuffer = prepared.aiBuffer;
  const aiMimeType = prepared.mimeType || mimeType;
  const ext = MIME_TO_EXT[aiMimeType] || MIME_TO_EXT[mimeType];

  const formData = new FormData();
  formData.append("media", aiBuffer, {
    filename:    `upload.${ext}`,
    contentType: aiMimeType,
  });
  formData.append("models",     "genai");
  formData.append("api_user",   process.env.SIGHTENGINE_USER);
  formData.append("api_secret", process.env.SIGHTENGINE_SECRET);

  // ── 4. HTTP request with timeout ──────────────────────────────────────────
  const controller = new AbortController();
  const timeoutId  = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    response = await fetchFn("https://api.sightengine.com/1.0/check.json", {
      method:  "POST",
      body:    formData,
      headers: formData.getHeaders(),
      signal:  controller.signal,
    });
  } catch (networkErr) {
    if (networkErr.name === "AbortError") {
      throw createServiceError(
        "TIMEOUT",
        `AI service request timed out after ${TIMEOUT_MS / 1000}s`,
        503
      );
    }
    throw createServiceError("NETWORK_ERROR", "AI service network error", 500);
  } finally {
    clearTimeout(timeoutId);
  }

  // ── 5. Read response text & parse JSON safely ─────────────────────────────
  let rawText;
  try {
    rawText = await response.text();
  } catch {
    if (!response.ok) {
      throw classifySightengineError(response.status, null);
    }
    throw createServiceError("PARSE_ERROR", "Unable to read AI service response", 500);
  }

  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!response.ok) {
        throw classifySightengineError(response.status, null);
      }
      throw createServiceError("PARSE_ERROR", "AI service returned malformed JSON", 500);
    }
  }

  // ── 6. HTTP & provider-level error checks ─────────────────────────────────
  if (!response.ok || !data || data.status !== "success") {
    throw classifySightengineError(response.status, data);
  }

  // ── 7. Validate the score field ────────────────────────────────────────────
  const score = data.type?.ai_generated;

  if (score === undefined || score === null) {
    throw createServiceError(
      "MISSING_SCORE",
      "AI provider response missing expected score field (type.ai_generated)",
      500
    );
  }

  if (typeof score !== "number" || !Number.isFinite(score)) {
    throw createServiceError(
      "INVALID_SCORE",
      `AI provider returned non-finite score: ${score}`,
      500
    );
  }

  if (score < 0 || score > 1) {
    throw createServiceError(
      "INVALID_SCORE",
      `AI provider returned out-of-range score: ${score}`,
      500
    );
  }

  // ── 8. Classify ───────────────────────────────────────────────────────────
  console.log(`✅ AI inference complete: score=${score}`);

  return {
    result:     score > 0.5 ? "Fake" : "Real",
    confidence: score,
  };
};
