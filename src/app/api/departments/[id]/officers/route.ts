import { NextResponse } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/features/authentication";
import {
  apiJsonSuccess,
  AuthorizationError,
  getPrismaClient,
  handleApiError,
  parseValidatedJsonBody,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
  requireApiPermission,
} from "@/lib/auth";
import { DepartmentService } from "@/services";
import type { UserRole } from "@/types";

const assignOfficerBodySchema = z
  .object({
    officerProfileId: z.string().min(1),
    isPrimary: z.boolean().optional().default(false),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["OFFICER", "ADMIN", "SUPER_ADMIN"]);
    const { id } = await context.params;
    const isAdmin = hasPermission(
      session.user.role as UserRole,
      "admin:manage_officers"
    );

    if (!isAdmin) {
      const prisma = getPrismaClient();
      const activeMembership = await prisma.departmentOfficer.findFirst({
        where: {
          departmentId: id,
          isActive: true,
          officerProfile: { userId: session.user.id },
        },
        select: { id: true },
      });
      if (!activeMembership) {
        throw new AuthorizationError(
          "Officers may only view rosters of their active assigned departments."
        );
      }
    }

    const departmentService = new DepartmentService();
    const officers = await departmentService.listDepartmentOfficers(id, {
      includeSensitiveContact: isAdmin,
    });

    return apiJsonSuccess({ officers }, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_officers");
    const { id } = await context.params;
    const body = await parseValidatedJsonBody(request, assignOfficerBodySchema);

    const departmentService = new DepartmentService();
    const assignment = await departmentService.assignOfficer({
      departmentId: id,
      officerProfileId: body.officerProfileId,
      assignedById: session.user.id,
      isPrimary: body.isPrimary,
      notes: body.notes,
    });

    return apiJsonSuccess({ assignment }, meta.requestId, { status: 201 });
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
