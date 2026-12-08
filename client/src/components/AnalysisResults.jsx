import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Card, EmptyState, Loader, StatusBadge } from "./ui";
import { AiResultBadge, BlockchainStatusBadge } from "./VerificationBadges";
import { describeBlockchainStatus, formatConfidencePercent } from "../utils/verifications";
import {
  formatFileSize,
  getSafePersistenceWarning,
  getTxExplorerUrl,
  interpretVerifyResponse,
} from "../utils/workspace";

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
  savingReport = false,
  isAuthenticated = false,
  onDownloadPDF,
  onSaveToHistory,
}) => {
  const [copiedKey, setCopiedKey] = useState(null);

  const isBusy = Boolean(loading || verifying || savingReport);
  const hasAnyOutput = Boolean(preview || result || verifyResult || verifyError);

  const confidencePct = formatConfidencePercent(result?.ai?.confidence);
  const aiLabel = result?.ai?.result;
  const normalizedAi = typeof aiLabel === "string" ? aiLabel.trim().toLowerCase() : "";
  const aiInsight =
    normalizedAi === "fake"
      ? "Signals associated with AI generation or manipulation were detected. Analytical estimate only — not cryptographic proof of authenticity."
      : normalizedAi === "suspicious"
      ? "Inconclusive or mixed forensic signals were detected; manual review is recommended. Not cryptographic proof."
      : normalizedAi === "real"
      ? "No synthetic manipulation signals were flagged by AI detection. Analytical estimate only — not cryptographic proof."
      : "Classification details unavailable.";

  const isGuestResult = Boolean(result?.guest || (!result?.verificationId && result?.ai && !isAuthenticated));
  const resolvedBlockchainStatus =
    result?.blockchainStatus ?? (isGuestResult ? "not_recorded" : null);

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
          <h3 className="verix-panel-title">Inspection Results</h3>
          <p className="verix-panel-desc">
            Separate readouts for AI forensics, SHA-256 digest, and blockchain status.
          </p>
        </div>
        {(isBusy || result || verifyResult) && (
          <StatusBadge
            variant={isBusy ? "pending" : isGuestResult ? "info" : "neutral"}
            size="sm"
            dot={isBusy}
          >
            {isBusy ? "Processing" : isGuestResult ? "Temporary Result" : "Ready"}
          </StatusBadge>
        )}
      </div>

      {isBusy && (
        <Loader
          label={
            savingReport
              ? "Saving analysis to your account and anchoring on-chain…"
              : loading
              ? "Running AI forensic analysis…"
              : "Checking on-chain hash registry…"
          }
        />
      )}

      {!isBusy && !hasAnyOutput && (
        <EmptyState
          title="No media inspected yet"
          description="Select an image to stage a preview, run AI detection, or verify an existing blockchain record."
        />
      )}

      {isGuestResult && !isBusy && (
        <Alert variant="info" title="Temporary Guest Analysis">
          This result is temporary in this session and is not saved to database history or anchored on blockchain. Sign in or register to save this report and download a detailed PDF.
        </Alert>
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
        <div className="verix-kv-row" style={{ borderBottom: "none", padding: 0 }}>
          <span className="verix-kv-label">Staged File</span>
          <span className="verix-mono-value">
            {file.name} ({formatFileSize(file.size)})
          </span>
        </div>
      )}

      {/* 1. AI Image Analysis */}
      {result && !loading && (
        <>
          <div className="verix-result-section">
            <div className="verix-result-section-head">
              <h4 className="verix-result-section-title">AI Forensics</h4>
              <AiResultBadge result={result.ai?.result} />
            </div>

            <div className="verix-score-header">
              <span className="verix-kv-label">AI-Generated Score</span>
              <span className="verix-score-number">
                {confidencePct !== null ? `${confidencePct}%` : "N/A"}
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

          {/* 2. SHA-256 Cryptographic Image Hash */}
          <div className="verix-result-section">
            <div className="verix-result-section-head">
              <h4 className="verix-result-section-title">Cryptographic Proof</h4>
            </div>

            <div className="verix-kv-list">
              <div className="verix-kv-row">
                <div className="verix-kv-row-head">
                  <span className="verix-kv-label">Original-File SHA-256 Hash</span>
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
                <div className="verix-kv-row">
                  <div className="verix-kv-row-head">
                    <span className="verix-kv-label">Verification ID</span>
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

          {/* 3. Blockchain Verification Status */}
          {(resolvedBlockchainStatus || result.txHash) && (
            <div className="verix-result-section">
              <div className="verix-result-section-head">
                <h4 className="verix-result-section-title">Blockchain Provenance</h4>
                <BlockchainStatusBadge status={resolvedBlockchainStatus} />
              </div>

              <p className="verix-insight-copy" style={{ fontSize: "var(--text-xs)" }}>
                {describeBlockchainStatus(resolvedBlockchainStatus)}
              </p>

              <div className="verix-kv-row" style={{ paddingTop: 0, borderBottom: "none" }}>
                <div className="verix-kv-row-head">
                  <span className="verix-kv-label">Transaction Hash</span>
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

      {/* Standalone On-Chain Registry Lookup Output */}
      {verifyError && !verifying && (
        <Alert variant="danger" title="Blockchain Verification Error">
          {verifyError}
        </Alert>
      )}

      {parsedVerify && !verifying && (
        <div className="verix-result-section">
          <div className="verix-result-section-head">
            <h4 className="verix-result-section-title">On-Chain Hash Verification</h4>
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
        <div className="verix-result-section" style={{ paddingTop: "var(--space-4)" }}>
          {isGuestResult && onSaveToHistory && (
            <Button
              variant="primary"
              block
              disabled={isBusy}
              onClick={onSaveToHistory}
            >
              Save to History (Account Required)
            </Button>
          )}

          <Button
            variant={isGuestResult ? "secondary" : "secondary"}
            block
            disabled={isBusy}
            onClick={onDownloadPDF}
          >
            {isGuestResult
              ? "Download PDF Certificate (Sign in Required)"
              : "Download PDF Certificate"}
          </Button>
        </div>
      )}
    </Card>
  );
};

export default AnalysisResults;
