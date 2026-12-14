import { NextResponse } from "next/server";
import { handleNotificationApiError, notificationApiSuccess } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { NotificationService } from "@/services";

export async function GET(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const notificationService = new NotificationService();
    const unreadCount = await notificationService.getUnreadCount(session.user.id);

    return notificationApiSuccess({ unreadCount }, meta.requestId);
  } catch (error) {
    return handleNotificationApiError(error, meta.requestId);
  }
}
