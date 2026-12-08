import React, { forwardRef } from "react";

/**
 * Reusable button primitive supporting primary, secondary, outline, ghost,
 * danger, and success variants.
 */
const Button = forwardRef(
  (
    {
      variant = "primary",
      size = "md",
      block = false,
      type = "button",
      className = "",
      children,
      ...rest
    },
    ref
  ) => {
    const classes = [
      "verix-btn",
      `verix-btn-${variant}`,
      `verix-btn-${size}`,
      block ? "verix-btn-block" : "",
      className,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button ref={ref} type={type} className={classes} {...rest}>
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";

export default Button;
