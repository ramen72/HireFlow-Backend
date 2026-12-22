import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";

interface TeamInput {
  departmentId?: string | null;
  name: string;
  description?: string;
  teamLeadId?: string | null;
  status?: "ACTIVE" | "INACTIVE" | "DELETED";
}

async function validateOrganizationRelations(organizationId: string, departmentId?: string | null, userIds: Array<string | null | undefined> = []) {
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: { id: departmentId, organizationId, status: { not: "DELETED" } }
    });
    if (!department) throw new ConflictError("Department must belong to this organization");
  }
  for (const userId of userIds) {
    if (!userId) continue;
    const member = await prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } }
    });
    if (!member) throw new ConflictError("Team lead or member must belong to this organization");
  }
}

export const teamService = {
  async create(organizationId: string, input: TeamInput) {
    await validateOrganizationRelations(organizationId, input.departmentId, [input.teamLeadId]);
    return prisma.team.create({
      data: {
        organizationId,
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        name: input.name,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.teamLeadId !== undefined ? { teamLeadId: input.teamLeadId } : {})
      }
    });
  },

  async list(organizationId: string, query: { page: number; limit: number; search?: string; departmentId?: string; status?: string }) {
    const where = {
      organizationId,
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.status ? { status: query.status as "ACTIVE" | "INACTIVE" | "DELETED" } : { status: { not: "DELETED" as const } }),
      ...(query.search ? { name: { contains: query.search, mode: "insensitive" as const } } : {})
    };
    const [items, total] = await Promise.all([
      prisma.team.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit, include: { members: true }, orderBy: { createdAt: "desc" } }),
      prisma.team.count({ where })
    ]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  },

  async get(organizationId: string, id: string) {
    const team = await prisma.team.findFirst({ where: { id, organizationId, status: { not: "DELETED" } }, include: { members: { include: { user: { select: { id: true, name: true, email: true } } } } } });
    if (!team) throw new NotFoundError("Team not found");
    return team;
  },

  async update(organizationId: string, id: string, input: TeamInput) {
    await this.get(organizationId, id);
    await validateOrganizationRelations(organizationId, input.departmentId, [input.teamLeadId]);
    return prisma.team.update({ where: { id }, data: input });
  },

  async remove(organizationId: string, id: string) {
    await this.get(organizationId, id);
    return prisma.team.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });
  },

  async addMember(organizationId: string, teamId: string, userId: string) {
    await this.get(organizationId, teamId);
    await validateOrganizationRelations(organizationId, undefined, [userId]);
    try {
      return await prisma.teamMember.create({ data: { teamId, userId } });
    } catch (error) {
      throw new ConflictError("Team member already exists");
    }
  },

  async removeMember(organizationId: string, teamId: string, memberId: string) {
    await this.get(organizationId, teamId);
    const membership = await prisma.teamMember.findFirst({ where: { id: memberId, teamId } });
    if (!membership) throw new NotFoundError("Team member not found");
    await prisma.teamMember.delete({ where: { id: memberId } });
  }
};
