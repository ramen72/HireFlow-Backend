import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { hashToken } from "../src/utils/crypto.js";

vi.mock("../src/services/email.service.js", () => ({
  sendEmail: vi.fn(async () => undefined)
}));

const SESSION_ID = "00000000-0000-4000-8000-000000000096";

type OrgRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";
type PlatformRole = "SUPER_ADMIN" | OrgRole;

async function createUserWithEmail(email: string, role: PlatformRole = "ORGANIZATION_ADMIN") {
  const user = await prisma.user.create({
    data: {
      name: `${email.split("@")[0]} User`,
      email,
      passwordHash: "not-used-in-tests",
      role,
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function createUser(prefix: string, role: PlatformRole = "ORGANIZATION_ADMIN") {
  const suffix = randomUUID().slice(0, 8);
  return createUserWithEmail(`${prefix}-${suffix}@example.com`, role);
}

async function setupOrg(prefix: string, role: OrgRole = "ORGANIZATION_ADMIN") {
  const admin = await createUser(`${prefix}-admin`, role);
  const suffix = randomUUID().slice(0, 8);
  const org = await prisma.organization.create({
    data: {
      name: `${prefix} Org`,
      slug: `${prefix}-org-${suffix}`,
      createdById: admin.user.id
    }
  });
  const adminMembership = await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: admin.user.id, role }
  });
  return { admin, org, adminMembership };
}

async function addMember(
  organizationId: string,
  prefix: string,
  role: OrgRole,
  platformRole: PlatformRole = role
) {
  const member = await createUser(prefix, platformRole);
  const membership = await prisma.organizationMember.create({
    data: { organizationId, userId: member.user.id, role }
  });
  return { ...member, membership };
}

async function seedDepartment(organizationId: string, codePrefix = "D") {
  const suffix = randomUUID().slice(0, 8);
  return prisma.department.create({
    data: {
      organizationId,
      name: `Department ${suffix}`,
      code: `${codePrefix}${suffix}`.toUpperCase()
    }
  });
}

async function seedTeam(organizationId: string, departmentId?: string) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.team.create({
    data: {
      organizationId,
      name: `Team ${suffix}`,
      ...(departmentId ? { departmentId } : {})
    }
  });
}

async function seedInvitation(
  organizationId: string,
  invitedById: string,
  overrides: {
    email?: string;
    role?: OrgRole;
    tokenHash?: string;
    status?: "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "EXPIRED";
    expiresAt?: Date;
    departmentId?: string;
    teamId?: string;
  } = {}
) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.organizationInvitation.create({
    data: {
      organizationId,
      invitedById,
      email: overrides.email ?? `invitee-${suffix}@example.com`,
      role: overrides.role ?? "RECRUITER",
      tokenHash: overrides.tokenHash ?? `token-hash-${suffix}-${randomUUID()}`,
      status: overrides.status ?? "PENDING",
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000),
      ...(overrides.departmentId ? { departmentId: overrides.departmentId } : {}),
      ...(overrides.teamId ? { teamId: overrides.teamId } : {})
    }
  });
}

async function seedJob(
  organizationId: string,
  createdById: string,
  status: "DRAFT" | "PUBLISHED" | "PAUSED" | "CLOSED" | "EXPIRED" | "ARCHIVED" = "DRAFT"
) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: `Job ${suffix}`,
      slug: `job-${suffix}`,
      jobCode: `JOB-${suffix.toUpperCase()}`,
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status,
      publishedAt: status === "DRAFT" ? null : new Date()
    }
  });
}

async function seedCandidate(organizationId: string) {
  const suffix = randomUUID().slice(0, 8);
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: `Candidate ${suffix}`,
      email: `candidate-${suffix}@example.com`
    }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  return candidate;
}

async function seedApplication(
  organizationId: string,
  jobId: string,
  candidateId: string,
  createdById: string,
  status: "APPLIED" | "SCREENING" | "SHORTLISTED" | "INTERVIEW" | "OFFER" | "HIRED" | "REJECTED" | "WITHDRAWN" = "APPLIED"
) {
  return prisma.application.create({
    data: { organizationId, jobId, candidateId, createdById, status }
  });
}

async function seedInterview(
  organizationId: string,
  applicationId: string,
  interviewerId: string,
  createdById: string,
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW" = "SCHEDULED",
  scheduledAt?: Date
) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.interview.create({
    data: {
      organizationId,
      applicationId,
      interviewerId,
      createdById,
      title: `Interview ${suffix}`,
      mode: "VIDEO",
      scheduledAt: scheduledAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      status,
      ...(status === "COMPLETED" ? { completedAt: new Date() } : {}),
      ...(status === "CANCELLED" ? { cancelledAt: new Date() } : {})
    }
  });
}

async function seedForm(
  organizationId: string,
  createdById: string,
  status: "ACTIVE" | "ARCHIVED" = "ACTIVE"
) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.evaluationForm.create({
    data: {
      organizationId,
      createdById,
      title: `Form ${suffix}`,
      status,
      criteria: {
        create: [{ name: "Coding", maxScore: 10, weight: 1, sortOrder: 1 }]
      }
    },
    include: { criteria: { orderBy: { sortOrder: "asc" } } }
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

function jobPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: `RBAC Job ${randomUUID().slice(0, 8)}`,
    description: "Job created by RBAC tests",
    employmentType: "FULL_TIME",
    workplaceType: "REMOTE",
    experienceLevel: "MID",
    vacancies: 1,
    ...overrides
  };
}

function evaluationPayload(
  form: { id: string; criteria: Array<{ id: string }> },
  overrides: Record<string, unknown> = {}
) {
  return {
    formId: form.id,
    recommendation: "HIRE",
    overallRating: 4,
    scores: form.criteria.map((criterion) => ({ criterionId: criterion.id, score: 3 })),
    ...overrides
  };
}

function futureDate(hoursFromNow: number): Date {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
}

describe("organization context hardening and tenant isolation", () => {
  it("hardens organization context resolution, platform-admin fallback, and stale token roles", async () => {
    const tenant = await setupOrg("ctx");
    const interviewer = await addMember(tenant.org.id, "ctx-interviewer", "INTERVIEWER");
    const superAdmin = await createUser("ctx-super", "SUPER_ADMIN");
    const nonMember = await createUser("ctx-nonmember", "CANDIDATE");

    const deletedOrg = await prisma.organization.create({
      data: {
        name: "Deleted RBAC Org",
        slug: `rbac-deleted-${randomUUID().slice(0, 8)}`,
        createdById: tenant.admin.user.id,
        status: "DELETED",
        deletedAt: new Date()
      }
    });
    const deletedMember = await addMember(deletedOrg.id, "ctx-deleted", "INTERVIEWER");

    const unauthenticated = await request(app)
      .get("/api/v1/departments")
      .set("x-organization-id", tenant.org.id);
    expect(unauthenticated.status).toBe(401);

    const missingContext = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(tenant.admin.token));
    expect(missingContext.status).toBe(403);

    const malformedContext = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(tenant.admin.token, "not-a-uuid"));
    expect(malformedContext.status).toBe(403);

    const unknownContext = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(tenant.admin.token, randomUUID()));
    expect(unknownContext.status).toBe(403);

    const nonMemberContext = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(nonMember.token, tenant.org.id));
    expect(nonMemberContext.status).toBe(403);

    const validMember = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(interviewer.token, tenant.org.id));
    expect(validMember.status).toBe(200);

    const deletedOrgMember = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(deletedMember.token, deletedOrg.id));
    expect(deletedOrgMember.status).toBe(404);

    const unknownForSuperAdmin = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(superAdmin.token, randomUUID()));
    expect(unknownForSuperAdmin.status).toBe(404);

    const deletedForSuperAdmin = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(superAdmin.token, deletedOrg.id));
    expect(deletedForSuperAdmin.status).toBe(404);

    const superAdminRead = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(superAdmin.token, tenant.org.id));
    expect(superAdminRead.status).toBe(200);

    const superAdminCreate = await request(app)
      .post("/api/v1/departments")
      .set(authHeaders(superAdmin.token, tenant.org.id))
      .send({ name: "Super Admin Department", code: "SAD" });
    expect(superAdminCreate.status).toBe(201);
    expect(superAdminCreate.body.data.department.organizationId).toBe(tenant.org.id);

    const demoted = await createUser("ctx-demoted-super", "SUPER_ADMIN");
    await prisma.user.update({ where: { id: demoted.user.id }, data: { role: "CANDIDATE" } });
    const staleRoleAttempt = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(demoted.token, tenant.org.id));
    expect(staleRoleAttempt.status).toBe(403);

    const organizationsAsSuper = await request(app)
      .get("/api/v1/organizations")
      .set(authHeaders(superAdmin.token));
    expect(organizationsAsSuper.status).toBe(200);
    const listedIds = (organizationsAsSuper.body.data.items as Array<{ id: string }>).map(
      (organization) => organization.id
    );
    expect(listedIds).toContain(tenant.org.id);
    expect(listedIds).not.toContain(deletedOrg.id);
  });

  it("matches the organization path to the resolved context and protects the last administrator", async () => {
    const tenantA = await setupOrg("orgpath-a");
    const tenantB = await setupOrg("orgpath-b");
    const recruiterA = await addMember(tenantA.org.id, "orgpath-recruiter-a", "RECRUITER");
    const candidateA = await addMember(tenantA.org.id, "orgpath-candidate-a", "CANDIDATE");
    const memberB = await addMember(tenantB.org.id, "orgpath-member-b", "RECRUITER");

    const crossTenantCalls = [
      request(app)
        .get(`/api/v1/organizations/${tenantB.org.id}`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id)),
      request(app)
        .patch(`/api/v1/organizations/${tenantB.org.id}`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id))
        .send({ name: "Hijacked Organization" }),
      request(app)
        .delete(`/api/v1/organizations/${tenantB.org.id}`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id)),
      request(app)
        .get(`/api/v1/organizations/${tenantB.org.id}/members`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id)),
      request(app)
        .get(`/api/v1/organizations/${tenantB.org.id}/stats`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id)),
      request(app)
        .patch(`/api/v1/organizations/${tenantB.org.id}/members/${memberB.membership.id}`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id))
        .send({ role: "INTERVIEWER" }),
      request(app)
        .delete(`/api/v1/organizations/${tenantB.org.id}/members/${memberB.membership.id}`)
        .set(authHeaders(tenantA.admin.token, tenantA.org.id))
    ];
    for (const crossTenantCall of crossTenantCalls) {
      const response = await crossTenantCall;
      expect(response.status).toBe(403);
    }

    const storedOrgB = await prisma.organization.findUniqueOrThrow({ where: { id: tenantB.org.id } });
    expect(storedOrgB.status).toBe("ACTIVE");
    expect(storedOrgB.name).toBe(tenantB.org.name);
    const storedMemberB = await prisma.organizationMember.findUniqueOrThrow({
      where: { id: memberB.membership.id }
    });
    expect(storedMemberB.role).toBe("RECRUITER");

    const sameOrgRead = await request(app)
      .get(`/api/v1/organizations/${tenantA.org.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(sameOrgRead.status).toBe(200);
    const sameOrgMembers = await request(app)
      .get(`/api/v1/organizations/${tenantA.org.id}/members`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(sameOrgMembers.status).toBe(200);
    const sameOrgStats = await request(app)
      .get(`/api/v1/organizations/${tenantA.org.id}/stats`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(sameOrgStats.status).toBe(200);

    const recruiterRead = await request(app)
      .get(`/api/v1/organizations/${tenantA.org.id}`)
      .set(authHeaders(recruiterA.token, tenantA.org.id));
    expect(recruiterRead.status).toBe(200);
    const recruiterUpdate = await request(app)
      .patch(`/api/v1/organizations/${tenantA.org.id}`)
      .set(authHeaders(recruiterA.token, tenantA.org.id))
      .send({ description: "Not allowed" });
    expect(recruiterUpdate.status).toBe(403);
    const recruiterDelete = await request(app)
      .delete(`/api/v1/organizations/${tenantA.org.id}`)
      .set(authHeaders(recruiterA.token, tenantA.org.id));
    expect(recruiterDelete.status).toBe(403);
    const recruiterMemberUpdate = await request(app)
      .patch(
        `/api/v1/organizations/${tenantA.org.id}/members/${candidateA.membership.id}`
      )
      .set(authHeaders(recruiterA.token, tenantA.org.id))
      .send({ role: "INTERVIEWER" });
    expect(recruiterMemberUpdate.status).toBe(403);

    const candidateRead = await request(app)
      .get(`/api/v1/organizations/${tenantA.org.id}`)
      .set(authHeaders(candidateA.token, tenantA.org.id));
    expect(candidateRead.status).toBe(403);

    const lastAdminDemote = await request(app)
      .patch(
        `/api/v1/organizations/${tenantA.org.id}/members/${tenantA.adminMembership.id}`
      )
      .set(authHeaders(tenantA.admin.token, tenantA.org.id))
      .send({ role: "RECRUITER" });
    expect(lastAdminDemote.status).toBe(409);
    const lastAdminRemove = await request(app)
      .delete(
        `/api/v1/organizations/${tenantA.org.id}/members/${tenantA.adminMembership.id}`
      )
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(lastAdminRemove.status).toBe(409);
    const stillAdmin = await prisma.organizationMember.findUniqueOrThrow({
      where: { id: tenantA.adminMembership.id }
    });
    expect(stillAdmin.role).toBe("ORGANIZATION_ADMIN");

    const secondAdmin = await addMember(
      tenantA.org.id,
      "orgpath-admin2",
      "ORGANIZATION_ADMIN"
    );
    const demoteSecond = await request(app)
      .patch(`/api/v1/organizations/${tenantA.org.id}/members/${secondAdmin.membership.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id))
      .send({ role: "INTERVIEWER" });
    expect(demoteSecond.status).toBe(200);
    expect(demoteSecond.body.data.member.role).toBe("INTERVIEWER");

    const thirdAdmin = await addMember(tenantA.org.id, "orgpath-admin3", "ORGANIZATION_ADMIN");
    const removeThird = await request(app)
      .delete(`/api/v1/organizations/${tenantA.org.id}/members/${thirdAdmin.membership.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(removeThird.status).toBe(200);

    const finalLastAdminDemote = await request(app)
      .patch(
        `/api/v1/organizations/${tenantA.org.id}/members/${tenantA.adminMembership.id}`
      )
      .set(authHeaders(tenantA.admin.token, tenantA.org.id))
      .send({ role: "RECRUITER" });
    expect(finalLastAdminDemote.status).toBe(409);

    const listA = await request(app)
      .get("/api/v1/organizations")
      .set(authHeaders(tenantA.admin.token));
    expect(listA.status).toBe(200);
    const idsA = (listA.body.data.items as Array<{ id: string }>).map((org) => org.id);
    expect(idsA).toContain(tenantA.org.id);
    expect(idsA).not.toContain(tenantB.org.id);

    const listB = await request(app)
      .get("/api/v1/organizations")
      .set(authHeaders(tenantB.admin.token));
    expect(listB.status).toBe(200);
    const idsB = (listB.body.data.items as Array<{ id: string }>).map((org) => org.id);
    expect(idsB).toContain(tenantB.org.id);
    expect(idsB).not.toContain(tenantA.org.id);
  });
});

describe("RBAC route matrix", () => {
  async function setupRoleTenant(prefix: string) {
    const tenant = await setupOrg(prefix);
    const roles: OrgRole[] = [
      "ORGANIZATION_ADMIN",
      "RECRUITER",
      "HR",
      "HIRING_MANAGER",
      "INTERVIEWER",
      "CANDIDATE"
    ];
    const tokens = new Map<OrgRole, string>([["ORGANIZATION_ADMIN", tenant.admin.token]]);
    const members = new Map<OrgRole, { user: { id: string }; token: string; membership: { id: string } }>();
    for (const role of roles) {
      if (role === "ORGANIZATION_ADMIN") continue;
      const member = await addMember(tenant.org.id, `${prefix}-${role.toLowerCase()}`, role);
      tokens.set(role, member.token);
      members.set(role, member);
    }
    const adminMember = {
      user: tenant.admin.user,
      token: tenant.admin.token,
      membership: tenant.adminMembership
    };
    members.set("ORGANIZATION_ADMIN", adminMember);
    return { ...tenant, roles, tokens, members };
  }

  it("allows viewers to read every module and blocks CANDIDATE from organization-scoped reads", async () => {
    const { org, roles, tokens } = await setupRoleTenant("readmatrix");
    const admin = await prisma.user.findUniqueOrThrow({
      where: { id: (await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: org.id, role: "ORGANIZATION_ADMIN" } })).userId }
    });
    const department = await seedDepartment(org.id);
    const team = await seedTeam(org.id, department.id);
    const invitation = await seedInvitation(org.id, admin.id);
    const job = await seedJob(org.id, admin.id, "PUBLISHED");
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, admin.id, "SHORTLISTED");
    const interview = await seedInterview(org.id, application.id, admin.id, admin.id, "SCHEDULED");
    const completedInterview = await seedInterview(org.id, application.id, admin.id, admin.id, "COMPLETED");
    const form = await seedForm(org.id, admin.id);
    const evaluation = await seedEvaluation(org.id, completedInterview.id, form.id, admin.id);

    const readPaths = [
      `/api/v1/organizations/${org.id}`,
      `/api/v1/organizations/${org.id}/members`,
      `/api/v1/organizations/${org.id}/stats`,
      "/api/v1/departments",
      `/api/v1/departments/${department.id}`,
      `/api/v1/departments/${department.id}/members`,
      "/api/v1/teams",
      `/api/v1/teams/${team.id}`,
      "/api/v1/invitations",
      `/api/v1/invitations/${invitation.id}`,
      "/api/v1/jobs",
      "/api/v1/jobs/statistics",
      `/api/v1/jobs/${job.id}`,
      `/api/v1/jobs/${job.id}/history`,
      "/api/v1/candidates",
      `/api/v1/candidates/${candidate.id}`,
      "/api/v1/applications",
      `/api/v1/applications/${application.id}`,
      `/api/v1/applications/pipeline?jobId=${job.id}`,
      "/api/v1/interviews",
      `/api/v1/interviews/${interview.id}`,
      `/api/v1/interviews/${completedInterview.id}/evaluations`,
      "/api/v1/evaluation-forms",
      `/api/v1/evaluation-forms/${form.id}`,
      `/api/v1/evaluations/${evaluation.id}`,
      "/api/v1/dashboard/overview",
      `/api/v1/dashboard/funnel?jobId=${job.id}`,
      `/api/v1/dashboard/time-in-stage?jobId=${job.id}`
    ];

    for (const role of roles) {
      const token = tokens.get(role)!;
      for (const path of readPaths) {
        const response = await request(app).get(path).set(authHeaders(token, org.id));
        expect(response.status, `${role} GET ${path}`).toBe(role === "CANDIDATE" ? 403 : 200);
      }
    }
  });

  it("rejects organization creation by CANDIDATE users", async () => {
    const candidate = await createUser("org-create-candidate", "CANDIDATE");
    const rejected = await request(app)
      .post("/api/v1/organizations")
      .set(authHeaders(candidate.token))
      .send({ name: "Candidate Owned Org" });
    expect(rejected.status).toBe(403);
    expect(
      await prisma.organization.count({ where: { createdById: candidate.user.id } })
    ).toBe(0);

    const superAdmin = await createUser("org-create-super", "SUPER_ADMIN");
    const created = await request(app)
      .post("/api/v1/organizations")
      .set(authHeaders(superAdmin.token))
      .send({ name: "Super Admin Created Org" });
    expect(created.status).toBe(201);
    expect(created.body.data.organization).toMatchObject({
      name: "Super Admin Created Org",
      createdById: superAdmin.user.id,
      status: "ACTIVE"
    });
  });

  it("restricts organization, department, team, and invitation writes to ORGANIZATION_ADMIN", async () => {
    const { org, roles, tokens, members } = await setupRoleTenant("orgwrites");
    const admin = members.get("ORGANIZATION_ADMIN")!;
    const department = await seedDepartment(org.id);
    const departmentDelete = await seedDepartment(org.id, "DEL");
    const team = await seedTeam(org.id, department.id);
    const teamDelete = await seedTeam(org.id);
    const invitationResend = await seedInvitation(org.id, admin.user.id);
    const invitationCancel = await seedInvitation(org.id, admin.user.id);

    for (const role of roles) {
      if (role === "ORGANIZATION_ADMIN") continue;
      const token = tokens.get(role)!;
      const label = (path: string) => `${role} ${path}`;
      const attempts: Array<[string, string, Record<string, unknown> | undefined]> = [
        ["PATCH", `/api/v1/organizations/${org.id}`, { description: "Denied" }],
        ["POST", "/api/v1/departments", { name: "Denied Department", code: "DENY" }],
        ["PATCH", `/api/v1/departments/${department.id}`, { name: "Denied Rename" }],
        ["DELETE", `/api/v1/departments/${departmentDelete.id}`, undefined],
        ["POST", "/api/v1/teams", { name: "Denied Team" }],
        ["PATCH", `/api/v1/teams/${team.id}`, { name: "Denied Team Rename" }],
        ["DELETE", `/api/v1/teams/${teamDelete.id}`, undefined],
        ["POST", "/api/v1/invitations", { email: "denied@example.com", role: "RECRUITER" }],
        ["POST", `/api/v1/invitations/${invitationResend.id}/resend`, undefined],
        ["PATCH", `/api/v1/invitations/${invitationCancel.id}/cancel`, undefined]
      ];
      for (const [method, path, body] of attempts) {
        const caller = request(app)[method.toLowerCase() as "get" | "post" | "patch" | "delete"](
          path
        ).set(authHeaders(token, org.id));
        if (body) caller.send(body);
        const response = await caller;
        expect(response.status, label(path)).toBe(403);
      }
    }

    const createdDepartment = await request(app)
      .post("/api/v1/departments")
      .set(authHeaders(admin.token, org.id))
      .send({ name: "Admin Department", code: "ADM" });
    expect(createdDepartment.status).toBe(201);

    const renamedDepartment = await request(app)
      .patch(`/api/v1/departments/${department.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ name: "Renamed Department" });
    expect(renamedDepartment.status).toBe(200);

    const deletedDepartment = await request(app)
      .delete(`/api/v1/departments/${departmentDelete.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(deletedDepartment.status).toBe(200);

    const createdTeam = await request(app)
      .post("/api/v1/teams")
      .set(authHeaders(admin.token, org.id))
      .send({ name: "Admin Team", departmentId: department.id });
    expect(createdTeam.status).toBe(201);

    const renamedTeam = await request(app)
      .patch(`/api/v1/teams/${team.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ name: "Renamed Team" });
    expect(renamedTeam.status).toBe(200);

    const deletedTeam = await request(app)
      .delete(`/api/v1/teams/${teamDelete.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(deletedTeam.status).toBe(200);

    const createdInvitation = await request(app)
      .post("/api/v1/invitations")
      .set(authHeaders(admin.token, org.id))
      .send({ email: "admin-invite@example.com", role: "RECRUITER" });
    expect(createdInvitation.status).toBe(201);

    const resentInvitation = await request(app)
      .post(`/api/v1/invitations/${invitationResend.id}/resend`)
      .set(authHeaders(admin.token, org.id));
    expect(resentInvitation.status).toBe(200);

    const cancelledInvitation = await request(app)
      .patch(`/api/v1/invitations/${invitationCancel.id}/cancel`)
      .set(authHeaders(admin.token, org.id));
    expect(cancelledInvitation.status).toBe(200);
  });

  it("restricts job, candidate, and application writes to the documented roles", async () => {
    const { org, roles, tokens, members } = await setupRoleTenant("hiringwrites");
    const admin = members.get("ORGANIZATION_ADMIN")!;
    const job = await seedJob(org.id, admin.user.id, "DRAFT");
    const jobDelete = await seedJob(org.id, admin.user.id, "DRAFT");
    const publishedJob = await seedJob(org.id, admin.user.id, "PUBLISHED");
    const candidateUpdate = await seedCandidate(org.id);
    const candidateDelete = await seedCandidate(org.id);
    const applicationUpdate = await seedApplication(
      org.id,
      publishedJob.id,
      (await seedCandidate(org.id)).id,
      admin.user.id,
      "APPLIED"
    );
    const applicationDelete = await seedApplication(
      org.id,
      publishedJob.id,
      (await seedCandidate(org.id)).id,
      admin.user.id,
      "APPLIED"
    );

    const creators = ["ORGANIZATION_ADMIN", "RECRUITER", "HR"] as const;
    const jobCreators = ["ORGANIZATION_ADMIN", "RECRUITER", "HR"] as const;
    const nonJobCreators = ["HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"] as const;
    const nonCandidateManagers = ["HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"] as const;
    const nonApplicationManagers = ["HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"] as const;

    for (const role of nonJobCreators) {
      const token = tokens.get(role)!;
      const createJob = await request(app)
        .post("/api/v1/jobs")
        .set(authHeaders(token, org.id))
        .send(jobPayload());
      expect(createJob.status, `${role} create job`).toBe(403);
      const updateJob = await request(app)
        .patch(`/api/v1/jobs/${job.id}`)
        .set(authHeaders(token, org.id))
        .send({ title: "Denied Job Update" });
      expect(updateJob.status, `${role} update job`).toBe(403);
      const deleteJob = await request(app)
        .delete(`/api/v1/jobs/${jobDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteJob.status, `${role} delete job`).toBe(403);
    }

    for (const role of ["RECRUITER", "HR"] as const) {
      const token = tokens.get(role)!;
      const deleteJob = await request(app)
        .delete(`/api/v1/jobs/${jobDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteJob.status, `${role} delete job`).toBe(403);
    }

    for (const role of jobCreators) {
      const token = tokens.get(role)!;
      const createJob = await request(app)
        .post("/api/v1/jobs")
        .set(authHeaders(token, org.id))
        .send(jobPayload());
      expect(createJob.status, `${role} create job`).toBe(201);
      const updateJob = await request(app)
        .patch(`/api/v1/jobs/${job.id}`)
        .set(authHeaders(token, org.id))
        .send({ title: `Updated by ${role} ${randomUUID().slice(0, 6)}` });
      expect(updateJob.status, `${role} update job`).toBe(200);
    }

    const adminDeleteJob = await request(app)
      .delete(`/api/v1/jobs/${jobDelete.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(adminDeleteJob.status).toBe(200);

    for (const role of nonCandidateManagers) {
      const token = tokens.get(role)!;
      const createCandidate = await request(app)
        .post("/api/v1/candidates")
        .set(authHeaders(token, org.id))
        .send({ fullName: "Denied Candidate", email: `denied-${randomUUID().slice(0, 8)}@example.com` });
      expect(createCandidate.status, `${role} create candidate`).toBe(403);
      const updateCandidate = await request(app)
        .patch(`/api/v1/candidates/${candidateUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ fullName: "Denied Update" });
      expect(updateCandidate.status, `${role} update candidate`).toBe(403);
      const deleteCandidate = await request(app)
        .delete(`/api/v1/candidates/${candidateDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteCandidate.status, `${role} delete candidate`).toBe(403);
    }

    for (const role of ["RECRUITER", "HR"] as const) {
      const token = tokens.get(role)!;
      const deleteCandidate = await request(app)
        .delete(`/api/v1/candidates/${candidateDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteCandidate.status, `${role} delete candidate`).toBe(403);
    }

    for (const role of creators) {
      const token = tokens.get(role)!;
      const createCandidate = await request(app)
        .post("/api/v1/candidates")
        .set(authHeaders(token, org.id))
        .send({
          fullName: `Candidate by ${role}`,
          email: `candidate-${role.toLowerCase()}-${randomUUID().slice(0, 8)}@example.com`
        });
      expect(createCandidate.status, `${role} create candidate`).toBe(201);
      const updateCandidate = await request(app)
        .patch(`/api/v1/candidates/${candidateUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ headline: `Updated by ${role}` });
      expect(updateCandidate.status, `${role} update candidate`).toBe(200);
    }

    const adminDeleteCandidate = await request(app)
      .delete(`/api/v1/candidates/${candidateDelete.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(adminDeleteCandidate.status).toBe(200);

    for (const role of nonApplicationManagers) {
      const token = tokens.get(role)!;
      const createApplication = await request(app)
        .post("/api/v1/applications")
        .set(authHeaders(token, org.id))
        .send({ jobId: publishedJob.id, candidateId: candidateUpdate.id });
      expect(createApplication.status, `${role} create application`).toBe(403);
      const updateApplication = await request(app)
        .patch(`/api/v1/applications/${applicationUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ notes: "Denied note" });
      expect(updateApplication.status, `${role} update application`).toBe(403);
      const changeStage = await request(app)
        .post(`/api/v1/applications/${applicationUpdate.id}/stage`)
        .set(authHeaders(token, org.id))
        .send({ status: "SCREENING" });
      expect(changeStage.status, `${role} change application stage`).toBe(403);
      const deleteApplication = await request(app)
        .delete(`/api/v1/applications/${applicationDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteApplication.status, `${role} delete application`).toBe(403);
    }

    for (const role of ["RECRUITER", "HR"] as const) {
      const token = tokens.get(role)!;
      const deleteApplication = await request(app)
        .delete(`/api/v1/applications/${applicationDelete.id}`)
        .set(authHeaders(token, org.id));
      expect(deleteApplication.status, `${role} delete application`).toBe(403);
    }

    for (const role of creators) {
      const token = tokens.get(role)!;
      const candidate = await seedCandidate(org.id);
      const createApplication = await request(app)
        .post("/api/v1/applications")
        .set(authHeaders(token, org.id))
        .send({ jobId: publishedJob.id, candidateId: candidate.id });
      expect(createApplication.status, `${role} create application`).toBe(201);
      const updateApplication = await request(app)
        .patch(`/api/v1/applications/${applicationUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ notes: `Updated by ${role}` });
      expect(updateApplication.status, `${role} update application`).toBe(200);

      const stageCandidate = await seedCandidate(org.id);
      const stageApplication = await seedApplication(
        org.id,
        publishedJob.id,
        stageCandidate.id,
        admin.user.id,
        "APPLIED"
      );
      const changeStage = await request(app)
        .post(`/api/v1/applications/${stageApplication.id}/stage`)
        .set(authHeaders(token, org.id))
        .send({ status: "SCREENING", note: `Moved by ${role}` });
      expect(changeStage.status, `${role} change application stage`).toBe(200);
    }

    const adminDeleteApplication = await request(app)
      .delete(`/api/v1/applications/${applicationDelete.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(adminDeleteApplication.status).toBe(200);
  });

  it("restricts interview and evaluation writes while keeping assignment-scoped interviewer access", async () => {
    const { org, roles, tokens, members } = await setupRoleTenant("interviewwrites");
    const admin = members.get("ORGANIZATION_ADMIN")!;
    const interviewerMember = members.get("INTERVIEWER")!;
    const publishedJob = await seedJob(org.id, admin.user.id, "PUBLISHED");

    const managerRoles = [
      "ORGANIZATION_ADMIN",
      "RECRUITER",
      "HR",
      "HIRING_MANAGER"
    ] as const;

    for (const role of ["INTERVIEWER", "CANDIDATE"] as const) {
      const token = tokens.get(role)!;
      const candidate = await seedCandidate(org.id);
      const application = await seedApplication(
        org.id,
        publishedJob.id,
        candidate.id,
        admin.user.id,
        "SHORTLISTED"
      );
      const createInterview = await request(app)
        .post("/api/v1/interviews")
        .set(authHeaders(token, org.id))
        .send({
          applicationId: application.id,
          interviewerId: interviewerMember.user.id,
          title: "Denied Interview",
          mode: "VIDEO",
          scheduledAt: futureDate(24).toISOString(),
          durationMinutes: 60,
          timezone: "UTC"
        });
      expect(createInterview.status, `${role} create interview`).toBe(403);
    }

    for (const [index, role] of managerRoles.entries()) {
      const token = tokens.get(role)!;
      const candidate = await seedCandidate(org.id);
      const application = await seedApplication(
        org.id,
        publishedJob.id,
        candidate.id,
        admin.user.id,
        "SHORTLISTED"
      );
      const createInterview = await request(app)
        .post("/api/v1/interviews")
        .set(authHeaders(token, org.id))
        .send({
          applicationId: application.id,
          interviewerId: interviewerMember.user.id,
          title: `Interview by ${role}`,
          mode: "VIDEO",
          scheduledAt: futureDate(48 + index * 24).toISOString(),
          durationMinutes: 60,
          timezone: "UTC"
        });
      expect(createInterview.status, `${role} create interview`).toBe(201);
    }

    const scheduledApplication = await seedApplication(
      org.id,
      publishedJob.id,
      (await seedCandidate(org.id)).id,
      admin.user.id,
      "SHORTLISTED"
    );
    const interviewForUpdate = await seedInterview(
      org.id,
      scheduledApplication.id,
      admin.user.id,
      admin.user.id,
      "SCHEDULED",
      futureDate(24 * 20)
    );
    const interviewForStatus = await seedInterview(
      org.id,
      scheduledApplication.id,
      admin.user.id,
      admin.user.id,
      "SCHEDULED",
      futureDate(24 * 25)
    );

    const unassignedUpdate = await request(app)
      .patch(`/api/v1/interviews/${interviewForUpdate.id}`)
      .set(authHeaders(interviewerMember.token, org.id))
      .send({ title: "Unassigned Interviewer Update" });
    expect(unassignedUpdate.status).toBe(403);
    const candidateUpdate = await request(app)
      .patch(`/api/v1/interviews/${interviewForUpdate.id}`)
      .set(authHeaders(tokens.get("CANDIDATE")!, org.id))
      .send({ title: "Candidate Interview Update" });
    expect(candidateUpdate.status).toBe(403);

    for (const role of managerRoles) {
      const token = tokens.get(role)!;
      const updateInterview = await request(app)
        .patch(`/api/v1/interviews/${interviewForUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ title: `Updated Interview ${role}` });
      expect(updateInterview.status, `${role} update interview`).toBe(200);
    }

    const unassignedStatus = await request(app)
      .post(`/api/v1/interviews/${interviewForStatus.id}/status`)
      .set(authHeaders(interviewerMember.token, org.id))
      .send({ status: "COMPLETED" });
    expect(unassignedStatus.status).toBe(403);
    const candidateStatus = await request(app)
      .post(`/api/v1/interviews/${interviewForStatus.id}/status`)
      .set(authHeaders(tokens.get("CANDIDATE")!, org.id))
      .send({ status: "COMPLETED" });
    expect(candidateStatus.status).toBe(403);
    const recruiterStatus = await request(app)
      .post(`/api/v1/interviews/${interviewForStatus.id}/status`)
      .set(authHeaders(tokens.get("RECRUITER")!, org.id))
      .send({ status: "COMPLETED", note: "Completed by recruiter" });
    expect(recruiterStatus.status).toBe(200);

    for (const role of ["INTERVIEWER", "CANDIDATE"] as const) {
      const token = tokens.get(role)!;
      const createForm = await request(app)
        .post("/api/v1/evaluation-forms")
        .set(authHeaders(token, org.id))
        .send({
          title: "Denied Form",
          criteria: [{ name: "Coding", maxScore: 5, weight: 1 }]
        });
      expect(createForm.status, `${role} create form`).toBe(403);
    }

    const formForUpdate = await seedForm(org.id, admin.user.id);
    for (const role of ["INTERVIEWER", "CANDIDATE"] as const) {
      const updateForm = await request(app)
        .patch(`/api/v1/evaluation-forms/${formForUpdate.id}`)
        .set(authHeaders(tokens.get(role)!, org.id))
        .send({ title: "Denied Form Update" });
      expect(updateForm.status, `${role} update form`).toBe(403);
    }

    for (const role of managerRoles) {
      const token = tokens.get(role)!;
      const createForm = await request(app)
        .post("/api/v1/evaluation-forms")
        .set(authHeaders(token, org.id))
        .send({
          title: `Form by ${role}`,
          criteria: [{ name: "Coding", maxScore: 10, weight: 1 }]
        });
      expect(createForm.status, `${role} create form`).toBe(201);
      const updateForm = await request(app)
        .patch(`/api/v1/evaluation-forms/${formForUpdate.id}`)
        .set(authHeaders(token, org.id))
        .send({ title: `Updated Form ${role}` });
      expect(updateForm.status, `${role} update form`).toBe(200);
    }

    const evaluationInterview = await seedInterview(
      org.id,
      scheduledApplication.id,
      admin.user.id,
      admin.user.id,
      "COMPLETED"
    );
    const evaluationForm = await seedForm(org.id, admin.user.id);

    const unassignedEvaluation = await request(app)
      .post(`/api/v1/interviews/${evaluationInterview.id}/evaluations`)
      .set(authHeaders(interviewerMember.token, org.id))
      .send(evaluationPayload(evaluationForm));
    expect(unassignedEvaluation.status).toBe(403);

    const candidateEvaluation = await request(app)
      .post(`/api/v1/interviews/${evaluationInterview.id}/evaluations`)
      .set(authHeaders(tokens.get("CANDIDATE")!, org.id))
      .send(evaluationPayload(evaluationForm));
    expect(candidateEvaluation.status).toBe(403);

    const managerEvaluation = await request(app)
      .post(`/api/v1/interviews/${evaluationInterview.id}/evaluations`)
      .set(authHeaders(admin.token, org.id))
      .send(evaluationPayload(evaluationForm));
    expect(managerEvaluation.status).toBe(201);
  });
});

describe("cross-tenant isolation suite", () => {
  it("hides foreign tenant resources, blocks cross-tenant mutations and references, and isolates lists", async () => {
    const tenantA = await setupOrg("isolation-a");
    const tenantB = await setupOrg("isolation-b");
    const interviewerA = await addMember(tenantA.org.id, "isolation-interviewer-a", "INTERVIEWER");
    const interviewerB = await addMember(tenantB.org.id, "isolation-interviewer-b", "INTERVIEWER");

    const departmentB = await seedDepartment(tenantB.org.id, "TB");
    const teamB = await seedTeam(tenantB.org.id, departmentB.id);
    const teamMemberB = await prisma.teamMember.create({
      data: { teamId: teamB.id, userId: interviewerB.user.id }
    });
    const invitationB = await seedInvitation(tenantB.org.id, tenantB.admin.user.id);
    const jobB = await seedJob(tenantB.org.id, tenantB.admin.user.id, "PUBLISHED");
    const candidateB = await seedCandidate(tenantB.org.id);
    const resumeB = await prisma.resume.create({
      data: {
        candidateId: candidateB.id,
        uploadedById: tenantB.admin.user.id,
        storageKey: `isolation-key-${randomUUID()}`,
        originalName: "cv.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        checksumSha256: "a".repeat(64)
      }
    });
    const applicationB = await seedApplication(
      tenantB.org.id,
      jobB.id,
      candidateB.id,
      tenantB.admin.user.id,
      "SHORTLISTED"
    );
    const interviewB = await seedInterview(
      tenantB.org.id,
      applicationB.id,
      interviewerB.user.id,
      tenantB.admin.user.id,
      "COMPLETED"
    );
    const formB = await seedForm(tenantB.org.id, tenantB.admin.user.id);
    const criterionB = formB.criteria[0]!;
    const evaluationB = await seedEvaluation(
      tenantB.org.id,
      interviewB.id,
      formB.id,
      tenantB.admin.user.id
    );

    const departmentA = await seedDepartment(tenantA.org.id, "TA");
    const teamA = await seedTeam(tenantA.org.id, departmentA.id);
    const invitationA = await seedInvitation(tenantA.org.id, tenantA.admin.user.id);
    const jobA = await seedJob(tenantA.org.id, tenantA.admin.user.id, "PUBLISHED");
    const candidateA = await seedCandidate(tenantA.org.id);
    const applicationA = await seedApplication(
      tenantA.org.id,
      jobA.id,
      candidateA.id,
      tenantA.admin.user.id,
      "SHORTLISTED"
    );
    const interviewA = await seedInterview(
      tenantA.org.id,
      applicationA.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "COMPLETED"
    );
    const scheduledInterviewA = await seedInterview(
      tenantA.org.id,
      applicationA.id,
      interviewerA.user.id,
      tenantA.admin.user.id,
      "SCHEDULED",
      futureDate(24 * 40)
    );
    const formA = await seedForm(tenantA.org.id, tenantA.admin.user.id);
    const criterionA = formA.criteria[0]!;
    await seedEvaluation(tenantA.org.id, interviewA.id, formA.id, interviewerA.user.id);

    const headersA = authHeaders(tenantA.admin.token, tenantA.org.id);

    const foreignRequests: Array<[string, string, Record<string, unknown> | undefined]> = [
      ["get", `/api/v1/departments/${departmentB.id}`, undefined],
      ["patch", `/api/v1/departments/${departmentB.id}`, { name: "Hijacked" }],
      ["delete", `/api/v1/departments/${departmentB.id}`, undefined],
      ["get", `/api/v1/departments/${departmentB.id}/members`, undefined],
      ["get", `/api/v1/teams/${teamB.id}`, undefined],
      ["patch", `/api/v1/teams/${teamB.id}`, { name: "Hijacked" }],
      ["delete", `/api/v1/teams/${teamB.id}`, undefined],
      ["post", `/api/v1/teams/${teamB.id}/members`, { userId: interviewerA.user.id }],
      ["delete", `/api/v1/teams/${teamB.id}/members/${teamMemberB.id}`, undefined],
      ["get", `/api/v1/invitations/${invitationB.id}`, undefined],
      ["post", `/api/v1/invitations/${invitationB.id}/resend`, undefined],
      ["patch", `/api/v1/invitations/${invitationB.id}/cancel`, undefined],
      ["get", `/api/v1/jobs/${jobB.id}`, undefined],
      ["patch", `/api/v1/jobs/${jobB.id}`, { title: "Hijacked" }],
      ["delete", `/api/v1/jobs/${jobB.id}`, undefined],
      ["get", `/api/v1/jobs/${jobB.id}/history`, undefined],
      ["post", `/api/v1/jobs/${jobB.id}/publish`, {}],
      ["get", `/api/v1/candidates/${candidateB.id}`, undefined],
      ["patch", `/api/v1/candidates/${candidateB.id}`, { fullName: "Hijacked" }],
      ["delete", `/api/v1/candidates/${candidateB.id}`, undefined],
      [
        "get",
        `/api/v1/candidates/${candidateB.id}/resumes/${resumeB.id}/download`,
        undefined
      ],
      ["get", `/api/v1/applications/${applicationB.id}`, undefined],
      ["patch", `/api/v1/applications/${applicationB.id}`, { notes: "Hijacked" }],
      ["post", `/api/v1/applications/${applicationB.id}/stage`, { status: "INTERVIEW" }],
      ["delete", `/api/v1/applications/${applicationB.id}`, undefined],
      ["get", `/api/v1/applications/pipeline?jobId=${jobB.id}`, undefined],
      ["get", `/api/v1/interviews/${interviewB.id}`, undefined],
      ["patch", `/api/v1/interviews/${interviewB.id}`, { title: "Hijacked" }],
      ["post", `/api/v1/interviews/${interviewB.id}/status`, { status: "CANCELLED" }],
      ["get", `/api/v1/interviews/${interviewB.id}/evaluations`, undefined],
      [
        "post",
        `/api/v1/interviews/${interviewB.id}/evaluations`,
        {
          formId: formB.id,
          recommendation: "HIRE",
          overallRating: 4,
          scores: [{ criterionId: criterionB.id, score: 3 }]
        }
      ],
      ["get", `/api/v1/evaluations/${evaluationB.id}`, undefined],
      ["get", `/api/v1/evaluation-forms/${formB.id}`, undefined],
      ["patch", `/api/v1/evaluation-forms/${formB.id}`, { title: "Hijacked" }],
      ["get", `/api/v1/dashboard/funnel?jobId=${jobB.id}`, undefined],
      ["get", `/api/v1/dashboard/time-in-stage?jobId=${jobB.id}`, undefined]
    ];

    for (const [method, path, body] of foreignRequests) {
      const caller = request(app)[method as "get" | "post" | "patch" | "delete"](path).set(
        headersA
      );
      if (body) caller.send(body);
      const response = await caller;
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(404);
    }

    const storedDepartmentB = await prisma.department.findUniqueOrThrow({
      where: { id: departmentB.id }
    });
    expect(storedDepartmentB.name).toBe(departmentB.name);
    expect(storedDepartmentB.status).toBe("ACTIVE");
    const storedTeamB = await prisma.team.findUniqueOrThrow({ where: { id: teamB.id } });
    expect(storedTeamB.name).toBe(teamB.name);
    expect(storedTeamB.status).toBe("ACTIVE");
    const storedInvitationB = await prisma.organizationInvitation.findUniqueOrThrow({
      where: { id: invitationB.id }
    });
    expect(storedInvitationB.status).toBe("PENDING");
    const storedJobB = await prisma.job.findUniqueOrThrow({ where: { id: jobB.id } });
    expect(storedJobB.title).toBe(jobB.title);
    const storedCandidateB = await prisma.candidateProfile.findUniqueOrThrow({
      where: { id: candidateB.id }
    });
    expect(storedCandidateB.fullName).toBe(candidateB.fullName);
    const storedApplicationB = await prisma.application.findUniqueOrThrow({
      where: { id: applicationB.id }
    });
    expect(storedApplicationB.status).toBe("SHORTLISTED");
    expect(storedApplicationB.notes).toBeNull();
    const storedInterviewB = await prisma.interview.findUniqueOrThrow({
      where: { id: interviewB.id }
    });
    expect(storedInterviewB.status).toBe("COMPLETED");
    const storedFormB = await prisma.evaluationForm.findUniqueOrThrow({
      where: { id: formB.id }
    });
    expect(storedFormB.title).toBe(formB.title);

    const listChecks: Array<[string, string, string]> = [
      ["/api/v1/departments?limit=100", departmentA.id, departmentB.id],
      ["/api/v1/teams?limit=100", teamA.id, teamB.id],
      ["/api/v1/invitations?limit=100", invitationA.id, invitationB.id],
      ["/api/v1/jobs?limit=100", jobA.id, jobB.id],
      ["/api/v1/candidates?limit=100", candidateA.id, candidateB.id],
      ["/api/v1/applications?limit=100", applicationA.id, applicationB.id],
      ["/api/v1/interviews?limit=100", interviewA.id, interviewB.id],
      ["/api/v1/evaluation-forms?limit=100", formA.id, formB.id]
    ];
    for (const [path, aId, bId] of listChecks) {
      const listForA = await request(app).get(path).set(headersA);
      expect(listForA.status, `tenant A list ${path}`).toBe(200);
      const idsForA = (listForA.body.data.items as Array<{ id: string }>).map((item) => item.id);
      expect(idsForA, `tenant A list ${path} contains own`).toContain(aId);
      expect(idsForA, `tenant A list ${path} excludes foreign`).not.toContain(bId);

      const listForB = await request(app)
        .get(path)
        .set(authHeaders(tenantB.admin.token, tenantB.org.id));
      expect(listForB.status, `tenant B list ${path}`).toBe(200);
      const idsForB = (listForB.body.data.items as Array<{ id: string }>).map((item) => item.id);
      expect(idsForB, `tenant B list ${path} contains own`).toContain(bId);
      expect(idsForB, `tenant B list ${path} excludes foreign`).not.toContain(aId);
    }

    const crossReferenceRequests: Array<[string, string, Record<string, unknown>]> = [
      [
        "post",
        "/api/v1/departments",
        { name: "Cross Department", code: "CROSS1", departmentHeadId: interviewerB.user.id }
      ],
      ["post", "/api/v1/teams", { name: "Cross Team", departmentId: departmentB.id }],
      ["post", "/api/v1/teams", { name: "Cross Lead", teamLeadId: interviewerB.user.id }],
      [
        "post",
        `/api/v1/teams/${teamA.id}/members`,
        { userId: interviewerB.user.id }
      ],
      [
        "post",
        "/api/v1/invitations",
        { email: "cross-dept@example.com", role: "RECRUITER", departmentId: departmentB.id }
      ],
      [
        "post",
        "/api/v1/invitations",
        { email: "cross-team@example.com", role: "RECRUITER", teamId: teamB.id }
      ],
      ["post", "/api/v1/jobs", jobPayload({ departmentId: departmentB.id })],
      ["post", "/api/v1/jobs", jobPayload({ hiringManagerId: interviewerB.user.id })],
      [
        "post",
        "/api/v1/applications",
        { jobId: jobB.id, candidateId: candidateA.id }
      ],
      [
        "post",
        "/api/v1/applications",
        { jobId: jobA.id, candidateId: candidateB.id }
      ],
      [
        "post",
        "/api/v1/interviews",
        {
          applicationId: applicationB.id,
          interviewerId: interviewerA.user.id,
          title: "Cross Application Interview",
          mode: "VIDEO",
          scheduledAt: futureDate(24).toISOString(),
          durationMinutes: 60,
          timezone: "UTC"
        }
      ],
      [
        "post",
        "/api/v1/interviews",
        {
          applicationId: applicationA.id,
          interviewerId: interviewerB.user.id,
          title: "Cross Interviewer Interview",
          mode: "VIDEO",
          scheduledAt: futureDate(24).toISOString(),
          durationMinutes: 60,
          timezone: "UTC"
        }
      ],
      [
        "patch",
        `/api/v1/interviews/${scheduledInterviewA.id}`,
        { interviewerId: interviewerB.user.id }
      ],
      [
        "post",
        `/api/v1/interviews/${interviewA.id}/evaluations`,
        {
          formId: formB.id,
          recommendation: "HIRE",
          overallRating: 4,
          scores: [{ criterionId: criterionB.id, score: 3 }]
        }
      ],
      ["post", "/api/v1/evaluation-forms", {
        title: "Cross Form",
        jobId: jobB.id,
        criteria: [{ name: "Coding", maxScore: 5, weight: 1 }]
      }]
    ];

    for (const [method, path, body] of crossReferenceRequests) {
      const caller = request(app)[method as "post" | "patch"](path).set(headersA).send(body);
      const response = await caller;
      expect(response.status, `${method.toUpperCase()} ${path} body=${JSON.stringify(body)}`).toBe(409);
    }

    const ownEvaluation = await prisma.interviewEvaluation.findFirstOrThrow({
      where: { organizationId: tenantA.org.id, interviewId: interviewA.id }
    });
    expect(ownEvaluation.organizationId).toBe(tenantA.org.id);
    expect((await prisma.organizationInvitation.findUniqueOrThrow({ where: { id: invitationA.id } })).organizationId).toBe(
      tenantA.org.id
    );
    expect(criterionA.id).toBeTruthy();
  });

  it("binds invitation tokens to the invited email and blocks acceptance for deleted organizations", async () => {
    const tenant = await setupOrg("invite-bound");
    const suffix = randomUUID().slice(0, 8);
    const invitee = await createUserWithEmail(`invitee-${suffix}@example.com`, "CANDIDATE");
    const other = await createUserWithEmail(`other-${suffix}@example.com`, "CANDIDATE");

    const inviteToken = `invite-${randomUUID()}-${randomUUID()}`;
    const invitation = await prisma.organizationInvitation.create({
      data: {
        organizationId: tenant.org.id,
        invitedById: tenant.admin.user.id,
        email: invitee.user.email,
        role: "RECRUITER",
        tokenHash: hashToken(inviteToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });

    const wrongUserAccept = await request(app)
      .post("/api/v1/invitations/accept")
      .set(authHeaders(other.token))
      .send({ token: inviteToken });
    expect(wrongUserAccept.status).toBe(403);
    const stillPending = await prisma.organizationInvitation.findUniqueOrThrow({
      where: { id: invitation.id }
    });
    expect(stillPending.status).toBe("PENDING");
    expect(
      await prisma.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId: tenant.org.id, userId: other.user.id } }
      })
    ).toBeNull();

    const invalidToken = await request(app)
      .post("/api/v1/invitations/accept")
      .set(authHeaders(invitee.token))
      .send({ token: `invalid-${randomUUID()}-${randomUUID()}` });
    expect(invalidToken.status).toBe(401);

    const accepted = await request(app)
      .post("/api/v1/invitations/accept")
      .set(authHeaders(invitee.token))
      .send({ token: inviteToken });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.invitation).toMatchObject({
      status: "ACCEPTED",
      acceptedUserId: invitee.user.id,
      role: "RECRUITER"
    });
    const acceptedMembership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId: tenant.org.id, userId: invitee.user.id }
      }
    });
    expect(acceptedMembership?.role).toBe("RECRUITER");

    const acceptedMemberAccess = await request(app)
      .get("/api/v1/departments")
      .set(authHeaders(invitee.token, tenant.org.id));
    expect(acceptedMemberAccess.status).toBe(200);

    const replay = await request(app)
      .post("/api/v1/invitations/accept")
      .set(authHeaders(invitee.token))
      .send({ token: inviteToken });
    expect(replay.status).toBe(409);

    const rejectInviteToken = `reject-${randomUUID()}-${randomUUID()}`;
    const rejectInvitation = await prisma.organizationInvitation.create({
      data: {
        organizationId: tenant.org.id,
        invitedById: tenant.admin.user.id,
        email: other.user.email,
        role: "INTERVIEWER",
        tokenHash: hashToken(rejectInviteToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });
    const wrongUserReject = await request(app)
      .post("/api/v1/invitations/reject")
      .set(authHeaders(invitee.token))
      .send({ token: rejectInviteToken });
    expect(wrongUserReject.status).toBe(403);
    const rejected = await request(app)
      .post("/api/v1/invitations/reject")
      .set(authHeaders(other.token))
      .send({ token: rejectInviteToken });
    expect(rejected.status).toBe(200);
    expect(
      (await prisma.organizationInvitation.findUniqueOrThrow({ where: { id: rejectInvitation.id } }))
        .status
    ).toBe("REJECTED");
    expect(
      await prisma.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId: tenant.org.id, userId: other.user.id } }
      })
    ).toBeNull();

    const deletedTenant = await setupOrg("invite-deleted");
    await prisma.organization.update({
      where: { id: deletedTenant.org.id },
      data: { status: "DELETED", deletedAt: new Date() }
    });
    const lateInvitee = await createUserWithEmail(
      `late-${randomUUID().slice(0, 8)}@example.com`,
      "CANDIDATE"
    );
    const deletedInviteToken = `deleted-${randomUUID()}-${randomUUID()}`;
    await prisma.organizationInvitation.create({
      data: {
        organizationId: deletedTenant.org.id,
        invitedById: deletedTenant.admin.user.id,
        email: lateInvitee.user.email,
        role: "INTERVIEWER",
        tokenHash: hashToken(deletedInviteToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });
    const deletedOrgAccept = await request(app)
      .post("/api/v1/invitations/accept")
      .set(authHeaders(lateInvitee.token))
      .send({ token: deletedInviteToken });
    expect(deletedOrgAccept.status).toBe(409);
    expect(
      await prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: deletedTenant.org.id,
            userId: lateInvitee.user.id
          }
        }
      })
    ).toBeNull();
  });
});
