/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — deterministic scoring core (samiulScoreBlend)
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Ported from Samiul's original aiShortlist module, where
 * `samiulScoreBlend(ruleScore, aiScore)` blended a rule-based score with an
 * AI score (40% rule + 60% AI) and required-skill matching was plain
 * lowercase string equality. This core keeps the blend concept and the
 * explainable matched/missing reporting, and makes the rule side strong
 * enough to stand on its own:
 *
 *   required skills .................... 70 points
 *   preferred (nice-to-have) skills .... 20 points
 *   experience / profile completeness .. 10 points
 *
 * Pure and deterministic: no I/O, no AI call, no randomness, no clock.
 * Skills are compared after alias normalization and composite expansion
 * (see skill-alias.ts), so "React.js" matches "React", "Node" matches
 * "Node.js", and "MERN" matches its four component skills.
 *
 * Honesty rules (no fake scores):
 * - If the job lists no required AND no preferred skills, or the candidate
 *   lists no skills, there is nothing real to score: the result is
 *   `status: "insufficient_data"` with `score: null`. Callers must surface
 *   that state instead of showing a made-up number.
 * - A component with no data behind it (e.g. no preferred skills on the
 *   job, or no experience requirement and no profile data) earns nothing
 *   and is not silently awarded full points. Its weight is redistributed
 *   proportionally over the components that do have data, so scores stay
 *   comparable on a 0-100 scale; the breakdown reports the effective
 *   `maxPoints` actually used for each component.
 */

import { expandSkills } from "./skill-alias.js";

export { expandSkills, normalizeSkill } from "./skill-alias.js";

/** Nominal component weights, out of 100, before redistribution. */
export const SCORE_WEIGHTS = {
  required: 70,
  preferred: 20,
  experienceProfile: 10,
} as const;

/** Original blend weights, kept for callers that still blend an AI score. */
export const RULE_WEIGHT = 0.4;
export const AI_WEIGHT = 0.6;

/** Candidate profile fields counted towards profile completeness. */
export interface ScoreProfileInput {
  headline?: string | null | undefined;
  summary?: string | null | undefined;
  location?: string | null | undefined;
  linkedinUrl?: string | null | undefined;
  portfolioUrl?: string | null | undefined;
  hasResume?: boolean | null | undefined;
}

export interface ScoreInput {
  /** Job's required skills (free text; aliases/composites are normalized). */
  requiredSkills?: readonly string[] | null | undefined;
  /** Job's preferred / nice-to-have skills. */
  preferredSkills?: readonly string[] | null | undefined;
  /** Alias for `preferredSkills`. */
  niceToHaveSkills?: readonly string[] | null | undefined;
  /** Candidate's skills (free text; aliases/composites are normalized). */
  candidateSkills?: readonly string[] | null | undefined;
  /** Job's minimum experience in years. Only scored when > 0. */
  minExperienceYears?: number | null | undefined;
  /** Candidate's experience in years. Missing counts as 0 against a minimum. */
  experienceYears?: number | null | undefined;
  /**
   * Explicit profile completeness: 0-1, or 0-100 if greater than 1.
   * Takes precedence over `profile` when both are given.
   */
  profileCompleteness?: number | null | undefined;
  /** Profile fields to derive completeness from (present fields / 6). */
  profile?: ScoreProfileInput | null | undefined;
  /** Nested alternative to the flat job fields; flat fields win. */
  job?:
    | {
        requiredSkills?: readonly string[] | null | undefined;
        preferredSkills?: readonly string[] | null | undefined;
        niceToHaveSkills?: readonly string[] | null | undefined;
        minExperienceYears?: number | null | undefined;
      }
    | null
    | undefined;
  /** Nested alternative to the flat candidate fields; flat fields win. */
  candidate?:
    | {
        skills?: readonly string[] | null | undefined;
        experienceYears?: number | null | undefined;
        profileCompleteness?: number | null | undefined;
        profile?: ScoreProfileInput | null | undefined;
      }
    | null
    | undefined;
}

export interface SkillComponentBreakdown {
  /** Points earned, rounded to 2 decimals. */
  points: number;
  /** Effective maximum after weight redistribution (0 when not scored). */
  maxPoints: number;
  /** Nominal weight before redistribution (70 or 20). */
  weight: number;
  /** matched / total, or null when the component has no skills to judge. */
  ratio: number | null;
  matched: string[];
  missing: string[];
  total: number;
}

export interface ExperienceProfileBreakdown {
  points: number;
  maxPoints: number;
  weight: number;
  /** Combined ratio, or null when neither experience nor profile data exists. */
  ratio: number | null;
  /** Experience sub-result, null when the job sets no minimum. */
  experience: {
    ratio: number;
    experienceYears: number | null;
    minExperienceYears: number;
  } | null;
  /** Profile sub-result, null when no profile data was supplied. */
  profile: {
    ratio: number;
    /** Field names counted as present; empty when an explicit value was used. */
    presentFields: string[];
  } | null;
}

export interface ScoreBreakdown {
  required: SkillComponentBreakdown;
  preferred: SkillComponentBreakdown;
  experienceProfile: ExperienceProfileBreakdown;
}

export type ScoreStatus = "scored" | "insufficient_data";

export interface ScoreResult {
  status: ScoreStatus;
  /** 0-100 integer, or null when `status` is "insufficient_data". */
  score: number | null;
  /** Why no score could be produced; null when scored. */
  reason: string | null;
  matchedRequiredSkills: string[];
  missingRequiredSkills: string[];
  matchedPreferredSkills: string[];
  missingPreferredSkills: string[];
  /** Required + preferred matches, canonical names, job order. */
  matchedSkills: string[];
  /** Required + preferred gaps, canonical names, job order. */
  missingSkills: string[];
  /** Candidate skills after alias normalization and composite expansion. */
  normalizedCandidateSkills: string[];
  breakdown: ScoreBreakdown;
  /** Deterministic human-readable lines explaining the score. */
  explanation: string[];
}

const clamp01 = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const round2 = (value: number): number => Math.round(value * 100) / 100;

const PROFILE_FIELDS = [
  "headline",
  "summary",
  "location",
  "linkedinUrl",
  "portfolioUrl",
  "hasResume",
] as const;

function profileRatio(
  input: ScoreInput,
): ExperienceProfileBreakdown["profile"] {
  const explicit =
    input.profileCompleteness ?? input.candidate?.profileCompleteness;
  if (explicit !== null && explicit !== undefined) {
    // Accept both 0-1 and 0-100 forms; anything above 1 is read as percent.
    const ratio = clamp01(explicit > 1 ? explicit / 100 : explicit);
    return { ratio, presentFields: [] };
  }
  const profile = input.profile ?? input.candidate?.profile;
  if (!profile) return null;
  const presentFields = PROFILE_FIELDS.filter((field) => {
    const value = profile[field];
    return typeof value === "string" ? value.trim() !== "" : value === true;
  });
  return {
    ratio: presentFields.length / PROFILE_FIELDS.length,
    presentFields: [...presentFields],
  };
}

function experienceRatio(
  input: ScoreInput,
): ExperienceProfileBreakdown["experience"] {
  const min = input.minExperienceYears ?? input.job?.minExperienceYears;
  if (min === null || min === undefined || !(min > 0)) return null;
  const years = input.experienceYears ?? input.candidate?.experienceYears;
  const knownYears =
    years !== null && years !== undefined && Number.isFinite(years)
      ? Math.max(0, years)
      : null;
  return {
    ratio: clamp01((knownYears ?? 0) / min),
    experienceYears: knownYears,
    minExperienceYears: min,
  };
}

function skillComponent(
  weight: number,
  jobSkills: string[],
  candidateSkillSet: ReadonlySet<string>,
  maxPoints: number,
): SkillComponentBreakdown {
  const matched = jobSkills.filter((skill) => candidateSkillSet.has(skill));
  const missing = jobSkills.filter((skill) => !candidateSkillSet.has(skill));
  const ratio = jobSkills.length === 0 ? null : matched.length / jobSkills.length;
  return {
    points: ratio === null ? 0 : round2(ratio * maxPoints),
    maxPoints: round2(maxPoints),
    weight,
    ratio: ratio === null ? null : round2(ratio),
    matched,
    missing,
    total: jobSkills.length,
  };
}

function scoreFromInput(input: ScoreInput): ScoreResult {
  const required = expandSkills(
    input.requiredSkills ?? input.job?.requiredSkills,
  );
  const preferredAll = expandSkills(
    input.preferredSkills ??
      input.niceToHaveSkills ??
      input.job?.preferredSkills ??
      input.job?.niceToHaveSkills,
  );
  // A skill listed as both required and preferred is scored once, as required.
  const requiredSet = new Set(required);
  const preferred = preferredAll.filter((skill) => !requiredSet.has(skill));

  const normalizedCandidateSkills = expandSkills(
    input.candidateSkills ?? input.candidate?.skills,
  );
  const candidateSkillSet = new Set(normalizedCandidateSkills);

  const experience = experienceRatio(input);
  const profile = profileRatio(input);
  const experienceProfileRatio =
    experience === null && profile === null
      ? null
      : experience !== null && profile !== null
        ? (experience.ratio + profile.ratio) / 2
        : (experience ?? profile)?.ratio ?? null;

  const hasJobSkills = required.length + preferred.length > 0;
  const hasCandidateSkills = normalizedCandidateSkills.length > 0;

  if (!hasJobSkills || !hasCandidateSkills) {
    const reason = !hasJobSkills
      ? "Job lists no required or preferred skills to score against."
      : "Candidate lists no skills to score.";
    const empty = (
      weight: number,
      jobSkills: string[],
    ): SkillComponentBreakdown => ({
      points: 0,
      maxPoints: 0,
      weight,
      ratio: null,
      matched: [],
      missing: [...jobSkills],
      total: jobSkills.length,
    });
    return {
      status: "insufficient_data",
      score: null,
      reason,
      matchedRequiredSkills: [],
      missingRequiredSkills: [...required],
      matchedPreferredSkills: [],
      missingPreferredSkills: [...preferred],
      matchedSkills: [],
      missingSkills: [...required, ...preferred],
      normalizedCandidateSkills,
      breakdown: {
        required: empty(SCORE_WEIGHTS.required, required),
        preferred: empty(SCORE_WEIGHTS.preferred, preferred),
        experienceProfile: {
          points: 0,
          maxPoints: 0,
          weight: SCORE_WEIGHTS.experienceProfile,
          ratio: null,
          experience,
          profile,
        },
      },
      explanation: [`Not scored: ${reason}`],
    };
  }

  // Redistribute the weight of components with no data proportionally over
  // the components that have data, instead of awarding them full points.
  const presentWeight =
    (required.length > 0 ? SCORE_WEIGHTS.required : 0) +
    (preferred.length > 0 ? SCORE_WEIGHTS.preferred : 0) +
    (experienceProfileRatio !== null ? SCORE_WEIGHTS.experienceProfile : 0);
  const scale = 100 / presentWeight;
  const maxFor = (weight: number, present: boolean): number =>
    present ? weight * scale : 0;

  const requiredBreakdown = skillComponent(
    SCORE_WEIGHTS.required,
    required,
    candidateSkillSet,
    maxFor(SCORE_WEIGHTS.required, required.length > 0),
  );
  const preferredBreakdown = skillComponent(
    SCORE_WEIGHTS.preferred,
    preferred,
    candidateSkillSet,
    maxFor(SCORE_WEIGHTS.preferred, preferred.length > 0),
  );
  const experienceProfileMax = maxFor(
    SCORE_WEIGHTS.experienceProfile,
    experienceProfileRatio !== null,
  );
  const experienceProfileBreakdown: ExperienceProfileBreakdown = {
    points:
      experienceProfileRatio === null
        ? 0
        : round2(experienceProfileRatio * experienceProfileMax),
    maxPoints: round2(experienceProfileMax),
    weight: SCORE_WEIGHTS.experienceProfile,
    ratio:
      experienceProfileRatio === null ? null : round2(experienceProfileRatio),
    experience,
    profile,
  };

  const score = Math.round(
    requiredBreakdown.points +
      preferredBreakdown.points +
      experienceProfileBreakdown.points,
  );

  const explanation: string[] = [];
  if (required.length > 0) {
    explanation.push(
      `Required skills: matched ${requiredBreakdown.matched.length} of ${required.length}` +
        (requiredBreakdown.missing.length > 0
          ? ` (missing: ${requiredBreakdown.missing.join(", ")})`
          : "") +
        ` — ${requiredBreakdown.points}/${requiredBreakdown.maxPoints} points.`,
    );
  }
  if (preferred.length > 0) {
    explanation.push(
      `Preferred skills: matched ${preferredBreakdown.matched.length} of ${preferred.length}` +
        (preferredBreakdown.missing.length > 0
          ? ` (missing: ${preferredBreakdown.missing.join(", ")})`
          : "") +
        ` — ${preferredBreakdown.points}/${preferredBreakdown.maxPoints} points.`,
    );
  }
  if (experienceProfileRatio !== null) {
    const parts: string[] = [];
    if (experience !== null) {
      parts.push(
        experience.experienceYears === null
          ? `experience not stated against a ${experience.minExperienceYears}-year minimum`
          : `${experience.experienceYears} of ${experience.minExperienceYears} required years of experience`,
      );
    }
    if (profile !== null) {
      parts.push(
        profile.presentFields.length > 0
          ? `profile fields present: ${profile.presentFields.join(", ")}`
          : `profile completeness ${Math.round(profile.ratio * 100)}%`,
      );
    }
    explanation.push(
      `Experience/profile: ${parts.join("; ")} — ${experienceProfileBreakdown.points}/${experienceProfileBreakdown.maxPoints} points.`,
    );
  }

  return {
    status: "scored",
    score: Math.min(100, Math.max(0, score)),
    reason: null,
    matchedRequiredSkills: requiredBreakdown.matched,
    missingRequiredSkills: requiredBreakdown.missing,
    matchedPreferredSkills: preferredBreakdown.matched,
    missingPreferredSkills: preferredBreakdown.missing,
    matchedSkills: [...requiredBreakdown.matched, ...preferredBreakdown.matched],
    missingSkills: [...requiredBreakdown.missing, ...preferredBreakdown.missing],
    normalizedCandidateSkills,
    breakdown: {
      required: requiredBreakdown,
      preferred: preferredBreakdown,
      experienceProfile: experienceProfileBreakdown,
    },
    explanation,
  };
}

/**
 * Samiul's scoring blend.
 *
 * Primary form: `samiulScoreBlend(input: ScoreInput): ScoreResult` — the
 * deterministic 70/20/10 rule score described in the file header. This is
 * the score to persist and rank by when no AI evaluation is involved.
 *
 * Legacy form, kept from the original module for callers that do run an AI
 * evaluation: `samiulScoreBlend(ruleScore, aiScore): number` blends the two
 * 0-100 scores as 40% rule + 60% AI.
 */
export function samiulScoreBlend(input: ScoreInput): ScoreResult;
export function samiulScoreBlend(ruleScore: number, aiScore: number): number;
export function samiulScoreBlend(
  inputOrRuleScore: ScoreInput | number,
  aiScore?: number,
): ScoreResult | number {
  if (typeof inputOrRuleScore === "number") {
    const rule = Math.min(100, Math.max(0, inputOrRuleScore));
    const ai = Math.min(100, Math.max(0, aiScore ?? 0));
    return Math.round(rule * RULE_WEIGHT + ai * AI_WEIGHT);
  }
  return scoreFromInput(inputOrRuleScore ?? {});
}

/** Alias for `samiulScoreBlend`, for callers that prefer a plain name. */
export const scoreCandidate: typeof samiulScoreBlend = samiulScoreBlend;
