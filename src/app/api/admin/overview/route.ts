import { NextResponse } from "next/server";
import { getPrismaClient, handleApiError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["ADMIN", "SUPER_ADMIN"]);
    const prisma = getPrismaClient();

    const [departmentsCount, complaintsCount, activeOfficersCount] =
      await Promise.all([
        prisma.department.count({ where: { isActive: true } }),
        prisma.complaint.count(),
        prisma.user.count({ where: { role: "OFFICER", isActive: true } }),
      ]);

    return NextResponse.json(
      {
        success: true,
        data: {
          viewerRole: session.user.role,
          departmentsCount,
          complaintsCount,
          activeOfficersCount,
        },
        meta: { requestId: meta.requestId, timestamp: new Date().toISOString() },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
