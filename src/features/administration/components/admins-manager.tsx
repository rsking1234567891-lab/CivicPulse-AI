"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  KeyRound,
  Mail,
  Phone,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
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
  PaginationBar,
  Select,
  StatCard,
} from "@/components/ui";
import {
  createAdminApi,
  listAdminsApi,
  setAdminStatusApi,
} from "@/features/administration/admin-management-api";
import type {
  AdminAccountCounts,
  AdminAccountDto,
  CreateAdminResponseData,
} from "@/features/administration/admin-management-types";
import {
  getFriendlyApiErrorMessage,
  mapDetailsToFieldErrors,
} from "@/features/administration/api";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import type { PaginationMeta } from "@/features/administration/module6-types";
import { useDebounce } from "@/hooks";
import { formatIndianDateTime, formatIndianNumber } from "@/utils";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^(\+?[0-9]{10,15})$/;

export const PREFERRED_LANGUAGE_OPTIONS = [
  { label: "English (India) — en-IN", value: "en-IN" },
  { label: "Hindi — hi-IN", value: "hi-IN" },
  { label: "Tamil — ta-IN", value: "ta-IN" },
  { label: "Telugu — te-IN", value: "te-IN" },
  { label: "Kannada — kn-IN", value: "kn-IN" },
  { label: "Marathi — mr-IN", value: "mr-IN" },
  { label: "Bengali — bn-IN", value: "bn-IN" },
  { label: "Malayalam — ml-IN", value: "ml-IN" },
  { label: "Gujarati — gu-IN", value: "gu-IN" },
  { label: "Punjabi — pa-IN", value: "pa-IN" },
] as const;

interface CreateAdminFormState {
  fullName: string;
  email: string;
  phone: string;
  preferredLanguage: string;
  onboardingMode: "invite" | "password";
  password: string;
  confirmPassword: string;
}

const EMPTY_CREATE_FORM: CreateAdminFormState = {
  fullName: "",
  email: "",
  phone: "",
  preferredLanguage: "en-IN",
  onboardingMode: "invite",
  password: "",
  confirmPassword: "",
};

function validateClientPasswordStrength(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters long.";
  if (password.length > 128) return "Password must not exceed 128 characters.";
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter.";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number.";
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return "Password must contain at least one special character.";
  }
  if (/\s/.test(password)) {
    return "Password must not contain spaces.";
  }
  return null;
}

function formatInvitationOutcomeMessage(outcome: CreateAdminResponseData): {
  variant: "success" | "info";
  message: string;
} {
  if (!outcome.invitationSent) {
    return {
      variant: "success",
      message: `Administrator account "${outcome.admin.fullName}" created with direct password credentials and verified status.`,
    };
  }

  if (outcome.emailDelivered) {
    return {
      variant: "success",
      message: `Administrator "${outcome.admin.fullName}" created and a 24-hour setup invitation email was delivered to ${outcome.admin.email}.`,
    };
  }

  if (outcome.deliveryProvider === "dev-outbox") {
    return {
      variant: "info",
      message: `Administrator "${outcome.admin.fullName}" created. External SMTP is not configured in this environment, so the 24-hour setup invitation was queued in the development outbox instead of sending an external email.`,
    };
  }

  return {
    variant: "info",
    message: `Administrator "${outcome.admin.fullName}" was created with a 24-hour setup token, but the invitation email could not be delivered externally because SMTP delivery is unavailable.`,
  };
}

export interface AdminsManagerProps {
  currentUserId?: string;
  initialCounts?: AdminAccountCounts;
}

export function AdminsManager({
  currentUserId,
  initialCounts,
}: AdminsManagerProps) {
  const [admins, setAdmins] = React.useState<AdminAccountDto[]>([]);
  const [pagination, setPagination] = React.useState<PaginationMeta | null>(null);
  const [counts, setCounts] = React.useState<AdminAccountCounts | null>(
    initialCounts ?? null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [searchInput, setSearchInput] = React.useState("");
  const debouncedSearch = useDebounce(searchInput, 250);
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | "active" | "inactive"
  >("all");
  const [page, setPage] = React.useState(1);

  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Create Admin Form state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [createForm, setCreateForm] =
    React.useState<CreateAdminFormState>(EMPTY_CREATE_FORM);
  const [createFieldErrors, setCreateFieldErrors] = React.useState<
    Record<string, string>
  >({});
  const [createFormError, setCreateFormError] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  // Status Toggle Confirmation Dialog
  const [statusTarget, setStatusTarget] = React.useState<{
    admin: AdminAccountDto;
    nextIsActive: boolean;
  } | null>(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = React.useState(false);
  const [listRefreshTick, setListRefreshTick] = React.useState(0);
  const [countsRefreshTick, setCountsRefreshTick] = React.useState(0);

  const triggerListReload = React.useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    setListRefreshTick((tick) => tick + 1);
  }, []);

  const refreshCounts = React.useCallback(() => {
    setCountsRefreshTick((tick) => tick + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    listAdminsApi({
      search: debouncedSearch.trim() || undefined,
      isActive:
        statusFilter === "active"
          ? true
          : statusFilter === "inactive"
            ? false
            : undefined,
      page,
      pageSize: 10,
    })
      .then((res) => {
        if (cancelled) return;
        setAdmins(res.data.admins);
        setPagination(res.pagination ?? null);
        setLoadError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(
          getFriendlyApiErrorMessage(error, "Failed to load administrator accounts.")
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
  }, [debouncedSearch, listRefreshTick, page, statusFilter]);

  React.useEffect(() => {
    if (initialCounts && countsRefreshTick === 0) {
      return;
    }

    let cancelled = false;
    Promise.all([
      listAdminsApi({ page: 1, pageSize: 1, isActive: true }),
      listAdminsApi({ page: 1, pageSize: 1, isActive: false }),
    ])
      .then(([activeRes, inactiveRes]) => {
        if (cancelled) return;
        const activeTotal =
          activeRes.pagination?.totalItems ?? activeRes.data.admins.length;
        const inactiveTotal =
          inactiveRes.pagination?.totalItems ?? inactiveRes.data.admins.length;
        setCounts({
          total: activeTotal + inactiveTotal,
          active: activeTotal,
          inactive: inactiveTotal,
        });
      })
      .catch(() => {
        // Keep previous counts if count probe fails or is rate limited
      });

    return () => {
      cancelled = true;
    };
  }, [countsRefreshTick, initialCounts]);

  function validateCreateForm(): boolean {
    const errors: Record<string, string> = {};
    const name = createForm.fullName.trim();
    const email = createForm.email.trim();
    const phone = createForm.phone.trim();

    if (name.length < 2 || name.length > 120) {
      errors.fullName = "Full name must be between 2 and 120 characters.";
    }
    if (!EMAIL_REGEX.test(email)) {
      errors.email = "Enter a valid official email address.";
    }
    if (phone && !PHONE_REGEX.test(phone)) {
      errors.phone = "Enter a valid 10-15 digit phone number (e.g. +919876543210).";
    }

    if (createForm.onboardingMode === "password") {
      const pwdErr = validateClientPasswordStrength(createForm.password);
      if (pwdErr) {
        errors.password = pwdErr;
      }
      if (createForm.password !== createForm.confirmPassword) {
        errors.confirmPassword = "Passwords do not match.";
      }
    }

    setCreateFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateFormError(null);
    setFeedback(null);

    if (!validateCreateForm()) {
      return;
    }

    setIsCreating(true);
    try {
      const result = await createAdminApi({
        fullName: createForm.fullName.trim(),
        email: createForm.email.trim(),
        phone: createForm.phone.trim() || undefined,
        preferredLanguage: createForm.preferredLanguage,
        ...(createForm.onboardingMode === "password"
          ? { password: createForm.password }
          : {}),
      });

      const outcomeFeedback = formatInvitationOutcomeMessage(result.data);
      setFeedback(outcomeFeedback);
      setCreateForm(EMPTY_CREATE_FORM);
      setCreateFieldErrors({});
      setShowCreateForm(false);
      setPage(1);
      triggerListReload();
      refreshCounts();
    } catch (error) {
      const mapped = mapDetailsToFieldErrors(error);
      if (Object.keys(mapped).length > 0) {
        setCreateFieldErrors(mapped);
      }
      setCreateFormError(
        getFriendlyApiErrorMessage(error, "Unable to create administrator account.")
      );
    } finally {
      setIsCreating(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!statusTarget) return;

    if (
      currentUserId &&
      statusTarget.admin.id === currentUserId &&
      !statusTarget.nextIsActive
    ) {
      setFeedback({
        variant: "error",
        message: "You cannot deactivate your own active Super Admin account.",
      });
      setStatusTarget(null);
      return;
    }

    setIsUpdatingStatus(true);
    setFeedback(null);
    try {
      const res = await setAdminStatusApi(statusTarget.admin.id, {
        isActive: statusTarget.nextIsActive,
        reason: statusReason.trim() || undefined,
      });

      setFeedback({
        variant: "success",
        message: statusTarget.nextIsActive
          ? `Administrator "${res.data.admin.fullName}" has been reactivated.`
          : `Administrator "${res.data.admin.fullName}" deactivated. ${res.data.revokedSessionsCount} active session(s) revoked.`,
      });
      setStatusTarget(null);
      setStatusReason("");
      triggerListReload();
      refreshCounts();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(
          error,
          "Failed to update administrator status."
        ),
      });
      setStatusTarget(null);
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const displayedTotal =
    counts?.total ?? (statusFilter === "all" ? (pagination?.totalItems ?? admins.length) : 0);
  const displayedActive = counts?.active ?? 0;
  const displayedInactive = counts?.inactive ?? 0;

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Total Admins"
          value={formatIndianNumber(displayedTotal)}
          subtitle="Provisioned ADMIN role accounts"
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Active Admins"
          value={formatIndianNumber(displayedActive)}
          subtitle="Authorized for portal sign-in"
          icon={<UserCheck className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          title="Inactive Admins"
          value={formatIndianNumber(displayedInactive)}
          subtitle="Suspended with sessions revoked"
          icon={<UserX className="h-5 w-5" />}
          accent="neutral"
        />
      </div>

      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-cyan-600" aria-hidden="true" />
              Administrator Accounts
            </CardTitle>
            <CardDescription>
              Provision, inspect, update, and activate or deactivate ADMIN accounts under Super Admin governance.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                triggerListReload();
                refreshCounts();
              }}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                setShowCreateForm((prev) => !prev);
                setCreateFormError(null);
              }}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              {showCreateForm ? "Close Form" : "Create Admin"}
            </Button>
          </div>
        </CardHeader>

        {/* Create Admin Form */}
        {showCreateForm ? (
          <CardContent className="border-b border-grey-100 bg-grey-50/70">
            <form onSubmit={handleCreateSubmit} className="space-y-4" noValidate>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-navy-900">
                    Provision New Administrator (ADMIN)
                  </h3>
                  <p className="text-xs text-grey-600">
                    Role is enforced server-side as <span className="font-semibold">ADMIN</span>. SUPER_ADMIN accounts cannot be created from web endpoints.
                  </p>
                </div>
                <Badge variant="navy">Server Role: ADMIN</Badge>
              </div>

              {createFormError ? (
                <FeedbackBanner variant="error" message={createFormError} />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="admin-create-name"
                  label="Full Name"
                  required
                  error={createFieldErrors.fullName}
                >
                  <Input
                    id="admin-create-name"
                    value={createForm.fullName}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    placeholder="e.g. Ananya Deshmukh"
                    hasError={Boolean(createFieldErrors.fullName)}
                    disabled={isCreating}
                  />
                </FormField>

                <FormField
                  id="admin-create-email"
                  label="Official Email Address"
                  required
                  error={createFieldErrors.email}
                >
                  <Input
                    id="admin-create-email"
                    type="email"
                    value={createForm.email}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="admin.name@civicpulse.in"
                    hasError={Boolean(createFieldErrors.email)}
                    disabled={isCreating}
                  />
                </FormField>

                <FormField
                  id="admin-create-phone"
                  label="Mobile / Contact Phone (optional)"
                  error={createFieldErrors.phone}
                  hint="10-digit Indian mobile or E.164 format (+919876543210)"
                >
                  <Input
                    id="admin-create-phone"
                    type="tel"
                    value={createForm.phone}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="+919876543210"
                    hasError={Boolean(createFieldErrors.phone)}
                    disabled={isCreating}
                  />
                </FormField>

                <FormField
                  id="admin-create-language"
                  label="Preferred Language"
                  error={createFieldErrors.preferredLanguage}
                >
                  <Select
                    id="admin-create-language"
                    value={createForm.preferredLanguage}
                    onChange={(e) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        preferredLanguage: e.target.value,
                      }))
                    }
                    options={[...PREFERRED_LANGUAGE_OPTIONS]}
                    disabled={isCreating}
                  />
                </FormField>
              </div>

              {/* Onboarding Mode Selection */}
              <fieldset className="space-y-2 rounded-xl border border-grey-200 bg-white p-4">
                <legend className="px-1 text-xs font-semibold text-navy-900">
                  Credential Setup Method
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-grey-200 p-3 hover:bg-grey-50">
                    <input
                      type="radio"
                      name="admin-onboarding-mode"
                      value="invite"
                      checked={createForm.onboardingMode === "invite"}
                      onChange={() =>
                        setCreateForm((prev) => ({
                          ...prev,
                          onboardingMode: "invite",
                          password: "",
                          confirmPassword: "",
                        }))
                      }
                      className="mt-1 h-4 w-4 text-navy-900 focus:ring-cyan-500"
                      disabled={isCreating}
                    />
                    <span className="text-xs">
                      <span className="block font-semibold text-navy-900">
                        One-Time Setup Invitation (Recommended)
                      </span>
                      <span className="text-grey-600">
                        Generates a 24-hour one-time setup token and dispatches the link via configured email delivery.
                      </span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-grey-200 p-3 hover:bg-grey-50">
                    <input
                      type="radio"
                      name="admin-onboarding-mode"
                      value="password"
                      checked={createForm.onboardingMode === "password"}
                      onChange={() =>
                        setCreateForm((prev) => ({
                          ...prev,
                          onboardingMode: "password",
                        }))
                      }
                      className="mt-1 h-4 w-4 text-navy-900 focus:ring-cyan-500"
                      disabled={isCreating}
                    />
                    <span className="text-xs">
                      <span className="block font-semibold text-navy-900">
                        Set Initial Strong Password Directly
                      </span>
                      <span className="text-grey-600">
                        Provision credentials immediately using Argon2id hashing when email setup is not used.
                      </span>
                    </span>
                  </label>
                </div>

                {createForm.onboardingMode === "password" ? (
                  <div className="grid gap-4 pt-3 sm:grid-cols-2">
                    <FormField
                      id="admin-create-password"
                      label="Initial Strong Password"
                      required
                      error={createFieldErrors.password}
                      hint="Min 8 chars with uppercase, lowercase, number, and symbol."
                    >
                      <Input
                        id="admin-create-password"
                        type="password"
                        autoComplete="new-password"
                        value={createForm.password}
                        onChange={(e) =>
                          setCreateForm((prev) => ({
                            ...prev,
                            password: e.target.value,
                          }))
                        }
                        hasError={Boolean(createFieldErrors.password)}
                        disabled={isCreating}
                      />
                    </FormField>

                    <FormField
                      id="admin-create-confirm-password"
                      label="Confirm Password"
                      required
                      error={createFieldErrors.confirmPassword}
                    >
                      <Input
                        id="admin-create-confirm-password"
                        type="password"
                        autoComplete="new-password"
                        value={createForm.confirmPassword}
                        onChange={(e) =>
                          setCreateForm((prev) => ({
                            ...prev,
                            confirmPassword: e.target.value,
                          }))
                        }
                        hasError={Boolean(createFieldErrors.confirmPassword)}
                        disabled={isCreating}
                      />
                    </FormField>
                  </div>
                ) : null}
              </fieldset>

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCreating}
                  onClick={() => {
                    setShowCreateForm(false);
                    setCreateForm(EMPTY_CREATE_FORM);
                    setCreateFieldErrors({});
                    setCreateFormError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={isCreating}>
                  {createForm.onboardingMode === "invite"
                    ? "Create & Send Invitation"
                    : "Create Admin Account"}
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}

        {/* Search, Filter & Account List */}
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-8">
              <label htmlFor="admin-search" className="sr-only">
                Search administrators by name, email, or phone
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-500"
                />
                <Input
                  id="admin-search"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search administrators by name or email..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="md:col-span-4">
              <label htmlFor="admin-status-filter" className="sr-only">
                Filter administrators by status
              </label>
              <Select
                id="admin-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(
                    e.target.value as "all" | "active" | "inactive"
                  );
                  setPage(1);
                }}
                options={[
                  { label: "All Account Statuses", value: "all" },
                  { label: "Active Only", value: "active" },
                  { label: "Inactive Only", value: "inactive" },
                ]}
              />
            </div>
          </div>

          {isLoading ? (
            <LoadingState
              title="Loading Administrators"
              description="Fetching protected ADMIN accounts and verification status..."
            />
          ) : loadError ? (
            <ErrorState
              title="Unable to load administrator accounts"
              message={loadError}
              onRetry={triggerListReload}
            />
          ) : admins.length === 0 ? (
            <div className="rounded-xl border border-dashed border-grey-300 bg-grey-50/60 px-6 py-10 text-center space-y-3">
              <ShieldCheck
                className="mx-auto h-9 w-9 text-grey-400"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-navy-900">
                  No administrator accounts found
                </p>
                <p className="mt-1 text-xs text-grey-500">
                  Adjust your search/status filters or create a new ADMIN account.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {searchInput || statusFilter !== "all" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchInput("");
                      setStatusFilter("all");
                      setPage(1);
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setShowCreateForm(true)}
                >
                  Create Admin
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop & Tablet Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-grey-200">
                <table className="min-w-full divide-y divide-grey-200 text-left text-sm">
                  <thead className="bg-grey-50 text-xs font-semibold uppercase tracking-wider text-grey-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Administrator
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Contact
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Language &amp; Activity
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-grey-100 bg-white">
                    {admins.map((admin) => {
                      const isSelf = Boolean(currentUserId && admin.id === currentUserId);
                      return (
                        <tr key={admin.id} className="hover:bg-grey-50/70">
                          <td className="px-4 py-3.5 align-top space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/dashboard/super-admin/admins/${admin.id}`}
                                className="font-semibold text-navy-900 hover:text-cyan-700 hover:underline"
                              >
                                {admin.fullName}
                              </Link>
                              <Badge variant="navy">{admin.role}</Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <Badge
                                variant={admin.isEmailVerified ? "cyan" : "warning"}
                              >
                                {admin.isEmailVerified
                                  ? "Email Verified"
                                  : "Verification Pending"}
                              </Badge>
                              {!admin.passwordUpdatedAt ? (
                                <Badge variant="neutral">
                                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                                  Invite Setup Pending
                                </Badge>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-grey-600 space-y-1">
                            <div className="flex items-center gap-1.5 break-all">
                              <Mail
                                className="h-3.5 w-3.5 shrink-0 text-grey-400"
                                aria-hidden="true"
                              />
                              <span>{admin.email}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Phone
                                className="h-3.5 w-3.5 shrink-0 text-grey-400"
                                aria-hidden="true"
                              />
                              <span>{admin.phone ?? "No phone listed"}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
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
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-grey-600 space-y-1">
                            <p>
                              Language:{" "}
                              <span className="font-medium text-navy-900">
                                {admin.preferredLanguage}
                              </span>
                            </p>
                            <p className="flex items-center gap-1">
                              <Clock
                                className="h-3 w-3 shrink-0 text-grey-400"
                                aria-hidden="true"
                              />
                              Created {formatIndianDateTime(admin.createdAt)}
                            </p>
                            <p className="text-[11px] text-grey-500">
                              Last login:{" "}
                              {admin.lastLoginAt
                                ? formatIndianDateTime(admin.lastLoginAt)
                                : "Never signed in"}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <Link href={`/dashboard/super-admin/admins/${admin.id}`}>
                                <Button variant="outline" size="sm">
                                  Details / Edit
                                </Button>
                              </Link>
                              {admin.isActive ? (
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  disabled={isSelf}
                                  title={
                                    isSelf
                                      ? "Self-deactivation is disabled"
                                      : undefined
                                  }
                                  onClick={() => {
                                    setStatusReason("");
                                    setStatusTarget({ admin, nextIsActive: false });
                                  }}
                                >
                                  Deactivate
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  leftIcon={<Power className="h-3.5 w-3.5" />}
                                  onClick={() => {
                                    setStatusReason("");
                                    setStatusTarget({ admin, nextIsActive: true });
                                  }}
                                >
                                  Activate
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (<768px) */}
              <div className="space-y-3 md:hidden">
                {admins.map((admin) => {
                  const isSelf = Boolean(currentUserId && admin.id === currentUserId);
                  return (
                    <div
                      key={admin.id}
                      className="rounded-xl border border-grey-200 bg-white p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <Link
                            href={`/dashboard/super-admin/admins/${admin.id}`}
                            className="block truncate text-sm font-bold text-navy-900 hover:underline"
                          >
                            {admin.fullName}
                          </Link>
                          <p className="break-all text-xs text-grey-600">
                            {admin.email}
                          </p>
                        </div>
                        <Badge variant={admin.isActive ? "success" : "danger"}>
                          {admin.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="navy">{admin.role}</Badge>
                        <Badge variant={admin.isEmailVerified ? "cyan" : "warning"}>
                          {admin.isEmailVerified ? "Email Verified" : "Pending"}
                        </Badge>
                        <Badge variant="neutral">{admin.preferredLanguage}</Badge>
                      </div>

                      <div className="space-y-1 text-xs text-grey-600">
                        <p>Phone: {admin.phone ?? "No phone listed"}</p>
                        <p>Created: {formatIndianDateTime(admin.createdAt)}</p>
                        <p>
                          Last login:{" "}
                          {admin.lastLoginAt
                            ? formatIndianDateTime(admin.lastLoginAt)
                            : "Never signed in"}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Link href={`/dashboard/super-admin/admins/${admin.id}`}>
                          <Button variant="outline" size="sm">
                            Details &amp; Edit
                          </Button>
                        </Link>
                        {admin.isActive ? (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={isSelf}
                            onClick={() => {
                              setStatusReason("");
                              setStatusTarget({ admin, nextIsActive: false });
                            }}
                          >
                            Deactivate
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setStatusReason("");
                              setStatusTarget({ admin, nextIsActive: true });
                            }}
                          >
                            Activate
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <PaginationBar
                pagination={pagination}
                onPageChange={setPage}
                isLoading={isLoading}
                itemLabel="administrators"
              />
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextIsActive
            ? `Activate Administrator "${statusTarget.admin.fullName}"?`
            : `Deactivate Administrator "${statusTarget?.admin.fullName}"?`
        }
        description={
          statusTarget?.nextIsActive
            ? "Reactivating this administrator restores access to the Administration Command Dashboard."
            : "Deactivating this administrator immediately blocks portal access and terminates active sessions."
        }
        variant={statusTarget?.nextIsActive ? "primary" : "danger"}
        confirmLabel={
          statusTarget?.nextIsActive ? "Activate Admin" : "Deactivate Admin"
        }
        warnings={
          statusTarget && !statusTarget.nextIsActive
            ? [
                "Deactivation revokes all active user sessions immediately.",
                "Any pending one-time password setup or reset tokens are invalidated.",
                "Historical audit logs and past complaint assignments remain preserved.",
              ]
            : undefined
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit reason for administrator status change"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isUpdatingStatus}
        onConfirm={() => void handleConfirmStatusChange()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
