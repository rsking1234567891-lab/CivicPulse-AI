import { z } from "zod";
import type { PrismaClient, UserRole } from "@/generated/prisma/client";
import { executeDbOperation, getPrismaClient, NotFoundError, withTransaction } from "@/lib";
import { AuditService } from "./audit.service";

const createUserSchema = z.object({
  email: z.string().trim().email(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid phone number")
    .optional(),
  passwordHash: z.string().min(8).optional(),
  fullName: z.string().trim().min(2).max(120),
  role: z.enum(["CITIZEN", "OFFICER", "ADMIN", "SUPER_ADMIN"]).default("CITIZEN"),
  preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
});

const citizenProfileSchema = z.object({
  userId: z.string().min(1),
  stateId: z.string().min(1).optional(),
  districtId: z.string().min(1).optional(),
  cityId: z.string().min(1).optional(),
  municipalityId: z.string().min(1).optional(),
  wardId: z.string().min(1).optional(),
  localityId: z.string().min(1).optional(),
  addressLine: z.string().trim().max(300).optional(),
  pinCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional(),
});

const officerProfileSchema = z.object({
  userId: z.string().min(1),
  employeeCode: z.string().trim().min(3).max(64),
  designation: z.string().trim().min(2).max(120),
  jurisdictionLevel: z.string().trim().min(2).max(32).default("WARD"),
  stateId: z.string().min(1).optional(),
  districtId: z.string().min(1).optional(),
  cityId: z.string().min(1).optional(),
  municipalityId: z.string().min(1).optional(),
  wardId: z.string().min(1).optional(),
  isAvailable: z.boolean().default(true),
});

const createSessionSchema = z.object({
  userId: z.string().min(1),
  tokenHash: z.string().min(16),
  ipAddress: z.string().trim().max(64).optional(),
  userAgent: z.string().trim().max(500).optional(),
  expiresAt: z.date(),
});

export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpsertCitizenProfileInput = z.input<typeof citizenProfileSchema>;
export type UpsertOfficerProfileInput = z.input<typeof officerProfileSchema>;
export type CreateSessionInput = z.input<typeof createSessionSchema>;

export class UserService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  async createUser(input: CreateUserInput, actorId?: string) {
    const parsed = createUserSchema.parse(input);

    return withTransaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            email: parsed.email.toLowerCase(),
            phone: parsed.phone,
            passwordHash: parsed.passwordHash,
            fullName: parsed.fullName,
            role: parsed.role as UserRole,
            preferredLanguage: parsed.preferredLanguage,
            notificationPreference: {
              create: {
                emailEnabled: true,
                smsEnabled: Boolean(parsed.phone),
                inAppEnabled: true,
                pushEnabled: false,
              },
            },
          },
          include: {
            notificationPreference: true,
          },
        });

        await this.auditService.record(
          {
            actorId: actorId ?? user.id,
            action: "USER_CREATED",
            entityType: "User",
            entityId: user.id,
            newData: { email: user.email, role: user.role },
          },
          tx
        );

        return user;
      },
      this.db,
      "User"
    );
  }

  async getUserById(userId: string) {
    const user = await executeDbOperation(
      () =>
        this.db.user.findUnique({
          where: { id: userId },
          include: {
            citizenProfile: true,
            officerProfile: {
              include: {
                departmentMemberships: {
                  where: { isActive: true },
                  include: { department: true },
                },
              },
            },
            notificationPreference: true,
          },
        }),
      "User"
    );

    if (!user) {
      throw new NotFoundError("User");
    }

    return user;
  }

  async getUserByEmail(email: string) {
    return executeDbOperation(
      () =>
        this.db.user.findUnique({
          where: { email: email.trim().toLowerCase() },
          include: {
            citizenProfile: true,
            officerProfile: true,
          },
        }),
      "User"
    );
  }

  async upsertCitizenProfile(input: UpsertCitizenProfileInput) {
    const parsed = citizenProfileSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.citizenProfile.upsert({
          where: { userId: parsed.userId },
          create: parsed,
          update: {
            stateId: parsed.stateId,
            districtId: parsed.districtId,
            cityId: parsed.cityId,
            municipalityId: parsed.municipalityId,
            wardId: parsed.wardId,
            localityId: parsed.localityId,
            addressLine: parsed.addressLine,
            pinCode: parsed.pinCode,
          },
        }),
      "CitizenProfile"
    );
  }

  async upsertOfficerProfile(input: UpsertOfficerProfileInput) {
    const parsed = officerProfileSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.officerProfile.upsert({
          where: { userId: parsed.userId },
          create: parsed,
          update: {
            employeeCode: parsed.employeeCode,
            designation: parsed.designation,
            jurisdictionLevel: parsed.jurisdictionLevel,
            stateId: parsed.stateId,
            districtId: parsed.districtId,
            cityId: parsed.cityId,
            municipalityId: parsed.municipalityId,
            wardId: parsed.wardId,
            isAvailable: parsed.isAvailable,
          },
        }),
      "OfficerProfile"
    );
  }

  async createSession(input: CreateSessionInput) {
    const parsed = createSessionSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.userSession.create({
          data: parsed,
        }),
      "UserSession"
    );
  }

  async revokeSession(tokenHash: string) {
    return executeDbOperation(
      () =>
        this.db.userSession.update({
          where: { tokenHash },
          data: { revokedAt: new Date() },
        }),
      "UserSession"
    );
  }
}
