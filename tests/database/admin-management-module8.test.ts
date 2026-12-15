import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import nodemailer from "nodemailer";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import {
  clearDevEmailOutbox,
  generateOpaqueToken,
  getDevEmailOutbox,
  hashPassword,
  validateSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { AdminManagementService, AuthService } from "@/services";

const STRONG_PASSWORD = "AdminPortal#2026!Secure";

describe("Module 8 Step 1: AdminManagementService Backend Service", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;
  let adminService: AdminManagementService;
  let authService: AuthService;

  let superAdminId: string;
  let officerId: string;
  let citizenId: string;

  const originalEnv = { ...process.env };

  beforeAll(async () => {
    pglite = new PGlite();
    const migrationsRoot = path.resolve(
      import.meta.dirname,
      "../../prisma/migrations"
    );
    const migrationDirs = fs
      .readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    for (const dir of migrationDirs) {
      const sqlPath = path.join(migrationsRoot, dir, "migration.sql");
      if (fs.existsSync(sqlPath)) {
        await pglite.exec(fs.readFileSync(sqlPath, "utf8"));
      }
    }

    socketServer = new PGLiteSocketServer({
      db: pglite,
      host: "127.0.0.1",
      port: 0,
    });
    await socketServer.start();

    const connectionString = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
    process.env.DATABASE_URL = connectionString;
    process.env.AUTH_SECRET =
      "civicpulse-module8-admin-service-test-secret-32";
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    adminService = new AdminManagementService(prisma);
    authService = new AuthService(prisma);
  }, 30_000);

  beforeEach(async () => {
    clearDevEmailOutbox();
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    await prisma.auditLog.deleteMany({});
    await prisma.authRateLimit.deleteMany({});
    await prisma.passwordResetToken.deleteMany({});
    await prisma.emailVerificationToken.deleteMany({});
    await prisma.userSession.deleteMany({});
    await prisma.notificationPreference.deleteMany({});
    await prisma.user.deleteMany({});

    const passwordHash = await hashPassword(STRONG_PASSWORD);

    const [superAdmin, officer, citizen] = await Promise.all([
      prisma.user.create({
        data: {
          email: "superadmin.test@civicpulse.in",
          fullName: "National Super Admin",
          passwordHash,
          role: "SUPER_ADMIN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "officer.test@civicpulse.in",
          fullName: "Ward Officer",
          passwordHash,
          role: "OFFICER",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "citizen.test@civicpulse.in",
          fullName: "Citizen User",
          passwordHash,
          role: "CITIZEN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
    ]);

    superAdminId = superAdmin.id;
    officerId = officer.id;
    citizenId = citizen.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetServerEnvCache();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  describe("createAdmin() & Invitation Onboarding", () => {
    it("creates an ADMIN via one-time invitation email, writes NotificationPreference + AuditLog, never leaks raw token, and completes login", async () => {
      const result = await adminService.createAdmin(
        {
          fullName: "Priya Nair",
          email: "Priya.Nair@CivicPulse.in",
          phone: "9876543210",
          preferredLanguage: "en-IN",
        },
        { id: superAdminId, role: "SUPER_ADMIN" },
        { ipAddress: "127.0.0.1", requestId: "req-create-admin-1" }
      );

      expect(result.admin.role).toBe("ADMIN");
      expect(result.admin.email).toBe("priya.nair@civicpulse.in");
      expect(result.admin.phone).toBe("+919876543210");
      expect(result.admin.isActive).toBe(true);
      expect(result.admin.isEmailVerified).toBe(false);
      expect("passwordHash" in result.admin).toBe(false);
      expect(result.invitationSent).toBe(true);
      expect(result.deliveryProvider).toBe("dev-outbox");
      expect(result.devEmailOutboxId).toBeTruthy();
      expect(result.setupInvitationExpiresAt).toBeInstanceOf(Date);
      expect(JSON.stringify(result)).not.toContain("token=");

      const pref = await prisma.notificationPreference.findUniqueOrThrow({
        where: { userId: result.admin.id },
      });
      expect(pref).toMatchObject({
        emailEnabled: true,
        smsEnabled: true,
        inAppEnabled: true,
        pushEnabled: false,
      });

      const audit = await prisma.auditLog.findFirstOrThrow({
        where: { entityId: result.admin.id, action: "ADMIN_CREATED" },
      });
      expect(audit.actorId).toBe(superAdminId);
      expect(audit.requestId).toBe("req-create-admin-1");
      expect(JSON.stringify(audit.newData)).not.toContain("tokenHash");
      expect(JSON.stringify(audit.newData)).not.toContain("rawToken");

      const outbox = getDevEmailOutbox("priya.nair@civicpulse.in");
      expect(outbox).toHaveLength(1);
      expect(outbox[0].purpose).toBe("PASSWORD_RESET");

      const setupUrl = new URL(outbox[0].actionUrl);
      const rawInviteToken = setupUrl.searchParams.get("token");
      expect(rawInviteToken).toBeTruthy();

      const resetOutcome = await authService.resetPassword(
        {
          token: rawInviteToken!,
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
        },
        { ipAddress: "127.0.0.1", requestId: "req-reset-invite-1" }
      );
      expect(resetOutcome.reset).toBe(true);

      const dbAdmin = await prisma.user.findUniqueOrThrow({
        where: { id: result.admin.id },
      });
      expect(dbAdmin.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
      expect(await verifyPassword(STRONG_PASSWORD, dbAdmin.passwordHash!)).toBe(true);

      const loginOutcome = await authService.login(
        {
          email: "priya.nair@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { ipAddress: "127.0.0.1", requestId: "req-login-invite-1" }
      );
      expect(loginOutcome.user.role).toBe("ADMIN");
      expect(loginOutcome.redirectTo).toBe("/dashboard/admin");
    });

    it("supports direct Argon2id password creation and skips invitation email", async () => {
      const result = await adminService.createAdmin(
        {
          fullName: "Arjun Verma",
          email: "arjun.verma@civicpulse.in",
          password: STRONG_PASSWORD,
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      expect(result.admin.role).toBe("ADMIN");
      expect(result.admin.isEmailVerified).toBe(true);
      expect(result.invitationSent).toBe(false);
      expect(getDevEmailOutbox("arjun.verma@civicpulse.in")).toHaveLength(0);

      const loginOutcome = await authService.login(
        {
          email: "arjun.verma@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-direct-login-1" }
      );
      expect(loginOutcome.user.id).toBe(result.admin.id);
    });

    it("rejects role escalation fields from input and enforces email/phone uniqueness without sending invite emails on failure", async () => {
      await expect(
        adminService.createAdmin(
          {
            fullName: "Escalation Attempt",
            email: "escalate@civicpulse.in",
            role: "SUPER_ADMIN",
          } as unknown as Parameters<AdminManagementService["createAdmin"]>[0],
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow();

      await adminService.createAdmin(
        {
          fullName: "Existing Admin",
          email: "duplicate@civicpulse.in",
          phone: "+919123456789",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      clearDevEmailOutbox();

      await expect(
        adminService.createAdmin(
          {
            fullName: "Duplicate Email",
            email: "duplicate@civicpulse.in",
          },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(ConflictError);

      await expect(
        adminService.createAdmin(
          {
            fullName: "Duplicate Phone",
            email: "unique.email@civicpulse.in",
            phone: "9123456789",
          },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(ConflictError);

      expect(getDevEmailOutbox()).toHaveLength(0);
    });
  });

  describe("Authorization Isolation", () => {
    it("blocks ADMIN, OFFICER, CITIZEN, and inactive SUPER_ADMIN actors across all service methods", async () => {
      const { admin } = await adminService.createAdmin(
        {
          fullName: "Regular Admin",
          email: "regular.admin@civicpulse.in",
          password: STRONG_PASSWORD,
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      const unauthorizedActors = [
        { id: admin.id, role: "ADMIN" as const },
        { id: officerId, role: "OFFICER" as const },
        { id: citizenId, role: "CITIZEN" as const },
      ];

      for (const actor of unauthorizedActors) {
        await expect(adminService.listAdmins({}, actor)).rejects.toThrow(
          AuthorizationError
        );
        await expect(adminService.getAdminById(admin.id, actor)).rejects.toThrow(
          AuthorizationError
        );
        await expect(
          adminService.createAdmin(
            { fullName: "Blocked", email: "blocked@civicpulse.in" },
            actor
          )
        ).rejects.toThrow(AuthorizationError);
        await expect(
          adminService.updateAdmin({ adminUserId: admin.id, fullName: "Hack" }, actor)
        ).rejects.toThrow(AuthorizationError);
        await expect(
          adminService.setAdminActiveStatus(
            { adminUserId: admin.id, isActive: false },
            actor
          )
        ).rejects.toThrow(AuthorizationError);
        await expect(adminService.deleteAdmin(actor)).rejects.toThrow(
          AuthorizationError
        );
      }

      await prisma.user.update({
        where: { id: superAdminId },
        data: { isActive: false },
      });

      await expect(
        adminService.listAdmins({}, { id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(AuthorizationError);
    });
  });

  describe("listAdmins() & getAdminById()", () => {
    it("paginates, searches, filters ADMIN accounts cleanly, and throws NotFound for non-ADMIN IDs", async () => {
      const a1 = await adminService.createAdmin(
        { fullName: "Meera Krishnan", email: "meera@civicpulse.in", password: STRONG_PASSWORD },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      const a2 = await adminService.createAdmin(
        { fullName: "Rohan Deshmukh", email: "rohan@civicpulse.in" },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      await adminService.setAdminActiveStatus(
        { adminUserId: a2.admin.id, isActive: false, reason: "Leave" },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      const allAdmins = await adminService.listAdmins(
        { page: 1, pageSize: 10 },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      expect(allAdmins.items).toHaveLength(2);
      expect(allAdmins.items.every((u) => u.role === "ADMIN")).toBe(true);
      expect(allAdmins.items.every((u) => !("passwordHash" in u))).toBe(true);

      const activeSearch = await adminService.listAdmins(
        { search: "meera", isActive: true },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      expect(activeSearch.items).toHaveLength(1);
      expect(activeSearch.items[0].id).toBe(a1.admin.id);
      expect(activeSearch.items[0].isEmailVerified).toBe(true);

      const fetched = await adminService.getAdminById(a1.admin.id, {
        id: superAdminId,
        role: "SUPER_ADMIN",
      });
      expect(fetched.email).toBe("meera@civicpulse.in");

      await expect(
        adminService.getAdminById(superAdminId, { id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(NotFoundError);
      await expect(
        adminService.getAdminById(officerId, { id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(NotFoundError);
      await expect(
        adminService.getAdminById(citizenId, { id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe("updateAdmin(), setAdminActiveStatus() & Hard-Delete Protection", () => {
    it("updates permitted ADMIN fields only and records ADMIN_UPDATED audit log", async () => {
      const { admin } = await adminService.createAdmin(
        {
          fullName: "Kiran Rao",
          email: "kiran.rao@civicpulse.in",
          phone: "9811111111",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      await expect(
        adminService.updateAdmin(
          {
            adminUserId: admin.id,
            role: "SUPER_ADMIN",
          } as unknown as Parameters<AdminManagementService["updateAdmin"]>[0],
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow();

      await expect(
        adminService.updateAdmin(
          {
            adminUserId: admin.id,
            isActive: false,
          } as unknown as Parameters<AdminManagementService["updateAdmin"]>[0],
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow();

      await expect(
        adminService.updateAdmin(
          {
            adminUserId: officerId,
            fullName: "Wrong Target",
          },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(AuthorizationError);

      const updated = await adminService.updateAdmin(
        {
          adminUserId: admin.id,
          fullName: "Kiran N. Rao",
          phone: null,
          preferredLanguage: "hi-IN",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      expect(updated.fullName).toBe("Kiran N. Rao");
      expect(updated.phone).toBeNull();
      expect(updated.preferredLanguage).toBe("hi-IN");

      const updateAudit = await prisma.auditLog.findFirstOrThrow({
        where: { entityId: admin.id, action: "ADMIN_UPDATED" },
      });
      expect(updateAudit.previousData).toMatchObject({
        fullName: "Kiran Rao",
        phone: "+919811111111",
      });
      expect(updateAudit.newData).toMatchObject({
        fullName: "Kiran N. Rao",
        phone: null,
        preferredLanguage: "hi-IN",
      });
    });

    it("prevents self-deactivation, blocks non-ADMIN targets, revokes sessions/tokens on deactivation, and forbids hard deletion", async () => {
      await expect(
        adminService.setAdminActiveStatus(
          { adminUserId: superAdminId, isActive: false },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(ValidationError);

      await expect(
        adminService.setAdminActiveStatus(
          { adminUserId: officerId, isActive: false },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(AuthorizationError);

      const { admin } = await adminService.createAdmin(
        {
          fullName: "Vikram Sethi",
          email: "vikram.sethi@civicpulse.in",
          password: STRONG_PASSWORD,
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      const loginResult = await authService.login(
        {
          email: "vikram.sethi@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-deactivate-login-1" }
      );
      expect(
        await validateSessionToken(loginResult.signedCookieValue, prisma)
      ).not.toBeNull();

      const pendingReset = generateOpaqueToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: admin.id,
          tokenHash: pendingReset.tokenHash,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const deactivated = await adminService.setAdminActiveStatus(
        {
          adminUserId: admin.id,
          isActive: false,
          reason: "Transferred out of civic cell",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      expect(deactivated.admin.isActive).toBe(false);
      expect(deactivated.revokedSessionsCount).toBe(1);
      expect(
        await validateSessionToken(loginResult.signedCookieValue, prisma)
      ).toBeNull();

      const tokenRow = await prisma.passwordResetToken.findUniqueOrThrow({
        where: { tokenHash: pendingReset.tokenHash },
      });
      expect(tokenRow.usedAt).not.toBeNull();

      const reactivated = await adminService.setAdminActiveStatus(
        { adminUserId: admin.id, isActive: true, reason: "Reinstated" },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      expect(reactivated.admin.isActive).toBe(true);

      const statusAudits = await prisma.auditLog.findMany({
        where: {
          entityId: admin.id,
          action: { in: ["ADMIN_DEACTIVATED", "ADMIN_ACTIVATED"] },
        },
      });
      expect(statusAudits).toHaveLength(2);

      await expect(
        adminService.deleteAdmin({ id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(ValidationError);
    });
  });

  describe("SMTP Delivery Resilience, Multi-Session Revocation & Audit Metadata", () => {
    it("delivers invitation email via configured SMTP transport with HTML-escaped name and never exposes raw token", async () => {
      process.env.NOTIFICATION_EMAIL_PROVIDER = "smtp";
      process.env.SMTP_HOST = "smtp.civicpulse.local";
      process.env.SMTP_PORT = "587";
      process.env.SMTP_FROM = "noreply@civicpulse.in";
      resetServerEnvCache();

      const sendMailMock = vi.fn<
        (message: { to: string; html: string; text: string }) => Promise<{
          accepted: string[];
          rejected: string[];
          messageId: string;
        }>
      >(async () => ({
        accepted: ["asha.devi@civicpulse.in"],
        rejected: [],
        messageId: "<msg-smtp-1@civicpulse.local>",
      }));
      vi.spyOn(nodemailer, "createTransport").mockReturnValue({
        sendMail: sendMailMock,
      } as unknown as ReturnType<typeof nodemailer.createTransport>);

      const result = await adminService.createAdmin(
        {
          fullName: "Asha <script>alert(1)</script> Devi",
          email: "asha.devi@civicpulse.in",
          preferredLanguage: "hi-IN",
        },
        { id: superAdminId, role: "SUPER_ADMIN" },
        {
          ipAddress: "10.10.0.5",
          userAgent: "Vitest-AdminSuite/1.0",
          requestId: "req-smtp-ok-1",
        }
      );

      expect(result.invitationSent).toBe(true);
      expect(result.emailDelivered).toBe(true);
      expect(result.deliveryProvider).toBe("smtp");
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      const sentMessage = sendMailMock.mock.calls[0][0];
      expect(sentMessage.to).toBe("asha.devi@civicpulse.in");
      expect(sentMessage.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(sentMessage.html).not.toContain("<script>");
      expect(sentMessage.text).toContain("/reset-password?token=");
      expect(JSON.stringify(result)).not.toContain("token=");
    });

    it("keeps committed ADMIN intact and returns emailDelivered: false if SMTP fails or SMTP is disabled in production", async () => {
      process.env.NOTIFICATION_EMAIL_PROVIDER = "smtp";
      process.env.SMTP_HOST = "smtp.civicpulse.local";
      resetServerEnvCache();

      vi.spyOn(nodemailer, "createTransport").mockReturnValue({
        sendMail: vi.fn(async () => {
          throw Object.assign(new Error("Connection refused"), {
            code: "ECONNREFUSED",
          });
        }),
      } as unknown as ReturnType<typeof nodemailer.createTransport>);

      const failedSmtpResult = await adminService.createAdmin(
        {
          fullName: "Fallback Resilient Admin",
          email: "smtp.fail@civicpulse.in",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      expect(failedSmtpResult.invitationSent).toBe(true);
      expect(failedSmtpResult.emailDelivered).toBe(false);
      expect(failedSmtpResult.deliveryProvider).toBe("smtp");

      const persistedUser = await prisma.user.findUniqueOrThrow({
        where: { id: failedSmtpResult.admin.id },
      });
      expect(persistedUser.role).toBe("ADMIN");

      // Production without SMTP falls back safely to provider: "none"
      vi.restoreAllMocks();
      vi.stubEnv("NODE_ENV", "production");
      process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
      delete process.env.SMTP_HOST;
      resetServerEnvCache();

      const prodNoneResult = await adminService.createAdmin(
        {
          fullName: "Production Unconfigured Mailer",
          email: "prod.none@civicpulse.in",
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      expect(prodNoneResult.invitationSent).toBe(true);
      expect(prodNoneResult.emailDelivered).toBe(false);
      expect(prodNoneResult.deliveryProvider).toBe("none");
      expect(getDevEmailOutbox("prod.none@civicpulse.in")).toHaveLength(0);
    });

    it("revokes multiple sessions, blocks deactivated login, preserves lastLoginAt and audit request metadata, and handles boundary validations", async () => {
      const { admin } = await adminService.createAdmin(
        {
          fullName: "Multi Session Admin",
          email: "multisession@civicpulse.in",
          phone: "9822222222",
          password: STRONG_PASSWORD,
        },
        { id: superAdminId, role: "SUPER_ADMIN" },
        {
          ipAddress: "10.0.0.10",
          userAgent: "CivicPulse-Browser",
          requestId: "req-meta-create",
        }
      );

      await adminService.createAdmin(
        {
          fullName: "Phone Owner Admin",
          email: "phoneowner@civicpulse.in",
          phone: "9833333333",
          password: STRONG_PASSWORD,
        },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );

      const sessionOne = await authService.login(
        {
          email: "multisession@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-multi-login-1" }
      );
      const sessionTwo = await authService.login(
        {
          email: "multisession@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-multi-login-2" }
      );

      const inspected = await adminService.getAdminById(admin.id, {
        id: superAdminId,
        role: "SUPER_ADMIN",
      });
      expect(inspected.lastLoginAt).toBeInstanceOf(Date);
      expect(inspected.passwordUpdatedAt).toBeInstanceOf(Date);

      await expect(
        adminService.getAdminById("   ", { id: superAdminId, role: "SUPER_ADMIN" })
      ).rejects.toThrow(ValidationError);

      await expect(
        adminService.updateAdmin(
          { adminUserId: admin.id },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow();

      await expect(
        adminService.updateAdmin(
          { adminUserId: admin.id, phone: "9833333333" },
          { id: superAdminId, role: "SUPER_ADMIN" }
        )
      ).rejects.toThrow(ConflictError);

      const superAdminsBefore = await prisma.user.count({
        where: { role: "SUPER_ADMIN", isActive: true },
      });

      const deactivation = await adminService.setAdminActiveStatus(
        {
          adminUserId: admin.id,
          isActive: false,
          reason: "Security review suspension",
        },
        { id: superAdminId, role: "SUPER_ADMIN" },
        {
          ipAddress: "10.0.0.11",
          userAgent: "CivicPulse-SuperConsole",
          requestId: "req-meta-deactivate",
        }
      );

      expect(deactivation.revokedSessionsCount).toBe(2);
      expect(
        await validateSessionToken(sessionOne.signedCookieValue, prisma)
      ).toBeNull();
      expect(
        await validateSessionToken(sessionTwo.signedCookieValue, prisma)
      ).toBeNull();

      await expect(
        authService.login(
          {
            email: "multisession@civicpulse.in",
            password: STRONG_PASSWORD,
            portal: "admin",
          },
          { requestId: "req-blocked-login" }
        )
      ).rejects.toThrow(AuthenticationError);

      const superAdminsAfter = await prisma.user.count({
        where: { role: "SUPER_ADMIN", isActive: true },
      });
      expect(superAdminsAfter).toBe(superAdminsBefore);

      const deactivateAudit = await prisma.auditLog.findFirstOrThrow({
        where: { entityId: admin.id, action: "ADMIN_DEACTIVATED" },
      });
      expect(deactivateAudit.ipAddress).toBe("10.0.0.11");
      expect(deactivateAudit.userAgent).toBe("CivicPulse-SuperConsole");
      expect(deactivateAudit.requestId).toBe("req-meta-deactivate");

      await adminService.setAdminActiveStatus(
        { adminUserId: admin.id, isActive: true },
        { id: superAdminId, role: "SUPER_ADMIN" }
      );
      const relogin = await authService.login(
        {
          email: "multisession@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-relogin-after-activate" }
      );
      expect(relogin.user.id).toBe(admin.id);
    });
  });
});
