import { NextResponse } from "next/server";
import { z } from "zod";
import { getPrismaClient, handleApiError } from "@/lib";
import { assertSameOrigin, extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { UserService } from "@/services";

const updateCitizenProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  preferredLanguage: z.string().trim().min(2).max(16).optional(),
  addressLine: z.string().trim().max(300).optional(),
  pinCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional(),
});

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["CITIZEN", "SUPER_ADMIN"]);
    const userService = new UserService();
    const user = await userService.getUserById(session.user.id);

    return NextResponse.json(
      {
        success: true,
        data: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          phone: user.phone,
          role: user.role,
          isEmailVerified: user.isEmailVerified,
          preferredLanguage: user.preferredLanguage,
          citizenProfile: user.citizenProfile,
        },
        meta: { requestId: meta.requestId, timestamp: new Date().toISOString() },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function PATCH(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth(["CITIZEN", "SUPER_ADMIN"]);
    const body = updateCitizenProfileSchema.parse(await request.json());
    const prisma = getPrismaClient();

    await prisma.$transaction(async (tx) => {
      if (body.fullName || body.preferredLanguage) {
        await tx.user.update({
          where: { id: session.user.id },
          data: {
            ...(body.fullName ? { fullName: body.fullName } : {}),
            ...(body.preferredLanguage
              ? { preferredLanguage: body.preferredLanguage }
              : {}),
          },
        });
      }

      if (body.addressLine !== undefined || body.pinCode !== undefined) {
        await tx.citizenProfile.upsert({
          where: { userId: session.user.id },
          create: {
            userId: session.user.id,
            addressLine: body.addressLine,
            pinCode: body.pinCode,
          },
          update: {
            ...(body.addressLine !== undefined
              ? { addressLine: body.addressLine }
              : {}),
            ...(body.pinCode !== undefined ? { pinCode: body.pinCode } : {}),
          },
        });
      }
    });

    return NextResponse.json(
      {
        success: true,
        data: { updated: true },
        meta: { requestId: meta.requestId, timestamp: new Date().toISOString() },
      },
      { status: 200, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
