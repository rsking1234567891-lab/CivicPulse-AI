import { buildQueryString, requestJson } from "./api";
import type {
  AdminAccountDto,
  CreateAdminRequest,
  CreateAdminResponseData,
  SetAdminStatusRequest,
  SetAdminStatusResponseData,
  UpdateAdminRequest,
} from "./admin-management-types";

export async function listAdminsApi(
  params: {
    search?: string;
    isActive?: boolean;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const qs = buildQueryString(params);
  return requestJson<{ admins: AdminAccountDto[] }>(
    `/api/super-admin/admins${qs}`
  );
}

export async function getAdminApi(id: string) {
  return requestJson<{ admin: AdminAccountDto }>(
    `/api/super-admin/admins/${encodeURIComponent(id)}`
  );
}

export async function createAdminApi(body: CreateAdminRequest) {
  return requestJson<CreateAdminResponseData>("/api/super-admin/admins", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateAdminApi(id: string, body: UpdateAdminRequest) {
  return requestJson<{ admin: AdminAccountDto }>(
    `/api/super-admin/admins/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    }
  );
}

export async function setAdminStatusApi(
  id: string,
  body: SetAdminStatusRequest
) {
  return requestJson<SetAdminStatusResponseData>(
    `/api/super-admin/admins/${encodeURIComponent(id)}/status`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    }
  );
}
