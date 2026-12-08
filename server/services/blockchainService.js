import { ethers } from "ethers";
import fs from "fs";

// Load ABI once at module level (reading a local file is safe at import time)
const contractJSON = JSON.parse(
  fs.readFileSync(new URL("../abi/MediaVerify.json", import.meta.url))
);
export const MEDIA_VERIFY_ABI = contractJSON.abi;

export const EXPECTED_CHAIN_ID = 11155111n; // Ethereum Sepolia
export const EXPECTED_CHAIN_NAME = "sepolia";
export const RPC_PREFLIGHT_TIMEOUT_MS = 10_000;
export const TX_SUBMIT_TIMEOUT_MS = 20_000;
export const TX_SUBMIT_HTTP_MARGIN_MS = 5_000;
export const TX_CONFIRM_TIMEOUT_MS = 45_000;

const destroyedProviders = new WeakSet();
const activeProviderWork = new WeakMap();

function safeDestroyProvider(provider) {
  if (!provider || typeof provider.destroy !== "function") return;
  if (destroyedProviders.has(provider)) return;
  destroyedProviders.add(provider);
  activeProviderWork.delete(provider);
  try {
    provider.destroy();
  } catch {
    // Provider teardown failure should never mask operational outcomes
  }
}

function acquireProviderWork(provider) {
  if (!provider || typeof provider.destroy !== "function") return;
  activeProviderWork.set(provider, (activeProviderWork.get(provider) || 0) + 1);
}

function releaseProviderWork(provider) {
  if (!provider || typeof provider.destroy !== "function") return;
  const current = activeProviderWork.get(provider) || 0;
  if (current <= 1) {
    activeProviderWork.delete(provider);
    safeDestroyProvider(provider);
  } else {
    activeProviderWork.set(provider, current - 1);
  }
}

export class BlockchainServiceError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = "BlockchainServiceError";
    this.code = code;
    this.httpStatus = options.httpStatus ?? 503;
    this.retryable = Boolean(options.retryable);
    this.txHash = options.txHash ?? null;
    this.uncertain = Boolean(options.uncertain);
    if (options.meta) {
      this.meta = options.meta;
    }
  }
}

/**
 * Race an async promise against a local timeout.
 *
 * IMPORTANT: A local JavaScript timeout rejects only our awaiting promise — it
 * does NOT cancel an in-flight JSON-RPC HTTP call or revoke a signed tx that
 * may already have reached the RPC node.
 */
export async function withTimeout(promise, ms, onTimeout) {
  let timerId = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timerId = setTimeout(() => {
          reject(onTimeout());
        }, ms);
        if (typeof timerId.unref === "function") {
          timerId.unref();
        }
      }),
    ]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Process-local sequential queue and health state for write operations
 * (preflight + broadcast) sharing a single hot-wallet PRIVATE_KEY.
 *
 * States:
 * - "idle": no active broadcast in flight; queue accepts writes normally
 * - "busy": a write operation is executing preflight/broadcast
 * - "waiting_broadcast": caller timed out locally while storeMedia() remains
 *   unresolved; queue stays locked until activeBroadcast settles or safety timeout fires
 * - "blocked": safety timeout elapsed while activeBroadcast remained unresolved;
 *   all subsequent writes are safely rejected without entering the broadcast path
 *   until the original broadcast settles and restores queue health
 *
 * Limitation: This lock and blocked state are strictly process-local. It prevents
 * nonce collisions among concurrent uploads inside a single Node.js instance, NOT
 * across multiple scaled instances or external wallets sharing the same PRIVATE_KEY.
 */
let writeQueueTail = Promise.resolve();
let queueSequence = 0;
let activeHoldTimerId = null;
let writeQueueState = {
  status: "idle",
  activeOperationId: null,
  blockedSince: null,
  blockedReason: null,
};

function createWriteQueueBlockedError(reason) {
  return new BlockchainServiceError(
    "WRITE_QUEUE_BLOCKED",
    reason ||
      "Blockchain write queue is temporarily blocked while an earlier transaction broadcast remains unresolved; this transaction was not submitted.",
    {
      httpStatus: 503,
      retryable: true,
      uncertain: false,
      txHash: null,
      meta: {
        queueState: writeQueueState.status,
        blockedSince: writeQueueState.blockedSince,
      },
    }
  );
}

/** Return a shallow snapshot of the process-local write queue state. */
export function getWriteQueueState() {
  return { ...writeQueueState };
}

/**
 * Process-local sequential queue for write operations (preflight + broadcast)
 * sharing a single hot-wallet PRIVATE_KEY.
 *
 * Accepts `task(registerPendingBroadcast)`. When a caller times out locally
 * while an underlying RPC broadcast is still in flight, registering that active
 * broadcast promise keeps the write queue locked until the broadcast settles.
 * If `holdTimeoutMs` elapses while the broadcast is still unresolved, the queue
 * transitions to `"blocked"` (never silently releasing into concurrent writes)
 * until the original broadcast settles and recovers the queue safely.
 *
 * Limitation: Process-local only; does not coordinate across multiple instances.
 */
export function enqueueWriteOperation(task) {
  if (writeQueueState.status === "blocked") {
    return Promise.reject(createWriteQueueBlockedError(writeQueueState.blockedReason));
  }

  const opId = ++queueSequence;
  let pendingOperation = Promise.resolve();
  let holdRegistered = false;

  const registerPendingBroadcast = (promise, holdTimeoutMs = null, reason = null) => {
    if (!promise || typeof promise.then !== "function") return;

    holdRegistered = true;
    if (writeQueueState.activeOperationId === opId) {
      writeQueueState = {
        status: "waiting_broadcast",
        activeOperationId: opId,
        blockedSince: null,
        blockedReason: null,
      };
    }

    let releaseGate;
    let gateReleased = false;
    const release = () => {
      if (gateReleased) return;
      gateReleased = true;
      releaseGate();
    };
    pendingOperation = new Promise((res) => {
      releaseGate = res;
    });

    let settled = false;
    let localTimerId = null;
    if (typeof holdTimeoutMs === "number" && holdTimeoutMs >= 0) {
      localTimerId = setTimeout(() => {
        if (settled) return;
        if (activeHoldTimerId === localTimerId) {
          activeHoldTimerId = null;
        }
        if (writeQueueState.activeOperationId === opId) {
          const blockedMsg =
            reason ||
            "Earlier blockchain broadcast exceeded write-queue safety timeout and remains unresolved.";
          writeQueueState = {
            status: "blocked",
            activeOperationId: opId,
            blockedSince: new Date().toISOString(),
            blockedReason: blockedMsg,
          };
          logBlockchainDiagnostic("warn", {
            operation: "enqueueWriteOperation",
            code: "WRITE_QUEUE_BLOCKED",
            shortMessage: blockedMsg,
          });
        }
        // Wake waiting tail entries only so they immediately fail the blocked guard
        // instead of hanging indefinitely or entering the broadcast path.
        release();
      }, holdTimeoutMs);
      activeHoldTimerId = localTimerId;
      if (typeof localTimerId.unref === "function") {
        localTimerId.unref();
      }
    }

    Promise.resolve(promise)
      .catch(() => {})
      .finally(() => {
        settled = true;
        if (localTimerId !== null) {
          clearTimeout(localTimerId);
          if (activeHoldTimerId === localTimerId) {
            activeHoldTimerId = null;
          }
        }
        if (writeQueueState.activeOperationId === opId) {
          const wasBlocked = writeQueueState.status === "blocked";
          writeQueueState = {
            status: "idle",
            activeOperationId: null,
            blockedSince: null,
            blockedReason: null,
          };
          if (wasBlocked) {
            logBlockchainDiagnostic("info", {
              operation: "enqueueWriteOperation",
              code: "WRITE_QUEUE_RECOVERED",
              shortMessage: "Original unresolved broadcast settled; write queue recovered.",
            });
          }
        }
        release();
      });
  };

  const executeQueued = async () => {
    if (writeQueueState.status === "blocked") {
      throw createWriteQueueBlockedError(writeQueueState.blockedReason);
    }

    writeQueueState = {
      status: "busy",
      activeOperationId: opId,
      blockedSince: null,
      blockedReason: null,
    };

    try {
      return await task(registerPendingBroadcast);
    } finally {
      if (!holdRegistered && writeQueueState.activeOperationId === opId) {
        writeQueueState = {
          status: "idle",
          activeOperationId: null,
          blockedSince: null,
          blockedReason: null,
        };
      }
    }
  };

  const run = writeQueueTail.then(executeQueued, executeQueued);

  writeQueueTail = run
    .catch(() => {})
    .then(() => pendingOperation)
    .catch(() => {});

  return run;
}

/** Reset internal write queue (intended for unit tests only). */
export function _resetBlockchainStateForTests() {
  if (activeHoldTimerId !== null) {
    clearTimeout(activeHoldTimerId);
    activeHoldTimerId = null;
  }
  writeQueueTail = Promise.resolve();
  queueSequence = 0;
  writeQueueState = {
    status: "idle",
    activeOperationId: null,
    blockedSince: null,
    blockedReason: null,
  };
}

function normalizeTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Validate RPC_URL without returning or logging credentials embedded in URLs.
 */
export function validateRpcUrl(rawUrl) {
  const trimmed = normalizeTrimmedString(rawUrl);
  if (!trimmed) {
    return {
      valid: false,
      code: "BLOCKCHAIN_NOT_CONFIGURED",
      reason: "RPC_URL is not configured.",
    };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      code: "INVALID_RPC_URL",
      reason: "RPC_URL is not a valid URL.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      valid: false,
      code: "INVALID_RPC_URL",
      reason: "RPC_URL must use http or https protocol.",
    };
  }

  return { valid: true, rpcUrl: trimmed };
}

/**
 * Validate CONTRACT_ADDRESS syntax and checksum/hex validity via Ethers.
 */
export function validateContractAddress(rawAddress) {
  const trimmed = normalizeTrimmedString(rawAddress);
  if (!trimmed) {
    return {
      valid: false,
      code: "BLOCKCHAIN_NOT_CONFIGURED",
      reason: "CONTRACT_ADDRESS is not configured.",
    };
  }

  if (!ethers.isAddress(trimmed)) {
    return {
      valid: false,
      code: "INVALID_CONTRACT_ADDRESS",
      reason: "CONTRACT_ADDRESS is not a valid Ethereum address.",
    };
  }

  return { valid: true, contractAddress: ethers.getAddress(trimmed) };
}

/**
 * Validate PRIVATE_KEY format (32-byte hex, optional 0x prefix) without ever
 * echoing or logging the key material.
 */
export function validatePrivateKey(rawKey) {
  const trimmed = normalizeTrimmedString(rawKey);
  if (!trimmed) {
    return {
      valid: false,
      code: "BLOCKCHAIN_NOT_CONFIGURED",
      reason: "PRIVATE_KEY is not configured.",
    };
  }

  const normalized = trimmed.startsWith("0x") || trimmed.startsWith("0X")
    ? `0x${trimmed.slice(2)}`
    : `0x${trimmed}`;

  if (!/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    return {
      valid: false,
      code: "INVALID_PRIVATE_KEY",
      reason: "PRIVATE_KEY format is invalid (expected 64 hex characters).",
    };
  }

  try {
    const scalar = BigInt(normalized);
    const SECP256K1_N =
      0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    if (scalar <= 0n || scalar >= SECP256K1_N) {
      return {
        valid: false,
        code: "INVALID_PRIVATE_KEY",
        reason: "PRIVATE_KEY is outside the valid secp256k1 scalar range.",
      };
    }
    ethers.SigningKey.computePublicKey(normalized);
  } catch {
    return {
      valid: false,
      code: "INVALID_PRIVATE_KEY",
      reason: "PRIVATE_KEY is invalid for secp256k1 signing.",
    };
  }

  return { valid: true, privateKey: normalized };
}

/**
 * Static validation for read-only operations (requires RPC_URL + CONTRACT_ADDRESS only).
 */
export function validateReadConfig(env = process.env) {
  const rpcCheck = validateRpcUrl(env?.RPC_URL);
  if (!rpcCheck.valid) {
    return { ok: false, code: rpcCheck.code, reason: rpcCheck.reason };
  }

  const addrCheck = validateContractAddress(env?.CONTRACT_ADDRESS);
  if (!addrCheck.valid) {
    return { ok: false, code: addrCheck.code, reason: addrCheck.reason };
  }

  return {
    ok: true,
    rpcUrl: rpcCheck.rpcUrl,
    contractAddress: addrCheck.contractAddress,
  };
}

/**
 * Static validation for write operations (additionally requires PRIVATE_KEY).
 */
export function validateWriteConfig(env = process.env) {
  const readCheck = validateReadConfig(env);
  if (!readCheck.ok) {
    return readCheck;
  }

  const keyCheck = validatePrivateKey(env?.PRIVATE_KEY);
  if (!keyCheck.valid) {
    return { ok: false, code: keyCheck.code, reason: keyCheck.reason };
  }

  return {
    ok: true,
    rpcUrl: readCheck.rpcUrl,
    contractAddress: readCheck.contractAddress,
    privateKey: keyCheck.privateKey,
  };
}

function createProvider(rpcUrl, deps = {}, httpTimeoutMs = undefined) {
  if (typeof deps.createProvider === "function") {
    return deps.createProvider(rpcUrl, { timeoutMs: httpTimeoutMs });
  }
  const fetchReq = new ethers.FetchRequest(rpcUrl);
  fetchReq.timeout = httpTimeoutMs ?? deps.rpcTimeoutMs ?? RPC_PREFLIGHT_TIMEOUT_MS;
  return new ethers.JsonRpcProvider(fetchReq, undefined, { staticNetwork: false });
}

function createReadContractInstance(contractAddress, provider, deps = {}) {
  if (typeof deps.createReadContract === "function") {
    return deps.createReadContract(contractAddress, MEDIA_VERIFY_ABI, provider);
  }
  return new ethers.Contract(contractAddress, MEDIA_VERIFY_ABI, provider);
}

function createWalletInstance(privateKey, provider, deps = {}) {
  if (typeof deps.createWallet === "function") {
    return deps.createWallet(privateKey, provider);
  }
  return new ethers.Wallet(privateKey, provider);
}

function createWriteContractInstance(contractAddress, wallet, deps = {}) {
  if (typeof deps.createWriteContract === "function") {
    return deps.createWriteContract(contractAddress, MEDIA_VERIFY_ABI, wallet);
  }
  return new ethers.Contract(contractAddress, MEDIA_VERIFY_ABI, wallet);
}

function logBlockchainDiagnostic(level, payload) {
  const fn =
    level === "error"
      ? console.error
      : level === "warn"
      ? console.warn
      : console.log;
  fn(
    `[blockchain] op=${payload.operation} code=${payload.code || "OK"}` +
      (payload.expectedChainId ? ` expectedChain=${payload.expectedChainId}` : "") +
      (payload.actualChainId ? ` actualChain=${payload.actualChainId}` : "") +
      (payload.walletAddress ? ` wallet=${payload.walletAddress}` : "") +
      (payload.txHash ? ` txHash=${payload.txHash}` : "") +
      (payload.shortMessage ? ` msg="${payload.shortMessage}"` : "")
  );
}

function redactSensitiveText(text) {
  if (typeof text !== "string") return "";
  return text.replace(/https?:\/\/[^\s"'`<>]+/gi, (match) => {
    try {
      const parsed = new URL(match);
      return `${parsed.protocol}//${parsed.host}/<redacted>`;
    } catch {
      return "<redacted-url>";
    }
  });
}

function sanitizeEthersErrorMessage(err) {
  if (!err) return "Unknown blockchain error";
  if (typeof err.shortMessage === "string" && err.shortMessage.trim()) {
    return redactSensitiveText(err.shortMessage.trim());
  }
  if (typeof err.reason === "string" && err.reason.trim()) {
    return redactSensitiveText(err.reason.trim());
  }
  return typeof err.message === "string"
    ? redactSensitiveText(err.message).slice(0, 180)
    : "Blockchain error";
}

function classifyRpcOrCallError(err, operation, extra = {}) {
  if (err instanceof BlockchainServiceError) {
    return err;
  }

  const ethersCode = err?.code || null;
  const msg = sanitizeEthersErrorMessage(err);

  if (ethersCode === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(msg)) {
    return new BlockchainServiceError(
      "INSUFFICIENT_FUNDS",
      "Backend wallet has insufficient SepoliaETH for gas.",
      { httpStatus: 503, meta: { operation, ...extra } }
    );
  }

  if (
    ethersCode === "CALL_EXCEPTION" ||
    /OwnableUnauthorizedAccount|execution reverted/i.test(msg)
  ) {
    return new BlockchainServiceError(
      "CONTRACT_REVERT",
      "Smart contract execution reverted.",
      {
        httpStatus: 503,
        txHash: extra.txHash ?? null,
        meta: { operation, ethersCode, shortMessage: msg, ...extra },
      }
    );
  }

  return new BlockchainServiceError(
    extra.defaultCode || "RPC_UNAVAILABLE",
    "Sepolia RPC endpoint is unavailable or returned an error.",
    {
      httpStatus: 503,
      retryable: true,
      txHash: extra.txHash ?? null,
      meta: { operation, ethersCode, shortMessage: msg, ...extra },
    }
  );
}

/**
 * Verify live network chainId and deployed bytecode for a read-configured provider.
 */
async function assertSepoliaAndBytecode(provider, contractAddress, operation, timeoutMs) {
  let network;
  try {
    network = await withTimeout(
      provider.getNetwork(),
      timeoutMs,
      () =>
        new BlockchainServiceError(
          "RPC_UNAVAILABLE",
          "Timed out connecting to Sepolia RPC.",
          { httpStatus: 503, retryable: true }
        )
    );
  } catch (err) {
    throw classifyRpcOrCallError(err, operation, { defaultCode: "RPC_UNAVAILABLE" });
  }

  const actualChainId = network?.chainId !== undefined ? BigInt(network.chainId) : null;
  if (actualChainId !== EXPECTED_CHAIN_ID) {
    throw new BlockchainServiceError(
      "WRONG_NETWORK",
      `Connected RPC network (${actualChainId ?? "unknown"}) does not match Sepolia (${EXPECTED_CHAIN_ID}).`,
      {
        httpStatus: 503,
        meta: {
          operation,
          expectedChainId: EXPECTED_CHAIN_ID.toString(),
          actualChainId: actualChainId !== null ? actualChainId.toString() : null,
        },
      }
    );
  }

  let code;
  try {
    code = await withTimeout(
      provider.getCode(contractAddress),
      timeoutMs,
      () =>
        new BlockchainServiceError(
          "RPC_UNAVAILABLE",
          "Timed out verifying smart contract bytecode.",
          { httpStatus: 503, retryable: true }
        )
    );
  } catch (err) {
    throw classifyRpcOrCallError(err, operation, { defaultCode: "RPC_UNAVAILABLE" });
  }

  if (!code || code === "0x") {
    throw new BlockchainServiceError(
      "CONTRACT_NOT_DEPLOYED",
      "No contract bytecode found at configured CONTRACT_ADDRESS on Sepolia.",
      {
        httpStatus: 503,
        meta: {
          operation,
          expectedChainId: EXPECTED_CHAIN_ID.toString(),
        },
      }
    );
  }

  return actualChainId;
}

/**
 * Non-fatal structured diagnostic check suitable for startup logging and health endpoints.
 * Never logs or returns secrets (PRIVATE_KEY, RPC_URL credentials).
 */
export async function checkBlockchainHealth(deps = {}) {
  const env = deps.env || process.env;
  const timeoutMs = deps.rpcTimeoutMs ?? RPC_PREFLIGHT_TIMEOUT_MS;
  const issues = [];

  const result = {
    status: "healthy",
    readReady: false,
    writeReady: false,
    expectedChainId: EXPECTED_CHAIN_ID.toString(),
    actualChainId: null,
    contractDeployed: null,
    walletAddress: null,
    contractOwner: null,
    ownerMatches: null,
    balanceWei: null,
    issues,
  };

  const readConfig = validateReadConfig(env);
  if (!readConfig.ok) {
    issues.push({ code: readConfig.code, message: readConfig.reason });
    const keyCheck = validatePrivateKey(env?.PRIVATE_KEY);
    if (!keyCheck.valid) {
      issues.push({ code: keyCheck.code, message: keyCheck.reason });
    }
    result.status = "misconfigured";
    return result;
  }

  const keyCheck = validatePrivateKey(env?.PRIVATE_KEY);
  if (!keyCheck.valid) {
    issues.push({ code: keyCheck.code, message: keyCheck.reason });
  }

  let provider;
  try {
    provider = createProvider(readConfig.rpcUrl, deps, timeoutMs);

    try {
      const chainId = await assertSepoliaAndBytecode(
        provider,
        readConfig.contractAddress,
        "healthCheck",
        timeoutMs
      );
      result.actualChainId = chainId.toString();
      result.contractDeployed = true;
      result.readReady = true;
    } catch (err) {
      const classified = classifyRpcOrCallError(err, "healthCheck");
      result.actualChainId = classified.meta?.actualChainId ?? null;
      if (classified.code === "CONTRACT_NOT_DEPLOYED") {
        result.contractDeployed = false;
        result.actualChainId = EXPECTED_CHAIN_ID.toString();
        result.status = "misconfigured";
      } else if (classified.code === "WRONG_NETWORK") {
        result.status = "misconfigured";
      } else {
        result.status = "unavailable";
      }
      issues.push({ code: classified.code, message: classified.message });
      return result;
    }

    if (!keyCheck.valid) {
      result.status = "degraded";
      return result;
    }

    try {
      const wallet = createWalletInstance(keyCheck.privateKey, provider, deps);
      result.walletAddress = wallet.address;

      const readContract = createReadContractInstance(readConfig.contractAddress, provider, deps);
      const [contractOwner, balance] = await withTimeout(
        Promise.all([readContract.owner(), provider.getBalance(wallet.address)]),
        timeoutMs,
        () =>
          new BlockchainServiceError(
            "RPC_UNAVAILABLE",
            "Timed out querying owner and wallet balance.",
            { httpStatus: 503, retryable: true }
          )
      );

      result.contractOwner = contractOwner;
      result.ownerMatches =
        typeof contractOwner === "string" &&
        contractOwner.toLowerCase() === wallet.address.toLowerCase();
      result.balanceWei = balance.toString();

      if (!result.ownerMatches) {
        issues.push({
          code: "OWNER_MISMATCH",
          message: "Configured write wallet is not the MediaVerify contract owner.",
        });
      }
      if (balance === 0n) {
        issues.push({
          code: "INSUFFICIENT_FUNDS",
          message: "Configured write wallet has 0 SepoliaETH balance.",
        });
      }

      result.writeReady = Boolean(result.ownerMatches && balance > 0n);
      result.status = result.writeReady ? "healthy" : "degraded";
    } catch (err) {
      const classified = classifyRpcOrCallError(err, "healthCheck");
      issues.push({ code: classified.code, message: classified.message });
      result.status = "degraded";
    }
  } finally {
    safeDestroyProvider(provider);
  }

  return result;
}

// ── READ-ONLY VERIFY ──────────────────────────────────────────────────────────
/**
 * Look up a stored AI result from the blockchain by file hash (read-only).
 * Requires only RPC_URL and CONTRACT_ADDRESS — does NOT require PRIVATE_KEY.
 *
 * Returns null ONLY when the contract call succeeds and confirms no record exists ("").
 * Throws BlockchainServiceError on invalid configuration, wrong chain, missing contract,
 * or RPC unavailability so callers never mistake infrastructure failure for "Not Found".
 */
export const verifyFromBlockchain = async (hash, deps = {}) => {
  const env = deps.env || process.env;
  const timeoutMs = deps.rpcTimeoutMs ?? RPC_PREFLIGHT_TIMEOUT_MS;

  const readConfig = validateReadConfig(env);
  if (!readConfig.ok) {
    const err = new BlockchainServiceError(readConfig.code, readConfig.reason, {
      httpStatus: 503,
    });
    logBlockchainDiagnostic("error", {
      operation: "verifyFromBlockchain",
      code: err.code,
      expectedChainId: EXPECTED_CHAIN_ID.toString(),
      shortMessage: err.message,
    });
    throw err;
  }

  let provider;
  try {
    provider = createProvider(readConfig.rpcUrl, deps, timeoutMs);
    await assertSepoliaAndBytecode(
      provider,
      readConfig.contractAddress,
      "verifyFromBlockchain",
      timeoutMs
    );

    const readContract = createReadContractInstance(readConfig.contractAddress, provider, deps);
    const data = await withTimeout(
      readContract.verifyMedia(hash),
      timeoutMs,
      () =>
        new BlockchainServiceError(
          "RPC_UNAVAILABLE",
          "Timed out querying verifyMedia on Sepolia.",
          { httpStatus: 503, retryable: true }
        )
    );

    if (!data || data === "") {
      return null;
    }

    return data;
  } catch (err) {
    const classified = classifyRpcOrCallError(err, "verifyFromBlockchain");
    logBlockchainDiagnostic("error", {
      operation: "verifyFromBlockchain",
      code: classified.code,
      expectedChainId: EXPECTED_CHAIN_ID.toString(),
      actualChainId: classified.meta?.actualChainId,
      shortMessage: classified.meta?.shortMessage || classified.message,
    });
    throw classified;
  } finally {
    safeDestroyProvider(provider);
  }
};

// ── WRITE SUBMISSION ──────────────────────────────────────────────────────────
/**
 * Preflight write prerequisites, serialize nonce/broadcast within this process,
 * and submit storeMedia(hash, result).
 *
 * Returns TransactionResponse immediately upon broadcast.
 * Throws BlockchainServiceError with precise code (`uncertain: true` if RPC
 * timed out during submission so callers never blindly resubmit).
 */
export const submitToBlockchain = async (hash, result, deps = {}) => {
  const env = deps.env || process.env;
  const rpcTimeoutMs = deps.rpcTimeoutMs ?? RPC_PREFLIGHT_TIMEOUT_MS;
  const submitTimeoutMs = deps.submitTimeoutMs ?? TX_SUBMIT_TIMEOUT_MS;

  const writeConfig = validateWriteConfig(env);
  if (!writeConfig.ok) {
    const err = new BlockchainServiceError(writeConfig.code, writeConfig.reason, {
      httpStatus: 503,
    });
    logBlockchainDiagnostic("error", {
      operation: "submitToBlockchain",
      code: err.code,
      expectedChainId: EXPECTED_CHAIN_ID.toString(),
      shortMessage: err.message,
    });
    throw err;
  }

  const executeWrite = async (registerPendingBroadcast = () => {}) => {
    const submitHttpTimeoutMs =
      deps.submitHttpTimeoutMs ??
      Math.max(rpcTimeoutMs, submitTimeoutMs + TX_SUBMIT_HTTP_MARGIN_MS);

    let provider;
    let walletAddress = null;
    let activeBroadcast = null;
    let broadcastSettled = true;

    try {
      provider = createProvider(writeConfig.rpcUrl, deps, submitHttpTimeoutMs);

      let wallet;
      try {
        wallet = createWalletInstance(writeConfig.privateKey, provider, deps);
      } catch {
        throw new BlockchainServiceError(
          "INVALID_PRIVATE_KEY",
          "PRIVATE_KEY could not construct a valid signing wallet.",
          { httpStatus: 503 }
        );
      }
      walletAddress = wallet.address;

      await assertSepoliaAndBytecode(
        provider,
        writeConfig.contractAddress,
        "submitToBlockchain",
        rpcTimeoutMs
      );

      const writeContract = createWriteContractInstance(
        writeConfig.contractAddress,
        wallet,
        deps
      );

      // Verify ownership and non-zero balance before gas estimation
      const [contractOwner, balance] = await withTimeout(
        Promise.all([writeContract.owner(), provider.getBalance(walletAddress)]),
        rpcTimeoutMs,
        () =>
          new BlockchainServiceError(
            "RPC_UNAVAILABLE",
            "Timed out checking contract owner and wallet balance.",
            { httpStatus: 503, retryable: true }
          )
      );

      if (
        typeof contractOwner !== "string" ||
        contractOwner.toLowerCase() !== walletAddress.toLowerCase()
      ) {
        throw new BlockchainServiceError(
          "OWNER_MISMATCH",
          "Configured write wallet is not the owner of MediaVerify.",
          {
            httpStatus: 503,
            meta: { walletAddress, contractOwner },
          }
        );
      }

      if (balance === 0n) {
        throw new BlockchainServiceError(
          "INSUFFICIENT_FUNDS",
          "Configured write wallet has zero SepoliaETH balance.",
          { httpStatus: 503, meta: { walletAddress } }
        );
      }

      // Estimate gas & verify wallet affordability prior to broadcast
      const [estimatedGas, feeData] = await withTimeout(
        Promise.all([
          writeContract.storeMedia.estimateGas(hash, result),
          provider.getFeeData(),
        ]),
        rpcTimeoutMs,
        () =>
          new BlockchainServiceError(
            "RPC_UNAVAILABLE",
            "Timed out estimating transaction gas.",
            { httpStatus: 503, retryable: true }
          )
      );

      const feePerGas = feeData?.maxFeePerGas ?? feeData?.gasPrice ?? 0n;
      if (estimatedGas > 0n && feePerGas > 0n && balance < estimatedGas * feePerGas) {
        throw new BlockchainServiceError(
          "INSUFFICIENT_FUNDS",
          "Wallet balance is below estimated transaction gas cost.",
          { httpStatus: 503, meta: { walletAddress } }
        );
      }

      // Broadcast transaction — local timeout or Ethers TIMEOUT during storeMedia
      // means broadcast outcome is uncertain (never auto-retry!).
      broadcastSettled = false;
      activeBroadcast = Promise.resolve().then(() => writeContract.storeMedia(hash, result));
      const trackedBroadcast = activeBroadcast.then(
        (res) => {
          broadcastSettled = true;
          return res;
        },
        (rpcErr) => {
          broadcastSettled = true;
          if (rpcErr?.code === "TIMEOUT" || /timeout/i.test(rpcErr?.shortMessage || "")) {
            throw new BlockchainServiceError(
              "TX_SUBMISSION_UNCERTAIN",
              "Transaction submission timed out on RPC; broadcast status is unknown.",
              { httpStatus: 503, uncertain: true, meta: { walletAddress } }
            );
          }
          throw rpcErr;
        }
      );

      const tx = await withTimeout(
        trackedBroadcast,
        submitTimeoutMs,
        () =>
          new BlockchainServiceError(
            "TX_SUBMISSION_UNCERTAIN",
            "Transaction submission timed out locally; broadcast status is unknown.",
            { httpStatus: 503, uncertain: true, meta: { walletAddress } }
          )
      );

      if (!tx || typeof tx.hash !== "string" || !tx.hash) {
        throw new BlockchainServiceError(
          "TX_SUBMISSION_FAILED",
          "RPC did not return a valid transaction hash.",
          { httpStatus: 503, meta: { walletAddress } }
        );
      }

      logBlockchainDiagnostic("info", {
        operation: "submitToBlockchain",
        code: "TX_BROADCAST",
        expectedChainId: EXPECTED_CHAIN_ID.toString(),
        walletAddress,
        txHash: tx.hash,
        shortMessage: "Transaction submitted to RPC",
      });

      return tx;
    } catch (err) {
      if (!broadcastSettled && activeBroadcast) {
        // Never release the write queue merely because a timeout elapsed while
        // the underlying broadcast is unresolved; transition to "blocked" on timeout
        // and recover only once activeBroadcast settles.
        const queueHoldMs =
          deps.queueHoldTimeoutMs ??
          Math.max(rpcTimeoutMs, submitHttpTimeoutMs + 1_000);
        acquireProviderWork(provider);
        registerPendingBroadcast(
          activeBroadcast,
          queueHoldMs,
          "Prior storeMedia() broadcast exceeded safety timeout and remains unresolved."
        );

        // Process late settlement asynchronously without risking unhandled rejections.
        // Provider is destroyed only after late callback and any started confirmation
        // tracking finish.
        activeBroadcast.then(
          async (lateTx) => {
            try {
              if (lateTx && typeof lateTx.hash === "string" && lateTx.hash) {
                logBlockchainDiagnostic("info", {
                  operation: "submitToBlockchain",
                  code: "LATE_TX_BROADCAST",
                  expectedChainId: EXPECTED_CHAIN_ID.toString(),
                  walletAddress,
                  txHash: lateTx.hash,
                  shortMessage: "Timed-out submission resolved with txHash",
                });
                if (typeof deps.onLateBroadcast === "function") {
                  await deps.onLateBroadcast(lateTx, { provider });
                }
              }
            } catch (lateErr) {
              logBlockchainDiagnostic("error", {
                operation: "submitToBlockchain",
                code: "LATE_CALLBACK_ERROR",
                expectedChainId: EXPECTED_CHAIN_ID.toString(),
                walletAddress,
                shortMessage: sanitizeEthersErrorMessage(lateErr),
              });
            } finally {
              releaseProviderWork(provider);
            }
          },
          (lateRpcErr) => {
            try {
              logBlockchainDiagnostic("warn", {
                operation: "submitToBlockchain",
                code: "LATE_TX_REJECTED",
                expectedChainId: EXPECTED_CHAIN_ID.toString(),
                walletAddress,
                shortMessage: sanitizeEthersErrorMessage(lateRpcErr),
              });
            } finally {
              releaseProviderWork(provider);
            }
          }
        );
      } else {
        safeDestroyProvider(provider);
      }

      const classified = classifyRpcOrCallError(err, "submitToBlockchain", {
        walletAddress,
      });
      logBlockchainDiagnostic("error", {
        operation: "submitToBlockchain",
        code: classified.code,
        expectedChainId: EXPECTED_CHAIN_ID.toString(),
        actualChainId: classified.meta?.actualChainId,
        walletAddress,
        shortMessage: classified.meta?.shortMessage || classified.message,
      });
      throw classified;
    }
  };

  if (deps.skipWriteLock) {
    return executeWrite();
  }
  return enqueueWriteOperation(executeWrite);
};

function isDefinitiveRevertError(err) {
  if (!err) return false;
  if (err.code === "CALL_EXCEPTION") return true;
  if (err.receipt && err.receipt.status !== undefined && Number(err.receipt.status) === 0) {
    return true;
  }
  const msg = sanitizeEthersErrorMessage(err);
  return /execution reverted|transaction reverted/i.test(msg);
}

// ── CONFIRMATION ──────────────────────────────────────────────────────────────
/**
 * Wait for transaction confirmation receipt with bounded local timeout.
 * Distinguishes definitive revert/drop (`TX_CONFIRMATION_FAILED`) from local
 * wait timeout (`TX_CONFIRMATION_UNCERTAIN`), always preserving `tx.hash`.
 */
export const waitForTransactionConfirmation = async (tx, deps = {}) => {
  const confirmTimeoutMs = deps.confirmTimeoutMs ?? TX_CONFIRM_TIMEOUT_MS;
  const txHash = tx?.hash ?? null;
  const txProvider = tx?.provider ?? deps.provider ?? null;
  let waitSettled = true;
  let activeWait = null;

  acquireProviderWork(txProvider);

  try {
    waitSettled = false;
    activeWait = Promise.resolve().then(() => tx.wait());
    const trackedWait = activeWait.then(
      (receipt) => {
        waitSettled = true;
        return receipt;
      },
      (err) => {
        waitSettled = true;
        throw err;
      }
    );

    const receipt = await withTimeout(
      trackedWait,
      confirmTimeoutMs,
      () =>
        new BlockchainServiceError(
          "TX_CONFIRMATION_UNCERTAIN",
          "Confirmation wait timed out locally; transaction remains pending.",
          { httpStatus: 503, txHash, uncertain: true }
        )
    );

    if (!receipt || (receipt.status !== undefined && Number(receipt.status) === 0)) {
      throw new BlockchainServiceError(
        "TX_CONFIRMATION_FAILED",
        "Transaction mined with failed execution status.",
        { httpStatus: 503, txHash }
      );
    }

    releaseProviderWork(txProvider);
    return receipt;
  } catch (err) {
    if (!waitSettled && activeWait) {
      // Wait timed out locally while underlying provider polling may still run:
      // reconcile definitive late outcomes, retain pending on RPC errors, and
      // destroy provider only after all dependent work settles.
      activeWait.then(
        async (lateReceipt) => {
          try {
            if (typeof deps.onLateConfirmation === "function") {
              if (
                lateReceipt &&
                (lateReceipt.status === undefined || Number(lateReceipt.status) !== 0)
              ) {
                await deps.onLateConfirmation({
                  status: "confirmed",
                  txHash,
                  receipt: lateReceipt,
                });
              } else {
                await deps.onLateConfirmation({
                  status: "failed",
                  txHash,
                  receipt: lateReceipt ?? null,
                });
              }
            }
          } catch (lateErr) {
            logBlockchainDiagnostic("error", {
              operation: "waitForTransactionConfirmation",
              code: "LATE_CONFIRM_CALLBACK_ERROR",
              expectedChainId: EXPECTED_CHAIN_ID.toString(),
              txHash,
              shortMessage: sanitizeEthersErrorMessage(lateErr),
            });
          } finally {
            releaseProviderWork(txProvider);
          }
        },
        async (lateWaitErr) => {
          try {
            if (
              isDefinitiveRevertError(lateWaitErr) &&
              typeof deps.onLateConfirmation === "function"
            ) {
              await deps.onLateConfirmation({
                status: "failed",
                txHash,
                receipt: lateWaitErr?.receipt ?? null,
              });
            } else {
              logBlockchainDiagnostic("warn", {
                operation: "waitForTransactionConfirmation",
                code: "LATE_CONFIRM_UNRESOLVED",
                expectedChainId: EXPECTED_CHAIN_ID.toString(),
                txHash,
                shortMessage: sanitizeEthersErrorMessage(lateWaitErr),
              });
            }
          } catch (lateErr) {
            logBlockchainDiagnostic("error", {
              operation: "waitForTransactionConfirmation",
              code: "LATE_CONFIRM_CALLBACK_ERROR",
              expectedChainId: EXPECTED_CHAIN_ID.toString(),
              txHash,
              shortMessage: sanitizeEthersErrorMessage(lateErr),
            });
          } finally {
            releaseProviderWork(txProvider);
          }
        }
      );
    } else {
      releaseProviderWork(txProvider);
    }

    const classified =
      err instanceof BlockchainServiceError
        ? err
        : isDefinitiveRevertError(err)
        ? new BlockchainServiceError(
            "TX_CONFIRMATION_FAILED",
            sanitizeEthersErrorMessage(err),
            { httpStatus: 503, txHash }
          )
        : new BlockchainServiceError(
            "TX_CONFIRMATION_UNCERTAIN",
            sanitizeEthersErrorMessage(err),
            { httpStatus: 503, txHash, uncertain: true, retryable: true }
          );

    if (!classified.txHash && txHash) {
      classified.txHash = txHash;
    }

    logBlockchainDiagnostic("error", {
      operation: "waitForTransactionConfirmation",
      code: classified.code,
      expectedChainId: EXPECTED_CHAIN_ID.toString(),
      txHash,
      shortMessage: classified.message,
    });

    throw classified;
  }
};
