import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta } from "@/lib/auth";
import { AuthService } from "@/services";

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const body = await request.json();
    const authService = new AuthService();
    const result = await authService.resetPassword(body, meta);

    return NextResponse.json(
      {
        success: true,
        data: {
          reset: result.reset,
          message: "Your password has been reset. Please sign in with your new password.",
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
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
