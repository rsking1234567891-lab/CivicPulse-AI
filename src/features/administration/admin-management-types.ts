import type { UserRole } from "@/types";
import type { PaginationMeta } from "./module6-types";

export interface AdminAccountDto {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: UserRole;
  preferredLanguage: string;
  isActive: boolean;
  isEmailVerified: boolean;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  passwordUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccountCounts {
  total: number;
  active: number;
  inactive: number;
}

export interface CreateAdminRequest {
  fullName: string;
  email: string;
  phone?: string;
  password?: string;
  preferredLanguage?: string;
}

export interface CreateAdminResponseData {
  admin: AdminAccountDto;
  invitationSent: boolean;
  emailDelivered: boolean;
  deliveryProvider: "smtp" | "dev-outbox" | "none";
  setupInvitationExpiresAt: string | null;
}

export interface UpdateAdminRequest {
  fullName?: string;
  phone?: string | null;
  preferredLanguage?: string;
}

export interface SetAdminStatusRequest {
  isActive: boolean;
  reason?: string;
}

export interface SetAdminStatusResponseData {
  admin: AdminAccountDto;
  revokedSessionsCount: number;
}

export interface ListAdminsResult {
  admins: AdminAccountDto[];
  pagination?: PaginationMeta;
}
