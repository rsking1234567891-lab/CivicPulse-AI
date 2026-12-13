import { NextResponse } from "next/server";
import type { ComplaintPriority, ComplaintStatus } from "@/generated/prisma/client";
import { handleApiError } from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
  requireApiPermission,
} from "@/lib/auth";
import { ComplaintService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const { searchParams } = new URL(request.url);
    const complaintService = new ComplaintService();

    const statusParam = searchParams.get("status") as ComplaintStatus | null;
    const priorityParam = searchParams.get("priority") as ComplaintPriority | null;
    const categoryId = searchParams.get("categoryId") || undefined;
    const stateId = searchParams.get("stateId") || undefined;
    const districtId = searchParams.get("districtId") || undefined;
    const search = searchParams.get("search") || undefined;
    const page = Number(searchParams.get("page") || "1");
    const pageSize = Number(searchParams.get("pageSize") || "20");

    // Enforce strict server-side scoping per role (never trust client citizenId/officerId params)
    const roleScopedFilter =
      session.user.role === "CITIZEN"
        ? { citizenId: session.user.id }
        : session.user.role === "OFFICER"
          ? { assignedOfficerId: session.user.id }
          : {};

    const result = await complaintService.list({
      ...roleScopedFilter,
      ...(statusParam ? { status: statusParam } : {}),
      ...(priorityParam ? { priority: priorityParam } : {}),
      categoryId,
      stateId,
      districtId,
      search,
      page,
      pageSize,
    });

    return NextResponse.json(
      {
        success: true,
        data: result.items,
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
          pagination: {
            page: result.page,
            pageSize: result.pageSize,
            totalItems: result.totalItems,
            totalPages: result.totalPages,
            hasNextPage: result.hasNextPage,
            hasPreviousPage: result.hasPreviousPage,
          },
        },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("complaint:create");
    const body = (await request.json()) as Record<string, unknown>;

    const complaintService = new ComplaintService();
    const created = await complaintService.createComplaint({
      title: String(body.title ?? ""),
      description: String(body.description ?? ""),
      categoryId: String(body.categoryId ?? ""),
      citizenId: session.user.id, // Strictly derived from verified server session
      priority: body.priority as ComplaintPriority | undefined,
      stateId: String(body.stateId ?? ""),
      districtId: String(body.districtId ?? ""),
      cityId: typeof body.cityId === "string" && body.cityId ? body.cityId : undefined,
      municipalityId:
        typeof body.municipalityId === "string" && body.municipalityId
          ? body.municipalityId
          : undefined,
      wardId: typeof body.wardId === "string" && body.wardId ? body.wardId : undefined,
      localityId:
        typeof body.localityId === "string" && body.localityId
          ? body.localityId
          : undefined,
      pinCode: typeof body.pinCode === "string" && body.pinCode ? body.pinCode : undefined,
      addressLine:
        typeof body.addressLine === "string" && body.addressLine
          ? body.addressLine
          : undefined,
      latitude: typeof body.latitude === "number" ? body.latitude : undefined,
      longitude: typeof body.longitude === "number" ? body.longitude : undefined,
    });

    return NextResponse.json(
      {
        success: true,
        data: created,
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      { status: 201, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
