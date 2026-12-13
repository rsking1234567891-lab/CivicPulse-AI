import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AuthorizationError,
  NotFoundError,
  registerPrismaClient,
  resetServerEnvCache,
  ValidationError,
} from "@/lib";
import {
  AIAnalysisService,
  ComplaintService,
  DepartmentService,
  UserService,
} from "@/services";

function makeMockGeminiFetch(payload: Record<string, unknown>): typeof fetch {
  return vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ text: JSON.stringify(payload) }],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  );
}

describe("Module 5 Step 3: Backend AI Orchestration & Service Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let aiAnalysisService: AIAnalysisService;
  let departmentService: DepartmentService;
  let userService: UserService;

  let stateId: string;
  let districtId: string;
  let roadDeptId: string;
  let waterDeptId: string;
  let roadCategoryId: string;
  let citizenId: string;
  let roadOfficerId: string;
  let waterOfficerId: string;
  let adminId: string;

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

    aiAnalysisService = new AIAnalysisService(prisma);
    departmentService = new DepartmentService(prisma);
    userService = new UserService(prisma);

    const state = await prisma.state.create({
      data: { code: "KA", name: "Karnataka", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "KA-BLR", name: "Bengaluru Urban", stateId: state.id },
    });
    stateId = state.id;
    districtId = district.id;

    const roadDept = await departmentService.createDepartment({
      code: "ROAD_INFRA",
      name: "Roads & Civil Infrastructure",
    });
    const waterDept = await departmentService.createDepartment({
      code: "WATER_SANITATION",
      name: "Water Supply & Sanitation",
    });
    roadDeptId = roadDept.id;
    waterDeptId = waterDept.id;

    const roadCat = await departmentService.createCategory({
      code: "ROAD_DAMAGE",
      name: "Road Damage",
      departmentId: roadDept.id,
      defaultPriority: "MEDIUM",
      defaultSlaHours: 48,
    });
    const waterCat = await departmentService.createCategory({
      code: "WATER_SUPPLY",
      name: "Water Supply",
      departmentId: waterDept.id,
      defaultPriority: "HIGH",
      defaultSlaHours: 24,
    });
    roadCategoryId = roadCat.id;
    expect(waterCat.code).toBe("WATER_SUPPLY");

    const citizen = await userService.createUser({
      email: "m5-citizen@civicpulse.test",
      fullName: "Module 5 Citizen",
      role: "CITIZEN",
    });
    const roadOfficer = await userService.createUser({
      email: "m5-roadofficer@civicpulse.test",
      fullName: "Road Officer",
      role: "OFFICER",
    });
    const roadProfile = await userService.upsertOfficerProfile({
      userId: roadOfficer.id,
      employeeCode: "M5-ROAD-1",
      designation: "Assistant Engineer",
      stateId,
      districtId,
    });
    await departmentService.assignOfficer({
      departmentId: roadDeptId,
      officerProfileId: roadProfile.id,
      isPrimary: true,
    });

    const waterOfficer = await userService.createUser({
      email: "m5-waterofficer@civicpulse.test",
      fullName: "Water Officer",
      role: "OFFICER",
    });
    const waterProfile = await userService.upsertOfficerProfile({
      userId: waterOfficer.id,
      employeeCode: "M5-WATER-1",
      designation: "Assistant Engineer",
      stateId,
      districtId,
    });
    await departmentService.assignOfficer({
      departmentId: waterDeptId,
      officerProfileId: waterProfile.id,
      isPrimary: true,
    });

    const admin = await userService.createUser({
      email: "m5-admin@civicpulse.test",
      fullName: "Civic Admin",
      role: "ADMIN",
    });

    citizenId = citizen.id;
    roadOfficerId = roadOfficer.id;
    waterOfficerId = waterOfficer.id;
    adminId = admin.id;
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

  it("persists AIAnalysis and AIRecommendation during complaint creation without auto-mutating complaint fields", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-placeholder-value";
    resetServerEnvCache();

    const mockFetch = makeMockGeminiFetch({
      suggestedCategoryCode: "WATER_SUPPLY",
      suggestedDepartmentCode: "WATER_SANITATION",
      suggestedPriority: "CRITICAL",
      confidenceScore: 0.93,
      sentimentScore: -0.82,
      summary: "Major potable water pipe rupture flooding the main street.",
      keywords: ["water main burst", "flooding", "leakage"],
      suggestedAction: "Dispatch emergency water valve isolation crew immediately.",
    });

    const serviceWithAi = new ComplaintService(prisma, {
      aiProviderOptions: { fetchImpl: mockFetch, apiKey: "test-only-placeholder-value" },
    });

    // Citizen accidentally picks ROAD_DAMAGE and LOW priority
    const created = await serviceWithAi.createComplaint({
      title: "Burst drinking water pipe flooding MG Road",
      description:
        "Huge potable water pipeline burst near junction, water wasting continuously for 3 hours.",
      categoryId: roadCategoryId,
      citizenId,
      priority: "LOW",
      stateId,
      districtId,
    });

    expect(created.status).toBe("SUBMITTED");
    expect(created.priority).toBe("LOW");
    expect(created.departmentId).toBe(roadDeptId);
    expect(created.aiTriage.analyzed).toBe(true);

    const fetched = await serviceWithAi.getById(created.id);
    expect(fetched.aiAnalyses).toHaveLength(1);
    expect(fetched.aiAnalyses[0]).toMatchObject({
      provider: "gemini",
      predictedCategoryCode: "WATER_SUPPLY",
      predictedDepartmentCode: "WATER_SANITATION",
      predictedPriority: "CRITICAL",
      confidenceScore: 0.93,
      sentimentScore: -0.82,
    });

    expect(fetched.aiRecommendations).toHaveLength(1);
    expect(fetched.aiRecommendations[0]).toMatchObject({
      recommendedDepartmentId: waterDeptId,
      recommendedPriority: "CRITICAL",
      isAccepted: null,
    });
    expect(fetched.aiRecommendations[0].recommendedDepartment?.code).toBe(
      "WATER_SANITATION"
    );

    // Citizens viewing via getForViewer should not see internal triage recommendations or rawPayload
    const citizenView = await serviceWithAi.getForViewer(created.id, {
      id: citizenId,
      role: "CITIZEN",
    });
    expect(citizenView.aiRecommendations).toEqual([]);
    expect(citizenView.aiAnalyses[0].rawPayload).toBeNull();
  });

  it("completes complaint creation cleanly when Gemini API key is missing or upstream fails", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "";
    resetServerEnvCache();

    const serviceNoKey = new ComplaintService(prisma);
    const createdNoKey = await serviceNoKey.createComplaint({
      title: "Road pothole outside metro station",
      description: "Deep pothole obstructing buses and two wheelers near entrance.",
      categoryId: roadCategoryId,
      citizenId,
      stateId,
      districtId,
    });

    expect(createdNoKey.complaintNumber).toMatch(/^CP-\d{4}-\d{6}$/);
    expect(createdNoKey.status).toBe("SUBMITTED");
    expect(createdNoKey.aiTriage.analyzed).toBe(false);

    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Upstream error", { status: 503 }));

    process.env.GEMINI_API_KEY = "test-only-placeholder-value";
    resetServerEnvCache();

    const serviceFailingAi = new ComplaintService(prisma, {
      aiProviderOptions: { fetchImpl: failingFetch, apiKey: "test-only-placeholder-value" },
    });

    const createdOnError = await serviceFailingAi.createComplaint({
      title: "Broken asphalt near flyover ramp",
      description: "Multiple cracks and potholes causing severe slowdowns on ramp.",
      categoryId: roadCategoryId,
      citizenId,
      stateId,
      districtId,
    });

    expect(createdOnError.status).toBe("SUBMITTED");
    expect(createdOnError.aiTriage.analyzed).toBe(false);

    const stored = await serviceFailingAi.getById(createdOnError.id);
    expect(stored.aiAnalyses).toHaveLength(0);
    expect(stored.aiRecommendations).toHaveLength(0);
  });

  it("supports draft triage suggestions without persisting to PostgreSQL and handles missing keys", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-placeholder-value";
    resetServerEnvCache();

    const beforeCount = await prisma.aIAnalysis.count();
    const mockFetch = makeMockGeminiFetch({
      suggestedCategoryCode: "ROAD_DAMAGE",
      suggestedDepartmentCode: "ROAD_INFRA",
      suggestedPriority: "HIGH",
      confidenceScore: 0.89,
      sentimentScore: -0.45,
      summary: "Road carriageway pothole requiring surface patching.",
      keywords: ["pothole", "asphalt"],
      suggestedAction: "Inspect carriageway and schedule cold-mix asphalt repair.",
    });

    const suggestion = await aiAnalysisService.suggestDraftTriage(
      {
        title: "Deep pothole on main cross road",
        description: "Damaged asphalt causing water stagnation and two-wheeler skids.",
      },
      { providerOptions: { fetchImpl: mockFetch, apiKey: "test-only-placeholder-value" } }
    );

    expect(suggestion.available).toBe(true);
    if (suggestion.available) {
      expect(suggestion.suggestion.suggestedCategoryCode).toBe("ROAD_DAMAGE");
      expect(suggestion.suggestion.suggestedCategoryName).toBe("Road Damage");
      expect(suggestion.suggestion.suggestedDepartmentName).toBe(
        "Roads & Civil Infrastructure"
      );
    }

    const afterCount = await prisma.aIAnalysis.count();
    expect(afterCount).toBe(beforeCount);

    // Graceful missing key handling
    process.env.GEMINI_API_KEY = "";
    resetServerEnvCache();
    const disabled = await aiAnalysisService.suggestDraftTriage({
      title: "Water supply low pressure",
      description: "Morning water supply pressure has dropped drastically in ward 4.",
    });
    expect(disabled.available).toBe(false);
  });

  it("enforces RBAC on analyzeComplaint and reviewRecommendation, applying approved changes with AuditLog and StatusHistory", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-placeholder-value";
    resetServerEnvCache();

    const complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });

    const created = await complaintService.createComplaint({
      title: "Contaminated water leaking onto road",
      description: "Broken main supply line leaking murky water near school gate.",
      categoryId: roadCategoryId,
      citizenId,
      priority: "LOW",
      stateId,
      districtId,
    });

    // Citizen cannot run analyzeComplaint
    await expect(
      aiAnalysisService.analyzeComplaint(created.id, {
        viewer: { id: citizenId, role: "CITIZEN" },
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Water officer outside road department cannot trigger analyzeComplaint
    await expect(
      aiAnalysisService.analyzeComplaint(created.id, {
        viewer: { id: waterOfficerId, role: "OFFICER" },
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Missing complaint throws NotFoundError
    await expect(
      aiAnalysisService.analyzeComplaint("non-existent-complaint-id")
    ).rejects.toBeInstanceOf(NotFoundError);

    // Road officer in assigned department can trigger analysis
    const mockFetch = makeMockGeminiFetch({
      suggestedCategoryCode: "WATER_SUPPLY",
      suggestedDepartmentCode: "WATER_SANITATION",
      suggestedPriority: "CRITICAL",
      confidenceScore: 0.91,
      sentimentScore: -0.7,
      summary: "Leaking water line creating contamination and road hazard.",
      keywords: ["water leak", "contamination"],
      suggestedAction: "Re-route to Water Supply & Sanitation for immediate valve repair.",
    });

    const analyzed = await aiAnalysisService.analyzeComplaint(created.id, {
      viewer: { id: roadOfficerId, role: "OFFICER" },
      providerOptions: { fetchImpl: mockFetch, apiKey: "test-only-placeholder-value" },
    });

    expect(analyzed.analyzed).toBe(true);
    if (!analyzed.analyzed) throw new Error("Expected analyzed to be true");

    const recId = analyzed.recommendation.id;

    // Citizen & Officer CANNOT accept or reject AI recommendations
    await expect(
      aiAnalysisService.reviewRecommendation({
        complaintId: created.id,
        recommendationId: recId,
        decision: "ACCEPT",
        reviewerId: citizenId,
        reviewerRole: "CITIZEN",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    await expect(
      aiAnalysisService.reviewRecommendation({
        complaintId: created.id,
        recommendationId: recId,
        decision: "ACCEPT",
        reviewerId: roadOfficerId,
        reviewerRole: "OFFICER",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Spoofing reviewerRole="ADMIN" with an officer's DB user ID must still be rejected
    await expect(
      aiAnalysisService.reviewRecommendation({
        complaintId: created.id,
        recommendationId: recId,
        decision: "ACCEPT",
        reviewerId: roadOfficerId,
        reviewerRole: "ADMIN",
      })
    ).rejects.toBeInstanceOf(AuthorizationError);

    // Authorized Admin accepts recommendation -> applies department, priority, UNDER_REVIEW status, History + AuditLog
    const reviewed = await aiAnalysisService.reviewRecommendation({
      complaintId: created.id,
      recommendationId: recId,
      decision: "ACCEPT",
      reviewerId: adminId,
      reviewerRole: "ADMIN",
      notes: "Verified water contamination urgency.",
    });

    expect(reviewed.recommendation.isAccepted).toBe(true);
    expect(reviewed.appliedChanges).toEqual({
      departmentChanged: true,
      priorityChanged: true,
      statusChanged: true,
    });
    expect(reviewed.complaint.departmentId).toBe(waterDeptId);
    expect(reviewed.complaint.priority).toBe("CRITICAL");
    expect(reviewed.complaint.status).toBe("UNDER_REVIEW");

    // Re-reviewing already reviewed recommendation fails cleanly
    await expect(
      aiAnalysisService.reviewRecommendation({
        complaintId: created.id,
        recommendationId: recId,
        decision: "REJECT",
        reviewerId: adminId,
        reviewerRole: "ADMIN",
      })
    ).rejects.toBeInstanceOf(ValidationError);

    const updatedComplaint = await complaintService.getById(created.id);
    expect(updatedComplaint.statusHistory).toHaveLength(2);
    expect(updatedComplaint.statusHistory[1]).toMatchObject({
      previousStatus: "SUBMITTED",
      newStatus: "UNDER_REVIEW",
      reason: "Verified water contamination urgency.",
    });

    const auditLogs = await prisma.auditLog.findMany({
      where: {
        OR: [{ entityId: created.id }, { entityId: recId }],
      },
      orderBy: { createdAt: "asc" },
    });
    const actions = auditLogs.map((log) => log.action);
    expect(actions).toContain("COMPLAINT_AI_ANALYZED");
    expect(actions).toContain("AI_RECOMMENDATION_ACCEPTED");

    // Verify REJECT leaves complaint fields untouched
    const secondComplaint = await complaintService.createComplaint({
      title: "Road curb damaged near park",
      description: "Concrete curb stones dislodged alongside pedestrian path.",
      categoryId: roadCategoryId,
      citizenId,
      priority: "LOW",
      stateId,
      districtId,
    });

    const rejectMockFetch = makeMockGeminiFetch({
      suggestedCategoryCode: "WATER_SUPPLY",
      suggestedDepartmentCode: "WATER_SANITATION",
      suggestedPriority: "HIGH",
      confidenceScore: 0.55,
      sentimentScore: -0.1,
      summary: "Low confidence mismatch test.",
      keywords: ["curb"],
      suggestedAction: "Inspect roadside curb.",
    });

    const analyzedSecond = await aiAnalysisService.analyzeComplaint(secondComplaint.id, {
      viewer: { id: adminId, role: "ADMIN" },
      providerOptions: {
        fetchImpl: rejectMockFetch,
        apiKey: "test-only-placeholder-value",
      },
    });
    expect(analyzedSecond.analyzed).toBe(true);
    if (!analyzedSecond.analyzed) throw new Error("Expected analyzedSecond");

    const rejected = await aiAnalysisService.reviewRecommendation({
      complaintId: secondComplaint.id,
      recommendationId: analyzedSecond.recommendation.id,
      decision: "REJECT",
      reviewerId: adminId,
      reviewerRole: "ADMIN",
      notes: "False positive; keep with Roads department.",
    });

    expect(rejected.recommendation.isAccepted).toBe(false);
    expect(rejected.appliedChanges).toEqual({
      departmentChanged: false,
      priorityChanged: false,
      statusChanged: false,
    });
    expect(rejected.complaint.departmentId).toBe(roadDeptId);
    expect(rejected.complaint.priority).toBe("LOW");
    expect(rejected.complaint.status).toBe("SUBMITTED");
  });
});
