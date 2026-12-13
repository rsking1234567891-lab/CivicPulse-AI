"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  Power,
  RefreshCw,
  ShieldCheck,
  Star,
  UserCheck,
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
  getFriendlyApiErrorMessage,
  getLocationOptionsApi,
  getOfficerApi,
  mapDetailsToFieldErrors,
  setOfficerStatusApi,
  updateOfficerApi,
} from "@/features/administration/api";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import type {
  LocationStateOption,
  OfficerDetail,
} from "@/features/administration/module6-types";
import { formatIndianDateTime } from "@/utils";

export interface OfficerDetailWorkspaceProps {
  officerId: string;
}

export function OfficerDetailWorkspace({ officerId }: OfficerDetailWorkspaceProps) {
  const [officer, setOfficer] = React.useState<OfficerDetail | null>(null);
  const [states, setStates] = React.useState<LocationStateOption[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Editable officer fields (strictly permitted PATCH /api/admin/officers/[id])
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [preferredLanguage, setPreferredLanguage] = React.useState("en-IN");
  const [employeeCode, setEmployeeCode] = React.useState("");
  const [designation, setDesignation] = React.useState("");
  const [jurisdictionLevel, setJurisdictionLevel] = React.useState("WARD");
  const [isAvailable, setIsAvailable] = React.useState(true);
  const [stateId, setStateId] = React.useState("");
  const [districtId, setDistrictId] = React.useState("");
  const [municipalityId, setMunicipalityId] = React.useState("");
  const [wardId, setWardId] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = React.useState(false);

  // Status confirmation dialog
  const [statusDialogOpen, setStatusDialogOpen] = React.useState(false);
  const [statusReason, setStatusReason] = React.useState("");
  const [isTogglingStatus, setIsTogglingStatus] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [officerRes, locRes] = await Promise.all([
        getOfficerApi(officerId, true),
        getLocationOptionsApi().catch(() => ({ data: { states: [] } })),
      ]);
      const o = officerRes.data.officer;
      setOfficer(o);
      setStates(locRes.data.states);

      setFullName(o.fullName);
      setPhone(o.phone ?? "");
      setPreferredLanguage(o.preferredLanguage);
      if (o.officerProfile) {
        setEmployeeCode(o.officerProfile.employeeCode);
        setDesignation(o.officerProfile.designation);
        setJurisdictionLevel(o.officerProfile.jurisdictionLevel);
        setIsAvailable(o.officerProfile.isAvailable);
        setStateId(o.officerProfile.stateId ?? "");
        setDistrictId(o.officerProfile.districtId ?? "");
        setMunicipalityId(o.officerProfile.municipalityId ?? "");
        setWardId(o.officerProfile.wardId ?? "");
      }
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [officerId]);

  React.useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const selectedState = React.useMemo(
    () => states.find((s) => s.id === stateId),
    [stateId, states]
  );
  const districts = React.useMemo(
    () => selectedState?.districts ?? [],
    [selectedState]
  );
  const selectedDistrict = React.useMemo(
    () => districts.find((d) => d.id === districtId),
    [districtId, districts]
  );
  const municipalities = React.useMemo(
    () => selectedDistrict?.municipalities ?? [],
    [selectedDistrict]
  );
  const selectedMunicipality = React.useMemo(
    () => municipalities.find((m) => m.id === municipalityId),
    [municipalities, municipalityId]
  );
  const wards = selectedMunicipality?.wards ?? [];

  async function handleSaveUpdate(event: React.FormEvent) {
    event.preventDefault();
    setFieldErrors({});
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) {
      errs.fullName = "Full name must be at least 2 characters.";
    }
    if (employeeCode.trim().length < 3) {
      errs.employeeCode = "Employee code must be at least 3 characters.";
    }
    if (designation.trim().length < 2) {
      errs.designation = "Designation must be at least 2 characters.";
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsSaving(true);
    try {
      await updateOfficerApi(officerId, {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        preferredLanguage,
        employeeCode: employeeCode.trim().toUpperCase(),
        designation: designation.trim(),
        jurisdictionLevel,
        isAvailable,
        stateId: stateId || null,
        districtId: districtId || null,
        municipalityId: municipalityId || null,
        wardId: wardId || null,
      });
      setFeedback({
        variant: "success",
        message: "Officer profile updated successfully.",
      });
      await loadData();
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

  async function handleConfirmStatusToggle() {
    if (!officer) return;
    const nextIsActive = !officer.isActive;
    setIsTogglingStatus(true);
    try {
      const res = await setOfficerStatusApi(officer.id, {
        isActive: nextIsActive,
        reason: statusReason.trim() || undefined,
      });
      setFeedback({
        variant: nextIsActive ? "success" : "info",
        message: nextIsActive
          ? `Officer "${officer.fullName}" reactivated.`
          : `Officer "${officer.fullName}" deactivated. Revoked ${res.data.revokedSessionsCount} session(s) and closed ${res.data.closedMembershipsCount} active membership(s).`,
      });
      setStatusDialogOpen(false);
      setStatusReason("");
      await loadData();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setStatusDialogOpen(false);
    } finally {
      setIsTogglingStatus(false);
    }
  }

  if (isLoading) {
    return (
      <LoadingState
        title="Loading Officer Profile"
        description="Retrieving officer credentials, jurisdiction, and assignment history..."
      />
    );
  }

  if (loadError || !officer) {
    return (
      <ErrorState
        title="Unable to load officer details"
        message={loadError ?? "Officer record unavailable."}
        onRetry={() => void loadData()}
      />
    );
  }

  const memberships = officer.officerProfile?.departmentMemberships ?? [];

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Header Summary */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <UserCheck className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <CardTitle>{officer.fullName}</CardTitle>
              {officer.officerProfile ? (
                <Badge variant="navy" className="font-mono">
                  {officer.officerProfile.employeeCode}
                </Badge>
              ) : null}
              <Badge variant="neutral">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Role: {officer.role}
              </Badge>
              <Badge variant={officer.isActive ? "success" : "danger"}>
                {officer.isActive ? "Active Account" : "Inactive Account"}
              </Badge>
            </div>
            <CardDescription>
              {officer.officerProfile?.designation ?? "Officer"} • Email:{" "}
              {officer.email ?? "Hidden"} •{" "}
              {officer.isEmailVerified ? "Email Verified" : "Email Unverified"}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadData()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant={officer.isActive ? "danger" : "secondary"}
              size="sm"
              onClick={() => {
                setStatusReason("");
                setStatusDialogOpen(true);
              }}
              leftIcon={<Power className="h-4 w-4" />}
            >
              {officer.isActive ? "Deactivate Officer" : "Activate Officer"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4 text-xs text-grey-600 sm:grid-cols-3">
          <div>
            <span className="font-semibold uppercase tracking-wider text-grey-500">
              Account Created
            </span>
            <p className="mt-1 text-sm text-navy-900">
              {formatIndianDateTime(officer.createdAt)}
            </p>
          </div>
          <div>
            <span className="font-semibold uppercase tracking-wider text-grey-500">
              Last Sign-In
            </span>
            <p className="mt-1 text-sm text-navy-900">
              {officer.lastLoginAt
                ? formatIndianDateTime(officer.lastLoginAt)
                : "No recorded login"}
            </p>
          </div>
          <div>
            <span className="font-semibold uppercase tracking-wider text-grey-500">
              Jurisdiction Scope
            </span>
            <p className="mt-1 text-sm text-navy-900">
              {[
                officer.officerProfile?.ward?.name,
                officer.officerProfile?.municipality?.name,
                officer.officerProfile?.district?.name,
                officer.officerProfile?.state?.name,
              ]
                .filter(Boolean)
                .join(", ") || officer.officerProfile?.jurisdictionLevel || "Unassigned"}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Edit Form */}
      <Card>
        <CardHeader>
          <CardTitle>Update Officer Profile</CardTitle>
          <CardDescription>
            Modify permitted personnel, jurisdiction, and duty availability details. Account role remains locked to OFFICER.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveUpdate} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <FormField
                id="edit-officer-name"
                label="Full Name"
                required
                error={fieldErrors.fullName}
              >
                <Input
                  id="edit-officer-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isSaving}
                />
              </FormField>

              <FormField
                id="edit-officer-empcode"
                label="Employee Code"
                required
                error={fieldErrors.employeeCode}
              >
                <Input
                  id="edit-officer-empcode"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  disabled={isSaving}
                  className="font-mono uppercase"
                />
              </FormField>

              <FormField
                id="edit-officer-designation"
                label="Designation"
                required
                error={fieldErrors.designation}
              >
                <Input
                  id="edit-officer-designation"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  disabled={isSaving}
                />
              </FormField>

              <FormField
                id="edit-officer-phone"
                label="Phone Number"
                error={fieldErrors.phone}
              >
                <Input
                  id="edit-officer-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+919876543210"
                  disabled={isSaving}
                />
              </FormField>

              <FormField id="edit-officer-lang" label="Preferred Language">
                <Select
                  id="edit-officer-lang"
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

              <FormField id="edit-officer-jlevel" label="Jurisdiction Level">
                <Select
                  id="edit-officer-jlevel"
                  value={jurisdictionLevel}
                  onChange={(e) => setJurisdictionLevel(e.target.value)}
                  disabled={isSaving}
                  options={[
                    { label: "Ward", value: "WARD" },
                    { label: "Municipality", value: "MUNICIPALITY" },
                    { label: "City", value: "CITY" },
                    { label: "District", value: "DISTRICT" },
                    { label: "State", value: "STATE" },
                  ]}
                />
              </FormField>
            </div>

            {states.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField id="edit-officer-state" label="State">
                  <Select
                    id="edit-officer-state"
                    value={stateId}
                    onChange={(e) => {
                      setStateId(e.target.value);
                      setDistrictId("");
                      setMunicipalityId("");
                      setWardId("");
                    }}
                    disabled={isSaving}
                    options={[
                      { label: "Unassigned", value: "" },
                      ...states.map((s) => ({ label: s.name, value: s.id })),
                    ]}
                  />
                </FormField>
                <FormField id="edit-officer-district" label="District">
                  <Select
                    id="edit-officer-district"
                    value={districtId}
                    onChange={(e) => {
                      setDistrictId(e.target.value);
                      setMunicipalityId("");
                      setWardId("");
                    }}
                    disabled={isSaving || !stateId}
                    options={[
                      { label: "Unassigned", value: "" },
                      ...districts.map((d) => ({ label: d.name, value: d.id })),
                    ]}
                  />
                </FormField>
                <FormField id="edit-officer-muni" label="Municipality">
                  <Select
                    id="edit-officer-muni"
                    value={municipalityId}
                    onChange={(e) => {
                      setMunicipalityId(e.target.value);
                      setWardId("");
                    }}
                    disabled={isSaving || !districtId}
                    options={[
                      { label: "Unassigned", value: "" },
                      ...municipalities.map((m) => ({ label: m.name, value: m.id })),
                    ]}
                  />
                </FormField>
                <FormField id="edit-officer-ward" label="Ward">
                  <Select
                    id="edit-officer-ward"
                    value={wardId}
                    onChange={(e) => setWardId(e.target.value)}
                    disabled={isSaving || !municipalityId}
                    options={[
                      { label: "Unassigned", value: "" },
                      ...wards.map((w) => ({ label: w.name, value: w.id })),
                    ]}
                  />
                </FormField>
              </div>
            ) : null}

            <div className="flex items-center gap-2.5 pt-1">
              <input
                id="edit-officer-available"
                type="checkbox"
                checked={isAvailable}
                onChange={(e) => setIsAvailable(e.target.checked)}
                disabled={isSaving || !officer.isActive}
                className="h-4 w-4 rounded border-grey-300 text-navy-900 focus:ring-cyan-500"
              />
              <label
                htmlFor="edit-officer-available"
                className="text-sm font-medium text-navy-900"
              >
                Available for new complaint assignments
              </label>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" isLoading={isSaving}>
                Save Officer Details
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Department Assignment History */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <span>Department Membership History ({memberships.length})</span>
            </CardTitle>
            <CardDescription>
              Active and historical department assignments. Manage postings from each department&apos;s workspace.
            </CardDescription>
          </div>
          <Link href="/admin/departments">
            <Button variant="outline" size="sm">
              Open Departments
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {memberships.length === 0 ? (
            <p className="text-sm text-grey-500">
              No department memberships recorded for this officer yet.
            </p>
          ) : (
            <div className="space-y-3">
              {memberships.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col gap-2 rounded-xl border border-grey-200 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/departments/${m.departmentId}`}
                        className="text-sm font-bold text-navy-900 hover:text-cyan-700 hover:underline"
                      >
                        {m.department.name}
                      </Link>
                      <Badge variant="navy" className="font-mono">
                        {m.department.code}
                      </Badge>
                      <Badge variant={m.isActive ? "success" : "neutral"}>
                        {m.isActive ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Active Membership
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3 w-3" aria-hidden="true" />
                            Historical / Closed
                          </>
                        )}
                      </Badge>
                      {m.isPrimary && m.isActive ? (
                        <Badge variant="cyan">
                          <Star className="h-3 w-3" aria-hidden="true" />
                          Primary
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-grey-600">
                      Assigned: {formatIndianDateTime(m.assignedAt)}
                      {m.unassignedAt
                        ? ` • Ended: ${formatIndianDateTime(m.unassignedAt)}`
                        : ""}
                      {m.assignedBy ? ` • By: ${m.assignedBy.fullName}` : ""}
                    </p>
                    {m.notes ? (
                      <p className="text-xs text-grey-500 italic">Notes: {m.notes}</p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={statusDialogOpen}
        title={
          officer.isActive
            ? `Deactivate Officer "${officer.fullName}"?`
            : `Activate Officer "${officer.fullName}"?`
        }
        description={
          officer.isActive
            ? "Deactivating this account immediately revokes active sessions and closes active department memberships while preserving full history."
            : "Reactivating restores sign-in access for this officer account."
        }
        variant={officer.isActive ? "danger" : "primary"}
        confirmLabel={officer.isActive ? "Deactivate Officer" : "Activate Officer"}
        warnings={
          officer.isActive
            ? [
                "All active sessions will be revoked immediately.",
                "Officer availability will be set to false.",
                "Active department memberships will be soft-closed with audit timestamps.",
              ]
            : undefined
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit reason"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isTogglingStatus}
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => setStatusDialogOpen(false)}
      />
    </div>
  );
}
