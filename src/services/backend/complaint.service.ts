import { z } from "zod";
import { canTransitionComplaintStatus } from "@/features/complaints";
import type {
  ComplaintPriority,
  ComplaintStatus,
  MediaPurpose,
  MediaType,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  createPaginatedResult,
  executeDbOperation,
  generateComplaintNumber,
  getPrismaClient,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
} from "@/lib";
import type {
  ComplaintStatus as DomainComplaintStatus,
  PaginationParams,
} from "@/types";
import { AuditService } from "./audit.service";

const createComplaintServiceSchema = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(15).max(4000),
  categoryId: z.string().min(1),
  citizenId: z.string().min(1),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  stateId: z.string().min(1),
  districtId: z.string().min(1),
  cityId: z.string().min(1).optional(),
  municipalityId: z.string().min(1).optional(),
  wardId: z.string().min(1).optional(),
  localityId: z.string().min(1).optional(),
  pinCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional(),
  addressLine: z.string().trim().max(300).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

const transitionStatusSchema = z.object({
  complaintId: z.string().min(1),
  newStatus: z.enum([
    "SUBMITTED",
    "UNDER_VERIFICATION",
    "VERIFIED",
    "ASSIGNED",
    "IN_PROGRESS",
    "RESOLVED",
    "REOPENED",
    "REJECTED",
  ]),
  changedById: z.string().min(1).optional(),
  reason: z.string().trim().max(1000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const assignComplaintSchema = z.object({
  complaintId: z.string().min(1),
  officerId: z.string().min(1),
  departmentId: z.string().min(1),
  assignedById: z.string().min(1).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const addMediaSchema = z.object({
  complaintId: z.string().min(1),
  uploadedById: z.string().min(1),
  mediaType: z.enum(["IMAGE", "VIDEO", "DOCUMENT"]),
  purpose: z
    .enum(["SUBMISSION_EVIDENCE", "PROGRESS_UPDATE", "RESOLUTION_EVIDENCE"])
    .default("SUBMISSION_EVIDENCE"),
  fileUrl: z.string().url(),
  storageKey: z.string().trim().min(1).max(300).optional(),
  mimeType: z.string().trim().min(3).max(120),
  fileSizeBytes: z.number().int().positive().max(104_857_600).optional(),
  checksum: z.string().trim().max(128).optional(),
});

const addCommentSchema = z.object({
  complaintId: z.string().min(1),
  authorId: z.string().min(1),
  body: z.string().trim().min(1).max(2000),
  isInternal: z.boolean().default(false),
});

const submitFeedbackSchema = z.object({
  complaintId: z.string().min(1),
  citizenId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  isSatisfied: z.boolean(),
});

export interface ComplaintFilterParams extends Partial<PaginationParams> {
  status?: ComplaintStatus;
  priority?: ComplaintPriority;
  stateId?: string;
  districtId?: string;
  cityId?: string;
  wardId?: string;
  departmentId?: string;
  citizenId?: string;
  assignedOfficerId?: string;
  pinCode?: string;
}

export type CreateComplaintServiceInput = z.input<typeof createComplaintServiceSchema>;
export type TransitionComplaintStatusInput = z.input<typeof transitionStatusSchema>;
export type AssignComplaintInput = z.input<typeof assignComplaintSchema>;
export type AddComplaintMediaInput = z.input<typeof addMediaSchema>;
export type AddComplaintCommentInput = z.input<typeof addCommentSchema>;
export type SubmitComplaintFeedbackInput = z.input<typeof submitFeedbackSchema>;

export class ComplaintService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  /**
   * Creates a complaint and its immutable initial SUBMITTED status history record atomically.
   */
  async createComplaint(input: CreateComplaintServiceInput) {
    const parsed = createComplaintServiceSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const category = await tx.complaintCategory.findUnique({
          where: { id: parsed.categoryId },
        });
        if (!category) {
          throw new NotFoundError("ComplaintCategory");
        }

        const now = new Date();
        const slaDueAt = new Date(
          now.getTime() + category.defaultSlaHours * 60 * 60 * 1000
        );

        const complaint = await tx.complaint.create({
          data: {
            complaintNumber: generateComplaintNumber(now),
            title: parsed.title,
            description: parsed.description,
            categoryId: category.id,
            departmentId: category.departmentId,
            priority: (parsed.priority ?? category.defaultPriority) as ComplaintPriority,
            status: "SUBMITTED",
            citizenId: parsed.citizenId,
            stateId: parsed.stateId,
            districtId: parsed.districtId,
            cityId: parsed.cityId,
            municipalityId: parsed.municipalityId,
            wardId: parsed.wardId,
            localityId: parsed.localityId,
            pinCode: parsed.pinCode,
            addressLine: parsed.addressLine,
            latitude: parsed.latitude,
            longitude: parsed.longitude,
            slaDueAt,
          },
          include: {
            category: true,
            department: true,
            state: true,
            district: true,
          },
        });

        await tx.complaintStatusHistory.create({
          data: {
            complaintId: complaint.id,
            changedById: parsed.citizenId,
            previousStatus: null,
            newStatus: "SUBMITTED",
            reason: "Complaint submitted by citizen",
          },
        });

        await this.auditService.record(
          {
            actorId: parsed.citizenId,
            action: "COMPLAINT_CREATED",
            entityType: "Complaint",
            entityId: complaint.id,
            newData: {
              complaintNumber: complaint.complaintNumber,
              status: complaint.status,
              priority: complaint.priority,
            },
          },
          tx
        );

        return complaint;
      },
      this.db,
      "Complaint"
    );
  }

  /**
   * Transitions complaint status following domain rules and appends an immutable history record.
   */
  async transitionStatus(input: TransitionComplaintStatusInput) {
    const parsed = transitionStatusSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const existing = await tx.complaint.findUnique({
          where: { id: parsed.complaintId },
        });
        if (!existing) {
          throw new NotFoundError("Complaint");
        }

        const currentStatus = existing.status as DomainComplaintStatus;
        const nextStatus = parsed.newStatus as DomainComplaintStatus;

        if (!canTransitionComplaintStatus(currentStatus, nextStatus)) {
          throw new ValidationError(
            `Invalid complaint status transition from ${currentStatus} to ${nextStatus}.`
          );
        }

        const updated = await tx.complaint.update({
          where: { id: existing.id },
          data: {
            status: parsed.newStatus as ComplaintStatus,
            resolvedAt: parsed.newStatus === "RESOLVED" ? new Date() : existing.resolvedAt,
          },
        });

        await tx.complaintStatusHistory.create({
          data: {
            complaintId: existing.id,
            changedById: parsed.changedById,
            previousStatus: existing.status,
            newStatus: parsed.newStatus as ComplaintStatus,
            reason: parsed.reason,
            metadata: parsed.metadata as Prisma.InputJsonValue | undefined,
          },
        });

        await this.auditService.record(
          {
            actorId: parsed.changedById,
            action: "COMPLAINT_STATUS_CHANGED",
            entityType: "Complaint",
            entityId: existing.id,
            previousData: { status: existing.status },
            newData: { status: parsed.newStatus, reason: parsed.reason },
          },
          tx
        );

        return updated;
      },
      this.db,
      "Complaint"
    );
  }

  async assignOfficer(input: AssignComplaintInput) {
    const parsed = assignComplaintSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const complaint = await tx.complaint.findUnique({
          where: { id: parsed.complaintId },
        });
        if (!complaint) {
          throw new NotFoundError("Complaint");
        }

        await tx.complaintAssignment.updateMany({
          where: { complaintId: complaint.id, isActive: true },
          data: { isActive: false, unassignedAt: new Date() },
        });

        const assignment = await tx.complaintAssignment.create({
          data: {
            complaintId: complaint.id,
            officerId: parsed.officerId,
            departmentId: parsed.departmentId,
            assignedById: parsed.assignedById,
            notes: parsed.notes,
            isActive: true,
          },
        });

        const shouldTransitionToAssigned =
          complaint.status !== "IN_PROGRESS" && complaint.status !== "RESOLVED";

        const updatedComplaint = await tx.complaint.update({
          where: { id: complaint.id },
          data: {
            assignedOfficerId: parsed.officerId,
            departmentId: parsed.departmentId,
            ...(shouldTransitionToAssigned ? { status: "ASSIGNED" } : {}),
          },
        });

        if (shouldTransitionToAssigned) {
          await tx.complaintStatusHistory.create({
            data: {
              complaintId: complaint.id,
              changedById: parsed.assignedById,
              previousStatus: complaint.status,
              newStatus: "ASSIGNED",
              reason: parsed.notes ?? "Assigned to department officer",
            },
          });
        }

        await this.auditService.record(
          {
            actorId: parsed.assignedById,
            action: "COMPLAINT_ASSIGNED",
            entityType: "Complaint",
            entityId: complaint.id,
            newData: {
              officerId: parsed.officerId,
              departmentId: parsed.departmentId,
            },
          },
          tx
        );

        return { complaint: updatedComplaint, assignment };
      },
      this.db,
      "ComplaintAssignment"
    );
  }

  async addMedia(input: AddComplaintMediaInput) {
    const parsed = addMediaSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.complaintMedia.create({
          data: {
            complaintId: parsed.complaintId,
            uploadedById: parsed.uploadedById,
            mediaType: parsed.mediaType as MediaType,
            purpose: parsed.purpose as MediaPurpose,
            fileUrl: parsed.fileUrl,
            storageKey: parsed.storageKey,
            mimeType: parsed.mimeType,
            fileSizeBytes: parsed.fileSizeBytes,
            checksum: parsed.checksum,
          },
        }),
      "ComplaintMedia"
    );
  }

  async addComment(input: AddComplaintCommentInput) {
    const parsed = addCommentSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.complaintComment.create({
          data: parsed,
          include: {
            author: { select: { id: true, fullName: true, role: true } },
          },
        }),
      "ComplaintComment"
    );
  }

  async submitFeedback(input: SubmitComplaintFeedbackInput) {
    const parsed = submitFeedbackSchema.parse(input);
    const complaint = await executeDbOperation(
      () => this.db.complaint.findUnique({ where: { id: parsed.complaintId } }),
      "Complaint"
    );

    if (!complaint) {
      throw new NotFoundError("Complaint");
    }
    if (complaint.status !== "RESOLVED") {
      throw new ValidationError(
        "Feedback can only be submitted after a complaint is RESOLVED."
      );
    }

    return executeDbOperation(
      () =>
        this.db.complaintFeedback.create({
          data: parsed,
        }),
      "ComplaintFeedback"
    );
  }

  async getById(complaintId: string) {
    const complaint = await executeDbOperation(
      () =>
        this.db.complaint.findUnique({
          where: { id: complaintId },
          include: {
            category: true,
            department: true,
            state: true,
            district: true,
            city: true,
            municipality: true,
            ward: true,
            locality: true,
            citizen: { select: { id: true, fullName: true, email: true } },
            assignedOfficer: { select: { id: true, fullName: true, email: true } },
            media: { orderBy: { createdAt: "asc" } },
            statusHistory: { orderBy: { changedAt: "asc" } },
            comments: { orderBy: { createdAt: "asc" } },
            feedback: true,
            aiAnalyses: { orderBy: { analyzedAt: "desc" } },
          },
        }),
      "Complaint"
    );

    if (!complaint) {
      throw new NotFoundError("Complaint");
    }

    return complaint;
  }

  async list(filters: ComplaintFilterParams = {}) {
    const { page, pageSize, skip, take } = resolvePaginationParams(filters);
    const where: Prisma.ComplaintWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.priority ? { priority: filters.priority } : {}),
      ...(filters.stateId ? { stateId: filters.stateId } : {}),
      ...(filters.districtId ? { districtId: filters.districtId } : {}),
      ...(filters.cityId ? { cityId: filters.cityId } : {}),
      ...(filters.wardId ? { wardId: filters.wardId } : {}),
      ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
      ...(filters.citizenId ? { citizenId: filters.citizenId } : {}),
      ...(filters.assignedOfficerId
        ? { assignedOfficerId: filters.assignedOfficerId }
        : {}),
      ...(filters.pinCode ? { pinCode: filters.pinCode } : {}),
    };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.complaint.findMany({
            where,
            orderBy: { submittedAt: "desc" },
            skip,
            take,
            include: {
              category: { select: { id: true, code: true, name: true } },
              department: { select: { id: true, code: true, name: true } },
              state: { select: { id: true, code: true, name: true } },
              district: { select: { id: true, code: true, name: true } },
            },
          }),
          this.db.complaint.count({ where }),
        ]),
      "Complaint"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }
}
