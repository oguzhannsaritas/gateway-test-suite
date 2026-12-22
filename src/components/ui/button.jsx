import { Children, cloneElement, forwardRef, isValidElement } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/utils";

export const Button = forwardRef(function Button(
  { className, variant = "primary", size = "md", loading = false, children, disabled, type = "button", ...props },
  ref,
) {
  const accessibleChildren = Children.map(children, (child) => (
    isValidElement(child) && child.props?.size !== undefined && !child.props?.["aria-label"]
      ? cloneElement(child, { "aria-hidden": "true", focusable: "false" })
      : child
  ));
  return (
    <button
      ref={ref}
      type={type}
      className={cn("button", `button--${variant}`, `button--${size}`, className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <LoaderCircle aria-hidden="true" focusable="false" className="spin" size={16} /> : null}
      <span>{accessibleChildren}</span>
    </button>
  );
});

export default Button;
