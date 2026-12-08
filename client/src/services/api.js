import axios from "axios";

// ── Base URL ──────────────────────────────────────────────────────────────────
// Read from Vite environment variable so localhost and Vercel can both work
// without hardcoded URLs. Falls back to the deployed Render backend.
export const DEFAULT_API_BASE = "https://verix-ai-1doz.onrender.com/api";

export function resolveBaseURL(rawInput = import.meta.env?.VITE_API_URL) {
  const raw = typeof rawInput === "string" && rawInput.trim() ? rawInput.trim() : DEFAULT_API_BASE;
  const stripped = raw.replace(/\/+$/, "");
  return stripped.endsWith("/api") ? stripped : `${stripped}/api`;
}

export const BASE_URL = resolveBaseURL();

/** Build the public verification endpoint URL consistently across callers. */
export const getPublicVerifyUrl = (verificationId, baseUrl = BASE_URL) =>
  `${baseUrl}/verify/${verificationId}`;

// ── Auth helpers ──────────────────────────────────────────────────────────────
export const registerAPI = (name, email, password) =>
  axios.post(`${BASE_URL}/auth/register`, { name, email, password });

export const loginAPI = (email, password) =>
  axios.post(`${BASE_URL}/auth/login`, { email, password });

// ── Guest analysis helper (no auth required, temporary result) ────────────────
/** POST /api/analyze/guest — public rate-limited AI analysis + SHA-256. */
export const guestAnalyzeAPI = (formData) =>
  axios.post(`${BASE_URL}/analyze/guest`, formData);

// ── Authenticated helpers ─────────────────────────────────────────────────────
export const uploadAPI = (formData, token) =>
  axios.post(`${BASE_URL}/upload`, formData, {
    headers: { Authorization: `Bearer ${token}` },
  });

/** POST /api/reports/save — promote verified guest analysis into user history. */
export const saveGuestReportAPI = (guestToken, token) =>
  axios.post(
    `${BASE_URL}/reports/save`,
    { guestToken },
    { headers: { Authorization: `Bearer ${token}` } }
  );

/** GET /api/reports/:verificationId — private user-owned report lookup. */
export const getReportAPI = (verificationId, token) =>
  axios.get(`${BASE_URL}/reports/${verificationId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

export const historyAPI = (token) =>
  axios.get(`${BASE_URL}/history`, {
    headers: { Authorization: `Bearer ${token}` },
  });

// ── Public verification helper ────────────────────────────────────────────────
export const verifyAPI = (formData) =>
  axios.post(`${BASE_URL}/verify`, formData);
