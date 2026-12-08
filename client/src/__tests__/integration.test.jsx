import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import axios from "axios";

import { DashboardView } from "../pages/Dashboard.jsx";
import { HistoryView } from "../pages/HistoryPage.jsx";
import { VerifyResultView } from "../pages/VerifyPage.jsx";
import AnalysisResults from "../components/AnalysisResults.jsx";
import AuthGateModal from "../components/AuthGateModal.jsx";
import { AuthProvider } from "../context/AuthContext.jsx";
import {
  getPublicVerifyUrl,
  getReportAPI,
  guestAnalyzeAPI,
  historyAPI,
  loginAPI,
  registerAPI,
  resolveBaseURL,
  saveGuestReportAPI,
  uploadAPI,
  verifyAPI,
} from "../services/api.js";

function renderWithRouter(element, initialEntries = ["/"]) {
  return renderToStaticMarkup(
    <StaticRouter location={initialEntries[0]}>{element}</StaticRouter>
  );
}

const VALID_TX_HASH = `0x${"ab".repeat(32)}`;
const SAMPLE_HASH_1 = "1".repeat(64);
const SAMPLE_HASH_2 = "2".repeat(64);
const SAMPLE_HASH_3 = "3".repeat(64);
const SAMPLE_HASH_4 = "4".repeat(64);

const MIXED_RECORDS = [
  {
    verificationId: "11111111-1111-1111-1111-111111111111",
    hash: SAMPLE_HASH_1,
    result: "Real",
    confidence: "0.9400",
    time: "2026-12-03T10:00:00.000Z",
    txHash: VALID_TX_HASH,
    blockchainStatus: "confirmed",
  },
  {
    verificationId: "22222222-2222-2222-2222-222222222222",
    hash: SAMPLE_HASH_2,
    result: "Fake",
    confidence: 0.88,
    time: "2026-12-02T10:00:00.000Z",
    txHash: VALID_TX_HASH,
    blockchainStatus: "pending",
  },
  {
    verificationId: "33333333-3333-3333-3333-333333333333",
    hash: SAMPLE_HASH_3,
    result: "Suspicious",
    confidence: 0.55,
    time: "2026-12-01T10:00:00.000Z",
    txHash: null,
    blockchainStatus: "failed",
  },
  {
    verificationId: "44444444-4444-4444-4444-444444444444",
    hash: SAMPLE_HASH_4,
    result: "Real",
    confidence: null,
    time: "2026-11-29T10:00:00.000Z",
    txHash: null,
    blockchainStatus: "legacy",
  },
];

// 1. Dashboard with zero records
test("Scenario 1: Dashboard renders zero counts and honest empty states when records are empty", () => {
  const html = renderWithRouter(
    <DashboardView userName="Alice" records={[]} loading={false} error={null} />
  );
  assert.match(html, /Welcome back, Alice/);
  assert.match(html, /No records yet/);
  assert.match(html, /No recent activity/);
  assert.match(html, /href="#workspace"/);
  assert.match(html, /href="\/history"/);
});

// 2 & 3. Dashboard with Real, Fake, Suspicious + confirmed, pending, failed, legacy
test("Scenarios 2 & 3: Dashboard accurately renders Real/Fake/Suspicious and blockchain status counts", () => {
  const html = renderWithRouter(
    <DashboardView userName="Analyst" records={MIXED_RECORDS} loading={false} error={null} />
  );
  assert.match(html, /1 suspicious excluded/);
  assert.match(html, /1 legacy record\(s\)/);
  assert.match(html, /Real \(2\)/);
  assert.match(html, /Fake \(1\)/);
  assert.match(html, /Suspicious \(1\)/);
  assert.match(html, /Confirmed \(1\)/);
  assert.match(html, /Pending \(1\)/);
  assert.match(html, /Failed \(1\)/);
  assert.match(html, /Legacy \(1\)/);
  // Numeric string confidence "0.9400" rendered as 94% AI-generated score
  assert.match(html, /94% AI-generated score/);
  // Null confidence on legacy record does not emit "0% AI-generated score"
  assert.doesNotMatch(html, /0% AI-generated score/);
});

// 4. History populated with multiple records
test("Scenario 4: History renders desktop table and mobile cards with accurate fields", () => {
  const html = renderWithRouter(
    <HistoryView data={MIXED_RECORDS} loading={false} error={null} />
  );
  assert.match(html, /Showing 4 of 4 records/);
  assert.match(html, /94%/);
  assert.match(html, /88%/);
  assert.match(html, /55%/);
  assert.match(html, /Unavailable/);
  assert.match(html, /\/verify\/11111111-1111-1111-1111-111111111111/);
  assert.match(html, /Confirmed/);
  assert.match(html, /Pending/);
  assert.match(html, /Failed/);
  assert.match(html, /Legacy/);
  assert.doesNotMatch(html, />0%</);
});

// 5. History search and filters
test("Scenario 5: History client-side search and result/blockchain filters filter accurately", () => {
  const fakeOnly = renderWithRouter(
    <HistoryView data={MIXED_RECORDS} initialResultFilter="fake" />
  );
  assert.match(fakeOnly, /Showing 1 of 4 records/);
  assert.match(fakeOnly, /22222222/);

  const pendingOnly = renderWithRouter(
    <HistoryView data={MIXED_RECORDS} initialBlockchainFilter="pending" />
  );
  assert.match(pendingOnly, /Showing 1 of 4 records/);

  const searchEmpty = renderWithRouter(
    <HistoryView data={MIXED_RECORDS} initialSearch="nonexistent-hash" />
  );
  assert.match(searchEmpty, /Showing 0 of 4 records/);
  assert.match(searchEmpty, /No matching records/);
});

// 6. Analysis Results with successful AI result + confirmed blockchain tx
test("Scenario 6: AnalysisResults renders confirmed AI result, hash, verification link, and explorer URL", () => {
  const html = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        ai: { result: "Real", confidence: "0.9600" },
        hash: SAMPLE_HASH_1,
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(html, /AI Forensics/);
  assert.match(html, /AI-Generated Score/);
  assert.doesNotMatch(html, /Model Confidence/);
  assert.match(html, /Cryptographic Proof/);
  assert.match(html, /Blockchain Provenance/);
  assert.match(html, /96%/);
  assert.match(html, /Confirmed/);
  assert.match(html, new RegExp(`https://sepolia\\.etherscan\\.io/tx/${VALID_TX_HASH}`));
  assert.match(html, /Download PDF Certificate/);
});

// 7. Analysis Results with failed blockchain status and null txHash
test("Scenario 7: AnalysisResults shows Failed without explorer link when txHash is null", () => {
  const html = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "33333333-3333-3333-3333-333333333333",
        ai: { result: "Fake", confidence: 0.91 },
        hash: SAMPLE_HASH_3,
        txHash: null,
        blockchainStatus: "failed",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(html, /Fake/);
  assert.match(html, /91%/);
  assert.match(html, /Failed/);
  assert.match(html, /No transaction hash recorded/);
  assert.doesNotMatch(html, /etherscan\.io/);
  assert.doesNotMatch(html, />Confirmed</);
});

// 8. Analysis Results with pending blockchain status
test("Scenario 8: AnalysisResults renders Pending blockchain status accurately", () => {
  const html = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "22222222-2222-2222-2222-222222222222",
        ai: { result: "Real", confidence: 0.85 },
        hash: SAMPLE_HASH_2,
        txHash: VALID_TX_HASH,
        blockchainStatus: "pending",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(html, /Pending/);
  assert.doesNotMatch(html, />Confirmed</);
  assert.match(html, /View on Explorer/);
});

// 9. Public verification with valid confirmed record
test("Scenario 9: VerifyResultView renders valid confirmed record with numeric-string confidence and explorer link", () => {
  const html = renderWithRouter(
    <VerifyResultView
      verificationId="11111111-1111-1111-1111-111111111111"
      loading={false}
      error={null}
      data={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        hash: SAMPLE_HASH_1,
        result: "Real",
        confidence: "0.9400",
        verifiedAt: "2026-12-03T10:00:00.000Z",
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
      }}
    />
  );
  assert.match(html, /AI Classification/);
  assert.match(html, /AI-Generated Score/);
  assert.match(html, /Blockchain Status/);
  assert.match(html, /Real/);
  assert.match(html, /Confirmed/);
  assert.match(html, /94%/);
  assert.match(html, /anchored and confirmed on the blockchain/i);
  assert.match(html, /View on Explorer/);
});

// 10. Public verification when DB exists but on-chain confirmation failed + on-chain lookup not found
test("Scenario 10: Public verification distinguishes DB existence from failed on-chain record and handles Not Found", () => {
  const verifyPageHtml = renderWithRouter(
    <VerifyResultView
      verificationId="33333333-3333-3333-3333-333333333333"
      loading={false}
      error={null}
      data={{
        verificationId: "33333333-3333-3333-3333-333333333333",
        hash: SAMPLE_HASH_3,
        result: "Suspicious",
        confidence: 0.55,
        verifiedAt: "2026-12-01T10:00:00.000Z",
        txHash: null,
        blockchainStatus: "failed",
      }}
    />
  );
  assert.match(verifyPageHtml, /Suspicious/);
  assert.doesNotMatch(verifyPageHtml, /AI Generated \/ Fake/);
  assert.match(verifyPageHtml, /Failed/);
  assert.match(verifyPageHtml, /Database record exists, but blockchain confirmation failed/i);
  assert.match(verifyPageHtml, /No transaction hash recorded/);
  assert.doesNotMatch(verifyPageHtml, /etherscan\.io/);

  const notFoundLookupHtml = renderWithRouter(
    <AnalysisResults
      verifyResult={{ verified: false, message: "No record found on blockchain" }}
    />
  );
  assert.match(notFoundLookupHtml, /On-Chain Hash Verification/);
  assert.match(notFoundLookupHtml, /Not Found/);
  assert.match(notFoundLookupHtml, /No record found on blockchain/);
});

// 11. API error and loading states
test("Scenario 11: Loading and API error states render cleanly across Dashboard, History, Verify, and AnalysisResults", () => {
  assert.match(
    renderWithRouter(<DashboardView loading={true} />),
    /Loading verification metrics/
  );
  assert.match(
    renderWithRouter(<DashboardView loading={false} error="Server unreachable" />),
    /Server unreachable/
  );
  assert.match(
    renderWithRouter(<HistoryView loading={true} />),
    /Loading verification history/
  );
  assert.match(
    renderWithRouter(<HistoryView loading={false} error="History failed" />),
    /History failed/
  );
  assert.match(
    renderWithRouter(<VerifyResultView verificationId="abc" loading={true} />),
    /Loading verification record/
  );
  assert.match(
    renderWithRouter(<VerifyResultView verificationId="abc" loading={false} error="Verification record not found" />),
    /Verification record not found/
  );
  assert.match(
    renderWithRouter(<AnalysisResults loading={true} />),
    /Running AI forensic analysis/
  );
  assert.match(
    renderWithRouter(<AnalysisResults verifyError="Blockchain lookup timed out" />),
    /Blockchain lookup timed out/
  );
});

// 12. Missing or malformed optional response fields
test("Scenario 12: Missing or malformed optional fields never show 0% confidence or broken explorer links", () => {
  const analysisHtml = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: null,
        ai: { result: "Real", confidence: undefined },
        hash: undefined,
        txHash: "not-a-valid-hash",
        blockchainStatus: "unknown-status",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(analysisHtml, />N\/A</);
  assert.match(analysisHtml, />Unavailable</);
  assert.doesNotMatch(analysisHtml, />0%</);
  assert.doesNotMatch(analysisHtml, /etherscan\.io/);

  const verifyHtml = renderWithRouter(
    <VerifyResultView
      verificationId="44444444-4444-4444-4444-444444444444"
      loading={false}
      error={null}
      data={{
        result: null,
        confidence: "invalid",
        hash: null,
        verifiedAt: "invalid-date",
        txHash: null,
        blockchainStatus: null,
      }}
    />
  );
  assert.match(verifyHtml, /Unknown/);
  assert.match(verifyHtml, /Unavailable/);
  assert.doesNotMatch(verifyHtml, />0%</);
  assert.doesNotMatch(verifyHtml, /etherscan\.io/);
});

// API helper contract verification with mocked axios adapter (zero live network calls)
test("API helpers preserve exact routes, methods, and Authorization headers", async () => {
  const calls = [];
  const originalAdapter = axios.defaults.adapter;
  axios.defaults.adapter = async (config) => {
    calls.push({
      method: config.method?.toUpperCase(),
      url: config.url,
      auth: config.headers?.Authorization || config.headers?.get?.("Authorization") || null,
      data: config.data,
    });
    return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config };
  };

  try {
    await registerAPI("Test", "test@example.com", "password123");
    await loginAPI("test@example.com", "password123");
    await historyAPI("jwt-token-123");
    await uploadAPI({ fakeForm: true }, "jwt-token-123");
    await verifyAPI({ fakeForm: true });
    await guestAnalyzeAPI({ fakeForm: true });
    await saveGuestReportAPI("guest-tok-1", "jwt-token-123");
    await getReportAPI("11111111-1111-4111-8111-111111111111", "jwt-token-123");

    assert.equal(calls.length, 8);
    assert.ok(calls[0].url.endsWith("/api/auth/register"));
    assert.equal(calls[0].auth, null);
    assert.ok(calls[1].url.endsWith("/api/auth/login"));
    assert.equal(calls[1].auth, null);
    assert.ok(calls[2].url.endsWith("/api/history"));
    assert.equal(calls[2].auth, "Bearer jwt-token-123");
    assert.ok(calls[3].url.endsWith("/api/upload"));
    assert.equal(calls[3].auth, "Bearer jwt-token-123");
    assert.ok(calls[4].url.endsWith("/api/verify"));
    assert.equal(calls[4].auth, null);
    assert.ok(calls[5].url.endsWith("/api/analyze/guest"));
    assert.equal(calls[5].auth, null);
    assert.ok(calls[6].url.endsWith("/api/reports/save"));
    assert.equal(calls[6].auth, "Bearer jwt-token-123");
    assert.ok(calls[7].url.endsWith("/api/reports/11111111-1111-4111-8111-111111111111"));
    assert.equal(calls[7].auth, "Bearer jwt-token-123");
  } finally {
    axios.defaults.adapter = originalAdapter;
  }
});

// Fix 2: API base URL normalization for VerifyPage & shared services
test("Fix 2: resolveBaseURL and getPublicVerifyUrl normalize all URL variants consistently", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  const expected = `https://example.com/api/verify/${id}`;

  assert.equal(getPublicVerifyUrl(id, resolveBaseURL("https://example.com")), expected);
  assert.equal(getPublicVerifyUrl(id, resolveBaseURL("https://example.com/")), expected);
  assert.equal(getPublicVerifyUrl(id, resolveBaseURL("https://example.com/api")), expected);
  assert.equal(getPublicVerifyUrl(id, resolveBaseURL("https://example.com/api/")), expected);

  // Default fallback preserves production Render endpoint
  assert.equal(
    getPublicVerifyUrl(id, resolveBaseURL("")),
    `https://verix-ai-1doz.onrender.com/api/verify/${id}`
  );
});

// UI Persistence Warning handling for dbSynced and persistenceWarning
test("AnalysisResults separates blockchainStatus from dbSynced and shows safe persistence warning only when dbSynced === false", () => {
  // 1. dbSynced: true -> no warning
  const syncedHtml = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        ai: { result: "Real", confidence: 0.04 },
        hash: SAMPLE_HASH_1,
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
        dbSynced: true,
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(syncedHtml, /Confirmed/);
  assert.doesNotMatch(syncedHtml, /Database Synchronization Notice/);

  // 2. Missing dbSynced -> no warning
  const missingDbSyncedHtml = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        ai: { result: "Real", confidence: 0.04 },
        hash: SAMPLE_HASH_1,
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(missingDbSyncedHtml, /Confirmed/);
  assert.doesNotMatch(missingDbSyncedHtml, /Database Synchronization Notice/);

  // 3. Confirmed blockchain tx with dbSynced: false & safe persistenceWarning -> preserves Confirmed AND renders warning banner
  const dbFailedSafeHtml = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        ai: { result: "Real", confidence: 0.04 },
        hash: SAMPLE_HASH_1,
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
        dbSynced: false,
        persistenceWarning: "Transaction confirmed on-chain, but database synchronization failed.",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(dbFailedSafeHtml, /Confirmed/);
  assert.match(dbFailedSafeHtml, /verix-alert-warning/);
  assert.match(dbFailedSafeHtml, /Database Synchronization Notice/);
  assert.match(dbFailedSafeHtml, /Transaction confirmed on-chain, but database synchronization failed\./);
  assert.match(dbFailedSafeHtml, new RegExp(`https://sepolia\\.etherscan\\.io/tx/${VALID_TX_HASH}`));

  // 4. dbSynced: false with unsafe internal error text -> renders Confirmed + safe generic fallback without leaking SQL/credentials
  const dbFailedUnsafeHtml = renderWithRouter(
    <AnalysisResults
      result={{
        verificationId: "11111111-1111-1111-1111-111111111111",
        ai: { result: "Real", confidence: 0.04 },
        hash: SAMPLE_HASH_1,
        txHash: VALID_TX_HASH,
        blockchainStatus: "confirmed",
        dbSynced: false,
        persistenceWarning: "SELECT * FROM verifications failed: ECONNREFUSED postgresql://secret@db/verix",
      }}
      onDownloadPDF={() => {}}
    />
  );
  assert.match(dbFailedUnsafeHtml, /Confirmed/);
  assert.match(dbFailedUnsafeHtml, /Database Synchronization Notice/);
  assert.match(dbFailedUnsafeHtml, /could not be fully synchronized with your database history/);
  assert.doesNotMatch(dbFailedUnsafeHtml, /SELECT/);
  assert.doesNotMatch(dbFailedUnsafeHtml, /ECONNREFUSED/);
  assert.doesNotMatch(dbFailedUnsafeHtml, /postgresql:\/\//);
});

test("Guest AnalysisResults shows temporary notice, Not recorded blockchain badge, and gated actions; AuthGateModal preserves context", () => {
  const guestResult = {
    guest: true,
    temporary: true,
    verificationId: null,
    ai: { result: "Real", confidence: 0.06 },
    hash: SAMPLE_HASH_1,
    txHash: null,
    blockchainStatus: "not_recorded",
    guestToken: "signed-guest-token",
  };

  const guestHtml = renderWithRouter(
    <AnalysisResults
      result={guestResult}
      isAuthenticated={false}
      onDownloadPDF={() => {}}
      onSaveToHistory={() => {}}
    />
  );

  assert.match(guestHtml, /Temporary Guest Analysis/);
  assert.match(guestHtml, /Not recorded/);
  assert.doesNotMatch(guestHtml, />Confirmed</);
  assert.match(guestHtml, /Save to History \(Account Required\)/);
  assert.match(guestHtml, /Download PDF Certificate \(Sign in Required\)/);
  assert.match(guestHtml, /not cryptographic proof/i);

  const modalHtml = renderWithRouter(
    <AuthProvider>
      <AuthGateModal
        open={true}
        pendingAction="download_pdf"
        guestResult={guestResult}
        onClose={() => {}}
        onAuthenticated={() => {}}
      />
    </AuthProvider>
  );
  assert.match(modalHtml, /Sign in to download your PDF report/);
  assert.match(modalHtml, /Preserved guest result/);
  assert.match(modalHtml, /Create account/);
  assert.match(modalHtml, /Sign in &amp; continue/);
});
