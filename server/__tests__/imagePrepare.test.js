/**
 * imagePrepare.test.js — Unit tests for imagePrepareService, aiService integration,
 * structured Sightengine error mapping, original-buffer immutability, and /api/verify parity.
 *
 * All Sightengine calls and blockchain lookups are mocked / offline.
 * Zero real AI calls, zero uploads, zero blockchain transactions.
 *
 * Run: node --test __tests__/imagePrepare.test.js
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import sharp from "sharp";

// Set a placeholder DATABASE_URL before dynamic import of uploadController so
// db/index.js does not exit; no DB connection is opened by unit tests.
process.env.DATABASE_URL ??= "postgresql://fakeuser:fakepass@localhost:5432/fakedb_test";

const {
  prepareImageForAI,
  PROVIDER_MAX_BYTES,
  PROVIDER_MAX_PIXELS,
  PROVIDER_MIN_DIMENSION,
  RECOMMENDED_MIN_DIMENSION,
} = await import("../services/imagePrepareService.js");
const { detectDeepfake, classifySightengineError } = await import("../services/aiService.js");
const { mapUploadErrorToHttp } = await import("../controllers/uploadController.js");
const { createVerifyHandler } = await import("../controllers/verifyController.js");
const { generateHash } = await import("../services/hashService.js");

function mockHttpResponse(status, bodyObj, statusText = "OK") {
  const raw = typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => raw,
  };
}

describe("imagePrepareService & AI integration (Brick 8.4.3)", () => {
  let savedUser;
  let savedSecret;

  before(() => {
    savedUser = process.env.SIGHTENGINE_USER;
    savedSecret = process.env.SIGHTENGINE_SECRET;
    process.env.SIGHTENGINE_USER = "mock_user_secret_check";
    process.env.SIGHTENGINE_SECRET = "mock_secret_value_check";
  });

  after(() => {
    if (savedUser === undefined) delete process.env.SIGHTENGINE_USER;
    else process.env.SIGHTENGINE_USER = savedUser;

    if (savedSecret === undefined) delete process.env.SIGHTENGINE_SECRET;
    else process.env.SIGHTENGINE_SECRET = savedSecret;
  });

  it("1. image below 12 MB and below 64 MP passes through unchanged (same buffer)", async () => {
    const originalBuffer = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 40, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();

    const hashBefore = generateHash(originalBuffer);
    const prepared = await prepareImageForAI(originalBuffer, "image/png");

    assert.equal(prepared.transformed, false);
    assert.strictEqual(prepared.aiBuffer, originalBuffer, "aiBuffer must be exact originalBuffer reference");
    assert.equal(prepared.mimeType, "image/png");
    assert.equal(generateHash(originalBuffer), hashBefore);
  });

  it("1b. respects Sightengine's 8x8 minimum rather than an artificial 300x300 minimum", async () => {
    const smallValid = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();

    const prepared = await prepareImageForAI(smallValid, "image/png");
    assert.equal(prepared.transformed, false);
    assert.strictEqual(prepared.aiBuffer, smallValid);
  });

  it("2. image above 12 MB produces a separate AI buffer while original SHA-256 stays identical", async () => {
    // Build a deterministic incompressible ~17.28 MB uncompressed TIFF (2400x2400 < 64 MP)
    const w = 2400;
    const h = 2400;
    const rawPixels = crypto.randomBytes(w * h * 3);
    const originalBuffer = await sharp(rawPixels, { raw: { width: w, height: h, channels: 3 } })
      .tiff({ compression: "none" })
      .toBuffer();

    assert.ok(originalBuffer.length > PROVIDER_MAX_BYTES, `expected > 12 MB, got ${originalBuffer.length}`);
    const hashBefore = generateHash(originalBuffer);

    let sentBytes = 0;
    const aiResult = await detectDeepfake(originalBuffer, "image/tiff", {
      fetchImpl: async (_url, opts) => {
        // Confirm originalBuffer was NOT sent raw (> 12 MB); FormData length < originalBuffer.length
        sentBytes = opts.body.getLengthSync();
        return mockHttpResponse(200, {
          status: "success",
          type: { ai_generated: 0.87 },
        });
      },
    });

    assert.equal(aiResult.result, "Fake");
    assert.equal(aiResult.confidence, 0.87);
    assert.ok(sentBytes > 0 && sentBytes <= PROVIDER_MAX_BYTES, `expected derived multipart <= 12 MB, got ${sentBytes}`);
    assert.equal(generateHash(originalBuffer), hashBefore, "originalBuffer SHA-256 must remain immutable");
  });

  it("3. image above 64 MP is safely resized within 64 MP and above 300x300 when possible", async () => {
    // 8500 x 8500 = 72.25 MP (> 64 MP, below Sharp default ~268 MP safety limit)
    const originalBuffer = await sharp({
      create: { width: 8500, height: 8500, channels: 3, background: { r: 20, g: 40, b: 60 } },
    })
      .png()
      .toBuffer();

    const hashBefore = generateHash(originalBuffer);
    const prepared = await prepareImageForAI(originalBuffer, "image/png");

    assert.equal(prepared.transformed, true);
    assert.notStrictEqual(prepared.aiBuffer, originalBuffer);
    assert.ok(prepared.aiBuffer.length <= PROVIDER_MAX_BYTES);

    const outMeta = await sharp(prepared.aiBuffer).metadata();
    assert.ok(outMeta.width * outMeta.height <= PROVIDER_MAX_PIXELS, "resized image must be <= 64 MP");
    assert.ok(
      outMeta.width >= RECOMMENDED_MIN_DIMENSION && outMeta.height >= RECOMMENDED_MIN_DIMENSION,
      "should not downscale below 300x300 unnecessarily"
    );
    assert.equal(generateHash(originalBuffer), hashBefore);
  });

  it("4. corrupt image is rejected with INVALID_MEDIA before Sightengine is called", async () => {
    const corrupt = Buffer.from("not-an-image-corrupt-bytes-12345");
    let fetchCalled = false;

    await assert.rejects(
      () =>
        detectDeepfake(corrupt, "image/jpeg", {
          fetchImpl: async () => {
            fetchCalled = true;
            return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.1 } });
          },
        }),
      (err) => {
        assert.equal(err.code, "INVALID_MEDIA");
        return true;
      }
    );

    assert.equal(fetchCalled, false, "Sightengine fetch must NOT be called for corrupt images");
  });

  it("5. invalid dimensions (< 8x8) are rejected with INVALID_MEDIA before Sightengine is called", async () => {
    const tiny = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    let fetchCalled = false;
    await assert.rejects(
      () =>
        detectDeepfake(tiny, "image/png", {
          fetchImpl: async () => {
            fetchCalled = true;
            return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.1 } });
          },
        }),
      (err) => {
        assert.equal(err.code, "INVALID_MEDIA");
        assert.ok(PROVIDER_MIN_DIMENSION === 8);
        return true;
      }
    );

    assert.equal(fetchCalled, false);
  });

  it("6. provider size errors (code 14 and HTTP 413 request_error) map to HTTP 413", async () => {
    const validImg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 100, g: 100, b: 100 } },
    })
      .jpeg()
      .toBuffer();

    // Sightengine HTTP 400 media_error code 14
    await assert.rejects(
      () =>
        detectDeepfake(validImg, "image/jpeg", {
          fetchImpl: async () =>
            mockHttpResponse(400, {
              status: "failure",
              error: { type: "media_error", code: 14, message: "The image file is too large." },
            }),
        }),
      (err) => {
        assert.equal(err.code, "PROVIDER_FILE_TOO_LARGE");
        assert.equal(mapUploadErrorToHttp(err).status, 413);
        return true;
      }
    );

    // Sightengine HTTP 413 request_error
    await assert.rejects(
      () =>
        detectDeepfake(validImg, "image/jpeg", {
          fetchImpl: async () =>
            mockHttpResponse(413, {
              status: "failure",
              error: { type: "request_error", message: "The file is too large for this endpoint." },
            }),
        }),
      (err) => {
        assert.equal(err.code, "PROVIDER_FILE_TOO_LARGE");
        assert.equal(mapUploadErrorToHttp(err).status, 413);
        return true;
      }
    );
  });

  it("7. does not assume every upstream 413 is file size when structured error reports usage_limit", () => {
    const err = classifySightengineError(413, {
      status: "failure",
      error: { type: "usage_limit", message: "Quota exceeded" },
    });
    assert.equal(err.code, "PROVIDER_RATE_LIMIT");
    assert.equal(mapUploadErrorToHttp(err).status, 503);
  });

  it("8. provider invalid-media error (code 16 / media_error) maps to HTTP 422", async () => {
    const validImg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 100, g: 100, b: 100 } },
    })
      .jpeg()
      .toBuffer();

    await assert.rejects(
      () =>
        detectDeepfake(validImg, "image/jpeg", {
          fetchImpl: async () =>
            mockHttpResponse(400, {
              status: "failure",
              error: { type: "media_error", code: 16, message: "The image is too small." },
            }),
        }),
      (err) => {
        assert.equal(err.code, "INVALID_MEDIA");
        assert.equal(mapUploadErrorToHttp(err).status, 422);
        return true;
      }
    );
  });

  it("9. timeout (AbortError) maps to TIMEOUT and HTTP 503", async () => {
    const validImg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 100, g: 100, b: 100 } },
    })
      .jpeg()
      .toBuffer();

    await assert.rejects(
      () =>
        detectDeepfake(validImg, "image/jpeg", {
          fetchImpl: async () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            throw abortErr;
          },
        }),
      (err) => {
        assert.equal(err.code, "TIMEOUT");
        assert.equal(mapUploadErrorToHttp(err).status, 503);
        return true;
      }
    );
  });

  it("10. rate-limit response (HTTP 429) maps to PROVIDER_RATE_LIMIT and HTTP 503 without leaking secrets", async () => {
    const validImg = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 100, g: 100, b: 100 } },
    })
      .jpeg()
      .toBuffer();

    await assert.rejects(
      () =>
        detectDeepfake(validImg, "image/jpeg", {
          fetchImpl: async () =>
            mockHttpResponse(429, {
              status: "failure",
              error: { type: "rate_limit", message: "Too many requests" },
            }),
        }),
      (err) => {
        assert.equal(err.code, "PROVIDER_RATE_LIMIT");
        const mapped = mapUploadErrorToHttp(err);
        assert.equal(mapped.status, 503);
        assert.doesNotMatch(mapped.message, /mock_user_secret_check|mock_secret_value_check/);
        return true;
      }
    );
  });

  it("11. missing credentials remain handled as MISSING_CREDENTIALS -> HTTP 503", async () => {
    const origUser = process.env.SIGHTENGINE_USER;
    delete process.env.SIGHTENGINE_USER;
    try {
      const validImg = await sharp({
        create: { width: 64, height: 64, channels: 3, background: { r: 50, g: 50, b: 50 } },
      })
        .png()
        .toBuffer();

      await assert.rejects(
        () => detectDeepfake(validImg, "image/png"),
        (err) => {
          assert.equal(err.code, "MISSING_CREDENTIALS");
          assert.equal(mapUploadErrorToHttp(err).status, 503);
          return true;
        }
      );
    } finally {
      process.env.SIGHTENGINE_USER = origUser;
    }
  });

  it("12. /api/verify hashes original raw bytes directly without calling AI preparation", async () => {
    // 14 MB buffer — verifyFile must hash these exact bytes directly (never compressed)
    const raw14MB = Buffer.alloc(14 * 1024 * 1024, 0x7a);
    const hashBefore = generateHash(raw14MB);

    let observedHash = null;
    let statusCode = 200;
    let responsePayload = null;
    const req = { file: { buffer: raw14MB } };
    const res = {
      status(code) { statusCode = code; return this; },
      json(data) { responsePayload = data; return this; },
    };

    const handler = createVerifyHandler({
      verifyFromBlockchain: async (hash) => {
        observedHash = hash;
        return null; // genuine missing record on-chain
      },
    });

    await handler(req, res);

    assert.equal(statusCode, 200);
    assert.equal(observedHash, hashBefore, "verifyFile must pass SHA-256 of untouched 14 MB bytes");
    assert.equal(responsePayload?.verified, false);
    assert.equal(generateHash(raw14MB), hashBefore, "verifyFile must leave original buffer untouched");
  });

  // ── Brick 8.4.3.1 edge-case tests ──────────────────────────────────────────

  function extractMediaPartHeaders(formData) {
    const head = formData.getBuffer().subarray(0, 1024).toString("latin1");
    const match = head.match(
      /Content-Disposition:\s*form-data;\s*name="media";\s*filename="([^"]+)"\r\nContent-Type:\s*([^\r\n]+)/i
    );
    return match ? { filename: match[1], contentType: match[2].trim() } : null;
  }

  function createPixelBombPng(targetWidth, targetHeight, seedPng) {
    const patched = Buffer.from(seedPng);
    patched.writeUInt32BE(targetWidth, 16);
    patched.writeUInt32BE(targetHeight, 20);
    const crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
    let crc = 0xffffffff;
    for (let i = 12; i < 29; i++) crc = crcTable[(crc ^ patched[i]) & 0xff] ^ (crc >>> 8);
    patched.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 29);
    return patched;
  }

  it("13a. derived MIME & filename: oversized PNG converts to image/webp (upload.webp) in FormData", async () => {
    const w = 2200;
    const h = 2200;
    const noise = crypto.randomBytes(w * h * 3);
    const bigPng = await sharp(noise, { raw: { width: w, height: h, channels: 3 } })
      .png({ compressionLevel: 0 })
      .toBuffer();

    assert.ok(bigPng.length > PROVIDER_MAX_BYTES, `expected PNG > 12 MB, got ${bigPng.length}`);

    let mediaHeaders = null;
    const res = await detectDeepfake(bigPng, "image/png", {
      fetchImpl: async (_url, opts) => {
        mediaHeaders = extractMediaPartHeaders(opts.body);
        return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.25 } });
      },
    });

    assert.equal(res.result, "Real");
    assert.deepEqual(mediaHeaders, { filename: "upload.webp", contentType: "image/webp" });
  });

  it("13b. derived MIME & filename: oversized TIFF converts to image/jpeg (upload.jpg) in FormData", async () => {
    const w = 2400;
    const h = 2400;
    const noise = crypto.randomBytes(w * h * 3);
    const bigTiff = await sharp(noise, { raw: { width: w, height: h, channels: 3 } })
      .tiff({ compression: "none" })
      .toBuffer();

    assert.ok(bigTiff.length > PROVIDER_MAX_BYTES, `expected TIFF > 12 MB, got ${bigTiff.length}`);

    let mediaHeaders = null;
    const res = await detectDeepfake(bigTiff, "image/tiff", {
      fetchImpl: async (_url, opts) => {
        mediaHeaders = extractMediaPartHeaders(opts.body);
        return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.72 } });
      },
    });

    assert.equal(res.result, "Fake");
    assert.deepEqual(mediaHeaders, { filename: "upload.jpg", contentType: "image/jpeg" });
  });

  it("14. compression failure across all quality/resize steps throws PROVIDER_FILE_TOO_LARGE before Sightengine", async () => {
    // Valid 8500x8500 PNG enters the derived path (> 64 MP); mocked encodeCandidateFn
    // simulates unshrinkable > 10 MB output on every quality and scale iteration.
    const bigPng = await sharp({
      create: { width: 8500, height: 8500, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();

    const oversizedCandidate = Buffer.alloc(11 * 1024 * 1024, 0x01);
    let encodeAttempts = 0;
    let fetchCalled = false;

    await assert.rejects(
      () =>
        detectDeepfake(bigPng, "image/png", {
          prepareImageFn: (buf, mime) =>
            prepareImageForAI(buf, mime, {
              encodeCandidateFn: async () => {
                encodeAttempts++;
                return oversizedCandidate;
              },
            }),
          fetchImpl: async () => {
            fetchCalled = true;
            return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.1 } });
          },
        }),
      (err) => {
        assert.equal(err.code, "PROVIDER_FILE_TOO_LARGE");
        assert.equal(mapUploadErrorToHttp(err).status, 413);
        return true;
      }
    );

    assert.equal(fetchCalled, false, "Sightengine fetch must NOT be called after compression failure");
    assert.equal(encodeAttempts, 11, "Expected 3 initial quality attempts + 4*2 progressive resize attempts");
  });

  it("15. Sharp pixel safety limit (> ~268 MP) maps to PROVIDER_FILE_TOO_LARGE (HTTP 413) before Sightengine", async () => {
    const seedPng = await sharp({
      create: { width: 1, height: 1, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const bombPng = createPixelBombPng(17000, 17000, seedPng); // 289 MP > Sharp safety limit

    let fetchCalled = false;
    await assert.rejects(
      () =>
        detectDeepfake(bombPng, "image/png", {
          fetchImpl: async () => {
            fetchCalled = true;
            return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.1 } });
          },
        }),
      (err) => {
        assert.equal(err.code, "PROVIDER_FILE_TOO_LARGE");
        assert.equal(mapUploadErrorToHttp(err).status, 413);
        return true;
      }
    );

    assert.equal(fetchCalled, false, "Sightengine fetch must NOT be called for pixel-limit bombs");
  });

  it("16. valid-header truncated image fails during encoding as INVALID_MEDIA (HTTP 422) before Sightengine", async () => {
    const validBigPng = await sharp({
      create: { width: 8500, height: 8500, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();
    // Keep valid IHDR metadata (> 64 MP) and truncate mid-IDAT pixel stream
    const truncatedPng = validBigPng.subarray(0, Math.floor(validBigPng.length * 0.4));

    let fetchCalled = false;
    await assert.rejects(
      () =>
        detectDeepfake(truncatedPng, "image/png", {
          fetchImpl: async () => {
            fetchCalled = true;
            return mockHttpResponse(200, { status: "success", type: { ai_generated: 0.1 } });
          },
        }),
      (err) => {
        assert.equal(err.code, "INVALID_MEDIA");
        assert.equal(mapUploadErrorToHttp(err).status, 422);
        return true;
      }
    );

    assert.equal(fetchCalled, false, "Sightengine fetch must NOT be called for truncated images");
  });
});
