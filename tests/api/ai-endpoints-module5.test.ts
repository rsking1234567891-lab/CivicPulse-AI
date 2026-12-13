import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  AI_RATE_LIMITS,
  registerPrismaClient,
  resetServerEnvCache,
} from "@/lib";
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

import { POST as analyzeDraftPost } from "@/app/api/ai/analyze-draft/route";
import { POST as analyzeComplaintPost } from "@/app/api/complaints/[id]/analyze/route";
import { PATCH as reviewRecommendationPatch } from "@/app/api/complaints/[id]/recommendations/[recId]/route";

function makeJsonRequest(
  url: string,
  method: "POST" | "PATCH",
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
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

function stubGeminiSuccessFetch(payload: Record<string, unknown>) {
  const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () => {
    return new Response(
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
    );
  });
  vi.stubGlobal("fetch", mockFetch);
  return mockFetch;
}

describe("Module 5 Step 4: Protected AI API Endpoints & Rate Limiting", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let citizenId: string;
  let roadOfficerId: string;
  let waterOfficerId: string;
  let adminId: string;
  let roadDeptId: string;
  let waterDeptId: string;
  let roadCategoryId: string;
  let stateId: string;
  let districtId: string;

  let citizenCookie: string;
  let roadOfficerCookie: string;
  let waterOfficerCookie: string;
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
    process.env.AUTH_SECRET = "module5-step4-integration-test-secret-key";
    process.env.AUTH_URL = "http://localhost:3000";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    const departmentService = new DepartmentService(prisma);
    const userService = new UserService(prisma);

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
    await departmentService.createCategory({
      code: "WATER_SUPPLY",
      name: "Water Supply",
      departmentId: waterDept.id,
      defaultPriority: "HIGH",
      defaultSlaHours: 24,
    });
    roadCategoryId = roadCat.id;

    const citizen = await userService.createUser({
      email: "step4-citizen@civicpulse.test",
      fullName: "Step 4 Citizen",
      role: "CITIZEN",
    });
    const roadOfficer = await userService.createUser({
      email: "step4-road@civicpulse.test",
      fullName: "Step 4 Road Officer",
      role: "OFFICER",
    });
    const roadProfile = await userService.upsertOfficerProfile({
      userId: roadOfficer.id,
      employeeCode: "S4-ROAD-1",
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
      email: "step4-water@civicpulse.test",
      fullName: "Step 4 Water Officer",
      role: "OFFICER",
    });
    const waterProfile = await userService.upsertOfficerProfile({
      userId: waterOfficer.id,
      employeeCode: "S4-WATER-1",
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
      email: "step4-admin@civicpulse.test",
      fullName: "Step 4 Admin",
      role: "ADMIN",
    });

    citizenId = citizen.id;
    roadOfficerId = roadOfficer.id;
    waterOfficerId = waterOfficer.id;
    adminId = admin.id;

    citizenCookie = await issueSessionCookieForUser(citizenId);
    roadOfficerCookie = await issueSessionCookieForUser(roadOfficerId);
    waterOfficerCookie = await issueSessionCookieForUser(waterOfficerId);
    adminCookie = await issueSessionCookieForUser(adminId);
  }, 60_000);

  beforeEach(async () => {
    activeCookieValue = undefined;
    await prisma.authRateLimit.deleteMany();
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-secret-api-key-never-expose";
    process.env.AI_MODEL = "gemini-2.5-flash";
    resetServerEnvCache();
  });

  afterEach(() => {
    activeCookieValue = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = {
      ...originalEnv,
      DATABASE_URL: process.env.DATABASE_URL,
      AUTH_SECRET: process.env.AUTH_SECRET,
      AUTH_URL: process.env.AUTH_URL,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    };
    resetServerEnvCache();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
    process.env = { ...originalEnv };
    resetServerEnvCache();
  });

  it("POST /api/ai/analyze-draft handles auth, RBAC, invalid input, success, and sanitized suggestions", async () => {
    const url = "http://localhost:3000/api/ai/analyze-draft";

    // Unauthenticated -> 401
    const unauthRes = await analyzeDraftPost(
      makeJsonRequest(url, "POST", {
        title: "Deep pothole near bus bay",
        description: "Damaged asphalt causing daily vehicle accidents near stop.",
      })
    );
    expect(unauthRes.status).toBe(401);

    // Cross-origin CSRF attempt -> 403
    activeCookieValue = citizenCookie;
    const csrfRes = await analyzeDraftPost(
      makeJsonRequest(
        url,
        "POST",
        {
          title: "Deep pothole near bus bay",
          description: "Damaged asphalt causing daily vehicle accidents near stop.",
        },
        { origin: "https://evil.example.com" }
      )
    );
    expect(csrfRes.status).toBe(403);

    // Officer lacks complaint:create permission -> 403
    activeCookieValue = roadOfficerCookie;
    const officerRes = await analyzeDraftPost(
      makeJsonRequest(url, "POST", {
        title: "Deep pothole near bus bay",
        description: "Damaged asphalt causing daily vehicle accidents near stop.",
      })
    );
    expect(officerRes.status).toBe(403);

    // Citizen with malformed JSON -> 400
    activeCookieValue = citizenCookie;
    const malformedRes = await analyzeDraftPost(
      makeJsonRequest(url, "POST", "{bad-json")
    );
    expect(malformedRes.status).toBe(400);

    // Citizen with invalid short body -> 400
    const invalidRes = await analyzeDraftPost(
      makeJsonRequest(url, "POST", {
        title: "Bad",
        description: "Short",
      })
    );
    expect(invalidRes.status).toBe(400);

    // Citizen success -> 200 with no rawResponse leaked
    stubGeminiSuccessFetch({
      suggestedCategoryCode: "ROAD_DAMAGE",
      suggestedDepartmentCode: "ROAD_INFRA",
      suggestedPriority: "HIGH",
      confidenceScore: 0.92,
      sentimentScore: -0.6,
      summary: "Severe pothole disrupting main bus bay lane.",
      keywords: ["pothole", "bus bay"],
      suggestedAction: "Inspect lane and schedule hot-mix resurfacing.",
    });

    const okRes = await analyzeDraftPost(
      makeJsonRequest(url, "POST", {
        title: "Deep pothole near main bus bay",
        description: "Broken asphalt crater on carriageway causing severe skids.",
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-RateLimit-Remaining")).toBeTruthy();

    const okBody = (await okRes.json()) as {
      success: boolean;
      data: Record<string, unknown>;
    };
    expect(okBody.success).toBe(true);
    expect(okBody.data.suggestedCategoryCode).toBe("ROAD_DAMAGE");
    expect(okBody.data.suggestedDepartmentCode).toBe("ROAD_INFRA");
    expect(okBody.data.rawResponse).toBeUndefined();
  });

  it("enforces server-side rate limiting on AI endpoints", async () => {
    activeCookieValue = citizenCookie;
    stubGeminiSuccessFetch({
      suggestedCategoryCode: "ROAD_DAMAGE",
      suggestedDepartmentCode: "ROAD_INFRA",
      suggestedPriority: "MEDIUM",
      confidenceScore: 0.85,
      sentimentScore: -0.3,
      summary: "Surface crack requiring municipal inspection.",
      keywords: ["road"],
      suggestedAction: "Dispatch road maintenance engineer.",
    });

    const url = "http://localhost:3000/api/ai/analyze-draft";
    const payload = {
      title: "Cracked asphalt near intersection",
      description: "Road surface has developed deep cracks after heavy monsoon rain.",
    };

    for (let i = 0; i < AI_RATE_LIMITS.draft.maxAttempts; i += 1) {
      const res = await analyzeDraftPost(makeJsonRequest(url, "POST", payload));
      expect(res.status).toBe(200);
    }

    const throttled = await analyzeDraftPost(makeJsonRequest(url, "POST", payload));
    expect(throttled.status).toBe(429);
    const throttledJson = (await throttled.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(throttledJson.success).toBe(false);
    expect(throttledJson.error.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("POST /api/complaints/[id]/analyze and PATCH /api/complaints/[id]/recommendations/[recId] enforce RBAC, validation, and safe errors", async () => {
    const complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });
    const created = await complaintService.createComplaint({
      title: "Burst drinking water pipe beside road",
      description: "Clean potable water leaking continuously across traffic lane.",
      categoryId: roadCategoryId,
      citizenId,
      priority: "LOW",
      stateId,
      districtId,
    });

    const analyzeUrl = `http://localhost:3000/api/complaints/${created.id}/analyze`;
    const analyzeContext = { params: Promise.resolve({ id: created.id }) };

    // Unauthenticated -> 401
    const unauthAnalyze = await analyzeComplaintPost(
      makeJsonRequest(analyzeUrl, "POST", {}),
      analyzeContext
    );
    expect(unauthAnalyze.status).toBe(401);

    // Citizen forbidden -> 403
    activeCookieValue = citizenCookie;
    const citizenAnalyze = await analyzeComplaintPost(
      makeJsonRequest(analyzeUrl, "POST", {}),
      analyzeContext
    );
    expect(citizenAnalyze.status).toBe(403);

    // Out-of-department Officer forbidden -> 403
    activeCookieValue = waterOfficerCookie;
    const outDeptAnalyze = await analyzeComplaintPost(
      makeJsonRequest(analyzeUrl, "POST", {}),
      analyzeContext
    );
    expect(outDeptAnalyze.status).toBe(403);

    // Reject arbitrary unknown body keys -> 400
    activeCookieValue = roadOfficerCookie;
    const badAnalyzeBody = await analyzeComplaintPost(
      makeJsonRequest(analyzeUrl, "POST", { forcePriority: "CRITICAL" }),
      analyzeContext
    );
    expect(badAnalyzeBody.status).toBe(400);

    // In-department Officer success -> 200 and omits rawPayload
    stubGeminiSuccessFetch({
      suggestedCategoryCode: "WATER_SUPPLY",
      suggestedDepartmentCode: "WATER_SANITATION",
      suggestedPriority: "CRITICAL",
      confidenceScore: 0.95,
      sentimentScore: -0.8,
      summary: "Potable water main burst causing flooding near road.",
      keywords: ["water burst", "flooding"],
      suggestedAction: "Reassign to Water Supply & Sanitation for emergency isolation.",
    });

    const officerAnalyze = await analyzeComplaintPost(
      makeJsonRequest(analyzeUrl, "POST"),
      analyzeContext
    );
    expect(officerAnalyze.status).toBe(200);
    const analyzeBody = (await officerAnalyze.json()) as {
      success: boolean;
      data: {
        analysis: Record<string, unknown>;
        recommendation: { id: string; isAccepted: boolean | null };
      };
    };
    expect(analyzeBody.success).toBe(true);
    expect(analyzeBody.data.analysis.rawPayload).toBeUndefined();
    expect(analyzeBody.data.recommendation.isAccepted).toBeNull();

    const recId = analyzeBody.data.recommendation.id;
    const reviewUrl = `http://localhost:3000/api/complaints/${created.id}/recommendations/${recId}`;
    const reviewContext = {
      params: Promise.resolve({ id: created.id, recId }),
    };

    // Citizen cannot review -> 403
    activeCookieValue = citizenCookie;
    const citizenReview = await reviewRecommendationPatch(
      makeJsonRequest(reviewUrl, "PATCH", { decision: "ACCEPT" }),
      reviewContext
    );
    expect(citizenReview.status).toBe(403);

    // Officer cannot review -> 403
    activeCookieValue = roadOfficerCookie;
    const officerReview = await reviewRecommendationPatch(
      makeJsonRequest(reviewUrl, "PATCH", { decision: "ACCEPT" }),
      reviewContext
    );
    expect(officerReview.status).toBe(403);

    // Admin tampering with extra fields rejected via strict schema -> 400
    activeCookieValue = adminCookie;
    const tamperedReview = await reviewRecommendationPatch(
      makeJsonRequest(reviewUrl, "PATCH", {
        decision: "ACCEPT",
        reviewerRole: "SUPER_ADMIN",
      }),
      reviewContext
    );
    expect(tamperedReview.status).toBe(400);

    // Admin ACCEPT succeeds -> 200 and updates complaint + AuditLog + StatusHistory
    const adminReview = await reviewRecommendationPatch(
      makeJsonRequest(reviewUrl, "PATCH", {
        decision: "ACCEPT",
        notes: "Confirmed water line burst.",
      }),
      reviewContext
    );
    expect(adminReview.status).toBe(200);
    const reviewJson = (await adminReview.json()) as {
      success: boolean;
      data: {
        recommendation: { isAccepted: boolean | null };
        complaint: { departmentId: string; priority: string; status: string };
        appliedChanges: {
          departmentChanged: boolean;
          priorityChanged: boolean;
          statusChanged: boolean;
        };
      };
    };
    expect(reviewJson.success).toBe(true);
    expect(reviewJson.data.recommendation.isAccepted).toBe(true);
    expect(reviewJson.data.complaint.departmentId).toBe(waterDeptId);
    expect(reviewJson.data.complaint.priority).toBe("CRITICAL");
    expect(reviewJson.data.complaint.status).toBe("UNDER_REVIEW");
  });

  it("returns safe 503 responses without exposing keys or upstream errors when AI provider is unavailable", async () => {
    const complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });
    const created = await complaintService.createComplaint({
      title: "Broken culvert grate near school",
      description: "Stormwater grate collapsed posing pedestrian hazard.",
      categoryId: roadCategoryId,
      citizenId,
      stateId,
      districtId,
    });

    // 1) Upstream failure returning sensitive internal message -> masked as safe 503
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          "Internal Google upstream trace with test-secret-api-key-never-expose",
          { status: 503 }
        )
      )
    );

    activeCookieValue = adminCookie;
    const upstreamFailRes = await analyzeComplaintPost(
      makeJsonRequest(
        `http://localhost:3000/api/complaints/${created.id}/analyze`,
        "POST",
        {}
      ),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(upstreamFailRes.status).toBe(503);
    const upstreamText = await upstreamFailRes.text();
    expect(upstreamText).not.toContain("test-secret-api-key-never-expose");
    expect(upstreamText).not.toContain("Internal Google upstream trace");

    // 2) Missing GEMINI_API_KEY -> safe 503 on analyze-draft
    process.env.GEMINI_API_KEY = "";
    resetServerEnvCache();
    activeCookieValue = citizenCookie;

    const missingKeyRes = await analyzeDraftPost(
      makeJsonRequest("http://localhost:3000/api/ai/analyze-draft", "POST", {
        title: "Open manhole cover on street",
        description: "Missing drain cover creating severe danger to vehicles.",
      })
    );
    expect(missingKeyRes.status).toBe(503);
    const missingKeyText = await missingKeyRes.text();
    expect(missingKeyText).not.toContain("GEMINI_API_KEY");

    // 3) AI_PROVIDER="none" -> safe 503 disabled message
    process.env.AI_PROVIDER = "none";
    resetServerEnvCache();
    const disabledRes = await analyzeDraftPost(
      makeJsonRequest("http://localhost:3000/api/ai/analyze-draft", "POST", {
        title: "Open manhole cover on street",
        description: "Missing drain cover creating severe danger to vehicles.",
      })
    );
    expect(disabledRes.status).toBe(503);
    const disabledBody = (await disabledRes.json()) as {
      success: boolean;
      error: { message: string };
    };
    expect(disabledBody.error.message).toBe("AI complaint analysis is currently disabled.");
  });
});
