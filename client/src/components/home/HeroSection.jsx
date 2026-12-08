import React from "react";
import { Link } from "react-router-dom";

const HeroSection = () => {
  return (
    <section className="verix-hero" aria-labelledby="verix-hero-heading">
      <div className="verix-hero-kicker">
        <span className="verix-kicker-dot" aria-hidden="true" />
        <span>AI Media Forensics · v2</span>
      </div>

      <h1 id="verix-hero-heading" className="verix-hero-title">
        Verify digital media authenticity with{" "}
        <span className="verix-hero-highlight">cryptographic proof.</span>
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
        <span className="verix-meta-pill">Instant guest analysis</span>
        <span className="verix-meta-pill">Original-file SHA-256</span>
        <span className="verix-meta-pill">Sepolia hash registry</span>
        <span className="verix-meta-pill">QR &amp; PDF reports</span>
      </div>
    </section>
  );
};

export default HeroSection;
