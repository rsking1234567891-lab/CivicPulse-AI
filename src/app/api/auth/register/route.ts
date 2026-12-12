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
    const result = await authService.registerCitizen(body, meta);

    return NextResponse.json(
      {
        success: true,
        data: {
          user: result.user,
          emailDelivered: result.emailDelivered,
          ...(process.env.NODE_ENV !== "production" && result.devEmailOutboxId
            ? { devEmailOutboxId: result.devEmailOutboxId }
            : {}),
          message: result.emailDelivered
            ? "Registration successful. Please check your email to verify your account."
            : "Registration successful. Verification email was generated (SMTP not configured; use the development email preview if testing locally).",
        },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        status: 201,
        headers: { "X-Request-Id": meta.requestId },
      }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
