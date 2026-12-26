import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { MAX_RESUME_SIZE_BYTES } from "../../constants/index.js";
import { detectResumeFileType } from "../../utils/file-signature.js";
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from "../../utils/errors.js";
import { storageProvider } from "../../services/storage/storage.service.js";
import { organizationVisibleResumesWhere } from "../../services/resume-access.service.js";
import { parseAndStoreResumeDraft } from "../../services/resume-parser/parse-draft.service.js";
import {
  serializeEducation,
  serializeExperience,
  sortEducationRecords,
  sortExperienceRecords
} from "../../utils/profile-sections.js";

interface CandidateInput {
  fullName?: string;
  email?: string;
  phone?: string | null;
  location?: string | null;
  headline?: string | null;
  summary?: string | null;
  skills?: string[] | null;
  experienceYears?: number | null;
  linkedinUrl?: string | null;
  portfolioUrl?: string | null;
  status?: "ACTIVE" | "ARCHIVED";
}

interface CreateCandidateInput extends CandidateInput {
  fullName: string;
  email: string;
}

const resumePublicSelect = {
  id: true,
  candidateId: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  checksumSha256: true,
  createdAt: true
} as const;

function sanitizeFileName(originalName: string, fallbackExtension: string): string {
  const base = path.basename(originalName.replace(/\\/g, "/"));
  const cleaned = base.replace(/["\r\n\t\0]/g, "_").trim().slice(0, 200);
  return cleaned || `resume.${fallbackExtension}`;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function recruiterCandidateView<
  T extends { status: "ACTIVE" | "ARCHIVED" | "DELETED" }
>(
  candidate: T,
  link: { organizationId: string; status: "ACTIVE" | "ARCHIVED" | "DELETED" }
) {
  return {
    ...candidate,
    organizationId: link.organizationId,
    status: link.status
  };
}

async function findLink(organizationId: string, candidateId: string) {
  const link = await prisma.organizationCandidate.findFirst({
    where: {
      organizationId,
      candidateId,
      status: { not: "DELETED" },
      deletedAt: null,
      candidate: { status: { not: "DELETED" }, deletedAt: null }
    },
    include: { candidate: true }
  });
  if (!link) throw new NotFoundError("Candidate not found");
  return link;
}

async function ensureUniqueEmail(email: string, excludeId?: string) {
  const existing = await prisma.candidateProfile.findFirst({
    where: {
      email: { equals: email, mode: "insensitive" },
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true }
  });
  if (existing) throw new ConflictError("Candidate with this email already exists");
}

function buildCandidateUpdate(input: CandidateInput): Prisma.CandidateProfileUncheckedUpdateInput {
  const data: Prisma.CandidateProfileUncheckedUpdateInput = {};
  if (input.fullName !== undefined) data.fullName = input.fullName;
  if (input.email !== undefined) data.email = input.email.toLowerCase();
  if (input.phone !== undefined) data.phone = input.phone;
  if (input.location !== undefined) data.location = input.location;
  if (input.headline !== undefined) data.headline = input.headline;
  if (input.summary !== undefined) data.summary = input.summary;
  if (input.skills !== undefined) data.skills = input.skills ?? [];
  if (input.experienceYears !== undefined) data.experienceYears = input.experienceYears;
  if (input.linkedinUrl !== undefined) data.linkedinUrl = input.linkedinUrl;
  if (input.portfolioUrl !== undefined) data.portfolioUrl = input.portfolioUrl;
  return data;
}

function buildCandidateCreate(
  input: CreateCandidateInput
): Prisma.CandidateProfileUncheckedCreateInput {
  const data: Prisma.CandidateProfileUncheckedCreateInput = {
    fullName: input.fullName,
    email: input.email.toLowerCase(),
    skills: input.skills ?? []
  };
  if (input.phone !== undefined && input.phone !== null) data.phone = input.phone;
  if (input.location !== undefined && input.location !== null) data.location = input.location;
  if (input.headline !== undefined && input.headline !== null) data.headline = input.headline;
  if (input.summary !== undefined && input.summary !== null) data.summary = input.summary;
  if (input.experienceYears !== undefined && input.experienceYears !== null) {
    data.experienceYears = input.experienceYears;
  }
  if (input.linkedinUrl !== undefined && input.linkedinUrl !== null) data.linkedinUrl = input.linkedinUrl;
  if (input.portfolioUrl !== undefined && input.portfolioUrl !== null) {
    data.portfolioUrl = input.portfolioUrl;
  }
  return data;
}

async function storeCandidateResume(
  candidateId: string,
  uploaderId: string,
  file: { buffer: Buffer; originalName: string }
) {
  if (file.buffer.length === 0) {
    throw new ValidationError([{ field: "resume", message: "Resume file is empty" }]);
  }
  if (file.buffer.length > MAX_RESUME_SIZE_BYTES) {
    throw new PayloadTooLargeError("File exceeds the 5MB limit");
  }

  const detected = detectResumeFileType(file.buffer);
  if (!detected) {
    throw new ValidationError([
      { field: "resume", message: "Unsupported resume file type; only PDF, DOC, and DOCX are allowed" }
    ]);
  }

  const storageKey = `candidates/${candidateId}/${randomUUID()}.${detected.extension}`;
  const stored = await storageProvider.put(storageKey, file.buffer, detected.mimeType);

  try {
    return await prisma.resume.create({
      data: {
        candidateId,
        uploadedById: uploaderId,
        storageKey: stored.key,
        originalName: sanitizeFileName(file.originalName, detected.extension),
        mimeType: stored.mimeType,
        sizeBytes: stored.size,
        checksumSha256: stored.checksumSha256
      },
      select: resumePublicSelect
    });
  } catch (error) {
    await storageProvider.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

async function streamStoredResume<T extends { storageKey: string }>(resume: T) {
  if (!(await storageProvider.exists(resume.storageKey))) {
    throw new NotFoundError("Resume file not found");
  }
  const stream = await storageProvider.getStream(resume.storageKey);
  return { resume, stream };
}

export const candidateService = {
  async create(organizationId: string, input: CreateCandidateInput, createdById?: string) {
    const email = input.email.toLowerCase();
    const existingProfile = await prisma.candidateProfile.findFirst({
      where: { email: { equals: email, mode: "insensitive" } }
    });

    if (existingProfile) {
      const existingLink = await prisma.organizationCandidate.findUnique({
        where: {
          organizationId_candidateId: { organizationId, candidateId: existingProfile.id }
        }
      });
      if (!existingLink) {
        throw new ConflictError("Candidate with this email already exists");
      }
      if (existingLink.status !== "DELETED") {
        throw new ConflictError("Candidate with this email already exists in the organization");
      }

      return prisma.$transaction(async (tx) => {
        const candidate = await tx.candidateProfile.update({
          where: { id: existingProfile.id },
          data: buildCandidateUpdate(input)
        });
        const link = await tx.organizationCandidate.update({
          where: { id: existingLink.id },
          data: {
            status: "ACTIVE",
            deletedAt: null,
            ...(createdById ? { createdById } : {})
          }
        });
        return recruiterCandidateView(candidate, link);
      });
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const candidate = await tx.candidateProfile.create({
          data: buildCandidateCreate(input)
        });
        const link = await tx.organizationCandidate.create({
          data: {
            organizationId,
            candidateId: candidate.id,
            status: "ACTIVE",
            ...(createdById ? { createdById } : {})
          }
        });
        return recruiterCandidateView(candidate, link);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError("Candidate with this email already exists");
      }
      throw error;
    }
  },

  async list(
    organizationId: string,
    query: { page: number; limit: number; search?: string; skill?: string; status?: "ACTIVE" | "ARCHIVED" }
  ) {
    const where: Prisma.OrganizationCandidateWhereInput = {
      organizationId,
      deletedAt: null,
      status: query.status ? query.status : { not: "DELETED" },
      candidate: {
        status: { not: "DELETED" },
        deletedAt: null,
        ...(query.search
          ? {
              OR: [
                { fullName: { contains: query.search, mode: "insensitive" } },
                { email: { contains: query.search, mode: "insensitive" } },
                { headline: { contains: query.search, mode: "insensitive" } }
              ]
            }
          : {}),
        ...(query.skill ? { skills: { has: query.skill } } : {})
      }
    };
    const [links, total] = await Promise.all([
      prisma.organizationCandidate.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: { candidate: true }
      }),
      prisma.organizationCandidate.count({ where })
    ]);
    return {
      items: links.map((link) => recruiterCandidateView(link.candidate, link)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async get(organizationId: string, id: string) {
    const link = await findLink(organizationId, id);
    const [resumes, experiences, education] = await Promise.all([
      prisma.resume.findMany({
        where: organizationVisibleResumesWhere(organizationId, id),
        select: resumePublicSelect,
        orderBy: { createdAt: "desc" }
      }),
      prisma.candidateExperience.findMany({
        where: { candidateId: id, deletedAt: null }
      }),
      prisma.candidateEducation.findMany({
        where: { candidateId: id, deletedAt: null }
      })
    ]);
    return recruiterCandidateView(
      {
        ...link.candidate,
        resumes,
        experiences: sortExperienceRecords(experiences).map(serializeExperience),
        education: sortEducationRecords(education).map(serializeEducation)
      },
      link
    );
  },

  async update(organizationId: string, id: string, input: CandidateInput) {
    const link = await findLink(organizationId, id);
    if (input.email !== undefined) {
      const nextEmail = input.email.toLowerCase();
      if (nextEmail !== link.candidate.email.toLowerCase()) {
        await ensureUniqueEmail(nextEmail, id);
      }
    }

    const data = buildCandidateUpdate(input);
    return prisma.$transaction(async (tx) => {
      const candidate = await tx.candidateProfile.update({ where: { id }, data });
      const updatedLink =
        input.status !== undefined
          ? await tx.organizationCandidate.update({
              where: { id: link.id },
              data: { status: input.status }
            })
          : link;
      return recruiterCandidateView(candidate, updatedLink);
    });
  },

  async remove(organizationId: string, id: string) {
    const link = await findLink(organizationId, id);
    const now = new Date();
    return prisma.organizationCandidate.update({
      where: { id: link.id },
      data: { status: "DELETED", deletedAt: now }
    });
  },

  async uploadCandidateResume(
    candidateId: string,
    uploaderId: string,
    file: { buffer: Buffer; originalName: string }
  ) {
    const resume = await storeCandidateResume(candidateId, uploaderId, file);
    const parse = await parseAndStoreResumeDraft(candidateId, resume, file.buffer);
    return { resume, ...parse };
  },

  async downloadCandidateResume(candidateId: string, resumeId: string) {
    const resume = await prisma.resume.findFirst({
      where: { id: resumeId, candidateId, deletedAt: null }
    });
    if (!resume) throw new NotFoundError("Resume not found");
    return streamStoredResume(resume);
  },

  async uploadResume(
    organizationId: string,
    candidateId: string,
    uploaderId: string,
    file: { buffer: Buffer; originalName: string }
  ) {
    await findLink(organizationId, candidateId);
    const resume = await storeCandidateResume(candidateId, uploaderId, file);
    const parse = await parseAndStoreResumeDraft(candidateId, resume, file.buffer);
    return { resume, ...parse };
  },

  async downloadResume(organizationId: string, candidateId: string, resumeId: string) {
    await findLink(organizationId, candidateId);
    const resume = await prisma.resume.findFirst({
      where: {
        id: resumeId,
        ...organizationVisibleResumesWhere(organizationId, candidateId)
      }
    });
    if (!resume) throw new NotFoundError("Resume not found");
    return streamStoredResume(resume);
  }
};
