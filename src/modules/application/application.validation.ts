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

export const applicationParamsSchema = z.object({ id: uuid });

export const applicationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: stageStatus.optional(),
  jobId: uuid.optional(),
  candidateId: uuid.optional()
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

export const changeStageSchema = z.object({
  status: stageStatus,
  note: optionalText(1000).optional()
});
