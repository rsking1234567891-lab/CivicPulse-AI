import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  handleApiError,
  parseBooleanQueryParam,
  parseValidatedJsonBody,
  ValidationError,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { OfficerManagementService } from "@/services";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?[0-9]{10,15})$/, "Enter a valid 10-15 digit phone number");

const updateOfficerBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
    employeeCode: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Employee code must contain only A-Z, 0-9, _ or -")
      .optional(),
    designation: z.string().trim().min(2).max(120).optional(),
    jurisdictionLevel: z.string().trim().min(2).max(32).optional(),
    stateId: z.string().min(1).nullable().optional(),
    districtId: z.string().min(1).nullable().optional(),
    cityId: z.string().min(1).nullable().optional(),
    municipalityId: z.string().min(1).nullable().optional(),
    wardId: z.string().min(1).nullable().optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict();

const deactivateOfficerBodySchema = z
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
    await requireApiPermission("admin:manage_officers");
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const includeHistory =
      parseBooleanQueryParam(
        searchParams.get("includeHistory"),
        "includeHistory"
      ) ?? false;

    const officerService = new OfficerManagementService();
    const officer = await officerService.getOfficerById(id, {
      includeHistory,
      includeSensitiveContact: true,
    });

    return apiJsonSuccess({ officer }, meta.requestId);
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
    const session = await requireApiPermission("admin:manage_officers");
    const { id } = await context.params;
    const body = await parseValidatedJsonBody(request, updateOfficerBodySchema);

    if (Object.values(body).every((v) => v === undefined)) {
      throw new ValidationError("Provide at least one officer field to update.");
    }

    const officerService = new OfficerManagementService();
    const updated = await officerService.updateOfficerProfile(
      { officerUserId: id, ...body },
      { id: session.user.id, role: session.user.role }
    );

    return apiJsonSuccess({ officer: updated }, meta.requestId);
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
    const session = await requireApiPermission("admin:manage_officers");
    const { id } = await context.params;
    const body = await parseValidatedJsonBody(
      request,
      deactivateOfficerBodySchema,
      { allowEmpty: true }
    );

    const officerService = new OfficerManagementService();
    const result = await officerService.setOfficerActiveStatus(
      {
        officerUserId: id,
        isActive: false,
        reason: body.reason ?? "Deactivated via API",
      },
      { id: session.user.id, role: session.user.role }
    );

    return apiJsonSuccess(
      {
        deactivated: true,
        ...result,
      },
      meta.requestId
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
