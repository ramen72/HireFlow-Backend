import { z } from "zod";

const uuid = z.string().uuid();
const skills = z.array(z.string().trim().min(1).max(50)).max(50);
const experienceYears = z.coerce.number().int().min(0).max(80);

export const candidateParamsSchema = z.object({ id: uuid });
export const resumeParamsSchema = z.object({ id: uuid, resumeId: uuid });

export const candidateQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  skill: z.string().trim().min(1).max(50).optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional()
});

export const createCandidateSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().max(30).optional(),
  location: z.string().trim().max(150).optional(),
  headline: z.string().trim().max(200).optional(),
  summary: z.string().trim().max(5000).optional(),
  skills: skills.optional(),
  experienceYears: experienceYears.optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  portfolioUrl: z.string().url().max(500).optional()
});

export const updateCandidateSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().toLowerCase().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  location: z.string().trim().max(150).nullable().optional(),
  headline: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(5000).nullable().optional(),
  skills: skills.nullable().optional(),
  experienceYears: experienceYears.nullable().optional(),
  linkedinUrl: z.string().url().max(500).nullable().optional(),
  portfolioUrl: z.string().url().max(500).nullable().optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional()
});
