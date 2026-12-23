import { z } from "zod";

const uuid = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max);
const skills = z.array(z.string().trim().min(1).max(50)).max(50);
const experienceYears = z.coerce.number().int().min(0).max(80);
const stageStatus = z.enum([
  "APPLIED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW",
  "OFFER",
  "HIRED",
  "REJECTED",
  "WITHDRAWN"
]);
const interviewStatus = z.enum(["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"]);

export const portalProfileParamsSchema = z.object({ id: uuid });
export const publicApplyBySlugParamsSchema = z.object({
  slug: z.string().trim().min(1).max(200)
});
export const portalResumeParamsSchema = z.object({ id: uuid, resumeId: uuid });
export const portalApplicationParamsSchema = z.object({ id: uuid });
export const portalInterviewParamsSchema = z.object({ id: uuid });
export const portalOfferParamsSchema = z.object({ id: uuid });

export const portalListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const portalApplicationQuerySchema = portalListQuerySchema.extend({
  status: stageStatus.optional()
});

export const portalInterviewQuerySchema = portalListQuerySchema.extend({
  status: interviewStatus.optional()
});

export const updatePortalProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  location: z.string().trim().max(150).nullable().optional(),
  headline: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(5000).nullable().optional(),
  skills: skills.nullable().optional(),
  experienceYears: experienceYears.nullable().optional(),
  linkedinUrl: z.string().url().max(500).nullable().optional(),
  portfolioUrl: z.string().url().max(500).nullable().optional()
}).strict();

export const createPortalApplicationSchema = z.object({
  jobId: uuid,
  coverLetter: optionalText(5000).optional(),
  source: optionalText(100).optional(),
  resumeId: uuid.optional()
}).strict();

export const publicApplyBySlugSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(254),
  phone: optionalText(30).optional(),
  location: optionalText(150).optional(),
  headline: optionalText(200).optional(),
  coverLetter: optionalText(5000).optional(),
  source: optionalText(100).optional()
}).strict();

export const withdrawPortalApplicationSchema = z.object({
  note: optionalText(1000).optional()
}).strict();

export const respondPortalInterviewSchema = z.object({
  response: z.enum(["CONFIRMED", "DECLINED"]),
  note: optionalText(1000).optional()
}).strict();
