import { z } from "zod";
import { hasPermission } from "@/features/authentication";
import type { Prisma, PrismaClient, UserRole } from "@/generated/prisma/client";
import {
  AuthorizationError,
  ConflictError,
  createModuleLogger,
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  getServerEnv,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
} from "@/lib";
import {
  assertStrongPassword,
  generateOpaqueToken,
  hashPassword,
  sendAuthEmail,
  type RequestMeta,
} from "@/lib/auth";
import type { PaginationParams } from "@/types";
import { AuditService } from "./audit.service";

const adminLogger = createModuleLogger("services.backend.admin-management");

const ADMIN_INVITE_SETUP_TTL_MS = 24 * 60 * 60 * 1000;

const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?[0-9]{10,15})$/, "Enter a valid 10-15 digit phone number");

const optionalCreatePhoneSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  phoneSchema.optional()
);

const optionalUpdatePhoneSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  phoneSchema.nullable().optional()
);

const createAdminSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120),
    email: z
      .string()
      .trim()
      .email("Enter a valid official email address.")
      .max(254),
    phone: optionalCreatePhoneSchema,
    password: z.string().min(8).max(128).optional(),
    preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
  })
  .strict();

const updateAdminSchema = z
  .object({
    adminUserId: z.string().trim().min(1, "Administrator ID is required."),
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120)
      .optional(),
    phone: optionalUpdatePhoneSchema,
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.fullName !== undefined ||
      data.phone !== undefined ||
      data.preferredLanguage !== undefined,
    {
      message:
        "Provide at least one editable field (fullName, phone, or preferredLanguage).",
    }
  );

const setAdminActiveStatusSchema = z
  .object({
    adminUserId: z.string().trim().min(1, "Administrator ID is required."),
    isActive: z.boolean(),
    reason: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().max(500).optional()
    ),
  })
  .strict();

const listAdminsFilterSchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    isActive: z.boolean().optional(),
    page: z.number().int().positive().optional(),
    pageSize: z.number().int().positive().max(100).optional(),
  })
  .strict();

export interface AdminActorContext {
  id: string;
  role: UserRole;
}

export interface AdminFilterParams extends Partial<PaginationParams> {
  search?: string;
  isActive?: boolean;
}

export type CreateAdminInput = z.input<typeof createAdminSchema>;
export type UpdateAdminInput = z.input<typeof updateAdminSchema>;
export type SetAdminActiveStatusInput = z.input<typeof setAdminActiveStatusSchema>;

const ADMIN_PUBLIC_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  preferredLanguage: true,
  isActive: true,
  isEmailVerified: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  passwordUpdatedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

function normalizePhone(phone: string | undefined | null): string | undefined {
  if (!phone) {
    return undefined;
  }
  const trimmed = phone.trim();
  if (/^[6-9][0-9]{9}$/.test(trimmed)) {
    return `+91${trimmed}`;
  }
  return trimmed;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export class AdminManagementService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  /**
   * Lists paginated ADMIN accounts with search and active status filters.
   * Strictly restricted to active SUPER_ADMIN actors and never returns credential hashes or tokens.
   */
  async listAdmins(filters: AdminFilterParams = {}, actor: AdminActorContext) {
    await this.assertCanManageAdmins(actor);
    const parsedFilters = listAdminsFilterSchema.parse(filters);
    const { page, pageSize, skip, take } = resolvePaginationParams(parsedFilters);
    const trimmedSearch = parsedFilters.search?.trim();

    const where: Prisma.UserWhereInput = {
      role: "ADMIN",
      ...(parsedFilters.isActive !== undefined
        ? { isActive: parsedFilters.isActive }
        : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { fullName: { contains: trimmedSearch, mode: "insensitive" } },
              { email: { contains: trimmedSearch, mode: "insensitive" } },
              { phone: { contains: trimmedSearch, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.user.findMany({
            where,
            orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
            skip,
            take,
            select: ADMIN_PUBLIC_SELECT,
          }),
          this.db.user.count({ where }),
        ]),
      "User"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }

  /**
   * Retrieves a single ADMIN account by ID.
   * Returns NotFoundError for missing or non-ADMIN accounts (including SUPER_ADMIN, OFFICER, CITIZEN).
   */
  async getAdminById(adminUserId: string, actor: AdminActorContext) {
    await this.assertCanManageAdmins(actor);
    const trimmedId = adminUserId.trim();
    if (!trimmedId) {
      throw new ValidationError("Administrator ID is required.");
    }

    const admin = await executeDbOperation(
      () =>
        this.db.user.findFirst({
          where: { id: trimmedId, role: "ADMIN" },
          select: ADMIN_PUBLIC_SELECT,
        }),
      "User"
    );

    if (!admin) {
      throw new NotFoundError("Admin");
    }

    return admin;
  }

  /**
   * Creates a new ADMIN account.
   * Strictly server-enforces role = "ADMIN" and defaults to one-time password setup invitation delivery
   * after the database transaction commits. Never returns or logs raw invitation tokens.
   */
  async createAdmin(
    input: CreateAdminInput,
    actor: AdminActorContext,
    meta: Partial<RequestMeta> = {}
  ) {
    await this.assertCanManageAdmins(actor);
    const parsed = createAdminSchema.parse(input);

    const normalizedEmail = parsed.email.toLowerCase();
    const normalizedPhone = normalizePhone(parsed.phone);

    let passwordHash: string | null = null;
    if (parsed.password !== undefined) {
      assertStrongPassword(parsed.password);
      passwordHash = await hashPassword(parsed.password);
    }

    const invitationToken = passwordHash ? null : generateOpaqueToken(32);
    const setupInvitationExpiresAt = invitationToken
      ? new Date(Date.now() + ADMIN_INVITE_SETUP_TTL_MS)
      : null;

    const createdAdmin = await withTransaction(
      async (tx) => {
        const [existingEmail, existingPhone] = await Promise.all([
          tx.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
          }),
          normalizedPhone
            ? tx.user.findUnique({
                where: { phone: normalizedPhone },
                select: { id: true },
              })
            : Promise.resolve(null),
        ]);

        if (existingEmail) {
          throw new ConflictError(
            `An account with email "${normalizedEmail}" already exists.`
          );
        }
        if (existingPhone) {
          throw new ConflictError("This phone number is already registered.");
        }

        const now = new Date();
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            phone: normalizedPhone,
            passwordHash,
            passwordUpdatedAt: passwordHash ? now : null,
            fullName: parsed.fullName,
            role: "ADMIN",
            preferredLanguage: parsed.preferredLanguage,
            isActive: true,
            isEmailVerified: Boolean(passwordHash),
            emailVerifiedAt: passwordHash ? now : null,
            notificationPreference: {
              create: {
                emailEnabled: true,
                smsEnabled: Boolean(normalizedPhone),
                inAppEnabled: true,
                pushEnabled: false,
              },
            },
          },
          select: ADMIN_PUBLIC_SELECT,
        });

        if (invitationToken && setupInvitationExpiresAt) {
          await tx.passwordResetToken.create({
            data: {
              userId: user.id,
              tokenHash: invitationToken.tokenHash,
              expiresAt: setupInvitationExpiresAt,
            },
          });
        }

        await this.auditService.record(
          {
            actorId: actor.id,
            action: "ADMIN_CREATED",
            entityType: "User",
            entityId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            newData: {
              email: user.email,
              fullName: user.fullName,
              role: user.role,
              preferredLanguage: user.preferredLanguage,
              invitationMode: Boolean(invitationToken),
              setupInvitationExpiresAt:
                setupInvitationExpiresAt?.toISOString() ?? null,
            },
          },
          tx
        );

        return user;
      },
      this.db,
      "User"
    );

    if (!invitationToken || !setupInvitationExpiresAt) {
      return {
        admin: createdAdmin,
        invitationSent: false,
        emailDelivered: false,
        deliveryProvider: "none" as const,
        setupInvitationExpiresAt: null,
      };
    }

    const env = getServerEnv();
    const setupUrl = `${env.NEXT_PUBLIC_APP_URL}/reset-password?token=${encodeURIComponent(invitationToken.rawToken)}`;
    const safeName = escapeHtml(createdAdmin.fullName);

    let emailDelivered = false;
    let deliveryProvider: "smtp" | "dev-outbox" | "none" = "none";
    let devEmailOutboxId: string | undefined;

    try {
      const emailResult = await sendAuthEmail({
        to: normalizedEmail,
        subject: "Set up your CivicPulse AI Administrator account",
        text: `Hello ${createdAdmin.fullName}, your CivicPulse AI Administrator account has been provisioned. Complete your password setup within 24 hours: ${setupUrl}`,
        html: `<p>Hello ${safeName},</p><p>Your <strong>CivicPulse AI</strong> Administrator account has been provisioned.</p><p>Set your password within 24 hours using this one-time link: <a href="${setupUrl}">Set Administrator Password</a></p>`,
        purpose: "PASSWORD_RESET",
        actionUrl: setupUrl,
      });

      emailDelivered = emailResult.delivered;
      deliveryProvider = emailResult.provider;
      devEmailOutboxId = emailResult.devOutboxId;
    } catch {
      adminLogger.warn("Admin invitation email dispatch raised an unexpected error", {
        adminUserId: createdAdmin.id,
      });
    }

    return {
      admin: createdAdmin,
      invitationSent: true,
      emailDelivered,
      deliveryProvider,
      devEmailOutboxId,
      setupInvitationExpiresAt,
    };
  }

  /**
   * Updates editable metadata (fullName, phone, preferredLanguage) for an ADMIN account.
   * Rejects role, passwordHash, and isActive changes; enforces target.role === "ADMIN".
   */
  async updateAdmin(
    input: UpdateAdminInput,
    actor: AdminActorContext,
    meta: Partial<RequestMeta> = {}
  ) {
    await this.assertCanManageAdmins(actor);
    const parsed = updateAdminSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: parsed.adminUserId },
          select: ADMIN_PUBLIC_SELECT,
        });

        if (!target) {
          throw new NotFoundError("Admin");
        }
        if (target.role !== "ADMIN") {
          throw new AuthorizationError(
            "Only ADMIN accounts may be modified through admin management."
          );
        }

        const normalizedPhone =
          parsed.phone === undefined
            ? undefined
            : parsed.phone === null
              ? null
              : (normalizePhone(parsed.phone) ?? null);

        if (normalizedPhone && normalizedPhone !== target.phone) {
          const phoneConflict = await tx.user.findFirst({
            where: { phone: normalizedPhone, id: { not: target.id } },
            select: { id: true },
          });
          if (phoneConflict) {
            throw new ConflictError("This phone number is already in use.");
          }
        }

        const updatedAdmin = await tx.user.update({
          where: { id: target.id },
          data: {
            ...(parsed.fullName !== undefined ? { fullName: parsed.fullName } : {}),
            ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
            ...(parsed.preferredLanguage !== undefined
              ? { preferredLanguage: parsed.preferredLanguage }
              : {}),
          },
          select: ADMIN_PUBLIC_SELECT,
        });

        await this.auditService.record(
          {
            actorId: actor.id,
            action: "ADMIN_UPDATED",
            entityType: "User",
            entityId: target.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            previousData: {
              fullName: target.fullName,
              phone: target.phone,
              preferredLanguage: target.preferredLanguage,
            },
            newData: {
              fullName: updatedAdmin.fullName,
              phone: updatedAdmin.phone,
              preferredLanguage: updatedAdmin.preferredLanguage,
            },
          },
          tx
        );

        return updatedAdmin;
      },
      this.db,
      "User"
    );
  }

  /**
   * Activates or soft-deactivates an ADMIN account.
   * Blocks self-deactivation, enforces target.role === "ADMIN", atomically revokes active
   * UserSession and pending PasswordResetToken records on deactivation, and records AuditLog.
   */
  async setAdminActiveStatus(
    input: SetAdminActiveStatusInput,
    actor: AdminActorContext,
    meta: Partial<RequestMeta> = {}
  ) {
    await this.assertCanManageAdmins(actor);
    const parsed = setAdminActiveStatusSchema.parse(input);

    if (parsed.adminUserId === actor.id && !parsed.isActive) {
      throw new ValidationError("You cannot deactivate your own active account.");
    }

    return withTransaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: parsed.adminUserId },
          select: ADMIN_PUBLIC_SELECT,
        });

        if (!target) {
          throw new NotFoundError("Admin");
        }
        if (target.role !== "ADMIN") {
          throw new AuthorizationError(
            "Only ADMIN accounts can be activated or deactivated through admin management."
          );
        }

        const now = new Date();
        let revokedSessionsCount = 0;
        let invalidatedResetTokensCount = 0;

        const updatedAdmin = await tx.user.update({
          where: { id: target.id },
          data: { isActive: parsed.isActive },
          select: ADMIN_PUBLIC_SELECT,
        });

        if (!parsed.isActive) {
          const [revokedSessions, invalidatedTokens] = await Promise.all([
            tx.userSession.updateMany({
              where: { userId: target.id, revokedAt: null },
              data: { revokedAt: now },
            }),
            tx.passwordResetToken.updateMany({
              where: { userId: target.id, usedAt: null },
              data: { usedAt: now },
            }),
          ]);
          revokedSessionsCount = revokedSessions.count;
          invalidatedResetTokensCount = invalidatedTokens.count;
        }

        await this.auditService.record(
          {
            actorId: actor.id,
            action: parsed.isActive ? "ADMIN_ACTIVATED" : "ADMIN_DEACTIVATED",
            entityType: "User",
            entityId: target.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            previousData: { isActive: target.isActive },
            newData: {
              isActive: parsed.isActive,
              reason: parsed.reason,
              revokedSessionsCount,
              invalidatedResetTokensCount,
            },
          },
          tx
        );

        return {
          admin: updatedAdmin,
          revokedSessionsCount,
        };
      },
      this.db,
      "User"
    );
  }

  /**
   * Hard deletion of administrator accounts is strictly prohibited to preserve audit trail integrity.
   */
  async deleteAdmin(actor: AdminActorContext): Promise<never> {
    await this.assertCanManageAdmins(actor);
    throw new ValidationError(
      "Administrator records cannot be hard-deleted. Use deactivation instead."
    );
  }

  private async assertCanManageAdmins(actor: AdminActorContext): Promise<void> {
    if (!actor?.id || !hasPermission(actor.role, "admin:manage_admins")) {
      throw new AuthorizationError(
        "Missing permission to manage administrator accounts."
      );
    }

    const dbActor = await executeDbOperation(
      () =>
        this.db.user.findUnique({
          where: { id: actor.id },
          select: { id: true, role: true, isActive: true },
        }),
      "User"
    );

    if (
      !dbActor ||
      !dbActor.isActive ||
      dbActor.role !== "SUPER_ADMIN" ||
      !hasPermission(dbActor.role as UserRole, "admin:manage_admins")
    ) {
      throw new AuthorizationError(
        "Active Super Admin authorization is required."
      );
    }
  }
}
