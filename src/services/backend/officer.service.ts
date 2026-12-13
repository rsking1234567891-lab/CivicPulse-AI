import { z } from "zod";
import { hasPermission } from "@/features/authentication";
import type { Prisma, PrismaClient, UserRole } from "@/generated/prisma/client";
import {
  AuthorizationError,
  ConflictError,
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
} from "@/lib";
import {
  assertStrongPassword,
  generateOpaqueToken,
  hashPassword,
} from "@/lib/auth";
import type { PaginationParams } from "@/types";
import { AuditService } from "./audit.service";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?[0-9]{10,15})$/, "Enter a valid 10-15 digit phone number");

const registerOfficerSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email("Enter a valid official email address").max(254),
    phone: phoneSchema.optional(),
    password: z.string().min(8).max(128).optional(),
    employeeCode: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Employee code must contain only A-Z, 0-9, _ or -"),
    designation: z.string().trim().min(2).max(120),
    jurisdictionLevel: z.string().trim().min(2).max(32).default("WARD"),
    preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
    stateId: z.string().min(1).optional(),
    districtId: z.string().min(1).optional(),
    cityId: z.string().min(1).optional(),
    municipalityId: z.string().min(1).optional(),
    wardId: z.string().min(1).optional(),
    departmentId: z.string().min(1).optional(),
    assignmentNotes: z.string().trim().max(500).optional(),
  })
  .strict();

const adminUpdateOfficerSchema = z
  .object({
    officerUserId: z.string().min(1),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
    employeeCode: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .toUpperCase()
      .regex(/^[A-Z0-9_-]+$/, "Employee code must contain only A-Z, 0-9, _ or -")
      .optional(),
    designation: z.string().trim().min(2).max(120).optional(),
    jurisdictionLevel: z.string().trim().min(2).max(32).optional(),
    stateId: z.string().min(1).nullable().optional(),
    districtId: z.string().min(1).nullable().optional(),
    cityId: z.string().min(1).nullable().optional(),
    municipalityId: z.string().min(1).nullable().optional(),
    wardId: z.string().min(1).nullable().optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict();

const officerSelfUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict();

const setOfficerActiveStatusSchema = z
  .object({
    officerUserId: z.string().min(1),
    isActive: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export interface OfficerFilterParams extends Partial<PaginationParams> {
  search?: string;
  departmentId?: string;
  isActive?: boolean;
  isAvailable?: boolean;
}

export interface OfficerActorContext {
  id: string;
  role: UserRole;
}

export type RegisterOfficerInput = z.input<typeof registerOfficerSchema>;
export type AdminUpdateOfficerInput = z.input<typeof adminUpdateOfficerSchema>;
export type OfficerSelfUpdateInput = z.input<typeof officerSelfUpdateSchema>;
export type SetOfficerActiveStatusInput = z.input<typeof setOfficerActiveStatusSchema>;

const INVITE_SETUP_TTL_MS = 24 * 60 * 60 * 1000;

function normalizePhone(phone: string | undefined | null): string | undefined {
  if (!phone) return undefined;
  const trimmed = phone.trim();
  if (/^[6-9][0-9]{9}$/.test(trimmed)) {
    return `+91${trimmed}`;
  }
  return trimmed;
}

export class OfficerManagementService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  /**
   * Admin-only officer registration / invitation workflow.
   * Always creates accounts with server-enforced role OFFICER and never permits escalation.
   */
  async registerOfficer(input: RegisterOfficerInput, actor: OfficerActorContext) {
    await this.assertCanManageOfficers(actor);
    const parsed = registerOfficerSchema.parse(input);

    const normalizedEmail = parsed.email.toLowerCase();
    const normalizedPhone = normalizePhone(parsed.phone);
    let passwordHash: string | null = null;
    if (parsed.password) {
      assertStrongPassword(parsed.password);
      passwordHash = await hashPassword(parsed.password);
    }

    return withTransaction(
      async (tx) => {
        const [existingEmail, existingEmployeeCode, existingPhone] = await Promise.all([
          tx.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
          }),
          tx.officerProfile.findUnique({
            where: { employeeCode: parsed.employeeCode },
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
        if (existingEmployeeCode) {
          throw new ConflictError(
            `Employee code "${parsed.employeeCode}" is already registered.`
          );
        }
        if (existingPhone) {
          throw new ConflictError("This phone number is already registered.");
        }

        await this.validateJurisdictionHierarchy(tx, {
          stateId: parsed.stateId,
          districtId: parsed.districtId,
          cityId: parsed.cityId,
          municipalityId: parsed.municipalityId,
          wardId: parsed.wardId,
        });

        let targetDepartment: { id: string; code: string; isActive: boolean } | null =
          null;
        if (parsed.departmentId) {
          targetDepartment = await tx.department.findUnique({
            where: { id: parsed.departmentId },
            select: { id: true, code: true, isActive: true },
          });
          if (!targetDepartment) {
            throw new NotFoundError("Department");
          }
          if (!targetDepartment.isActive) {
            throw new ValidationError(
              "Cannot assign a new officer to an inactive department."
            );
          }
        }

        const now = new Date();
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            phone: normalizedPhone,
            passwordHash,
            passwordUpdatedAt: passwordHash ? now : null,
            fullName: parsed.fullName,
            role: "OFFICER", // Strictly server-enforced, never from client data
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
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            role: true,
            preferredLanguage: true,
            isActive: true,
            isEmailVerified: true,
            createdAt: true,
          },
        });

        const officerProfile = await tx.officerProfile.create({
          data: {
            userId: user.id,
            employeeCode: parsed.employeeCode,
            designation: parsed.designation,
            jurisdictionLevel: parsed.jurisdictionLevel,
            stateId: parsed.stateId,
            districtId: parsed.districtId,
            cityId: parsed.cityId,
            municipalityId: parsed.municipalityId,
            wardId: parsed.wardId,
            isAvailable: true,
          },
        });

        let departmentAssignment = null;
        if (targetDepartment) {
          departmentAssignment = await tx.departmentOfficer.create({
            data: {
              departmentId: targetDepartment.id,
              officerProfileId: officerProfile.id,
              assignedById: actor.id,
              isPrimary: true,
              isActive: true,
              notes: parsed.assignmentNotes,
            },
            include: {
              department: {
                select: { id: true, code: true, name: true },
              },
            },
          });
        }

        let setupInvitationExpiresAt: Date | null = null;
        if (!passwordHash) {
          const { tokenHash } = generateOpaqueToken(32);
          setupInvitationExpiresAt = new Date(now.getTime() + INVITE_SETUP_TTL_MS);
          await tx.passwordResetToken.create({
            data: {
              userId: user.id,
              tokenHash,
              expiresAt: setupInvitationExpiresAt,
            },
          });
        }

        await this.auditService.record(
          {
            actorId: actor.id,
            action: "OFFICER_REGISTERED",
            entityType: "User",
            entityId: user.id,
            newData: {
              email: user.email,
              role: user.role,
              employeeCode: officerProfile.employeeCode,
              designation: officerProfile.designation,
              departmentId: targetDepartment?.id,
              invitationMode: !passwordHash,
            },
          },
          tx
        );

        return {
          user,
          officerProfile,
          departmentAssignment,
          setupInvitationGenerated: !passwordHash,
          setupInvitationExpiresAt,
        };
      },
      this.db,
      "OfficerProfile"
    );
  }

  async listOfficers(
    filters: OfficerFilterParams = {},
    options: { includeSensitiveContact?: boolean } = {}
  ) {
    const { page, pageSize, skip, take } = resolvePaginationParams(filters);
    const trimmedSearch = filters.search?.trim();

    const where: Prisma.UserWhereInput = {
      role: "OFFICER",
      ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters.isAvailable !== undefined || filters.departmentId
        ? {
            officerProfile: {
              ...(filters.isAvailable !== undefined
                ? { isAvailable: filters.isAvailable }
                : {}),
              ...(filters.departmentId
                ? {
                    departmentMemberships: {
                      some: {
                        departmentId: filters.departmentId,
                        isActive: true,
                      },
                    },
                  }
                : {}),
            },
          }
        : {}),
      ...(trimmedSearch
        ? {
            OR: [
              { fullName: { contains: trimmedSearch, mode: "insensitive" } },
              ...(options.includeSensitiveContact
                ? [{ email: { contains: trimmedSearch, mode: "insensitive" as const } }]
                : []),
              {
                officerProfile: {
                  employeeCode: { contains: trimmedSearch, mode: "insensitive" },
                },
              },
              {
                officerProfile: {
                  designation: { contains: trimmedSearch, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.user.findMany({
            where,
            orderBy: { fullName: "asc" },
            skip,
            take,
            select: {
              id: true,
              fullName: true,
              role: true,
              isActive: true,
              preferredLanguage: true,
              createdAt: true,
              ...(options.includeSensitiveContact
                ? { email: true, phone: true, lastLoginAt: true }
                : {}),
              officerProfile: {
                select: {
                  id: true,
                  employeeCode: true,
                  designation: true,
                  jurisdictionLevel: true,
                  isAvailable: true,
                  state: { select: { id: true, code: true, name: true } },
                  district: { select: { id: true, code: true, name: true } },
                  ward: { select: { id: true, code: true, name: true } },
                  departmentMemberships: {
                    where: { isActive: true },
                    orderBy: [{ isPrimary: "desc" }, { assignedAt: "desc" }],
                    include: {
                      department: {
                        select: { id: true, code: true, name: true, isActive: true },
                      },
                    },
                  },
                },
              },
              _count: {
                select: {
                  assignedComplaints: true,
                },
              },
            },
          }),
          this.db.user.count({ where }),
        ]),
      "OfficerProfile"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }

  async getOfficerById(
    officerUserId: string,
    options: {
      includeHistory?: boolean;
      includeSensitiveContact?: boolean;
    } = {}
  ) {
    const officer = await executeDbOperation(
      () =>
        this.db.user.findFirst({
          where: { id: officerUserId, role: "OFFICER" },
          select: {
            id: true,
            fullName: true,
            role: true,
            isActive: true,
            isEmailVerified: true,
            preferredLanguage: true,
            createdAt: true,
            updatedAt: true,
            ...(options.includeSensitiveContact
              ? { email: true, phone: true, lastLoginAt: true }
              : {}),
            officerProfile: {
              include: {
                state: { select: { id: true, code: true, name: true } },
                district: { select: { id: true, code: true, name: true } },
                city: { select: { id: true, code: true, name: true } },
                municipality: { select: { id: true, code: true, name: true } },
                ward: { select: { id: true, code: true, name: true } },
                departmentMemberships: {
                  ...(options.includeHistory ? {} : { where: { isActive: true } }),
                  orderBy: [{ isActive: "desc" }, { isPrimary: "desc" }, { assignedAt: "desc" }],
                  include: {
                    department: {
                      select: { id: true, code: true, name: true, isActive: true },
                    },
                    ...(options.includeHistory
                      ? {
                          assignedBy: {
                            select: { id: true, fullName: true, role: true },
                          },
                        }
                      : {}),
                  },
                },
              },
            },
          },
        }),
      "OfficerProfile"
    );

    if (!officer) {
      throw new NotFoundError("Officer");
    }

    return officer;
  }

  async updateOfficerProfile(
    input: AdminUpdateOfficerInput,
    actor: OfficerActorContext
  ) {
    await this.assertCanManageOfficers(actor);
    const parsed = adminUpdateOfficerSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: parsed.officerUserId },
          include: { officerProfile: true },
        });
        if (!target) {
          throw new NotFoundError("Officer");
        }
        if (target.role !== "OFFICER") {
          throw new AuthorizationError(
            "Only OFFICER accounts may be modified through officer management."
          );
        }
        if (!target.officerProfile) {
          throw new NotFoundError("OfficerProfile");
        }

        const normalizedPhone =
          parsed.phone === undefined
            ? undefined
            : parsed.phone === null
              ? null
              : normalizePhone(parsed.phone) ?? null;

        if (normalizedPhone && normalizedPhone !== target.phone) {
          const phoneConflict = await tx.user.findFirst({
            where: { phone: normalizedPhone, id: { not: target.id } },
            select: { id: true },
          });
          if (phoneConflict) {
            throw new ConflictError("This phone number is already in use.");
          }
        }

        if (
          parsed.employeeCode &&
          parsed.employeeCode !== target.officerProfile.employeeCode
        ) {
          const codeConflict = await tx.officerProfile.findFirst({
            where: {
              employeeCode: parsed.employeeCode,
              id: { not: target.officerProfile.id },
            },
            select: { id: true },
          });
          if (codeConflict) {
            throw new ConflictError(
              `Employee code "${parsed.employeeCode}" is already assigned.`
            );
          }
        }

        await this.validateJurisdictionHierarchy(tx, {
          stateId:
            parsed.stateId !== undefined
              ? parsed.stateId ?? undefined
              : target.officerProfile.stateId ?? undefined,
          districtId:
            parsed.districtId !== undefined
              ? parsed.districtId ?? undefined
              : target.officerProfile.districtId ?? undefined,
          cityId:
            parsed.cityId !== undefined
              ? parsed.cityId ?? undefined
              : target.officerProfile.cityId ?? undefined,
          municipalityId:
            parsed.municipalityId !== undefined
              ? parsed.municipalityId ?? undefined
              : target.officerProfile.municipalityId ?? undefined,
          wardId:
            parsed.wardId !== undefined
              ? parsed.wardId ?? undefined
              : target.officerProfile.wardId ?? undefined,
        });

        const updatedUser = await tx.user.update({
          where: { id: target.id },
          data: {
            ...(parsed.fullName !== undefined ? { fullName: parsed.fullName } : {}),
            ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
            ...(parsed.preferredLanguage !== undefined
              ? { preferredLanguage: parsed.preferredLanguage }
              : {}),
          },
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            role: true,
            isActive: true,
            preferredLanguage: true,
          },
        });

        const updatedProfile = await tx.officerProfile.update({
          where: { id: target.officerProfile.id },
          data: {
            ...(parsed.employeeCode !== undefined
              ? { employeeCode: parsed.employeeCode }
              : {}),
            ...(parsed.designation !== undefined
              ? { designation: parsed.designation }
              : {}),
            ...(parsed.jurisdictionLevel !== undefined
              ? { jurisdictionLevel: parsed.jurisdictionLevel }
              : {}),
            ...(parsed.stateId !== undefined ? { stateId: parsed.stateId } : {}),
            ...(parsed.districtId !== undefined
              ? { districtId: parsed.districtId }
              : {}),
            ...(parsed.cityId !== undefined ? { cityId: parsed.cityId } : {}),
            ...(parsed.municipalityId !== undefined
              ? { municipalityId: parsed.municipalityId }
              : {}),
            ...(parsed.wardId !== undefined ? { wardId: parsed.wardId } : {}),
            ...(parsed.isAvailable !== undefined
              ? { isAvailable: parsed.isAvailable }
              : {}),
          },
        });

        await this.auditService.record(
          {
            actorId: actor.id,
            action: "OFFICER_PROFILE_UPDATED",
            entityType: "OfficerProfile",
            entityId: updatedProfile.id,
            previousData: {
              fullName: target.fullName,
              employeeCode: target.officerProfile.employeeCode,
              designation: target.officerProfile.designation,
              jurisdictionLevel: target.officerProfile.jurisdictionLevel,
              isAvailable: target.officerProfile.isAvailable,
            },
            newData: {
              fullName: updatedUser.fullName,
              employeeCode: updatedProfile.employeeCode,
              designation: updatedProfile.designation,
              jurisdictionLevel: updatedProfile.jurisdictionLevel,
              isAvailable: updatedProfile.isAvailable,
            },
          },
          tx
        );

        return { user: updatedUser, officerProfile: updatedProfile };
      },
      this.db,
      "OfficerProfile"
    );
  }

  async getOwnProfile(officerUserId: string) {
    return this.getOfficerById(officerUserId, {
      includeHistory: false,
      includeSensitiveContact: true,
    });
  }

  async updateOwnProfile(officerUserId: string, input: OfficerSelfUpdateInput) {
    const parsed = officerSelfUpdateSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: officerUserId },
          include: { officerProfile: true },
        });
        if (!target || target.role !== "OFFICER") {
          throw new AuthorizationError("Only active officers may update an officer profile.");
        }
        if (!target.isActive) {
          throw new AuthorizationError("Inactive accounts cannot update profile details.");
        }
        if (!target.officerProfile) {
          throw new NotFoundError("OfficerProfile");
        }

        const normalizedPhone =
          parsed.phone === undefined
            ? undefined
            : parsed.phone === null
              ? null
              : normalizePhone(parsed.phone) ?? null;

        if (normalizedPhone && normalizedPhone !== target.phone) {
          const phoneConflict = await tx.user.findFirst({
            where: { phone: normalizedPhone, id: { not: target.id } },
            select: { id: true },
          });
          if (phoneConflict) {
            throw new ConflictError("This phone number is already in use.");
          }
        }

        const updatedUser = await tx.user.update({
          where: { id: target.id },
          data: {
            ...(parsed.fullName !== undefined ? { fullName: parsed.fullName } : {}),
            ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
            ...(parsed.preferredLanguage !== undefined
              ? { preferredLanguage: parsed.preferredLanguage }
              : {}),
          },
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            role: true,
            preferredLanguage: true,
            isActive: true,
          },
        });

        const updatedProfile = await tx.officerProfile.update({
          where: { id: target.officerProfile.id },
          data: {
            ...(parsed.isAvailable !== undefined
              ? { isAvailable: parsed.isAvailable }
              : {}),
          },
        });

        await this.auditService.record(
          {
            actorId: target.id,
            action: "OFFICER_SELF_PROFILE_UPDATED",
            entityType: "OfficerProfile",
            entityId: updatedProfile.id,
            previousData: {
              fullName: target.fullName,
              preferredLanguage: target.preferredLanguage,
              isAvailable: target.officerProfile.isAvailable,
            },
            newData: {
              fullName: updatedUser.fullName,
              preferredLanguage: updatedUser.preferredLanguage,
              isAvailable: updatedProfile.isAvailable,
            },
          },
          tx
        );

        return { user: updatedUser, officerProfile: updatedProfile };
      },
      this.db,
      "OfficerProfile"
    );
  }

  /**
   * Activates or soft-deactivates an OFFICER account.
   * On deactivation, atomically revokes active UserSessions, marks OfficerProfile unavailable,
   * and soft-closes active DepartmentOfficer memberships while preserving all historical rows.
   */
  async setOfficerActiveStatus(
    input: SetOfficerActiveStatusInput,
    actor: OfficerActorContext
  ) {
    await this.assertCanManageOfficers(actor);
    const parsed = setOfficerActiveStatusSchema.parse(input);

    if (parsed.officerUserId === actor.id && !parsed.isActive) {
      throw new ValidationError("You cannot deactivate your own active account.");
    }

    return withTransaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: parsed.officerUserId },
          include: { officerProfile: true },
        });
        if (!target) {
          throw new NotFoundError("Officer");
        }
        if (target.role !== "OFFICER") {
          throw new AuthorizationError(
            "Only OFFICER accounts can be activated or deactivated via officer management."
          );
        }

        const now = new Date();
        let revokedSessionsCount = 0;
        let closedMembershipsCount = 0;

        const updatedUser = await tx.user.update({
          where: { id: target.id },
          data: { isActive: parsed.isActive },
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            isActive: true,
          },
        });

        if (!parsed.isActive) {
          if (target.officerProfile) {
            await tx.officerProfile.update({
              where: { id: target.officerProfile.id },
              data: { isAvailable: false },
            });

            const closedMemberships = await tx.departmentOfficer.updateMany({
              where: {
                officerProfileId: target.officerProfile.id,
                isActive: true,
              },
              data: {
                isActive: false,
                unassignedAt: now,
                notes: parsed.reason ?? "Officer account deactivated",
              },
            });
            closedMembershipsCount = closedMemberships.count;
          }

          const revokedSessions = await tx.userSession.updateMany({
            where: {
              userId: target.id,
              revokedAt: null,
            },
            data: { revokedAt: now },
          });
          revokedSessionsCount = revokedSessions.count;
        }

        await this.auditService.record(
          {
            actorId: actor.id,
            action: parsed.isActive ? "OFFICER_ACTIVATED" : "OFFICER_DEACTIVATED",
            entityType: "User",
            entityId: target.id,
            previousData: { isActive: target.isActive },
            newData: {
              isActive: parsed.isActive,
              reason: parsed.reason,
              revokedSessionsCount,
              closedMembershipsCount,
            },
          },
          tx
        );

        return {
          user: updatedUser,
          revokedSessionsCount,
          closedMembershipsCount,
        };
      },
      this.db,
      "User"
    );
  }

  /**
   * Hard deletion of officer accounts is strictly prohibited to preserve audit
   * and historical assignment records.
   */
  async deleteOfficer(): Promise<never> {
    throw new ValidationError(
      "Officer records cannot be hard-deleted. Use deactivation instead."
    );
  }

  private async assertCanManageOfficers(actor: OfficerActorContext): Promise<void> {
    if (!hasPermission(actor.role, "admin:manage_officers")) {
      throw new AuthorizationError(
        "Missing permission to manage officers."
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
      !hasPermission(dbActor.role as UserRole, "admin:manage_officers")
    ) {
      throw new AuthorizationError(
        "Active administrator authorization is required."
      );
    }
  }

  private async validateJurisdictionHierarchy(
    tx: Prisma.TransactionClient,
    geo: {
      stateId?: string;
      districtId?: string;
      cityId?: string;
      municipalityId?: string;
      wardId?: string;
    }
  ): Promise<void> {
    if (geo.districtId) {
      const district = await tx.district.findFirst({
        where: {
          id: geo.districtId,
          ...(geo.stateId ? { stateId: geo.stateId } : {}),
        },
        select: { id: true },
      });
      if (!district) {
        throw new ValidationError("Selected district does not belong to selected state.");
      }
    }

    if (geo.cityId) {
      const city = await tx.city.findFirst({
        where: {
          id: geo.cityId,
          ...(geo.districtId ? { districtId: geo.districtId } : {}),
        },
        select: { id: true },
      });
      if (!city) {
        throw new ValidationError("Selected city does not belong to selected district.");
      }
    }

    if (geo.municipalityId) {
      const municipality = await tx.municipality.findFirst({
        where: {
          id: geo.municipalityId,
          ...(geo.districtId ? { districtId: geo.districtId } : {}),
        },
        select: { id: true },
      });
      if (!municipality) {
        throw new ValidationError(
          "Selected municipality does not belong to selected district."
        );
      }
    }

    if (geo.wardId) {
      const ward = await tx.ward.findFirst({
        where: {
          id: geo.wardId,
          ...(geo.municipalityId ? { municipalityId: geo.municipalityId } : {}),
        },
        select: { id: true },
      });
      if (!ward) {
        throw new ValidationError("Selected ward does not belong to selected municipality.");
      }
    }
  }
}
