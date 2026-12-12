import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  checkDatabaseConnection,
  ConflictError,
  NotFoundError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import {
  AIAnalysisService,
  AuditService,
  ComplaintService,
  DepartmentService,
  LocationService,
  NotificationService,
  UserService,
} from "@/services";

describe("PostgreSQL & Prisma Backend Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let userService: UserService;
  let departmentService: DepartmentService;
  let locationService: LocationService;
  let complaintService: ComplaintService;
  let notificationService: NotificationService;
  let aiAnalysisService: AIAnalysisService;
  let auditService: AuditService;

  const originalDbUrl = process.env.DATABASE_URL;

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
    const adapter = new PrismaPg(pool);
    prisma = new PrismaClient({ adapter });
    registerPrismaClient(prisma);

    userService = new UserService(prisma);
    departmentService = new DepartmentService(prisma);
    locationService = new LocationService(prisma);
    complaintService = new ComplaintService(prisma);
    notificationService = new NotificationService(prisma);
    aiAnalysisService = new AIAnalysisService(prisma);
    auditService = new AuditService(prisma);
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    process.env.DATABASE_URL = originalDbUrl;
    resetServerEnvCache();
  });

  it("verifies live PostgreSQL connectivity via checkDatabaseConnection", async () => {
    const status = await checkDatabaseConnection();
    expect(status.connected).toBe(true);
    expect(status.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("enforces unique constraints and maps P2002 to ConflictError", async () => {
    await userService.createUser({
      email: "unique-citizen@civicpulse.test",
      fullName: "Unique Citizen",
      role: "CITIZEN",
    });

    await expect(
      userService.createUser({
        email: "unique-citizen@civicpulse.test",
        fullName: "Duplicate Citizen",
        role: "CITIZEN",
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("enforces foreign key constraints and maps P2003 to ValidationError", async () => {
    const dept = await departmentService.createDepartment({
      code: "TEST_ROADS",
      name: "Test Roads Department",
    });
    const category = await departmentService.createCategory({
      code: "TEST_POTHOLE",
      name: "Test Pothole",
      departmentId: dept.id,
      defaultSlaHours: 48,
    });
    const citizen = await userService.createUser({
      email: "fk-citizen@civicpulse.test",
      fullName: "FK Citizen",
      role: "CITIZEN",
    });

    await expect(
      complaintService.createComplaint({
        title: "Large pothole at main intersection",
        description: "Road surface collapsed near the central bus stop causing traffic hazard.",
        categoryId: category.id,
        citizenId: citizen.id,
        stateId: "nonexistent-state-id",
        districtId: "nonexistent-district-id",
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("creates locations, users, complaints, immutable status history, media, AI analysis, and notifications", async () => {
    // 1. Geographic hierarchy
    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    const city = await prisma.city.create({
      data: { code: "KA-BLR-C", name: "Bengaluru", districtId: district.id },
    });
    const municipality = await prisma.municipality.create({
      data: {
        code: "KA-BLR-MC",
        name: "Test Municipal Corp",
        type: "MUNICIPAL_CORPORATION",
        districtId: district.id,
        cityId: city.id,
      },
    });
    const ward = await prisma.ward.create({
      data: {
        code: "W-01",
        name: "Ward 1",
        wardNumber: 1,
        municipalityId: municipality.id,
      },
    });
    const locality = await prisma.locality.create({
      data: {
        code: "LOC-01",
        name: "Indiranagar Test",
        pinCode: "560038",
        wardId: ward.id,
      },
    });

    const resolvedLocations = await locationService.findLocalitiesByPinCode("560038");
    expect(resolvedLocations).toHaveLength(1);
    expect(resolvedLocations[0].ward.municipality.district.state.code).toBe("KA");

    // 2. Department, citizen, and officer profiles
    const dept = await departmentService.createDepartment({
      code: "WATER_DEV",
      name: "Water Supply Test",
    });
    const category = await departmentService.createCategory({
      code: "PIPE_BURST",
      name: "Pipeline Burst",
      departmentId: dept.id,
      defaultPriority: "CRITICAL",
      defaultSlaHours: 24,
    });

    const citizen = await userService.createUser({
      email: "citizen-flow@civicpulse.test",
      fullName: "Flow Citizen",
      role: "CITIZEN",
    });
    await userService.upsertCitizenProfile({
      userId: citizen.id,
      stateId: state.id,
      districtId: district.id,
      cityId: city.id,
      municipalityId: municipality.id,
      wardId: ward.id,
      localityId: locality.id,
      pinCode: "560038",
    });

    const officerUser = await userService.createUser({
      email: "officer-flow@civicpulse.test",
      fullName: "Flow Officer",
      role: "OFFICER",
    });
    const officerProfile = await userService.upsertOfficerProfile({
      userId: officerUser.id,
      employeeCode: "OFF-TEST-101",
      designation: "Junior Engineer",
      stateId: state.id,
      districtId: district.id,
      wardId: ward.id,
    });
    await departmentService.assignOfficer({
      departmentId: dept.id,
      officerProfileId: officerProfile.id,
      isPrimary: true,
    });

    // 3. Create complaint -> verifies SUBMITTED history + SLA + AuditLog
    const complaint = await complaintService.createComplaint({
      title: "Burst water main on 12th Main Road",
      description: "Clean potable water is overflowing onto the street from an underground valve.",
      categoryId: category.id,
      citizenId: citizen.id,
      stateId: state.id,
      districtId: district.id,
      cityId: city.id,
      municipalityId: municipality.id,
      wardId: ward.id,
      localityId: locality.id,
      pinCode: "560038",
      latitude: 12.9716,
      longitude: 77.5946,
    });

    expect(complaint.complaintNumber).toMatch(/^CP-/);
    expect(complaint.status).toBe("SUBMITTED");
    expect(complaint.priority).toBe("CRITICAL");
    expect(complaint.slaDueAt).toBeInstanceOf(Date);

    // 4. Reject invalid transition SUBMITTED -> RESOLVED directly
    await expect(
      complaintService.transitionStatus({
        complaintId: complaint.id,
        newStatus: "RESOLVED",
        changedById: officerUser.id,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    // 5. Valid workflow transitions & assignment (history preserved!)
    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "UNDER_VERIFICATION",
      changedById: officerUser.id,
      reason: "Initial verification started",
    });

    await complaintService.assignOfficer({
      complaintId: complaint.id,
      officerId: officerUser.id,
      departmentId: dept.id,
      assignedById: officerUser.id,
      notes: "Dispatched field crew",
    });

    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "IN_PROGRESS",
      changedById: officerUser.id,
      reason: "Valve repair underway",
    });

    // 6. Media (submission + resolution evidence), comment, AI analysis & notification
    await complaintService.addMedia({
      complaintId: complaint.id,
      uploadedById: citizen.id,
      mediaType: "IMAGE",
      purpose: "SUBMISSION_EVIDENCE",
      fileUrl: "https://storage.civicpulse.test/evidence/leak-before.jpg",
      mimeType: "image/jpeg",
      fileSizeBytes: 245000,
    });

    await complaintService.addMedia({
      complaintId: complaint.id,
      uploadedById: officerUser.id,
      mediaType: "VIDEO",
      purpose: "RESOLUTION_EVIDENCE",
      fileUrl: "https://storage.civicpulse.test/evidence/valve-fixed.mp4",
      mimeType: "video/mp4",
      fileSizeBytes: 1850000,
    });

    await aiAnalysisService.recordAnalysis({
      complaintId: complaint.id,
      provider: "gemini",
      modelName: "gemini-2.5-flash",
      predictedCategoryCode: "PIPE_BURST",
      predictedDepartmentCode: "WATER_DEV",
      predictedPriority: "CRITICAL",
      confidenceScore: 0.94,
      summary: "High-urgency potable water pipeline leak requiring immediate valve shutdown.",
      keywords: ["water", "pipeline", "leakage"],
    });

    await notificationService.createNotification({
      userId: citizen.id,
      complaintId: complaint.id,
      channel: "IN_APP",
      title: "Complaint Assigned",
      message: `Complaint ${complaint.complaintNumber} has been assigned to Water Supply Test.`,
    });

    // Reject feedback before RESOLVED
    await expect(
      complaintService.submitFeedback({
        complaintId: complaint.id,
        citizenId: citizen.id,
        rating: 5,
        isSatisfied: true,
      })
    ).rejects.toBeInstanceOf(ValidationError);

    // Complete resolution
    const resolved = await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "RESOLVED",
      changedById: officerUser.id,
      reason: "Main valve replaced and pressure tested",
    });
    expect(resolved.resolvedAt).toBeInstanceOf(Date);

    await complaintService.submitFeedback({
      complaintId: complaint.id,
      citizenId: citizen.id,
      rating: 5,
      comment: "Resolved quickly",
      isSatisfied: true,
    });

    // 7. Verify full hydrated complaint & preserved history (5 entries)
    const hydrated = await complaintService.getById(complaint.id);
    expect(hydrated.statusHistory.map((h) => h.newStatus)).toEqual([
      "SUBMITTED",
      "UNDER_VERIFICATION",
      "ASSIGNED",
      "IN_PROGRESS",
      "RESOLVED",
    ]);
    expect(hydrated.media).toHaveLength(2);
    expect(hydrated.aiAnalyses).toHaveLength(1);
    expect(hydrated.feedback?.rating).toBe(5);

    const audits = await auditService.listByEntity("Complaint", complaint.id);
    expect(audits.totalItems).toBeGreaterThanOrEqual(5);

    const userRecord = await userService.getUserById(officerUser.id);
    expect(userRecord.officerProfile?.departmentMemberships).toHaveLength(1);

    await expect(complaintService.getById("missing-id")).rejects.toBeInstanceOf(
      NotFoundError
    );
  });
});
