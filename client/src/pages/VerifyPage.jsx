import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AppShell from "../components/AppShell";
import { Alert, Card, Divider, Loader, SectionHeader } from "../components/ui";
import { AiResultBadge, BlockchainStatusBadge } from "../components/VerificationBadges";
import {
  describeBlockchainStatus,
  formatConfidencePercent,
  formatTimestamp,
} from "../utils/verifications";
import { getTxExplorerUrl } from "../utils/workspace";
import { getPublicVerifyUrl } from "../services/api";

export const VerifyResultView = ({ verificationId, data, loading, error }) => {
  const confidencePct = formatConfidencePercent(data?.confidence);
  const explorerUrl = getTxExplorerUrl(data?.txHash);

  return (
    <Card variant="elevated" padding="lg" style={{ maxWidth: "600px", width: "100%" }}>
      <SectionHeader
        eyebrow="Public Verification Record"
        title="Verification Result"
        subtitle={`ID: ${verificationId || "Unavailable"}`}
        size="md"
      />

      {loading && <Loader label="Loading verification record..." />}

      {error && <Alert variant="danger">{error}</Alert>}

      {data && !loading && (
        <>
          {/* AI Classification (Database Record) */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-3)", flexWrap: "wrap", marginBottom: "var(--space-4)" }}>
            <div>
              <div style={{ fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", marginBottom: "6px" }}>
                AI Classification
              </div>
              <AiResultBadge result={data.result} />
            </div>

            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", marginBottom: "6px" }}>
                Blockchain Status
              </div>
              <BlockchainStatusBadge status={data.blockchainStatus} />
            </div>
          </div>

          <p style={{ fontSize: "var(--text-xs)", color: "var(--text-secondary)", marginBottom: "var(--space-4)" }}>
            {describeBlockchainStatus(data.blockchainStatus)}
          </p>

          <Divider spacing="sm" />

          {/* Details */}
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
            <div style={rowStyle}>
              <span style={labelStyle}>AI-Generated Score</span>
              <span style={valueStyle}>
                {confidencePct !== null ? `${confidencePct}%` : "Unavailable"}
              </span>
            </div>
            <div style={rowStyle}>
              <span style={labelStyle}>SHA-256 Hash</span>
              <span className="verix-mono" style={{ ...valueStyle, fontSize: "var(--text-xs)", wordBreak: "break-all" }}>
                {data.hash || "Unavailable"}
              </span>
            </div>
            <div style={rowStyle}>
              <span style={labelStyle}>Recorded At</span>
              <span style={valueStyle}>{formatTimestamp(data.verifiedAt)}</span>
            </div>
            <div style={{ ...rowStyle, borderBottom: "none" }}>
              <span style={labelStyle}>Transaction Hash</span>
              <span className="verix-mono" style={{ ...valueStyle, fontSize: "var(--text-xs)", wordBreak: "break-all" }}>
                {data.txHash || "No transaction hash recorded"}
              </span>
            </div>
            {explorerUrl && (
              <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "var(--space-2)" }}>
                <a
                  href={explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="verix-btn verix-btn-outline verix-btn-sm"
                >
                  View on Explorer
                </a>
              </div>
            )}
          </div>
        </>
      )}
    </Card>
  );
};

const VerifyPage = () => {
  const { verificationId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!verificationId) return;

    const fetchVerification = async () => {
      setData(null);
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(getPublicVerifyUrl(verificationId));
        const json = await res.json();

        if (!res.ok) {
          setError(json.error || "Verification not found");
        } else {
          setData(json);
        }
      } catch {
        setError("Could not reach the verification server");
      } finally {
        setLoading(false);
      }
    };

    fetchVerification();
  }, [verificationId]);

  return (
    <AppShell layout="centered">
      <VerifyResultView
        verificationId={verificationId}
        data={data}
        loading={loading}
        error={error}
      />
    </AppShell>
  );
};

const rowStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  padding: "10px 0",
  borderBottom: "1px solid var(--border-subtle)",
  gap: "16px",
};
const labelStyle = { color: "var(--text-muted)", fontSize: "13px", flexShrink: 0 };
const valueStyle = { color: "var(--text-primary)", fontSize: "14px", textAlign: "right" };

export default VerifyPage;
