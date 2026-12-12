import { z } from "zod";
import type {
  ComplaintPriority,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, type DbClient } from "@/lib";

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

export type RecordAIAnalysisInput = z.input<typeof recordAnalysisSchema>;
export type RecordDuplicateInput = z.input<typeof recordDuplicateSchema>;
export type CreateAIRecommendationInput = z.input<typeof createRecommendationSchema>;

export class AIAnalysisService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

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
}
