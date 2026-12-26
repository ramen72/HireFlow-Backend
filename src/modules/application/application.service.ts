import type { NotificationType, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { offerService } from "../offer/offer.service.js";
import { notificationService } from "../notification/notification.service.js";
import { canOrganizationAccessResume } from "../../services/resume-access.service.js";
import {
  serializeEducation,
  serializeExperience,
  sortEducationRecords,
  sortExperienceRecords
} from "../../utils/profile-sections.js";
import { APPLICATION_PIPELINE_ORDER } from "./application.validation.js";

type PipelineStatus = (typeof APPLICATION_PIPELINE_ORDER)[number];
type ApplicationStatus = PipelineStatus | "DELETED";
type OrganizationRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

interface ApplicationInput {
  source?: string | null;
  coverLetter?: string | null;
  notes?: string | null;
}

interface StageInput {
  status: PipelineStatus;
  note?: string;
  rejectionReason?:
    | "NOT_QUALIFIED"
    | "SKILL_MISMATCH"
    | "EXPERIENCE_MISMATCH"
    | "SALARY_MISMATCH"
    | "LOCATION_MISMATCH"
    | "POSITION_FILLED"
    | "OTHER";
  rejectionNote?: string;
}

interface ScreeningReviewInput {
  verdict: "ADVANCE" | "HOLD" | "REJECT";
  rating?: number;
  notes?: string;
  tags?: string[];
}

interface CreateApplicationInput {
  jobId: string;
  candidateId: string;
  resumeId?: string;
  source?: string;
  coverLetter?: string;
}

const resumeSummarySelect = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  checksumSha256: true,
  createdAt: true
} as const;

const applicationListInclude = {
  job: { select: { id: true, title: true, slug: true, jobCode: true, status: true } },
  candidate: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      headline: true,
      skills: true,
      experienceYears: true,
      status: true
    }
  },
  resume: { select: resumeSummarySelect }
} satisfies Prisma.ApplicationInclude;

const applicationDetailInclude = {
  job: {
    select: {
      id: true,
      title: true,
      slug: true,
      jobCode: true,
      status: true,
      department: { select: { id: true, name: true, code: true } }
    }
  },
  candidate: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      location: true,
      headline: true,
      summary: true,
      skills: true,
      experienceYears: true,
      linkedinUrl: true,
      portfolioUrl: true,
      status: true,
      experiences: {
        where: { deletedAt: null },
        select: {
          id: true,
          candidateId: true,
          company: true,
          title: true,
          location: true,
          startDate: true,
          endDate: true,
          isCurrent: true,
          description: true,
          createdAt: true,
          updatedAt: true
        }
      },
      education: {
        where: { deletedAt: null },
        select: {
          id: true,
          candidateId: true,
          institution: true,
          degree: true,
          fieldOfStudy: true,
          startDate: true,
          endDate: true,
          description: true,
          createdAt: true,
          updatedAt: true
        }
      }
    }
  },
  resume: { select: resumeSummarySelect },
  statusHistory: { orderBy: { createdAt: "asc" as const } },
  interviews: {
    orderBy: { scheduledAt: "asc" as const },
    select: {
      id: true,
      title: true,
      mode: true,
      scheduledAt: true,
      durationMinutes: true,
      status: true,
      interviewerId: true,
      candidateResponse: true,
      panelists: {
        select: { userId: true, user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" as const }
      },
      rescheduleRequests: {
        orderBy: { createdAt: "desc" as const },
        select: {
          id: true,
          proposedAt: true,
          durationMinutes: true,
          reason: true,
          status: true,
          responseNote: true,
          createdAt: true,
          respondedAt: true
        }
      }
    }
  },
  screeningReviews: {
    orderBy: { createdAt: "desc" as const },
    include: { reviewer: { select: { id: true, name: true, email: true } } }
  }
} satisfies Prisma.ApplicationInclude;

const nextStages: Record<PipelineStatus, readonly PipelineStatus[]> = {
  APPLIED: ["SCREENING", "SHORTLISTED", "REJECTED", "WITHDRAWN"],
  SCREENING: ["SHORTLISTED", "REJECTED", "WITHDRAWN"],
  SHORTLISTED: ["INTERVIEW", "OFFER", "HIRED", "REJECTED", "WITHDRAWN"],
  INTERVIEW: ["OFFER", "HIRED", "REJECTED", "WITHDRAWN"],
  OFFER: ["HIRED", "REJECTED", "WITHDRAWN"],
  HIRED: [],
  REJECTED: [],
  WITHDRAWN: []
};

function historyData(
  organizationId: string,
  applicationId: string,
  fromStatus: ApplicationStatus | null,
  toStatus: ApplicationStatus,
  changedById: string | null,
  note: string | null
) {
  return { organizationId, applicationId, fromStatus, toStatus, changedById, note };
}

async function notifyApplicationCandidate(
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

async function findApplication(organizationId: string, id: string) {
  const application = await prisma.application.findFirst({
    where: { id, organizationId, deletedAt: null, status: { not: "DELETED" } }
  });
  if (!application) throw new NotFoundError("Application not found");
  return application;
}

async function validateApplicationReferences(
  organizationId: string,
  jobId: string,
  candidateId: string,
  resumeId?: string
) {
  const job = await prisma.job.findFirst({
    where: { id: jobId, organizationId },
    select: { id: true, status: true, expiresAt: true, applicationDeadline: true }
  });
  if (!job) throw new ConflictError("Job must belong to this organization and not be deleted");
  const now = Date.now();
  const isExpired =
    (job.expiresAt != null && job.expiresAt.getTime() <= now) ||
    (job.applicationDeadline != null && job.applicationDeadline.getTime() <= now);
  if (job.status !== "PUBLISHED" || isExpired) {
    throw new ConflictError("Only published jobs accept applications");
  }

  const candidateLink = await prisma.organizationCandidate.findFirst({
    where: {
      organizationId,
      candidateId,
      status: { not: "DELETED" },
      deletedAt: null,
      candidate: { status: { not: "DELETED" }, deletedAt: null }
    },
    select: { id: true }
  });
  if (!candidateLink) {
    throw new ConflictError("Candidate must belong to this organization and not be deleted");
  }

  if (resumeId) {
    const resume = await prisma.resume.findFirst({
      where: { id: resumeId, candidateId, deletedAt: null },
      select: { id: true }
    });
    if (!resume) throw new ConflictError("Resume must belong to this candidate");
    if (!(await canOrganizationAccessResume(organizationId, candidateId, resumeId))) {
      throw new ConflictError("Resume must be shared with this organization");
    }
  }
}

export const applicationService = {
  async create(organizationId: string, userId: string, input: CreateApplicationInput) {
    await validateApplicationReferences(
      organizationId,
      input.jobId,
      input.candidateId,
      input.resumeId
    );

    const existing = await prisma.application.findFirst({
      where: { organizationId, jobId: input.jobId, candidateId: input.candidateId },
      select: { id: true }
    });
    if (existing) throw new ConflictError("Candidate has already applied to this job");

    const application = await prisma.$transaction(async (tx) => {
      await tx.organizationCandidate.upsert({
        where: {
          organizationId_candidateId: {
            organizationId,
            candidateId: input.candidateId
          }
        },
        update: { status: "ACTIVE", deletedAt: null },
        create: {
          organizationId,
          candidateId: input.candidateId,
          status: "ACTIVE",
          createdById: userId
        }
      });
      const created = await tx.application.create({
        data: {
          organizationId,
          jobId: input.jobId,
          candidateId: input.candidateId,
          resumeId: input.resumeId ?? null,
          createdById: userId,
          status: "APPLIED",
          ...(input.source !== undefined ? { source: input.source } : {}),
          ...(input.coverLetter !== undefined ? { coverLetter: input.coverLetter } : {})
        }
      });
      await tx.applicationStatusHistory.create({
        data: historyData(organizationId, created.id, null, "APPLIED", userId, null)
      });
      return created;
    });
    const context = await prisma.application.findUnique({
      where: { id: application.id },
      select: { job: { select: { title: true } } }
    });
    await notifyApplicationCandidate(
      organizationId,
      application.id,
      "APPLICATION_SUBMITTED",
      `Application received: ${context?.job.title ?? "Job"}`,
      `Your application for ${context?.job.title ?? "the role"} has been received.`,
      { applicationId: application.id, jobId: input.jobId }
    );
    return application;
  },

  async list(
    organizationId: string,
    query: {
      page: number;
      limit: number;
      status?: PipelineStatus;
      jobId?: string;
      candidateId?: string;
      tag?: string;
    }
  ) {
    const where: Prisma.ApplicationWhereInput = {
      organizationId,
      deletedAt: null,
      status: query.status ? query.status : { not: "DELETED" },
      ...(query.jobId ? { jobId: query.jobId } : {}),
      ...(query.candidateId ? { candidateId: query.candidateId } : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {})
    };
    const [items, total] = await Promise.all([
      prisma.application.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: applicationListInclude
      }),
      prisma.application.count({ where })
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

  async pipeline(organizationId: string, jobId: string) {
    const job = await prisma.job.findFirst({
      where: { id: jobId, organizationId },
      select: { id: true }
    });
    if (!job) throw new NotFoundError("Job not found");

    const applications = await prisma.application.findMany({
      where: { organizationId, jobId, deletedAt: null, status: { not: "DELETED" } },
      orderBy: { createdAt: "desc" },
      include: applicationListInclude
    });
    const grouped = new Map<PipelineStatus, typeof applications>();
    for (const status of APPLICATION_PIPELINE_ORDER) grouped.set(status, []);
    for (const application of applications) {
      if (application.status === "DELETED") continue;
      grouped.get(application.status)?.push(application);
    }
    return {
      stages: APPLICATION_PIPELINE_ORDER.map((status) => {
        const stageApplications = grouped.get(status) ?? [];
        return { status, count: stageApplications.length, applications: stageApplications };
      })
    };
  },

  async get(organizationId: string, id: string) {
    const application = await prisma.application.findFirst({
      where: { id, organizationId, deletedAt: null, status: { not: "DELETED" } },
      include: applicationDetailInclude
    });
    if (!application) throw new NotFoundError("Application not found");
    return {
      ...application,
      candidate: {
        ...application.candidate,
        experiences: sortExperienceRecords(application.candidate.experiences).map(serializeExperience),
        education: sortEducationRecords(application.candidate.education).map(serializeEducation)
      }
    };
  },

  async update(organizationId: string, id: string, input: ApplicationInput) {
    await findApplication(organizationId, id);
    const data: Prisma.ApplicationUncheckedUpdateInput = {};
    if (input.source !== undefined) data.source = input.source;
    if (input.coverLetter !== undefined) data.coverLetter = input.coverLetter;
    if (input.notes !== undefined) data.notes = input.notes;
    return prisma.application.update({ where: { id }, data });
  },

  async changeStage(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    id: string,
    input: StageInput
  ) {
    const existing = await findApplication(organizationId, id);
    if (existing.status === "DELETED") throw new NotFoundError("Application not found");
    if (role === "HIRING_MANAGER") {
      const job = await prisma.job.findFirst({
        where: { id: existing.jobId, organizationId },
        select: { hiringManagerId: true }
      });
      if (job?.hiringManagerId !== userId) {
        throw new ForbiddenError(
          "Hiring managers can only change stages for jobs assigned to them"
        );
      }
    }
    const allowed = nextStages[existing.status];
    if (!allowed.includes(input.status)) {
      throw new ConflictError(`Cannot move application from ${existing.status} to ${input.status}`);
    }

    const now = new Date();
    const data: Prisma.ApplicationUncheckedUpdateInput = { status: input.status };
    if (input.status === "HIRED") data.hiredAt = now;
    if (input.status === "REJECTED") {
      data.rejectedAt = now;
      if (input.rejectionReason !== undefined) data.rejectionReason = input.rejectionReason;
      if (input.rejectionNote !== undefined) data.rejectionNote = input.rejectionNote;
    }
    if (input.status === "WITHDRAWN") data.withdrawnAt = now;

    const application = await prisma.$transaction(async (tx) => {
      const result = await tx.application.updateMany({
        where: { id, organizationId, status: existing.status, deletedAt: null },
        data
      });
      if (result.count === 0) throw new ConflictError("Application stage changed concurrently");
      await tx.applicationStatusHistory.create({
        data: historyData(
          organizationId,
          id,
          existing.status,
          input.status,
          userId,
          input.note !== undefined ? input.note : null
        )
      });
      if (
        existing.status === "OFFER" ||
        ["HIRED", "REJECTED", "WITHDRAWN"].includes(input.status)
      ) {
        await offerService.settleActiveOffersForApplication(
          tx,
          organizationId,
          id,
          userId,
          `Application moved to ${input.status}`
        );
      }
      return tx.application.findUniqueOrThrow({ where: { id } });
    });
    const context = await prisma.application.findUnique({
      where: { id },
      select: { job: { select: { title: true } } }
    });
    const jobTitle = context?.job.title ?? "the role";
    let body = `Your application for ${jobTitle} moved to ${input.status}.`;
    if (input.status === "REJECTED" && input.rejectionReason) {
      body += ` Reason: ${input.rejectionReason}.`;
    }
    if (input.note) body += ` Note: ${input.note}`;
    await notifyApplicationCandidate(
      organizationId,
      id,
      "APPLICATION_STAGE_CHANGED",
      `Application update: ${jobTitle} — ${input.status}`,
      body,
      {
        applicationId: id,
        fromStatus: existing.status,
        toStatus: input.status,
        ...(input.rejectionReason ? { rejectionReason: input.rejectionReason } : {})
      }
    );
    return application;
  },

  async addScreeningReview(
    organizationId: string,
    userId: string,
    id: string,
    input: ScreeningReviewInput
  ) {
    const existing = await findApplication(organizationId, id);
    if (["HIRED", "REJECTED", "WITHDRAWN", "DELETED"].includes(existing.status)) {
      throw new ConflictError(`Cannot add a screening review for an application in ${existing.status} status`);
    }
    return prisma.$transaction(async (tx) => {
      const review = await tx.screeningReview.create({
        data: {
          organizationId,
          applicationId: id,
          reviewerId: userId,
          verdict: input.verdict,
          ...(input.rating !== undefined ? { rating: input.rating } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          tags: input.tags ?? existing.tags
        },
        include: { reviewer: { select: { id: true, name: true, email: true } } }
      });
      const data: Prisma.ApplicationUncheckedUpdateInput = { screeningVerdict: input.verdict };
      if (input.rating !== undefined) data.screeningRating = input.rating;
      if (input.tags !== undefined) data.tags = input.tags;
      const application = await tx.application.update({ where: { id }, data });
      return { application, review };
    });
  },

  async getScreening(organizationId: string, id: string) {
    const application = await prisma.application.findFirst({
      where: { id, organizationId, deletedAt: null, status: { not: "DELETED" } },
      select: {
        id: true,
        organizationId: true,
        jobId: true,
        candidateId: true,
        status: true,
        tags: true,
        screeningVerdict: true,
        screeningRating: true,
        rejectionReason: true,
        rejectionNote: true,
        screeningReviews: {
          orderBy: { createdAt: "desc" },
          include: { reviewer: { select: { id: true, name: true, email: true } } }
        }
      }
    });
    if (!application) throw new NotFoundError("Application not found");
    return application;
  },

  async remove(organizationId: string, userId: string, id: string) {
    const existing = await findApplication(organizationId, id);
    return prisma.$transaction(async (tx) => {
      const result = await tx.application.updateMany({
        where: { id, organizationId, status: existing.status, deletedAt: null },
        data: { status: "DELETED", deletedAt: new Date() }
      });
      if (result.count === 0) throw new ConflictError("Application changed concurrently");
      await tx.applicationStatusHistory.create({
        data: historyData(organizationId, id, existing.status, "DELETED", userId, null)
      });
      return tx.application.findUniqueOrThrow({ where: { id } });
    });
  }
};
