import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createPaginatedResult, executeDbOperation, getPrismaClient, resolvePaginationParams, type DbClient } from "@/lib";
import type { PaginatedResult, PaginationParams } from "@/types";

const recordAuditSchema = z.object({
  actorId: z.string().min(1).optional(),
  action: z.string().trim().min(2).max(120),
  entityType: z.string().trim().min(2).max(80),
  entityId: z.string().trim().min(1).max(120),
  ipAddress: z.string().trim().max(64).optional(),
  userAgent: z.string().trim().max(500).optional(),
  requestId: z.string().trim().max(120).optional(),
  previousData: z.unknown().optional(),
  newData: z.unknown().optional(),
});

export type RecordAuditInput = z.infer<typeof recordAuditSchema>;

export class AuditService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async record(input: RecordAuditInput, client: DbClient = this.db) {
    const parsed = recordAuditSchema.parse(input);
    return executeDbOperation(
      () =>
        client.auditLog.create({
          data: {
            actorId: parsed.actorId,
            action: parsed.action,
            entityType: parsed.entityType,
            entityId: parsed.entityId,
            ipAddress: parsed.ipAddress,
            userAgent: parsed.userAgent,
            requestId: parsed.requestId,
            previousData: parsed.previousData as Prisma.InputJsonValue | undefined,
            newData: parsed.newData as Prisma.InputJsonValue | undefined,
          },
        }),
      "AuditLog"
    );
  }

  async listByEntity(
    entityType: string,
    entityId: string,
    pagination?: Partial<PaginationParams>
  ): Promise<PaginatedResult<Awaited<ReturnType<PrismaClient["auditLog"]["findMany"]>>[number]>> {
    const { page, pageSize, skip, take } = resolvePaginationParams(pagination);
    const where = { entityType, entityId };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.auditLog.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip,
            take,
            include: {
              actor: {
                select: { id: true, fullName: true, role: true },
              },
            },
          }),
          this.db.auditLog.count({ where }),
        ]),
      "AuditLog"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }
}
