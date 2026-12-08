import React from "react";

const AlertIcon = ({ variant }) => {
  if (variant === "success") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
        <path d="m9 11 3 3L22 4" />
      </svg>
    );
  }
  if (variant === "danger" || variant === "warning") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 8v4" />
        <path d="M12 16h.01" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  );
};

/**
 * Reusable alert / error message banner.
 */
const Alert = ({
  variant = "info",
  title,
  className = "",
  role,
  children,
  ...rest
}) => {
  const resolvedRole =
    role || (variant === "danger" || variant === "warning" ? "alert" : "status");

  return (
    <div
      role={resolvedRole}
      className={`verix-alert verix-alert-${variant} ${className}`.trim()}
      {...rest}
    >
      <span className="verix-alert-icon">
        <AlertIcon variant={variant} />
      </span>
      <div className="verix-alert-body">
        {title && <div className="verix-alert-title">{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
};

export default Alert;
