/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features — deterministic rule fallbacks (pure, no I/O)
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Adapted from the original aiFeatures module on the old `samiul` branch
 * (candidate summary, interview assistant), corrected per audit:
 *  - Inputs are DB-derived and whitelisted — no name, email or phone
 *    ever reaches these builders or the Gemini payloads built from them.
 *  - When Gemini is unavailable the endpoint still answers, from these
 *    rule builders, using only facts present in the database. Nothing
 *    is fabricated: a skill absent from a profile is reported as "not
 *    listed", never as "lacks", and empty data says so plainly.
 *  - Every response is labelled with its `source` ("gemini", "rule" =
 *    no AI configured, "rule_fallback" = AI configured but failed).
 */
import { expandSkills } from "./skill-alias.js";

export type AiFeatureSource = "gemini" | "rule" | "rule_fallback";

// ---------------------------------------------------------------------------
// Candidate summary
// ---------------------------------------------------------------------------

export interface CandidateSummaryFacts {
  jobTitle: string;
  requiredSkills: string[];
  preferredSkills: string[];
  candidateSkills: string[];
  experienceYears: number | null;
  headline: string | null;
}

export interface CandidateSummary {
  summary: string;
  keyStrengths: string[];
  watchPoints: string[];
  matchedSkills: string[];
  missingSkills: string[];
}

/** Matched/missing required skills using the shortlist alias expansion. */
export function matchRequiredSkills(
  requiredSkills: string[],
  candidateSkills: string[]
): { matchedSkills: string[]; missingSkills: string[] } {
  const candidate = new Set(expandSkills(candidateSkills));
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  for (const skill of requiredSkills) {
    const expanded = expandSkills([skill]);
    const isMatch =
      expanded.length > 0 && expanded.every((part) => candidate.has(part));
    (isMatch ? matchedSkills : missingSkills).push(skill);
  }
  return { matchedSkills, missingSkills };
}

export function buildRuleCandidateSummary(
  facts: CandidateSummaryFacts
): CandidateSummary {
  const { matchedSkills, missingSkills } = matchRequiredSkills(
    facts.requiredSkills,
    facts.candidateSkills
  );
  const sentences: string[] = [];

  if (facts.headline?.trim()) {
    sentences.push(`Profile headline: ${facts.headline.trim()}.`);
  }
  if (facts.experienceYears !== null) {
    sentences.push(
      `${facts.experienceYears} year${facts.experienceYears === 1 ? "" : "s"} of experience recorded on the profile.`
    );
  }
  if (facts.requiredSkills.length > 0) {
    sentences.push(
      `Matches ${matchedSkills.length} of ${facts.requiredSkills.length} required skills for ${facts.jobTitle}` +
        (matchedSkills.length ? `: ${matchedSkills.join(", ")}.` : ".")
    );
    if (missingSkills.length > 0) {
      sentences.push(
        `Not listed on the profile: ${missingSkills.join(", ")}.`
      );
    }
  } else if (facts.candidateSkills.length > 0) {
    sentences.push(
      `Skills listed on the profile: ${facts.candidateSkills.slice(0, 10).join(", ")}.`
    );
  }
  if (sentences.length === 0) {
    sentences.push(
      "Insufficient profile data to summarise: no headline, experience or skills are recorded."
    );
  }

  const preferredMatches = matchRequiredSkills(
    facts.preferredSkills,
    facts.candidateSkills
  ).matchedSkills;
  const keyStrengths = [...matchedSkills, ...preferredMatches]
    .filter((skill, index, all) => all.indexOf(skill) === index)
    .slice(0, 5)
    .map((skill) => `${skill} (listed on profile)`);
  if (keyStrengths.length === 0 && facts.candidateSkills.length > 0) {
    keyStrengths.push(
      ...facts.candidateSkills
        .slice(0, 5)
        .map((skill) => `${skill} (listed on profile)`)
    );
  }

  return {
    summary: sentences.join(" "),
    keyStrengths,
    watchPoints: missingSkills
      .slice(0, 5)
      .map((skill) => `${skill} not listed on profile — worth probing`),
    matchedSkills,
    missingSkills
  };
}

// ---------------------------------------------------------------------------
// Interview questions
// ---------------------------------------------------------------------------

export interface InterviewQuestion {
  question: string;
  focus: string;
  whatGoodLooksLike: string;
}

const SKILL_QUESTION_TEMPLATES: {
  question: (skill: string) => string;
  focus: string;
  whatGoodLooksLike: string;
}[] = [
  {
    question: (skill) =>
      `Walk me through the most substantial thing you have built or delivered using ${skill}. What was your specific contribution?`,
    focus: "Depth of hands-on experience",
    whatGoodLooksLike:
      "Concrete project detail, clear personal contribution, trade-offs explained."
  },
  {
    question: (skill) =>
      `Describe a difficult problem you hit while working with ${skill} and how you diagnosed and solved it.`,
    focus: "Problem solving",
    whatGoodLooksLike:
      "Structured debugging approach, root cause identified, lesson carried forward."
  },
  {
    question: (skill) =>
      `How do you keep your ${skill} work reliable and maintainable when requirements change mid-project?`,
    focus: "Engineering practice",
    whatGoodLooksLike:
      "Mentions testing, review, documentation or incremental delivery with examples."
  }
];

const GENERAL_QUESTIONS: InterviewQuestion[] = [
  {
    question:
      "Tell me about a project where priorities changed suddenly. How did you re-plan and communicate it?",
    focus: "Adaptability and communication",
    whatGoodLooksLike:
      "Clear re-prioritisation, stakeholders informed early, outcome stated honestly."
  },
  {
    question:
      "Describe a disagreement with a teammate about how to approach a task. How was it resolved?",
    focus: "Collaboration",
    whatGoodLooksLike:
      "Listens, argues from evidence, commits to the agreed decision."
  },
  {
    question:
      "What part of this role do you expect to find hardest in the first three months, and how would you approach it?",
    focus: "Self-awareness and ramp-up plan",
    whatGoodLooksLike:
      "Realistic gap named with a concrete learning/support plan."
  }
];

export function buildRuleInterviewQuestions(input: {
  jobTitle: string;
  requiredSkills: string[];
  preferredSkills: string[];
  missingSkills: string[];
  count: number;
}): InterviewQuestion[] {
  const questions: InterviewQuestion[] = [];
  // Probe required skills the profile does not evidence first, then the
  // rest of the required list, then preferred skills.
  const orderedSkills = [
    ...input.missingSkills,
    ...input.requiredSkills.filter((s) => !input.missingSkills.includes(s)),
    ...input.preferredSkills
  ].filter((skill, index, all) => all.indexOf(skill) === index);

  let templateIndex = 0;
  for (const skill of orderedSkills) {
    if (questions.length >= input.count) break;
    const template =
      SKILL_QUESTION_TEMPLATES[templateIndex % SKILL_QUESTION_TEMPLATES.length];
    templateIndex += 1;
    if (!template) continue;
    questions.push({
      question: template.question(skill),
      focus: `${skill} — ${template.focus}`,
      whatGoodLooksLike: template.whatGoodLooksLike
    });
  }
  for (const general of GENERAL_QUESTIONS) {
    if (questions.length >= input.count) break;
    questions.push(general);
  }
  // Second pass over the skills with the remaining templates, then
  // role-level questions, cycling until the requested count is met.
  for (const skill of orderedSkills) {
    if (questions.length >= input.count) break;
    const template =
      SKILL_QUESTION_TEMPLATES[templateIndex % SKILL_QUESTION_TEMPLATES.length];
    templateIndex += 1;
    if (!template) continue;
    questions.push({
      question: template.question(skill),
      focus: `${skill} — ${template.focus}`,
      whatGoodLooksLike: template.whatGoodLooksLike
    });
  }
  const roleQuestions: InterviewQuestion[] = [
    {
      question: `What would success in the ${input.jobTitle} role look like to you after six months?`,
      focus: "Role understanding",
      whatGoodLooksLike: "Outcomes tied to the team's goals, not just tasks."
    },
    {
      question: `Which of your past responsibilities best prepares you for the ${input.jobTitle} role, and why?`,
      focus: "Relevant experience",
      whatGoodLooksLike: "Specific past work mapped to this role's needs."
    },
    {
      question: `What would you want to learn first to be effective as a ${input.jobTitle} here?`,
      focus: "Learning plan",
      whatGoodLooksLike: "Specific gaps and a realistic plan to close them."
    }
  ];
  let roleIndex = 0;
  while (questions.length < input.count) {
    const question = roleQuestions[roleIndex % roleQuestions.length];
    roleIndex += 1;
    if (!question) break;
    questions.push(question);
  }
  return questions.slice(0, input.count);
}

// ---------------------------------------------------------------------------
// Interview feedback summary
// ---------------------------------------------------------------------------

export interface EvaluationFacts {
  recommendation: string;
  overallRating: number;
  strengths: string | null;
  weaknesses: string | null;
  comments: string | null;
}

export type FeedbackRecommendation = "strong_yes" | "yes" | "mixed" | "no";

export interface FeedbackSummary {
  summary: string;
  strengths: string[];
  concerns: string[];
  recommendation: FeedbackRecommendation;
  evaluationCount: number;
  averageRating: number;
}

const RECOMMENDATION_WEIGHTS: Record<string, number> = {
  STRONG_HIRE: 2,
  HIRE: 1,
  MAYBE: 0,
  NO_HIRE: -1,
  STRONG_NO_HIRE: -2
};

export function consensusRecommendation(
  evaluations: EvaluationFacts[]
): FeedbackRecommendation {
  if (evaluations.length === 0) return "mixed";
  const average =
    evaluations.reduce(
      (sum, e) => sum + (RECOMMENDATION_WEIGHTS[e.recommendation] ?? 0),
      0
    ) / evaluations.length;
  if (average >= 1.5) return "strong_yes";
  if (average >= 0.5) return "yes";
  if (average > -0.5) return "mixed";
  return "no";
}

function collectNotes(
  evaluations: EvaluationFacts[],
  field: "strengths" | "weaknesses"
): string[] {
  const notes: string[] = [];
  for (const evaluation of evaluations) {
    const note = evaluation[field]?.trim();
    if (note && !notes.includes(note)) notes.push(note);
    if (notes.length >= 5) break;
  }
  return notes;
}

/**
 * Consensus summary built only from the evaluators' own ratings,
 * recommendations and words — the recommendation is their aggregate,
 * labelled as rule-derived, never an AI hiring decision.
 */
export function buildRuleFeedbackSummary(
  evaluations: EvaluationFacts[]
): FeedbackSummary {
  const averageRating =
    evaluations.length > 0
      ? Math.round(
          (evaluations.reduce((sum, e) => sum + e.overallRating, 0) /
            evaluations.length) *
            10
        ) / 10
      : 0;
  const recommendation = consensusRecommendation(evaluations);
  const counts = new Map<string, number>();
  for (const evaluation of evaluations) {
    counts.set(
      evaluation.recommendation,
      (counts.get(evaluation.recommendation) ?? 0) + 1
    );
  }
  const breakdown = [...counts.entries()]
    .map(([value, count]) => `${count}× ${value}`)
    .join(", ");

  return {
    summary:
      evaluations.length === 0
        ? "No evaluations have been submitted for this interview yet."
        : `${evaluations.length} evaluation${evaluations.length === 1 ? "" : "s"} submitted (average rating ${averageRating}). ` +
          `Evaluator recommendations: ${breakdown}. Consensus: ${recommendation}.`,
    strengths: collectNotes(evaluations, "strengths"),
    concerns: collectNotes(evaluations, "weaknesses"),
    recommendation,
    evaluationCount: evaluations.length,
    averageRating
  };
}
