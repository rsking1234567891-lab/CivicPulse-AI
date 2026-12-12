"use client";

import { useCallback, useState } from "react";

export type AsyncStatus = "idle" | "loading" | "success" | "error";

export interface AsyncState<T> {
  status: AsyncStatus;
  data: T | null;
  error: string | null;
}

/**
 * Tracks loading, success, and error states for asynchronous client actions.
 */
export function useAsyncStatus<T>(initialData: T | null = null) {
  const [state, setState] = useState<AsyncState<T>>({
    status: "idle",
    data: initialData,
    error: null,
  });

  const startLoading = useCallback(() => {
    setState((prev) => ({ ...prev, status: "loading", error: null }));
  }, []);

  const setSuccess = useCallback((data: T) => {
    setState({ status: "success", data, error: null });
  }, []);

  const setError = useCallback((error: string) => {
    setState((prev) => ({ ...prev, status: "error", error }));
  }, []);

  const reset = useCallback(() => {
    setState({ status: "idle", data: initialData, error: null });
  }, [initialData]);

  return {
    ...state,
    isLoading: state.status === "loading",
    isError: state.status === "error",
    isSuccess: state.status === "success",
    startLoading,
    setSuccess,
    setError,
    reset,
  };
}
