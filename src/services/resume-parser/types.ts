import { z } from "zod";

export const monthStringSchema = z
  .string()
  .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, "Use YYYY-MM format");

const optionalText = (max: number) => z.string().trim().min(1).max(max);

export const parsedExperienceSchema = z.object({
  company: optionalText(200),
  title: optionalText(200),
  location: optionalText(200).optional(),
  startDate: monthStringSchema.nullable().optional(),
  endDate: monthStringSchema.nullable().optional(),
  isCurrent: z.boolean().optional(),
  description: optionalText(5000).optional()
});

export const parsedEducationSchema = z.object({
  institution: optionalText(200),
  degree: optionalText(200).optional(),
  fieldOfStudy: optionalText(200).optional(),
  startDate: monthStringSchema.nullable().optional(),
  endDate: monthStringSchema.nullable().optional(),
  description: optionalText(5000).optional()
});

export const parsedResumeDraftSchema = z.object({
  fullName: optionalText(150).optional(),
  phone: optionalText(30).optional(),
  location: optionalText(150).optional(),
  headline: optionalText(200).optional(),
  summary: z.string().trim().min(1).max(5000).optional(),
  skills: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  experienceYears: z.coerce.number().int().min(0).max(80).optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  portfolioUrl: z.string().url().max(500).optional(),
  experiences: z.array(parsedExperienceSchema).max(30).optional(),
  education: z.array(parsedEducationSchema).max(30).optional()
});

export type ParsedExperience = z.infer<typeof parsedExperienceSchema>;
export type ParsedEducation = z.infer<typeof parsedEducationSchema>;
export type ParsedResumeDraft = z.infer<typeof parsedResumeDraftSchema>;

export type ResumeParserKind = "DETERMINISTIC" | "AI" | "HYBRID";

export interface ParsedResumeDraftResult {
  draft: ParsedResumeDraft;
  warnings: string[];
  parser: ResumeParserKind;
}

export interface ResumeParseOutcome {
  draft: ParsedResumeDraft | null;
  warnings: string[];
  parser: ResumeParserKind;
  message: string | null;
}

export interface ResumeTextExtractor {
  extract(buffer: Buffer, mimeType: string): Promise<string>;
}

export interface AiResumeParser {
  parse(text: string, deterministic: ParsedResumeDraft): Promise<ParsedResumeDraft | null>;
}
