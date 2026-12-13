"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ImagePlus, RefreshCw, UserCheck } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Select,
  Textarea,
} from "@/components/ui";
import type { UserRole } from "@/types";

interface OfficerOption {
  id: string;
  fullName: string;
  role: string;
  officerProfile: {
    employeeCode: string;
    designation: string;
  } | null;
}

interface DepartmentOption {
  id: string;
  code: string;
  name: string;
}

export interface ComplaintActionsProps {
  complaintId: string;
  currentStatus: string;
  currentDepartmentId: string | null;
  viewerRole: UserRole;
  isOwner: boolean;
}

export function ComplaintDetailActions({
  complaintId,
  currentStatus,
  currentDepartmentId,
  viewerRole,
  isOwner,
}: ComplaintActionsProps) {
  const router = useRouter();
  const [reason, setReason] = React.useState("");
  const [nextStatus, setNextStatus] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const [officers, setOfficers] = React.useState<OfficerOption[]>([]);
  const [departments, setDepartments] = React.useState<DepartmentOption[]>([]);
  const [selectedOfficerId, setSelectedOfficerId] = React.useState("");
  const [selectedDeptId, setSelectedDeptId] = React.useState(
    currentDepartmentId ?? ""
  );
  const [assignNotes, setAssignNotes] = React.useState("");

  const [uploading, setUploading] = React.useState(false);

  const isAdmin = viewerRole === "ADMIN" || viewerRole === "SUPER_ADMIN";
  const isOfficer = viewerRole === "OFFICER";

  React.useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    async function loadOfficers() {
      try {
        const res = await fetch("/api/admin/officers");
        if (!res.ok) return;
        const payload = (await res.json()) as {
          success: boolean;
          data?: { officers: OfficerOption[]; departments: DepartmentOption[] };
        };
        if (active && payload.success && payload.data) {
          setOfficers(payload.data.officers);
          setDepartments(payload.data.departments);
        }
      } catch {
        // ignore load failure
      }
    }
    loadOfficers();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const statusChoices = React.useMemo(() => {
    if (viewerRole === "CITIZEN") {
      return isOwner && currentStatus === "RESOLVED"
        ? [{ label: "Reopen Complaint", value: "REOPENED" }]
        : [];
    }
    if (isOfficer) {
      return [
        { label: "Under Review", value: "UNDER_REVIEW" },
        { label: "In Progress", value: "IN_PROGRESS" },
        { label: "Resolved", value: "RESOLVED" },
      ].filter((o) => o.value !== currentStatus);
    }
    return [
      { label: "Under Review", value: "UNDER_REVIEW" },
      { label: "Assigned", value: "ASSIGNED" },
      { label: "In Progress", value: "IN_PROGRESS" },
      { label: "Resolved", value: "RESOLVED" },
      { label: "Rejected", value: "REJECTED" },
      { label: "Reopened", value: "REOPENED" },
    ].filter((o) => o.value !== currentStatus);
  }, [viewerRole, isOwner, isOfficer, currentStatus]);

  async function handleStatusSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!nextStatus) return;

    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/complaints/${complaintId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newStatus: nextStatus, reason }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setError(payload.error?.message ?? "Failed to update complaint status.");
        return;
      }
      setSuccess(`Complaint status updated to ${nextStatus.replaceAll("_", " ")}.`);
      setReason("");
      setNextStatus("");
      router.refresh();
    } catch {
      setError("Network error while updating status.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedOfficerId || !selectedDeptId) return;

    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/complaints/${complaintId}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officerId: selectedOfficerId,
          departmentId: selectedDeptId,
          notes: assignNotes || undefined,
        }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setError(payload.error?.message ?? "Failed to assign complaint.");
        return;
      }
      setSuccess("Complaint assigned to officer successfully.");
      setAssignNotes("");
      router.refresh();
    } catch {
      setError("Network error while assigning complaint.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUploadMoreMedia(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setError(null);
    setSuccess(null);
    setUploading(true);

    try {
      const formData = new FormData();
      formData.set(
        "purpose",
        isOfficer || isAdmin ? "RESOLUTION_EVIDENCE" : "PROGRESS_UPDATE"
      );
      for (const file of files) {
        formData.append("files", file);
      }

      const res = await fetch(`/api/complaints/${complaintId}/media`, {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setError(payload.error?.message ?? "Failed to upload evidence.");
        return;
      }
      setSuccess(`Uploaded ${files.length} image(s) successfully.`);
      router.refresh();
    } catch {
      setError("Network error while uploading image.");
    } finally {
      setUploading(false);
    }
  }

  const canUploadMore =
    (viewerRole === "CITIZEN" && isOwner && currentStatus !== "REJECTED") ||
    isOfficer ||
    isAdmin;

  if (statusChoices.length === 0 && !isAdmin && !canUploadMore) {
    return null;
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
          <span>{success}</span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {statusChoices.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RefreshCw className="h-4 w-4 text-cyan-700" />
                <span>Update Complaint Status</span>
              </CardTitle>
              <CardDescription>
                Every status change appends a permanent entry to the complaint history.
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleStatusSubmit}>
              <CardContent className="space-y-3">
                <FormField id="act-status" label="New Status" required>
                  <Select
                    id="act-status"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                    placeholder="Select next status"
                    options={statusChoices}
                    required
                  />
                </FormField>
                <FormField id="act-reason" label="Remarks / Reason" required>
                  <Textarea
                    id="act-reason"
                    rows={2}
                    placeholder="Enter inspection findings, resolution notes, or reopen reason..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                  />
                </FormField>
                <Button type="submit" variant="primary" size="sm" isLoading={submitting}>
                  Save Status Update
                </Button>
              </CardContent>
            </form>
          </Card>
        ) : null}

        {isAdmin ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="h-4 w-4 text-cyan-700" />
                <span>Assign Department &amp; Officer</span>
              </CardTitle>
              <CardDescription>
                Route complaint to an active officer for field resolution.
              </CardDescription>
            </CardHeader>
            <form onSubmit={handleAssignSubmit}>
              <CardContent className="space-y-3">
                <FormField id="act-dept" label="Department" required>
                  <Select
                    id="act-dept"
                    value={selectedDeptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    placeholder="Select department"
                    options={departments.map((d) => ({ label: d.name, value: d.id }))}
                    required
                  />
                </FormField>
                <FormField id="act-officer" label="Officer" required>
                  <Select
                    id="act-officer"
                    value={selectedOfficerId}
                    onChange={(e) => setSelectedOfficerId(e.target.value)}
                    placeholder="Select officer"
                    options={officers.map((o) => ({
                      label: `${o.fullName} (${o.officerProfile?.designation ?? o.role})`,
                      value: o.id,
                    }))}
                    required
                  />
                </FormField>
                <FormField id="act-assign-notes" label="Assignment Notes">
                  <Textarea
                    id="act-assign-notes"
                    rows={2}
                    placeholder="Optional dispatch instructions..."
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                  />
                </FormField>
                <Button type="submit" variant="accent" size="sm" isLoading={submitting}>
                  Assign Officer
                </Button>
              </CardContent>
            </form>
          </Card>
        ) : null}
      </div>

      {canUploadMore ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="text-sm font-bold text-navy-900">
                {isOfficer || isAdmin
                  ? "Upload Field Progress / Resolution Evidence"
                  : "Attach Additional Photo Evidence"}
              </p>
              <p className="text-xs text-grey-500">
                Supports JPG, PNG, WebP up to 5 MB per image.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-grey-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-grey-50">
              <ImagePlus className="h-4 w-4 text-cyan-700" />
              <span>{uploading ? "Uploading..." : "Upload Image(s)"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={uploading}
                onChange={handleUploadMoreMedia}
                className="sr-only"
              />
            </label>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
