import type { PrismaClient } from "@/generated/prisma/client";
import { executeDbOperation } from "@/lib/db-errors";
import { RateLimitError } from "@/lib/errors";
import { getPrismaClient } from "@/lib/prisma";

export interface RateLimitOptions {
  key: string;
  maxAttempts: number;
  windowMs: number;
  blockDurationMs?: number;
}

/**
 * PostgreSQL-backed rate limiter for login brute-force protection and email resend throttling.
 */
export async function consumeRateLimit(
  options: RateLimitOptions,
  db: PrismaClient = getPrismaClient()
): Promise<{ remaining: number; resetAt: Date }> {
  const now = new Date();
  const blockMs = options.blockDurationMs ?? options.windowMs;

  return executeDbOperation(async () => {
    return db.$transaction(async (tx) => {
      const existing = await tx.authRateLimit.findUnique({
        where: { key: options.key },
      });

      if (existing?.blockedUntil && existing.blockedUntil > now) {
        throw new RateLimitError(
          "Too many attempts. Please wait before trying again."
        );
      }

      const windowExpired =
        !existing ||
        now.getTime() - existing.windowStart.getTime() >= options.windowMs;

      if (windowExpired) {
        await tx.authRateLimit.upsert({
          where: { key: options.key },
          create: {
            key: options.key,
            count: 1,
            windowStart: now,
            blockedUntil: null,
          },
          update: {
            count: 1,
            windowStart: now,
            blockedUntil: null,
          },
        });

        return {
          remaining: Math.max(0, options.maxAttempts - 1),
          resetAt: new Date(now.getTime() + options.windowMs),
        };
      }

      const nextCount = existing.count + 1;
      if (nextCount > options.maxAttempts) {
        await tx.authRateLimit.update({
          where: { key: options.key },
          data: {
            count: nextCount,
            blockedUntil: new Date(now.getTime() + blockMs),
          },
        });
        throw new RateLimitError(
          "Too many attempts. Please wait before trying again."
        );
      }

      await tx.authRateLimit.update({
        where: { key: options.key },
        data: { count: nextCount },
      });

      return {
        remaining: Math.max(0, options.maxAttempts - nextCount),
        resetAt: new Date(existing.windowStart.getTime() + options.windowMs),
      };
    });
  }, "AuthRateLimit");
}

export async function resetRateLimit(
  key: string,
  db: PrismaClient = getPrismaClient()
): Promise<void> {
  await executeDbOperation(
    () =>
      db.authRateLimit.deleteMany({
        where: { key },
      }),
    "AuthRateLimit"
  );
}
