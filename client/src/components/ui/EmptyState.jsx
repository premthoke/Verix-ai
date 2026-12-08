import React from "react";

const DefaultEmptyIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="M7 10V6a5 5 0 0 1 10 0v4" />
    <rect width="18" height="10" x="3" y="10" rx="2" />
  </svg>
);

/**
 * Reusable empty-state panel for lists and search views.
 */
const EmptyState = ({
  title,
  description,
  icon,
  action,
  className = "",
  ...rest
}) => {
  return (
    <div className={`verix-empty ${className}`.trim()} {...rest}>
      <div className="verix-empty-icon">{icon || <DefaultEmptyIcon />}</div>
      {title && <h3 className="verix-empty-title">{title}</h3>}
      {description && <p className="verix-empty-desc">{description}</p>}
      {action && <div className="verix-empty-action">{action}</div>}
    </div>
  );
};

export default EmptyState;
