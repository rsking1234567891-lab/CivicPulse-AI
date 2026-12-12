import { redirect } from "next/navigation";
import { hasPermission, type Permission } from "@/features/authentication";
import type { PrismaClient, UserRole } from "@/generated/prisma/client";
import { AuthenticationError, AuthorizationError } from "@/lib/errors";
import type { UserRole as DomainUserRole } from "@/types";
import { getCurrentSession, type ActiveAuthSession } from "./session";

export function getDashboardPathForRole(role: UserRole): string {
  switch (role) {
    case "CITIZEN":
      return "/dashboard/citizen";
    case "OFFICER":
      return "/dashboard/officer";
    case "ADMIN":
      return "/dashboard/admin";
    case "SUPER_ADMIN":
      return "/dashboard/super-admin";
  }
}

/**
 * Enforces server-side authentication and optional role checks for API route handlers.
 */
export async function requireApiAuth(
  allowedRoles?: readonly UserRole[],
  db?: PrismaClient
): Promise<ActiveAuthSession> {
  const session = await getCurrentSession(db);
  if (!session) {
    throw new AuthenticationError("Authentication required. Please sign in.");
  }

  if (allowedRoles && !allowedRoles.includes(session.user.role)) {
    throw new AuthorizationError(
      "You do not have permission to access this resource."
    );
  }

  return session;
}

/**
 * Enforces server-side RBAC permission checks for API route handlers.
 */
export async function requireApiPermission(
  permission: Permission,
  db?: PrismaClient
): Promise<ActiveAuthSession> {
  const session = await requireApiAuth(undefined, db);
  if (!hasPermission(session.user.role as DomainUserRole, permission)) {
    throw new AuthorizationError(
      `Missing required permission: ${permission}.`
    );
  }
  return session;
}

/**
 * Enforces server-side authentication and role checks in Next.js App Router pages.
 */
export async function requirePageAuth(
  allowedRoles?: readonly UserRole[],
  db?: PrismaClient
): Promise<ActiveAuthSession> {
  const session = await getCurrentSession(db);
  if (!session) {
    redirect("/unauthorized");
  }

  if (allowedRoles && !allowedRoles.includes(session.user.role)) {
    redirect("/access-denied");
  }

  return session;
}
