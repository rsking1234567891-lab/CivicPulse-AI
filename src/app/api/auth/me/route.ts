import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    return NextResponse.json(
      {
        success: true,
        data: {
          user: session.user,
          expiresAt: session.expiresAt.toISOString(),
        },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          "X-Request-Id": meta.requestId,
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
