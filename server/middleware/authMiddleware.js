import jwt from "jsonwebtoken";

/**
 * Authentication middleware.
 *
 * Reads the Authorization header, verifies the Bearer JWT,
 * and attaches the decoded identity to req.user:
 *
 *   req.user = { id: <userId> }
 */
const authMiddleware = (req, res, next) => {
  try {
    const authHeader = req.headers?.authorization;

    // Require "Bearer <token>"
    if (
      !authHeader ||
      typeof authHeader !== "string" ||
      !authHeader.startsWith("Bearer ")
    ) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const secret =
      typeof process.env.JWT_SECRET === "string"
        ? process.env.JWT_SECRET.trim()
        : "";
    if (!secret) {
      console.error("❌ authMiddleware: JWT_SECRET is not configured");
      return res.status(500).json({ error: "Server configuration error" });
    }

    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    req.user = { id: decoded.userId };

    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

export default authMiddleware;
