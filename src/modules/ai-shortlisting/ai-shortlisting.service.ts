/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — API service (Explainable AI Shortlist Board)
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Scoring pipeline per application:
 *   1. `samiulScoreBlend(input)` — deterministic rule score (scoring.ts).
 *   2. `enrichScore(...)` — optional Gemini advisory score (ai-enrichment.ts),
 *      blended 40% rule / 60% AI via `samiulScoreBlend(ruleScore, aiScore)`
 *      when it returns a result. No key / any failure => rule score stands.
 *   3. The outcome is persisted as a new append-only `ApplicationAiScore`
 *      row (modelVersion "samiulScoreBlend-v1"); the board reads the latest
 *      row per application.
 *
 * Honesty / safety rules:
 *   - `insufficient_data` rows always have `score: null` — never a fake number.
 *   - No name, email or phone is ever passed to scoring or enrichment.
 *   - Scoring and feedback never change the application stage and never
 *     auto-reject anyone; decisions stay with the human reviewer.
 *   - Every query is scoped to the caller's organization, and a
 *     HIRING_MANAGER may only touch jobs assigned to them (same rule as
 *     application stage changes).
 */
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import { samiulScoreBlend, RULE_WEIGHT, AI_WEIGHT } from "./scoring.js";
import { enrichScore } from "./ai-enrichment.js";
import type {
  AiScoreFeedbackInput,
  AiShortlistQuery,
  RunAiShortlistInput
} from "./ai-shortlisting.validation.js";

export const AI_SCORE_MODEL_VERSION = "samiulScoreBlend-v1";

/** Hard cap per run so one request cannot fan out unbounded AI calls. */
const MAX_APPLICATIONS_PER_RUN = 500;
/** Parallel enrichment calls; enrichment itself times out and never throws. */
const ENRICHMENT_CONCURRENCY = 5;

/**
 * Applications still in play. Terminal applications (HIRED / REJECTED /
 * WITHDRAWN) are neither scored nor listed on the board.
 */
const ACTIVE_APPLICATION_STATUSES = [
  "APPLIED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW",
  "OFFER"
] as const;

export type OrganizationRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

const jobSelect = {
  id: true,
  title: true,
  status: true,
  hiringManagerId: true,
  requiredSkills: true,
  preferredSkills: true,
  experienceMin: true
} satisfies Prisma.JobSelect;

const candidateSummarySelect = {
  id: true,
  fullName: true,
  email: true,
  headline: true,
  skills: true,
  experienceYears: true
} satisfies Prisma.CandidateProfileSelect;

type AiScoreRow = Prisma.ApplicationAiScoreGetPayload<Record<string, never>>;

/** Board-facing score: stored row plus the effective (override-aware) score. */
function serializeScore(row: AiScoreRow) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    jobId: row.jobId,
    applicationId: row.applicationId,
    createdById: row.createdById,
    status: row.status,
    score: row.score,
    overrideScore: row.overrideScore,
    effectiveScore: row.overrideScore ?? row.score,
    breakdown: row.breakdown,
    matchedSkills: row.matchedSkills,
    missingSkills: row.missingSkills,
    explanation: row.explanation,
    feedback: row.feedback,
    modelVersion: row.modelVersion,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

type SerializedScore = ReturnType<typeof serializeScore>;

interface BoardApplication {
  id: string;
  status: string;
  createdAt: Date;
  candidate: {
    id: string;
    fullName: string;
    email: string;
    headline: string | null;
    skills: string[];
    experienceYears: number | null;
  };
}

interface RankedItem {
  rank: number | null;
  application: BoardApplication;
  aiScore: SerializedScore | null;
}

/**
 * Rank by effective score (override wins) descending, unscored /
 * insufficient_data last; earlier applicants win ties so ordering is stable
 * across runs. Rank is only assigned to entries that actually have a score.
 */
function rankItems(
  applications: BoardApplication[],
  latestScoreByApplicationId: Map<string, AiScoreRow>
): RankedItem[] {
  const items = applications.map((application) => {
    const row = latestScoreByApplicationId.get(application.id);
    return {
      rank: null as number | null,
      application,
      aiScore: row ? serializeScore(row) : null
    };
  });
  items.sort((a, b) => {
    const aScore = a.aiScore?.effectiveScore ?? null;
    const bScore = b.aiScore?.effectiveScore ?? null;
    if (aScore !== null && bScore !== null && aScore !== bScore) {
      return bScore - aScore;
    }
    if (aScore !== null && bScore === null) return -1;
    if (aScore === null && bScore !== null) return 1;
    const byCreatedAt =
      a.application.createdAt.getTime() - b.application.createdAt.getTime();
    if (byCreatedAt !== 0) return byCreatedAt;
    return a.application.id < b.application.id ? -1 : 1;
  });
  let rank = 0;
  for (const item of items) {
    if (item.aiScore?.effectiveScore != null) {
      rank += 1;
      item.rank = rank;
    }
  }
  return items;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await fn(items[index] as T);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

export function assertHiringManagerAssigned(
  role: OrganizationRole,
  userId: string,
  hiringManagerId: string | null
): void {
  if (role === "HIRING_MANAGER" && hiringManagerId !== userId) {
    throw new ForbiddenError(
      "Hiring managers can only access AI shortlisting for jobs assigned to them"
    );
  }
}

async function getAccessibleJob(
  organizationId: string,
  userId: string,
  role: OrganizationRole,
  jobId: string
) {
  const job = await prisma.job.findFirst({
    where: { id: jobId, organizationId, deletedAt: null, status: { not: "DELETED" } },
    select: jobSelect
  });
  if (!job) throw new NotFoundError("Job not found");
  assertHiringManagerAssigned(role, userId, job.hiringManagerId);
  return job;
}

async function getAccessibleApplication(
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
      job: { select: { hiringManagerId: true } }
    }
  });
  if (!application) throw new NotFoundError("Application not found");
  assertHiringManagerAssigned(role, userId, application.job.hiringManagerId);
  return application;
}

async function latestScoreForApplication(
  organizationId: string,
  applicationId: string
): Promise<AiScoreRow | null> {
  return prisma.applicationAiScore.findFirst({
    where: { organizationId, applicationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }]
  });
}

export const aiShortlistingService = {
  /**
   * Score every active application for the job (or the requested subset) and
   * persist one new ApplicationAiScore row per application. Application
   * stages are never touched.
   */
  async run(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    jobId: string,
    input: RunAiShortlistInput
  ) {
    const job = await getAccessibleJob(organizationId, userId, role, jobId);

    const applications = await prisma.application.findMany({
      where: {
        organizationId,
        jobId,
        deletedAt: null,
        status: { in: [...ACTIVE_APPLICATION_STATUSES] },
        candidate: { deletedAt: null, status: { not: "DELETED" } },
        ...(input.applicationIds ? { id: { in: input.applicationIds } } : {})
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        status: true,
        createdAt: true,
        resumeId: true,
        candidate: {
          select: {
            ...candidateSummarySelect,
            summary: true,
            location: true,
            linkedinUrl: true,
            portfolioUrl: true
          }
        }
      }
    });

    if (input.applicationIds && applications.length !== input.applicationIds.length) {
      throw new ConflictError(
        "Every applicationId must be an active application for this job in this organization"
      );
    }
    if (applications.length > MAX_APPLICATIONS_PER_RUN) {
      throw new ConflictError(
        `Too many active applications to score in one run (max ${MAX_APPLICATIONS_PER_RUN}); pass applicationIds to score a subset`
      );
    }

    const enrichmentConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const jobSkills = [...job.requiredSkills, ...job.preferredSkills];

    const scoreData = await mapWithConcurrency(
      applications,
      ENRICHMENT_CONCURRENCY,
      async (application): Promise<Prisma.ApplicationAiScoreUncheckedCreateInput> => {
        const candidate = application.candidate;
        const result = samiulScoreBlend({
          requiredSkills: job.requiredSkills,
          preferredSkills: job.preferredSkills,
          candidateSkills: candidate.skills,
          minExperienceYears: job.experienceMin,
          experienceYears: candidate.experienceYears,
          profile: {
            headline: candidate.headline,
            summary: candidate.summary,
            location: candidate.location,
            linkedinUrl: candidate.linkedinUrl,
            portfolioUrl: candidate.portfolioUrl,
            hasResume: application.resumeId !== null
          }
        });

        const base = {
          organizationId,
          jobId,
          applicationId: application.id,
          createdById: userId,
          modelVersion: AI_SCORE_MODEL_VERSION,
          matchedSkills: result.matchedSkills,
          missingSkills: result.missingSkills
        };

        if (result.status === "insufficient_data" || result.score === null) {
          return {
            ...base,
            status: "insufficient_data",
            score: null,
            source: "rule",
            explanation: result.reason,
            breakdown: {
              ...result.breakdown,
              ruleScore: null,
              aiScore: null,
              finalScore: null,
              reason: result.reason,
              explanationLines: result.explanation
            } as unknown as Prisma.InputJsonValue
          };
        }

        const ruleScore = result.score;
        // Bias guard: only skills + a scrubbed experience summary leave the
        // server (enrichScore sanitizes again and never throws). Cover
        // letters are deliberately excluded — they routinely carry names.
        const experienceSummary = [
          candidate.experienceYears !== null
            ? `${candidate.experienceYears} years of experience.`
            : null,
          candidate.headline,
          candidate.summary
        ]
          .filter((part): part is string => Boolean(part?.trim()))
          .join(" ");
        const enrichment = await enrichScore({
          candidateSkills: candidate.skills,
          experienceSummary,
          jobSkills
        });

        const finalScore = enrichment
          ? samiulScoreBlend(ruleScore, enrichment.aiScore)
          : ruleScore;
        // "rule" = deterministic by design (no AI configured);
        // "rule_fallback" = AI configured but unavailable/invalid this time.
        const source = enrichment
          ? "gemini"
          : enrichmentConfigured
            ? "rule_fallback"
            : "rule";

        return {
          ...base,
          status: "scored",
          score: finalScore,
          source,
          explanation: enrichment?.explanation ?? result.explanation.join(" "),
          breakdown: {
            ...result.breakdown,
            ruleScore,
            aiScore: enrichment?.aiScore ?? null,
            finalScore,
            blend: enrichment
              ? { ruleWeight: RULE_WEIGHT, aiWeight: AI_WEIGHT }
              : null,
            reason: null,
            explanationLines: result.explanation
          } as unknown as Prisma.InputJsonValue
        };
      }
    );

    const created = await prisma.$transaction(
      scoreData.map((data) => prisma.applicationAiScore.create({ data }))
    );

    const latestByApplicationId = new Map(
      created.map((row) => [row.applicationId, row])
    );
    const items = rankItems(
      applications.map((application) => ({
        id: application.id,
        status: application.status,
        createdAt: application.createdAt,
        candidate: {
          id: application.candidate.id,
          fullName: application.candidate.fullName,
          email: application.candidate.email,
          headline: application.candidate.headline,
          skills: application.candidate.skills,
          experienceYears: application.candidate.experienceYears
        }
      })),
      latestByApplicationId
    );

    return {
      jobId,
      modelVersion: AI_SCORE_MODEL_VERSION,
      total: created.length,
      scored: created.filter((row) => row.status === "scored").length,
      insufficientData: created.filter(
        (row) => row.status === "insufficient_data"
      ).length,
      items
    };
  },

  /**
   * Ranked board for a job: latest score per active application (unscored
   * and insufficient_data applications included, ranked last), paginated
   * after ranking so ranks are global, not per-page.
   */
  async list(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    jobId: string,
    query: AiShortlistQuery
  ) {
    const job = await getAccessibleJob(organizationId, userId, role, jobId);

    const [applications, scoreRows] = await Promise.all([
      prisma.application.findMany({
        where: {
          organizationId,
          jobId,
          deletedAt: null,
          status: { in: [...ACTIVE_APPLICATION_STATUSES] },
          candidate: { deletedAt: null, status: { not: "DELETED" } }
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          createdAt: true,
          candidate: { select: candidateSummarySelect }
        }
      }),
      // Latest row per application: rows arrive newest-first (id desc breaks
      // same-timestamp ties, matching the schema indexes), first one wins.
      prisma.applicationAiScore.findMany({
        where: { organizationId, jobId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }]
      })
    ]);

    const latestByApplicationId = new Map<string, AiScoreRow>();
    for (const row of scoreRows) {
      if (!latestByApplicationId.has(row.applicationId)) {
        latestByApplicationId.set(row.applicationId, row);
      }
    }

    const ranked = rankItems(applications, latestByApplicationId);
    const total = ranked.length;
    const start = (query.page - 1) * query.limit;

    return {
      job: { id: job.id, title: job.title },
      items: ranked.slice(start, start + query.limit),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  /** Latest score for one application, or null if it was never scored. */
  async getScore(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    applicationId: string
  ) {
    const application = await getAccessibleApplication(
      organizationId,
      userId,
      role,
      applicationId
    );
    const row = await latestScoreForApplication(organizationId, applicationId);
    return {
      applicationId,
      jobId: application.jobId,
      aiScore: row ? serializeScore(row) : null
    };
  },

  /**
   * Store human feedback / score override on the latest score row. This is
   * advisory only: it never changes the application stage, never rejects
   * anyone, and the original score is preserved alongside the override.
   */
  async addFeedback(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    applicationId: string,
    input: AiScoreFeedbackInput
  ) {
    await getAccessibleApplication(organizationId, userId, role, applicationId);
    const latest = await latestScoreForApplication(organizationId, applicationId);
    if (!latest) {
      throw new ConflictError(
        "No AI score exists for this application yet; run AI shortlisting first"
      );
    }
    const data: Prisma.ApplicationAiScoreUncheckedUpdateInput = {};
    if (input.feedback !== undefined) data.feedback = input.feedback;
    if (input.overrideScore !== undefined) {
      data.overrideScore =
        input.overrideScore === null
          ? null
          : Math.round(input.overrideScore * 10) / 10;
    }
    const updated = await prisma.applicationAiScore.update({
      where: { id: latest.id },
      data
    });
    return { aiScore: serializeScore(updated) };
  }
};
