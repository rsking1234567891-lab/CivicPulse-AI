import { NextResponse } from "next/server";
import { getPrismaClient, handleApiError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["SUPER_ADMIN"]);
    const prisma = getPrismaClient();

    const [totalUsers, adminCount, activeSessionsCount] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] } } }),
      prisma.userSession.count({
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        data: {
          viewerId: session.user.id,
          totalUsers,
          adminCount,
          activeSessionsCount,
        },
        meta: { requestId: meta.requestId, timestamp: new Date().toISOString() },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
