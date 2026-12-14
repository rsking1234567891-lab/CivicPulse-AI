import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  NotificationDispatcher,
  NotificationService,
} from "@/services";

describe("Module 7: NotificationService, Dispatcher & Transaction Integration", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;

  let notificationService: NotificationService;
  let departmentService: DepartmentService;

  let stateId: string;
  let districtId: string;
  let roadCategoryId: string;
  let roadDeptId: string;
  let waterDeptId: string;

  let verifiedCitizenId: string;
  let unverifiedCitizenId: string;
  let inactiveCitizenId: string;
  let officerOneId: string;
  let officerTwoId: string;
  let adminId: string;

  const originalEnv = { ...process.env };

  beforeAll(async () => {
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
    departmentService = new DepartmentService(prisma);

    const state = await prisma.state.create({
      data: { code: "TN", name: "Tamil Nadu", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "TN-CHN", name: "Chennai", stateId: state.id },
    });
    stateId = state.id;
    districtId = district.id;

    const roadDept = await departmentService.createDepartment({
      code: "PWD-ROADS",
      name: "Roads & Highways",
    });
    const waterDept = await departmentService.createDepartment({
      code: "METRO-WATER",
      name: "Water Supply",
    });
    roadDeptId = roadDept.id;
    waterDeptId = waterDept.id;

    const roadCategory = await departmentService.createCategory({
      code: "ROAD_DAMAGE",
      name: "Road Damage",
      departmentId: roadDept.id,
      defaultPriority: "HIGH",
    });
    roadCategoryId = roadCategory.id;

    const citizenVerified = await prisma.user.create({
      data: {
        email: "verified.citizen@civicpulse.test",
        passwordHash: "hash_verified_1",
        fullName: "Verified Citizen",
        role: "CITIZEN",
        isEmailVerified: true,
      },
    });
    const citizenUnverified = await prisma.user.create({
      data: {
        email: "unverified.citizen@civicpulse.test",
        passwordHash: "hash_unverified_1",
        fullName: "Unverified Citizen",
        role: "CITIZEN",
        isEmailVerified: false,
      },
    });
    const citizenInactive = await prisma.user.create({
      data: {
        email: "inactive.citizen@civicpulse.test",
        passwordHash: "hash_inactive_1",
        fullName: "Inactive Citizen",
        role: "CITIZEN",
        isActive: false,
        isEmailVerified: true,
      },
    });
    const officerOne = await prisma.user.create({
      data: {
        email: "officer.one@civicpulse.test",
        passwordHash: "hash_officer_1",
        fullName: "Officer Kavitha",
        role: "OFFICER",
        isEmailVerified: true,
      },
    });
    const officerTwo = await prisma.user.create({
      data: {
        email: "officer.two@civicpulse.test",
        passwordHash: "hash_officer_2",
        fullName: "Officer Vikram",
        role: "OFFICER",
        isEmailVerified: true,
      },
    });
    const admin = await prisma.user.create({
      data: {
        email: "admin@civicpulse.test",
        passwordHash: "hash_admin_1",
        fullName: "Admin Chief",
        role: "ADMIN",
        isEmailVerified: true,
      },
    });

    verifiedCitizenId = citizenVerified.id;
    unverifiedCitizenId = citizenUnverified.id;
    inactiveCitizenId = citizenInactive.id;
    officerOneId = officerOne.id;
    officerTwoId = officerTwo.id;
    adminId = admin.id;
  }, 30_000);

  beforeEach(async () => {
    await prisma.auditLog.deleteMany({});
    await prisma.notification.deleteMany({});
    await prisma.notificationPreference.deleteMany({});
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  describe("NotificationService CRUD, Unread Count & Preferences", () => {
    it("lists notifications with filters, pagination, descending order, and strict user isolation", async () => {
      await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "IN_APP",
        title: "Unread First",
        message: "First in-app notification",
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "IN_APP",
        title: "Unread Second",
        message: "Second in-app notification",
      });
      await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "EMAIL",
        title: "Pending Email",
        message: "Pending email notification",
      });
      await notificationService.createNotification({
        userId: officerOneId,
        channel: "IN_APP",
        title: "Other User Alert",
        message: "Must not leak to citizen",
      });

      expect(await notificationService.getUnreadCount(verifiedCitizenId)).toBe(2);
      expect(await notificationService.getUnreadCount(officerOneId)).toBe(1);

      const allCitizen = await notificationService.listForUser(verifiedCitizenId, {
        page: 1,
        pageSize: 2,
      });
      expect(allCitizen.totalItems).toBe(3);
      expect(allCitizen.items[0]?.id).toBe(
        allCitizen.items[0]?.channel === "EMAIL"
          ? allCitizen.items[0]?.id
          : second.id
      );

      const unreadOnly = await notificationService.listForUser(verifiedCitizenId, {
        unreadOnly: true,
      });
      expect(unreadOnly.totalItems).toBe(2);
      expect(
        unreadOnly.items.every(
          (item) => item.channel === "IN_APP" && item.status === "SENT"
        )
      ).toBe(true);

      const emailOnly = await notificationService.listForUser(verifiedCitizenId, {
        channel: "EMAIL",
        status: "PENDING",
      });
      expect(emailOnly.totalItems).toBe(1);
    });

    it("enforces ownership on markAsRead, keeps READ idempotent, and scopes markAllAsRead cleanly", async () => {
      const citizenInApp1 = await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "IN_APP",
        title: "Alert 1",
        message: "First alert",
      });
      const citizenInApp2 = await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "IN_APP",
        title: "Alert 2",
        message: "Second alert",
      });
      const citizenEmailPending = await notificationService.createNotification({
        userId: verifiedCitizenId,
        channel: "EMAIL",
        title: "Email Alert",
        message: "Pending email",
      });
      const officerAlert = await notificationService.createNotification({
        userId: officerOneId,
        channel: "IN_APP",
        title: "Officer Alert",
        message: "For officer only",
      });

      // Cross-user markAsRead must fail with NotFoundError without changing state
      await expect(
        notificationService.markAsRead(officerAlert.id, verifiedCitizenId)
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        notificationService.markAsRead("nonexistent_id", verifiedCitizenId)
      ).rejects.toBeInstanceOf(NotFoundError);

      // Mark one as read + verify idempotent retry
      const marked = await notificationService.markAsRead(
        citizenInApp1.id,
        verifiedCitizenId
      );
      expect(marked.status).toBe("READ");
      expect(marked.readAt).toBeTruthy();

      const markedAgain = await notificationService.markAsRead(
        citizenInApp1.id,
        verifiedCitizenId
      );
      expect(markedAgain.status).toBe("READ");
      expect(markedAgain.readAt?.getTime()).toBe(marked.readAt?.getTime());

      expect(await notificationService.getUnreadCount(verifiedCitizenId)).toBe(1);

      // markAllAsRead marks only remaining IN_APP SENT for verifiedCitizenId
      const markAll = await notificationService.markAllAsRead(verifiedCitizenId);
      expect(markAll.updatedCount).toBe(1);
      expect(await notificationService.getUnreadCount(verifiedCitizenId)).toBe(0);

      const untouchedEmail = await prisma.notification.findUniqueOrThrow({
        where: { id: citizenEmailPending.id },
      });
      expect(untouchedEmail.status).toBe("PENDING");

      const untouchedOfficer = await prisma.notification.findUniqueOrThrow({
        where: { id: officerAlert.id },
      });
      expect(untouchedOfficer.status).toBe("SENT");
      expect(citizenInApp2.id).toBeTruthy();
    });

    it("manages preferences safely with audit logging and strict field validation", async () => {
      const created = await notificationService.getOrCreatePreference(
        verifiedCitizenId
      );
      expect(created.inAppEnabled).toBe(true);
      expect(created.emailEnabled).toBe(true);
      expect(created.smsEnabled).toBe(true);
      expect(created.pushEnabled).toBe(false);

      const updated = await notificationService.updatePreference(
        verifiedCitizenId,
        { emailEnabled: false, digestFrequency: "DAILY" },
        verifiedCitizenId
      );
      expect(updated.emailEnabled).toBe(false);
      expect(updated.digestFrequency).toBe("DAILY");

      const audits = await prisma.auditLog.findMany({
        where: { entityType: "NotificationPreference", entityId: updated.id },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]?.action).toBe("NOTIFICATION_PREFERENCE_UPDATED");

      await expect(
        notificationService.updatePreference(
          verifiedCitizenId,
          { adminOverride: true } as never,
          verifiedCitizenId
        )
      ).rejects.toBeInstanceOf(ValidationError);

      await expect(
        notificationService.updatePreference(
          verifiedCitizenId,
          { inAppEnabled: false },
          officerOneId
        )
      ).rejects.toBeInstanceOf(AuthorizationError);
    });
  });

  describe("NotificationDispatcher Channel Rules & Deduplication", () => {
    it("respects preferences, email verification, active status, SMS/PUSH guards, and best-effort eventKey dedup", async () => {
      const transport = vi.fn().mockResolvedValue({
        accepted: ["verified.citizen@civicpulse.test"],
        rejected: [],
        messageId: "msg-123",
      });

      const dispatcher = new NotificationDispatcher(prisma, {
        emailTransport: transport,
        skipSmtpConfigCheck: true,
      });

      // 1. Dispatches IN_APP + EMAIL for verified active user
      const firstOutcomes = await dispatcher.dispatch({
        userId: verifiedCitizenId,
        eventType: "COMPLAINT_SUBMITTED",
        eventKey: "COMPLAINT_SUBMITTED:comp1:citizen",
        title: "Complaint CP-2026-000101 Submitted",
        message: "Your issue was logged.",
        channels: ["IN_APP", "EMAIL", "SMS", "PUSH"],
      });

      expect(firstOutcomes.find((o) => o.channel === "IN_APP")?.status).toBe("SENT");
      expect(firstOutcomes.find((o) => o.channel === "EMAIL")?.status).toBe("SENT");
      expect(firstOutcomes.find((o) => o.channel === "SMS")?.status).toBe("SKIPPED");
      expect(firstOutcomes.find((o) => o.channel === "PUSH")?.status).toBe("SKIPPED");
      expect(transport).toHaveBeenCalledTimes(1);

      // 2. Duplicate eventKey is skipped for both IN_APP and EMAIL
      const duplicateOutcomes = await dispatcher.dispatch({
        userId: verifiedCitizenId,
        eventType: "COMPLAINT_SUBMITTED",
        eventKey: "COMPLAINT_SUBMITTED:comp1:citizen",
        title: "Complaint CP-2026-000101 Submitted",
        message: "Your issue was logged.",
        channels: ["IN_APP", "EMAIL"],
      });
      expect(duplicateOutcomes.every((o) => o.reason === "DUPLICATE_EVENT")).toBe(
        true
      );
      expect(transport).toHaveBeenCalledTimes(1);

      // 3. Respects disabled inAppEnabled / emailEnabled preferences
      await notificationService.updatePreference(verifiedCitizenId, {
        inAppEnabled: false,
        emailEnabled: false,
      });
      const disabledOutcomes = await dispatcher.dispatch({
        userId: verifiedCitizenId,
        eventType: "COMPLAINT_STATUS_CHANGED",
        eventKey: "COMPLAINT_STATUS_CHANGED:h2:citizen",
        title: "Status Updated",
        message: "Moved to review.",
        channels: ["IN_APP", "EMAIL"],
      });
      expect(
        disabledOutcomes.every((o) => o.reason === "PREFERENCE_DISABLED")
      ).toBe(true);

      // 4. Unverified user gets IN_APP but skips EMAIL
      const unverifiedOutcomes = await dispatcher.dispatch({
        userId: unverifiedCitizenId,
        eventType: "COMPLAINT_SUBMITTED",
        eventKey: "COMPLAINT_SUBMITTED:comp2:unverified",
        title: "Complaint Submitted",
        message: "Registered.",
        channels: ["IN_APP", "EMAIL"],
      });
      expect(unverifiedOutcomes.find((o) => o.channel === "IN_APP")?.status).toBe(
        "SENT"
      );
      expect(unverifiedOutcomes.find((o) => o.channel === "EMAIL")).toMatchObject({
        status: "SKIPPED",
        reason: "EMAIL_NOT_VERIFIED",
      });

      // 5. Inactive user gets zero notifications
      const inactiveOutcomes = await dispatcher.dispatch({
        userId: inactiveCitizenId,
        eventType: "COMPLAINT_SUBMITTED",
        eventKey: "COMPLAINT_SUBMITTED:comp3:inactive",
        title: "Complaint Submitted",
        message: "Registered.",
        channels: ["IN_APP", "EMAIL"],
      });
      expect(inactiveOutcomes.every((o) => o.reason === "USER_INACTIVE")).toBe(true);
      expect(
        await prisma.notification.count({ where: { userId: inactiveCitizenId } })
      ).toBe(0);
    });

    it("marks EMAIL as FAILED when SMTP is unconfigured without blocking or claiming SENT", async () => {
      process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
      delete process.env.SMTP_HOST;
      resetServerEnvCache();

      const dispatcher = new NotificationDispatcher(prisma);
      const outcomes = await dispatcher.dispatch({
        userId: verifiedCitizenId,
        eventType: "COMPLAINT_SUBMITTED",
        eventKey: "COMPLAINT_SUBMITTED:unconfigured:u1",
        title: "Complaint Submitted",
        message: "Submitted cleanly.",
        channels: ["IN_APP", "EMAIL"],
      });

      expect(outcomes.find((o) => o.channel === "IN_APP")?.status).toBe("SENT");
      expect(outcomes.find((o) => o.channel === "EMAIL")).toMatchObject({
        status: "FAILED",
        dispatched: false,
        errorCode: "SMTP_UNCONFIGURED",
      });

      const emailRow = await prisma.notification.findFirstOrThrow({
        where: { userId: verifiedCitizenId, channel: "EMAIL" },
      });
      expect(emailRow.status).toBe("FAILED");
      expect(emailRow.sentAt).toBeNull();
    });
  });

  describe("ComplaintService & AIAnalysisService Transaction Boundary Integration", () => {
    it("dispatches notifications across submit, assign, reassign, status change, and AI approval without risking failed transactions or SMTP crashes", async () => {
      const sentMessages: Array<{ to: string; subject: string }> = [];
      let failSmtpNow = false;

      const transport = vi.fn(async (msg: { to: string; subject: string }) => {
        if (failSmtpNow) {
          const err = new Error("Simulated SMTP down") as Error & { code: string };
          err.code = "ECONNREFUSED";
          throw err;
        }
        sentMessages.push({ to: msg.to, subject: msg.subject });
        return { accepted: [msg.to], rejected: [], messageId: "ok-1" };
      });

      const dispatcher = new NotificationDispatcher(prisma, {
        emailTransport: transport,
        skipSmtpConfigCheck: true,
      });

      const complaintService = new ComplaintService(prisma, {
        enableAutoAiAnalysis: false,
        notificationDispatcher: dispatcher,
      });
      const aiAnalysisService = new AIAnalysisService(prisma, {
        notificationDispatcher: dispatcher,
      });

      // 1. Failed createComplaint transaction sends ZERO emails and persists ZERO notifications
      await expect(
        complaintService.createComplaint({
          title: "Broken Street Pipeline",
          description: "Water pipe leaking badly near main junction road.",
          categoryId: "missing_category_id",
          citizenId: verifiedCitizenId,
          stateId,
          districtId,
        })
      ).rejects.toThrow();

      expect(sentMessages).toHaveLength(0);
      expect(await prisma.notification.count()).toBe(0);

      // 2. Successful createComplaint sends citizen IN_APP + EMAIL post-commit
      const created = await complaintService.createComplaint({
        title: "Large pothole near Guindy signal",
        description:
          "Deep pothole causing severe congestion and vehicle damage near Guindy bus stop.",
        categoryId: roadCategoryId,
        citizenId: verifiedCitizenId,
        stateId,
        districtId,
      });

      const submitNotifications = await prisma.notification.findMany({
        where: { complaintId: created.id, userId: verifiedCitizenId },
      });
      expect(submitNotifications.map((n) => `${n.channel}:${n.status}`).sort()).toEqual([
        "EMAIL:SENT",
        "IN_APP:SENT",
      ]);
      expect(sentMessages).toHaveLength(1);
      expect(sentMessages[0]?.to).toBe("verified.citizen@civicpulse.test");

      // 3. Assign officer -> notifies citizen AND officerOne
      await complaintService.assignOfficer({
        complaintId: created.id,
        officerId: officerOneId,
        departmentId: roadDeptId,
        assignedById: adminId,
        notes: "Inspect immediately",
      });

      const officerOneAlerts = await notificationService.listForUser(officerOneId);
      expect(officerOneAlerts.totalItems).toBe(2); // IN_APP + EMAIL
      expect(
        officerOneAlerts.items.every(
          (i) => i.status === "SENT" && i.title.includes(created.complaintNumber)
        )
      ).toBe(true);

      // 4. Reassign to officerTwo -> sends reassignment notice to officerTwo
      await complaintService.assignOfficer({
        complaintId: created.id,
        officerId: officerTwoId,
        departmentId: waterDeptId,
        assignedById: adminId,
        notes: "Escalated to Officer Vikram",
      });

      const officerTwoAlerts = await notificationService.listForUser(officerTwoId);
      expect(
        officerTwoAlerts.items.some(
          (i) => i.channel === "IN_APP" && i.title.includes("Reassigned")
        )
      ).toBe(true);

      // 5. Status transitions including RESOLVED work cleanly, even when SMTP throws!
      failSmtpNow = true;
      await complaintService.transitionStatus({
        complaintId: created.id,
        newStatus: "IN_PROGRESS",
        changedById: officerTwoId,
        reason: "Repair crew dispatched",
      });

      const resolved = await complaintService.transitionStatus({
        complaintId: created.id,
        newStatus: "RESOLVED",
        changedById: officerTwoId,
        reason: "Road resurfaced and cleared",
      });
      expect(resolved.status).toBe("RESOLVED");

      const resolvedInApp = await prisma.notification.findFirst({
        where: {
          complaintId: created.id,
          userId: verifiedCitizenId,
          channel: "IN_APP",
          title: { contains: "Resolved" },
        },
      });
      expect(resolvedInApp?.status).toBe("SENT");

      const failedResolutionEmail = await prisma.notification.findFirst({
        where: {
          complaintId: created.id,
          userId: verifiedCitizenId,
          channel: "EMAIL",
          title: { contains: "Resolved" },
        },
      });
      expect(failedResolutionEmail?.status).toBe("FAILED");
      expect(failedResolutionEmail?.metadata).toMatchObject({
        errorCode: "SMTP_CONNECTION_ERROR",
      });

      // 6. AI recommendation approval with priority change notifies citizen & assigned officer
      failSmtpNow = false;
      await aiAnalysisService.recordAnalysis({
        complaintId: created.id,
        provider: "gemini",
        modelName: "gemini-2.5-flash",
        predictedPriority: "CRITICAL",
        confidenceScore: 0.91,
        summary: "High severity pothole",
        keywords: ["pothole"],
      });
      const rec = await aiAnalysisService.createRecommendation({
        complaintId: created.id,
        recommendedDepartmentId: waterDeptId,
        recommendedPriority: "CRITICAL",
        suggestedAction: "Escalate pothole repair immediately to priority crew.",
        confidenceScore: 0.91,
      });

      const countBeforeAi = await prisma.notification.count({
        where: { complaintId: created.id },
      });
      await aiAnalysisService.reviewRecommendation({
        recommendationId: rec.id,
        complaintId: created.id,
        reviewerId: adminId,
        reviewerRole: "ADMIN",
        decision: "ACCEPT",
        applyDepartment: false,
        applyPriority: true,
      });
      const countAfterAi = await prisma.notification.count({
        where: { complaintId: created.id },
      });
      // Both citizen and assigned officer (officerTwo) received IN_APP + EMAIL alerts
      expect(countAfterAi - countBeforeAi).toBe(4);
    });
  });
});
