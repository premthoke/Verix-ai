import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const LandingFooter = () => {
  const { isLoggedIn } = useAuth();

  return (
    <>
      <section className="verix-cta-banner" aria-label="Get started with Verix AI">
        <div>
          <h2 style={{ marginBottom: "var(--space-2)" }}>
            Ready to inspect or verify a media file?
          </h2>
          <p style={{ margin: 0, maxWidth: "52ch" }}>
            Use the live workspace above to run AI media analysis, verify file hashes
            against the blockchain registry, or export a QR-backed PDF certificate.
          </p>
        </div>

        <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
          <a href="#workspace" className="verix-btn verix-btn-primary">
            Open Workspace
          </a>
          {isLoggedIn ? (
            <Link to="/history" className="verix-btn verix-btn-secondary">
              View History
            </Link>
          ) : (
            <Link to="/login" className="verix-btn verix-btn-secondary">
              Sign in to Analyze
            </Link>
          )}
        </div>
      </section>

      <footer className="verix-footer">
        <div>
          <strong style={{ color: "var(--text-primary)" }}>VERIX AI V2</strong>{" "}
          · Digital Media Forensics &amp; Provenance
        </div>

        <nav className="verix-footer-links" aria-label="Footer navigation">
          <a href="#workspace">Workspace</a>
          <a href="#how-it-works">How It Works</a>
          <Link to="/">Dashboard</Link>
          {isLoggedIn ? (
            <Link to="/history">History</Link>
          ) : (
            <>
              <Link to="/login">Login</Link>
              <Link to="/register">Register</Link>
            </>
          )}
        </nav>
      </footer>
    </>
  );
};

export default LandingFooter;
