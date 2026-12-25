import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/prisma.js";
import { signAccessToken } from "../src/utils/jwt.js";

const SESSION_ID = "00000000-0000-4000-8000-000000000095";

type PlatformRole =
  | "SUPER_ADMIN"
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";
type OrgRole = Exclude<PlatformRole, "SUPER_ADMIN">;
type AccountStatus = "ACTIVE" | "BLOCKED" | "DELETED";

async function createUser(prefix: string, role: PlatformRole, status: AccountStatus = "ACTIVE") {
  const suffix = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      name: `${prefix} User`,
      email: `${prefix}-${suffix}@example.com`,
      passwordHash: "not-used-in-tests",
      role,
      status,
      emailVerifiedAt: new Date()
    }
  });
  return { user, token: signAccessToken(user.id, user.role, SESSION_ID) };
}

async function createOrg(prefix: string) {
  const owner = await createUser(`${prefix}-owner`, "ORGANIZATION_ADMIN");
  const org = await prisma.organization.create({
    data: {
      name: `${prefix} Org`,
      slug: `${prefix}-${randomUUID()}`,
      status: "ACTIVE",
      createdById: owner.user.id
    }
  });
  return { org, owner };
}

async function addMember(organizationId: string, userId: string, role: OrgRole) {
  return prisma.organizationMember.create({ data: { organizationId, userId, role } });
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("user administration API", () => {
  it("requires authentication and limits access to platform admins (mutations are super-admin only)", async () => {
    const candidate = await createUser("user-acc-target", "CANDIDATE");
    const superAdmin = await createUser("user-acc-super", "SUPER_ADMIN");
    const orgAdmin = await createUser("user-acc-orgadmin", "ORGANIZATION_ADMIN");
    const recruiter = await createUser("user-acc-recruiter", "RECRUITER");
    const { user: target } = candidate;

    expect((await request(app).get("/api/v1/users")).status).toBe(401);
    expect((await request(app).get("/api/v1/users/stats")).status).toBe(401);

    for (const token of [recruiter.token, candidate.token]) {
      expect((await request(app).get("/api/v1/users").set(auth(token))).status).toBe(403);
      expect((await request(app).get("/api/v1/users/stats").set(auth(token))).status).toBe(403);
    }

    // Organization admins may read their scoped list/stats, but never mutate.
    expect((await request(app).get("/api/v1/users").set(auth(orgAdmin.token))).status).toBe(200);
    expect((await request(app).get("/api/v1/users/stats").set(auth(orgAdmin.token))).status).toBe(200);

    const mutations = [
      request(app).patch(`/api/v1/users/${target.id}/role`).set(auth(orgAdmin.token)).send({ role: "RECRUITER" }),
      request(app).patch(`/api/v1/users/${target.id}/status`).set(auth(orgAdmin.token)).send({ status: "BLOCKED" }),
      request(app).delete(`/api/v1/users/${target.id}`).set(auth(orgAdmin.token)),
      request(app).patch(`/api/v1/users/${target.id}/role`).set(auth(superAdmin.token)).send({ role: "MODERATOR" }),
      request(app).patch(`/api/v1/users/${target.id}/status`).set(auth(superAdmin.token)).send({ status: "DELETED" }),
      request(app).patch(`/api/v1/users/${target.id}/role`).set(auth(superAdmin.token)).send({ role: "RECRUITER", extra: true })
    ];
    const results = await Promise.all(mutations);
    expect(results.map((res) => res.status)).toEqual([403, 403, 403, 400, 400, 400]);

    const badId = await request(app)
      .patch("/api/v1/users/not-a-uuid/role")
      .set(auth(superAdmin.token))
      .send({ role: "RECRUITER" });
    expect(badId.status).toBe(400);

    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(unchanged.role).toBe("CANDIDATE");
    expect(unchanged.status).toBe("ACTIVE");
  });

  it("lists every non-deleted user for a super admin with search, role/status filters and pagination, without password hashes", async () => {
    const superAdmin = await createUser("user-list-super", "SUPER_ADMIN");
    const orgAdmin = await createUser("user-list-orgadmin", "ORGANIZATION_ADMIN");
    const recruiter = await createUser("user-list-recruiter", "RECRUITER");
    const blocked = await createUser("user-list-blocked", "CANDIDATE", "BLOCKED");
    const deleted = await createUser("user-list-deleted", "CANDIDATE", "DELETED");

    const all = await request(app).get("/api/v1/users?limit=50").set(auth(superAdmin.token));
    expect(all.status).toBe(200);
    expect(all.body.success).toBe(true);
    const listedIds = all.body.data.items.map((u: { id: string }) => u.id);
    expect(listedIds).toEqual(
      expect.arrayContaining([superAdmin.user.id, orgAdmin.user.id, recruiter.user.id, blocked.user.id])
    );
    expect(listedIds).not.toContain(deleted.user.id);
    expect(all.body.data.pagination).toEqual({ page: 1, limit: 50, total: 4, totalPages: 1 });
    for (const item of all.body.data.items) {
      expect(item.passwordHash).toBeUndefined();
      expect(Object.keys(item).sort()).toEqual([
        "createdAt",
        "email",
        "emailVerifiedAt",
        "id",
        "name",
        "role",
        "status",
        "updatedAt"
      ]);
    }

    const blockedOnly = await request(app).get("/api/v1/users?status=BLOCKED").set(auth(superAdmin.token));
    expect(blockedOnly.body.data.items.map((u: { id: string }) => u.id)).toEqual([blocked.user.id]);
    expect(blockedOnly.body.data.items[0].status).toBe("BLOCKED");

    const deletedOnly = await request(app).get("/api/v1/users?status=DELETED").set(auth(superAdmin.token));
    expect(deletedOnly.body.data.items.map((u: { id: string }) => u.id)).toEqual([deleted.user.id]);

    const byRole = await request(app).get("/api/v1/users?role=RECRUITER").set(auth(superAdmin.token));
    expect(byRole.body.data.items.map((u: { id: string }) => u.id)).toEqual([recruiter.user.id]);

    const byName = await request(app)
      .get(`/api/v1/users?search=${encodeURIComponent("list-orgadmin")}`)
      .set(auth(superAdmin.token));
    expect(byName.body.data.items.map((u: { id: string }) => u.id)).toEqual([orgAdmin.user.id]);

    const byEmail = await request(app)
      .get(`/api/v1/users?search=${encodeURIComponent("LIST-BLOCKED")}`)
      .set(auth(superAdmin.token));
    expect(byEmail.body.data.items.map((u: { id: string }) => u.id)).toEqual([blocked.user.id]);

    const page1 = await request(app).get("/api/v1/users?page=1&limit=2").set(auth(superAdmin.token));
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });
    const page2 = await request(app).get("/api/v1/users?page=2&limit=2").set(auth(superAdmin.token));
    expect(page2.body.data.items).toHaveLength(2);
    expect(
      new Set([
        ...page1.body.data.items.map((u: { id: string }) => u.id),
        ...page2.body.data.items.map((u: { id: string }) => u.id)
      ]).size
    ).toBe(4);

    const invalidQuery = await request(app).get("/api/v1/users?limit=500").set(auth(superAdmin.token));
    expect(invalidQuery.status).toBe(400);
  });

  it("prevents a super admin from changing their own role or status, or deleting themselves", async () => {
    const root = await createUser("user-self-root", "SUPER_ADMIN");
    const superAdminCountBefore = await prisma.user.count({ where: { role: "SUPER_ADMIN" } });

    const selfDemote = await request(app)
      .patch(`/api/v1/users/${root.user.id}/role`)
      .set(auth(root.token))
      .send({ role: "ORGANIZATION_ADMIN" });
    expect(selfDemote.status).toBe(403);
    expect(selfDemote.body.message).toBe("You cannot change your own role");

    const selfSameRole = await request(app)
      .patch(`/api/v1/users/${root.user.id}/role`)
      .set(auth(root.token))
      .send({ role: "SUPER_ADMIN" });
    expect(selfSameRole.status).toBe(403);

    const selfBlock = await request(app)
      .patch(`/api/v1/users/${root.user.id}/status`)
      .set(auth(root.token))
      .send({ status: "BLOCKED" });
    expect(selfBlock.status).toBe(403);
    expect(selfBlock.body.message).toBe("You cannot change your own account status");

    const selfDelete = await request(app).delete(`/api/v1/users/${root.user.id}`).set(auth(root.token));
    expect(selfDelete.status).toBe(403);
    expect(selfDelete.body.message).toBe("You cannot delete your own account");

    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: root.user.id } });
    expect(fresh.role).toBe("SUPER_ADMIN");
    expect(fresh.status).toBe("ACTIVE");
    expect(await prisma.user.count({ where: { role: "SUPER_ADMIN" } })).toBe(superAdminCountBefore);
    // The actor keeps full access after the rejected attempts.
    expect((await request(app).get("/api/v1/users").set(auth(root.token))).status).toBe(200);
  });

  it("lets a super admin promote, demote, block, and reactivate another super admin, taking effect on the next request", async () => {
    const actor = await createUser("user-peer-actor", "SUPER_ADMIN");
    const peer = await createUser("user-peer-target", "SUPER_ADMIN");
    const candidate = await createUser("user-peer-candidate", "CANDIDATE");
    const peerSession = await prisma.refreshToken.create({
      data: {
        userId: peer.user.id,
        tokenHash: `hash-${randomUUID()}`,
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });

    expect((await request(app).get("/api/v1/users").set(auth(peer.token))).status).toBe(200);

    // Promote a regular user so peer super-admin management is exercised in both directions.
    const promoted = await request(app)
      .patch(`/api/v1/users/${candidate.user.id}/role`)
      .set(auth(actor.token))
      .send({ role: "SUPER_ADMIN" });
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.user.role).toBe("SUPER_ADMIN");
    expect(promoted.body.data.user.passwordHash).toBeUndefined();
    expect((await request(app).get("/api/v1/users").set(auth(candidate.token))).status).toBe(200);

    // Demote the seeded peer super admin: the stale access token must lose platform privileges immediately.
    const demoted = await request(app)
      .patch(`/api/v1/users/${peer.user.id}/role`)
      .set(auth(actor.token))
      .send({ role: "CANDIDATE" });
    expect(demoted.status).toBe(200);
    expect(demoted.body.data.user.role).toBe("CANDIDATE");
    expect(demoted.body.data.user.id).toBe(peer.user.id);
    expect((await request(app).get("/api/v1/users").set(auth(peer.token))).status).toBe(403);

    // Re-promoting the peer lets them act as super admin again, then the actor blocks them.
    const repromoted = await request(app)
      .patch(`/api/v1/users/${peer.user.id}/role`)
      .set(auth(actor.token))
      .send({ role: "SUPER_ADMIN" });
    expect(repromoted.status).toBe(200);
    expect((await request(app).get("/api/v1/users").set(auth(peer.token))).status).toBe(200);

    const blocked = await request(app)
      .patch(`/api/v1/users/${peer.user.id}/status`)
      .set(auth(actor.token))
      .send({ status: "BLOCKED" });
    expect(blocked.status).toBe(200);
    expect(blocked.body.data.user.status).toBe("BLOCKED");

    const peerAfterBlock = await request(app).get("/api/v1/users").set(auth(peer.token));
    expect(peerAfterBlock.status).toBe(403);
    expect(peerAfterBlock.body.message).toBe("Account is not active");
    const revoked = await prisma.refreshToken.findUniqueOrThrow({ where: { id: peerSession.id } });
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    const reactivated = await request(app)
      .patch(`/api/v1/users/${peer.user.id}/status`)
      .set(auth(actor.token))
      .send({ status: "ACTIVE" });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.user.status).toBe("ACTIVE");
    expect((await request(app).get("/api/v1/users").set(auth(peer.token))).status).toBe(200);

    // Unknown target ids return 404 without touching any other row.
    const missingId = randomUUID();
    const missingRole = await request(app)
      .patch(`/api/v1/users/${missingId}/role`)
      .set(auth(actor.token))
      .send({ role: "RECRUITER" });
    expect(missingRole.status).toBe(404);
    expect(missingRole.body.message).toBe("User not found");
  });

  it("soft-deletes a user, revokes their sessions, hides them from the default list, and rejects further changes", async () => {
    const actor = await createUser("user-del-actor", "SUPER_ADMIN");
    const target = await createUser("user-del-target", "RECRUITER");
    const session = await prisma.refreshToken.create({
      data: {
        userId: target.user.id,
        tokenHash: `hash-${randomUUID()}`,
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });

    const deleted = await request(app).delete(`/api/v1/users/${target.user.id}`).set(auth(actor.token));
    expect(deleted.status).toBe(200);
    expect(deleted.body.data).toEqual({});

    const row = await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } });
    expect(row.status).toBe("DELETED");
    const revoked = await prisma.refreshToken.findUniqueOrThrow({ where: { id: session.id } });
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    // Soft-deleted users are hidden by default but remain inspectable with an explicit status filter.
    const defaultList = await request(app).get("/api/v1/users").set(auth(actor.token));
    expect(defaultList.body.data.items.map((u: { id: string }) => u.id)).not.toContain(target.user.id);
    const deletedList = await request(app).get("/api/v1/users?status=DELETED").set(auth(actor.token));
    expect(deletedList.body.data.items.map((u: { id: string }) => u.id)).toContain(target.user.id);

    // Existing access token and any further admin actions are rejected.
    expect((await request(app).get("/api/v1/auth/me").set(auth(target.token))).status).toBe(403);
    expect((await request(app).delete(`/api/v1/users/${target.user.id}`).set(auth(actor.token))).status).toBe(404);
    const roleAfterDelete = await request(app)
      .patch(`/api/v1/users/${target.user.id}/role`)
      .set(auth(actor.token))
      .send({ role: "CANDIDATE" });
    expect(roleAfterDelete.status).toBe(404);
    const statusAfterDelete = await request(app)
      .patch(`/api/v1/users/${target.user.id}/status`)
      .set(auth(actor.token))
      .send({ status: "ACTIVE" });
    expect(statusAfterDelete.status).toBe(404);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } })).status).toBe("DELETED");
  });

  it("scopes an organization admin's read-only list and stats to organizations they administer", async () => {
    const superAdmin = await createUser("user-scope-super", "SUPER_ADMIN");

    const tenantA = await createOrg("user-scope-a");
    const adminA = tenantA.owner;
    await addMember(tenantA.org.id, adminA.user.id, "ORGANIZATION_ADMIN");
    const memberA = await createUser("user-scope-member-a", "RECRUITER");
    await addMember(tenantA.org.id, memberA.user.id, "RECRUITER");

    const tenantB = await createOrg("user-scope-b");
    const adminB = tenantB.owner;
    await addMember(tenantB.org.id, adminB.user.id, "ORGANIZATION_ADMIN");
    const outsider = await createUser("user-scope-outsider", "CANDIDATE", "BLOCKED");
    await addMember(tenantB.org.id, outsider.user.id, "CANDIDATE");

    const tenantC = await createOrg("user-scope-c");
    const adminC = tenantC.owner;
    await addMember(tenantC.org.id, adminC.user.id, "ORGANIZATION_ADMIN");
    // adminC is also a non-admin member of tenant A (adminA can see adminC, but not adminC's other org).
    await addMember(tenantA.org.id, adminC.user.id, "RECRUITER");
    const memberC = await createUser("user-scope-member-c", "HR");
    await addMember(tenantC.org.id, memberC.user.id, "HR");

    const deletedOrg = await prisma.organization.create({
      data: { name: "user-scope-deleted Org", slug: `user-scope-deleted-${randomUUID()}`, status: "DELETED", createdById: adminA.user.id }
    });
    await addMember(deletedOrg.id, adminA.user.id, "ORGANIZATION_ADMIN");
    const ghost = await createUser("user-scope-ghost", "CANDIDATE");
    await addMember(deletedOrg.id, ghost.user.id, "CANDIDATE");

    const tenantAAdminToken = adminA.token;
    const listA = await request(app).get("/api/v1/users?limit=50").set(auth(tenantAAdminToken));
    expect(listA.status).toBe(200);
    const idsA = listA.body.data.items.map((u: { id: string }) => u.id);
    expect(new Set(idsA)).toEqual(new Set([adminA.user.id, memberA.user.id, adminC.user.id]));
    expect(listA.body.data.pagination.total).toBe(3);
    for (const item of listA.body.data.items) {
      expect(item.passwordHash).toBeUndefined();
    }

    // Tenant B users, tenant C-only members, deleted-org members, and global super admins never leak into adminA's scope.
    const hiddenFromA = [adminB.user.id, outsider.user.id, memberC.user.id, ghost.user.id, superAdmin.user.id];
    for (const hiddenId of hiddenFromA) {
      expect(idsA).not.toContain(hiddenId);
    }

    // Filters stay inside the caller's scope (search, role, status).
    const searchOutsider = await request(app)
      .get(`/api/v1/users?search=${encodeURIComponent("scope-outsider")}`)
      .set(auth(tenantAAdminToken));
    expect(searchOutsider.body.data.items).toEqual([]);
    const blockedForA = await request(app).get("/api/v1/users?status=BLOCKED").set(auth(tenantAAdminToken));
    expect(blockedForA.body.data.items).toEqual([]);
    const roleForA = await request(app).get("/api/v1/users?role=ORGANIZATION_ADMIN").set(auth(tenantAAdminToken));
    expect(new Set(roleForA.body.data.items.map((u: { id: string }) => u.id))).toEqual(
      new Set([adminA.user.id, adminC.user.id])
    );

    // Cross-tenant check: adminC administers tenant C (and is only a recruiter in tenant A).
    const listC = await request(app).get("/api/v1/users?limit=50").set(auth(adminC.token));
    expect(listC.status).toBe(200);
    expect(new Set(listC.body.data.items.map((u: { id: string }) => u.id))).toEqual(
      new Set([adminC.user.id, memberC.user.id])
    );
    expect(listC.body.data.items.map((u: { id: string }) => u.id)).not.toContain(adminA.user.id);

    // Cross-tenant check: an organization admin cannot mutate users from their own or any other organization.
    const mutationResults = await Promise.all([
      request(app)
        .patch(`/api/v1/users/${memberA.user.id}/role`)
        .set(auth(tenantAAdminToken))
        .send({ role: "HR" }),
      request(app)
        .patch(`/api/v1/users/${outsider.user.id}/status`)
        .set(auth(tenantAAdminToken))
        .send({ status: "ACTIVE" }),
      request(app).delete(`/api/v1/users/${memberA.user.id}`).set(auth(tenantAAdminToken)),
      request(app).delete(`/api/v1/users/${memberC.user.id}`).set(auth(adminC.token))
    ]);
    expect(mutationResults.map((res) => res.status)).toEqual([403, 403, 403, 403]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: memberA.user.id } })).role).toBe("RECRUITER");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: outsider.user.id } })).status).toBe("BLOCKED");

    // Scoped stats for adminA: 3 users in administered orgs, 2 platform staff (adminA, adminC), no blocked users.
    const statsA = await request(app).get("/api/v1/users/stats").set(auth(tenantAAdminToken));
    expect(statsA.status).toBe(200);
    expect(statsA.body.data).toEqual({ total: 3, staff: 2, suspended: 0 });

    // Platform-wide stats for the super admin (all non-deleted users; ghost's account is active even though its org is deleted).
    const statsSuper = await request(app).get("/api/v1/users/stats").set(auth(superAdmin.token));
    expect(statsSuper.status).toBe(200);
    expect(statsSuper.body.data).toEqual({ total: 8, staff: 4, suspended: 1 });
  });
});
