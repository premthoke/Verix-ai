import React, { useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { loginAPI } from "../services/api";
import AppShell from "../components/AppShell";
import { Alert, Button, Card, Divider, Input, SectionHeader } from "../components/ui";

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Email and password are required.");
      return;
    }

    setLoading(true);
    try {
      const res = await loginAPI(email.trim(), password);
      login(res.data.token, res.data.user);
      navigate(from, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error || "Login failed. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell layout="centered">
      <Card padding="lg" style={{ maxWidth: "400px", width: "100%" }}>
        <SectionHeader
          eyebrow="Account"
          title="Sign in"
          subtitle="Access media analysis and your verification history."
          size="md"
        />

        {error && (
          <Alert variant="danger" style={{ marginBottom: "var(--space-4)" }}>
            {error}
          </Alert>
        )}

        <form onSubmit={handleSubmit} noValidate>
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
            autoComplete="current-password"
            placeholder="••••••••"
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
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <Divider spacing="md" />

        <p style={{ textAlign: "center", margin: 0, fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>
          No account?{" "}
          <Link to="/register" style={{ color: "var(--accent-primary-text)", fontWeight: 500 }}>
            Create one
          </Link>
        </p>
      </Card>
    </AppShell>
  );
};

export default LoginPage;
