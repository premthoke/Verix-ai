import React from "react";
import { StatusBadge } from "../ui";

/**
 * Clearly labelled illustrative preview of Verix AI's forensic inspection workflow.
 * Does not represent live scan output or an actual blockchain transaction.
 */
const AnalysisVisual = () => {
  return (
    <div className="verix-visual-card" aria-label="Illustrative media analysis preview">
      <div className="verix-visual-header">
        <span className="verix-visual-filename">SAMPLE_EVIDENCE_SCHEMA.JSON</span>
        <StatusBadge variant="pending" size="sm" dot>
          Illustrative Sample
        </StatusBadge>
      </div>

      <div className="verix-visual-stage">
        <div className="verix-scan-beam" aria-hidden="true" />
        <svg
          width="220"
          height="112"
          viewBox="0 0 220 112"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Outer corner brackets */}
          <path d="M16 26V14H32" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" />
          <path d="M204 26V14H188" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" />
          <path d="M16 86V98H32" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" />
          <path d="M204 86V98H188" stroke="var(--accent-primary)" strokeWidth="2" strokeLinecap="round" />

          {/* Central forensic node rings */}
          <circle cx="110" cy="56" r="36" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="4 4" />
          <circle cx="110" cy="56" r="24" stroke="var(--accent-primary)" strokeWidth="1.75" />
          <path
            d="M110 38L124 44.5V56.2C124 65.1 118 73.1 110 75.8C102 73.1 96 65.1 96 56.2V44.5L110 38Z"
            stroke="var(--accent-secondary)"
            strokeWidth="1.75"
            fill="var(--accent-primary-soft)"
          />
          <path d="M104.5 56.5L108.5 60.5L116 52.5" stroke="var(--accent-primary-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

          {/* Side signal traces */}
          <path d="M36 56H70" stroke="var(--border-default)" strokeWidth="1.5" />
          <path d="M150 56H184" stroke="var(--border-default)" strokeWidth="1.5" />
          <circle cx="36" cy="56" r="3" fill="var(--accent-primary)" />
          <circle cx="184" cy="56" r="3" fill="var(--accent-secondary)" />
        </svg>
      </div>

      <div className="verix-visual-rows">
        <div className="verix-visual-row">
          <span className="verix-visual-row-label">AI Verdict Format</span>
          <span className="verix-visual-row-val">Real / Fake / Suspicious</span>
        </div>
        <div className="verix-visual-row">
          <span className="verix-visual-row-label">File Fingerprint</span>
          <span className="verix-visual-row-val">SHA-256 (64-char hex)</span>
        </div>
        <div className="verix-visual-row">
          <span className="verix-visual-row-label">Public Proof</span>
          <span className="verix-visual-row-val">/verify/&lt;verificationId&gt;</span>
        </div>
      </div>

      <p className="verix-visual-disclaimer">
        Illustrative sample layout — upload an image below to run a live check.
      </p>
    </div>
  );
};

export default AnalysisVisual;
