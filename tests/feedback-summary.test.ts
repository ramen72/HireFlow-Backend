import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import type { Role } from "../src/types/index.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000100";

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

function futureDate(hoursFromNow: number) {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
}

function authHeaders(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

async function seedJob(organizationId: string, createdById: string) {
  const suffix = randomUUID().slice(0, 12);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Feedback Engineer",
      slug: `feedback-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build feedback summaries.",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status: "PUBLISHED",
      publishedAt: new Date()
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
      fullName: "Feedback Candidate",
      email: `feedback-candidate-${randomUUID().slice(0, 8)}@example.com`
    }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  return prisma.application.create({
    data: { organizationId, jobId, candidateId: candidate.id, createdById, status: "SHORTLISTED" }
  });
}

async function createCompletedInterview(
  token: string,
  organizationId: string,
  applicationId: string,
  interviewerId: string,
  panelistIds: string[]
) {
  const created = await request(app)
    .post("/api/v1/interviews")
    .set(authHeaders(token, organizationId))
    .send({
      applicationId,
      interviewerId,
      ...(panelistIds.length > 0 ? { panelistIds } : {}),
      title: "Feedback Panel",
      mode: "VIDEO",
      scheduledAt: futureDate(24).toISOString(),
      durationMinutes: 60,
      timezone: "UTC"
    });
  expect(created.status).toBe(201);
  const interviewId = created.body.data.interview.id as string;
  const completed = await request(app)
    .post(`/api/v1/interviews/${interviewId}/status`)
    .set(authHeaders(token, organizationId))
    .send({ status: "COMPLETED", note: "Panel finished" });
  expect(completed.status).toBe(200);
  return interviewId;
}

async function createForm(token: string, organizationId: string, jobId: string) {
  const created = await request(app)
    .post("/api/v1/evaluation-forms")
    .set(authHeaders(token, organizationId))
    .send({
      title: "Technical Feedback",
      jobId,
      criteria: [
        { name: "Coding", maxScore: 10, weight: 3 },
        { name: "Communication", maxScore: 5, weight: 1 }
      ]
    });
  expect(created.status).toBe(201);
  return created.body.data.form as {
    id: string;
    criteria: Array<{ id: string; name: string; maxScore: number; weight: number }>;
  };
}

describe("per-interview feedback summary", () => {
  it("returns an empty summary, aggregates multi-evaluator feedback, and tracks panel submission progress", async () => {
    const { admin, org } = await setupOrg("feedback");
    const hiringManager = await addMember(org.id, "feedback-hm", "HIRING_MANAGER");
    const interviewer1 = await addMember(org.id, "feedback-int1", "INTERVIEWER");
    const interviewer2 = await addMember(org.id, "feedback-int2", "INTERVIEWER");
    const unassignedInterviewer = await addMember(org.id, "feedback-int3", "INTERVIEWER");
    const job = await seedJob(org.id, admin.user.id);
    const application = await seedApplication(org.id, job.id, admin.user.id);
    const form = await createForm(admin.token, org.id, job.id);
    const coding = form.criteria.find((criterion) => criterion.name === "Coding")!;
    const communication = form.criteria.find((criterion) => criterion.name === "Communication")!;

    const interviewId = await createCompletedInterview(
      admin.token,
      org.id,
      application.id,
      interviewer1.user.id,
      [interviewer2.user.id]
    );

    const empty = await request(app)
      .get(`/api/v1/interviews/${interviewId}/evaluations/summary`)
      .set(authHeaders(admin.token, org.id));
    expect(empty.status).toBe(200);
    expect(empty.body.data.summary).toMatchObject({
      interview: {
        id: interviewId,
        title: "Feedback Panel",
        status: "COMPLETED",
        application: { id: application.id, job: { id: job.id, title: "Feedback Engineer" } }
      },
      evaluationCount: 0,
      averageOverallRating: null,
      consensusRecommendation: null,
      recommendationCounts: {
        STRONG_HIRE: 0,
        HIRE: 0,
        MAYBE: 0,
        NO_HIRE: 0,
        STRONG_NO_HIRE: 0
      },
      criteria: [],
      panel: { total: 2, submitted: 0, pending: 2 }
    });
    expect(empty.body.data.summary.panel.members).toHaveLength(2);
    expect(
      empty.body.data.summary.panel.members.every(
        (member: { submitted: boolean; evaluationId: string | null }) =>
          member.submitted === false && member.evaluationId === null
      )
    ).toBe(true);

    const nonPanelistEval = await request(app)
      .post(`/api/v1/interviews/${interviewId}/evaluations`)
      .set(authHeaders(unassignedInterviewer.token, org.id))
      .send({
        formId: form.id,
        recommendation: "HIRE",
        overallRating: 4,
        scores: [
          { criterionId: coding.id, score: 8 },
          { criterionId: communication.id, score: 4 }
        ]
      });
    expect(nonPanelistEval.status).toBe(403);

    const firstEval = await request(app)
      .post(`/api/v1/interviews/${interviewId}/evaluations`)
      .set(authHeaders(interviewer1.token, org.id))
      .send({
        formId: form.id,
        recommendation: "STRONG_HIRE",
        overallRating: 5,
        strengths: "Great code",
        scores: [
          { criterionId: coding.id, score: 9, comment: "Clean" },
          { criterionId: communication.id, score: 4 }
        ]
      });
    expect(firstEval.status).toBe(201);

    const panelEval = await request(app)
      .post(`/api/v1/interviews/${interviewId}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        formId: form.id,
        recommendation: "HIRE",
        overallRating: 4,
        scores: [
          { criterionId: coding.id, score: 7 },
          { criterionId: communication.id, score: 5 }
        ]
      });
    expect(panelEval.status).toBe(201);
    const panelEvalId = panelEval.body.data.evaluation.id as string;

    const tied = await request(app)
      .get(`/api/v1/interviews/${interviewId}/evaluations/summary`)
      .set(authHeaders(interviewer2.token, org.id));
    expect(tied.status).toBe(200);
    expect(tied.body.data.summary).toMatchObject({
      evaluationCount: 2,
      averageOverallRating: 4.5,
      consensusRecommendation: null,
      recommendationCounts: { STRONG_HIRE: 1, HIRE: 1, MAYBE: 0, NO_HIRE: 0, STRONG_NO_HIRE: 0 },
      panel: { total: 2, submitted: 2, pending: 0 }
    });

    const managerEval = await request(app)
      .post(`/api/v1/interviews/${interviewId}/evaluations`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({
        formId: form.id,
        recommendation: "STRONG_HIRE",
        overallRating: 5,
        scores: [
          { criterionId: coding.id, score: 8 },
          { criterionId: communication.id, score: 3 }
        ]
      });
    expect(managerEval.status).toBe(201);
    const managerEvalId = managerEval.body.data.evaluation.id as string;

    const summary = await request(app)
      .get(`/api/v1/interviews/${interviewId}/evaluations/summary`)
      .set(authHeaders(admin.token, org.id));
    expect(summary.status).toBe(200);
    const body = summary.body.data.summary;
    expect(body).toMatchObject({
      evaluationCount: 3,
      averageOverallRating: 4.67,
      consensusRecommendation: "STRONG_HIRE",
      recommendationCounts: { STRONG_HIRE: 2, HIRE: 1, MAYBE: 0, NO_HIRE: 0, STRONG_NO_HIRE: 0 },
      panel: { total: 2, submitted: 2, pending: 0 }
    });
    expect(body.interview).toMatchObject({
      id: interviewId,
      organizationId: org.id,
      interviewer: { id: interviewer1.user.id },
      application: {
        candidate: { fullName: "Feedback Candidate" },
        job: { id: job.id, title: "Feedback Engineer" }
      }
    });
    expect(body.criteria).toEqual([
      {
        criterionId: coding.id,
        criterionName: "Coding",
        formId: form.id,
        formTitle: "Technical Feedback",
        maxScore: 10,
        weight: 3,
        scoreCount: 3,
        averageScore: 8,
        highestScore: 9,
        lowestScore: 7,
        averagePercent: 80
      },
      {
        criterionId: communication.id,
        criterionName: "Communication",
        formId: form.id,
        formTitle: "Technical Feedback",
        maxScore: 5,
        weight: 1,
        scoreCount: 3,
        averageScore: 4,
        highestScore: 5,
        lowestScore: 3,
        averagePercent: 80
      }
    ]);

    const panelMembers = body.panel.members as Array<{
      userId: string;
      submitted: boolean;
      evaluationId: string | null;
      recommendation: string | null;
    }>;
    expect(panelMembers.map((member) => member.userId).sort()).toEqual(
      [interviewer1.user.id, interviewer2.user.id].sort()
    );
    expect(panelMembers.find((member) => member.userId === interviewer2.user.id)).toMatchObject({
      submitted: true,
      evaluationId: panelEvalId,
      recommendation: "HIRE"
    });
    expect(panelMembers.find((member) => member.userId === interviewer1.user.id)).toMatchObject({
      submitted: true
    });
    // The manager evaluation contributes to aggregates but is not a panel seat.
    expect(panelMembers.some((member) => member.userId === hiringManager.user.id)).toBe(false);
    expect(managerEvalId).toBeTruthy();

    // Summary is updated for an evaluator who has not submitted yet (panel still pending).
    const secondInterviewId = await createCompletedInterview(
      admin.token,
      org.id,
      application.id,
      interviewer1.user.id,
      [interviewer2.user.id]
    );
    const pendingSummary = await request(app)
      .get(`/api/v1/interviews/${secondInterviewId}/evaluations/summary`)
      .set(authHeaders(admin.token, org.id));
    expect(pendingSummary.status).toBe(200);
    expect(pendingSummary.body.data.summary.panel).toMatchObject({
      total: 2,
      submitted: 0,
      pending: 2
    });
  });

  it("enforces viewer RBAC and hides foreign-tenant interviews from summaries and panel evaluations", async () => {
    const { admin, org } = await setupOrg("feedback-rbac");
    const candidateMember = await addMember(org.id, "feedback-rbac-cand", "CANDIDATE");
    const interviewer = await addMember(org.id, "feedback-rbac-int", "INTERVIEWER");
    const foreign = await setupOrg("feedback-rbac-foreign");
    const foreignInterviewer = await addMember(
      foreign.org.id,
      "feedback-rbac-foreign-int",
      "INTERVIEWER"
    );
    const job = await seedJob(org.id, admin.user.id);
    const application = await seedApplication(org.id, job.id, admin.user.id);
    const form = await createForm(admin.token, org.id, job.id);
    const interviewId = await createCompletedInterview(
      admin.token,
      org.id,
      application.id,
      interviewer.user.id,
      []
    );

    const unauthenticated = await request(app).get(
      `/api/v1/interviews/${interviewId}/evaluations/summary`
    );
    expect(unauthenticated.status).toBe(401);

    const candidateAttempt = await request(app)
      .get(`/api/v1/interviews/${interviewId}/evaluations/summary`)
      .set(authHeaders(candidateMember.token, org.id));
    expect(candidateAttempt.status).toBe(403);

    const foreignSummary = await request(app)
      .get(`/api/v1/interviews/${interviewId}/evaluations/summary`)
      .set(authHeaders(foreign.admin.token, foreign.org.id));
    expect(foreignSummary.status).toBe(404);

    const missingInterview = await request(app)
      .get(`/api/v1/interviews/${randomUUID()}/evaluations/summary`)
      .set(authHeaders(admin.token, org.id));
    expect(missingInterview.status).toBe(404);

    const foreignEvaluation = await request(app)
      .post(`/api/v1/interviews/${interviewId}/evaluations`)
      .set(authHeaders(foreignInterviewer.token, foreign.org.id))
      .send({
        formId: form.id,
        recommendation: "HIRE",
        overallRating: 4,
        scores: form.criteria.map((criterion) => ({
          criterionId: criterion.id,
          score: Math.min(4, criterion.maxScore)
        }))
      });
    expect(foreignEvaluation.status).toBe(404);

    // Legacy interviews without panel rows fall back to the primary interviewer.
    const legacyInterview = await prisma.interview.create({
      data: {
        organizationId: org.id,
        applicationId: application.id,
        interviewerId: interviewer.user.id,
        createdById: admin.user.id,
        title: "Legacy Interview",
        scheduledAt: futureDate(12),
        status: "COMPLETED",
        completedAt: new Date()
      }
    });
    const legacySummary = await request(app)
      .get(`/api/v1/interviews/${legacyInterview.id}/evaluations/summary`)
      .set(authHeaders(admin.token, org.id));
    expect(legacySummary.status).toBe(200);
    expect(legacySummary.body.data.summary.panel.total).toBe(1);
    expect(legacySummary.body.data.summary.panel.members[0].userId).toBe(interviewer.user.id);
  });
});
