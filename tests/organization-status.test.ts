import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000094";

async function createUser(prefix: string, role: "ORGANIZATION_ADMIN" | "SUPER_ADMIN" | "CANDIDATE") {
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

async function setupActiveOrg(prefix: string) {
  const admin = await createUser(prefix, "ORGANIZATION_ADMIN");
  const org = await prisma.organization.create({
    data: { name: `${prefix} Org`, slug: `${prefix}-${randomUUID()}`, createdById: admin.user.id }
  });
  await prisma.organizationMember.create({
    data: { organizationId: org.id, userId: admin.user.id, role: "ORGANIZATION_ADMIN" }
  });
  return { admin, org };
}

function authed(token: string, organizationId?: string) {
  return {
    Authorization: `Bearer ${token}`,
    ...(organizationId ? { "x-organization-id": organizationId } : {})
  };
}

describe("organization lifecycle status API", () => {
  it("lets SUPER_ADMIN suspend and reactivate an organization and blocks org access while inactive", async () => {
    const { admin, org } = await setupActiveOrg("org-status");
    const superAdmin = await createUser("org-status-super", "SUPER_ADMIN");
    const job = await prisma.job.create({
      data: {
        organizationId: org.id,
        createdById: admin.user.id,
        title: "Status Job",
        slug: `status-job-${randomUUID()}`,
        jobCode: `JOB-${randomUUID()}`,
        description: "Test",
        employmentType: "FULL_TIME",
        workplaceType: "ONSITE",
        experienceLevel: "MID",
        status: "PUBLISHED",
        publishedAt: new Date()
      }
    });

    const before = await request(app).get("/api/v1/jobs").set(authed(admin.token, org.id));
    expect(before.status).toBe(200);
    expect(before.body.data.items).toHaveLength(1);
    expect(job.id).toBeTruthy();

    const nonAdmin = await request(app)
      .patch(`/api/v1/organizations/${org.id}/status`)
      .set(authed(admin.token))
      .send({ status: "SUSPENDED" });
    expect(nonAdmin.status).toBe(403);

    const suspended = await request(app)
      .patch(`/api/v1/organizations/${org.id}/status`)
      .set(authed(superAdmin.token))
      .send({ status: "SUSPENDED" });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data.organization.status).toBe("SUSPENDED");

    const blocked = await request(app).get("/api/v1/jobs").set(authed(admin.token, org.id));
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toMatch(/not active/i);

    const reactivated = await request(app)
      .patch(`/api/v1/organizations/${org.id}/status`)
      .set(authed(superAdmin.token))
      .send({ status: "ACTIVE" });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.organization.status).toBe("ACTIVE");

    const restored = await request(app).get("/api/v1/jobs").set(authed(admin.token, org.id));
    expect(restored.status).toBe(200);

    const invalid = await request(app)
      .patch(`/api/v1/organizations/${org.id}/status`)
      .set(authed(superAdmin.token))
      .send({ status: "DELETED" });
    expect(invalid.status).toBe(400);

    await prisma.organization.update({ where: { id: org.id }, data: { status: "DELETED", deletedAt: new Date() } });
    const deleted = await request(app)
      .patch(`/api/v1/organizations/${org.id}/status`)
      .set(authed(superAdmin.token))
      .send({ status: "ACTIVE" });
    expect(deleted.status).toBe(404);
  });
});
