import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { dashboardQuerySchema } from "../src/modules/dashboard/dashboard.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000099";

type OrgRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";

async function createUser(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const suffix = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${suffix}@example.com`,
      passwordHash: "not-used-in-tests",
      role,
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function setupOrg(prefix: string) {
  const admin = await createUser(`${prefix}-admin`, "ORGANIZATION_ADMIN");
  const org = await prisma.organization.create({
    data: {
      name: `${prefix} Org`,
      slug: `${prefix}-org-${randomUUID().slice(0, 8)}`,
      createdById: admin.user.id
    }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: admin.user.id, role: "ORGANIZATION_ADMIN" }
  });
  return { admin, org };
}

async function addMember(organizationId: string, prefix: string, role: OrgRole) {
  const member = await createUser(prefix, role);
  await prisma.organizationMember.create({
    data: { organizationId, userId: member.user.id, role }
  });
  return member;
}

async function seedCandidate(organizationId: string, label = "candidate") {
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: `${label} Person`,
      email: `${label}-${randomUUID().slice(0, 8)}@example.com`
    }
  });
  const link = await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id, status: "ACTIVE" }
  });
  return { ...candidate, linkId: link.id };
}

async function seedJob(
  organizationId: string,
  createdById: string,
  overrides: {
    title?: string;
    status?: "DRAFT" | "PUBLISHED" | "PAUSED" | "EXPIRED" | "CLOSED" | "ARCHIVED";
    vacancies?: number;
    expiresAt?: Date | null;
  } = {}
) {
  const suffix = randomUUID().slice(0, 12);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: overrides.title ?? `Job ${suffix}`,
      slug: `job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status: overrides.status ?? "DRAFT",
      vacancies: overrides.vacancies ?? 1,
      publishedAt: overrides.status && overrides.status !== "DRAFT" ? new Date() : null,
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {})
    }
  });
}

interface HistorySeed {
  fromStatus:
    | "APPLIED"
    | "SCREENING"
    | "SHORTLISTED"
    | "INTERVIEW"
    | "OFFER"
    | "HIRED"
    | "REJECTED"
    | "WITHDRAWN"
    | "DELETED"
    | null;
  toStatus:
    | "APPLIED"
    | "SCREENING"
    | "SHORTLISTED"
    | "INTERVIEW"
    | "OFFER"
    | "HIRED"
    | "REJECTED"
    | "WITHDRAWN"
    | "DELETED";
  at: Date;
}

async function seedApplication(
  organizationId: string,
  jobId: string,
  createdById: string,
  options: {
    status?: HistorySeed["toStatus"];
    deletedAt?: Date | null;
    history?: HistorySeed[];
    label?: string;
  } = {}
) {
  const candidate = await seedCandidate(organizationId, options.label ?? "app");
  const application = await prisma.application.create({
    data: {
      organizationId,
      jobId,
      candidateId: candidate.id,
      createdById,
      status: options.status ?? "APPLIED",
      deletedAt: options.deletedAt ?? null
    }
  });
  if (options.history?.length) {
    await prisma.applicationStatusHistory.createMany({
      data: options.history.map((row) => ({
        organizationId,
        applicationId: application.id,
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        changedById: createdById,
        createdAt: row.at
      }))
    });
  }
  return application;
}

async function seedInterview(
  organizationId: string,
  applicationId: string,
  interviewerId: string,
  createdById: string,
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW",
  offsetHours = 24
) {
  return prisma.interview.create({
    data: {
      organizationId,
      applicationId,
      interviewerId,
      createdById,
      title: `Interview ${status}`,
      mode: "VIDEO",
      scheduledAt: new Date(Date.now() + offsetHours * 60 * 60 * 1000),
      status,
      ...(status === "COMPLETED" ? { completedAt: new Date() } : {}),
      ...(status === "CANCELLED" ? { cancelledAt: new Date() } : {})
    }
  });
}

async function seedForm(organizationId: string, createdById: string, status: "ACTIVE" | "ARCHIVED") {
  return prisma.evaluationForm.create({
    data: {
      organizationId,
      createdById,
      title: `Form ${status} ${randomUUID().slice(0, 6)}`,
      status,
      criteria: {
        create: [{ name: "Coding", maxScore: 5, weight: 1, sortOrder: 0 }]
      }
    }
  });
}

async function seedEvaluation(
  organizationId: string,
  interviewId: string,
  formId: string,
  evaluatorId: string
) {
  return prisma.interviewEvaluation.create({
    data: {
      organizationId,
      interviewId,
      formId,
      evaluatorId,
      recommendation: "HIRE",
      overallRating: 4
    }
  });
}

function authHeaders(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("dashboard validation", () => {
  it("accepts empty or valid job filters and rejects malformed or unknown filters", () => {
    expect(dashboardQuerySchema.safeParse({}).success).toBe(true);
    expect(dashboardQuerySchema.safeParse({ jobId: randomUUID() }).success).toBe(true);
    expect(dashboardQuerySchema.safeParse({ jobId: "not-a-uuid" }).success).toBe(false);
    expect(dashboardQuerySchema.safeParse({ status: "PUBLISHED" }).success).toBe(false);
  });
});

describe("dashboard overview API", () => {
  it("returns org-scoped counts, lazily expires due jobs, and isolates tenants", async () => {
    const tenantA = await setupOrg("dashboard-overview-a");
    const tenantB = await setupOrg("dashboard-overview-b");
    const interviewerA = await addMember(tenantA.org.id, "dashboard-a-interviewer", "INTERVIEWER");
    const interviewerB = await addMember(tenantB.org.id, "dashboard-b-interviewer", "INTERVIEWER");
    const candidateRole = await addMember(tenantA.org.id, "dashboard-a-candidate", "CANDIDATE");

    const draftJob = await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "DRAFT", vacancies: 2 });
    const publishedJob = await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "PUBLISHED", vacancies: 4 });
    const dueJob = await seedJob(tenantA.org.id, tenantA.admin.user.id, {
      status: "PUBLISHED",
      vacancies: 3,
      expiresAt: new Date(Date.now() - 60_000)
    });
    await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "PAUSED", vacancies: 5 });
    await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "EXPIRED", vacancies: 1 });
    await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "CLOSED", vacancies: 1 });
    await seedJob(tenantA.org.id, tenantA.admin.user.id, { status: "ARCHIVED", vacancies: 1 });

    const activeCandidate1 = await seedCandidate(tenantA.org.id, "active-1");
    await seedCandidate(tenantA.org.id, "active-2");
    await seedCandidate(tenantA.org.id, "archived").then((candidate) =>
      prisma.organizationCandidate.update({ where: { id: candidate.linkId }, data: { status: "ARCHIVED" } })
    );
    await seedCandidate(tenantA.org.id, "deleted").then((candidate) =>
      prisma.organizationCandidate.update({
        where: { id: candidate.linkId },
        data: { status: "DELETED", deletedAt: new Date() }
      })
    );

    const appApplied = await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "APPLIED",
      label: "applied"
    });
    await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "SHORTLISTED",
      label: "shortlisted"
    });
    await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "INTERVIEW",
      label: "interview"
    });
    await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "HIRED",
      label: "hired"
    });
    await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "REJECTED",
      label: "rejected"
    });
    await seedApplication(tenantA.org.id, publishedJob.id, tenantA.admin.user.id, {
      status: "DELETED",
      deletedAt: new Date(),
      label: "deleted"
    });

    const scheduledInterview1 = await seedInterview(
      tenantA.org.id,
      appApplied.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "SCHEDULED",
      24
    );
    await seedInterview(
      tenantA.org.id,
      appApplied.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "SCHEDULED",
      48
    );
    const completedInterview = await seedInterview(
      tenantA.org.id,
      appApplied.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "COMPLETED"
    );
    await seedInterview(
      tenantA.org.id,
      appApplied.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "CANCELLED"
    );
    await seedInterview(
      tenantA.org.id,
      appApplied.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "NO_SHOW"
    );
    const activeForm = await seedForm(tenantA.org.id, tenantA.admin.user.id, "ACTIVE");
    await seedForm(tenantA.org.id, tenantA.admin.user.id, "ACTIVE");
    const archivedForm = await seedForm(tenantA.org.id, tenantA.admin.user.id, "ARCHIVED");
    await seedEvaluation(tenantA.org.id, completedInterview.id, activeForm.id, tenantA.admin.user.id);
    await seedEvaluation(tenantA.org.id, completedInterview.id, activeForm.id, interviewerA.user.id);

    const jobB = await seedJob(tenantB.org.id, tenantB.admin.user.id, { status: "PUBLISHED", vacancies: 9 });
    const appB = await seedApplication(tenantB.org.id, jobB.id, tenantB.admin.user.id, {
      status: "APPLIED",
      label: "tenant-b"
    });
    await seedInterview(tenantB.org.id, appB.id, interviewerB.user.id, tenantB.admin.user.id, "SCHEDULED");

    const overview = await request(app)
      .get("/api/v1/dashboard/overview")
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(overview.status).toBe(200);
    expect(overview.body.data).toMatchObject({
      organizationId: tenantA.org.id,
      jobs: {
        total: 7,
        draft: 1,
        published: 1,
        paused: 1,
        expired: 2,
        closed: 1,
        archived: 1,
        activeVacancies: 4
      },
      candidates: { total: 9, active: 8, archived: 1 },
      applications: {
        total: 5,
        active: 3,
        byStatus: {
          APPLIED: 1,
          SCREENING: 0,
          SHORTLISTED: 1,
          INTERVIEW: 1,
          OFFER: 0,
          HIRED: 1,
          REJECTED: 1,
          WITHDRAWN: 0
        }
      },
      interviews: { total: 5, scheduled: 2, completed: 1, cancelled: 1, noShow: 1 },
      evaluations: { total: 2 },
      evaluationForms: { total: 3, active: 2, archived: 1 }
    });
    expect(typeof overview.body.data.generatedAt).toBe("string");

    const expiredRow = await prisma.job.findUniqueOrThrow({ where: { id: dueJob.id } });
    expect(expiredRow.status).toBe("EXPIRED");
    const expiredHistory = await prisma.jobStatusHistory.findMany({ where: { jobId: dueJob.id } });
    expect(expiredHistory).toHaveLength(1);
    expect(expiredHistory[0]).toMatchObject({
      previousStatus: "PUBLISHED",
      newStatus: "EXPIRED",
      changedById: tenantA.admin.user.id,
      reason: "Automatic expiry"
    });
    expect(draftJob.id).toBeTruthy();
    expect(scheduledInterview1.id).toBeTruthy();
    expect(archivedForm.id).toBeTruthy();
    expect(activeCandidate1.id).toBeTruthy();

    const overviewB = await request(app)
      .get("/api/v1/dashboard/overview")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(overviewB.status).toBe(200);
    expect(overviewB.body.data).toMatchObject({
      organizationId: tenantB.org.id,
      jobs: { total: 1, published: 1, activeVacancies: 9 },
      applications: { total: 1, active: 1 },
      interviews: { total: 1, scheduled: 1 },
      evaluations: { total: 0 },
      evaluationForms: { total: 0 }
    });

    const mismatchedHeader = await request(app)
      .get("/api/v1/dashboard/overview")
      .set(authHeaders(tenantB.admin.token, tenantA.org.id));
    expect(mismatchedHeader.status).toBe(403);

    const candidateForbidden = await request(app)
      .get("/api/v1/dashboard/overview")
      .set(authHeaders(candidateRole.token, tenantA.org.id));
    expect(candidateForbidden.status).toBe(403);

    const unauthenticated = await request(app)
      .get("/api/v1/dashboard/overview")
      .set("x-organization-id", tenantA.org.id);
    expect(unauthenticated.status).toBe(401);
  });
});

describe("dashboard funnel API", () => {
  it("computes reached-stage funnel counts from append-only history and supports job filtering", async () => {
    const { admin, org } = await setupOrg("dashboard-funnel");
    const foreign = await setupOrg("dashboard-funnel-foreign");
    const candidateMember = await addMember(org.id, "dashboard-funnel-candidate", "CANDIDATE");
    const job1 = await seedJob(org.id, admin.user.id, { title: "Funnel Job 1" });
    const job2 = await seedJob(org.id, admin.user.id, { title: "Funnel Job 2" });
    const foreignJob = await seedJob(foreign.org.id, foreign.admin.user.id, { title: "Foreign Job" });
    const t0 = new Date(Date.now() - 24 * 60 * 60 * 1000);

    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "APPLIED",
      label: "funnel-applied",
      history: [{ fromStatus: null, toStatus: "APPLIED", at: t0 }]
    });
    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "SCREENING",
      label: "funnel-screening",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "SCREENING", at: new Date(t0.getTime() + 1000) }
      ]
    });
    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "INTERVIEW",
      label: "funnel-interview",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "SHORTLISTED", at: new Date(t0.getTime() + 1000) },
        { fromStatus: "SHORTLISTED", toStatus: "INTERVIEW", at: new Date(t0.getTime() + 2000) }
      ]
    });
    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "HIRED",
      label: "funnel-hired",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "SHORTLISTED", at: new Date(t0.getTime() + 1000) },
        { fromStatus: "SHORTLISTED", toStatus: "INTERVIEW", at: new Date(t0.getTime() + 2000) },
        { fromStatus: "INTERVIEW", toStatus: "OFFER", at: new Date(t0.getTime() + 3000) },
        { fromStatus: "OFFER", toStatus: "HIRED", at: new Date(t0.getTime() + 4000) }
      ]
    });
    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "REJECTED",
      label: "funnel-rejected",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "SHORTLISTED", at: new Date(t0.getTime() + 1000) },
        { fromStatus: "SHORTLISTED", toStatus: "REJECTED", at: new Date(t0.getTime() + 2000) }
      ]
    });
    await seedApplication(org.id, job1.id, admin.user.id, {
      status: "DELETED",
      deletedAt: new Date(),
      label: "funnel-deleted",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "DELETED", at: new Date(t0.getTime() + 1000) }
      ]
    });
    await seedApplication(org.id, job2.id, admin.user.id, {
      status: "WITHDRAWN",
      label: "funnel-withdrawn",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: t0 },
        { fromStatus: "APPLIED", toStatus: "WITHDRAWN", at: new Date(t0.getTime() + 1000) }
      ]
    });

    const funnel = await request(app)
      .get("/api/v1/dashboard/funnel")
      .set(authHeaders(admin.token, org.id));
    expect(funnel.status).toBe(200);
    expect(funnel.body.data).toMatchObject({
      filters: { jobId: null },
      totalApplications: 6,
      rejected: 1,
      withdrawn: 1,
      currentByStatus: {
        APPLIED: 1,
        SCREENING: 1,
        SHORTLISTED: 0,
        INTERVIEW: 1,
        OFFER: 0,
        HIRED: 1,
        REJECTED: 1,
        WITHDRAWN: 1
      }
    });
    const stages = funnel.body.data.stages as Array<{ stage: string; count: number; conversionRate: number }>;
    expect(stages.map((stage) => stage.stage)).toEqual([
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER",
      "HIRED"
    ]);
    expect(stages.map((stage) => stage.count)).toEqual([6, 1, 3, 2, 1, 1]);
    expect(stages.map((stage) => stage.conversionRate)).toEqual([
      1,
      0.1667,
      0.5,
      0.3333,
      0.1667,
      0.1667
    ]);

    const job1Funnel = await request(app)
      .get(`/api/v1/dashboard/funnel?jobId=${job1.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(job1Funnel.status).toBe(200);
    expect(job1Funnel.body.data).toMatchObject({
      filters: { jobId: job1.id },
      totalApplications: 5,
      rejected: 1,
      withdrawn: 0
    });
    expect(
      (job1Funnel.body.data.stages as Array<{ count: number }>).map((stage) => stage.count)
    ).toEqual([5, 1, 3, 2, 1, 1]);

    const job2Funnel = await request(app)
      .get(`/api/v1/dashboard/funnel?jobId=${job2.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(job2Funnel.status).toBe(200);
    expect(job2Funnel.body.data).toMatchObject({
      totalApplications: 1,
      rejected: 0,
      withdrawn: 1
    });
    expect(
      (job2Funnel.body.data.stages as Array<{ count: number }>).map((stage) => stage.count)
    ).toEqual([1, 0, 0, 0, 0, 0]);

    const foreignJobResponse = await request(app)
      .get(`/api/v1/dashboard/funnel?jobId=${foreignJob.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(foreignJobResponse.status).toBe(404);

    const invalidQuery = await request(app)
      .get("/api/v1/dashboard/funnel?jobId=not-a-uuid")
      .set(authHeaders(admin.token, org.id));
    expect(invalidQuery.status).toBe(400);

    const candidateForbidden = await request(app)
      .get("/api/v1/dashboard/funnel")
      .set(authHeaders(candidateMember.token, org.id));
    expect(candidateForbidden.status).toBe(403);

    const mismatchedHeader = await request(app)
      .get("/api/v1/dashboard/funnel")
      .set(authHeaders(foreign.admin.token, org.id));
    expect(mismatchedHeader.status).toBe(403);
  });
});

describe("dashboard time-in-stage API", () => {
  it("computes completed durations and current-stage ages from history, with job filtering and tenant isolation", async () => {
    const tenantA = await setupOrg("dashboard-time-a");
    const tenantB = await setupOrg("dashboard-time-b");
    const candidateA = await addMember(tenantA.org.id, "dashboard-time-candidate", "CANDIDATE");
    const job1 = await seedJob(tenantA.org.id, tenantA.admin.user.id, { title: "Time Job 1" });
    const job2 = await seedJob(tenantA.org.id, tenantA.admin.user.id, { title: "Time Job 2" });
    const foreignJob = await seedJob(tenantB.org.id, tenantB.admin.user.id, { title: "Tenant B Job" });
    const now = Date.now();
    const base = now - 10 * 24 * 60 * 60 * 1000;
    const hour = 60 * 60 * 1000;

    await seedApplication(tenantA.org.id, job1.id, tenantA.admin.user.id, {
      status: "REJECTED",
      label: "time-rejected",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: new Date(base) },
        { fromStatus: "APPLIED", toStatus: "SCREENING", at: new Date(base + 24 * hour) },
        { fromStatus: "SCREENING", toStatus: "SHORTLISTED", at: new Date(base + 36 * hour) },
        { fromStatus: "SHORTLISTED", toStatus: "INTERVIEW", at: new Date(base + 42 * hour) },
        { fromStatus: "INTERVIEW", toStatus: "REJECTED", at: new Date(base + 44 * hour) }
      ]
    });
    await seedApplication(tenantA.org.id, job1.id, tenantA.admin.user.id, {
      status: "SCREENING",
      label: "time-screening",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: new Date(now - 48 * hour) },
        { fromStatus: "APPLIED", toStatus: "SCREENING", at: new Date(now - 24 * hour) }
      ]
    });
    await seedApplication(tenantA.org.id, job1.id, tenantA.admin.user.id, {
      status: "APPLIED",
      label: "time-applied",
      history: [{ fromStatus: null, toStatus: "APPLIED", at: new Date(now - 5 * hour) }]
    });
    await seedApplication(tenantA.org.id, job1.id, tenantA.admin.user.id, {
      status: "DELETED",
      deletedAt: new Date(),
      label: "time-deleted",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: new Date(now - 100 * hour) },
        { fromStatus: "APPLIED", toStatus: "DELETED", at: new Date(now - 90 * hour) }
      ]
    });
    await seedApplication(tenantA.org.id, job2.id, tenantA.admin.user.id, {
      status: "REJECTED",
      label: "time-job2",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: new Date(now - 100 * hour) },
        { fromStatus: "APPLIED", toStatus: "REJECTED", at: new Date(now - 99 * hour) }
      ]
    });

    const tenantBJob = await seedJob(tenantB.org.id, tenantB.admin.user.id, { title: "Tenant B Time Job" });
    await seedApplication(tenantB.org.id, tenantBJob.id, tenantB.admin.user.id, {
      status: "REJECTED",
      label: "tenant-b-time",
      history: [
        { fromStatus: null, toStatus: "APPLIED", at: new Date(now - 4 * hour) },
        { fromStatus: "APPLIED", toStatus: "REJECTED", at: new Date(now - 3 * hour) }
      ]
    });

    const timeA = await request(app)
      .get("/api/v1/dashboard/time-in-stage")
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(timeA.status).toBe(200);
    expect(timeA.body.data.filters).toEqual({ jobId: null });
    const stagesA = timeA.body.data.stages as Array<{
      stage: string;
      completedCount: number;
      averageHours: number | null;
      medianHours: number | null;
      currentCount: number;
      oldestCurrentHours: number | null;
    }>;
    expect(stagesA.map((stage) => stage.stage)).toEqual([
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER"
    ]);
    expect(stagesA[0]).toMatchObject({
      stage: "APPLIED",
      completedCount: 3,
      averageHours: 16.33,
      medianHours: 24,
      currentCount: 1
    });
    expect(stagesA[0]!.oldestCurrentHours).toBeGreaterThan(4.5);
    expect(stagesA[0]!.oldestCurrentHours).toBeLessThan(5.5);
    expect(stagesA[1]).toMatchObject({
      stage: "SCREENING",
      completedCount: 1,
      averageHours: 12,
      medianHours: 12,
      currentCount: 1
    });
    expect(stagesA[1]!.oldestCurrentHours).toBeGreaterThan(23.5);
    expect(stagesA[1]!.oldestCurrentHours).toBeLessThan(25.5);
    expect(stagesA[2]).toMatchObject({
      stage: "SHORTLISTED",
      completedCount: 1,
      averageHours: 6,
      medianHours: 6,
      currentCount: 0,
      oldestCurrentHours: null
    });
    expect(stagesA[3]).toMatchObject({
      stage: "INTERVIEW",
      completedCount: 1,
      averageHours: 2,
      medianHours: 2,
      currentCount: 0,
      oldestCurrentHours: null
    });
    expect(stagesA[4]).toMatchObject({
      stage: "OFFER",
      completedCount: 0,
      averageHours: null,
      medianHours: null,
      currentCount: 0,
      oldestCurrentHours: null
    });

    const job1Time = await request(app)
      .get(`/api/v1/dashboard/time-in-stage?jobId=${job1.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(job1Time.status).toBe(200);
    expect(job1Time.body.data.filters).toEqual({ jobId: job1.id });
    const job1Stages = job1Time.body.data.stages as typeof stagesA;
    expect(job1Stages[0]).toMatchObject({
      completedCount: 2,
      averageHours: 24,
      medianHours: 24,
      currentCount: 1
    });
    expect(job1Stages[1]).toMatchObject({
      completedCount: 1,
      averageHours: 12,
      currentCount: 1
    });

    const timeB = await request(app)
      .get("/api/v1/dashboard/time-in-stage")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(timeB.status).toBe(200);
    const stagesB = timeB.body.data.stages as typeof stagesA;
    expect(stagesB[0]).toMatchObject({
      stage: "APPLIED",
      completedCount: 1,
      averageHours: 1,
      medianHours: 1,
      currentCount: 0
    });

    const foreignJobTime = await request(app)
      .get(`/api/v1/dashboard/time-in-stage?jobId=${foreignJob.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(foreignJobTime.status).toBe(404);


    const invalidJobTime = await request(app)
      .get("/api/v1/dashboard/time-in-stage?jobId=not-a-uuid")
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(invalidJobTime.status).toBe(400);

    const candidateForbidden = await request(app)
      .get("/api/v1/dashboard/time-in-stage")
      .set(authHeaders(candidateA.token, tenantA.org.id));
    expect(candidateForbidden.status).toBe(403);

    const mismatchedHeader = await request(app)
      .get("/api/v1/dashboard/time-in-stage")
      .set(authHeaders(tenantB.admin.token, tenantA.org.id));
    expect(mismatchedHeader.status).toBe(403);
  });
});
