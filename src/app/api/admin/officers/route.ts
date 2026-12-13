import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  extractPaginationMeta,
  getPrismaClient,
  handleApiError,
  parseBooleanQueryParam,
  parsePositiveIntQueryParam,
  parseValidatedJsonBody,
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

const registerOfficerBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email("Enter a valid official email address").max(254),
    phone: phoneSchema.optional(),
    password: z.string().min(8).max(128).optional(),
    employeeCode: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Employee code must contain only A-Z, 0-9, _ or -"),
    designation: z.string().trim().min(2).max(120),
    jurisdictionLevel: z.string().trim().min(2).max(32).default("WARD"),
    preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
    stateId: z.string().min(1).optional(),
    districtId: z.string().min(1).optional(),
    cityId: z.string().min(1).optional(),
    municipalityId: z.string().min(1).optional(),
    wardId: z.string().min(1).optional(),
    departmentId: z.string().min(1).optional(),
    assignmentNotes: z.string().trim().max(500).optional(),
  })
  .strict();

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const { searchParams } = new URL(request.url);
    const hasManagementParams =
      searchParams.has("mode") ||
      searchParams.has("search") ||
      searchParams.has("departmentId") ||
      searchParams.has("isActive") ||
      searchParams.has("isAvailable") ||
      searchParams.has("page") ||
      searchParams.has("pageSize");

    if (!hasManagementParams) {
      // Preserve Module 4 assignment dropdown contract for complaint-detail-client
      await requireApiPermission("complaint:assign");
      const prisma = getPrismaClient();

      const [officers, departments] = await Promise.all([
        prisma.user.findMany({
          where: { role: { in: ["OFFICER", "ADMIN"] }, isActive: true },
          orderBy: { fullName: "asc" },
          select: {
            id: true,
            fullName: true,
            role: true,
            officerProfile: {
              select: {
                employeeCode: true,
                designation: true,
                isAvailable: true,
                departmentMemberships: {
                  where: { isActive: true },
                  select: {
                    departmentId: true,
                    isPrimary: true,
                  },
                },
              },
            },
          },
        }),
        prisma.department.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: { id: true, code: true, name: true },
        }),
      ]);

      return apiJsonSuccess({ officers, departments }, meta.requestId);
    }

    await requireApiPermission("admin:manage_officers");
    const search = searchParams.get("search") || undefined;
    const departmentId = searchParams.get("departmentId") || undefined;
    const isActive = parseBooleanQueryParam(
      searchParams.get("isActive"),
      "isActive"
    );
    const isAvailable = parseBooleanQueryParam(
      searchParams.get("isAvailable"),
      "isAvailable"
    );
    const page = parsePositiveIntQueryParam(searchParams.get("page"), "page");
    const pageSize = parsePositiveIntQueryParam(
      searchParams.get("pageSize"),
      "pageSize"
    );

    const officerService = new OfficerManagementService();
    const result = await officerService.listOfficers(
      {
        search,
        departmentId,
        isActive,
        isAvailable,
        page,
        pageSize,
      },
      { includeSensitiveContact: true }
    );

    return apiJsonSuccess(
      { items: result.items, officers: result.items },
      meta.requestId,
      { pagination: extractPaginationMeta(result) }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("admin:manage_officers");
    const body = await parseValidatedJsonBody(request, registerOfficerBodySchema);

    const officerService = new OfficerManagementService();
    const created = await officerService.registerOfficer(body, {
      id: session.user.id,
      role: session.user.role,
    });

    return apiJsonSuccess({ officer: created }, meta.requestId, { status: 201 });
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
