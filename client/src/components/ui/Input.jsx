import React, { forwardRef, useId } from "react";

/**
 * Accessible form input with optional label, hint, and validation error.
 */
const Input = forwardRef(
  (
    {
      label,
      id,
      hint,
      error,
      className = "",
      inputClassName = "",
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;

    return (
      <div className={`verix-field ${className}`.trim()}>
        {label && (
          <label htmlFor={inputId} className="verix-label">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? "true" : undefined}
          className={`verix-input ${error ? "verix-input-error" : ""} ${inputClassName}`.trim()}
          {...rest}
        />
        {error && <span className="verix-field-error">{error}</span>}
        {!error && hint && <span className="verix-field-hint">{hint}</span>}
      </div>
    );
  }
);

Input.displayName = "Input";

export default Input;
