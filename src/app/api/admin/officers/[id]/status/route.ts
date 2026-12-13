import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  handleApiError,
  parseValidatedJsonBody,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { OfficerManagementService } from "@/services";

const updateOfficerStatusBodySchema = z
  .object({
    isActive: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_officers");
    const { id } = await context.params;
    const body = await parseValidatedJsonBody(
      request,
      updateOfficerStatusBodySchema
    );

    const officerService = new OfficerManagementService();
    const result = await officerService.setOfficerActiveStatus(
      {
        officerUserId: id,
        isActive: body.isActive,
        reason: body.reason,
      },
      { id: session.user.id, role: session.user.role }
    );

    return apiJsonSuccess(result, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
