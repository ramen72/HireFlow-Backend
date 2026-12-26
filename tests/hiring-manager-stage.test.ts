import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import type { Role } from "../src/types/index.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000101";

type OrgRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

async function createUser(prefix: string, role: Role) {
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

async function seedJob(
  organizationId: string,
  createdById: string,
  hiringManagerId: string | null
) {
  const suffix = randomUUID().slice(0, 12);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      hiringManagerId,
      title: "Hiring Manager Role",
      slug: `hm-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Role assigned to a hiring manager.",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status: "PUBLISHED",
      publishedAt: new Date(),
      salaryCurrency: "USD",
      salaryPeriod: "YEAR"
    }
  });
}

async function seedApplication(
  organizationId: string,
  jobId: string,
  createdById: string
) {
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: "HM Candidate",
      email: `hm-candidate-${randomUUID().slice(0, 8)}@example.com`
    }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  const application = await prisma.application.create({
    data: {
      organizationId,
      jobId,
      candidateId: candidate.id,
      createdById,
      status: "APPLIED"
    }
  });
  await prisma.applicationStatusHistory.create({
    data: {
      organizationId,
      applicationId: application.id,
      fromStatus: null,
      toStatus: "APPLIED",
      changedById: createdById,
      note: null
    }
  });
  return { application, candidate };
}

function authHeaders(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("hiring manager stage permissions", () => {
  it("allows an assigned hiring manager to change stages while preserving write and assignment boundaries", async () => {
    const { admin, org } = await setupOrg("hm-stage");
    const hiringManager = await addMember(org.id, "hm-stage-assigned", "HIRING_MANAGER");
    const otherHiringManager = await addMember(org.id, "hm-stage-other", "HIRING_MANAGER");
    const recruiter = await addMember(org.id, "hm-stage-recruiter", "RECRUITER");
    const assignedJob = await seedJob(org.id, admin.user.id, hiringManager.user.id);
    const otherJob = await seedJob(org.id, admin.user.id, otherHiringManager.user.id);
    const unassignedJob = await seedJob(org.id, admin.user.id, null);
    const assignedApp = await seedApplication(org.id, assignedJob.id, admin.user.id);
    const otherApp = await seedApplication(org.id, otherJob.id, admin.user.id);
    const unassignedApp = await seedApplication(org.id, unassignedJob.id, admin.user.id);

    const hmCreate = await request(app)
      .post("/api/v1/applications")
      .set(authHeaders(hiringManager.token, org.id))
      .send({ jobId: assignedJob.id, candidateId: assignedApp.candidate.id });
    expect(hmCreate.status).toBe(403);

    const hmUpdate = await request(app)
      .patch(`/api/v1/applications/${assignedApp.application.id}`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({ notes: "Hiring manager note" });
    expect(hmUpdate.status).toBe(403);

    const hmDelete = await request(app)
      .delete(`/api/v1/applications/${assignedApp.application.id}`)
      .set(authHeaders(hiringManager.token, org.id));
    expect(hmDelete.status).toBe(403);

    const screening = await request(app)
      .post(`/api/v1/applications/${assignedApp.application.id}/stage`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({ status: "SCREENING", note: "Hiring manager screening move" });
    expect(screening.status).toBe(200);
    expect(screening.body.data.application).toMatchObject({ status: "SCREENING" });

    const shortlisted = await request(app)
      .post(`/api/v1/applications/${assignedApp.application.id}/stage`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({ status: "SHORTLISTED", note: "Advance after screening" });
    expect(shortlisted.status).toBe(200);
    expect(shortlisted.body.data.application).toMatchObject({ status: "SHORTLISTED" });

    const history = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: assignedApp.application.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history.map((row) => row.toStatus)).toEqual(["APPLIED", "SCREENING", "SHORTLISTED"]);
    expect(history[1]).toMatchObject({
      changedById: hiringManager.user.id,
      fromStatus: "APPLIED",
      toStatus: "SCREENING",
      note: "Hiring manager screening move"
    });
    expect(history[2]).toMatchObject({
      changedById: hiringManager.user.id,
      fromStatus: "SCREENING",
      toStatus: "SHORTLISTED"
    });

    const notifications = await prisma.notification.findMany({
      where: {
        organizationId: org.id,
        type: "APPLICATION_STAGE_CHANGED",
        recipientEmail: assignedApp.candidate.email
      }
    });
    expect(notifications).toHaveLength(2);
    expect(notifications.some((item) => item.subject.includes("SHORTLISTED"))).toBe(true);

    const otherJobAttempt = await request(app)
      .post(`/api/v1/applications/${otherApp.application.id}/stage`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({ status: "SCREENING" });
    expect(otherJobAttempt.status).toBe(403);

    const unassignedJobAttempt = await request(app)
      .post(`/api/v1/applications/${unassignedApp.application.id}/stage`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({ status: "SCREENING" });
    expect(unassignedJobAttempt.status).toBe(403);

    const untouchedOther = await prisma.application.findUniqueOrThrow({
      where: { id: otherApp.application.id }
    });
    expect(untouchedOther.status).toBe("APPLIED");
    const untouchedUnassigned = await prisma.application.findUniqueOrThrow({
      where: { id: unassignedApp.application.id }
    });
    expect(untouchedUnassigned.status).toBe("APPLIED");

    // Recruiters remain unrestricted by job assignment.
    const recruiterMove = await request(app)
      .post(`/api/v1/applications/${otherApp.application.id}/stage`)
      .set(authHeaders(recruiter.token, org.id))
      .send({ status: "SCREENING" });
    expect(recruiterMove.status).toBe(200);

    // A hiring manager assigned to the job can also reject with a structured reason.
    const rejectAttempt = await request(app)
      .post(`/api/v1/applications/${assignedApp.application.id}/stage`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({
        status: "REJECTED",
        rejectionReason: "SKILL_MISMATCH",
        rejectionNote: "Panel feedback"
      });
    expect(rejectAttempt.status).toBe(200);
    expect(rejectAttempt.body.data.application).toMatchObject({
      status: "REJECTED",
      rejectionReason: "SKILL_MISMATCH",
      rejectionNote: "Panel feedback"
    });
  });

  it("isolates hiring manager stage access across tenants", async () => {
    const orgA = await setupOrg("hm-isolation-a");
    const orgB = await setupOrg("hm-isolation-b");
    const hmA = await addMember(orgA.org.id, "hm-isolation-hm-a", "HIRING_MANAGER");
    const hmB = await addMember(orgB.org.id, "hm-isolation-hm-b", "HIRING_MANAGER");
    const jobA = await seedJob(orgA.org.id, orgA.admin.user.id, hmA.user.id);
    const jobB = await seedJob(orgB.org.id, orgB.admin.user.id, hmB.user.id);
    const appA = await seedApplication(orgA.org.id, jobA.id, orgA.admin.user.id);
    const appB = await seedApplication(orgB.org.id, jobB.id, orgB.admin.user.id);

    const crossAtoB = await request(app)
      .post(`/api/v1/applications/${appB.application.id}/stage`)
      .set(authHeaders(hmA.token, orgA.org.id))
      .send({ status: "SCREENING" });
    expect(crossAtoB.status).toBe(404);

    const crossBtoA = await request(app)
      .post(`/api/v1/applications/${appA.application.id}/stage`)
      .set(authHeaders(hmB.token, orgB.org.id))
      .send({ status: "SCREENING" });
    expect(crossBtoA.status).toBe(404);

    const untouchedA = await prisma.application.findUniqueOrThrow({
      where: { id: appA.application.id }
    });
    const untouchedB = await prisma.application.findUniqueOrThrow({
      where: { id: appB.application.id }
    });
    expect(untouchedA.status).toBe("APPLIED");
    expect(untouchedB.status).toBe("APPLIED");
    expect(
      await prisma.applicationStatusHistory.count({
        where: { applicationId: { in: [appA.application.id, appB.application.id] } }
      })
    ).toBe(2);

    // Each hiring manager can still stage their own tenant's assigned application.
    const ownA = await request(app)
      .post(`/api/v1/applications/${appA.application.id}/stage`)
      .set(authHeaders(hmA.token, orgA.org.id))
      .send({ status: "SCREENING" });
    expect(ownA.status).toBe(200);
    const ownB = await request(app)
      .post(`/api/v1/applications/${appB.application.id}/stage`)
      .set(authHeaders(hmB.token, orgB.org.id))
      .send({ status: "SCREENING" });
    expect(ownB.status).toBe(200);
  });
});
