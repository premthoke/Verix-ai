/**
 * Pure utilities for computing dashboard metrics and filtering verification records
 * returned by GET /api/history:
 *   { verificationId, hash, result, confidence, time, txHash, blockchainStatus }
 */

export function normalizeResultLabel(result) {
  if (typeof result !== "string") return "";
  return result.trim().toLowerCase();
}

export function normalizeBlockchainStatus(status) {
  if (typeof status !== "string") return "unavailable";
  const normalized = status.trim().toLowerCase();
  if (["confirmed", "pending", "failed", "legacy", "not_recorded"].includes(normalized)) {
    return normalized;
  }
  return "unavailable";
}

export function describeBlockchainStatus(status) {
  const normalized = normalizeBlockchainStatus(status);
  switch (normalized) {
    case "confirmed":
      return "Verification record is anchored and confirmed on the blockchain.";
    case "pending":
      return "Database record exists; blockchain transaction confirmation is pending.";
    case "failed":
      return "Database record exists, but blockchain confirmation failed.";
    case "legacy":
      return "Database record exists from before blockchain status tracking.";
    case "not_recorded":
      return "Not recorded on the blockchain. Temporary guest results are not written to chain.";
    default:
      return "Database record exists; on-chain status is unavailable.";
  }
}

export function formatConfidencePercent(confidence) {
  if (confidence === null || confidence === undefined || confidence === "") {
    return null;
  }
  const num = Number(confidence);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(0, Math.min(1, num));
  return Math.round(clamped * 100);
}

export function formatTimestamp(time) {
  if (!time) return "Unavailable";
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.toLocaleString();
}

export function truncateMiddle(value, start = 8, end = 6) {
  if (typeof value !== "string" || !value) return "—";
  if (value.length <= start + end + 3) return value;
  return `${value.slice(0, start)}…${value.slice(-end)}`;
}

/**
 * Compute aggregate counts from real API records without fabricating missing data.
 */
export function computeVerificationMetrics(records) {
  const list = Array.isArray(records) ? records : [];

  let realCount = 0;
  let fakeCount = 0;
  let suspiciousCount = 0;
  let confirmedCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let legacyCount = 0;

  for (const item of list) {
    const res = normalizeResultLabel(item?.result);
    if (res === "real") realCount += 1;
    else if (res === "fake") fakeCount += 1;
    else if (res === "suspicious") suspiciousCount += 1;

    const chain = normalizeBlockchainStatus(item?.blockchainStatus);
    if (chain === "confirmed") confirmedCount += 1;
    else if (chain === "pending") pendingCount += 1;
    else if (chain === "failed") failedCount += 1;
    else if (chain === "legacy") legacyCount += 1;
  }

  const recent = [...list]
    .sort((a, b) => {
      const ta = Date.parse(a?.time);
      const tb = Date.parse(b?.time);
      if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
      if (Number.isNaN(ta)) return 1;
      if (Number.isNaN(tb)) return -1;
      return tb - ta;
    })
    .slice(0, 5);

  return {
    total: list.length,
    realCount,
    fakeCount,
    suspiciousCount,
    confirmedCount,
    pendingCount,
    failedCount,
    legacyCount,
    recent,
  };
}

/**
 * Client-side search and filtering across records already returned by GET /api/history.
 */
export function filterVerifications(
  records,
  { search = "", resultFilter = "all", blockchainFilter = "all" } = {}
) {
  const list = Array.isArray(records) ? records : [];
  const query = search.trim().toLowerCase();

  return list.filter((item) => {
    const res = normalizeResultLabel(item?.result);
    const chain = normalizeBlockchainStatus(item?.blockchainStatus);

    if (resultFilter !== "all" && res !== resultFilter) {
      return false;
    }

    if (blockchainFilter !== "all" && chain !== blockchainFilter) {
      return false;
    }

    if (!query) return true;

    const haystacks = [
      item?.verificationId,
      item?.hash,
      item?.result,
      item?.txHash,
      item?.blockchainStatus,
    ]
      .filter((v) => typeof v === "string")
      .map((v) => v.toLowerCase());

    return haystacks.some((val) => val.includes(query));
  });
}
