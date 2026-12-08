import express from "express";
import { uploadFile } from "../controllers/uploadController.js";
import { upload } from "../middleware/multerConfig.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { uploadLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

// POST /api/upload
// authMiddleware runs first (401 before buffering), uploadLimiter throttles
// per user/IP, upload.single("file") enforces 20 MB & MIME, then uploadFile runs.
router.post("/upload", authMiddleware, uploadLimiter, upload.single("file"), uploadFile);

export default router;
