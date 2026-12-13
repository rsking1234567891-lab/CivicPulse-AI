import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { PaginatedResult, PaginationParams } from "@/types";
import { executeDbOperation } from "./db-errors";
import { getPrismaClient } from "./prisma";

export type DbClient = PrismaClient | Prisma.TransactionClient;

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function resolvePaginationParams(
  params?: Partial<PaginationParams>
): { page: number; pageSize: number; skip: number; take: number } {
  const rawPage = params?.page ?? 1;
  const rawPageSize = params?.pageSize ?? DEFAULT_PAGE_SIZE;

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1
      ? Math.min(Math.floor(rawPageSize), MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
  };
}

export function createPaginatedResult<T>(
  items: T[],
  totalItems: number,
  page: number,
  pageSize: number
): PaginatedResult<T> {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  return {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

/**
 * Runs work inside an atomic PostgreSQL transaction with normalized Prisma error handling.
 */
export async function withTransaction<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  client: PrismaClient = getPrismaClient(),
  entityName = "Transaction"
): Promise<T> {
  return executeDbOperation(
    () =>
      client.$transaction(
        async (tx) => {
          return fn(tx);
        },
        {
          maxWait: 10_000,
          timeout: 15_000,
        }
      ),
    entityName
  );
}

export function formatSequentialComplaintNumber(
  year: number,
  sequenceNumber: number
): string {
  return `CP-${year}-${String(sequenceNumber).padStart(6, "0")}`;
}

/**
 * Generates a deterministic, human-readable India-wide complaint ticket identifier.
 * Format: CP-YYYYMMDD-XXXXXX
 */
export function generateComplaintNumber(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const randomSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CP-${yyyy}${mm}${dd}-${randomSuffix}`;
}
