import { NextResponse } from "next/server";
import { getPrismaClient, handleApiError } from "@/lib";
import { extractRequestMeta } from "@/lib/auth";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const prisma = getPrismaClient();
    const states = await prisma.state.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        districts: {
          orderBy: { name: "asc" },
          select: {
            id: true,
            code: true,
            name: true,
            cities: {
              orderBy: { name: "asc" },
              select: { id: true, code: true, name: true },
            },
            municipalities: {
              orderBy: { name: "asc" },
              select: {
                id: true,
                code: true,
                name: true,
                type: true,
                cityId: true,
                wards: {
                  orderBy: [{ wardNumber: "asc" }, { name: "asc" }],
                  select: {
                    id: true,
                    code: true,
                    name: true,
                    wardNumber: true,
                    localities: {
                      orderBy: { name: "asc" },
                      select: {
                        id: true,
                        code: true,
                        name: true,
                        pinCode: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    return NextResponse.json(
      {
        success: true,
        data: { states },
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
