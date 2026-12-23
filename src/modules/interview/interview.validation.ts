import { z } from "zod";

const uuid = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max);

export const INTERVIEW_MODES = ["ONSITE", "VIDEO", "PHONE"] as const;
export const INTERVIEW_STATUSES = ["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;

const interviewMode = z.enum(INTERVIEW_MODES);
const interviewStatus = z.enum(INTERVIEW_STATUSES);
const futureDate = z.coerce.date().refine((value) => value.getTime() > Date.now(), {
  message: "scheduledAt must be in the future"
});

export const interviewParamsSchema = z.object({ id: uuid });
export const rescheduleRequestParamsSchema = z.object({ id: uuid, requestId: uuid });

export const createInterviewSchema = z.object({
  applicationId: uuid,
  interviewerId: uuid,
  panelistIds: z.array(uuid).min(1).max(20).optional(),
  title: z.string().trim().min(2).max(160),
  mode: interviewMode.default("VIDEO"),
  scheduledAt: futureDate,
  durationMinutes: z.number().int().min(15).max(480).default(60),
  timezone: z.string().trim().min(1).max(64).default("UTC"),
  location: optionalText(500).optional(),
  notes: optionalText(2000).optional()
}).strict();

export const updateInterviewSchema = z.object({
  interviewerId: uuid.optional(),
  panelistIds: z.array(uuid).min(1).max(20).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  mode: interviewMode.optional(),
  scheduledAt: futureDate.optional(),
  durationMinutes: z.number().int().min(15).max(480).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  location: optionalText(500).nullable().optional(),
  notes: optionalText(2000).nullable().optional()
}).strict();

export const createRescheduleRequestSchema = z.object({
  proposedAt: futureDate,
  durationMinutes: z.number().int().min(15).max(480).optional(),
  reason: optionalText(1000).optional()
}).strict();

export const respondRescheduleRequestSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  responseNote: optionalText(1000).optional()
}).strict();

export const changeInterviewStatusSchema = z.object({
  status: z.enum(["COMPLETED", "CANCELLED", "NO_SHOW"]),
  note: optionalText(1000).optional()
}).strict();

export const interviewQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  applicationId: uuid.optional(),
  interviewerId: uuid.optional(),
  status: interviewStatus.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional()
}).refine((data) => !data.from || !data.to || data.from.getTime() <= data.to.getTime(), {
  message: "from must be before or equal to to",
  path: ["from"]
});
