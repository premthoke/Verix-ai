import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { registerAPI } from "../services/api";
import AppShell from "../components/AppShell";
import { Alert, Button, Card, Divider, Input, SectionHeader } from "../components/ui";

const RegisterPage = () => {
  const { login }  = useAuth();
  const navigate   = useNavigate();

  const [name,     setName]     = useState("");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState(null);
  const [loading,  setLoading]  = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    // ── Client-side validation (mirrors backend constraints) ──────────────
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

    setLoading(true);
    try {
      const res = await registerAPI(name.trim(), email.trim(), password);
      // res.data = { token, user: { id, name, email, createdAt } }
      login(res.data.token, res.data.user);
      navigate("/", { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error || "Registration failed. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell layout="centered">
      <Card variant="elevated" padding="lg" style={{ maxWidth: "420px", width: "100%" }}>
        <SectionHeader
          eyebrow="Onboarding"
          title="Create account"
          subtitle="Register to upload media and view your verification history."
          size="md"
        />

        {error && (
          <Alert variant="danger" style={{ marginBottom: "var(--space-4)" }}>
            {error}
          </Alert>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <Input
            label="Name"
            type="text"
            autoComplete="name"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={loading}
          />

          <Input
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading}
          />

          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
          />

          <Button
            type="submit"
            variant="primary"
            block
            disabled={loading}
            style={{ marginTop: "var(--space-6)" }}
          >
            {loading ? "Creating account…" : "Create account"}
          </Button>
        </form>

        <Divider spacing="md" />

        <p style={{ textAlign: "center", margin: 0, fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>
          Already have an account?{" "}
          <Link to="/login" style={{ color: "var(--accent-primary-text)", fontWeight: 500 }}>
            Sign in
          </Link>
        </p>
      </Card>
    </AppShell>
  );
};

export default RegisterPage;
