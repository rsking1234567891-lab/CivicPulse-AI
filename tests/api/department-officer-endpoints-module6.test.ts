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
import { ComplaintService, DepartmentService, UserService } from "@/services";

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
import { POST as analyzeComplaintPost } from "@/app/api/complaints/[id]/analyze/route";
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

function makeRequest(
  url: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const init: RequestInit = {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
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

describe("Module 6 Step 5: Protected Department, Officer & Audit REST APIs", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let stateId: string;
  let districtId: string;
  let citizenId: string;
  let adminId: string;
  let peerAdminId: string;
  let superAdminId: string;

  let citizenCookie: string;
  let adminCookie: string;

  const originalEnv = { ...process.env };

  async function issueSessionCookieForUser(userId: string): Promise<string> {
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

    socketServer = new PGLiteSocketServer({
      db: pglite,
      host: "127.0.0.1",
      port: 0,
    });
    await socketServer.start();

    const connectionString = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
    process.env.DATABASE_URL = connectionString;
    process.env.AUTH_SECRET = "module6-step5-api-integration-secret-key";
    process.env.AUTH_URL = "http://localhost:3000";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    const userService = new UserService(prisma);

    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    stateId = state.id;
    districtId = district.id;

    const citizen = await userService.createUser({
      email: "m6-api-citizen@civicpulse.test",
      fullName: "API Citizen",
      role: "CITIZEN",
    });
    const admin = await userService.createUser({
      email: "m6-api-admin@civicpulse.test",
      fullName: "API Admin",
      role: "ADMIN",
    });
    const peerAdmin = await userService.createUser({
      email: "m6-api-peeradmin@civicpulse.test",
      fullName: "Peer Admin",
      role: "ADMIN",
    });
    const superAdmin = await userService.createUser({
      email: "m6-api-superadmin@civicpulse.test",
      fullName: "API Super Admin",
      role: "SUPER_ADMIN",
    });

    citizenId = citizen.id;
    adminId = admin.id;
    peerAdminId = peerAdmin.id;
    superAdminId = superAdmin.id;

    citizenCookie = await issueSessionCookieForUser(citizenId);
    adminCookie = await issueSessionCookieForUser(adminId);
  }, 60_000);

  beforeEach(() => {
    activeCookieValue = undefined;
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

  it("enforces department CRUD, immutable codes, RBAC, stats, and safe soft deactivation", async () => {
    // 1) Unauthenticated -> 401
    expect(
      (await departmentsGet(makeRequest("http://localhost:3000/api/departments", "GET")))
        .status
    ).toBe(401);
    expect(
      (
        await departmentsPost(
          makeRequest("http://localhost:3000/api/departments", "POST", {
            code: "ROADS",
            name: "Roads",
          })
        )
      ).status
    ).toBe(401);

    // 2) Citizen cannot create or inspect inactive departments / stats -> 403
    activeCookieValue = citizenCookie;
    expect(
      (
        await departmentsPost(
          makeRequest("http://localhost:3000/api/departments", "POST", {
            code: "ROADS",
            name: "Roads",
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await departmentsGet(
          makeRequest(
            "http://localhost:3000/api/departments?includeInactive=true",
            "GET"
          )
        )
      ).status
    ).toBe(403);

    // 3) Admin creates department -> 201
    activeCookieValue = adminCookie;
    const createRes = await departmentsPost(
      makeRequest("http://localhost:3000/api/departments", "POST", {
        code: "road_infra",
        name: "Roads & Bridges",
        description: "Urban roads",
        contactEmail: "roads@civicpulse.test",
        contactPhone: "+918022220001",
        officeAddress: "Municipal HQ",
      })
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      success: boolean;
      data: { department: { id: string; code: string; isActive: boolean } };
    };
    const deptId = createdJson.data.department.id;
    expect(createdJson.data.department.code).toBe("ROAD_INFRA");

    // 4) Duplicate code -> 409; invalid payload -> 400
    expect(
      (
        await departmentsPost(
          makeRequest("http://localhost:3000/api/departments", "POST", {
            code: "ROAD_INFRA",
            name: "Another Name",
          })
        )
      ).status
    ).toBe(409);
    expect(
      (
        await departmentsPost(
          makeRequest("http://localhost:3000/api/departments", "POST", {
            code: "X",
            name: "Too Short Code",
          })
        )
      ).status
    ).toBe(400);

    // 5) Immutable code rejected on PATCH -> 400
    expect(
      (
        await departmentPatch(
          makeRequest(`http://localhost:3000/api/departments/${deptId}`, "PATCH", {
            code: "NEW_CODE",
          }),
          { params: Promise.resolve({ id: deptId }) }
        )
      ).status
    ).toBe(400);

    // 6) Valid PATCH updates department -> 200
    const patchRes = await departmentPatch(
      makeRequest(`http://localhost:3000/api/departments/${deptId}`, "PATCH", {
        description: "Updated roads and flyovers",
        contactPhone: "+918022220002",
      }),
      { params: Promise.resolve({ id: deptId }) }
    );
    expect(patchRes.status).toBe(200);

    // 7) Search, sort & pagination -> 200
    const listRes = await departmentsGet(
      makeRequest(
        "http://localhost:3000/api/departments?search=flyovers&sortBy=code&sortOrder=desc&page=1&pageSize=10",
        "GET"
      )
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      data: { items: Array<{ id: string }> };
      meta: { pagination: { totalItems: number } };
    };
    expect(listJson.data.items).toHaveLength(1);
    expect(listJson.meta.pagination.totalItems).toBe(1);

    // 8) Citizen forbidden from stats -> 403; Admin gets stats -> 200
    activeCookieValue = citizenCookie;
    expect(
      (
        await departmentStatsGet(
          makeRequest(
            `http://localhost:3000/api/departments/${deptId}/stats`,
            "GET"
          ),
          { params: Promise.resolve({ id: deptId }) }
        )
      ).status
    ).toBe(403);

    activeCookieValue = adminCookie;
    const statsRes = await departmentStatsGet(
      makeRequest(`http://localhost:3000/api/departments/${deptId}/stats`, "GET"),
      { params: Promise.resolve({ id: deptId }) }
    );
    expect(statsRes.status).toBe(200);

    // 9) DELETE soft-deactivates without removing record
    const delRes = await departmentDelete(
      makeRequest(
        `http://localhost:3000/api/departments/${deptId}`,
        "DELETE",
        { reason: "Merged temporarily" }
      ),
      { params: Promise.resolve({ id: deptId }) }
    );
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as {
      data: { deactivated: boolean; department: { isActive: boolean } };
    };
    expect(delJson.data.deactivated).toBe(true);
    expect(delJson.data.department.isActive).toBe(false);

    // Citizen cannot fetch deactivated department detail -> 403
    activeCookieValue = citizenCookie;
    expect(
      (
        await departmentGet(
          makeRequest(`http://localhost:3000/api/departments/${deptId}`, "GET"),
          { params: Promise.resolve({ id: deptId }) }
        )
      ).status
    ).toBe(403);
  });

  it("handles officer registration, anti-escalation, assignment lifecycle, self-profile, deactivation, audit logs, and Module 5 RBAC", async () => {
    const departmentService = new DepartmentService(prisma);
    const complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });

    const deptWater = await departmentService.createDepartment(
      { code: "WATER_SUPPLY", name: "Water Supply & Sanitation" },
      adminId
    );
    const deptPower = await departmentService.createDepartment(
      { code: "POWER_GRID", name: "Electricity & Streetlights" },
      adminId
    );
    const deptInactive = await departmentService.createDepartment(
      { code: "OLD_DEPT", name: "Archived Division" },
      adminId
    );
    await departmentService.setDepartmentStatus(deptInactive.id, false, adminId);

    const waterCat = await departmentService.createCategory({
      code: "WATER_LEAKAGE",
      name: "Water Pipeline Leakage",
      departmentId: deptWater.id,
      defaultPriority: "HIGH",
      defaultSlaHours: 24,
    });

    // 1) POST /api/admin/officers rejects role escalation & citizen attempts
    activeCookieValue = citizenCookie;
    expect(
      (
        await adminOfficersPost(
          makeRequest("http://localhost:3000/api/admin/officers", "POST", {
            fullName: "Bad Citizen",
            email: "bad@civicpulse.test",
            employeeCode: "BAD-001",
            designation: "Inspector",
          })
        )
      ).status
    ).toBe(403);

    activeCookieValue = adminCookie;
    expect(
      (
        await adminOfficersPost(
          makeRequest("http://localhost:3000/api/admin/officers", "POST", {
            fullName: "Escalation Probe",
            email: "esc@civicpulse.test",
            employeeCode: "ESC-001",
            designation: "Inspector",
            role: "SUPER_ADMIN",
          })
        )
      ).status
    ).toBe(400);

    // 2) Admin registers Officer A -> always creates OFFICER, no passwordHash exposed
    const regRes = await adminOfficersPost(
      makeRequest("http://localhost:3000/api/admin/officers", "POST", {
        fullName: "Kavya Rao",
        email: "kavya.rao@civicpulse.test",
        phone: "9845012345",
        password: "StrongOfficer@2026",
        employeeCode: "ka-wtr-101",
        designation: "Junior Engineer",
        stateId,
        districtId,
        departmentId: deptWater.id,
      })
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      data: {
        officer: {
          user: { id: string; role: string; passwordHash?: string };
          officerProfile: { id: string; employeeCode: string };
        };
      };
    };
    const officerUserId = regJson.data.officer.user.id;
    const officerProfileId = regJson.data.officer.officerProfile.id;
    expect(regJson.data.officer.user.role).toBe("OFFICER");
    expect(regJson.data.officer.user.passwordHash).toBeUndefined();

    const officerCookie = await issueSessionCookieForUser(officerUserId);

    // 3) Legacy GET /api/admin/officers preserves { officers, departments } for Module 4
    const legacyGetRes = await adminOfficersGet(
      makeRequest("http://localhost:3000/api/admin/officers", "GET")
    );
    expect(legacyGetRes.status).toBe(200);
    const legacyJson = (await legacyGetRes.json()) as {
      data: { officers: unknown[]; departments: unknown[] };
    };
    expect(Array.isArray(legacyJson.data.officers)).toBe(true);
    expect(Array.isArray(legacyJson.data.departments)).toBe(true);

    // Filtered paginated GET /api/admin/officers returns Officer directory
    const filteredGetRes = await adminOfficersGet(
      makeRequest(
        `http://localhost:3000/api/admin/officers?search=KA-WTR&departmentId=${deptWater.id}&isActive=true`,
        "GET"
      )
    );
    expect(filteredGetRes.status).toBe(200);
    const filteredJson = (await filteredGetRes.json()) as {
      data: { items: Array<{ id: string }> };
      meta: { pagination: { totalItems: number } };
    };
    expect(filteredJson.data.items).toHaveLength(1);
    expect(filteredJson.meta.pagination.totalItems).toBe(1);

    // 4) ADMIN cannot manage ADMIN or SUPER_ADMIN accounts
    expect(
      (
        await adminOfficerPatch(
          makeRequest(
            `http://localhost:3000/api/admin/officers/${peerAdminId}`,
            "PATCH",
            { fullName: "Tampered" }
          ),
          { params: Promise.resolve({ id: peerAdminId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminOfficerStatusPatch(
          makeRequest(
            `http://localhost:3000/api/admin/officers/${superAdminId}/status`,
            "PATCH",
            { isActive: false }
          ),
          { params: Promise.resolve({ id: superAdminId }) }
        )
      ).status
    ).toBe(403);

    // 5) Assignment APIs: duplicate conflict (409), inactive dept (400), primary promotion, soft unassign
    expect(
      (
        await departmentOfficersPost(
          makeRequest(
            `http://localhost:3000/api/departments/${deptWater.id}/officers`,
            "POST",
            { officerProfileId }
          ),
          { params: Promise.resolve({ id: deptWater.id }) }
        )
      ).status
    ).toBe(409);

    expect(
      (
        await departmentOfficersPost(
          makeRequest(
            `http://localhost:3000/api/departments/${deptInactive.id}/officers`,
            "POST",
            { officerProfileId }
          ),
          { params: Promise.resolve({ id: deptInactive.id }) }
        )
      ).status
    ).toBe(400);

    // Assign to deptPower as non-primary, then promote via PATCH .../primary
    expect(
      (
        await departmentOfficersPost(
          makeRequest(
            `http://localhost:3000/api/departments/${deptPower.id}/officers`,
            "POST",
            { officerProfileId, isPrimary: false }
          ),
          { params: Promise.resolve({ id: deptPower.id }) }
        )
      ).status
    ).toBe(201);

    const promoteRes = await departmentOfficerPrimaryPatch(
      makeRequest(
        `http://localhost:3000/api/departments/${deptPower.id}/officers/${officerUserId}/primary`,
        "PATCH",
        {}
      ),
      { params: Promise.resolve({ id: deptPower.id, officerId: officerUserId }) }
    );
    expect(promoteRes.status).toBe(200);

    // 6) Officer Self-Service Profile (/api/officer/profile)
    activeCookieValue = citizenCookie;
    expect(
      (
        await officerProfileGet(
          makeRequest("http://localhost:3000/api/officer/profile", "GET")
        )
      ).status
    ).toBe(403);

    activeCookieValue = officerCookie;
    const ownProfileRes = await officerProfileGet(
      makeRequest("http://localhost:3000/api/officer/profile", "GET")
    );
    expect(ownProfileRes.status).toBe(200);

    // Officer cannot tamper employeeCode or role
    expect(
      (
        await officerProfilePatch(
          makeRequest("http://localhost:3000/api/officer/profile", "PATCH", {
            employeeCode: "HACK-999",
          })
        )
      ).status
    ).toBe(400);

    // Officer can update permitted fields
    const selfPatchRes = await officerProfilePatch(
      makeRequest("http://localhost:3000/api/officer/profile", "PATCH", {
        isAvailable: false,
        preferredLanguage: "kn-IN",
      })
    );
    expect(selfPatchRes.status).toBe(200);

    // Officer cannot access audit logs -> 403
    expect(
      (
        await auditLogsGet(
          makeRequest("http://localhost:3000/api/admin/audit-logs", "GET")
        )
      ).status
    ).toBe(403);

    // Officer in deptWater can inspect deptWater roster, NOT deptInactive -> 403
    expect(
      (
        await departmentOfficersGet(
          makeRequest(
            `http://localhost:3000/api/departments/${deptWater.id}/officers`,
            "GET"
          ),
          { params: Promise.resolve({ id: deptWater.id }) }
        )
      ).status
    ).toBe(200);
    expect(
      (
        await departmentOfficersGet(
          makeRequest(
            `http://localhost:3000/api/departments/${deptInactive.id}/officers`,
            "GET"
          ),
          { params: Promise.resolve({ id: deptInactive.id }) }
        )
      ).status
    ).toBe(403);

    // 7) Create Water complaint, then soft-unassign Officer from Water -> Module 5 AI analysis must deny officer!
    const complaint = await complaintService.createComplaint({
      title: "Major leakage near water tank",
      description: "Clean water flooding residential lane continuously.",
      categoryId: waterCat.id,
      citizenId,
      stateId,
      districtId,
    });

    activeCookieValue = adminCookie;
    const unassignRes = await departmentOfficerUnassign(
      makeRequest(
        `http://localhost:3000/api/departments/${deptWater.id}/officers/${officerProfileId}`,
        "DELETE",
        { notes: "Shifted to Power dept only" }
      ),
      { params: Promise.resolve({ id: deptWater.id, officerId: officerProfileId }) }
    );
    expect(unassignRes.status).toBe(200);

    // Module 5 compatibility: unassigned officer gets 403 on Water complaint AI analysis
    activeCookieValue = officerCookie;
    expect(
      (
        await analyzeComplaintPost(
          makeRequest(
            `http://localhost:3000/api/complaints/${complaint.id}/analyze`,
            "POST",
            {}
          ),
          { params: Promise.resolve({ id: complaint.id }) }
        )
      ).status
    ).toBe(403);

    // 8) Admin soft-deactivates Officer -> revokes session, closes active dept memberships, preserves history
    activeCookieValue = adminCookie;
    const deactivateOfficerRes = await adminOfficerStatusPatch(
      makeRequest(
        `http://localhost:3000/api/admin/officers/${officerUserId}/status`,
        "PATCH",
        { isActive: false, reason: "Retired from service" }
      ),
      { params: Promise.resolve({ id: officerUserId }) }
    );
    expect(deactivateOfficerRes.status).toBe(200);
    const deactivateJson = (await deactivateOfficerRes.json()) as {
      data: {
        user: { isActive: boolean };
        revokedSessionsCount: number;
        closedMembershipsCount: number;
      };
    };
    expect(deactivateJson.data.user.isActive).toBe(false);
    expect(deactivateJson.data.revokedSessionsCount).toBe(1);
    expect(deactivateJson.data.closedMembershipsCount).toBe(1);

    // Previously valid officer session cookie is now rejected (401)!
    activeCookieValue = officerCookie;
    expect(
      (
        await officerProfileGet(
          makeRequest("http://localhost:3000/api/officer/profile", "GET")
        )
      ).status
    ).toBe(401);

    // History preserved on GET /api/admin/officers/[id]?includeHistory=true
    activeCookieValue = adminCookie;
    const detailHistoryRes = await adminOfficerGet(
      makeRequest(
        `http://localhost:3000/api/admin/officers/${officerUserId}?includeHistory=true`,
        "GET"
      ),
      { params: Promise.resolve({ id: officerUserId }) }
    );
    expect(detailHistoryRes.status).toBe(200);
    const detailHistoryJson = (await detailHistoryRes.json()) as {
      data: {
        officer: {
          officerProfile: {
            departmentMemberships: Array<{ isActive: boolean }>;
          };
        };
      };
    };
    expect(
      detailHistoryJson.data.officer.officerProfile.departmentMemberships
    ).toHaveLength(2);
    expect(
      detailHistoryJson.data.officer.officerProfile.departmentMemberships.every(
        (m) => m.isActive === false
      )
    ).toBe(true);

    // DELETE /api/admin/officers/[id] safely soft-deactivates (on an active officer) without deleting
    const regSecond = await adminOfficersPost(
      makeRequest("http://localhost:3000/api/admin/officers", "POST", {
        fullName: "Second Officer",
        email: "second.off@civicpulse.test",
        employeeCode: "KA-PWR-202",
        designation: "Lineman",
      })
    );
    const secondId = (
      (await regSecond.json()) as { data: { officer: { user: { id: string } } } }
    ).data.officer.user.id;
    const softDelRes = await adminOfficerDelete(
      makeRequest(`http://localhost:3000/api/admin/officers/${secondId}`, "DELETE"),
      { params: Promise.resolve({ id: secondId }) }
    );
    expect(softDelRes.status).toBe(200);

    // 9) Audit Logs API (/api/admin/audit-logs): filtered & sanitized for Admin
    const auditRes = await auditLogsGet(
      makeRequest(
        "http://localhost:3000/api/admin/audit-logs?action=OFFICER_DEACTIVATED&page=1&pageSize=10",
        "GET"
      )
    );
    expect(auditRes.status).toBe(200);
    const auditText = await auditRes.text();
    const auditJson = JSON.parse(auditText) as {
      success: boolean;
      data: { items: Array<{ action: string }> };
    };
    expect(auditJson.success).toBe(true);
    expect(auditJson.data.items.length).toBeGreaterThanOrEqual(1);
    expect(auditText).not.toContain("passwordHash");
    expect(auditText).not.toContain("StrongOfficer@2026");

    // Invalid date filter -> 400
    expect(
      (
        await auditLogsGet(
          makeRequest(
            "http://localhost:3000/api/admin/audit-logs?from=not-a-date",
            "GET"
          )
        )
      ).status
    ).toBe(400);
  });
});
