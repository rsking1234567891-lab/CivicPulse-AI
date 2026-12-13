import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hasPermission } from "@/features/authentication";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
  withTransaction,
} from "@/lib";
import { generateOpaqueToken } from "@/lib/auth";
import {
  AIAnalysisService,
  ComplaintService,
  DepartmentService,
  OfficerManagementService,
  UserService,
} from "@/services";
import { loadActiveCivicTaxonomy } from "@/services/ai";

describe("Module 6 Step 4: Department & Officer Management Backend Services", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let departmentService: DepartmentService;
  let officerService: OfficerManagementService;
  let userService: UserService;
  let complaintService: ComplaintService;
  let aiAnalysisService: AIAnalysisService;

  let stateId: string;
  let districtId: string;
  let citizenId: string;
  let adminId: string;
  let secondAdminId: string;
  let superAdminId: string;

  const originalEnv = { ...process.env };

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
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    departmentService = new DepartmentService(prisma);
    officerService = new OfficerManagementService(prisma);
    userService = new UserService(prisma);
    complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });
    aiAnalysisService = new AIAnalysisService(prisma);

    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    stateId = state.id;
    districtId = district.id;

    const citizen = await userService.createUser({
      email: "m6-citizen@civicpulse.test",
      fullName: "Module 6 Citizen",
      role: "CITIZEN",
    });
    const admin = await userService.createUser({
      email: "m6-admin@civicpulse.test",
      fullName: "Module 6 Admin",
      role: "ADMIN",
    });
    const secondAdmin = await userService.createUser({
      email: "m6-admin2@civicpulse.test",
      fullName: "Peer Admin",
      role: "ADMIN",
    });
    const superAdmin = await userService.createUser({
      email: "m6-superadmin@civicpulse.test",
      fullName: "Module 6 Super Admin",
      role: "SUPER_ADMIN",
    });

    citizenId = citizen.id;
    adminId = admin.id;
    secondAdminId = secondAdmin.id;
    superAdminId = superAdmin.id;
  }, 60_000);

  afterEach(() => {
    process.env = { ...originalEnv, DATABASE_URL: process.env.DATABASE_URL };
    resetServerEnvCache();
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

  it("enforces admin:manage_departments permission and supports department CRUD, search, stats, immutable code, and soft deactivation", async () => {
    expect(hasPermission("ADMIN", "admin:manage_departments")).toBe(true);
    expect(hasPermission("SUPER_ADMIN", "admin:manage_departments")).toBe(true);
    expect(hasPermission("OFFICER", "admin:manage_departments")).toBe(false);
    expect(hasPermission("CITIZEN", "admin:manage_departments")).toBe(false);

    const roads = await departmentService.createDepartment(
      {
        code: "road_infra",
        name: "Roads & Civil Infrastructure",
        description: "Urban roads and footpaths",
        contactEmail: "roads-desk@civicpulse.test",
        contactPhone: "+918022221111",
        officeAddress: "Municipal Annex, Bengaluru",
      },
      adminId
    );
    expect(roads.code).toBe("ROAD_INFRA");
    expect(roads.contactEmail).toBe("roads-desk@civicpulse.test");

    // Duplicate code raises ConflictError
    await expect(
      departmentService.createDepartment({
        code: "ROAD_INFRA",
        name: "Duplicate Dept",
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Code cannot be mutated
    await expect(
      departmentService.updateDepartment(
        {
          departmentId: roads.id,
          code: "NEW_CODE",
        } as unknown as Parameters<DepartmentService["updateDepartment"]>[0],
        adminId
      )
    ).rejects.toBeInstanceOf(ValidationError);

    const updated = await departmentService.updateDepartment(
      {
        departmentId: roads.id,
        description: "Updated roads and culverts division",
        contactPhone: "+918022229999",
      },
      adminId
    );
    expect(updated.contactPhone).toBe("+918022229999");

    // Search & filter
    const searchRes = await departmentService.searchDepartments({
      search: "culverts",
      isActive: true,
    });
    expect(searchRes.items).toHaveLength(1);
    expect(searchRes.items[0].id).toBe(roads.id);

    // Hard delete prohibited & missing department throws NotFoundError
    await expect(departmentService.deleteDepartment()).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      departmentService.getDepartmentStats("missing-department-id")
    ).rejects.toBeInstanceOf(NotFoundError);

    // Create category + complaint to verify stats & deactivation warnings
    const cat = await departmentService.createCategory({
      code: "ROAD_DAMAGE",
      name: "Road Damage",
      departmentId: roads.id,
      defaultPriority: "HIGH",
      defaultSlaHours: 48,
    });

    await complaintService.createComplaint({
      title: "Large pothole near junction",
      description: "Severe road surface damage delaying bus movement.",
      categoryId: cat.id,
      citizenId,
      stateId,
      districtId,
    });

    const stats = await departmentService.getDepartmentStats(roads.id);
    expect(stats.totalComplaints).toBe(1);
    expect(stats.openComplaints).toBe(1);
    expect(stats.activeCategoriesCount).toBe(1);

    const deactivated = await departmentService.setDepartmentStatus(
      roads.id,
      false,
      adminId,
      "Seasonal reorganization"
    );
    expect(deactivated.department.isActive).toBe(false);
    expect(deactivated.warnings.openComplaintsCount).toBe(1);

    // Module 5 compatibility: inactive department excluded from AI taxonomy
    const taxonomyWhenInactive = await loadActiveCivicTaxonomy(prisma);
    expect(
      taxonomyWhenInactive.departments.find((d) => d.code === "ROAD_INFRA")
    ).toBeUndefined();

    // Reactivate for remaining tests
    const reactivated = await departmentService.setDepartmentStatus(
      roads.id,
      true,
      adminId,
      "Restored active status"
    );
    expect(reactivated.department.isActive).toBe(true);
  });

  it("enforces DepartmentOfficer lifecycle, partial unique indexes, historical re-assignment, and RESTRICT FK preservation", async () => {
    const deptA = await departmentService.createDepartment(
      { code: "WATER_SUPPLY", name: "Water Supply & Drainage" },
      adminId
    );
    const deptB = await departmentService.createDepartment(
      { code: "STREET_LIGHTS", name: "Public Street Lighting" },
      adminId
    );
    const inactiveDept = await departmentService.createDepartment(
      { code: "LEGACY_DEPT", name: "Legacy Inactive Dept" },
      adminId
    );
    await departmentService.setDepartmentStatus(inactiveDept.id, false, adminId);

    const reg = await officerService.registerOfficer(
      {
        fullName: "Arun Kumar",
        email: "arun.officer@civicpulse.test",
        phone: "9876543210",
        password: "OfficerPass@2026",
        employeeCode: "ka-off-001",
        designation: "Assistant Executive Engineer",
        stateId,
        districtId,
        departmentId: deptA.id,
      },
      { id: adminId, role: "ADMIN" }
    );

    expect(reg.user.role).toBe("OFFICER");
    expect(reg.officerProfile.employeeCode).toBe("KA-OFF-001");
    expect(reg.departmentAssignment?.isPrimary).toBe(true);
    expect("passwordHash" in reg.user).toBe(false);

    // Reject duplicate active assignment in deptA
    await expect(
      departmentService.assignOfficer({
        departmentId: deptA.id,
        officerProfileId: reg.officerProfile.id,
        assignedById: adminId,
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Reject assignment to inactive department
    await expect(
      departmentService.assignOfficer({
        departmentId: inactiveDept.id,
        officerProfileId: reg.officerProfile.id,
        assignedById: adminId,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    // Assign to deptB with isPrimary: true -> automatically promotes deptB and clears deptA primary
    await departmentService.assignOfficer({
      departmentId: deptB.id,
      officerProfileId: reg.officerProfile.id,
      assignedById: adminId,
      isPrimary: true,
      notes: "Secondary ward support",
    });

    const activeMemberships = await prisma.departmentOfficer.findMany({
      where: { officerProfileId: reg.officerProfile.id, isActive: true },
    });
    expect(activeMemberships).toHaveLength(2);
    expect(activeMemberships.filter((m) => m.isPrimary)).toHaveLength(1);
    expect(activeMemberships.find((m) => m.isPrimary)?.departmentId).toBe(deptB.id);

    // Verify PostgreSQL partial unique index directly rejects dual primary active rows (P2002 -> ConflictError)
    await expect(
      withTransaction(
        (tx) =>
          tx.departmentOfficer.create({
            data: {
              departmentId: inactiveDept.id,
              officerProfileId: reg.officerProfile.id,
              isPrimary: true,
              isActive: true,
            },
          }),
        prisma,
        "DepartmentOfficer"
      )
    ).rejects.toBeInstanceOf(ConflictError);

    // Verify active (departmentId, officerProfileId) partial unique index rejects active duplicate directly too
    await expect(
      withTransaction(
        (tx) =>
          tx.departmentOfficer.create({
            data: {
              departmentId: deptA.id,
              officerProfileId: reg.officerProfile.id,
              isPrimary: false,
              isActive: true,
            },
          }),
        prisma,
        "DepartmentOfficer"
      )
    ).rejects.toBeInstanceOf(ConflictError);

    // Unassign from deptA without deleting row, then re-assign -> produces new historical row
    await departmentService.unassignOfficer({
      departmentId: deptA.id,
      officerProfileId: reg.officerProfile.id,
      unassignedById: adminId,
      notes: "Temporary transfer out",
    });

    const reassigned = await departmentService.assignOfficer({
      departmentId: deptA.id,
      officerProfileId: reg.officerProfile.id,
      assignedById: adminId,
      isPrimary: false,
      notes: "Returned to Water division",
    });
    expect(reassigned.isActive).toBe(true);

    const fullHistory = await departmentService.getOfficerDepartmentHistory(
      reg.officerProfile.id
    );
    const deptAHistory = fullHistory.filter((h) => h.departmentId === deptA.id);
    expect(deptAHistory).toHaveLength(2);
    expect(deptAHistory.filter((h) => h.isActive)).toHaveLength(1);
    expect(deptAHistory.filter((h) => !h.isActive && h.unassignedAt !== null)).toHaveLength(
      1
    );

    // RESTRICT FK check: PostgreSQL blocks hard-deleting User, OfficerProfile, or Department with history
    await expect(
      withTransaction(
        (tx) => tx.department.delete({ where: { id: deptA.id } }),
        prisma,
        "Department"
      )
    ).rejects.toThrow();
    await expect(
      withTransaction(
        (tx) => tx.officerProfile.delete({ where: { id: reg.officerProfile.id } }),
        prisma,
        "OfficerProfile"
      )
    ).rejects.toThrow();
    await expect(
      withTransaction(
        (tx) => tx.user.delete({ where: { id: reg.user.id } }),
        prisma,
        "User"
      )
    ).rejects.toThrow();
  });

  it("enforces officer RBAC, prevents role escalation, protects PII, and revokes sessions/memberships on deactivation", async () => {
    const dept = await departmentService.createDepartment(
      { code: "SOLID_WASTE", name: "Solid Waste Management" },
      adminId
    );
    const wasteCat = await departmentService.createCategory({
      code: "GARBAGE_COLLECTION",
      name: "Garbage Collection",
      departmentId: dept.id,
      defaultPriority: "MEDIUM",
      defaultSlaHours: 24,
    });

    // Citizen / Officer CANNOT register officers
    await expect(
      officerService.registerOfficer(
        {
          fullName: "Unauthorized Attempt",
          email: "unauth-off@civicpulse.test",
          employeeCode: "UNAUTH-1",
          designation: "Inspector",
        },
        { id: citizenId, role: "CITIZEN" }
      )
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Role escalation attempt via extra body property rejected
    await expect(
      officerService.registerOfficer(
        {
          fullName: "Escalation Probe",
          email: "esc@civicpulse.test",
          employeeCode: "ESC-001",
          designation: "Inspector",
          role: "SUPER_ADMIN",
        } as unknown as Parameters<OfficerManagementService["registerOfficer"]>[0],
        { id: adminId, role: "ADMIN" }
      )
    ).rejects.toThrow();

    // Invitation-mode registration (no password -> PasswordResetToken generated)
    const invited = await officerService.registerOfficer(
      {
        fullName: "Meena Nair",
        email: "meena.nair@civicpulse.test",
        phone: "9988776655",
        employeeCode: "KA-SWM-014",
        designation: "Sanitation Inspector",
        stateId,
        districtId,
        departmentId: dept.id,
      },
      { id: adminId, role: "ADMIN" }
    );
    expect(invited.setupInvitationGenerated).toBe(true);
    expect(invited.user.role).toBe("OFFICER");

    // Duplicate employeeCode rejected
    await expect(
      officerService.registerOfficer(
        {
          fullName: "Duplicate Code Officer",
          email: "dup-code@civicpulse.test",
          employeeCode: "KA-SWM-014",
          designation: "Inspector",
        },
        { id: adminId, role: "ADMIN" }
      )
    ).rejects.toBeInstanceOf(ConflictError);

    // Public/non-sensitive officer list hides email and phone
    const safeList = await officerService.listOfficers({ departmentId: dept.id });
    expect(safeList.items.length).toBeGreaterThanOrEqual(1);
    const listedMeena = safeList.items.find((o) => o.id === invited.user.id);
    expect(listedMeena).toBeDefined();
    expect((listedMeena as Record<string, unknown>).email).toBeUndefined();
    expect((listedMeena as Record<string, unknown>).phone).toBeUndefined();

    // Officer self-update works for allowed fields and blocks employeeCode edits
    const selfUpdated = await officerService.updateOwnProfile(invited.user.id, {
      isAvailable: false,
      preferredLanguage: "kn-IN",
    });
    expect(selfUpdated.officerProfile.isAvailable).toBe(false);

    await expect(
      officerService.updateOwnProfile(invited.user.id, {
        employeeCode: "HACKED-999",
      } as unknown as Parameters<OfficerManagementService["updateOwnProfile"]>[1])
    ).rejects.toThrow();

    // ADMIN CANNOT update or deactivate another ADMIN or SUPER_ADMIN
    await expect(
      officerService.setOfficerActiveStatus(
        { officerUserId: secondAdminId, isActive: false },
        { id: adminId, role: "ADMIN" }
      )
    ).rejects.toBeInstanceOf(AuthorizationError);

    await expect(
      officerService.setOfficerActiveStatus(
        { officerUserId: superAdminId, isActive: false },
        { id: adminId, role: "ADMIN" }
      )
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Module 5 & Complaint RBAC: officer can view dept complaint while active membership exists
    const complaint = await complaintService.createComplaint({
      title: "Overflowing public bin on 5th Cross",
      description: "Garbage bin has not been cleared for three days near school.",
      categoryId: wasteCat.id,
      citizenId,
      stateId,
      districtId,
    });

    const beforeView = await complaintService.getForViewer(complaint.id, {
      id: invited.user.id,
      role: "OFFICER",
    });
    expect(beforeView.id).toBe(complaint.id);

    // Create active UserSession, then deactivate officer -> revokes session & closes membership
    const { tokenHash } = generateOpaqueToken(32);
    await userService.createSession({
      userId: invited.user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const deactivated = await officerService.setOfficerActiveStatus(
      {
        officerUserId: invited.user.id,
        isActive: false,
        reason: "Transferred out of municipality",
      },
      { id: adminId, role: "ADMIN" }
    );
    expect(deactivated.user.isActive).toBe(false);
    expect(deactivated.revokedSessionsCount).toBe(1);
    expect(deactivated.closedMembershipsCount).toBe(1);

    const sessionRow = await prisma.userSession.findUnique({ where: { tokenHash } });
    expect(sessionRow?.revokedAt).not.toBeNull();

    // Inactive officer cannot be assigned to a department or access complaint / AI analysis
    await expect(
      departmentService.assignOfficer({
        departmentId: dept.id,
        officerProfileId: invited.officerProfile.id,
        assignedById: adminId,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      complaintService.getForViewer(complaint.id, {
        id: invited.user.id,
        role: "OFFICER",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    await expect(
      aiAnalysisService.analyzeComplaint(complaint.id, {
        viewer: { id: invited.user.id, role: "OFFICER" },
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Hard delete prohibited
    await expect(officerService.deleteOfficer()).rejects.toBeInstanceOf(ValidationError);
  });
});
