import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import {
  createJobSchema,
  updateJobSchema,
  jobQuerySchema
} from "../src/modules/job/job.validation.js";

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

async function createOrg(prefix: string, ownerId: string) {
  return prisma.organization.create({
    data: {
      name: `${prefix} Org`,
      slug: `${prefix}-org`,
      createdById: ownerId
    }
  });
}

async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return prisma.organizationMember.create({
    data: { organizationId, userId, role }
  });
}

async function setupOrg(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const { user, token } = await createUser(prefix, role);
  const org = await createOrg(prefix, user.id);
  await addMember(org.id, user.id, role);
  return { user, token, org };
}

async function seedJob(
  organizationId: string,
  createdById: string,
  overrides: {
    title?: string;
    description?: string;
    status?: "DRAFT" | "PUBLISHED" | "CLOSED" | "EXPIRED" | "DELETED";
    expiresAt?: Date | null;
    departmentId?: string | null;
    location?: string;
  } = {}
) {
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: overrides.title ?? "Backend Engineer",
      description: overrides.description ?? "Build and maintain backend services.",
      status: overrides.status ?? "DRAFT",
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {}),
      ...(overrides.departmentId !== undefined ? { departmentId: overrides.departmentId } : {}),
      ...(overrides.location !== undefined ? { location: overrides.location } : {})
    }
  });
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("job validation schemas", () => {
  it("accepts a valid create payload and normalizes fields", () => {
    const result = createJobSchema.safeParse({
      title: "  Senior Backend Engineer  ",
      description: "  Design and build scalable APIs.  ",
      employmentType: "FULL_TIME",
      workMode: "REMOTE",
      salaryMin: "80000",
      salaryMax: "120000",
      currency: "usd",
      departmentId: "00000000-0000-4000-8000-000000000010"
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.title).toBe("Senior Backend Engineer");
      expect(result.data.vacancies).toBe(1);
      expect(result.data.salaryMin).toBe(80000);
      expect(result.data.currency).toBe("USD");
    }
  });

  it("rejects invalid create payloads", () => {
    expect(createJobSchema.safeParse({ title: "A", description: "long enough description" }).success).toBe(false);
    expect(createJobSchema.safeParse({ title: "Engineer", description: "short" }).success).toBe(false);
    expect(
      createJobSchema.safeParse({
        title: "Engineer",
        description: "long enough description",
        employmentType: "FREELANCE"
      }).success
    ).toBe(false);
    expect(
      createJobSchema.safeParse({
        title: "Engineer",
        description: "long enough description",
        salaryMin: -1
      }).success
    ).toBe(false);
    expect(
      createJobSchema.safeParse({
        title: "Engineer",
        description: "long enough description",
        departmentId: "not-a-uuid"
      }).success
    ).toBe(false);
  });

  it("validates partial updates and nullable clearing", () => {
    expect(updateJobSchema.safeParse({ title: "Updated title" }).success).toBe(true);
    expect(updateJobSchema.safeParse({ departmentId: null, expiresAt: null, salaryMax: null }).success).toBe(true);
    expect(updateJobSchema.safeParse({ workMode: "MOON" }).success).toBe(false);
    expect(updateJobSchema.safeParse({}).success).toBe(true);
  });

  it("validates job query defaults and bounds", () => {
    const defaults = jobQuerySchema.safeParse({});
    expect(defaults.success).toBe(true);
    if (defaults.success) {
      expect(defaults.data.page).toBe(1);
      expect(defaults.data.limit).toBe(20);
    }
    const coerced = jobQuerySchema.safeParse({ page: "3", limit: "50", status: "PUBLISHED" });
    expect(coerced.success).toBe(true);
    if (coerced.success) {
      expect(coerced.data.page).toBe(3);
      expect(coerced.data.limit).toBe(50);
    }
    expect(jobQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(jobQuerySchema.safeParse({ status: "DELETED" }).success).toBe(false);
  });
});

describe("job management API", () => {
  it("creates a draft job scoped to the organization and appends initial status history", async () => {
    const { user, token, org } = await setupOrg("create");

    const response = await request(app)
      .post("/api/v1/jobs")
      .set(authed(token, org.id))
      .send({
        title: "Backend Engineer",
        description: "Build and maintain backend services.",
        employmentType: "FULL_TIME",
        workMode: "HYBRID",
        salaryMin: 70000,
        salaryMax: 110000,
        currency: "usd",
        status: "PUBLISHED"
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data.job).toMatchObject({
      organizationId: org.id,
      createdById: user.id,
      title: "Backend Engineer",
      status: "DRAFT",
      currency: "USD",
      vacancies: 1
    });

    const history = await prisma.jobStatusHistory.findMany({
      where: { jobId: response.body.data.job.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      organizationId: org.id,
      fromStatus: null,
      toStatus: "DRAFT",
      changedById: user.id
    });
  });

  it("requires authentication and a permitted organization role to create jobs", async () => {
    const { user, token, org } = await setupOrg("roles");
    const candidate = await createUser("candidate", "CANDIDATE");
    await addMember(org.id, candidate.user.id, "CANDIDATE");

    const unauth = await request(app).post("/api/v1/jobs").set("x-organization-id", org.id).send({
      title: "Backend Engineer",
      description: "Build and maintain backend services."
    });
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post("/api/v1/jobs")
      .set(authed(candidate.token, org.id))
      .send({
        title: "Backend Engineer",
        description: "Build and maintain backend services."
      });
    expect(forbidden.status).toBe(403);

    const missingOrg = await request(app)
      .post("/api/v1/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "Backend Engineer",
        description: "Build and maintain backend services."
      });
    expect(missingOrg.status).toBe(403);
    expect(user.id).toBeTruthy();
  });

  it("lists jobs with filters and pagination", async () => {
    const { user, token, org } = await setupOrg("list");
    const dept = await prisma.department.create({
      data: { organizationId: org.id, name: "Engineering", code: "ENG" }
    });
    await seedJob(org.id, user.id, { title: "Backend Engineer", location: "Dhaka" });
    await seedJob(org.id, user.id, {
      title: "Frontend Engineer",
      status: "PUBLISHED",
      location: "Remote",
      departmentId: dept.id
    });
    await seedJob(org.id, user.id, { title: "Product Designer" });

    const all = await request(app).get("/api/v1/jobs?page=1&limit=2").set(authed(token, org.id));
    expect(all.status).toBe(200);
    expect(all.body.data.items).toHaveLength(2);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const searched = await request(app)
      .get("/api/v1/jobs?search=backend")
      .set(authed(token, org.id));
    expect(searched.status).toBe(200);
    expect(searched.body.data.items).toHaveLength(1);
    expect(searched.body.data.items[0].title).toBe("Backend Engineer");

    const byStatus = await request(app)
      .get("/api/v1/jobs?status=PUBLISHED")
      .set(authed(token, org.id));
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.data.items).toHaveLength(1);
    expect(byStatus.body.data.items[0].title).toBe("Frontend Engineer");

    const byDepartment = await request(app)
      .get(`/api/v1/jobs?departmentId=${dept.id}`)
      .set(authed(token, org.id));
    expect(byDepartment.status).toBe(200);
    expect(byDepartment.body.data.items).toHaveLength(1);
    expect(byDepartment.body.data.items[0].title).toBe("Frontend Engineer");
  });

  it("gets job details with ordered status history", async () => {
    const { user, token, org } = await setupOrg("detail");
    const job = await seedJob(org.id, user.id);
    await prisma.jobStatusHistory.create({
      data: {
        organizationId: org.id,
        jobId: job.id,
        fromStatus: null,
        toStatus: "DRAFT",
        changedById: user.id
      }
    });

    const response = await request(app).get(`/api/v1/jobs/${job.id}`).set(authed(token, org.id));
    expect(response.status).toBe(200);
    expect(response.body.data.job.id).toBe(job.id);
    expect(response.body.data.job.statusHistory).toHaveLength(1);
    expect(response.body.data.job.statusHistory[0].toStatus).toBe("DRAFT");
  });

  it("updates editable jobs and rejects invalid transitions", async () => {
    const { user, token, org } = await setupOrg("update");
    const job = await seedJob(org.id, user.id);
    const closed = await seedJob(org.id, user.id, { title: "Closed Job", status: "CLOSED" });

    const updated = await request(app)
      .patch(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id))
      .send({
        title: "Senior Backend Engineer",
        workMode: "REMOTE",
        salaryMin: 90000,
        salaryMax: 130000,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.job).toMatchObject({
      title: "Senior Backend Engineer",
      workMode: "REMOTE",
      salaryMin: 90000,
      salaryMax: 130000
    });

    const cleared = await request(app)
      .patch(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id))
      .send({ departmentId: null, expiresAt: null, salaryMax: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.job.departmentId).toBeNull();
    expect(cleared.body.data.job.expiresAt).toBeNull();
    expect(cleared.body.data.job.salaryMax).toBeNull();

    const closedUpdate = await request(app)
      .patch(`/api/v1/jobs/${closed.id}`)
      .set(authed(token, org.id))
      .send({ title: "Should Fail" });
    expect(closedUpdate.status).toBe(409);

    const pastExpiry = await request(app)
      .patch(`/api/v1/jobs/${job.id}`)
      .set(authed(token, org.id))
      .send({ expiresAt: new Date(Date.now() - 60_000).toISOString() });
    expect(pastExpiry.status).toBe(400);
  });

  it("publishes drafts and appends status history", async () => {
    const { token, org } = await setupOrg("publish");
    const created = await request(app)
      .post("/api/v1/jobs")
      .set(authed(token, org.id))
      .send({
        title: "Draft Job",
        description: "Build and maintain backend services."
      });
    expect(created.status).toBe(201);
    const jobId = created.body.data.job.id as string;
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

    const published = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(token, org.id))
      .send({ expiresAt });
    expect(published.status).toBe(200);
    expect(published.body.data.job.status).toBe("PUBLISHED");
    expect(published.body.data.job.publishedAt).toBeTruthy();
    expect(published.body.data.job.expiresAt).toBeTruthy();

    const history = await prisma.jobStatusHistory.findMany({
      where: { jobId },
      orderBy: { createdAt: "asc" }
    });
    expect(history.map((row) => row.toStatus)).toEqual(["DRAFT", "PUBLISHED"]);

    const again = await request(app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set(authed(token, org.id))
      .send({});
    expect(again.status).toBe(409);

    const past = await seedJob(org.id, created.body.data.job.createdById as string, { title: "Past Expiry" });
    const pastPublish = await request(app)
      .post(`/api/v1/jobs/${past.id}/publish`)
      .set(authed(token, org.id))
      .send({ expiresAt: new Date(Date.now() - 60_000).toISOString() });
    expect(pastPublish.status).toBe(400);
  });

  it("closes published jobs and appends status history", async () => {
    const { user, token, org } = await setupOrg("close");
    const published = await seedJob(org.id, user.id, {
      status: "PUBLISHED",
      title: "Published Job"
    });
    const draft = await seedJob(org.id, user.id, { title: "Draft Job" });

    const closed = await request(app)
      .post(`/api/v1/jobs/${published.id}/close`)
      .set(authed(token, org.id))
      .send({});
    expect(closed.status).toBe(200);
    expect(closed.body.data.job.status).toBe("CLOSED");
    expect(closed.body.data.job.closedAt).toBeTruthy();

    const history = await prisma.jobStatusHistory.findMany({
      where: { jobId: published.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      fromStatus: "PUBLISHED",
      toStatus: "CLOSED",
      changedById: user.id
    });

    const closeDraft = await request(app)
      .post(`/api/v1/jobs/${draft.id}/close`)
      .set(authed(token, org.id))
      .send({});
    expect(closeDraft.status).toBe(409);

    const closeAgain = await request(app)
      .post(`/api/v1/jobs/${published.id}/close`)
      .set(authed(token, org.id))
      .send({});
    expect(closeAgain.status).toBe(409);
  });

  it("expires due published jobs exactly once and records history", async () => {
    const { user, token, org } = await setupOrg("expiry");
    const job = await seedJob(org.id, user.id, {
      status: "PUBLISHED",
      title: "Expiring Job",
      expiresAt: new Date(Date.now() - 60_000)
    });

    const firstList = await request(app).get("/api/v1/jobs").set(authed(token, org.id));
    expect(firstList.status).toBe(200);
    expect(firstList.body.data.items[0].status).toBe("EXPIRED");

    const secondList = await request(app).get("/api/v1/jobs").set(authed(token, org.id));
    expect(secondList.status).toBe(200);
    expect(secondList.body.data.items[0].status).toBe("EXPIRED");

    const history = await prisma.jobStatusHistory.findMany({
      where: { jobId: job.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      fromStatus: "PUBLISHED",
      toStatus: "EXPIRED",
      changedById: null
    });
  });

  it("soft deletes jobs for organization admins and hides them", async () => {
    const { token: adminToken, org, user: admin } = await setupOrg("delete");
    const recruiter = await createUser("delete-recruiter", "RECRUITER");
    await addMember(org.id, recruiter.user.id, "RECRUITER");
    const job = await seedJob(org.id, admin.id);

    const forbidden = await request(app)
      .delete(`/api/v1/jobs/${job.id}`)
      .set(authed(recruiter.token, org.id));
    expect(forbidden.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/jobs/${job.id}`)
      .set(authed(adminToken, org.id));
    expect(deleted.status).toBe(200);

    const stored = await prisma.job.findUnique({ where: { id: job.id } });
    expect(stored?.status).toBe("DELETED");
    expect(stored?.deletedAt).toBeTruthy();

    const history = await prisma.jobStatusHistory.findMany({
      where: { jobId: job.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history.at(-1)).toMatchObject({
      fromStatus: "DRAFT",
      toStatus: "DELETED",
      changedById: admin.id
    });

    const getDeleted = await request(app)
      .get(`/api/v1/jobs/${job.id}`)
      .set(authed(adminToken, org.id));
    expect(getDeleted.status).toBe(404);

    const list = await request(app).get("/api/v1/jobs").set(authed(adminToken, org.id));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(0);
  });
});

describe("job tenant isolation", () => {
  it("blocks organization context and job access across tenants", async () => {
    const tenantA = await setupOrg("tenant-a");
    const tenantB = await setupOrg("tenant-b");
    const jobA = await seedJob(tenantA.org.id, tenantA.user.id, { title: "Tenant A Job" });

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
      .send({ title: "Hijacked" });
    expect(foreignUpdate.status).toBe(404);

    const foreignPublish = await request(app)
      .post(`/api/v1/jobs/${jobA.id}/publish`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({});
    expect(foreignPublish.status).toBe(404);

    const foreignClose = await request(app)
      .post(`/api/v1/jobs/${jobA.id}/close`)
      .set(authed(tenantB.token, tenantB.org.id))
      .send({});
    expect(foreignClose.status).toBe(404);

    const foreignDelete = await request(app)
      .delete(`/api/v1/jobs/${jobA.id}`)
      .set(authed(tenantB.token, tenantB.org.id));
    expect(foreignDelete.status).toBe(404);

    const listB = await request(app).get("/api/v1/jobs").set(authed(tenantB.token, tenantB.org.id));
    expect(listB.status).toBe(200);
    expect(listB.body.data.items).toHaveLength(0);
  });

  it("rejects creating a job linked to another tenant's department or team", async () => {
    const tenantA = await setupOrg("tenant-rel-a");
    const tenantB = await setupOrg("tenant-rel-b");
    const deptB = await prisma.department.create({
      data: { organizationId: tenantB.org.id, name: "Ops", code: "OPS" }
    });
    const teamB = await prisma.team.create({
      data: { organizationId: tenantB.org.id, departmentId: deptB.id, name: "Ops Team" }
    });

    const foreignDept = await request(app)
      .post("/api/v1/jobs")
      .set(authed(tenantA.token, tenantA.org.id))
      .send({
        title: "Cross Tenant Dept",
        description: "Should not link across tenants.",
        departmentId: deptB.id
      });
    expect(foreignDept.status).toBe(409);

    const foreignTeam = await request(app)
      .post("/api/v1/jobs")
      .set(authed(tenantA.token, tenantA.org.id))
      .send({
        title: "Cross Tenant Team",
        description: "Should not link across tenants.",
        teamId: teamB.id
      });
    expect(foreignTeam.status).toBe(409);

    const ownDept = await prisma.department.create({
      data: { organizationId: tenantA.org.id, name: "Engineering", code: "ENG" }
    });
    const mismatchedTeam = await request(app)
      .post("/api/v1/jobs")
      .set(authed(tenantA.token, tenantA.org.id))
      .send({
        title: "Mismatched Team",
        description: "Team must belong to selected department.",
        departmentId: ownDept.id,
        teamId: teamB.id
      });
    expect(mismatchedTeam.status).toBe(409);
  });
});
