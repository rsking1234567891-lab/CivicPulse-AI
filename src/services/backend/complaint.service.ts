import { z } from "zod";
import { canTransitionComplaintStatus } from "@/features/complaints";
import type {
  ComplaintPriority,
  ComplaintStatus,
  MediaPurpose,
  MediaType,
  Prisma,
  PrismaClient,
  UserRole,
} from "@/generated/prisma/client";
import {
  AuthorizationError,
  createModuleLogger,
  createPaginatedResult,
  executeDbOperation,
  formatSequentialComplaintNumber,
  getPrismaClient,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
} from "@/lib";
import type { AiTriageProvider, GeminiAiProviderOptions } from "@/services/ai";
import {
  NotificationDispatcher,
  type PreparedEmailDispatch,
} from "@/services/notifications";
import type {
  ComplaintStatus as DomainComplaintStatus,
  PaginationParams,
} from "@/types";
import {
  AIAnalysisService,
  type AnalyzeComplaintOutcome,
} from "./ai-analysis.service";
import { AuditService } from "./audit.service";
import {
  DuplicateDetectionService,
  type DuplicateMatchResult,
} from "./duplicate-detection.service";

const complaintLogger = createModuleLogger("services.backend.complaint");

const createComplaintServiceSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(160),
  description: z
    .string()
    .trim()
    .min(15, "Description must be at least 15 characters")
    .max(4000),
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
    "UNDER_REVIEW",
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
  id: z.string().min(1).optional(),
  complaintId: z.string().min(1),
  uploadedById: z.string().min(1),
  mediaType: z.enum(["IMAGE", "VIDEO", "DOCUMENT"]),
  purpose: z
    .enum(["SUBMISSION_EVIDENCE", "PROGRESS_UPDATE", "RESOLUTION_EVIDENCE"])
    .default("SUBMISSION_EVIDENCE"),
  fileUrl: z.string().min(1),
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
  categoryId?: string;
  stateId?: string;
  districtId?: string;
  cityId?: string;
  wardId?: string;
  departmentId?: string;
  citizenId?: string;
  assignedOfficerId?: string;
  pinCode?: string;
  search?: string;
}

export interface ComplaintViewer {
  id: string;
  role: UserRole;
}

export type CreateComplaintServiceInput = z.input<typeof createComplaintServiceSchema>;
export type TransitionComplaintStatusInput = z.input<typeof transitionStatusSchema>;
export type AssignComplaintInput = z.input<typeof assignComplaintSchema>;
export type AddComplaintMediaInput = z.input<typeof addMediaSchema>;
export type AddComplaintCommentInput = z.input<typeof addCommentSchema>;
export type SubmitComplaintFeedbackInput = z.input<typeof submitFeedbackSchema>;

export interface ComplaintServiceOptions {
  enableAutoAiAnalysis?: boolean;
  aiProvider?: AiTriageProvider | null;
  aiProviderOptions?: GeminiAiProviderOptions;
  notificationDispatcher?: NotificationDispatcher;
}

export class ComplaintService {
  private readonly auditService: AuditService;
  private readonly duplicateService: DuplicateDetectionService;
  private readonly aiAnalysisService: AIAnalysisService;
  private readonly notificationDispatcher: NotificationDispatcher;

  constructor(
    private readonly db: PrismaClient = getPrismaClient(),
    private readonly options: ComplaintServiceOptions = {}
  ) {
    this.auditService = new AuditService(db);
    this.duplicateService = new DuplicateDetectionService(db);
    this.notificationDispatcher =
      options.notificationDispatcher ?? new NotificationDispatcher(db);
    this.aiAnalysisService = new AIAnalysisService(db, {
      notificationDispatcher: this.notificationDispatcher,
    });
  }

  /**
   * Creates a complaint with a sequential reference number (CP-YYYY-NNNNNN),
   * initial SUBMITTED history record, duplicate detection check, and notification,
   * then runs non-fatal post-commit AI triage analysis.
   */
  async createComplaint(input: CreateComplaintServiceInput) {
    const parsed = createComplaintServiceSchema.parse(input);

    const txResult = await withTransaction(
      async (tx) => {
        const category = await tx.complaintCategory.findUnique({
          where: { id: parsed.categoryId },
        });
        if (!category || !category.isActive) {
          throw new NotFoundError("ComplaintCategory");
        }

        // Validate hierarchical administrative links when provided
        const district = await tx.district.findFirst({
          where: { id: parsed.districtId, stateId: parsed.stateId },
        });
        if (!district) {
          throw new ValidationError(
            "Selected district does not belong to the selected state."
          );
        }

        if (parsed.cityId) {
          const city = await tx.city.findFirst({
            where: { id: parsed.cityId, districtId: district.id },
          });
          if (!city) {
            throw new ValidationError(
              "Selected city does not belong to the selected district."
            );
          }
        }

        if (parsed.municipalityId) {
          const municipality = await tx.municipality.findFirst({
            where: { id: parsed.municipalityId, districtId: district.id },
          });
          if (!municipality) {
            throw new ValidationError(
              "Selected municipality does not belong to the selected district."
            );
          }
        }

        if (parsed.wardId) {
          const ward = await tx.ward.findFirst({
            where: {
              id: parsed.wardId,
              ...(parsed.municipalityId
                ? { municipalityId: parsed.municipalityId }
                : {}),
            },
          });
          if (!ward) {
            throw new ValidationError(
              "Selected ward does not belong to the selected municipality."
            );
          }
        }

        if (parsed.localityId) {
          const locality = await tx.locality.findFirst({
            where: {
              id: parsed.localityId,
              ...(parsed.wardId ? { wardId: parsed.wardId } : {}),
            },
          });
          if (!locality) {
            throw new ValidationError(
              "Selected locality does not belong to the selected ward."
            );
          }
        }

        const now = new Date();
        const year = now.getUTCFullYear();
        const sequence = await tx.complaintSequence.upsert({
          where: { year },
          create: { year, lastNumber: 1 },
          update: { lastNumber: { increment: 1 } },
        });
        const complaintNumber = formatSequentialComplaintNumber(
          year,
          sequence.lastNumber
        );

        const slaDueAt = new Date(
          now.getTime() + category.defaultSlaHours * 60 * 60 * 1000
        );

        const potentialDuplicates: DuplicateMatchResult[] =
          await this.duplicateService.findPotentialDuplicates(
            {
              title: parsed.title,
              description: parsed.description,
              categoryId: category.id,
              stateId: parsed.stateId,
              districtId: parsed.districtId,
              cityId: parsed.cityId,
              wardId: parsed.wardId,
              localityId: parsed.localityId,
              pinCode: parsed.pinCode,
              latitude: parsed.latitude,
              longitude: parsed.longitude,
            },
            tx
          );

        const complaint = await tx.complaint.create({
          data: {
            complaintNumber,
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

        if (potentialDuplicates.length > 0) {
          await this.duplicateService.recordPotentialDuplicates(
            complaint.id,
            potentialDuplicates,
            tx
          );
        }

        const notificationPrep =
          await this.notificationDispatcher.prepareInTransaction(tx, {
            userId: parsed.citizenId,
            complaintId: complaint.id,
            complaintNumber: complaint.complaintNumber,
            eventType: "COMPLAINT_SUBMITTED",
            eventKey: `COMPLAINT_SUBMITTED:${complaint.id}:${parsed.citizenId}`,
            title: `Complaint ${complaint.complaintNumber} Submitted`,
            message: `Your complaint "${complaint.title}" has been registered and routed to ${complaint.department?.name ?? "Civic Administration"}.`,
            channels: ["IN_APP", "EMAIL"],
            metadata: {
              status: complaint.status,
              priority: complaint.priority,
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
              duplicateMatchesCount: potentialDuplicates.length,
            },
          },
          tx
        );

        return {
          complaint: {
            ...complaint,
            potentialDuplicates,
          },
          pendingEmails: notificationPrep.pendingEmails,
        };
      },
      this.db,
      "Complaint"
    );

    const created = txResult.complaint;
    await this.dispatchPostCommitEmailsSafely(
      txResult.pendingEmails,
      created.id
    );

    let aiTriage: AnalyzeComplaintOutcome = {
      analyzed: false,
      status: "disabled",
      code: "AI_DISABLED",
      message: "Automatic AI complaint analysis is disabled.",
    };

    if (this.options.enableAutoAiAnalysis !== false) {
      try {
        aiTriage = await this.aiAnalysisService.analyzeComplaint(created.id, {
          triggeredById: parsed.citizenId,
          provider: this.options.aiProvider,
          providerOptions: this.options.aiProviderOptions,
        });
      } catch (error) {
        complaintLogger.warn("Post-submission AI analysis failed without blocking registration", {
          complaintId: created.id,
          error,
        });
        aiTriage = {
          analyzed: false,
          status: "unavailable",
          code: "EXTERNAL_SERVICE_ERROR",
          message: "AI complaint analysis failed after registration.",
        };
      }
    }

    return {
      ...created,
      aiTriage,
    };
  }

  /**
   * Transitions complaint status following domain rules and appends an immutable history record.
   */
  async transitionStatus(input: TransitionComplaintStatusInput) {
    const parsed = transitionStatusSchema.parse(input);

    const txResult = await withTransaction(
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

        const now = new Date();
        const updated = await tx.complaint.update({
          where: { id: existing.id },
          data: {
            status: parsed.newStatus as ComplaintStatus,
            resolvedAt: parsed.newStatus === "RESOLVED" ? now : existing.resolvedAt,
          },
        });

        const statusHistory = await tx.complaintStatusHistory.create({
          data: {
            complaintId: existing.id,
            changedById: parsed.changedById,
            previousStatus: existing.status,
            newStatus: parsed.newStatus as ComplaintStatus,
            reason: parsed.reason,
            metadata: parsed.metadata as Prisma.InputJsonValue | undefined,
          },
        });

        const isResolved = parsed.newStatus === "RESOLVED";
        const eventType = isResolved
          ? "COMPLAINT_RESOLVED"
          : "COMPLAINT_STATUS_CHANGED";

        const notificationPrep =
          await this.notificationDispatcher.prepareInTransaction(tx, {
            userId: existing.citizenId,
            complaintId: existing.id,
            complaintNumber: existing.complaintNumber,
            eventType,
            eventKey: `${eventType}:${statusHistory.id}:${existing.citizenId}`,
            title: isResolved
              ? `Complaint ${existing.complaintNumber} Resolved`
              : `Complaint ${existing.complaintNumber} Updated`,
            message: `Status changed from ${existing.status} to ${parsed.newStatus}${parsed.reason ? `: ${parsed.reason}` : "."}`,
            channels: ["IN_APP", "EMAIL"],
            metadata: {
              previousStatus: existing.status,
              newStatus: parsed.newStatus,
              statusHistoryId: statusHistory.id,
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

        return {
          updated,
          pendingEmails: notificationPrep.pendingEmails,
        };
      },
      this.db,
      "Complaint"
    );

    await this.dispatchPostCommitEmailsSafely(
      txResult.pendingEmails,
      txResult.updated.id
    );

    return txResult.updated;
  }

  async assignOfficer(input: AssignComplaintInput) {
    const parsed = assignComplaintSchema.parse(input);

    const txResult = await withTransaction(
      async (tx) => {
        const complaint = await tx.complaint.findUnique({
          where: { id: parsed.complaintId },
        });
        if (!complaint) {
          throw new NotFoundError("Complaint");
        }

        const officer = await tx.user.findUnique({
          where: { id: parsed.officerId },
          select: {
            id: true,
            role: true,
            isActive: true,
            fullName: true,
            officerProfile: { select: { isAvailable: true } },
          },
        });
        if (!officer || !officer.isActive || (officer.role !== "OFFICER" && officer.role !== "ADMIN")) {
          throw new ValidationError("Selected assignee must be an active officer.");
        }
        if (
          officer.role === "OFFICER" &&
          officer.officerProfile &&
          !officer.officerProfile.isAvailable
        ) {
          throw new ValidationError("Selected officer is currently marked unavailable.");
        }

        const previousOfficerId = complaint.assignedOfficerId;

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
              reason: parsed.notes ?? `Assigned to ${officer.fullName}`,
            },
          });
        }

        const citizenPrep =
          await this.notificationDispatcher.prepareInTransaction(tx, {
            userId: complaint.citizenId,
            complaintId: complaint.id,
            complaintNumber: complaint.complaintNumber,
            eventType: "COMPLAINT_ASSIGNED",
            eventKey: `COMPLAINT_ASSIGNED:${assignment.id}:${complaint.citizenId}`,
            title: `Officer Assigned to ${complaint.complaintNumber}`,
            message: `Your complaint has been assigned to ${officer.fullName}.`,
            channels: ["IN_APP", "EMAIL"],
            metadata: {
              assignmentId: assignment.id,
              officerId: parsed.officerId,
              departmentId: parsed.departmentId,
            },
          });

        const officerChanged = previousOfficerId !== parsed.officerId;
        const isReassignment = Boolean(previousOfficerId && officerChanged);
        const officerEventType = isReassignment
          ? "COMPLAINT_REASSIGNED"
          : "COMPLAINT_ASSIGNED_TO_OFFICER";

        const officerPrep = officerChanged
          ? await this.notificationDispatcher.prepareInTransaction(tx, {
              userId: parsed.officerId,
              complaintId: complaint.id,
              complaintNumber: complaint.complaintNumber,
              eventType: officerEventType,
              eventKey: `${officerEventType}:${assignment.id}:${parsed.officerId}`,
              title: isReassignment
                ? `Complaint ${complaint.complaintNumber} Reassigned to You`
                : `New Complaint Assigned: ${complaint.complaintNumber}`,
              message: isReassignment
                ? `Complaint "${complaint.title}" has been reassigned to you for resolution.`
                : `Complaint "${complaint.title}" has been assigned to you for review and action.`,
              channels: ["IN_APP", "EMAIL"],
              metadata: {
                assignmentId: assignment.id,
                departmentId: parsed.departmentId,
                priority: complaint.priority,
                reassigned: isReassignment,
              },
            })
          : { outcomes: [], pendingEmails: [] };

        await this.auditService.record(
          {
            actorId: parsed.assignedById,
            action: "COMPLAINT_ASSIGNED",
            entityType: "Complaint",
            entityId: complaint.id,
            newData: {
              officerId: parsed.officerId,
              departmentId: parsed.departmentId,
              reassigned: isReassignment,
            },
          },
          tx
        );

        return {
          complaint: updatedComplaint,
          assignment,
          pendingEmails: [
            ...citizenPrep.pendingEmails,
            ...officerPrep.pendingEmails,
          ],
        };
      },
      this.db,
      "ComplaintAssignment"
    );

    await this.dispatchPostCommitEmailsSafely(
      txResult.pendingEmails,
      txResult.complaint.id
    );

    return {
      complaint: txResult.complaint,
      assignment: txResult.assignment,
    };
  }

  private async dispatchPostCommitEmailsSafely(
    pendingEmails: PreparedEmailDispatch[],
    complaintId: string
  ): Promise<void> {
    if (pendingEmails.length === 0) {
      return;
    }
    try {
      await this.notificationDispatcher.dispatchPendingEmails(pendingEmails);
    } catch (error) {
      complaintLogger.warn("Post-commit email dispatch failed without impacting complaint operation", {
        complaintId,
        error,
      });
    }
  }

  async addMedia(input: AddComplaintMediaInput) {
    const parsed = addMediaSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.complaintMedia.create({
          data: {
            ...(parsed.id ? { id: parsed.id } : {}),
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
            assignedOfficer: {
              select: {
                id: true,
                fullName: true,
                officerProfile: {
                  select: {
                    designation: true,
                    jurisdictionLevel: true,
                    employeeCode: true,
                  },
                },
              },
            },
            media: { orderBy: { createdAt: "asc" } },
            statusHistory: {
              orderBy: { changedAt: "asc" },
              include: {
                changedBy: { select: { id: true, fullName: true, role: true } },
              },
            },
            comments: {
              orderBy: { createdAt: "asc" },
              include: {
                author: { select: { id: true, fullName: true, role: true } },
              },
            },
            feedback: true,
            aiAnalyses: { orderBy: { analyzedAt: "desc" } },
            aiRecommendations: {
              orderBy: { createdAt: "desc" },
              include: {
                recommendedDepartment: {
                  select: { id: true, code: true, name: true },
                },
              },
            },
            duplicateChecksAsSource: {
              orderBy: { similarityScore: "desc" },
              include: {
                duplicateComplaint: {
                  select: {
                    id: true,
                    complaintNumber: true,
                    title: true,
                    status: true,
                    submittedAt: true,
                  },
                },
              },
            },
          },
        }),
      "Complaint"
    );

    if (!complaint) {
      throw new NotFoundError("Complaint");
    }

    return complaint;
  }

  /**
   * Fetches a complaint while strictly enforcing ownership and RBAC authorization.
   */
  async getForViewer(complaintId: string, viewer: ComplaintViewer) {
    const complaint = await this.getById(complaintId);

    if (viewer.role === "CITIZEN") {
      if (complaint.citizenId !== viewer.id) {
        throw new AuthorizationError(
          "You are not authorized to view another citizen's complaint."
        );
      }

      return {
        ...complaint,
        comments: complaint.comments.filter((c) => !c.isInternal),
        aiAnalyses: complaint.aiAnalyses.map((entry) => ({
          ...entry,
          rawPayload: null,
        })),
        aiRecommendations: [],
      };
    }

    if (viewer.role === "OFFICER") {
      if (complaint.assignedOfficerId !== viewer.id) {
        const officerMembership = complaint.departmentId
          ? await executeDbOperation(
              () =>
                this.db.departmentOfficer.findFirst({
                  where: {
                    departmentId: complaint.departmentId!,
                    isActive: true,
                    officerProfile: { userId: viewer.id },
                  },
                }),
              "DepartmentOfficer"
            )
          : null;

        if (!officerMembership) {
          throw new AuthorizationError(
            "You are not authorized to access complaints outside your assigned department."
          );
        }
      }
    }

    return complaint;
  }

  async getMediaForViewer(
    complaintId: string,
    mediaId: string,
    viewer: ComplaintViewer
  ) {
    await this.getForViewer(complaintId, viewer);

    const media = await executeDbOperation(
      () =>
        this.db.complaintMedia.findFirst({
          where: { id: mediaId, complaintId },
        }),
      "ComplaintMedia"
    );

    if (!media) {
      throw new NotFoundError("ComplaintMedia");
    }

    return media;
  }

  async list(filters: ComplaintFilterParams = {}) {
    const { page, pageSize, skip, take } = resolvePaginationParams(filters);
    const trimmedSearch = filters.search?.trim();

    const where: Prisma.ComplaintWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.priority ? { priority: filters.priority } : {}),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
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
      ...(trimmedSearch
        ? {
            OR: [
              { complaintNumber: { contains: trimmedSearch, mode: "insensitive" } },
              { title: { contains: trimmedSearch, mode: "insensitive" } },
            ],
          }
        : {}),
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
              ward: { select: { id: true, code: true, name: true } },
              assignedOfficer: { select: { id: true, fullName: true } },
              _count: { select: { media: true, statusHistory: true } },
            },
          }),
          this.db.complaint.count({ where }),
        ]),
      "Complaint"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }
}
