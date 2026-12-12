"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Mail, ShieldCheck, UserPlus } from "lucide-react";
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
  Select,
} from "@/components/ui";

interface CityOption {
  id: string;
  code: string;
  name: string;
}

interface DistrictOption {
  id: string;
  code: string;
  name: string;
  cities: CityOption[];
}

interface StateOption {
  id: string;
  code: string;
  name: string;
  districts: DistrictOption[];
}

export default function CitizenRegisterPage() {
  const [states, setStates] = React.useState<StateOption[]>([]);
  const [locationsLoading, setLocationsLoading] = React.useState(true);

  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [stateId, setStateId] = React.useState("");
  const [districtId, setDistrictId] = React.useState("");
  const [cityId, setCityId] = React.useState("");
  const [acceptTerms, setAcceptTerms] = React.useState(false);

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [successInfo, setSuccessInfo] = React.useState<{
    message: string;
    emailDelivered: boolean;
    devVerifyUrl?: string;
  } | null>(null);

  React.useEffect(() => {
    let active = true;
    async function loadLocations() {
      try {
        const res = await fetch("/api/locations/options");
        const payload = (await res.json()) as {
          success: boolean;
          data?: { states: StateOption[] };
        };
        if (active && payload.success && payload.data) {
          setStates(payload.data.states);
        }
      } catch {
        if (active) {
          setError("Unable to load states and districts. Please refresh.");
        }
      } finally {
        if (active) {
          setLocationsLoading(false);
        }
      }
    }
    loadLocations();
    return () => {
      active = false;
    };
  }, []);

  const selectedState = states.find((s) => s.id === stateId);
  const districts = selectedState?.districts ?? [];
  const selectedDistrict = districts.find((d) => d.id === districtId);
  const cities = selectedDistrict?.cities ?? [];

  const passwordChecks = [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "Uppercase & lowercase letters", met: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: "At least one number", met: /[0-9]/.test(password) },
    { label: "At least one special character", met: /[^A-Za-z0-9\s]/.test(password) },
  ];

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          confirmPassword,
          stateId,
          districtId,
          cityId: cityId || undefined,
          acceptTerms,
        }),
      });

      const payload = (await response.json()) as {
        success: boolean;
        data?: {
          message: string;
          emailDelivered: boolean;
          devEmailOutboxId?: string;
        };
        error?: {
          message: string;
          details?: Array<{ field?: string; message: string }>;
        };
      };

      if (!response.ok || !payload.success || !payload.data) {
        if (payload.error?.details) {
          const nextFieldErrors: Record<string, string> = {};
          for (const item of payload.error.details) {
            if (item.field && !nextFieldErrors[item.field]) {
              nextFieldErrors[item.field] = item.message;
            }
          }
          setFieldErrors(nextFieldErrors);
        }
        setError(payload.error?.message ?? "Registration failed. Check your details.");
        return;
      }

      let devVerifyUrl: string | undefined;
      if (payload.data.devEmailOutboxId) {
        try {
          const devRes = await fetch(
            `/api/auth/dev-outbox?email=${encodeURIComponent(email)}`
          );
          if (devRes.ok) {
            const devPayload = (await devRes.json()) as {
              data?: { items: Array<{ id: string; actionUrl: string }> };
            };
            devVerifyUrl = devPayload.data?.items.find(
              (item) => item.id === payload.data?.devEmailOutboxId
            )?.actionUrl;
          }
        } catch {
          // ignore dev outbox lookup failures
        }
      }

      setSuccessInfo({
        message: payload.data.message,
        emailDelivered: payload.data.emailDelivered,
        devVerifyUrl,
      });
    } catch {
      setError("Network error while registering. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl py-4">
      <Card className="border-grey-200 shadow-sm">
        <CardHeader className="bg-navy-900 text-white rounded-t-xl border-b-0">
          <div className="flex items-center justify-between">
            <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
              Citizen Registration
            </Badge>
            <ShieldCheck className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          </div>
          <CardTitle className="mt-3 text-2xl text-white">
            Create Your CivicPulse AI Citizen Account
          </CardTitle>
          <CardDescription className="text-grey-200">
            Report local civic issues across India and track verified government resolution.
          </CardDescription>
        </CardHeader>

        {successInfo ? (
          <CardContent className="space-y-4 py-8">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-bold">Registration Complete</p>
                <p className="text-xs leading-relaxed">{successInfo.message}</p>
              </div>
            </div>

            {successInfo.devVerifyUrl ? (
              <div className="rounded-xl border border-cyan-400/40 bg-cyan-50 p-4 text-xs text-navy-900 space-y-2">
                <div className="flex items-center gap-2 font-bold">
                  <Mail className="h-4 w-4 text-cyan-700" />
                  <span>Development-Only Email Testing Preview (SMTP not configured)</span>
                </div>
                <p className="text-grey-700">
                  In production, this verification link is sent strictly via SMTP. For local development testing:
                </p>
                <Link
                  href={successInfo.devVerifyUrl}
                  className="inline-block font-semibold text-cyan-700 underline break-all"
                >
                  Open Verification Link
                </Link>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3 pt-2">
              <Link href="/login">
                <Button variant="primary">Proceed to Citizen Sign In</Button>
              </Link>
              <Link href="/verify-email">
                <Button variant="outline">Resend Verification Email</Button>
              </Link>
            </div>
          </CardContent>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <CardContent className="space-y-5">
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="reg-fullName"
                  label="Full Name"
                  required
                  error={fieldErrors.fullName}
                >
                  <Input
                    id="reg-fullName"
                    placeholder="e.g. Aarav Sharma"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    hasError={Boolean(fieldErrors.fullName)}
                    required
                  />
                </FormField>

                <FormField
                  id="reg-phone"
                  label="Mobile Number"
                  required
                  hint="10-digit Indian mobile number"
                  error={fieldErrors.phone}
                >
                  <Input
                    id="reg-phone"
                    type="tel"
                    placeholder="9876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    hasError={Boolean(fieldErrors.phone)}
                    required
                  />
                </FormField>
              </div>

              <FormField
                id="reg-email"
                label="Email Address"
                required
                error={fieldErrors.email}
              >
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  placeholder="citizen@example.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  hasError={Boolean(fieldErrors.email)}
                  required
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  id="reg-state"
                  label="State / UT"
                  required
                  error={fieldErrors.stateId}
                >
                  <Select
                    id="reg-state"
                    disabled={locationsLoading}
                    value={stateId}
                    onChange={(e) => {
                      setStateId(e.target.value);
                      setDistrictId("");
                      setCityId("");
                    }}
                    placeholder={locationsLoading ? "Loading..." : "Select State"}
                    options={states.map((s) => ({ label: s.name, value: s.id }))}
                    hasError={Boolean(fieldErrors.stateId)}
                    required
                  />
                </FormField>

                <FormField
                  id="reg-district"
                  label="District"
                  required
                  error={fieldErrors.districtId}
                >
                  <Select
                    id="reg-district"
                    disabled={!stateId}
                    value={districtId}
                    onChange={(e) => {
                      setDistrictId(e.target.value);
                      setCityId("");
                    }}
                    placeholder="Select District"
                    options={districts.map((d) => ({ label: d.name, value: d.id }))}
                    hasError={Boolean(fieldErrors.districtId)}
                    required
                  />
                </FormField>

                <FormField id="reg-city" label="City" error={fieldErrors.cityId}>
                  <Select
                    id="reg-city"
                    disabled={!districtId || cities.length === 0}
                    value={cityId}
                    onChange={(e) => setCityId(e.target.value)}
                    placeholder={cities.length === 0 ? "Optional / N/A" : "Select City"}
                    options={cities.map((c) => ({ label: c.name, value: c.id }))}
                    hasError={Boolean(fieldErrors.cityId)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="reg-password"
                  label="Password"
                  required
                  error={fieldErrors.password}
                >
                  <Input
                    id="reg-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    hasError={Boolean(fieldErrors.password)}
                    required
                  />
                </FormField>

                <FormField
                  id="reg-confirmPassword"
                  label="Confirm Password"
                  required
                  error={fieldErrors.confirmPassword}
                >
                  <Input
                    id="reg-confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    hasError={Boolean(fieldErrors.confirmPassword)}
                    required
                  />
                </FormField>
              </div>

              <div className="rounded-lg border border-grey-200 bg-grey-50 p-3 grid gap-1.5 sm:grid-cols-2">
                {passwordChecks.map((check) => (
                  <p
                    key={check.label}
                    className={`text-xs flex items-center gap-1.5 ${
                      check.met ? "text-emerald-700 font-semibold" : "text-grey-500"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        check.met ? "bg-emerald-600" : "bg-grey-300"
                      }`}
                    />
                    {check.label}
                  </p>
                ))}
              </div>

              <div className="space-y-1">
                <label className="flex items-start gap-2.5 text-xs text-grey-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-grey-300 text-navy-900 focus:ring-cyan-500"
                  />
                  <span>
                    I accept the CivicPulse AI Terms and Conditions and consent to processing my civic grievance data under applicable Indian digital governance standards.
                  </span>
                </label>
                {fieldErrors.acceptTerms ? (
                  <p role="alert" className="text-xs font-medium text-red-700">
                    {fieldErrors.acceptTerms}
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                isLoading={submitting}
                leftIcon={<UserPlus className="h-4 w-4" />}
              >
                Create Citizen Account
              </Button>
            </CardContent>
          </form>
        )}

        <CardFooter className="justify-center text-xs text-grey-500">
          <span>
            Already registered?{" "}
            <Link href="/login" className="font-semibold text-navy-900 hover:text-cyan-700">
              Sign in as Citizen
            </Link>
          </span>
        </CardFooter>
      </Card>
    </div>
  );
}
