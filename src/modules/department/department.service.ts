import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";

interface DepartmentInput {
  name: string;
  code: string;
  description?: string;
  departmentHeadId?: string | null;
  status?: "ACTIVE" | "INACTIVE" | "DELETED";
}

async function validateDepartmentHead(organizationId: string, departmentHeadId?: string | null) {
  if (!departmentHeadId) return;
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: departmentHeadId } }
  });
  if (!member) throw new ConflictError("Department head must be an organization member");
}

export const departmentService = {
  async create(organizationId: string, input: DepartmentInput) {
    await validateDepartmentHead(organizationId, input.departmentHeadId);
    return prisma.department.create({
      data: {
        organizationId,
        name: input.name,
        code: input.code,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.departmentHeadId !== undefined ? { departmentHeadId: input.departmentHeadId } : {})
      }
    });
  },

  async list(organizationId: string, query: { page: number; limit: number; search?: string; status?: string }) {
    const where = {
      organizationId,
      ...(query.status ? { status: query.status as "ACTIVE" | "INACTIVE" | "DELETED" } : { status: { not: "DELETED" as const } }),
      ...(query.search ? { OR: [{ name: { contains: query.search, mode: "insensitive" as const } }, { code: { contains: query.search, mode: "insensitive" as const } }] } : {})
    };
    const [items, total] = await Promise.all([
      prisma.department.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: { createdAt: "desc" } }),
      prisma.department.count({ where })
    ]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  },

  async get(organizationId: string, id: string) {
    const department = await prisma.department.findFirst({ where: { id, organizationId, status: { not: "DELETED" } } });
    if (!department) throw new NotFoundError("Department not found");
    return department;
  },

  async update(organizationId: string, id: string, input: DepartmentInput) {
    await this.get(organizationId, id);
    await validateDepartmentHead(organizationId, input.departmentHeadId);
    return prisma.department.update({ where: { id }, data: input });
  },

  async remove(organizationId: string, id: string) {
    await this.get(organizationId, id);
    const dependencies = await prisma.team.count({ where: { departmentId: id, status: { not: "DELETED" } } });
    if (dependencies > 0) throw new ConflictError("Department has active teams and cannot be deleted");
    return prisma.department.update({ where: { id }, data: { status: "DELETED", deletedAt: new Date() } });
  },

  async members(organizationId: string, id: string) {
    await this.get(organizationId, id);
    const members = await prisma.teamMember.findMany({
      where: { team: { organizationId, departmentId: id } },
      include: { user: { select: { id: true, name: true, email: true } } },
      distinct: ["userId"]
    });
    return members.map((entry) => entry.user);
  }
};
