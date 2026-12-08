import React from "react";
import { Link } from "react-router-dom";

const HeroSection = () => {
  return (
    <section className="verix-hero" aria-labelledby="verix-hero-heading">
      <div className="verix-hero-kicker">AI Media Forensics &amp; Provenance</div>

      <h1 id="verix-hero-heading" className="verix-hero-title">
        Verify digital media authenticity with cryptographic proof.
      </h1>

      <p className="verix-hero-desc">
        Inspect images for AI manipulation, compute deterministic original-file SHA-256
        fingerprints, and anchor tamper-evident records on Sepolia for independent verification.
      </p>

      <div className="verix-hero-actions">
        <a href="#workspace" className="verix-btn verix-btn-primary verix-btn-lg">
          Analyze Media
        </a>
        <Link to="/login" className="verix-btn verix-btn-secondary verix-btn-lg">
          Sign in
        </Link>
      </div>

      <div className="verix-hero-meta">
        <span>Instant guest analysis</span>
        <span>Original-file SHA-256</span>
        <span>Sepolia hash registry</span>
        <span>QR &amp; PDF reports</span>
      </div>
    </section>
  );
};

export default HeroSection;
