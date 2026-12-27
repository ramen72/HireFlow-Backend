// import { prisma } from "../../config/prisma.js";
// import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../utils/errors.js";
// import { createSecureToken } from "../../utils/crypto.js";

// type JobStatus = "DRAFT" | "PUBLISHED" | "PAUSED" | "EXPIRED" | "CLOSED" | "ARCHIVED" | "DELETED";

// interface JobInput {
//   departmentId?: string;
//   hiringManagerId?: string;
//   title: string;
//   slug?: string;
//   jobCode?: string;
//   description?: string;
//   responsibilities?: string;
//   requirements?: string;
//   qualifications?: string;
//   employmentType: "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERNSHIP" | "TEMPORARY";
//   workplaceType: "ONSITE" | "REMOTE" | "HYBRID";
//   experienceLevel: "ENTRY" | "JUNIOR" | "MID" | "SENIOR" | "LEAD" | "EXECUTIVE";
//   experienceMin?: number;
//   experienceMax?: number;
//   educationLevel?: string;
//   vacancies?: number;
//   country?: string;
//   city?: string;
//   address?: string;
//   salaryMin?: number;
//   salaryMax?: number;
//   salaryCurrency?: string;
//   salaryPeriod?: string;
//   isSalaryDisclosed?: boolean;
//   applicationDeadline?: Date;
//   expiresAt?: Date;
// }

// function slugify(value: string): string {
//   return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// }

// async function validateRelations(organizationId: string, departmentId?: string | null, hiringManagerId?: string | null) {
//   if (departmentId) {
//     const department = await prisma.department.findFirst({
//       where: { id: departmentId, organizationId, status: { not: "DELETED" } }
//     });
//     if (!department) throw new ConflictError("Department must belong to this organization");
//   }
//   if (hiringManagerId) {
//     const member = await prisma.organizationMember.findUnique({
//       where: { organizationId_userId: { organizationId, userId: hiringManagerId } }
//     });
//     if (!member) throw new ConflictError("Hiring manager must belong to this organization");
//   }
// }

// async function getOrgJob(organizationId: string, id: string) {
//   const job = await prisma.job.findFirst({ where: { id, organizationId, status: { not: "DELETED" } } });
//   if (!job) throw new NotFoundError("Job not found");
//   return job;
// }

// async function expireJobs(organizationId?: string) {
//   const now = new Date();
//   const expired = await prisma.job.findMany({
//     where: {
//       status: "PUBLISHED",
//       expiresAt: { lte: now },
//       ...(organizationId ? { organizationId } : {})
//     },
//     select: { id: true, organizationId: true, status: true }
//   });
//   for (const job of expired) {
//     await prisma.$transaction(async (tx) => {
//       await tx.job.update({ where: { id: job.id }, data: { status: "EXPIRED" } });
//       await tx.jobStatusHistory.create({
//         data: {
//           organizationId: job.organizationId,
//           jobId: job.id,
//           previousStatus: job.status,
//           newStatus: "EXPIRED",
//           changedById: (await tx.job.findUniqueOrThrow({ where: { id: job.id }, select: { createdById: true } })).createdById,
//           reason: "Automatic expiry"
//         }
//       });
//     });
//   }
//   return expired.length;
// }

// export const jobService = {
//   async expireJobs(organizationId?: string) {
//     return expireJobs(organizationId);
//   },

//   async create(organizationId: string, createdById: string, input: JobInput) {
//     await validateRelations(organizationId, input.departmentId, input.hiringManagerId);
//     const slug = input.slug ?? slugify(input.title);
//     const jobCode = input.jobCode ?? `JOB-${createSecureToken(4).toUpperCase()}`;
//     if (!slug) throw new ValidationError([{ field: "slug", message: "A valid slug is required" }]);
//     const {
//       slug: _slug,
//       jobCode: _jobCode,
//       departmentId: _departmentId,
//       hiringManagerId: _hiringManagerId,
//       title: _title,
//       employmentType: _employmentType,
//       workplaceType: _workplaceType,
//       experienceLevel: _experienceLevel,
//       ...details
//     } = input;
//     return prisma.job.create({
//       data: {
//         organizationId,
//         createdById,
//         title: input.title,
//         slug,
//         jobCode,
//         employmentType: input.employmentType,
//         workplaceType: input.workplaceType,
//         experienceLevel: input.experienceLevel,
//         ...details,
//         departmentId: input.departmentId ?? null,
//         hiringManagerId: input.hiringManagerId ?? null,
//         experienceMin: input.experienceMin ?? 0,
//         vacancies: input.vacancies ?? 1,
//         salaryCurrency: input.salaryCurrency ?? "USD",
//         salaryPeriod: input.salaryPeriod ?? "YEAR",
//         isSalaryDisclosed: input.isSalaryDisclosed ?? false
//       }
//     });
//   },

//   async update(organizationId: string, id: string, changedById: string, input: Partial<JobInput>) {
//     const job = await getOrgJob(organizationId, id);
//     if (job.status === "CLOSED" || job.status === "ARCHIVED") {
//       throw new ConflictError("Closed or archived jobs cannot be edited");
//     }
//     await validateRelations(organizationId, input.departmentId, input.hiringManagerId);
//     const salaryMin = input.salaryMin ?? (job.salaryMin ? Number(job.salaryMin) : undefined);
//     const salaryMax = input.salaryMax ?? (job.salaryMax ? Number(job.salaryMax) : undefined);
//     if (salaryMin !== undefined && salaryMax !== undefined && salaryMin > salaryMax) {
//       throw new ValidationError([{ field: "salaryMax", message: "salaryMin cannot exceed salaryMax" }]);
//     }
//     const experienceMin = input.experienceMin ?? job.experienceMin;
//     const experienceMax = input.experienceMax ?? (job.experienceMax ?? undefined);
//     if (experienceMax !== undefined && experienceMin > experienceMax) {
//       throw new ValidationError([{ field: "experienceMax", message: "experienceMin cannot exceed experienceMax" }]);
//     }
//     return prisma.job.update({ where: { id }, data: input });
//   },

//   async get(organizationId: string, id: string) {
//     return prisma.job.findFirst({
//       where: { id, organizationId, status: { not: "DELETED" } },
//       include: { department: true, hiringManager: { select: { id: true, name: true, email: true } }, createdBy: { select: { id: true, name: true } } }
//     }).then((job) => {
//       if (!job) throw new NotFoundError("Job not found");
//       return job;
//     });
//   },

//   async list(organizationId: string, query: Record<string, unknown>) {
//     await expireJobs(organizationId);
//     const page = query.page as number;
//     const limit = query.limit as number;
//     const salaryMin = query.salaryMin as number | undefined;
//     const salaryMax = query.salaryMax as number | undefined;
//     const where: Record<string, unknown> = {
//       organizationId,
//       status: query.status ?? { not: "DELETED" }
//     };
//     if (query.search) where.title = { contains: query.search as string, mode: "insensitive" };
//     for (const field of ["departmentId", "employmentType", "workplaceType", "experienceLevel", "country", "city"] as const) {
//       if (query[field]) where[field] = query[field];
//     }
//     if (salaryMin !== undefined || salaryMax !== undefined) {
//       where.AND = [
//         ...(salaryMin !== undefined ? [{ salaryMax: { gte: salaryMin } }] : []),
//         ...(salaryMax !== undefined ? [{ salaryMin: { lte: salaryMax } }] : [])
//       ];
//     }
//     if (query.publishedFrom || query.publishedTo) {
//       where.publishedAt = {
//         ...(query.publishedFrom ? { gte: query.publishedFrom } : {}),
//         ...(query.publishedTo ? { lte: query.publishedTo } : {})
//       };
//     }
//     const orderBy = { [query.sortBy as string]: query.sortOrder as "asc" | "desc" };
//     const [items, total] = await Promise.all([
//       prisma.job.findMany({ where: where as never, skip: (page - 1) * limit, take: limit, orderBy, include: { department: true, hiringManager: { select: { id: true, name: true } } } }),
//       prisma.job.count({ where: where as never })
//     ]);
//     return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
//   },

//   async remove(organizationId: string, id: string, changedById: string) {
//     const job = await getOrgJob(organizationId, id);
//     return prisma.$transaction(async (tx) => {
//       const deleted = await tx.job.update({
//         where: { id },
//         data: { status: "DELETED", deletedAt: new Date() }
//       });
//       await tx.jobStatusHistory.create({
//         data: {
//           organizationId,
//           jobId: id,
//           previousStatus: job.status,
//           newStatus: "DELETED",
//           changedById,
//           reason: "Job deleted"
//         }
//       });
//       return deleted;
//     });
//   },

//   async changeStatus(organizationId: string, id: string, changedById: string, newStatus: JobStatus, reason?: string, actionExpiresAt?: Date) {
//     const job = await getOrgJob(organizationId, id);
//     const allowed: Record<JobStatus, JobStatus[]> = {
//       DRAFT: ["PUBLISHED", "ARCHIVED"],
//       PUBLISHED: ["DRAFT", "PAUSED", "EXPIRED", "CLOSED", "ARCHIVED"],
//       PAUSED: ["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"],
//       EXPIRED: ["DRAFT", "CLOSED", "ARCHIVED"],
//       CLOSED: ["ARCHIVED"],
//       ARCHIVED: [],
//       DELETED: []
//     };
//     if (!allowed[job.status].includes(newStatus)) throw new ConflictError(`Cannot change job status from ${job.status} to ${newStatus}`);

//     let publishedAt = job.publishedAt;
//     let expiresAt = job.expiresAt;
//     if (newStatus === "PUBLISHED") {
//       if (!job.title || !job.employmentType || !job.workplaceType || !job.experienceLevel) {
//         throw new ValidationError([{ field: "job", message: "Job is incomplete and cannot be published" }]);
//       }
//       if (job.applicationDeadline && job.applicationDeadline <= new Date()) throw new ConflictError("Application deadline must be in the future");
//       if (expiresAt && expiresAt <= new Date()) throw new ConflictError("Expires at must be in the future");
//       publishedAt = new Date();
//       expiresAt = actionExpiresAt ?? job.applicationDeadline ?? expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
//     }
//     if (newStatus === "DRAFT" && job.status === "PUBLISHED") publishedAt = job.publishedAt;
//     if (newStatus === "CLOSED") await expireJobs(organizationId);
//     return prisma.$transaction(async (tx) => {
//       const updated = await tx.job.update({
//         where: { id },
//         data: {
//           status: newStatus,
//           ...(newStatus === "PUBLISHED" ? { publishedAt, expiresAt } : {}),
//           ...(newStatus === "CLOSED" ? { closedAt: new Date() } : {})
//         }
//       });
//       await tx.jobStatusHistory.create({
//         data: { organizationId, jobId: id, previousStatus: job.status, newStatus, changedById, reason: reason ?? null }
//       });
//       return updated;
//     });
//   },

//   async history(organizationId: string, id: string) {
//     await getOrgJob(organizationId, id);
//     return prisma.jobStatusHistory.findMany({ where: { jobId: id, organizationId }, include: { changedBy: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: "desc" } });
//   },

//   async stats(organizationId: string) {
//     await expireJobs(organizationId);
//     const [totalJobs, draftJobs, publishedJobs, expiredJobs, closedJobs, activeVacancies] = await Promise.all([
//       prisma.job.count({ where: { organizationId, status: { not: "DELETED" } } }),
//       prisma.job.count({ where: { organizationId, status: "DRAFT" } }),
//       prisma.job.count({ where: { organizationId, status: "PUBLISHED" } }),
//       prisma.job.count({ where: { organizationId, status: "EXPIRED" } }),
//       prisma.job.count({ where: { organizationId, status: "CLOSED" } }),
//       prisma.job.aggregate({ where: { organizationId, status: "PUBLISHED" }, _sum: { vacancies: true } })
//     ]);
//     return { totalJobs, draftJobs, publishedJobs, expiredJobs, closedJobs, activeVacancies: activeVacancies._sum.vacancies ?? 0 };
//   },

//   async publicList(query: Record<string, unknown>) {
//     await expireJobs();
//     const page = query.page as number;
//     const limit = query.limit as number;
//     const now = new Date();
//     const where: Record<string, unknown> = {
//       status: "PUBLISHED",
//       organization: { status: "ACTIVE" },
//       AND: [
//         { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
//         { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] }
//       ]
//     };
//     if (query.search) where.title = { contains: query.search as string, mode: "insensitive" };
//     for (const field of ["departmentId", "employmentType", "workplaceType", "experienceLevel", "country", "city"] as const) {
//       if (query[field]) where[field] = query[field];
//     }
//     const salaryMin = query.salaryMin as number | undefined;
//     const salaryMax = query.salaryMax as number | undefined;
//     if (salaryMin !== undefined || salaryMax !== undefined) {
//       where.AND = [
//         { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
//         { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
//         ...(salaryMin !== undefined ? [{ salaryMax: { gte: salaryMin } }] : []),
//         ...(salaryMax !== undefined ? [{ salaryMin: { lte: salaryMax } }] : [])
//       ];
//     }
//     const [items, total] = await Promise.all([
//       prisma.job.findMany({
//         where: where as never,
//         skip: (page - 1) * limit,
//         take: limit,
//         orderBy: { [query.sortBy as string]: query.sortOrder as "asc" | "desc" },
//         select: {
//           id: true, title: true, slug: true, jobCode: true, description: true, responsibilities: true, requirements: true,
//           qualifications: true, employmentType: true, workplaceType: true, experienceLevel: true, experienceMin: true,
//           experienceMax: true, educationLevel: true, vacancies: true, country: true, city: true, address: true,
//           salaryMin: true, salaryMax: true, salaryCurrency: true, salaryPeriod: true, isSalaryDisclosed: true,
//           publishedAt: true, expiresAt: true, applicationDeadline: true, organization: { select: { id: true, name: true, slug: true, logo: true } },
//           department: { select: { id: true, name: true, code: true } }
//         }
//       }),
//       prisma.job.count({ where: where as never })
//     ]);
//     return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
//   },

//   async publicGetBySlug(slug: string) {
//     await expireJobs();
//     const now = new Date();
//     const job = await prisma.job.findFirst({
//       where: {
//         slug,
//         status: "PUBLISHED",
//         organization: { status: "ACTIVE" },
//         AND: [
//           { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
//           { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] }
//         ]
//       },
//       select: {
//         id: true, title: true, slug: true, jobCode: true, description: true, responsibilities: true, requirements: true,
//         qualifications: true, employmentType: true, workplaceType: true, experienceLevel: true, experienceMin: true,
//         experienceMax: true, educationLevel: true, vacancies: true, country: true, city: true, address: true,
//         salaryMin: true, salaryMax: true, salaryCurrency: true, salaryPeriod: true, isSalaryDisclosed: true,
//         publishedAt: true, expiresAt: true, applicationDeadline: true,
//         organization: { select: { id: true, name: true, slug: true, logo: true, website: true, industry: true } },
//         department: { select: { id: true, name: true, code: true } }
//       }
//     });
//     if (!job) throw new NotFoundError("Published job not found");
//     return job;
//   }
// };

import { prisma } from "../../config/prisma.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors.js";
import { createSecureToken } from "../../utils/crypto.js";
import { requestChatIndexSync } from "../chat/chat.indexer.js";

type JobStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "PAUSED"
  | "EXPIRED"
  | "CLOSED"
  | "ARCHIVED"
  | "DELETED";

export interface JobInput {
  departmentId?: string | undefined;
  hiringManagerId?: string | undefined;
  title: string;
  slug?: string | undefined;
  jobCode?: string | undefined;
  description?: string | undefined;
  responsibilities?: string | undefined;
  requirements?: string | undefined;
  qualifications?: string | undefined;
  requiredSkills?: string[] | undefined;
  preferredSkills?: string[] | undefined;
  employmentType: "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERNSHIP" | "TEMPORARY";
  workplaceType: "ONSITE" | "REMOTE" | "HYBRID";
  experienceLevel: "ENTRY" | "JUNIOR" | "MID" | "SENIOR" | "LEAD" | "EXECUTIVE";
  experienceMin?: number | undefined;
  experienceMax?: number | undefined;
  educationLevel?: string | undefined;
  vacancies?: number | undefined;
  country?: string | undefined;
  city?: string | undefined;
  address?: string | undefined;
  salaryMin?: number | undefined;
  salaryMax?: number | undefined;
  salaryCurrency?: string | undefined;
  salaryPeriod?: string | undefined;
  isSalaryDisclosed?: boolean | undefined;
  applicationDeadline?: Date | undefined;
  expiresAt?: Date | undefined;
}

/** Update payload mirroring updateJobSchema: omitted = unchanged, null = clear (where nullable), [] clears a skill list. */
export interface JobUpdateInput {
  departmentId?: string | null | undefined;
  hiringManagerId?: string | null | undefined;
  title?: string | undefined;
  slug?: string | undefined;
  description?: string | undefined;
  responsibilities?: string | undefined;
  requirements?: string | undefined;
  qualifications?: string | undefined;
  requiredSkills?: string[] | undefined;
  preferredSkills?: string[] | undefined;
  employmentType?: JobInput["employmentType"] | undefined;
  workplaceType?: JobInput["workplaceType"] | undefined;
  experienceLevel?: JobInput["experienceLevel"] | undefined;
  experienceMin?: number | undefined;
  experienceMax?: number | null | undefined;
  educationLevel?: string | null | undefined;
  vacancies?: number | undefined;
  country?: string | null | undefined;
  city?: string | null | undefined;
  address?: string | null | undefined;
  salaryMin?: number | null | undefined;
  salaryMax?: number | null | undefined;
  salaryCurrency?: string | undefined;
  salaryPeriod?: string | undefined;
  isSalaryDisclosed?: boolean | undefined;
  applicationDeadline?: Date | null | undefined;
  expiresAt?: Date | null | undefined;
}

/**
 * Defense in depth: tenant/ownership/lifecycle fields are never taken from
 * caller input, even if a caller bypasses the validation schemas (which
 * already strip them). organizationId always comes from the resolved
 * organization context passed to create/update.
 */
function stripProtectedJobFields<T extends object>(input: T): T {
  const {
    organizationId: _organizationId,
    createdById: _createdById,
    id: _id,
    status: _status,
    publishedAt: _publishedAt,
    closedAt: _closedAt,
    deletedAt: _deletedAt,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...rest
  } = input as Record<string, unknown>;
  return rest as T;
}

/** Drop undefined-valued keys (omitted optionals) before handing data to Prisma. */
function omitUndefined<T extends object>(input: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function validateRelations(
  organizationId: string,
  departmentId?: string | null,
  hiringManagerId?: string | null,
) {
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: { id: departmentId, organizationId, status: { not: "DELETED" } },
    });
    if (!department)
      throw new ConflictError("Department must belong to this organization");
  }
  if (hiringManagerId) {
    const member = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: { organizationId, userId: hiringManagerId },
      },
    });
    if (!member)
      throw new ConflictError(
        "Hiring manager must belong to this organization",
      );
  }
}

async function getOrgJob(organizationId: string, id: string) {
  const job = await prisma.job.findFirst({
    where: { id, organizationId, status: { not: "DELETED" } },
  });
  if (!job) throw new NotFoundError("Job not found");
  return job;
}

async function expireJobs(organizationId?: string) {
  const now = new Date();
  const expired = await prisma.job.findMany({
    where: {
      status: "PUBLISHED",
      expiresAt: { lte: now },
      ...(organizationId ? { organizationId } : {}),
    },
    select: { id: true, organizationId: true, status: true },
  });
  for (const job of expired) {
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: job.id },
        data: { status: "EXPIRED" },
      });
      await tx.jobStatusHistory.create({
        data: {
          organizationId: job.organizationId,
          jobId: job.id,
          previousStatus: job.status,
          newStatus: "EXPIRED",
          changedById: (
            await tx.job.findUniqueOrThrow({
              where: { id: job.id },
              select: { createdById: true },
            })
          ).createdById,
          reason: "Automatic expiry",
        },
      });
    });
  }
  return expired.length;
}

export const jobService = {
  async expireJobs(organizationId?: string) {
    return expireJobs(organizationId);
  },

  async create(organizationId: string, createdById: string, rawInput: JobInput) {
    // Context organization/creator win: any organizationId etc. smuggled in
    // the body is dropped before it can be spread into the create data.
    const input = stripProtectedJobFields(rawInput);
    await validateRelations(organizationId, input.departmentId, input.hiringManagerId);
    const slug = input.slug ?? slugify(input.title);
    const jobCode =
      input.jobCode ?? `JOB-${createSecureToken(4).toUpperCase()}`;
    if (!slug)
      throw new ValidationError([
        { field: "slug", message: "A valid slug is required" },
      ]);
    const {
      slug: _slug,
      jobCode: _jobCode,
      departmentId: _departmentId,
      hiringManagerId: _hiringManagerId,
      title: _title,
      employmentType: _employmentType,
      workplaceType: _workplaceType,
      experienceLevel: _experienceLevel,
      ...details
    } = input;
    return prisma.job.create({
      data: {
        ...omitUndefined(details),
        // Explicit fields after the spread so context/defaults always win.
        organizationId,
        createdById,
        title: input.title,
        slug,
        jobCode,
        employmentType: input.employmentType,
        workplaceType: input.workplaceType,
        experienceLevel: input.experienceLevel,
        requiredSkills: input.requiredSkills ?? [],
        preferredSkills: input.preferredSkills ?? [],
        departmentId: input.departmentId ?? null,
        hiringManagerId: input.hiringManagerId ?? null,
        experienceMin: input.experienceMin ?? 0,
        vacancies: input.vacancies ?? 1,
        salaryCurrency: input.salaryCurrency ?? "USD",
        salaryPeriod: input.salaryPeriod ?? "YEAR",
        isSalaryDisclosed: input.isSalaryDisclosed ?? false,
      },
    });
  },

  async update(organizationId: string, id: string, changedById: string, rawInput: JobUpdateInput) {
    // Never let body fields move the job to another organization or rewrite
    // ownership/lifecycle columns; the job is already scoped by getOrgJob.
    // jobCode is create-only (absent from updateJobSchema), so drop it too.
    const { jobCode: _jobCode, ...input } = stripProtectedJobFields(rawInput) as JobUpdateInput & {
      jobCode?: unknown;
    };
    const job = await getOrgJob(organizationId, id);
    if (job.status === "CLOSED" || job.status === "ARCHIVED") {
      throw new ConflictError("Closed or archived jobs cannot be edited");
    }
    await validateRelations(
      organizationId,
      input.departmentId,
      input.hiringManagerId,
    );
    const salaryMin =
      input.salaryMin ?? (job.salaryMin ? Number(job.salaryMin) : undefined);
    const salaryMax =
      input.salaryMax ?? (job.salaryMax ? Number(job.salaryMax) : undefined);
    if (
      salaryMin !== undefined &&
      salaryMax !== undefined &&
      salaryMin > salaryMax
    ) {
      throw new ValidationError([
        { field: "salaryMax", message: "salaryMin cannot exceed salaryMax" },
      ]);
    }
    const experienceMin = input.experienceMin ?? job.experienceMin;
    const experienceMax = input.experienceMax ?? job.experienceMax ?? undefined;
    if (experienceMax !== undefined && experienceMin > experienceMax) {
      throw new ValidationError([
        {
          field: "experienceMax",
          message: "experienceMin cannot exceed experienceMax",
        },
      ]);
    }
    const updated = await prisma.job.update({
      where: { id },
      data: omitUndefined(input),
    });
    requestChatIndexSync();
    return updated;
  },

  // Recruiter get/list use `include`, so all scalar job fields (including
  // requiredSkills/preferredSkills) are returned; public endpoints below
  // use explicit selects and list the skill fields there.
  async get(organizationId: string, id: string) {
    return prisma.job
      .findFirst({
        where: { id, organizationId, status: { not: "DELETED" } },
        include: {
          department: true,
          hiringManager: { select: { id: true, name: true, email: true } },
          createdBy: { select: { id: true, name: true } },
        },
      })
      .then((job) => {
        if (!job) throw new NotFoundError("Job not found");
        return job;
      });
  },

  async list(organizationId: string, query: Record<string, unknown>) {
    await expireJobs(organizationId);
    const page = query.page as number;
    const limit = query.limit as number;
    const salaryMin = query.salaryMin as number | undefined;
    const salaryMax = query.salaryMax as number | undefined;
    const where: Record<string, unknown> = {
      organizationId,
      status: query.status ?? { not: "DELETED" },
    };
    if (query.search)
      where.title = { contains: query.search as string, mode: "insensitive" };
    for (const field of [
      "departmentId",
      "employmentType",
      "workplaceType",
      "experienceLevel",
      "country",
      "city",
    ] as const) {
      if (query[field]) where[field] = query[field];
    }
    if (salaryMin !== undefined || salaryMax !== undefined) {
      where.AND = [
        ...(salaryMin !== undefined ? [{ salaryMax: { gte: salaryMin } }] : []),
        ...(salaryMax !== undefined ? [{ salaryMin: { lte: salaryMax } }] : []),
      ];
    }
    if (query.publishedFrom || query.publishedTo) {
      where.publishedAt = {
        ...(query.publishedFrom ? { gte: query.publishedFrom } : {}),
        ...(query.publishedTo ? { lte: query.publishedTo } : {}),
      };
    }
    const orderBy = {
      [query.sortBy as string]: query.sortOrder as "asc" | "desc",
    };
    const [items, total] = await Promise.all([
      prisma.job.findMany({
        where: where as never,
        skip: (page - 1) * limit,
        take: limit,
        orderBy,
        include: {
          department: true,
          hiringManager: { select: { id: true, name: true } },
        },
      }),
      prisma.job.count({ where: where as never }),
    ]);
    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  },

  async remove(organizationId: string, id: string, changedById: string) {
    const job = await getOrgJob(organizationId, id);
    const result = await prisma.$transaction(async (tx) => {
      const deleted = await tx.job.update({
        where: { id },
        data: { status: "DELETED", deletedAt: new Date() },
      });
      await tx.jobStatusHistory.create({
        data: {
          organizationId,
          jobId: id,
          previousStatus: job.status,
          newStatus: "DELETED",
          changedById,
          reason: "Job deleted",
        },
      });
      return deleted;
    });
    requestChatIndexSync();
    return result;
  },

  async changeStatus(
    organizationId: string,
    id: string,
    changedById: string,
    newStatus: JobStatus,
    reason?: string,
    actionExpiresAt?: Date,
  ) {
    const job = await getOrgJob(organizationId, id);
    const allowed: Record<JobStatus, JobStatus[]> = {
      DRAFT: ["PUBLISHED", "ARCHIVED"],
      PUBLISHED: ["DRAFT", "PAUSED", "EXPIRED", "CLOSED", "ARCHIVED"],
      PAUSED: ["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"],
      EXPIRED: ["DRAFT", "CLOSED", "ARCHIVED"],
      CLOSED: ["ARCHIVED"],
      ARCHIVED: [],
      DELETED: [],
    };
    if (!allowed[job.status].includes(newStatus))
      throw new ConflictError(
        `Cannot change job status from ${job.status} to ${newStatus}`,
      );

    let publishedAt = job.publishedAt;
    let expiresAt = job.expiresAt;
    if (newStatus === "PUBLISHED") {
      if (
        !job.title ||
        !job.employmentType ||
        !job.workplaceType ||
        !job.experienceLevel
      ) {
        throw new ValidationError([
          {
            field: "job",
            message: "Job is incomplete and cannot be published",
          },
        ]);
      }
      if (job.applicationDeadline && job.applicationDeadline <= new Date())
        throw new ConflictError("Application deadline must be in the future");
      if (expiresAt && expiresAt <= new Date())
        throw new ConflictError("Expires at must be in the future");
      publishedAt = new Date();
      expiresAt =
        actionExpiresAt ??
        job.applicationDeadline ??
        expiresAt ??
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    }
    if (newStatus === "DRAFT" && job.status === "PUBLISHED")
      publishedAt = job.publishedAt;
    if (newStatus === "CLOSED") await expireJobs(organizationId);
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.job.update({
        where: { id },
        data: {
          status: newStatus,
          ...(newStatus === "PUBLISHED" ? { publishedAt, expiresAt } : {}),
          ...(newStatus === "CLOSED" ? { closedAt: new Date() } : {}),
        },
      });
      await tx.jobStatusHistory.create({
        data: {
          organizationId,
          jobId: id,
          previousStatus: job.status,
          newStatus,
          changedById,
          reason: reason ?? null,
        },
      });
      return updated;
    });
    requestChatIndexSync();
    return result;
  },

  async history(organizationId: string, id: string) {
    await getOrgJob(organizationId, id);
    return prisma.jobStatusHistory.findMany({
      where: { jobId: id, organizationId },
      include: { changedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
    });
  },

  async stats(organizationId: string) {
    await expireJobs(organizationId);
    const [
      totalJobs,
      draftJobs,
      publishedJobs,
      expiredJobs,
      closedJobs,
      activeVacancies,
    ] = await Promise.all([
      prisma.job.count({
        where: { organizationId, status: { not: "DELETED" } },
      }),
      prisma.job.count({ where: { organizationId, status: "DRAFT" } }),
      prisma.job.count({ where: { organizationId, status: "PUBLISHED" } }),
      prisma.job.count({ where: { organizationId, status: "EXPIRED" } }),
      prisma.job.count({ where: { organizationId, status: "CLOSED" } }),
      prisma.job.aggregate({
        where: { organizationId, status: "PUBLISHED" },
        _sum: { vacancies: true },
      }),
    ]);
    return {
      totalJobs,
      draftJobs,
      publishedJobs,
      expiredJobs,
      closedJobs,
      activeVacancies: activeVacancies._sum.vacancies ?? 0,
    };
  },

  async publicList(query: Record<string, unknown>) {
    await expireJobs();
    const page = query.page as number;
    const limit = query.limit as number;
    const now = new Date();
    const where: Record<string, unknown> = {
      status: "PUBLISHED",
      organization: { status: "ACTIVE" },
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        {
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gt: now } },
          ],
        },
      ],
    };
    if (query.search)
      where.title = { contains: query.search as string, mode: "insensitive" };
    for (const field of [
      "departmentId",
      "employmentType",
      "workplaceType",
      "experienceLevel",
      "country",
      "city",
    ] as const) {
      if (query[field]) where[field] = query[field];
    }
    const salaryMin = query.salaryMin as number | undefined;
    const salaryMax = query.salaryMax as number | undefined;
    if (salaryMin !== undefined || salaryMax !== undefined) {
      where.AND = [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        {
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gt: now } },
          ],
        },
        ...(salaryMin !== undefined ? [{ salaryMax: { gte: salaryMin } }] : []),
        ...(salaryMax !== undefined ? [{ salaryMin: { lte: salaryMax } }] : []),
      ];
    }
    const [items, total] = await Promise.all([
      prisma.job.findMany({
        where: where as never,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: {
          [query.sortBy as string]: query.sortOrder as "asc" | "desc",
        },
        select: {
          id: true, title: true, slug: true, jobCode: true, description: true, responsibilities: true, requirements: true,
          qualifications: true, requiredSkills: true, preferredSkills: true, employmentType: true, workplaceType: true, experienceLevel: true, experienceMin: true,
          experienceMax: true, educationLevel: true, vacancies: true, country: true, city: true, address: true,
          salaryMin: true, salaryMax: true, salaryCurrency: true, salaryPeriod: true, isSalaryDisclosed: true,
          publishedAt: true, expiresAt: true, applicationDeadline: true, organization: { select: { id: true, name: true, slug: true, logo: true } },
          department: { select: { id: true, name: true, code: true } }
        }
      }),
      prisma.job.count({ where: where as never }),
    ]);
    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  },

  async publicGetBySlug(slug: string) {
    await expireJobs();
    const now = new Date();
    const job = await prisma.job.findFirst({
      where: {
        slug,
        status: "PUBLISHED",
        organization: { status: "ACTIVE" },
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          {
            OR: [
              { applicationDeadline: null },
              { applicationDeadline: { gt: now } },
            ],
          },
        ],
      },
      select: {
        id: true, title: true, slug: true, jobCode: true, description: true, responsibilities: true, requirements: true,
        qualifications: true, requiredSkills: true, preferredSkills: true, employmentType: true, workplaceType: true, experienceLevel: true, experienceMin: true,
        experienceMax: true, educationLevel: true, vacancies: true, country: true, city: true, address: true,
        salaryMin: true, salaryMax: true, salaryCurrency: true, salaryPeriod: true, isSalaryDisclosed: true,
        publishedAt: true, expiresAt: true, applicationDeadline: true,
        organization: { select: { id: true, name: true, slug: true, logo: true, website: true, industry: true } },
        department: { select: { id: true, name: true, code: true } }
      }
    });
    if (!job) throw new NotFoundError("Published job not found");
    return job;
  },
};
