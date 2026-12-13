"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  Building2,
  CheckCircle2,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  Users,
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
  Textarea,
} from "@/components/ui";
import { useDebounce } from "@/hooks";
import { formatIndianNumber } from "@/utils";
import {
  createDepartmentApi,
  deactivateDepartmentApi,
  getFriendlyApiErrorMessage,
  listDepartmentsApi,
  mapDetailsToFieldErrors,
  updateDepartmentApi,
} from "../api";
import type { DepartmentSummary, PaginationMeta } from "../module6-types";
import { FeedbackBanner } from "./feedback-banner";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9\-\s]{6,20}$/;
const CODE_REGEX = /^[A-Z0-9_-]+$/;

interface DepartmentFormState {
  code: string;
  name: string;
  description: string;
  contactEmail: string;
  contactPhone: string;
  officeAddress: string;
}

const EMPTY_CREATE_FORM: DepartmentFormState = {
  code: "",
  name: "",
  description: "",
  contactEmail: "",
  contactPhone: "",
  officeAddress: "",
};

export function DepartmentsManager() {
  const [departments, setDepartments] = React.useState<DepartmentSummary[]>([]);
  const [pagination, setPagination] = React.useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [searchInput, setSearchInput] = React.useState("");
  const debouncedSearch = useDebounce(searchInput, 250);
  const [statusFilter, setStatusFilter] = React.useState<"all" | "active" | "inactive">(
    "all"
  );
  const [sortBy, setSortBy] = React.useState<"name" | "code" | "createdAt">("name");
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);

  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Create form state
  const [showCreateForm, setShowCreateForm] = React.useState(false);
  const [createForm, setCreateForm] =
    React.useState<DepartmentFormState>(EMPTY_CREATE_FORM);
  const [createErrors, setCreateErrors] = React.useState<Record<string, string>>({});
  const [createFormError, setCreateFormError] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);

  // Edit modal/panel state
  const [editingDepartment, setEditingDepartment] =
    React.useState<DepartmentSummary | null>(null);
  const [editForm, setEditForm] =
    React.useState<DepartmentFormState>(EMPTY_CREATE_FORM);
  const [editErrors, setEditErrors] = React.useState<Record<string, string>>({});
  const [editFormError, setEditFormError] = React.useState<string | null>(null);
  const [isUpdating, setIsUpdating] = React.useState(false);

  // Status confirmation dialog state
  const [confirmTarget, setConfirmTarget] = React.useState<{
    department: DepartmentSummary;
    action: "deactivate" | "activate";
  } | null>(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [isTogglingStatus, setIsTogglingStatus] = React.useState(false);

  const loadDepartments = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await listDepartmentsApi({
        search: debouncedSearch.trim() || undefined,
        includeInactive: statusFilter === "all" ? true : undefined,
        isActive:
          statusFilter === "active"
            ? true
            : statusFilter === "inactive"
              ? false
              : undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 10,
      });
      setDepartments(response.data.items);
      setPagination(response.pagination ?? null);
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, page, sortBy, sortOrder, statusFilter]);

  React.useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  function validateDepartmentFields(
    form: DepartmentFormState,
    requireCode: boolean
  ): Record<string, string> {
    const errors: Record<string, string> = {};
    if (requireCode) {
      const code = form.code.trim().toUpperCase();
      if (code.length < 2 || code.length > 48) {
        errors.code = "Department code must be between 2 and 48 characters.";
      } else if (!CODE_REGEX.test(code)) {
        errors.code = "Code may contain only letters A-Z, numbers 0-9, _ or -.";
      }
    }

    const name = form.name.trim();
    if (name.length < 2 || name.length > 160) {
      errors.name = "Department name must be between 2 and 160 characters.";
    }

    if (form.description.trim().length > 500) {
      errors.description = "Description cannot exceed 500 characters.";
    }

    const email = form.contactEmail.trim();
    if (email && !EMAIL_REGEX.test(email)) {
      errors.contactEmail = "Enter a valid contact email address.";
    }

    const phone = form.contactPhone.trim();
    if (phone && !PHONE_REGEX.test(phone)) {
      errors.contactPhone = "Enter a valid 6-20 character helpline or phone number.";
    }

    if (form.officeAddress.trim().length > 300) {
      errors.officeAddress = "Office address cannot exceed 300 characters.";
    }

    return errors;
  }

  async function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault();
    setCreateFormError(null);
    const errors = validateDepartmentFields(createForm, true);
    setCreateErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsCreating(true);
    try {
      const result = await createDepartmentApi({
        code: createForm.code.trim().toUpperCase(),
        name: createForm.name.trim(),
        description: createForm.description.trim() || undefined,
        contactEmail: createForm.contactEmail.trim() || undefined,
        contactPhone: createForm.contactPhone.trim() || undefined,
        officeAddress: createForm.officeAddress.trim() || undefined,
      });
      setCreateForm(EMPTY_CREATE_FORM);
      setCreateErrors({});
      setShowCreateForm(false);
      setPage(1);
      setFeedback({
        variant: "success",
        message: `Department "${result.data.department.name}" (${result.data.department.code}) created successfully.`,
      });
      await loadDepartments();
    } catch (error) {
      setCreateErrors((prev) => ({ ...prev, ...mapDetailsToFieldErrors(error) }));
      setCreateFormError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsCreating(false);
    }
  }

  function openEditDepartment(dept: DepartmentSummary) {
    setShowCreateForm(false);
    setEditingDepartment(dept);
    setEditForm({
      code: dept.code,
      name: dept.name,
      description: dept.description ?? "",
      contactEmail: dept.contactEmail ?? "",
      contactPhone: dept.contactPhone ?? "",
      officeAddress: dept.officeAddress ?? "",
    });
    setEditErrors({});
    setEditFormError(null);
  }

  async function handleEditSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingDepartment) return;

    setEditFormError(null);
    const errors = validateDepartmentFields(editForm, false);
    setEditErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsUpdating(true);
    try {
      const result = await updateDepartmentApi(editingDepartment.id, {
        name: editForm.name.trim(),
        description: editForm.description.trim() || null,
        contactEmail: editForm.contactEmail.trim() || null,
        contactPhone: editForm.contactPhone.trim() || null,
        officeAddress: editForm.officeAddress.trim() || null,
      });
      setEditingDepartment(null);
      setFeedback({
        variant: "success",
        message: `Updated department "${result.data.department.name}" (${result.data.department.code}).`,
      });
      await loadDepartments();
    } catch (error) {
      setEditErrors((prev) => ({ ...prev, ...mapDetailsToFieldErrors(error) }));
      setEditFormError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleConfirmStatusToggle() {
    if (!confirmTarget) return;
    setIsTogglingStatus(true);
    try {
      if (confirmTarget.action === "deactivate") {
        const res = await deactivateDepartmentApi(
          confirmTarget.department.id,
          statusReason.trim() || undefined
        );
        const w = res.data.warnings;
        const warningParts: string[] = [];
        if (w.openComplaintsCount > 0) {
          warningParts.push(`${w.openComplaintsCount} open complaint(s)`);
        }
        if (w.activeOfficersCount > 0) {
          warningParts.push(`${w.activeOfficersCount} active assigned officer(s)`);
        }
        if (w.activeCategoriesCount > 0) {
          warningParts.push(`${w.activeCategoriesCount} active category(ies)`);
        }
        setFeedback({
          variant: "info",
          message:
            warningParts.length > 0
              ? `Department "${confirmTarget.department.name}" deactivated. Active links retained: ${warningParts.join(", ")}.`
              : `Department "${confirmTarget.department.name}" deactivated cleanly.`,
        });
      } else {
        await updateDepartmentApi(confirmTarget.department.id, {
          isActive: true,
          reason: statusReason.trim() || undefined,
        });
        setFeedback({
          variant: "success",
          message: `Department "${confirmTarget.department.name}" reactivated.`,
        });
      }
      setConfirmTarget(null);
      setStatusReason("");
      await loadDepartments();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setConfirmTarget(null);
    } finally {
      setIsTogglingStatus(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {/* Header Actions Bar */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <span>Departments Directory</span>
            </CardTitle>
            <CardDescription>
              Create, configure, and monitor municipal and regional civic departments.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoading}
              onClick={() => void loadDepartments()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant={showCreateForm ? "secondary" : "primary"}
              size="sm"
              onClick={() => {
                setEditingDepartment(null);
                setShowCreateForm((prev) => !prev);
                setCreateFormError(null);
                setCreateErrors({});
              }}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              {showCreateForm ? "Close Form" : "Create Department"}
            </Button>
          </div>
        </CardHeader>

        {/* Create Department Collapsible Form */}
        {showCreateForm ? (
          <CardContent className="border-b border-grey-100 bg-grey-50/60">
            <form
              onSubmit={handleCreateSubmit}
              noValidate
              aria-label="Create department form"
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy-900">
                  Register New Civic Department
                </h3>
                <span className="text-xs text-grey-500">* Required fields</span>
              </div>

              {createFormError ? (
                <FeedbackBanner variant="error" message={createFormError} />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="dept-create-name"
                  label="Department Name"
                  required
                  error={createErrors.name}
                >
                  <Input
                    id="dept-create-name"
                    value={createForm.name}
                    onChange={(e) =>
                      setCreateForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="e.g. Municipal Road Works"
                    hasError={Boolean(createErrors.name)}
                    disabled={isCreating}
                  />
                </FormField>

                <FormField
                  id="dept-create-code"
                  label="Department Code"
                  required
                  hint="Uppercase letters, numbers, underscores or hyphens (immutable after creation)."
                  error={createErrors.code}
                >
                  <Input
                    id="dept-create-code"
                    value={createForm.code}
                    onChange={(e) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        code: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="e.g. ROAD_INFRA"
                    hasError={Boolean(createErrors.code)}
                    disabled={isCreating}
                    className="font-mono uppercase"
                  />
                </FormField>

                <FormField
                  id="dept-create-email"
                  label="Contact Email"
                  error={createErrors.contactEmail}
                >
                  <Input
                    id="dept-create-email"
                    type="email"
                    value={createForm.contactEmail}
                    onChange={(e) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        contactEmail: e.target.value,
                      }))
                    }
                    placeholder="roads@civic.gov.in"
                    hasError={Boolean(createErrors.contactEmail)}
                    disabled={isCreating}
                  />
                </FormField>

                <FormField
                  id="dept-create-phone"
                  label="Contact Phone / Helpline"
                  error={createErrors.contactPhone}
                >
                  <Input
                    id="dept-create-phone"
                    value={createForm.contactPhone}
                    onChange={(e) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        contactPhone: e.target.value,
                      }))
                    }
                    placeholder="+91 80 2233 4455"
                    hasError={Boolean(createErrors.contactPhone)}
                    disabled={isCreating}
                  />
                </FormField>
              </div>

              <FormField
                id="dept-create-address"
                label="Office Address"
                error={createErrors.officeAddress}
              >
                <Input
                  id="dept-create-address"
                  value={createForm.officeAddress}
                  onChange={(e) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      officeAddress: e.target.value,
                    }))
                  }
                  placeholder="Civic Bhavan, Ward Complex, Sector 4"
                  hasError={Boolean(createErrors.officeAddress)}
                  disabled={isCreating}
                />
              </FormField>

              <FormField
                id="dept-create-description"
                label="Description"
                error={createErrors.description}
              >
                <Textarea
                  id="dept-create-description"
                  rows={3}
                  value={createForm.description}
                  onChange={(e) =>
                    setCreateForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="Scope of civic grievances handled by this department."
                  hasError={Boolean(createErrors.description)}
                  disabled={isCreating}
                />
              </FormField>

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCreating}
                  onClick={() => {
                    setShowCreateForm(false);
                    setCreateForm(EMPTY_CREATE_FORM);
                    setCreateErrors({});
                    setCreateFormError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={isCreating}>
                  Save Department
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}

        {/* Edit Department Form Panel */}
        {editingDepartment ? (
          <CardContent className="border-b border-grey-100 bg-cyan-50/40">
            <form
              onSubmit={handleEditSubmit}
              noValidate
              aria-label="Edit department form"
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy-900">
                  Edit Department: {editingDepartment.name}
                </h3>
                <Badge variant="navy" className="font-mono">
                  {editingDepartment.code}
                </Badge>
              </div>

              {editFormError ? (
                <FeedbackBanner variant="error" message={editFormError} />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="dept-edit-name"
                  label="Department Name"
                  required
                  error={editErrors.name}
                >
                  <Input
                    id="dept-edit-name"
                    value={editForm.name}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    hasError={Boolean(editErrors.name)}
                    disabled={isUpdating}
                  />
                </FormField>

                <FormField
                  id="dept-edit-code"
                  label="Department Code (Immutable)"
                  hint="Department codes are permanently locked after creation."
                >
                  <Input
                    id="dept-edit-code"
                    value={editForm.code}
                    readOnly
                    disabled
                    className="font-mono uppercase"
                  />
                </FormField>

                <FormField
                  id="dept-edit-email"
                  label="Contact Email"
                  error={editErrors.contactEmail}
                >
                  <Input
                    id="dept-edit-email"
                    type="email"
                    value={editForm.contactEmail}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        contactEmail: e.target.value,
                      }))
                    }
                    hasError={Boolean(editErrors.contactEmail)}
                    disabled={isUpdating}
                  />
                </FormField>

                <FormField
                  id="dept-edit-phone"
                  label="Contact Phone"
                  error={editErrors.contactPhone}
                >
                  <Input
                    id="dept-edit-phone"
                    value={editForm.contactPhone}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        contactPhone: e.target.value,
                      }))
                    }
                    hasError={Boolean(editErrors.contactPhone)}
                    disabled={isUpdating}
                  />
                </FormField>
              </div>

              <FormField
                id="dept-edit-address"
                label="Office Address"
                error={editErrors.officeAddress}
              >
                <Input
                  id="dept-edit-address"
                  value={editForm.officeAddress}
                  onChange={(e) =>
                    setEditForm((prev) => ({
                      ...prev,
                      officeAddress: e.target.value,
                    }))
                  }
                  hasError={Boolean(editErrors.officeAddress)}
                  disabled={isUpdating}
                />
              </FormField>

              <FormField
                id="dept-edit-description"
                label="Description"
                error={editErrors.description}
              >
                <Textarea
                  id="dept-edit-description"
                  rows={3}
                  value={editForm.description}
                  onChange={(e) =>
                    setEditForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  hasError={Boolean(editErrors.description)}
                  disabled={isUpdating}
                />
              </FormField>

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUpdating}
                  onClick={() => setEditingDepartment(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={isUpdating}>
                  Save Changes
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}

        {/* Search & Filters */}
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-5">
              <label htmlFor="dept-search" className="sr-only">
                Search departments by name or code
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-500"
                />
                <Input
                  id="dept-search"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search departments by name or code..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="dept-status-filter" className="sr-only">
                Filter by department status
              </label>
              <Select
                id="dept-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as "all" | "active" | "inactive");
                  setPage(1);
                }}
                options={[
                  { label: "All Statuses", value: "all" },
                  { label: "Active Only", value: "active" },
                  { label: "Inactive Only", value: "inactive" },
                ]}
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dept-sort-by" className="sr-only">
                Sort departments by
              </label>
              <Select
                id="dept-sort-by"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as "name" | "code" | "createdAt");
                  setPage(1);
                }}
                options={[
                  { label: "Sort: Name", value: "name" },
                  { label: "Sort: Code", value: "code" },
                  { label: "Sort: Created", value: "createdAt" },
                ]}
              />
            </div>

            <div className="md:col-span-2">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                  setPage(1);
                }}
                leftIcon={<ArrowUpDown className="h-4 w-4" />}
              >
                {sortOrder === "asc" ? "Asc" : "Desc"}
              </Button>
            </div>
          </div>

          {isLoading ? (
            <LoadingState
              title="Loading Departments"
              description="Retrieving civic departments and officer capacity counts..."
            />
          ) : loadError ? (
            <ErrorState
              title="Unable to load departments"
              message={loadError}
              onRetry={() => void loadDepartments()}
            />
          ) : departments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-grey-300 bg-grey-50/60 px-6 py-10 text-center space-y-3">
              <Building2
                className="mx-auto h-9 w-9 text-grey-400"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-navy-900">
                  No departments match the current criteria
                </p>
                <p className="mt-1 text-xs text-grey-500">
                  Adjust your search or status filter, or create a new civic department.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {(searchInput || statusFilter !== "all") ? (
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
                  Create Department
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop / Tablet Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-grey-200">
                <table className="min-w-full divide-y divide-grey-200 text-left text-sm">
                  <thead className="bg-grey-50 text-xs font-semibold uppercase tracking-wider text-grey-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Department
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Contact Details
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Officers
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-grey-100 bg-white">
                    {departments.map((dept) => (
                      <tr key={dept.id} className="hover:bg-grey-50/70">
                        <td className="px-4 py-3.5 align-top">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/admin/departments/${dept.id}`}
                                className="font-semibold text-navy-900 hover:text-cyan-700 hover:underline"
                              >
                                {dept.name}
                              </Link>
                              <Badge variant="navy" className="font-mono">
                                {dept.code}
                              </Badge>
                            </div>
                            {dept.description ? (
                              <p className="max-w-md text-xs text-grey-600 line-clamp-2">
                                {dept.description}
                              </p>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-grey-600 space-y-1">
                          {dept.contactEmail ? (
                            <div className="flex items-center gap-1.5">
                              <Mail className="h-3.5 w-3.5 text-grey-400" aria-hidden="true" />
                              <span>{dept.contactEmail}</span>
                            </div>
                          ) : null}
                          {dept.contactPhone ? (
                            <div className="flex items-center gap-1.5">
                              <Phone className="h-3.5 w-3.5 text-grey-400" aria-hidden="true" />
                              <span>{dept.contactPhone}</span>
                            </div>
                          ) : null}
                          {dept.officeAddress ? (
                            <div className="flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-grey-400 shrink-0" aria-hidden="true" />
                              <span className="truncate max-w-xs">{dept.officeAddress}</span>
                            </div>
                          ) : null}
                          {!dept.contactEmail && !dept.contactPhone && !dept.officeAddress ? (
                            <span className="text-grey-400">No contact listed</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-900">
                            <Users className="h-3.5 w-3.5 text-cyan-700" aria-hidden="true" />
                            <span>
                              {formatIndianNumber(dept._count?.officers ?? 0)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <Badge variant={dept.isActive ? "success" : "neutral"}>
                            {dept.isActive ? (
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
                        <td className="px-4 py-3.5 align-top text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <Link href={`/admin/departments/${dept.id}`}>
                              <Button variant="outline" size="sm">
                                Manage
                              </Button>
                            </Link>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => openEditDepartment(dept)}
                              aria-label={`Edit ${dept.name}`}
                              leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                            >
                              Edit
                            </Button>
                            {dept.isActive ? (
                              <Button
                                type="button"
                                variant="danger"
                                size="sm"
                                onClick={() => {
                                  setStatusReason("");
                                  setConfirmTarget({
                                    department: dept,
                                    action: "deactivate",
                                  });
                                }}
                                aria-label={`Deactivate ${dept.name}`}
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
                                  setConfirmTarget({
                                    department: dept,
                                    action: "activate",
                                  });
                                }}
                                aria-label={`Activate ${dept.name}`}
                                leftIcon={<Power className="h-3.5 w-3.5" />}
                              >
                                Activate
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {departments.map((dept) => (
                  <div
                    key={dept.id}
                    className="rounded-xl border border-grey-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/admin/departments/${dept.id}`}
                          className="text-sm font-bold text-navy-900 hover:underline"
                        >
                          {dept.name}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant="navy" className="font-mono">
                            {dept.code}
                          </Badge>
                          <Badge variant={dept.isActive ? "success" : "neutral"}>
                            {dept.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-navy-900 shrink-0">
                        {formatIndianNumber(dept._count?.officers ?? 0)} officers
                      </span>
                    </div>

                    {dept.description ? (
                      <p className="text-xs text-grey-600">{dept.description}</p>
                    ) : null}

                    <div className="text-xs text-grey-600 space-y-1">
                      {dept.contactEmail ? <p>Email: {dept.contactEmail}</p> : null}
                      {dept.contactPhone ? <p>Phone: {dept.contactPhone}</p> : null}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Link href={`/admin/departments/${dept.id}`}>
                        <Button variant="outline" size="sm">
                          Details &amp; Officers
                        </Button>
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditDepartment(dept)}
                      >
                        Edit
                      </Button>
                      {dept.isActive ? (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setStatusReason("");
                            setConfirmTarget({
                              department: dept,
                              action: "deactivate",
                            });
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
                            setConfirmTarget({
                              department: dept,
                              action: "activate",
                            });
                          }}
                        >
                          Activate
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <PaginationBar
                pagination={pagination}
                onPageChange={setPage}
                isLoading={isLoading}
                itemLabel="departments"
              />
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.action === "deactivate"
            ? `Deactivate "${confirmTarget.department.name}"?`
            : `Reactivate "${confirmTarget?.department.name}"?`
        }
        description={
          confirmTarget?.action === "deactivate"
            ? "Soft deactivation preserves all historical complaints, categories, AI analyses, and officer assignment records while blocking new officer assignments."
            : "Reactivating this department restores it for active complaint routing and officer assignments."
        }
        variant={confirmTarget?.action === "deactivate" ? "danger" : "primary"}
        confirmLabel={
          confirmTarget?.action === "deactivate"
            ? "Deactivate Department"
            : "Reactivate Department"
        }
        warnings={
          confirmTarget?.action === "deactivate"
            ? [
                "No records will be physically deleted.",
                `Currently assigned officers: ${confirmTarget.department._count?.officers ?? 0}`,
                `Total department complaints: ${confirmTarget.department._count?.complaints ?? 0}`,
              ]
            : undefined
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit reason for department status change"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isTogglingStatus}
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
