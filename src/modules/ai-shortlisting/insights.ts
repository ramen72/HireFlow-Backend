/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — pipeline insights (samiulPipelineInsights)
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Pure computation, no AI call and no I/O, so it always works — with or
 * without a Gemini key. Adapted from the original aiFeatures module on
 * the old `samiul` branch, corrected per audit: age is the time spent in
 * the *current* stage (not since applying), and a stage is only flagged
 * as the bottleneck with a sample of at least 3 applications, so one
 * stale application cannot brand a whole stage slow.
 */

export interface PipelineApplicationInput {
  /** Current application status (stage), e.g. "SCREENING". */
  status: string;
  /** When the application entered its current stage. */
  stageSince: Date;
  /** Effective (override-aware) latest AI score, or null if unscored. */
  score: number | null;
  /** Latest score status: "scored" | "insufficient_data" | null (never run). */
  scoreStatus: string | null;
  /** Missing skills from the latest score row. */
  missingSkills: string[];
}

export interface StageInsight {
  stage: string;
  count: number;
  /** Mean days applications have sat in this stage, 1 decimal. */
  avgCurrentAgeDays: number;
}

export interface PipelineInsights {
  totalApplications: number;
  stages: StageInsight[];
  /** Slowest non-terminal stage with >= 3 applications, else null. */
  bottleneck: StageInsight | null;
  scoreDistribution: {
    scored: number;
    insufficientData: number;
    unscored: number;
    avgScore: number | null;
    buckets: { range: string; count: number }[];
  };
  topMissingSkills: { skill: string; count: number }[];
  summary: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const BOTTLENECK_MIN_SAMPLE = 3;
const TERMINAL_STAGES = new Set(["HIRED", "REJECTED", "WITHDRAWN", "DELETED"]);
const SCORE_BUCKETS: { range: string; min: number; max: number }[] = [
  { range: "0-24", min: 0, max: 25 },
  { range: "25-49", min: 25, max: 50 },
  { range: "50-74", min: 50, max: 75 },
  { range: "75-100", min: 75, max: 100.0001 }
];

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * Samiul's pipeline insight calculation: per-stage counts and average
 * current age in stage, bottleneck stage (sample >= 3, non-terminal),
 * AI score distribution and the most commonly missing skills.
 */
export function samiulPipelineInsights(
  applications: PipelineApplicationInput[],
  now: Date = new Date()
): PipelineInsights {
  const byStage = new Map<string, { count: number; ageDays: number[] }>();
  for (const application of applications) {
    const entry = byStage.get(application.status) ?? { count: 0, ageDays: [] };
    entry.count += 1;
    const since = application.stageSince.getTime();
    if (Number.isFinite(since)) {
      entry.ageDays.push(Math.max((now.getTime() - since) / DAY_MS, 0));
    }
    byStage.set(application.status, entry);
  }

  const stages: StageInsight[] = [...byStage.entries()]
    .map(([stage, data]) => ({
      stage,
      count: data.count,
      avgCurrentAgeDays: data.ageDays.length
        ? round1(data.ageDays.reduce((sum, d) => sum + d, 0) / data.ageDays.length)
        : 0
    }))
    .sort((a, b) => b.count - a.count || a.stage.localeCompare(b.stage));

  const bottleneck =
    stages
      .filter(
        (s) =>
          s.count >= BOTTLENECK_MIN_SAMPLE && !TERMINAL_STAGES.has(s.stage)
      )
      .sort((a, b) => b.avgCurrentAgeDays - a.avgCurrentAgeDays)[0] ?? null;

  const scoredApps = applications.filter((a) => a.score !== null);
  const buckets = SCORE_BUCKETS.map((bucket) => ({
    range: bucket.range,
    count: scoredApps.filter(
      (a) => (a.score as number) >= bucket.min && (a.score as number) < bucket.max
    ).length
  }));
  const scoreDistribution = {
    scored: scoredApps.length,
    insufficientData: applications.filter(
      (a) => a.score === null && a.scoreStatus === "insufficient_data"
    ).length,
    unscored: applications.filter(
      (a) => a.score === null && a.scoreStatus === null
    ).length,
    avgScore: scoredApps.length
      ? round1(
          scoredApps.reduce((sum, a) => sum + (a.score as number), 0) /
            scoredApps.length
        )
      : null,
    buckets
  };

  const missingCounts = new Map<string, number>();
  for (const application of applications) {
    for (const skill of new Set(application.missingSkills)) {
      const key = skill.trim();
      if (key) missingCounts.set(key, (missingCounts.get(key) ?? 0) + 1);
    }
  }
  const topMissingSkills = [...missingCounts.entries()]
    .map(([skill, count]) => ({ skill, count }))
    .sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill))
    .slice(0, 10);

  const summaryParts = [
    `${applications.length} applications across ${stages.length} stages.`
  ];
  if (bottleneck) {
    summaryParts.push(
      `Slowest stage: ${bottleneck.stage} (${bottleneck.count} applications, avg ${bottleneck.avgCurrentAgeDays} days in stage).`
    );
  }
  if (scoreDistribution.avgScore !== null) {
    summaryParts.push(
      `Average AI score ${scoreDistribution.avgScore} across ${scoreDistribution.scored} scored applications.`
    );
  }
  if (topMissingSkills.length > 0) {
    summaryParts.push(
      `Most commonly missing skill: ${topMissingSkills[0]?.skill} (${topMissingSkills[0]?.count} applications).`
    );
  }

  return {
    totalApplications: applications.length,
    stages,
    bottleneck,
    scoreDistribution,
    topMissingSkills,
    summary: summaryParts.join(" ")
  };
}
