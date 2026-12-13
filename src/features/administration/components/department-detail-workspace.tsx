"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Power,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  UserMinus,
  UserPlus,
  Users,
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
  StatCard,
  Textarea,
} from "@/components/ui";
import { formatIndianDateTime, formatIndianNumber } from "@/utils";
import {
  assignOfficerToDepartmentApi,
  deactivateDepartmentApi,
  getDepartmentApi,
  getDepartmentStatsApi,
  getFriendlyApiErrorMessage,
  listDepartmentOfficersApi,
  listOfficersApi,
  mapDetailsToFieldErrors,
  setPrimaryDepartmentApi,
  unassignOfficerFromDepartmentApi,
  updateDepartmentApi,
} from "../api";
import type {
  DepartmentDetail,
  DepartmentOfficerAssignment,
  DepartmentStats,
  OfficerListItem,
} from "../module6-types";
import { FeedbackBanner } from "./feedback-banner";

export interface DepartmentDetailWorkspaceProps {
  departmentId: string;
}

export function DepartmentDetailWorkspace({
  departmentId,
}: DepartmentDetailWorkspaceProps) {
  const [department, setDepartment] = React.useState<DepartmentDetail | null>(null);
  const [stats, setStats] = React.useState<DepartmentStats | null>(null);
  const [officers, setOfficers] = React.useState<DepartmentOfficerAssignment[]>([]);
  const [candidateOfficers, setCandidateOfficers] = React.useState<OfficerListItem[]>(
    []
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Edit department form
  const [showEditForm, setShowEditForm] = React.useState(false);
  const [editName, setEditName] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editEmail, setEditEmail] = React.useState("");
  const [editPhone, setEditPhone] = React.useState("");
  const [editAddress, setEditAddress] = React.useState("");
  const [editFieldErrors, setEditFieldErrors] = React.useState<Record<string, string>>(
    {}
  );
  const [isSavingEdit, setIsSavingEdit] = React.useState(false);

  // Assign officer form
  const [selectedOfficerProfileId, setSelectedOfficerProfileId] = React.useState("");
  const [assignAsPrimary, setAssignAsPrimary] = React.useState(false);
  const [assignNotes, setAssignNotes] = React.useState("");
  const [isAssigning, setIsAssigning] = React.useState(false);
  const [assignError, setAssignError] = React.useState<string | null>(null);

  // Confirm dialogs
  const [unassignTarget, setUnassignTarget] =
    React.useState<DepartmentOfficerAssignment | null>(null);
  const [unassignNotes, setUnassignNotes] = React.useState("");
  const [primaryTarget, setPrimaryTarget] =
    React.useState<DepartmentOfficerAssignment | null>(null);
  const [statusDialogAction, setStatusDialogAction] = React.useState<
    "deactivate" | "activate" | null
  >(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [isDialogSubmitting, setIsDialogSubmitting] = React.useState(false);

  const loadWorkspace = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [deptRes, statsRes, officersRes, candidatesRes] = await Promise.all([
        getDepartmentApi(departmentId),
        getDepartmentStatsApi(departmentId),
        listDepartmentOfficersApi(departmentId),
        listOfficersApi({ isActive: true, pageSize: 100 }),
      ]);
      const d = deptRes.data.department;
      setDepartment(d);
      setStats(statsRes.data);
      setOfficers(officersRes.data.officers);
      setCandidateOfficers(candidatesRes.data.items);

      setEditName(d.name);
      setEditDescription(d.description ?? "");
      setEditEmail(d.contactEmail ?? "");
      setEditPhone(d.contactPhone ?? "");
      setEditAddress(d.officeAddress ?? "");
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [departmentId]);

  React.useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const activeOfficerProfileIds = React.useMemo(
    () => new Set(officers.map((entry) => entry.officerProfileId)),
    [officers]
  );

  const selectableCandidates = React.useMemo(
    () =>
      candidateOfficers.filter(
        (officer) =>
          officer.officerProfile &&
          !activeOfficerProfileIds.has(officer.officerProfile.id)
      ),
    [activeOfficerProfileIds, candidateOfficers]
  );

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!department) return;
    setEditFieldErrors({});
    if (editName.trim().length < 2) {
      setEditFieldErrors({ name: "Department name must be at least 2 characters." });
      return;
    }

    setIsSavingEdit(true);
    try {
      await updateDepartmentApi(department.id, {
        name: editName.trim(),
        description: editDescription.trim() || null,
        contactEmail: editEmail.trim() || null,
        contactPhone: editPhone.trim() || null,
        officeAddress: editAddress.trim() || null,
      });
      setShowEditForm(false);
      setFeedback({
        variant: "success",
        message: "Department details updated successfully.",
      });
      await loadWorkspace();
    } catch (error) {
      setEditFieldErrors(mapDetailsToFieldErrors(error));
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleAssignOfficer(event: React.FormEvent) {
    event.preventDefault();
    setAssignError(null);
    if (!selectedOfficerProfileId) {
      setAssignError("Please select an active officer to assign.");
      return;
    }

    setIsAssigning(true);
    try {
      await assignOfficerToDepartmentApi(departmentId, {
        officerProfileId: selectedOfficerProfileId,
        isPrimary: assignAsPrimary,
        notes: assignNotes.trim() || undefined,
      });
      setSelectedOfficerProfileId("");
      setAssignAsPrimary(false);
      setAssignNotes("");
      setFeedback({
        variant: "success",
        message: "Officer assigned to department successfully.",
      });
      await loadWorkspace();
    } catch (error) {
      setAssignError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsAssigning(false);
    }
  }

  async function handleConfirmUnassign() {
    if (!unassignTarget) return;
    setIsDialogSubmitting(true);
    try {
      await unassignOfficerFromDepartmentApi(
        departmentId,
        unassignTarget.officerProfileId,
        unassignNotes.trim() || undefined
      );
      setFeedback({
        variant: "info",
        message: `${unassignTarget.officerProfile.user.fullName} was unassigned. Historical membership record was preserved.`,
      });
      setUnassignTarget(null);
      setUnassignNotes("");
      await loadWorkspace();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setUnassignTarget(null);
    } finally {
      setIsDialogSubmitting(false);
    }
  }

  async function handleConfirmSetPrimary() {
    if (!primaryTarget) return;
    setIsDialogSubmitting(true);
    try {
      await setPrimaryDepartmentApi(departmentId, primaryTarget.officerProfileId);
      setFeedback({
        variant: "success",
        message: `${department?.name ?? "Department"} is now set as primary for ${primaryTarget.officerProfile.user.fullName}.`,
      });
      setPrimaryTarget(null);
      await loadWorkspace();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setPrimaryTarget(null);
    } finally {
      setIsDialogSubmitting(false);
    }
  }

  async function handleConfirmDepartmentStatus() {
    if (!department || !statusDialogAction) return;
    setIsDialogSubmitting(true);
    try {
      if (statusDialogAction === "deactivate") {
        const res = await deactivateDepartmentApi(
          department.id,
          statusReason.trim() || undefined
        );
        const w = res.data.warnings;
        setFeedback({
          variant: "info",
          message: `Department deactivated. Active references retained: ${w.openComplaintsCount} open complaints, ${w.activeOfficersCount} active officers, ${w.activeCategoriesCount} active categories.`,
        });
      } else {
        await updateDepartmentApi(department.id, {
          isActive: true,
          reason: statusReason.trim() || undefined,
        });
        setFeedback({
          variant: "success",
          message: "Department reactivated successfully.",
        });
      }
      setStatusDialogAction(null);
      setStatusReason("");
      await loadWorkspace();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setStatusDialogAction(null);
    } finally {
      setIsDialogSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <LoadingState
        title="Loading Department Workspace"
        description="Fetching department statistics and officer assignments..."
      />
    );
  }

  if (loadError || !department || !stats) {
    return (
      <ErrorState
        title="Could not load department details"
        message={loadError ?? "Department record unavailable."}
        onRetry={() => void loadWorkspace()}
      />
    );
  }

  const statusEntries = Object.entries(stats.byStatus);
  const priorityEntries = Object.entries(stats.byPriority);

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Department Summary Card */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <CardTitle>{department.name}</CardTitle>
              <Badge variant="navy" className="font-mono">
                {department.code}
              </Badge>
              <Badge variant={department.isActive ? "success" : "neutral"}>
                {department.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>
            <CardDescription>
              {department.description || "No department description configured."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadWorkspace()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowEditForm((prev) => !prev)}
              leftIcon={<Edit3 className="h-4 w-4" />}
            >
              {showEditForm ? "Close Edit" : "Edit Department"}
            </Button>
            {department.isActive ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  setStatusReason("");
                  setStatusDialogAction("deactivate");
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
                  setStatusDialogAction("activate");
                }}
                leftIcon={<Power className="h-4 w-4" />}
              >
                Activate
              </Button>
            )}
          </div>
        </CardHeader>

        {showEditForm ? (
          <CardContent className="border-b border-grey-100 bg-grey-50/70">
            <form onSubmit={handleSaveEdit} noValidate className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="dept-detail-name"
                  label="Department Name"
                  required
                  error={editFieldErrors.name}
                >
                  <Input
                    id="dept-detail-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    disabled={isSavingEdit}
                  />
                </FormField>

                <FormField
                  id="dept-detail-code"
                  label="Department Code (Immutable)"
                >
                  <Input
                    id="dept-detail-code"
                    value={department.code}
                    readOnly
                    disabled
                    className="font-mono uppercase"
                  />
                </FormField>

                <FormField
                  id="dept-detail-email"
                  label="Contact Email"
                  error={editFieldErrors.contactEmail}
                >
                  <Input
                    id="dept-detail-email"
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    disabled={isSavingEdit}
                  />
                </FormField>

                <FormField
                  id="dept-detail-phone"
                  label="Contact Phone"
                  error={editFieldErrors.contactPhone}
                >
                  <Input
                    id="dept-detail-phone"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    disabled={isSavingEdit}
                  />
                </FormField>
              </div>

              <FormField
                id="dept-detail-address"
                label="Office Address"
                error={editFieldErrors.officeAddress}
              >
                <Input
                  id="dept-detail-address"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  disabled={isSavingEdit}
                />
              </FormField>

              <FormField
                id="dept-detail-desc"
                label="Description"
                error={editFieldErrors.description}
              >
                <Textarea
                  id="dept-detail-desc"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  disabled={isSavingEdit}
                />
              </FormField>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowEditForm(false)}
                  disabled={isSavingEdit}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={isSavingEdit}>
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}

        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-grey-500">
              Contact Email
            </p>
            <p className="mt-1 text-navy-900">
              {department.contactEmail || "Not configured"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-grey-500">
              Contact Phone
            </p>
            <p className="mt-1 text-navy-900">
              {department.contactPhone || "Not configured"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-grey-500">
              Office Address
            </p>
            <p className="mt-1 text-navy-900">
              {department.officeAddress || "Not configured"}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Primary KPI Grid from /stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Complaints"
          value={formatIndianNumber(stats.totalComplaints)}
          subtitle={`Open: ${formatIndianNumber(stats.openComplaints)} • Resolved: ${formatIndianNumber(stats.resolvedComplaints)}`}
          icon={<ClipboardList className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Overdue Complaints"
          value={formatIndianNumber(stats.overdueCount)}
          subtitle={`Rejected: ${formatIndianNumber(stats.rejectedComplaints)}`}
          icon={<AlertTriangle className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          title="Active Officers"
          value={formatIndianNumber(stats.activeOfficersCount)}
          subtitle={`Available: ${formatIndianNumber(stats.availableOfficersCount)}`}
          icon={<Users className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Pending AI Reviews"
          value={formatIndianNumber(stats.pendingAiRecommendationsCount)}
          subtitle={`Active Categories: ${formatIndianNumber(stats.activeCategoriesCount)}`}
          icon={<Sparkles className="h-5 w-5" />}
          accent="neutral"
        />
      </div>

      {/* Distributions from /stats */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Complaint Status Distribution</CardTitle>
            <CardDescription>
              Live counts returned by department statistics endpoint.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {statusEntries.length === 0 ? (
              <p className="text-sm text-grey-500">
                No complaints have been recorded for this department yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {statusEntries.map(([statusKey, count]) => (
                  <Badge key={statusKey} variant="navy">
                    {statusKey.replace(/_/g, " ")}: {formatIndianNumber(count)}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Priority Distribution &amp; Categories</CardTitle>
            <CardDescription>
              Priority breakdown and active complaint categories mapped to {department.code}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {priorityEntries.length === 0 ? (
              <p className="text-sm text-grey-500">
                No priority breakdown available yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {priorityEntries.map(([priorityKey, count]) => (
                  <Badge key={priorityKey} variant="cyan">
                    {priorityKey}: {formatIndianNumber(count)}
                  </Badge>
                ))}
              </div>
            )}

            {department.categories.length > 0 ? (
              <div className="border-t border-grey-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-grey-500 mb-2">
                  Active Categories ({department.categories.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {department.categories.map((cat) => (
                    <Badge key={cat.id} variant="neutral">
                      {cat.name}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Department-Officer Assignment Section */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <span>Assigned Officers ({officers.length})</span>
            </CardTitle>
            <CardDescription>
              Active department memberships. Historical assignments remain preserved in audit records when unassigned.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {officers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-grey-300 bg-grey-50/60 p-6 text-center text-sm text-grey-600">
                No officers are currently assigned to this department. Use the assignment form to add an officer.
              </div>
            ) : (
              <div className="space-y-3">
                {officers.map((entry) => {
                  const profile = entry.officerProfile;
                  const user = profile.user;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-grey-200 p-4 space-y-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/admin/officers/${user.id}`}
                              className="text-sm font-bold text-navy-900 hover:text-cyan-700 hover:underline"
                            >
                              {user.fullName}
                            </Link>
                            <Badge variant="navy" className="font-mono">
                              {profile.employeeCode}
                            </Badge>
                            {entry.isPrimary ? (
                              <Badge variant="cyan">
                                <Star className="h-3 w-3" aria-hidden="true" />
                                Primary Department
                              </Badge>
                            ) : (
                              <Badge variant="neutral">Secondary</Badge>
                            )}
                          </div>
                          <p className="text-xs text-grey-600">
                            {profile.designation} • Level: {profile.jurisdictionLevel}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Badge variant={profile.isAvailable ? "success" : "warning"}>
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              {profile.isAvailable ? "Available" : "Unavailable"}
                            </Badge>
                            <span className="text-grey-500">
                              Assigned: {formatIndianDateTime(entry.assignedAt)}
                            </span>
                          </div>
                          {entry.notes ? (
                            <p className="text-xs text-grey-600 italic">
                              Notes: {entry.notes}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!entry.isPrimary && department.isActive && user.isActive ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setPrimaryTarget(entry)}
                              leftIcon={<Star className="h-3.5 w-3.5" />}
                            >
                              Set Primary
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setUnassignNotes("");
                              setUnassignTarget(entry);
                            }}
                            leftIcon={<UserMinus className="h-3.5 w-3.5" />}
                          >
                            Unassign
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Assign Officer Form */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <span>Assign Officer</span>
            </CardTitle>
            <CardDescription>
              Assign an active field officer to {department.name}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!department.isActive ? (
              <div
                role="note"
                className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  This department is inactive. Reactivate it before assigning officers.
                </span>
              </div>
            ) : null}

            {assignError ? (
              <FeedbackBanner
                variant="error"
                message={assignError}
                onDismiss={() => setAssignError(null)}
                className="mb-4"
              />
            ) : null}

            <form onSubmit={handleAssignOfficer} noValidate className="space-y-4">
              <FormField
                id="assign-officer-select"
                label="Select Officer"
                required
                hint="Only active OFFICER accounts not already assigned to this department are listed."
              >
                <Select
                  id="assign-officer-select"
                  value={selectedOfficerProfileId}
                  onChange={(e) => setSelectedOfficerProfileId(e.target.value)}
                  placeholder="Choose an officer..."
                  disabled={!department.isActive || isAssigning}
                  options={selectableCandidates.map((officer) => ({
                    value: officer.officerProfile!.id,
                    label: `${officer.fullName} (${officer.officerProfile!.employeeCode}) — ${officer.officerProfile!.isAvailable ? "Available" : "Unavailable"}`,
                  }))}
                />
              </FormField>

              <div className="flex items-start gap-2.5">
                <input
                  id="assign-is-primary"
                  type="checkbox"
                  checked={assignAsPrimary}
                  disabled={!department.isActive || isAssigning}
                  onChange={(e) => setAssignAsPrimary(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-grey-300 text-navy-900 focus:ring-cyan-500"
                />
                <label
                  htmlFor="assign-is-primary"
                  className="text-sm text-navy-900 select-none"
                >
                  Set as officer&apos;s primary department
                </label>
              </div>

              <FormField
                id="assign-notes"
                label="Assignment Notes"
                hint="Optional operational order or jurisdiction note."
              >
                <Textarea
                  id="assign-notes"
                  rows={3}
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="Assigned for ward road maintenance coverage"
                  disabled={!department.isActive || isAssigning}
                />
              </FormField>

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                isLoading={isAssigning}
                disabled={!department.isActive || selectableCandidates.length === 0}
                leftIcon={<UserPlus className="h-4 w-4" />}
              >
                Assign to Department
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Confirm Unassign */}
      <ConfirmDialog
        open={Boolean(unassignTarget)}
        title={`Unassign ${unassignTarget?.officerProfile.user.fullName ?? "Officer"}?`}
        description={`Removing this officer from ${department.name} ends only their active department assignment.`}
        variant="danger"
        confirmLabel="Unassign Officer"
        warnings={[
          "Full assignment history and start/end timestamps are permanently preserved.",
          "The officer can be re-assigned later if needed as a new historical entry.",
        ]}
        reasonLabel="Unassignment Notes (optional)"
        reasonPlaceholder="e.g. Transferred to regional zone division"
        reasonValue={unassignNotes}
        onReasonChange={setUnassignNotes}
        isSubmitting={isDialogSubmitting}
        onConfirm={() => void handleConfirmUnassign()}
        onCancel={() => setUnassignTarget(null)}
      />

      {/* Confirm Primary Department */}
      <ConfirmDialog
        open={Boolean(primaryTarget)}
        title="Set Primary Department?"
        description={`Make "${department.name}" the sole active primary department for ${primaryTarget?.officerProfile.user.fullName ?? "this officer"}? Any existing primary assignment will become secondary.`}
        variant="primary"
        confirmLabel="Set as Primary"
        isSubmitting={isDialogSubmitting}
        onConfirm={() => void handleConfirmSetPrimary()}
        onCancel={() => setPrimaryTarget(null)}
      />

      {/* Confirm Activate/Deactivate Department */}
      <ConfirmDialog
        open={Boolean(statusDialogAction)}
        title={
          statusDialogAction === "deactivate"
            ? `Deactivate "${department.name}"?`
            : `Reactivate "${department.name}"?`
        }
        description={
          statusDialogAction === "deactivate"
            ? "Soft deactivation preserves historical complaints, categories, and officer assignments without deleting records."
            : "Reactivating this department allows new officer assignments and complaint routing."
        }
        variant={statusDialogAction === "deactivate" ? "danger" : "primary"}
        confirmLabel={
          statusDialogAction === "deactivate"
            ? "Deactivate Department"
            : "Reactivate Department"
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit note"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isDialogSubmitting}
        onConfirm={() => void handleConfirmDepartmentStatus()}
        onCancel={() => setStatusDialogAction(null)}
      />
    </div>
  );
}
