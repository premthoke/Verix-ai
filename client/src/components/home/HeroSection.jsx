import React from "react";
import { StatusBadge } from "../ui";
import AnalysisVisual from "./AnalysisVisual";

const HeroSection = () => {
  return (
    <section className="verix-hero" aria-labelledby="verix-hero-heading">
      <div className="verix-hero-grid-bg" aria-hidden="true" />

      <div className="verix-hero-content">
        <StatusBadge variant="info" dot>
          AI Media Forensics &amp; Provenance
        </StatusBadge>

        <h1 id="verix-hero-heading" className="verix-hero-title">
          Verify Digital Media Authenticity With{" "}
          <span className="verix-hero-accent">Cryptographic Proof</span>
        </h1>

        <p className="verix-hero-desc">
          Inspect images for AI manipulation, compute deterministic original-file
          SHA-256 fingerprints, and anchor tamper-evident authenticity records on
          blockchain for independent verification.
        </p>

        <div className="verix-hero-actions">
          <a href="#workspace" className="verix-btn verix-btn-primary verix-btn-lg">
            Analyze Media
          </a>
          <a href="#workspace" className="verix-btn verix-btn-outline verix-btn-lg">
            Verify Authenticity
          </a>
        </div>

        <div className="verix-hero-meta">
          <span className="verix-hero-meta-item">
            <span className="verix-hero-meta-dot" aria-hidden="true" />
            Original-file SHA-256
          </span>
          <span className="verix-hero-meta-item">
            <span className="verix-hero-meta-dot" aria-hidden="true" />
            On-chain hash record
          </span>
          <span className="verix-hero-meta-item">
            <span className="verix-hero-meta-dot" aria-hidden="true" />
            QR &amp; PDF certificates
          </span>
        </div>
      </div>

      <AnalysisVisual />
    </section>
  );
};

export default HeroSection;
