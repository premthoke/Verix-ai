import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const LandingFooter = () => {
  const { isLoggedIn } = useAuth();

  return (
    <>
      {!isLoggedIn && (
        <section className="verix-cta-row" aria-label="Get started with Verix AI">
          <div>
            <h2 style={{ marginBottom: "4px", fontSize: "var(--text-xl)" }}>
              Ready to verify a media file?
            </h2>
            <p style={{ margin: 0, maxWidth: "52ch", fontSize: "var(--text-sm)" }}>
              Sign in to analyze media and record provenance, or check an existing hash in the workspace above.
            </p>
          </div>

          <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
            <a href="#workspace" className="verix-btn verix-btn-primary">
              Open Workspace
            </a>
            <Link to="/register" className="verix-btn verix-btn-secondary">
              Create account
            </Link>
          </div>
        </section>
      )}

      <footer className="verix-footer">
        <div>
          <strong style={{ color: "var(--text-primary)", fontWeight: 600 }}>Verix AI v2</strong>{" "}
          · Media Forensics &amp; Provenance
        </div>

        <nav className="verix-footer-links" aria-label="Footer navigation">
          <a href="#workspace">Workspace</a>
          {!isLoggedIn && <a href="#how-it-works">Pipeline</a>}
          {isLoggedIn ? (
            <Link to="/history">History</Link>
          ) : (
            <>
              <Link to="/login">Sign in</Link>
              <Link to="/register">Register</Link>
            </>
          )}
        </nav>
      </footer>
    </>
  );
};

export default LandingFooter;
