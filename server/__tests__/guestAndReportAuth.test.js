import { describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.DATABASE_URL ??= "postgresql://fakeuser:fakepass@localhost:5432/fakedb_test";
process.env.JWT_SECRET ??= "unit-test-secret-key-do-not-use-in-prod";

const {
  createGuestAnalyzeHandler,
  createSaveReportHandler,
  createGetReportHandler,
} = await import("../controllers/uploadController.js");
const { getOwnedReport } = await import("../services/historyService.js");
const { BlockchainServiceError } = await import("../services/blockchainService.js");
const { prepareImageForAI } = await import("../services/imagePrepareService.js");
const authMiddleware = (await import("../middleware/authMiddleware.js")).default;
const uploadRoutes = (await import("../routes/uploadRoutes.js")).default;
const reportRoutes = (await import("../routes/reportRoutes.js")).default;
const historyRoute = (await import("../routes/history.js")).default;

const SAMPLE_HASH = "a".repeat(64);
const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";
const VALID_TX_HASH = `0x${"cd".repeat(32)}`;

function makeReqRes({ user = null, file = null, body = {}, params = {}, headers = {} } = {}) {
  const req = { user, file, body, params, headers, ip: "198.51.100.5" };
  let statusCode = 200;
  let resBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(data) { resBody = data; return this; },
  };
  return { req, res, getResult: () => ({ status: statusCode, body: resBody }) };
}

describe("Guest analysis & private account-based report security", () => {
  it("guest analysis returns AI + SHA-256 result with guestToken without DB or blockchain writes", async () => {
    let savedToDb = false;
    let submittedToChain = false;

    const handler = createGuestAnalyzeHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.87 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => { savedToDb = true; return SAMPLE_UUID; },
      submitToBlockchain: async () => { submittedToChain = true; },
    });

    const { req, res, getResult } = makeReqRes({
      file: { originalname: "sample.png", mimetype: "image/png", buffer: Buffer.from("img-bytes") },
    });

    await handler(req, res);
    const out = getResult();

    assert.equal(out.status, 200);
    assert.equal(out.body.guest, true);
    assert.equal(out.body.temporary, true);
    assert.equal(out.body.verificationId, null);
    assert.equal(out.body.txHash, null);
    assert.equal(out.body.blockchainStatus, "not_recorded");
    assert.deepEqual(out.body.ai, { result: "Fake", confidence: 0.87 });
    assert.equal(out.body.hash, SAMPLE_HASH);
    assert.equal(typeof out.body.guestToken, "string");
    assert.equal(savedToDb, false, "guest analysis must NOT insert permanent DB history");
    assert.equal(submittedToChain, false, "guest analysis must NOT submit blockchain tx");
  });

  it("guest analysis rejects missing files cleanly and never leaks provider credentials on error", async () => {
    const handler = createGuestAnalyzeHandler({
      detectDeepfake: async () => {
        const err = new Error("Upstream failed: user=secret123");
        err.code = "PROVIDER_ERROR";
        err.status = 503;
        throw err;
      },
    });

    const noFile = makeReqRes({});
    await handler(noFile.req, noFile.res);
    assert.equal(noFile.getResult().status, 400);
    assert.equal(noFile.getResult().body.error, "No file uploaded");

    const aiErr = makeReqRes({
      file: { originalname: "x.png", mimetype: "image/png", buffer: Buffer.from("bytes") },
    });
    await handler(aiErr.req, aiErr.res);
    assert.equal(aiErr.getResult().status, 503);
    assert.equal(aiErr.getResult().body.error, "AI service temporarily unavailable.");
    assert.ok(!aiErr.getResult().body.error.includes("secret123"));
  });

  it("saving a guest analysis requires auth, rejects forged/tampered/wrong-type tokens, and saves strictly for req.user.id", async () => {
    const guestHandler = createGuestAnalyzeHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.12 }),
      generateHash: () => SAMPLE_HASH,
    });
    const guestCall = makeReqRes({
      file: { originalname: "photo.jpg", mimetype: "image/jpeg", buffer: Buffer.from("raw") },
    });
    await guestHandler(guestCall.req, guestCall.res);
    const { guestToken } = guestCall.getResult().body;

    let savedRecord = null;
    const saveHandler = createSaveReportHandler({
      saveHistory: async (entry) => {
        savedRecord = entry;
        return SAMPLE_UUID;
      },
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async () => {},
    });

    // Unauthenticated call -> 401
    const unauth = makeReqRes({ user: null, body: { guestToken } });
    await saveHandler(unauth.req, unauth.res);
    assert.equal(unauth.getResult().status, 401);
    assert.equal(savedRecord, null);

    // Forged signature -> 403
    const forgedToken = jwt.sign(
      { type: "guest_analysis", hash: SAMPLE_HASH, result: "Real", confidence: 0.01 },
      "wrong-signing-key"
    );
    const forgedCall = makeReqRes({ user: { id: 77 }, body: { guestToken: forgedToken } });
    await saveHandler(forgedCall.req, forgedCall.res);
    assert.equal(forgedCall.getResult().status, 403);
    assert.equal(savedRecord, null);

    // Standard login JWT masquerading as guestToken -> rejected 403
    const userLoginToken = jwt.sign({ userId: 77 }, process.env.JWT_SECRET);
    const wrongTypeCall = makeReqRes({ user: { id: 77 }, body: { guestToken: userLoginToken } });
    await saveHandler(wrongTypeCall.req, wrongTypeCall.res);
    assert.equal(wrongTypeCall.getResult().status, 403);
    assert.equal(savedRecord, null);

    // Valid server-signed guestToken with authenticated User 77 -> saves & anchors under User 77
    const validSave = makeReqRes({ user: { id: 77 }, body: { guestToken } });
    await saveHandler(validSave.req, validSave.res);
    assert.equal(validSave.getResult().status, 201);
    assert.equal(validSave.getResult().body.verificationId, SAMPLE_UUID);
    assert.equal(validSave.getResult().body.blockchainStatus, "confirmed");
    assert.equal(validSave.getResult().body.txHash, VALID_TX_HASH);
    assert.equal(savedRecord.userId, 77);
    assert.equal(savedRecord.hash, SAMPLE_HASH);
    assert.equal(savedRecord.result, "Real");
  });

  it("saveReport never fabricates confirmed blockchain status when chain fails or times out", async () => {
    const guestToken = jwt.sign(
      { type: "guest_analysis", hash: SAMPLE_HASH, result: "Fake", confidence: 0.91 },
      process.env.JWT_SECRET
    );

    const failedChainSave = createSaveReportHandler({
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => {
        throw new BlockchainServiceError("INSUFFICIENT_FUNDS", "Zero balance", { txHash: null });
      },
      updateBlockchainStatus: async () => {},
    });

    const call = makeReqRes({ user: { id: 12 }, body: { guestToken } });
    await failedChainSave(call.req, call.res);
    assert.equal(call.getResult().status, 201);
    assert.equal(call.getResult().body.blockchainStatus, "failed");
    assert.equal(call.getResult().body.txHash, null);
  });

  it("private report access enforces auth, UUID syntax, and strict per-user ownership isolation", async () => {
    const records = new Map([
      [
        SAMPLE_UUID,
        {
          verificationId: SAMPLE_UUID,
          userId: 101,
          hash: SAMPLE_HASH,
          result: "Real",
          confidence: "0.0500",
          verifiedAt: "2026-12-08T12:00:00.000Z",
          txHash: VALID_TX_HASH,
          blockchainStatus: "confirmed",
        },
      ],
    ]);

    const executedQueries = [];
    const mockQuery = async (sql, params) => {
      executedQueries.push({ sql, params });
      const [verificationId, userId] = params;
      const row = records.get(verificationId);
      if (!row || row.userId !== userId) {
        return { rows: [] };
      }
      return { rows: [row] };
    };

    const handler = createGetReportHandler({
      getOwnedReport: (id, uid) => getOwnedReport(id, uid, mockQuery),
    });

    // Unauthenticated -> 401
    const unauth = makeReqRes({ user: null, params: { verificationId: SAMPLE_UUID } });
    await handler(unauth.req, unauth.res);
    assert.equal(unauth.getResult().status, 401);

    // Invalid UUID -> 400
    const badId = makeReqRes({ user: { id: 101 }, params: { verificationId: "not-a-uuid" } });
    await handler(badId.req, badId.res);
    assert.equal(badId.getResult().status, 400);

    // Cross-user access (User 202 trying to read User 101's report) -> 404
    const crossUser = makeReqRes({ user: { id: 202 }, params: { verificationId: SAMPLE_UUID } });
    await handler(crossUser.req, crossUser.res);
    assert.equal(crossUser.getResult().status, 404);
    assert.equal(crossUser.getResult().body.error, "Report not found");

    // Owner access (User 101) -> 200
    const ownerCall = makeReqRes({ user: { id: 101 }, params: { verificationId: SAMPLE_UUID } });
    await handler(ownerCall.req, ownerCall.res);
    assert.equal(ownerCall.getResult().status, 200);
    assert.equal(ownerCall.getResult().body.owned, true);
    assert.equal(ownerCall.getResult().body.verificationId, SAMPLE_UUID);
    assert.equal(ownerCall.getResult().body.blockchainStatus, "confirmed");
    assert.match(executedQueries[0].sql, /WHERE verification_id = \$1\s+AND user_id = \$2/);
  });

  it("route middleware protects /upload, /history, /reports/save, and /reports/:verificationId with authMiddleware while rate-limiting /analyze/guest", () => {
    const findLayer = (router, path, method) =>
      router.stack.find(
        (l) => l.route && l.route.path === path && l.route.methods[method]
      );

    const uploadLayer = findLayer(uploadRoutes, "/upload", "post");
    assert.ok(uploadLayer);
    assert.equal(uploadLayer.route.stack[0].handle, authMiddleware);

    const guestLayer = findLayer(uploadRoutes, "/analyze/guest", "post");
    assert.ok(guestLayer);
    assert.notEqual(guestLayer.route.stack[0].handle, authMiddleware);
    assert.ok(guestLayer.route.stack.length >= 3, "guest route must include limiter + multer + controller");

    const saveLayer = findLayer(reportRoutes, "/reports/save", "post");
    assert.ok(saveLayer);
    assert.equal(saveLayer.route.stack[0].handle, authMiddleware);

    const getReportLayer = findLayer(reportRoutes, "/reports/:verificationId", "get");
    assert.ok(getReportLayer);
    assert.equal(getReportLayer.route.stack[0].handle, authMiddleware);

    const historyLayer = findLayer(historyRoute, "/history", "get");
    assert.ok(historyLayer);
    assert.equal(historyLayer.route.stack[0].handle, authMiddleware);
  });

  it("saveReport prevents duplicate DB/blockchain writes on replay, concurrent in-flight calls, and cross-user token theft", async () => {
    const guestHandler = createGuestAnalyzeHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.89 }),
      generateHash: () => SAMPLE_HASH,
    });
    const gCall = makeReqRes({
      file: { originalname: "img.png", mimetype: "image/png", buffer: Buffer.from("img") },
    });
    await guestHandler(gCall.req, gCall.res);
    const { guestToken } = gCall.getResult().body;

    let dbInserts = 0;
    let chainCalls = 0;
    let releaseSaveHistory;
    const saveHandler = createSaveReportHandler({
      saveHistory: async () => {
        dbInserts += 1;
        await new Promise((resolve) => { releaseSaveHistory = resolve; });
        return SAMPLE_UUID;
      },
      submitToBlockchain: async () => {
        chainCalls += 1;
        return { hash: VALID_TX_HASH };
      },
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async () => {},
    });

    // First call enters in-flight state
    const first = makeReqRes({ user: { id: 77 }, body: { guestToken } });
    const firstPromise = saveHandler(first.req, first.res);
    await new Promise((r) => setTimeout(r, 15));

    // Concurrent same-user retry while in_flight -> 409
    const concurrentSame = makeReqRes({ user: { id: 77 }, body: { guestToken } });
    await saveHandler(concurrentSame.req, concurrentSame.res);
    assert.equal(concurrentSame.getResult().status, 409);
    assert.match(concurrentSame.getResult().body.error, /already being saved/i);

    // Concurrent other-user replay -> 403
    const otherUser = makeReqRes({ user: { id: 88 }, body: { guestToken } });
    await saveHandler(otherUser.req, otherUser.res);
    assert.equal(otherUser.getResult().status, 403);

    // Finish first save
    releaseSaveHistory();
    await firstPromise;
    assert.equal(first.getResult().status, 201);
    assert.equal(dbInserts, 1);
    assert.equal(chainCalls, 1);

    // Sequential replay after save -> 409 and zero extra DB/blockchain writes
    const postSaveReplay = makeReqRes({ user: { id: 77 }, body: { guestToken } });
    await saveHandler(postSaveReplay.req, postSaveReplay.res);
    assert.equal(postSaveReplay.getResult().status, 409);
    assert.match(postSaveReplay.getResult().body.error, /already been saved/i);
    assert.equal(dbInserts, 1);
    assert.equal(chainCalls, 1);
  });

  it("saveReport releases in-flight lock if saveHistory fails before inserting, and rejects invalid/expired claims", async () => {
    const validToken = jwt.sign(
      { jti: "retry-jti-1", type: "guest_analysis", hash: SAMPLE_HASH, result: "Real", confidence: 0.2 },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: "30m" }
    );

    let failFirst = true;
    const handler = createSaveReportHandler({
      saveHistory: async () => {
        if (failFirst) {
          failFirst = false;
          throw new Error("Transient DB error");
        }
        return SAMPLE_UUID;
      },
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async () => {},
    });

    const failed = makeReqRes({ user: { id: 10 }, body: { guestToken: validToken } });
    await handler(failed.req, failed.res);
    assert.equal(failed.getResult().status, 500);

    // Retry succeeds after transient failure before persistence
    const retried = makeReqRes({ user: { id: 10 }, body: { guestToken: validToken } });
    await handler(retried.req, retried.res);
    assert.equal(retried.getResult().status, 201);

    // Expired & malformed claims rejected 403
    const expiredToken = jwt.sign(
      { jti: "exp-1", type: "guest_analysis", hash: SAMPLE_HASH, result: "Real", confidence: 0.2, exp: 1 },
      process.env.JWT_SECRET
    );
    const badResultToken = jwt.sign(
      { jti: "bad-1", type: "guest_analysis", hash: SAMPLE_HASH, result: "Unknown", confidence: 0.2 },
      process.env.JWT_SECRET
    );
    const badConfToken = jwt.sign(
      { jti: "bad-2", type: "guest_analysis", hash: SAMPLE_HASH, result: "Real", confidence: 1.5 },
      process.env.JWT_SECRET
    );

    for (const tok of [expiredToken, badResultToken, badConfToken]) {
      const c = makeReqRes({ user: { id: 10 }, body: { guestToken: tok } });
      await handler(c.req, c.res);
      assert.equal(c.getResult().status, 403);
    }
  });

  it("prepareImageForAI rejects spoofed SVG vector content labeled as image/png before calling AI provider", async () => {
    const svgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>');
    await assert.rejects(
      () => prepareImageForAI(svgBuffer, "image/png"),
      (err) => err?.code === "INVALID_MEDIA"
    );
  });
});
