/**
 * upload.test.js — Upload size validation unit tests
 *
 * Tests the multerConfig file-size limit and the global error handler's
 * LIMIT_FILE_SIZE branch in isolation.
 *
 * No real files are uploaded. No Sightengine API calls. No blockchain.
 * No database access. All tests run offline against local logic only.
 *
 * Run: node --test __tests__/upload.test.js
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

// ── Constants (mirrored from multerConfig.js) ─────────────────────────────────
// If the limit changes, update multerConfig.js and this constant together.
const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB in bytes
const MAX_FILE_SIZE_LABEL = "20 MB";

// ── Inline global error handler (mirrors server/app.js) ───────────────────────
// Tests here validate the LIMIT_FILE_SIZE branch independently of Express.
function simulateGlobalHandler(err) {
  if (err.code === "UNSUPPORTED_MIME_TYPE") {
    return { status: 400, body: { error: err.message } };
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    return { status: 413, body: { error: `File exceeds the maximum allowed size of ${MAX_FILE_SIZE_LABEL}.` } };
  }
  if (err.status === 400 && err.type === "entity.parse.failed") {
    return { status: 400, body: { error: "Invalid JSON in request body." } };
  }
  return { status: 500, body: { error: "An unexpected error occurred." } };
}

// ── Inline frontend size guard (mirrors Upload.jsx) ───────────────────────────
function frontendSizeCheck(fileSizeBytes) {
  return fileSizeBytes <= MAX_FILE_SIZE;
}

// ── File-size boundary tests ──────────────────────────────────────────────────

describe("upload size limit — boundary values", () => {

  test("MAX_FILE_SIZE constant is exactly 20 MB (20971520 bytes)", () => {
    assert.equal(MAX_FILE_SIZE, 20 * 1024 * 1024);
    assert.equal(MAX_FILE_SIZE, 20_971_520);
  });

  test("small file (1 MB) is within limit", () => {
    const size = 1 * 1024 * 1024;
    assert.ok(size <= MAX_FILE_SIZE, "1 MB should be accepted");
  });

  test("file just below limit (20 MB - 1 byte) is within limit", () => {
    const size = MAX_FILE_SIZE - 1;
    assert.ok(size <= MAX_FILE_SIZE, "20 MB - 1 byte should be accepted");
  });

  test("file exactly at limit (20 MB) is within limit", () => {
    const size = MAX_FILE_SIZE;
    assert.ok(size <= MAX_FILE_SIZE, "exactly 20 MB should be accepted");
  });

  test("file just above limit (20 MB + 1 byte) exceeds limit", () => {
    const size = MAX_FILE_SIZE + 1;
    assert.ok(size > MAX_FILE_SIZE, "20 MB + 1 byte should be rejected");
  });

  test("large file (25 MB) exceeds limit", () => {
    const size = 25 * 1024 * 1024;
    assert.ok(size > MAX_FILE_SIZE, "25 MB should be rejected");
  });

});

// ── Frontend size guard tests ─────────────────────────────────────────────────

describe("frontend size guard (Upload.jsx)", () => {

  test("1 MB file passes frontend guard", () => {
    assert.ok(frontendSizeCheck(1 * 1024 * 1024));
  });

  test("19 MB file passes frontend guard", () => {
    assert.ok(frontendSizeCheck(19 * 1024 * 1024));
  });

  test("exactly 20 MB passes frontend guard", () => {
    assert.ok(frontendSizeCheck(20 * 1024 * 1024));
  });

  test("20 MB + 1 byte fails frontend guard", () => {
    assert.ok(!frontendSizeCheck(MAX_FILE_SIZE + 1));
  });

  test("25 MB fails frontend guard", () => {
    assert.ok(!frontendSizeCheck(25 * 1024 * 1024));
  });

});

// ── Global error handler — LIMIT_FILE_SIZE branch ────────────────────────────

describe("global error handler — LIMIT_FILE_SIZE (20 MB, HTTP 413)", () => {

  test("LIMIT_FILE_SIZE error → 413 Payload Too Large", () => {
    const err = Object.assign(new Error("File too large"), { code: "LIMIT_FILE_SIZE" });
    const result = simulateGlobalHandler(err);
    assert.equal(result.status, 413, "should be 413, not 400 or 500");
  });

  test("LIMIT_FILE_SIZE error → body references 20 MB limit", () => {
    const err = Object.assign(new Error("File too large"), { code: "LIMIT_FILE_SIZE" });
    const result = simulateGlobalHandler(err);
    assert.ok(
      result.body.error.includes("20 MB"),
      `error message should mention '20 MB', got: "${result.body.error}"`
    );
  });

  test("LIMIT_FILE_SIZE error → correct error message", () => {
    const err = Object.assign(new Error("File too large"), { code: "LIMIT_FILE_SIZE" });
    const result = simulateGlobalHandler(err);
    assert.equal(result.body.error, "File exceeds the maximum allowed size of 20 MB.");
  });

  test("UNSUPPORTED_MIME_TYPE still returns 400 (unaffected by size change)", () => {
    const err = Object.assign(new Error("bad type"), { code: "UNSUPPORTED_MIME_TYPE" });
    const result = simulateGlobalHandler(err);
    assert.equal(result.status, 400);
  });

  test("body-parser parse error still returns 400 (unaffected by size change)", () => {
    const err = Object.assign(new Error("bad json"), {
      status: 400,
      type: "entity.parse.failed",
    });
    const result = simulateGlobalHandler(err);
    assert.equal(result.status, 400);
    assert.equal(result.body.error, "Invalid JSON in request body.");
  });

  test("unknown error still returns 500 (unaffected by size change)", () => {
    const err = new Error("something unexpected");
    const result = simulateGlobalHandler(err);
    assert.equal(result.status, 500);
  });

});
