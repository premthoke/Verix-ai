import React from "react";
import { StatusBadge } from "./ui";
import {
  normalizeBlockchainStatus,
  normalizeResultLabel,
} from "../utils/verifications";

export const AiResultBadge = ({ result }) => {
  const normalized = normalizeResultLabel(result);
  const variant =
    normalized === "real"
      ? "success"
      : normalized === "fake"
      ? "failed"
      : normalized === "suspicious"
      ? "warning"
      : "neutral";

  return (
    <StatusBadge variant={variant} size="sm" dot>
      {result || "Unknown"}
    </StatusBadge>
  );
};

export const BlockchainStatusBadge = ({ status }) => {
  const normalized = normalizeBlockchainStatus(status);

  if (normalized === "confirmed") {
    return (
      <StatusBadge variant="success" size="sm" dot>
        Confirmed
      </StatusBadge>
    );
  }
  if (normalized === "pending") {
    return (
      <StatusBadge variant="pending" size="sm" dot>
        Pending
      </StatusBadge>
    );
  }
  if (normalized === "failed") {
    return (
      <StatusBadge variant="failed" size="sm" dot>
        Failed
      </StatusBadge>
    );
  }
  if (normalized === "legacy") {
    return (
      <StatusBadge variant="neutral" size="sm">
        Legacy
      </StatusBadge>
    );
  }
  if (normalized === "not_recorded") {
    return (
      <StatusBadge variant="neutral" size="sm">
        Not recorded
      </StatusBadge>
    );
  }
  return (
    <StatusBadge variant="neutral" size="sm">
      Unavailable
    </StatusBadge>
  );
};
