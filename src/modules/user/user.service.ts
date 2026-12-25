import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type { AccountStatus, Role } from "../../types/index.js";
import type { ListUsersQuery, UserRoleInput, UserStatusInput } from "./user.validation.js";

export type UserActor = { id: string; role: Role };

// Never expose passwordHash or internal token relations through the user administration API.
const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.UserSelect;

const STAFF_ROLES: Role[] = ["SUPER_ADMIN", "ORGANIZATION_ADMIN"];

function assertPlatformAdmin(actor: UserActor): void {
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ORGANIZATION_ADMIN") {
    throw new ForbiddenError("Insufficient permissions");
  }
}

function assertSuperAdmin(actor: UserActor): void {
  if (actor.role !== "SUPER_ADMIN") {
    throw new ForbiddenError("Super administrator access required");
  }
}

// SUPER_ADMIN manages every platform account. An ORGANIZATION_ADMIN is read-only and only
// sees members of non-deleted organizations where they hold the ORGANIZATION_ADMIN org role.
function scopeWhere(actor: UserActor): Prisma.UserWhereInput {
  if (actor.role === "SUPER_ADMIN") return {};
  return {
    organizationMemberships: {
      some: {
        organization: {
          status: { not: "DELETED" },
          members: { some: { userId: actor.id, role: "ORGANIZATION_ADMIN" } }
        }
      }
    }
  };
}

async function findActiveTarget(targetId: string): Promise<{ id: string }> {
  const target = await prisma.user.findFirst({
    where: { id: targetId, status: { not: "DELETED" } },
    select: { id: true }
  });
  if (!target) throw new NotFoundError("User not found");
  return target;
}

export const userService = {
  async list(actor: UserActor, query: ListUsersQuery) {
    assertPlatformAdmin(actor);
    const where: Prisma.UserWhereInput = {
      ...scopeWhere(actor),
      ...(query.status ? { status: query.status as AccountStatus } : { status: { not: "DELETED" } }),
      ...(query.role ? { role: query.role as Role } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: "insensitive" } },
              { email: { contains: query.search, mode: "insensitive" } }
            ]
          }
        : {})
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        orderBy: { createdAt: "asc" },
        skip: (query.page - 1) * query.limit,
        take: query.limit
      }),
      prisma.user.count({ where })
    ]);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async stats(actor: UserActor) {
    assertPlatformAdmin(actor);
    const visible = scopeWhere(actor);
    const notDeleted: Prisma.UserWhereInput = { ...visible, status: { not: "DELETED" } };
    const [total, staff, suspended] = await Promise.all([
      prisma.user.count({ where: notDeleted }),
      prisma.user.count({ where: { ...notDeleted, role: { in: STAFF_ROLES } } }),
      prisma.user.count({ where: { ...visible, status: "BLOCKED" } })
    ]);
    return { total, staff, suspended };
  },

  async updateRole(actor: UserActor, targetId: string, role: UserRoleInput) {
    assertSuperAdmin(actor);
    // Self-protection: a super admin can manage any other account, including another
    // super admin, but never their own role (applies even to a same-role request).
    if (targetId === actor.id) throw new ForbiddenError("You cannot change your own role");
    await findActiveTarget(targetId);
    // Access tokens are authorized against the persisted User.role on every request,
    // so the new role (or loss of super-admin access) takes effect immediately.
    return prisma.user.update({
      where: { id: targetId },
      data: { role },
      select: USER_PUBLIC_SELECT
    });
  },

  async updateStatus(actor: UserActor, targetId: string, status: UserStatusInput) {
    assertSuperAdmin(actor);
    if (targetId === actor.id) throw new ForbiddenError("You cannot change your own account status");
    await findActiveTarget(targetId);
    if (status === "BLOCKED") {
      const [user] = await prisma.$transaction([
        prisma.user.update({
          where: { id: targetId },
          data: { status },
          select: USER_PUBLIC_SELECT
        }),
        // Blocking takes effect immediately on access tokens (authenticate re-reads
        // User.status); refresh sessions are revoked so the account must sign in again later.
        prisma.refreshToken.updateMany({
          where: { userId: targetId, revokedAt: null },
          data: { revokedAt: new Date() }
        })
      ]);
      return user;
    }
    return prisma.user.update({
      where: { id: targetId },
      data: { status },
      select: USER_PUBLIC_SELECT
    });
  },

  async remove(actor: UserActor, targetId: string) {
    assertSuperAdmin(actor);
    if (targetId === actor.id) throw new ForbiddenError("You cannot delete your own account");
    await findActiveTarget(targetId);
    // Soft delete: the account row and history stay intact; status DELETED hides the user
    // and blocks login/refresh, and active refresh sessions are revoked.
    await prisma.$transaction([
      prisma.user.update({
        where: { id: targetId },
        data: { status: "DELETED" },
        select: { id: true }
      }),
      prisma.refreshToken.updateMany({
        where: { userId: targetId, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);
  }
};
