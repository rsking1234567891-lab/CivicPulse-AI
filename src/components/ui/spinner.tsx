import * as React from "react";
import { cn } from "@/utils";

export interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  label?: string;
}

const SPINNER_SIZES = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-10 w-10 border-3",
} as const;

export function Spinner({
  size = "md",
  className,
  label = "Loading",
}: SpinnerProps) {
  return (
    <span role="status" aria-label={label} className="inline-flex items-center">
      <span
        className={cn(
          "animate-spin rounded-full border-navy-900 border-t-cyan-500",
          SPINNER_SIZES[size],
          className
        )}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
