import { NextResponse } from "next/server";
import {
  handleNotificationApiError,
  notificationApiSuccess,
  parseListNotificationsQuery,
  toPublicNotificationDto,
} from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { NotificationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const query = parseListNotificationsQuery(request.url);

    const notificationService = new NotificationService();
    const result = await notificationService.listForUser(session.user.id, query);

    return notificationApiSuccess(
      {
        notifications: result.items.map(toPublicNotificationDto),
      },
      meta.requestId,
      { paginated: result }
    );
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}
