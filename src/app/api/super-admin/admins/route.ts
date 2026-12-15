import { NextResponse } from "next/server";
import {
  createAdminBodySchema,
  enforceAdminManagementRateLimit,
  handleSuperAdminApiError,
  parseListAdminsQuery,
  parseSuperAdminJsonBody,
  superAdminApiSuccess,
  toPublicAdminDto,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { AdminManagementService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiPermission("admin:manage_admins");
    const rateLimit = await enforceAdminManagementRateLimit(
      "read",
      session.user.id,
      meta.ipAddress
    );
    const query = parseListAdminsQuery(request.url);

    const adminService = new AdminManagementService();
    const result = await adminService.listAdmins(query, {
      id: session.user.id,
      role: session.user.role,
    });

    return superAdminApiSuccess(
      {
        admins: result.items.map(toPublicAdminDto),
      },
      meta.requestId,
      {
        paginated: result,
        rateLimit,
      }
    );
  } catch (error) {
    return handleSuperAdminApiError(error, meta.requestId);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_admins");
    const rateLimit = await enforceAdminManagementRateLimit(
      "create",
      session.user.id,
      meta.ipAddress
    );

    const body = await parseSuperAdminJsonBody(request, createAdminBodySchema);
    const adminService = new AdminManagementService();
    const outcome = await adminService.createAdmin(
      body,
      {
        id: session.user.id,
        role: session.user.role,
      },
      meta
    );

    return superAdminApiSuccess(
      {
        admin: toPublicAdminDto(outcome.admin),
        invitationSent: outcome.invitationSent,
        emailDelivered: outcome.emailDelivered,
        deliveryProvider: outcome.deliveryProvider,
        setupInvitationExpiresAt: outcome.setupInvitationExpiresAt,
      },
      meta.requestId,
      {
        status: 201,
        rateLimit,
      }
    );
  } catch (error) {
    return handleSuperAdminApiError(error, meta.requestId);
  }
}
