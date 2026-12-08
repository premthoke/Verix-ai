/**
 * Process-local fixed-window rate limiter middleware for Express 5.
 *
 * Deployment caveat:
 *   This limiter stores counters in Node.js process memory. It protects a single
 *   Render web service instance against bursts/abuse, but counters are NOT shared
 *   across multiple horizontal instances or workers. For multi-instance deployments,
 *   pair with an edge WAF or shared store (e.g., Redis).
 *
 * Relies on `app.set("trust proxy", 1)` when deployed behind Render's reverse proxy
 * so `req.ip` reflects the client address rather than the proxy hop.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 60,
  message = "Too many requests. Please try again later.",
  keyGenerator = (req) => req.ip || "unknown",
} = {}) {
  const buckets = new Map();

  // Periodically evict expired entries so long-lived processes do not leak memory.
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.min(windowMs, 5 * 60 * 1000));

  if (typeof sweepTimer.unref === "function") {
    sweepTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = String(keyGenerator(req) || "unknown");

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader?.("RateLimit-Limit", String(max));
    res.setHeader?.("RateLimit-Remaining", String(remaining));
    res.setHeader?.("RateLimit-Reset", String(resetSeconds));

    if (entry.count > max) {
      res.setHeader?.("Retry-After", String(resetSeconds));
      return res.status(429).json({ error: message });
    }

    return next();
  };
}

// ── Route-specific limiters tuned to endpoint cost and abuse risk ─────────────

// Auth endpoints (bcrypt + JWT brute-force protection)
export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: "Too many authentication attempts. Please try again later.",
});

// Authenticated AI + blockchain upload (protects Sightengine quota, Sharp RAM, and SepoliaETH)
export const uploadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Upload rate limit reached. Please wait before submitting more media.",
  keyGenerator: (req) =>
    req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || "unknown"}`,
});

// Public file hash lookup (protects Multer memory & Sepolia RPC quota)
export const verifyFileLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many verification uploads. Please try again later.",
});

// Public UUID lookup (protects PostgreSQL reads while permitting QR bursts)
export const publicVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: "Too many verification lookups. Please try again later.",
});
