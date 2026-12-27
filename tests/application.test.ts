import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import {
  applicationParamsSchema,
  applicationQuerySchema,
  pipelineQuerySchema,
  createApplicationSchema,
  updateApplicationSchema,
  changeStageSchema,
  APPLICATION_PIPELINE_ORDER
} from "../src/modules/application/application.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000097";

type OrgRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";

async function createUser(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}@example.com`,
      passwordHash: "not-used-in-tests",
      role,
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function setupOrg(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const { user, token } = await createUser(prefix, role);
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-org`, createdById: user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role }
  });
  return { user, token, org };
}

async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return prisma.organizationMember.create({ data: { organizationId, userId, role } });
}

async function seedJob(
  organizationId: string,
  createdById: string,
  overrides: {
    status?: "DRAFT" | "PUBLISHED" | "PAUSED" | "CLOSED" | "EXPIRED" | "ARCHIVED";
    title?: string;
    expiresAt?: Date | null;
    applicationDeadline?: Date | null;
  } = {}
) {
  const suffix = randomUUID();
  const status = overrides.status ?? "PUBLISHED";
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: overrides.title ?? "Backend Engineer",
      slug: `job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build and maintain backend services.",
      employmentType: "FULL_TIME",
      workplaceType: "ONSITE",
      experienceLevel: "MID",
      status,
      publishedAt: status === "DRAFT" ? null : new Date(),
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {}),
      ...(overrides.applicationDeadline !== undefined
        ? { applicationDeadline: overrides.applicationDeadline }
        : {})
    }
  });
}

async function seedCandidate(organizationId: string, email = "ada@example.com", status: "ACTIVE" | "ARCHIVED" | "DELETED" = "ACTIVE") {
  const candidate = await prisma.candidateProfile.create({
    data: { fullName: "Ada Candidate", email }
  });
  await prisma.organizationCandidate.create({
    data: {
      organizationId,
      candidateId: candidate.id,
      status,
      ...(status === "DELETED" ? { deletedAt: new Date() } : {})
    }
  });
  return candidate;
}

async function seedApplication(
  organizationId: string,
  jobId: string,
  candidateId: string,
  createdById: string,
  status: "APPLIED" | "SCREENING" | "SHORTLISTED" | "INTERVIEW" | "OFFER" | "HIRED" | "REJECTED" | "WITHDRAWN" | "DELETED" = "APPLIED"
) {
  const application = await prisma.application.create({
    data: { organizationId, jobId, candidateId, createdById, status }
  });
  await prisma.applicationStatusHistory.create({
    data: { organizationId, applicationId: application.id, fromStatus: null, toStatus: status, changedById: createdById }
  });
  return application;
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("application validation schemas", () => {
  it("accepts valid payloads and normalizes optional strings", () => {
    const created = createApplicationSchema.safeParse({
      jobId: "00000000-0000-4000-8000-000000000001",
      candidateId: "00000000-0000-4000-8000-000000000002",
      source: "  Careers Page  ",
      coverLetter: "  Excited to apply.  "
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.data.source).toBe("Careers Page");
      expect(created.data.coverLetter).toBe("Excited to apply.");
    }

    expect(createApplicationSchema.safeParse({ jobId: "not-a-uuid", candidateId: "x" }).success).toBe(false);
    expect(
      updateApplicationSchema.safeParse({ notes: null, source: null, coverLetter: null }).success
    ).toBe(true);
    expect(updateApplicationSchema.safeParse({ status: "HIRED" }).success).toBe(false);

    expect(changeStageSchema.safeParse({ status: "SHORTLISTED" }).success).toBe(true);
    expect(changeStageSchema.safeParse({ status: "SHORTLISTED", note: "  Strong backend  " }).success).toBe(true);
    expect(changeStageSchema.safeParse({ status: "DELETED" }).success).toBe(false);
    expect(changeStageSchema.safeParse({ status: "APPLIED" }).success).toBe(true);

    expect(applicationParamsSchema.safeParse({ id: "00000000-0000-4000-8000-000000000001" }).success).toBe(true);
    expect(pipelineQuerySchema.safeParse({ jobId: "00000000-0000-4000-8000-000000000001" }).success).toBe(true);
    expect(pipelineQuerySchema.safeParse({}).success).toBe(false);

    const query = applicationQuerySchema.safeParse({});
    expect(query.success).toBe(true);
    if (query.success) {
      expect(query.data.page).toBe(1);
      expect(query.data.limit).toBe(20);
    }
    expect(applicationQuerySchema.safeParse({ status: "DELETED" }).success).toBe(false);
    expect(applicationQuerySchema.safeParse({ limit: "101" }).success).toBe(false);

    expect(APPLICATION_PIPELINE_ORDER).toEqual([
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER",
      "HIRED",
      "REJECTED",
      "WITHDRAWN"
    ]);
  });
});

describe("application management API", () => {
  it("creates an application for a published job and records initial APPLIED history", async () => {
    const { user, token, org } = await setupOrg("app-create");
    const job = await seedJob(org.id, user.id);
    const candidate = await seedCandidate(org.id);

    const created = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: job.id, candidateId: candidate.id, source: "Careers Page", coverLetter: "Please consider me." });
    expect(created.status).toBe(201);
    expect(created.body.data.application).toMatchObject({
      organizationId: org.id,
      jobId: job.id,
      candidateId: candidate.id,
      createdById: user.id,
      status: "APPLIED",
      source: "Careers Page",
      coverLetter: "Please consider me."
    });

    const applicationId = created.body.data.application.id as string;
    const history = await prisma.applicationStatusHistory.findMany({
      where: { applicationId },
      orderBy: { createdAt: "asc" }
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      organizationId: org.id,
      applicationId,
      fromStatus: null,
      toStatus: "APPLIED",
      changedById: user.id,
      note: null
    });

    const fetched = await request(app)
      .get(`/api/v1/applications/${applicationId}`)
      .set(authed(token, org.id));
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.application.statusHistory).toHaveLength(1);
    expect(fetched.body.data.application.statusHistory[0].toStatus).toBe("APPLIED");
  });

  it("rejects applications for unpublished, deleted, or foreign jobs/candidates and duplicates", async () => {
    const { user, token, org } = await setupOrg("app-invalid");
    const foreign = await setupOrg("app-invalid-foreign");

    const published = await seedJob(org.id, user.id, { status: "PUBLISHED" });
    const draft = await seedJob(org.id, user.id, { status: "DRAFT" });
    const paused = await seedJob(org.id, user.id, { status: "PAUSED" });
    const closed = await seedJob(org.id, user.id, { status: "CLOSED" });
    const expired = await seedJob(org.id, user.id, { status: "EXPIRED" });
    const archived = await seedJob(org.id, user.id, { status: "ARCHIVED" });
    const missedDeadline = await seedJob(org.id, user.id, {
      status: "PUBLISHED",
      applicationDeadline: new Date(Date.now() - 60_000)
    });
    const expiredByDate = await seedJob(org.id, user.id, {
      status: "PUBLISHED",
      expiresAt: new Date(Date.now() - 60_000)
    });
    const candidate = await seedCandidate(org.id);
    const deletedCandidate = await seedCandidate(org.id, "deleted@example.com", "DELETED");
    const foreignJob = await seedJob(foreign.org.id, foreign.user.id);
    const foreignCandidate = await seedCandidate(foreign.org.id, "foreign@example.com");

    for (const job of [draft, paused, closed, expired, archived, missedDeadline, expiredByDate]) {
      const res = await request(app)
        .post("/api/v1/applications")
        .set(authed(token, org.id))
        .send({ jobId: job.id, candidateId: candidate.id });
      expect(res.status).toBe(409);
    }

    const foreignJobRes = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: foreignJob.id, candidateId: candidate.id });
    expect(foreignJobRes.status).toBe(409);

    const foreignCandidateRes = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: published.id, candidateId: foreignCandidate.id });
    expect(foreignCandidateRes.status).toBe(409);

    const deletedCandidateRes = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: published.id, candidateId: deletedCandidate.id });
    expect(deletedCandidateRes.status).toBe(409);

    const valid = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: published.id, candidateId: candidate.id });
    expect(valid.status).toBe(201);

    const duplicate = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: published.id, candidateId: candidate.id });
    expect(duplicate.status).toBe(409);
    expect(await prisma.application.count({ where: { organizationId: org.id } })).toBe(1);
  });

  it("lists, filters, and paginates applications while excluding deleted rows", async () => {
    const { user, token, org } = await setupOrg("app-list");
    const jobOne = await seedJob(org.id, user.id, { title: "Job One" });
    const jobTwo = await seedJob(org.id, user.id, { title: "Job Two" });
    const candidateA = await seedCandidate(org.id, "a@example.com");
    const candidateB = await seedCandidate(org.id, "b@example.com");

    const appOne = await seedApplication(org.id, jobOne.id, candidateA.id, user.id, "APPLIED");
    await seedApplication(org.id, jobOne.id, candidateB.id, user.id, "SHORTLISTED");
    await seedApplication(org.id, jobTwo.id, candidateA.id, user.id, "HIRED");
    await seedApplication(org.id, jobTwo.id, candidateB.id, user.id, "DELETED");

    const all = await request(app).get("/api/v1/applications?page=1&limit=1").set(authed(token, org.id));
    expect(all.status).toBe(200);
    expect(all.body.data.items).toHaveLength(1);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 1, total: 3, totalPages: 3 });

    const byJob = await request(app)
      .get(`/api/v1/applications?jobId=${jobOne.id}`)
      .set(authed(token, org.id));
    expect(byJob.status).toBe(200);
    expect(byJob.body.data.items).toHaveLength(2);
    expect(byJob.body.data.items.every((item: { jobId: string }) => item.jobId === jobOne.id)).toBe(true);

    const byCandidate = await request(app)
      .get(`/api/v1/applications?candidateId=${candidateA.id}`)
      .set(authed(token, org.id));
    expect(byCandidate.status).toBe(200);
    expect(byCandidate.body.data.items).toHaveLength(2);
    expect(byCandidate.body.data.items.every((item: { candidateId: string }) => item.candidateId === candidateA.id)).toBe(true);

    const byStatus = await request(app)
      .get("/api/v1/applications?status=SHORTLISTED")
      .set(authed(token, org.id));
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.data.items).toHaveLength(1);
    expect(byStatus.body.data.items[0].status).toBe("SHORTLISTED");
  });

  it("returns a kanban pipeline grouped by stage for a job", async () => {
    const { user, token, org } = await setupOrg("app-pipeline");
    const foreign = await setupOrg("app-pipeline-foreign");
    const job = await seedJob(org.id, user.id);
    const candidateA = await seedCandidate(org.id, "a@example.com");
    const candidateB = await seedCandidate(org.id, "b@example.com");
    const candidateC = await seedCandidate(org.id, "c@example.com");

    await seedApplication(org.id, job.id, candidateA.id, user.id, "APPLIED");
    await seedApplication(org.id, job.id, candidateB.id, user.id, "SHORTLISTED");
    await seedApplication(org.id, job.id, candidateC.id, user.id, "SHORTLISTED");

    const pipeline = await request(app)
      .get(`/api/v1/applications/pipeline?jobId=${job.id}`)
      .set(authed(token, org.id));
    expect(pipeline.status).toBe(200);
    expect(pipeline.body.data.stages).toHaveLength(8);
    expect(pipeline.body.data.stages.map((s: { status: string }) => s.status)).toEqual([
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER",
      "HIRED",
      "REJECTED",
      "WITHDRAWN"
    ]);
    const byStage = Object.fromEntries(
      pipeline.body.data.stages.map((s: { status: string; count: number; applications: unknown[] }) => [
        s.status,
        { count: s.count, length: s.applications.length }
      ])
    );
    expect(byStage.APPLIED).toEqual({ count: 1, length: 1 });
    expect(byStage.SHORTLISTED).toEqual({ count: 2, length: 2 });
    expect(byStage.HIRED).toEqual({ count: 0, length: 0 });

    const foreignJob = await seedJob(foreign.org.id, foreign.user.id);
    const foreignPipeline = await request(app)
      .get(`/api/v1/applications/pipeline?jobId=${foreignJob.id}`)
      .set(authed(token, org.id));
    expect(foreignPipeline.status).toBe(404);
  });

  it("moves applications through stages, supports shortlist->hired, and appends history without rewriting past rows", async () => {
    const { user, token, org } = await setupOrg("app-stage");
    const job = await seedJob(org.id, user.id);
    const candidateA = await seedCandidate(org.id, "a@example.com");
    const candidateB = await seedCandidate(org.id, "b@example.com");
    const appA = await seedApplication(org.id, job.id, candidateA.id, user.id, "APPLIED");
    const appB = await seedApplication(org.id, job.id, candidateB.id, user.id, "SHORTLISTED");

    const firstHistory = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: appA.id },
      orderBy: { createdAt: "asc" }
    });

    const step = async (status: string, note?: string) => {
      const res = await request(app)
        .post(`/api/v1/applications/${appA.id}/stage`)
        .set(authed(token, org.id))
        .send({ status, ...(note ? { note } : {}) });
      expect(res.status).toBe(200);
      expect(res.body.data.application.status).toBe(status);
      return res;
    };

    await step("SCREENING", "Initial screen");
    await step("SHORTLISTED");
    await step("INTERVIEW");
    await step("OFFER");
    const hired = await step("HIRED", "Offer accepted");
    expect(hired.body.data.application.hiredAt).toBeTruthy();

    const history = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: appA.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history.map((row) => row.toStatus)).toEqual([
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER",
      "HIRED"
    ]);
    expect(history.map((row) => row.fromStatus)).toEqual([
      null,
      "APPLIED",
      "SCREENING",
      "SHORTLISTED",
      "INTERVIEW",
      "OFFER"
    ]);
    expect(history[1]).toMatchObject({ changedById: user.id, note: "Initial screen" });
    expect(history[0]).toMatchObject({
      id: firstHistory[0]?.id,
      fromStatus: null,
      toStatus: "APPLIED",
      note: null
    });

    const directHire = await request(app)
      .post(`/api/v1/applications/${appB.id}/stage`)
      .set(authed(token, org.id))
      .send({ status: "HIRED", note: "Strong profile" });
    expect(directHire.status).toBe(200);
    expect(directHire.body.data.application.status).toBe("HIRED");
    expect(directHire.body.data.application.hiredAt).toBeTruthy();
  });

  it("rejects invalid transitions and terminal-stage moves", async () => {
    const { user, token, org } = await setupOrg("app-transitions");
    const job = await seedJob(org.id, user.id);
    const candidate = await seedCandidate(org.id);
    const applied = await seedApplication(org.id, job.id, candidate.id, user.id, "APPLIED");
    const hired = await seedApplication(
      org.id,
      (await seedJob(org.id, user.id, { title: "Job 2" })).id,
      candidate.id,
      user.id,
      "HIRED"
    );

    const invalidMoves: Array<[string, string]> = [
      [applied.id, "HIRED"],
      [applied.id, "OFFER"],
      [applied.id, "APPLIED"],
      [hired.id, "OFFER"],
      [hired.id, "REJECTED"]
    ];
    for (const [id, status] of invalidMoves) {
      const res = await request(app)
        .post(`/api/v1/applications/${id}/stage`)
        .set(authed(token, org.id))
        .send({ status });
      expect(res.status).toBe(409);
    }

    const unknownStage = await request(app)
      .post(`/api/v1/applications/${applied.id}/stage`)
      .set(authed(token, org.id))
      .send({ status: "DELETED" });
    expect(unknownStage.status).toBe(400);

    const history = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: applied.id }
    });
    expect(history).toHaveLength(1);
  });

  it("updates notes and application fields without adding history rows", async () => {
    const { user, token, org } = await setupOrg("app-update");
    const job = await seedJob(org.id, user.id);
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, user.id, "APPLIED");

    const updated = await request(app)
      .patch(`/api/v1/applications/${application.id}`)
      .set(authed(token, org.id))
      .send({ notes: "  Follow up on Monday  ", source: "Referral", coverLetter: "Updated letter" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.application).toMatchObject({
      notes: "Follow up on Monday",
      source: "Referral",
      coverLetter: "Updated letter",
      status: "APPLIED"
    });
    expect(
      await prisma.applicationStatusHistory.count({ where: { applicationId: application.id } })
    ).toBe(1);

    const cleared = await request(app)
      .patch(`/api/v1/applications/${application.id}`)
      .set(authed(token, org.id))
      .send({ notes: null, source: null, coverLetter: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.application.notes).toBeNull();
    expect(cleared.body.data.application.source).toBeNull();
    expect(cleared.body.data.application.coverLetter).toBeNull();

    const statusIgnored = await request(app)
      .patch(`/api/v1/applications/${application.id}`)
      .set(authed(token, org.id))
      .send({ status: "HIRED" });
    expect(statusIgnored.status).toBe(400);
    const afterRejectedUpdate = await prisma.application.findUnique({ where: { id: application.id } });
    expect(afterRejectedUpdate?.status).toBe("APPLIED");
  });

  it("soft deletes applications for organization admins only and hides them everywhere", async () => {
    const { user, token, org } = await setupOrg("app-delete");
    const recruiter = await createUser("app-delete-recruiter", "RECRUITER");
    await addMember(org.id, recruiter.user.id, "RECRUITER");
    const job = await seedJob(org.id, user.id);
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, user.id, "SHORTLISTED");

    const forbidden = await request(app)
      .delete(`/api/v1/applications/${application.id}`)
      .set(authed(recruiter.token, org.id));
    expect(forbidden.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/applications/${application.id}`)
      .set(authed(token, org.id));
    expect(deleted.status).toBe(200);

    const stored = await prisma.application.findUnique({ where: { id: application.id } });
    expect(stored?.status).toBe("DELETED");
    expect(stored?.deletedAt).toBeTruthy();

    const history = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: application.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history.map((row) => row.toStatus)).toEqual(["SHORTLISTED", "DELETED"]);
    expect(history[1]).toMatchObject({ fromStatus: "SHORTLISTED", changedById: user.id });

    const fetched = await request(app)
      .get(`/api/v1/applications/${application.id}`)
      .set(authed(token, org.id));
    expect(fetched.status).toBe(404);

    const list = await request(app).get("/api/v1/applications").set(authed(token, org.id));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(0);

    const pipeline = await request(app)
      .get(`/api/v1/applications/pipeline?jobId=${job.id}`)
      .set(authed(token, org.id));
    expect(pipeline.status).toBe(200);
    expect(pipeline.body.data.stages.every((s: { count: number }) => s.count === 0)).toBe(true);

    const stage = await request(app)
      .post(`/api/v1/applications/${application.id}/stage`)
      .set(authed(token, org.id))
      .send({ status: "INTERVIEW" });
    expect(stage.status).toBe(404);

    const recreate = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: job.id, candidateId: candidate.id });
    expect(recreate.status).toBe(409);
  });

  it("enforces authentication, organization context, and role permissions", async () => {
    const { user, token, org } = await setupOrg("app-rbac");
    const job = await seedJob(org.id, user.id);
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, user.id, "APPLIED");
    const candidateMember = await createUser("app-rbac-candidate", "CANDIDATE");
    await addMember(org.id, candidateMember.user.id, "CANDIDATE");
    const interviewer = await createUser("app-rbac-interviewer", "INTERVIEWER");
    await addMember(org.id, interviewer.user.id, "INTERVIEWER");

    const unauth = await request(app).get("/api/v1/applications").set("x-organization-id", org.id);
    expect(unauth.status).toBe(401);

    const missingContext = await request(app)
      .get("/api/v1/applications")
      .set("Authorization", `Bearer ${token}`);
    expect(missingContext.status).toBe(403);

    const candidateCreate = await request(app)
      .post("/api/v1/applications")
      .set(authed(candidateMember.token, org.id))
      .send({ jobId: job.id, candidateId: candidate.id });
    expect(candidateCreate.status).toBe(403);

    const candidateList = await request(app)
      .get("/api/v1/applications")
      .set(authed(candidateMember.token, org.id));
    expect(candidateList.status).toBe(403);

    const interviewerList = await request(app)
      .get("/api/v1/applications")
      .set(authed(interviewer.token, org.id));
    expect(interviewerList.status).toBe(200);

    const interviewerStage = await request(app)
      .post(`/api/v1/applications/${application.id}/stage`)
      .set(authed(interviewer.token, org.id))
      .send({ status: "SCREENING" });
    expect(interviewerStage.status).toBe(403);
  });

  it("isolates applications across tenants for reads, writes, pipeline, and references", async () => {
    const tenantA = await setupOrg("app-tenant-a");
    const tenantB = await setupOrg("app-tenant-b");
    const jobA = await seedJob(tenantA.org.id, tenantA.user.id);
    const candidateA = await seedCandidate(tenantA.org.id, "a@example.com");
    const applicationA = await seedApplication(
      tenantA.org.id,
      jobA.id,
      candidateA.id,
      tenantA.user.id,
      "SHORTLISTED"
    );
    const candidateB = await seedCandidate(tenantB.org.id, "b@example.com");

    const foreignContext = await request(app)
      .get("/api/v1/applications")
      .set(authed(tenantB.token, tenantA.org.id));
    expect(foreignContext.status).toBe(403);

    const foreignGet = await request(app)
      .get(`/api/v1/applications/${applicationA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignGet.status).toBe(404);

    const foreignUpdate = await request(app)
      .patch(`/api/v1/applications/${applicationA.id}`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ notes: "Hijacked" });
    expect(foreignUpdate.status).toBe(404);

    const foreignStage = await request(app)
      .post(`/api/v1/applications/${applicationA.id}/stage`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ status: "INTERVIEW" });
    expect(foreignStage.status).toBe(404);

    const foreignDelete = await request(app)
      .delete(`/api/v1/applications/${applicationA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDelete.status).toBe(404);

    const foreignReference = await request(app)
      .post("/api/v1/applications")
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ jobId: jobA.id, candidateId: candidateB.id });
    expect(foreignReference.status).toBe(409);

    const jobB = await seedJob(tenantB.org.id, tenantB.user.id);
    const ownApplication = await request(app)
      .post("/api/v1/applications")
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ jobId: jobB.id, candidateId: candidateB.id });
    expect(ownApplication.status).toBe(201);

    const listB = await request(app)
      .get("/api/v1/applications")
      .set(authed(tenantB.token, tenantB.org.id));
    expect(listB.status).toBe(200);
    expect(listB.body.data.items).toHaveLength(1);
    expect(listB.body.data.items[0].id).toBe(ownApplication.body.data.application.id);
    expect(listB.body.data.items[0].organizationId).toBe(tenantB.org.id);
  });
});
