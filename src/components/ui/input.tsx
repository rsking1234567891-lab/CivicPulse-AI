import * as React from "react";
import { cn } from "@/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, hasError = false, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={hasError || undefined}
        className={cn(
          "flex h-10 w-full rounded-lg border bg-white px-3.5 py-2 text-sm text-navy-900",
          "placeholder:text-grey-500 transition-colors duration-150",
          "focus:outline-none focus:ring-2 focus:ring-offset-1",
          "disabled:cursor-not-allowed disabled:bg-grey-100 disabled:text-grey-500",
          hasError
            ? "border-red-600 focus:border-red-600 focus:ring-red-200"
            : "border-grey-300 focus:border-cyan-600 focus:ring-cyan-500/25",
          className
        )}
        {...props}
      />
    );
  }
);

Input.displayName = "Input";
