import { z } from "zod";

const uuid = z.string().uuid();
const nullableUuid = uuid.nullable();
const employmentType = z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERNSHIP", "TEMPORARY"]);
const workplaceType = z.enum(["ONSITE", "REMOTE", "HYBRID"]);
const experienceLevel = z.enum(["ENTRY", "JUNIOR", "MID", "SENIOR", "LEAD", "EXECUTIVE"]);

/**
 * Job skill list: at most 50 entries, each trimmed to 1-80 chars.
 * Duplicates are dropped case-insensitively, keeping the first spelling
 * (e.g. ["React", " react "] -> ["React"]).
 */
const skillList = z
  .array(z.string().trim().min(1).max(80))
  .max(50)
  .transform((skills) => {
    const seen = new Set<string>();
    return skills.filter((skill) => {
      const key = skill.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

// NOTE: organizationId is deliberately NOT part of the create/update body
// schemas. The tenant comes only from the resolved organization context
// (x-organization-id header, with the pre-validation body fallback in
// resolveOrganizationContext). Zod strips unknown keys, so a body
// organizationId can never override the context organization in the service.
export const createJobSchema = z.object({
  departmentId: uuid.optional(),
  hiringManagerId: uuid.optional(),
  title: z.string().trim().min(3).max(180),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  jobCode: z.string().trim().min(2).max(50).optional(),
  description: z.string().trim().max(10000).optional(),
  responsibilities: z.string().trim().max(10000).optional(),
  requirements: z.string().trim().max(10000).optional(),
  qualifications: z.string().trim().max(10000).optional(),
  requiredSkills: skillList.default([]),
  preferredSkills: skillList.default([]),
  employmentType,
  workplaceType,
  experienceLevel,
  experienceMin: z.coerce.number().int().min(0).max(100).default(0),
  experienceMax: z.coerce.number().int().min(0).max(100).optional(),
  educationLevel: z.string().trim().max(150).optional(),
  vacancies: z.coerce.number().int().positive().max(10000).default(1),
  country: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  address: z.string().trim().max(255).optional(),
  salaryMin: z.coerce.number().positive().optional(),
  salaryMax: z.coerce.number().positive().optional(),
  salaryCurrency: z.string().trim().length(3).toUpperCase().default("USD"),
  salaryPeriod: z.string().trim().min(2).max(20).default("YEAR"),
  isSalaryDisclosed: z.boolean().default(false),
  applicationDeadline: z.coerce.date().optional(),
  expiresAt: z.coerce.date().optional()
}).refine((value) => value.salaryMin === undefined || value.salaryMax === undefined || value.salaryMin <= value.salaryMax, {
  message: "salaryMin cannot exceed salaryMax",
  path: ["salaryMax"]
}).refine((value) => value.experienceMax === undefined || value.experienceMin <= value.experienceMax, {
  message: "experienceMin cannot exceed experienceMax",
  path: ["experienceMax"]
});

export const updateJobSchema = z.object({
  departmentId: nullableUuid.optional(),
  hiringManagerId: nullableUuid.optional(),
  title: z.string().trim().min(3).max(180).optional(),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  description: z.string().trim().max(10000).optional(),
  responsibilities: z.string().trim().max(10000).optional(),
  requirements: z.string().trim().max(10000).optional(),
  qualifications: z.string().trim().max(10000).optional(),
  // Optional on update: omitted = unchanged, [] = clear the list.
  requiredSkills: skillList.optional(),
  preferredSkills: skillList.optional(),
  employmentType: employmentType.optional(),
  workplaceType: workplaceType.optional(),
  experienceLevel: experienceLevel.optional(),
  experienceMin: z.coerce.number().int().min(0).max(100).optional(),
  experienceMax: z.coerce.number().int().min(0).max(100).nullable().optional(),
  educationLevel: z.string().trim().max(150).nullable().optional(),
  vacancies: z.coerce.number().int().positive().max(10000).optional(),
  country: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  salaryMin: z.coerce.number().positive().nullable().optional(),
  salaryMax: z.coerce.number().positive().nullable().optional(),
  salaryCurrency: z.string().trim().length(3).toUpperCase().optional(),
  salaryPeriod: z.string().trim().min(2).max(20).optional(),
  isSalaryDisclosed: z.boolean().optional(),
  applicationDeadline: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional()
}).refine((value) => value.salaryMin == null || value.salaryMax == null || value.salaryMin <= value.salaryMax, {
  message: "salaryMin cannot exceed salaryMax",
  path: ["salaryMax"]
}).refine((value) => value.experienceMin == null || value.experienceMax == null || value.experienceMin <= value.experienceMax, {
  message: "experienceMin cannot exceed experienceMax",
  path: ["experienceMax"]
});

export const jobStatusActionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  expiresAt: z.coerce.date().optional()
}).partial();

export const jobParamsSchema = z.object({ id: uuid });
export const publicJobSlugSchema = z.object({ slug: z.string().trim().min(1).max(200) });
export const jobHistoryParamsSchema = z.object({ id: uuid });

export const jobQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  departmentId: uuid.optional(),
  employmentType: employmentType.optional(),
  workplaceType: workplaceType.optional(),
  experienceLevel: experienceLevel.optional(),
  country: z.string().trim().optional(),
  city: z.string().trim().optional(),
  salaryMin: z.coerce.number().optional(),
  salaryMax: z.coerce.number().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "PAUSED", "EXPIRED", "CLOSED", "ARCHIVED"]).optional(),
  publishedFrom: z.coerce.date().optional(),
  publishedTo: z.coerce.date().optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "publishedAt", "title", "salaryMax"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc")
});

export const publicJobQuerySchema = jobQuerySchema.omit({ status: true }).extend({
  search: z.string().trim().optional()
});

/** Parsed (post-validation) job create body; requiredSkills/preferredSkills always present. */
export type CreateJobInput = z.infer<typeof createJobSchema>;
/** Parsed (post-validation) job update body; omitted fields stay unchanged. */
export type UpdateJobInput = z.infer<typeof updateJobSchema>;
