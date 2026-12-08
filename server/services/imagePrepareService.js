import sharp from "sharp";

// ── Resource safety (Render free tier memory constraints) ─────────────────────
// Restrict libvips worker threads and disable persistent operation/pixel cache
// so decoded buffers are released immediately after processing.
sharp.concurrency(1);
sharp.cache(false);

// ── Sightengine documented image provider limits ──────────────────────────────
// Source: https://sightengine.com/docs/image-formats & error documentation
export const PROVIDER_MAX_BYTES = 12 * 1024 * 1024; // 12 MB
export const PROVIDER_MAX_PIXELS = 64_000_000;      // 64 megapixels (width * height)
export const PROVIDER_MIN_DIMENSION = 8;            // Sightengine minimum: 8x8 px
export const RECOMMENDED_MIN_DIMENSION = 300;       // Soft floor when downscaling

// Target a slight safety margin below 12 MB when encoding derived copies so
// decimal-MB vs binary-MiB differences cannot trigger upstream 413s.
const DERIVED_TARGET_BYTES = 10 * 1024 * 1024;
const QUALITY_STEPS = [88, 78, 68];
const RESIZE_SCALE_STEPS = [0.85, 0.7, 0.55, 0.4];

function createTypedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function mapSharpError(err, fallbackMessage) {
  if (/pixel limit/i.test(err?.message || "")) {
    return createTypedError(
      "PROVIDER_FILE_TOO_LARGE",
      "Image resolution exceeds maximum safe processing limits"
    );
  }
  return createTypedError("INVALID_MEDIA", fallbackMessage);
}

/**
 * Choose an encoding format supported by Sightengine that preserves alpha when
 * needed and compresses effectively.
 */
function pickOutputMimeType(inputMimeType) {
  if (
    inputMimeType === "image/png" ||
    inputMimeType === "image/webp" ||
    inputMimeType === "image/gif" ||
    inputMimeType === "image/avif"
  ) {
    return "image/webp";
  }
  return "image/jpeg";
}

/**
 * Compute target dimensions <= maxPixels while preserving aspect ratio.
 */
function fitWithinPixelBudget(width, height, maxPixels = PROVIDER_MAX_PIXELS) {
  const pixels = width * height;
  if (pixels <= maxPixels) {
    return { width, height };
  }
  const scale = Math.sqrt((maxPixels * 0.98) / pixels);
  return {
    width: Math.max(PROVIDER_MIN_DIMENSION, Math.floor(width * scale)),
    height: Math.max(PROVIDER_MIN_DIMENSION, Math.floor(height * scale)),
  };
}

/**
 * Encode a separate AI-analysis buffer from originalBuffer without mutating it.
 * Sharp's default input pixel safety limit remains enabled (never unbounded).
 */
async function encodeCandidate(originalBuffer, outputMimeType, { width, height, quality }) {
  let pipeline = sharp(originalBuffer).rotate();

  if (width && height) {
    pipeline = pipeline.resize({
      width,
      height,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  if (outputMimeType === "image/webp") {
    pipeline = pipeline.webp({ quality });
  } else {
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  }

  return pipeline.toBuffer();
}

/**
 * Prepare an image buffer for Sightengine AI analysis while keeping
 * `originalBuffer` completely immutable for hashing and blockchain storage.
 *
 * - If `originalBuffer` already satisfies <= 12 MB and <= 64 MP (and >= 8x8),
 *   returns `originalBuffer` directly with `transformed: false`.
 * - Otherwise produces a separate `aiBuffer`: preferring quality compression
 *   first, then progressive aspect-ratio-preserving resizing when required.
 *
 * @param {Buffer} originalBuffer
 * @param {string} mimeType
 * @returns {Promise<{
 *   aiBuffer: Buffer,
 *   mimeType: string,
 *   transformed: boolean,
 *   metadata: { width: number, height: number, bytes: number }
 * }>}
 */
export async function prepareImageForAI(originalBuffer, mimeType, deps = {}) {
  const encodeFn = deps.encodeCandidateFn || encodeCandidate;
  if (!Buffer.isBuffer(originalBuffer) || originalBuffer.length === 0) {
    throw createTypedError("INVALID_MEDIA", "Uploaded image buffer is empty or invalid");
  }

  // Inspect header metadata first (does not decode full pixel buffer).
  let meta;
  try {
    meta = await sharp(originalBuffer).metadata();
  } catch (err) {
    throw mapSharpError(err, "Image file is invalid or corrupted");
  }

  if (!meta?.format || meta.format === "svg" || meta.format === "pdf") {
    throw createTypedError(
      "INVALID_MEDIA",
      "Uploaded file must be a supported raster image format."
    );
  }

  const width = meta?.width;
  const height = meta?.height;

  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw createTypedError("INVALID_MEDIA", "Unable to read valid image dimensions");
  }

  if (width < PROVIDER_MIN_DIMENSION || height < PROVIDER_MIN_DIMENSION) {
    throw createTypedError(
      "INVALID_MEDIA",
      `Image dimensions must be at least ${PROVIDER_MIN_DIMENSION}x${PROVIDER_MIN_DIMENSION} pixels`
    );
  }

  const originalPixels = width * height;

  // Fast path: already fits within Sightengine's 12 MB and 64 MP limits.
  if (originalBuffer.length <= PROVIDER_MAX_BYTES && originalPixels <= PROVIDER_MAX_PIXELS) {
    return {
      aiBuffer: originalBuffer,
      mimeType,
      transformed: false,
      metadata: {
        width,
        height,
        bytes: originalBuffer.length,
      },
    };
  }

  // Derived path: build a separate buffer for AI analysis only.
  const outputMimeType = pickOutputMimeType(mimeType);
  const initialDims = fitWithinPixelBudget(width, height, PROVIDER_MAX_PIXELS);
  const needsInitialResize = initialDims.width !== width || initialDims.height !== height;
  const originalAllowsSoftMin = Math.min(width, height) >= RECOMMENDED_MIN_DIMENSION;

  try {
    // 1. Quality-conscious compression first (at original dimensions unless > 64 MP).
    for (const quality of QUALITY_STEPS) {
      const candidate = await encodeFn(originalBuffer, outputMimeType, {
        width: needsInitialResize ? initialDims.width : undefined,
        height: needsInitialResize ? initialDims.height : undefined,
        quality,
      });

      if (candidate.length <= DERIVED_TARGET_BYTES) {
        return {
          aiBuffer: candidate,
          mimeType: outputMimeType,
          transformed: true,
          metadata: {
            width: initialDims.width,
            height: initialDims.height,
            bytes: candidate.length,
          },
        };
      }
    }

    // 2. Progressive aspect-ratio-preserving resize only when compression alone wasn't enough.
    for (const scale of RESIZE_SCALE_STEPS) {
      let targetW = Math.max(PROVIDER_MIN_DIMENSION, Math.floor(initialDims.width * scale));
      let targetH = Math.max(PROVIDER_MIN_DIMENSION, Math.floor(initialDims.height * scale));

      // Do not unnecessarily downscale below 300x300 when original dimensions allow it.
      if (originalAllowsSoftMin && Math.min(targetW, targetH) < RECOMMENDED_MIN_DIMENSION) {
        const floorScale = RECOMMENDED_MIN_DIMENSION / Math.min(initialDims.width, initialDims.height);
        targetW = Math.max(RECOMMENDED_MIN_DIMENSION, Math.floor(initialDims.width * floorScale));
        targetH = Math.max(RECOMMENDED_MIN_DIMENSION, Math.floor(initialDims.height * floorScale));
      }

      if (targetW * targetH > PROVIDER_MAX_PIXELS) {
        ({ width: targetW, height: targetH } = fitWithinPixelBudget(targetW, targetH, PROVIDER_MAX_PIXELS));
      }

      for (const quality of [80, 65]) {
        const candidate = await encodeFn(originalBuffer, outputMimeType, {
          width: targetW,
          height: targetH,
          quality,
        });

        if (candidate.length <= DERIVED_TARGET_BYTES) {
          return {
            aiBuffer: candidate,
            mimeType: outputMimeType,
            transformed: true,
            metadata: {
              width: targetW,
              height: targetH,
              bytes: candidate.length,
            },
          };
        }
      }
    }
  } catch (err) {
    if (err.code) throw err;
    throw mapSharpError(err, "Unable to process image for AI analysis");
  }

  throw createTypedError(
    "PROVIDER_FILE_TOO_LARGE",
    "Image exceeds AI provider size and resolution limits (12 MB / 64 MP)"
  );
}
