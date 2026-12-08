import React from "react";

/**
 * Consistent section header and page title block.
 */
const SectionHeader = ({
  eyebrow,
  title,
  subtitle,
  actions,
  as: Heading = "h2",
  headingId,
  size = "md",
  className = "",
}) => {
  return (
    <div className={`verix-section-header ${className}`.trim()}>
      <div>
        {eyebrow && <div className="verix-section-eyebrow">{eyebrow}</div>}
        <Heading id={headingId} className={`verix-section-title verix-section-title-${size}`}>
          {title}
        </Heading>
        {subtitle && <p className="verix-section-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="verix-section-actions">{actions}</div>}
    </div>
  );
};

export default SectionHeader;
