import { NextResponse } from "next/server";
import {
  enforceNotificationMutationRateLimit,
  handleNotificationApiError,
  notificationApiSuccess,
  parseNotificationJsonBody,
  toPublicNotificationPreferenceDto,
  updateNotificationPreferenceBodySchema,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { NotificationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const notificationService = new NotificationService();
    const preference = await notificationService.getOrCreatePreference(
      session.user.id
    );

    return notificationApiSuccess(
      { preferences: toPublicNotificationPreferenceDto(preference) },
      meta.requestId
    );
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}

export async function PATCH(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();

    const rateLimit = await enforceNotificationMutationRateLimit(
      "preferences",
      session.user.id,
      meta.ipAddress
    );

    const body = await parseNotificationJsonBody(
      request,
      updateNotificationPreferenceBodySchema
    );

    const notificationService = new NotificationService();
    const updated = await notificationService.updatePreference(
      session.user.id,
      body,
      session.user.id
    );

    return notificationApiSuccess(
      { preferences: toPublicNotificationPreferenceDto(updated) },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}
