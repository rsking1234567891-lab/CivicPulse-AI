import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { AuthService } from "@/services";

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const authService = new AuthService();
    await authService.logout(cookieValue, meta);

    const response = NextResponse.json(
      {
        success: true,
        data: { loggedOut: true },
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

    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
