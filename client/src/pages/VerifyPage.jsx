import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AppShell from "../components/AppShell";
import { Alert, Card, Loader, SectionHeader } from "../components/ui";
import { AiResultBadge, BlockchainStatusBadge } from "../components/VerificationBadges";
import {
  describeBlockchainStatus,
  formatConfidencePercent,
  formatTimestamp,
} from "../utils/verifications";
import { getTxExplorerUrl } from "../utils/workspace";
import { getPublicVerifyUrl } from "../services/api";
import "../styles/DashboardHistory.css";

export const VerifyResultView = ({ verificationId, data, loading, error }) => {
  const confidencePct = formatConfidencePercent(data?.confidence);
  const explorerUrl = getTxExplorerUrl(data?.txHash);

  return (
    <Card padding="lg" style={{ maxWidth: "600px", width: "100%" }}>
      <SectionHeader
        eyebrow="Public Verification Record"
        title="Verification Result"
        subtitle={`Record ID: ${verificationId || "Unavailable"}`}
        size="md"
      />

      {loading && <Loader label="Loading verification record..." />}

      {error && <Alert variant="danger">{error}</Alert>}

      {data && !loading && (
        <>
          <div className="verix-verify-summary">
            <div>
              <div className="verix-verify-col-label">AI Classification</div>
              <AiResultBadge result={data.result} />
            </div>

            <div>
              <div className="verix-verify-col-label">Blockchain Status</div>
              <BlockchainStatusBadge status={data.blockchainStatus} />
            </div>
          </div>

          <p style={{ fontSize: "var(--text-xs)", color: "var(--text-secondary)", marginBottom: "var(--space-4)" }}>
            {describeBlockchainStatus(data.blockchainStatus)}
          </p>

          <div className="verix-detail-rows">
            <div className="verix-detail-row">
              <span className="verix-detail-label">AI-Generated Score</span>
              <span className="verix-detail-value" style={{ fontVariantNumeric: "tabular-nums" }}>
                {confidencePct !== null ? `${confidencePct}%` : "Unavailable"}
              </span>
            </div>

            <div className="verix-detail-row">
              <span className="verix-detail-label">SHA-256 Hash</span>
              <span className="verix-detail-value verix-mono" style={{ fontSize: "var(--text-xs)" }}>
                {data.hash || "Unavailable"}
              </span>
            </div>

            <div className="verix-detail-row">
              <span className="verix-detail-label">Recorded At</span>
              <span className="verix-detail-value">{formatTimestamp(data.verifiedAt)}</span>
            </div>

            <div className="verix-detail-row">
              <span className="verix-detail-label">Transaction Hash</span>
              <span className="verix-detail-value verix-mono" style={{ fontSize: "var(--text-xs)" }}>
                {data.txHash || "No transaction hash recorded"}
              </span>
            </div>
          </div>

          {explorerUrl && (
            <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "var(--space-5)" }}>
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="verix-btn verix-btn-secondary verix-btn-sm"
              >
                View on Explorer
              </a>
            </div>
          )}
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

export default VerifyPage;
