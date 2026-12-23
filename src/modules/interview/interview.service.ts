import type { Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type {
  changeInterviewStatusSchema,
  createInterviewSchema,
  interviewQuerySchema,
  updateInterviewSchema
} from "./interview.validation.js";

type CreateInterviewInput = z.infer<typeof createInterviewSchema>;
type UpdateInterviewInput = z.infer<typeof updateInterviewSchema>;
type ChangeInterviewStatusInput = z.infer<typeof changeInterviewStatusSchema>;
type InterviewQuery = z.infer<typeof interviewQuerySchema>;
type OrganizationRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

const MANAGER_ROLES = ["ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER"] as const;
const INTERVIEWER_ROLES = [...MANAGER_ROLES, "INTERVIEWER"] as const;
const TERMINAL_APPLICATION_STATUSES = ["HIRED", "REJECTED", "WITHDRAWN", "DELETED"] as const;
const MAX_INTERVIEW_DURATION_MS = 480 * 60 * 1000;

function assertCanManageInterview(
  interview: { interviewerId: string },
  userId: string,
  role: OrganizationRole
) {
  if ((MANAGER_ROLES as readonly string[]).includes(role)) return;
  if (role === "INTERVIEWER" && interview.interviewerId === userId) return;
  throw new ForbiddenError("Only managers or the assigned interviewer can modify this interview");
}

async function validateApplicationForInterview(organizationId: string, applicationId: string) {
  const application = await prisma.application.findFirst({
    where: { id: applicationId, organizationId, deletedAt: null, status: { not: "DELETED" } },
    select: { id: true, jobId: true, status: true }
  });
  if (!application) {
    throw new ConflictError("Application must belong to this organization and not be deleted");
  }
  if ((TERMINAL_APPLICATION_STATUSES as readonly string[]).includes(application.status)) {
    throw new ConflictError(`Cannot schedule interviews for an application in ${application.status} status`);
  }
  return application;
}

async function assertEligibleInterviewer(organizationId: string, interviewerId: string) {
  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: interviewerId } },
    select: { role: true }
  });
  if (!membership || !(INTERVIEWER_ROLES as readonly string[]).includes(membership.role)) {
    throw new ConflictError("Interviewer must be an organization member with an interviewer-capable role");
  }
}

async function assertNoInterviewerConflict(
  organizationId: string,
  interviewerId: string,
  scheduledAt: Date,
  durationMinutes: number,
  excludeInterviewId?: string
) {
  const start = scheduledAt.getTime();
  const end = start + durationMinutes * 60 * 1000;
  const candidates = await prisma.interview.findMany({
    where: {
      organizationId,
      interviewerId,
      status: "SCHEDULED",
      ...(excludeInterviewId ? { id: { not: excludeInterviewId } } : {}),
      scheduledAt: { lt: new Date(end), gte: new Date(start - MAX_INTERVIEW_DURATION_MS) }
    },
    select: { id: true, scheduledAt: true, durationMinutes: true }
  });
  const conflict = candidates.find(
    (item) => item.scheduledAt.getTime() + item.durationMinutes * 60 * 1000 > start
  );
  if (conflict) throw new ConflictError("Interviewer already has an overlapping scheduled interview");
}

export const interviewService = {
  async create(organizationId: string, userId: string, input: CreateInterviewInput) {
    await validateApplicationForInterview(organizationId, input.applicationId);
    await assertEligibleInterviewer(organizationId, input.interviewerId);
    await assertNoInterviewerConflict(
      organizationId,
      input.interviewerId,
      input.scheduledAt,
      input.durationMinutes
    );

    return prisma.$transaction(async (tx) => {
      const interview = await tx.interview.create({
        data: {
          organizationId,
          applicationId: input.applicationId,
          interviewerId: input.interviewerId,
          createdById: userId,
          title: input.title,
          mode: input.mode,
          scheduledAt: input.scheduledAt,
          durationMinutes: input.durationMinutes,
          timezone: input.timezone,
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {})
        }
      });
      await tx.interviewStatusHistory.create({
        data: {
          organizationId,
          interviewId: interview.id,
          fromStatus: null,
          toStatus: "SCHEDULED",
          changedById: userId,
          note: null
        }
      });
      return interview;
    });
  },

  async list(organizationId: string, query: InterviewQuery) {
    const where: Prisma.InterviewWhereInput = {
      organizationId,
      ...(query.applicationId ? { applicationId: query.applicationId } : {}),
      ...(query.interviewerId ? { interviewerId: query.interviewerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            scheduledAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {})
            }
          }
        : {})
    };
    const [items, total] = await Promise.all([
      prisma.interview.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { scheduledAt: "asc" }
      }),
      prisma.interview.count({ where })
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
    const interview = await prisma.interview.findFirst({
      where: { id, organizationId },
      include: {
        interviewer: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        application: { select: { id: true, jobId: true, candidateId: true, status: true } },
        statusHistory: { orderBy: { createdAt: "asc" } },
        evaluations: {
          orderBy: { submittedAt: "asc" },
          include: {
            evaluator: { select: { id: true, name: true, email: true } },
            form: { select: { id: true, title: true } },
            scores: {
              include: {
                criterion: { select: { id: true, name: true, maxScore: true, weight: true, sortOrder: true } }
              }
            }
          }
        }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    return interview;
  },

  async update(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    id: string,
    input: UpdateInterviewInput
  ) {
    const existing = await prisma.interview.findFirst({ where: { id, organizationId } });
    if (!existing) throw new NotFoundError("Interview not found");
    assertCanManageInterview(existing, userId, role);
    if (existing.status !== "SCHEDULED") {
      throw new ConflictError("Only scheduled interviews can be updated");
    }

    if (input.interviewerId !== undefined && input.interviewerId !== existing.interviewerId) {
      await assertEligibleInterviewer(organizationId, input.interviewerId);
    }
    const interviewerId = input.interviewerId ?? existing.interviewerId;
    const scheduledAt = input.scheduledAt ?? existing.scheduledAt;
    const durationMinutes = input.durationMinutes ?? existing.durationMinutes;
    await assertNoInterviewerConflict(organizationId, interviewerId, scheduledAt, durationMinutes, id);

    const data: Prisma.InterviewUncheckedUpdateInput = {};
    if (input.interviewerId !== undefined) data.interviewerId = input.interviewerId;
    if (input.title !== undefined) data.title = input.title;
    if (input.mode !== undefined) data.mode = input.mode;
    if (input.scheduledAt !== undefined) data.scheduledAt = input.scheduledAt;
    if (input.durationMinutes !== undefined) data.durationMinutes = input.durationMinutes;
    if (input.timezone !== undefined) data.timezone = input.timezone;
    if (input.location !== undefined) data.location = input.location;
    if (input.notes !== undefined) data.notes = input.notes;

    return prisma.interview.update({ where: { id }, data });
  },

  async changeStatus(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    id: string,
    input: ChangeInterviewStatusInput
  ) {
    const existing = await prisma.interview.findFirst({ where: { id, organizationId } });
    if (!existing) throw new NotFoundError("Interview not found");
    assertCanManageInterview(existing, userId, role);
    if (existing.status !== "SCHEDULED") {
      throw new ConflictError(`Cannot change status of a ${existing.status} interview`);
    }

    const now = new Date();
    const data: Prisma.InterviewUncheckedUpdateInput = { status: input.status };
    if (input.status === "COMPLETED") data.completedAt = now;
    if (input.status === "CANCELLED") data.cancelledAt = now;

    return prisma.$transaction(async (tx) => {
      const result = await tx.interview.updateMany({
        where: { id, organizationId, status: "SCHEDULED" },
        data
      });
      if (result.count === 0) throw new ConflictError("Interview status changed concurrently");
      await tx.interviewStatusHistory.create({
        data: {
          organizationId,
          interviewId: id,
          fromStatus: existing.status,
          toStatus: input.status,
          changedById: userId,
          note: input.note ?? null
        }
      });
      return tx.interview.findUniqueOrThrow({
        where: { id },
        include: { statusHistory: { orderBy: { createdAt: "asc" } } }
      });
    });
  }
};
