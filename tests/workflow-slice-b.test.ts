import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import type { Role } from "../src/types/index.js";
import {
  changeStageSchema,
  screeningReviewSchema
} from "../src/modules/application/application.validation.js";
import {
  createInterviewSchema,
  createRescheduleRequestSchema,
  respondRescheduleRequestSchema,
  updateInterviewSchema
} from "../src/modules/interview/interview.validation.js";
import { notificationQuerySchema } from "../src/modules/notification/notification.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000097";

type OrgRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

async function createUser(prefix: string, role: Role, email?: string) {
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: email ?? `${prefix}@example.com`,
      passwordHash: "not-used-in-tests",
      role,
      status: "ACTIVE",
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function setupOrg(prefix: string) {
  const { user, token } = await createUser(prefix, "ORGANIZATION_ADMIN");
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-org`, createdById: user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: user.id, role: "ORGANIZATION_ADMIN" }
  });
  return { user, token, org };
}

async function addMember(organizationId: string, prefix: string, role: OrgRole) {
  const member = await createUser(prefix, role);
  await prisma.organizationMember.create({
    data: { organizationId, userId: member.user.id, role }
  });
  return member;
}

async function seedJob(organizationId: string, createdById: string) {
  const suffix = randomUUID();
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Backend Engineer",
      slug: `workflow-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build backend services.",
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
  createdById: string,
  options: {
    candidateEmail?: string;
    candidateUserId?: string;
    status?: "SHORTLISTED" | "INTERVIEW" | "APPLIED" | "OFFER";
  } = {}
) {
  const suffix = randomUUID();
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: "Workflow Candidate",
      email: options.candidateEmail ?? `workflow-candidate-${suffix}@example.com`,
      ...(options.candidateUserId ? { userId: options.candidateUserId } : {})
    }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  return prisma.application.create({
    data: {
      organizationId,
      jobId,
      candidateId: candidate.id,
      createdById,
      status: options.status ?? "SHORTLISTED"
    }
  });
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

function futureDate(hours: number) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

describe("workflow slice B validation", () => {
  it("validates screening reviews, structured rejection, reschedule requests, and notification query flags", () => {
    expect(screeningReviewSchema.safeParse({ verdict: "ADVANCE", rating: 4, tags: ["Strong"] }).success).toBe(true);
    expect(screeningReviewSchema.safeParse({ verdict: "MAYBE" }).success).toBe(false);
    expect(screeningReviewSchema.safeParse({ verdict: "HOLD", status: "HIRED" }).success).toBe(false);
    expect(
      changeStageSchema.safeParse({ status: "REJECTED", rejectionReason: "SKILL_MISMATCH" }).success
    ).toBe(true);
    expect(
      changeStageSchema.safeParse({ status: "SHORTLISTED", rejectionReason: "SKILL_MISMATCH" }).success
    ).toBe(false);
    expect(
      createRescheduleRequestSchema.safeParse({
        proposedAt: futureDate(24).toISOString(),
        reason: "Conflict"
      }).success
    ).toBe(true);
    expect(
      createRescheduleRequestSchema.safeParse({ proposedAt: futureDate(-1).toISOString() }).success
    ).toBe(false);
    expect(respondRescheduleRequestSchema.safeParse({ status: "APPROVED" }).success).toBe(true);
    expect(respondRescheduleRequestSchema.safeParse({ status: "PENDING" }).success).toBe(false);
    expect(createInterviewSchema.safeParse({
      applicationId: randomUUID(),
      interviewerId: randomUUID(),
      panelistIds: [randomUUID()],
      title: "Panel Interview",
      scheduledAt: futureDate(24).toISOString()
    }).success).toBe(true);
    expect(updateInterviewSchema.safeParse({ panelistIds: [] }).success).toBe(false);
    expect(notificationQuerySchema.safeParse({ unreadOnly: "true" }).success).toBe(true);
    expect(notificationQuerySchema.safeParse({ unreadOnly: "false" }).success).toBe(true);
    expect(notificationQuerySchema.safeParse({ unreadOnly: "maybe" }).success).toBe(false);
  });
});

describe("application screening, structured rejection, and notifications", () => {
  it("records append-only screening reviews, filters by tag, rejects with structured reasons, and notifies the candidate", async () => {
    const { user: admin, token, org } = await setupOrg("screen-flow");
    const candidate = await createUser("screen-flow-cand", "CANDIDATE");
    const job = await seedJob(org.id, admin.id);
    const profile = await prisma.candidateProfile.create({
      data: {
        userId: candidate.user.id,
        fullName: "Screen Candidate",
        email: candidate.user.email
      }
    });
    await prisma.organizationCandidate.create({
      data: { organizationId: org.id, candidateId: profile.id }
    });

    const createdApp = await request(app)
      .post("/api/v1/applications")
      .set(authed(token, org.id))
      .send({ jobId: job.id, candidateId: profile.id });
    expect(createdApp.status).toBe(201);
    const applicationId = createdApp.body.data.application.id as string;

    const submittedNotif = await prisma.notification.findFirst({
      where: { recipientUserId: candidate.user.id, type: "APPLICATION_SUBMITTED" }
    });
    expect(submittedNotif).toBeTruthy();
    await prisma.application.update({ where: { id: applicationId }, data: { status: "SHORTLISTED" } });

    const review = await request(app)
      .post(`/api/v1/applications/${applicationId}/screening-reviews`)
      .set(authed(token, org.id))
      .send({ verdict: "ADVANCE", rating: 4, notes: "Strong profile", tags: ["Strong", "strong", "Backend"] });
    expect(review.status).toBe(201);
    expect(review.body.data.review.tags).toEqual(["Strong", "Backend"]);
    expect(review.body.data.application).toMatchObject({
      screeningVerdict: "ADVANCE",
      screeningRating: 4,
      tags: ["Strong", "Backend"]
    });

    const screening = await request(app)
      .get(`/api/v1/applications/${applicationId}/screening`)
      .set(authed(token, org.id));
    expect(screening.status).toBe(200);
    expect(screening.body.data.screening).toMatchObject({
      screeningVerdict: "ADVANCE",
      screeningRating: 4,
      tags: ["Strong", "Backend"]
    });
    expect(screening.body.data.screening.screeningReviews).toHaveLength(1);
    expect(screening.body.data.screening.screeningReviews[0].reviewer.id).toBe(admin.id);

    const tagged = await request(app)
      .get("/api/v1/applications?tag=Strong")
      .set(authed(token, org.id));
    expect(tagged.status).toBe(200);
    expect(tagged.body.data.items.map((item: { id: string }) => item.id)).toContain(applicationId);

    const missingTag = await request(app)
      .get("/api/v1/applications?tag=Missing")
      .set(authed(token, org.id));
    expect(missingTag.status).toBe(200);
    expect(missingTag.body.data.items).toHaveLength(0);

    const invalidReason = await request(app)
      .post(`/api/v1/applications/${applicationId}/stage`)
      .set(authed(token, org.id))
      .send({ status: "SHORTLISTED", rejectionReason: "SKILL_MISMATCH" });
    expect(invalidReason.status).toBe(400);

    const rejected = await request(app)
      .post(`/api/v1/applications/${applicationId}/stage`)
      .set(authed(token, org.id))
      .send({
        status: "REJECTED",
        note: "Not moving forward",
        rejectionReason: "SKILL_MISMATCH",
        rejectionNote: "Needs Go experience"
      });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.application).toMatchObject({
      status: "REJECTED",
      rejectionReason: "SKILL_MISMATCH",
      rejectionNote: "Needs Go experience"
    });

    const terminalReview = await request(app)
      .post(`/api/v1/applications/${applicationId}/screening-reviews`)
      .set(authed(token, org.id))
      .send({ verdict: "HOLD" });
    expect(terminalReview.status).toBe(409);

    const candidateNotifications = await request(app)
      .get("/api/v1/notifications")
      .set(authed(candidate.token));
    expect(candidateNotifications.status).toBe(200);
    const types = candidateNotifications.body.data.items.map((item: { type: string }) => item.type);
    expect(types).toContain("APPLICATION_SUBMITTED");
    expect(types).toContain("APPLICATION_STAGE_CHANGED");
    const stageNotification = candidateNotifications.body.data.items.find(
      (item: { type: string }) => item.type === "APPLICATION_STAGE_CHANGED"
    );
    expect(stageNotification.body).toContain("SKILL_MISMATCH");

    const read = await request(app)
      .post(`/api/v1/notifications/${stageNotification.id}/read`)
      .set(authed(candidate.token));
    expect(read.status).toBe(200);
    expect(read.body.data.notification.readAt).toBeTruthy();

    const unread = await request(app)
      .get("/api/v1/notifications?unreadOnly=true")
      .set(authed(candidate.token));
    expect(unread.status).toBe(200);
    expect(
      unread.body.data.items.some((item: { id: string }) => item.id === stageNotification.id)
    ).toBe(false);

    const otherUser = await createUser("screen-flow-other", "CANDIDATE");
    const foreignRead = await request(app)
      .post(`/api/v1/notifications/${stageNotification.id}/read`)
      .set(authed(otherUser.token));
    expect(foreignRead.status).toBe(404);
  });
});

describe("interview panels, reschedule requests, and candidate notifications", () => {
  it("supports panelists, auto-syncs application stage, and runs the candidate reschedule lifecycle with tenant isolation", async () => {
    const { user: admin, token, org } = await setupOrg("panel-flow");
    const interviewer1 = await addMember(org.id, "panel-flow-int1", "INTERVIEWER");
    const interviewer2 = await addMember(org.id, "panel-flow-int2", "INTERVIEWER");
    const candidate = await createUser("panel-flow-cand", "CANDIDATE");
    const otherCandidate = await createUser("panel-flow-cand2", "CANDIDATE");
    const job = await seedJob(org.id, admin.id);
    const application = await seedApplication(org.id, job.id, admin.id, {
      candidateEmail: candidate.user.email,
      candidateUserId: candidate.user.id,
      status: "SHORTLISTED"
    });

    const baseTime = futureDate(48);
    const created = await request(app)
      .post("/api/v1/interviews")
      .set(authed(token, org.id))
      .send({
        applicationId: application.id,
        interviewerId: interviewer1.user.id,
        panelistIds: [interviewer2.user.id],
        title: "Panel Interview",
        mode: "VIDEO",
        scheduledAt: baseTime.toISOString(),
        durationMinutes: 60,
        timezone: "UTC"
      });
    expect(created.status).toBe(201);
    const interview = created.body.data.interview;
    expect(interview.panelists.map((p: { userId: string }) => p.userId).sort()).toEqual(
      [interviewer1.user.id, interviewer2.user.id].sort()
    );

    const syncedApplication = await prisma.application.findUniqueOrThrow({ where: { id: application.id } });
    expect(syncedApplication.status).toBe("INTERVIEW");
    const syncedHistory = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: application.id },
      orderBy: { createdAt: "asc" }
    });
    expect(syncedHistory.map((row) => row.toStatus)).toContain("INTERVIEW");

    const overlappingPanel = await request(app)
      .post("/api/v1/interviews")
      .set(authed(token, org.id))
      .send({
        applicationId: application.id,
        interviewerId: interviewer1.user.id,
        panelistIds: [interviewer2.user.id],
        title: "Overlapping Panel",
        scheduledAt: new Date(baseTime.getTime() + 30 * 60 * 1000).toISOString()
      });
    expect(overlappingPanel.status).toBe(409);

    const foreignOrg = await setupOrg("panel-flow-other");
    const foreignInterviewer = await addMember(foreignOrg.org.id, "panel-flow-foreign-int", "INTERVIEWER");
    const ineligiblePanel = await request(app)
      .post("/api/v1/interviews")
      .set(authed(token, org.id))
      .send({
        applicationId: application.id,
        interviewerId: interviewer1.user.id,
        panelistIds: [foreignInterviewer.user.id],
        title: "Unauthorized Panel",
        scheduledAt: futureDate(72).toISOString()
      });
    expect(ineligiblePanel.status).toBe(409);

    const panelistUpdate = await request(app)
      .patch(`/api/v1/interviews/${interview.id}`)
      .set(authed(interviewer2.token, org.id))
      .send({ title: "Updated Panel Interview" });
    expect(panelistUpdate.status).toBe(200);
    expect(panelistUpdate.body.data.interview.title).toBe("Updated Panel Interview");

    const candidateInterviews = await request(app)
      .get("/api/v1/candidate/interviews")
      .set(authed(candidate.token));
    expect(candidateInterviews.status).toBe(200);
    expect(candidateInterviews.body.data.items[0].id).toBe(interview.id);
    expect(candidateInterviews.body.data.items[0].panelists).toHaveLength(2);

    const candidateNotifs = await prisma.notification.findMany({
      where: { recipientUserId: candidate.user.id }
    });
    expect(candidateNotifs.some((item) => item.type === "INTERVIEW_SCHEDULED")).toBe(true);

    const respond = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/respond`)
      .set(authed(candidate.token))
      .send({ response: "CONFIRMED", note: "See you then" });
    expect(respond.status).toBe(200);
    expect(respond.body.data.interview).toMatchObject({
      candidateResponse: "CONFIRMED",
      candidateResponseNote: "See you then"
    });

    const orgNotifs = await request(app)
      .get("/api/v1/notifications/organization")
      .set(authed(interviewer2.token, org.id));
    expect(orgNotifs.status).toBe(200);
    const respondedNotif = orgNotifs.body.data.items.find(
      (item: { type: string }) => item.type === "INTERVIEW_RESPONDED"
    );
    expect(respondedNotif).toBeTruthy();
    expect(respondedNotif.recipientUserId).toBe(interviewer2.user.id);

    const orgNotifRead = await request(app)
      .post(`/api/v1/notifications/organization/${respondedNotif.id}/read`)
      .set(authed(interviewer2.token, org.id));
    expect(orgNotifRead.status).toBe(200);

    const proposed1 = futureDate(96);
    const reschedule1 = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/reschedule-requests`)
      .set(authed(candidate.token))
      .send({ proposedAt: proposed1.toISOString(), durationMinutes: 90, reason: "Work conflict" });
    expect(reschedule1.status).toBe(201);
    const request1Id = reschedule1.body.data.rescheduleRequest.id as string;

    const duplicatePending = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/reschedule-requests`)
      .set(authed(candidate.token))
      .send({ proposedAt: futureDate(120).toISOString() });
    expect(duplicatePending.status).toBe(409);

    const foreignCandidateRequest = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/reschedule-requests`)
      .set(authed(otherCandidate.token))
      .send({ proposedAt: futureDate(120).toISOString() });
    expect(foreignCandidateRequest.status).toBe(404);

    const listed = await request(app)
      .get(`/api/v1/interviews/${interview.id}/reschedule-requests`)
      .set(authed(interviewer1.token, org.id));
    expect(listed.status).toBe(200);
    expect(listed.body.data.items).toHaveLength(1);
    expect(listed.body.data.items[0].status).toBe("PENDING");

    const foreignList = await request(app)
      .get(`/api/v1/interviews/${interview.id}/reschedule-requests`)
      .set(authed(foreignOrg.token, foreignOrg.org.id));
    expect(foreignList.status).toBe(404);

    const foreignRespond = await request(app)
      .post(`/api/v1/interviews/${interview.id}/reschedule-requests/${request1Id}/respond`)
      .set(authed(foreignOrg.token, foreignOrg.org.id))
      .send({ status: "APPROVED" });
    expect(foreignRespond.status).toBe(404);

    const approved = await request(app)
      .post(`/api/v1/interviews/${interview.id}/reschedule-requests/${request1Id}/respond`)
      .set(authed(interviewer2.token, org.id))
      .send({ status: "APPROVED", responseNote: "Works for the panel" });
    expect(approved.status).toBe(200);
    expect(approved.body.data.rescheduleRequest.status).toBe("APPROVED");

    const updatedInterview = await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } });
    expect(updatedInterview.scheduledAt.toISOString()).toBe(proposed1.toISOString());
    expect(updatedInterview.durationMinutes).toBe(90);
    const interviewHistory = await prisma.interviewStatusHistory.findMany({
      where: { interviewId: interview.id },
      orderBy: { createdAt: "asc" }
    });
    expect(interviewHistory).toHaveLength(2);
    expect(interviewHistory[1]?.note).toContain("Rescheduled to");

    const resolveAgain = await request(app)
      .post(`/api/v1/interviews/${interview.id}/reschedule-requests/${request1Id}/respond`)
      .set(authed(token, org.id))
      .send({ status: "REJECTED" });
    expect(resolveAgain.status).toBe(409);

    const reschedule2 = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/reschedule-requests`)
      .set(authed(candidate.token))
      .send({ proposedAt: futureDate(144).toISOString() });
    expect(reschedule2.status).toBe(201);
    const request2Id = reschedule2.body.data.rescheduleRequest.id as string;

    const rejected = await request(app)
      .post(`/api/v1/interviews/${interview.id}/reschedule-requests/${request2Id}/respond`)
      .set(authed(token, org.id))
      .send({ status: "REJECTED", responseNote: "Panel unavailable" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.rescheduleRequest.status).toBe("REJECTED");
    const unchangedInterview = await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } });
    expect(unchangedInterview.scheduledAt.toISOString()).toBe(proposed1.toISOString());

    const candidateRescheduleNotifs = await prisma.notification.findMany({
      where: { recipientUserId: candidate.user.id },
      orderBy: { createdAt: "asc" }
    });
    const candidateTypes = candidateRescheduleNotifs.map((item) => item.type);
    expect(candidateTypes).toContain("INTERVIEW_RESCHEDULED");
    expect(candidateTypes).toContain("INTERVIEW_RESCHEDULE_REJECTED");
    expect(candidateTypes).not.toContain("INTERVIEW_RESCHEDULE_REQUESTED");
  });
});

describe("offer notifications", () => {
  it("notifies candidates on offer lifecycle events and exposes organization notifications to recruiters", async () => {
    const { user: admin, token, org } = await setupOrg("offer-notify");
    const candidate = await createUser("offer-notify-cand", "CANDIDATE");
    const job = await seedJob(org.id, admin.id);
    const application = await seedApplication(org.id, job.id, admin.id, {
      candidateEmail: candidate.user.email,
      candidateUserId: candidate.user.id,
      status: "SHORTLISTED"
    });

    const offer = await request(app)
      .post("/api/v1/offers")
      .set(authed(token, org.id))
      .send({
        applicationId: application.id,
        salary: 120000,
        currency: "USD",
        salaryPeriod: "YEAR",
        startDate: futureDate(240).toISOString(),
        expiresAt: futureDate(72).toISOString()
      });
    expect(offer.status).toBe(201);
    const offerId = offer.body.data.offer.id as string;

    const sent = await request(app)
      .post(`/api/v1/offers/${offerId}/send`)
      .set(authed(token, org.id));
    expect(sent.status).toBe(200);

    const candidateNotifs = await request(app)
      .get("/api/v1/notifications")
      .set(authed(candidate.token));
    expect(candidateNotifs.status).toBe(200);
    expect(
      candidateNotifs.body.data.items.some((item: { type: string }) => item.type === "OFFER_SENT")
    ).toBe(true);

    const accepted = await request(app)
      .post(`/api/v1/candidate/offers/${offerId}/accept`)
      .set(authed(candidate.token));
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.offer.status).toBe("ACCEPTED");

    const orgNotifs = await request(app)
      .get("/api/v1/notifications/organization")
      .set(authed(token, org.id));
    expect(orgNotifs.status).toBe(200);
    expect(
      orgNotifs.body.data.items.some((item: { type: string }) => item.type === "OFFER_ACCEPTED")
    ).toBe(true);
  });
});
