import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "./env";
import { ConfigurationError, ExternalServiceError } from "./errors";
import { createModuleLogger } from "./logger";

const dbLogger = createModuleLogger("lib.prisma");

const globalForPrisma = globalThis as unknown as {
  prismaPool?: Pool;
  prisma?: PrismaClient;
};

/**
 * Verifies whether DATABASE_URL is present in environment configuration.
 */
export function isDatabaseConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.DATABASE_URL);
}

function createPrismaClientInstance(): PrismaClient {
  const env = getServerEnv();
  if (!env.DATABASE_URL) {
    dbLogger.warn("Database client requested without DATABASE_URL configured");
    throw new ConfigurationError(
      "Database is not configured. Set DATABASE_URL in .env.local and run Prisma migrations."
    );
  }

  const pool =
    globalForPrisma.prismaPool ??
    new Pool({
      connectionString: env.DATABASE_URL,
      max: env.NODE_ENV === "production" ? 20 : 3,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 5_000,
    });

  if (env.NODE_ENV !== "production") {
    globalForPrisma.prismaPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/**
 * Returns the singleton PrismaClient wired with the PostgreSQL driver adapter.
 */
export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    const client = createPrismaClientInstance();
    if (process.env.NODE_ENV !== "production") {
      globalForPrisma.prisma = client;
    }
    return client;
  }

  return globalForPrisma.prisma;
}

/**
 * Allows injecting a configured PrismaClient (for testing or custom pools).
 */
export function registerPrismaClient(client: PrismaClient): PrismaClient {
  globalForPrisma.prisma = client;
  return client;
}

/**
 * Executes a lightweight PostgreSQL connectivity check (`SELECT 1`).
 */
export async function checkDatabaseConnection(): Promise<{
  connected: boolean;
  latencyMs?: number;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      connected: false,
      error: "DATABASE_URL is not configured.",
    };
  }

  const startedAt = Date.now();
  try {
    const client = getPrismaClient();
    await client.$queryRaw`SELECT 1`;
    return {
      connected: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database connection error";
    dbLogger.error("PostgreSQL connectivity check failed", { error });
    return {
      connected: false,
      error: message,
    };
  }
}

/**
 * Gracefully disconnects PrismaClient and underlying pg Pool.
 */
export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.prisma) {
    await globalForPrisma.prisma.$disconnect();
    globalForPrisma.prisma = undefined;
  }
  if (globalForPrisma.prismaPool) {
    await globalForPrisma.prismaPool.end();
    globalForPrisma.prismaPool = undefined;
  }
}

export function assertDatabaseReady(): PrismaClient {
  try {
    return getPrismaClient();
  } catch (error) {
    if (error instanceof ConfigurationError) {
      throw error;
    }
    throw new ExternalServiceError("PostgreSQL", error);
  }
}
