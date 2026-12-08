import React from "react";

/**
 * Reusable card / elevated panel container.
 */
const Card = ({
  variant = "default",
  padding = "md",
  as: Component = "div",
  className = "",
  children,
  ...rest
}) => {
  const variantClass =
    variant === "elevated"
      ? "verix-card-elevated"
      : variant === "subtle"
      ? "verix-card-subtle"
      : "";

  const classes = [
    "verix-card",
    variantClass,
    `verix-card-pad-${padding}`,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Component className={classes} {...rest}>
      {children}
    </Component>
  );
};

export default Card;
