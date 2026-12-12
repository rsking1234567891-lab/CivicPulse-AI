import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["OFFICER", "ADMIN", "SUPER_ADMIN"]);
    const complaintService = new ComplaintService();
    const assignments = await complaintService.list({
      assignedOfficerId:
        session.user.role === "OFFICER" ? session.user.id : undefined,
      page: 1,
      pageSize: 20,
    });

    return NextResponse.json(
      {
        success: true,
        data: assignments,
        meta: { requestId: meta.requestId, timestamp: new Date().toISOString() },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
