import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError, ValidationError } from "../../utils/errors.js";

type JobStatus = "DRAFT" | "PUBLISHED" | "CLOSED" | "EXPIRED" | "DELETED";
type EmploymentType = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERN" | "TEMPORARY";
type WorkMode = "ONSITE" | "REMOTE" | "HYBRID";

interface JobInput {
  title?: string;
  description?: string;
  departmentId?: string | null;
  teamId?: string | null;
  location?: string | null;
  employmentType?: EmploymentType | null;
  workMode?: WorkMode | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  vacancies?: number;
  expiresAt?: Date | null;
}

interface CreateJobInput extends JobInput {
  title: string;
  description: string;
}

function historyData(
  organizationId: string,
  jobId: string,
  fromStatus: JobStatus | null,
  toStatus: JobStatus,
  changedById: string | null
) {
  return { organizationId, jobId, fromStatus, toStatus, changedById };
}

async function validateJobRelations(
  organizationId: string,
  departmentId?: string | null,
  teamId?: string | null
) {
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: { id: departmentId, organizationId, status: { not: "DELETED" } },
      select: { id: true }
    });
    if (!department) throw new ConflictError("Department must belong to this organization");
  }

  if (teamId) {
    const team = await prisma.team.findFirst({
      where: { id: teamId, organizationId, status: { not: "DELETED" } },
      select: { id: true, departmentId: true }
    });
    if (!team) throw new ConflictError("Team must belong to this organization");
    if (departmentId && team.departmentId !== departmentId) {
      throw new ConflictError("Team must belong to the selected department");
    }
  }
}

function validateSalaryRange(salaryMin?: number | null, salaryMax?: number | null) {
  if (salaryMin != null && salaryMax != null && salaryMax < salaryMin) {
    throw new ValidationError([
      { field: "salaryMax", message: "salaryMax must be greater than or equal to salaryMin" }
    ]);
  }
}

function validateFutureExpiry(expiresAt?: Date | null) {
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    throw new ValidationError([{ field: "expiresAt", message: "expiresAt must be in the future" }]);
  }
}

async function expireDueJobs(organizationId: string) {
  const due = await prisma.job.findMany({
    where: {
      organizationId,
      status: "PUBLISHED",
      deletedAt: null,
      expiresAt: { lte: new Date() }
    },
    select: { id: true }
  });
  if (due.length === 0) return;

  await prisma.$transaction(async (tx) => {
    for (const job of due) {
      const result = await tx.job.updateMany({
        where: { id: job.id, organizationId, status: "PUBLISHED", deletedAt: null },
        data: { status: "EXPIRED" }
      });
      if (result.count === 0) continue;
      await tx.jobStatusHistory.create({
        data: historyData(organizationId, job.id, "PUBLISHED", "EXPIRED", null)
      });
    }
  });
}

async function findJob(organizationId: string, id: string) {
  const job = await prisma.job.findFirst({
    where: { id, organizationId, deletedAt: null, status: { not: "DELETED" } }
  });
  if (!job) throw new NotFoundError("Job not found");
  return job;
}

export const jobService = {
  async create(organizationId: string, userId: string, input: CreateJobInput) {
    await validateJobRelations(organizationId, input.departmentId, input.teamId);
    validateSalaryRange(input.salaryMin, input.salaryMax);
    validateFutureExpiry(input.expiresAt);

    return prisma.$transaction(async (tx) => {
      const job = await tx.job.create({
        data: {
          organizationId,
          createdById: userId,
          title: input.title,
          description: input.description,
          vacancies: input.vacancies ?? 1,
          ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
          ...(input.teamId !== undefined ? { teamId: input.teamId } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.employmentType !== undefined ? { employmentType: input.employmentType } : {}),
          ...(input.workMode !== undefined ? { workMode: input.workMode } : {}),
          ...(input.salaryMin !== undefined ? { salaryMin: input.salaryMin } : {}),
          ...(input.salaryMax !== undefined ? { salaryMax: input.salaryMax } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {})
        }
      });
      await tx.jobStatusHistory.create({
        data: historyData(organizationId, job.id, null, "DRAFT", userId)
      });
      return job;
    });
  },

  async list(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: Exclude<JobStatus, "DELETED">;
      departmentId?: string;
      teamId?: string;
    }
  ) {
    await expireDueJobs(organizationId);
    const where: Prisma.JobWhereInput = {
      organizationId,
      deletedAt: null,
      status: query.status ? query.status : { not: "DELETED" },
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: "insensitive" } },
              { location: { contains: query.search, mode: "insensitive" } }
            ]
          }
        : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.teamId ? { teamId: query.teamId } : {})
    };
    const [items, total] = await Promise.all([
      prisma.job.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" }
      }),
      prisma.job.count({ where })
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

  async get(organizationId: string, id: string) {
    await expireDueJobs(organizationId);
    const job = await prisma.job.findFirst({
      where: { id, organizationId, deletedAt: null, status: { not: "DELETED" } },
      include: { statusHistory: { orderBy: { createdAt: "asc" } } }
    });
    if (!job) throw new NotFoundError("Job not found");
    return job;
  },

  async update(organizationId: string, id: string, input: JobInput) {
    await expireDueJobs(organizationId);
    const existing = await findJob(organizationId, id);
    if (existing.status === "CLOSED" || existing.status === "EXPIRED") {
      throw new ConflictError("Job cannot be edited in its current status");
    }

    const departmentId = input.departmentId !== undefined ? input.departmentId : existing.departmentId;
    const teamId = input.teamId !== undefined ? input.teamId : existing.teamId;
    await validateJobRelations(organizationId, departmentId, teamId);

    const salaryMin = input.salaryMin !== undefined ? input.salaryMin : existing.salaryMin;
    const salaryMax = input.salaryMax !== undefined ? input.salaryMax : existing.salaryMax;
    validateSalaryRange(salaryMin, salaryMax);
    if (input.expiresAt !== undefined) validateFutureExpiry(input.expiresAt);

    const data: Prisma.JobUncheckedUpdateInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.description !== undefined) data.description = input.description;
    if (input.departmentId !== undefined) data.departmentId = input.departmentId;
    if (input.teamId !== undefined) data.teamId = input.teamId;
    if (input.location !== undefined) data.location = input.location;
    if (input.employmentType !== undefined) data.employmentType = input.employmentType;
    if (input.workMode !== undefined) data.workMode = input.workMode;
    if (input.salaryMin !== undefined) data.salaryMin = input.salaryMin;
    if (input.salaryMax !== undefined) data.salaryMax = input.salaryMax;
    if (input.currency !== undefined) data.currency = input.currency;
    if (input.vacancies !== undefined) data.vacancies = input.vacancies;
    if (input.expiresAt !== undefined) data.expiresAt = input.expiresAt;

    return prisma.job.update({ where: { id }, data });
  },

  async publish(organizationId: string, userId: string, id: string, input: { expiresAt?: Date }) {
    await expireDueJobs(organizationId);
    const existing = await findJob(organizationId, id);
    if (existing.status !== "DRAFT") throw new ConflictError("Only draft jobs can be published");

    const expiresAt = input.expiresAt !== undefined ? input.expiresAt : existing.expiresAt;
    validateFutureExpiry(expiresAt);

    return prisma.$transaction(async (tx) => {
      const job = await tx.job.update({
        where: { id },
        data: {
          status: "PUBLISHED",
          publishedAt: new Date(),
          ...(expiresAt ? { expiresAt } : {})
        }
      });
      await tx.jobStatusHistory.create({
        data: historyData(organizationId, id, "DRAFT", "PUBLISHED", userId)
      });
      return job;
    });
  },

  async close(organizationId: string, userId: string, id: string) {
    await expireDueJobs(organizationId);
    const existing = await findJob(organizationId, id);
    if (existing.status !== "PUBLISHED") throw new ConflictError("Only published jobs can be closed");

    return prisma.$transaction(async (tx) => {
      const job = await tx.job.update({
        where: { id },
        data: { status: "CLOSED", closedAt: new Date() }
      });
      await tx.jobStatusHistory.create({
        data: historyData(organizationId, id, "PUBLISHED", "CLOSED", userId)
      });
      return job;
    });
  },

  async remove(organizationId: string, userId: string, id: string) {
    await expireDueJobs(organizationId);
    const existing = await findJob(organizationId, id);

    return prisma.$transaction(async (tx) => {
      const job = await tx.job.update({
        where: { id },
        data: { status: "DELETED", deletedAt: new Date() }
      });
      await tx.jobStatusHistory.create({
        data: historyData(organizationId, id, existing.status, "DELETED", userId)
      });
      return job;
    });
  }
};
