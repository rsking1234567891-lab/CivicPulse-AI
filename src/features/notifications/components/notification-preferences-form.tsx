"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  LoadingState,
  Select,
} from "@/components/ui";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import { cn, formatIndianDateTime } from "@/utils";
import {
  fetchNotificationPreferences,
  getNotificationErrorMessage,
  updateNotificationPreferences,
} from "../api";
import type {
  NotificationDigestFrequency,
  PublicNotificationPreferences,
} from "../types";

const DIGEST_OPTIONS = [
  { label: "Immediate alerts", value: "IMMEDIATE" },
  { label: "Daily digest", value: "DAILY" },
  { label: "Weekly digest", value: "WEEKLY" },
];

interface PreferenceFormValues {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  pushEnabled: boolean;
  digestFrequency: NotificationDigestFrequency;
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  badgeText?: string;
  badgeVariant?: "neutral" | "cyan" | "warning";
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function PreferenceToggleRow({
  id,
  label,
  description,
  badgeText,
  badgeVariant = "neutral",
  checked,
  disabled = false,
  onChange,
}: ToggleRowProps) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-grey-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={id}
            className="text-sm font-semibold text-navy-900 cursor-pointer"
          >
            {label}
          </label>
          {badgeText ? <Badge variant={badgeVariant}>{badgeText}</Badge> : null}
        </div>
        <p className="text-xs leading-relaxed text-grey-600">{description}</p>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors cursor-pointer",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-cyan-600" : "bg-grey-300"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </button>
    </div>
  );
}

function toFormValues(
  prefs: PublicNotificationPreferences
): PreferenceFormValues {
  return {
    inAppEnabled: prefs.inAppEnabled,
    emailEnabled: prefs.emailEnabled,
    smsEnabled: prefs.smsEnabled,
    pushEnabled: prefs.pushEnabled,
    digestFrequency: prefs.digestFrequency,
  };
}

export function NotificationPreferencesForm() {
  const [savedPreferences, setSavedPreferences] =
    React.useState<PublicNotificationPreferences | null>(null);
  const [formValues, setFormValues] = React.useState<PreferenceFormValues | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [isSaving, setIsSaving] = React.useState(false);
  const [saveSuccess, setSaveSuccess] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  const retryLoadPreferences = React.useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    setRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    fetchNotificationPreferences()
      .then((prefs) => {
        if (cancelled) return;
        setSavedPreferences(prefs);
        setFormValues(toFormValues(prefs));
        setLoadError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(
          getNotificationErrorMessage(
            error,
            "Unable to load your notification preferences."
          )
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const hasChanges = React.useMemo(() => {
    if (!savedPreferences || !formValues) {
      return false;
    }
    return (
      savedPreferences.inAppEnabled !== formValues.inAppEnabled ||
      savedPreferences.emailEnabled !== formValues.emailEnabled ||
      savedPreferences.smsEnabled !== formValues.smsEnabled ||
      savedPreferences.pushEnabled !== formValues.pushEnabled ||
      savedPreferences.digestFrequency !== formValues.digestFrequency
    );
  }, [formValues, savedPreferences]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!savedPreferences || !formValues) {
      return;
    }

    setSaveSuccess(null);
    setSaveError(null);

    if (!hasChanges) {
      setSaveError("No preference changes detected to save.");
      return;
    }

    const patchPayload: Partial<PreferenceFormValues> = {};
    if (formValues.inAppEnabled !== savedPreferences.inAppEnabled) {
      patchPayload.inAppEnabled = formValues.inAppEnabled;
    }
    if (formValues.emailEnabled !== savedPreferences.emailEnabled) {
      patchPayload.emailEnabled = formValues.emailEnabled;
    }
    if (formValues.smsEnabled !== savedPreferences.smsEnabled) {
      patchPayload.smsEnabled = formValues.smsEnabled;
    }
    if (formValues.pushEnabled !== savedPreferences.pushEnabled) {
      patchPayload.pushEnabled = formValues.pushEnabled;
    }
    if (formValues.digestFrequency !== savedPreferences.digestFrequency) {
      patchPayload.digestFrequency = formValues.digestFrequency;
    }

    setIsSaving(true);
    try {
      const updated = await updateNotificationPreferences(patchPayload);
      setSavedPreferences(updated);
      setFormValues(toFormValues(updated));
      setSaveSuccess("Notification preferences saved successfully.");
    } catch (error) {
      setSaveError(
        getNotificationErrorMessage(
          error,
          "Unable to save notification preferences."
        )
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <LoadingState
        title="Loading preferences"
        description="Fetching your notification channel settings..."
      />
    );
  }

  if (loadError || !formValues || !savedPreferences) {
    return (
      <ErrorState
        title="Could not load notification preferences"
        message={loadError ?? "Preference data could not be loaded."}
        onRetry={retryLoadPreferences}
      />
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Notification Delivery Preferences</CardTitle>
            <CardDescription>
              Choose how CivicPulse AI notifies you about complaint updates and assignments.
            </CardDescription>
          </div>
          <Link
            href="/notifications"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Inbox</span>
          </Link>
        </CardHeader>

        <CardContent className="space-y-4">
          {saveSuccess ? (
            <FeedbackBanner
              variant="success"
              message={saveSuccess}
              onDismiss={() => setSaveSuccess(null)}
            />
          ) : null}

          {saveError ? (
            <FeedbackBanner
              variant="error"
              message={saveError}
              onDismiss={() => setSaveError(null)}
            />
          ) : null}

          <div className="space-y-3">
            <PreferenceToggleRow
              id="pref-in-app"
              label="In-App Notifications"
              description="Show real-time alerts in the CivicPulse AI navbar bell and notification inbox."
              badgeText="Active"
              badgeVariant="cyan"
              checked={formValues.inAppEnabled}
              disabled={isSaving}
              onChange={(checked) =>
                setFormValues((prev) =>
                  prev ? { ...prev, inAppEnabled: checked } : prev
                )
              }
            />

            <PreferenceToggleRow
              id="pref-email"
              label="Email Notifications"
              description="Receive email alerts on your verified CivicPulse AI email address when SMTP is configured."
              badgeText="Active (Verified Email)"
              badgeVariant="cyan"
              checked={formValues.emailEnabled}
              disabled={isSaving}
              onChange={(checked) =>
                setFormValues((prev) =>
                  prev ? { ...prev, emailEnabled: checked } : prev
                )
              }
            />

            <PreferenceToggleRow
              id="pref-sms"
              label="SMS Notifications"
              description="Preference stored for future SMS gateway rollout. No active SMS delivery provider is configured yet."
              badgeText="Provider Inactive"
              badgeVariant="warning"
              checked={formValues.smsEnabled}
              disabled={isSaving}
              onChange={(checked) =>
                setFormValues((prev) =>
                  prev ? { ...prev, smsEnabled: checked } : prev
                )
              }
            />

            <PreferenceToggleRow
              id="pref-push"
              label="Push Notifications"
              description="Preference stored for future web/mobile push rollout. No push delivery provider is active yet."
              badgeText="Provider Inactive"
              badgeVariant="warning"
              checked={formValues.pushEnabled}
              disabled={isSaving}
              onChange={(checked) =>
                setFormValues((prev) =>
                  prev ? { ...prev, pushEnabled: checked } : prev
                )
              }
            />
          </div>

          <div className="pt-2 sm:max-w-xs">
            <FormField
              label="Digest Frequency"
              id="pref-digest-frequency"
              hint="Select how frequently notification summaries are grouped."
            >
              <Select
                id="pref-digest-frequency"
                value={formValues.digestFrequency}
                disabled={isSaving}
                options={DIGEST_OPTIONS}
                onChange={(e) =>
                  setFormValues((prev) =>
                    prev
                      ? {
                          ...prev,
                          digestFrequency: e.target
                            .value as NotificationDigestFrequency,
                        }
                      : prev
                  )
                }
              />
            </FormField>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-3 border-t border-grey-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-grey-500">
            Last updated: {formatIndianDateTime(savedPreferences.updatedAt)}
          </p>

          <div className="flex items-center gap-2">
            {hasChanges ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
                onClick={() => {
                  setFormValues(toFormValues(savedPreferences));
                  setSaveError(null);
                  setSaveSuccess(null);
                }}
              >
                Reset
              </Button>
            ) : null}

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!hasChanges || isSaving}
              isLoading={isSaving}
              leftIcon={<Save className="h-4 w-4" />}
            >
              Save Preferences
            </Button>
          </div>
        </CardFooter>
      </Card>
    </form>
  );
}
