import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getReportAPI, historyAPI } from "../services/api";
import AppShell from "../components/AppShell";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Input,
  Loader,
  SectionHeader,
} from "../components/ui";
import { AiResultBadge, BlockchainStatusBadge } from "../components/VerificationBadges";
import {
  filterVerifications,
  formatConfidencePercent,
  formatTimestamp,
  truncateMiddle,
} from "../utils/verifications";
import { generateVerificationPdf } from "../utils/workspace";
import "../styles/DashboardHistory.css";

const RESULT_FILTERS = [
  { value: "all", label: "All results" },
  { value: "real", label: "Real" },
  { value: "fake", label: "Fake" },
  { value: "suspicious", label: "Suspicious" },
];

const BLOCKCHAIN_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "confirmed", label: "Confirmed" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
];

export const HistoryView = ({
  data = [],
  loading = false,
  error = null,
  onRetry,
  onDownloadReport,
  downloadingId = null,
  initialSearch = "",
  initialResultFilter = "all",
  initialBlockchainFilter = "all",
}) => {
  const [search, setSearch] = useState(initialSearch);
  const [resultFilter, setResultFilter] = useState(initialResultFilter);
  const [blockchainFilter, setBlockchainFilter] = useState(initialBlockchainFilter);

  const filtered = useMemo(
    () =>
      filterVerifications(data, {
        search,
        resultFilter,
        blockchainFilter,
      }),
    [data, search, resultFilter, blockchainFilter]
  );

  const hasActiveFilters =
    search.trim() !== "" || resultFilter !== "all" || blockchainFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setResultFilter("all");
    setBlockchainFilter("all");
  };

  return (
    <>
      <SectionHeader
        eyebrow="Audit Log"
        title="Verification History"
        subtitle="Inspect authenticated media analyses, SHA-256 digests, and blockchain provenance."
        size="lg"
        actions={
          <Link to="/#workspace" className="verix-btn verix-btn-primary verix-btn-sm">
            Analyze Media
          </Link>
        }
      />

      <div className="verix-history-controls">
        <Input
          placeholder="Search by verification ID, SHA-256 hash, result, or tx hash..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search verification history"
        />

        <div className="verix-filter-groups">
          <div className="verix-filter-row" role="group" aria-label="Filter by AI result">
            <span className="verix-filter-label">AI Result:</span>
            {RESULT_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`verix-filter-chip ${resultFilter === opt.value ? "active" : ""}`}
                onClick={() => setResultFilter(opt.value)}
                aria-pressed={resultFilter === opt.value}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="verix-filter-row" role="group" aria-label="Filter by blockchain status">
            <span className="verix-filter-label">Blockchain:</span>
            {BLOCKCHAIN_FILTERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`verix-filter-chip ${blockchainFilter === opt.value ? "active" : ""}`}
                onClick={() => setBlockchainFilter(opt.value)}
                aria-pressed={blockchainFilter === opt.value}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {!loading && !error && (
          <div className="verix-history-meta-bar">
            <span>
              Showing {filtered.length} of {data.length} record{data.length === 1 ? "" : "s"}
            </span>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}
      </div>

      {loading && (
        <Card padding="md">
          <Loader label="Loading verification history..." />
        </Card>
      )}

      {!loading && error && (
        <Alert variant="danger" title="Failed to load verification history">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-3)", flexWrap: "wrap" }}>
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {!loading && !error && filtered.length === 0 && (
        <EmptyState
          title={hasActiveFilters ? "No matching records" : "No verification history yet"}
          description={
            hasActiveFilters
              ? "Try clearing your search query or adjusting the active filters."
              : "Upload and analyze an image in the workspace to create your first verification record."
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                Reset filters
              </Button>
            ) : (
              <Link to="/#workspace" className="verix-btn verix-btn-primary verix-btn-sm">
                Analyze Media
              </Link>
            )
          }
        />
      )}

      {!loading && !error && filtered.length > 0 && (
        <>
          <div className="verix-table-wrap">
            <table className="verix-table">
              <thead>
                <tr>
                  <th>Verification ID</th>
                  <th>AI Result</th>
                  <th>AI-Generated Score</th>
                  <th>SHA-256 Hash</th>
                  <th>Blockchain</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, index) => {
                  const confidencePct = formatConfidencePercent(item.confidence);
                  return (
                    <tr key={item.verificationId || `${item.hash}-${index}`}>
                      <td className="verix-mono-cell" title={item.verificationId || "Unavailable"}>
                        {item.verificationId ? truncateMiddle(item.verificationId, 8, 4) : "Unavailable"}
                      </td>
                      <td>
                        <AiResultBadge result={item.result} />
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {confidencePct !== null ? `${confidencePct}%` : "Unavailable"}
                      </td>
                      <td className="verix-mono-cell" title={item.hash}>
                        {truncateMiddle(item.hash, 10, 8)}
                      </td>
                      <td>
                        <BlockchainStatusBadge status={item.blockchainStatus} />
                      </td>
                      <td style={{ color: "var(--text-secondary)", fontSize: "var(--text-xs)", whiteSpace: "nowrap" }}>
                        {formatTimestamp(item.time)}
                      </td>
                      <td>
                        {item.verificationId ? (
                          <div className="verix-inline-actions">
                            <Link
                              to={`/verify/${item.verificationId}`}
                              className="verix-btn verix-btn-ghost verix-btn-sm"
                            >
                              Verify Page
                            </Link>
                            {onDownloadReport && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={downloadingId === item.verificationId}
                                onClick={() => onDownloadReport(item)}
                              >
                                {downloadingId === item.verificationId ? "Exporting…" : "PDF"}
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: "var(--text-muted)", fontSize: "var(--text-xs)" }}>
                            Unavailable
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="verix-history-cards">
            {filtered.map((item, index) => {
              const confidencePct = formatConfidencePercent(item.confidence);
              return (
                <Card key={item.verificationId || `${item.hash}-${index}`} padding="sm">
                  <div className="verix-history-item-head">
                    <AiResultBadge result={item.result} />
                    <BlockchainStatusBadge status={item.blockchainStatus} />
                  </div>

                  <div className="verix-history-kv">
                    <span className="verix-history-k">Verification ID</span>
                    <span className="verix-history-v verix-mono">
                      {item.verificationId || "Unavailable"}
                    </span>
                  </div>

                  <div className="verix-history-kv">
                    <span className="verix-history-k">AI-Generated Score</span>
                    <span className="verix-history-v">
                      {confidencePct !== null ? `${confidencePct}%` : "Unavailable"}
                    </span>
                  </div>

                  <div className="verix-history-kv">
                    <span className="verix-history-k">SHA-256 Hash</span>
                    <span className="verix-history-v verix-mono">{item.hash || "Unavailable"}</span>
                  </div>

                  {item.txHash && (
                    <div className="verix-history-kv">
                      <span className="verix-history-k">Tx Hash</span>
                      <span className="verix-history-v verix-mono">{item.txHash}</span>
                    </div>
                  )}

                  <div className="verix-history-kv">
                    <span className="verix-history-k">Created</span>
                    <span className="verix-history-v">{formatTimestamp(item.time)}</span>
                  </div>

                  {item.verificationId && (
                    <div className="verix-history-card-foot">
                      {onDownloadReport && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={downloadingId === item.verificationId}
                          onClick={() => onDownloadReport(item)}
                        >
                          {downloadingId === item.verificationId ? "Exporting…" : "Download PDF"}
                        </Button>
                      )}
                      <Link
                        to={`/verify/${item.verificationId}`}
                        className="verix-btn verix-btn-secondary verix-btn-sm"
                      >
                        Open Public Verification
                      </Link>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
};

const HistoryPage = () => {
  const { token, logout } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);

  const loadHistory = useCallback(() => {
    if (!token) {
      navigate("/login", { state: { from: "/history" }, replace: true });
      return;
    }

    setLoading(true);
    setError(null);

    historyAPI(token)
      .then((res) => {
        setData(Array.isArray(res.data) ? res.data : []);
        setLoading(false);
      })
      .catch((err) => {
        console.error("History fetch error:", err.message);
        setLoading(false);

        if (err.response?.status === 401) {
          logout();
          navigate("/login", { state: { from: "/history" }, replace: true });
        } else {
          setError(err.response?.data?.error || "Failed to load history. Please try again.");
        }
      });
  }, [token, navigate, logout]);

  const handleDownloadSavedReport = useCallback(
    async (item) => {
      if (!token || !item?.verificationId) return;
      setDownloadingId(item.verificationId);
      setError(null);
      try {
        const res = await getReportAPI(item.verificationId, token);
        const report = res.data;
        const pct = formatConfidencePercent(report.confidence);
        await generateVerificationPdf({
          report: {
            verificationId: report.verificationId,
            ai: { result: report.result, confidence: report.confidence },
            hash: report.hash,
            blockchainStatus: report.blockchainStatus,
          },
          confidencePct: pct,
          timestampText: `Recorded: ${formatTimestamp(report.verifiedAt)}`,
          origin: window.location.origin,
          jsPDF,
          QRCode,
          filename: `verix-report-${report.verificationId.slice(0, 8)}.pdf`,
        });
      } catch (err) {
        if (err.response?.status === 401) {
          logout();
          navigate("/login", { state: { from: "/history" }, replace: true });
        } else {
          setError(err.response?.data?.error || "Unable to download this report.");
        }
      } finally {
        setDownloadingId(null);
      }
    },
    [token, logout, navigate]
  );

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <AppShell layout="wide">
      <HistoryView
        data={data}
        loading={loading}
        error={error}
        onRetry={loadHistory}
        onDownloadReport={handleDownloadSavedReport}
        downloadingId={downloadingId}
      />
    </AppShell>
  );
};

export default HistoryPage;
