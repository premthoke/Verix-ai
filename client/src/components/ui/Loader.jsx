import React from "react";

/**
 * Reusable loading indicator with reduced-motion support.
 */
const Loader = ({
  label = "Loading...",
  size = "md",
  inline = false,
  className = "",
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`verix-loader-wrap ${inline ? "verix-loader-inline" : ""} ${className}`.trim()}
    >
      <span className={`verix-spinner verix-spinner-${size}`} aria-hidden="true" />
      {label && <span>{label}</span>}
    </div>
  );
};

export default Loader;
