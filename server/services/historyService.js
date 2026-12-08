import { randomUUID } from "crypto";
import { query } from "../db/index.js";

/**
 * Save a new verification record to PostgreSQL with blockchain_status = 'pending'.
 */
export const saveHistory = async (entry) => {
  const verificationId = randomUUID();

  await query(
    `INSERT INTO verifications
       (verification_id, user_id, hash, result, confidence, timestamp, blockchain_status)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
    [
      verificationId,
      entry.userId,
      entry.hash,
      entry.result,
      entry.confidence ?? 0,
      entry.time ?? new Date().toISOString(),
    ]
  );

  console.log("📜 Verification record created — id:", verificationId, "status: pending");
  return verificationId;
};

/**
 * Update the blockchain write status for a specific verification record.
 * Uses COALESCE($1, tx_hash) so a known transaction hash can never be
 * overwritten with NULL.
 */
export const updateBlockchainStatus = async (verificationId, txHash, status) => {
  const result = await query(
    `UPDATE verifications
     SET tx_hash = COALESCE($1, tx_hash),
         blockchain_status = $2
     WHERE verification_id = $3`,
    [txHash, status, verificationId]
  );
  console.log(`🔗 Blockchain status → ${status}${txHash ? ` tx:${txHash.slice(0, 12)}...` : ""}`);
  return result.rowCount ?? 0;
};

/**
 * Conditionally persist a late transaction hash discovered after an uncertain
 * submission timeout. Updates ONLY rows still in 'pending' state and preserves
 * any already-recorded tx_hash via COALESCE.
 *
 * Returns affected row count (0 means the row already moved to confirmed/failed).
 */
export const persistLateTxHash = async (verificationId, txHash, queryFn = query) => {
  if (!verificationId || typeof txHash !== "string" || !txHash.trim()) {
    return 0;
  }

  const normalizedHash = txHash.trim();
  const result = await queryFn(
    `UPDATE verifications
     SET tx_hash = COALESCE($1, tx_hash)
     WHERE verification_id = $2
       AND blockchain_status = 'pending'`,
    [normalizedHash, verificationId]
  );

  if (result.rowCount > 0) {
    console.log(`🔗 Late tx_hash persisted for ${verificationId}: ${normalizedHash.slice(0, 12)}...`);
  }
  return result.rowCount ?? 0;
};

/**
 * Conditionally mark a matching 'pending' row as 'confirmed' after a late
 * confirmation receipt arrives. Scoped strictly by verificationId, pending state,
 * and matching transaction hash so newer states can never be overwritten.
 */
export const finalizeLateConfirmation = async (verificationId, txHash, queryFn = query) => {
  if (!verificationId || typeof txHash !== "string" || !txHash.trim()) {
    return 0;
  }

  const normalizedHash = txHash.trim();
  const result = await queryFn(
    `UPDATE verifications
     SET tx_hash = COALESCE($1, tx_hash),
         blockchain_status = 'confirmed'
     WHERE verification_id = $2
       AND blockchain_status = 'pending'
       AND (tx_hash IS NULL OR tx_hash = $1)`,
    [normalizedHash, verificationId]
  );

  if (result.rowCount > 0) {
    console.log(`🔗 Late confirmation finalized for ${verificationId}: ${normalizedHash.slice(0, 12)}...`);
  }
  return result.rowCount ?? 0;
};

/**
 * Conditionally mark a matching 'pending' row as 'failed' after a definitive
 * late revert receipt arrives. Preserves tx_hash and never overwrites a newer status.
 */
export const finalizeLateRevert = async (verificationId, txHash, queryFn = query) => {
  if (!verificationId || typeof txHash !== "string" || !txHash.trim()) {
    return 0;
  }

  const normalizedHash = txHash.trim();
  const result = await queryFn(
    `UPDATE verifications
     SET tx_hash = COALESCE($1, tx_hash),
         blockchain_status = 'failed'
     WHERE verification_id = $2
       AND blockchain_status = 'pending'
       AND (tx_hash IS NULL OR tx_hash = $1)`,
    [normalizedHash, verificationId]
  );

  if (result.rowCount > 0) {
    console.log(`🔗 Late revert recorded for ${verificationId}: ${normalizedHash.slice(0, 12)}...`);
  }
  return result.rowCount ?? 0;
};

/**
 * Retrieve a single verification record strictly owned by `userId`.
 * Enforces user isolation at the SQL layer (WHERE verification_id = $1 AND user_id = $2).
 * Returns null if the record does not exist or belongs to a different user.
 */
export const getOwnedReport = async (verificationId, userId, queryFn = query) => {
  if (!verificationId || !userId) {
    return null;
  }

  const result = await queryFn(
    `SELECT
       verification_id   AS "verificationId",
       hash,
       result,
       confidence,
       timestamp         AS "verifiedAt",
       tx_hash           AS "txHash",
       blockchain_status AS "blockchainStatus"
     FROM verifications
     WHERE verification_id = $1
       AND user_id = $2`,
    [verificationId, userId]
  );

  if (result.rows.length === 0) {
    return null;
  }

  const row = result.rows[0];
  return {
    verificationId: row.verificationId,
    hash: row.hash,
    result: row.result,
    confidence: parseFloat(row.confidence),
    verifiedAt: row.verifiedAt,
    txHash: row.txHash ?? null,
    blockchainStatus: row.blockchainStatus ?? null,
  };
};

/**
 * Retrieve verification records for a specific authenticated user, newest first.
 */
export const getHistory = async (userId) => {
  const result = await query(
    `SELECT
       verification_id   AS "verificationId",
       hash,
       result,
       confidence,
       timestamp         AS time,
       tx_hash           AS "txHash",
       blockchain_status AS "blockchainStatus"
     FROM verifications
     WHERE user_id = $1
     ORDER BY timestamp DESC`,
    [userId]
  );
  return result.rows;
};
