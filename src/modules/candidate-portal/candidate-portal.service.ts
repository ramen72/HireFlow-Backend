import type { Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { claimCandidateProfiles } from "../../services/candidate-identity.service.js";
import { candidateService } from "../candidate/candidate.service.js";
import { jobService } from "../job/job.service.js";
import { offerService } from "../offer/offer.service.js";
import { interviewService } from "../interview/interview.service.js";
import { notificationService } from "../notification/notification.service.js";
import type { createRescheduleRequestSchema } from "../interview/interview.validation.js";
import type { candidateOfferQuerySchema } from "../offer/offer.validation.js";
import type {
  createPortalApplicationSchema,
  portalApplicationQuerySchema,
  portalInterviewQuerySchema,
  publicApplyBySlugSchema,
  respondPortalInterviewSchema,
  updatePortalProfileSchema,
  withdrawPortalApplicationSchema
} from "./candidate-portal.validation.js";

type UpdatePortalProfileInput = z.infer<typeof updatePortalProfileSchema>;
type CreatePortalApplicationInput = z.infer<typeof createPortalApplicationSchema>;
type PublicApplyBySlugInput = z.infer<typeof publicApplyBySlugSchema>;
type PortalApplicationQuery = z.infer<typeof portalApplicationQuerySchema>;
type PortalInterviewQuery = z.infer<typeof portalInterviewQuerySchema>;
type RespondPortalInterviewInput = z.infer<typeof respondPortalInterviewSchema>;
type WithdrawPortalApplicationInput = z.infer<typeof withdrawPortalApplicationSchema>;
type CreateRescheduleRequestInput = z.infer<typeof createRescheduleRequestSchema>;

const TERMINAL_APPLICATION_STATUSES = ["HIRED", "REJECTED", "WITHDRAWN", "DELETED"] as const;

const resumePublicSelect = {
  id: true,
  candidateId: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  checksumSha256: true,
  createdAt: true
} as const;

const profileInclude = {
  organization: { select: { id: true, name: true, slug: true, logo: true, status: true } },
  resumes: {
    where: { deletedAt: null },
    select: resumePublicSelect,
    orderBy: { createdAt: "desc" }
  }
} satisfies Prisma.CandidateProfileInclude;

const candidateInterviewSelect = {
  id: true,
  organizationId: true,
  applicationId: true,
  title: true,
  mode: true,
  scheduledAt: true,
  durationMinutes: true,
  timezone: true,
  location: true,
  status: true,
  candidateResponse: true,
  candidateRespondedAt: true,
  candidateResponseNote: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  interviewer: { select: { id: true, name: true } },
  panelists: {
    select: { userId: true, user: { select: { id: true, name: true } } },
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
} satisfies Prisma.InterviewSelect;

const candidateApplicationListSelect = {
  id: true,
  organizationId: true,
  jobId: true,
  candidateId: true,
  resumeId: true,
  status: true,
  source: true,
  hiredAt: true,
  rejectedAt: true,
  withdrawnAt: true,
  createdAt: true,
  updatedAt: true,
  job: {
    select: {
      id: true,
      title: true,
      slug: true,
      jobCode: true,
      employmentType: true,
      workplaceType: true,
      experienceLevel: true,
      city: true,
      country: true,
      status: true,
      organization: { select: { id: true, name: true, slug: true, logo: true } }
    }
  },
  resume: { select: resumePublicSelect }
} satisfies Prisma.ApplicationSelect;

const candidateApplicationDetailInclude = {
  job: {
    select: {
      id: true,
      title: true,
      slug: true,
      jobCode: true,
      description: true,
      employmentType: true,
      workplaceType: true,
      experienceLevel: true,
      city: true,
      country: true,
      status: true,
      organization: { select: { id: true, name: true, slug: true, logo: true } }
    }
  },
  resume: { select: resumePublicSelect },
  statusHistory: {
    select: { id: true, fromStatus: true, toStatus: true, createdAt: true },
    orderBy: { createdAt: "asc" }
  },
  interviews: {
    select: candidateInterviewSelect,
    orderBy: { scheduledAt: "asc" }
  },
  offers: {
    where: { status: { not: "DRAFT" } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      employmentType: true,
      salary: true,
      currency: true,
      salaryPeriod: true,
      startDate: true,
      expiresAt: true,
      benefits: true,
      terms: true,
      status: true,
      sentAt: true,
      respondedAt: true,
      acceptedAt: true,
      declinedAt: true,
      withdrawnAt: true,
      expiredAt: true,
      declineReason: true,
      createdAt: true,
      updatedAt: true
    }
  }
} satisfies Prisma.ApplicationInclude;

const candidateInterviewListInclude = {
  application: {
    select: {
      id: true,
      status: true,
      job: {
        select: {
          id: true,
          title: true,
          slug: true,
          organization: { select: { id: true, name: true, slug: true, logo: true } }
        }
      }
    }
  }
} satisfies Prisma.InterviewInclude;

async function getOwnedProfile(userId: string, id: string) {
  await claimCandidateProfiles(userId);
  const profile = await prisma.candidateProfile.findFirst({
    where: { id, userId, status: { not: "DELETED" } },
    include: profileInclude
  });
  if (!profile) throw new NotFoundError("Candidate profile not found");
  return profile;
}

async function getOwnedApplication(userId: string, id: string) {
  await claimCandidateProfiles(userId);
  const application = await prisma.application.findFirst({
    where: {
      id,
      deletedAt: null,
      status: { not: "DELETED" },
      candidate: { userId }
    },
    include: candidateApplicationDetailInclude
  });
  if (!application) throw new NotFoundError("Application not found");
  const { notes: _notes, createdById: _createdById, ...view } = application;
  return view;
}

export const candidatePortalService = {
  async listProfiles(userId: string, query: { page: number; limit: number }) {
    await claimCandidateProfiles(userId);
    const where: Prisma.CandidateProfileWhereInput = {
      userId,
      status: { not: "DELETED" }
    };
    const [items, total] = await Promise.all([
      prisma.candidateProfile.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: profileInclude
      }),
      prisma.candidateProfile.count({ where })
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

  async getProfile(userId: string, id: string) {
    return getOwnedProfile(userId, id);
  },

  async updateProfile(userId: string, id: string, input: UpdatePortalProfileInput) {
    await getOwnedProfile(userId, id);
    const data: Prisma.CandidateProfileUncheckedUpdateInput = {};
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.location !== undefined) data.location = input.location;
    if (input.headline !== undefined) data.headline = input.headline;
    if (input.summary !== undefined) data.summary = input.summary;
    if (input.skills !== undefined) data.skills = input.skills ?? [];
    if (input.experienceYears !== undefined) data.experienceYears = input.experienceYears;
    if (input.linkedinUrl !== undefined) data.linkedinUrl = input.linkedinUrl;
    if (input.portfolioUrl !== undefined) data.portfolioUrl = input.portfolioUrl;
    return prisma.candidateProfile.update({
      where: { id },
      data,
      include: profileInclude
    });
  },

  async uploadResume(
    userId: string,
    profileId: string,
    file: { buffer: Buffer; originalName: string }
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    return candidateService.uploadResume(profile.organizationId, profile.id, userId, file);
  },

  async downloadResume(userId: string, profileId: string, resumeId: string) {
    const profile = await getOwnedProfile(userId, profileId);
    return candidateService.downloadResume(profile.organizationId, profile.id, resumeId);
  },

  async apply(userId: string, input: CreatePortalApplicationInput) {
    const user = await claimCandidateProfiles(userId);
    await jobService.expireJobs();
    const job = await prisma.job.findFirst({
      where: { id: input.jobId, status: "PUBLISHED" },
      include: { organization: { select: { id: true, status: true } } }
    });
    const now = Date.now();
    const expired =
      !job ||
      (job.expiresAt != null && job.expiresAt.getTime() <= now) ||
      (job.applicationDeadline != null && job.applicationDeadline.getTime() <= now);
    if (!job || job.organization.status !== "ACTIVE" || expired) {
      throw new ConflictError("Job is not accepting applications");
    }

    const email = user.email.toLowerCase();
    let profile = await prisma.candidateProfile.findFirst({
      where: {
        organizationId: job.organizationId,
        OR: [{ userId }, { email: { equals: email, mode: "insensitive" } }]
      }
    });
    if (profile) {
      if (profile.status === "DELETED") {
        throw new ConflictError("Candidate profile is no longer active");
      }
      if (profile.userId && profile.userId !== userId) {
        throw new ConflictError("Candidate profile is linked to another account");
      }
      if (!profile.userId) {
        profile = await prisma.candidateProfile.update({
          where: { id: profile.id },
          data: { userId, status: "ACTIVE" }
        });
      } else if (profile.status === "ARCHIVED") {
        profile = await prisma.candidateProfile.update({
          where: { id: profile.id },
          data: { status: "ACTIVE" }
        });
      }
    } else {
      profile = await prisma.candidateProfile.create({
        data: {
          organizationId: job.organizationId,
          userId,
          fullName: user.name,
          email
        }
      });
    }

    let resumeId: string | null = null;
    if (input.resumeId) {
      const resume = await prisma.resume.findFirst({
        where: {
          id: input.resumeId,
          candidateId: profile.id,
          organizationId: job.organizationId,
          deletedAt: null
        },
        select: { id: true }
      });
      if (!resume) throw new ConflictError("Resume must belong to this candidate");
      resumeId = resume.id;
    } else {
      const latestResume = await prisma.resume.findFirst({
        where: { candidateId: profile.id, organizationId: job.organizationId, deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true }
      });
      resumeId = latestResume?.id ?? null;
    }

    const existing = await prisma.application.findFirst({
      where: {
        organizationId: job.organizationId,
        jobId: job.id,
        candidateId: profile.id
      },
      select: { id: true }
    });
    if (existing) throw new ConflictError("Candidate has already applied to this job");

    const application = await prisma.$transaction(async (tx) => {
      const created = await tx.application.create({
        data: {
          organizationId: job.organizationId,
          jobId: job.id,
          candidateId: profile.id,
          resumeId,
          createdById: userId,
          status: "APPLIED",
          source: input.source ?? "CANDIDATE_PORTAL",
          ...(input.coverLetter !== undefined ? { coverLetter: input.coverLetter } : {})
        }
      });
      await tx.applicationStatusHistory.create({
        data: {
          organizationId: job.organizationId,
          applicationId: created.id,
          fromStatus: null,
          toStatus: "APPLIED",
          changedById: userId,
          note: null
        }
      });
      return created;
    });
    await notificationService.notify({
      organizationId: job.organizationId,
      recipientUserId: userId,
      recipientEmail: user.email,
      type: "APPLICATION_SUBMITTED",
      subject: `Application received: ${job.title}`,
      body: `Your application for ${job.title} has been received.`,
      metadata: { applicationId: application.id, jobId: job.id }
    });
    return getOwnedApplication(userId, application.id);
  },

  async applyPublicBySlug(slug: string, input: PublicApplyBySlugInput) {
    await jobService.expireJobs();
    const job = await prisma.job.findFirst({
      where: { slug, status: "PUBLISHED" },
      select: {
        id: true,
        organizationId: true,
        title: true,
        createdById: true,
        expiresAt: true,
        applicationDeadline: true,
        organization: { select: { status: true } }
      }
    });
    if (!job || job.organization.status !== "ACTIVE") {
      throw new NotFoundError("Published job not found");
    }
    const now = Date.now();
    const expired =
      (job.expiresAt != null && job.expiresAt.getTime() <= now) ||
      (job.applicationDeadline != null && job.applicationDeadline.getTime() <= now);
    if (expired) throw new ConflictError("Job is not accepting applications");

    const email = input.email.toLowerCase();
    const existingProfile = await prisma.candidateProfile.findFirst({
      where: { organizationId: job.organizationId, email: { equals: email, mode: "insensitive" } },
      select: { id: true, userId: true, status: true }
    });
    if (existingProfile?.status === "DELETED") {
      throw new ConflictError("Candidate profile is no longer active");
    }

    let profileId: string;
    let recipientUserId: string | null;
    if (existingProfile) {
      profileId = existingProfile.id;
      recipientUserId = existingProfile.userId;
      if (existingProfile.status === "ARCHIVED") {
        await prisma.candidateProfile.update({
          where: { id: existingProfile.id },
          data: { status: "ACTIVE" }
        });
      }
    } else {
      const createdProfile = await prisma.candidateProfile.create({
        data: {
          organizationId: job.organizationId,
          fullName: input.fullName,
          email,
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.headline !== undefined ? { headline: input.headline } : {})
        },
        select: { id: true, userId: true }
      });
      profileId = createdProfile.id;
      recipientUserId = createdProfile.userId;
    }

    const existing = await prisma.application.findFirst({
      where: { organizationId: job.organizationId, jobId: job.id, candidateId: profileId },
      select: { id: true }
    });
    if (existing) throw new ConflictError("Candidate has already applied to this job");

    const latestResume = await prisma.resume.findFirst({
      where: { candidateId: profileId, organizationId: job.organizationId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true }
    });
    const source = input.source ?? "PUBLIC_APPLY";

    const application = await prisma.$transaction(async (tx) => {
      const created = await tx.application.create({
        data: {
          organizationId: job.organizationId,
          jobId: job.id,
          candidateId: profileId,
          resumeId: latestResume?.id ?? null,
          createdById: job.createdById,
          status: "APPLIED",
          source,
          ...(input.coverLetter !== undefined ? { coverLetter: input.coverLetter } : {})
        }
      });
      await tx.applicationStatusHistory.create({
        data: {
          organizationId: job.organizationId,
          applicationId: created.id,
          fromStatus: null,
          toStatus: "APPLIED",
          changedById: null,
          note: null
        }
      });
      return created;
    });

    await notificationService.notify({
      organizationId: job.organizationId,
      recipientUserId,
      recipientEmail: email,
      type: "APPLICATION_SUBMITTED",
      subject: `Application received: ${job.title}`,
      body: `Your application for ${job.title} has been received.`,
      metadata: { applicationId: application.id, jobId: job.id, source }
    });

    return {
      id: application.id,
      organizationId: application.organizationId,
      jobId: application.jobId,
      candidateId: application.candidateId,
      resumeId: application.resumeId,
      status: application.status,
      source: application.source,
      coverLetter: application.coverLetter,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt
    };
  },

  async listApplications(userId: string, query: PortalApplicationQuery) {
    await claimCandidateProfiles(userId);
    const where: Prisma.ApplicationWhereInput = {
      candidate: { userId },
      deletedAt: null,
      status: query.status ? query.status : { not: "DELETED" }
    };
    const [items, total] = await Promise.all([
      prisma.application.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        select: candidateApplicationListSelect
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

  async getApplication(userId: string, id: string) {
    return getOwnedApplication(userId, id);
  },

  async withdrawApplication(
    userId: string,
    id: string,
    input: WithdrawPortalApplicationInput
  ) {
    await claimCandidateProfiles(userId);
    const existing = await prisma.application.findFirst({
      where: {
        id,
        deletedAt: null,
        status: { not: "DELETED" },
        candidate: { userId }
      },
      select: {
        id: true,
        organizationId: true,
        status: true,
        createdById: true,
        job: { select: { title: true } }
      }
    });
    if (!existing) throw new NotFoundError("Application not found");
    if ((TERMINAL_APPLICATION_STATUSES as readonly string[]).includes(existing.status)) {
      throw new ConflictError(`Cannot withdraw an application in ${existing.status} status`);
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const moved = await tx.application.updateMany({
        where: {
          id,
          organizationId: existing.organizationId,
          status: existing.status,
          deletedAt: null
        },
        data: { status: "WITHDRAWN", withdrawnAt: now }
      });
      if (moved.count === 0) throw new ConflictError("Application stage changed concurrently");
      await tx.applicationStatusHistory.create({
        data: {
          organizationId: existing.organizationId,
          applicationId: id,
          fromStatus: existing.status,
          toStatus: "WITHDRAWN",
          changedById: userId,
          note: input.note ?? "Withdrawn by candidate"
        }
      });
      await offerService.settleActiveOffersForApplication(
        tx,
        existing.organizationId,
        id,
        userId,
        "Application withdrawn by candidate"
      );
    });
    if (existing.createdById && existing.createdById !== userId) {
      const creator = await prisma.user.findUnique({
        where: { id: existing.createdById },
        select: { id: true, email: true }
      });
      if (creator) {
        await notificationService.notify({
          organizationId: existing.organizationId,
          recipientUserId: creator.id,
          recipientEmail: creator.email,
          type: "APPLICATION_STAGE_CHANGED",
          subject: `Application withdrawn: ${existing.job.title}`,
          body: `A candidate withdrew their application for ${existing.job.title}.`,
          metadata: { applicationId: id, fromStatus: existing.status, toStatus: "WITHDRAWN" }
        });
      }
    }
    return getOwnedApplication(userId, id);
  },

  async listInterviews(userId: string, query: PortalInterviewQuery) {
    await claimCandidateProfiles(userId);
    const where: Prisma.InterviewWhereInput = {
      application: {
        candidate: { userId },
        deletedAt: null,
        status: { not: "DELETED" }
      },
      ...(query.status ? { status: query.status } : {})
    };
    const [items, total] = await Promise.all([
      prisma.interview.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { scheduledAt: "asc" },
        select: {
          ...candidateInterviewSelect,
          application: candidateInterviewListInclude.application
        }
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

  async respondInterview(userId: string, id: string, input: RespondPortalInterviewInput) {
    await claimCandidateProfiles(userId);
    const interview = await prisma.interview.findFirst({
      where: {
        id,
        application: {
          candidate: { userId },
          deletedAt: null,
          status: { not: "DELETED" }
        }
      },
      select: {
        id: true,
        organizationId: true,
        status: true,
        title: true,
        interviewerId: true,
        createdById: true,
        applicationId: true,
        panelists: { select: { userId: true } },
        application: { select: { status: true } }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    if (interview.status !== "SCHEDULED") {
      throw new ConflictError("Only scheduled interviews can be responded to");
    }
    if ((TERMINAL_APPLICATION_STATUSES as readonly string[]).includes(interview.application.status)) {
      throw new ConflictError(`Cannot respond for an application in ${interview.application.status} status`);
    }
    const updated = await prisma.interview.update({
      where: { id },
      data: {
        candidateResponse: input.response,
        candidateRespondedAt: new Date(),
        candidateResponseNote: input.note ?? null
      },
      select: candidateInterviewSelect
    });
    const orgUserIds = [
      ...new Set([
        interview.interviewerId,
        interview.createdById,
        ...interview.panelists.map((panelist) => panelist.userId)
      ])
    ].filter((orgUserId) => orgUserId !== userId);
    if (orgUserIds.length > 0) {
      const users = await prisma.user.findMany({
        where: { id: { in: orgUserIds } },
        select: { id: true, email: true }
      });
      for (const orgUser of users) {
        await notificationService.notify({
          organizationId: interview.organizationId,
          recipientUserId: orgUser.id,
          recipientEmail: orgUser.email,
          type: "INTERVIEW_RESPONDED",
          subject: `Interview ${input.response.toLowerCase()}: ${interview.title}`,
          body: `The candidate ${input.response === "CONFIRMED" ? "confirmed" : "declined"} the interview scheduled for ${interview.title}.${input.note ? ` Note: ${input.note}` : ""}`,
          metadata: {
            interviewId: interview.id,
            applicationId: interview.applicationId,
            response: input.response
          }
        });
      }
    }
    return updated;
  },

  async requestInterviewReschedule(
    userId: string,
    id: string,
    input: CreateRescheduleRequestInput
  ) {
    await claimCandidateProfiles(userId);
    return interviewService.createCandidateRescheduleRequest(userId, id, input);
  },

  async listOffers(userId: string, query: z.infer<typeof candidateOfferQuerySchema>) {
    return offerService.candidateList(userId, query);
  },

  async getOffer(userId: string, id: string) {
    return offerService.candidateGet(userId, id);
  },

  async acceptOffer(userId: string, id: string) {
    return offerService.candidateAccept(userId, id);
  },

  async declineOffer(userId: string, id: string, input: { reason?: string }) {
    return offerService.candidateDecline(userId, id, input);
  }
};
