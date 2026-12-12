import * as React from "react";
import { cn } from "@/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError = false, rows = 4, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        rows={rows}
        aria-invalid={hasError || undefined}
        className={cn(
          "flex min-h-24 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-navy-900",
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

Textarea.displayName = "Textarea";
