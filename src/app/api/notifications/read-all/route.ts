import { NextResponse } from "next/server";
import {
  emptyMutationBodySchema,
  enforceNotificationMutationRateLimit,
  handleNotificationApiError,
  notificationApiSuccess,
  parseNotificationJsonBody,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { NotificationService } from "@/services";

export async function PATCH(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();

    const rateLimit = await enforceNotificationMutationRateLimit(
      "read-all",
      session.user.id,
      meta.ipAddress
    );

    await parseNotificationJsonBody(request, emptyMutationBodySchema, {
      allowEmpty: true,
    });

    const notificationService = new NotificationService();
    const result = await notificationService.markAllAsRead(session.user.id);

    return notificationApiSuccess(
      {
        updatedCount: result.updatedCount,
        readAt: result.readAt,
      },
      meta.requestId,
      { rateLimit }
    );
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}
