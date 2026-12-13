import { NextResponse } from "next/server";
import { z } from "zod";
import { hasPermission } from "@/features/authentication";
import {
  apiJsonSuccess,
  extractPaginationMeta,
  handleApiError,
  parseBooleanQueryParam,
  parsePositiveIntQueryParam,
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

const createDepartmentBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(48)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Department code must contain only A-Z, 0-9, _ or -"),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).optional(),
    contactEmail: z
      .string()
      .trim()
      .email("Enter a valid contact email")
      .max(254)
      .optional(),
    contactPhone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\-\s]{6,20}$/, "Enter a valid contact phone or helpline number")
      .optional(),
    officeAddress: z.string().trim().max(300).optional(),
  })
  .strict();

const sortBySchema = z.enum(["name", "code", "createdAt"]).default("name");
const sortOrderSchema = z.enum(["asc", "desc"]).default("asc");

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const canManageDepartments = hasPermission(
      session.user.role as UserRole,
      "admin:manage_departments"
    );

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || undefined;
    const isActiveParam = parseBooleanQueryParam(
      searchParams.get("isActive"),
      "isActive"
    );
    const includeInactive =
      parseBooleanQueryParam(
        searchParams.get("includeInactive"),
        "includeInactive"
      ) ?? false;
    const page = parsePositiveIntQueryParam(searchParams.get("page"), "page");
    const pageSize = parsePositiveIntQueryParam(
      searchParams.get("pageSize"),
      "pageSize"
    );
    const sortBy = sortBySchema.parse(searchParams.get("sortBy") ?? "name");
    const sortOrder = sortOrderSchema.parse(
      searchParams.get("sortOrder") ?? "asc"
    );

    if (!canManageDepartments && (includeInactive || isActiveParam === false)) {
      await requireApiPermission("admin:manage_departments");
    }

    const effectiveIsActive = canManageDepartments
      ? includeInactive
        ? undefined
        : isActiveParam
      : true;

    const departmentService = new DepartmentService();
    const result = await departmentService.searchDepartments({
      search,
      isActive: effectiveIsActive,
      sortBy,
      sortOrder,
      page,
      pageSize,
    });

    return apiJsonSuccess(
      { items: result.items },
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
    const session = await requireApiPermission("admin:manage_departments");
    const body = await parseValidatedJsonBody(request, createDepartmentBodySchema);

    const departmentService = new DepartmentService();
    const department = await departmentService.createDepartment(
      body,
      session.user.id
    );

    return apiJsonSuccess(
      { department },
      meta.requestId,
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
