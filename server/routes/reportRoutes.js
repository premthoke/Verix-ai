import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { publicVerifyLimiter, uploadLimiter } from "../middleware/rateLimit.js";
import {
  getOwnedReportById,
  saveGuestReport,
} from "../controllers/uploadController.js";

const router = express.Router();

// POST /api/reports/save — Promote a verified guest analysis token to user history
router.post("/reports/save", authMiddleware, uploadLimiter, saveGuestReport);

// GET /api/reports/:verificationId — Private authenticated report access scoped to owner
router.get("/reports/:verificationId", authMiddleware, publicVerifyLimiter, getOwnedReportById);

export default router;
