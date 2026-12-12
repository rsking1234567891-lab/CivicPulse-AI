"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  LoadingState,
} from "@/components/ui";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") ?? "";

  const [token, setToken] = React.useState(initialToken);
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const effectiveToken = initialToken || token;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: effectiveToken, password, confirmPassword }),
      });

      const payload = (await response.json()) as {
        success: boolean;
        data?: { message: string };
        error?: { message: string };
      };

      if (!response.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Unable to reset password.");
        return;
      }

      setSuccessMessage(payload.data.message);
    } catch {
      setError("Network error while resetting password.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md py-6">
      <Card className="border-grey-200 shadow-sm">
        <CardHeader className="bg-navy-900 text-white rounded-t-xl border-b-0">
          <div className="flex items-center justify-between">
            <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
              Password Reset
            </Badge>
            <KeyRound className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          </div>
          <CardTitle className="mt-3 text-xl text-white">Set New Password</CardTitle>
          <CardDescription className="text-grey-200">
            One-time reset token verification. All active sessions will be signed out on completion.
          </CardDescription>
        </CardHeader>

        {successMessage ? (
          <CardContent className="space-y-4 py-6">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
              <span>{successMessage}</span>
            </div>
            <Link href="/login">
              <Button variant="primary" className="w-full">
                Sign In with New Password
              </Button>
            </Link>
          </CardContent>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <CardContent className="space-y-4">
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}

              {!initialToken ? (
                <FormField id="reset-token" label="Reset Token" required>
                  <Input
                    id="reset-token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste your password reset token"
                    required
                  />
                </FormField>
              ) : null}

              <FormField
                id="reset-password"
                label="New Password"
                required
                hint="Min 8 chars with uppercase, lowercase, number, and symbol"
              >
                <Input
                  id="reset-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </FormField>

              <FormField id="reset-confirm" label="Confirm New Password" required>
                <Input
                  id="reset-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </FormField>

              <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
                Reset Password
              </Button>
            </CardContent>
          </form>
        )}

        <CardFooter className="justify-center text-xs text-grey-500">
          <Link href="/forgot-password" className="font-semibold text-navy-900 hover:text-cyan-700">
            Request a new reset link
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <React.Suspense fallback={<LoadingState title="Loading Password Reset" />}>
      <ResetPasswordInner />
    </React.Suspense>
  );
}
