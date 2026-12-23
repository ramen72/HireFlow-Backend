import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { MAX_RESUME_SIZE_BYTES } from "../../constants/index.js";
import { detectResumeFileType } from "../../utils/file-signature.js";
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from "../../utils/errors.js";
import { storageProvider } from "../../services/storage/storage.service.js";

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

async function findCandidate(organizationId: string, id: string) {
  const candidate = await prisma.candidateProfile.findFirst({
    where: { id, organizationId, status: { not: "DELETED" } }
  });
  if (!candidate) throw new NotFoundError("Candidate not found");
  return candidate;
}

async function ensureUniqueEmail(organizationId: string, email: string, excludeId?: string) {
  const existing = await prisma.candidateProfile.findFirst({
    where: {
      organizationId,
      email,
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true }
  });
  if (existing) throw new ConflictError("Candidate with this email already exists in the organization");
}

export const candidateService = {
  async create(organizationId: string, input: CreateCandidateInput) {
    await ensureUniqueEmail(organizationId, input.email);
    const data: Prisma.CandidateProfileUncheckedCreateInput = {
      organizationId,
      fullName: input.fullName,
      email: input.email,
      skills: input.skills ?? []
    };
    if (input.phone !== undefined && input.phone !== null) data.phone = input.phone;
    if (input.location !== undefined && input.location !== null) data.location = input.location;
    if (input.headline !== undefined && input.headline !== null) data.headline = input.headline;
    if (input.summary !== undefined && input.summary !== null) data.summary = input.summary;
    if (input.experienceYears !== undefined && input.experienceYears !== null) data.experienceYears = input.experienceYears;
    if (input.linkedinUrl !== undefined && input.linkedinUrl !== null) data.linkedinUrl = input.linkedinUrl;
    if (input.portfolioUrl !== undefined && input.portfolioUrl !== null) data.portfolioUrl = input.portfolioUrl;
    return prisma.candidateProfile.create({ data });
  },

  async list(
    organizationId: string,
    query: { page: number; limit: number; search?: string; skill?: string; status?: "ACTIVE" | "ARCHIVED" }
  ) {
    const where: Prisma.CandidateProfileWhereInput = {
      organizationId,
      status: query.status ? query.status : { not: "DELETED" },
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
    };
    const [items, total] = await Promise.all([
      prisma.candidateProfile.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" }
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

  async get(organizationId: string, id: string) {
    const candidate = await prisma.candidateProfile.findFirst({
      where: { id, organizationId, status: { not: "DELETED" } },
      include: {
        resumes: {
          where: { deletedAt: null },
          select: resumePublicSelect,
          orderBy: { createdAt: "desc" }
        }
      }
    });
    if (!candidate) throw new NotFoundError("Candidate not found");
    return candidate;
  },

  async update(organizationId: string, id: string, input: CandidateInput) {
    const existing = await findCandidate(organizationId, id);
    if (input.email !== undefined && input.email !== existing.email) {
      await ensureUniqueEmail(organizationId, input.email, id);
    }

    const data: Prisma.CandidateProfileUncheckedUpdateInput = {};
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.email !== undefined) data.email = input.email;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.location !== undefined) data.location = input.location;
    if (input.headline !== undefined) data.headline = input.headline;
    if (input.summary !== undefined) data.summary = input.summary;
    if (input.skills !== undefined) data.skills = input.skills ?? [];
    if (input.experienceYears !== undefined) data.experienceYears = input.experienceYears;
    if (input.linkedinUrl !== undefined) data.linkedinUrl = input.linkedinUrl;
    if (input.portfolioUrl !== undefined) data.portfolioUrl = input.portfolioUrl;
    if (input.status !== undefined) data.status = input.status;

    return prisma.candidateProfile.update({ where: { id }, data });
  },

  async remove(organizationId: string, id: string) {
    await findCandidate(organizationId, id);
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      const candidate = await tx.candidateProfile.update({
        where: { id },
        data: { status: "DELETED", deletedAt: now }
      });
      await tx.resume.updateMany({
        where: { organizationId, candidateId: id, deletedAt: null },
        data: { deletedAt: now }
      });
      return candidate;
    });
  },

  async uploadResume(
    organizationId: string,
    candidateId: string,
    uploaderId: string,
    file: { buffer: Buffer; originalName: string }
  ) {
    const candidate = await findCandidate(organizationId, candidateId);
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

    const storageKey = `${organizationId}/${candidate.id}/${randomUUID()}.${detected.extension}`;
    const stored = await storageProvider.put(storageKey, file.buffer, detected.mimeType);

    try {
      return await prisma.resume.create({
        data: {
          organizationId,
          candidateId: candidate.id,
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
  },

  async downloadResume(organizationId: string, candidateId: string, resumeId: string) {
    await findCandidate(organizationId, candidateId);
    const resume = await prisma.resume.findFirst({
      where: { id: resumeId, candidateId, organizationId, deletedAt: null }
    });
    if (!resume) throw new NotFoundError("Resume not found");
    if (!(await storageProvider.exists(resume.storageKey))) {
      throw new NotFoundError("Resume file not found");
    }
    const stream = await storageProvider.getStream(resume.storageKey);
    return { resume, stream };
  }
};
