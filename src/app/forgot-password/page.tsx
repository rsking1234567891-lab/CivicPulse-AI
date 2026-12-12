"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, KeyRound, Mail } from "lucide-react";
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
} from "@/components/ui";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState<{
    message: string;
    devResetUrl?: string;
  } | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const payload = (await response.json()) as {
        success: boolean;
        data?: { message: string; devEmailOutboxId?: string };
        error?: { message: string };
      };

      if (!response.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Unable to process password reset request.");
        return;
      }

      let devResetUrl: string | undefined;
      if (payload.data.devEmailOutboxId) {
        const devRes = await fetch(
          `/api/auth/dev-outbox?email=${encodeURIComponent(email)}`
        );
        if (devRes.ok) {
          const devPayload = (await devRes.json()) as {
            data?: { items: Array<{ id: string; actionUrl: string }> };
          };
          devResetUrl = devPayload.data?.items.find(
            (item) => item.id === payload.data?.devEmailOutboxId
          )?.actionUrl;
        }
      }

      setSubmitted({
        message: payload.data.message,
        devResetUrl,
      });
    } catch {
      setError("Network error while requesting password reset.");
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
              Account Recovery
            </Badge>
            <KeyRound className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          </div>
          <CardTitle className="mt-3 text-xl text-white">Forgot Password</CardTitle>
          <CardDescription className="text-grey-200">
            Request a one-time password reset link valid for 30 minutes.
          </CardDescription>
        </CardHeader>

        {submitted ? (
          <CardContent className="space-y-4 py-6">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
              <span>{submitted.message}</span>
            </div>

            {submitted.devResetUrl ? (
              <div className="rounded-lg border border-cyan-400/40 bg-cyan-50 p-3.5 text-xs text-navy-900 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold">
                  <Mail className="h-4 w-4 text-cyan-700" />
                  <span>Development-Only Reset Link (SMTP not configured)</span>
                </div>
                <Link
                  href={submitted.devResetUrl}
                  className="inline-block font-semibold text-cyan-700 underline break-all"
                >
                  Open Password Reset Page
                </Link>
              </div>
            ) : null}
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

              <FormField id="forgot-email" label="Registered Email Address" required>
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </FormField>

              <Button type="submit" variant="primary" className="w-full" isLoading={isLoading}>
                Send Reset Instructions
              </Button>
            </CardContent>
          </form>
        )}

        <CardFooter className="justify-center text-xs text-grey-500">
          <Link href="/login" className="font-semibold text-navy-900 hover:text-cyan-700">
            Back to Sign In
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
