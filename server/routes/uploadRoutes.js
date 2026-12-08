import express from "express";
import {
  guestAnalyzeFile,
  uploadFile,
} from "../controllers/uploadController.js";
import { upload } from "../middleware/multerConfig.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { uploadLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

// POST /api/upload — Authenticated full analysis + PostgreSQL history + blockchain anchor
router.post("/upload", authMiddleware, uploadLimiter, upload.single("file"), uploadFile);

// POST /api/analyze/guest — Public rate-limited temporary AI analysis + SHA-256 (no DB write)
router.post("/analyze/guest", uploadLimiter, upload.single("file"), guestAnalyzeFile);

export default router;
