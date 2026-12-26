import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import {
  createOfferSchema,
  updateOfferSchema,
  declineOfferSchema,
  offerQuerySchema
} from "../src/modules/offer/offer.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000095";

type OrgRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";

async function createUser(prefix: string, role: OrgRole) {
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
      title: "Platform Engineer",
      slug: `offer-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build platform.",
      employmentType: "FULL_TIME",
      workplaceType: "HYBRID",
      experienceLevel: "SENIOR",
      status: "PUBLISHED",
      publishedAt: new Date(),
      salaryCurrency: "USD",
      salaryPeriod: "YEAR"
    }
  });
}

async function seedApplication(organizationId: string, jobId: string, createdById: string, status: "SHORTLISTED" | "INTERVIEW" | "OFFER" = "SHORTLISTED") {
  const suffix = randomUUID();
  const candidate = await prisma.candidateProfile.create({
    data: { fullName: "Offer Candidate", email: `offer-${suffix}@example.com` }
  });
  await prisma.organizationCandidate.create({
    data: { organizationId, candidateId: candidate.id }
  });
  return prisma.application.create({
    data: { organizationId, jobId, candidateId: candidate.id, createdById, status }
  });
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

function offerPayload(applicationId: string, overrides: Record<string, unknown> = {}) {
  return {
    applicationId,
    salary: 120000,
    currency: "USD",
    salaryPeriod: "YEAR",
    startDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    benefits: "Health insurance",
    ...overrides
  };
}

describe("offer validation schemas", () => {
  it("accepts valid offer payloads and rejects invalid/expired values", () => {
    const applicationId = randomUUID();
    const valid = createOfferSchema.safeParse(offerPayload(applicationId));
    expect(valid.success).toBe(true);
    expect(createOfferSchema.safeParse(offerPayload(applicationId, { salary: -1 })).success).toBe(false);
    expect(createOfferSchema.safeParse(offerPayload(applicationId, { currency: "US" })).success).toBe(false);
    expect(
      createOfferSchema.safeParse(
        offerPayload(applicationId, { expiresAt: new Date(Date.now() - 1000).toISOString() })
      ).success
    ).toBe(false);
    expect(updateOfferSchema.safeParse({ salary: 130000 }).success).toBe(true);
    expect(updateOfferSchema.safeParse({ status: "ACCEPTED" }).success).toBe(false);
    expect(declineOfferSchema.safeParse({ reason: "Chose another offer" }).success).toBe(true);
    const query = offerQuerySchema.safeParse({ page: "2", limit: "10", status: "SENT" });
    expect(query.success).toBe(true);
    if (query.success) {
      expect(query.data.page).toBe(2);
      expect(query.data.limit).toBe(10);
    }
    expect(offerQuerySchema.safeParse({ status: "INVALID" }).success).toBe(false);
  });
});

describe("offer lifecycle API", () => {
  it("creates, updates, sends, accepts an offer and moves the application to HIRED with append-only events", async () => {
    const { user, token, org } = await setupOrg("offer-accept");
    const job = await seedJob(org.id, user.id);
    const application = await seedApplication(org.id, job.id, user.id);

    const created = await request(app)
      .post("/api/v1/offers")
      .set(authed(token, org.id))
      .send(offerPayload(application.id));
    expect(created.status).toBe(201);
    expect(created.body.data.offer.status).toBe("DRAFT");
    expect(created.body.data.offer.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(["DRAFT"]);
    const offerId = created.body.data.offer.id as string;

    const updated = await request(app)
      .patch(`/api/v1/offers/${offerId}`)
      .set(authed(token, org.id))
      .send({ salary: 130000, terms: "Standard terms" });
    expect(updated.status).toBe(200);
    expect(Number(updated.body.data.offer.salary)).toBe(130000);

    const duplicate = await request(app)
      .post("/api/v1/offers")
      .set(authed(token, org.id))
      .send(offerPayload(application.id));
    expect(duplicate.status).toBe(409);

    const sent = await request(app)
      .post(`/api/v1/offers/${offerId}/send`)
      .set(authed(token, org.id))
      .send({});
    expect(sent.status).toBe(200);
    expect(sent.body.data.offer.status).toBe("SENT");

    const appAfterSend = await prisma.application.findUniqueOrThrow({ where: { id: application.id } });
    expect(appAfterSend.status).toBe("OFFER");
    const historyAfterSend = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: application.id },
      orderBy: { createdAt: "asc" }
    });
    expect(historyAfterSend.map((h) => h.toStatus)).toEqual(["OFFER"]);

    const patchSent = await request(app)
      .patch(`/api/v1/offers/${offerId}`)
      .set(authed(token, org.id))
      .send({ salary: 140000 });
    expect(patchSent.status).toBe(409);

    const candidate = await prisma.candidateProfile.findUniqueOrThrow({ where: { id: application.candidateId } });
    const candidateUser = await prisma.user.create({
      data: {
        name: candidate.fullName,
        email: candidate.email,
        passwordHash: "not-used-in-tests",
        role: "CANDIDATE",
        status: "ACTIVE",
        emailVerifiedAt: new Date()
      }
    });
    await prisma.candidateProfile.update({ where: { id: candidate.id }, data: { userId: candidateUser.id } });
    const candidateToken = signAccessToken(candidateUser.id, "CANDIDATE", SESSION_ID);

    const candidateList = await request(app)
      .get("/api/v1/candidate/offers")
      .set(authed(candidateToken));
    expect(candidateList.status).toBe(200);
    expect(candidateList.body.data.items).toHaveLength(1);

    const accepted = await request(app)
      .post(`/api/v1/candidate/offers/${offerId}/accept`)
      .set(authed(candidateToken))
      .send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.offer.status).toBe("ACCEPTED");
    expect(accepted.body.data.offer.events.map((e: { toStatus: string }) => e.toStatus)).toEqual([
      "DRAFT",
      "SENT",
      "ACCEPTED"
    ]);

    const appAfterAccept = await prisma.application.findUniqueOrThrow({ where: { id: application.id } });
    expect(appAfterAccept.status).toBe("HIRED");
    expect(appAfterAccept.hiredAt).not.toBeNull();
    const historyAfterAccept = await prisma.applicationStatusHistory.findMany({
      where: { applicationId: application.id },
      orderBy: { createdAt: "asc" }
    });
    expect(historyAfterAccept.map((h) => h.toStatus)).toEqual(["OFFER", "HIRED"]);

    const acceptAgain = await request(app)
      .post(`/api/v1/candidate/offers/${offerId}/accept`)
      .set(authed(candidateToken))
      .send({});
    expect(acceptAgain.status).toBe(409);
  });

  it("supports decline, withdraw, expiry, draft visibility, and rejects invalid state transitions", async () => {
    const { user, token, org } = await setupOrg("offer-paths");
    const job = await seedJob(org.id, user.id);
    const declinedApp = await seedApplication(org.id, job.id, user.id);
    const withdrawnApp = await seedApplication(org.id, job.id, user.id);
    const expiredApp = await seedApplication(org.id, job.id, user.id);
    const appliedApp = await seedApplication(org.id, job.id, user.id, "OFFER");
    await prisma.application.update({ where: { id: appliedApp.id }, data: { status: "APPLIED" } });

    const appliedOfferAttempt = await request(app)
      .post("/api/v1/offers")
      .set(authed(token, org.id))
      .send(offerPayload(appliedApp.id));
    expect(appliedOfferAttempt.status).toBe(409);

    const makeSentOffer = async (applicationId: string) => {
      const created = await request(app)
        .post("/api/v1/offers")
        .set(authed(token, org.id))
        .send(offerPayload(applicationId));
      expect(created.status).toBe(201);
      const id = created.body.data.offer.id as string;
      const sent = await request(app)
        .post(`/api/v1/offers/${id}/send`)
        .set(authed(token, org.id))
        .send({});
      expect(sent.status).toBe(200);
      return id;
    };

    const declinedOfferId = await makeSentOffer(declinedApp.id);
    const declinedCandidate = await prisma.candidateProfile.findUniqueOrThrow({ where: { id: declinedApp.candidateId } });
    const declinedUser = await prisma.user.create({
      data: {
        name: declinedCandidate.fullName,
        email: declinedCandidate.email,
        passwordHash: "not-used-in-tests",
        role: "CANDIDATE",
        status: "ACTIVE",
        emailVerifiedAt: new Date()
      }
    });
    await prisma.candidateProfile.update({ where: { id: declinedCandidate.id }, data: { userId: declinedUser.id } });
    const declinedToken = signAccessToken(declinedUser.id, "CANDIDATE", SESSION_ID);

    const declined = await request(app)
      .post(`/api/v1/candidate/offers/${declinedOfferId}/decline`)
      .set(authed(declinedToken))
      .send({ reason: "Accepted another position" });
    expect(declined.status).toBe(200);
    expect(declined.body.data.offer.status).toBe("DECLINED");
    expect(declined.body.data.offer.declineReason).toBe("Accepted another position");
    const declinedAppAfter = await prisma.application.findUniqueOrThrow({ where: { id: declinedApp.id } });
    expect(declinedAppAfter.status).toBe("REJECTED");
    expect(declinedAppAfter.rejectedAt).not.toBeNull();

    const withdrawnOfferId = await makeSentOffer(withdrawnApp.id);
    const withdrawn = await request(app)
      .post(`/api/v1/offers/${withdrawnOfferId}/withdraw`)
      .set(authed(token, org.id))
      .send({});
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.data.offer.status).toBe("WITHDRAWN");
    const withdrawAgain = await request(app)
      .post(`/api/v1/offers/${withdrawnOfferId}/withdraw`)
      .set(authed(token, org.id))
      .send({});
    expect(withdrawAgain.status).toBe(409);

    const expiredOfferId = await makeSentOffer(expiredApp.id);
    await prisma.offer.update({
      where: { id: expiredOfferId },
      data: { expiresAt: new Date(Date.now() - 60_000) }
    });
    const expiredList = await request(app)
      .get("/api/v1/offers")
      .query({ status: "EXPIRED" })
      .set(authed(token, org.id));
    expect(expiredList.status).toBe(200);
    expect(expiredList.body.data.items.map((o: { id: string }) => o.id)).toContain(expiredOfferId);
    const expiredOffer = await prisma.offer.findUniqueOrThrow({ where: { id: expiredOfferId } });
    expect(expiredOffer.status).toBe("EXPIRED");

    const expiredCandidate = await prisma.candidateProfile.findUniqueOrThrow({ where: { id: expiredApp.candidateId } });
    const expiredUser = await prisma.user.create({
      data: {
        name: expiredCandidate.fullName,
        email: expiredCandidate.email,
        passwordHash: "not-used-in-tests",
        role: "CANDIDATE",
        status: "ACTIVE",
        emailVerifiedAt: new Date()
      }
    });
    await prisma.candidateProfile.update({ where: { id: expiredCandidate.id }, data: { userId: expiredUser.id } });
    const expiredToken = signAccessToken(expiredUser.id, "CANDIDATE", SESSION_ID);
    const acceptExpired = await request(app)
      .post(`/api/v1/candidate/offers/${expiredOfferId}/accept`)
      .set(authed(expiredToken))
      .send({});
    expect(acceptExpired.status).toBe(409);

    const draftApp = await seedApplication(org.id, job.id, user.id);
    const draft = await request(app)
      .post("/api/v1/offers")
      .set(authed(token, org.id))
      .send(offerPayload(draftApp.id));
    expect(draft.status).toBe(201);
    const draftId = draft.body.data.offer.id as string;
    const draftCandidate = await prisma.candidateProfile.findUniqueOrThrow({ where: { id: draftApp.candidateId } });
    const draftUser = await prisma.user.create({
      data: {
        name: draftCandidate.fullName,
        email: draftCandidate.email,
        passwordHash: "not-used-in-tests",
        role: "CANDIDATE",
        status: "ACTIVE",
        emailVerifiedAt: new Date()
      }
    });
    await prisma.candidateProfile.update({ where: { id: draftCandidate.id }, data: { userId: draftUser.id } });
    const draftToken = signAccessToken(draftUser.id, "CANDIDATE", SESSION_ID);
    const draftCandidateList = await request(app).get("/api/v1/candidate/offers").set(authed(draftToken));
    expect(draftCandidateList.status).toBe(200);
    expect(draftCandidateList.body.data.items).toHaveLength(0);
    const draftCandidateGet = await request(app)
      .get(`/api/v1/candidate/offers/${draftId}`)
      .set(authed(draftToken));
    expect(draftCandidateGet.status).toBe(404);
  });

  it("enforces tenant isolation and role restrictions for offers", async () => {
    const orgA = await setupOrg("offer-tenant-a");
    const orgB = await setupOrg("offer-tenant-b");
    const jobA = await seedJob(orgA.org.id, orgA.user.id);
    const applicationA = await seedApplication(orgA.org.id, jobA.id, orgA.user.id);
    const created = await request(app)
      .post("/api/v1/offers")
      .set(authed(orgA.token, orgA.org.id))
      .send(offerPayload(applicationA.id));
    expect(created.status).toBe(201);
    const offerId = created.body.data.offer.id as string;

    const foreignGet = await request(app)
      .get(`/api/v1/offers/${offerId}`)
      .set(authed(orgB.token, orgB.org.id));
    expect(foreignGet.status).toBe(404);

    const foreignUpdate = await request(app)
      .patch(`/api/v1/offers/${offerId}`)
      .set(authed(orgB.token, orgB.org.id))
      .send({ salary: 1 });
    expect(foreignUpdate.status).toBe(404);

    const foreignCreate = await request(app)
      .post("/api/v1/offers")
      .set(authed(orgB.token, orgB.org.id))
      .send(offerPayload(applicationA.id));
    expect(foreignCreate.status).toBe(409);

    const mismatchedHeader = await request(app)
      .get(`/api/v1/offers/${offerId}`)
      .set(authed(orgB.token, orgA.org.id));
    expect(mismatchedHeader.status).toBe(403);

    const interviewer = await createUser("offer-tenant-interviewer", "INTERVIEWER");
    await prisma.organizationMember.create({
      data: { organizationId: orgA.org.id, userId: interviewer.user.id, role: "INTERVIEWER" }
    });
    const interviewerRead = await request(app)
      .get(`/api/v1/offers/${offerId}`)
      .set(authed(interviewer.token, orgA.org.id));
    expect(interviewerRead.status).toBe(403);

    const hiringManager = await createUser("offer-tenant-hm", "HIRING_MANAGER");
    await prisma.organizationMember.create({
      data: { organizationId: orgA.org.id, userId: hiringManager.user.id, role: "HIRING_MANAGER" }
    });
    const hmRead = await request(app)
      .get(`/api/v1/offers/${offerId}`)
      .set(authed(hiringManager.token, orgA.org.id));
    expect(hmRead.status).toBe(200);
    const hmCreate = await request(app)
      .post("/api/v1/offers")
      .set(authed(hiringManager.token, orgA.org.id))
      .send(offerPayload(applicationA.id));
    expect(hmCreate.status).toBe(403);
  });
});
