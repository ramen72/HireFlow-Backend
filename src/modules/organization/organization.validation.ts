import { z } from "zod";

const uuid = z.string().uuid("Must be a valid UUID");

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(150),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must contain lowercase letters, numbers, and hyphens").optional(),
  logo: z.string().url().optional(),
  website: z.string().url().optional(),
  industry: z.string().trim().max(100).optional(),
  companySize: z.string().trim().max(50).optional(),
  description: z.string().trim().max(2000).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().email().optional(),
  address: z.string().trim().max(255).optional(),
  city: z.string().trim().max(100).optional(),
  country: z.string().trim().max(100).optional()
});

export const updateOrganizationSchema = createOrganizationSchema.partial();
export const updateOrganizationStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"])
}).strict();
export const organizationParamsSchema = z.object({ id: uuid });
export const memberParamsSchema = z.object({ id: uuid, memberId: uuid });
export const organizationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "DELETED"]).optional()
});
export const updateMemberSchema = z.object({
  role: z.enum(["ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"])
});
