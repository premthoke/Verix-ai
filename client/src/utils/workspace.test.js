import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PERSISTENCE_WARNING,
  MAX_FILE_SIZE_BYTES,
  buildPdfReportMetadata,
  clearPendingGuestSession,
  continueAuthenticatedAction,
  executeAnalyzeUpload,
  executeVerifyLookup,
  formatFileSize,
  getSafePersistenceWarning,
  getTxExplorerUrl,
  interpretVerifyResponse,
  readPendingGuestSession,
  savePendingGuestSession,
  validateSelectedFile,
} from "./workspace.js";

test("formatFileSize formats bytes, KB, and MB cleanly", () => {
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(2048), "2.0 KB");
  assert.equal(formatFileSize(5 * 1024 * 1024), "5.00 MB");
  assert.equal(formatFileSize(-1), "Unknown size");
});

test("validateSelectedFile enforces 20 MB limit and supported image MIME types", () => {
  assert.deepEqual(validateSelectedFile(null), {
    valid: false,
    error: "Please select an image file first.",
  });

  const validPng = { name: "sample.png", size: 1024, type: "image/png" };
  assert.deepEqual(validateSelectedFile(validPng), { valid: true, error: null });

  const exactMax = { name: "max.jpg", size: MAX_FILE_SIZE_BYTES, type: "image/jpeg" };
  assert.deepEqual(validateSelectedFile(exactMax), { valid: true, error: null });

  const oversized = { name: "huge.png", size: MAX_FILE_SIZE_BYTES + 1, type: "image/png" };
  const sizeRes = validateSelectedFile(oversized);
  assert.equal(sizeRes.valid, false);
  assert.match(sizeRes.error, /20 MB/);

  const badMime = { name: "doc.pdf", size: 1024, type: "application/pdf" };
  const mimeRes = validateSelectedFile(badMime);
  assert.equal(mimeRes.valid, false);
  assert.match(mimeRes.error, /Unsupported file format/);
});

test("getTxExplorerUrl returns URL only for valid 64-hex Ethereum tx hashes", () => {
  const validHash = `0x${"a".repeat(64)}`;
  assert.equal(
    getTxExplorerUrl(validHash),
    `https://sepolia.etherscan.io/tx/${validHash}`
  );
  assert.equal(getTxExplorerUrl(null), null);
  assert.equal(getTxExplorerUrl("0x1234"), null);
  assert.equal(getTxExplorerUrl("not-a-hash"), null);
});

test("interpretVerifyResponse handles both current and legacy verify response shapes", () => {
  assert.deepEqual(
    interpretVerifyResponse({ verified: true, result: "Real" }),
    {
      found: true,
      statusLabel: "Verified",
      resultText: "Real",
      message: null,
    }
  );

  assert.deepEqual(
    interpretVerifyResponse({ verified: false, message: "No record found on blockchain" }),
    {
      found: false,
      statusLabel: "Not Found",
      resultText: null,
      message: "No record found on blockchain",
    }
  );

  assert.deepEqual(
    interpretVerifyResponse({ status: "Verified", result: "Fake" }),
    {
      found: true,
      statusLabel: "Verified",
      resultText: "Fake",
      message: null,
    }
  );
});

test("buildPdfReportMetadata uses AI-Generated Score terminology and Unavailable fallback", () => {
  const realMeta = buildPdfReportMetadata(
    { ai: { result: "Real" }, hash: "abc", blockchainStatus: "confirmed" },
    null,
    4
  );
  assert.equal(realMeta.scoreText, "AI-Generated Score: 4%");
  assert.equal(realMeta.blockchainText, "Blockchain: Verified");

  const missingScoreMeta = buildPdfReportMetadata(
    { ai: { result: "Fake" }, hash: "def", blockchainStatus: "failed" },
    null,
    null
  );
  assert.equal(missingScoreMeta.scoreText, "AI-Generated Score: Unavailable");
  assert.equal(missingScoreMeta.blockchainText, "Blockchain: Not Found");
});

async function withMockFormData(fn) {
  const originalFormData = globalThis.FormData;
  globalThis.FormData = class MockFormData {
    append() {}
  };
  try {
    return await fn();
  } finally {
    globalThis.FormData = originalFormData;
  }
}

const VALID_SAMPLE_FILE = { name: "sample.png", size: 1024, type: "image/png" };

test("executeAnalyzeUpload clears stale result and verifyResult before running analysis", async () => {
  await withMockFormData(async () => {
    let verifyResultState = { verified: false, message: "No record found on blockchain" };
    let verifyErrorState = "Previous error";
    let uploadErrorState = "Old upload error";
    let resultState = { verificationId: "old-uuid", ai: { result: "Real", confidence: 0.1 } };
    const loadingHistory = [];

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: "jwt-123",
      uploadFn: async () => {
        // Stale analysis & verification state must already be cleared before upload resolves
        assert.equal(resultState, null);
        assert.equal(verifyResultState, null);
        assert.equal(verifyErrorState, null);
        assert.equal(uploadErrorState, null);
        return {
          data: {
            verificationId: "uuid-1",
            ai: { result: "Real", confidence: 0.04 },
            hash: "a".repeat(64),
            txHash: `0x${"b".repeat(64)}`,
            blockchainStatus: "confirmed",
          },
        };
      },
      setLoading: (val) => loadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: (val) => { uploadErrorState = val; },
      setVerifyResult: (val) => { verifyResultState = val; },
      setVerifyError: (val) => { verifyErrorState = val; },
    });

    assert.equal(verifyResultState, null);
    assert.equal(uploadErrorState, null);
    assert.equal(resultState.verificationId, "uuid-1");
    assert.deepEqual(loadingHistory, [true, false]);
  });
});

test("executeAnalyzeUpload leaves result cleared when HTTP request fails", async () => {
  await withMockFormData(async () => {
    let resultState = { verificationId: "stale-uuid", ai: { result: "Fake", confidence: 0.9 } };
    let verifyResultState = { verified: true };
    let verifyErrorState = "Old verify error";
    let uploadErrorState = null;
    const loadingHistory = [];

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: "jwt-123",
      uploadFn: async () => {
        assert.equal(resultState, null);
        const err = new Error("Service unavailable");
        err.response = { status: 503, data: { error: "AI service busy" } };
        throw err;
      },
      setLoading: (val) => loadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: (val) => { uploadErrorState = val; },
      setVerifyResult: (val) => { verifyResultState = val; },
      setVerifyError: (val) => { verifyErrorState = val; },
    });

    assert.equal(resultState, null);
    assert.equal(verifyResultState, null);
    assert.equal(verifyErrorState, null);
    assert.equal(uploadErrorState, "AI service busy");
    assert.deepEqual(loadingHistory, [true, false]);
  });
});

test("executeAnalyzeUpload leaves result cleared when API response omits valid AI payload", async () => {
  await withMockFormData(async () => {
    let resultState = { verificationId: "stale-uuid", ai: { result: "Real", confidence: 0.05 } };
    let uploadErrorState = null;
    const loadingHistory = [];

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: "jwt-123",
      uploadFn: async () => {
        assert.equal(resultState, null);
        return { data: { error: "Missing AI result" } };
      },
      setLoading: (val) => loadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: (val) => { uploadErrorState = val; },
    });

    assert.equal(resultState, null);
    assert.equal(uploadErrorState, "Missing AI result");
    assert.deepEqual(loadingHistory, [true, false]);
  });
});

test("executeVerifyLookup clears stale verifyResult before lookup and replaces on success", async () => {
  await withMockFormData(async () => {
    let verifyResultState = { verified: true, message: "Old record" };
    let verifyErrorState = "Previous verify error";
    let uploadErrorState = "Previous upload error";
    const verifyingHistory = [];

    await executeVerifyLookup({
      file: VALID_SAMPLE_FILE,
      verifyFn: async () => {
        assert.equal(verifyResultState, null);
        assert.equal(verifyErrorState, null);
        assert.equal(uploadErrorState, null);
        return { data: { verified: false, message: "No record found on blockchain" } };
      },
      setVerifying: (val) => verifyingHistory.push(val),
      setUploadError: (val) => { uploadErrorState = val; },
      setVerifyResult: (val) => { verifyResultState = val; },
      setVerifyError: (val) => { verifyErrorState = val; },
    });

    assert.deepEqual(verifyResultState, {
      verified: false,
      message: "No record found on blockchain",
    });
    assert.equal(verifyErrorState, null);
    assert.equal(uploadErrorState, null);
    assert.deepEqual(verifyingHistory, [true, false]);
  });
});

test("executeVerifyLookup leaves verifyResult cleared when verification request fails", async () => {
  await withMockFormData(async () => {
    let verifyResultState = { verified: true, txHash: `0x${"a".repeat(64)}` };
    let verifyErrorState = null;
    let uploadErrorState = null;
    const verifyingHistory = [];

    await executeVerifyLookup({
      file: VALID_SAMPLE_FILE,
      verifyFn: async () => {
        assert.equal(verifyResultState, null);
        const err = new Error("RPC timeout");
        err.response = { status: 503, data: { error: "Blockchain RPC unreachable" } };
        throw err;
      },
      setVerifying: (val) => verifyingHistory.push(val),
      setUploadError: (val) => { uploadErrorState = val; },
      setVerifyResult: (val) => { verifyResultState = val; },
      setVerifyError: (val) => { verifyErrorState = val; },
    });

    assert.equal(verifyResultState, null);
    assert.equal(verifyErrorState, "Blockchain RPC unreachable");
    assert.equal(uploadErrorState, "Blockchain RPC unreachable");
    assert.deepEqual(verifyingHistory, [true, false]);
  });
});

test("executeAnalyzeUpload handles invalid API payload and 401 unauthorized while resetting loading", async () => {
  await withMockFormData(async () => {
    let resultState = { verificationId: "stale-uuid", ai: { result: "Real", confidence: 0.2 } };
    let uploadErrorState = null;
    const loadingHistory = [];

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: "jwt-123",
      uploadFn: async () => ({ data: null }),
      setLoading: (val) => loadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: (val) => { uploadErrorState = val; },
    });

    assert.equal(resultState, null);
    assert.equal(uploadErrorState, "Upload failed");
    assert.deepEqual(loadingHistory, [true, false]);

    let unauthorizedCalled = false;
    resultState = { verificationId: "stale-uuid-2", ai: { result: "Fake", confidence: 0.8 } };
    const authLoadingHistory = [];

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: "expired-jwt",
      uploadFn: async () => {
        const err = new Error("Unauthorized");
        err.response = { status: 401, data: { error: "Token expired" } };
        throw err;
      },
      setLoading: (val) => authLoadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: () => {},
      onUnauthorized: () => { unauthorizedCalled = true; },
    });

    assert.equal(unauthorizedCalled, true);
    assert.equal(resultState, null);
    assert.deepEqual(authLoadingHistory, [true, false]);
  });
});

test("executeVerifyLookup rejects malformed verification responses and resets verifying", async () => {
  await withMockFormData(async () => {
    let verifyResultState = { verified: true };
    let verifyErrorState = null;
    let uploadErrorState = null;
    const verifyingHistory = [];

    await executeVerifyLookup({
      file: VALID_SAMPLE_FILE,
      verifyFn: async () => ({ data: null }),
      setVerifying: (val) => verifyingHistory.push(val),
      setUploadError: (val) => { uploadErrorState = val; },
      setVerifyResult: (val) => { verifyResultState = val; },
      setVerifyError: (val) => { verifyErrorState = val; },
    });

    assert.equal(verifyResultState, null);
    assert.equal(verifyErrorState, "Invalid verification response received.");
    assert.equal(uploadErrorState, "Invalid verification response received.");
    assert.deepEqual(verifyingHistory, [true, false]);
  });
});

test("getSafePersistenceWarning shows safe text only when dbSynced === false and sanitizes internal errors", () => {
  // Absent or true dbSynced never returns a warning
  assert.equal(getSafePersistenceWarning({ blockchainStatus: "confirmed" }), null);
  assert.equal(
    getSafePersistenceWarning({
      blockchainStatus: "confirmed",
      dbSynced: true,
      persistenceWarning: "Should not appear when synced",
    }),
    null
  );

  // dbSynced: false with safe user-facing message preserves message
  assert.equal(
    getSafePersistenceWarning({
      blockchainStatus: "confirmed",
      dbSynced: false,
      persistenceWarning: "Transaction confirmed on-chain, but database synchronization failed.",
    }),
    "Transaction confirmed on-chain, but database synchronization failed."
  );

  // dbSynced: false without persistenceWarning returns generic safe fallback
  assert.equal(
    getSafePersistenceWarning({ blockchainStatus: "confirmed", dbSynced: false }),
    DEFAULT_PERSISTENCE_WARNING
  );

  // Unsafe SQL, stack traces, or credential strings are suppressed behind safe fallback
  assert.equal(
    getSafePersistenceWarning({
      dbSynced: false,
      persistenceWarning: "UPDATE verifications SET status = failed at query (db/index.js:40:5)",
    }),
    DEFAULT_PERSISTENCE_WARNING
  );
  assert.equal(
    getSafePersistenceWarning({
      dbSynced: false,
      persistenceWarning: "postgresql://user:pass@db.internal:5432/verix ECONNREFUSED",
    }),
    DEFAULT_PERSISTENCE_WARNING
  );
});

test("executeAnalyzeUpload runs guestAnalyzeFn without token and continues gated save/PDF actions cleanly after login", async () => {
  await withMockFormData(async () => {
    let authUploadCalled = false;
    let guestAnalyzeCalled = false;
    let resultState = null;
    let uploadErrorState = null;
    const loadingHistory = [];

    const guestPayload = {
      guest: true,
      temporary: true,
      verificationId: null,
      ai: { result: "Real", confidence: 0.08 },
      hash: "b".repeat(64),
      txHash: null,
      blockchainStatus: "not_recorded",
      guestToken: "signed-guest-token",
    };

    await executeAnalyzeUpload({
      file: VALID_SAMPLE_FILE,
      token: null,
      uploadFn: async () => { authUploadCalled = true; },
      guestAnalyzeFn: async () => {
        guestAnalyzeCalled = true;
        return { data: guestPayload };
      },
      setLoading: (val) => loadingHistory.push(val),
      setResult: (val) => { resultState = val; },
      setUploadError: (val) => { uploadErrorState = val; },
    });

    assert.equal(guestAnalyzeCalled, true);
    assert.equal(authUploadCalled, false);
    assert.equal(uploadErrorState, null);
    assert.deepEqual(resultState, guestPayload);
    assert.deepEqual(loadingHistory, [true, false]);

    // Preserve guest session across auth step
    const sessionMem = new Map();
    const mockSessionStorage = {
      getItem: (k) => (sessionMem.has(k) ? sessionMem.get(k) : null),
      setItem: (k, v) => sessionMem.set(k, String(v)),
      removeItem: (k) => sessionMem.delete(k),
    };
    savePendingGuestSession(
      { result: guestPayload, action: "download_pdf" },
      mockSessionStorage
    );
    const restored = readPendingGuestSession(mockSessionStorage);
    assert.equal(restored?.action, "download_pdf");
    assert.equal(restored?.result?.hash, guestPayload.hash);
    clearPendingGuestSession(mockSessionStorage);
    assert.equal(readPendingGuestSession(mockSessionStorage), null);

    // After authentication, continueAuthenticatedAction saves report & downloads PDF
    let savedToAccount = null;
    let downloadedReport = null;
    const savedResponse = {
      verificationId: "11111111-1111-4111-8111-111111111111",
      ai: { result: "Real", confidence: 0.08 },
      hash: guestPayload.hash,
      txHash: `0x${"c".repeat(64)}`,
      blockchainStatus: "confirmed",
      dbSynced: true,
    };

    await continueAuthenticatedAction({
      pendingAction: "download_pdf",
      result: guestPayload,
      token: "new-user-jwt",
      saveReportFn: async (gToken, uToken) => {
        assert.equal(gToken, "signed-guest-token");
        assert.equal(uToken, "new-user-jwt");
        return { data: savedResponse };
      },
      onSavedResult: (saved) => { savedToAccount = saved; },
      onDownloadPdf: async (saved) => { downloadedReport = saved; },
    });

    assert.deepEqual(savedToAccount, savedResponse);
    assert.deepEqual(downloadedReport, savedResponse);
  });
});
