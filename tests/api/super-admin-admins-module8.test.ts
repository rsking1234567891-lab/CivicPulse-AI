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
import { registerPrismaClient, resetServerEnvCache } from "@/lib";
import {
  clearDevEmailOutbox,
  generateOpaqueToken,
  getDevEmailOutbox,
  hashPassword,
  SESSION_COOKIE_NAME,
  signSessionCookie,
  validateSessionToken,
} from "@/lib/auth";
import { AuthService } from "@/services";

let activeCookieValue: string | undefined;

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && activeCookieValue
        ? { name, value: activeCookieValue }
        : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

import { GET as listAdminsGet, POST as createAdminPost } from "@/app/api/super-admin/admins/route";
import { GET as adminDetailGet, PATCH as updateAdminPatch } from "@/app/api/super-admin/admins/[id]/route";
import { PATCH as adminStatusPatch } from "@/app/api/super-admin/admins/[id]/status/route";

const STRONG_PASSWORD = "AdminApiTest#2026!Secure";

function makeRequest(
  url: string,
  method: "GET" | "POST" | "PATCH",
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const init: RequestInit = {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "x-forwarded-for": "127.0.0.25",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
  };

  if (typeof body === "string") {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
  }

  return new Request(url, init);
}

describe("Module 8 Step 2: Protected SUPER_ADMIN Admin Management REST APIs", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let superAdminId: string;
  let adminId: string;
  let officerId: string;
  let citizenId: string;
  let inactiveSuperAdminId: string;

  let superAdminCookie: string;
  let adminCookie: string;
  let officerCookie: string;
  let citizenCookie: string;
  let inactiveSuperAdminCookie: string;

  const originalEnv = { ...process.env };

  async function createSessionForUser(userId: string): Promise<string> {
    const token = generateOpaqueToken(32);
    await prisma.userSession.create({
      data: {
        userId,
        tokenHash: token.tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    return signSessionCookie(token.rawToken);
  }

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
      "civicpulse-module8-admin-api-test-secret-32";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);
  }, 30_000);

  beforeEach(async () => {
    clearDevEmailOutbox();
    activeCookieValue = undefined;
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

    const [superAdmin, admin, officer, citizen, inactiveSuper] = await Promise.all([
      prisma.user.create({
        data: {
          email: "superadmin.api@civicpulse.in",
          fullName: "Primary Super Admin",
          passwordHash,
          role: "SUPER_ADMIN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "admin.api@civicpulse.in",
          phone: "+919800000001",
          fullName: "Existing District Admin",
          passwordHash,
          role: "ADMIN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "officer.api@civicpulse.in",
          fullName: "Field Officer",
          passwordHash,
          role: "OFFICER",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "citizen.api@civicpulse.in",
          fullName: "Citizen Reporter",
          passwordHash,
          role: "CITIZEN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "inactive.super@civicpulse.in",
          fullName: "Suspended Super Admin",
          passwordHash,
          role: "SUPER_ADMIN",
          isActive: false,
          isEmailVerified: true,
        },
      }),
    ]);

    superAdminId = superAdmin.id;
    adminId = admin.id;
    officerId = officer.id;
    citizenId = citizen.id;
    inactiveSuperAdminId = inactiveSuper.id;

    [
      superAdminCookie,
      adminCookie,
      officerCookie,
      citizenCookie,
      inactiveSuperAdminCookie,
    ] = await Promise.all([
      createSessionForUser(superAdminId),
      createSessionForUser(adminId),
      createSessionForUser(officerId),
      createSessionForUser(citizenId),
      createSessionForUser(inactiveSuperAdminId),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    activeCookieValue = undefined;
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  describe("Authentication & RBAC Enforcement", () => {
    it("returns 401 for unauthenticated or inactive sessions and 403 for CITIZEN, OFFICER, and ADMIN across all 5 endpoints", async () => {
      const invokeAll = async () => [
        await listAdminsGet(
          makeRequest("http://localhost:3000/api/super-admin/admins", "GET")
        ),
        await createAdminPost(
          makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
            fullName: "Blocked Create",
            email: "blocked@civicpulse.in",
          })
        ),
        await adminDetailGet(
          makeRequest(`http://localhost:3000/api/super-admin/admins/${adminId}`, "GET"),
          { params: Promise.resolve({ id: adminId }) }
        ),
        await updateAdminPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}`,
            "PATCH",
            { fullName: "Blocked Edit" }
          ),
          { params: Promise.resolve({ id: adminId }) }
        ),
        await adminStatusPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
            "PATCH",
            { isActive: false }
          ),
          { params: Promise.resolve({ id: adminId }) }
        ),
      ];

      // Unauthenticated -> 401
      activeCookieValue = undefined;
      for (const res of await invokeAll()) {
        expect(res.status).toBe(401);
        expect(res.headers.get("cache-control")).toBe("no-store");
      }

      // Inactive SUPER_ADMIN session -> 401
      activeCookieValue = inactiveSuperAdminCookie;
      for (const res of await invokeAll()) {
        expect(res.status).toBe(401);
        expect(res.headers.get("cache-control")).toBe("no-store");
      }

      // CITIZEN, OFFICER, ADMIN -> 403
      for (const cookie of [citizenCookie, officerCookie, adminCookie]) {
        activeCookieValue = cookie;
        for (const res of await invokeAll()) {
          expect(res.status).toBe(403);
          expect(res.headers.get("cache-control")).toBe("no-store");
        }
      }
    });
  });

  describe("GET /api/super-admin/admins", () => {
    it("lists paginated ADMIN accounts with search/isActive filtering and rejects invalid or unsupported query params", async () => {
      activeCookieValue = superAdminCookie;

      await prisma.user.create({
        data: {
          email: "ananya.suspended@civicpulse.in",
          fullName: "Ananya Sharma",
          role: "ADMIN",
          isActive: false,
          isEmailVerified: false,
        },
      });

      const listRes = await listAdminsGet(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins?page=1&pageSize=10",
          "GET"
        )
      );
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      const listBody = await listRes.json();
      expect(listBody.success).toBe(true);
      expect(listBody.data.admins).toHaveLength(2);
      expect(listBody.data.admins.every((u: { role: string }) => u.role === "ADMIN")).toBe(
        true
      );
      expect(listBody.meta.pagination.totalItems).toBe(2);
      const rawListText = JSON.stringify(listBody);
      expect(rawListText).not.toContain("passwordHash");
      expect(rawListText).not.toContain("tokenHash");

      const filteredRes = await listAdminsGet(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins?search=ananya&isActive=false",
          "GET"
        )
      );
      expect(filteredRes.status).toBe(200);
      const filteredBody = await filteredRes.json();
      expect(filteredBody.data.admins).toHaveLength(1);
      expect(filteredBody.data.admins[0].email).toBe("ananya.suspended@civicpulse.in");

      // Reject unsupported query param (e.g., role filter injection)
      const unsupportedRes = await listAdminsGet(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins?role=SUPER_ADMIN",
          "GET"
        )
      );
      expect(unsupportedRes.status).toBe(400);

      // Reject invalid page & bounded pageSize > 50
      const invalidPageRes = await listAdminsGet(
        makeRequest("http://localhost:3000/api/super-admin/admins?page=0", "GET")
      );
      expect(invalidPageRes.status).toBe(400);

      const oversizedPageRes = await listAdminsGet(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins?pageSize=100",
          "GET"
        )
      );
      expect(oversizedPageRes.status).toBe(400);
    });
  });

  describe("POST /api/super-admin/admins", () => {
    it("creates an ADMIN (201) via invitation flow without leaking tokens/hashes and handles conflicts", async () => {
      activeCookieValue = superAdminCookie;

      const createRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Kavita Iyer",
          email: "kavita.iyer@civicpulse.in",
          phone: "9876501234",
          preferredLanguage: "ta-IN",
        })
      );

      expect(createRes.status).toBe(201);
      expect(createRes.headers.get("cache-control")).toBe("no-store");
      const createBody = await createRes.json();
      expect(createBody.success).toBe(true);
      expect(createBody.data.admin.role).toBe("ADMIN");
      expect(createBody.data.admin.email).toBe("kavita.iyer@civicpulse.in");
      expect(createBody.data.admin.phone).toBe("+919876501234");
      expect(createBody.data.invitationSent).toBe(true);
      expect(createBody.data.deliveryProvider).toBe("dev-outbox");

      const serialized = JSON.stringify(createBody);
      expect(serialized).not.toContain("passwordHash");
      expect(serialized).not.toContain("tokenHash");
      expect(serialized).not.toContain("token=");
      expect(serialized).not.toContain("devEmailOutboxId");

      // Invitation delivered via dev outbox after commit
      const outbox = getDevEmailOutbox("kavita.iyer@civicpulse.in");
      expect(outbox).toHaveLength(1);

      // Duplicate email -> 409
      const dupEmailRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Dup Email",
          email: "kavita.iyer@civicpulse.in",
        })
      );
      expect(dupEmailRes.status).toBe(409);

      // Duplicate phone -> 409
      const dupPhoneRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Dup Phone",
          email: "different@civicpulse.in",
          phone: "+919876501234",
        })
      );
      expect(dupPhoneRes.status).toBe(409);
    });

    it("rejects role escalation, client actor/user IDs, invalid inputs, non-JSON Content-Type, and oversized payloads", async () => {
      activeCookieValue = superAdminCookie;

      const invalidPayloads = [
        { fullName: "A" },
        { fullName: "Valid Name", email: "not-an-email" },
        {
          fullName: "Role Hack",
          email: "rolehack@civicpulse.in",
          role: "SUPER_ADMIN",
        },
        {
          fullName: "Status Hack",
          email: "statushack@civicpulse.in",
          isActive: false,
        },
        {
          fullName: "Hash Hack",
          email: "hashhack@civicpulse.in",
          passwordHash: "$argon2id$fake",
        },
        {
          fullName: "Actor Hack",
          email: "actorhack@civicpulse.in",
          actorId: superAdminId,
        },
        {
          fullName: "User Hack",
          email: "userhack@civicpulse.in",
          userId: "fake-id",
        },
      ];

      for (const [index, payload] of invalidPayloads.entries()) {
        if (index % 4 === 0) {
          await prisma.authRateLimit.deleteMany({});
        }
        const res = await createAdminPost(
          makeRequest("http://localhost:3000/api/super-admin/admins", "POST", payload)
        );
        expect(res.status).toBe(400);
      }

      await prisma.authRateLimit.deleteMany({});

      const nonJsonRes = await createAdminPost(
        new Request("http://localhost:3000/api/super-admin/admins", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            host: "localhost:3000",
            "content-type": "text/plain",
          },
          body: JSON.stringify({
            fullName: "Wrong Content Type",
            email: "plain@civicpulse.in",
          }),
        })
      );
      expect(nonJsonRes.status).toBe(400);

      const hugeBodyRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "A".repeat(9000),
          email: "huge@civicpulse.in",
        })
      );
      expect(hugeBodyRes.status).toBe(400);
    });
  });

  describe("GET /api/super-admin/admins/[id]", () => {
    it("returns safe DTO for ADMIN targets, 400 for malformed IDs, and 404 for missing, SUPER_ADMIN, OFFICER, or CITIZEN targets", async () => {
      activeCookieValue = superAdminCookie;

      const okRes = await adminDetailGet(
        makeRequest(`http://localhost:3000/api/super-admin/admins/${adminId}`, "GET"),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      const okBody = await okRes.json();
      expect(okBody.data.admin.id).toBe(adminId);
      expect(okBody.data.admin.role).toBe("ADMIN");
      expect(JSON.stringify(okBody)).not.toContain("passwordHash");
      expect(JSON.stringify(okBody)).not.toContain("tokenHash");

      const malformedRes = await adminDetailGet(
        makeRequest("http://localhost:3000/api/super-admin/admins/bad-id", "GET"),
        { params: Promise.resolve({ id: "bad-id" }) }
      );
      expect(malformedRes.status).toBe(400);

      for (const nonAdminOrMissingId of [
        "cmissingadminid000000000001",
        superAdminId,
        officerId,
        citizenId,
      ]) {
        const res = await adminDetailGet(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${nonAdminOrMissingId}`,
            "GET"
          ),
          { params: Promise.resolve({ id: nonAdminOrMissingId }) }
        );
        expect(res.status).toBe(404);
      }
    });
  });

  describe("PATCH /api/super-admin/admins/[id]", () => {
    it("updates permitted fields for ADMIN targets and rejects invalid fields, empty updates, and non-ADMIN targets", async () => {
      activeCookieValue = superAdminCookie;

      const okRes = await updateAdminPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}`,
          "PATCH",
          {
            fullName: "Updated District Admin",
            phone: null,
            preferredLanguage: "hi-IN",
          }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      const okBody = await okRes.json();
      expect(okBody.data.admin.fullName).toBe("Updated District Admin");
      expect(okBody.data.admin.phone).toBeNull();
      expect(okBody.data.admin.preferredLanguage).toBe("hi-IN");

      for (const badBody of [
        {},
        { phone: "123" },
        { role: "SUPER_ADMIN" },
        { isActive: false },
        { passwordHash: "$argon2id$bad" },
        { email: "newemail@civicpulse.in" },
        { actorId: superAdminId },
        { userId: adminId },
      ]) {
        const res = await updateAdminPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}`,
            "PATCH",
            badBody
          ),
          { params: Promise.resolve({ id: adminId }) }
        );
        expect(res.status).toBe(400);
      }

      const missingRes = await updateAdminPatch(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins/cmissingadminid000000000001",
          "PATCH",
          { fullName: "Missing Target" }
        ),
        { params: Promise.resolve({ id: "cmissingadminid000000000001" }) }
      );
      expect(missingRes.status).toBe(404);

      for (const nonAdminId of [superAdminId, officerId, citizenId]) {
        const res = await updateAdminPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${nonAdminId}`,
            "PATCH",
            { fullName: "Non Admin Attempt" }
          ),
          { params: Promise.resolve({ id: nonAdminId }) }
        );
        expect(res.status).toBe(403);
      }
    });
  });

  describe("PATCH /api/super-admin/admins/[id]/status", () => {
    it("deactivates and reactivates ADMIN accounts, revokes active sessions, prevents self-deactivation, and blocks non-ADMIN targets", async () => {
      activeCookieValue = superAdminCookie;

      expect(await validateSessionToken(adminCookie, prisma)).not.toBeNull();

      const deactivateRes = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
          "PATCH",
          { isActive: false, reason: "Temporary administrative hold" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.headers.get("cache-control")).toBe("no-store");
      const deactivateBody = await deactivateRes.json();
      expect(deactivateBody.data.admin.isActive).toBe(false);
      expect(deactivateBody.data.revokedSessionsCount).toBe(1);
      expect(await validateSessionToken(adminCookie, prisma)).toBeNull();

      const reactivateRes = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
          "PATCH",
          { isActive: true }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(reactivateRes.status).toBe(200);
      const reactivateBody = await reactivateRes.json();
      expect(reactivateBody.data.admin.isActive).toBe(true);

      // Invalid payloads
      for (const badBody of [
        {},
        { isActive: "false" },
        { isActive: false, role: "SUPER_ADMIN" },
      ]) {
        const res = await adminStatusPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
            "PATCH",
            badBody
          ),
          { params: Promise.resolve({ id: adminId }) }
        );
        expect(res.status).toBe(400);
      }

      // Self-deactivation blocked
      const selfRes = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${superAdminId}/status`,
          "PATCH",
          { isActive: false }
        ),
        { params: Promise.resolve({ id: superAdminId }) }
      );
      expect(selfRes.status).toBe(400);

      // SUPER_ADMIN / OFFICER / CITIZEN targets blocked
      for (const nonAdminId of [inactiveSuperAdminId, officerId, citizenId]) {
        const res = await adminStatusPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${nonAdminId}/status`,
            "PATCH",
            { isActive: false }
          ),
          { params: Promise.resolve({ id: nonAdminId }) }
        );
        expect(res.status).toBe(403);
      }
    });
  });

  describe("CSRF Protection, Rate Limiting & Information Leakage", () => {
    it("enforces same-origin CSRF rejection before business logic across all mutation endpoints", async () => {
      activeCookieValue = superAdminCookie;

      const crossOriginPost = await createAdminPost(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins",
          "POST",
          { fullName: "CSRF Create", email: "csrf.create@civicpulse.in" },
          { origin: "https://evil.example" }
        )
      );
      expect(crossOriginPost.status).toBe(403);
      expect(
        await prisma.user.findUnique({ where: { email: "csrf.create@civicpulse.in" } })
      ).toBeNull();

      const crossOriginPatch = await updateAdminPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}`,
          "PATCH",
          { fullName: "CSRF Modified" },
          { origin: "https://evil.example" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(crossOriginPatch.status).toBe(403);

      const crossOriginStatus = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
          "PATCH",
          { isActive: false },
          { origin: "https://evil.example" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(crossOriginStatus.status).toBe(403);

      const unchangedAdmin = await prisma.user.findUniqueOrThrow({
        where: { id: adminId },
      });
      expect(unchangedAdmin.fullName).toBe("Existing District Admin");
      expect(unchangedAdmin.isActive).toBe(true);
    });

    it("enforces PostgreSQL-backed rate limiting (HTTP 429) on admin creation", async () => {
      activeCookieValue = superAdminCookie;

      for (let i = 1; i <= 5; i += 1) {
        const res = await createAdminPost(
          makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
            fullName: `Rate Admin ${i}`,
            email: `rate.admin.${i}@civicpulse.in`,
          })
        );
        expect(res.status).toBe(201);
      }

      const sixthRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Rate Admin 6",
          email: "rate.admin.6@civicpulse.in",
        })
      );
      expect(sixthRes.status).toBe(429);
      const body = await sixthRes.json();
      expect(body.error.code).toBe("RATE_LIMIT_EXCEEDED");
      const rawText = JSON.stringify(body);
      expect(rawText).not.toContain("passwordHash");
      expect(rawText).not.toContain("SMTP");
      expect(rawText).not.toContain(" at ");
    });

    it("enforces PostgreSQL-backed rate limiting (HTTP 429) on read, update, and status scopes with rate-limit headers", async () => {
      activeCookieValue = superAdminCookie;

      // Verify status quota: 10 requests / 60s -> 11th returns 429
      for (let i = 1; i <= 10; i += 1) {
        const res = await adminStatusPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
            "PATCH",
            { isActive: true, reason: `Check ${i}` }
          ),
          { params: Promise.resolve({ id: adminId }) }
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("x-ratelimit-remaining")).toBe(String(10 - i));
        expect(res.headers.get("x-ratelimit-reset")).toBeTruthy();
      }
      const eleventhStatus = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}/status`,
          "PATCH",
          { isActive: false }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(eleventhStatus.status).toBe(429);
      expect(eleventhStatus.headers.get("cache-control")).toBe("no-store");

      // Verify update quota: 20 requests / 60s -> 21st returns 429
      for (let i = 1; i <= 20; i += 1) {
        const res = await updateAdminPatch(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}`,
            "PATCH",
            { fullName: `Admin Iteration ${i}` }
          ),
          { params: Promise.resolve({ id: adminId }) }
        );
        expect(res.status).toBe(200);
      }
      const twentyFirstUpdate = await updateAdminPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}`,
          "PATCH",
          { fullName: "Blocked Update 21" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(twentyFirstUpdate.status).toBe(429);

      // Verify shared read quota across GET list + GET detail: 60 requests / 60s -> 61st returns 429
      for (let i = 1; i <= 30; i += 1) {
        const listRes = await listAdminsGet(
          makeRequest("http://localhost:3000/api/super-admin/admins", "GET")
        );
        expect(listRes.status).toBe(200);

        const detailRes = await adminDetailGet(
          makeRequest(
            `http://localhost:3000/api/super-admin/admins/${adminId}`,
            "GET"
          ),
          { params: Promise.resolve({ id: adminId }) }
        );
        expect(detailRes.status).toBe(200);
      }
      const sixtyFirstRead = await listAdminsGet(
        makeRequest("http://localhost:3000/api/super-admin/admins", "GET")
      );
      expect(sixtyFirstRead.status).toBe(429);
    });
  });

  describe("End-to-End HTTP Onboarding & Input Boundary Safety", () => {
    it("completes HTTP invite -> password setup -> admin login -> detail lastLoginAt -> HTTP deactivation session revocation & audit trail", async () => {
      activeCookieValue = superAdminCookie;

      const createRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Deepa Krishnan",
          email: "deepa.krishnan@civicpulse.in",
          phone: "9844444444",
        })
      );
      expect(createRes.status).toBe(201);
      const { data: createdData } = await createRes.json();
      const createdId = createdData.admin.id as string;

      const outbox = getDevEmailOutbox("deepa.krishnan@civicpulse.in");
      expect(outbox).toHaveLength(1);
      const rawToken = new URL(outbox[0].actionUrl).searchParams.get("token");
      expect(rawToken).toBeTruthy();

      const authService = new AuthService(prisma);
      await authService.resetPassword(
        {
          token: rawToken!,
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
        },
        { ipAddress: "127.0.0.25", requestId: "req-e2e-reset" }
      );

      const loginOutcome = await authService.login(
        {
          email: "deepa.krishnan@civicpulse.in",
          password: STRONG_PASSWORD,
          portal: "admin",
        },
        { ipAddress: "127.0.0.25", requestId: "req-e2e-login" }
      );
      expect(await validateSessionToken(loginOutcome.signedCookieValue, prisma)).not.toBeNull();

      const detailAfterLogin = await adminDetailGet(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${createdId}`,
          "GET"
        ),
        { params: Promise.resolve({ id: createdId }) }
      );
      expect(detailAfterLogin.status).toBe(200);
      const detailBody = await detailAfterLogin.json();
      expect(detailBody.data.admin.lastLoginAt).toBeTruthy();
      expect(detailBody.data.admin.passwordUpdatedAt).toBeTruthy();

      const deactivateRes = await adminStatusPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${createdId}/status`,
          "PATCH",
          { isActive: false, reason: "   " }
        ),
        { params: Promise.resolve({ id: createdId }) }
      );
      expect(deactivateRes.status).toBe(200);
      const deactivateBody = await deactivateRes.json();
      expect(deactivateBody.data.revokedSessionsCount).toBe(1);
      expect(await validateSessionToken(loginOutcome.signedCookieValue, prisma)).toBeNull();

      const auditRows = await prisma.auditLog.findMany({
        where: { entityId: createdId },
        orderBy: { createdAt: "asc" },
      });
      expect(auditRows.map((row) => row.action)).toEqual([
        "ADMIN_CREATED",
        "PASSWORD_RESET_COMPLETED",
        "LOGIN_SUCCEEDED",
        "ADMIN_DEACTIVATED",
      ]);
      const adminManagedRows = auditRows.filter((row) =>
        row.action.startsWith("ADMIN_")
      );
      expect(adminManagedRows).toHaveLength(2);
      expect(adminManagedRows.every((row) => row.actorId === superAdminId)).toBe(
        true
      );
    });

    it("rejects malformed JSON, missing Content-Type, oversized payload without Content-Length, weak password, query edge cases, malformed IDs, and phone conflicts", async () => {
      activeCookieValue = superAdminCookie;

      // Direct strong password creation succeeds with invitationSent: false
      const directRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Direct Password Admin",
          email: "direct.pass@civicpulse.in",
          phone: "9855555555",
          password: STRONG_PASSWORD,
        })
      );
      expect(directRes.status).toBe(201);
      const directBody = await directRes.json();
      expect(directBody.data.invitationSent).toBe(false);
      expect(directBody.data.admin.isEmailVerified).toBe(true);

      // Weak password rejected
      const weakRes = await createAdminPost(
        makeRequest("http://localhost:3000/api/super-admin/admins", "POST", {
          fullName: "Weak Password",
          email: "weak.pass@civicpulse.in",
          password: "weakpassword",
        })
      );
      expect(weakRes.status).toBe(400);

      // Malformed JSON + empty body + missing Content-Type + oversized without Content-Length
      const malformedRes = await createAdminPost(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins",
          "POST",
          "{broken-json",
          { "Content-Type": "application/json" }
        )
      );
      expect(malformedRes.status).toBe(400);
      expect(malformedRes.headers.get("cache-control")).toBe("no-store");

      const emptyBodyRes = await createAdminPost(
        new Request("http://localhost:3000/api/super-admin/admins", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            host: "localhost:3000",
            "content-type": "application/json",
          },
          body: "   ",
        })
      );
      expect(emptyBodyRes.status).toBe(400);

      await prisma.authRateLimit.deleteMany({});

      const missingCtRes = await createAdminPost(
        new Request("http://localhost:3000/api/super-admin/admins", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            host: "localhost:3000",
          },
          body: JSON.stringify({
            fullName: "No Content Type",
            email: "nocontenttype@civicpulse.in",
          }),
        })
      );
      expect(missingCtRes.status).toBe(400);

      const largeWithoutLength = await createAdminPost(
        new Request("http://localhost:3000/api/super-admin/admins", {
          method: "POST",
          headers: {
            origin: "http://localhost:3000",
            host: "localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            fullName: "X".repeat(8300),
            email: "oversize@civicpulse.in",
          }),
        })
      );
      expect(largeWithoutLength.status).toBe(400);

      // Invalid origin URL CSRF rejection
      const badOriginRes = await updateAdminPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}`,
          "PATCH",
          { fullName: "Bad Origin" },
          { origin: "not-a-url" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(badOriginRes.status).toBe(403);

      // Malformed IDs on PATCH profile & PATCH status -> 400
      const malformedPatch = await updateAdminPatch(
        makeRequest("http://localhost:3000/api/super-admin/admins/bad-id", "PATCH", {
          fullName: "Bad ID",
        }),
        { params: Promise.resolve({ id: "bad-id" }) }
      );
      expect(malformedPatch.status).toBe(400);

      const malformedStatus = await adminStatusPatch(
        makeRequest(
          "http://localhost:3000/api/super-admin/admins/bad-id/status",
          "PATCH",
          { isActive: false }
        ),
        { params: Promise.resolve({ id: "bad-id" }) }
      );
      expect(malformedStatus.status).toBe(400);

      // PATCH phone collision -> 409
      const phoneConflictPatch = await updateAdminPatch(
        makeRequest(
          `http://localhost:3000/api/super-admin/admins/${adminId}`,
          "PATCH",
          { phone: "9855555555" }
        ),
        { params: Promise.resolve({ id: adminId }) }
      );
      expect(phoneConflictPatch.status).toBe(409);
      expect(phoneConflictPatch.headers.get("cache-control")).toBe("no-store");

      // GET query edge cases: invalid isActive, non-numeric page, >120 char search (400), blank search (200)
      for (const badQuery of [
        "isActive=maybe",
        "page=abc",
        `search=${"a".repeat(121)}`,
      ]) {
        const res = await listAdminsGet(
          makeRequest(`http://localhost:3000/api/super-admin/admins?${badQuery}`, "GET")
        );
        expect(res.status).toBe(400);
      }

      const blankSearchRes = await listAdminsGet(
        makeRequest("http://localhost:3000/api/super-admin/admins?search=%20%20%20", "GET")
      );
      expect(blankSearchRes.status).toBe(200);
    });
  });
});
