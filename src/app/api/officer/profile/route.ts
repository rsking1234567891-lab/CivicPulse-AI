import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiJsonSuccess,
  handleApiError,
  parseValidatedJsonBody,
  ValidationError,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { OfficerManagementService } from "@/services";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?[0-9]{10,15})$/, "Enter a valid 10-15 digit phone number");

const officerSelfUpdateBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict();

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth(["OFFICER"]);
    const officerService = new OfficerManagementService();
    const profile = await officerService.getOwnProfile(session.user.id);

    return apiJsonSuccess({ profile }, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}

export async function PATCH(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth(["OFFICER"]);
    const body = await parseValidatedJsonBody(
      request,
      officerSelfUpdateBodySchema
    );

    if (Object.values(body).every((v) => v === undefined)) {
      throw new ValidationError("Provide at least one permitted field to update.");
    }

    const officerService = new OfficerManagementService();
    const updated = await officerService.updateOwnProfile(session.user.id, body);

    return apiJsonSuccess({ profile: updated }, meta.requestId);
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
