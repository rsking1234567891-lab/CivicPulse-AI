"use client";

import * as React from "react";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "@/utils";
import { Button } from "./button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  isSubmitting?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonValue?: string;
  onReasonChange?: (value: string) => void;
  warnings?: readonly string[];
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  isSubmitting = false,
  reasonLabel,
  reasonPlaceholder,
  reasonValue,
  onReasonChange,
  warnings,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = React.useId();
  const descId = React.useId();
  const reasonId = React.useId();
  const cancelBtnRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!open) return;
    cancelBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        event.preventDefault();
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, isSubmitting, onCancel]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-grey-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-grey-100 px-6 py-4">
          <div className="flex items-start gap-3">
            {variant === "danger" ? (
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </span>
            ) : null}
            <div>
              <h2 id={titleId} className="text-base font-bold text-navy-900">
                {title}
              </h2>
              <p id={descId} className="mt-1 text-sm text-grey-600">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            disabled={isSubmitting}
            onClick={onCancel}
            className="rounded-lg p-1.5 text-grey-500 hover:bg-grey-100 hover:text-navy-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-4">
          {warnings && warnings.length > 0 ? (
            <div
              role="note"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1.5"
            >
              <p className="font-semibold">Operational impact:</p>
              <ul className="list-disc pl-4 space-y-1">
                {warnings.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {reasonLabel && onReasonChange ? (
            <div className="space-y-1.5">
              <label
                htmlFor={reasonId}
                className="block text-sm font-semibold text-navy-900"
              >
                {reasonLabel}
              </label>
              <textarea
                id={reasonId}
                rows={3}
                value={reasonValue ?? ""}
                onChange={(event) => onReasonChange(event.target.value)}
                placeholder={reasonPlaceholder ?? "Optional administrative note"}
                disabled={isSubmitting}
                className={cn(
                  "flex w-full rounded-lg border border-grey-300 bg-white px-3.5 py-2 text-sm text-navy-900",
                  "placeholder:text-grey-500 focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-500/25"
                )}
              />
            </div>
          ) : null}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-grey-100 bg-grey-50/70 px-6 py-4 rounded-b-2xl sm:flex-row sm:justify-end">
          <Button
            ref={cancelBtnRef}
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === "danger" ? "danger" : "primary"}
            isLoading={isSubmitting}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
