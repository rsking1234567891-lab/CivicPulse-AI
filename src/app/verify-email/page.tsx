"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, MailCheck } from "lucide-react";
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

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const urlToken = searchParams.get("token");

  const [verifying, setVerifying] = React.useState(Boolean(urlToken));
  const [verifiedEmail, setVerifiedEmail] = React.useState<string | null>(null);
  const [verifyError, setVerifyError] = React.useState<string | null>(null);

  const [resendEmail, setResendEmail] = React.useState("");
  const [resending, setResending] = React.useState(false);
  const [resendStatus, setResendStatus] = React.useState<{
    message: string;
    devVerifyUrl?: string;
  } | null>(null);
  const [resendError, setResendError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!urlToken) {
      return;
    }

    let active = true;
    async function runVerification() {
      setVerifying(true);
      setVerifyError(null);
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: urlToken }),
        });

        const payload = (await res.json()) as {
          success: boolean;
          data?: { verified: boolean; email: string };
          error?: { message: string };
        };

        if (!active) return;

        if (!res.ok || !payload.success || !payload.data) {
          setVerifyError(payload.error?.message ?? "Verification link is invalid or expired.");
        } else {
          setVerifiedEmail(payload.data.email);
        }
      } catch {
        if (active) {
          setVerifyError("Network error while verifying email.");
        }
      } finally {
        if (active) {
          setVerifying(false);
        }
      }
    }

    runVerification();
    return () => {
      active = false;
    };
  }, [urlToken]);

  async function handleResend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResendError(null);
    setResendStatus(null);
    setResending(true);

    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail }),
      });

      const payload = (await res.json()) as {
        success: boolean;
        data?: { message: string; devEmailOutboxId?: string };
        error?: { message: string };
      };

      if (!res.ok || !payload.success || !payload.data) {
        setResendError(payload.error?.message ?? "Unable to resend verification email.");
        return;
      }

      let devVerifyUrl: string | undefined;
      if (payload.data.devEmailOutboxId) {
        const devRes = await fetch(
          `/api/auth/dev-outbox?email=${encodeURIComponent(resendEmail)}`
        );
        if (devRes.ok) {
          const devPayload = (await devRes.json()) as {
            data?: { items: Array<{ id: string; actionUrl: string }> };
          };
          devVerifyUrl = devPayload.data?.items.find(
            (item) => item.id === payload.data?.devEmailOutboxId
          )?.actionUrl;
        }
      }

      setResendStatus({
        message: payload.data.message,
        devVerifyUrl,
      });
    } catch {
      setResendError("Network error while resending verification email.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md py-6">
      <Card className="border-grey-200 shadow-sm">
        <CardHeader className="bg-navy-900 text-white rounded-t-xl border-b-0">
          <div className="flex items-center justify-between">
            <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
              Email Verification
            </Badge>
            <MailCheck className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          </div>
          <CardTitle className="mt-3 text-xl text-white">
            Verify Your Email Address
          </CardTitle>
          <CardDescription className="text-grey-200">
            One-time verification ensures secure civic notifications and account recovery.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {verifying ? (
            <LoadingState
              title="Verifying Token"
              description="Validating your one-time email verification link..."
            />
          ) : null}

          {verifiedEmail ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
                <span>
                  Email address <strong>{verifiedEmail}</strong> has been verified.
                </span>
              </div>
              <Link href="/login">
                <Button variant="primary" className="w-full">
                  Sign In to Dashboard
                </Button>
              </Link>
            </div>
          ) : null}

          {verifyError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          ) : null}

          {!verifiedEmail && !verifying ? (
            <form onSubmit={handleResend} className="space-y-4" noValidate>
              {resendError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
                  <span>{resendError}</span>
                </div>
              ) : null}

              {resendStatus ? (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                  <p>{resendStatus.message}</p>
                  {resendStatus.devVerifyUrl ? (
                    <Link
                      href={resendStatus.devVerifyUrl}
                      className="inline-block font-semibold text-cyan-700 underline break-all"
                    >
                      Open Development Verification Link
                    </Link>
                  ) : null}
                </div>
              ) : null}

              <FormField id="verify-resend-email" label="Resend Verification Link" required>
                <Input
                  id="verify-resend-email"
                  type="email"
                  placeholder="citizen@example.in"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  required
                />
              </FormField>

              <Button type="submit" variant="accent" className="w-full" isLoading={resending}>
                Resend Verification Email
              </Button>
            </form>
          ) : null}
        </CardContent>

        <CardFooter className="justify-center text-xs text-grey-500">
          <Link href="/login" className="font-semibold text-navy-900 hover:text-cyan-700">
            Return to Sign In
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <React.Suspense fallback={<LoadingState title="Loading Verification" />}>
      <VerifyEmailInner />
    </React.Suspense>
  );
}
