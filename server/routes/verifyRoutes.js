import express from "express";
import { verifyFile } from "../controllers/verifyController.js";
import { upload } from "../middleware/multerConfig.js";
import { verifyFileLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

// POST /api/verify — public file hash verification on-chain
router.post("/verify", verifyFileLimiter, upload.single("file"), verifyFile);

export default router;
