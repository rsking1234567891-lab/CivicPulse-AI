import { NextResponse } from "next/server";
import {
  apiJsonSuccess,
  extractPaginationMeta,
  handleApiError,
  parsePositiveIntQueryParam,
  ValidationError,
} from "@/lib";
import { extractRequestMeta, requireApiPermission } from "@/lib/auth";
import { AuditService } from "@/services";

function parseIsoDateQueryParam(
  value: string | null,
  fieldName: string
): Date | undefined {
  if (!value || !value.trim()) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`Invalid date format for "${fieldName}".`, [
      { field: fieldName, message: "Provide a valid ISO-8601 date string." },
    ]);
  }
  return parsed;
}

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    await requireApiPermission("admin:read_audit_logs");
    const { searchParams } = new URL(request.url);

    const action = searchParams.get("action") || undefined;
    const actorId = searchParams.get("actorId") || undefined;
    const entityType = searchParams.get("entityType") || undefined;
    const entityId = searchParams.get("entityId") || undefined;
    const from = parseIsoDateQueryParam(searchParams.get("from"), "from");
    const to = parseIsoDateQueryParam(searchParams.get("to"), "to");
    const page = parsePositiveIntQueryParam(searchParams.get("page"), "page");
    const pageSize = parsePositiveIntQueryParam(
      searchParams.get("pageSize"),
      "pageSize"
    );

    if (from && to && from.getTime() > to.getTime()) {
      throw new ValidationError('"from" date must be earlier than or equal to "to" date.');
    }

    const auditService = new AuditService();
    const result = await auditService.listLogs({
      action,
      actorId,
      entityType,
      entityId,
      from,
      to,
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
