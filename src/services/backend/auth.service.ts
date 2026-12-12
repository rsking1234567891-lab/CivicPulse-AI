import { z } from "zod";
import type { PrismaClient, UserRole } from "@/generated/prisma/client";
import {
  AuthenticationError,
  ConflictError,
  executeDbOperation,
  getPrismaClient,
  getServerEnv,
  RateLimitError,
  ValidationError,
  withTransaction,
} from "@/lib";
import {
  consumeRateLimit,
  generateOpaqueToken,
  getDashboardPathForRole,
  hashPassword,
  hashToken,
  resetRateLimit,
  sendAuthEmail,
  signSessionCookie,
  validatePasswordStrength,
  verifyPassword,
  verifySessionCookie,
  type AuthenticatedUser,
  type RequestMeta,
} from "@/lib/auth";
import { AuditService } from "./audit.service";

const MAX_FAILED_ATTEMPTS = 5;
const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000;
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS_PER_IP = 20;
const LOGIN_MAX_ATTEMPTS_PER_ACCOUNT = 8;
const EMAIL_RESEND_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_RESEND_MAX_ATTEMPTS = 3;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export const registerCitizenSchema = z
  .object({
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(120),
    email: z.string().trim().email("Enter a valid email address").max(254),
    phone: z
      .string()
      .trim()
      .regex(/^(\+91)?[6-9][0-9]{9}$/, "Enter a valid 10-digit Indian mobile number"),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
    stateId: z.string().trim().min(1, "Select a state"),
    districtId: z.string().trim().min(1, "Select a district"),
    cityId: z.string().trim().optional(),
    acceptTerms: z.literal(true, {
      message: "You must accept the Terms and Conditions",
    }),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
    const strength = validatePasswordStrength(data.password);
    if (!strength.valid) {
      for (const message of strength.errors) {
        ctx.addIssue({
          code: "custom",
          path: ["password"],
          message,
        });
      }
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required").max(128),
  portal: z.enum(["citizen", "officer", "admin", "any"]).default("any"),
});

export const emailOnlySchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(16, "Invalid password reset token"),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
    const strength = validatePasswordStrength(data.password);
    if (!strength.valid) {
      for (const message of strength.errors) {
        ctx.addIssue({
          code: "custom",
          path: ["password"],
          message,
        });
      }
    }
  });

export type RegisterCitizenInput = z.input<typeof registerCitizenSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

function isPortalAllowedForRole(
  portal: "citizen" | "officer" | "admin" | "any",
  role: UserRole
): boolean {
  switch (portal) {
    case "any":
      return true;
    case "citizen":
      return role === "CITIZEN";
    case "officer":
      return role === "OFFICER";
    case "admin":
      return role === "ADMIN" || role === "SUPER_ADMIN";
  }
}

export class AuthService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  /**
   * Public citizen registration.
   * Role is strictly hardcoded to CITIZEN on the server; privileged roles are never accepted here.
   */
  async registerCitizen(input: RegisterCitizenInput, meta: RequestMeta) {
    const parsed = registerCitizenSchema.parse(input);
    const normalizedEmail = parsed.email.toLowerCase();
    const normalizedPhone = parsed.phone.startsWith("+91")
      ? parsed.phone
      : `+91${parsed.phone}`;

    const existingEmail = await executeDbOperation(
      () => this.db.user.findUnique({ where: { email: normalizedEmail } }),
      "User"
    );
    if (existingEmail) {
      throw new ConflictError("An account with this email address already exists.");
    }

    const existingPhone = await executeDbOperation(
      () => this.db.user.findUnique({ where: { phone: normalizedPhone } }),
      "User"
    );
    if (existingPhone) {
      throw new ConflictError("An account with this mobile number already exists.");
    }

    // Validate selected India geographic hierarchy
    const district = await executeDbOperation(
      () =>
        this.db.district.findFirst({
          where: { id: parsed.districtId, stateId: parsed.stateId },
        }),
      "District"
    );
    if (!district) {
      throw new ValidationError("Selected district does not belong to the selected state.");
    }

    let resolvedCityId: string | undefined;
    if (parsed.cityId && parsed.cityId.length > 0) {
      const city = await executeDbOperation(
        () =>
          this.db.city.findFirst({
            where: { id: parsed.cityId, districtId: district.id },
          }),
        "City"
      );
      if (!city) {
        throw new ValidationError("Selected city does not belong to the selected district.");
      }
      resolvedCityId = city.id;
    }

    const passwordHash = await hashPassword(parsed.password);
    const verificationToken = generateOpaqueToken(32);
    const now = new Date();
    const verificationExpiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);

    const createdUser = await withTransaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            phone: normalizedPhone,
            passwordHash,
            fullName: parsed.fullName,
            role: "CITIZEN",
            preferredLanguage: "en-IN",
            isActive: true,
            isEmailVerified: false,
            termsAcceptedAt: now,
            passwordUpdatedAt: now,
            citizenProfile: {
              create: {
                stateId: parsed.stateId,
                districtId: parsed.districtId,
                cityId: resolvedCityId,
              },
            },
            notificationPreference: {
              create: {
                emailEnabled: true,
                smsEnabled: true,
                inAppEnabled: true,
                pushEnabled: false,
              },
            },
            emailVerificationTokens: {
              create: {
                email: normalizedEmail,
                tokenHash: verificationToken.tokenHash,
                expiresAt: verificationExpiresAt,
              },
            },
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            isEmailVerified: true,
            preferredLanguage: true,
            createdAt: true,
          },
        });

        await this.auditService.record(
          {
            actorId: user.id,
            action: "CITIZEN_REGISTERED",
            entityType: "User",
            entityId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            newData: {
              role: user.role,
              stateId: parsed.stateId,
              districtId: parsed.districtId,
            },
          },
          tx
        );

        return user;
      },
      this.db,
      "User"
    );

    const env = getServerEnv();
    const verifyUrl = `${env.NEXT_PUBLIC_APP_URL}/verify-email?token=${encodeURIComponent(verificationToken.rawToken)}`;
    const emailResult = await sendAuthEmail({
      to: normalizedEmail,
      subject: "Verify your CivicPulse AI email address",
      text: `Welcome to CivicPulse AI, ${createdUser.fullName}. Verify your email by opening: ${verifyUrl}`,
      html: `<p>Welcome to <strong>CivicPulse AI</strong>, ${createdUser.fullName}.</p><p>Please verify your email address (valid for 24 hours): <a href="${verifyUrl}">Verify Email</a></p>`,
      purpose: "EMAIL_VERIFICATION",
      actionUrl: verifyUrl,
    });

    return {
      user: createdUser,
      emailDelivered: emailResult.delivered,
      devEmailOutboxId: emailResult.devOutboxId,
    };
  }

  /**
   * Authenticates a user against PostgreSQL, enforces portal/role authorization,
   * prevents session fixation by issuing a fresh session token, and audits login outcomes.
   */
  async login(
    input: LoginInput,
    meta: RequestMeta,
    existingCookieValue?: string
  ): Promise<{
    user: AuthenticatedUser;
    signedCookieValue: string;
    expiresAt: Date;
    redirectTo: string;
  }> {
    const parsed = loginSchema.parse(input);
    const normalizedEmail = parsed.email.toLowerCase();

    if (meta.ipAddress) {
      await consumeRateLimit(
        {
          key: `login:ip:${meta.ipAddress}`,
          maxAttempts: LOGIN_MAX_ATTEMPTS_PER_IP,
          windowMs: LOGIN_RATE_WINDOW_MS,
        },
        this.db
      );
    }

    await consumeRateLimit(
      {
        key: `login:acct:${normalizedEmail}`,
        maxAttempts: LOGIN_MAX_ATTEMPTS_PER_ACCOUNT,
        windowMs: LOGIN_RATE_WINDOW_MS,
      },
      this.db
    );

    const user = await executeDbOperation(
      () =>
        this.db.user.findUnique({
          where: { email: normalizedEmail },
        }),
      "User"
    );

    const now = new Date();

    if (!user || !user.passwordHash) {
      await this.auditService.record({
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: user?.id ?? normalizedEmail,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        newData: { reason: "INVALID_CREDENTIALS" },
      });
      throw new AuthenticationError("Invalid email or password.");
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      await this.auditService.record({
        actorId: user.id,
        action: "LOGIN_LOCKED_ATTEMPT",
        entityType: "User",
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new RateLimitError(
        "Account temporarily locked due to repeated failed attempts. Try again later."
      );
    }

    const passwordValid = await verifyPassword(parsed.password, user.passwordHash);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;

      await executeDbOperation(
        () =>
          this.db.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: nextAttempts,
              lockedUntil: shouldLock
                ? new Date(now.getTime() + ACCOUNT_LOCKOUT_MS)
                : null,
            },
          }),
        "User"
      );

      await this.auditService.record({
        actorId: user.id,
        action: shouldLock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED",
        entityType: "User",
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        newData: { failedAttempts: nextAttempts },
      });

      throw new AuthenticationError("Invalid email or password.");
    }

    if (!user.isActive) {
      await this.auditService.record({
        actorId: user.id,
        action: "LOGIN_INACTIVE_REJECTED",
        entityType: "User",
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new AuthenticationError("Invalid email or password.");
    }

    if (!isPortalAllowedForRole(parsed.portal, user.role)) {
      await this.auditService.record({
        actorId: user.id,
        action: "LOGIN_PORTAL_MISMATCH",
        entityType: "User",
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        newData: { attemptedPortal: parsed.portal, actualRole: user.role },
      });
      throw new AuthenticationError("Invalid email or password.");
    }

    // Session fixation protection: revoke any prior session cookie presented before issuing a new one
    const previousRawToken = verifySessionCookie(existingCookieValue);
    const env = getServerEnv();
    const sessionPair = generateOpaqueToken(32);
    const expiresAt = new Date(
      now.getTime() + env.AUTH_SESSION_TTL_HOURS * 60 * 60 * 1000
    );

    await withTransaction(
      async (tx) => {
        if (previousRawToken) {
          await tx.userSession.updateMany({
            where: { tokenHash: hashToken(previousRawToken), revokedAt: null },
            data: { revokedAt: now },
          });
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: now,
          },
        });

        await tx.userSession.create({
          data: {
            userId: user.id,
            tokenHash: sessionPair.tokenHash,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            expiresAt,
          },
        });

        await this.auditService.record(
          {
            actorId: user.id,
            action: "LOGIN_SUCCEEDED",
            entityType: "User",
            entityId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            newData: { role: user.role, portal: parsed.portal },
          },
          tx
        );
      },
      this.db,
      "UserSession"
    );

    await resetRateLimit(`login:acct:${normalizedEmail}`, this.db);

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isEmailVerified: user.isEmailVerified,
        preferredLanguage: user.preferredLanguage,
      },
      signedCookieValue: signSessionCookie(sessionPair.rawToken),
      expiresAt,
      redirectTo: getDashboardPathForRole(user.role),
    };
  }

  async logout(signedCookieValue: string | undefined, meta: RequestMeta): Promise<void> {
    const rawToken = verifySessionCookie(signedCookieValue);
    if (!rawToken) {
      return;
    }

    const tokenHash = hashToken(rawToken);
    const session = await executeDbOperation(
      () =>
        this.db.userSession.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true, revokedAt: true },
        }),
      "UserSession"
    );

    if (!session || session.revokedAt) {
      return;
    }

    await withTransaction(
      async (tx) => {
        await tx.userSession.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });

        await this.auditService.record(
          {
            actorId: session.userId,
            action: "LOGOUT",
            entityType: "UserSession",
            entityId: session.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx
        );
      },
      this.db,
      "UserSession"
    );
  }

  async verifyEmail(rawToken: string, meta: RequestMeta) {
    const trimmed = rawToken.trim();
    if (trimmed.length < 16) {
      throw new ValidationError("Invalid email verification token.");
    }

    const tokenHash = hashToken(trimmed);
    const now = new Date();

    const record = await executeDbOperation(
      () =>
        this.db.emailVerificationToken.findUnique({
          where: { tokenHash },
          include: { user: { select: { id: true, email: true, isEmailVerified: true } } },
        }),
      "EmailVerificationToken"
    );

    if (!record || record.usedAt !== null || record.expiresAt <= now) {
      throw new ValidationError("Verification link is invalid or has expired.");
    }

    await withTransaction(
      async (tx) => {
        await tx.emailVerificationToken.update({
          where: { id: record.id },
          data: { usedAt: now },
        });

        await tx.user.update({
          where: { id: record.userId },
          data: {
            isEmailVerified: true,
            emailVerifiedAt: now,
          },
        });

        await this.auditService.record(
          {
            actorId: record.userId,
            action: "EMAIL_VERIFIED",
            entityType: "User",
            entityId: record.userId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx
        );
      },
      this.db,
      "EmailVerificationToken"
    );

    return {
      verified: true,
      email: record.email,
    };
  }

  async resendVerificationEmail(emailInput: string, meta: RequestMeta) {
    const { email } = emailOnlySchema.parse({ email: emailInput });
    const normalizedEmail = email.toLowerCase();

    if (meta.ipAddress) {
      await consumeRateLimit(
        {
          key: `verify-resend:ip:${meta.ipAddress}`,
          maxAttempts: 10,
          windowMs: EMAIL_RESEND_WINDOW_MS,
        },
        this.db
      );
    }

    await consumeRateLimit(
      {
        key: `verify-resend:acct:${normalizedEmail}`,
        maxAttempts: EMAIL_RESEND_MAX_ATTEMPTS,
        windowMs: EMAIL_RESEND_WINDOW_MS,
      },
      this.db
    );

    const user = await executeDbOperation(
      () => this.db.user.findUnique({ where: { email: normalizedEmail } }),
      "User"
    );

    if (!user || !user.isActive || user.isEmailVerified) {
      return {
        accepted: true,
        emailDelivered: false,
      };
    }

    const tokenPair = generateOpaqueToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);

    await withTransaction(
      async (tx) => {
        await tx.emailVerificationToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });

        await tx.emailVerificationToken.create({
          data: {
            userId: user.id,
            email: normalizedEmail,
            tokenHash: tokenPair.tokenHash,
            expiresAt,
          },
        });

        await this.auditService.record(
          {
            actorId: user.id,
            action: "VERIFICATION_EMAIL_RESENT",
            entityType: "User",
            entityId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx
        );
      },
      this.db,
      "EmailVerificationToken"
    );

    const env = getServerEnv();
    const verifyUrl = `${env.NEXT_PUBLIC_APP_URL}/verify-email?token=${encodeURIComponent(tokenPair.rawToken)}`;
    const result = await sendAuthEmail({
      to: normalizedEmail,
      subject: "Verify your CivicPulse AI email address",
      text: `Verify your CivicPulse AI email address by opening: ${verifyUrl}`,
      html: `<p>Please verify your <strong>CivicPulse AI</strong> email address (valid for 24 hours): <a href="${verifyUrl}">Verify Email</a></p>`,
      purpose: "EMAIL_VERIFICATION",
      actionUrl: verifyUrl,
    });

    return {
      accepted: true,
      emailDelivered: result.delivered,
      devEmailOutboxId: result.devOutboxId,
    };
  }

  async requestPasswordReset(emailInput: string, meta: RequestMeta) {
    const { email } = emailOnlySchema.parse({ email: emailInput });
    const normalizedEmail = email.toLowerCase();

    if (meta.ipAddress) {
      await consumeRateLimit(
        {
          key: `forgot:ip:${meta.ipAddress}`,
          maxAttempts: 10,
          windowMs: EMAIL_RESEND_WINDOW_MS,
        },
        this.db
      );
    }

    await consumeRateLimit(
      {
        key: `forgot:acct:${normalizedEmail}`,
        maxAttempts: EMAIL_RESEND_MAX_ATTEMPTS,
        windowMs: EMAIL_RESEND_WINDOW_MS,
      },
      this.db
    );

    const user = await executeDbOperation(
      () => this.db.user.findUnique({ where: { email: normalizedEmail } }),
      "User"
    );

    if (!user || !user.isActive) {
      return {
        accepted: true,
        emailDelivered: false,
      };
    }

    const tokenPair = generateOpaqueToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    await withTransaction(
      async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });

        await tx.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: tokenPair.tokenHash,
            expiresAt,
          },
        });

        await this.auditService.record(
          {
            actorId: user.id,
            action: "PASSWORD_RESET_REQUESTED",
            entityType: "User",
            entityId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx
        );
      },
      this.db,
      "PasswordResetToken"
    );

    const env = getServerEnv();
    const resetUrl = `${env.NEXT_PUBLIC_APP_URL}/reset-password?token=${encodeURIComponent(tokenPair.rawToken)}`;
    const result = await sendAuthEmail({
      to: normalizedEmail,
      subject: "Reset your CivicPulse AI password",
      text: `A password reset was requested for your CivicPulse AI account. Open this link within 30 minutes: ${resetUrl}`,
      html: `<p>A password reset was requested for your <strong>CivicPulse AI</strong> account.</p><p>Reset your password within 30 minutes: <a href="${resetUrl}">Reset Password</a></p>`,
      purpose: "PASSWORD_RESET",
      actionUrl: resetUrl,
    });

    return {
      accepted: true,
      emailDelivered: result.delivered,
      devEmailOutboxId: result.devOutboxId,
    };
  }

  async resetPassword(input: ResetPasswordInput, meta: RequestMeta) {
    const parsed = resetPasswordSchema.parse(input);
    const tokenHash = hashToken(parsed.token);
    const now = new Date();

    const record = await executeDbOperation(
      () =>
        this.db.passwordResetToken.findUnique({
          where: { tokenHash },
          include: { user: { select: { id: true, isActive: true } } },
        }),
      "PasswordResetToken"
    );

    if (!record || !record.user.isActive || record.usedAt !== null || record.expiresAt <= now) {
      throw new ValidationError("Password reset link is invalid or has expired.");
    }

    const newPasswordHash = await hashPassword(parsed.password);

    await withTransaction(
      async (tx) => {
        await tx.passwordResetToken.update({
          where: { id: record.id },
          data: { usedAt: now },
        });

        await tx.user.update({
          where: { id: record.userId },
          data: {
            passwordHash: newPasswordHash,
            passwordUpdatedAt: now,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });

        // Revoke all active sessions when password is reset
        await tx.userSession.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: now },
        });

        await this.auditService.record(
          {
            actorId: record.userId,
            action: "PASSWORD_RESET_COMPLETED",
            entityType: "User",
            entityId: record.userId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx
        );
      },
      this.db,
      "PasswordResetToken"
    );

    return { reset: true };
  }
}
