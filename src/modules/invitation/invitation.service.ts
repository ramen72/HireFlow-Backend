import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import { createSecureToken, hashToken } from "../../utils/crypto.js";
import { sendEmail } from "../../services/email.service.js";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../utils/errors.js";

interface InvitationInput {
  email: string;
  role: "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE";
  departmentId?: string;
  teamId?: string;
}

async function expirePending(organizationId?: string) {
  await prisma.organizationInvitation.updateMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() }, ...(organizationId ? { organizationId } : {}) },
    data: { status: "EXPIRED" }
  });
}

async function validateRelations(organizationId: string, departmentId?: string, teamId?: string) {
  if (departmentId) {
    const department = await prisma.department.findFirst({ where: { id: departmentId, organizationId, status: { not: "DELETED" } } });
    if (!department) throw new ConflictError("Department must belong to this organization");
  }
  if (teamId) {
    const team = await prisma.team.findFirst({ where: { id: teamId, organizationId, status: { not: "DELETED" } } });
    if (!team) throw new ConflictError("Team must belong to this organization");
    if (departmentId && team.departmentId !== departmentId) throw new ConflictError("Team must belong to the selected department");
  }
}

async function sendInvitationEmail(invitation: { id: string; email: string; role: string; expiresAt: Date }, organizationName: string, inviterName: string, token: string) {
  const url = `${env.FRONTEND_URL.replace(/\/$/, "")}/invitations/accept?token=${encodeURIComponent(token)}`;
  await sendEmail(
    invitation.email,
    `Invitation to join ${organizationName}`,
    url,
    `${inviterName} invited you to ${organizationName} as ${invitation.role}. This invitation expires ${invitation.expiresAt.toISOString()}.`
  );
}

export const invitationService = {
  async create(organizationId: string, inviterId: string, input: InvitationInput) {
    await validateRelations(organizationId, input.departmentId, input.teamId);
    await expirePending(organizationId);
    const existing = await prisma.organizationInvitation.findFirst({
      where: { organizationId, email: input.email, status: "PENDING" }
    });
    if (existing) throw new ConflictError("A pending invitation already exists for this email");

    const organization = await prisma.organization.findUnique({ where: { id: organizationId } });
    const inviter = await prisma.user.findUnique({ where: { id: inviterId } });
    if (!organization || !inviter) throw new NotFoundError("Organization or inviter not found");

    const token = createSecureToken();
    const invitation = await prisma.organizationInvitation.create({
      data: {
        organizationId,
        email: input.email,
        invitedById: inviterId,
        role: input.role,
        ...(input.departmentId ? { departmentId: input.departmentId } : {}),
        ...(input.teamId ? { teamId: input.teamId } : {}),
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      }
    });
    await sendInvitationEmail(invitation, organization.name, inviter.name, token);
    return { ...invitation, tokenHash: undefined };
  },

  async bulkCreate(organizationId: string, inviterId: string, invitations: InvitationInput[]) {
    const created = [];
    for (const invitation of invitations) {
      created.push(await this.create(organizationId, inviterId, invitation));
    }
    return created;
  },

  async list(organizationId: string, query: { page: number; limit: number; status?: string }) {
    await expirePending(organizationId);
    const where = {
      organizationId,
      ...(query.status ? { status: query.status as "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED" | "EXPIRED" } : {})
    };
    const [items, total] = await Promise.all([
      prisma.organizationInvitation.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        select: { id: true, organizationId: true, email: true, invitedById: true, role: true, departmentId: true, teamId: true, status: true, expiresAt: true, acceptedAt: true, createdAt: true, updatedAt: true }
      }),
      prisma.organizationInvitation.count({ where })
    ]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  },

  async get(organizationId: string, id: string) {
    await expirePending(organizationId);
    const invitation = await prisma.organizationInvitation.findFirst({
      where: { id, organizationId },
      select: { id: true, organizationId: true, email: true, invitedById: true, role: true, departmentId: true, teamId: true, status: true, expiresAt: true, acceptedAt: true, createdAt: true, updatedAt: true }
    });
    if (!invitation) throw new NotFoundError("Invitation not found");
    return invitation;
  },

  async resend(organizationId: string, inviterId: string, id: string) {
    const existing = await prisma.organizationInvitation.findFirst({ where: { id, organizationId } });
    if (!existing) throw new NotFoundError("Invitation not found");
    if (existing.status !== "PENDING") throw new ConflictError("Only pending invitations can be resent");
    if (existing.expiresAt <= new Date()) throw new ConflictError("Expired invitations cannot be resent");

    const token = createSecureToken();
    const invitation = await prisma.organizationInvitation.update({
      where: { id },
      data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) }
    });
    const [organization, inviter] = await Promise.all([
      prisma.organization.findUnique({ where: { id: organizationId } }),
      prisma.user.findUnique({ where: { id: inviterId } })
    ]);
    if (!organization || !inviter) throw new NotFoundError("Organization or inviter not found");
    await sendInvitationEmail(invitation, organization.name, inviter.name, token);
  },

  async cancel(organizationId: string, id: string) {
    const invitation = await prisma.organizationInvitation.findFirst({ where: { id, organizationId } });
    if (!invitation) throw new NotFoundError("Invitation not found");
    if (invitation.status !== "PENDING") throw new ConflictError("Only pending invitations can be cancelled");
    return prisma.organizationInvitation.update({ where: { id }, data: { status: "CANCELLED" } });
  },

  async accept(token: string, userId: string) {
    const tokenHash = hashToken(token);
    const invitation = await prisma.organizationInvitation.findUnique({ where: { tokenHash } });
    if (!invitation) throw new UnauthorizedError("Invalid invitation token");
    if (invitation.status !== "PENDING") throw new ConflictError("Invitation is no longer pending");
    if (invitation.expiresAt <= new Date()) {
      await prisma.organizationInvitation.update({ where: { id: invitation.id }, data: { status: "EXPIRED" } });
      throw new ConflictError("Invitation has expired");
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedError("User not found");
    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) throw new ForbiddenError("Invitation email does not match authenticated user");
    const organization = await prisma.organization.findFirst({
      where: { id: invitation.organizationId, status: { not: "DELETED" } },
      select: { id: true }
    });
    if (!organization) throw new ConflictError("Organization is no longer active");

    await validateRelations(invitation.organizationId, invitation.departmentId ?? undefined, invitation.teamId ?? undefined);
    return prisma.$transaction(async (tx) => {
      await tx.organizationMember.upsert({
        where: { organizationId_userId: { organizationId: invitation.organizationId, userId } },
        create: { organizationId: invitation.organizationId, userId, role: invitation.role },
        update: { role: invitation.role }
      });
      if (invitation.teamId) {
        await tx.teamMember.upsert({
          where: { teamId_userId: { teamId: invitation.teamId, userId } },
          create: { teamId: invitation.teamId, userId },
          update: {}
        });
      }
      return tx.organizationInvitation.update({
        where: { id: invitation.id },
        data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedUserId: userId }
      });
    });
  },

  async reject(token: string, userId: string) {
    const invitation = await prisma.organizationInvitation.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!invitation) throw new UnauthorizedError("Invalid invitation token");
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) throw new ForbiddenError("Invitation email does not match authenticated user");
    if (invitation.status !== "PENDING") throw new ConflictError("Invitation is no longer pending");
    return prisma.organizationInvitation.update({ where: { id: invitation.id }, data: { status: "REJECTED" } });
  }
};
