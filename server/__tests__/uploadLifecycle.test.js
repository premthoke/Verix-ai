import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";

process.env.DATABASE_URL ??= "postgresql://fakeuser:fakepass@localhost:5432/fakedb_test";

const { createUploadHandler } = await import("../controllers/uploadController.js");
const {
  BlockchainServiceError,
  EXPECTED_CHAIN_ID,
  _resetBlockchainStateForTests,
  submitToBlockchain,
  waitForTransactionConfirmation,
} = await import("../services/blockchainService.js");
const {
  persistLateTxHash,
  finalizeLateConfirmation,
  finalizeLateRevert,
} = await import("../services/historyService.js");

const SAMPLE_RPC = "https://sepolia.example-rpc.invalid/v3/test";
const SAMPLE_CONTRACT = "0x1111111111111111111111111111111111111111";
const SYNTHETIC_KEY = `0x${"22".repeat(32)}`;
const SYNTHETIC_OWNER = new ethers.Wallet(SYNTHETIC_KEY).address;

function makeReqRes(userId = 42, fileBytes = Buffer.from("fake-image-bytes")) {
  const req = {
    user: { id: userId },
    file: fileBytes
      ? { originalname: "test.png", mimetype: "image/png", buffer: fileBytes }
      : null,
  };
  let statusCode = 200;
  let body = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; },
  };
  return { req, res, getResult: () => ({ status: statusCode, body }) };
}

const VALID_TX_HASH = `0x${"ab".repeat(32)}`;
const SAMPLE_HASH = "f".repeat(64);
const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";

describe("uploadController — end-to-end lifecycle & DB/blockchain consistency", () => {
  it("aborts cleanly on AI failure without saving DB history or calling blockchain", async () => {
    let saved = false;
    let submitted = false;
    const handler = createUploadHandler({
      detectDeepfake: async () => {
        const err = new Error("Sightengine timed out");
        err.code = "TIMEOUT";
        throw err;
      },
      saveHistory: async () => { saved = true; return SAMPLE_UUID; },
      submitToBlockchain: async () => { submitted = true; },
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    assert.equal(getResult().status, 503);
    assert.equal(saved, false);
    assert.equal(submitted, false);
  });

  it("aborts before blockchain submission if initial DB INSERT fails", async () => {
    let submitted = false;
    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.04 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => { throw new Error("DB connection lost"); },
      submitToBlockchain: async () => { submitted = true; },
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    assert.equal(getResult().status, 500);
    assert.equal(getResult().body.error, "Upload failed");
    assert.equal(submitted, false);
  });

  it("persists pending txHash immediately upon broadcast, then updates confirmed", async () => {
    const statusTransitions = [];
    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.03 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => {
        statusTransitions.push({ stage: "insert", txHash: null, status: "pending" });
        return SAMPLE_UUID;
      },
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async (tx) => {
        // Pending txHash must already be recorded before confirmation completes
        assert.deepEqual(statusTransitions[1], {
          stage: "update",
          verificationId: SAMPLE_UUID,
          txHash: VALID_TX_HASH,
          status: "pending",
        });
        assert.equal(tx.hash, VALID_TX_HASH);
        return { status: 1 };
      },
      updateBlockchainStatus: async (verificationId, txHash, status) => {
        statusTransitions.push({ stage: "update", verificationId, txHash, status });
      },
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    const out = getResult();
    assert.equal(out.status, 200);
    assert.deepEqual(out.body, {
      verificationId: SAMPLE_UUID,
      ai: { result: "Real", confidence: 0.03 },
      hash: SAMPLE_HASH,
      txHash: VALID_TX_HASH,
      blockchainStatus: "confirmed",
      dbSynced: true,
    });
    assert.deepEqual(statusTransitions.map((s) => s.status), ["pending", "pending", "confirmed"]);
  });

  it("marks failed with txHash: null when submission throws before broadcast", async () => {
    const updates = [];
    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.91 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => {
        throw new BlockchainServiceError("INSUFFICIENT_FUNDS", "Zero SepoliaETH", {
          txHash: null,
        });
      },
      updateBlockchainStatus: async (id, txHash, status) => {
        updates.push({ id, txHash, status });
      },
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    const out = getResult();
    assert.equal(out.status, 200);
    assert.equal(out.body.txHash, null);
    assert.equal(out.body.blockchainStatus, "failed");
    assert.deepEqual(updates, [{ id: SAMPLE_UUID, txHash: null, status: "failed" }]);
  });

  it("preserves known txHash when confirmation definitively fails after broadcast", async () => {
    const updates = [];
    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.88 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async () => {
        throw new BlockchainServiceError("TX_CONFIRMATION_FAILED", "Reverted", {
          txHash: VALID_TX_HASH,
        });
      },
      updateBlockchainStatus: async (id, txHash, status) => {
        updates.push({ id, txHash, status });
      },
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    const out = getResult();
    assert.equal(out.status, 200);
    assert.equal(out.body.txHash, VALID_TX_HASH);
    assert.equal(out.body.blockchainStatus, "failed");
    assert.deepEqual(updates, [
      { id: SAMPLE_UUID, txHash: VALID_TX_HASH, status: "pending" },
      { id: SAMPLE_UUID, txHash: VALID_TX_HASH, status: "failed" },
    ]);
  });

  it("keeps pending (never confirmed or failed, and never resubmits) on uncertain submission or confirmation timeout", async () => {
    let submitCalls = 0;
    const submitTimeoutUpdates = [];
    const uncertainSubmitHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.1 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => {
        submitCalls += 1;
        throw new BlockchainServiceError("TX_SUBMISSION_UNCERTAIN", "RPC timed out", {
          uncertain: true,
          txHash: null,
        });
      },
      updateBlockchainStatus: async (id, txHash, status) => {
        submitTimeoutUpdates.push({ id, txHash, status });
      },
    });

    const r1 = makeReqRes();
    await uncertainSubmitHandler(r1.req, r1.res);
    assert.equal(submitCalls, 1, "must NOT auto-resubmit after ambiguous timeout");
    assert.equal(r1.getResult().body.txHash, null);
    assert.equal(r1.getResult().body.blockchainStatus, "pending");
    assert.deepEqual(submitTimeoutUpdates, [{ id: SAMPLE_UUID, txHash: null, status: "pending" }]);

    const confirmTimeoutUpdates = [];
    const uncertainConfirmHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.1 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async () => {
        throw new BlockchainServiceError("TX_CONFIRMATION_UNCERTAIN", "Wait timed out", {
          uncertain: true,
          txHash: VALID_TX_HASH,
        });
      },
      updateBlockchainStatus: async (id, txHash, status) => {
        confirmTimeoutUpdates.push({ id, txHash, status });
      },
    });

    const r2 = makeReqRes();
    await uncertainConfirmHandler(r2.req, r2.res);
    assert.equal(r2.getResult().body.txHash, VALID_TX_HASH);
    assert.equal(r2.getResult().body.blockchainStatus, "pending");
    assert.deepEqual(confirmTimeoutUpdates, [
      { id: SAMPLE_UUID, txHash: VALID_TX_HASH, status: "pending" },
      { id: SAMPLE_UUID, txHash: VALID_TX_HASH, status: "pending" },
    ]);
  });

  it("Case 12a: pending DB succeeds + confirmed DB fails -> truthful dbSynced: false and txHash retained", async () => {
    let submitCalls = 0;
    const dbRow = { verificationId: SAMPLE_UUID, txHash: null, blockchainStatus: null };
    const capturedLogs = [];
    const origError = console.error;
    console.error = (...args) => capturedLogs.push(args.join(" "));

    try {
      const handler = createUploadHandler({
        detectDeepfake: async () => ({ result: "Real", confidence: 0.05 }),
        generateHash: () => SAMPLE_HASH,
        saveHistory: async () => {
          dbRow.blockchainStatus = "pending";
          return SAMPLE_UUID;
        },
        submitToBlockchain: async () => {
          submitCalls += 1;
          return { hash: VALID_TX_HASH };
        },
        waitForTransactionConfirmation: async () => ({ status: 1 }),
        updateBlockchainStatus: async (_id, txHash, status) => {
          if (status === "pending") {
            dbRow.txHash = txHash ?? dbRow.txHash;
            dbRow.blockchainStatus = status;
            return;
          }
          throw new Error("DB connection reset during confirmed update");
        },
      });

      const { req, res, getResult } = makeReqRes();
      await handler(req, res);

      const out = getResult();
      assert.equal(submitCalls, 1, "must never resubmit when DB update fails");
      assert.equal(out.status, 200);
      assert.equal(out.body.blockchainStatus, "confirmed");
      assert.equal(out.body.txHash, VALID_TX_HASH);
      assert.equal(out.body.dbSynced, false, "response must NOT claim DB sync succeeded");
      assert.ok(typeof out.body.persistenceWarning === "string" && out.body.persistenceWarning.length > 0);
      assert.equal(dbRow.txHash, VALID_TX_HASH, "persisted txHash must never be overwritten with null");
      assert.equal(dbRow.blockchainStatus, "pending", "DB row stays pending because confirmed write failed");
      assert.ok(
        capturedLogs.some((line) => line.includes("Failed to update confirmed blockchain status")),
        "must log the secondary DB persistence failure explicitly"
      );
    } finally {
      console.error = origError;
    }
  });

  it("Case 12b: initial pending DB fails + tx confirms later (with ongoing DB outage -> dbSynced: false; with recovery -> dbSynced: true)", async () => {
    let submitCalls = 0;
    const dbRow = { verificationId: SAMPLE_UUID, txHash: null, blockchainStatus: "pending" };

    // Outage persists across both pending and confirmed updates
    const outageHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.92 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => {
        submitCalls += 1;
        return { hash: VALID_TX_HASH };
      },
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async () => {
        throw new Error("DB offline after broadcast");
      },
    });

    const r1 = makeReqRes();
    await outageHandler(r1.req, r1.res);
    assert.equal(submitCalls, 1);
    assert.equal(r1.getResult().body.blockchainStatus, "confirmed");
    assert.equal(r1.getResult().body.txHash, VALID_TX_HASH);
    assert.equal(r1.getResult().body.dbSynced, false);
    assert.ok(r1.getResult().body.persistenceWarning);
    assert.equal(dbRow.blockchainStatus, "pending");

    // Transient initial pending failure followed by successful confirmed DB sync
    const recoverHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.1 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async () => ({ hash: VALID_TX_HASH }),
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async (_id, txHash, status) => {
        if (status === "pending") {
          throw new Error("Transient DB blip on pending");
        }
        dbRow.txHash = txHash ?? dbRow.txHash;
        dbRow.blockchainStatus = status;
      },
    });

    const r2 = makeReqRes();
    await recoverHandler(r2.req, r2.res);
    assert.equal(r2.getResult().body.blockchainStatus, "confirmed");
    assert.equal(r2.getResult().body.txHash, VALID_TX_HASH);
    assert.equal(r2.getResult().body.dbSynced, true);
    assert.equal(r2.getResult().body.persistenceWarning, undefined);
    assert.deepEqual(dbRow, {
      verificationId: SAMPLE_UUID,
      txHash: VALID_TX_HASH,
      blockchainStatus: "confirmed",
    });
  });

  it("Late reconciliation: wires persistLateTxHash + finalizeLateConfirmation/Revert conditionally for matching pending row", async () => {
    const table = new Map([
      [SAMPLE_UUID, { txHash: null, blockchainStatus: "pending" }],
      ["other-uuid", { txHash: null, blockchainStatus: "confirmed" }],
    ]);

    const persistLateTxHashMock = async (id, txHash) => {
      const row = table.get(id);
      if (!row || row.blockchainStatus !== "pending") return 0;
      row.txHash = row.txHash ?? txHash;
      return 1;
    };
    const finalizeLateConfirmationMock = async (id, txHash) => {
      const row = table.get(id);
      if (!row || row.blockchainStatus !== "pending") return 0;
      if (row.txHash !== null && row.txHash !== txHash) return 0;
      row.txHash = row.txHash ?? txHash;
      row.blockchainStatus = "confirmed";
      return 1;
    };

    let capturedOnLateBroadcast;
    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.02 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      submitToBlockchain: async (_hash, _res, opts) => {
        capturedOnLateBroadcast = opts.onLateBroadcast;
        throw new BlockchainServiceError("TX_SUBMISSION_UNCERTAIN", "Timed out", {
          uncertain: true,
          txHash: null,
        });
      },
      waitForTransactionConfirmation: async () => ({ status: 1 }),
      updateBlockchainStatus: async (id, txHash, status) => {
        const row = table.get(id);
        row.txHash = txHash ?? row.txHash;
        row.blockchainStatus = status;
      },
      persistLateTxHash: persistLateTxHashMock,
      finalizeLateConfirmation: finalizeLateConfirmationMock,
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    // Initial HTTP response returns promptly with pending and null txHash
    assert.equal(getResult().body.blockchainStatus, "pending");
    assert.equal(getResult().body.txHash, null);
    assert.equal(getResult().body.dbSynced, true);

    // Trigger late broadcast resolution
    await capturedOnLateBroadcast({ hash: VALID_TX_HASH });
    assert.deepEqual(table.get(SAMPLE_UUID), {
      txHash: VALID_TX_HASH,
      blockchainStatus: "confirmed",
    });
    // Guarded conditional updates must NOT affect confirmed or unrelated rows
    assert.equal(await persistLateTxHashMock(SAMPLE_UUID, "0x" + "99".repeat(32)), 0);
    assert.equal(await persistLateTxHashMock("other-uuid", VALID_TX_HASH), 0);
    assert.equal(await finalizeLateConfirmationMock("other-uuid", VALID_TX_HASH), 0);
    assert.equal(table.get(SAMPLE_UUID).txHash, VALID_TX_HASH);
  });

  it("historyService conditional SQL helpers enforce pending status, verificationId, and matching tx_hash", async () => {
    const queries = [];
    const mockQuery = async (sql, params) => {
      queries.push({ sql, params });
      return { rowCount: 0 };
    };

    assert.equal(await persistLateTxHash(SAMPLE_UUID, VALID_TX_HASH, mockQuery), 0);
    assert.match(queries[0].sql, /COALESCE\(\$1,\s*tx_hash\)/);
    assert.match(queries[0].sql, /WHERE verification_id = \$2\s+AND blockchain_status = 'pending'/);
    assert.deepEqual(queries[0].params, [VALID_TX_HASH, SAMPLE_UUID]);

    assert.equal(await finalizeLateConfirmation(SAMPLE_UUID, VALID_TX_HASH, mockQuery), 0);
    assert.match(queries[1].sql, /blockchain_status = 'confirmed'/);
    assert.match(queries[1].sql, /AND \(tx_hash IS NULL OR tx_hash = \$1\)/);

    assert.equal(await finalizeLateRevert(SAMPLE_UUID, VALID_TX_HASH, mockQuery), 0);
    assert.match(queries[2].sql, /blockchain_status = 'failed'/);
    assert.match(queries[2].sql, /AND \(tx_hash IS NULL OR tx_hash = \$1\)/);
  });

  it("End-to-end late broadcast reconciliation: persists hash, confirms once, honors revert/uncertain/terminal guards, and destroys provider AFTER deferred confirmation+callback", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    const table = new Map([
      [SAMPLE_UUID, { txHash: null, blockchainStatus: "pending" }],
      ["other-uuid", { txHash: null, blockchainStatus: "pending" }],
      ["terminal-uuid", { txHash: "0x" + "77".repeat(32), blockchainStatus: "confirmed" }],
    ]);
    const persistMock = async (id, txHash) => {
      const row = table.get(id);
      if (!row || row.blockchainStatus !== "pending") return 0;
      row.txHash = row.txHash ?? txHash;
      return 1;
    };
    const confirmMock = async (id, txHash) => {
      const row = table.get(id);
      if (!row || row.blockchainStatus !== "pending") return 0;
      if (row.txHash !== null && row.txHash !== txHash) return 0;
      row.txHash = row.txHash ?? txHash;
      row.blockchainStatus = "confirmed";
      return 1;
    };
    const revertMock = async (id, txHash) => {
      const row = table.get(id);
      if (!row || row.blockchainStatus !== "pending") return 0;
      if (row.txHash !== null && row.txHash !== txHash) return 0;
      row.txHash = row.txHash ?? txHash;
      row.blockchainStatus = "failed";
      return 1;
    };

    // Scenario A: broadcast times out -> lateTx resolves -> confirmation ALSO times out -> receipt arrives later!
    // Must persist hash, start wait() exactly once, wait for DB callback, and destroy provider STRICTLY AFTER callback.
    let resolveLateBroadcast;
    let resolveDeferredWait;
    let waitCalls = 0;
    let submitCalls = 0;
    const events = [];

    const mockProvider = {
      getNetwork: async () => ({ chainId: EXPECTED_CHAIN_ID }),
      getCode: async () => "0x60806040",
      getBalance: async () => 10_000_000_000_000_000n,
      getFeeData: async () => ({ maxFeePerGas: 1_000_000_000n, gasPrice: 1_000_000_000n }),
      destroy: () => events.push("provider:destroy"),
    };

    const handler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.05 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => SAMPLE_UUID,
      updateBlockchainStatus: async (id, txHash, status) => {
        const row = table.get(id);
        row.txHash = txHash ?? row.txHash;
        row.blockchainStatus = status;
      },
      persistLateTxHash: async (id, txHash) => {
        events.push(`persist:${id}:${txHash}`);
        return persistMock(id, txHash);
      },
      finalizeLateConfirmation: async (id, txHash) => {
        await new Promise((r) => setTimeout(r, 15));
        events.push(`finalize-confirm:${id}`);
        return confirmMock(id, txHash);
      },
      finalizeLateRevert: revertMock,
      submitToBlockchain: (h, res, opts) => {
        submitCalls += 1;
        return submitToBlockchain(h, res, {
          env,
          submitTimeoutMs: 15,
          queueHoldTimeoutMs: 200,
          createProvider: () => mockProvider,
          createWriteContract: () => ({
            owner: async () => SYNTHETIC_OWNER,
            storeMedia: Object.assign(
              () => new Promise((resolve) => { resolveLateBroadcast = resolve; }),
              { estimateGas: async () => 50_000n }
            ),
          }),
          ...opts,
        });
      },
      waitForTransactionConfirmation: (tx, opts) =>
        waitForTransactionConfirmation(tx, {
          confirmTimeoutMs: 15,
          ...opts,
        }),
    });

    const { req, res, getResult } = makeReqRes();
    await handler(req, res);

    assert.equal(submitCalls, 1, "must NOT resubmit timed-out upload");
    assert.equal(getResult().body.blockchainStatus, "pending");
    assert.equal(getResult().body.txHash, null);

    // Trigger late broadcast resolution (with delayed tx.wait() that will itself exceed confirmTimeoutMs)
    resolveLateBroadcast({
      hash: VALID_TX_HASH,
      provider: mockProvider,
      wait: () => {
        waitCalls += 1;
        events.push("wait:start");
        return new Promise((resolve) => { resolveDeferredWait = resolve; });
      },
    });

    // Allow persistLateTxHash + waitForTransactionConfirmation timeout (15ms) to run
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(waitCalls, 1, "confirmation tracking must start once after late broadcast");
    assert.equal(table.get(SAMPLE_UUID).txHash, VALID_TX_HASH, "late hash must be persisted");
    assert.equal(table.get(SAMPLE_UUID).blockchainStatus, "pending", "stays pending while receipt is deferred");
    assert.ok(!events.includes("provider:destroy"), "provider must stay alive while deferred confirmation is still polling");

    // Settle deferred confirmation receipt -> DB confirmed BEFORE provider destroyed
    resolveDeferredWait({ status: 1 });
    await new Promise((r) => setTimeout(r, 45));

    assert.equal(table.get(SAMPLE_UUID).blockchainStatus, "confirmed");
    assert.equal(table.get("other-uuid").blockchainStatus, "pending", "other rows must remain untouched");
    assert.equal(table.get("terminal-uuid").blockchainStatus, "confirmed");
    assert.deepEqual(events, [
      `persist:${SAMPLE_UUID}:${VALID_TX_HASH}`,
      "wait:start",
      `finalize-confirm:${SAMPLE_UUID}`,
      "provider:destroy",
    ]);

    // Scenario B: late revert marks pending row failed; uncertain receipt leaves row pending
    const revertId = "22222222-2222-4222-8222-222222222222";
    const uncertainId = "33333333-3333-4333-8333-333333333333";
    table.set(revertId, { txHash: null, blockchainStatus: "pending" });
    table.set(uncertainId, { txHash: null, blockchainStatus: "pending" });

    let capturedRevertHook;
    const revertHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.91 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => revertId,
      updateBlockchainStatus: async () => {},
      persistLateTxHash: persistMock,
      finalizeLateConfirmation: confirmMock,
      finalizeLateRevert: revertMock,
      submitToBlockchain: async (_h, _r, opts) => {
        capturedRevertHook = opts.onLateBroadcast;
        throw new BlockchainServiceError("TX_SUBMISSION_UNCERTAIN", "timeout", { uncertain: true });
      },
      waitForTransactionConfirmation: (tx, opts) =>
        waitForTransactionConfirmation(tx, { confirmTimeoutMs: 50, ...opts }),
    });
    const revRes = makeReqRes();
    await revertHandler(revRes.req, revRes.res);
    await capturedRevertHook({
      hash: VALID_TX_HASH,
      wait: async () => {
        throw Object.assign(new Error("execution reverted"), { code: "CALL_EXCEPTION" });
      },
    });
    assert.equal(table.get(revertId).blockchainStatus, "failed");
    assert.equal(table.get(revertId).txHash, VALID_TX_HASH);

    let capturedUncertainHook;
    const uncertainHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.91 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => uncertainId,
      updateBlockchainStatus: async () => {},
      persistLateTxHash: persistMock,
      finalizeLateConfirmation: confirmMock,
      finalizeLateRevert: revertMock,
      submitToBlockchain: async (_h, _r, opts) => {
        capturedUncertainHook = opts.onLateBroadcast;
        throw new BlockchainServiceError("TX_SUBMISSION_UNCERTAIN", "timeout", { uncertain: true });
      },
      waitForTransactionConfirmation: (tx, opts) =>
        waitForTransactionConfirmation(tx, { confirmTimeoutMs: 10, ...opts }),
    });
    const uncRes = makeReqRes();
    await uncertainHandler(uncRes.req, uncRes.res);
    await capturedUncertainHook({
      hash: VALID_TX_HASH,
      wait: async () => {
        throw new Error("502 temporary RPC outage");
      },
    });
    assert.equal(table.get(uncertainId).blockchainStatus, "pending");
    assert.equal(table.get(uncertainId).txHash, VALID_TX_HASH);

    // Calling the same upload's late broadcast hook a second time cannot launch a second watcher
    let secondCallRan = false;
    await capturedUncertainHook({
      hash: VALID_TX_HASH,
      wait: async () => {
        secondCallRan = true;
        return { status: 1 };
      },
    });
    assert.equal(secondCallRan, false, "must NOT launch a second confirmation watcher for the same upload");

    // Blocked write queue: storeMedia() never called for blocked upload; records failed (NOT pending) while preserving AI/hash/dbSynced
    let blockedStoreMediaCalled = false;
    let resolveBlocker;
    const blockerEnv = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };
    const blockerProvider = {
      getNetwork: async () => ({ chainId: EXPECTED_CHAIN_ID }),
      getCode: async () => "0x60806040",
      getBalance: async () => 10_000_000_000_000_000n,
      getFeeData: async () => ({ maxFeePerGas: 1_000_000_000n, gasPrice: 1_000_000_000n }),
      destroy: () => {},
    };
    const blockerCall = submitToBlockchain(SAMPLE_HASH, "Real", {
      env: blockerEnv,
      submitTimeoutMs: 10,
      queueHoldTimeoutMs: 20,
      createProvider: () => blockerProvider,
      createWriteContract: () => ({
        owner: async () => SYNTHETIC_OWNER,
        storeMedia: Object.assign(
          () => new Promise((resolve) => { resolveBlocker = resolve; }),
          { estimateGas: async () => 50_000n }
        ),
      }),
    });
    await assert.rejects(() => blockerCall, (err) => err.code === "TX_SUBMISSION_UNCERTAIN");
    await new Promise((r) => setTimeout(r, 35));

    const blockedUpdates = [];
    const blockedHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Real", confidence: 0.1 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => "44444444-4444-4444-8444-444444444444",
      submitToBlockchain: (h, res, opts) =>
        submitToBlockchain(h, res, {
          env: blockerEnv,
          createProvider: () => blockerProvider,
          createWriteContract: () => ({
            owner: async () => SYNTHETIC_OWNER,
            storeMedia: Object.assign(
              async () => {
                blockedStoreMediaCalled = true;
                return { hash: VALID_TX_HASH, wait: async () => ({ status: 1 }) };
              },
              { estimateGas: async () => 50_000n }
            ),
          }),
          ...opts,
        }),
      updateBlockchainStatus: async (id, txHash, status) => {
        blockedUpdates.push({ id, txHash, status });
      },
    });
    const blkRes = makeReqRes();
    await blockedHandler(blkRes.req, blkRes.res);
    assert.equal(blockedStoreMediaCalled, false, "blocked write must NEVER call storeMedia()");
    assert.equal(blkRes.getResult().status, 200);
    assert.deepEqual(blkRes.getResult().body, {
      verificationId: "44444444-4444-4444-8444-444444444444",
      ai: { result: "Real", confidence: 0.1 },
      hash: SAMPLE_HASH,
      txHash: null,
      blockchainStatus: "failed",
      dbSynced: true,
    });
    assert.deepEqual(blockedUpdates, [
      { id: "44444444-4444-4444-8444-444444444444", txHash: null, status: "failed" },
    ]);

    // Release blocker so queue returns to idle cleanly
    resolveBlocker({ hash: VALID_TX_HASH, wait: async () => ({ status: 1 }) });
    await new Promise((r) => setTimeout(r, 20));
    const afterRecoveryHandler = createUploadHandler({
      detectDeepfake: async () => ({ result: "Fake", confidence: 0.85 }),
      generateHash: () => SAMPLE_HASH,
      saveHistory: async () => "55555555-5555-4555-8555-555555555555",
      submitToBlockchain: (h, res, opts) =>
        submitToBlockchain(h, res, {
          env: blockerEnv,
          createProvider: () => blockerProvider,
          createWriteContract: () => ({
            owner: async () => SYNTHETIC_OWNER,
            storeMedia: Object.assign(
              async () => ({ hash: VALID_TX_HASH, provider: blockerProvider, wait: async () => ({ status: 1 }) }),
              { estimateGas: async () => 50_000n }
            ),
          }),
          ...opts,
        }),
      waitForTransactionConfirmation,
      updateBlockchainStatus: async () => {},
    });
    const recRes = makeReqRes();
    await afterRecoveryHandler(recRes.req, recRes.res);
    assert.equal(recRes.getResult().body.blockchainStatus, "confirmed");
    assert.equal(recRes.getResult().body.txHash, VALID_TX_HASH);
  });
});
