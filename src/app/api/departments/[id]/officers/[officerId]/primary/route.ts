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

const emptyPrimaryBodySchema = z.object({}).strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; officerId: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_officers");
    const { id, officerId } = await context.params;

    await parseValidatedJsonBody(request, emptyPrimaryBodySchema, {
      allowEmpty: true,
    });

    const officerProfileId = await resolveOfficerProfileId(officerId);
    const departmentService = new DepartmentService();
    const assignment = await departmentService.setPrimaryDepartment({
      departmentId: id,
      officerProfileId,
      actorId: session.user.id,
    });

    return apiJsonSuccess({ assignment }, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
