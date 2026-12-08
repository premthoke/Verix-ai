import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { historyAPI } from "../services/api";
import {
  computeVerificationMetrics,
  formatConfidencePercent,
  formatTimestamp,
  truncateMiddle,
} from "../utils/verifications";
import { Alert, Button, Card, EmptyState, Loader, SectionHeader, StatusBadge } from "../components/ui";
import { AiResultBadge, BlockchainStatusBadge } from "../components/VerificationBadges";
import "../styles/DashboardHistory.css";

export const DashboardView = ({
  userName,
  records = [],
  loading = false,
  error = null,
  onRetry,
}) => {
  const metrics = useMemo(() => computeVerificationMetrics(records), [records]);
  const pct = (count) => (metrics.total > 0 ? (count / metrics.total) * 100 : 0);

  return (
    <section className="verix-dashboard" aria-label="Authenticated verification dashboard">
      {/* Welcome Header */}
      <div className="verix-dash-banner">
        <div>
          <div className="verix-section-eyebrow">Security Overview</div>
          <h1 style={{ marginBottom: "var(--space-1)", fontSize: "var(--text-2xl)" }}>
            Welcome back, {userName || "Analyst"}
          </h1>
          <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
            Live summary of your authenticated media verifications and on-chain status.
          </p>
        </div>

        <div className="verix-dash-actions">
          <a href="#workspace" className="verix-btn verix-btn-primary">
            Analyze Media
          </a>
          <Link to="/history" className="verix-btn verix-btn-secondary">
            View Full History
          </Link>
        </div>
      </div>

      {loading && (
        <Card padding="md">
          <Loader label="Loading verification metrics..." />
        </Card>
      )}

      {!loading && error && (
        <Alert variant="danger" title="Could not load dashboard metrics">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-3)", flexWrap: "wrap" }}>
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {!loading && !error && (
        <>
          {/* KPI Metric Cards */}
          <div className="verix-metrics-grid">
            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Total Verifications</span>
                <StatusBadge variant="info" size="sm">All</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.total}</div>
              <div className="verix-metric-sub">User-scoped verification records</div>
            </div>

            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Real Results</span>
                <StatusBadge variant="success" size="sm" dot>Real</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.realCount}</div>
              <div className="verix-metric-sub">
                {metrics.suspiciousCount > 0
                  ? `${metrics.suspiciousCount} suspicious excluded`
                  : "Classified authentic by AI"}
              </div>
            </div>

            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Fake Results</span>
                <StatusBadge variant="failed" size="sm" dot>Fake</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.fakeCount}</div>
              <div className="verix-metric-sub">Flagged as AI-generated or altered</div>
            </div>

            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Blockchain Confirmed</span>
                <StatusBadge variant="success" size="sm" dot>Confirmed</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.confirmedCount}</div>
              <div className="verix-metric-sub">On-chain transaction finalized</div>
            </div>

            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Blockchain Pending</span>
                <StatusBadge variant="pending" size="sm" dot>Pending</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.pendingCount}</div>
              <div className="verix-metric-sub">Awaiting on-chain confirmation</div>
            </div>

            <div className="verix-metric-card">
              <div className="verix-metric-top">
                <span className="verix-metric-label">Blockchain Failed</span>
                <StatusBadge variant="failed" size="sm" dot>Failed</StatusBadge>
              </div>
              <div className="verix-metric-value">{metrics.failedCount}</div>
              <div className="verix-metric-sub">
                {metrics.legacyCount > 0
                  ? `${metrics.legacyCount} legacy record(s)`
                  : "On-chain write did not confirm"}
              </div>
            </div>
          </div>

          {/* Distribution & Recent Activity */}
          <div className="verix-dash-split">
            <Card padding="md">
              <SectionHeader
                title="Verification Breakdown"
                subtitle="Proportional distribution across recorded results."
                size="sm"
              />

              {metrics.total === 0 ? (
                <EmptyState
                  title="No records yet"
                  description="Upload and analyze an image in the workspace below to populate distributions."
                />
              ) : (
                <div className="verix-breakdown-list">
                  <div className="verix-breakdown-block">
                    <div className="verix-breakdown-head">
                      <span>AI Classification</span>
                      <span>{metrics.total} total</span>
                    </div>
                    <div className="verix-seg-bar" role="img" aria-label={`AI breakdown: ${metrics.realCount} real, ${metrics.fakeCount} fake, ${metrics.suspiciousCount} suspicious`}>
                      {metrics.realCount > 0 && (
                        <div className="verix-seg-slice verix-seg-real" style={{ width: `${pct(metrics.realCount)}%` }} />
                      )}
                      {metrics.suspiciousCount > 0 && (
                        <div className="verix-seg-slice verix-seg-suspicious" style={{ width: `${pct(metrics.suspiciousCount)}%` }} />
                      )}
                      {metrics.fakeCount > 0 && (
                        <div className="verix-seg-slice verix-seg-fake" style={{ width: `${pct(metrics.fakeCount)}%` }} />
                      )}
                    </div>
                    <div className="verix-legend">
                      <span className="verix-legend-item">
                        <span className="verix-legend-dot verix-seg-real" /> Real ({metrics.realCount})
                      </span>
                      <span className="verix-legend-item">
                        <span className="verix-legend-dot verix-seg-fake" /> Fake ({metrics.fakeCount})
                      </span>
                      {metrics.suspiciousCount > 0 && (
                        <span className="verix-legend-item">
                          <span className="verix-legend-dot verix-seg-suspicious" /> Suspicious ({metrics.suspiciousCount})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="verix-breakdown-block">
                    <div className="verix-breakdown-head">
                      <span>Blockchain Status</span>
                      <span>{metrics.total} total</span>
                    </div>
                    <div className="verix-seg-bar" role="img" aria-label={`Blockchain status breakdown: ${metrics.confirmedCount} confirmed, ${metrics.pendingCount} pending, ${metrics.failedCount} failed, ${metrics.legacyCount} legacy`}>
                      {metrics.confirmedCount > 0 && (
                        <div className="verix-seg-slice verix-seg-confirmed" style={{ width: `${pct(metrics.confirmedCount)}%` }} />
                      )}
                      {metrics.pendingCount > 0 && (
                        <div className="verix-seg-slice verix-seg-pending" style={{ width: `${pct(metrics.pendingCount)}%` }} />
                      )}
                      {metrics.failedCount > 0 && (
                        <div className="verix-seg-slice verix-seg-failed" style={{ width: `${pct(metrics.failedCount)}%` }} />
                      )}
                      {metrics.legacyCount > 0 && (
                        <div className="verix-seg-slice verix-seg-legacy" style={{ width: `${pct(metrics.legacyCount)}%` }} />
                      )}
                    </div>
                    <div className="verix-legend">
                      <span className="verix-legend-item">
                        <span className="verix-legend-dot verix-seg-confirmed" /> Confirmed ({metrics.confirmedCount})
                      </span>
                      <span className="verix-legend-item">
                        <span className="verix-legend-dot verix-seg-pending" /> Pending ({metrics.pendingCount})
                      </span>
                      <span className="verix-legend-item">
                        <span className="verix-legend-dot verix-seg-failed" /> Failed ({metrics.failedCount})
                      </span>
                      {metrics.legacyCount > 0 && (
                        <span className="verix-legend-item">
                          <span className="verix-legend-dot verix-seg-legacy" /> Legacy ({metrics.legacyCount})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </Card>

            <Card padding="md">
              <SectionHeader
                title="Recent Activity"
                subtitle="Latest verification records for your account."
                size="sm"
                actions={
                  <Link to="/history" className="verix-btn verix-btn-ghost verix-btn-sm">
                    View all
                  </Link>
                }
              />

              {metrics.recent.length === 0 ? (
                <EmptyState
                  title="No recent activity"
                  description="Your recent media analyses will appear here once submitted."
                />
              ) : (
                <div className="verix-recent-list">
                  {metrics.recent.map((item, idx) => {
                    const conf = formatConfidencePercent(item.confidence);
                    return (
                      <div
                        key={item.verificationId || `${item.hash}-${idx}`}
                        className="verix-recent-item"
                      >
                        <div className="verix-recent-meta">
                          <span className="verix-recent-hash" title={item.hash}>
                            SHA-256: {truncateMiddle(item.hash, 10, 8)}
                          </span>
                          <span className="verix-recent-time">
                            {formatTimestamp(item.time)}
                            {conf !== null ? ` · ${conf}% AI-generated score` : ""}
                          </span>
                        </div>

                        <div className="verix-recent-badges">
                          <AiResultBadge result={item.result} />
                          <BlockchainStatusBadge status={item.blockchainStatus} />
                          {item.verificationId && (
                            <Link
                              to={`/verify/${item.verificationId}`}
                              className="verix-btn verix-btn-outline verix-btn-sm"
                            >
                              Verify
                            </Link>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </section>
  );
};

const Dashboard = ({ refreshTrigger = null }) => {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();

  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMetrics = useCallback(() => {
    if (!token) return;
    setLoading(true);
    setError(null);

    historyAPI(token)
      .then((res) => {
        setRecords(Array.isArray(res.data) ? res.data : []);
        setLoading(false);
      })
      .catch((err) => {
        setLoading(false);
        if (err.response?.status === 401) {
          logout();
          navigate("/login", { state: { from: "/" }, replace: true });
        } else {
          setError(err.response?.data?.error || "Unable to load verification metrics.");
        }
      });
  }, [token, logout, navigate]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics, refreshTrigger]);

  return (
    <DashboardView
      userName={user?.name}
      records={records}
      loading={loading}
      error={error}
      onRetry={loadMetrics}
    />
  );
};

export default Dashboard;
