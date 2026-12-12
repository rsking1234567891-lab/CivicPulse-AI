"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled route error:", error);
  }, [error]);

  return (
    <div className="py-12">
      <ErrorState
        title="Unexpected application error"
        message="An error occurred while rendering this view. You can retry the request safely."
        code={error.digest}
        onRetry={reset}
      />
    </div>
  );
}
