import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { DuplicateDetectionService } from "@/services";

const checkDuplicatesSchema = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(4000),
  categoryId: z.string().min(1),
  stateId: z.string().min(1),
  districtId: z.string().min(1),
  cityId: z.string().optional(),
  wardId: z.string().optional(),
  localityId: z.string().optional(),
  pinCode: z.string().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    await requireApiAuth();
    const parsed = checkDuplicatesSchema.parse(await request.json());

    const duplicateService = new DuplicateDetectionService();
    const potentialDuplicates = await duplicateService.findPotentialDuplicates(parsed);

    return NextResponse.json(
      {
        success: true,
        data: { potentialDuplicates },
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
