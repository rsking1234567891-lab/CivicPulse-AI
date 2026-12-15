"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Mail,
  Power,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
} from "@/components/ui";
import {
  getAdminApi,
  setAdminStatusApi,
  updateAdminApi,
} from "@/features/administration/admin-management-api";
import type { AdminAccountDto } from "@/features/administration/admin-management-types";
import {
  getFriendlyApiErrorMessage,
  mapDetailsToFieldErrors,
} from "@/features/administration/api";
import { PREFERRED_LANGUAGE_OPTIONS } from "@/features/administration/components/admins-manager";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import { formatIndianDateTime } from "@/utils";

const PHONE_REGEX = /^(\+?[0-9]{10,15})$/;

export interface AdminDetailWorkspaceProps {
  adminId: string;
  currentUserId?: string;
}

export function AdminDetailWorkspace({
  adminId,
  currentUserId,
}: AdminDetailWorkspaceProps) {
  const [admin, setAdmin] = React.useState<AdminAccountDto | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Permitted editable metadata only: fullName, phone, preferredLanguage
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [preferredLanguage, setPreferredLanguage] = React.useState("en-IN");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {}
  );
  const [isSaving, setIsSaving] = React.useState(false);

  // Status dialog
  const [statusDialogOpen, setStatusDialogOpen] = React.useState(false);
  const [statusReason, setStatusReason] = React.useState("");
  const [isTogglingStatus, setIsTogglingStatus] = React.useState(false);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const triggerReload = React.useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    setRefreshTick((tick) => tick + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    getAdminApi(adminId)
      .then((res) => {
        if (cancelled) return;
        const record = res.data.admin;
        setAdmin(record);
        setFullName(record.fullName);
        setPhone(record.phone ?? "");
        setPreferredLanguage(record.preferredLanguage);
        setLoadError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(
          getFriendlyApiErrorMessage(error, "Unable to load administrator account.")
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
  }, [adminId, refreshTick]);

  const isSelf = Boolean(admin && currentUserId && admin.id === currentUserId);

  const hasChanges = React.useMemo(() => {
    if (!admin) return false;
    return (
      fullName.trim() !== admin.fullName ||
      (phone.trim() || null) !== (admin.phone ?? null) ||
      preferredLanguage !== admin.preferredLanguage
    );
  }, [admin, fullName, phone, preferredLanguage]);

  function validateEditForm(): boolean {
    const errors: Record<string, string> = {};
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      errors.fullName = "Full name must be between 2 and 120 characters.";
    }
    if (trimmedPhone && !PHONE_REGEX.test(trimmedPhone)) {
      errors.phone = "Enter a valid 10-15 digit phone number (e.g. +919876543210).";
    }
    if (!preferredLanguage.trim()) {
      errors.preferredLanguage = "Select a preferred language.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!admin) return;
    setFeedback(null);

    if (!validateEditForm()) {
      return;
    }

    setIsSaving(true);
    try {
      const res = await updateAdminApi(admin.id, {
        fullName: fullName.trim(),
        phone: phone.trim() ? phone.trim() : null,
        preferredLanguage,
      });
      setAdmin(res.data.admin);
      setFullName(res.data.admin.fullName);
      setPhone(res.data.admin.phone ?? "");
      setPreferredLanguage(res.data.admin.preferredLanguage);
      setFieldErrors({});
      setFeedback({
        variant: "success",
        message: "Administrator metadata updated successfully.",
      });
    } catch (error) {
      const mapped = mapDetailsToFieldErrors(error);
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
      }
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(
          error,
          "Unable to save administrator changes."
        ),
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!admin) return;
    const nextIsActive = !admin.isActive;

    if (isSelf && !nextIsActive) {
      setFeedback({
        variant: "error",
        message: "You cannot deactivate your own active Super Admin account.",
      });
      setStatusDialogOpen(false);
      return;
    }

    setIsTogglingStatus(true);
    setFeedback(null);
    try {
      const res = await setAdminStatusApi(admin.id, {
        isActive: nextIsActive,
        reason: statusReason.trim() || undefined,
      });
      setAdmin(res.data.admin);
      setStatusDialogOpen(false);
      setStatusReason("");
      setFeedback({
        variant: "success",
        message: nextIsActive
          ? `Administrator "${res.data.admin.fullName}" has been reactivated.`
          : `Administrator "${res.data.admin.fullName}" deactivated. ${res.data.revokedSessionsCount} active session(s) revoked.`,
      });
    } catch (error) {
      setStatusDialogOpen(false);
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(
          error,
          "Unable to update administrator status."
        ),
      });
    } finally {
      setIsTogglingStatus(false);
    }
  }

  if (isLoading) {
    return (
      <LoadingState
        title="Loading Administrator Profile"
        description="Retrieving protected ADMIN account summary and session status..."
      />
    );
  }

  if (loadError || !admin) {
    return (
      <div className="space-y-4">
        <Link href="/dashboard/super-admin/admins">
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Admin Management
          </Button>
        </Link>
        <ErrorState
          title="Unable to load administrator account"
          message={loadError ?? "Administrator account could not be found."}
          onRetry={triggerReload}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/super-admin/admins">
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Admin Management
          </Button>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="navy">{admin.role}</Badge>
          <Badge variant={admin.isActive ? "success" : "danger"}>
            {admin.isActive ? (
              <>
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Active
              </>
            ) : (
              <>
                <XCircle className="h-3 w-3" aria-hidden="true" />
                Inactive
              </>
            )}
          </Badge>
        </div>
      </div>

      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Account Overview */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-cyan-600" aria-hidden="true" />
            {admin.fullName}
          </CardTitle>
          <CardDescription>
            Safe account metadata only. Credential hashes, reset token hashes, and active session secrets are never exposed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Official Email
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 break-all font-medium text-navy-900">
                <Mail className="h-3.5 w-3.5 shrink-0 text-grey-400" aria-hidden="true" />
                {admin.email}
              </dd>
            </div>

            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Email Verification
              </dt>
              <dd className="mt-1 space-y-1">
                <Badge variant={admin.isEmailVerified ? "cyan" : "warning"}>
                  {admin.isEmailVerified ? "Verified" : "Pending Verification"}
                </Badge>
                {admin.emailVerifiedAt ? (
                  <p className="text-xs text-grey-500">
                    Verified {formatIndianDateTime(admin.emailVerifiedAt)}
                  </p>
                ) : null}
              </dd>
            </div>

            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Credential Setup
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 text-xs font-medium text-navy-900">
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-grey-400" aria-hidden="true" />
                {admin.passwordUpdatedAt
                  ? `Password configured (${formatIndianDateTime(admin.passwordUpdatedAt)})`
                  : "Awaiting initial invitation password setup"}
              </dd>
            </div>

            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Last Sign-In
              </dt>
              <dd className="mt-1 text-xs font-medium text-navy-900">
                {admin.lastLoginAt
                  ? formatIndianDateTime(admin.lastLoginAt)
                  : "No portal sign-in recorded yet"}
              </dd>
            </div>

            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Created At
              </dt>
              <dd className="mt-1 text-xs font-medium text-navy-900">
                {formatIndianDateTime(admin.createdAt)}
              </dd>
            </div>

            <div className="rounded-lg border border-grey-100 bg-grey-50/70 p-3">
              <dt className="text-xs font-semibold uppercase tracking-wider text-grey-500">
                Last Updated
              </dt>
              <dd className="mt-1 text-xs font-medium text-navy-900">
                {formatIndianDateTime(admin.updatedAt)}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Edit Editable Metadata */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Edit Administrator Details</CardTitle>
            <CardDescription>
              Only full name, contact phone, and preferred language may be updated here. Role ({admin.role}) and official email are immutable.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="admin-edit-email" label="Official Email (Read-Only)">
                  <Input id="admin-edit-email" value={admin.email} disabled readOnly />
                </FormField>

                <FormField id="admin-edit-role" label="Assigned Role (Locked)">
                  <Input id="admin-edit-role" value={admin.role} disabled readOnly />
                </FormField>

                <FormField
                  id="admin-edit-name"
                  label="Full Name"
                  required
                  error={fieldErrors.fullName}
                >
                  <Input
                    id="admin-edit-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    hasError={Boolean(fieldErrors.fullName)}
                    disabled={isSaving}
                  />
                </FormField>

                <FormField
                  id="admin-edit-phone"
                  label="Contact Phone"
                  error={fieldErrors.phone}
                  hint="Leave blank to remove phone number"
                >
                  <Input
                    id="admin-edit-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    hasError={Boolean(fieldErrors.phone)}
                    disabled={isSaving}
                  />
                </FormField>

                <FormField
                  id="admin-edit-language"
                  label="Preferred Language"
                  error={fieldErrors.preferredLanguage}
                >
                  <Select
                    id="admin-edit-language"
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value)}
                    options={[...PREFERRED_LANGUAGE_OPTIONS]}
                    disabled={isSaving}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving || !hasChanges}
                  onClick={() => {
                    setFullName(admin.fullName);
                    setPhone(admin.phone ?? "");
                    setPreferredLanguage(admin.preferredLanguage);
                    setFieldErrors({});
                  }}
                >
                  Reset
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isSaving}
                  disabled={!hasChanges}
                >
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Account Activation / Deactivation Control */}
        <Card>
          <CardHeader>
            <CardTitle>Access &amp; Session Control</CardTitle>
            <CardDescription>
              Activate or suspend administrator portal access without deleting historical audit trails.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl border border-grey-200 bg-grey-50 p-4 text-xs text-grey-700 space-y-2">
              <p className="font-semibold text-navy-900">
                What happens on deactivation?
              </p>
              <ul className="list-disc pl-4 space-y-1">
                <li>All active browser/API sessions are revoked immediately.</li>
                <li>Pending password reset / invite links are invalidated.</li>
                <li>Historical audit logs remain preserved permanently.</li>
              </ul>
            </div>

            {isSelf && admin.isActive ? (
              <FeedbackBanner
                variant="info"
                message="You cannot deactivate your own active account."
              />
            ) : null}

            {admin.isActive ? (
              <Button
                type="button"
                variant="danger"
                className="w-full"
                disabled={isSelf}
                onClick={() => {
                  setStatusReason("");
                  setStatusDialogOpen(true);
                }}
              >
                Deactivate Administrator
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                leftIcon={<Power className="h-4 w-4" />}
                onClick={() => {
                  setStatusReason("");
                  setStatusDialogOpen(true);
                }}
              >
                Reactivate Administrator
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={statusDialogOpen}
        title={
          admin.isActive
            ? `Deactivate Administrator "${admin.fullName}"?`
            : `Activate Administrator "${admin.fullName}"?`
        }
        description={
          admin.isActive
            ? "Deactivating this administrator immediately signs them out and blocks portal login."
            : "Reactivating this administrator restores portal sign-in access."
        }
        variant={admin.isActive ? "danger" : "primary"}
        confirmLabel={admin.isActive ? "Deactivate Admin" : "Activate Admin"}
        warnings={
          admin.isActive
            ? [
                "Deactivation revokes all active user sessions immediately.",
                "Pending one-time password setup or reset tokens are invalidated.",
                "Audit logs and prior administrative records stay intact.",
              ]
            : undefined
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit reason for administrator status change"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isTogglingStatus}
        onConfirm={() => void handleConfirmStatusChange()}
        onCancel={() => setStatusDialogOpen(false)}
      />
    </div>
  );
}
