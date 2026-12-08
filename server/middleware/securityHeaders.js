/**
 * Compatible security headers middleware (Helmet-equivalent baseline) for the
 * Express REST API. Avoids breaking CORS responses from Vercel or health checks.
 */
export function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // API JSON responses are consumed cross-origin from the Vercel frontend via CORS.
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  if (req.secure || req.headers?.["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  return next();
}

export default securityHeaders;
