import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import {
  createInterviewSchema,
  updateInterviewSchema,
  changeInterviewStatusSchema
} from "../src/modules/interview/interview.validation.js";
import {
  createEvaluationFormSchema,
  submitEvaluationSchema
} from "../src/modules/evaluation/evaluation.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000099";

type OrgRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

function futureDate(hoursFromNow: number) {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
}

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
    data: { name: `${prefix} Org`, slug: `${prefix}-org-${randomUUID().slice(0, 8)}`, createdById: admin.user.id }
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

async function addUserToOrg(organizationId: string, user: { id: string }, role: OrgRole) {
  await prisma.organizationMember.create({ data: { organizationId, userId: user.id, role } });
}

async function seedCandidate(organizationId: string) {
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: "Ada Candidate",
      email: `candidate-${randomUUID().slice(0, 8)}@example.com`,
      headline: "Backend Engineer"
    }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  return candidate;
}

async function seedJob(organizationId: string, createdById: string, title = "Backend Engineer") {
  const suffix = randomUUID().slice(0, 12);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title,
      slug: `job-${suffix}`,
      jobCode: `JOB-${suffix}`,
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
  candidateId: string,
  createdById: string,
  status: "SHORTLISTED" | "INTERVIEW" | "HIRED" | "REJECTED" | "WITHDRAWN" = "SHORTLISTED"
) {
  return prisma.application.create({
    data: { organizationId, jobId, candidateId, createdById, status }
  });
}

function authHeaders(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

function interviewPayload(applicationId: string, interviewerId: string, overrides: Record<string, unknown> = {}) {
  return {
    applicationId,
    interviewerId,
    title: "Technical Interview",
    mode: "VIDEO",
    scheduledAt: futureDate(24).toISOString(),
    durationMinutes: 60,
    timezone: "Asia/Dhaka",
    location: "https://meet.example.com/interview",
    notes: "Focus on system design",
    ...overrides
  };
}

function formPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: "Technical Evaluation",
    description: "Structured interview scorecard",
    criteria: [
      { name: "Coding", description: "Problem solving and code quality", maxScore: 10, weight: 3, sortOrder: 1 },
      { name: "Communication", description: "Clarity of explanation", maxScore: 5, weight: 2, sortOrder: 2 }
    ],
    ...overrides
  };
}

async function createInterview(
  token: string,
  organizationId: string,
  applicationId: string,
  interviewerId: string,
  overrides: Record<string, unknown> = {}
) {
  const created = await request(app)
    .post("/api/v1/interviews")
    .set(authHeaders(token, organizationId))
    .send(interviewPayload(applicationId, interviewerId, overrides));
  expect(created.status).toBe(201);
  return created.body.data.interview as {
    id: string;
    scheduledAt: string;
    status: string;
    durationMinutes: number;
  };
}

async function createForm(token: string, organizationId: string, overrides: Record<string, unknown> = {}) {
  const created = await request(app)
    .post("/api/v1/evaluation-forms")
    .set(authHeaders(token, organizationId))
    .send(formPayload(overrides));
  expect(created.status).toBe(201);
  return created.body.data.form as {
    id: string;
    jobId: string | null;
    criteria: Array<{ id: string; name: string; maxScore: number; weight: number; sortOrder: number }>;
  };
}

describe("interview and evaluation validation", () => {
  it("validates interview payloads and refuses past dates or unsupported status changes", () => {
    const applicationId = randomUUID();
    const interviewerId = randomUUID();
    const valid = interviewPayload(applicationId, interviewerId);

    expect(createInterviewSchema.safeParse(valid).success).toBe(true);
    expect(createInterviewSchema.safeParse({ ...valid, scheduledAt: futureDate(-1).toISOString() }).success).toBe(false);
    expect(createInterviewSchema.safeParse({ ...valid, durationMinutes: 5 }).success).toBe(false);
    expect(createInterviewSchema.safeParse({ ...valid, mode: "CARRIER_PIGEON" }).success).toBe(false);
    expect(createInterviewSchema.safeParse({ ...valid, unexpected: true }).success).toBe(false);
    expect(createInterviewSchema.safeParse({ ...valid, title: "x" }).success).toBe(false);
    expect(updateInterviewSchema.safeParse({}).success).toBe(true);
    expect(updateInterviewSchema.safeParse({ status: "COMPLETED" }).success).toBe(false);
    expect(changeInterviewStatusSchema.safeParse({ status: "SCHEDULED" }).success).toBe(false);
    expect(changeInterviewStatusSchema.safeParse({ status: "COMPLETED", note: "Clear hire" }).success).toBe(true);
  });

  it("validates evaluation forms, duplicate criteria, and evaluation scores", () => {
    const criterionId = randomUUID();

    expect(createEvaluationFormSchema.safeParse(formPayload()).success).toBe(true);
    expect(createEvaluationFormSchema.safeParse(formPayload({ criteria: [] })).success).toBe(false);
    expect(
      createEvaluationFormSchema.safeParse(
        formPayload({ criteria: [{ name: "Coding" }, { name: " coding " }] })
      ).success
    ).toBe(false);
    expect(
      createEvaluationFormSchema.safeParse(formPayload({ criteria: [{ name: "Coding", maxScore: 11 }] })).success
    ).toBe(false);
    expect(
      createEvaluationFormSchema.safeParse(formPayload({ criteria: [{ name: "Coding", weight: 0 }] })).success
    ).toBe(false);

    const evaluation = {
      formId: randomUUID(),
      recommendation: "HIRE",
      overallRating: 4,
      scores: [{ criterionId, score: 4 }]
    };
    expect(submitEvaluationSchema.safeParse(evaluation).success).toBe(true);
    expect(
      submitEvaluationSchema.safeParse({
        ...evaluation,
        scores: [
          { criterionId, score: 4 },
          { criterionId, score: 5 }
        ]
      }).success
    ).toBe(false);
    expect(submitEvaluationSchema.safeParse({ ...evaluation, overallRating: 6 }).success).toBe(false);
    expect(submitEvaluationSchema.safeParse({ ...evaluation, recommendation: "MAYBE_LATER" }).success).toBe(false);
    expect(submitEvaluationSchema.safeParse({ ...evaluation, scores: [] }).success).toBe(false);
  });
});

describe("interview scheduling API", () => {
  it("creates interviews, validates references and time windows, and prevents interviewer overlaps", async () => {
    const { admin, org } = await setupOrg("interview-create");
    const interviewer = await addMember(org.id, "interview-create-interviewer", "INTERVIEWER");
    const candidateMember = await addMember(org.id, "interview-create-candidate", "CANDIDATE");
    const outsider = await createUser("interview-create-outsider", "INTERVIEWER");
    const job = await seedJob(org.id, admin.user.id);
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, admin.user.id);
    const hiredCandidate = await seedCandidate(org.id);
    const hiredApplication = await seedApplication(org.id, job.id, hiredCandidate.id, admin.user.id, "HIRED");
    const baseTime = futureDate(48);
    const payload = interviewPayload(application.id, interviewer.user.id, {
      scheduledAt: baseTime.toISOString()
    });

    const created = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(payload);
    expect(created.status).toBe(201);
    const interview = created.body.data.interview;
    expect(interview).toMatchObject({
      organizationId: org.id,
      applicationId: application.id,
      interviewerId: interviewer.user.id,
      createdById: admin.user.id,
      title: "Technical Interview",
      mode: "VIDEO",
      durationMinutes: 60,
      timezone: "Asia/Dhaka",
      status: "SCHEDULED"
    });

    const detail = await request(app)
      .get(`/api/v1/interviews/${interview.id}`)
      .set(authHeaders(interviewer.token, org.id));
    expect(detail.status).toBe(200);
    expect(detail.body.data.interview.statusHistory).toHaveLength(1);
    expect(detail.body.data.interview.statusHistory[0]).toMatchObject({
      fromStatus: null,
      toStatus: "SCHEDULED",
      changedById: admin.user.id,
      note: null
    });

    const past = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(interviewPayload(application.id, interviewer.user.id, { scheduledAt: futureDate(-2).toISOString() }));
    expect(past.status).toBe(400);

    const candidateInterviewer = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(interviewPayload(application.id, candidateMember.user.id));
    expect(candidateInterviewer.status).toBe(409);

    const outsiderInterviewer = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(interviewPayload(application.id, outsider.user.id));
    expect(outsiderInterviewer.status).toBe(409);

    const terminalApplication = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(interviewPayload(hiredApplication.id, interviewer.user.id));
    expect(terminalApplication.status).toBe(409);

    const overlapping = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(
        interviewPayload(application.id, interviewer.user.id, {
          scheduledAt: new Date(baseTime.getTime() + 30 * 60 * 1000).toISOString()
        })
      );
    expect(overlapping.status).toBe(409);

    const adjacent = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(admin.token, org.id))
      .send(
        interviewPayload(application.id, interviewer.user.id, {
          title: "Adjacent Interview",
          scheduledAt: new Date(baseTime.getTime() + 60 * 60 * 1000).toISOString()
        })
      );
    expect(adjacent.status).toBe(201);

    const candidateToken = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(candidateMember.token, org.id))
      .send(interviewPayload(application.id, interviewer.user.id));
    expect(candidateToken.status).toBe(403);

    const missingAuth = await request(app)
      .post("/api/v1/interviews")
      .set("x-organization-id", org.id)
      .send(interviewPayload(application.id, interviewer.user.id));
    expect(missingAuth.status).toBe(401);
  });

  it("lists/filters interviews and enforces assigned-interviewer access and status transitions", async () => {
    const { admin, org } = await setupOrg("interview-lifecycle");
    const interviewer1 = await addMember(org.id, "interview-lifecycle-int1", "INTERVIEWER");
    const interviewer2 = await addMember(org.id, "interview-lifecycle-int2", "INTERVIEWER");
    const candidateMember = await addMember(org.id, "interview-lifecycle-candidate", "CANDIDATE");
    const job = await seedJob(org.id, admin.user.id);
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, admin.user.id);
    const otherJob = await seedJob(org.id, admin.user.id, "Designer");
    const otherCandidate = await seedCandidate(org.id);
    const otherApplication = await seedApplication(org.id, otherJob.id, otherCandidate.id, admin.user.id);

    const base = futureDate(72);
    const first = await createInterview(admin.token, org.id, application.id, interviewer1.user.id, {
      scheduledAt: base.toISOString()
    });
    const second = await createInterview(admin.token, org.id, application.id, interviewer1.user.id, {
      title: "Second Round",
      scheduledAt: new Date(base.getTime() + 24 * 60 * 60 * 1000).toISOString()
    });
    const third = await createInterview(admin.token, org.id, otherApplication.id, interviewer2.user.id, {
      title: "Other Candidate Interview",
      scheduledAt: new Date(base.getTime() + 48 * 60 * 60 * 1000).toISOString()
    });

    const paged = await request(app)
      .get("/api/v1/interviews?page=1&limit=2")
      .set(authHeaders(admin.token, org.id));
    expect(paged.status).toBe(200);
    expect(paged.body.data.items).toHaveLength(2);
    expect(paged.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });

    const ordered = await request(app).get("/api/v1/interviews").set(authHeaders(admin.token, org.id));
    expect(ordered.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      first.id,
      second.id,
      third.id
    ]);

    const byInterviewer = await request(app)
      .get(`/api/v1/interviews?interviewerId=${interviewer1.user.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(byInterviewer.body.data.items).toHaveLength(2);

    const byApplication = await request(app)
      .get(`/api/v1/interviews?applicationId=${otherApplication.id}`)
      .set(authHeaders(admin.token, org.id));
    expect(byApplication.body.data.items.map((item: { id: string }) => item.id)).toEqual([third.id]);

    const from = new Date(base.getTime() + 12 * 60 * 60 * 1000).toISOString();
    const to = new Date(base.getTime() + 36 * 60 * 60 * 1000).toISOString();
    const byWindow = await request(app)
      .get(`/api/v1/interviews?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .set(authHeaders(admin.token, org.id));
    expect(byWindow.body.data.items.map((item: { id: string }) => item.id)).toEqual([second.id]);

    const invalidWindow = await request(app)
      .get(`/api/v1/interviews?from=${encodeURIComponent(to)}&to=${encodeURIComponent(from)}`)
      .set(authHeaders(admin.token, org.id));
    expect(invalidWindow.status).toBe(400);

    const candidateList = await request(app)
      .get("/api/v1/interviews")
      .set(authHeaders(candidateMember.token, org.id));
    expect(candidateList.status).toBe(403);

    const foreignUpdateByInterviewer = await request(app)
      .patch(`/api/v1/interviews/${first.id}`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({ title: "Unauthorized Edit" });
    expect(foreignUpdateByInterviewer.status).toBe(403);

    const rescheduledAt = new Date(base.getTime() + 2 * 60 * 60 * 1000).toISOString();
    const assignedUpdate = await request(app)
      .patch(`/api/v1/interviews/${first.id}`)
      .set(authHeaders(interviewer1.token, org.id))
      .send({ title: "Updated Technical Interview", mode: "ONSITE", scheduledAt: rescheduledAt, notes: null });
    expect(assignedUpdate.status).toBe(200);
    expect(assignedUpdate.body.data.interview).toMatchObject({
      title: "Updated Technical Interview",
      mode: "ONSITE",
      scheduledAt: rescheduledAt,
      notes: null
    });

    const overlapReschedule = await request(app)
      .patch(`/api/v1/interviews/${first.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ scheduledAt: second.scheduledAt });
    expect(overlapReschedule.status).toBe(409);

    const invalidInterviewerUpdate = await request(app)
      .patch(`/api/v1/interviews/${first.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ interviewerId: candidateMember.user.id });
    expect(invalidInterviewerUpdate.status).toBe(409);

    const otherInterviewerStatus = await request(app)
      .post(`/api/v1/interviews/${first.id}/status`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({ status: "COMPLETED" });
    expect(otherInterviewerStatus.status).toBe(403);

    const completed = await request(app)
      .post(`/api/v1/interviews/${first.id}/status`)
      .set(authHeaders(interviewer1.token, org.id))
      .send({ status: "COMPLETED", note: "Strong technical signal" });
    expect(completed.status).toBe(200);
    expect(completed.body.data.interview.status).toBe("COMPLETED");
    expect(completed.body.data.interview.completedAt).toBeTruthy();
    expect(completed.body.data.interview.statusHistory).toHaveLength(2);
    expect(completed.body.data.interview.statusHistory[1]).toMatchObject({
      fromStatus: "SCHEDULED",
      toStatus: "COMPLETED",
      changedById: interviewer1.user.id,
      note: "Strong technical signal"
    });

    const editCompleted = await request(app)
      .patch(`/api/v1/interviews/${first.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ title: "Too Late" });
    expect(editCompleted.status).toBe(409);

    const completeAgain = await request(app)
      .post(`/api/v1/interviews/${first.id}/status`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "CANCELLED" });
    expect(completeAgain.status).toBe(409);

    const cancelled = await request(app)
      .post(`/api/v1/interviews/${second.id}/status`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "CANCELLED", note: "Panel unavailable" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.interview.status).toBe("CANCELLED");
    expect(cancelled.body.data.interview.cancelledAt).toBeTruthy();

    const noShow = await request(app)
      .post(`/api/v1/interviews/${third.id}/status`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "NO_SHOW" });
    expect(noShow.status).toBe(200);
    expect(noShow.body.data.interview).toMatchObject({ status: "NO_SHOW", cancelledAt: null, completedAt: null });
  });
});

describe("evaluation forms API", () => {
  it("creates, lists, retrieves, updates, and archives forms with immutable criteria after use", async () => {
    const { admin, org } = await setupOrg("evaluation-form");
    const interviewer = await addMember(org.id, "evaluation-form-interviewer", "INTERVIEWER");
    const candidateMember = await addMember(org.id, "evaluation-form-candidate", "CANDIDATE");
    const otherOrg = await setupOrg("evaluation-form-foreign");
    const job = await seedJob(org.id, admin.user.id);
    const foreignJob = await seedJob(otherOrg.org.id, otherOrg.admin.user.id);

    const created = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(admin.token, org.id))
      .send(formPayload({ jobId: job.id }));
    expect(created.status).toBe(201);
    const form = created.body.data.form;
    expect(form).toMatchObject({
      organizationId: org.id,
      jobId: job.id,
      createdById: admin.user.id,
      title: "Technical Evaluation",
      status: "ACTIVE"
    });
    expect(form.criteria.map((criterion: { name: string }) => criterion.name)).toEqual(["Coding", "Communication"]);
    expect(form.criteria[0]).toMatchObject({ maxScore: 10, weight: 3, sortOrder: 1 });

    const duplicateCriteria = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(admin.token, org.id))
      .send(formPayload({ criteria: [{ name: "Coding" }, { name: " coding " }] }));
    expect(duplicateCriteria.status).toBe(400);

    const interviewerCreate = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(interviewer.token, org.id))
      .send(formPayload());
    expect(interviewerCreate.status).toBe(403);

    const candidateList = await request(app)
      .get("/api/v1/evaluation-forms")
      .set(authHeaders(candidateMember.token, org.id));
    expect(candidateList.status).toBe(403);

    const foreignJobForm = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(admin.token, org.id))
      .send(formPayload({ jobId: foreignJob.id }));
    expect(foreignJobForm.status).toBe(409);

    const secondForm = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(admin.token, org.id))
      .send(formPayload({ title: "General Form", criteria: [{ name: "Culture Fit" }] }));
    expect(secondForm.status).toBe(201);

    const listed = await request(app)
      .get(`/api/v1/evaluation-forms?jobId=${job.id}`)
      .set(authHeaders(interviewer.token, org.id));
    expect(listed.status).toBe(200);
    expect(listed.body.data.items).toHaveLength(1);
    expect(listed.body.data.items[0].id).toBe(form.id);

    const active = await request(app)
      .get("/api/v1/evaluation-forms?status=ACTIVE&page=1&limit=1")
      .set(authHeaders(admin.token, org.id));
    expect(active.status).toBe(200);
    expect(active.body.data.items).toHaveLength(1);
    expect(active.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });

    const detail = await request(app)
      .get(`/api/v1/evaluation-forms/${form.id}`)
      .set(authHeaders(interviewer.token, org.id));
    expect(detail.status).toBe(200);
    expect(detail.body.data.form.criteria).toHaveLength(2);

    const interviewerUpdate = await request(app)
      .patch(`/api/v1/evaluation-forms/${form.id}`)
      .set(authHeaders(interviewer.token, org.id))
      .send({ title: "Forbidden" });
    expect(interviewerUpdate.status).toBe(403);

    const oldCriterionIds = form.criteria.map((criterion: { id: string }) => criterion.id);
    const updated = await request(app)
      .patch(`/api/v1/evaluation-forms/${form.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({
        title: "Updated Technical Evaluation",
        criteria: [{ name: "Problem Solving", maxScore: 10, weight: 5 }]
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.form.criteria).toHaveLength(1);
    expect(updated.body.data.form.criteria[0]).toMatchObject({
      name: "Problem Solving",
      maxScore: 10,
      weight: 5,
      sortOrder: 0
    });
    const remainingOldCriteria = await prisma.evaluationCriterion.count({
      where: { id: { in: oldCriterionIds } }
    });
    expect(remainingOldCriteria).toBe(0);

    const archived = await request(app)
      .patch(`/api/v1/evaluation-forms/${form.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "ARCHIVED" });
    expect(archived.status).toBe(200);
    expect(archived.body.data.form.status).toBe("ARCHIVED");

    const archivedList = await request(app)
      .get("/api/v1/evaluation-forms?status=ARCHIVED")
      .set(authHeaders(admin.token, org.id));
    expect(archivedList.body.data.items.map((item: { id: string }) => item.id)).toEqual([form.id]);
  });
});

describe("interview evaluations API", () => {
  it("submits structured evaluations for completed interviews and enforces form, score, and evaluator rules", async () => {
    const { admin, org } = await setupOrg("evaluation-submit");
    const hiringManager = await addMember(org.id, "evaluation-submit-hm", "HIRING_MANAGER");
    const interviewer1 = await addMember(org.id, "evaluation-submit-int1", "INTERVIEWER");
    const interviewer2 = await addMember(org.id, "evaluation-submit-int2", "INTERVIEWER");
    const candidateMember = await addMember(org.id, "evaluation-submit-candidate", "CANDIDATE");
    const job = await seedJob(org.id, admin.user.id);
    const otherJob = await seedJob(org.id, admin.user.id, "Frontend Engineer");
    const candidate = await seedCandidate(org.id);
    const application = await seedApplication(org.id, job.id, candidate.id, admin.user.id);
    const interview = await createInterview(admin.token, org.id, application.id, interviewer1.user.id);
    const secondInterview = await createInterview(admin.token, org.id, application.id, interviewer2.user.id, {
      title: "Second Panel",
      scheduledAt: futureDate(30).toISOString()
    });
    const cancelledInterview = await createInterview(admin.token, org.id, application.id, interviewer1.user.id, {
      title: "Cancelled Panel",
      scheduledAt: futureDate(54).toISOString()
    });
    const form = await createForm(admin.token, org.id, { jobId: job.id });
    const otherJobForm = await createForm(admin.token, org.id, {
      title: "Frontend Form",
      jobId: otherJob.id,
      criteria: [{ name: "CSS" }]
    });
    const archivedForm = await createForm(admin.token, org.id, { title: "Old Form" });
    await request(app)
      .patch(`/api/v1/evaluation-forms/${archivedForm.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "ARCHIVED" });
    const foreignOrg = await setupOrg("evaluation-submit-foreign");
    const foreignForm = await createForm(foreignOrg.admin.token, foreignOrg.org.id);

    const coding = form.criteria.find((criterion) => criterion.name === "Coding")!;
    const communication = form.criteria.find((criterion) => criterion.name === "Communication")!;
    const validEvaluation = {
      formId: form.id,
      recommendation: "STRONG_HIRE",
      overallRating: 5,
      strengths: "Excellent system design",
      weaknesses: "Could go deeper on indexing",
      comments: "Recommend advancing to offer",
      scores: [
        { criterionId: coding.id, score: 9, comment: "Clean solution" },
        { criterionId: communication.id, score: 4 }
      ]
    };

    const beforeComplete = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(interviewer1.token, org.id))
      .send(validEvaluation);
    expect(beforeComplete.status).toBe(409);

    await request(app)
      .post(`/api/v1/interviews/${interview.id}/status`)
      .set(authHeaders(interviewer1.token, org.id))
      .send({ status: "COMPLETED" });
    await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/status`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({ status: "COMPLETED" });
    await request(app)
      .post(`/api/v1/interviews/${cancelledInterview.id}/status`)
      .set(authHeaders(admin.token, org.id))
      .send({ status: "CANCELLED" });

    const wrongInterviewer = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send(validEvaluation);
    expect(wrongInterviewer.status).toBe(403);

    const candidateSubmit = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(candidateMember.token, org.id))
      .send(validEvaluation);
    expect(candidateSubmit.status).toBe(403);

    const submitted = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(interviewer1.token, org.id))
      .send(validEvaluation);
    expect(submitted.status).toBe(201);
    const evaluation = submitted.body.data.evaluation;
    expect(evaluation).toMatchObject({
      organizationId: org.id,
      interviewId: interview.id,
      formId: form.id,
      evaluatorId: interviewer1.user.id,
      recommendation: "STRONG_HIRE",
      overallRating: 5,
      strengths: "Excellent system design"
    });
    expect(evaluation.scores).toHaveLength(2);
    expect(
      evaluation.scores.find((score: { criterionId: string }) => score.criterionId === coding.id)
    ).toMatchObject({
      score: 9,
      comment: "Clean solution",
      criterion: { name: "Coding", maxScore: 10, weight: 3 }
    });

    const duplicate = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(interviewer1.token, org.id))
      .send(validEvaluation);
    expect(duplicate.status).toBe(409);

    const managerEvaluation = await request(app)
      .post(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(hiringManager.token, org.id))
      .send({
        formId: form.id,
        recommendation: "HIRE",
        overallRating: 4,
        scores: [
          { criterionId: coding.id, score: 8 },
          { criterionId: communication.id, score: 4 }
        ]
      });
    expect(managerEvaluation.status).toBe(201);

    const evaluatedList = await request(app)
      .get(`/api/v1/interviews/${interview.id}/evaluations`)
      .set(authHeaders(admin.token, org.id));
    expect(evaluatedList.status).toBe(200);
    expect(evaluatedList.body.data.evaluations).toHaveLength(2);
    expect(
      evaluatedList.body.data.evaluations.map((item: { evaluatorId: string }) => item.evaluatorId).sort()
    ).toEqual([hiringManager.user.id, interviewer1.user.id].sort());

    const evaluationDetail = await request(app)
      .get(`/api/v1/evaluations/${evaluation.id}`)
      .set(authHeaders(interviewer1.token, org.id));
    expect(evaluationDetail.status).toBe(200);
    expect(evaluationDetail.body.data.evaluation).toMatchObject({
      id: evaluation.id,
      interview: { id: interview.id, status: "COMPLETED" },
      evaluator: { id: interviewer1.user.id },
      form: { id: form.id, title: "Technical Evaluation" }
    });

    const updateUsedFormCriteria = await request(app)
      .patch(`/api/v1/evaluation-forms/${form.id}`)
      .set(authHeaders(admin.token, org.id))
      .send({ criteria: [{ name: "Replacement" }] });
    expect(updateUsedFormCriteria.status).toBe(409);

    const missingCriterion = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: form.id,
        scores: [{ criterionId: coding.id, score: 8 }]
      });
    expect(missingCriterion.status).toBe(409);

    const scoreAboveMax = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: form.id,
        scores: [
          { criterionId: coding.id, score: 8 },
          { criterionId: communication.id, score: 6 }
        ]
      });
    expect(scoreAboveMax.status).toBe(409);

    const unknownCriterion = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: form.id,
        scores: [
          { criterionId: coding.id, score: 8 },
          { criterionId: randomUUID(), score: 3 }
        ]
      });
    expect(unknownCriterion.status).toBe(409);

    const wrongJobForm = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: otherJobForm.id,
        scores: [{ criterionId: otherJobForm.criteria[0]!.id, score: 4 }]
      });
    expect(wrongJobForm.status).toBe(409);

    const archivedFormSubmit = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: archivedForm.id,
        scores: [
          { criterionId: archivedForm.criteria[0]!.id, score: 4 },
          { criterionId: archivedForm.criteria[1]!.id, score: 4 }
        ]
      });
    expect(archivedFormSubmit.status).toBe(409);

    const foreignFormSubmit = await request(app)
      .post(`/api/v1/interviews/${secondInterview.id}/evaluations`)
      .set(authHeaders(interviewer2.token, org.id))
      .send({
        ...validEvaluation,
        formId: foreignForm.id,
        scores: [
          { criterionId: foreignForm.criteria[0]!.id, score: 4 },
          { criterionId: foreignForm.criteria[1]!.id, score: 4 }
        ]
      });
    expect(foreignFormSubmit.status).toBe(409);

    const cancelledSubmit = await request(app)
      .post(`/api/v1/interviews/${cancelledInterview.id}/evaluations`)
      .set(authHeaders(interviewer1.token, org.id))
      .send({ ...validEvaluation, scores: validEvaluation.scores });
    expect(cancelledSubmit.status).toBe(409);
  });
});

describe("interview and evaluation tenant isolation", () => {
  it("returns 403/404 across organizations and excludes foreign rows from lists", async () => {
    const tenantA = await setupOrg("interview-tenant-a");
    const tenantB = await setupOrg("interview-tenant-b");
    const interviewerA = await addMember(tenantA.org.id, "interview-tenant-a-int", "INTERVIEWER");
    const jobA = await seedJob(tenantA.org.id, tenantA.admin.user.id);
    const candidateA = await seedCandidate(tenantA.org.id);
    const applicationA = await seedApplication(tenantA.org.id, jobA.id, candidateA.id, tenantA.admin.user.id);
    const interviewA = await createInterview(
      tenantA.admin.token,
      tenantA.org.id,
      applicationA.id,
      interviewerA.user.id
    );
    await request(app)
      .post(`/api/v1/interviews/${interviewA.id}/status`)
      .set(authHeaders(interviewerA.token, tenantA.org.id))
      .send({ status: "COMPLETED" });
    const formA = await createForm(tenantA.admin.token, tenantA.org.id);
    const submitted = await request(app)
      .post(`/api/v1/interviews/${interviewA.id}/evaluations`)
      .set(authHeaders(interviewerA.token, tenantA.org.id))
      .send({
        formId: formA.id,
        recommendation: "HIRE",
        overallRating: 4,
        scores: formA.criteria.map((criterion) => ({ criterionId: criterion.id, score: 4 }))
      });
    expect(submitted.status).toBe(201);
    const evaluationA = submitted.body.data.evaluation;

    const jobB = await seedJob(tenantB.org.id, tenantB.admin.user.id);
    const candidateB = await seedCandidate(tenantB.org.id);
    const applicationB = await seedApplication(tenantB.org.id, jobB.id, candidateB.id, tenantB.admin.user.id);
    const interviewerB = await addMember(tenantB.org.id, "interview-tenant-b-int", "INTERVIEWER");
    const interviewB = await createInterview(
      tenantB.admin.token,
      tenantB.org.id,
      applicationB.id,
      interviewerB.user.id,
      { scheduledAt: futureDate(96).toISOString() }
    );
    const formB = await createForm(tenantB.admin.token, tenantB.org.id, { title: "Tenant B Form" });

    const mismatchedHeader = await request(app)
      .get("/api/v1/interviews")
      .set(authHeaders(tenantB.admin.token, tenantA.org.id));
    expect(mismatchedHeader.status).toBe(403);

    const foreignInterviewGet = await request(app)
      .get(`/api/v1/interviews/${interviewA.id}`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(foreignInterviewGet.status).toBe(404);

    const foreignInterviewPatch = await request(app)
      .patch(`/api/v1/interviews/${interviewA.id}`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id))
      .send({ title: "Hijacked" });
    expect(foreignInterviewPatch.status).toBe(404);

    const foreignInterviewStatus = await request(app)
      .post(`/api/v1/interviews/${interviewA.id}/status`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id))
      .send({ status: "CANCELLED" });
    expect(foreignInterviewStatus.status).toBe(404);

    const foreignApplicationSchedule = await request(app)
      .post("/api/v1/interviews")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id))
      .send(interviewPayload(applicationA.id, interviewerB.user.id));
    expect(foreignApplicationSchedule.status).toBe(409);

    const foreignFormGet = await request(app)
      .get(`/api/v1/evaluation-forms/${formA.id}`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(foreignFormGet.status).toBe(404);

    const foreignFormPatch = await request(app)
      .patch(`/api/v1/evaluation-forms/${formA.id}`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id))
      .send({ title: "Hijacked Form" });
    expect(foreignFormPatch.status).toBe(404);

    const foreignJobForm = await request(app)
      .post("/api/v1/evaluation-forms")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id))
      .send(formPayload({ jobId: jobA.id }));
    expect(foreignJobForm.status).toBe(409);

    const foreignInterviewEvaluations = await request(app)
      .get(`/api/v1/interviews/${interviewA.id}/evaluations`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(foreignInterviewEvaluations.status).toBe(404);

    const foreignEvaluationGet = await request(app)
      .get(`/api/v1/evaluations/${evaluationA.id}`)
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(foreignEvaluationGet.status).toBe(404);

    const listInterviewsB = await request(app)
      .get("/api/v1/interviews")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(listInterviewsB.status).toBe(200);
    expect(listInterviewsB.body.data.items.map((item: { id: string }) => item.id)).toEqual([interviewB.id]);

    const listFormsB = await request(app)
      .get("/api/v1/evaluation-forms")
      .set(authHeaders(tenantB.admin.token, tenantB.org.id));
    expect(listFormsB.status).toBe(200);
    expect(listFormsB.body.data.items.map((item: { id: string }) => item.id)).toEqual([formB.id]);

    const ownInterviewA = await request(app)
      .get(`/api/v1/interviews/${interviewA.id}`)
      .set(authHeaders(tenantA.admin.token, tenantA.org.id));
    expect(ownInterviewA.status).toBe(200);
  });
});
