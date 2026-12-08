import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createVerifyHandler } from "../controllers/verifyController.js";
import { verifyFromBlockchain } from "../services/blockchainService.js";

function makeReqRes(file) {
  const req = { file };
  let statusCode = 200;
  let body = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; },
  };
  return { req, res, getResult: () => ({ status: statusCode, body }) };
}

describe("verifyController — read-only verification & safe failure separation", () => {
  it("returns 400 when no file or empty buffer is provided", async () => {
    const handler = createVerifyHandler({ verifyFromBlockchain: async () => null });

    const missing = makeReqRes(null);
    await handler(missing.req, missing.res);
    assert.equal(missing.getResult().status, 400);

    const empty = makeReqRes({ buffer: Buffer.alloc(0) });
    await handler(empty.req, empty.res);
    assert.equal(empty.getResult().status, 400);
  });

  it("returns verified: true with stored result when hash exists on-chain", async () => {
    const handler = createVerifyHandler({
      verifyFromBlockchain: async () => "Real",
    });

    const { req, res, getResult } = makeReqRes({ buffer: Buffer.from("sample-bytes") });
    await handler(req, res);
    assert.equal(getResult().status, 200);
    assert.deepEqual(getResult().body, { verified: true, result: "Real" });
  });

  it("returns verified: false when contract genuinely reports no record", async () => {
    const handler = createVerifyHandler({
      verifyFromBlockchain: async () => null,
    });

    const { req, res, getResult } = makeReqRes({ buffer: Buffer.from("unseen-bytes") });
    await handler(req, res);
    assert.equal(getResult().status, 200);
    assert.deepEqual(getResult().body, {
      verified: false,
      message: "No record found on blockchain",
    });
  });

  it("works end-to-end without PRIVATE_KEY and maps RPC/config failures to 503 without leaking details", async () => {
    const handlerWithRealService = createVerifyHandler({
      verifyFromBlockchain: (hash) =>
        verifyFromBlockchain(hash, {
          env: {
            RPC_URL: "https://sepolia.secret-provider.invalid/v3/my-secret-api-key",
            CONTRACT_ADDRESS: "0x1111111111111111111111111111111111111111",
          },
          createProvider: () => ({
            getNetwork: async () => ({ chainId: 11155111n }),
            getCode: async () => "0x6080",
            destroy: () => {},
          }),
          createReadContract: () => ({
            verifyMedia: async () => "Fake",
          }),
        }),
    });

    const okCall = makeReqRes({ buffer: Buffer.from("verify-me") });
    await handlerWithRealService(okCall.req, okCall.res);
    assert.equal(okCall.getResult().status, 200);
    assert.deepEqual(okCall.getResult().body, { verified: true, result: "Fake" });

    const rpcFailHandler = createVerifyHandler({
      verifyFromBlockchain: (hash) =>
        verifyFromBlockchain(hash, {
          env: {
            RPC_URL: "https://sepolia.secret-provider.invalid/v3/my-secret-api-key",
            CONTRACT_ADDRESS: "0x1111111111111111111111111111111111111111",
          },
          createProvider: () => ({
            getNetwork: async () => {
              throw new Error("connect ECONNREFUSED https://sepolia.secret-provider.invalid/v3/my-secret-api-key");
            },
            destroy: () => {},
          }),
        }),
    });

    const failCall = makeReqRes({ buffer: Buffer.from("verify-me") });
    await rpcFailHandler(failCall.req, failCall.res);
    const r = failCall.getResult();
    assert.equal(r.status, 503);
    assert.equal(r.body.error, "Blockchain verification service is temporarily unavailable.");
    assert.equal(r.body.details, undefined);
    assert.ok(!JSON.stringify(r.body).includes("my-secret-api-key"));
  });

  it("maps invalid contract configuration to 503 and unexpected internal errors to safe 500", async () => {
    const badConfigHandler = createVerifyHandler({
      verifyFromBlockchain: (hash) =>
        verifyFromBlockchain(hash, {
          env: { RPC_URL: "https://rpc.example", CONTRACT_ADDRESS: "invalid-address" },
        }),
    });

    const badCfg = makeReqRes({ buffer: Buffer.from("verify-me") });
    await badConfigHandler(badCfg.req, badCfg.res);
    assert.equal(badCfg.getResult().status, 503);
    assert.equal(badCfg.getResult().body.details, undefined);

    const internalErrHandler = createVerifyHandler({
      generateHash: () => {
        throw new Error("internal sensitive message");
      },
    });
    const crashed = makeReqRes({ buffer: Buffer.from("verify-me") });
    await internalErrHandler(crashed.req, crashed.res);
    assert.equal(crashed.getResult().status, 500);
    assert.deepEqual(crashed.getResult().body, { error: "Verification failed" });
  });
});
