import type { NotificationType, Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { notificationService } from "../notification/notification.service.js";
import type {
  changeInterviewStatusSchema,
  createInterviewSchema,
  createRescheduleRequestSchema,
  interviewQuerySchema,
  respondRescheduleRequestSchema,
  updateInterviewSchema
} from "./interview.validation.js";

type CreateInterviewInput = z.infer<typeof createInterviewSchema>;
type UpdateInterviewInput = z.infer<typeof updateInterviewSchema>;
type ChangeInterviewStatusInput = z.infer<typeof changeInterviewStatusSchema>;
type InterviewQuery = z.infer<typeof interviewQuerySchema>;
type CreateRescheduleRequestInput = z.infer<typeof createRescheduleRequestSchema>;
type RespondRescheduleRequestInput = z.infer<typeof respondRescheduleRequestSchema>;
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
const AUTO_SYNC_APPLICATION_STATUSES = ["APPLIED", "SCREENING", "SHORTLISTED"] as const;
const MAX_INTERVIEW_DURATION_MS = 480 * 60 * 1000;

const panelistSelect = {
  userId: true,
  user: { select: { id: true, name: true, email: true } }
} as const;

function assertCanManageInterview(
  interview: { interviewerId: string; panelists?: Array<{ userId: string }> },
  userId: string,
  role: OrganizationRole
) {
  if ((MANAGER_ROLES as readonly string[]).includes(role)) return;
  if (role === "INTERVIEWER") {
    if (interview.interviewerId === userId) return;
    if (interview.panelists?.some((panelist) => panelist.userId === userId)) return;
  }
  throw new ForbiddenError("Only managers or assigned interviewers can modify this interview");
}

function normalizePanelistIds(interviewerId: string, panelistIds?: string[]) {
  const seen = new Set<string>([interviewerId]);
  const normalized = [interviewerId];
  for (const id of panelistIds ?? []) {
    if (seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
  }
  return normalized;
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
      status: "SCHEDULED",
      ...(excludeInterviewId ? { id: { not: excludeInterviewId } } : {}),
      scheduledAt: { lt: new Date(end), gte: new Date(start - MAX_INTERVIEW_DURATION_MS) },
      OR: [{ interviewerId }, { panelists: { some: { userId: interviewerId } } }]
    },
    select: { id: true, scheduledAt: true, durationMinutes: true }
  });
  const conflict = candidates.find(
    (item) => item.scheduledAt.getTime() + item.durationMinutes * 60 * 1000 > start
  );
  if (conflict) throw new ConflictError("Interviewer already has an overlapping scheduled interview");
}

async function assertPanelistAvailability(
  organizationId: string,
  panelistIds: string[],
  scheduledAt: Date,
  durationMinutes: number,
  excludeInterviewId?: string
) {
  for (const panelistId of panelistIds) {
    await assertEligibleInterviewer(organizationId, panelistId);
    await assertNoInterviewerConflict(
      organizationId,
      panelistId,
      scheduledAt,
      durationMinutes,
      excludeInterviewId
    );
  }
}

async function notifyInterviewCandidate(
  organizationId: string,
  applicationId: string,
  type: NotificationType,
  subject: string,
  body: string,
  metadata?: Prisma.InputJsonValue
) {
  const application = await prisma.application.findFirst({
    where: { id: applicationId, organizationId },
    select: { candidate: { select: { email: true, userId: true } } }
  });
  if (!application) return;
  await notificationService.notify({
    organizationId,
    recipientUserId: application.candidate.userId,
    recipientEmail: application.candidate.email,
    type,
    subject,
    body,
    ...(metadata !== undefined ? { metadata } : {})
  });
}

async function notifyOrganizationUsers(
  organizationId: string,
  userIds: Array<string | null | undefined>,
  type: NotificationType,
  subject: string,
  body: string,
  metadata?: Prisma.InputJsonValue
) {
  const uniqueIds = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) return;
  const users = await prisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, email: true }
  });
  for (const user of users) {
    await notificationService.notify({
      organizationId,
      recipientUserId: user.id,
      recipientEmail: user.email,
      type,
      subject,
      body,
      ...(metadata !== undefined ? { metadata } : {})
    });
  }
}

export const interviewService = {
  async create(organizationId: string, userId: string, input: CreateInterviewInput) {
    const application = await validateApplicationForInterview(organizationId, input.applicationId);
    const panelistIds = normalizePanelistIds(input.interviewerId, input.panelistIds);
    await assertPanelistAvailability(
      organizationId,
      panelistIds,
      input.scheduledAt,
      input.durationMinutes
    );

    const interview = await prisma.$transaction(async (tx) => {
      const created = await tx.interview.create({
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
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          panelists: {
            create: panelistIds.map((panelistId) => ({
              organizationId,
              userId: panelistId
            }))
          }
        },
        include: { panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } } }
      });
      await tx.interviewStatusHistory.create({
        data: {
          organizationId,
          interviewId: created.id,
          fromStatus: null,
          toStatus: "SCHEDULED",
          changedById: userId,
          note: null
        }
      });
      if ((AUTO_SYNC_APPLICATION_STATUSES as readonly string[]).includes(application.status)) {
        const moved = await tx.application.updateMany({
          where: {
            id: application.id,
            organizationId,
            status: application.status,
            deletedAt: null
          },
          data: { status: "INTERVIEW" }
        });
        if (moved.count > 0) {
          await tx.applicationStatusHistory.create({
            data: {
              organizationId,
              applicationId: application.id,
              fromStatus: application.status,
              toStatus: "INTERVIEW",
              changedById: userId,
              note: `Interview scheduled: ${input.title}`
            }
          });
        }
      }
      return created;
    });

    await notifyInterviewCandidate(
      organizationId,
      input.applicationId,
      "INTERVIEW_SCHEDULED",
      `Interview scheduled: ${interview.title}`,
      `An interview has been scheduled for ${interview.scheduledAt.toISOString()} (${interview.durationMinutes} minutes).`,
      {
        interviewId: interview.id,
        applicationId: input.applicationId,
        scheduledAt: interview.scheduledAt.toISOString()
      }
    );
    return interview;
  },

  async list(organizationId: string, query: InterviewQuery) {
    const where: Prisma.InterviewWhereInput = {
      organizationId,
      ...(query.applicationId ? { applicationId: query.applicationId } : {}),
      ...(query.interviewerId
        ? {
            OR: [
              { interviewerId: query.interviewerId },
              { panelists: { some: { userId: query.interviewerId } } }
            ]
          }
        : {}),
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
        orderBy: { scheduledAt: "asc" },
        include: { panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } } }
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
        panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } },
        rescheduleRequests: {
          orderBy: { createdAt: "desc" },
          include: {
            requestedBy: { select: { id: true, name: true, email: true } },
            respondedBy: { select: { id: true, name: true, email: true } }
          }
        },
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
    const existing = await prisma.interview.findFirst({
      where: { id, organizationId },
      include: { panelists: true }
    });
    if (!existing) throw new NotFoundError("Interview not found");
    assertCanManageInterview(existing, userId, role);
    if (existing.status !== "SCHEDULED") {
      throw new ConflictError("Only scheduled interviews can be updated");
    }

    const interviewerId = input.interviewerId ?? existing.interviewerId;
    const scheduledAt = input.scheduledAt ?? existing.scheduledAt;
    const durationMinutes = input.durationMinutes ?? existing.durationMinutes;

    const existingPanelistIds = existing.panelists
      .map((panelist) => panelist.userId)
      .filter((panelistId) => panelistId !== existing.interviewerId);
    const panelistIds = normalizePanelistIds(interviewerId, input.panelistIds ?? existingPanelistIds);
    const previousPanelistIds = normalizePanelistIds(existing.interviewerId, existingPanelistIds);
    const panelistsChanged =
      input.panelistIds !== undefined ||
      input.interviewerId !== undefined ||
      panelistIds.length !== previousPanelistIds.length;

    if (panelistsChanged || input.scheduledAt !== undefined || input.durationMinutes !== undefined) {
      await assertPanelistAvailability(
        organizationId,
        panelistIds,
        scheduledAt,
        durationMinutes,
        id
      );
    }

    const data: Prisma.InterviewUncheckedUpdateInput = {};
    if (input.interviewerId !== undefined) data.interviewerId = input.interviewerId;
    if (input.title !== undefined) data.title = input.title;
    if (input.mode !== undefined) data.mode = input.mode;
    if (input.scheduledAt !== undefined) data.scheduledAt = input.scheduledAt;
    if (input.durationMinutes !== undefined) data.durationMinutes = input.durationMinutes;
    if (input.timezone !== undefined) data.timezone = input.timezone;
    if (input.location !== undefined) data.location = input.location;
    if (input.notes !== undefined) data.notes = input.notes;

    if (panelistsChanged) {
      return prisma.$transaction(async (tx) => {
        await tx.interviewPanelist.deleteMany({ where: { interviewId: id } });
        await tx.interviewPanelist.createMany({
          data: panelistIds.map((panelistId) => ({
            organizationId,
            interviewId: id,
            userId: panelistId
          }))
        });
        return tx.interview.update({
          where: { id },
          data,
          include: { panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } } }
        });
      });
    }
    return prisma.interview.update({
      where: { id },
      data,
      include: { panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } } }
    });
  },

  async changeStatus(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    id: string,
    input: ChangeInterviewStatusInput
  ) {
    const existing = await prisma.interview.findFirst({
      where: { id, organizationId },
      include: { panelists: true }
    });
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
        include: {
          statusHistory: { orderBy: { createdAt: "asc" } },
          panelists: { select: panelistSelect, orderBy: { createdAt: "asc" } }
        }
      });
    });
  },

  async listRescheduleRequests(organizationId: string, interviewId: string) {
    const interview = await prisma.interview.findFirst({
      where: { id: interviewId, organizationId },
      select: { id: true }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    return prisma.interviewRescheduleRequest.findMany({
      where: { organizationId, interviewId },
      orderBy: { createdAt: "desc" },
      include: {
        requestedBy: { select: { id: true, name: true, email: true } },
        respondedBy: { select: { id: true, name: true, email: true } }
      }
    });
  },

  async createCandidateRescheduleRequest(
    userId: string,
    interviewId: string,
    input: CreateRescheduleRequestInput
  ) {
    const interview = await prisma.interview.findFirst({
      where: {
        id: interviewId,
        application: {
          candidate: { userId },
          deletedAt: null,
          status: { not: "DELETED" }
        }
      },
      select: {
        id: true,
        organizationId: true,
        interviewerId: true,
        createdById: true,
        status: true,
        title: true,
        applicationId: true,
        panelists: { select: { userId: true } },
        application: { select: { candidate: { select: { email: true, userId: true } } } }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    if (interview.status !== "SCHEDULED") {
      throw new ConflictError("Only scheduled interviews can be rescheduled");
    }
    const pending = await prisma.interviewRescheduleRequest.findFirst({
      where: { interviewId, status: "PENDING" },
      select: { id: true }
    });
    if (pending) throw new ConflictError("A reschedule request is already pending for this interview");

    const request = await prisma.interviewRescheduleRequest.create({
      data: {
        organizationId: interview.organizationId,
        interviewId,
        requestedById: userId,
        proposedAt: input.proposedAt,
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.reason !== undefined ? { reason: input.reason } : {})
      }
    });
    await notifyOrganizationUsers(
      interview.organizationId,
      [interview.interviewerId, interview.createdById, ...interview.panelists.map((p) => p.userId)],
      "INTERVIEW_RESCHEDULE_REQUESTED",
      `Reschedule requested: ${interview.title}`,
      `${interview.application.candidate.email} requested a new interview time: ${input.proposedAt.toISOString()}.`,
      { interviewId, rescheduleRequestId: request.id, proposedAt: input.proposedAt.toISOString() }
    );
    return request;
  },

  async respondRescheduleRequest(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    interviewId: string,
    requestId: string,
    input: RespondRescheduleRequestInput
  ) {
    const interview = await prisma.interview.findFirst({
      where: { id: interviewId, organizationId },
      include: {
        panelists: { select: { userId: true } },
        application: { select: { candidateId: true } }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    assertCanManageInterview(interview, userId, role);
    const request = await prisma.interviewRescheduleRequest.findFirst({
      where: { id: requestId, interviewId, organizationId }
    });
    if (!request) throw new NotFoundError("Reschedule request not found");
    if (request.status !== "PENDING") {
      throw new ConflictError("Reschedule request has already been resolved");
    }
    if (interview.status !== "SCHEDULED") {
      throw new ConflictError("Only scheduled interviews can be rescheduled");
    }

    const now = new Date();
    const responseNote = input.responseNote ?? null;
    if (input.status === "APPROVED") {
      if (request.proposedAt.getTime() <= now.getTime()) {
        throw new ConflictError("Proposed time must be in the future");
      }
      const durationMinutes = request.durationMinutes ?? interview.durationMinutes;
      const panelistIds = normalizePanelistIds(
        interview.interviewerId,
        interview.panelists.map((panelist) => panelist.userId)
      );
      await assertPanelistAvailability(
        organizationId,
        panelistIds,
        request.proposedAt,
        durationMinutes,
        interview.id
      );
      const approved = await prisma.$transaction(async (tx) => {
        const updatedRequest = await tx.interviewRescheduleRequest.updateMany({
          where: { id: request.id, status: "PENDING" },
          data: {
            status: "APPROVED",
            respondedById: userId,
            respondedAt: now,
            responseNote
          }
        });
        if (updatedRequest.count === 0) {
          throw new ConflictError("Reschedule request changed concurrently");
        }
        const updatedInterview = await tx.interview.updateMany({
          where: { id: interview.id, organizationId, status: "SCHEDULED" },
          data: { scheduledAt: request.proposedAt, durationMinutes }
        });
        if (updatedInterview.count === 0) {
          throw new ConflictError("Interview changed concurrently");
        }
        await tx.interviewStatusHistory.create({
          data: {
            organizationId,
            interviewId: interview.id,
            fromStatus: "SCHEDULED",
            toStatus: "SCHEDULED",
            changedById: userId,
            note: `Rescheduled to ${request.proposedAt.toISOString()}`
          }
        });
        return tx.interviewRescheduleRequest.findUniqueOrThrow({
          where: { id: request.id },
          include: {
            requestedBy: { select: { id: true, name: true, email: true } },
            respondedBy: { select: { id: true, name: true, email: true } }
          }
        });
      });
      await notifyInterviewCandidate(
        organizationId,
        interview.applicationId,
        "INTERVIEW_RESCHEDULED",
        `Interview rescheduled: ${interview.title}`,
        `Your interview has been rescheduled to ${request.proposedAt.toISOString()} (${durationMinutes} minutes).`,
        { interviewId: interview.id, rescheduleRequestId: request.id }
      );
      return approved;
    }

    const rejected = await prisma.interviewRescheduleRequest.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: {
        status: "REJECTED",
        respondedById: userId,
        respondedAt: now,
        responseNote
      }
    });
    if (rejected.count === 0) {
      throw new ConflictError("Reschedule request changed concurrently");
    }
    await notifyInterviewCandidate(
      organizationId,
      interview.applicationId,
      "INTERVIEW_RESCHEDULE_REJECTED",
      `Reschedule request declined: ${interview.title}`,
      `Your reschedule request for ${interview.title} was declined.${responseNote ? ` Note: ${responseNote}` : ""}`,
      { interviewId: interview.id, rescheduleRequestId: request.id }
    );
    return prisma.interviewRescheduleRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: {
        requestedBy: { select: { id: true, name: true, email: true } },
        respondedBy: { select: { id: true, name: true, email: true } }
      }
    });
  }
};
