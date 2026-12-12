import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { AuthService } from "@/services";

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const body = await request.json();
    const existingCookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;

    const authService = new AuthService();
    const result = await authService.login(body, meta, existingCookie);

    const response = NextResponse.json(
      {
        success: true,
        data: {
          user: result.user,
          redirectTo: result.redirectTo,
        },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: { "X-Request-Id": meta.requestId },
      }
    );

    const cookieOptions = getSessionCookieOptions(result.expiresAt);
    response.cookies.set(cookieOptions.name, result.signedCookieValue, {
      httpOnly: cookieOptions.httpOnly,
      sameSite: cookieOptions.sameSite,
      secure: cookieOptions.secure,
      path: cookieOptions.path,
      expires: cookieOptions.expires,
    });

    return response;
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
