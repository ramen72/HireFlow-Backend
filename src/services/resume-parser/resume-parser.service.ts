import { env } from "../../config/env.js";
import { createGeminiResumeParser } from "./ai.parser.js";
import { parseResumeDeterministically } from "./deterministic.parser.js";
import { defaultResumeTextExtractor } from "./text-extractor.js";
import type {
  AiResumeParser,
  ParsedResumeDraft,
  ResumeParseOutcome,
  ResumeParserKind,
  ResumeTextExtractor
} from "./types.js";

const NO_TEXT_MESSAGE =
  "We couldn't read text from this resume file. It may be scanned, image-based, or password protected. You can still attach the file and fill in your profile manually.";
const NO_DETAILS_MESSAGE =
  "We couldn't find profile details in this resume. You can still attach the file and fill in your profile manually.";

export function mergeParsedDrafts(
  deterministic: ParsedResumeDraft,
  ai: ParsedResumeDraft
): ParsedResumeDraft {
  const merged: ParsedResumeDraft = {};

  const fullName = ai.fullName ?? deterministic.fullName;
  if (fullName) merged.fullName = fullName;
  const location = ai.location ?? deterministic.location;
  if (location) merged.location = location;
  const headline = ai.headline ?? deterministic.headline;
  if (headline) merged.headline = headline;
  const summary = ai.summary ?? deterministic.summary;
  if (summary) merged.summary = summary;

  const phone = deterministic.phone ?? ai.phone;
  if (phone) merged.phone = phone;
  const linkedinUrl = deterministic.linkedinUrl ?? ai.linkedinUrl;
  if (linkedinUrl) merged.linkedinUrl = linkedinUrl;
  const portfolioUrl = deterministic.portfolioUrl ?? ai.portfolioUrl;
  if (portfolioUrl) merged.portfolioUrl = portfolioUrl;

  const seenSkills = new Set<string>();
  const skills: string[] = [];
  for (const skill of [...(deterministic.skills ?? []), ...(ai.skills ?? [])]) {
    const key = skill.toLowerCase();
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    skills.push(skill);
    if (skills.length >= 50) break;
  }
  if (skills.length > 0) merged.skills = skills;

  const experienceYears = deterministic.experienceYears ?? ai.experienceYears;
  if (experienceYears !== undefined) merged.experienceYears = experienceYears;

  const experiences = ai.experiences?.length ? ai.experiences : deterministic.experiences;
  if (experiences?.length) merged.experiences = experiences;
  const education = ai.education?.length ? ai.education : deterministic.education;
  if (education?.length) merged.education = education;

  return merged;
}

export function isMeaningfulDraft(draft: ParsedResumeDraft): boolean {
  return Boolean(
    draft.fullName ||
      draft.phone ||
      draft.location ||
      draft.headline ||
      draft.summary ||
      draft.linkedinUrl ||
      draft.portfolioUrl ||
      draft.experienceYears !== undefined ||
      (draft.skills && draft.skills.length > 0) ||
      (draft.experiences && draft.experiences.length > 0) ||
      (draft.education && draft.education.length > 0)
  );
}

export interface ResumeParserServiceOptions {
  extractor?: ResumeTextExtractor;
  aiParser?: AiResumeParser | null;
}

export class ResumeParserService {
  private readonly extractor: ResumeTextExtractor;
  private readonly aiParser: AiResumeParser | null;

  constructor(options: ResumeParserServiceOptions = {}) {
    this.extractor = options.extractor ?? defaultResumeTextExtractor;
    this.aiParser = options.aiParser ?? null;
  }

  async parse(buffer: Buffer, mimeType: string): Promise<ResumeParseOutcome> {
    let text: string;
    try {
      text = await this.extractor.extract(buffer, mimeType);
    } catch {
      return { draft: null, warnings: [], parser: "DETERMINISTIC", message: NO_TEXT_MESSAGE };
    }
    if (!text || text.trim().length < 20) {
      return { draft: null, warnings: [], parser: "DETERMINISTIC", message: NO_TEXT_MESSAGE };
    }

    const deterministic = parseResumeDeterministically(text);
    const warnings = [...deterministic.warnings];
    let draft = deterministic.draft;
    let parser: ResumeParserKind = deterministic.parser;

    if (this.aiParser) {
      const aiDraft = await this.aiParser.parse(text, deterministic.draft);
      if (aiDraft) {
        draft = mergeParsedDrafts(deterministic.draft, aiDraft);
        parser = "HYBRID";
      } else {
        warnings.push("AI refinement was unavailable; showing rule-based suggestions.");
      }
    }

    if (!isMeaningfulDraft(draft)) {
      return {
        draft: null,
        warnings: [...new Set(warnings)],
        parser,
        message: NO_DETAILS_MESSAGE
      };
    }

    return { draft, warnings: [...new Set(warnings)], parser, message: null };
  }
}

export const resumeParserService = new ResumeParserService({
  aiParser: createGeminiResumeParser({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    ...(env.GEMINI_BASE_URL ? { baseURL: env.GEMINI_BASE_URL } : {})
  })
});
