"use client";

import * as React from "react";
import {
  Building2,
  CheckCircle2,
  Lock,
  RefreshCw,
  Star,
  UserCog,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
} from "@/components/ui";
import {
  getFriendlyApiErrorMessage,
  getOfficerOwnProfileApi,
  mapDetailsToFieldErrors,
  updateOfficerOwnProfileApi,
} from "@/features/administration/api";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import type { OfficerDetail } from "@/features/administration/module6-types";
import { formatIndianDateTime } from "@/utils";

const PHONE_REGEX = /^(\+?[0-9]{10,15})$/;

export function OfficerSelfProfileManager() {
  const [profile, setProfile] = React.useState<OfficerDetail | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Only fields permitted by PATCH /api/officer/profile
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [preferredLanguage, setPreferredLanguage] = React.useState("en-IN");
  const [isAvailable, setIsAvailable] = React.useState(true);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = React.useState(false);

  const loadProfile = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await getOfficerOwnProfileApi();
      const p = res.data.profile;
      setProfile(p);
      setFullName(p.fullName);
      setPhone(p.phone ?? "");
      setPreferredLanguage(p.preferredLanguage);
      setIsAvailable(p.officerProfile?.isAvailable ?? true);
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadProfile();
    });
    return () => {
      active = false;
    };
  }, [loadProfile]);

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    setFieldErrors({});

    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) {
      errs.fullName = "Full name must be at least 2 characters.";
    }
    if (phone.trim() && !PHONE_REGEX.test(phone.trim())) {
      errs.phone = "Enter a valid 10-15 digit phone number (e.g. +919876543210).";
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsSaving(true);
    try {
      await updateOfficerOwnProfileApi({
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        preferredLanguage,
        isAvailable,
      });
      setFeedback({
        variant: "success",
        message: "Your officer profile preferences have been updated.",
      });
      await loadProfile();
    } catch (error) {
      setFieldErrors(mapDetailsToFieldErrors(error));
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <LoadingState
        title="Loading Your Officer Profile"
        description="Fetching your credentials and active department postings..."
      />
    );
  }

  if (loadError || !profile) {
    return (
      <ErrorState
        title="Could not load officer profile"
        message={loadError ?? "Officer profile unavailable."}
        onRetry={() => void loadProfile()}
      />
    );
  }

  const memberships = profile.officerProfile?.departmentMemberships ?? [];

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Protected / Read-Only Service Identity */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-cyan-700" aria-hidden="true" />
              <span>Official Credentials (Administrator Managed)</span>
            </CardTitle>
            <CardDescription>
              Protected personnel identifiers cannot be modified directly. Contact an administrator for designation or posting updates.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadProfile()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField id="self-role" label="Account Role">
            <Input id="self-role" value={profile.role} readOnly disabled />
          </FormField>

          <FormField id="self-empcode" label="Employee Code">
            <Input
              id="self-empcode"
              value={profile.officerProfile?.employeeCode ?? ""}
              readOnly
              disabled
              className="font-mono uppercase"
            />
          </FormField>

          <FormField id="self-email" label="Official Email">
            <Input
              id="self-email"
              value={profile.email ?? ""}
              readOnly
              disabled
            />
          </FormField>

          <FormField id="self-designation" label="Designation">
            <Input
              id="self-designation"
              value={profile.officerProfile?.designation ?? ""}
              readOnly
              disabled
            />
          </FormField>
        </CardContent>
      </Card>

      {/* Permitted Self-Service Form */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-cyan-700" aria-hidden="true" />
            <span>Personal Contact &amp; Availability</span>
          </CardTitle>
          <CardDescription>
            Update your display name, contact phone, preferred language, and field duty availability.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="officer-self-fullname"
                label="Full Name"
                required
                error={fieldErrors.fullName}
              >
                <Input
                  id="officer-self-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  hasError={Boolean(fieldErrors.fullName)}
                  disabled={isSaving}
                />
              </FormField>

              <FormField
                id="officer-self-phone"
                label="Contact Phone"
                hint="10 to 15 digits with optional country code."
                error={fieldErrors.phone}
              >
                <Input
                  id="officer-self-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  hasError={Boolean(fieldErrors.phone)}
                  disabled={isSaving}
                />
              </FormField>

              <FormField
                id="officer-self-language"
                label="Preferred Language"
                error={fieldErrors.preferredLanguage}
              >
                <Select
                  id="officer-self-language"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  disabled={isSaving}
                  options={[
                    { label: "English (India)", value: "en-IN" },
                    { label: "Hindi", value: "hi-IN" },
                    { label: "Tamil", value: "ta-IN" },
                    { label: "Kannada", value: "kn-IN" },
                    { label: "Marathi", value: "mr-IN" },
                  ]}
                />
              </FormField>

              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2.5 text-sm font-medium text-navy-900 cursor-pointer">
                  <input
                    id="officer-self-available"
                    type="checkbox"
                    checked={isAvailable}
                    onChange={(e) => setIsAvailable(e.target.checked)}
                    disabled={isSaving}
                    className="h-4 w-4 rounded border-grey-300 text-navy-900 focus:ring-cyan-500"
                  />
                  <span>Available for field assignments</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" isLoading={isSaving}>
                Save Profile Preferences
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Assigned Departments Section */}
      <Card id="assigned-departments">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-cyan-700" aria-hidden="true" />
            <span>Assigned Departments ({memberships.length})</span>
          </CardTitle>
          <CardDescription>
            Active civic departments authorized for your complaint resolution scope.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {memberships.length === 0 ? (
            <p className="text-sm text-grey-500">
              You are not currently assigned to any active department.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {memberships.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-grey-200 bg-grey-50/50 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-navy-900">
                      {m.department.name}
                    </span>
                    <Badge variant="navy" className="font-mono">
                      {m.department.code}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.isPrimary ? (
                      <Badge variant="cyan">
                        <Star className="h-3 w-3" aria-hidden="true" />
                        Primary Department
                      </Badge>
                    ) : (
                      <Badge variant="neutral">Secondary Assignment</Badge>
                    )}
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Active
                    </Badge>
                  </div>
                  <p className="text-xs text-grey-600">
                    Assigned: {formatIndianDateTime(m.assignedAt)}
                  </p>
                  {m.notes ? (
                    <p className="text-xs text-grey-600 italic">Notes: {m.notes}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
