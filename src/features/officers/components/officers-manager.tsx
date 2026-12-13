"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  Mail,
  Phone,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  UserPlus,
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
import {
  getFriendlyApiErrorMessage,
  getLocationOptionsApi,
  listDepartmentsApi,
  listOfficersApi,
  mapDetailsToFieldErrors,
  registerOfficerApi,
  setOfficerStatusApi,
} from "@/features/administration/api";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import type {
  DepartmentSummary,
  LocationStateOption,
  OfficerListItem,
  PaginationMeta,
} from "@/features/administration/module6-types";
import { useDebounce } from "@/hooks";
import { formatIndianNumber } from "@/utils";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPLOYEE_CODE_REGEX = /^[A-Z0-9_-]+$/;
const PHONE_REGEX = /^(\+?[0-9]{10,15})$/;

interface RegisterOfficerFormState {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  employeeCode: string;
  designation: string;
  jurisdictionLevel: string;
  preferredLanguage: string;
  departmentId: string;
  assignmentNotes: string;
  stateId: string;
  districtId: string;
  cityId: string;
  municipalityId: string;
  wardId: string;
}

const EMPTY_REGISTER_FORM: RegisterOfficerFormState = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  employeeCode: "",
  designation: "",
  jurisdictionLevel: "WARD",
  preferredLanguage: "en-IN",
  departmentId: "",
  assignmentNotes: "",
  stateId: "",
  districtId: "",
  cityId: "",
  municipalityId: "",
  wardId: "",
};

export function OfficersManager() {
  const [officers, setOfficers] = React.useState<OfficerListItem[]>([]);
  const [departments, setDepartments] = React.useState<DepartmentSummary[]>([]);
  const [states, setStates] = React.useState<LocationStateOption[]>([]);
  const [pagination, setPagination] = React.useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [searchInput, setSearchInput] = React.useState("");
  const debouncedSearch = useDebounce(searchInput, 250);
  const [departmentFilter, setDepartmentFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "active" | "inactive">(
    "all"
  );
  const [availabilityFilter, setAvailabilityFilter] = React.useState<
    "all" | "available" | "unavailable"
  >("all");
  const [page, setPage] = React.useState(1);

  const [feedback, setFeedback] = React.useState<{
    variant: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Registration form
  const [showRegisterForm, setShowRegisterForm] = React.useState(false);
  const [regForm, setRegForm] =
    React.useState<RegisterOfficerFormState>(EMPTY_REGISTER_FORM);
  const [regErrors, setRegErrors] = React.useState<Record<string, string>>({});
  const [regFormError, setRegFormError] = React.useState<string | null>(null);
  const [isRegistering, setIsRegistering] = React.useState(false);

  // Activation / deactivation confirm dialog
  const [statusTarget, setStatusTarget] = React.useState<{
    officer: OfficerListItem;
    nextIsActive: boolean;
  } | null>(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = React.useState(false);

  const loadOfficers = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await listOfficersApi({
        search: debouncedSearch.trim() || undefined,
        departmentId: departmentFilter || undefined,
        isActive:
          statusFilter === "active"
            ? true
            : statusFilter === "inactive"
              ? false
              : undefined,
        isAvailable:
          availabilityFilter === "available"
            ? true
            : availabilityFilter === "unavailable"
              ? false
              : undefined,
        page,
        pageSize: 10,
      });
      setOfficers(res.data.items);
      setPagination(res.pagination ?? null);
    } catch (error) {
      setLoadError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [availabilityFilter, debouncedSearch, departmentFilter, page, statusFilter]);

  const loadSupportingData = React.useCallback(async () => {
    try {
      const [deptRes, locRes] = await Promise.all([
        listDepartmentsApi({ includeInactive: true, pageSize: 100 }),
        getLocationOptionsApi().catch(() => ({ data: { states: [] } })),
      ]);
      setDepartments(deptRes.data.items);
      setStates(locRes.data.states);
    } catch {
      // Non-fatal: table still loads; department dropdown stays empty
    }
  }, []);

  React.useEffect(() => {
    void loadSupportingData();
  }, [loadSupportingData]);

  React.useEffect(() => {
    void loadOfficers();
  }, [loadOfficers]);

  const selectedState = React.useMemo(
    () => states.find((s) => s.id === regForm.stateId),
    [regForm.stateId, states]
  );
  const districts = React.useMemo(
    () => selectedState?.districts ?? [],
    [selectedState]
  );
  const selectedDistrict = React.useMemo(
    () => districts.find((d) => d.id === regForm.districtId),
    [districts, regForm.districtId]
  );
  const municipalities = React.useMemo(
    () => selectedDistrict?.municipalities ?? [],
    [selectedDistrict]
  );
  const selectedMunicipality = React.useMemo(
    () => municipalities.find((m) => m.id === regForm.municipalityId),
    [municipalities, regForm.municipalityId]
  );
  const wards = selectedMunicipality?.wards ?? [];

  function validateRegisterForm(form: RegisterOfficerFormState): Record<string, string> {
    const errors: Record<string, string> = {};
    if (form.fullName.trim().length < 2) {
      errors.fullName = "Full name must be at least 2 characters.";
    }
    if (!EMAIL_REGEX.test(form.email.trim())) {
      errors.email = "Enter a valid official email address.";
    }
    if (form.phone.trim() && !PHONE_REGEX.test(form.phone.trim())) {
      errors.phone = "Enter a valid 10-15 digit phone number (e.g. +919876543210).";
    }
    if (form.password && form.password.length < 8) {
      errors.password = "Password must be at least 8 characters if provided.";
    }
    const empCode = form.employeeCode.trim().toUpperCase();
    if (empCode.length < 3) {
      errors.employeeCode = "Employee code must be at least 3 characters.";
    } else if (!EMPLOYEE_CODE_REGEX.test(empCode)) {
      errors.employeeCode =
        "Employee code must contain only A-Z, 0-9, underscores, or hyphens.";
    }
    if (form.designation.trim().length < 2) {
      errors.designation = "Designation must be at least 2 characters.";
    }
    return errors;
  }

  async function handleRegisterSubmit(event: React.FormEvent) {
    event.preventDefault();
    setRegFormError(null);
    const errors = validateRegisterForm(regForm);
    setRegErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsRegistering(true);
    try {
      const res = await registerOfficerApi({
        fullName: regForm.fullName.trim(),
        email: regForm.email.trim(),
        phone: regForm.phone.trim() || undefined,
        password: regForm.password || undefined,
        employeeCode: regForm.employeeCode.trim().toUpperCase(),
        designation: regForm.designation.trim(),
        jurisdictionLevel: regForm.jurisdictionLevel,
        preferredLanguage: regForm.preferredLanguage,
        departmentId: regForm.departmentId || undefined,
        assignmentNotes: regForm.assignmentNotes.trim() || undefined,
        stateId: regForm.stateId || undefined,
        districtId: regForm.districtId || undefined,
        cityId: regForm.cityId || undefined,
        municipalityId: regForm.municipalityId || undefined,
        wardId: regForm.wardId || undefined,
      });

      const created = res.data.officer;
      setRegForm(EMPTY_REGISTER_FORM);
      setRegErrors({});
      setShowRegisterForm(false);
      setPage(1);
      setFeedback({
        variant: "success",
        message: created.setupInvitationGenerated
          ? `Officer "${created.user.fullName}" (${created.officerProfile.employeeCode}) registered with OFFICER role and an invitation setup token.`
          : `Officer "${created.user.fullName}" (${created.officerProfile.employeeCode}) registered with OFFICER role.`,
      });
      await loadOfficers();
    } catch (error) {
      setRegErrors((prev) => ({ ...prev, ...mapDetailsToFieldErrors(error) }));
      setRegFormError(getFriendlyApiErrorMessage(error));
    } finally {
      setIsRegistering(false);
    }
  }

  async function handleConfirmStatusChange() {
    if (!statusTarget) return;
    setIsUpdatingStatus(true);
    try {
      const res = await setOfficerStatusApi(statusTarget.officer.id, {
        isActive: statusTarget.nextIsActive,
        reason: statusReason.trim() || undefined,
      });
      if (!statusTarget.nextIsActive) {
        setFeedback({
          variant: "info",
          message: `Officer "${statusTarget.officer.fullName}" deactivated. Revoked ${res.data.revokedSessionsCount} active session(s) and closed ${res.data.closedMembershipsCount} active department membership(s) while preserving history.`,
        });
      } else {
        setFeedback({
          variant: "success",
          message: `Officer "${statusTarget.officer.fullName}" reactivated.`,
        });
      }
      setStatusTarget(null);
      setStatusReason("");
      await loadOfficers();
    } catch (error) {
      setFeedback({
        variant: "error",
        message: getFriendlyApiErrorMessage(error),
      });
      setStatusTarget(null);
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const activeDepartments = React.useMemo(
    () => departments.filter((dept) => dept.isActive),
    [departments]
  );

  return (
    <div className="space-y-6">
      {feedback ? (
        <FeedbackBanner
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-cyan-700" aria-hidden="true" />
              <span>Officer Registry</span>
            </CardTitle>
            <CardDescription>
              Register field officers, filter by department or availability, and manage account status.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoading}
              onClick={() => void loadOfficers()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant={showRegisterForm ? "secondary" : "primary"}
              size="sm"
              onClick={() => {
                setShowRegisterForm((prev) => !prev);
                setRegFormError(null);
                setRegErrors({});
              }}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              {showRegisterForm ? "Close Form" : "Register Officer"}
            </Button>
          </div>
        </CardHeader>

        {/* Register Officer Collapsible Form */}
        {showRegisterForm ? (
          <CardContent className="border-b border-grey-100 bg-grey-50/60">
            <form
              onSubmit={handleRegisterSubmit}
              noValidate
              aria-label="Register officer form"
              className="space-y-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-bold text-navy-900">
                  Register New Civic Officer
                </h3>
                <Badge variant="navy" className="w-fit">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Server-Enforced Role: OFFICER
                </Badge>
              </div>

              {regFormError ? (
                <FeedbackBanner variant="error" message={regFormError} />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  id="officer-reg-name"
                  label="Full Name"
                  required
                  error={regErrors.fullName}
                >
                  <Input
                    id="officer-reg-name"
                    value={regForm.fullName}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    placeholder="e.g. Rajesh Kumar"
                    hasError={Boolean(regErrors.fullName)}
                    disabled={isRegistering}
                  />
                </FormField>

                <FormField
                  id="officer-reg-email"
                  label="Official Email"
                  required
                  error={regErrors.email}
                >
                  <Input
                    id="officer-reg-email"
                    type="email"
                    value={regForm.email}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="officer@civic.gov.in"
                    hasError={Boolean(regErrors.email)}
                    disabled={isRegistering}
                  />
                </FormField>

                <FormField
                  id="officer-reg-phone"
                  label="Contact Phone"
                  error={regErrors.phone}
                >
                  <Input
                    id="officer-reg-phone"
                    value={regForm.phone}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="+919876543210"
                    hasError={Boolean(regErrors.phone)}
                    disabled={isRegistering}
                  />
                </FormField>

                <FormField
                  id="officer-reg-empcode"
                  label="Employee Code"
                  required
                  error={regErrors.employeeCode}
                >
                  <Input
                    id="officer-reg-empcode"
                    value={regForm.employeeCode}
                    onChange={(e) =>
                      setRegForm((prev) => ({
                        ...prev,
                        employeeCode: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="EMP-ROAD-101"
                    hasError={Boolean(regErrors.employeeCode)}
                    disabled={isRegistering}
                    className="font-mono uppercase"
                  />
                </FormField>

                <FormField
                  id="officer-reg-designation"
                  label="Designation"
                  required
                  error={regErrors.designation}
                >
                  <Input
                    id="officer-reg-designation"
                    value={regForm.designation}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, designation: e.target.value }))
                    }
                    placeholder="Assistant Engineer"
                    hasError={Boolean(regErrors.designation)}
                    disabled={isRegistering}
                  />
                </FormField>

                <FormField
                  id="officer-reg-password"
                  label="Initial Password (optional)"
                  hint="Leave blank to issue a 24-hour invitation setup token instead."
                  error={regErrors.password}
                >
                  <Input
                    id="officer-reg-password"
                    type="password"
                    value={regForm.password}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    placeholder="Optional strong password"
                    hasError={Boolean(regErrors.password)}
                    disabled={isRegistering}
                  />
                </FormField>

                <FormField id="officer-reg-jurisdiction" label="Jurisdiction Level">
                  <Select
                    id="officer-reg-jurisdiction"
                    value={regForm.jurisdictionLevel}
                    onChange={(e) =>
                      setRegForm((prev) => ({
                        ...prev,
                        jurisdictionLevel: e.target.value,
                      }))
                    }
                    disabled={isRegistering}
                    options={[
                      { label: "Ward", value: "WARD" },
                      { label: "Municipality", value: "MUNICIPALITY" },
                      { label: "City", value: "CITY" },
                      { label: "District", value: "DISTRICT" },
                      { label: "State", value: "STATE" },
                    ]}
                  />
                </FormField>

                <FormField id="officer-reg-lang" label="Preferred Language">
                  <Select
                    id="officer-reg-lang"
                    value={regForm.preferredLanguage}
                    onChange={(e) =>
                      setRegForm((prev) => ({
                        ...prev,
                        preferredLanguage: e.target.value,
                      }))
                    }
                    disabled={isRegistering}
                    options={[
                      { label: "English (India)", value: "en-IN" },
                      { label: "Hindi", value: "hi-IN" },
                      { label: "Tamil", value: "ta-IN" },
                      { label: "Kannada", value: "kn-IN" },
                      { label: "Marathi", value: "mr-IN" },
                    ]}
                  />
                </FormField>

                <FormField id="officer-reg-dept" label="Primary Department (optional)">
                  <Select
                    id="officer-reg-dept"
                    value={regForm.departmentId}
                    onChange={(e) =>
                      setRegForm((prev) => ({ ...prev, departmentId: e.target.value }))
                    }
                    placeholder="Assign later"
                    disabled={isRegistering}
                    options={[
                      { label: "None / Assign later", value: "" },
                      ...activeDepartments.map((dept) => ({
                        label: `${dept.name} (${dept.code})`,
                        value: dept.id,
                      })),
                    ]}
                  />
                </FormField>
              </div>

              {states.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField id="officer-reg-state" label="State (optional)">
                    <Select
                      id="officer-reg-state"
                      value={regForm.stateId}
                      onChange={(e) =>
                        setRegForm((prev) => ({
                          ...prev,
                          stateId: e.target.value,
                          districtId: "",
                          cityId: "",
                          municipalityId: "",
                          wardId: "",
                        }))
                      }
                      disabled={isRegistering}
                      options={[
                        { label: "Any State", value: "" },
                        ...states.map((s) => ({ label: s.name, value: s.id })),
                      ]}
                    />
                  </FormField>

                  <FormField id="officer-reg-district" label="District (optional)">
                    <Select
                      id="officer-reg-district"
                      value={regForm.districtId}
                      onChange={(e) =>
                        setRegForm((prev) => ({
                          ...prev,
                          districtId: e.target.value,
                          cityId: "",
                          municipalityId: "",
                          wardId: "",
                        }))
                      }
                      disabled={isRegistering || !regForm.stateId}
                      options={[
                        { label: "Any District", value: "" },
                        ...districts.map((d) => ({ label: d.name, value: d.id })),
                      ]}
                    />
                  </FormField>

                  <FormField
                    id="officer-reg-municipality"
                    label="Municipality (optional)"
                  >
                    <Select
                      id="officer-reg-municipality"
                      value={regForm.municipalityId}
                      onChange={(e) =>
                        setRegForm((prev) => ({
                          ...prev,
                          municipalityId: e.target.value,
                          wardId: "",
                        }))
                      }
                      disabled={isRegistering || !regForm.districtId}
                      options={[
                        { label: "Any Municipality", value: "" },
                        ...municipalities.map((m) => ({
                          label: m.name,
                          value: m.id,
                        })),
                      ]}
                    />
                  </FormField>

                  <FormField id="officer-reg-ward" label="Ward (optional)">
                    <Select
                      id="officer-reg-ward"
                      value={regForm.wardId}
                      onChange={(e) =>
                        setRegForm((prev) => ({ ...prev, wardId: e.target.value }))
                      }
                      disabled={isRegistering || !regForm.municipalityId}
                      options={[
                        { label: "Any Ward", value: "" },
                        ...wards.map((w) => ({ label: w.name, value: w.id })),
                      ]}
                    />
                  </FormField>
                </div>
              ) : null}

              {regForm.departmentId ? (
                <FormField id="officer-reg-notes" label="Assignment Notes (optional)">
                  <Textarea
                    id="officer-reg-notes"
                    rows={2}
                    value={regForm.assignmentNotes}
                    onChange={(e) =>
                      setRegForm((prev) => ({
                        ...prev,
                        assignmentNotes: e.target.value,
                      }))
                    }
                    placeholder="Initial primary department posting notes"
                    disabled={isRegistering}
                  />
                </FormField>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isRegistering}
                  onClick={() => {
                    setShowRegisterForm(false);
                    setRegForm(EMPTY_REGISTER_FORM);
                    setRegErrors({});
                    setRegFormError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={isRegistering}>
                  Register Officer
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}

        {/* Filters & Table */}
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label htmlFor="officer-search" className="sr-only">
                Search officers by name, employee code, or designation
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-500"
                />
                <Input
                  id="officer-search"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, code, or designation..."
                  className="pl-9"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="officer-dept-filter" className="sr-only">
                Filter by department
              </label>
              <Select
                id="officer-dept-filter"
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setPage(1);
                }}
                options={[
                  { label: "All Departments", value: "" },
                  ...departments.map((d) => ({
                    label: `${d.name} (${d.code})`,
                    value: d.id,
                  })),
                ]}
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="officer-status-filter" className="sr-only">
                Filter by account status
              </label>
              <Select
                id="officer-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as "all" | "active" | "inactive");
                  setPage(1);
                }}
                options={[
                  { label: "All Accounts", value: "all" },
                  { label: "Active Only", value: "active" },
                  { label: "Inactive Only", value: "inactive" },
                ]}
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="officer-avail-filter" className="sr-only">
                Filter by field availability
              </label>
              <Select
                id="officer-avail-filter"
                value={availabilityFilter}
                onChange={(e) => {
                  setAvailabilityFilter(
                    e.target.value as "all" | "available" | "unavailable"
                  );
                  setPage(1);
                }}
                options={[
                  { label: "All Availability", value: "all" },
                  { label: "Available for Duty", value: "available" },
                  { label: "Unavailable", value: "unavailable" },
                ]}
              />
            </div>
          </div>

          {isLoading ? (
            <LoadingState
              title="Loading Officers"
              description="Retrieving officer profiles, department memberships, and account statuses..."
            />
          ) : loadError ? (
            <ErrorState
              title="Unable to load officers"
              message={loadError}
              onRetry={() => void loadOfficers()}
            />
          ) : officers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-grey-300 bg-grey-50/60 px-6 py-10 text-center space-y-3">
              <Users className="mx-auto h-9 w-9 text-grey-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-navy-900">
                  No officers matched your filters
                </p>
                <p className="mt-1 text-xs text-grey-500">
                  Reset the search/filter criteria or register a new field officer.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {(searchInput ||
                  departmentFilter ||
                  statusFilter !== "all" ||
                  availabilityFilter !== "all") ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchInput("");
                      setDepartmentFilter("");
                      setStatusFilter("all");
                      setAvailabilityFilter("all");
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
                  onClick={() => setShowRegisterForm(true)}
                >
                  Register Officer
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-grey-200">
                <table className="min-w-full divide-y divide-grey-200 text-left text-sm">
                  <thead className="bg-grey-50 text-xs font-semibold uppercase tracking-wider text-grey-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Officer
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Contact
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Departments
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Availability &amp; Status
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-grey-100 bg-white">
                    {officers.map((officer) => {
                      const profile = officer.officerProfile;
                      const memberships = profile?.departmentMemberships ?? [];
                      return (
                        <tr key={officer.id} className="hover:bg-grey-50/70">
                          <td className="px-4 py-3.5 align-top space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/admin/officers/${officer.id}`}
                                className="font-semibold text-navy-900 hover:text-cyan-700 hover:underline"
                              >
                                {officer.fullName}
                              </Link>
                              {profile ? (
                                <Badge variant="navy" className="font-mono">
                                  {profile.employeeCode}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-xs text-grey-600">
                              {profile?.designation ?? "Officer"} • Level:{" "}
                              {profile?.jurisdictionLevel ?? "WARD"}
                            </p>
                            <p className="text-[11px] text-grey-500">
                              Assigned complaints:{" "}
                              {formatIndianNumber(
                                officer._count?.assignedComplaints ?? 0
                              )}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top text-xs text-grey-600 space-y-1">
                            {officer.email ? (
                              <div className="flex items-center gap-1.5">
                                <Mail className="h-3.5 w-3.5 text-grey-400" aria-hidden="true" />
                                <span>{officer.email}</span>
                              </div>
                            ) : null}
                            {officer.phone ? (
                              <div className="flex items-center gap-1.5">
                                <Phone className="h-3.5 w-3.5 text-grey-400" aria-hidden="true" />
                                <span>{officer.phone}</span>
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            {memberships.length === 0 ? (
                              <span className="text-xs text-grey-400">Unassigned</span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {memberships.map((m) => (
                                  <Link
                                    key={m.id}
                                    href={`/admin/departments/${m.departmentId}`}
                                  >
                                    <Badge variant={m.isPrimary ? "cyan" : "neutral"}>
                                      {m.isPrimary ? (
                                        <Star className="h-3 w-3" aria-hidden="true" />
                                      ) : (
                                        <Building2 className="h-3 w-3" aria-hidden="true" />
                                      )}
                                      {m.department.name}
                                    </Badge>
                                  </Link>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-col items-start gap-1.5">
                              <Badge variant={officer.isActive ? "success" : "danger"}>
                                {officer.isActive ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                    Account Active
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="h-3 w-3" aria-hidden="true" />
                                    Account Inactive
                                  </>
                                )}
                              </Badge>
                              <Badge
                                variant={profile?.isAvailable ? "cyan" : "warning"}
                              >
                                {profile?.isAvailable ? "Available" : "Unavailable"}
                              </Badge>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <Link href={`/admin/officers/${officer.id}`}>
                                <Button variant="outline" size="sm">
                                  Profile
                                </Button>
                              </Link>
                              {officer.isActive ? (
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  onClick={() => {
                                    setStatusReason("");
                                    setStatusTarget({
                                      officer,
                                      nextIsActive: false,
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
                                    setStatusTarget({
                                      officer,
                                      nextIsActive: true,
                                    });
                                  }}
                                  leftIcon={<Power className="h-3.5 w-3.5" />}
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

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {officers.map((officer) => {
                  const profile = officer.officerProfile;
                  const memberships = profile?.departmentMemberships ?? [];
                  return (
                    <div
                      key={officer.id}
                      className="rounded-xl border border-grey-200 bg-white p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <Link
                            href={`/admin/officers/${officer.id}`}
                            className="text-sm font-bold text-navy-900 hover:underline"
                          >
                            {officer.fullName}
                          </Link>
                          <p className="text-xs text-grey-600">
                            {profile?.designation} ({profile?.employeeCode})
                          </p>
                        </div>
                        <Badge variant={officer.isActive ? "success" : "danger"}>
                          {officer.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </div>

                      {officer.email ? (
                        <p className="text-xs text-grey-600">{officer.email}</p>
                      ) : null}

                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant={profile?.isAvailable ? "cyan" : "warning"}>
                          {profile?.isAvailable ? "Available" : "Unavailable"}
                        </Badge>
                        {memberships.map((m) => (
                          <Badge key={m.id} variant={m.isPrimary ? "navy" : "neutral"}>
                            {m.department.name}
                          </Badge>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Link href={`/admin/officers/${officer.id}`}>
                          <Button variant="outline" size="sm">
                            Profile &amp; Edit
                          </Button>
                        </Link>
                        {officer.isActive ? (
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setStatusReason("");
                              setStatusTarget({ officer, nextIsActive: false });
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
                              setStatusTarget({ officer, nextIsActive: true });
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
                itemLabel="officers"
              />
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextIsActive
            ? `Activate Officer "${statusTarget.officer.fullName}"?`
            : `Deactivate Officer "${statusTarget?.officer.fullName}"?`
        }
        description={
          statusTarget?.nextIsActive
            ? "Reactivating this officer restores account sign-in access. Active department assignments must be added separately if previously closed."
            : "Deactivating an officer immediately secures the account while preserving historical records."
        }
        variant={statusTarget?.nextIsActive ? "primary" : "danger"}
        confirmLabel={
          statusTarget?.nextIsActive ? "Activate Officer" : "Deactivate Officer"
        }
        warnings={
          statusTarget && !statusTarget.nextIsActive
            ? [
                "Revokes all active user sessions immediately.",
                "Marks officer availability as unavailable.",
                "Closes active department memberships while preserving full assignment history.",
              ]
            : undefined
        }
        reasonLabel="Administrative Reason (optional)"
        reasonPlaceholder="Enter audit reason for officer status change"
        reasonValue={statusReason}
        onReasonChange={setStatusReason}
        isSubmitting={isUpdatingStatus}
        onConfirm={() => void handleConfirmStatusChange()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
