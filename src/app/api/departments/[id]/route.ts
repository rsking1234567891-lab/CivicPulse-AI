import { NextResponse } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/features/authentication";
import {
  apiJsonSuccess,
  AuthorizationError,
  handleApiError,
  parseValidatedJsonBody,
  ValidationError,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
  requireApiPermission,
} from "@/lib/auth";
import { DepartmentService } from "@/services";
import type { UserRole } from "@/types";

const updateDepartmentBodySchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    contactEmail: z
      .string()
      .trim()
      .email("Enter a valid contact email")
      .max(254)
      .nullable()
      .optional(),
    contactPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\-\s]{6,20}$/, "Enter a valid contact phone or helpline number")
      .nullable()
      .optional(),
    officeAddress: z.string().trim().max(300).nullable().optional(),
    isActive: z.boolean().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const deactivateDepartmentBodySchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const { id } = await context.params;
    const isAdmin = hasPermission(
      session.user.role as UserRole,
      "admin:manage_departments"
    );

    const departmentService = new DepartmentService();
    const department = await departmentService.getDepartmentById(id, {
      includeSensitiveOfficerContact: isAdmin,
    });

    if (!isAdmin && !department.isActive) {
      throw new AuthorizationError(
        "Only administrators may view inactive departments."
      );
    }

    return apiJsonSuccess({ department }, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_departments");
    const { id } = await context.params;

    const rawBody = await parseValidatedJsonBody(
      request,
      z.record(z.string(), z.unknown())
    );
    if ("code" in rawBody) {
      throw new ValidationError(
        "Department code is immutable and cannot be modified."
      );
    }

    const body = updateDepartmentBodySchema.parse(rawBody);
    const { isActive, reason, ...metadata } = body;
    const hasMetadataUpdates = Object.values(metadata).some(
      (value) => value !== undefined
    );

    if (!hasMetadataUpdates && isActive === undefined) {
      throw new ValidationError("Provide at least one department field to update.");
    }

    const departmentService = new DepartmentService();
    let department = null;
    let warnings = undefined;

    if (hasMetadataUpdates) {
      department = await departmentService.updateDepartment(
        { departmentId: id, ...metadata },
        session.user.id
      );
    }

    if (isActive !== undefined) {
      const statusResult = await departmentService.setDepartmentStatus(
        id,
        isActive,
        session.user.id,
        reason
      );
      department = statusResult.department;
      warnings = statusResult.warnings;
    }

    return apiJsonSuccess(
      { department, ...(warnings ? { warnings } : {}) },
      meta.requestId
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_departments");
    const { id } = await context.params;
    const body = await parseValidatedJsonBody(
      request,
      deactivateDepartmentBodySchema,
      { allowEmpty: true }
    );

    const departmentService = new DepartmentService();
    const result = await departmentService.setDepartmentStatus(
      id,
      false,
      session.user.id,
      body.reason ?? "Deactivated via API"
    );

    return apiJsonSuccess(
      {
        deactivated: true,
        department: result.department,
        warnings: result.warnings,
      },
      meta.requestId
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
