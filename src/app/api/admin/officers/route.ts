import { NextResponse } from "next/server";
import { getPrismaClient, handleApiError } from "@/lib";
import { extractRequestMeta, requireApiPermission } from "@/lib/auth";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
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
              departmentMemberships: {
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

    return NextResponse.json(
      {
        success: true,
        data: { officers, departments },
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
