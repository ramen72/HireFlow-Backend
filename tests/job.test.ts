import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000099";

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
  await prisma.organizationMember.create({ data: { organizationId: org.id, userId: user.id, role } });
  return { user, token, org };
}

async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return prisma.organizationMember.create({ data: { organizationId, userId, role } });
}

async function seedJob(
  organizationId: string,
  createdById: string,
  overrides: {
    title?: string;
    slug?: string;
    status?: "DRAFT" | "PUBLISHED" | "PAUSED" | "EXPIRED" | "CLOSED" | "ARCHIVED";
    employmentType?: "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERNSHIP" | "TEMPORARY";
    workplaceType?: "ONSITE" | "REMOTE" | "HYBRID";
    experienceLevel?: "ENTRY" | "JUNIOR" | "MID" | "SENIOR" | "LEAD" | "EXECUTIVE";
    expiresAt?: Date | null;
    applicationDeadline?: Date | null;
    requiredSkills?: string[];
    preferredSkills?: string[];
  } = {}
) {
  const suffix = randomUUID();
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: overrides.title ?? "Backend Engineer",
      slug: overrides.slug ?? `job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      employmentType: overrides.employmentType ?? "FULL_TIME",
      workplaceType: overrides.workplaceType ?? "REMOTE",
      experienceLevel: overrides.experienceLevel ?? "MID",
      status: overrides.status ?? "DRAFT",
      requiredSkills: overrides.requiredSkills ?? [],
      preferredSkills: overrides.preferredSkills ?? [],
      publishedAt: overrides.status && overrides.status !== "DRAFT" ? new Date() : null,
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {}),
      ...(overrides.applicationDeadline !== undefined
        ? { applicationDeadline: overrides.applicationDeadline }
        : {})
    }
  });
}

function jobPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: `Senior Backend Engineer ${randomUUID().slice(0, 8)}`,
    description: "Design and build scalable recruitment APIs.",
    employmentType: "FULL_TIME",
    workplaceType: "REMOTE",
    experienceLevel: "SENIOR",
    experienceMin: 3,
    experienceMax: 7,
    vacancies: 2,
    salaryMin: 50000,
    salaryMax: 80000,
    ...overrides
  };
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("job management API", () => {
  it("creates draft jobs, rejects incomplete payloads, and enforces auth/roles", async () => {
    const { user, token, org } = await setupOrg("job-create");
    const candidate = await createUser("job-create-candidate", "CANDIDATE");
    await addMember(org.id, candidate.user.id, "CANDIDATE");

    const created = await request(app)
      .post("/api/v1/jobs")
      .set(authed(token, org.id))
      .send(jobPayload({
        title: "Backend Engineer",
        requiredSkills: [" Node.js ", "node.js", "PostgreSQL"],
        preferredSkills: ["Docker"]
      }));
    expect(created.status).toBe(201);
    expect(created.body.data.job).toMatchObject({
      organizationId: org.id,
      createdById: user.id,
      title: "Backend Engineer",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "SENIOR",
      status: "DRAFT",
      vacancies: 2,
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: ["Docker"]
    });
    expect(created.body.data.job.slug).toBeTruthy();
    expect(created.body.data.job.jobCode).toBeTruthy();

    const missingEnum = await request(app)
      .post("/api/v1/jobs")
      .set(authed(token, org.id))
      .send({ title: "Incomplete Job" });
    expect(missingEnum.status).toBe(400);

    const reversedSalary = await request(app)
      .post("/api/v1/jobs")
      .set(authed(token, org.id))
      .send(jobPayload({ salaryMin: 90000, salaryMax: 60000 }));
    expect(reversedSalary.status).toBe(400);

    const unauth = await request(app)
      .post("/api/v1/jobs")
      .set("x-organization-id", org.id)
      .send(jobPayload());
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post("/api/v1/jobs")
      .set(authed(candidate.token, org.id))
      .send(jobPayload());
    expect(forbidden.status).toBe(403);

    const missingOrg = await request(app)
      .post("/api/v1/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send(jobPayload());
    expect(missingOrg.status).toBe(403);
  });

  it("lists, filters, paginates, updates, and reports job statistics", async () => {
    const { user, token, org } = await setupOrg("job-list");
    await seedJob(org.id, user.id, { title: "Backend Engineer", employmentType: "FULL_TIME" });
    await seedJob(org.id, user.id, {
      title: "Frontend Engineer",
      status: "PUBLISHED",
      employmentType: "CONTRACT",
      workplaceType: "HYBRID"
    });
    const target = await seedJob(org.id, user.id, {
      title: "Data Engineer",
      status: "PUBLISHED",
      employmentType: "FULL_TIME"
    });

    const all = await request(app).get("/api/v1/jobs?page=1&limit=2").set(authed(token, org.id));
    expect(all.status).toBe(200);
    expect(all.body.data.items).toHaveLength(2);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const searched = await request(app)
      .get("/api/v1/jobs?search=Data")
      .set(authed(token, org.id));
    expect(searched.status).toBe(200);
    expect(searched.body.data.items).toHaveLength(1);
    expect(searched.body.data.items[0].id).toBe(target.id);

    const byEmployment = await request(app)
      .get("/api/v1/jobs?employmentType=CONTRACT")
      .set(authed(token, org.id));
    expect(byEmployment.status).toBe(200);
    expect(byEmployment.body.data.items).toHaveLength(1);
    expect(byEmployment.body.data.items[0].title).toBe("Frontend Engineer");

    const stats = await request(app).get("/api/v1/jobs/statistics").set(authed(token, org.id));
    expect(stats.status).toBe(200);
    expect(stats.body.data).toMatchObject({
      totalJobs: 3,
      draftJobs: 1,
      publishedJobs: 2,
      expiredJobs: 0,
      closedJobs: 0,
      activeVacancies: 2
    });

    const updated = await request(app)
      .patch(`/api/v1/jobs/${target.id}`)
      .set(authed(token, org.id))
      .send({ vacancies: 5, salaryMax: 95000, requiredSkills: [" TypeScript ", "typescript"], preferredSkills: [] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.job).toMatchObject({
      vacancies: 5,
      requiredSkills: ["TypeScript"],
      preferredSkills: []
    });

    const reversed = await request(app)
      .patch(`/api/v1/jobs/${target.id}`)
      .set(authed(token, org.id))
      .send({ salaryMin: 120000, salaryMax: 100000 });
    expect(reversed.status).toBe(400);
  });

  it("publishes, pauses, unpublishes, closes, and archives with append-only status history", async () => {
    const { user, token, org } = await setupOrg("job-lifecycle");
    const recruiter = await createUser("job-lifecycle-recruiter", "RECRUITER");
    await addMember(org.id, recruiter.user.id, "RECRUITER");
    const interviewer = await createUser("job-lifecycle-interviewer", "INTERVIEWER");
    await addMember(org.id, interviewer.user.id, "INTERVIEWER");
    const created = await request(app)
      .post("/api/v1/jobs")
      .set(authed(recruiter.token, org.id))
      .send(jobPayload({ title: "Lifecycle Engineer" }));
    expect(created.status).toBe(201);
    const jobId = created.body.data.job.id as string;

    const interviewerPublish = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(interviewer.token, org.id))
      .send({});
    expect(interviewerPublish.status).toBe(403);

    const published = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(recruiter.token, org.id))
      .send({ reason: "Ready for applications" });
    expect(published.status).toBe(200);
    expect(published.body.data.job.status).toBe("PUBLISHED");
    expect(published.body.data.job.publishedAt).toBeTruthy();
    expect(published.body.data.job.expiresAt).toBeTruthy();

    const recruiterClose = await request(app)
      .post(`/api/v1/jobs/${jobId}/close`)
      .set(authed(recruiter.token, org.id))
      .send({});
    expect(recruiterClose.status).toBe(403);

    const paused = await request(app)
      .post(`/api/v1/jobs/${jobId}/pause`)
      .set(authed(recruiter.token, org.id))
      .send({ reason: "Reviewing pipeline" });
    expect(paused.status).toBe(200);
    expect(paused.body.data.job.status).toBe("PAUSED");

    const republished = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(recruiter.token, org.id))
      .send({});
    expect(republished.status).toBe(200);
    expect(republished.body.data.job.status).toBe("PUBLISHED");

    const unpublished = await request(app)
      .post(`/api/v1/jobs/${jobId}/unpublish`)
      .set(authed(recruiter.token, org.id))
      .send({ reason: "Updating requirements" });
    expect(unpublished.status).toBe(200);
    expect(unpublished.body.data.job.status).toBe("DRAFT");

    await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(recruiter.token, org.id))
      .send({});
    const closed = await request(app)
      .post(`/api/v1/jobs/${jobId}/close`)
      .set(authed(token, org.id))
      .send({ reason: "Position filled" });
    expect(closed.status).toBe(200);
    expect(closed.body.data.job.status).toBe("CLOSED");

    const invalidPublish = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(recruiter.token, org.id))
      .send({});
    expect(invalidPublish.status).toBe(409);

    const editClosed = await request(app)
      .patch(`/api/v1/jobs/${jobId}`)
      .set(authed(token, org.id))
      .send({ vacancies: 3 });
    expect(editClosed.status).toBe(409);

    const archived = await request(app)
      .post(`/api/v1/jobs/${jobId}/archive`)
      .set(authed(token, org.id))
      .send({ reason: "No longer needed" });
    expect(archived.status).toBe(200);
    expect(archived.body.data.job.status).toBe("ARCHIVED");

    const history = await request(app)
      .get(`/api/v1/jobs/${jobId}/history`)
      .set(authed(token, org.id));
    expect(history.status).toBe(200);
    const rows = history.body.data.history as Array<{
      organizationId: string;
      previousStatus: string;
      newStatus: string;
      reason: string | null;
      changedById: string;
    }>;
    expect(rows.map((row) => row.newStatus)).toEqual([
      "ARCHIVED",
      "CLOSED",
      "PUBLISHED",
      "DRAFT",
      "PUBLISHED",
      "PAUSED",
      "PUBLISHED"
    ]);
    expect(rows[0]).toMatchObject({ previousStatus: "CLOSED", reason: "No longer needed", changedById: user.id });
    expect(rows.every((row) => row.changedById)).toBe(true);
    expect(rows.every((row) => row.organizationId === org.id)).toBe(true);

    const storedHistory = await prisma.jobStatusHistory.findMany({ where: { jobId } });
    expect(storedHistory).toHaveLength(rows.length);
    expect(storedHistory.every((row) => row.organizationId === org.id)).toBe(true);
  });

  it("lazily expires due published jobs exactly once and records automatic history", async () => {
    const { user, token, org } = await setupOrg("job-expiry");
    const due = await seedJob(org.id, user.id, {
      title: "Expiring Engineer",
      status: "PUBLISHED",
      expiresAt: new Date(Date.now() - 60_000)
    });

    const listed = await request(app)
      .get("/api/v1/jobs?search=Expiring")
      .set(authed(token, org.id));
    expect(listed.status).toBe(200);
    expect(listed.body.data.items[0].status).toBe("EXPIRED");

    const stored = await prisma.job.findUnique({ where: { id: due.id } });
    expect(stored?.status).toBe("EXPIRED");

    await request(app).get("/api/v1/jobs?search=Expiring").set(authed(token, org.id));
    const history = await prisma.jobStatusHistory.findMany({ where: { jobId: due.id } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      organizationId: org.id,
      previousStatus: "PUBLISHED",
      newStatus: "EXPIRED",
      changedById: user.id,
      reason: "Automatic expiry"
    });
  });

  it("serves only published jobs on public endpoints and hides them when paused or archived", async () => {
    const { user, token, org } = await setupOrg("job-public");
    const published = await seedJob(org.id, user.id, {
      title: "Public Backend Engineer",
      slug: "public-backend-engineer",
      status: "PUBLISHED",
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: ["Docker"]
    });
    const draft = await seedJob(org.id, user.id, {
      title: "Secret Draft",
      slug: "secret-draft",
      status: "DRAFT"
    });

    const list = await request(app).get("/api/v1/public/jobs?search=Public");
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0]).toMatchObject({
      id: published.id,
      title: "Public Backend Engineer",
      slug: "public-backend-engineer",
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: ["Docker"]
    });
    expect(list.body.data.items[0].organization).toMatchObject({ id: org.id });

    const detail = await request(app).get("/api/v1/public/jobs/public-backend-engineer");
    expect(detail.status).toBe(200);
    expect(detail.body.data.job.id).toBe(published.id);
    expect(detail.body.data.job).toMatchObject({
      requiredSkills: ["Node.js", "PostgreSQL"],
      preferredSkills: ["Docker"]
    });

    const draftDetail = await request(app).get("/api/v1/public/jobs/secret-draft");
    expect(draftDetail.status).toBe(404);
    expect(draft.id).toBeTruthy();

    await request(app).post(`/api/v1/jobs/${published.id}/pause`).set(authed(token, org.id)).send({});
    const hidden = await request(app).get("/api/v1/public/jobs/public-backend-engineer");
    expect(hidden.status).toBe(404);
  });

  it("hides public jobs when their organization is not ACTIVE", async () => {
    const { user, org } = await setupOrg("job-public-org-status");
    const published = await seedJob(org.id, user.id, {
      title: "Hidden Org Status Role",
      slug: "hidden-org-status-role",
      status: "PUBLISHED"
    });

    for (const status of ["SUSPENDED", "INACTIVE", "DELETED"] as const) {
      await prisma.organization.update({ where: { id: org.id }, data: { status } });
      const list = await request(app).get("/api/v1/public/jobs?search=Hidden%20Org%20Status");
      expect(list.status).toBe(200);
      expect(list.body.data.items).toHaveLength(0);

      const detail = await request(app).get("/api/v1/public/jobs/hidden-org-status-role");
      expect(detail.status).toBe(404);
    }

    await prisma.organization.update({ where: { id: org.id }, data: { status: "ACTIVE" } });
    const visible = await request(app).get("/api/v1/public/jobs/hidden-org-status-role");
    expect(visible.status).toBe(200);
    expect(visible.body.data.job.id).toBe(published.id);
  });

  it("soft deletes jobs for organization admins only with tenant-scoped history", async () => {
    const { user, token, org } = await setupOrg("job-delete");
    const recruiter = await createUser("job-delete-recruiter", "RECRUITER");
    await addMember(org.id, recruiter.user.id, "RECRUITER");
    const job = await seedJob(org.id, user.id, { status: "PUBLISHED" });

    const forbidden = await request(app)
      .delete(`/api/v1/jobs/${job.id}`)
      .set(authed(recruiter.token, org.id));
    expect(forbidden.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id));
    expect(deleted.status).toBe(200);

    const stored = await prisma.job.findUniqueOrThrow({
      where: { id: job.id },
      include: { statusHistory: true }
    });
    expect(stored.status).toBe("DELETED");
    expect(stored.deletedAt).toBeInstanceOf(Date);
    expect(stored.statusHistory).toHaveLength(1);
    expect(stored.statusHistory[0]).toMatchObject({
      organizationId: org.id,
      jobId: job.id,
      previousStatus: "PUBLISHED",
      newStatus: "DELETED",
      changedById: user.id,
      reason: "Job deleted"
    });

    const fetched = await request(app)
      .get(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id));
    expect(fetched.status).toBe(404);

    const history = await request(app)
      .get(`/api/v1/jobs/${job.id}/history`)
      .set(authed(token, org.id));
    expect(history.status).toBe(404);

    const listed = await request(app)
      .get("/api/v1/jobs")
      .set(authed(token, org.id));
    expect(listed.status).toBe(200);
    expect(listed.body.data.items).toHaveLength(0);

    const stats = await request(app)
      .get("/api/v1/jobs/statistics")
      .set(authed(token, org.id));
    expect(stats.status).toBe(200);
    expect(stats.body.data.totalJobs).toBe(0);

    const overview = await request(app)
      .get("/api/v1/dashboard/overview")
      .set(authed(token, org.id));
    expect(overview.status).toBe(200);
    expect(overview.body.data.jobs.total).toBe(0);

    const publicDetail = await request(app).get(`/api/v1/public/jobs/${job.slug}`);
    expect(publicDetail.status).toBe(404);

    const deletedAgain = await request(app)
      .delete(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id));
    expect(deletedAgain.status).toBe(404);
  });

  it("enforces tenant isolation for job reads, updates, status changes, deletes, and references", async () => {
    const tenantA = await setupOrg("job-tenant-a");
    const tenantB = await setupOrg("job-tenant-b");
    const departmentA = await prisma.department.create({
      data: { organizationId: tenantA.org.id, name: "A Engineering", code: "AENG" }
    });
    const jobA = await seedJob(tenantA.org.id, tenantA.user.id, {
      title: "Tenant A Job",
      status: "PUBLISHED"
    });

    const foreignContext = await request(app)
      .get("/api/v1/jobs")
      .set(authed(tenantB.token, tenantA.org.id));
    expect(foreignContext.status).toBe(403);

    const foreignGet = await request(app)
      .get(`/api/v1/jobs/${jobA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignGet.status).toBe(404);

    const foreignUpdate = await request(app)
      .patch(`/api/v1/jobs/${jobA.id}`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ vacancies: 9 });
    expect(foreignUpdate.status).toBe(404);

    const foreignPublish = await request(app)
      .post(`/api/v1/jobs/${jobA.id}/publish`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({});
    expect(foreignPublish.status).toBe(404);

    const foreignDelete = await request(app)
      .delete(`/api/v1/jobs/${jobA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDelete.status).toBe(404);

    const foreignHistory = await request(app)
      .get(`/api/v1/jobs/${jobA.id}/history`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignHistory.status).toBe(404);

    const foreignDepartment = await request(app)
      .post("/api/v1/jobs")
      .set(authed(tenantB.token, tenantB.org.id))
      .send(jobPayload({ departmentId: departmentA.id }));
    expect(foreignDepartment.status).toBe(409);

    // A body organizationId must never override the context organization,
    // on create or on update.
    const ownJob = await request(app)
      .post("/api/v1/jobs")
      .set(authed(tenantB.token, tenantB.org.id))
      .send(jobPayload({ title: "Tenant B Job", organizationId: tenantA.org.id }));
    expect(ownJob.status).toBe(201);
    expect(ownJob.body.data.job.organizationId).toBe(tenantB.org.id);

    const ownJobUpdated = await request(app)
      .patch(`/api/v1/jobs/${ownJob.body.data.job.id}`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({ organizationId: tenantA.org.id, requiredSkills: ["Go"] });
    expect(ownJobUpdated.status).toBe(200);
    expect(ownJobUpdated.body.data.job.organizationId).toBe(tenantB.org.id);
    expect(ownJobUpdated.body.data.job.requiredSkills).toEqual(["Go"]);

    const listB = await request(app).get("/api/v1/jobs").set(authed(tenantB.token, tenantB.org.id));
    expect(listB.status).toBe(200);
    expect(listB.body.data.items).toHaveLength(1);
    expect(listB.body.data.items[0].id).toBe(ownJob.body.data.job.id);
    expect(listB.body.data.items[0].organizationId).toBe(tenantB.org.id);

    const statsB = await request(app)
      .get("/api/v1/jobs/statistics")
      .set(authed(tenantB.token, tenantB.org.id));
    expect(statsB.status).toBe(200);
    expect(statsB.body.data.totalJobs).toBe(1);
  });
});
