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
export const portalResumeParamsSchema = z.object({ id: uuid, resumeId: uuid });
export const portalExperienceParamsSchema = z.object({ id: uuid, experienceId: uuid });
export const portalEducationParamsSchema = z.object({ id: uuid, educationId: uuid });
export const portalParseDraftParamsSchema = z.object({ id: uuid, draftId: uuid });
export const portalApplicationParamsSchema = z.object({ id: uuid });
export const portalInterviewParamsSchema = z.object({ id: uuid });
export const portalOfferParamsSchema = z.object({ id: uuid });

const monthString = z
  .string()
  .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, "Use YYYY-MM format");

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

export const createPortalExperienceSchema = z.object({
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  location: z.string().trim().max(200).nullable().optional(),
  startDate: monthString.nullable().optional(),
  endDate: monthString.nullable().optional(),
  isCurrent: z.boolean().optional(),
  description: z.string().trim().max(5000).nullable().optional()
}).strict();

export const updatePortalExperienceSchema = z.object({
  company: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().max(200).nullable().optional(),
  startDate: monthString.nullable().optional(),
  endDate: monthString.nullable().optional(),
  isCurrent: z.boolean().optional(),
  description: z.string().trim().max(5000).nullable().optional()
}).strict();

export const createPortalEducationSchema = z.object({
  institution: z.string().trim().min(1).max(200),
  degree: z.string().trim().max(200).nullable().optional(),
  fieldOfStudy: z.string().trim().max(200).nullable().optional(),
  startDate: monthString.nullable().optional(),
  endDate: monthString.nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional()
}).strict();

export const updatePortalEducationSchema = z.object({
  institution: z.string().trim().min(1).max(200).optional(),
  degree: z.string().trim().max(200).nullable().optional(),
  fieldOfStudy: z.string().trim().max(200).nullable().optional(),
  startDate: monthString.nullable().optional(),
  endDate: monthString.nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional()
}).strict();

export const PORTAL_PROFILE_FIELD_KEYS = [
  "fullName",
  "phone",
  "location",
  "headline",
  "summary",
  "skills",
  "experienceYears",
  "linkedinUrl",
  "portfolioUrl"
] as const;

export const applyPortalParseDraftSchema = z
  .object({
    profileFields: z.array(z.enum(PORTAL_PROFILE_FIELD_KEYS)).max(PORTAL_PROFILE_FIELD_KEYS.length).optional(),
    experienceIndices: z.array(z.number().int().min(0).max(100)).max(30).optional(),
    educationIndices: z.array(z.number().int().min(0).max(100)).max(30).optional()
  })
  .strict()
  .refine(
    (value) =>
      (value.profileFields?.length ?? 0) +
        (value.experienceIndices?.length ?? 0) +
        (value.educationIndices?.length ?? 0) >
      0,
    { message: "Select at least one suggestion to apply" }
  );

export const createPortalApplicationSchema = z.object({
  jobId: uuid,
  coverLetter: optionalText(5000).optional(),
  source: optionalText(100).optional(),
  resumeId: uuid.optional()
}).strict();

export const withdrawPortalApplicationSchema = z.object({
  note: optionalText(1000).optional()
}).strict();

export const respondPortalInterviewSchema = z.object({
  response: z.enum(["CONFIRMED", "DECLINED"]),
  note: optionalText(1000).optional()
}).strict();
