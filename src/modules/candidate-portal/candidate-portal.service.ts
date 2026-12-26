import type { Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError, ValidationError } from "../../utils/errors.js";
import { claimCandidateProfiles } from "../../services/candidate-identity.service.js";
import { parsedResumeDraftSchema } from "../../services/resume-parser/types.js";
import {
  dateToMonthString,
  monthStringToDate,
  serializeEducation,
  serializeExperience,
  serializeParseDraft,
  sortEducationRecords,
  sortExperienceRecords
} from "../../utils/profile-sections.js";
import { candidateService } from "../candidate/candidate.service.js";
import { jobService } from "../job/job.service.js";
import { offerService } from "../offer/offer.service.js";
import { interviewService } from "../interview/interview.service.js";
import { notificationService } from "../notification/notification.service.js";
import type { createRescheduleRequestSchema } from "../interview/interview.validation.js";
import type { candidateOfferQuerySchema } from "../offer/offer.validation.js";
import type {
  applyPortalParseDraftSchema,
  createPortalApplicationSchema,
  createPortalEducationSchema,
  createPortalExperienceSchema,
  portalApplicationQuerySchema,
  portalInterviewQuerySchema,
  respondPortalInterviewSchema,
  updatePortalEducationSchema,
  updatePortalExperienceSchema,
  updatePortalProfileSchema,
  withdrawPortalApplicationSchema
} from "./candidate-portal.validation.js";

type UpdatePortalProfileInput = z.infer<typeof updatePortalProfileSchema>;
type CreatePortalExperienceInput = z.infer<typeof createPortalExperienceSchema>;
type UpdatePortalExperienceInput = z.infer<typeof updatePortalExperienceSchema>;
type CreatePortalEducationInput = z.infer<typeof createPortalEducationSchema>;
type UpdatePortalEducationInput = z.infer<typeof updatePortalEducationSchema>;
type ApplyPortalParseDraftInput = z.infer<typeof applyPortalParseDraftSchema>;
type CreatePortalApplicationInput = z.infer<typeof createPortalApplicationSchema>;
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

const preParseDraftInclude = {
  resume: { select: { id: true, originalName: true } }
} satisfies Prisma.ResumeParseDraftInclude;

const profileInclude = {
  resumes: {
    where: { deletedAt: null },
    select: resumePublicSelect,
    orderBy: { createdAt: "desc" }
  },
  experiences: {
    where: { deletedAt: null }
  },
  education: {
    where: { deletedAt: null }
  },
  parseDrafts: {
    where: { status: "PENDING_REVIEW" },
    orderBy: { createdAt: "desc" },
    take: 1,
    include: preParseDraftInclude
  }
} satisfies Prisma.CandidateProfileInclude;

type OwnedProfile = Prisma.CandidateProfileGetPayload<{ include: typeof profileInclude }>;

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

function serializeProfile(profile: OwnedProfile) {
  const { parseDrafts, experiences, education, ...rest } = profile;
  return {
    ...rest,
    experiences: sortExperienceRecords(experiences).map(serializeExperience),
    education: sortEducationRecords(education).map(serializeEducation),
    parseDraft: parseDrafts[0] ? serializeParseDraft(parseDrafts[0]) : null
  };
}

function assertValidDateRange(startDate: Date | null, endDate: Date | null): void {
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw new ValidationError([
      { field: "endDate", message: "End date must be on or after start date" }
    ]);
  }
}

function experienceDedupeKey(input: {
  company: string;
  title: string;
  startDate: string | null;
  isCurrent: boolean;
}): string {
  return [
    input.company.trim().toLowerCase(),
    input.title.trim().toLowerCase(),
    input.startDate ?? "",
    input.isCurrent ? "1" : "0"
  ].join("|");
}

function educationDedupeKey(input: {
  institution: string;
  degree: string | null;
  startDate: string | null;
}): string {
  return [
    input.institution.trim().toLowerCase(),
    (input.degree ?? "").trim().toLowerCase(),
    input.startDate ?? ""
  ].join("|");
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
      items: items.map(serializeProfile),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async getProfile(userId: string, id: string) {
    return serializeProfile(await getOwnedProfile(userId, id));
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
    const updated = await prisma.candidateProfile.update({
      where: { id },
      data,
      include: profileInclude
    });
    return serializeProfile(updated);
  },

  async uploadResume(
    userId: string,
    profileId: string,
    file: { buffer: Buffer; originalName: string }
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    return candidateService.uploadCandidateResume(profile.id, userId, file);
  },

  async downloadResume(userId: string, profileId: string, resumeId: string) {
    const profile = await getOwnedProfile(userId, profileId);
    return candidateService.downloadCandidateResume(profile.id, resumeId);
  },

  async createExperience(
    userId: string,
    profileId: string,
    input: CreatePortalExperienceInput
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    const isCurrent = input.isCurrent ?? false;
    const startDate = monthStringToDate(input.startDate);
    const endDate = isCurrent ? null : monthStringToDate(input.endDate);
    assertValidDateRange(startDate, endDate);
    const created = await prisma.candidateExperience.create({
      data: {
        candidateId: profile.id,
        company: input.company,
        title: input.title,
        location: input.location ?? null,
        startDate,
        endDate,
        isCurrent,
        description: input.description ?? null
      }
    });
    return serializeExperience(created);
  },

  async updateExperience(
    userId: string,
    profileId: string,
    experienceId: string,
    input: UpdatePortalExperienceInput
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    const existing = await prisma.candidateExperience.findFirst({
      where: { id: experienceId, candidateId: profile.id, deletedAt: null }
    });
    if (!existing) throw new NotFoundError("Work experience not found");

    const nextIsCurrent = input.isCurrent ?? existing.isCurrent;
    const nextStartDate =
      input.startDate !== undefined ? monthStringToDate(input.startDate) : existing.startDate;
    const nextEndDate = nextIsCurrent
      ? null
      : input.endDate !== undefined
        ? monthStringToDate(input.endDate)
        : existing.endDate;
    assertValidDateRange(nextStartDate, nextEndDate);

    const data: Prisma.CandidateExperienceUncheckedUpdateInput = {
      isCurrent: nextIsCurrent,
      startDate: nextStartDate,
      endDate: nextEndDate
    };
    if (input.company !== undefined) data.company = input.company;
    if (input.title !== undefined) data.title = input.title;
    if (input.location !== undefined) data.location = input.location;
    if (input.description !== undefined) data.description = input.description;

    const updated = await prisma.candidateExperience.update({
      where: { id: existing.id },
      data
    });
    return serializeExperience(updated);
  },

  async deleteExperience(userId: string, profileId: string, experienceId: string) {
    const profile = await getOwnedProfile(userId, profileId);
    const deleted = await prisma.candidateExperience.updateMany({
      where: { id: experienceId, candidateId: profile.id, deletedAt: null },
      data: { deletedAt: new Date() }
    });
    if (deleted.count === 0) throw new NotFoundError("Work experience not found");
  },

  async createEducation(
    userId: string,
    profileId: string,
    input: CreatePortalEducationInput
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    const startDate = monthStringToDate(input.startDate);
    const endDate = monthStringToDate(input.endDate);
    assertValidDateRange(startDate, endDate);
    const created = await prisma.candidateEducation.create({
      data: {
        candidateId: profile.id,
        institution: input.institution,
        degree: input.degree ?? null,
        fieldOfStudy: input.fieldOfStudy ?? null,
        startDate,
        endDate,
        description: input.description ?? null
      }
    });
    return serializeEducation(created);
  },

  async updateEducation(
    userId: string,
    profileId: string,
    educationId: string,
    input: UpdatePortalEducationInput
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    const existing = await prisma.candidateEducation.findFirst({
      where: { id: educationId, candidateId: profile.id, deletedAt: null }
    });
    if (!existing) throw new NotFoundError("Education entry not found");

    const nextStartDate =
      input.startDate !== undefined ? monthStringToDate(input.startDate) : existing.startDate;
    const nextEndDate =
      input.endDate !== undefined ? monthStringToDate(input.endDate) : existing.endDate;
    assertValidDateRange(nextStartDate, nextEndDate);

    const data: Prisma.CandidateEducationUncheckedUpdateInput = {
      startDate: nextStartDate,
      endDate: nextEndDate
    };
    if (input.institution !== undefined) data.institution = input.institution;
    if (input.degree !== undefined) data.degree = input.degree;
    if (input.fieldOfStudy !== undefined) data.fieldOfStudy = input.fieldOfStudy;
    if (input.description !== undefined) data.description = input.description;

    const updated = await prisma.candidateEducation.update({
      where: { id: existing.id },
      data
    });
    return serializeEducation(updated);
  },

  async deleteEducation(userId: string, profileId: string, educationId: string) {
    const profile = await getOwnedProfile(userId, profileId);
    const deleted = await prisma.candidateEducation.updateMany({
      where: { id: educationId, candidateId: profile.id, deletedAt: null },
      data: { deletedAt: new Date() }
    });
    if (deleted.count === 0) throw new NotFoundError("Education entry not found");
  },

  async applyParseDraft(
    userId: string,
    profileId: string,
    draftId: string,
    input: ApplyPortalParseDraftInput
  ) {
    const profile = await getOwnedProfile(userId, profileId);
    const record = await prisma.resumeParseDraft.findFirst({
      where: { id: draftId, candidateId: profile.id },
      include: preParseDraftInclude
    });
    if (!record) throw new NotFoundError("Resume parse draft not found");
    if (record.status !== "PENDING_REVIEW") {
      throw new ConflictError("Resume parse draft has already been resolved");
    }

    const parsed = parsedResumeDraftSchema.safeParse(record.draft);
    if (!parsed.success) throw new ConflictError("Resume suggestions are no longer valid");
    const draftData = parsed.data;

    const profileFields = [...new Set(input.profileFields ?? [])];
    const experienceIndices = [...new Set(input.experienceIndices ?? [])];
    const educationIndices = [...new Set(input.educationIndices ?? [])];

    for (const field of profileFields) {
      if (draftData[field] === undefined) {
        throw new ValidationError([
          { field: "profileFields", message: `No ${field} suggestion is available in this draft` }
        ]);
      }
    }

    const draftExperiences = draftData.experiences ?? [];
    for (const index of experienceIndices) {
      if (index < 0 || index >= draftExperiences.length) {
        throw new ValidationError([
          { field: "experienceIndices", message: "Selected work experience is not in this draft" }
        ]);
      }
    }
    const draftEducation = draftData.education ?? [];
    for (const index of educationIndices) {
      if (index < 0 || index >= draftEducation.length) {
        throw new ValidationError([
          { field: "educationIndices", message: "Selected education entry is not in this draft" }
        ]);
      }
    }

    const profileData: Prisma.CandidateProfileUncheckedUpdateInput = {};
    for (const field of profileFields) {
      switch (field) {
        case "fullName":
          if (draftData.fullName !== undefined) profileData.fullName = draftData.fullName;
          break;
        case "phone":
          if (draftData.phone !== undefined) profileData.phone = draftData.phone;
          break;
        case "location":
          if (draftData.location !== undefined) profileData.location = draftData.location;
          break;
        case "headline":
          if (draftData.headline !== undefined) profileData.headline = draftData.headline;
          break;
        case "summary":
          if (draftData.summary !== undefined) profileData.summary = draftData.summary;
          break;
        case "skills":
          if (draftData.skills !== undefined) profileData.skills = draftData.skills;
          break;
        case "experienceYears":
          if (draftData.experienceYears !== undefined) {
            profileData.experienceYears = draftData.experienceYears;
          }
          break;
        case "linkedinUrl":
          if (draftData.linkedinUrl !== undefined) profileData.linkedinUrl = draftData.linkedinUrl;
          break;
        case "portfolioUrl":
          if (draftData.portfolioUrl !== undefined) profileData.portfolioUrl = draftData.portfolioUrl;
          break;
      }
    }

    const existingExperienceKeys = new Set(
      profile.experiences.map((item) =>
        experienceDedupeKey({
          company: item.company,
          title: item.title,
          startDate: dateToMonthString(item.startDate),
          isCurrent: item.isCurrent
        })
      )
    );
    const newExperiences: Prisma.CandidateExperienceCreateManyInput[] = [];
    let skippedExperiences = 0;
    for (const index of experienceIndices) {
      const item = draftExperiences[index];
      if (!item) continue;
      const isCurrent = item.isCurrent ?? false;
      const key = experienceDedupeKey({
        company: item.company,
        title: item.title,
        startDate: item.startDate ?? null,
        isCurrent
      });
      if (existingExperienceKeys.has(key)) {
        skippedExperiences += 1;
        continue;
      }
      existingExperienceKeys.add(key);
      newExperiences.push({
        candidateId: profile.id,
        company: item.company,
        title: item.title,
        location: item.location ?? null,
        startDate: monthStringToDate(item.startDate),
        endDate: isCurrent ? null : monthStringToDate(item.endDate),
        isCurrent,
        description: item.description ?? null
      });
    }

    const existingEducationKeys = new Set(
      profile.education.map((item) =>
        educationDedupeKey({
          institution: item.institution,
          degree: item.degree,
          startDate: dateToMonthString(item.startDate)
        })
      )
    );
    const newEducation: Prisma.CandidateEducationCreateManyInput[] = [];
    let skippedEducation = 0;
    for (const index of educationIndices) {
      const item = draftEducation[index];
      if (!item) continue;
      const key = educationDedupeKey({
        institution: item.institution,
        degree: item.degree ?? null,
        startDate: item.startDate ?? null
      });
      if (existingEducationKeys.has(key)) {
        skippedEducation += 1;
        continue;
      }
      existingEducationKeys.add(key);
      newEducation.push({
        candidateId: profile.id,
        institution: item.institution,
        degree: item.degree ?? null,
        fieldOfStudy: item.fieldOfStudy ?? null,
        startDate: monthStringToDate(item.startDate),
        endDate: monthStringToDate(item.endDate),
        description: item.description ?? null
      });
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const resolved = await tx.resumeParseDraft.updateMany({
        where: { id: record.id, candidateId: profile.id, status: "PENDING_REVIEW" },
        data: { status: "APPLIED", resolvedAt: now }
      });
      if (resolved.count === 0) {
        throw new ConflictError("Resume parse draft has already been resolved");
      }
      if (Object.keys(profileData).length > 0) {
        await tx.candidateProfile.update({ where: { id: profile.id }, data: profileData });
      }
      if (newExperiences.length > 0) {
        await tx.candidateExperience.createMany({ data: newExperiences });
      }
      if (newEducation.length > 0) {
        await tx.candidateEducation.createMany({ data: newEducation });
      }
    });

    const updated = await getOwnedProfile(userId, profileId);
    return {
      profile: serializeProfile(updated),
      applied: {
        profileFields,
        experiences: newExperiences.length,
        education: newEducation.length,
        skippedExperiences,
        skippedEducation
      }
    };
  },

  async dismissParseDraft(userId: string, profileId: string, draftId: string) {
    const profile = await getOwnedProfile(userId, profileId);
    const record = await prisma.resumeParseDraft.findFirst({
      where: { id: draftId, candidateId: profile.id },
      select: { id: true, status: true }
    });
    if (!record) throw new NotFoundError("Resume parse draft not found");
    if (record.status !== "PENDING_REVIEW") {
      throw new ConflictError("Resume parse draft has already been resolved");
    }
    const resolved = await prisma.resumeParseDraft.updateMany({
      where: { id: record.id, candidateId: profile.id, status: "PENDING_REVIEW" },
      data: { status: "DISMISSED", resolvedAt: new Date() }
    });
    if (resolved.count === 0) {
      throw new ConflictError("Resume parse draft has already been resolved");
    }
    return { profile: serializeProfile(await getOwnedProfile(userId, profileId)) };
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

    let profile = await prisma.candidateProfile.findUnique({
      where: { userId }
    });
    if (!profile) throw new ConflictError("Candidate profile not found");
    if (profile.status === "DELETED") {
      throw new ConflictError("Candidate profile is no longer active");
    }
    if (profile.status !== "ACTIVE") {
      profile = await prisma.candidateProfile.update({
        where: { id: profile.id },
        data: { status: "ACTIVE" }
      });
    }

    let resumeId: string | null = null;
    if (input.resumeId) {
      const resume = await prisma.resume.findFirst({
        where: {
          id: input.resumeId,
          candidateId: profile.id,
          deletedAt: null
        },
        select: { id: true }
      });
      if (!resume) throw new ConflictError("Resume must belong to this candidate");
      resumeId = resume.id;
    } else {
      const latestResume = await prisma.resume.findFirst({
        where: { candidateId: profile.id, deletedAt: null },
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
      await tx.organizationCandidate.upsert({
        where: {
          organizationId_candidateId: {
            organizationId: job.organizationId,
            candidateId: profile.id
          }
        },
        update: { status: "ACTIVE", deletedAt: null },
        create: {
          organizationId: job.organizationId,
          candidateId: profile.id,
          status: "ACTIVE",
          createdById: userId
        }
      });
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
