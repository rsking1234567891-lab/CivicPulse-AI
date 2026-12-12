import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta } from "@/lib/auth";
import { AuthService } from "@/services";

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const body = (await request.json()) as { email?: string };
    const authService = new AuthService();
    const result = await authService.resendVerificationEmail(body.email ?? "", meta);

    return NextResponse.json(
      {
        success: true,
        data: {
          accepted: result.accepted,
          emailDelivered: result.emailDelivered,
          ...(process.env.NODE_ENV !== "production" && result.devEmailOutboxId
            ? { devEmailOutboxId: result.devEmailOutboxId }
            : {}),
          message: result.emailDelivered
            ? "Verification email sent. Please check your inbox."
            : "If your account is unverified, a verification link was generated.",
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
