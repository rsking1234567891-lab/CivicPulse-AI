import { NextResponse } from "next/server";
import { handleApiError, NotFoundError } from "@/lib";
import { extractRequestMeta, requireApiAuth } from "@/lib/auth";
import { readStoredEvidenceImage } from "@/lib/storage/evidence";
import { ComplaintService } from "@/services";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; mediaId: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    const session = await requireApiAuth();
    const { id, mediaId } = await context.params;

    const complaintService = new ComplaintService();
    const media = await complaintService.getMediaForViewer(id, mediaId, {
      id: session.user.id,
      role: session.user.role,
    });

    if (!media.storageKey) {
      throw new NotFoundError("ComplaintMedia");
    }

    let fileBytes: Buffer;
    try {
      fileBytes = await readStoredEvidenceImage(media.storageKey);
    } catch {
      throw new NotFoundError("ComplaintMedia");
    }

    return new NextResponse(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": media.mimeType,
        "Content-Length": String(fileBytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Request-Id": meta.requestId,
      },
    });
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
