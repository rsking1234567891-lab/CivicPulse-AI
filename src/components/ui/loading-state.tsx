import * as React from "react";
import { cn } from "@/utils";

export interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
}

export function LoadingState({
  title = "Loading CivicPulse AI",
  description = "Fetching civic records and system state...",
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-grey-200 bg-white px-6 py-12 text-center",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="h-10 w-10 animate-spin rounded-full border-3 border-navy-900 border-t-cyan-500"
      />
      <h3 className="mt-4 text-base font-bold text-navy-900">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-grey-500">{description}</p>
    </div>
  );
}
