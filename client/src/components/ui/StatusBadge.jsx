import React from "react";

const VARIANT_MAP = {
  success: "verix-badge-success",
  pending: "verix-badge-pending",
  failed: "verix-badge-failed",
  danger: "verix-badge-failed",
  warning: "verix-badge-warning",
  info: "verix-badge-info",
  neutral: "verix-badge-neutral",
};

/**
 * Semantic status pill badge (success, pending, failed, warning, info, neutral).
 */
const StatusBadge = ({
  variant = "info",
  size = "md",
  dot = false,
  className = "",
  children,
  ...rest
}) => {
  const variantClass = VARIANT_MAP[variant] || VARIANT_MAP.info;
  const classes = [
    "verix-badge",
    `verix-badge-${size}`,
    variantClass,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes} {...rest}>
      {dot && <span className="verix-badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
};

export default StatusBadge;
