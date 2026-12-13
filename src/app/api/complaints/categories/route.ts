import { NextResponse } from "next/server";
import { handleApiError } from "@/lib";
import { extractRequestMeta } from "@/lib/auth";
import { DepartmentService } from "@/services";

const MODULE4_CATEGORY_CODES = new Set([
  "ROAD_DAMAGE",
  "WATER_SUPPLY",
  "ELECTRICITY",
  "GARBAGE_COLLECTION",
  "DRAINAGE",
  "STREET_LIGHTS",
  "PUBLIC_SANITATION",
  "OTHER_PUBLIC_ISSUES",
]);

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const departmentService = new DepartmentService();
    const allCategories = await departmentService.listCategories();

    const canonical = allCategories.filter((c) =>
      MODULE4_CATEGORY_CODES.has(c.code)
    );
    const categories = canonical.length > 0 ? canonical : allCategories;

    return NextResponse.json(
      {
        success: true,
        data: { categories },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
