import { NextResponse } from "next/server";
import {
  emptyMutationBodySchema,
  enforceNotificationMutationRateLimit,
  handleNotificationApiError,
  notificationApiSuccess,
  parseNotificationJsonBody,
  toPublicNotificationDto,
  validateNotificationIdParam,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { NotificationService } from "@/services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();

    const rateLimit = await enforceNotificationMutationRateLimit(
      "read",
      session.user.id,
      meta.ipAddress
    );

    const { id } = await context.params;
    const notificationId = validateNotificationIdParam(id);

    await parseNotificationJsonBody(request, emptyMutationBodySchema, {
      allowEmpty: true,
    });

    const notificationService = new NotificationService();
    const updated = await notificationService.markAsRead(
      notificationId,
      session.user.id
    );

    return notificationApiSuccess(
      { notification: toPublicNotificationDto(updated) },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}
