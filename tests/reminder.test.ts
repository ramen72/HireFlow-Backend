import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import type { Role } from "../src/types/index.js";
import { dispatchRemindersSchema } from "../src/modules/reminder/reminder.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000098";

async function createUser(prefix: string, role: Role) {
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

async function seedJob(organizationId: string, createdById: string) {
  const suffix = randomUUID();
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Reminder Engineer",
      slug: `reminder-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build reminders.",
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

async function seedCandidate(
  organizationId: string,
  prefix: string,
  userId?: string
) {
  const candidate = await prisma.candidateProfile.create({
    data: {
      fullName: `${prefix} Candidate`,
      email: `${prefix}@example.com`,
      ...(userId ? { userId } : {})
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
  status: "INTERVIEW" | "OFFER" | "REJECTED" = "INTERVIEW"
) {
  return prisma.application.create({
    data: { organizationId, jobId, candidateId, createdById, status }
  });
}

function hoursFromNow(hours: number) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("reminder validation", () => {
  it("validates dispatch scope and reminder window bounds", () => {
    expect(dispatchRemindersSchema.safeParse({}).success).toBe(true);
    expect(
      dispatchRemindersSchema.safeParse({
        organizationId: randomUUID(),
        interviewWindowHours: 24,
        offerWindowHours: 48
      }).success
    ).toBe(true);
    expect(dispatchRemindersSchema.safeParse({ organizationId: "bad" }).success).toBe(false);
    expect(dispatchRemindersSchema.safeParse({ interviewWindowHours: 0 }).success).toBe(false);
    expect(dispatchRemindersSchema.safeParse({ offerWindowHours: 169 }).success).toBe(false);
    expect(dispatchRemindersSchema.safeParse({ unexpected: true }).success).toBe(false);
  });
});

describe("reminder dispatch API", () => {
  it("dispatches due interview and offer reminders once, scoped by organization, and isolates tenants", async () => {
    const superAdmin = await createUser("reminder-super", "SUPER_ADMIN");
    const orgA = await setupOrg("reminder-a");
    const orgB = await setupOrg("reminder-b");
    const candidateA = await createUser("reminder-cand-a", "CANDIDATE");
    const candidateA2 = await createUser("reminder-cand-a2", "CANDIDATE");
    const candidateB = await createUser("reminder-cand-b", "CANDIDATE");
    const declinedCandidate = await createUser("reminder-cand-declined", "CANDIDATE");
    const cancelledCandidate = await createUser("reminder-cand-cancelled", "CANDIDATE");
    const farCandidate = await createUser("reminder-cand-far", "CANDIDATE");

    const jobA = await seedJob(orgA.org.id, orgA.user.id);
    const jobB = await seedJob(orgB.org.id, orgB.user.id);

    const profileA = await seedCandidate(orgA.org.id, "reminder-cand-a", candidateA.user.id);
    const profileA2 = await seedCandidate(orgA.org.id, "reminder-cand-a2", candidateA2.user.id);
    const profileB = await seedCandidate(orgB.org.id, "reminder-cand-b", candidateB.user.id);
    const declinedProfile = await seedCandidate(
      orgA.org.id,
      "reminder-cand-declined",
      declinedCandidate.user.id
    );
    const cancelledProfile = await seedCandidate(
      orgA.org.id,
      "reminder-cand-cancelled",
      cancelledCandidate.user.id
    );
    const farProfile = await seedCandidate(orgA.org.id, "reminder-cand-far", farCandidate.user.id);

    const appA = await seedApplication(orgA.org.id, jobA.id, profileA.id, orgA.user.id);
    const appA2 = await seedApplication(orgA.org.id, jobA.id, profileA2.id, orgA.user.id, "OFFER");
    const appB = await seedApplication(orgB.org.id, jobB.id, profileB.id, orgB.user.id, "OFFER");
    const declinedApp = await seedApplication(
      orgA.org.id,
      jobA.id,
      declinedProfile.id,
      orgA.user.id
    );
    const cancelledApp = await seedApplication(
      orgA.org.id,
      jobA.id,
      cancelledProfile.id,
      orgA.user.id
    );
    const farApp = await seedApplication(orgA.org.id, jobA.id, farProfile.id, orgA.user.id);

    const dueInterview = await prisma.interview.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: appA.id,
        interviewerId: orgA.user.id,
        createdById: orgA.user.id,
        title: "Near Interview A",
        scheduledAt: hoursFromNow(2),
        durationMinutes: 60
      }
    });
    await prisma.interview.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: declinedApp.id,
        interviewerId: orgA.user.id,
        createdById: orgA.user.id,
        title: "Declined Interview",
        scheduledAt: hoursFromNow(2),
        candidateResponse: "DECLINED"
      }
    });
    await prisma.interview.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: cancelledApp.id,
        interviewerId: orgA.user.id,
        createdById: orgA.user.id,
        title: "Cancelled Interview",
        scheduledAt: hoursFromNow(2),
        status: "CANCELLED"
      }
    });
    const farInterview = await prisma.interview.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: farApp.id,
        interviewerId: orgA.user.id,
        createdById: orgA.user.id,
        title: "Far Interview",
        scheduledAt: hoursFromNow(72)
      }
    });
    const dueInterviewB = await prisma.interview.create({
      data: {
        organizationId: orgB.org.id,
        applicationId: appB.id,
        interviewerId: orgB.user.id,
        createdById: orgB.user.id,
        title: "Near Interview B",
        scheduledAt: hoursFromNow(3)
      }
    });

    const dueOffer = await prisma.offer.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: appA2.id,
        candidateId: profileA2.id,
        jobId: jobA.id,
        createdById: orgA.user.id,
        title: "Near Expiring Offer A",
        employmentType: "FULL_TIME",
        salary: 100000,
        currency: "USD",
        salaryPeriod: "YEAR",
        startDate: hoursFromNow(240),
        expiresAt: hoursFromNow(10),
        status: "SENT",
        sentAt: new Date()
      }
    });
    const farOffer = await prisma.offer.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: appA2.id,
        candidateId: profileA2.id,
        jobId: jobA.id,
        createdById: orgA.user.id,
        title: "Far Offer A",
        employmentType: "FULL_TIME",
        salary: 100000,
        currency: "USD",
        salaryPeriod: "YEAR",
        startDate: hoursFromNow(240),
        expiresAt: hoursFromNow(24 * 10),
        status: "SENT",
        sentAt: new Date()
      }
    });
    const expiredOffer = await prisma.offer.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: appA2.id,
        candidateId: profileA2.id,
        jobId: jobA.id,
        createdById: orgA.user.id,
        title: "Already Expired Offer A",
        employmentType: "FULL_TIME",
        salary: 100000,
        currency: "USD",
        salaryPeriod: "YEAR",
        startDate: hoursFromNow(240),
        expiresAt: hoursFromNow(-1),
        status: "SENT",
        sentAt: hoursFromNow(-48)
      }
    });
    const dueOfferB = await prisma.offer.create({
      data: {
        organizationId: orgB.org.id,
        applicationId: appB.id,
        candidateId: profileB.id,
        jobId: jobB.id,
        createdById: orgB.user.id,
        title: "Near Expiring Offer B",
        employmentType: "FULL_TIME",
        salary: 90000,
        currency: "USD",
        salaryPeriod: "YEAR",
        startDate: hoursFromNow(240),
        expiresAt: hoursFromNow(12),
        status: "SENT",
        sentAt: new Date()
      }
    });

    const unauthenticated = await request(app).post("/api/v1/reminders/dispatch").send({});
    expect(unauthenticated.status).toBe(401);
    const orgAdminAttempt = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(orgA.token, orgA.org.id))
      .send({ organizationId: orgA.org.id });
    expect(orgAdminAttempt.status).toBe(403);
    const invalidWindow = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(superAdmin.token))
      .send({ organizationId: orgA.org.id, interviewWindowHours: 0 });
    expect(invalidWindow.status).toBe(400);

    // Scope dispatch to org A only.
    const scoped = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(superAdmin.token))
      .send({ organizationId: orgA.org.id });
    expect(scoped.status).toBe(200);
    expect(scoped.body.data.dispatch).toMatchObject({
      organizationId: orgA.org.id,
      interviewReminders: 1,
      offerReminders: 1,
      total: 2
    });

    const notifA = await prisma.notification.findMany({
      where: { organizationId: orgA.org.id },
      orderBy: { createdAt: "asc" }
    });
    const interviewReminders = notifA.filter((item) => item.type === "INTERVIEW_REMINDER");
    const offerReminders = notifA.filter((item) => item.type === "OFFER_REMINDER");
    expect(interviewReminders).toHaveLength(1);
    expect(interviewReminders[0]).toMatchObject({
      recipientUserId: candidateA.user.id,
      recipientEmail: candidateA.user.email
    });
    expect(interviewReminders[0]?.metadata).toMatchObject({
      interviewId: dueInterview.id,
      applicationId: appA.id,
      jobTitle: "Reminder Engineer"
    });
    expect(offerReminders).toHaveLength(1);
    expect(offerReminders[0]).toMatchObject({
      recipientUserId: candidateA2.user.id,
      recipientEmail: candidateA2.user.email
    });
    expect(offerReminders[0]?.metadata).toMatchObject({
      offerId: dueOffer.id,
      applicationId: appA2.id
    });
    // The already-expired offer was settled by expiry before reminders were selected.
    expect(notifA.some((item) => item.type === "OFFER_WITHDRAWN")).toBe(true);
    expect(
      notifA.some(
        (item) =>
          item.type === "OFFER_REMINDER" &&
          (item.metadata as { offerId?: string } | null)?.offerId === expiredOffer.id
      )
    ).toBe(false);

    const [flaggedInterview, farFlagged, flaggedOffer, farOfferRow, expiredOfferRow] =
      await Promise.all([
        prisma.interview.findUniqueOrThrow({ where: { id: dueInterview.id } }),
        prisma.interview.findUniqueOrThrow({ where: { id: farInterview.id } }),
        prisma.offer.findUniqueOrThrow({ where: { id: dueOffer.id } }),
        prisma.offer.findUniqueOrThrow({ where: { id: farOffer.id } }),
        prisma.offer.findUniqueOrThrow({ where: { id: expiredOffer.id } })
      ]);
    expect(flaggedInterview.reminderSentAt).toBeTruthy();
    expect(farFlagged.reminderSentAt).toBeNull();
    expect(flaggedOffer.reminderSentAt).toBeTruthy();
    expect(farOfferRow.reminderSentAt).toBeNull();
    expect(expiredOfferRow.status).toBe("EXPIRED");
    expect(expiredOfferRow.reminderSentAt).toBeNull();

    // Org B was untouched by the scoped dispatch (tenant isolation).
    expect(await prisma.notification.count({ where: { organizationId: orgB.org.id } })).toBe(0);

    // Re-dispatching is idempotent and does not duplicate reminders.
    const repeated = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(superAdmin.token))
      .send({ organizationId: orgA.org.id });
    expect(repeated.status).toBe(200);
    expect(repeated.body.data.dispatch).toMatchObject({
      interviewReminders: 0,
      offerReminders: 0,
      total: 0
    });
    expect(
      await prisma.notification.count({
        where: { organizationId: orgA.org.id, type: { in: ["INTERVIEW_REMINDER", "OFFER_REMINDER"] } }
      })
    ).toBe(2);

    // Global dispatch catches org B's due reminders only.
    const globalDispatch = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(superAdmin.token))
      .send({});
    expect(globalDispatch.status).toBe(200);
    expect(globalDispatch.body.data.dispatch).toMatchObject({
      organizationId: null,
      interviewReminders: 1,
      offerReminders: 1,
      total: 2
    });

    const notifB = await prisma.notification.findMany({ where: { organizationId: orgB.org.id } });
    expect(notifB.filter((item) => item.type === "INTERVIEW_REMINDER")).toHaveLength(1);
    expect(notifB.filter((item) => item.type === "OFFER_REMINDER")).toHaveLength(1);
    expect(
      notifB.find((item) => item.type === "INTERVIEW_REMINDER")?.metadata
    ).toMatchObject({ interviewId: dueInterviewB.id });
    expect(
      notifB.find((item) => item.type === "OFFER_REMINDER")?.metadata
    ).toMatchObject({ offerId: dueOfferB.id });
    expect(
      (await prisma.interview.findUniqueOrThrow({ where: { id: dueInterviewB.id } })).reminderSentAt
    ).toBeTruthy();

    // Candidate own notification feed returns only their own tenant's reminders.
    const candidateBFeed = await request(app)
      .get("/api/v1/notifications")
      .set(authed(candidateB.token));
    expect(candidateBFeed.status).toBe(200);
    const feedTypes = candidateBFeed.body.data.items.map((item: { type: string }) => item.type);
    expect(feedTypes).toContain("INTERVIEW_REMINDER");
    expect(feedTypes).toContain("OFFER_REMINDER");
    expect(
      candidateBFeed.body.data.items.every(
        (item: { organizationId: string }) => item.organizationId === orgB.org.id
      )
    ).toBe(true);

    const candidateAFeed = await request(app)
      .get("/api/v1/notifications")
      .set(authed(candidateA.token));
    expect(candidateAFeed.status).toBe(200);
    expect(
      candidateAFeed.body.data.items.some(
        (item: { type: string }) => item.type === "INTERVIEW_REMINDER"
      )
    ).toBe(true);
    expect(
      candidateAFeed.body.data.items.some(
        (item: { organizationId: string; type: string }) =>
          item.organizationId === orgB.org.id || item.type === "OFFER_REMINDER"
      )
    ).toBe(false);

    // Window override expands the due window without touching already-reminded rows.
    const longWindow = hoursFromNow(30);
    const longInterview = await prisma.interview.create({
      data: {
        organizationId: orgA.org.id,
        applicationId: farApp.id,
        interviewerId: orgA.user.id,
        createdById: orgA.user.id,
        title: "Thirty Hour Interview",
        scheduledAt: longWindow
      }
    });
    const overridden = await request(app)
      .post("/api/v1/reminders/dispatch")
      .set(authed(superAdmin.token))
      .send({ organizationId: orgA.org.id, interviewWindowHours: 48 });
    expect(overridden.status).toBe(200);
    expect(overridden.body.data.dispatch).toMatchObject({
      interviewReminders: 1,
      offerReminders: 0
    });
    expect(
      (await prisma.interview.findUniqueOrThrow({ where: { id: longInterview.id } })).reminderSentAt
    ).toBeTruthy();
  });
});
