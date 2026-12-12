import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { hasPermission } from "@/features/authentication";
import { AuthorizationError, resetServerEnvCache } from "@/lib";
import {
  assertSameOrigin,
  generateOpaqueToken,
  getDashboardPathForRole,
  hashPassword,
  signSessionCookie,
  validatePasswordStrength,
  verifyPassword,
  verifySessionCookie,
} from "@/lib/auth";
import { proxy } from "@/proxy";

describe("Authentication security primitives", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  afterEach(() => {
    process.env.AUTH_SECRET = originalAuthSecret;
    resetServerEnvCache();
  });

  it("enforces strong password rules", () => {
    expect(validatePasswordStrength("weak").valid).toBe(false);
    expect(validatePasswordStrength("NoNumber!").valid).toBe(false);
    expect(validatePasswordStrength("StrongPass@2026").valid).toBe(true);
  });

  it("hashes and verifies passwords with Argon2id without storing plaintext", async () => {
    const hash = await hashPassword("CivicPulse#2026");
    expect(hash.startsWith("$argon2id$v=19$")).toBe(true);
    expect(hash).not.toContain("CivicPulse#2026");

    expect(await verifyPassword("CivicPulse#2026", hash)).toBe(true);
    expect(await verifyPassword("WrongPass#2026", hash)).toBe(false);
  });

  it("signs session cookies with HMAC-SHA256 and rejects tampered cookies", () => {
    process.env.AUTH_SECRET = "test-secret-with-at-least-32-characters-1234";
    resetServerEnvCache();

    const { rawToken, tokenHash } = generateOpaqueToken(32);
    expect(rawToken).not.toBe(tokenHash);

    const signed = signSessionCookie(rawToken);
    expect(verifySessionCookie(signed)).toBe(rawToken);
    expect(verifySessionCookie(`${rawToken}.tamperedSignature`)).toBeNull();
    expect(verifySessionCookie("malformed")).toBeNull();
  });

  it("rejects cross-origin state-changing requests via assertSameOrigin", () => {
    const validReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(() => assertSameOrigin(validReq)).not.toThrow();

    const evilReq = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
      },
    });
    expect(() => assertSameOrigin(evilReq)).toThrow(AuthorizationError);
  });

  it("enforces RBAC permissions accurately per role", () => {
    expect(hasPermission("CITIZEN", "complaint:create")).toBe(true);
    expect(hasPermission("CITIZEN", "complaint:assign")).toBe(false);
    expect(hasPermission("OFFICER", "complaint:resolve")).toBe(true);
    expect(hasPermission("OFFICER", "admin:manage_officers")).toBe(false);
    expect(hasPermission("ADMIN", "admin:manage_officers")).toBe(true);
    expect(hasPermission("ADMIN", "system:configure")).toBe(false);
    expect(hasPermission("SUPER_ADMIN", "system:configure")).toBe(true);
  });

  it("redirects unauthenticated /dashboard requests to /unauthorized in proxy", async () => {
    process.env.AUTH_SECRET = "test-secret-with-at-least-32-characters-1234";
    resetServerEnvCache();

    const unauthReq = new NextRequest("http://localhost:3000/dashboard/admin");
    const unauthRes = await proxy(unauthReq);
    expect(unauthRes.status).toBe(307);
    expect(unauthRes.headers.get("location")).toContain("/unauthorized");

    const tamperedReq = new NextRequest("http://localhost:3000/dashboard/admin", {
      headers: { cookie: "cp_session=invalid.tampered" },
    });
    const tamperedRes = await proxy(tamperedReq);
    expect(tamperedRes.status).toBe(307);
    expect(tamperedRes.headers.get("location")).toContain("/unauthorized");

    expect(getDashboardPathForRole("CITIZEN")).toBe("/dashboard/citizen");
    expect(getDashboardPathForRole("OFFICER")).toBe("/dashboard/officer");
    expect(getDashboardPathForRole("ADMIN")).toBe("/dashboard/admin");
    expect(getDashboardPathForRole("SUPER_ADMIN")).toBe("/dashboard/super-admin");
  });
});
