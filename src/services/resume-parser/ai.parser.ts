import OpenAI from "openai";
import { normalizeMonthString } from "./deterministic.parser.js";
import {
  parsedResumeDraftSchema,
  type AiResumeParser,
  type ParsedResumeDraft
} from "./types.js";

const ALLOWED_TOP_LEVEL_KEYS = [
  "fullName",
  "phone",
  "location",
  "headline",
  "summary",
  "skills",
  "experienceYears",
  "linkedinUrl",
  "portfolioUrl",
  "experiences",
  "education"
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function cleanMultilineString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function cleanUrl(value: unknown): string | undefined {
  const raw = cleanString(value, 600);
  if (!raw) return undefined;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (!url.hostname.includes(".")) return undefined;
    return url.toString().replace(/\/$/, "").slice(0, 500);
  } catch {
    return undefined;
  }
}

function cleanSkills(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const item of value) {
    const skill = cleanString(item, 50);
    if (!skill) continue;
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    skills.push(skill);
    if (skills.length >= 50) break;
  }
  return skills.length > 0 ? skills : undefined;
}

function cleanExperienceYears(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 80) return undefined;
  return numeric;
}

function cleanExperiences(value: unknown): ParsedResumeDraft["experiences"] {
  if (!Array.isArray(value)) return undefined;
  const items: NonNullable<ParsedResumeDraft["experiences"]> = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const company = cleanString(raw.company, 200);
    const title = cleanString(raw.title, 200);
    if (!company || !title) continue;
    const location = cleanString(raw.location, 200);
    const startDate = normalizeMonthString(raw.startDate);
    const isCurrent = raw.isCurrent === true;
    const endDate = isCurrent ? null : normalizeMonthString(raw.endDate);
    const description = cleanMultilineString(raw.description, 5000);
    const normalizedStart = startDate;
    const normalizedEnd = endDate && normalizedStart && endDate < normalizedStart ? null : endDate;
    items.push({
      company,
      title,
      ...(location ? { location } : {}),
      startDate: normalizedStart,
      endDate: normalizedEnd,
      isCurrent,
      ...(description ? { description } : {})
    });
    if (items.length >= 30) break;
  }
  return items.length > 0 ? items : undefined;
}

function cleanEducation(value: unknown): ParsedResumeDraft["education"] {
  if (!Array.isArray(value)) return undefined;
  const items: NonNullable<ParsedResumeDraft["education"]> = [];
  for (const raw of value) {
    if (!isRecord(raw)) continue;
    const institution = cleanString(raw.institution, 200);
    if (!institution) continue;
    const degree = cleanString(raw.degree, 200);
    const fieldOfStudy = cleanString(raw.fieldOfStudy, 200);
    const startDate = normalizeMonthString(raw.startDate);
    const endDate = normalizeMonthString(raw.endDate);
    const description = cleanMultilineString(raw.description, 5000);
    const normalizedEnd = endDate && startDate && endDate < startDate ? null : endDate;
    items.push({
      institution,
      ...(degree ? { degree } : {}),
      ...(fieldOfStudy ? { fieldOfStudy } : {}),
      startDate,
      endDate: normalizedEnd,
      ...(description ? { description } : {})
    });
    if (items.length >= 30) break;
  }
  return items.length > 0 ? items : undefined;
}

/**
 * Converts untrusted AI JSON into the same validated draft shape as the
 * deterministic parser. Invalid fields/entries are dropped rather than failing
 * the whole resume parse.
 */
export function sanitizeAiDraft(raw: unknown): ParsedResumeDraft | null {
  if (!isRecord(raw)) return null;
  const candidate: Record<string, unknown> = {};
  for (const key of ALLOWED_TOP_LEVEL_KEYS) {
    if (key in raw) candidate[key] = raw[key];
  }

  const fullName = cleanString(candidate.fullName, 150);
  const phone = cleanString(candidate.phone, 30);
  const location = cleanString(candidate.location, 150);
  const headline = cleanString(candidate.headline, 200);
  const summary = cleanMultilineString(candidate.summary, 5000);
  const skills = cleanSkills(candidate.skills);
  const experienceYears = cleanExperienceYears(candidate.experienceYears);
  const linkedinUrl = cleanUrl(candidate.linkedinUrl);
  const portfolioUrl = cleanUrl(candidate.portfolioUrl);
  const experiences = cleanExperiences(candidate.experiences);
  const education = cleanEducation(candidate.education);

  const draft: ParsedResumeDraft = {};
  if (fullName) draft.fullName = fullName;
  if (phone) draft.phone = phone;
  if (location) draft.location = location;
  if (headline) draft.headline = headline;
  if (summary) draft.summary = summary;
  if (skills) draft.skills = skills;
  if (experienceYears !== undefined) draft.experienceYears = experienceYears;
  if (linkedinUrl) draft.linkedinUrl = linkedinUrl;
  if (portfolioUrl) draft.portfolioUrl = portfolioUrl;
  if (experiences) draft.experiences = experiences;
  if (education) draft.education = education;

  const parsed = parsedResumeDraftSchema.safeParse(draft);
  if (!parsed.success) return null;
  return parsed.data;
}

const SYSTEM_PROMPT = [
  "You extract candidate profile data from resume text.",
  "Use ONLY facts present in the resume. Never invent employers, dates, degrees, skills or contact details.",
  "Return a single JSON object with any of these keys:",
  "fullName, phone, location, headline, summary, skills (string[]), experienceYears (integer), linkedinUrl, portfolioUrl,",
  "experiences (array of {company, title, location?, startDate, endDate, isCurrent, description?}),",
  "education (array of {institution, degree?, fieldOfStudy?, startDate, endDate, description?}).",
  "Dates must be YYYY-MM strings (use YYYY-01 when only a year is known) or null when unknown.",
  "Set isCurrent=true and endDate=null for ongoing roles. Keep descriptions concise. Omit fields you cannot determine.",
  "A rule-based parser draft is provided for context; correct it and fill gaps using the resume text. Do not copy placeholders or guesses."
].join(" ");

export interface OpenAiResumeParserOptions {
  apiKey: string;
  model?: string;
  baseURL?: string;
}

export function createOpenAiResumeParser(options: OpenAiResumeParserOptions): AiResumeParser | null {
  const apiKey = options.apiKey.trim();
  if (!apiKey) return null;
  const model = options.model?.trim() || "gpt-4o-mini";
  const client = new OpenAI({
    apiKey,
    timeout: 20_000,
    maxRetries: 1,
    ...(options.baseURL?.trim() ? { baseURL: options.baseURL.trim() } : {})
  });

  return {
    async parse(text: string, deterministic: ParsedResumeDraft): Promise<ParsedResumeDraft | null> {
      try {
        const response = await client.chat.completions.create({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: JSON.stringify({
                ruleBasedDraft: deterministic,
                resumeText: text.slice(0, 20_000)
              })
            }
          ]
        });
        const content = response.choices[0]?.message?.content;
        if (!content) return null;
        return sanitizeAiDraft(JSON.parse(content) as unknown);
      } catch {
        return null;
      }
    }
  };
}
