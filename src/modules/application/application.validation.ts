import { z } from "zod";

const uuid = z.string().uuid();

export const APPLICATION_PIPELINE_ORDER = [
  "APPLIED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW",
  "OFFER",
  "HIRED",
  "REJECTED",
  "WITHDRAWN"
] as const;

const stageStatus = z.enum(APPLICATION_PIPELINE_ORDER);
const optionalText = (max: number) => z.string().trim().max(max);

export const SCREENING_VERDICTS = ["ADVANCE", "HOLD", "REJECT"] as const;
export const REJECTION_REASONS = [
  "NOT_QUALIFIED",
  "SKILL_MISMATCH",
  "EXPERIENCE_MISMATCH",
  "SALARY_MISMATCH",
  "LOCATION_MISMATCH",
  "POSITION_FILLED",
  "OTHER"
] as const;
const screeningVerdict = z.enum(SCREENING_VERDICTS);
const rejectionReason = z.enum(REJECTION_REASONS);
const screeningTags = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .transform((tags) => {
    const seen = new Set<string>();
    const normalized: string[] = [];
    for (const tag of tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      normalized.push(tag);
    }
    return normalized;
  });

export const applicationParamsSchema = z.object({ id: uuid });

export const applicationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: stageStatus.optional(),
  jobId: uuid.optional(),
  candidateId: uuid.optional(),
  tag: z.string().trim().min(1).max(40).optional()
});

export const pipelineQuerySchema = z.object({ jobId: uuid });

export const createApplicationSchema = z.object({
  jobId: uuid,
  candidateId: uuid,
  resumeId: uuid.optional(),
  source: optionalText(100).optional(),
  coverLetter: optionalText(5000).optional()
});

export const updateApplicationSchema = z.object({
  source: optionalText(100).nullable().optional(),
  coverLetter: optionalText(5000).nullable().optional(),
  notes: optionalText(5000).nullable().optional()
}).strict();

export const changeStageSchema = z
  .object({
    status: stageStatus,
    note: optionalText(1000).optional(),
    rejectionReason: rejectionReason.optional(),
    rejectionNote: optionalText(1000).optional()
  })
  .refine((data) => data.status === "REJECTED" || (data.rejectionReason === undefined && data.rejectionNote === undefined), {
    message: "rejectionReason and rejectionNote are only allowed when moving to REJECTED",
    path: ["rejectionReason"]
  });

export const screeningReviewSchema = z.object({
  verdict: screeningVerdict,
  rating: z.number().int().min(1).max(5).optional(),
  notes: optionalText(2000).optional(),
  tags: screeningTags.optional()
}).strict();
