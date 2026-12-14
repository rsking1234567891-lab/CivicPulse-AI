import { z } from "zod";
import { canTransitionComplaintStatus } from "@/features/complaints";
import { hasPermission } from "@/features/authentication";
import type {
  ComplaintPriority,
  ComplaintStatus,
  Prisma,
  PrismaClient,
  UserRole,
} from "@/generated/prisma/client";
import {
  AppError,
  AuthorizationError,
  createModuleLogger,
  executeDbOperation,
  getPrismaClient,
  NotFoundError,
  ValidationError,
  withTransaction,
  type DbClient,
} from "@/lib";
import {
  loadActiveCivicTaxonomy,
  safeTriageComplaint,
  validateTaxonomyGrounding,
  type AiTriageInput,
  type AiTriageProvider,
  type AiTriageResult,
  type GeminiAiProviderOptions,
  type SafeAiTriageOutcome,
} from "@/services/ai";
import {
  NotificationDispatcher,
  type PreparedEmailDispatch,
} from "@/services/notifications";
import type { ComplaintStatus as DomainComplaintStatus } from "@/types";
import { AuditService } from "./audit.service";

const aiBackendLogger = createModuleLogger("services.backend.ai-analysis");

const recordAnalysisSchema = z.object({
  complaintId: z.string().min(1),
  provider: z.string().trim().min(1).max(64),
  modelName: z.string().trim().min(1).max(120),
  predictedCategoryCode: z.string().trim().optional(),
  predictedDepartmentCode: z.string().trim().optional(),
  predictedPriority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  confidenceScore: z.number().min(0).max(1),
  sentimentScore: z.number().min(-1).max(1).optional(),
  summary: z.string().trim().min(1).max(2000),
  keywords: z.array(z.string().trim().min(1)).max(25).default([]),
  rawPayload: z.record(z.string(), z.unknown()).optional(),
});

const recordDuplicateSchema = z.object({
  sourceComplaintId: z.string().min(1),
  duplicateComplaintId: z.string().min(1),
  similarityScore: z.number().min(0).max(1),
  detectionMethod: z.string().trim().min(2).max(64).default("SEMANTIC_GEO"),
});

const createRecommendationSchema = z.object({
  complaintId: z.string().min(1),
  recommendedDepartmentId: z.string().min(1).optional(),
  recommendedPriority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  suggestedAction: z.string().trim().min(3).max(1000),
  confidenceScore: z.number().min(0).max(1),
});

const suggestDraftTriageSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(160),
  description: z
    .string()
    .trim()
    .min(15, "Description must be at least 15 characters")
    .max(4000),
  categoryHint: z.string().trim().max(100).optional(),
  stateCode: z.string().trim().max(16).optional(),
  districtCode: z.string().trim().max(48).optional(),
  addressLine: z.string().trim().max(300).optional(),
});

const reviewRecommendationSchema = z.object({
  complaintId: z.string().min(1),
  recommendationId: z.string().min(1),
  decision: z.enum(["ACCEPT", "REJECT"]),
  reviewerId: z.string().min(1),
  reviewerRole: z.enum(["CITIZEN", "OFFICER", "ADMIN", "SUPER_ADMIN"]),
  applyDepartment: z.boolean().default(true),
  applyPriority: z.boolean().default(true),
  notes: z.string().trim().max(1000).optional(),
});

export type RecordAIAnalysisInput = z.input<typeof recordAnalysisSchema>;
export type RecordDuplicateInput = z.input<typeof recordDuplicateSchema>;
export type CreateAIRecommendationInput = z.input<typeof createRecommendationSchema>;
export type SuggestDraftTriageInput = z.input<typeof suggestDraftTriageSchema>;
export type ReviewRecommendationInput = z.input<typeof reviewRecommendationSchema>;

export interface AIViewerContext {
  id: string;
  role: UserRole;
}

export interface AnalyzeComplaintOptions {
  triggeredById?: string;
  viewer?: AIViewerContext;
  provider?: AiTriageProvider | null;
  providerOptions?: GeminiAiProviderOptions;
}

export interface SuggestDraftTriageOptions {
  provider?: AiTriageProvider | null;
  providerOptions?: GeminiAiProviderOptions;
}

export type AnalyzeComplaintOutcome =
  | {
      analyzed: true;
      status: "completed";
      analysis: Awaited<ReturnType<AIAnalysisService["recordAnalysis"]>>;
      recommendation: Awaited<ReturnType<AIAnalysisService["createRecommendation"]>>;
    }
  | {
      analyzed: false;
      status: "disabled" | "unavailable";
      code: string;
      message: string;
    };

export type DraftTriageOutcome =
  | {
      available: true;
      status: "completed";
      suggestion: AiTriageResult & {
        suggestedCategoryName?: string;
        suggestedDepartmentName?: string;
      };
    }
  | {
      available: false;
      status: "disabled" | "unavailable";
      code: string;
      message: string;
    };

export interface AIAnalysisServiceOptions {
  notificationDispatcher?: NotificationDispatcher;
}

export class AIAnalysisService {
  private readonly auditService: AuditService;
  private readonly notificationDispatcher: NotificationDispatcher;

  constructor(
    private readonly db: PrismaClient = getPrismaClient(),
    options: AIAnalysisServiceOptions = {}
  ) {
    this.auditService = new AuditService(db);
    this.notificationDispatcher =
      options.notificationDispatcher ?? new NotificationDispatcher(db);
  }

  async recordAnalysis(input: RecordAIAnalysisInput, client: DbClient = this.db) {
    const parsed = recordAnalysisSchema.parse(input);
    return executeDbOperation(
      () =>
        client.aIAnalysis.create({
          data: {
            complaintId: parsed.complaintId,
            provider: parsed.provider,
            modelName: parsed.modelName,
            predictedCategoryCode: parsed.predictedCategoryCode,
            predictedDepartmentCode: parsed.predictedDepartmentCode,
            predictedPriority: parsed.predictedPriority as ComplaintPriority | undefined,
            confidenceScore: parsed.confidenceScore,
            sentimentScore: parsed.sentimentScore,
            summary: parsed.summary,
            keywords: parsed.keywords,
            rawPayload: parsed.rawPayload as Prisma.InputJsonValue | undefined,
          },
        }),
      "AIAnalysis"
    );
  }

  async recordDuplicateMatch(input: RecordDuplicateInput) {
    const parsed = recordDuplicateSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.duplicateComplaint.create({
          data: parsed,
        }),
      "DuplicateComplaint"
    );
  }

  async reviewDuplicateMatch(
    duplicateRecordId: string,
    isConfirmed: boolean,
    reviewedById: string
  ) {
    return executeDbOperation(
      () =>
        this.db.duplicateComplaint.update({
          where: { id: duplicateRecordId },
          data: { isConfirmed, reviewedById },
        }),
      "DuplicateComplaint"
    );
  }

  async createRecommendation(
    input: CreateAIRecommendationInput,
    client: DbClient = this.db
  ) {
    const parsed = createRecommendationSchema.parse(input);
    return executeDbOperation(
      () =>
        client.aIRecommendation.create({
          data: {
            complaintId: parsed.complaintId,
            recommendedDepartmentId: parsed.recommendedDepartmentId,
            recommendedPriority: parsed.recommendedPriority as ComplaintPriority | undefined,
            suggestedAction: parsed.suggestedAction,
            confidenceScore: parsed.confidenceScore,
          },
        }),
      "AIRecommendation"
    );
  }

  async listByComplaint(complaintId: string) {
    return executeDbOperation(
      () =>
        Promise.all([
          this.db.aIAnalysis.findMany({
            where: { complaintId },
            orderBy: { analyzedAt: "desc" },
          }),
          this.db.aIRecommendation.findMany({
            where: { complaintId },
            orderBy: { createdAt: "desc" },
            include: { recommendedDepartment: true },
          }),
          this.db.duplicateComplaint.findMany({
            where: { sourceComplaintId: complaintId },
            include: {
              duplicateComplaint: {
                select: { id: true, complaintNumber: true, title: true, status: true },
              },
            },
          }),
        ]),
      "AIAnalysis"
    );
  }

  /**
   * Loads a stored complaint from PostgreSQL, grounds triage against active
   * ComplaintCategory and Department records, persists AIAnalysis & AIRecommendation,
   * and records an AuditLog entry without ever modifying complaint status, priority,
   * or department automatically.
   */
  async analyzeComplaint(
    complaintId: string,
    options: AnalyzeComplaintOptions = {}
  ): Promise<AnalyzeComplaintOutcome> {
    if (!complaintId || !complaintId.trim()) {
      throw new ValidationError("Complaint ID is required for AI analysis.");
    }

    const complaint = await executeDbOperation(
      () =>
        this.db.complaint.findUnique({
          where: { id: complaintId },
          include: {
            category: { select: { code: true, name: true } },
            state: { select: { code: true, name: true } },
            district: { select: { code: true, name: true } },
            locality: { select: { name: true } },
          },
        }),
      "Complaint"
    );

    if (!complaint) {
      throw new NotFoundError("Complaint");
    }

    if (options.viewer) {
      await this.assertCanRunComplaintAnalysis(complaint, options.viewer);
    }

    const taxonomy = await loadActiveCivicTaxonomy(this.db);
    validateTaxonomyGrounding(taxonomy);

    const triageInput: AiTriageInput = {
      title: complaint.title,
      description: complaint.description,
      categoryHint: complaint.category.name,
      stateCode: complaint.state.code,
      stateName: complaint.state.name,
      districtCode: complaint.district.code,
      districtName: complaint.district.name,
      localityName: complaint.locality?.name,
      addressLine: complaint.addressLine ?? undefined,
      taxonomy,
    };

    const outcome = await this.executeSafeTriage(triageInput, options);
    if (outcome.status !== "ok") {
      return {
        analyzed: false,
        status: outcome.status,
        code: outcome.status === "disabled" ? "AI_DISABLED" : outcome.code,
        message:
          outcome.status === "disabled" ? outcome.reason : outcome.message,
      };
    }

    const result = outcome.result;

    const { analysis, recommendation } = await withTransaction(
      async (tx) => {
        const recommendedDepartment = await tx.department.findUnique({
          where: { code: result.suggestedDepartmentCode },
          select: { id: true, isActive: true },
        });

        if (!recommendedDepartment || !recommendedDepartment.isActive) {
          throw new ValidationError(
            "AI predicted an inactive or unknown department code."
          );
        }

        const savedAnalysis = await this.recordAnalysis(
          {
            complaintId: complaint.id,
            provider: result.provider,
            modelName: result.modelName,
            predictedCategoryCode: result.suggestedCategoryCode,
            predictedDepartmentCode: result.suggestedDepartmentCode,
            predictedPriority: result.suggestedPriority,
            confidenceScore: result.confidenceScore,
            sentimentScore: result.sentimentScore,
            summary: result.summary,
            keywords: result.keywords,
            rawPayload: result.rawResponse,
          },
          tx
        );

        const savedRecommendation = await this.createRecommendation(
          {
            complaintId: complaint.id,
            recommendedDepartmentId: recommendedDepartment.id,
            recommendedPriority: result.suggestedPriority,
            suggestedAction: result.suggestedAction,
            confidenceScore: result.confidenceScore,
          },
          tx
        );

        await this.auditService.record(
          {
            actorId: options.triggeredById ?? options.viewer?.id,
            action: "COMPLAINT_AI_ANALYZED",
            entityType: "Complaint",
            entityId: complaint.id,
            newData: {
              analysisId: savedAnalysis.id,
              recommendationId: savedRecommendation.id,
              provider: result.provider,
              modelName: result.modelName,
              predictedCategoryCode: result.suggestedCategoryCode,
              predictedDepartmentCode: result.suggestedDepartmentCode,
              predictedPriority: result.suggestedPriority,
              confidenceScore: result.confidenceScore,
            },
          },
          tx
        );

        return {
          analysis: savedAnalysis,
          recommendation: savedRecommendation,
        };
      },
      this.db,
      "AIAnalysis"
    );

    return {
      analyzed: true,
      status: "completed",
      analysis,
      recommendation,
    };
  }

  /**
   * Produces advisory category, department, and priority predictions for a draft
   * complaint before submission without writing anything to the database.
   */
  async suggestDraftTriage(
    input: SuggestDraftTriageInput,
    options: SuggestDraftTriageOptions = {}
  ): Promise<DraftTriageOutcome> {
    const parsed = suggestDraftTriageSchema.parse(input);
    const taxonomy = await loadActiveCivicTaxonomy(this.db);
    validateTaxonomyGrounding(taxonomy);

    const outcome = await this.executeSafeTriage(
      {
        title: parsed.title,
        description: parsed.description,
        categoryHint: parsed.categoryHint,
        stateCode: parsed.stateCode,
        districtCode: parsed.districtCode,
        addressLine: parsed.addressLine,
        taxonomy,
      },
      options
    );

    if (outcome.status !== "ok") {
      return {
        available: false,
        status: outcome.status,
        code: outcome.status === "disabled" ? "AI_DISABLED" : outcome.code,
        message:
          outcome.status === "disabled" ? outcome.reason : outcome.message,
      };
    }

    const matchedCategory = taxonomy.categories.find(
      (cat) => cat.code === outcome.result.suggestedCategoryCode
    );
    const matchedDepartment = taxonomy.departments.find(
      (dept) => dept.code === outcome.result.suggestedDepartmentCode
    );

    return {
      available: true,
      status: "completed",
      suggestion: {
        ...outcome.result,
        suggestedCategoryName: matchedCategory?.name,
        suggestedDepartmentName: matchedDepartment?.name,
      },
    };
  }

  /**
   * Enforces Admin/Super Admin authorization to accept or reject an AIRecommendation.
   * Accepted recommendations apply approved department/priority updates and record
   * both an AuditLog and ComplaintStatusHistory when status transitions.
   */
  async reviewRecommendation(input: ReviewRecommendationInput) {
    const parsed = reviewRecommendationSchema.parse(input);

    if (!hasPermission(parsed.reviewerRole, "complaint:assign")) {
      throw new AuthorizationError(
        "Only authorized administrators can accept or reject AI recommendations."
      );
    }

    const txResult = await withTransaction(
      async (tx) => {
        const reviewer = await tx.user.findUnique({
          where: { id: parsed.reviewerId },
          select: { id: true, role: true, isActive: true, fullName: true },
        });

        if (
          !reviewer ||
          !reviewer.isActive ||
          !hasPermission(reviewer.role as UserRole, "complaint:assign")
        ) {
          throw new AuthorizationError(
            "Reviewer account is not active or lacks administrative triage permission."
          );
        }

        const recommendation = await tx.aIRecommendation.findFirst({
          where: {
            id: parsed.recommendationId,
            complaintId: parsed.complaintId,
          },
          include: {
            complaint: true,
            recommendedDepartment: true,
          },
        });

        if (!recommendation) {
          throw new NotFoundError("AIRecommendation");
        }

        if (recommendation.isAccepted !== null) {
          throw new ValidationError(
            "This AI recommendation has already been reviewed."
          );
        }

        const complaint = recommendation.complaint;

        if (parsed.decision === "REJECT") {
          const updatedRecommendation = await tx.aIRecommendation.update({
            where: { id: recommendation.id },
            data: { isAccepted: false },
          });

          await this.auditService.record(
            {
              actorId: reviewer.id,
              action: "AI_RECOMMENDATION_REJECTED",
              entityType: "AIRecommendation",
              entityId: recommendation.id,
              previousData: { isAccepted: null },
              newData: {
                complaintId: complaint.id,
                isAccepted: false,
                notes: parsed.notes,
              },
            },
            tx
          );

          return {
            result: {
              recommendation: updatedRecommendation,
              complaint,
              appliedChanges: {
                departmentChanged: false,
                priorityChanged: false,
                statusChanged: false,
              },
            },
            pendingEmails: [] as PreparedEmailDispatch[],
          };
        }

        if (complaint.status === "REJECTED") {
          throw new ValidationError(
            "Cannot accept an AI recommendation for a rejected complaint."
          );
        }

        let targetDepartmentId = complaint.departmentId;
        if (parsed.applyDepartment && recommendation.recommendedDepartmentId) {
          if (
            !recommendation.recommendedDepartment ||
            !recommendation.recommendedDepartment.isActive
          ) {
            throw new ValidationError(
              "Recommended department is no longer active."
            );
          }
          targetDepartmentId = recommendation.recommendedDepartmentId;
        }

        let targetPriority = complaint.priority;
        if (parsed.applyPriority && recommendation.recommendedPriority) {
          targetPriority = recommendation.recommendedPriority;
        }

        const departmentChanged = targetDepartmentId !== complaint.departmentId;
        const priorityChanged = targetPriority !== complaint.priority;

        const canMoveToUnderReview =
          (complaint.status === "SUBMITTED" ||
            complaint.status === "UNDER_VERIFICATION") &&
          canTransitionComplaintStatus(
            complaint.status as DomainComplaintStatus,
            "UNDER_REVIEW"
          );

        const targetStatus: ComplaintStatus = canMoveToUnderReview
          ? "UNDER_REVIEW"
          : complaint.status;
        const statusChanged = targetStatus !== complaint.status;

        const updatedRecommendation = await tx.aIRecommendation.update({
          where: { id: recommendation.id },
          data: { isAccepted: true },
        });

        const updatedComplaint = await tx.complaint.update({
          where: { id: complaint.id },
          data: {
            ...(departmentChanged ? { departmentId: targetDepartmentId } : {}),
            ...(priorityChanged ? { priority: targetPriority } : {}),
            ...(statusChanged ? { status: targetStatus } : {}),
          },
        });

        if (statusChanged || departmentChanged || priorityChanged) {
          await tx.complaintStatusHistory.create({
            data: {
              complaintId: complaint.id,
              changedById: reviewer.id,
              previousStatus: complaint.status,
              newStatus: targetStatus,
              reason:
                parsed.notes ??
                "Admin accepted AI triage recommendation",
              metadata: {
                source: "AI_RECOMMENDATION_ACCEPTED",
                recommendationId: recommendation.id,
                departmentChanged,
                previousDepartmentId: complaint.departmentId,
                newDepartmentId: targetDepartmentId,
                priorityChanged,
                previousPriority: complaint.priority,
                newPriority: targetPriority,
              } as Prisma.InputJsonValue,
            },
          });
        }

        await this.auditService.record(
          {
            actorId: reviewer.id,
            action: "AI_RECOMMENDATION_ACCEPTED",
            entityType: "AIRecommendation",
            entityId: recommendation.id,
            previousData: {
              isAccepted: null,
              departmentId: complaint.departmentId,
              priority: complaint.priority,
              status: complaint.status,
            },
            newData: {
              complaintId: complaint.id,
              isAccepted: true,
              departmentId: targetDepartmentId,
              priority: targetPriority,
              status: targetStatus,
              notes: parsed.notes,
            },
          },
          tx
        );

        const pendingEmails: PreparedEmailDispatch[] = [];

        if (statusChanged || priorityChanged || departmentChanged) {
          const citizenEventType = statusChanged
            ? "COMPLAINT_STATUS_CHANGED"
            : "COMPLAINT_PRIORITY_CHANGED";
          const citizenPrep =
            await this.notificationDispatcher.prepareInTransaction(tx, {
              userId: complaint.citizenId,
              complaintId: complaint.id,
              complaintNumber: complaint.complaintNumber,
              eventType: citizenEventType,
              eventKey: `AI_RECOMMENDATION_CITIZEN:${recommendation.id}:${complaint.citizenId}`,
              title: statusChanged
                ? `Complaint ${complaint.complaintNumber} Reviewed`
                : `Complaint ${complaint.complaintNumber} Updated`,
              message: `Administrative review updated your complaint${
                priorityChanged ? ` priority to ${targetPriority}` : ""
              }${statusChanged ? ` status to ${targetStatus}` : ""}.`,
              channels: ["IN_APP", "EMAIL"],
              metadata: {
                recommendationId: recommendation.id,
                departmentChanged,
                priorityChanged,
                statusChanged,
              },
            });
          pendingEmails.push(...citizenPrep.pendingEmails);
        }

        if (priorityChanged && complaint.assignedOfficerId) {
          const officerPrep =
            await this.notificationDispatcher.prepareInTransaction(tx, {
              userId: complaint.assignedOfficerId,
              complaintId: complaint.id,
              complaintNumber: complaint.complaintNumber,
              eventType: "COMPLAINT_PRIORITY_CHANGED",
              eventKey: `AI_RECOMMENDATION_OFFICER:${recommendation.id}:${complaint.assignedOfficerId}`,
              title: `Priority Updated for ${complaint.complaintNumber}`,
              message: `Assigned complaint priority was updated from ${complaint.priority} to ${targetPriority}.`,
              channels: ["IN_APP", "EMAIL"],
              metadata: {
                recommendationId: recommendation.id,
                previousPriority: complaint.priority,
                newPriority: targetPriority,
              },
            });
          pendingEmails.push(...officerPrep.pendingEmails);
        }

        return {
          result: {
            recommendation: updatedRecommendation,
            complaint: updatedComplaint,
            appliedChanges: {
              departmentChanged,
              priorityChanged,
              statusChanged,
            },
          },
          pendingEmails,
        };
      },
      this.db,
      "AIRecommendation"
    );

    if (txResult.pendingEmails.length > 0) {
      try {
        await this.notificationDispatcher.dispatchPendingEmails(
          txResult.pendingEmails
        );
      } catch (error) {
        aiBackendLogger.warn(
          "Post-commit recommendation notification email dispatch failed",
          {
            complaintId: txResult.result.complaint.id,
            error,
          }
        );
      }
    }

    return txResult.result;
  }

  private async assertCanRunComplaintAnalysis(
    complaint: {
      assignedOfficerId: string | null;
      departmentId: string | null;
    },
    viewer: AIViewerContext
  ): Promise<void> {
    const canAssign = hasPermission(viewer.role, "complaint:assign");
    const canResolve = hasPermission(viewer.role, "complaint:resolve");

    if (!canAssign && !canResolve) {
      throw new AuthorizationError(
        "You do not have permission to trigger AI complaint analysis."
      );
    }

    const dbUser = await executeDbOperation(
      () =>
        this.db.user.findUnique({
          where: { id: viewer.id },
          select: { id: true, role: true, isActive: true },
        }),
      "User"
    );

    if (!dbUser || !dbUser.isActive) {
      throw new AuthorizationError("Active user account is required.");
    }

    const actualRole = dbUser.role as UserRole;
    if (
      !hasPermission(actualRole, "complaint:assign") &&
      !hasPermission(actualRole, "complaint:resolve")
    ) {
      throw new AuthorizationError(
        "Your account role does not permit AI complaint analysis."
      );
    }

    if (actualRole === "OFFICER" && complaint.assignedOfficerId !== viewer.id) {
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
          "Officers may only run AI analysis on complaints in their assigned department."
        );
      }
    }
  }

  private async executeSafeTriage(
    triageInput: AiTriageInput,
    options: {
      provider?: AiTriageProvider | null;
      providerOptions?: GeminiAiProviderOptions;
    }
  ): Promise<SafeAiTriageOutcome> {
    if (options.provider === undefined) {
      return safeTriageComplaint(triageInput, options.providerOptions);
    }

    if (options.provider === null) {
      return {
        status: "disabled",
        reason: "AI provider is disabled.",
      };
    }

    try {
      const result = await options.provider.triageComplaint(triageInput);
      return { status: "ok", result };
    } catch (error) {
      if (error instanceof AppError) {
        return {
          status: "unavailable",
          code: error.code,
          message: error.message,
        };
      }

      aiBackendLogger.warn("Injected AI provider failed during triage", { error });
      return {
        status: "unavailable",
        code: "EXTERNAL_SERVICE_ERROR",
        message: "AI triage provider failed to analyze the complaint.",
      };
    }
  }
}
