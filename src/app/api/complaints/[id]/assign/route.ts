import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { ComplaintService } from "@/services";

const assignBodySchema = z.object({
  officerId: z.string().min(1),
  departmentId: z.string().min(1),
  notes: z.string().trim().max(1000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("complaint:assign");
    const { id } = await context.params;
    const body = assignBodySchema.parse(await request.json());

    const complaintService = new ComplaintService();
    const result = await complaintService.assignOfficer({
      complaintId: id,
      officerId: body.officerId,
      departmentId: body.departmentId,
      assignedById: session.user.id,
      notes: body.notes,
    });

    return NextResponse.json(
      {
        success: true,
        data: result,
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
