import React from "react";

/**
 * Hairline horizontal divider with optional centered label.
 */
const Divider = ({ label, spacing = "md", className = "" }) => {
  return (
    <div
      role="separator"
      className={`verix-divider verix-divider-${spacing} ${className}`.trim()}
    >
      <span className="verix-divider-line" />
      {label && <span className="verix-divider-label">{label}</span>}
      {label && <span className="verix-divider-line" />}
    </div>
  );
};

export default Divider;
