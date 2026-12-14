import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { registerPrismaClient, resetServerEnvCache } from "@/lib";
import {
  generateOpaqueToken,
  SESSION_COOKIE_NAME,
  signSessionCookie,
} from "@/lib/auth";
import { NotificationService } from "@/services";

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

import { GET as listNotificationsGet } from "@/app/api/notifications/route";
import { GET as unreadCountGet } from "@/app/api/notifications/unread-count/route";
import { PATCH as markReadPatch } from "@/app/api/notifications/[id]/read/route";
import { PATCH as markAllReadPatch } from "@/app/api/notifications/read-all/route";
import {
  GET as preferencesGet,
  PATCH as preferencesPatch,
} from "@/app/api/notifications/preferences/route";

function makeRequest(
  url: string,
  method: "GET" | "PATCH",
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const init: RequestInit = {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "x-forwarded-for": "127.0.0.10",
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

describe("Module 7 Step 3: Protected Notification REST APIs", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;
  let notificationService: NotificationService;

  let citizenId: string;
  let otherCitizenId: string;
  let officerId: string;
  let adminId: string;
  let superAdminId: string;
  let inactiveUserId: string;

  let citizenCookie: string;
  let otherCitizenCookie: string;
  let officerCookie: string;
  let adminCookie: string;
  let superAdminCookie: string;
  let inactiveCookie: string;

  const originalEnv = { ...process.env };

  async function createSessionForUser(userId: string): Promise<string> {
    const token = generateOpaqueToken();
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
    process.env.AUTH_SECRET =
      "civicpulse-module7-test-auth-secret-32-chars-minimum";
    resetServerEnvCache();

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
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);
    notificationService = new NotificationService(prisma);

    const [citizen, otherCitizen, officer, admin, superAdmin, inactiveUser] =
      await Promise.all([
        prisma.user.create({
          data: {
            email: "citizen.api@civicpulse.test",
            passwordHash: "hash_1",
            fullName: "Citizen API",
            role: "CITIZEN",
            isActive: true,
            isEmailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: "other.citizen.api@civicpulse.test",
            passwordHash: "hash_2",
            fullName: "Other Citizen API",
            role: "CITIZEN",
            isActive: true,
            isEmailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: "officer.api@civicpulse.test",
            passwordHash: "hash_3",
            fullName: "Officer API",
            role: "OFFICER",
            isActive: true,
            isEmailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: "admin.api@civicpulse.test",
            passwordHash: "hash_4",
            fullName: "Admin API",
            role: "ADMIN",
            isActive: true,
            isEmailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: "superadmin.api@civicpulse.test",
            passwordHash: "hash_5",
            fullName: "Super Admin API",
            role: "SUPER_ADMIN",
            isActive: true,
            isEmailVerified: true,
          },
        }),
        prisma.user.create({
          data: {
            email: "inactive.api@civicpulse.test",
            passwordHash: "hash_6",
            fullName: "Inactive User API",
            role: "CITIZEN",
            isActive: false,
            isEmailVerified: true,
          },
        }),
      ]);

    citizenId = citizen.id;
    otherCitizenId = otherCitizen.id;
    officerId = officer.id;
    adminId = admin.id;
    superAdminId = superAdmin.id;
    inactiveUserId = inactiveUser.id;

    citizenCookie = await createSessionForUser(citizenId);
    otherCitizenCookie = await createSessionForUser(otherCitizenId);
    officerCookie = await createSessionForUser(officerId);
    adminCookie = await createSessionForUser(adminId);
    superAdminCookie = await createSessionForUser(superAdminId);
    inactiveCookie = await createSessionForUser(inactiveUserId);
  }, 30_000);

  beforeEach(async () => {
    activeCookieValue = undefined;
    await prisma.authRateLimit.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.notification.deleteMany({});
    await prisma.notificationPreference.deleteMany({});
  });

  afterEach(() => {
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

  describe("Authentication, Active-User & Role Access", () => {
    it("rejects unauthenticated and inactive users across all six notification endpoints", async () => {
      const dummyId = "c000000000000000000000001";

      for (const sessionCookie of [undefined, inactiveCookie]) {
        activeCookieValue = sessionCookie;

        const r1 = await listNotificationsGet(
          makeRequest("http://localhost:3000/api/notifications", "GET")
        );
        const r2 = await unreadCountGet(
          makeRequest(
            "http://localhost:3000/api/notifications/unread-count",
            "GET"
          )
        );
        const r3 = await markReadPatch(
          makeRequest(
            `http://localhost:3000/api/notifications/${dummyId}/read`,
            "PATCH"
          ),
          { params: Promise.resolve({ id: dummyId }) }
        );
        const r4 = await markAllReadPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/read-all",
            "PATCH"
          )
        );
        const r5 = await preferencesGet(
          makeRequest(
            "http://localhost:3000/api/notifications/preferences",
            "GET"
          )
        );
        const r6 = await preferencesPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/preferences",
            "PATCH",
            { emailEnabled: false }
          )
        );

        for (const res of [r1, r2, r3, r4, r5, r6]) {
          expect(res.status).toBe(401);
          expect(res.headers.get("cache-control")).toBe("no-store");
        }
      }
    });

    it("allows all active roles (CITIZEN, OFFICER, ADMIN, SUPER_ADMIN) to read only their own notifications", async () => {
      await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Citizen Alert",
        message: "Citizen message",
      });
      await notificationService.createNotification({
        userId: officerId,
        channel: "IN_APP",
        title: "Officer Alert",
        message: "Officer message",
      });
      await notificationService.createNotification({
        userId: adminId,
        channel: "IN_APP",
        title: "Admin Alert",
        message: "Admin message",
      });
      await notificationService.createNotification({
        userId: superAdminId,
        channel: "IN_APP",
        title: "Super Admin Alert",
        message: "Super Admin message",
      });

      const roleCases = [
        { cookie: citizenCookie, expectedTitle: "Citizen Alert" },
        { cookie: officerCookie, expectedTitle: "Officer Alert" },
        { cookie: adminCookie, expectedTitle: "Admin Alert" },
        { cookie: superAdminCookie, expectedTitle: "Super Admin Alert" },
      ];

      for (const { cookie, expectedTitle } of roleCases) {
        activeCookieValue = cookie;
        const res = await listNotificationsGet(
          makeRequest("http://localhost:3000/api/notifications", "GET")
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = await res.json();
        expect(body.success).toBe(true);
        expect(body.data.notifications).toHaveLength(1);
        expect(body.data.notifications[0].title).toBe(expectedTitle);
      }
    });
  });

  describe("GET /api/notifications Listing, Filtering, Pagination & Validation", () => {
    it("supports pagination, status, channel, unreadOnly filters, and hides sensitive metadata", async () => {
      await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "First InApp",
        message: "First in-app alert",
        metadata: {
          complaintNumber: "CP-2026-000010",
          eventType: "COMPLAINT_SUBMITTED",
          passwordHash: "must_strip",
          smtpPassword: "secret_strip",
          errorCode: "INTERNAL_STRIP",
        },
      });
      const n2 = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Second Read InApp",
        message: "Already read alert",
      });
      await notificationService.markAsRead(n2.id, citizenId);

      await notificationService.createNotification({
        userId: citizenId,
        channel: "EMAIL",
        title: "Email Alert",
        message: "Email pending alert",
      });
      await notificationService.createNotification({
        userId: otherCitizenId,
        channel: "IN_APP",
        title: "Other User Notification",
        message: "Must never appear",
      });

      activeCookieValue = citizenCookie;

      // Page 1, size 2
      const page1Res = await listNotificationsGet(
        makeRequest(
          "http://localhost:3000/api/notifications?page=1&pageSize=2",
          "GET"
        )
      );
      expect(page1Res.status).toBe(200);
      const page1Body = await page1Res.json();
      expect(page1Body.data.notifications).toHaveLength(2);
      expect(page1Body.meta.pagination).toMatchObject({
        page: 1,
        pageSize: 2,
        totalItems: 3,
        totalPages: 2,
        hasNextPage: true,
      });

      // Filter unreadOnly=true -> only 1 unread IN_APP SENT
      const unreadRes = await listNotificationsGet(
        makeRequest(
          "http://localhost:3000/api/notifications?unreadOnly=true",
          "GET"
        )
      );
      const unreadBody = await unreadRes.json();
      expect(unreadRes.status).toBe(200);
      expect(unreadBody.data.notifications).toHaveLength(1);
      expect(unreadBody.data.notifications[0].title).toBe("First InApp");
      expect(unreadBody.data.notifications[0].userId).toBeUndefined();
      expect(unreadBody.data.notifications[0].metadata).toEqual({
        complaintNumber: "CP-2026-000010",
        eventType: "COMPLAINT_SUBMITTED",
      });

      // Filter status=READ
      const readRes = await listNotificationsGet(
        makeRequest("http://localhost:3000/api/notifications?status=READ", "GET")
      );
      const readBody = await readRes.json();
      expect(readRes.status).toBe(200);
      expect(readBody.data.notifications).toHaveLength(1);
      expect(readBody.data.notifications[0].id).toBe(n2.id);

      // Filter channel=EMAIL
      const emailRes = await listNotificationsGet(
        makeRequest(
          "http://localhost:3000/api/notifications?channel=EMAIL",
          "GET"
        )
      );
      const emailBody = await emailRes.json();
      expect(emailRes.status).toBe(200);
      expect(emailBody.data.notifications).toHaveLength(1);
      expect(emailBody.data.notifications[0].channel).toBe("EMAIL");
    });

    it("rejects malformed or unsupported query parameters including userId override attempts", async () => {
      activeCookieValue = citizenCookie;

      const invalidUrls = [
        "http://localhost:3000/api/notifications?page=0",
        "http://localhost:3000/api/notifications?page=abc",
        "http://localhost:3000/api/notifications?pageSize=0",
        "http://localhost:3000/api/notifications?pageSize=100",
        "http://localhost:3000/api/notifications?status=UNKNOWN",
        "http://localhost:3000/api/notifications?channel=CARRIER_PIGEON",
        "http://localhost:3000/api/notifications?unreadOnly=yes",
        `http://localhost:3000/api/notifications?userId=${otherCitizenId}`,
        "http://localhost:3000/api/notifications?unexpectedParam=1",
      ];

      for (const url of invalidUrls) {
        const res = await listNotificationsGet(makeRequest(url, "GET"));
        expect(res.status).toBe(400);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = await res.json();
        expect(body.success).toBe(false);
        expect(body.error.code).toBe("VALIDATION_ERROR");
      }
    });
  });

  describe("GET /api/notifications/unread-count", () => {
    it("counts strictly IN_APP SENT for the authenticated user and ignores client-supplied userId", async () => {
      const nSent = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Unread InApp",
        message: "Unread message",
      });
      const nRead = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Read InApp",
        message: "Read message",
      });
      await notificationService.markAsRead(nRead.id, citizenId);

      // Other channels and statuses that MUST NOT be counted
      await prisma.notification.createMany({
        data: [
          {
            userId: citizenId,
            channel: "EMAIL",
            status: "SENT",
            title: "Email Sent",
            message: "Excluded channel",
            sentAt: new Date(),
          },
          {
            userId: citizenId,
            channel: "SMS",
            status: "PENDING",
            title: "SMS Pending",
            message: "Excluded channel",
          },
          {
            userId: citizenId,
            channel: "PUSH",
            status: "FAILED",
            title: "Push Failed",
            message: "Excluded channel",
          },
          {
            userId: citizenId,
            channel: "IN_APP",
            status: "PENDING",
            title: "InApp Pending",
            message: "Excluded status",
          },
          {
            userId: citizenId,
            channel: "IN_APP",
            status: "FAILED",
            title: "InApp Failed",
            message: "Excluded status",
          },
          {
            userId: otherCitizenId,
            channel: "IN_APP",
            status: "SENT",
            title: "Other User Unread 1",
            message: "Excluded user",
            sentAt: new Date(),
          },
          {
            userId: otherCitizenId,
            channel: "IN_APP",
            status: "SENT",
            title: "Other User Unread 2",
            message: "Excluded user",
            sentAt: new Date(),
          },
        ],
      });

      expect(nSent.id).toBeTruthy();
      activeCookieValue = citizenCookie;

      const res = await unreadCountGet(
        makeRequest(
          `http://localhost:3000/api/notifications/unread-count?userId=${otherCitizenId}`,
          "GET"
        )
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = await res.json();
      expect(body.data.unreadCount).toBe(1);
    });
  });

  describe("PATCH /api/notifications/[id]/read & /read-all", () => {
    it("marks own notification read idempotently and returns indistinguishable 404 for missing or non-owned IDs", async () => {
      const ownNotif = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Citizen Notice",
        message: "Please review update",
      });
      const otherNotif = await notificationService.createNotification({
        userId: otherCitizenId,
        channel: "IN_APP",
        title: "Other Citizen Notice",
        message: "Secret content",
      });

      activeCookieValue = citizenCookie;

      // Invalid ID format -> 400
      const badIdRes = await markReadPatch(
        makeRequest(
          "http://localhost:3000/api/notifications/bad-id!/read",
          "PATCH"
        ),
        { params: Promise.resolve({ id: "bad-id!" }) }
      );
      expect(badIdRes.status).toBe(400);

      // Unexpected body property -> 400
      const extraBodyRes = await markReadPatch(
        makeRequest(
          `http://localhost:3000/api/notifications/${ownNotif.id}/read`,
          "PATCH",
          { userId: otherCitizenId }
        ),
        { params: Promise.resolve({ id: ownNotif.id }) }
      );
      expect(extraBodyRes.status).toBe(400);

      // Missing valid CUID -> 404
      const missingCuid = "c000000000000000000000099";
      const missingRes = await markReadPatch(
        makeRequest(
          `http://localhost:3000/api/notifications/${missingCuid}/read`,
          "PATCH"
        ),
        { params: Promise.resolve({ id: missingCuid }) }
      );
      expect(missingRes.status).toBe(404);
      const missingBody = await missingRes.json();

      // Another user's notification -> identical 404 shape & message
      const crossUserRes = await markReadPatch(
        makeRequest(
          `http://localhost:3000/api/notifications/${otherNotif.id}/read`,
          "PATCH"
        ),
        { params: Promise.resolve({ id: otherNotif.id }) }
      );
      expect(crossUserRes.status).toBe(404);
      const crossUserBody = await crossUserRes.json();
      expect(crossUserBody.error.code).toBe(missingBody.error.code);
      expect(crossUserBody.error.message).toBe(missingBody.error.message);

      // Verify other user's notification was untouched
      const unchangedOther = await prisma.notification.findUniqueOrThrow({
        where: { id: otherNotif.id },
      });
      expect(unchangedOther.status).toBe("SENT");

      // Own notification marked READ + idempotent second call
      const markRes = await markReadPatch(
        makeRequest(
          `http://localhost:3000/api/notifications/${ownNotif.id}/read`,
          "PATCH"
        ),
        { params: Promise.resolve({ id: ownNotif.id }) }
      );
      expect(markRes.status).toBe(200);
      expect(markRes.headers.get("cache-control")).toBe("no-store");
      const markBody = await markRes.json();
      expect(markBody.data.notification.status).toBe("READ");
      expect(markBody.data.notification.readAt).toBeTruthy();

      const retryRes = await markReadPatch(
        makeRequest(
          `http://localhost:3000/api/notifications/${ownNotif.id}/read`,
          "PATCH",
          {}
        ),
        { params: Promise.resolve({ id: ownNotif.id }) }
      );
      expect(retryRes.status).toBe(200);
      const retryBody = await retryRes.json();
      expect(retryBody.data.notification.readAt).toBe(
        markBody.data.notification.readAt
      );
    });

    it("marks only own unread IN_APP notifications read via PATCH /read-all while leaving other users & channels untouched", async () => {
      const ownUnread1 = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Unread 1",
        message: "Body 1",
      });
      const ownUnread2 = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Unread 2",
        message: "Body 2",
      });
      const ownAlreadyRead = await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Already Read",
        message: "Old read",
      });
      const markedOld = await notificationService.markAsRead(
        ownAlreadyRead.id,
        citizenId
      );

      const ownEmail = await notificationService.createNotification({
        userId: citizenId,
        channel: "EMAIL",
        title: "Own Email",
        message: "Email body",
      });
      const ownSms = await notificationService.createNotification({
        userId: citizenId,
        channel: "SMS",
        title: "Own SMS",
        message: "SMS body",
      });
      const ownPush = await notificationService.createNotification({
        userId: citizenId,
        channel: "PUSH",
        title: "Own Push",
        message: "Push body",
      });
      const otherUnread = await notificationService.createNotification({
        userId: otherCitizenId,
        channel: "IN_APP",
        title: "Other Unread",
        message: "Other body",
      });

      activeCookieValue = citizenCookie;

      const res = await markAllReadPatch(
        makeRequest("http://localhost:3000/api/notifications/read-all", "PATCH")
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = await res.json();
      expect(body.data.updatedCount).toBe(2);

      const dbRows = await prisma.notification.findMany({
        where: {
          id: {
            in: [
              ownUnread1.id,
              ownUnread2.id,
              ownAlreadyRead.id,
              ownEmail.id,
              ownSms.id,
              ownPush.id,
              otherUnread.id,
            ],
          },
        },
      });
      const map = new Map(dbRows.map((r) => [r.id, r]));

      expect(map.get(ownUnread1.id)?.status).toBe("READ");
      expect(map.get(ownUnread2.id)?.status).toBe("READ");
      expect(map.get(ownAlreadyRead.id)?.readAt?.getTime()).toBe(
        markedOld.readAt?.getTime()
      );
      expect(map.get(ownEmail.id)?.status).toBe("PENDING");
      expect(map.get(ownSms.id)?.status).toBe("PENDING");
      expect(map.get(ownPush.id)?.status).toBe("PENDING");
      expect(map.get(otherUnread.id)?.status).toBe("SENT");
    });
  });

  describe("GET & PATCH /api/notifications/preferences, CSRF & Rate Limits", () => {
    it("retrieves and updates own preferences with strict validation, audit logging, and CSRF enforcement", async () => {
      activeCookieValue = citizenCookie;

      const getRes = await preferencesGet(
        makeRequest(
          "http://localhost:3000/api/notifications/preferences",
          "GET"
        )
      );
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("cache-control")).toBe("no-store");
      const getBody = await getRes.json();
      expect(getBody.data.preferences).toMatchObject({
        emailEnabled: true,
        smsEnabled: true,
        inAppEnabled: true,
        pushEnabled: false,
        digestFrequency: "IMMEDIATE",
      });
      expect(getBody.data.preferences.userId).toBeUndefined();

      // Cross-origin CSRF attack rejected without mutating DB across all PATCH endpoints
      const dummyCsrfId = "c000000000000000000000002";
      const [csrfPrefsRes, csrfReadRes, csrfReadAllRes] = await Promise.all([
        preferencesPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/preferences",
            "PATCH",
            { emailEnabled: false },
            { origin: "https://evil.example.com" }
          )
        ),
        markReadPatch(
          makeRequest(
            `http://localhost:3000/api/notifications/${dummyCsrfId}/read`,
            "PATCH",
            undefined,
            { origin: "https://evil.example.com" }
          ),
          { params: Promise.resolve({ id: dummyCsrfId }) }
        ),
        markAllReadPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/read-all",
            "PATCH",
            undefined,
            { origin: "https://evil.example.com" }
          )
        ),
      ]);
      expect(csrfPrefsRes.status).toBe(403);
      expect(csrfPrefsRes.headers.get("cache-control")).toBe("no-store");
      expect(csrfReadRes.status).toBe(403);
      expect(csrfReadAllRes.status).toBe(403);

      // Reject invalid inputs (empty {}, unknown field, userId injection, bad boolean, bad digestFrequency, malformed JSON)
      const badPayloads: unknown[] = [
        {},
        { userId: otherCitizenId, emailEnabled: false },
        { emailEnabled: "yes" },
        { digestFrequency: "HOURLY" },
        { unexpectedField: true },
        "{ malformed json",
      ];

      for (const payload of badPayloads) {
        const badRes = await preferencesPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/preferences",
            "PATCH",
            payload
          )
        );
        expect(badRes.status).toBe(400);
      }

      // Valid PATCH succeeds & logs AuditLog
      const patchRes = await preferencesPatch(
        makeRequest(
          "http://localhost:3000/api/notifications/preferences",
          "PATCH",
          { emailEnabled: false, digestFrequency: "DAILY" }
        )
      );
      expect(patchRes.status).toBe(200);
      expect(patchRes.headers.get("cache-control")).toBe("no-store");
      expect(patchRes.headers.get("x-ratelimit-remaining")).toBeTruthy();

      const patchBody = await patchRes.json();
      expect(patchBody.data.preferences.emailEnabled).toBe(false);
      expect(patchBody.data.preferences.digestFrequency).toBe("DAILY");

      const audits = await prisma.auditLog.findMany({
        where: {
          actorId: citizenId,
          action: "NOTIFICATION_PREFERENCE_UPDATED",
        },
      });
      expect(audits).toHaveLength(1);

      // Verify other user's preferences remain completely isolated
      activeCookieValue = otherCitizenCookie;
      const otherGetRes = await preferencesGet(
        makeRequest(
          "http://localhost:3000/api/notifications/preferences",
          "GET"
        )
      );
      expect(otherGetRes.status).toBe(200);
      const otherGetBody = await otherGetRes.json();
      expect(otherGetBody.data.preferences).toMatchObject({
        emailEnabled: true,
        digestFrequency: "IMMEDIATE",
      });
    });

    it("enforces server-side rate limiting on mutation endpoints without mutating state when throttled", async () => {
      activeCookieValue = citizenCookie;

      // read-all limit is 15/minute per user -> 15 allowed, 16th returns 429
      for (let i = 0; i < 15; i += 1) {
        const res = await markAllReadPatch(
          makeRequest(
            "http://localhost:3000/api/notifications/read-all",
            "PATCH"
          )
        );
        expect(res.status).toBe(200);
      }

      await notificationService.createNotification({
        userId: citizenId,
        channel: "IN_APP",
        title: "Should Stay Unread",
        message: "Rate limited request must not mark read",
      });

      const blockedRes = await markAllReadPatch(
        makeRequest("http://localhost:3000/api/notifications/read-all", "PATCH")
      );
      expect(blockedRes.status).toBe(429);
      const blockedBody = await blockedRes.json();
      expect(blockedBody.success).toBe(false);
      expect(blockedBody.error.code).toBe("RATE_LIMIT_EXCEEDED");

      expect(await notificationService.getUnreadCount(citizenId)).toBe(1);
    });
  });
});
