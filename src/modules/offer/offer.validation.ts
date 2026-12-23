import { z } from "zod";

const uuid = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max);
const offerStatus = z.enum(["DRAFT", "SENT", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"]);

const futureDate = z.coerce.date().refine((value) => value.getTime() > Date.now(), {
  message: "expiresAt must be in the future"
});

export const OFFER_STATUSES = ["DRAFT", "SENT", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"] as const;

export const offerParamsSchema = z.object({ id: uuid });

export const offerQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: offerStatus.optional(),
  applicationId: uuid.optional(),
  jobId: uuid.optional(),
  candidateId: uuid.optional()
});

export const createOfferSchema = z.object({
  applicationId: uuid,
  title: z.string().trim().min(2).max(160).optional(),
  salary: z.coerce.number().positive().max(9999999999.99),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  salaryPeriod: z.string().trim().min(2).max(20).optional(),
  startDate: z.coerce.date(),
  expiresAt: futureDate.optional(),
  benefits: optionalText(5000).optional(),
  terms: optionalText(10000).optional()
}).strict();

export const updateOfferSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  salary: z.coerce.number().positive().max(9999999999.99).optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  salaryPeriod: z.string().trim().min(2).max(20).optional(),
  startDate: z.coerce.date().optional(),
  expiresAt: futureDate.optional(),
  benefits: optionalText(5000).nullable().optional(),
  terms: optionalText(10000).nullable().optional()
}).strict();

export const declineOfferSchema = z.object({
  reason: optionalText(1000).optional()
}).strict();

export const candidateOfferQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["SENT", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED"]).optional()
});
