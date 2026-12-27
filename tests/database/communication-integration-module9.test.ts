import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { registerPrismaClient, resetServerEnvCache } from "@/lib";
import {
  generateOpaqueToken,
  hashPassword,
  SESSION_COOKIE_NAME,
  signSessionCookie,
} from "@/lib/auth";
import { ComplaintService, NotificationService } from "@/services";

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

import { POST as postComment } from "@/app/api/complaints/[id]/comments/route";
import { POST as postFeedback } from "@/app/api/complaints/[id]/feedback/route";
import { PATCH as patchStatus } from "@/app/api/complaints/[id]/status/route";

function makeRequest(
  url: string,
  method: "POST" | "PATCH",
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  return new Request(url, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "x-forwarded-for": "127.0.0.40",
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("Module 9: End-to-End Feature Integration & Cross-Role Communication", () => {
  let pglite: PGlite;
  let socketServer: PGLiteSocketServer;
  let pool: Pool;
  let prisma: PrismaClient;
  let complaintService: ComplaintService;
  let notificationService: NotificationService;

  let stateId: string;
  let districtId: string;
  let deptId: string;
  let categoryId: string;

  let citizenId: string;
  let otherCitizenId: string;
  let officerOneId: string;
  let officerTwoId: string;
  let adminId: string;

  let citizenCookie: string;
  let otherCitizenCookie: string;
  let officerTwoCookie: string;
  let adminCookie: string;

  const originalEnv = { ...process.env };

  async function createSessionCookie(userId: string): Promise<string> {
    const pair = generateOpaqueToken(32);
    await prisma.userSession.create({
      data: {
        userId,
        tokenHash: pair.tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    return signSessionCookie(pair.rawToken);
  }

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
    process.env.AUTH_SECRET = "civicpulse-module9-integration-test-secret-32";
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    pool = new Pool({ connectionString, max: 1 });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    registerPrismaClient(prisma);

    complaintService = new ComplaintService(prisma, {
      enableAutoAiAnalysis: false,
    });
    notificationService = new NotificationService(prisma);

    const state = await prisma.state.create({
      data: { code: "MH", name: "Maharashtra", divisionType: "STATE" },
    });
    const district = await prisma.district.create({
      data: { code: "MH-PUNE", name: "Pune", stateId: state.id },
    });
    const dept = await prisma.department.create({
      data: { code: "WATER_M9", name: "Water Supply & Pipelines" },
    });
    const cat = await prisma.complaintCategory.create({
      data: {
        code: "WATER_LEAK_M9",
        name: "Water Supply Leak",
        departmentId: dept.id,
        defaultPriority: "HIGH",
        defaultSlaHours: 24,
      },
    });

    stateId = state.id;
    districtId = district.id;
    deptId = dept.id;
    categoryId = cat.id;
  }, 30_000);

  beforeEach(async () => {
    activeCookieValue = undefined;
    await prisma.auditLog.deleteMany({});
    await prisma.authRateLimit.deleteMany({});
    await prisma.notification.deleteMany({});
    await prisma.notificationPreference.deleteMany({});
    await prisma.complaintFeedback.deleteMany({});
    await prisma.complaintComment.deleteMany({});
    await prisma.complaintStatusHistory.deleteMany({});
    await prisma.complaintAssignment.deleteMany({});
    await prisma.complaint.deleteMany({});
    await prisma.departmentOfficer.deleteMany({});
    await prisma.officerProfile.deleteMany({});
    await prisma.userSession.deleteMany({});
    await prisma.user.deleteMany({});

    const passwordHash = await hashPassword("Module9#Test!2026");

    const [citizen, otherCitizen, officerOne, officerTwo, admin] = await Promise.all([
      prisma.user.create({
        data: {
          email: "citizen.m9@civicpulse.in",
          fullName: "Asha Kulkarni",
          passwordHash,
          role: "CITIZEN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "other.m9@civicpulse.in",
          fullName: "Other Citizen",
          passwordHash,
          role: "CITIZEN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "officer1.m9@civicpulse.in",
          fullName: "Officer One",
          passwordHash,
          role: "OFFICER",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "officer2.m9@civicpulse.in",
          fullName: "Officer Two",
          passwordHash,
          role: "OFFICER",
          isActive: true,
          isEmailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: "admin.m9@civicpulse.in",
          fullName: "Civic Admin",
          passwordHash,
          role: "ADMIN",
          isActive: true,
          isEmailVerified: true,
        },
      }),
    ]);

    citizenId = citizen.id;
    otherCitizenId = otherCitizen.id;
    officerOneId = officerOne.id;
    officerTwoId = officerTwo.id;
    adminId = admin.id;

    [citizenCookie, otherCitizenCookie, officerTwoCookie, adminCookie] =
      await Promise.all([
        createSessionCookie(citizenId),
        createSessionCookie(otherCitizenId),
        createSessionCookie(officerTwoId),
        createSessionCookie(adminId),
      ]);
  });

  afterEach(() => {
    activeCookieValue = undefined;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    await prisma?.$disconnect();
    await pool?.end();
    await socketServer?.stop();
    await pglite?.close();
  });

  it("completes cross-role notifications, comment visibility/RBAC, reopen alerts, and resolution feedback end-to-end", async () => {
    // 1. Create complaint -> citizen & active ADMIN receive notifications
    const created = await complaintService.createComplaint({
      title: "Major drinking water main burst near Shivaji Nagar",
      description:
        "Clean drinking water is flooding the junction near bus depot since early morning.",
      categoryId,
      citizenId,
      priority: "HIGH",
      stateId,
      districtId,
    });

    const adminInboxAfterCreate = await notificationService.listForUser(adminId, {
      channel: "IN_APP",
    });
    expect(
      adminInboxAfterCreate.items.some(
        (n) =>
          n.complaintId === created.id &&
          n.title.includes(created.complaintNumber) &&
          n.status === "SENT"
      )
    ).toBe(true);

    // 2. Assign to Officer One, then reassign to Officer Two -> Officer One gets reassignment alert too
    await complaintService.assignOfficer({
      complaintId: created.id,
      officerId: officerOneId,
      departmentId: deptId,
      assignedById: adminId,
    });
    await complaintService.assignOfficer({
      complaintId: created.id,
      officerId: officerTwoId,
      departmentId: deptId,
      assignedById: adminId,
    });

    const officerOneInbox = await notificationService.listForUser(officerOneId, {
      channel: "IN_APP",
    });
    expect(
      officerOneInbox.items.some((n) => n.title.includes("Reassigned"))
    ).toBe(true);

    // 3. Comment RBAC & CSRF & Bidirectional notifications
    activeCookieValue = undefined;
    const unauthComment = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Unauthenticated attempt",
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(unauthComment.status).toBe(401);

    activeCookieValue = citizenCookie;
    const csrfBlocked = await postComment(
      makeRequest(
        `http://localhost:3000/api/complaints/${created.id}/comments`,
        "POST",
        { body: "Cross origin comment" },
        { origin: "https://evil.example" }
      ),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(csrfBlocked.status).toBe(403);

    // Citizen cannot post internal staff notes
    const internalBlocked = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Attempt internal note",
        isInternal: true,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(internalBlocked.status).toBe(403);

    // Other citizen cannot comment
    activeCookieValue = otherCitizenCookie;
    const otherCitizenBlocked = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Not my complaint",
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(otherCitizenBlocked.status).toBe(403);

    // Owner citizen posts public comment -> alerts Officer Two & Admin
    activeCookieValue = citizenCookie;
    const citizenCommentRes = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Water pressure dropped completely on Lane 4.",
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(citizenCommentRes.status).toBe(201);
    expect(citizenCommentRes.headers.get("cache-control")).toBe("no-store");

    const officerTwoInboxAfterCitizenComment = await notificationService.listForUser(
      officerTwoId,
      { channel: "IN_APP" }
    );
    expect(
      officerTwoInboxAfterCitizenComment.items.some((n) =>
        n.message.includes("Lane 4")
      )
    ).toBe(true);

    // Admin posts internal note -> visible to Officer Two, hidden from Citizen!
    activeCookieValue = adminCookie;
    const internalAdminRes = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Coordinate valve isolation with night shift engineer.",
        isInternal: true,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(internalAdminRes.status).toBe(201);

    // Officer posts public update -> notifies Citizen
    activeCookieValue = officerTwoCookie;
    const officerCommentRes = await postComment(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/comments`, "POST", {
        body: "Pipeline clamp installed, testing supply now.",
        isInternal: false,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(officerCommentRes.status).toBe(201);

    const citizenVisible = await complaintService.getForViewer(created.id, {
      id: citizenId,
      role: "CITIZEN",
    });
    expect(citizenVisible.comments.map((c) => c.body)).toEqual([
      "Water pressure dropped completely on Lane 4.",
      "Pipeline clamp installed, testing supply now.",
    ]);

    const officerVisible = await complaintService.getForViewer(created.id, {
      id: officerTwoId,
      role: "OFFICER",
    });
    expect(officerVisible.comments).toHaveLength(3);

    // 4. Move ASSIGNED -> IN_PROGRESS -> RESOLVED -> Citizen submits feedback -> notifies Officer Two & Admin
    await complaintService.transitionStatus({
      complaintId: created.id,
      newStatus: "IN_PROGRESS",
      changedById: officerTwoId,
      reason: "Field crew dispatched to site",
    });
    await complaintService.transitionStatus({
      complaintId: created.id,
      newStatus: "RESOLVED",
      changedById: officerTwoId,
      reason: "Main pipe repaired and supply restored",
    });

    // Reject non-owner citizen feedback
    activeCookieValue = otherCitizenCookie;
    const badOwnerFeedback = await postFeedback(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/feedback`, "POST", {
        rating: 1,
        isSatisfied: false,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(badOwnerFeedback.status).toBe(403);

    // Owner submits valid feedback
    activeCookieValue = citizenCookie;
    const feedbackRes = await postFeedback(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/feedback`, "POST", {
        rating: 5,
        isSatisfied: true,
        comment: "Restored quickly after escalation.",
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(feedbackRes.status).toBe(201);

    // Duplicate feedback -> 409
    const dupFeedbackRes = await postFeedback(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/feedback`, "POST", {
        rating: 4,
        isSatisfied: true,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(dupFeedbackRes.status).toBe(409);

    const officerAfterFeedback = await notificationService.listForUser(officerTwoId, {
      channel: "IN_APP",
    });
    expect(
      officerAfterFeedback.items.some((n) => n.title.includes("Feedback Received"))
    ).toBe(true);

    // 5. Citizen reopens complaint -> alerts Officer Two & Admin (without redundant citizen self-alert)
    const citizenBeforeReopen = await notificationService.getUnreadCount(citizenId);
    activeCookieValue = citizenCookie;
    const reopenRes = await patchStatus(
      makeRequest(`http://localhost:3000/api/complaints/${created.id}/status`, "PATCH", {
        newStatus: "REOPENED",
        reason: "Minor seepage resumed overnight",
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(reopenRes.status).toBe(200);

    const citizenAfterReopen = await notificationService.getUnreadCount(citizenId);
    expect(citizenAfterReopen).toBe(citizenBeforeReopen);

    const [officerAfterReopen, adminAfterReopen] = await Promise.all([
      notificationService.listForUser(officerTwoId, { channel: "IN_APP" }),
      notificationService.listForUser(adminId, { channel: "IN_APP" }),
    ]);
    expect(
      officerAfterReopen.items.some((n) => n.title.includes("Reopened"))
    ).toBe(true);
    expect(
      adminAfterReopen.items.some((n) => n.title.includes("Reopened"))
    ).toBe(true);
  });
});
