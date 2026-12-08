import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import {
  BlockchainServiceError,
  EXPECTED_CHAIN_ID,
  _resetBlockchainStateForTests,
  checkBlockchainHealth,
  getWriteQueueState,
  submitToBlockchain,
  validateContractAddress,
  validatePrivateKey,
  validateReadConfig,
  validateRpcUrl,
  validateWriteConfig,
  verifyFromBlockchain,
  waitForTransactionConfirmation,
} from "../services/blockchainService.js";

const SAMPLE_RPC = "https://sepolia.example-rpc.invalid/v3/test";
const SAMPLE_CONTRACT = "0x1111111111111111111111111111111111111111";
const SYNTHETIC_KEY = `0x${"22".repeat(32)}`;
const SYNTHETIC_OWNER = new ethers.Wallet(SYNTHETIC_KEY).address;
const OTHER_ADDRESS = "0x9999999999999999999999999999999999999999";
const SAMPLE_HASH = "a".repeat(64);
const SAMPLE_TX_HASH = `0x${"cc".repeat(32)}`;

function createMockDeps({
  chainId = EXPECTED_CHAIN_ID,
  code = "0x60806040",
  owner = SYNTHETIC_OWNER,
  balance = 10_000_000_000_000_000n,
  estimatedGas = 50_000n,
  maxFeePerGas = 1_000_000_000n,
  verifyResult = "",
  verifyError = null,
  networkError = null,
  storeResult = { hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) },
  storeError = null,
  storeDelayMs = 0,
} = {}) {
  const provider = {
    getNetwork: async () => {
      if (networkError) throw networkError;
      return { chainId };
    },
    getCode: async () => code,
    getBalance: async () => balance,
    getFeeData: async () => ({ maxFeePerGas, gasPrice: maxFeePerGas }),
    destroy: () => {},
  };

  const storeMediaFn = async () => {
    if (storeDelayMs > 0) {
      await new Promise((r) => setTimeout(r, storeDelayMs));
    }
    if (storeError) throw storeError;
    return storeResult;
  };
  storeMediaFn.estimateGas = async () => estimatedGas;

  return {
    createProvider: () => provider,
    createReadContract: () => ({
      owner: async () => owner,
      verifyMedia: async () => {
        if (verifyError) throw verifyError;
        return verifyResult;
      },
    }),
    createWriteContract: () => ({
      owner: async () => owner,
      storeMedia: storeMediaFn,
    }),
  };
}

describe("blockchainService — static config & preflight diagnostics", () => {
  it("rejects missing and invalid RPC URLs", () => {
    assert.equal(validateRpcUrl("").code, "BLOCKCHAIN_NOT_CONFIGURED");
    assert.equal(validateRpcUrl("   ").code, "BLOCKCHAIN_NOT_CONFIGURED");
    assert.equal(validateRpcUrl("not-a-url").code, "INVALID_RPC_URL");
    assert.equal(validateRpcUrl("ftp://bad-protocol.example").code, "INVALID_RPC_URL");
    assert.equal(validateRpcUrl(SAMPLE_RPC).valid, true);
  });

  it("rejects missing and invalid CONTRACT_ADDRESS", () => {
    assert.equal(validateContractAddress("").code, "BLOCKCHAIN_NOT_CONFIGURED");
    assert.equal(validateContractAddress("0x1234").code, "INVALID_CONTRACT_ADDRESS");
    assert.equal(validateContractAddress("mycontract.eth").code, "INVALID_CONTRACT_ADDRESS");
    assert.equal(validateContractAddress(SAMPLE_CONTRACT).valid, true);
  });

  it("validates PRIVATE_KEY format (with or without 0x) without exposing key material", () => {
    assert.equal(validatePrivateKey("").code, "BLOCKCHAIN_NOT_CONFIGURED");
    const badRes = validatePrivateKey("secret-bad-key");
    assert.equal(badRes.code, "INVALID_PRIVATE_KEY");
    assert.ok(!badRes.reason.includes("secret-bad-key"));

    const rawHex = "33".repeat(32);
    assert.equal(validatePrivateKey(rawHex).valid, true);
    assert.equal(validatePrivateKey(SYNTHETIC_KEY).valid, true);
  });

  it("read config passes without PRIVATE_KEY while write config requires PRIVATE_KEY", () => {
    const readOnlyEnv = { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT };
    assert.equal(validateReadConfig(readOnlyEnv).ok, true);
    assert.equal(validateWriteConfig(readOnlyEnv).ok, false);
    assert.equal(validateWriteConfig(readOnlyEnv).code, "BLOCKCHAIN_NOT_CONFIGURED");
  });
});

describe("blockchainService — checkBlockchainHealth diagnostics", () => {
  it("reports healthy when chainId, bytecode, owner, and balance pass", async () => {
    const health = await checkBlockchainHealth({
      env: {
        RPC_URL: SAMPLE_RPC,
        CONTRACT_ADDRESS: SAMPLE_CONTRACT,
        PRIVATE_KEY: SYNTHETIC_KEY,
      },
      ...createMockDeps(),
    });
    assert.equal(health.status, "healthy");
    assert.equal(health.readReady, true);
    assert.equal(health.writeReady, true);
    assert.equal(health.ownerMatches, true);
    assert.equal(health.walletAddress, SYNTHETIC_OWNER);
    assert.equal(health.issues.length, 0);
  });

  it("reports degraded when read works without PRIVATE_KEY, or on owner mismatch / zero balance", async () => {
    const noKey = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT },
      ...createMockDeps(),
    });
    assert.equal(noKey.status, "degraded");
    assert.equal(noKey.readReady, true);
    assert.equal(noKey.writeReady, false);

    const wrongOwner = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY },
      ...createMockDeps({ owner: OTHER_ADDRESS }),
    });
    assert.equal(wrongOwner.status, "degraded");
    assert.equal(wrongOwner.ownerMatches, false);
    assert.ok(wrongOwner.issues.some((i) => i.code === "OWNER_MISMATCH"));

    const zeroBalance = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY },
      ...createMockDeps({ balance: 0n }),
    });
    assert.equal(zeroBalance.status, "degraded");
    assert.ok(zeroBalance.issues.some((i) => i.code === "INSUFFICIENT_FUNDS"));
  });

  it("reports misconfigured on wrong chainId or missing bytecode, and unavailable on RPC failure", async () => {
    const wrongChain = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY },
      ...createMockDeps({ chainId: 1n }),
    });
    assert.equal(wrongChain.status, "misconfigured");
    assert.equal(wrongChain.actualChainId, "1");
    assert.ok(wrongChain.issues.some((i) => i.code === "WRONG_NETWORK"));

    const noBytecode = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY },
      ...createMockDeps({ code: "0x" }),
    });
    assert.equal(noBytecode.status, "misconfigured");
    assert.equal(noBytecode.contractDeployed, false);

    const rpcDown = await checkBlockchainHealth({
      env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY },
      ...createMockDeps({ networkError: new Error("ECONNREFUSED") }),
    });
    assert.equal(rpcDown.status, "unavailable");
    assert.equal(rpcDown.readReady, false);
  });
});

describe("blockchainService — read-only verifyFromBlockchain", () => {
  it("succeeds without PRIVATE_KEY for existing records and returns null for missing records", async () => {
    const env = { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT };

    const found = await verifyFromBlockchain(SAMPLE_HASH, {
      env,
      ...createMockDeps({ verifyResult: "Real" }),
    });
    assert.equal(found, "Real");

    const missing = await verifyFromBlockchain(SAMPLE_HASH, {
      env,
      ...createMockDeps({ verifyResult: "" }),
    });
    assert.equal(missing, null);
  });

  it("throws BlockchainServiceError (never silent null) on missing config, wrong chain, or RPC failure", async () => {
    await assert.rejects(
      () => verifyFromBlockchain(SAMPLE_HASH, { env: { CONTRACT_ADDRESS: SAMPLE_CONTRACT } }),
      (err) => err instanceof BlockchainServiceError && err.code === "BLOCKCHAIN_NOT_CONFIGURED"
    );

    await assert.rejects(
      () =>
        verifyFromBlockchain(SAMPLE_HASH, {
          env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT },
          ...createMockDeps({ chainId: 137n }),
        }),
      (err) => err instanceof BlockchainServiceError && err.code === "WRONG_NETWORK"
    );

    await assert.rejects(
      () =>
        verifyFromBlockchain(SAMPLE_HASH, {
          env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT },
          ...createMockDeps({ verifyError: new Error("502 Bad Gateway") }),
        }),
      (err) => err instanceof BlockchainServiceError && err.code === "RPC_UNAVAILABLE"
    );
  });

  it("recovers cleanly on subsequent calls after an earlier initialization/RPC failure", async () => {
    const env = { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT };
    await assert.rejects(
      () =>
        verifyFromBlockchain(SAMPLE_HASH, {
          env,
          ...createMockDeps({ networkError: new Error("Temporary outage") }),
        }),
      (err) => err.code === "RPC_UNAVAILABLE"
    );

    const recovered = await verifyFromBlockchain(SAMPLE_HASH, {
      env,
      ...createMockDeps({ verifyResult: "Fake" }),
    });
    assert.equal(recovered, "Fake");
  });
});

describe("blockchainService — submitToBlockchain & waitForTransactionConfirmation", () => {
  it("submits transaction and confirms receipt cleanly", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    const tx = await submitToBlockchain(SAMPLE_HASH, "Real", { env, ...createMockDeps() });
    assert.equal(tx.hash, SAMPLE_TX_HASH);

    const receipt = await waitForTransactionConfirmation(tx);
    assert.equal(receipt.status, 1);
  });

  it("rejects before broadcast on owner mismatch, insufficient funds, wrong chain, or invalid key", async () => {
    _resetBlockchainStateForTests();
    const validEnv = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    await assert.rejects(
      () =>
        submitToBlockchain(SAMPLE_HASH, "Real", {
          env: { ...validEnv, PRIVATE_KEY: "bad-key" },
        }),
      (err) => err.code === "INVALID_PRIVATE_KEY" && err.txHash === null
    );

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Real", { env: validEnv, ...createMockDeps({ owner: OTHER_ADDRESS }) }),
      (err) => err.code === "OWNER_MISMATCH" && err.txHash === null
    );

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Real", { env: validEnv, ...createMockDeps({ balance: 0n }) }),
      (err) => err.code === "INSUFFICIENT_FUNDS" && err.txHash === null
    );

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Real", { env: validEnv, ...createMockDeps({ chainId: 111n }) }),
      (err) => err.code === "WRONG_NETWORK" && err.txHash === null
    );
  });

  it("marks local submission timeout as uncertain without txHash and local wait timeout as uncertain with txHash", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    await assert.rejects(
      () =>
        submitToBlockchain(SAMPLE_HASH, "Fake", {
          env,
          submitTimeoutMs: 25,
          ...createMockDeps({ storeDelayMs: 120 }),
        }),
      (err) =>
        err.code === "TX_SUBMISSION_UNCERTAIN" &&
        err.uncertain === true &&
        err.txHash === null
    );

    const txSlowWait = {
      hash: SAMPLE_TX_HASH,
      wait: async () => new Promise((r) => setTimeout(() => r({ status: 1 }), 120)),
    };

    await assert.rejects(
      () => waitForTransactionConfirmation(txSlowWait, { confirmTimeoutMs: 25 }),
      (err) =>
        err.code === "TX_CONFIRMATION_UNCERTAIN" &&
        err.uncertain === true &&
        err.txHash === SAMPLE_TX_HASH
    );

    const txReverted = {
      hash: SAMPLE_TX_HASH,
      wait: async () => ({ status: 0 }),
    };

  await assert.rejects(
      () => waitForTransactionConfirmation(txReverted),
      (err) =>
        err.code === "TX_CONFIRMATION_FAILED" &&
        err.uncertain === false &&
        err.txHash === SAMPLE_TX_HASH
    );
  });

  it("1-3. classifies Ethers TIMEOUT during storeMedia() as TX_SUBMISSION_UNCERTAIN while definitive RPC rejections fail", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    let observedTimeoutMs = null;
    const depsWithTracking = createMockDeps({
      storeError: Object.assign(new Error("request timeout"), {
        code: "TIMEOUT",
        shortMessage: "request timeout",
      }),
    });
    const baseCreateProvider = depsWithTracking.createProvider;
    depsWithTracking.createProvider = (url, opts) => {
      observedTimeoutMs = opts?.timeoutMs ?? null;
      return baseCreateProvider(url, opts);
    };

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Fake", { env, ...depsWithTracking }),
      (err) =>
        err instanceof BlockchainServiceError &&
        err.code === "TX_SUBMISSION_UNCERTAIN" &&
        err.uncertain === true &&
        err.txHash === null
    );
    // HTTP timeout exceeds TX_SUBMIT_TIMEOUT_MS (20s) by safety margin
    assert.ok(observedTimeoutMs > 20_000, `expected HTTP timeout > 20000ms, got ${observedTimeoutMs}`);

    await assert.rejects(
      () =>
        submitToBlockchain(SAMPLE_HASH, "Fake", {
          env,
          ...createMockDeps({
            storeError: Object.assign(new Error("nonce too low"), {
              code: "NONCE_EXPIRED",
              shortMessage: "nonce too low",
            }),
          }),
        }),
      (err) =>
        err instanceof BlockchainServiceError &&
        err.code === "RPC_UNAVAILABLE" &&
        err.uncertain === false &&
        err.txHash === null
    );
  });

  it("4. destroys provider cleanly on every checkBlockchainHealth() early-return path", async () => {
    const scenarios = [
      { env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY }, deps: { chainId: 1n } },
      { env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY }, deps: { code: "0x" } },
      { env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT, PRIVATE_KEY: SYNTHETIC_KEY }, deps: { networkError: new Error("ECONNREFUSED") } },
      { env: { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT }, deps: {} },
    ];

    for (const s of scenarios) {
      let destroyCalls = 0;
      const deps = createMockDeps(s.deps);
      const origCreate = deps.createProvider;
      deps.createProvider = (url, opts) => {
        const p = origCreate(url, opts);
        p.destroy = () => { destroyCalls += 1; };
        return p;
      };
      await checkBlockchainHealth({ env: s.env, ...deps });
      assert.equal(destroyCalls, 1, "provider.destroy() must run exactly once on every health check exit");
    }
  });

  it("5-7. cleans up tx provider after confirm, revert, and deferred wait timeout without premature destroy", async () => {
    let confirmDestroyCalls = 0;
    const txConfirmed = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { confirmDestroyCalls += 1; } },
      wait: async () => ({ status: 1 }),
    };
    await waitForTransactionConfirmation(txConfirmed);
    assert.equal(confirmDestroyCalls, 1);

    let revertDestroyCalls = 0;
    const txReverted = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { revertDestroyCalls += 1; } },
      wait: async () => ({ status: 0 }),
    };
    await assert.rejects(() => waitForTransactionConfirmation(txReverted));
    assert.equal(revertDestroyCalls, 1);

    // Timeout path: provider must NOT be destroyed while underlying wait() is still active,
    // and MUST be destroyed once wait() later settles.
    let timeoutDestroyCalls = 0;
    let resolveSlowWait;
    const txSlow = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { timeoutDestroyCalls += 1; } },
      wait: () => new Promise((resolve) => { resolveSlowWait = resolve; }),
    };

    await assert.rejects(
      () => waitForTransactionConfirmation(txSlow, { confirmTimeoutMs: 20 }),
      (err) => err.code === "TX_CONFIRMATION_UNCERTAIN" && err.txHash === SAMPLE_TX_HASH
    );
    assert.equal(timeoutDestroyCalls, 0, "provider must NOT be destroyed while wait() is still active");

    resolveSlowWait({ status: 1 });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(timeoutDestroyCalls, 1, "provider must be destroyed once active wait() settles");
  });

  it("8-9. rejects all-zero and out-of-range secp256k1 private keys with INVALID_PRIVATE_KEY", async () => {
    _resetBlockchainStateForTests();
    const zeroKey = `0x${"00".repeat(32)}`;
    const outOfRangeKey = `0x${"ff".repeat(32)}`;

    assert.equal(validatePrivateKey(zeroKey).code, "INVALID_PRIVATE_KEY");
    assert.equal(validatePrivateKey(outOfRangeKey).code, "INVALID_PRIVATE_KEY");

    const baseEnv = { RPC_URL: SAMPLE_RPC, CONTRACT_ADDRESS: SAMPLE_CONTRACT };
    for (const badKey of [zeroKey, outOfRangeKey]) {
      await assert.rejects(
        () => submitToBlockchain(SAMPLE_HASH, "Real", { env: { ...baseEnv, PRIVATE_KEY: badKey } }),
        (err) => err instanceof BlockchainServiceError && err.code === "INVALID_PRIVATE_KEY"
      );
    }

    // Even if custom createWallet throws inside executeWrite, provider cleanup still executes
    let destroyOnWalletFail = 0;
    const deps = createMockDeps();
    const origCreate = deps.createProvider;
    deps.createProvider = (url, opts) => {
      const p = origCreate(url, opts);
      p.destroy = () => { destroyOnWalletFail += 1; };
      return p;
    };
    await assert.rejects(
      () =>
        submitToBlockchain(SAMPLE_HASH, "Real", {
          env: { ...baseEnv, PRIVATE_KEY: SYNTHETIC_KEY },
          ...deps,
          createWallet: () => { throw new Error("Simulated wallet error"); },
        }),
      (err) => err instanceof BlockchainServiceError && err.code === "INVALID_PRIVATE_KEY"
    );
    assert.equal(destroyOnWalletFail, 1);
  });

  it("10. concurrent submissions preserve sequential write-queue ordering", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    const events = [];
    const makeOrderedDeps = (label, delayMs) => {
      const deps = createMockDeps();
      deps.createWriteContract = () => ({
        owner: async () => SYNTHETIC_OWNER,
        storeMedia: Object.assign(
          async () => {
            events.push(`${label}:start`);
            await new Promise((r) => setTimeout(r, delayMs));
            events.push(`${label}:end`);
            return { hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) };
          },
          { estimateGas: async () => 50_000n }
        ),
      });
      return deps;
    };

    await Promise.all([
      submitToBlockchain(SAMPLE_HASH, "Real", { env, ...makeOrderedDeps("first", 30) }),
      submitToBlockchain(SAMPLE_HASH, "Fake", { env, ...makeOrderedDeps("second", 5) }),
    ]);

    assert.deepEqual(events, ["first:start", "first:end", "second:start", "second:end"]);
  });

  it("11-12. late storeMedia() resolution fires onLateBroadcast and destroys provider AFTER callback, and late rejection causes no unhandled rejection", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    const sequence = [];
    let resolveLateBroadcast;
    const depsOk = createMockDeps();
    const origCreateOk = depsOk.createProvider;
    depsOk.createProvider = (url, opts) => {
      const p = origCreateOk(url, opts);
      p.destroy = () => sequence.push("provider:destroy");
      return p;
    };
    depsOk.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        () => new Promise((resolve) => { resolveLateBroadcast = resolve; }),
        { estimateGas: async () => 50_000n }
      ),
    });

    await assert.rejects(
      () =>
        submitToBlockchain(SAMPLE_HASH, "Real", {
          env,
          submitTimeoutMs: 15,
          ...depsOk,
          onLateBroadcast: async (lateTx) => {
            sequence.push(`callback:start:${lateTx.hash}`);
            await new Promise((r) => setTimeout(r, 15));
            sequence.push("callback:end");
          },
        }),
      (err) => err.code === "TX_SUBMISSION_UNCERTAIN"
    );

    assert.deepEqual(sequence, []);
    resolveLateBroadcast({ hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) });
    await new Promise((r) => setTimeout(r, 40));

    assert.deepEqual(sequence, [
      `callback:start:${SAMPLE_TX_HASH}`,
      "callback:end",
      "provider:destroy",
    ]);

    // Late rejection branch — must destroy provider safely without unhandled rejection
    let rejectDestroy = 0;
    let rejectLateBroadcast;
    const depsReject = createMockDeps();
    const origCreateReject = depsReject.createProvider;
    depsReject.createProvider = (url, opts) => {
      const p = origCreateReject(url, opts);
      p.destroy = () => { rejectDestroy += 1; };
      return p;
    };
    depsReject.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        () => new Promise((_, reject) => { rejectLateBroadcast = reject; }),
        { estimateGas: async () => 50_000n }
      ),
    });

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Real", { env, submitTimeoutMs: 15, ...depsReject }),
      (err) => err.code === "TX_SUBMISSION_UNCERTAIN"
    );
    rejectLateBroadcast(new Error("late network drop"));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(rejectDestroy, 1);
  });

  it("13-15. late confirmation receipt, late revert, and non-revert RPC polling rejection behave accurately", async () => {
    const outcomes = [];
    let confirmDestroy = 0;
    let resolveConfirmWait;
    const txConfirm = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { confirmDestroy += 1; outcomes.push("confirm:destroy"); } },
      wait: () => new Promise((resolve) => { resolveConfirmWait = resolve; }),
    };

    await assert.rejects(
      () =>
        waitForTransactionConfirmation(txConfirm, {
          confirmTimeoutMs: 15,
          onLateConfirmation: async (outcome) => {
            outcomes.push(`confirm:cb:${outcome.status}:${outcome.txHash}`);
            await new Promise((r) => setTimeout(r, 10));
          },
        }),
      (err) => err.code === "TX_CONFIRMATION_UNCERTAIN"
    );
    resolveConfirmWait({ status: 1 });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(confirmDestroy, 1);
    assert.deepEqual(outcomes, [`confirm:cb:confirmed:${SAMPLE_TX_HASH}`, "confirm:destroy"]);

    // Late definitive revert
    let revertOutcome = null;
    let rejectRevertWait;
    const txRevert = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => {} },
      wait: () => new Promise((_, reject) => { rejectRevertWait = reject; }),
    };
    await assert.rejects(
      () =>
        waitForTransactionConfirmation(txRevert, {
          confirmTimeoutMs: 15,
          onLateConfirmation: async (outcome) => { revertOutcome = outcome; },
        }),
      (err) => err.code === "TX_CONFIRMATION_UNCERTAIN"
    );
    rejectRevertWait(Object.assign(new Error("execution reverted"), { code: "CALL_EXCEPTION" }));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(revertOutcome?.status, "failed");
    assert.equal(revertOutcome?.txHash, SAMPLE_TX_HASH);

    // Late polling error without definitive receipt: must NOT mark failed (retains pending)
    let pollingCallbackCalled = false;
    let pollingDestroy = 0;
    let rejectPollingWait;
    const txPollErr = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { pollingDestroy += 1; } },
      wait: () => new Promise((_, reject) => { rejectPollingWait = reject; }),
    };
    await assert.rejects(
      () =>
        waitForTransactionConfirmation(txPollErr, {
          confirmTimeoutMs: 15,
          onLateConfirmation: async () => { pollingCallbackCalled = true; },
        }),
      (err) => err.code === "TX_CONFIRMATION_UNCERTAIN"
    );
    rejectPollingWait(new Error("502 temporary gateway error"));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(pollingCallbackCalled, false);
    assert.equal(pollingDestroy, 1);
  });

  it("16-17. write queue waits for unresolved timed-out broadcast before second write runs, and recovers on failure", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    const timeline = [];
    let resolveFirstBroadcast;
    const firstDeps = createMockDeps();
    firstDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        () => {
          timeline.push("first:broadcast-sent");
          return new Promise((resolve) => { resolveFirstBroadcast = resolve; });
        },
        { estimateGas: async () => 50_000n }
      ),
    });

    const secondDeps = createMockDeps();
    secondDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        async () => {
          timeline.push("second:broadcast-sent");
          return { hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) };
        },
        { estimateGas: async () => 50_000n }
      ),
    });

    const firstCall = submitToBlockchain(SAMPLE_HASH, "Real", {
      env,
      submitTimeoutMs: 15,
      queueHoldTimeoutMs: 200,
      ...firstDeps,
    }).catch((err) => {
      timeline.push(`first:caller-returned:${err.code}`);
      return err;
    });

    // Queue second write right after first starts
    const secondCall = submitToBlockchain("b".repeat(64), "Fake", {
      env,
      ...secondDeps,
    }).then((tx) => {
      timeline.push(`second:caller-returned:${tx.hash}`);
      return tx;
    });

    // Wait past first caller's 15ms timeout — first caller returns, but second MUST still wait!
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(timeline, [
      "first:broadcast-sent",
      "first:caller-returned:TX_SUBMISSION_UNCERTAIN",
    ]);
    assert.equal(getWriteQueueState().status, "waiting_broadcast");

    // Now settle first underlying broadcast -> second write must proceed and recover cleanly
    resolveFirstBroadcast({ hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) });
    await firstCall;
    const tx2 = await secondCall;
    assert.equal(tx2.hash, SAMPLE_TX_HASH);
    assert.ok(timeline.includes("second:broadcast-sent"));
    assert.equal(getWriteQueueState().status, "idle");

    // Queue also recovers when an unresolved timed-out broadcast later rejects
    let rejectBrokenBroadcast;
    const brokenDeps = createMockDeps();
    brokenDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        () => new Promise((_, reject) => { rejectBrokenBroadcast = reject; }),
        { estimateGas: async () => 50_000n }
      ),
    });

    await assert.rejects(
      () => submitToBlockchain(SAMPLE_HASH, "Real", { env, submitTimeoutMs: 15, queueHoldTimeoutMs: 200, ...brokenDeps }),
      (err) => err.code === "TX_SUBMISSION_UNCERTAIN"
    );
    const recoveryPromise = submitToBlockchain(SAMPLE_HASH, "Real", { env, ...createMockDeps() });
    rejectBrokenBroadcast(new Error("late rpc error"));
    const recoveredTx = await recoveryPromise;
    assert.equal(recoveredTx.hash, SAMPLE_TX_HASH);
    assert.equal(getWriteQueueState().status, "idle");
  });

  it("18-23. safety timeout blocks queue without releasing writes, rejects subsequent attempts safely, and recovers when broadcast settles", async () => {
    _resetBlockchainStateForTests();
    const env = {
      RPC_URL: SAMPLE_RPC,
      CONTRACT_ADDRESS: SAMPLE_CONTRACT,
      PRIVATE_KEY: SYNTHETIC_KEY,
    };

    let broadcastCount = 0;
    let secondBroadcastEntered = false;
    let thirdBroadcastEntered = false;
    let resolveStalledBroadcast;

    const stalledDeps = createMockDeps();
    stalledDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        () => {
          broadcastCount += 1;
          return new Promise((resolve) => {
            resolveStalledBroadcast = resolve;
          });
        },
        { estimateGas: async () => 50_000n }
      ),
    });

    const queuedWaiterDeps = createMockDeps();
    queuedWaiterDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        async () => {
          secondBroadcastEntered = true;
          return { hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) };
        },
        { estimateGas: async () => 50_000n }
      ),
    });

    // Start stalled write (15ms local submit timeout, 35ms queue safety timeout)
    const firstPromise = submitToBlockchain(SAMPLE_HASH, "Real", {
      env,
      submitTimeoutMs: 15,
      queueHoldTimeoutMs: 35,
      ...stalledDeps,
    });
    const queuedWaiterResult = submitToBlockchain("b".repeat(64), "Fake", {
      env,
      ...queuedWaiterDeps,
    }).catch((err) => err);

    await assert.rejects(
      () => firstPromise,
      (err) => err.code === "TX_SUBMISSION_UNCERTAIN" && err.uncertain === true
    );
    assert.equal(getWriteQueueState().status, "waiting_broadcast");

    // Wait past safety timeout (35ms) while stalled broadcast is still unresolved
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(getWriteQueueState().status, "blocked");
    assert.equal(secondBroadcastEntered, false, "safety timeout must NEVER release the queued write into broadcast");
    const waiterErr = await queuedWaiterResult;
    assert.equal(waiterErr?.code, "WRITE_QUEUE_BLOCKED");
    assert.equal(waiterErr?.httpStatus, 503);
    assert.equal(waiterErr?.retryable, true);
    assert.equal(waiterErr?.uncertain, false, "blocked queued write was never broadcast so uncertain must be false");
    assert.equal(waiterErr?.txHash, null);

    // Subsequent write attempted while blocked must be rejected without entering broadcast
    const blockedArrivalDeps = createMockDeps();
    blockedArrivalDeps.createWriteContract = () => ({
      owner: async () => SYNTHETIC_OWNER,
      storeMedia: Object.assign(
        async () => {
          thirdBroadcastEntered = true;
          return { hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) };
        },
        { estimateGas: async () => 50_000n }
      ),
    });
    await assert.rejects(
      () => submitToBlockchain("c".repeat(64), "Real", { env, ...blockedArrivalDeps }),
      (err) =>
        err instanceof BlockchainServiceError &&
        err.code === "WRITE_QUEUE_BLOCKED" &&
        err.httpStatus === 503 &&
        err.retryable === true &&
        err.uncertain === false &&
        err.txHash === null
    );
    assert.equal(thirdBroadcastEntered, false, "subsequent write must NOT enter broadcast while blocked");
    assert.equal(broadcastCount, 1, "no duplicate submission allowed");

    // Settle the stalled broadcast -> queue recovers cleanly and subsequent write succeeds
    resolveStalledBroadcast({ hash: SAMPLE_TX_HASH, wait: async () => ({ status: 1 }) });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getWriteQueueState().status, "idle");

    const fourthTx = await submitToBlockchain("d".repeat(64), "Fake", {
      env,
      ...createMockDeps(),
    });
    assert.equal(fourthTx.hash, SAMPLE_TX_HASH);
    assert.equal(getWriteQueueState().status, "idle");
  });

  it("24. keeps non-revert RPC polling rejection before confirmTimeoutMs as TX_CONFIRMATION_UNCERTAIN (never failed)", async () => {
    let destroyCount = 0;
    const txRpcError = {
      hash: SAMPLE_TX_HASH,
      provider: { destroy: () => { destroyCount += 1; } },
      wait: async () => {
        throw new Error("502 temporary gateway error");
      },
    };

    await assert.rejects(
      () => waitForTransactionConfirmation(txRpcError, { confirmTimeoutMs: 200 }),
      (err) =>
        err instanceof BlockchainServiceError &&
        err.code === "TX_CONFIRMATION_UNCERTAIN" &&
        err.uncertain === true &&
        err.txHash === SAMPLE_TX_HASH
    );
    assert.equal(destroyCount, 1);
  });
});
