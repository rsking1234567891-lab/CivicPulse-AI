import * as React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { cn } from "@/utils";
import { Button } from "./button";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  code?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  message = "We could not complete this request. Please try again or contact support if the issue persists.",
  code,
  onRetry,
  retryLabel = "Try again",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white px-6 py-10 text-center",
        className
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-700">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-base font-bold text-navy-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-grey-500">{message}</p>
      {code ? (
        <p className="mt-2 font-mono text-xs text-grey-500">
          Reference: {code}
        </p>
      ) : null}
      {onRetry ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          className="mt-5"
        >
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
