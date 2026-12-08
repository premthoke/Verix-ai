import { generateHash } from "../services/hashService.js";
import {
  BlockchainServiceError,
  verifyFromBlockchain,
} from "../services/blockchainService.js";

export function createVerifyHandler(deps = {}) {
  const generateHashFn = deps.generateHash || generateHash;
  const verifyFromBlockchainFn =
    deps.verifyFromBlockchain || deps.verifyFn || verifyFromBlockchain;

  return async (req, res) => {
    try {
      const file = req.file;

      if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const hash = generateHashFn(file.buffer);
      const result = await verifyFromBlockchainFn(hash);

      if (!result) {
        return res.json({
          verified: false,
          message: "No record found on blockchain",
        });
      }

      return res.json({
        verified: true,
        result,
      });
    } catch (error) {
      if (error instanceof BlockchainServiceError || error?.httpStatus === 503) {
        console.error(
          `VERIFY UNAVAILABLE (${error.code || "BLOCKCHAIN_UNAVAILABLE"}):`,
          error.message
        );
        return res.status(503).json({
          error: "Blockchain verification service is temporarily unavailable.",
        });
      }

      console.error("VERIFY ERROR:", error?.code || "UNKNOWN", error?.message);
      return res.status(500).json({
        error: "Verification failed",
      });
    }
  };
}

export const verifyFile = createVerifyHandler();
