import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, EmptyState, Loader, StatusBadge } from "./ui";
import { AiResultBadge, BlockchainStatusBadge } from "./VerificationBadges";
import { formatConfidencePercent } from "../utils/verifications";
import {
  formatFileSize,
  getSafePersistenceWarning,
  getTxExplorerUrl,
  interpretVerifyResponse,
} from "../utils/workspace";

const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const CopyButton = ({ value, label = "Copy", copiedKey, activeKey, onCopy }) => {
  if (!value || typeof navigator === "undefined" || !navigator.clipboard) return null;
  const isCopied = activeKey === copiedKey;
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => onCopy(copiedKey, value)}
      aria-label={`${label} to clipboard`}
    >
      {isCopied ? "Copied" : label}
    </Button>
  );
};

const AnalysisResults = ({
  file,
  preview,
  result,
  verifyResult,
  verifyError,
  loading = false,
  verifying = false,
  onDownloadPDF,
}) => {
  const [copiedKey, setCopiedKey] = useState(null);

  const isBusy = Boolean(loading || verifying);
  const hasAnyOutput = Boolean(preview || result || verifyResult || verifyError);

  const confidencePct = formatConfidencePercent(result?.ai?.confidence);
  const ringOffset =
    confidencePct !== null
      ? RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * confidencePct) / 100
      : RING_CIRCUMFERENCE;

  const aiLabel = result?.ai?.result;
  const normalizedAi = typeof aiLabel === "string" ? aiLabel.trim().toLowerCase() : "";
  const aiInsight =
    normalizedAi === "fake"
      ? "Signals associated with AI generation or manipulation were detected."
      : normalizedAi === "suspicious"
      ? "Inconclusive or mixed forensic signals were detected; manual review is recommended."
      : normalizedAi === "real"
      ? "No synthetic manipulation signals were flagged by the AI detector."
      : "Classification details unavailable.";

  const parsedVerify = interpretVerifyResponse(verifyResult);
  const explorerUrl = getTxExplorerUrl(result?.txHash);
  const persistenceWarning = getSafePersistenceWarning(result);

  const handleCopy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Clipboard write may be denied in restricted browser contexts.
    }
  };

  return (
    <Card padding="md" className="verix-workspace-panel" aria-live="polite">
      <div className="verix-panel-head">
        <div>
          <h3 className="verix-panel-title">Analysis &amp; Provenance</h3>
          <p className="verix-panel-desc">
            AI forensics, SHA-256 fingerprint, and blockchain registry output.
          </p>
        </div>
        <StatusBadge
          variant={isBusy ? "pending" : result || verifyResult ? "success" : "neutral"}
          size="sm"
          dot
        >
          {isBusy ? "Processing" : result || verifyResult ? "Ready" : "Standby"}
        </StatusBadge>
      </div>

      {isBusy && (
        <Loader
          label={
            loading
              ? "Running AI forensic analysis and blockchain submission…"
              : "Checking on-chain hash registry…"
          }
        />
      )}

      {!isBusy && !hasAnyOutput && (
        <EmptyState
          title="No media inspected yet"
          description="Select or drop an image in the upload zone to stage a preview, run AI analysis, or verify an existing blockchain record."
        />
      )}

      {preview && (
        <div className="verix-preview-frame">
          <img
            src={preview}
            alt={file?.name ? `Preview of ${file.name}` : "Selected media preview"}
            className="verix-preview-img"
          />
        </div>
      )}

      {!preview && file && (
        <div className="verix-kv-box">
          <span className="verix-kv-box-label">Staged File</span>
          <span className="verix-mono-value">
            {file.name} ({formatFileSize(file.size)})
          </span>
        </div>
      )}

      {/* AI Analysis Block */}
      {result && !loading && (
        <>
          <div className="verix-result-block">
            <div className="verix-result-block-head">
              <h4 className="verix-result-block-title">AI Forensics</h4>
              <AiResultBadge result={result.ai?.result} />
            </div>

            <div className="verix-confidence-row">
              <div className="verix-confidence-ring" aria-label="AI-generated score">
                <svg viewBox="0 0 84 84">
                  <circle cx="42" cy="42" r={RING_RADIUS} />
                  <circle
                    cx="42"
                    cy="42"
                    r={RING_RADIUS}
                    className="verix-ring-fill"
                    style={{
                      strokeDasharray: RING_CIRCUMFERENCE,
                      strokeDashoffset: ringOffset,
                    }}
                  />
                </svg>
                <div className="verix-confidence-ring-label">
                  {confidencePct !== null ? `${confidencePct}%` : "N/A"}
                </div>
              </div>

              <div className="verix-confidence-detail">
                <div className="verix-kv-box-head">
                  <span className="verix-kv-box-label">AI-Generated Score</span>
                  <span className="verix-mono-value">
                    {confidencePct !== null ? `${confidencePct}%` : "Unavailable"}
                  </span>
                </div>
                <div className="verix-confidence-bar" aria-hidden="true">
                  {confidencePct !== null && (
                    <div
                      className="verix-confidence-bar-fill"
                      style={{ width: `${confidencePct}%` }}
                    />
                  )}
                </div>
                <p className="verix-insight-copy">{aiInsight}</p>
              </div>
            </div>
          </div>

          {/* Cryptographic Fingerprint & Public ID */}
          <div className="verix-result-block">
            <div className="verix-result-block-head">
              <h4 className="verix-result-block-title">Cryptographic Proof</h4>
            </div>

            <div className="verix-kv-stack">
              <div className="verix-kv-box">
                <div className="verix-kv-box-head">
                  <span className="verix-kv-box-label">Original-File SHA-256 Hash</span>
                  <CopyButton
                    value={result.hash}
                    label="Copy hash"
                    copiedKey="hash"
                    activeKey={copiedKey}
                    onCopy={handleCopy}
                  />
                </div>
                <span className="verix-mono-value">{result.hash || "Unavailable"}</span>
              </div>

              {result.verificationId && (
                <div className="verix-kv-box">
                  <div className="verix-kv-box-head">
                    <span className="verix-kv-box-label">Verification ID</span>
                    <div className="verix-inline-actions">
                      <CopyButton
                        value={result.verificationId}
                        label="Copy ID"
                        copiedKey="id"
                        activeKey={copiedKey}
                        onCopy={handleCopy}
                      />
                      <Link
                        to={`/verify/${result.verificationId}`}
                        className="verix-btn verix-btn-outline verix-btn-sm"
                      >
                        Public Proof
                      </Link>
                    </div>
                  </div>
                  <span className="verix-mono-value">{result.verificationId}</span>
                </div>
              )}
            </div>
          </div>

          {/* Blockchain Submission Provenance */}
          {(result.blockchainStatus || result.txHash) && (
            <div className="verix-result-block">
              <div className="verix-result-block-head">
                <h4 className="verix-result-block-title">Blockchain Provenance</h4>
                <BlockchainStatusBadge status={result.blockchainStatus} />
              </div>

              <div className="verix-kv-box">
                <div className="verix-kv-box-head">
                  <span className="verix-kv-box-label">Transaction Hash</span>
                  <div className="verix-inline-actions">
                    <CopyButton
                      value={result.txHash}
                      label="Copy Tx"
                      copiedKey="tx"
                      activeKey={copiedKey}
                      onCopy={handleCopy}
                    />
                    {explorerUrl && (
                      <a
                        href={explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="verix-btn verix-btn-outline verix-btn-sm"
                      >
                        View on Explorer
                      </a>
                    )}
                  </div>
                </div>
                <span className="verix-mono-value">
                  {result.txHash || "No transaction hash recorded"}
                </span>
              </div>
            </div>
          )}

          {persistenceWarning && (
            <Alert variant="warning" title="Database Synchronization Notice">
              {persistenceWarning}
            </Alert>
          )}
        </>
      )}

      {/* On-Chain Registry Verification Lookup (POST /api/verify) */}
      {verifyError && !verifying && (
        <Alert variant="danger" title="Blockchain Verification Error">
          {verifyError}
        </Alert>
      )}

      {parsedVerify && !verifying && (
        <div className="verix-result-block">
          <div className="verix-result-block-head">
            <h4 className="verix-result-block-title">On-Chain Hash Verification</h4>
            <StatusBadge variant={parsedVerify.found ? "success" : "warning"} size="sm" dot>
              {parsedVerify.statusLabel}
            </StatusBadge>
          </div>

          <p className="verix-insight-copy">
            {parsedVerify.found
              ? `Matching on-chain record found${parsedVerify.resultText ? `: ${parsedVerify.resultText}` : "."}`
              : parsedVerify.message || "No matching record found on the blockchain registry."}
          </p>
        </div>
      )}

      {result && !loading && (
        <Button variant="success" block onClick={onDownloadPDF}>
          Download PDF Certificate
        </Button>
      )}
    </Card>
  );
};

export default AnalysisResults;
