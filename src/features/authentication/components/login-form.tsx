"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Lock, ShieldCheck } from "lucide-react";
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

export interface LoginFormProps {
  portal: "citizen" | "officer" | "admin";
  title: string;
  subtitle: string;
  badgeText: string;
}

export function LoginForm({ portal, title, subtitle, badgeText }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, portal }),
      });

      const payload = (await response.json()) as {
        success: boolean;
        data?: { redirectTo: string };
        error?: { message: string };
      };

      if (!response.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Unable to sign in. Please verify your credentials.");
        return;
      }

      router.push(payload.data.redirectTo);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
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
              {badgeText}
            </Badge>
            <ShieldCheck className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          </div>
          <CardTitle className="mt-3 text-xl text-white">{title}</CardTitle>
          <CardDescription className="text-grey-200">{subtitle}</CardDescription>
        </CardHeader>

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

            <FormField id={`${portal}-email`} label="Email Address" required>
              <Input
                id={`${portal}-email`}
                type="email"
                autoComplete="email"
                placeholder="name@example.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </FormField>

            <FormField id={`${portal}-password`} label="Password" required>
              <Input
                id={`${portal}-password`}
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </FormField>

            <div className="flex items-center justify-between text-xs">
              <Link
                href="/forgot-password"
                className="font-semibold text-cyan-700 hover:text-navy-900 transition-colors"
              >
                Forgot password?
              </Link>
              <Link
                href="/verify-email"
                className="font-medium text-grey-500 hover:text-navy-900 transition-colors"
              >
                Verify email
              </Link>
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              isLoading={isLoading}
              leftIcon={<Lock className="h-4 w-4" />}
            >
              Sign In
            </Button>
          </CardContent>
        </form>

        <CardFooter className="flex-col items-stretch gap-3 text-xs text-grey-500">
          {portal === "citizen" ? (
            <p className="text-center">
              New to CivicPulse AI?{" "}
              <Link
                href="/register"
                className="font-semibold text-navy-900 hover:text-cyan-700"
              >
                Create Citizen Account
              </Link>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-3 border-t border-grey-200 pt-3">
            <Link href="/login" className="hover:text-navy-900 font-medium">
              Citizen Portal
            </Link>
            <span aria-hidden="true">•</span>
            <Link href="/login/officer" className="hover:text-navy-900 font-medium">
              Officer Portal
            </Link>
            <span aria-hidden="true">•</span>
            <Link href="/login/admin" className="hover:text-navy-900 font-medium">
              Admin Portal
            </Link>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
