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
import {
  ApiClientError,
  assignOfficerToDepartmentApi,
  createDepartmentApi,
  deactivateDepartmentApi,
  getDepartmentApi,
  getDepartmentStatsApi,
  getOfficerApi,
  getOfficerOwnProfileApi,
  listAuditLogsApi,
  listDepartmentOfficersApi,
  listDepartmentsApi,
  listOfficersApi,
  registerOfficerApi,
  setOfficerStatusApi,
  setPrimaryDepartmentApi,
  unassignOfficerFromDepartmentApi,
  updateDepartmentApi,
  updateOfficerApi,
  updateOfficerOwnProfileApi,
} from "@/features/administration/api";
import { loadActiveCivicTaxonomy } from "@/services/ai";
import { AuditService, ComplaintService, DepartmentService, UserService } from "@/services";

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

import { GET as auditLogsGet } from "@/app/api/admin/audit-logs/route";
import {
  GET as adminOfficersGet,
  POST as adminOfficersPost,
} from "@/app/api/admin/officers/route";
import {
  DELETE as adminOfficerDelete,
  GET as adminOfficerGet,
  PATCH as adminOfficerPatch,
} from "@/app/api/admin/officers/[id]/route";
import { PATCH as adminOfficerStatusPatch } from "@/app/api/admin/officers/[id]/status/route";
import { POST as complaintAssignPost } from "@/app/api/complaints/[id]/assign/route";
import {
  GET as departmentsGet,
  POST as departmentsPost,
} from "@/app/api/departments/route";
import {
  DELETE as departmentDelete,
  GET as departmentGet,
  PATCH as departmentPatch,
} from "@/app/api/departments/[id]/route";
import { GET as departmentStatsGet } from "@/app/api/departments/[id]/stats/route";
import {
  GET as departmentOfficersGet,
  POST as departmentOfficersPost,
} from "@/app/api/departments/[id]/officers/route";
import { DELETE as departmentOfficerUnassign } from "@/app/api/departments/[id]/officers/[officerId]/route";
import { PATCH as departmentOfficerPrimaryPatch } from "@/app/api/departments/[id]/officers/[officerId]/primary/route";
import {
  GET as officerProfileGet,
  PATCH as officerProfilePatch,
} from "@/app/api/officer/profile/route";
import { GET as superAdminSystemGet } from "@/app/api/super-admin/system/route";

function dispatchToRouteHandlers(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = typeof input === "string" ? input : input.toString();
  const fullUrl = rawUrl.startsWith("http") ? rawUrl : `http://localhost:3000${rawUrl}`;
  const method = (init?.method ?? "GET").toUpperCase();
  const req = new Request(fullUrl, {
    ...init,
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const pathname = new URL(fullUrl).pathname;

  if (pathname === "/api/departments") {
    return method === "POST" ? departmentsPost(req) : departmentsGet(req);
  }
  const deptStatsMatch = pathname.match(/^\/api\/departments\/([^/]+)\/stats$/);
  if (deptStatsMatch) {
    return departmentStatsGet(req, { params: Promise.resolve({ id: deptStatsMatch[1] }) });
  }
  const deptPrimaryMatch = pathname.match(
    /^\/api\/departments\/([^/]+)\/officers\/([^/]+)\/primary$/
  );
  if (deptPrimaryMatch) {
    return departmentOfficerPrimaryPatch(req, {
      params: Promise.resolve({
        id: deptPrimaryMatch[1],
        officerId: deptPrimaryMatch[2],
      }),
    });
  }
  const deptOfficerSingleMatch = pathname.match(
    /^\/api\/departments\/([^/]+)\/officers\/([^/]+)$/
  );
  if (deptOfficerSingleMatch) {
    return departmentOfficerUnassign(req, {
      params: Promise.resolve({
        id: deptOfficerSingleMatch[1],
        officerId: deptOfficerSingleMatch[2],
      }),
    });
  }
  const deptOfficersMatch = pathname.match(/^\/api\/departments\/([^/]+)\/officers$/);
  if (deptOfficersMatch) {
    const ctx = { params: Promise.resolve({ id: deptOfficersMatch[1] }) };
    return method === "POST"
      ? departmentOfficersPost(req, ctx)
      : departmentOfficersGet(req, ctx);
  }
  const deptIdMatch = pathname.match(/^\/api\/departments\/([^/]+)$/);
  if (deptIdMatch) {
    const ctx = { params: Promise.resolve({ id: deptIdMatch[1] }) };
    if (method === "PATCH") return departmentPatch(req, ctx);
    if (method === "DELETE") return departmentDelete(req, ctx);
    return departmentGet(req, ctx);
  }
  if (pathname === "/api/admin/officers") {
    return method === "POST" ? adminOfficersPost(req) : adminOfficersGet(req);
  }
  const offStatusMatch = pathname.match(/^\/api\/admin\/officers\/([^/]+)\/status$/);
  if (offStatusMatch) {
    return adminOfficerStatusPatch(req, {
      params: Promise.resolve({ id: offStatusMatch[1] }),
    });
  }
  const offIdMatch = pathname.match(/^\/api\/admin\/officers\/([^/]+)$/);
  if (offIdMatch) {
    const ctx = { params: Promise.resolve({ id: offIdMatch[1] }) };
    if (method === "PATCH") return adminOfficerPatch(req, ctx);
    if (method === "DELETE") return adminOfficerDelete(req, ctx);
    return adminOfficerGet(req, ctx);
  }
  if (pathname === "/api/officer/profile") {
    return method === "PATCH" ? officerProfilePatch(req) : officerProfileGet(req);
  }
  if (pathname === "/api/admin/audit-logs") {
    return auditLogsGet(req);
  }
  const assignMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/assign$/);
  if (assignMatch) {
    return complaintAssignPost(req, {
      params: Promise.resolve({ id: assignMatch[1] }),
    });
  }
  if (pathname === "/api/super-admin/system") {
    return superAdminSystemGet(req);
  }

  return Promise.resolve(
    new Response(JSON.stringify({ success: false, error: { message: "Not found" } }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    })
  );
}

describe("Module 6 Step 7 & 8: Frontend API Client <-> Backend Route Handlers <-> PGlite End-to-End Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let stateId: string;
  let districtId: string;
  let citizenId: string;
  let adminId: string;
  let superAdminId: string;

  let citizenCookie: string;
  let adminCookie: string;
  let superAdminCookie: string;

  const originalEnv = { ...process.env };

  async function issueSessionCookie(userId: string): Promise<string> {
    const { rawToken, tokenHash } = generateOpaqueToken(32);
    await prisma.userSession.create({
      data: {
        userId,
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return signSessionCookie(rawToken);
  }

  beforeAll(async () => {
    pglite = new PGlite();
    const migrationsRoot = path.resolve(import.meta.dirname, "../../prisma/migrations");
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

    socketServer = new PGLiteSocketServer({ db: pglite, host: "127.0.0.1", port: 0 });
    await socketServer.start();

    const connectionString = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
    process.env.DATABASE_URL = connectionString;
    process.env.AUTH_SECRET = "module6-step7-e2e-integration-secret";
    process.env.AUTH_URL = "http://localhost:3000";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    const userService = new UserService(prisma);
    const state = await prisma.state.create({
      data: { code: "TN", name: "Tamil Nadu", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "TN-CHN", name: "Chennai", stateId: state.id },
    });
    stateId = state.id;
    districtId = district.id;

    const citizen = await userService.createUser({
      email: "step7-citizen@civicpulse.test",
      fullName: "Step 7 Citizen",
      role: "CITIZEN",
    });
    const admin = await userService.createUser({
      email: "step7-admin@civicpulse.test",
      fullName: "Step 7 Admin",
      role: "ADMIN",
    });
    const superAdmin = await userService.createUser({
      email: "step7-super@civicpulse.test",
      fullName: "Step 7 Super Admin",
      role: "SUPER_ADMIN",
    });

    citizenId = citizen.id;
    adminId = admin.id;
    superAdminId = superAdmin.id;

    citizenCookie = await issueSessionCookie(citizenId);
    adminCookie = await issueSessionCookie(adminId);
    superAdminCookie = await issueSessionCookie(superAdminId);
  }, 60_000);

  beforeEach(() => {
    activeCookieValue = undefined;
    vi.stubGlobal("fetch", dispatchToRouteHandlers);
  });

  afterEach(() => {
    activeCookieValue = undefined;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    process.env = { ...originalEnv };
    resetServerEnvCache();
  });

  it("executes full frontend-API-PostgreSQL roundtrips across roles, validates errors, and verifies Module 4/5 compatibility and audit redaction", async () => {
    const departmentService = new DepartmentService(prisma);
    const complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });
    const auditService = new AuditService(prisma);

    // 1. Unauthenticated client requests fail cleanly with 401
    await expect(listDepartmentsApi()).rejects.toMatchObject({ statusCode: 401 });

    // 2. Citizen RBAC denial on admin/officer APIs via frontend client (403)
    activeCookieValue = citizenCookie;
    await expect(
      createDepartmentApi({ code: "CIT_NO", name: "Forbidden Dept" })
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(listOfficersApi()).rejects.toMatchObject({ statusCode: 403 });
    await expect(getOfficerOwnProfileApi()).rejects.toMatchObject({ statusCode: 403 });
    await expect(listAuditLogsApi()).rejects.toMatchObject({ statusCode: 403 });

    // 3. SUPER_ADMIN creates department, accesses super-admin system endpoint, and checks invalid ID -> 404
    activeCookieValue = superAdminCookie;
    const superSysRes = await fetch("http://localhost:3000/api/super-admin/system");
    expect(superSysRes.status).toBe(200);

    const waterCreate = await createDepartmentApi({
      code: "WATER_BOARD",
      name: "Metro Water Supply",
      contactEmail: "water@civicpulse.test",
      contactPhone: "+914422223333",
      officeAddress: "Chennai Water HQ",
    });
    const waterDeptId = waterCreate.data.department.id;

    const powerCreate = await createDepartmentApi({
      code: "POWER_BOARD",
      name: "Urban Electricity",
    });
    const powerDeptId = powerCreate.data.department.id;

    await expect(getDepartmentApi("nonexistent-dept-id")).rejects.toMatchObject({
      statusCode: 404,
    });

    // Duplicate department code returns 409 Conflict via frontend API client
    await expect(
      createDepartmentApi({ code: "WATER_BOARD", name: "Duplicate Water" })
    ).rejects.toMatchObject({ statusCode: 409 });

    // 4. ADMIN manages departments, stats, and registers officer
    activeCookieValue = adminCookie;
    // ADMIN cannot access SUPER_ADMIN system settings endpoint
    expect((await fetch("http://localhost:3000/api/super-admin/system")).status).toBe(403);

    await updateDepartmentApi(waterDeptId, {
      description: "Potable water distribution",
    });
    const deptDetail = await getDepartmentApi(waterDeptId);
    expect(deptDetail.data.department.description).toBe("Potable water distribution");

    const statsRes = await getDepartmentStatsApi(waterDeptId);
    expect(statsRes.data.department.code).toBe("WATER_BOARD");
    expect(statsRes.data.totalComplaints).toBe(0);

    const regOfficer = await registerOfficerApi({
      fullName: "Vikram Menon",
      email: "vikram.step7@civicpulse.test",
      phone: "9840011223",
      employeeCode: "TN-OFF-007",
      designation: "Assistant Executive Engineer",
      stateId,
      districtId,
      departmentId: waterDeptId,
      assignmentNotes: "Zone 5 assignment",
    });
    const officerUserId = regOfficer.data.officer.user.id;
    const officerProfileId = regOfficer.data.officer.officerProfile.id;
    expect(regOfficer.data.officer.user.role).toBe("OFFICER");

    // Duplicate employee code -> 409
    await expect(
      registerOfficerApi({
        fullName: "Dup Emp",
        email: "dup.emp@civicpulse.test",
        employeeCode: "TN-OFF-007",
        designation: "Engineer",
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Assignment lifecycle through frontend API client helpers
    await assignOfficerToDepartmentApi(powerDeptId, {
      officerProfileId,
      isPrimary: false,
      notes: "Secondary power support",
    });
    await setPrimaryDepartmentApi(powerDeptId, officerProfileId);

    const powerOfficers = await listDepartmentOfficersApi(powerDeptId);
    expect(powerOfficers.data.officers).toHaveLength(1);
    expect(powerOfficers.data.officers[0].isPrimary).toBe(true);

    // Unassign from water, then re-assign -> preserves history!
    await unassignOfficerFromDepartmentApi(waterDeptId, officerProfileId, "Temporary shift");
    await assignOfficerToDepartmentApi(waterDeptId, {
      officerProfileId,
      isPrimary: false,
      notes: "Rejoined water board",
    });
    const officerWithHistory = await getOfficerApi(officerUserId, true);
    expect(officerWithHistory.data.officer.officerProfile?.departmentMemberships).toHaveLength(3);

    // 5. Officer self-profile update + unavailable check on Module 4 complaint assignment!
    const officerCookie = await issueSessionCookie(officerUserId);
    activeCookieValue = officerCookie;
    const ownProfile = await getOfficerOwnProfileApi();
    expect(ownProfile.data.profile.officerProfile?.employeeCode).toBe("TN-OFF-007");

    await updateOfficerOwnProfileApi({
      fullName: "Vikram M.",
      isAvailable: false,
      preferredLanguage: "ta-IN",
    });

    // Module 4/5 compatibility: create category & complaint, then test assignment when unavailable + taxonomy after dept deactivation
    const waterCat = await departmentService.createCategory({
      code: "PIPE_LEAK",
      name: "Pipe Leakage",
      departmentId: waterDeptId,
    });
    const complaint = await complaintService.createComplaint({
      title: "Broken main supply valve",
      description: "Water leaking across arterial road near Guindy.",
      categoryId: waterCat.id,
      citizenId,
      stateId,
      districtId,
    });

    activeCookieValue = adminCookie;
    // Assigning an unavailable officer must be rejected (400)!
    const unavailableAssignRes = await fetch(
      `http://localhost:3000/api/complaints/${complaint.id}/assign`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officerId: officerUserId,
          departmentId: waterDeptId,
        }),
      }
    );
    expect(unavailableAssignRes.status).toBe(400);

    // Re-enable availability via admin update, then complaint assignment succeeds!
    await updateOfficerApi(officerUserId, { isAvailable: true });
    const validAssignRes = await fetch(
      `http://localhost:3000/api/complaints/${complaint.id}/assign`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officerId: officerUserId,
          departmentId: waterDeptId,
        }),
      }
    );
    expect(validAssignRes.status).toBe(200);

    // 6. Deactivate power department & verify Module 5 active taxonomy excludes inactive department
    const deactivateDeptRes = await deactivateDepartmentApi(powerDeptId, "Archived");
    expect(deactivateDeptRes.data.deactivated).toBe(true);
    const taxonomy = await loadActiveCivicTaxonomy(prisma);
    expect(taxonomy.departments.some((d) => d.code === "POWER_BOARD")).toBe(false);
    expect(taxonomy.departments.some((d) => d.code === "WATER_BOARD")).toBe(true);

    // 7. Regression check for Step 8 audit sanitization pattern (camelCase secret/token keys!)
    await auditService.record({
      actorId: adminId,
      action: "STEP8_SECURITY_REGRESSION",
      entityType: "User",
      entityId: officerUserId,
      newData: {
        sessionToken: "raw-session-token-123",
        geminiApiKey: "AIzaSecret123",
        safeField: "kept-visible",
      },
    });
    const auditLogs = await listAuditLogsApi({
      action: "STEP8_SECURITY_REGRESSION",
      page: 1,
      pageSize: 5,
    });
    expect(auditLogs.data.items).toHaveLength(1);
    const sanitized = auditLogs.data.items[0].newData as Record<string, string>;
    expect(sanitized.sessionToken).toBe("[REDACTED]");
    expect(sanitized.geminiApiKey).toBe("[REDACTED]");
    expect(sanitized.safeField).toBe("kept-visible");

    // 8. Admin deactivates officer cleanly and invalidates session
    const statusRes = await setOfficerStatusApi(officerUserId, {
      isActive: false,
      reason: "End of term",
    });
    expect(statusRes.data.revokedSessionsCount).toBe(1);

    activeCookieValue = officerCookie;
    await expect(getOfficerOwnProfileApi()).rejects.toMatchObject({
      statusCode: 401,
    });

    // Verify no internal stack traces leak in ApiClientError messages
    try {
      await listDepartmentsApi();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as Error).message).not.toContain("PrismaClient");
      expect((err as Error).message).not.toContain("E:\\");
    }
  });
});
