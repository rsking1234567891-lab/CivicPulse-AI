import { NextResponse } from "next/server";
import {
  AuthorizationError,
  handleApiError,
  ValidationError,
} from "@/lib";
import { assertSameOrigin, extractRequestMeta, requireApiAuth } from "@/lib/auth";
import {
  MAX_EVIDENCE_FILES_PER_REQUEST,
  saveEvidenceImage,
  validateEvidenceImageFile,
} from "@/lib/storage/evidence";
import { AuditService, ComplaintService } from "@/services";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth();
    const { id } = await context.params;

    const complaintService = new ComplaintService();
    const complaint = await complaintService.getForViewer(id, {
      id: session.user.id,
      role: session.user.role,
    });

    if (session.user.role === "CITIZEN" && complaint.citizenId !== session.user.id) {
      throw new AuthorizationError("You can only upload evidence to your own complaint.");
    }

    const formData = await request.formData();
    const rawFiles = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File);

    if (rawFiles.length === 0) {
      throw new ValidationError("Select at least one JPG, PNG, or WebP image to upload.");
    }

    if (rawFiles.length > MAX_EVIDENCE_FILES_PER_REQUEST) {
      throw new ValidationError(
        `You can upload at most ${MAX_EVIDENCE_FILES_PER_REQUEST} images per request.`
      );
    }

    const rawPurpose = String(formData.get("purpose") || "SUBMISSION_EVIDENCE");
    const allowedPurpose =
      session.user.role === "CITIZEN"
        ? rawPurpose === "PROGRESS_UPDATE"
          ? "PROGRESS_UPDATE"
          : "SUBMISSION_EVIDENCE"
        : rawPurpose === "RESOLUTION_EVIDENCE" || rawPurpose === "PROGRESS_UPDATE"
          ? rawPurpose
          : "SUBMISSION_EVIDENCE";

    // Validate all images before writing any file to disk
    const validatedFiles = await Promise.all(
      rawFiles.map((file) => validateEvidenceImageFile(file))
    );

    const createdRecords = [];
    const auditService = new AuditService();

    for (const validated of validatedFiles) {
      const stored = await saveEvidenceImage(complaint.id, validated);
      const record = await complaintService.addMedia({
        id: stored.mediaId,
        complaintId: complaint.id,
        uploadedById: session.user.id,
        mediaType: "IMAGE",
        purpose: allowedPurpose,
        fileUrl: stored.fileUrl,
        storageKey: stored.storageKey,
        mimeType: stored.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        checksum: stored.checksum,
      });
      createdRecords.push(record);
    }

    await auditService.record({
      actorId: session.user.id,
      action: "COMPLAINT_MEDIA_UPLOADED",
      entityType: "Complaint",
      entityId: complaint.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      newData: {
        count: createdRecords.length,
        purpose: allowedPurpose,
      },
    });

    return NextResponse.json(
      {
        success: true,
        data: { media: createdRecords },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      { status: 201, headers: { "X-Request-Id": meta.requestId } }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
