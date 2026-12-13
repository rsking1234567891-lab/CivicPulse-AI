import { NextResponse } from "next/server";
import { apiJsonSuccess, handleApiError } from "@/lib";
import { extractRequestMeta, requireApiPermission } from "@/lib/auth";
import { DepartmentService } from "@/services";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    await requireApiPermission("admin:manage_departments");
    const { id } = await context.params;
    const departmentService = new DepartmentService();
    const stats = await departmentService.getDepartmentStats(id);

    return apiJsonSuccess(stats, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
