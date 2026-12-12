import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta } from "@/lib/auth";
import { AuthService } from "@/services";

const verifySchema = z.object({
  token: z.string().trim().min(16, "Verification token is required"),
});

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const body = verifySchema.parse(await request.json());
    const authService = new AuthService();
    const result = await authService.verifyEmail(body.token, meta);

    return NextResponse.json(
      {
        success: true,
        data: result,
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
