import { cookies } from "next/headers";
import type { PrismaClient, UserRole } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/env";
import { getPrismaClient } from "@/lib/prisma";
import { hashToken, verifySessionCookie } from "./tokens";

export const SESSION_COOKIE_NAME = "cp_session";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isEmailVerified: boolean;
  preferredLanguage: string;
}

export interface ActiveAuthSession {
  sessionId: string;
  expiresAt: Date;
  user: AuthenticatedUser;
}

export function getSessionCookieOptions(expiresAt: Date) {
  const env = getServerEnv();
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function setSessionCookie(
  signedCookieValue: string,
  expiresAt: Date
): Promise<void> {
  const cookieStore = await cookies();
  const options = getSessionCookieOptions(expiresAt);
  cookieStore.set(options.name, signedCookieValue, {
    httpOnly: options.httpOnly,
    sameSite: options.sameSite,
    secure: options.secure,
    path: options.path,
    expires: options.expires,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getRawSessionCookie(): Promise<string | undefined> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

/**
 * Resolves and validates the active session against PostgreSQL on every call.
 * Never trusts client-supplied roles or expired/revoked sessions.
 */
export async function validateSessionToken(
  signedCookieValue: string | undefined,
  db?: PrismaClient
): Promise<ActiveAuthSession | null> {
  const rawToken = verifySessionCookie(signedCookieValue);
  if (!rawToken) {
    return null;
  }

  const client = db ?? getPrismaClient();
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const session = await client.userSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          isActive: true,
          isEmailVerified: true,
          preferredLanguage: true,
        },
      },
    },
  });

  if (!session) {
    return null;
  }
  if (session.revokedAt !== null || session.expiresAt <= now) {
    return null;
  }
  if (!session.user || !session.user.isActive) {
    return null;
  }

  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
    user: {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      role: session.user.role,
      isEmailVerified: session.user.isEmailVerified,
      preferredLanguage: session.user.preferredLanguage,
    },
  };
}

export async function getCurrentSession(
  db: PrismaClient = getPrismaClient()
): Promise<ActiveAuthSession | null> {
  const cookieValue = await getRawSessionCookie();
  return validateSessionToken(cookieValue, db);
}
