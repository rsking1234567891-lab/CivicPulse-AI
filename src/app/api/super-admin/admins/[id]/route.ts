import { NextResponse } from "next/server";
import {
  enforceAdminManagementRateLimit,
  handleSuperAdminApiError,
  parseSuperAdminJsonBody,
  superAdminApiSuccess,
  toPublicAdminDto,
  updateAdminBodySchema,
  validateAdminIdParam,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { AdminManagementService } from "@/services";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiPermission("admin:manage_admins");
    const rateLimit = await enforceAdminManagementRateLimit(
      "read",
      session.user.id,
      meta.ipAddress
    );

    const { id } = await context.params;
    const adminUserId = validateAdminIdParam(id);

    const adminService = new AdminManagementService();
    const admin = await adminService.getAdminById(adminUserId, {
      id: session.user.id,
      role: session.user.role,
    });

    return superAdminApiSuccess(
      {
        admin: toPublicAdminDto(admin),
      },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleSuperAdminApiError(error, meta.requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_admins");
    const rateLimit = await enforceAdminManagementRateLimit(
      "update",
      session.user.id,
      meta.ipAddress
    );

    const { id } = await context.params;
    const adminUserId = validateAdminIdParam(id);
    const body = await parseSuperAdminJsonBody(request, updateAdminBodySchema);

    const adminService = new AdminManagementService();
    const updated = await adminService.updateAdmin(
      {
        adminUserId,
        ...body,
      },
      {
        id: session.user.id,
        role: session.user.role,
      },
      meta
    );

    return superAdminApiSuccess(
      {
        admin: toPublicAdminDto(updated),
      },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleSuperAdminApiError(error, meta.requestId);
  }
}
