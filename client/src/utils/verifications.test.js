import test from "node:test";
import assert from "node:assert/strict";
import {
  computeVerificationMetrics,
  filterVerifications,
  formatConfidencePercent,
  normalizeBlockchainStatus,
  truncateMiddle,
} from "./verifications.js";

const SAMPLE_RECORDS = [
  {
    verificationId: "11111111-1111-1111-1111-111111111111",
    hash: "aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990000",
    result: "Real",
    confidence: "0.9400",
    time: "2026-12-01T10:00:00.000Z",
    txHash: "0xabc123",
    blockchainStatus: "confirmed",
  },
  {
    verificationId: "22222222-2222-2222-2222-222222222222",
    hash: "bbbb1111cccc2222dddd3333eeee4444ffff5555000011112222333344445555",
    result: "Fake",
    confidence: 0.87,
    time: "2026-12-03T12:00:00.000Z",
    txHash: "0xdef456",
    blockchainStatus: "pending",
  },
  {
    verificationId: "33333333-3333-3333-3333-333333333333",
    hash: "cccc1111dddd2222eeee3333ffff444400001111222233334444555566667777",
    result: "Fake",
    confidence: 0.72,
    time: "2026-12-02T08:00:00.000Z",
    txHash: null,
    blockchainStatus: "failed",
  },
  {
    verificationId: "44444444-4444-4444-4444-444444444444",
    hash: "dddd1111eeee2222ffff33330000111122223333444455556666777788889999",
    result: "Real",
    confidence: 0.99,
    time: "2026-11-28T09:00:00.000Z",
    txHash: null,
    blockchainStatus: "legacy",
  },
];

test("computeVerificationMetrics derives exact totals and recent records sorted newest first", () => {
  const metrics = computeVerificationMetrics(SAMPLE_RECORDS);
  assert.equal(metrics.total, 4);
  assert.equal(metrics.realCount, 2);
  assert.equal(metrics.fakeCount, 2);
  assert.equal(metrics.suspiciousCount, 0);
  assert.equal(metrics.confirmedCount, 1);
  assert.equal(metrics.pendingCount, 1);
  assert.equal(metrics.failedCount, 1);
  assert.equal(metrics.legacyCount, 1);
  assert.equal(metrics.recent[0].verificationId, "22222222-2222-2222-2222-222222222222");
  assert.equal(metrics.recent[3].verificationId, "44444444-4444-4444-4444-444444444444");
});

test("computeVerificationMetrics handles empty or invalid arrays cleanly", () => {
  const empty = computeVerificationMetrics([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.realCount, 0);
  assert.equal(empty.recent.length, 0);
  assert.equal(computeVerificationMetrics(null).total, 0);
});

test("filterVerifications filters by AI result, blockchain status, and search text", () => {
  assert.equal(filterVerifications(SAMPLE_RECORDS, { resultFilter: "real" }).length, 2);
  assert.equal(filterVerifications(SAMPLE_RECORDS, { resultFilter: "fake" }).length, 2);
  assert.equal(filterVerifications(SAMPLE_RECORDS, { blockchainFilter: "confirmed" }).length, 1);
  assert.equal(filterVerifications(SAMPLE_RECORDS, { blockchainFilter: "pending" }).length, 1);
  assert.equal(filterVerifications(SAMPLE_RECORDS, { blockchainFilter: "failed" }).length, 1);

  const byId = filterVerifications(SAMPLE_RECORDS, { search: "33333333" });
  assert.equal(byId.length, 1);
  assert.equal(byId[0].blockchainStatus, "failed");

  const byHash = filterVerifications(SAMPLE_RECORDS, { search: "aaaa1111" });
  assert.equal(byHash.length, 1);
  assert.equal(byHash[0].result, "Real");
});

test("formatConfidencePercent, normalizeBlockchainStatus, and truncateMiddle handle edge cases", () => {
  assert.equal(formatConfidencePercent("0.9400"), 94);
  assert.equal(formatConfidencePercent(0.875), 88);
  assert.equal(formatConfidencePercent(null), null);
  assert.equal(formatConfidencePercent("not-a-number"), null);

  assert.equal(normalizeBlockchainStatus("CONFIRMED"), "confirmed");
  assert.equal(normalizeBlockchainStatus(null), "unavailable");

  assert.equal(truncateMiddle("short"), "short");
  assert.equal(truncateMiddle("aaaa1111bbbb2222cccc3333", 6, 4), "aaaa11…3333");
});
