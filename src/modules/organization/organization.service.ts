import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";

interface OrganizationInput {
  name: string;
  slug?: string;
  logo?: string;
  website?: string;
  industry?: string;
  companySize?: string;
  description?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  country?: string;
}

function makeSlug(name: string): string {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export const organizationService = {
  async create(input: OrganizationInput, userId: string) {
    const slug = input.slug ?? makeSlug(input.name);
    if (!slug) throw new ConflictError("A valid organization slug is required");
    return prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: { ...input, slug, createdById: userId }
      });
      await tx.organizationMember.create({
        data: { organizationId: organization.id, userId, role: "ORGANIZATION_ADMIN" }
      });
      return organization;
    });
  },

  async list(userId: string, platformAdmin: boolean, query: { page: number; limit: number; search?: string; status?: string }) {
    const { page, limit, search, status } = query;
    const where = {
      ...(status ? { status: status as "ACTIVE" | "INACTIVE" | "SUSPENDED" | "DELETED" } : { status: { not: "DELETED" as const } }),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { slug: { contains: search, mode: "insensitive" as const } }] } : {}),
      ...(!platformAdmin ? { members: { some: { userId } } } : {})
    };
    const [items, total] = await Promise.all([
      prisma.organization.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: "desc" } }),
      prisma.organization.count({ where })
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  },

  async get(id: string) {
    const organization = await prisma.organization.findFirst({ where: { id, status: { not: "DELETED" } } });
    if (!organization) throw new NotFoundError("Organization not found");
    return organization;
  },

  async update(id: string, input: OrganizationInput) {
    const organization = await prisma.organization.findFirst({ where: { id, status: { not: "DELETED" } } });
    if (!organization) throw new NotFoundError("Organization not found");
    return prisma.organization.update({ where: { id }, data: input });
  },

  async softDelete(id: string) {
    const organization = await prisma.organization.findUnique({ where: { id } });
    if (!organization || organization.status === "DELETED") throw new NotFoundError("Organization not found");
    return prisma.organization.update({
      where: { id },
      data: { status: "DELETED", deletedAt: new Date() }
    });
  },

  async updateStatus(id: string, status: "ACTIVE" | "INACTIVE" | "SUSPENDED") {
    const organization = await prisma.organization.findUnique({ where: { id } });
    if (!organization || organization.status === "DELETED") throw new NotFoundError("Organization not found");
    return prisma.organization.update({ where: { id }, data: { status } });
  },

  async members(id: string) {
    return prisma.organizationMember.findMany({
      where: { organizationId: id },
      include: { user: { select: { id: true, name: true, email: true, status: true } } },
      orderBy: { createdAt: "desc" }
    });
  },

  async updateMember(id: string, memberId: string, role: "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER" | "CANDIDATE", actingMemberRole: string) {
    if (role === "ORGANIZATION_ADMIN" && actingMemberRole !== "ORGANIZATION_ADMIN") {
      throw new ForbiddenError("Only organization administrators can assign privileged roles");
    }
    const member = await prisma.organizationMember.findFirst({ where: { id: memberId, organizationId: id } });
    if (!member) throw new NotFoundError("Organization member not found");
    if (member.role === "ORGANIZATION_ADMIN" && role !== "ORGANIZATION_ADMIN" && actingMemberRole !== "ORGANIZATION_ADMIN") {
      throw new ForbiddenError("Only organization administrators can change privileged roles");
    }
    if (member.role === "ORGANIZATION_ADMIN" && role !== "ORGANIZATION_ADMIN") {
      const adminCount = await prisma.organizationMember.count({
        where: { organizationId: id, role: "ORGANIZATION_ADMIN" }
      });
      if (adminCount <= 1) throw new ConflictError("Organization must retain at least one administrator");
    }
    return prisma.organizationMember.update({ where: { id: memberId }, data: { role } });
  },

  async removeMember(id: string, memberId: string) {
    const member = await prisma.organizationMember.findFirst({ where: { id: memberId, organizationId: id } });
    if (!member) throw new NotFoundError("Organization member not found");
    if (member.role === "ORGANIZATION_ADMIN") {
      const adminCount = await prisma.organizationMember.count({
        where: { organizationId: id, role: "ORGANIZATION_ADMIN" }
      });
      if (adminCount <= 1) throw new ConflictError("Organization must retain at least one administrator");
    }
    await prisma.organizationMember.delete({ where: { id: memberId } });
  },

  async stats(id: string) {
    const [members, departments, teams] = await Promise.all([
      prisma.organizationMember.count({ where: { organizationId: id } }),
      prisma.department.count({ where: { organizationId: id, status: { not: "DELETED" } } }),
      prisma.team.count({ where: { organizationId: id, status: { not: "DELETED" } } })
    ]);
    return { memberCount: members, departmentCount: departments, teamCount: teams };
  }
};
