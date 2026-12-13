import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  handleApiError,
  parseValidatedJsonBody,
  resolveOfficerProfileId,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { DepartmentService } from "@/services";

const unassignOfficerBodySchema = z
  .object({
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; officerId: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_officers");
    const { id, officerId } = await context.params;
    const body = await parseValidatedJsonBody(
      request,
      unassignOfficerBodySchema,
      { allowEmpty: true }
    );

    const officerProfileId = await resolveOfficerProfileId(officerId);
    const departmentService = new DepartmentService();
    const assignment = await departmentService.unassignOfficer({
      departmentId: id,
      officerProfileId,
      unassignedById: session.user.id,
      notes: body.notes,
    });

    return apiJsonSuccess(
      { unassigned: true, assignment },
      meta.requestId
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
