import type { UserRole } from "@/types";

export type Permission =
  | "complaint:create"
  | "complaint:read:own"
  | "complaint:read:jurisdiction"
  | "complaint:assign"
  | "complaint:resolve"
  | "analytics:read"
  | "admin:manage_jurisdiction"
  | "admin:manage_departments"
  | "admin:manage_officers"
  | "admin:read_audit_logs"
  | "admin:manage_admins"
  | "system:configure";

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  CITIZEN: ["complaint:create", "complaint:read:own"],
  OFFICER: [
    "complaint:read:jurisdiction",
    "complaint:resolve",
    "analytics:read",
  ],
  ADMIN: [
    "complaint:read:jurisdiction",
    "complaint:assign",
    "complaint:resolve",
    "analytics:read",
    "admin:manage_jurisdiction",
    "admin:manage_departments",
    "admin:manage_officers",
    "admin:read_audit_logs",
  ],
  SUPER_ADMIN: [
    "complaint:create",
    "complaint:read:own",
    "complaint:read:jurisdiction",
    "complaint:assign",
    "complaint:resolve",
    "analytics:read",
    "admin:manage_jurisdiction",
    "admin:manage_departments",
    "admin:manage_officers",
    "admin:read_audit_logs",
    "admin:manage_admins",
    "system:configure",
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
