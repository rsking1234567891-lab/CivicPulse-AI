import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AuthorizationError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import {
  ComplaintService,
  computeTextSimilarity,
  DepartmentService,
  DuplicateDetectionService,
  haversineDistanceKm,
  UserService,
} from "@/services";

describe("Module 4: Citizen Complaint Management Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let complaintService: ComplaintService;
  let departmentService: DepartmentService;
  let userService: UserService;
  let duplicateService: DuplicateDetectionService;

  let stateId: string;
  let districtId: string;
  let otherDistrictId: string;
  let cityId: string;
  let municipalityId: string;
  let wardId: string;
  let localityId: string;
  let roadCategoryId: string;
  let roadDeptId: string;
  let waterDeptId: string;

  let citizenAId: string;
  let citizenBId: string;
  let roadOfficerId: string;
  let waterOfficerId: string;
  let adminId: string;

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
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    complaintService = new ComplaintService(prisma);
    departmentService = new DepartmentService(prisma);
    userService = new UserService(prisma);
    duplicateService = new DuplicateDetectionService(prisma);

    // Seed location hierarchy
    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    const otherDistrict = await prisma.district.create({
      data: { code: "KA-MYS", name: "Mysuru", stateId: state.id },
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
        code: "W-14",
        name: "Ward 14",
        wardNumber: 14,
        municipalityId: municipality.id,
      },
    });
    const locality = await prisma.locality.create({
      data: {
        code: "LOC-560001",
        name: "MG Road",
        pinCode: "560001",
        wardId: ward.id,
      },
    });

    stateId = state.id;
    districtId = district.id;
    otherDistrictId = otherDistrict.id;
    cityId = city.id;
    municipalityId = municipality.id;
    wardId = ward.id;
    localityId = locality.id;

    // Seed departments & category
    const roadDept = await departmentService.createDepartment({
      code: "ROAD_INFRA",
      name: "Roads & Civil Infrastructure",
    });
    const waterDept = await departmentService.createDepartment({
      code: "WATER_SUPPLY",
      name: "Water Supply",
    });
    const roadCategory = await departmentService.createCategory({
      code: "ROAD_DAMAGE",
      name: "Road Damage",
      departmentId: roadDept.id,
      defaultPriority: "HIGH",
      defaultSlaHours: 48,
    });
    roadDeptId = roadDept.id;
    waterDeptId = waterDept.id;
    roadCategoryId = roadCategory.id;

    // Seed users
    const citizenA = await userService.createUser({
      email: "citizena@civicpulse.test",
      fullName: "Citizen A",
      role: "CITIZEN",
    });
    const citizenB = await userService.createUser({
      email: "citizenb@civicpulse.test",
      fullName: "Citizen B",
      role: "CITIZEN",
    });
    const roadOfficer = await userService.createUser({
      email: "roadofficer@civicpulse.test",
      fullName: "Road Officer",
      role: "OFFICER",
    });
    const roadOfficerProfile = await userService.upsertOfficerProfile({
      userId: roadOfficer.id,
      employeeCode: "ROAD-OFF-1",
      designation: "Assistant Engineer (Roads)",
      stateId,
      districtId,
      wardId,
    });
    await departmentService.assignOfficer({
      departmentId: roadDeptId,
      officerProfileId: roadOfficerProfile.id,
      isPrimary: true,
    });

    const waterOfficer = await userService.createUser({
      email: "waterofficer@civicpulse.test",
      fullName: "Water Officer",
      role: "OFFICER",
    });
    const waterOfficerProfile = await userService.upsertOfficerProfile({
      userId: waterOfficer.id,
      employeeCode: "WATER-OFF-1",
      designation: "Assistant Engineer (Water)",
      stateId,
      districtId,
      wardId,
    });
    await departmentService.assignOfficer({
      departmentId: waterDeptId,
      officerProfileId: waterOfficerProfile.id,
      isPrimary: true,
    });

    const admin = await userService.createUser({
      email: "admin@civicpulse.test",
      fullName: "System Admin",
      role: "ADMIN",
    });

    citizenAId = citizenA.id;
    citizenBId = citizenB.id;
    roadOfficerId = roadOfficer.id;
    waterOfficerId = waterOfficer.id;
    adminId = admin.id;
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    process.env.DATABASE_URL = originalDbUrl;
    resetServerEnvCache();
  });

  it("creates complaints with sequential CP-YYYY-NNNNNN IDs and validates location hierarchy", async () => {
    // Reject mismatched city/district
    await expect(
      complaintService.createComplaint({
        title: "Pothole near market gate",
        description: "Deep pothole causing vehicle damage on the main approach road.",
        categoryId: roadCategoryId,
        citizenId: citizenAId,
        stateId,
        districtId: otherDistrictId,
        cityId, // belongs to Bengaluru Urban, not Mysuru
      })
    ).rejects.toBeInstanceOf(ValidationError);

    const first = await complaintService.createComplaint({
      title: "Large pothole on MG Road metro junction",
      description: "Severe asphalt cave-in near pillar 42 causing traffic congestion.",
      categoryId: roadCategoryId,
      citizenId: citizenAId,
      priority: "HIGH",
      stateId,
      districtId,
      cityId,
      municipalityId,
      wardId,
      localityId,
      pinCode: "560001",
      addressLine: "Near Metro Pillar 42, MG Road",
      latitude: 12.9756,
      longitude: 77.6066,
    });

    const year = new Date().getUTCFullYear();
    expect(first.complaintNumber).toBe(`CP-${year}-000001`);
    expect(first.status).toBe("SUBMITTED");
    expect(first.departmentId).toBe(roadDeptId);

    const second = await complaintService.createComplaint({
      title: "Broken footpath slabs near bus shelter",
      description: "Pedestrian footpath slabs are broken and dangerous for elderly citizens.",
      categoryId: roadCategoryId,
      citizenId: citizenBId,
      stateId,
      districtId,
    });

    expect(second.complaintNumber).toBe(`CP-${year}-000002`);
  });

  it("enforces citizen ownership and RBAC on complaint viewing and tracking", async () => {
    const listA = await complaintService.list({ citizenId: citizenAId });
    expect(listA.items.length).toBeGreaterThanOrEqual(1);
    const targetId = listA.items[0].id;

    // Citizen A can view own complaint
    const ownView = await complaintService.getForViewer(targetId, {
      id: citizenAId,
      role: "CITIZEN",
    });
    expect(ownView.id).toBe(targetId);

    // Citizen B CANNOT view Citizen A's complaint
    await expect(
      complaintService.getForViewer(targetId, {
        id: citizenBId,
        role: "CITIZEN",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Officer from unrelated department (Water) CANNOT view Road complaint
    await expect(
      complaintService.getForViewer(targetId, {
        id: waterOfficerId,
        role: "OFFICER",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Officer in Road department CAN view Road complaint
    const deptOfficerView = await complaintService.getForViewer(targetId, {
      id: roadOfficerId,
      role: "OFFICER",
    });
    expect(deptOfficerView.id).toBe(targetId);

    // Admin can view any complaint
    const adminView = await complaintService.getForViewer(targetId, {
      id: adminId,
      role: "ADMIN",
    });
    expect(adminView.id).toBe(targetId);
  });

  it("supports full Module 4 status workflow including UNDER_REVIEW and REOPENED with immutable history", async () => {
    const complaint = await complaintService.createComplaint({
      title: "Damaged storm drain grating on Church Street",
      description: "Metal drain cover collapsed next to pedestrian crossing.",
      categoryId: roadCategoryId,
      citizenId: citizenAId,
      stateId,
      districtId,
      wardId,
    });

    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "UNDER_REVIEW",
      changedById: adminId,
      reason: "Admin verified location and severity",
    });

    await complaintService.assignOfficer({
      complaintId: complaint.id,
      officerId: roadOfficerId,
      departmentId: roadDeptId,
      assignedById: adminId,
      notes: "Repair grating within 48h",
    });

    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "IN_PROGRESS",
      changedById: roadOfficerId,
      reason: "Team arrived on site with replacement grate",
    });

    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "RESOLVED",
      changedById: roadOfficerId,
      reason: "New grating welded and inspected",
    });

    await complaintService.transitionStatus({
      complaintId: complaint.id,
      newStatus: "REOPENED",
      changedById: citizenAId,
      reason: "Grating is still loose on the north edge",
    });

    const full = await complaintService.getForViewer(complaint.id, {
      id: citizenAId,
      role: "CITIZEN",
    });

    expect(full.statusHistory.map((h) => h.newStatus)).toEqual([
      "SUBMITTED",
      "UNDER_REVIEW",
      "ASSIGNED",
      "IN_PROGRESS",
      "RESOLVED",
      "REOPENED",
    ]);
    expect(full.assignedOfficer?.fullName).toBe("Road Officer");
    expect(full.assignedOfficer?.officerProfile?.designation).toBe(
      "Assistant Engineer (Roads)"
    );
  });

  it("detects potential duplicate complaints by category, description, location, and recency without deleting", async () => {
    expect(
      computeTextSimilarity(
        "Severe pothole cave-in on MG Road metro pillar",
        "Deep pothole cave-in near MG Road metro pillar"
      )
    ).toBeGreaterThan(0.4);
    expect(haversineDistanceKm(12.9756, 77.6066, 12.976, 77.607)).toBeLessThan(0.2);

    const previewMatches = await duplicateService.findPotentialDuplicates({
      title: "Deep pothole near MG Road metro junction",
      description: "Severe asphalt cave-in near pillar 42 blocking vehicles.",
      categoryId: roadCategoryId,
      stateId,
      districtId,
      wardId,
      localityId,
      pinCode: "560001",
      latitude: 12.9758,
      longitude: 77.6068,
    });

    expect(previewMatches.length).toBeGreaterThanOrEqual(1);
    expect(previewMatches[0].similarityScore).toBeGreaterThanOrEqual(0.35);

    // Submitting still succeeds and records DuplicateComplaint link without deleting either complaint
    const submittedDup = await complaintService.createComplaint({
      title: "Deep pothole near MG Road metro junction",
      description: "Severe asphalt cave-in near pillar 42 blocking vehicles.",
      categoryId: roadCategoryId,
      citizenId: citizenBId,
      stateId,
      districtId,
      wardId,
      localityId,
      pinCode: "560001",
      latitude: 12.9758,
      longitude: 77.6068,
    });

    expect(submittedDup.potentialDuplicates.length).toBeGreaterThanOrEqual(1);

    const stored = await complaintService.getById(submittedDup.id);
    expect(stored.duplicateChecksAsSource.length).toBeGreaterThanOrEqual(1);
  });
});
