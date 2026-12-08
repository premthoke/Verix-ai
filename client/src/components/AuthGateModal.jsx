import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { loginAPI, registerAPI } from "../services/api";
import { truncateMiddle } from "../utils/verifications";
import { Alert, Button, Input } from "./ui";
import { AiResultBadge } from "./VerificationBadges";

const ACTION_COPY = {
  download_pdf: {
    title: "Sign in to download your PDF report",
    reason:
      "Detailed PDF certificates, verification IDs, and blockchain provenance records require an account.",
  },
  save_history: {
    title: "Sign in to save to your history",
    reason:
      "Account-based storage saves your analysis privately under your profile and anchors the SHA-256 hash on-chain.",
  },
};

/**
 * Clean inline authentication dialog for guests attempting account-gated
 * actions (PDF report download or saving an analysis to history).
 * Preserves the active guest analysis context and resumes the action after login/signup.
 */
const AuthGateModal = ({
  open,
  pendingAction = "save_history",
  guestResult = null,
  onClose,
  onAuthenticated,
}) => {
  const { login } = useAuth();
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !submitting) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const copy = ACTION_COPY[pendingAction] || ACTION_COPY.save_history;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (mode === "register") {
      if (!name.trim() || !email.trim() || !password) {
        setError("Name, email, and password are all required.");
        return;
      }
      if (name.trim().length < 2 || name.trim().length > 100) {
        setError("Name must be between 2 and 100 characters.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
    } else if (!email.trim() || !password) {
      setError("Email and password are required.");
      return;
    }

    setSubmitting(true);
    try {
      const res =
        mode === "register"
          ? await registerAPI(name.trim(), email.trim(), password)
          : await loginAPI(email.trim(), password);

      const { token: newToken, user: newUser } = res.data;
      login(newToken, newUser);
      await onAuthenticated?.(newToken);
    } catch (err) {
      const msg =
        err.response?.data?.error ||
        err.message ||
        "Authentication failed. Please try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="verix-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verix-auth-modal-title"
      data-testid="auth-gate-modal"
    >
      <div className="verix-modal">
        <div className="verix-modal-head">
          <div>
            <div className="verix-section-eyebrow">Account Required</div>
            <h2 id="verix-auth-modal-title" style={{ margin: 0, fontSize: "var(--text-lg)" }}>
              {copy.title}
            </h2>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close dialog"
          >
            Close
          </Button>
        </div>

        <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-secondary)" }}>
          {copy.reason} Your current analysis result is preserved and will continue automatically.
        </p>

        {guestResult?.ai && (
          <div className="verix-guest-context-strip">
            <span>
              Preserved guest result ·{" "}
              <span className="verix-mono">{truncateMiddle(guestResult.hash, 8, 6)}</span>
            </span>
            <AiResultBadge result={guestResult.ai.result} />
          </div>
        )}

        <div className="verix-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`verix-tab-btn ${mode === "login" ? "active" : ""}`}
            onClick={() => { setMode("login"); setError(null); }}
            disabled={submitting}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={`verix-tab-btn ${mode === "register" ? "active" : ""}`}
            onClick={() => { setMode("register"); setError(null); }}
            disabled={submitting}
          >
            Create account
          </button>
        </div>

        {error && <Alert variant="danger">{error}</Alert>}

        <form onSubmit={handleSubmit} noValidate>
          {mode === "register" && (
            <Input
              label="Name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
            />
          )}

          <Input
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={submitting}
          />

          <Input
            label="Password"
            type="password"
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            placeholder={mode === "register" ? "Min. 8 characters" : "••••••••"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
          />

          <Button
            type="submit"
            variant="primary"
            block
            disabled={submitting}
            style={{ marginTop: "var(--space-5)" }}
          >
            {submitting
              ? "Continuing…"
              : mode === "register"
              ? "Create account & continue"
              : "Sign in & continue"}
          </Button>
        </form>
      </div>
    </div>
  );
};

export default AuthGateModal;
