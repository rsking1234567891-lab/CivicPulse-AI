import type { ApiErrorDetail, ApiResponse } from "@/types";
import type {
  AuditLogEntry,
  DepartmentDetail,
  DepartmentOfficerAssignment,
  DepartmentStats,
  DepartmentStatusWarnings,
  DepartmentSummary,
  LocationStateOption,
  OfficerDetail,
  OfficerListItem,
  PaginationMeta,
  RegisterOfficerResult,
} from "./module6-types";

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];
  public readonly requestId?: string;

  constructor(params: {
    message: string;
    statusCode: number;
    code: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.details = params.details;
    this.requestId = params.requestId;
  }
}

export function getFriendlyApiErrorMessage(
  error: unknown,
  fallback = "Unable to complete the request. Please try again."
): string {
  if (error instanceof ApiClientError) {
    if (error.statusCode === 401) {
      return "Your session has expired or is unauthenticated. Please sign in again.";
    }
    if (error.statusCode === 403) {
      return error.message || "You do not have permission to perform this action.";
    }
    if (error.details && error.details.length > 0) {
      const fieldMessages = error.details
        .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
        .join(" ");
      return fieldMessages || error.message;
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function mapDetailsToFieldErrors(
  error: unknown
): Record<string, string> {
  if (!(error instanceof ApiClientError) || !error.details) {
    return {};
  }
  const map: Record<string, string> = {};
  for (const item of error.details) {
    if (item.field && !map[item.field]) {
      map[item.field] = item.message;
    }
  }
  return map;
}

export async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<{ data: T; pagination?: PaginationMeta }> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError({
      message: "Network error while contacting CivicPulse AI services.",
      statusCode: 0,
      code: "NETWORK_ERROR",
    });
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError({
      message:
        response.status >= 500
          ? "A server error occurred while processing your request."
          : "Unexpected response received from the server.",
      statusCode: response.status,
      code: "INVALID_RESPONSE",
    });
  }

  if (!response.ok || !payload || !payload.success) {
    const errPayload = payload && !payload.success ? payload.error : undefined;
    throw new ApiClientError({
      message:
        errPayload?.message ??
        (response.status === 403
          ? "You do not have permission to perform this action."
          : response.status === 404
            ? "The requested resource could not be found."
            : response.status >= 500
              ? "An unexpected server error occurred. Please try again later."
              : "Request failed."),
      statusCode: errPayload?.statusCode ?? response.status,
      code: errPayload?.code ?? "REQUEST_FAILED",
      details: errPayload?.details,
      requestId: errPayload?.requestId,
    });
  }

  return {
    data: payload.data,
    pagination: payload.meta?.pagination,
  };
}

export function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      sp.set(key, String(value));
    }
  }
  const serialized = sp.toString();
  return serialized ? `?${serialized}` : "";
}

export async function listDepartmentsApi(params: {
  search?: string;
  isActive?: boolean;
  includeInactive?: boolean;
  sortBy?: "name" | "code" | "createdAt";
  sortOrder?: "asc" | "desc";
  page?: number;
  pageSize?: number;
} = {}) {
  const qs = buildQueryString(params);
  return requestJson<{ items: DepartmentSummary[] }>(`/api/departments${qs}`);
}

export async function createDepartmentApi(body: {
  code: string;
  name: string;
  description?: string;
  contactEmail?: string;
  contactPhone?: string;
  officeAddress?: string;
}) {
  return requestJson<{ department: DepartmentSummary }>("/api/departments", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getDepartmentApi(id: string) {
  return requestJson<{ department: DepartmentDetail }>(`/api/departments/${id}`);
}

export async function updateDepartmentApi(
  id: string,
  body: {
    name?: string;
    description?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    officeAddress?: string | null;
    isActive?: boolean;
    reason?: string;
  }
) {
  return requestJson<{
    department: DepartmentSummary;
    warnings?: DepartmentStatusWarnings;
  }>(`/api/departments/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function deactivateDepartmentApi(id: string, reason?: string) {
  return requestJson<{
    deactivated: boolean;
    department: DepartmentSummary;
    warnings: DepartmentStatusWarnings;
  }>(`/api/departments/${id}`, {
    method: "DELETE",
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export async function getDepartmentStatsApi(id: string) {
  return requestJson<DepartmentStats>(`/api/departments/${id}/stats`);
}

export async function listDepartmentOfficersApi(departmentId: string) {
  return requestJson<{ officers: DepartmentOfficerAssignment[] }>(
    `/api/departments/${departmentId}/officers`
  );
}

export async function assignOfficerToDepartmentApi(
  departmentId: string,
  body: {
    officerProfileId: string;
    isPrimary?: boolean;
    notes?: string;
  }
) {
  return requestJson<{ assignment: DepartmentOfficerAssignment }>(
    `/api/departments/${departmentId}/officers`,
    {
      method: "POST",
      body: JSON.stringify(body),
    }
  );
}

export async function unassignOfficerFromDepartmentApi(
  departmentId: string,
  officerId: string,
  notes?: string
) {
  return requestJson<{ unassigned: boolean; assignment: DepartmentOfficerAssignment }>(
    `/api/departments/${departmentId}/officers/${officerId}`,
    {
      method: "DELETE",
      body: JSON.stringify(notes ? { notes } : {}),
    }
  );
}

export async function setPrimaryDepartmentApi(
  departmentId: string,
  officerId: string
) {
  return requestJson<{ assignment: DepartmentOfficerAssignment }>(
    `/api/departments/${departmentId}/officers/${officerId}/primary`,
    {
      method: "PATCH",
      body: JSON.stringify({}),
    }
  );
}

export async function listOfficersApi(params: {
  search?: string;
  departmentId?: string;
  isActive?: boolean;
  isAvailable?: boolean;
  page?: number;
  pageSize?: number;
} = {}) {
  const qs = buildQueryString({ mode: "management", ...params });
  return requestJson<{ items: OfficerListItem[]; officers: OfficerListItem[] }>(
    `/api/admin/officers${qs}`
  );
}

export async function registerOfficerApi(body: {
  fullName: string;
  email: string;
  phone?: string;
  password?: string;
  employeeCode: string;
  designation: string;
  jurisdictionLevel?: string;
  preferredLanguage?: string;
  stateId?: string;
  districtId?: string;
  cityId?: string;
  municipalityId?: string;
  wardId?: string;
  departmentId?: string;
  assignmentNotes?: string;
}) {
  return requestJson<{ officer: RegisterOfficerResult }>("/api/admin/officers", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getOfficerApi(id: string, includeHistory = true) {
  const qs = buildQueryString({ includeHistory });
  return requestJson<{ officer: OfficerDetail }>(`/api/admin/officers/${id}${qs}`);
}

export async function updateOfficerApi(
  id: string,
  body: {
    fullName?: string;
    phone?: string | null;
    preferredLanguage?: string;
    employeeCode?: string;
    designation?: string;
    jurisdictionLevel?: string;
    stateId?: string | null;
    districtId?: string | null;
    cityId?: string | null;
    municipalityId?: string | null;
    wardId?: string | null;
    isAvailable?: boolean;
  }
) {
  return requestJson<{ officer: unknown }>(`/api/admin/officers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function setOfficerStatusApi(
  id: string,
  body: { isActive: boolean; reason?: string }
) {
  return requestJson<{
    user: { id: string; email: string; fullName: string; role: string; isActive: boolean };
    revokedSessionsCount: number;
    closedMembershipsCount: number;
  }>(`/api/admin/officers/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function getOfficerOwnProfileApi() {
  return requestJson<{ profile: OfficerDetail }>("/api/officer/profile");
}

export async function updateOfficerOwnProfileApi(body: {
  fullName?: string;
  phone?: string | null;
  preferredLanguage?: string;
  isAvailable?: boolean;
}) {
  return requestJson<{ profile: unknown }>("/api/officer/profile", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function listAuditLogsApi(params: {
  action?: string;
  actorId?: string;
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  const qs = buildQueryString(params);
  return requestJson<{ items: AuditLogEntry[] }>(`/api/admin/audit-logs${qs}`);
}

export async function getLocationOptionsApi() {
  return requestJson<{ states: LocationStateOption[] }>("/api/locations/options");
}
