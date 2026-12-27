import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import {
  createPortalApplicationSchema,
  respondPortalInterviewSchema,
  updatePortalProfileSchema
} from "../src/modules/candidate-portal/candidate-portal.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000096";

type OrgRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";

function pdfBuffer(content = "Candidate portal resume"): Buffer {
  return Buffer.from(`%PDF-1.7\n${content}\n%%EOF`);
}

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

async function seedJob(organizationId: string, createdById: string, overrides: { status?: "PUBLISHED" | "DRAFT" | "CLOSED"; expiresAt?: Date | null } = {}) {
  const suffix = randomUUID();
  const status = overrides.status ?? "PUBLISHED";
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Backend Engineer",
      slug: `portal-job-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Build backend services.",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status,
      publishedAt: status === "PUBLISHED" ? new Date() : null,
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {})
    }
  });
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("candidate portal validation", () => {
  it("validates profile, application, and interview response payloads", () => {
    expect(updatePortalProfileSchema.safeParse({ headline: "Backend Engineer", skills: ["TypeScript"] }).success).toBe(true);
    expect(updatePortalProfileSchema.safeParse({ email: "spoof@example.com" }).success).toBe(false);
    expect(createPortalApplicationSchema.safeParse({ jobId: randomUUID(), coverLetter: "Interested" }).success).toBe(true);
    expect(createPortalApplicationSchema.safeParse({ jobId: "not-a-uuid" }).success).toBe(false);
    expect(respondPortalInterviewSchema.safeParse({ response: "CONFIRMED" }).success).toBe(true);
    expect(respondPortalInterviewSchema.safeParse({ response: "PENDING" }).success).toBe(false);
  });
});

describe("candidate portal API", () => {
  it("claims matching profiles, manages own profile/resume, applies, and withdraws with append-only history", async () => {
    const { org, user: admin } = await setupOrg("portal-self");
    const job = await seedJob(org.id, admin.id);
    const candidate = await createUser("portal-self-candidate", "CANDIDATE");
    const seededProfile = await prisma.candidateProfile.create({
      data: {
        fullName: "Candidate Self",
        email: candidate.user.email,
        phone: "+8801700000000"
      }
    });

    const profiles = await request(app).get("/api/v1/candidate/profiles").set(authed(candidate.token));
    expect(profiles.status).toBe(200);
    expect(profiles.body.data.items).toHaveLength(1);
    expect(profiles.body.data.items[0].id).toBe(seededProfile.id);

    const updated = await request(app)
      .patch(`/api/v1/candidate/profiles/${seededProfile.id}`)
      .set(authed(candidate.token))
      .send({ headline: "Backend Engineer", skills: ["TypeScript", "PostgreSQL"], experienceYears: 4 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.profile.headline).toBe("Backend Engineer");

    const upload = await request(app)
      .post(`/api/v1/candidate/profiles/${seededProfile.id}/resumes`)
      .set(authed(candidate.token))
      .attach("resume", pdfBuffer(), { filename: "resume.pdf", contentType: "application/pdf" });
    expect(upload.status).toBe(201);
    const resumeId = upload.body.data.resume.id as string;

    const download = await request(app)
      .get(`/api/v1/candidate/profiles/${seededProfile.id}/resumes/${resumeId}/download`)
      .set(authed(candidate.token));
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toContain("application/pdf");
    expect(download.body.toString()).toContain("Candidate portal resume");

    const apply = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: job.id, resumeId, coverLetter: "Excited to apply" });
    expect(apply.status).toBe(201);
    expect(apply.body.data.application.status).toBe("APPLIED");
    expect(apply.body.data.application.resumeId).toBe(resumeId);
    const applicationId = apply.body.data.application.id as string;

    const duplicate = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: job.id });
    expect(duplicate.status).toBe(409);

    const detail = await request(app)
      .get(`/api/v1/candidate/applications/${applicationId}`)
      .set(authed(candidate.token));
    expect(detail.status).toBe(200);
    expect(detail.body.data.application.statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual(["APPLIED"]);
    expect(detail.body.data.application.offers).toEqual([]);

    const withdraw = await request(app)
      .post(`/api/v1/candidate/applications/${applicationId}/withdraw`)
      .set(authed(candidate.token))
      .send({ note: "Accepted another role" });
    expect(withdraw.status).toBe(200);
    expect(withdraw.body.data.application.status).toBe("WITHDRAWN");
    expect(withdraw.body.data.application.statusHistory.map((h: { toStatus: string }) => h.toStatus)).toEqual([
      "APPLIED",
      "WITHDRAWN"
    ]);

    const again = await request(app)
      .post(`/api/v1/candidate/applications/${applicationId}/withdraw`)
      .set(authed(candidate.token))
      .send({});
    expect(again.status).toBe(409);
  });

  it("isolates candidate ownership across users and lets candidates apply to multiple organizations", async () => {
    const orgA = await setupOrg("portal-iso-a");
    const orgB = await setupOrg("portal-iso-b");
    const jobA = await seedJob(orgA.org.id, orgA.user.id);
    const jobB = await seedJob(orgB.org.id, orgB.user.id);
    const jobDraft = await seedJob(orgA.org.id, orgA.user.id, { status: "DRAFT" });
    const jobExpired = await seedJob(orgA.org.id, orgA.user.id, { expiresAt: new Date(Date.now() - 60_000) });
    const candidateA = await createUser("portal-iso-cand-a", "CANDIDATE");
    const candidateB = await createUser("portal-iso-cand-b", "CANDIDATE");

    const appliedA = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidateA.token))
      .send({ jobId: jobA.id, source: "CAREERS_PAGE" });
    expect(appliedA.status).toBe(201);
    const applicationAId = appliedA.body.data.application.id as string;

    const appliedB = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidateA.token))
      .send({ jobId: jobB.id });
    expect(appliedB.status).toBe(201);
    expect(appliedB.body.data.application.organizationId).toBe(orgB.org.id);

    const profiles = await request(app).get("/api/v1/candidate/profiles").set(authed(candidateA.token));
    expect(profiles.status).toBe(200);
    expect(profiles.body.data.items).toHaveLength(1);

    const foreignGet = await request(app)
      .get(`/api/v1/candidate/applications/${applicationAId}`)
      .set(authed(candidateB.token));
    expect(foreignGet.status).toBe(404);

    const foreignWithdraw = await request(app)
      .post(`/api/v1/candidate/applications/${applicationAId}/withdraw`)
      .set(authed(candidateB.token))
      .send({});
    expect(foreignWithdraw.status).toBe(404);

    const draftApply = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidateB.token))
      .send({ jobId: jobDraft.id });
    expect(draftApply.status).toBe(409);

    const expiredApply = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidateB.token))
      .send({ jobId: jobExpired.id });
    expect(expiredApply.status).toBe(409);

    const profileA = await prisma.candidateProfile.findFirstOrThrow({
      where: { userId: candidateA.user.id }
    });
    const foreignProfile = await request(app)
      .get(`/api/v1/candidate/profiles/${profileA.id}`)
      .set(authed(candidateB.token));
    expect(foreignProfile.status).toBe(404);
  });

  it("provisions a single platform profile and resume immediately after signup, before any application", async () => {
    const candidate = await createUser("portal-fresh", "CANDIDATE");

    const profiles = await request(app).get("/api/v1/candidate/profiles").set(authed(candidate.token));
    expect(profiles.status).toBe(200);
    expect(profiles.body.data.items).toHaveLength(1);
    const profile = profiles.body.data.items[0];
    expect(profile.userId).toBe(candidate.user.id);
    expect(profile.email).toBe(candidate.user.email);
    expect(profile.fullName).toBe(candidate.user.name);
    expect(profile.organizationId).toBeUndefined();
    expect(profile.organization).toBeUndefined();
    expect(profile.resumes).toEqual([]);
    expect(
      await prisma.organizationCandidate.count({ where: { candidateId: profile.id } })
    ).toBe(0);

    const updated = await request(app)
      .patch(`/api/v1/candidate/profiles/${profile.id}`)
      .set(authed(candidate.token))
      .send({ headline: "Platform Engineer", skills: ["TypeScript", "PostgreSQL"], experienceYears: 3 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.profile.organizationId).toBeUndefined();
    expect(updated.body.data.profile.headline).toBe("Platform Engineer");

    const upload = await request(app)
      .post(`/api/v1/candidate/profiles/${profile.id}/resumes`)
      .set(authed(candidate.token))
      .attach("resume", pdfBuffer("Pre-application resume"), { filename: "pre-apply.pdf", contentType: "application/pdf" });
    expect(upload.status).toBe(201);
    expect(upload.body.data.resume.candidateId).toBe(profile.id);

    const stored = await prisma.candidateProfile.findMany({ where: { userId: candidate.user.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(profile.id);
    const resumes = await prisma.resume.findMany({ where: { candidateId: profile.id } });
    expect(resumes).toHaveLength(1);
    expect(resumes[0]?.originalName).toBe("pre-apply.pdf");

    const refreshed = await request(app).get("/api/v1/candidate/profiles").set(authed(candidate.token));
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.items).toHaveLength(1);
    expect(refreshed.body.data.items[0].resumes).toHaveLength(1);
  });

  it("reuses one cross-organization profile and only shows organizations resumes shared through their applications", async () => {
    const orgA = await setupOrg("portal-share-a");
    const orgB = await setupOrg("portal-share-b");
    const orgC = await setupOrg("portal-share-c");
    const jobA = await seedJob(orgA.org.id, orgA.user.id);
    const jobB = await seedJob(orgB.org.id, orgB.user.id);
    const candidate = await createUser("portal-share-candidate", "CANDIDATE");

    const profiles = await request(app).get("/api/v1/candidate/profiles").set(authed(candidate.token));
    expect(profiles.status).toBe(200);
    const profileId = profiles.body.data.items[0].id as string;

    const sharedUpload = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/resumes`)
      .set(authed(candidate.token))
      .attach("resume", pdfBuffer("Shared resume"), { filename: "shared.pdf", contentType: "application/pdf" });
    expect(sharedUpload.status).toBe(201);
    const sharedResumeId = sharedUpload.body.data.resume.id as string;

    const privateUpload = await request(app)
      .post(`/api/v1/candidate/profiles/${profileId}/resumes`)
      .set(authed(candidate.token))
      .attach("resume", pdfBuffer("Private resume"), { filename: "private.pdf", contentType: "application/pdf" });
    expect(privateUpload.status).toBe(201);
    const privateResumeId = privateUpload.body.data.resume.id as string;

    const applyA = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: jobA.id, resumeId: sharedResumeId });
    expect(applyA.status).toBe(201);
    expect(applyA.body.data.application.candidateId).toBe(profileId);

    const applyB = await request(app)
      .post("/api/v1/candidate/applications")
      .set(authed(candidate.token))
      .send({ jobId: jobB.id, resumeId: sharedResumeId });
    expect(applyB.status).toBe(201);
    expect(applyB.body.data.application.candidateId).toBe(profileId);

    const afterApply = await request(app).get("/api/v1/candidate/profiles").set(authed(candidate.token));
    expect(afterApply.status).toBe(200);
    expect(afterApply.body.data.items).toHaveLength(1);
    expect(afterApply.body.data.items[0].resumes).toHaveLength(2);
    expect(
      await prisma.organizationCandidate.count({ where: { candidateId: profileId } })
    ).toBe(2);

    const orgAView = await request(app)
      .get(`/api/v1/candidates/${profileId}`)
      .set(authed(orgA.token, orgA.org.id));
    expect(orgAView.status).toBe(200);
    expect(orgAView.body.data.candidate.resumes.map((r: { id: string }) => r.id)).toEqual([sharedResumeId]);

    const orgBView = await request(app)
      .get(`/api/v1/candidates/${profileId}`)
      .set(authed(orgB.token, orgB.org.id));
    expect(orgBView.status).toBe(200);
    expect(orgBView.body.data.candidate.resumes.map((r: { id: string }) => r.id)).toEqual([sharedResumeId]);

    const orgASharedDownload = await request(app)
      .get(`/api/v1/candidates/${profileId}/resumes/${sharedResumeId}/download`)
      .set(authed(orgA.token, orgA.org.id));
    expect(orgASharedDownload.status).toBe(200);

    const orgAPrivateDownload = await request(app)
      .get(`/api/v1/candidates/${profileId}/resumes/${privateResumeId}/download`)
      .set(authed(orgA.token, orgA.org.id));
    expect(orgAPrivateDownload.status).toBe(404);

    const orgCView = await request(app)
      .get(`/api/v1/candidates/${profileId}`)
      .set(authed(orgC.token, orgC.org.id));
    expect(orgCView.status).toBe(404);
    const orgCDownload = await request(app)
      .get(`/api/v1/candidates/${profileId}/resumes/${sharedResumeId}/download`)
      .set(authed(orgC.token, orgC.org.id));
    expect(orgCDownload.status).toBe(404);
  });

  it("lets candidates confirm or decline scheduled interviews and rejects foreign or non-scheduled interviews", async () => {
    const { org, user: admin } = await setupOrg("portal-interview");
    const interviewer = await createUser("portal-interview-interviewer", "INTERVIEWER");
    await prisma.organizationMember.create({
      data: { organizationId: org.id, userId: interviewer.user.id, role: "INTERVIEWER" }
    });
    const job = await seedJob(org.id, admin.id);
    const candidate = await createUser("portal-interview-candidate", "CANDIDATE");
    const otherCandidate = await createUser("portal-interview-other", "CANDIDATE");
    const profile = await prisma.candidateProfile.create({
      data: { userId: candidate.user.id, fullName: "Interview Candidate", email: candidate.user.email }
    });
    const application = await prisma.application.create({
      data: {
        organizationId: org.id,
        jobId: job.id,
        candidateId: profile.id,
        createdById: admin.id,
        status: "INTERVIEW"
      }
    });
    const interview = await prisma.interview.create({
      data: {
        organizationId: org.id,
        applicationId: application.id,
        interviewerId: interviewer.user.id,
        createdById: admin.id,
        title: "Technical Interview",
        mode: "VIDEO",
        scheduledAt: new Date(Date.now() + 86_400_000),
        status: "SCHEDULED"
      }
    });

    const list = await request(app).get("/api/v1/candidate/interviews").set(authed(candidate.token));
    expect(list.status).toBe(200);
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0].candidateResponse).toBe("PENDING");

    const foreign = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/respond`)
      .set(authed(otherCandidate.token))
      .send({ response: "CONFIRMED" });
    expect(foreign.status).toBe(404);

    const confirmed = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/respond`)
      .set(authed(candidate.token))
      .send({ response: "CONFIRMED", note: "See you then" });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.interview.candidateResponse).toBe("CONFIRMED");
    expect(confirmed.body.data.interview.candidateResponseNote).toBe("See you then");

    await prisma.interview.update({ where: { id: interview.id }, data: { status: "COMPLETED" } });
    const completed = await request(app)
      .post(`/api/v1/candidate/interviews/${interview.id}/respond`)
      .set(authed(candidate.token))
      .send({ response: "DECLINED" });
    expect(completed.status).toBe(409);
  });
});
