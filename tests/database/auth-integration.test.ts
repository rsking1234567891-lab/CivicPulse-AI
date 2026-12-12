import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AuthenticationError,
  ConflictError,
  RateLimitError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import {
  clearDevEmailOutbox,
  getDevEmailOutbox,
  hashPassword,
  hashToken,
  validateSessionToken,
  verifySessionCookie,
} from "@/lib/auth";
import { AuthService } from "@/services";

describe("Authentication, RBAC & Session Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;
  let authService: AuthService;

  let stateId: string;
  let districtId: string;
  let cityId: string;

  const originalDbUrl = process.env.DATABASE_URL;
  const originalAuthSecret = process.env.AUTH_SECRET;

  const testMeta = {
    ipAddress: "203.0.113.10",
    userAgent: "VitestAuthSuite/1.0",
    requestId: "req_auth_integration",
  };

  beforeAll(async () => {
    pglite = new PGlite();
    const m1 = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../prisma/migrations/0001_init/migration.sql"),
      "utf8"
    );
    const m2 = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../prisma/migrations/0002_auth_rbac/migration.sql"),
      "utf8"
    );
    await pglite.exec(m1);
    await pglite.exec(m2);

    socketServer = new PGLiteSocketServer({
      db: pglite,
      host: "127.0.0.1",
      port: 0,
    });
    await socketServer.start();

    const connectionString = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
    process.env.DATABASE_URL = connectionString;
    process.env.AUTH_SECRET = "integration-test-auth-secret-minimum-32-chars";
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);
    authService = new AuthService(prisma);

    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    const city = await prisma.city.create({
      data: { code: "KA-BLR-C", name: "Bengaluru", districtId: district.id },
    });

    stateId = state.id;
    districtId = district.id;
    cityId = city.id;
  }, 60_000);

  afterAll(async () => {
    clearDevEmailOutbox();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    process.env.DATABASE_URL = originalDbUrl;
    process.env.AUTH_SECRET = originalAuthSecret;
    resetServerEnvCache();
  });

  it("registers a citizen (ignoring any client role tampering), prevents duplicates, and verifies email once", async () => {
    clearDevEmailOutbox();

    const reg = await authService.registerCitizen(
      {
        fullName: "Aarav Test Citizen",
        email: "aarav@civicpulse.test",
        phone: "9876543210",
        password: "StrongPassword@1",
        confirmPassword: "StrongPassword@1",
        stateId,
        districtId,
        cityId,
        acceptTerms: true,
        // @ts-expect-error verifying public registration cannot elevate role even if injected
        role: "SUPER_ADMIN",
      },
      testMeta
    );

    expect(reg.user.role).toBe("CITIZEN");
    expect(reg.user.isEmailVerified).toBe(false);
    expect(reg.emailDelivered).toBe(false);

    // Duplicate email rejected
    await expect(
      authService.registerCitizen(
        {
          fullName: "Duplicate Citizen",
          email: "aarav@civicpulse.test",
          phone: "9876543211",
          password: "StrongPassword@1",
          confirmPassword: "StrongPassword@1",
          stateId,
          districtId,
          acceptTerms: true,
        },
        testMeta
      )
    ).rejects.toBeInstanceOf(ConflictError);

    // Extract one-time verification token from dev-only outbox
    const outbox = getDevEmailOutbox("aarav@civicpulse.test");
    expect(outbox).toHaveLength(1);
    const verifyToken = new URL(outbox[0].actionUrl).searchParams.get("token")!;
    expect(verifyToken).toBeTruthy();

    const verified = await authService.verifyEmail(verifyToken, testMeta);
    expect(verified.verified).toBe(true);

    const dbUser = await prisma.user.findUnique({
      where: { id: reg.user.id },
    });
    expect(dbUser?.isEmailVerified).toBe(true);

    // One-time token reuse rejected
    await expect(authService.verifyEmail(verifyToken, testMeta)).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it("enforces login, portal role checks, session fixation rotation, expiration, and logout", async () => {
    const citizenLogin = await authService.login(
      {
        email: "aarav@civicpulse.test",
        password: "StrongPassword@1",
        portal: "citizen",
      },
      testMeta
    );

    expect(citizenLogin.user.role).toBe("CITIZEN");
    expect(citizenLogin.redirectTo).toBe("/dashboard/citizen");

    // Validate session in DB
    const activeSession = await validateSessionToken(
      citizenLogin.signedCookieValue,
      prisma
    );
    expect(activeSession?.user.email).toBe("aarav@civicpulse.test");

    // Citizen cannot sign in through officer or admin portal
    await expect(
      authService.login(
        {
          email: "aarav@civicpulse.test",
          password: "StrongPassword@1",
          portal: "admin",
        },
        testMeta
      )
    ).rejects.toBeInstanceOf(AuthenticationError);

    // Session fixation protection: logging in again revokes the previous session cookie
    const secondLogin = await authService.login(
      {
        email: "aarav@civicpulse.test",
        password: "StrongPassword@1",
        portal: "citizen",
      },
      testMeta,
      citizenLogin.signedCookieValue
    );

    expect(secondLogin.signedCookieValue).not.toBe(citizenLogin.signedCookieValue);
    expect(await validateSessionToken(citizenLogin.signedCookieValue, prisma)).toBeNull();
    expect(
      (await validateSessionToken(secondLogin.signedCookieValue, prisma))?.user.id
    ).toBe(citizenLogin.user.id);

    // Expired session rejected
    const rawSecondToken = verifySessionCookie(secondLogin.signedCookieValue)!;
    await prisma.userSession.update({
      where: { tokenHash: hashToken(rawSecondToken) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await validateSessionToken(secondLogin.signedCookieValue, prisma)).toBeNull();

    // Fresh session + logout revocation
    const thirdLogin = await authService.login(
      {
        email: "aarav@civicpulse.test",
        password: "StrongPassword@1",
        portal: "citizen",
      },
      testMeta
    );
    await authService.logout(thirdLogin.signedCookieValue, testMeta);
    expect(await validateSessionToken(thirdLogin.signedCookieValue, prisma)).toBeNull();
  });

  it("routes OFFICER, ADMIN, and SUPER_ADMIN to their respective dashboards and locks out brute-force attempts", async () => {
    const [officerHash, adminHash, superHash] = await Promise.all([
      hashPassword("OfficerPass@2026"),
      hashPassword("AdminPass@2026"),
      hashPassword("SuperPass@2026"),
    ]);

    await prisma.user.createMany({
      data: [
        {
          email: "officer@civicpulse.test",
          fullName: "Test Officer",
          role: "OFFICER",
          passwordHash: officerHash,
          isEmailVerified: true,
        },
        {
          email: "admin@civicpulse.test",
          fullName: "Test Admin",
          role: "ADMIN",
          passwordHash: adminHash,
          isEmailVerified: true,
        },
        {
          email: "super@civicpulse.test",
          fullName: "Test Super Admin",
          role: "SUPER_ADMIN",
          passwordHash: superHash,
          isEmailVerified: true,
        },
      ],
    });

    const officerRes = await authService.login(
      { email: "officer@civicpulse.test", password: "OfficerPass@2026", portal: "officer" },
      testMeta
    );
    expect(officerRes.redirectTo).toBe("/dashboard/officer");

    const adminRes = await authService.login(
      { email: "admin@civicpulse.test", password: "AdminPass@2026", portal: "admin" },
      testMeta
    );
    expect(adminRes.redirectTo).toBe("/dashboard/admin");

    const superRes = await authService.login(
      { email: "super@civicpulse.test", password: "SuperPass@2026", portal: "admin" },
      testMeta
    );
    expect(superRes.redirectTo).toBe("/dashboard/super-admin");

    // 5 consecutive invalid passwords lock the account
    for (let i = 0; i < 5; i++) {
      await expect(
        authService.login(
          { email: "officer@civicpulse.test", password: "WrongPassword@1", portal: "officer" },
          { ...testMeta, ipAddress: `198.51.100.${i + 1}` }
        )
      ).rejects.toBeInstanceOf(AuthenticationError);
    }

    await expect(
      authService.login(
        { email: "officer@civicpulse.test", password: "OfficerPass@2026", portal: "officer" },
        { ...testMeta, ipAddress: "198.51.100.99" }
      )
    ).rejects.toBeInstanceOf(RateLimitError);
  }, 15_000);

  it("completes forgot-password + one-time reset, revokes active sessions, and rate-limits verification resends", async () => {
    clearDevEmailOutbox();

    const adminLogin = await authService.login(
      { email: "admin@civicpulse.test", password: "AdminPass@2026", portal: "admin" },
      { ...testMeta, ipAddress: "198.51.100.200" }
    );
    expect(await validateSessionToken(adminLogin.signedCookieValue, prisma)).not.toBeNull();

    await authService.requestPasswordReset("admin@civicpulse.test", {
      ...testMeta,
      ipAddress: "198.51.100.201",
    });

    const resetItems = getDevEmailOutbox("admin@civicpulse.test").filter(
      (item) => item.purpose === "PASSWORD_RESET"
    );
    expect(resetItems).toHaveLength(1);
    const resetToken = new URL(resetItems[0].actionUrl).searchParams.get("token")!;

    await authService.resetPassword(
      {
        token: resetToken,
        password: "NewAdminPass@2026",
        confirmPassword: "NewAdminPass@2026",
      },
      testMeta
    );

    // Old session revoked upon password reset
    expect(await validateSessionToken(adminLogin.signedCookieValue, prisma)).toBeNull();

    // One-time reset token cannot be reused
    await expect(
      authService.resetPassword(
        {
          token: resetToken,
          password: "AnotherPass@2026",
          confirmPassword: "AnotherPass@2026",
        },
        testMeta
      )
    ).rejects.toBeInstanceOf(ValidationError);

    // Rate limit verification email resends (max 3 within 15m window)
    for (let i = 0; i < 3; i++) {
      await authService.resendVerificationEmail("resend-limit@civicpulse.test", {
        ...testMeta,
        ipAddress: `198.51.100.${50 + i}`,
      });
    }
    await expect(
      authService.resendVerificationEmail("resend-limit@civicpulse.test", {
        ...testMeta,
        ipAddress: "198.51.100.59",
      })
    ).rejects.toBeInstanceOf(RateLimitError);
  });
});
