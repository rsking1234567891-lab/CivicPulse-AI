import { NextResponse } from "next/server";
import {
  enforceAdminManagementRateLimit,
  handleSuperAdminApiError,
  parseSuperAdminJsonBody,
  setAdminActiveStatusBodySchema,
  superAdminApiSuccess,
  toPublicAdminDto,
  validateAdminIdParam,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { AdminManagementService } from "@/services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_admins");
    const rateLimit = await enforceAdminManagementRateLimit(
      "status",
      session.user.id,
      meta.ipAddress
    );

    const { id } = await context.params;
    const adminUserId = validateAdminIdParam(id);
    const body = await parseSuperAdminJsonBody(
      request,
      setAdminActiveStatusBodySchema
    );

    const adminService = new AdminManagementService();
    const outcome = await adminService.setAdminActiveStatus(
      {
        adminUserId,
        isActive: body.isActive,
        reason: body.reason,
      },
      {
        id: session.user.id,
        role: session.user.role,
      },
      meta
    );

    return superAdminApiSuccess(
      {
        admin: toPublicAdminDto(outcome.admin),
        revokedSessionsCount: outcome.revokedSessionsCount,
      },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleSuperAdminApiError(error, meta.requestId);
  }
}
