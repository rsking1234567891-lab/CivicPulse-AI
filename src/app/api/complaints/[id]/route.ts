import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const { id } = await context.params;
    const complaintService = new ComplaintService();
    const complaint = await complaintService.getForViewer(id, {
      id: session.user.id,
      role: session.user.role,
    });

    return NextResponse.json(
      {
        success: true,
        data: complaint,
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
