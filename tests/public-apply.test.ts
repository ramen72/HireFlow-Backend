import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";
import type { Role } from "../src/types/index.js";
import {
  publicApplyBySlugParamsSchema,
  publicApplyBySlugSchema
} from "../src/modules/candidate-portal/candidate-portal.validation.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000102";

async function createUser(prefix: string, role: Role, email?: string) {
  const suffix = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: email ?? `${prefix}-${suffix}@example.com`,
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

async function seedJob(
  organizationId: string,
  createdById: string,
  overrides: {
    status?: "DRAFT" | "PUBLISHED" | "PAUSED" | "EXPIRED" | "CLOSED" | "ARCHIVED";
    expiresAt?: Date | null;
    applicationDeadline?: Date | null;
    slug?: string;
  } = {}
) {
  const suffix = randomUUID().slice(0, 12);
  return prisma.job.create({
    data: {
      organizationId,
      createdById,
      title: "Public Apply Engineer",
      slug: overrides.slug ?? `public-apply-${suffix}`,
      jobCode: `JOB-${suffix}`,
      description: "Apply through the public job page.",
      employmentType: "FULL_TIME",
      workplaceType: "REMOTE",
      experienceLevel: "MID",
      status: overrides.status ?? "PUBLISHED",
      publishedAt: new Date(),
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {}),
      ...(overrides.applicationDeadline !== undefined
        ? { applicationDeadline: overrides.applicationDeadline }
        : {})
    }
  });
}

function publicApplicationPayload(overrides: Record<string, unknown> = {}) {
  return {
    fullName: "Public Applicant",
    email: "Public.Applicant@Example.com",
    phone: "+1-555-0100",
    location: "Remote",
    headline: "Backend Engineer",
    coverLetter: "I would like to apply.",
    ...overrides
  };
}

function authHeaders(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("public apply-by-slug validation", () => {
  it("requires applicant identity and rejects unknown fields", () => {
    expect(
      publicApplyBySlugSchema.safeParse({
        fullName: "Ada Lovelace",
        email: "ada@example.com"
      }).success
    ).toBe(true);
    expect(
      publicApplyBySlugSchema.safeParse(
        publicApplicationPayload({ source: "PUBLIC_APPLY" })
      ).success
    ).toBe(true);
    expect(publicApplyBySlugSchema.safeParse({ fullName: "Ada", email: "not-an-email" }).success).toBe(false);
    expect(publicApplyBySlugSchema.safeParse({ email: "ada@example.com" }).success).toBe(false);
    expect(publicApplyBySlugSchema.safeParse({ fullName: "Ada", email: "ada@example.com", admin: true }).success).toBe(false);
    expect(publicApplyBySlugParamsSchema.safeParse({ slug: "backend-engineer" }).success).toBe(true);
    expect(publicApplyBySlugParamsSchema.safeParse({ slug: "   " }).success).toBe(false);
  });
});

describe("public apply-by-slug API", () => {
  it("submits an anonymous application, creates an unowned profile, notifies, and can be claimed later", async () => {
    const { admin, org } = await setupOrg("public-apply");
    const job = await seedJob(org.id, admin.user.id);
    const slug = job.slug;

    const submitted = await request(app)
      .post(`/api/v1/public/jobs/${slug}/apply`)
      .send(publicApplicationPayload());
    expect(submitted.status).toBe(201);
    const application = submitted.body.data.application;
    expect(application).toMatchObject({
      organizationId: org.id,
      jobId: job.id,
      status: "APPLIED",
      source: "PUBLIC_APPLY",
      coverLetter: "I would like to apply.",
      resumeId: null
    });
    expect(application).not.toHaveProperty("createdById");
    expect(application).not.toHaveProperty("notes");

    const stored = await prisma.application.findUniqueOrThrow({
      where: { id: application.id },
      include: { candidate: true, statusHistory: true }
    });
    expect(stored.createdById).toBe(admin.user.id);
    expect(stored.candidate).toMatchObject({
      organizationId: org.id,
      fullName: "Public Applicant",
      email: "public.applicant@example.com",
      phone: "+1-555-0100",
      location: "Remote",
      headline: "Backend Engineer",
      userId: null,
      status: "ACTIVE"
    });
    expect(stored.statusHistory).toHaveLength(1);
    expect(stored.statusHistory[0]).toMatchObject({
      fromStatus: null,
      toStatus: "APPLIED",
      changedById: null,
      note: null
    });

    const notifications = await prisma.notification.findMany({
      where: { organizationId: org.id, type: "APPLICATION_SUBMITTED" }
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      recipientEmail: "public.applicant@example.com",
      recipientUserId: null
    });
    expect(notifications[0]?.metadata).toMatchObject({
      applicationId: application.id,
      jobId: job.id,
      source: "PUBLIC_APPLY"
    });

    const duplicate = await request(app)
      .post(`/api/v1/public/jobs/${slug}/apply`)
      .send(publicApplicationPayload({ fullName: "Duplicate Attempt" }));
    expect(duplicate.status).toBe(409);

    const invalid = await request(app)
      .post(`/api/v1/public/jobs/${slug}/apply`)
      .send({ fullName: "Missing Email" });
    expect(invalid.status).toBe(400);
    const unknownField = await request(app)
      .post(`/api/v1/public/jobs/${slug}/apply`)
      .send(publicApplicationPayload({ unexpected: true }));
    expect(unknownField.status).toBe(400);

    // Registering/applying with the same email claims the unowned profile and application.
    const candidate = await createUser("public-apply-cand", "CANDIDATE", "public.applicant@example.com");
    const portalApplications = await request(app)
      .get("/api/v1/candidate/applications")
      .set(authHeaders(candidate.token));
    expect(portalApplications.status).toBe(200);
    expect(
      portalApplications.body.data.items.map((item: { id: string }) => item.id)
    ).toContain(application.id);

    const claimedProfile = await prisma.candidateProfile.findUniqueOrThrow({
      where: { id: stored.candidate.id }
    });
    expect(claimedProfile.userId).toBe(candidate.user.id);

    const portalNotifications = await request(app)
      .get("/api/v1/notifications")
      .set(authHeaders(candidate.token));
    expect(portalNotifications.status).toBe(200);
    expect(
      portalNotifications.body.data.items.some(
        (item: { type: string; recipientEmail: string }) =>
          item.type === "APPLICATION_SUBMITTED" &&
          item.recipientEmail === "public.applicant@example.com"
      )
    ).toBe(true);
  });

  it("rejects unpublished, expired, closed-deadline, and inactive-organization jobs by slug", async () => {
    const { admin, org } = await setupOrg("public-apply-availability");
    const draft = await seedJob(org.id, admin.user.id, { status: "DRAFT" });
    const pastExpiry = await seedJob(org.id, admin.user.id, {
      expiresAt: new Date(Date.now() - 60_000)
    });
    const pastDeadline = await seedJob(org.id, admin.user.id, {
      applicationDeadline: new Date(Date.now() - 60_000)
    });
    const paused = await seedJob(org.id, admin.user.id, { status: "PAUSED" });

    const draftAttempt = await request(app)
      .post(`/api/v1/public/jobs/${draft.slug}/apply`)
      .send(publicApplicationPayload());
    expect(draftAttempt.status).toBe(404);

    const expiredAttempt = await request(app)
      .post(`/api/v1/public/jobs/${pastExpiry.slug}/apply`)
      .send(publicApplicationPayload());
    expect(expiredAttempt.status).toBe(404);
    expect(
      (await prisma.job.findUniqueOrThrow({ where: { id: pastExpiry.id } })).status
    ).toBe("EXPIRED");

    const deadlineAttempt = await request(app)
      .post(`/api/v1/public/jobs/${pastDeadline.slug}/apply`)
      .send(publicApplicationPayload());
    expect(deadlineAttempt.status).toBe(409);

    const pausedAttempt = await request(app)
      .post(`/api/v1/public/jobs/${paused.slug}/apply`)
      .send(publicApplicationPayload());
    expect(pausedAttempt.status).toBe(404);

    const missingAttempt = await request(app)
      .post(`/api/v1/public/jobs/does-not-exist-${randomUUID()}/apply`)
      .send(publicApplicationPayload());
    expect(missingAttempt.status).toBe(404);

    const activeJob = await seedJob(org.id, admin.user.id);
    await prisma.organization.update({ where: { id: org.id }, data: { status: "SUSPENDED" } });
    const suspendedAttempt = await request(app)
      .post(`/api/v1/public/jobs/${activeJob.slug}/apply`)
      .send(publicApplicationPayload());
    expect(suspendedAttempt.status).toBe(404);

    expect(await prisma.application.count({ where: { organizationId: org.id } })).toBe(0);
    expect(await prisma.candidateProfile.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it("resolves the organization from the slug and isolates public applications across tenants", async () => {
    const orgA = await setupOrg("public-apply-a");
    const orgB = await setupOrg("public-apply-b");
    const jobA = await seedJob(orgA.org.id, orgA.admin.user.id);
    const jobB = await seedJob(orgB.org.id, orgB.admin.user.id);
    const sharedEmail = `shared-${randomUUID().slice(0, 8)}@example.com`;

    const submittedA = await request(app)
      .post(`/api/v1/public/jobs/${jobA.slug}/apply`)
      .send(publicApplicationPayload({ email: sharedEmail, fullName: "Shared Candidate" }));
    expect(submittedA.status).toBe(201);
    expect(submittedA.body.data.application.organizationId).toBe(orgA.org.id);

    const submittedB = await request(app)
      .post(`/api/v1/public/jobs/${jobB.slug}/apply`)
      .send(publicApplicationPayload({ email: sharedEmail, fullName: "Shared Candidate" }));
    expect(submittedB.status).toBe(201);
    expect(submittedB.body.data.application.organizationId).toBe(orgB.org.id);
    const applicationAId = submittedA.body.data.application.id as string;
    const applicationBId = submittedB.body.data.application.id as string;

    // Same email yields one org-scoped profile per tenant, not cross-tenant reuse.
    const profiles = await prisma.candidateProfile.findMany({
      where: { email: { equals: sharedEmail, mode: "insensitive" } }
    });
    expect(profiles).toHaveLength(2);
    expect(profiles.map((profile) => profile.organizationId).sort()).toEqual(
      [orgA.org.id, orgB.org.id].sort()
    );

    const listA = await request(app)
      .get("/api/v1/applications")
      .set(authHeaders(orgA.admin.token, orgA.org.id));
    expect(listA.status).toBe(200);
    expect(listA.body.data.items.map((item: { id: string }) => item.id)).toEqual([applicationAId]);

    const listB = await request(app)
      .get("/api/v1/applications")
      .set(authHeaders(orgB.admin.token, orgB.org.id));
    expect(listB.status).toBe(200);
    expect(listB.body.data.items.map((item: { id: string }) => item.id)).toEqual([applicationBId]);

    const foreignA = await request(app)
      .get(`/api/v1/applications/${applicationBId}`)
      .set(authHeaders(orgA.admin.token, orgA.org.id));
    expect(foreignA.status).toBe(404);

    const foreignB = await request(app)
      .get(`/api/v1/applications/${applicationAId}`)
      .set(authHeaders(orgB.admin.token, orgB.org.id));
    expect(foreignB.status).toBe(404);
  });
});
