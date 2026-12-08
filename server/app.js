// ── Load environment variables ────────────────────────────────────────────────
// IMPORTANT: This must be the very first import in the entry point.
import "dotenv/config";

import express from "express";
import cors from "cors";

import { closePool } from "./db/index.js";
import { initDB } from "./db/init.js";
import { checkBlockchainHealth } from "./services/blockchainService.js";
import securityHeaders from "./middleware/securityHeaders.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import verifyRoutes from "./routes/verifyRoutes.js";
import historyRoutes from "./routes/history.js";
import authRoutes from "./routes/auth.js";
import publicVerifyRoutes from "./routes/publicVerify.js";
import reportRoutes from "./routes/reportRoutes.js";

// ── Startup validation ────────────────────────────────────────────────────────
// Fail fast when essential secrets/database cannot operate safely.
if (typeof process.env.JWT_SECRET !== "string" || !process.env.JWT_SECRET.trim()) {
  console.error("❌ FATAL: JWT_SECRET environment variable is not set.");
  console.error("   Configure a strong JWT_SECRET before starting the backend.");
  process.exit(1);
}

if (!process.env.SIGHTENGINE_USER || !process.env.SIGHTENGINE_SECRET) {
  console.warn(
    "⚠️ WARNING: SIGHTENGINE_USER or SIGHTENGINE_SECRET is missing; /api/upload AI analysis will return 503."
  );
}

// ── Database initialization ───────────────────────────────────────────────────
try {
  await initDB();
} catch (err) {
  console.error("❌ FATAL: Database initialization failed:", err.message);
  console.error("   Check DATABASE_URL and ensure the database is reachable.");
  process.exit(1);
}

// ── Non-fatal blockchain diagnostics at startup ──────────────────────────────
// Logs safe diagnostic status without crashing startup during transient RPC outages.
try {
  const chainHealth = await checkBlockchainHealth({ rpcTimeoutMs: 5_000 });
  const issueSummary =
    chainHealth.issues.length > 0
      ? chainHealth.issues.map((i) => `${i.code}:${i.message}`).join(" | ")
      : "none";
  console.log(
    `⛓️ Blockchain startup check: status=${chainHealth.status} readReady=${chainHealth.readReady} ` +
      `writeReady=${chainHealth.writeReady} expectedChain=${chainHealth.expectedChainId} ` +
      `actualChain=${chainHealth.actualChainId ?? "unknown"} ` +
      `wallet=${chainHealth.walletAddress ?? "unconfigured"} ` +
      `ownerMatches=${chainHealth.ownerMatches ?? "unknown"} ` +
      `issues=[${issueSummary}]`
  );
} catch (chainErr) {
  console.warn("⚠️ Blockchain startup diagnostic failed:", chainErr.message);
}

// ── Express setup ─────────────────────────────────────────────────────────────
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(securityHeaders);

// ── CORS ──────────────────────────────────────────────────────────────────────
const PREVIEW_ORIGIN_REGEX =
  /^https:\/\/verix-ai-[a-z0-9-]+-premthoke\.vercel\.app$/;

const PREVIEW_ORIGIN_REGEX_ALT =
  /^https:\/\/verix-[a-z0-9]+-premthokes-projects\.vercel\.app$/;

const GIT_BRANCH_PREVIEW_ORIGIN =
  /^https:\/\/verix-ai-git-verix-v2-premthokes-projects\.vercel\.app$/;

export function isOriginAllowed(origin) {
  if (!origin) return false;
  if (origin === "http://localhost:5173") return true;
  if (origin === "https://verix-ai.vercel.app") return true;
  if (PREVIEW_ORIGIN_REGEX.test(origin)) return true;
  if (PREVIEW_ORIGIN_REGEX_ALT.test(origin)) return true;
  if (GIT_BRANCH_PREVIEW_ORIGIN.test(origin)) return true;
  return false;
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
    optionsSuccessStatus: 204,
  })
);

app.use(express.json({ limit: "100kb" }));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api", uploadRoutes);
app.use("/api", verifyRoutes);
app.use("/api", historyRoutes);
app.use("/api", authRoutes);
app.use("/api", publicVerifyRoutes);
app.use("/api", reportRoutes);

app.get("/", (req, res) => {
  res.send("Backend Running 🚀");
});

app.get("/api/test", (req, res) => {
  res.json({ message: "Backend working 🚀" });
});

// ── Global error handler ──────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err.code === "UNSUPPORTED_MIME_TYPE") {
    return res.status(400).json({ error: err.message });
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File exceeds the maximum allowed size of 20 MB." });
  }
  if (err.status === 413 && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body exceeds maximum allowed size." });
  }
  if (err.status === 400 && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON in request body." });
  }
  console.error("❌ UNHANDLED ERROR:", err.message);
  return res.status(500).json({ error: "An unexpected error occurred." });
});

// ── Start server & graceful shutdown ──────────────────────────────────────────
const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`🛑 ${signal} received; closing HTTP server and PostgreSQL pool...`);

  server.close(async () => {
    try {
      await closePool();
      console.log("✅ Graceful shutdown complete");
      process.exit(0);
    } catch (err) {
      console.error("❌ Error closing PostgreSQL pool:", err.message);
      process.exit(1);
    }
  });

  // Safety fallback if keep-alive connections linger during Render scale-down
  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 10_000);
  if (typeof forceTimer.unref === "function") {
    forceTimer.unref();
  }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
