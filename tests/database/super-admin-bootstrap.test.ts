import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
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
  AuthorizationError,
  ConfigurationError,
  ConflictError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import { verifyPassword } from "@/lib/auth";
import { AuthService, BootstrapService } from "@/services";

const VALID_BOOTSTRAP_SECRET =
  "bootstrap-test-secret-minimum-32-characters-long-987654";
const STRONG_PASSWORD = "SuperAdmin#2026!Secure";

describe("SUPER_ADMIN Bootstrap Service & Concurrency Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;
  let bootstrapService: BootstrapService;
  let authService: AuthService;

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
      "civicpulse-bootstrap-test-auth-secret-32-chars-min";
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    bootstrapService = new BootstrapService(prisma);
    authService = new AuthService(prisma);
  }, 30_000);

  beforeEach(async () => {
    process.env.SUPER_ADMIN_BOOTSTRAP_SECRET = VALID_BOOTSTRAP_SECRET;
    resetServerEnvCache();

    await prisma.auditLog.deleteMany({});
    await prisma.authRateLimit.deleteMany({});
    await prisma.userSession.deleteMany({});
    await prisma.notificationPreference.deleteMany({});
    await prisma.user.deleteMany({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  describe("Bootstrap Success & Authentication Compatibility", () => {
    it("creates the first active SUPER_ADMIN with Argon2id hash, NotificationPreference, AuditLog, and login compatibility", async () => {
      const result = await bootstrapService.bootstrapFirstSuperAdmin({
        bootstrapSecret: VALID_BOOTSTRAP_SECRET,
        fullName: "National Nodal Officer",
        email: "SuperAdmin@CivicPulse.in",
        phone: "9876543210",
        password: STRONG_PASSWORD,
      });

      expect(result.user.role).toBe("SUPER_ADMIN");
      expect(result.user.email).toBe("superadmin@civicpulse.in");
      expect(result.user.phone).toBe("+919876543210");
      expect(result.user.isActive).toBe(true);
      expect(result.user.isEmailVerified).toBe(true);
      expect("passwordHash" in result.user).toBe(false);

      expect(result.notificationPreference).toMatchObject({
        emailEnabled: true,
        smsEnabled: true,
        inAppEnabled: true,
        pushEnabled: false,
        digestFrequency: "IMMEDIATE",
      });

      const dbUser = await prisma.user.findUniqueOrThrow({
        where: { id: result.user.id },
      });
      expect(dbUser.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
      expect(dbUser.emailVerifiedAt).toBeTruthy();
      expect(dbUser.passwordUpdatedAt).toBeTruthy();
      expect(
        await verifyPassword(STRONG_PASSWORD, dbUser.passwordHash ?? "")
      ).toBe(true);

      const auditLog = await prisma.auditLog.findFirst({
        where: {
          actorId: result.user.id,
          action: "SUPER_ADMIN_BOOTSTRAPPED",
          entityId: result.user.id,
        },
      });
      expect(auditLog).toBeTruthy();
      expect(auditLog?.newData).toMatchObject({
        email: "superadmin@civicpulse.in",
        role: "SUPER_ADMIN",
        method: "CLI_BOOTSTRAP",
      });

      const loginResult = await authService.login(
        {
          email: "superadmin@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { requestId: "req-boot-login", ipAddress: "127.0.0.1" }
      );
      expect(loginResult.user.role).toBe("SUPER_ADMIN");
      expect(loginResult.redirectTo).toBe("/dashboard/super-admin");
    });
  });

  describe("Security, Validation & Anti-Elevation Guards", () => {
    it("rejects missing, short, or invalid bootstrap secrets without creating records", async () => {
      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: "wrong-secret-value-that-does-not-match",
          fullName: "Nodal Admin",
          email: "admin1@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(AuthorizationError);

      delete process.env.SUPER_ADMIN_BOOTSTRAP_SECRET;
      resetServerEnvCache();
      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Nodal Admin",
          email: "admin1@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(ConfigurationError);

      process.env.SUPER_ADMIN_BOOTSTRAP_SECRET = "too-short-secret";
      resetServerEnvCache();
      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: "too-short-secret",
          fullName: "Nodal Admin",
          email: "admin1@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(ConfigurationError);

      expect(await prisma.user.count()).toBe(0);
    });

    it("rejects weak passwords, invalid email/phone formats, and unexpected fields", async () => {
      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Nodal Admin",
          email: "valid.admin@civicpulse.in",
          password: "weak",
        })
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Nodal Admin",
          email: "not-an-email",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Nodal Admin",
          email: "valid.admin@civicpulse.in",
          phone: "12345",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Nodal Admin",
          email: "valid.admin@civicpulse.in",
          password: STRONG_PASSWORD,
          role: "ADMIN",
        } as never)
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it("refuses duplicate email/phone and never elevates existing CITIZEN, OFFICER, or ADMIN users", async () => {
      for (const existingRole of ["CITIZEN", "OFFICER", "ADMIN"] as const) {
        const email = `existing.${existingRole.toLowerCase()}@civicpulse.in`;
        const phone =
          existingRole === "CITIZEN"
            ? "+919111111111"
            : existingRole === "OFFICER"
              ? "+919222222222"
              : "+919333333333";

        const existingUser = await prisma.user.create({
          data: {
            email,
            phone,
            fullName: `Existing ${existingRole}`,
            role: existingRole,
          },
        });

        await expect(
          bootstrapService.bootstrapFirstSuperAdmin({
            bootstrapSecret: VALID_BOOTSTRAP_SECRET,
            fullName: "Attempted Escalation",
            email,
            password: STRONG_PASSWORD,
          })
        ).rejects.toBeInstanceOf(ConflictError);

        await expect(
          bootstrapService.bootstrapFirstSuperAdmin({
            bootstrapSecret: VALID_BOOTSTRAP_SECRET,
            fullName: "Attempted Phone Collision",
            email: `fresh.${existingRole.toLowerCase()}@civicpulse.in`,
            phone,
            password: STRONG_PASSWORD,
          })
        ).rejects.toBeInstanceOf(ConflictError);

        const refreshed = await prisma.user.findUniqueOrThrow({
          where: { id: existingUser.id },
        });
        expect(refreshed.role).toBe(existingRole);
      }
    });
  });

  describe("One-Time Enforcement, Transaction Rollback & Concurrency", () => {
    it("allows the first bootstrap and blocks any subsequent bootstrap attempts", async () => {
      await bootstrapService.bootstrapFirstSuperAdmin({
        bootstrapSecret: VALID_BOOTSTRAP_SECRET,
        fullName: "Primary Super Admin",
        email: "primary.super@civicpulse.in",
        password: STRONG_PASSWORD,
      });

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Second Super Admin",
          email: "second.super@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(ConflictError);

      expect(
        await prisma.user.count({ where: { role: "SUPER_ADMIN" } })
      ).toBe(1);
    });

    it("rolls back completely if NotificationPreference or AuditLog creation fails", async () => {
      const originalTransaction = prisma.$transaction.bind(prisma);

      vi.spyOn(prisma, "$transaction").mockImplementationOnce(
        async (fn: unknown, options?: unknown) => {
          return originalTransaction(async (tx) => {
            vi.spyOn(tx.notificationPreference, "create").mockRejectedValueOnce(
              new Error("Simulated preference failure")
            );
            return (fn as (client: typeof tx) => Promise<unknown>)(tx);
          }, options as never);
        }
      );

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Rollback Test 1",
          email: "rollback1@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toThrow();

      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.notificationPreference.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);

      vi.spyOn(prisma, "$transaction").mockImplementationOnce(
        async (fn: unknown, options?: unknown) => {
          return originalTransaction(async (tx) => {
            vi.spyOn(tx.auditLog, "create").mockRejectedValueOnce(
              new Error("Simulated audit log failure")
            );
            return (fn as (client: typeof tx) => Promise<unknown>)(tx);
          }, options as never);
        }
      );

      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Rollback Test 2",
          email: "rollback2@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toThrow();

      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.notificationPreference.count()).toBe(0);
      expect(await prisma.auditLog.count()).toBe(0);
    });

    it("serializes simultaneous bootstrap attempts under advisory lock so strictly one succeeds", async () => {
      const outcomes = await Promise.allSettled([
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Concurrent One",
          email: "concurrent1@civicpulse.in",
          password: STRONG_PASSWORD,
        }),
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Concurrent Two",
          email: "concurrent2@civicpulse.in",
          password: STRONG_PASSWORD,
        }),
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: VALID_BOOTSTRAP_SECRET,
          fullName: "Concurrent Three",
          email: "concurrent3@civicpulse.in",
          password: STRONG_PASSWORD,
        }),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
      const rejected = outcomes.filter((o) => o.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(2);
      for (const failure of rejected) {
        expect((failure as PromiseRejectedResult).reason).toBeInstanceOf(
          ConflictError
        );
      }

      expect(
        await prisma.user.count({ where: { role: "SUPER_ADMIN" } })
      ).toBe(1);
    });
  });

  describe("Sensitive-Data Redaction", () => {
    it("never exposes bootstrap secret, plaintext password, or passwordHash in logs, audit entries, or responses", async () => {
      const capturedOutput: string[] = [];
      const stdoutSpy = vi
        .spyOn(process.stdout, "write")
        .mockImplementation((chunk: unknown) => {
          capturedOutput.push(String(chunk));
          return true;
        });
      const stderrSpy = vi
        .spyOn(process.stderr, "write")
        .mockImplementation((chunk: unknown) => {
          capturedOutput.push(String(chunk));
          return true;
        });

      const wrongSecret = "wrong-bootstrap-secret-never-logged-123456";
      await expect(
        bootstrapService.bootstrapFirstSuperAdmin({
          bootstrapSecret: wrongSecret,
          fullName: "Audit Safety Admin",
          email: "safe.super@civicpulse.in",
          password: STRONG_PASSWORD,
        })
      ).rejects.toBeInstanceOf(AuthorizationError);

      const created = await bootstrapService.bootstrapFirstSuperAdmin({
        bootstrapSecret: VALID_BOOTSTRAP_SECRET,
        fullName: "Audit Safety Admin",
        email: "safe.super@civicpulse.in",
        password: STRONG_PASSWORD,
      });

      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();

      const combinedLogs = capturedOutput.join("\n");
      expect(combinedLogs).not.toContain(VALID_BOOTSTRAP_SECRET);
      expect(combinedLogs).not.toContain(wrongSecret);
      expect(combinedLogs).not.toContain(STRONG_PASSWORD);
      expect(combinedLogs).not.toContain("$argon2id$");

      const serializedResponse = JSON.stringify(created);
      expect(serializedResponse).not.toContain(VALID_BOOTSTRAP_SECRET);
      expect(serializedResponse).not.toContain(STRONG_PASSWORD);
      expect(serializedResponse).not.toContain("passwordHash");
      expect(serializedResponse).not.toContain("$argon2id$");

      const audits = await prisma.auditLog.findMany({
        where: { entityId: created.user.id },
      });
      const serializedAudits = JSON.stringify(audits);
      expect(serializedAudits).not.toContain(VALID_BOOTSTRAP_SECRET);
      expect(serializedAudits).not.toContain(STRONG_PASSWORD);
      expect(serializedAudits).not.toContain("passwordHash");
      expect(serializedAudits).not.toContain("$argon2id$");
    });
  });
});
