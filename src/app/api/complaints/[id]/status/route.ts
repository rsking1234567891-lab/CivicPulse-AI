import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError, handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";

const updateStatusBodySchema = z.object({
  newStatus: z.enum([
    "UNDER_REVIEW",
    "UNDER_VERIFICATION",
    "VERIFIED",
    "ASSIGNED",
    "IN_PROGRESS",
    "RESOLVED",
    "REOPENED",
    "REJECTED",
  ]),
  reason: z.string().trim().min(3, "Provide a brief reason for status change").max(1000),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();
    const { id } = await context.params;
    const body = updateStatusBodySchema.parse(await request.json());

    const complaintService = new ComplaintService();
    const complaint = await complaintService.getForViewer(id, {
      id: session.user.id,
      role: session.user.role,
    });

    if (session.user.role === "CITIZEN") {
      if (complaint.citizenId !== session.user.id || body.newStatus !== "REOPENED") {
        throw new AuthorizationError(
          "Citizens may only reopen their own resolved complaints."
        );
      }
    } else if (session.user.role === "OFFICER") {
      const officerAllowed = ["UNDER_REVIEW", "IN_PROGRESS", "RESOLVED"];
      if (!officerAllowed.includes(body.newStatus)) {
        throw new AuthorizationError(
          "Officers may only update complaints to UNDER_REVIEW, IN_PROGRESS, or RESOLVED."
        );
      }
    }

    const updated = await complaintService.transitionStatus({
      complaintId: id,
      newStatus: body.newStatus,
      changedById: session.user.id,
      reason: body.reason,
    });

    return NextResponse.json(
      {
        success: true,
        data: updated,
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
