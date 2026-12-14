import crypto from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  AppError,
  AuthorizationError,
  ConfigurationError,
  ConflictError,
  createModuleLogger,
  getPrismaClient,
  getServerEnv,
  ValidationError,
  withTransaction,
} from "@/lib";
import { assertStrongPassword, hashPassword } from "@/lib/auth";
import { AuditService } from "./audit.service";

const bootstrapLogger = createModuleLogger("services.backend.bootstrap");

export const SUPER_ADMIN_BOOTSTRAP_LOCK_KEY = 72026001;

const bootstrapSuperAdminSchema = z
  .object({
    bootstrapSecret: z.string().min(1, "Bootstrap secret is required."),
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120),
    email: z.string().trim().email("Enter a valid official email address.").max(254),
    phone: z
      .string()
      .trim()
      .regex(
        /^(\+91)?[6-9][0-9]{9}$/,
        "Enter a valid 10-digit Indian mobile number."
      )
      .optional(),
    password: z.string().min(1, "Password is required.").max(128),
    preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
  })
  .strict();

export type BootstrapSuperAdminInput = z.input<typeof bootstrapSuperAdminSchema>;

export interface BootstrappedSuperAdminResult {
  user: {
    id: string;
    email: string;
    phone: string | null;
    fullName: string;
    role: "SUPER_ADMIN";
    isActive: boolean;
    isEmailVerified: boolean;
    preferredLanguage: string;
    createdAt: Date;
  };
  notificationPreference: {
    id: string;
    emailEnabled: boolean;
    smsEnabled: boolean;
    inAppEnabled: boolean;
    pushEnabled: boolean;
    digestFrequency: string;
  };
}

function normalizeIndianPhone(phone?: string): string | undefined {
  if (!phone) {
    return undefined;
  }
  const trimmed = phone.trim();
  return trimmed.startsWith("+91") ? trimmed : `+91${trimmed}`;
}

function constantTimeSecretEquals(expected: string, provided: string): boolean {
  const expectedDigest = crypto
    .createHash("sha256")
    .update(expected, "utf8")
    .digest();
  const providedDigest = crypto
    .createHash("sha256")
    .update(provided, "utf8")
    .digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

export class BootstrapService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  /**
   * Provisions the first active SUPER_ADMIN account atomically.
   * Protected by SUPER_ADMIN_BOOTSTRAP_SECRET, strict Argon2id password policy,
   * PostgreSQL transaction-scoped advisory locking, and an active SUPER_ADMIN existence check.
   */
  async bootstrapFirstSuperAdmin(
    input: BootstrapSuperAdminInput
  ): Promise<BootstrappedSuperAdminResult> {
    const parsedResult = bootstrapSuperAdminSchema.safeParse(input);
    if (!parsedResult.success) {
      throw new ValidationError(
        "Invalid SUPER_ADMIN bootstrap input.",
        parsedResult.error.issues.map((issue) => ({
          field: issue.path.join(".") || undefined,
          message: issue.message,
        }))
      );
    }

    const parsed = parsedResult.data;

    let configuredSecret: string | undefined;
    try {
      configuredSecret = getServerEnv().SUPER_ADMIN_BOOTSTRAP_SECRET?.trim();
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new ConfigurationError(
        "SUPER_ADMIN_BOOTSTRAP_SECRET configuration is invalid. It must be at least 32 characters."
      );
    }

    if (!configuredSecret || configuredSecret.length < 32) {
      throw new ConfigurationError(
        "SUPER_ADMIN_BOOTSTRAP_SECRET is not configured. Set a strong secret of at least 32 characters before running bootstrap."
      );
    }

    if (!constantTimeSecretEquals(configuredSecret, parsed.bootstrapSecret)) {
      bootstrapLogger.warn("Rejected SUPER_ADMIN bootstrap due to invalid secret");
      throw new AuthorizationError("Invalid SUPER_ADMIN bootstrap secret.");
    }

    assertStrongPassword(parsed.password);
    const passwordHash = await hashPassword(parsed.password);

    const normalizedEmail = parsed.email.toLowerCase();
    const normalizedPhone = normalizeIndianPhone(parsed.phone);
    const now = new Date();

    const result = await withTransaction(
      async (tx) => {
        // Acquire transaction-scoped PostgreSQL advisory lock to prevent concurrent bootstrap races.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${SUPER_ADMIN_BOOTSTRAP_LOCK_KEY} AS BIGINT))`;

        const existingActiveSuperAdmin = await tx.user.findFirst({
          where: {
            role: "SUPER_ADMIN",
            isActive: true,
          },
          select: { id: true },
        });

        if (existingActiveSuperAdmin) {
          throw new ConflictError(
            "An active SUPER_ADMIN account already exists. One-time bootstrap is disabled."
          );
        }

        const existingByEmail = await tx.user.findUnique({
          where: { email: normalizedEmail },
          select: { id: true },
        });
        if (existingByEmail) {
          throw new ConflictError(
            "An account with this email address already exists. Existing accounts cannot be elevated via bootstrap."
          );
        }

        if (normalizedPhone) {
          const existingByPhone = await tx.user.findUnique({
            where: { phone: normalizedPhone },
            select: { id: true },
          });
          if (existingByPhone) {
            throw new ConflictError(
              "An account with this mobile number already exists."
            );
          }
        }

        const createdUser = await tx.user.create({
          data: {
            email: normalizedEmail,
            phone: normalizedPhone,
            passwordHash,
            fullName: parsed.fullName,
            role: "SUPER_ADMIN",
            preferredLanguage: parsed.preferredLanguage,
            isActive: true,
            isEmailVerified: true,
            emailVerifiedAt: now,
            passwordUpdatedAt: now,
          },
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            role: true,
            isActive: true,
            isEmailVerified: true,
            preferredLanguage: true,
            createdAt: true,
          },
        });

        const preference = await tx.notificationPreference.create({
          data: {
            userId: createdUser.id,
          },
          select: {
            id: true,
            emailEnabled: true,
            smsEnabled: true,
            inAppEnabled: true,
            pushEnabled: true,
            digestFrequency: true,
          },
        });

        await this.auditService.record(
          {
            actorId: createdUser.id,
            action: "SUPER_ADMIN_BOOTSTRAPPED",
            entityType: "User",
            entityId: createdUser.id,
            newData: {
              email: createdUser.email,
              role: createdUser.role,
              isActive: createdUser.isActive,
              isEmailVerified: createdUser.isEmailVerified,
              method: "CLI_BOOTSTRAP",
            },
          },
          tx
        );

        return {
          user: {
            ...createdUser,
            role: "SUPER_ADMIN" as const,
          },
          notificationPreference: preference,
        };
      },
      this.db,
      "User"
    );

    bootstrapLogger.info("First SUPER_ADMIN account bootstrapped successfully", {
      userId: result.user.id,
    });

    return result;
  }
}
