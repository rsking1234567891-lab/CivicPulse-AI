import { NextResponse, type NextRequest } from "next/server";
import type { UserRole } from "@/generated/prisma/client";
import { SESSION_COOKIE_NAME, validateSessionToken } from "@/lib/auth";

const DASHBOARD_ROLE_MAP: ReadonlyArray<{
  prefix: string;
  allowedRoles: readonly UserRole[];
}> = [
  { prefix: "/dashboard/citizen", allowedRoles: ["CITIZEN", "SUPER_ADMIN"] },
  {
    prefix: "/dashboard/officer",
    allowedRoles: ["OFFICER", "ADMIN", "SUPER_ADMIN"],
  },
  { prefix: "/dashboard/admin", allowedRoles: ["ADMIN", "SUPER_ADMIN"] },
  { prefix: "/dashboard/super-admin", allowedRoles: ["SUPER_ADMIN"] },
];

export async function proxy(request: NextRequest) {
  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await validateSessionToken(cookieValue);

  if (!session) {
    const unauthorizedUrl = new URL("/unauthorized", request.url);
    unauthorizedUrl.searchParams.set("from", request.nextUrl.pathname);
    return NextResponse.redirect(unauthorizedUrl);
  }

  const matchedRoute = DASHBOARD_ROLE_MAP.find((entry) =>
    request.nextUrl.pathname.startsWith(entry.prefix)
  );

  if (matchedRoute && !matchedRoute.allowedRoles.includes(session.user.role)) {
    return NextResponse.redirect(new URL("/access-denied", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/complaints", "/complaints/:path*"],
};
