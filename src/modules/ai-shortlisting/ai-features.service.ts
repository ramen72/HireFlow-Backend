/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features — candidate summary, interview assistant, pipeline insights
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Ported from the original aiFeatures module on the old `samiul` branch
 * and adapted to this codebase, per audit findings:
 *  - Everything is DB-derived. The old client-supplied candidate/job
 *    payloads are gone: callers pass only an application / interview /
 *    job id, and the server loads whitelisted fields scoped to the
 *    caller's organization. Name, email and phone are never selected,
 *    so they cannot reach Gemini.
 *  - Resume parsing is NOT duplicated here — that is the team's hybrid
 *    parser in src/services/resume-parser (development-branch).
 *  - Gemini is optional enrichment via the shared never-throw helper
 *    (gemini.ts). No key / any failure => deterministic rule result
 *    from ai-features.core.ts, labelled via `source`
 *    ("gemini" | "rule" | "rule_fallback"). Nothing is fabricated.
 *  - Advisory only: these endpoints never change an application stage
 *    and never auto-reject anyone. The feedback "recommendation" is the
 *    evaluators' own consensus aggregate.
 *  - Same access chain as AI shortlisting: shortlisters RBAC at the
 *    route, organization scoping here, and a HIRING_MANAGER may only
 *    touch jobs assigned to them.
 */
import { prisma } from "../../config/prisma.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import {
  AI_GUARDRAILS,
  callGeminiJson,
  cleanAiOutput,
  containsForbiddenAiText,
  isGeminiConfigured,
  sanitizeAiSkills,
  sanitizeAiText,
  type GeminiOptions
} from "./gemini.js";
import {
  buildRuleCandidateSummary,
  buildRuleFeedbackSummary,
  buildRuleInterviewQuestions,
  matchRequiredSkills,
  type AiFeatureSource,
  type CandidateSummary,
  type FeedbackRecommendation,
  type FeedbackSummary,
  type InterviewQuestion
} from "./ai-features.core.js";
import { samiulPipelineInsights } from "./insights.js";
import {
  assertHiringManagerAssigned,
  type OrganizationRole
} from "./ai-shortlisting.service.js";

/** Test seam: production callers omit this and env config is used. */
export interface AiFeaturesOptions {
  gemini?: GeminiOptions;
}

function fallbackSource(options: AiFeaturesOptions): AiFeatureSource {
  return isGeminiConfigured(options.gemini) ? "rule_fallback" : "rule";
}

function cleanStringList(value: unknown, maxItems: number): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value
    .map((item) => cleanAiOutput(item, 300))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
  if (items.some((item) => containsForbiddenAiText(item))) return null;
  return items;
}

// ---------------------------------------------------------------------------
// Data access (organization-scoped, identity fields never selected)
// ---------------------------------------------------------------------------

async function getApplicationForAi(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  applicationId: string
) {
  const application = await prisma.application.findFirst({
    where: {
      id: applicationId,
      organizationId,
      deletedAt: null,
      status: { not: "DELETED" }
    },
    select: {
      id: true,
      jobId: true,
      status: true,
      job: {
        select: {
          title: true,
          hiringManagerId: true,
          requiredSkills: true,
          preferredSkills: true,
          experienceMin: true
        }
      },
      // Deliberately no fullName / email / phone / location / URLs.
      candidate: {
        select: {
          headline: true,
          summary: true,
          skills: true,
          experienceYears: true
        }
      }
    }
  });
  if (!application) throw new NotFoundError("Application not found");
  assertHiringManagerAssigned(role, userId, application.job.hiringManagerId);
  return application;
}

async function getInterviewForAi(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  interviewId: string
) {
  const interview = await prisma.interview.findFirst({
    where: { id: interviewId, organizationId },
    select: {
      id: true,
      applicationId: true,
      status: true,
      application: {
        select: {
          jobId: true,
          job: {
            select: {
              title: true,
              hiringManagerId: true,
              requiredSkills: true,
              preferredSkills: true
            }
          },
          candidate: {
            select: { headline: true, skills: true, experienceYears: true }
          }
        }
      },
      evaluations: {
        select: {
          recommendation: true,
          overallRating: true,
          strengths: true,
          weaknesses: true,
          comments: true
        },
        orderBy: { submittedAt: "asc" }
      }
    }
  });
  if (!interview) throw new NotFoundError("Interview not found");
  assertHiringManagerAssigned(
    role,
    userId,
    interview.application.job.hiringManagerId
  );
  return interview;
}

// ---------------------------------------------------------------------------
// Candidate summary
// ---------------------------------------------------------------------------

function validateCandidateSummary(
  value: unknown,
  matchedSkills: string[],
  missingSkills: string[]
): CandidateSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const summary = cleanAiOutput(record.summary, 1000);
  const keyStrengths = cleanStringList(record.keyStrengths, 5);
  const watchPoints = cleanStringList(record.watchPoints, 5);
  if (!summary || containsForbiddenAiText(summary)) return null;
  if (keyStrengths === null || watchPoints === null) return null;
  return { summary, keyStrengths, watchPoints, matchedSkills, missingSkills };
}

async function candidateSummary(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  applicationId: string,
  options: AiFeaturesOptions = {}
) {
  const application = await getApplicationForAi(
    organizationId,
    userId,
    role,
    applicationId
  );
  const { job, candidate } = application;
  const rule = buildRuleCandidateSummary({
    jobTitle: job.title,
    requiredSkills: job.requiredSkills,
    preferredSkills: job.preferredSkills,
    candidateSkills: candidate.skills,
    experienceYears: candidate.experienceYears,
    headline: candidate.headline
  });

  const raw = await callGeminiJson(
    {
      systemPrompt: [
        "Write a short recruiter-friendly candidate summary from the data provided. Judge only skills and experience evidence.",
        AI_GUARDRAILS,
        'Reply with JSON only, exactly: {"summary":"3-4 sentences","keyStrengths":[string],"watchPoints":[string]}'
      ].join("\n"),
      payload: {
        jobTitle: sanitizeAiText(job.title, 200),
        requiredSkills: sanitizeAiSkills(job.requiredSkills),
        preferredSkills: sanitizeAiSkills(job.preferredSkills),
        candidateSkills: sanitizeAiSkills(candidate.skills),
        experienceYears: candidate.experienceYears,
        headline: sanitizeAiText(candidate.headline, 300),
        profileSummary: sanitizeAiText(candidate.summary, 2000),
        matchedSkills: rule.matchedSkills,
        missingSkills: rule.missingSkills
      },
      maxOutputTokens: 1024,
      responseSchema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          keyStrengths: { type: "ARRAY", items: { type: "STRING" } },
          watchPoints: { type: "ARRAY", items: { type: "STRING" } }
        },
        required: ["summary", "keyStrengths", "watchPoints"]
      }
    },
    options.gemini
  );
  const gemini = validateCandidateSummary(
    raw,
    rule.matchedSkills,
    rule.missingSkills
  );

  return {
    applicationId,
    jobId: application.jobId,
    ...(gemini ?? rule),
    source: gemini ? ("gemini" as const) : fallbackSource(options)
  };
}

// ---------------------------------------------------------------------------
// Interview questions
// ---------------------------------------------------------------------------

function validateQuestions(
  value: unknown,
  count: number
): InterviewQuestion[] | null {
  if (typeof value !== "object" || value === null) return null;
  const rawQuestions = (value as Record<string, unknown>).questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return null;
  const questions: InterviewQuestion[] = [];
  for (const entry of rawQuestions.slice(0, count)) {
    if (typeof entry !== "object" || entry === null) return null;
    const record = entry as Record<string, unknown>;
    const question = cleanAiOutput(record.question, 500);
    const focus = cleanAiOutput(record.focus, 200);
    const whatGoodLooksLike = cleanAiOutput(record.whatGoodLooksLike, 500);
    if (!question || !focus || !whatGoodLooksLike) return null;
    if (
      containsForbiddenAiText(question) ||
      containsForbiddenAiText(focus) ||
      containsForbiddenAiText(whatGoodLooksLike)
    ) {
      return null;
    }
    questions.push({ question, focus, whatGoodLooksLike });
  }
  return questions.length > 0 ? questions : null;
}

async function interviewQuestions(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  interviewId: string,
  count: number,
  options: AiFeaturesOptions = {}
) {
  const interview = await getInterviewForAi(
    organizationId,
    userId,
    role,
    interviewId
  );
  const { job, candidate } = interview.application;
  const { matchedSkills, missingSkills } = matchRequiredSkills(
    job.requiredSkills,
    candidate.skills
  );
  const ruleQuestions = buildRuleInterviewQuestions({
    jobTitle: job.title,
    requiredSkills: job.requiredSkills,
    preferredSkills: job.preferredSkills,
    missingSkills,
    count
  });

  const raw = await callGeminiJson(
    {
      systemPrompt: [
        `Create ${count} interview questions for this job. Mix technical depth on the required skills with practical scenario questions, and probe skills not evidenced on the candidate profile.`,
        AI_GUARDRAILS,
        'Reply with JSON only, exactly: {"questions":[{"question":string,"focus":string,"whatGoodLooksLike":string}]}'
      ].join("\n"),
      payload: {
        jobTitle: sanitizeAiText(job.title, 200),
        requiredSkills: sanitizeAiSkills(job.requiredSkills),
        preferredSkills: sanitizeAiSkills(job.preferredSkills),
        candidateSkills: sanitizeAiSkills(candidate.skills),
        experienceYears: candidate.experienceYears,
        headline: sanitizeAiText(candidate.headline, 300),
        matchedSkills,
        missingSkills,
        count
      },
      maxOutputTokens: 2048,
      responseSchema: {
        type: "OBJECT",
        properties: {
          questions: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                question: { type: "STRING" },
                focus: { type: "STRING" },
                whatGoodLooksLike: { type: "STRING" }
              },
              required: ["question", "focus", "whatGoodLooksLike"]
            }
          }
        },
        required: ["questions"]
      }
    },
    options.gemini
  );
  const geminiQuestions = validateQuestions(raw, count);

  return {
    interviewId,
    applicationId: interview.applicationId,
    jobId: interview.application.jobId,
    questions: geminiQuestions ?? ruleQuestions,
    source: geminiQuestions ? ("gemini" as const) : fallbackSource(options)
  };
}

// ---------------------------------------------------------------------------
// Interview feedback summary
// ---------------------------------------------------------------------------

const FEEDBACK_RECOMMENDATIONS: FeedbackRecommendation[] = [
  "strong_yes",
  "yes",
  "mixed",
  "no"
];

function validateFeedbackSummary(
  value: unknown,
  rule: FeedbackSummary
): FeedbackSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const summary = cleanAiOutput(record.summary, 1000);
  const strengths = cleanStringList(record.strengths, 5);
  const concerns = cleanStringList(record.concerns, 5);
  if (!summary || containsForbiddenAiText(summary)) return null;
  if (strengths === null || concerns === null) return null;
  if (
    typeof record.recommendation !== "string" ||
    !FEEDBACK_RECOMMENDATIONS.includes(
      record.recommendation as FeedbackRecommendation
    )
  ) {
    return null;
  }
  return {
    summary,
    strengths,
    concerns,
    recommendation: record.recommendation as FeedbackRecommendation,
    evaluationCount: rule.evaluationCount,
    averageRating: rule.averageRating
  };
}

async function interviewFeedbackSummary(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  interviewId: string,
  options: AiFeaturesOptions = {}
) {
  const interview = await getInterviewForAi(
    organizationId,
    userId,
    role,
    interviewId
  );
  if (interview.evaluations.length === 0) {
    throw new ConflictError(
      "No evaluations have been submitted for this interview yet"
    );
  }
  const rule = buildRuleFeedbackSummary(interview.evaluations);

  const raw = await callGeminiJson(
    {
      systemPrompt: [
        "Summarise these interview evaluations for the hiring team. Base everything only on the job-relevant evidence in the evaluations; the recommendation must reflect the evaluators' consensus, not your own judgement of the candidate.",
        AI_GUARDRAILS,
        'Reply with JSON only, exactly: {"summary":"3-4 sentences","strengths":[string],"concerns":[string],"recommendation":"strong_yes"|"yes"|"mixed"|"no"}'
      ].join("\n"),
      payload: {
        jobTitle: sanitizeAiText(interview.application.job.title, 200),
        evaluations: interview.evaluations.map(
          (evaluation: (typeof interview.evaluations)[number]) => ({
            recommendation: evaluation.recommendation,
            overallRating: evaluation.overallRating,
            strengths: sanitizeAiText(evaluation.strengths, 1000),
            weaknesses: sanitizeAiText(evaluation.weaknesses, 1000),
            comments: sanitizeAiText(evaluation.comments, 2000)
          })
        ),
        consensus: rule.recommendation,
        averageRating: rule.averageRating
      },
      maxOutputTokens: 1024,
      responseSchema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          strengths: { type: "ARRAY", items: { type: "STRING" } },
          concerns: { type: "ARRAY", items: { type: "STRING" } },
          recommendation: {
            type: "STRING",
            enum: FEEDBACK_RECOMMENDATIONS
          }
        },
        required: ["summary", "strengths", "concerns", "recommendation"]
      }
    },
    options.gemini
  );
  const gemini = validateFeedbackSummary(raw, rule);

  return {
    interviewId,
    applicationId: interview.applicationId,
    jobId: interview.application.jobId,
    ...(gemini ?? rule),
    source: gemini ? ("gemini" as const) : fallbackSource(options)
  };
}

// ---------------------------------------------------------------------------
// Pipeline insights
// ---------------------------------------------------------------------------

async function pipelineInsights(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  jobId: string
) {
  const job = await prisma.job.findFirst({
    where: {
      id: jobId,
      organizationId,
      deletedAt: null,
      status: { not: "DELETED" }
    },
    select: { id: true, title: true, hiringManagerId: true }
  });
  if (!job) throw new NotFoundError("Job not found");
  assertHiringManagerAssigned(role, userId, job.hiringManagerId);

  const [applications, scoreRows] = await Promise.all([
    prisma.application.findMany({
      where: {
        organizationId,
        jobId,
        deletedAt: null,
        status: { not: "DELETED" }
      },
      select: {
        id: true,
        status: true,
        createdAt: true,
        // Latest stage change = when the application entered its
        // current stage; falls back to createdAt when no history row.
        statusHistory: {
          select: { createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1
        }
      }
    }),
    prisma.applicationAiScore.findMany({
      where: { organizationId, jobId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        applicationId: true,
        status: true,
        score: true,
        overrideScore: true,
        missingSkills: true
      }
    })
  ]);

  const latestScoreByApplicationId = new Map<string, (typeof scoreRows)[number]>();
  for (const row of scoreRows) {
    if (!latestScoreByApplicationId.has(row.applicationId)) {
      latestScoreByApplicationId.set(row.applicationId, row);
    }
  }

  const insights = samiulPipelineInsights(
    applications.map((application: (typeof applications)[number]) => {
      const latest = latestScoreByApplicationId.get(application.id);
      return {
        status: application.status,
        stageSince:
          application.statusHistory[0]?.createdAt ?? application.createdAt,
        score: latest ? (latest.overrideScore ?? latest.score) : null,
        scoreStatus: latest?.status ?? null,
        missingSkills: latest?.missingSkills ?? []
      };
    })
  );

  return { jobId, jobTitle: job.title, ...insights, source: "rule" as const };
}

export const aiFeaturesService = {
  candidateSummary,
  interviewQuestions,
  interviewFeedbackSummary,
  pipelineInsights
};
