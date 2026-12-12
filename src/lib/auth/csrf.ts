import type { NextRequest } from "next/server";
import { AuthorizationError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import { createRequestId } from "@/utils";

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId: string;
}

export function extractRequestMeta(request: Request | NextRequest): RequestMeta {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwarded?.split(",")[0]?.trim() || realIp?.trim() || undefined;
  const userAgent = request.headers.get("user-agent")?.slice(0, 500) || undefined;
  const requestId = request.headers.get("x-request-id")?.trim() || createRequestId();

  return {
    ipAddress,
    userAgent,
    requestId,
  };
}

/**
 * Enforces same-origin validation on state-changing cookie-authenticated requests
 * as defense-in-depth alongside SameSite=Lax cookies.
 */
export function assertSameOrigin(request: Request | NextRequest): void {
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    return;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    throw new AuthorizationError("Invalid request origin.");
  }

  const allowedOrigins = new Set<string>();
  const host = request.headers.get("host");
  if (host) {
    const protocol = request.headers.get("x-forwarded-proto") || originUrl.protocol.replace(":", "");
    allowedOrigins.add(`${protocol}://${host}`);
    allowedOrigins.add(`http://${host}`);
    allowedOrigins.add(`https://${host}`);
  }

  const env = getServerEnv();
  for (const candidate of [env.NEXT_PUBLIC_APP_URL, env.AUTH_URL]) {
    if (candidate) {
      try {
        allowedOrigins.add(new URL(candidate).origin);
      } catch {
        // ignore invalid optional URL
      }
    }
  }

  if (!allowedOrigins.has(originUrl.origin)) {
    throw new AuthorizationError("Cross-origin request rejected.");
  }
}
