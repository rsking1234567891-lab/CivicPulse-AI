import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  resolvePaginationParams,
  type DbClient,
} from "@/lib";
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

export interface AuditLogFilterParams extends Partial<PaginationParams> {
  action?: string;
  actorId?: string;
  entityType?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
}

export type RecordAuditInput = z.infer<typeof recordAuditSchema>;

const SENSITIVE_AUDIT_KEY_PATTERN =
  /(password|token|secret|api_?key|authorization|cookie|credential)/i;

function sanitizeAuditPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || depth > 5) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_AUDIT_KEY_PATTERN.test(key)) {
        clean[key] = "[REDACTED]";
      } else {
        clean[key] = sanitizeAuditPayload(entry, depth + 1);
      }
    }
    return clean;
  }
  return value;
}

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

  /**
   * Queries filtered AuditLog records for authorized administrators,
   * omitting actor PII/credentials and redacting any sensitive keys in JSON snapshots.
   */
  async listLogs(filters: AuditLogFilterParams = {}) {
    const { page, pageSize, skip, take } = resolvePaginationParams(filters);
    const createdAtFilter: Prisma.DateTimeFilter = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };

    const where: Prisma.AuditLogWhereInput = {
      ...(filters.action ? { action: filters.action.trim() } : {}),
      ...(filters.actorId ? { actorId: filters.actorId.trim() } : {}),
      ...(filters.entityType ? { entityType: filters.entityType.trim() } : {}),
      ...(filters.entityId ? { entityId: filters.entityId.trim() } : {}),
      ...(filters.from || filters.to ? { createdAt: createdAtFilter } : {}),
    };

    const [rows, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.auditLog.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip,
            take,
            select: {
              id: true,
              actorId: true,
              action: true,
              entityType: true,
              entityId: true,
              requestId: true,
              ipAddress: true,
              previousData: true,
              newData: true,
              createdAt: true,
              actor: {
                select: {
                  id: true,
                  fullName: true,
                  role: true,
                },
              },
            },
          }),
          this.db.auditLog.count({ where }),
        ]),
      "AuditLog"
    );

    const sanitizedItems = rows.map((row) => ({
      ...row,
      previousData: sanitizeAuditPayload(row.previousData),
      newData: sanitizeAuditPayload(row.newData),
    }));

    return createPaginatedResult(sanitizedItems, totalItems, page, pageSize);
  }
}
