import { z } from "zod";

const uuid = z.string().uuid();
const title = z.string().trim().min(2).max(150);
const description = z.string().trim().min(10).max(10000);
const salary = z.coerce.number().int().min(0).max(1_000_000_000);
const vacancies = z.coerce.number().int().min(1).max(1000);
const currency = z.string().trim().length(3).transform((value) => value.toUpperCase());
const employmentType = z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "TEMPORARY"]);
const workMode = z.enum(["ONSITE", "REMOTE", "HYBRID"]);

export const jobParamsSchema = z.object({ id: uuid });

export const jobQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "CLOSED", "EXPIRED"]).optional(),
  departmentId: uuid.optional(),
  teamId: uuid.optional()
});

export const createJobSchema = z.object({
  title,
  description,
  departmentId: uuid.optional(),
  teamId: uuid.optional(),
  location: z.string().trim().max(255).optional(),
  employmentType: employmentType.optional(),
  workMode: workMode.optional(),
  salaryMin: salary.optional(),
  salaryMax: salary.optional(),
  currency: currency.optional(),
  vacancies: vacancies.default(1),
  expiresAt: z.coerce.date().optional()
});

export const updateJobSchema = z.object({
  title: title.optional(),
  description: description.optional(),
  departmentId: uuid.nullable().optional(),
  teamId: uuid.nullable().optional(),
  location: z.string().trim().max(255).nullable().optional(),
  employmentType: employmentType.nullable().optional(),
  workMode: workMode.nullable().optional(),
  salaryMin: salary.nullable().optional(),
  salaryMax: salary.nullable().optional(),
  currency: currency.nullable().optional(),
  vacancies: vacancies.optional(),
  expiresAt: z.coerce.date().nullable().optional()
});

export const publishJobSchema = z.object({
  expiresAt: z.coerce.date().optional()
});
