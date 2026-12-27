import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AI features tests (candidate summary, interview assistant, insights).
 *
 * Same pattern as ai-shortlisting.test.ts: in-memory fake Prisma honouring
 * organization scoping, fetch always mocked, GEMINI_API_KEY only ever a
 * fake value passed via options. No database and no real AI call.
 */

const db = vi.hoisted(() => {
  interface JobRow {
    id: string;
    organizationId: string;
    title: string;
    hiringManagerId: string | null;
    requiredSkills: string[];
    preferredSkills: string[];
    experienceMin: number;
    deletedAt: Date | null;
  }
  interface ApplicationRow {
    id: string;
    organizationId: string;
    jobId: string;
    status: string;
    createdAt: Date;
    stageSince: Date | null;
    candidate: {
      fullName: string;
      email: string;
      phone: string;
      headline: string | null;
      summary: string | null;
      skills: string[];
      experienceYears: number | null;
    };
  }
  interface InterviewRow {
    id: string;
    organizationId: string;
    applicationId: string;
    status: string;
    evaluations: {
      recommendation: string;
      overallRating: number;
      strengths: string | null;
      weaknesses: string | null;
      comments: string | null;
    }[];
  }
  interface ScoreRow {
    applicationId: string;
    organizationId: string;
    jobId: string;
    status: string;
    score: number | null;
    overrideScore: number | null;
    missingSkills: string[];
    createdAt: Date;
  }

  const state = {
    jobs: [] as JobRow[],
    applications: [] as ApplicationRow[],
    interviews: [] as InterviewRow[],
    scores: [] as ScoreRow[]
  };

  const jobView = (job: JobRow) => ({
    title: job.title,
    hiringManagerId: job.hiringManagerId,
    requiredSkills: job.requiredSkills,
    preferredSkills: job.preferredSkills,
    experienceMin: job.experienceMin
  });
  // Mirrors the service select: identity fields are never returned.
  const candidateView = (application: ApplicationRow) => ({
    headline: application.candidate.headline,
    summary: application.candidate.summary,
    skills: application.candidate.skills,
    experienceYears: application.candidate.experienceYears
  });

  const prisma = {
    job: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; organizationId: string } }) => {
          const job = state.jobs.find(
            (row) =>
              row.id === where.id &&
              row.organizationId === where.organizationId &&
              row.deletedAt === null
          );
          return job
            ? { id: job.id, title: job.title, hiringManagerId: job.hiringManagerId }
            : null;
        }
      )
    },
    application: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; organizationId: string } }) => {
          const application = state.applications.find(
            (row) =>
              row.id === where.id && row.organizationId === where.organizationId
          );
          if (!application) return null;
          const job = state.jobs.find((row) => row.id === application.jobId);
          if (!job) return null;
          return {
            id: application.id,
            jobId: application.jobId,
            status: application.status,
            job: jobView(job),
            candidate: candidateView(application)
          };
        }
      ),
      findMany: vi.fn(
        async ({ where }: { where: { organizationId: string; jobId: string } }) =>
          state.applications
            .filter(
              (row) =>
                row.organizationId === where.organizationId &&
                row.jobId === where.jobId &&
                row.status !== "DELETED"
            )
            .map((row) => ({
              id: row.id,
              status: row.status,
              createdAt: row.createdAt,
              statusHistory: row.stageSince
                ? [{ createdAt: row.stageSince }]
                : []
            }))
      )
    },
    interview: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; organizationId: string } }) => {
          const interview = state.interviews.find(
            (row) =>
              row.id === where.id && row.organizationId === where.organizationId
          );
          if (!interview) return null;
          const application = state.applications.find(
            (row) => row.id === interview.applicationId
          );
          const job = state.jobs.find((row) => row.id === application?.jobId);
          if (!application || !job) return null;
          return {
            id: interview.id,
            applicationId: interview.applicationId,
            status: interview.status,
            application: {
              jobId: application.jobId,
              job: jobView(job),
              candidate: candidateView(application)
            },
            evaluations: interview.evaluations
          };
        }
      )
    },
    applicationAiScore: {
      findMany: vi.fn(
        async ({ where }: { where: { organizationId: string; jobId: string } }) =>
          state.scores
            .filter(
              (row) =>
                row.organizationId === where.organizationId &&
                row.jobId === where.jobId
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      )
    }
  };

  return { state, prisma };
});

vi.mock("../src/config/prisma.js", () => ({ prisma: db.prisma }));

import { aiFeaturesService } from "../src/modules/ai-shortlisting/ai-features.service.js";
import {
  buildRuleCandidateSummary,
  buildRuleFeedbackSummary,
  buildRuleInterviewQuestions
} from "../src/modules/ai-shortlisting/ai-features.core.js";
import { samiulPipelineInsights } from "../src/modules/ai-shortlisting/insights.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../src/utils/errors.js";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b1";
const JOB = "00000000-0000-4000-8000-0000000000a2";
const RECRUITER = "00000000-0000-4000-8000-0000000000a3";
const HIRING_MANAGER = "00000000-0000-4000-8000-0000000000a4";
const OTHER_MANAGER = "00000000-0000-4000-8000-0000000000a5";
const APPLICATION = "00000000-0000-4000-8000-0000000000a6";
const INTERVIEW = "00000000-0000-4000-8000-0000000000a7";
const DAY = 24 * 60 * 60 * 1000;

function geminiFetch(reply: unknown) {
  return vi.fn(async () => ({
    ok: true,
    json: async () => ({
      candidates: [
        { content: { parts: [{ text: JSON.stringify(reply) }] } }
      ]
    }),
    body: { cancel: async () => undefined }
  })) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.GEMINI_API_KEY;
  db.state.jobs = [
    {
      id: JOB,
      organizationId: ORG,
      title: "Backend Developer",
      hiringManagerId: HIRING_MANAGER,
      requiredSkills: ["Node.js", "PostgreSQL", "Redis"],
      preferredSkills: ["Docker"],
      experienceMin: 2,
      deletedAt: null
    }
  ];
  db.state.applications = [
    {
      id: APPLICATION,
      organizationId: ORG,
      jobId: JOB,
      status: "INTERVIEW",
      createdAt: new Date(Date.now() - 20 * DAY),
      stageSince: new Date(Date.now() - 5 * DAY),
      candidate: {
        fullName: "Secret Name",
        email: "secret@example.com",
        phone: "+8801700000000",
        headline: "Backend developer",
        summary: "Built APIs. Contact secret@example.com or +8801700000000.",
        skills: ["Node", "Postgres", "Docker"],
        experienceYears: 3
      }
    }
  ];
  db.state.interviews = [
    {
      id: INTERVIEW,
      organizationId: ORG,
      applicationId: APPLICATION,
      status: "COMPLETED",
      evaluations: [
        {
          recommendation: "HIRE",
          overallRating: 4,
          strengths: "Strong Node.js depth",
          weaknesses: "Redis untested",
          comments: "Solid overall"
        },
        {
          recommendation: "STRONG_HIRE",
          overallRating: 5,
          strengths: "Clear communicator",
          weaknesses: null,
          comments: null
        }
      ]
    }
  ];
  db.state.scores = [];
});

describe("candidate summary", () => {
  it("rule fallback without a key: facts only, labelled source=rule", async () => {
    const result = await aiFeaturesService.candidateSummary(
      ORG, RECRUITER, "RECRUITER", APPLICATION
    );
    expect(result.source).toBe("rule");
    expect(result.matchedSkills).toEqual(["Node.js", "PostgreSQL"]);
    expect(result.missingSkills).toEqual(["Redis"]);
    expect(result.summary).toContain("3 years of experience");
    expect(result.summary).toContain("Not listed on the profile: Redis");
    expect(result.summary).not.toContain("Secret Name");
    expect(result.watchPoints[0]).toContain("Redis not listed");
  });

  it("gemini path: identity never sent, summary sanitised", async () => {
    const fetchFn = geminiFetch({
      summary: "Strong backend profile with Node.js and PostgreSQL.",
      keyStrengths: ["Node.js"],
      watchPoints: ["Redis not evidenced"]
    });
    const result = await aiFeaturesService.candidateSummary(
      ORG, RECRUITER, "RECRUITER", APPLICATION,
      { gemini: { apiKey: "fake-key", fetchFn } }
    );
    expect(result.source).toBe("gemini");
    const calls = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls as [string, { body: string }][];
    const body = JSON.parse(calls[0]?.[1].body ?? "{}") as {
      contents: { parts: { text: string }[] }[];
    };
    const payload = body.contents[0]?.parts[0]?.text ?? "";
    expect(payload).not.toContain("Secret Name");
    expect(payload).not.toContain("secret@example.com");
    expect(payload).not.toContain("+8801700000000");
    expect(payload).toContain("[redacted]");
  });

  it("gemini failure falls back with source=rule_fallback", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const result = await aiFeaturesService.candidateSummary(
      ORG, RECRUITER, "RECRUITER", APPLICATION,
      { gemini: { apiKey: "fake-key", fetchFn } }
    );
    expect(result.source).toBe("rule_fallback");
    expect(result.matchedSkills).toEqual(["Node.js", "PostgreSQL"]);
  });

  it("org isolation and hiring-manager assignment are enforced", async () => {
    await expect(
      aiFeaturesService.candidateSummary(ORG_B, RECRUITER, "RECRUITER", APPLICATION)
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      aiFeaturesService.candidateSummary(ORG, OTHER_MANAGER, "HIRING_MANAGER", APPLICATION)
    ).rejects.toBeInstanceOf(ForbiddenError);
    const own = await aiFeaturesService.candidateSummary(
      ORG, HIRING_MANAGER, "HIRING_MANAGER", APPLICATION
    );
    expect(own.source).toBe("rule");
  });

  it("empty profile says insufficient data instead of fabricating", () => {
    const summary = buildRuleCandidateSummary({
      jobTitle: "Backend Developer",
      requiredSkills: [],
      preferredSkills: [],
      candidateSkills: [],
      experienceYears: null,
      headline: null
    });
    expect(summary.summary).toContain("Insufficient profile data");
    expect(summary.keyStrengths).toEqual([]);
  });
});

describe("interview questions", () => {
  it("rule templates probe missing required skills first", async () => {
    const result = await aiFeaturesService.interviewQuestions(
      ORG, RECRUITER, "RECRUITER", INTERVIEW, 4
    );
    expect(result.source).toBe("rule");
    expect(result.questions).toHaveLength(4);
    expect(result.questions[0]?.focus).toContain("Redis");
  });

  it("gemini questions are used and capped at count", async () => {
    const fetchFn = geminiFetch({
      questions: [
        { question: "Q1?", focus: "Redis", whatGoodLooksLike: "Caching depth" },
        { question: "Q2?", focus: "Node.js", whatGoodLooksLike: "API design" },
        { question: "Q3?", focus: "PostgreSQL", whatGoodLooksLike: "Indexing" }
      ]
    });
    const result = await aiFeaturesService.interviewQuestions(
      ORG, RECRUITER, "RECRUITER", INTERVIEW, 2,
      { gemini: { apiKey: "fake-key", fetchFn } }
    );
    expect(result.source).toBe("gemini");
    expect(result.questions).toHaveLength(2);
  });

  it("invalid gemini output falls back to templates", async () => {
    const fetchFn = geminiFetch({ questions: [{ question: "Only this" }] });
    const result = await aiFeaturesService.interviewQuestions(
      ORG, RECRUITER, "RECRUITER", INTERVIEW, 3,
      { gemini: { apiKey: "fake-key", fetchFn } }
    );
    expect(result.source).toBe("rule_fallback");
    expect(result.questions).toHaveLength(3);
  });

  it("pure builder always returns the requested count", () => {
    const questions = buildRuleInterviewQuestions({
      jobTitle: "Backend Developer",
      requiredSkills: [],
      preferredSkills: [],
      missingSkills: [],
      count: 8
    });
    expect(questions).toHaveLength(8);
  });
});

describe("interview feedback summary", () => {
  it("rule fallback is the evaluator consensus", async () => {
    const result = await aiFeaturesService.interviewFeedbackSummary(
      ORG, RECRUITER, "RECRUITER", INTERVIEW
    );
    expect(result.source).toBe("rule");
    expect(result.evaluationCount).toBe(2);
    expect(result.averageRating).toBe(4.5);
    expect(result.recommendation).toBe("strong_yes");
    expect(result.strengths).toContain("Strong Node.js depth");
    expect(result.concerns).toContain("Redis untested");
  });

  it("no evaluations is a conflict, not a fabricated summary", async () => {
    const interview = db.state.interviews[0];
    if (interview) interview.evaluations = [];
    await expect(
      aiFeaturesService.interviewFeedbackSummary(ORG, RECRUITER, "RECRUITER", INTERVIEW)
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("consensus mapping covers the negative side", () => {
    const summary = buildRuleFeedbackSummary([
      { recommendation: "NO_HIRE", overallRating: 2, strengths: null, weaknesses: "Gaps", comments: null },
      { recommendation: "STRONG_NO_HIRE", overallRating: 1, strengths: null, weaknesses: null, comments: null }
    ]);
    expect(summary.recommendation).toBe("no");
    expect(summary.averageRating).toBe(1.5);
  });
});

describe("samiulPipelineInsights", () => {
  const now = new Date("2026-12-27T00:00:00Z");
  const app = (
    status: string,
    ageDays: number,
    score: number | null,
    scoreStatus: string | null = score === null ? null : "scored",
    missingSkills: string[] = []
  ) => ({
    status,
    stageSince: new Date(now.getTime() - ageDays * DAY),
    score,
    scoreStatus,
    missingSkills
  });

  it("bottleneck needs sample >= 3 and skips terminal stages", () => {
    const insights = samiulPipelineInsights(
      [
        app("SCREENING", 10, 80, "scored", ["Redis"]),
        app("SCREENING", 12, 60, "scored", ["Redis", "Docker"]),
        app("SCREENING", 14, null, "insufficient_data"),
        app("INTERVIEW", 30, 90),
        app("INTERVIEW", 30, 40),
        app("REJECTED", 90, 10),
        app("REJECTED", 90, 20),
        app("REJECTED", 90, 30),
        app("APPLIED", 1, null)
      ],
      now
    );
    expect(insights.totalApplications).toBe(9);
    // INTERVIEW is older per application but sample is only 2;
    // REJECTED is terminal. SCREENING (avg 12d, n=3) is the bottleneck.
    expect(insights.bottleneck?.stage).toBe("SCREENING");
    expect(insights.bottleneck?.avgCurrentAgeDays).toBe(12);
    expect(insights.scoreDistribution.scored).toBe(7);
    expect(insights.scoreDistribution.insufficientData).toBe(1);
    expect(insights.scoreDistribution.unscored).toBe(1);
    expect(insights.scoreDistribution.avgScore).toBe(47.1);
    expect(insights.scoreDistribution.buckets).toEqual([
      { range: "0-24", count: 2 },
      { range: "25-49", count: 2 },
      { range: "50-74", count: 1 },
      { range: "75-100", count: 2 }
    ]);
    expect(insights.topMissingSkills[0]).toEqual({ skill: "Redis", count: 2 });
  });

  it("empty pipeline is honest zeros, no bottleneck", () => {
    const insights = samiulPipelineInsights([], now);
    expect(insights.totalApplications).toBe(0);
    expect(insights.bottleneck).toBeNull();
    expect(insights.scoreDistribution.avgScore).toBeNull();
  });

  it("service wires DB rows, latest score and override into insights", async () => {
    const base = db.state.applications[0];
    if (!base) throw new Error("seed missing");
    db.state.applications = [0, 1, 2].map((i) => ({
      ...base,
      id: `00000000-0000-4000-8000-0000000000c${i}`,
      status: "SCREENING",
      stageSince: new Date(Date.now() - 6 * DAY)
    }));
    db.state.scores = [
      {
        applicationId: "00000000-0000-4000-8000-0000000000c0",
        organizationId: ORG,
        jobId: JOB,
        status: "scored",
        score: 50,
        overrideScore: 80,
        missingSkills: ["Redis"],
        createdAt: new Date()
      }
    ];
    const result = await aiFeaturesService.pipelineInsights(
      ORG, RECRUITER, "RECRUITER", JOB
    );
    expect(result.source).toBe("rule");
    expect(result.totalApplications).toBe(3);
    expect(result.bottleneck?.stage).toBe("SCREENING");
    expect(result.scoreDistribution.avgScore).toBe(80);
    expect(result.topMissingSkills).toEqual([{ skill: "Redis", count: 1 }]);
    await expect(
      aiFeaturesService.pipelineInsights(ORG_B, RECRUITER, "RECRUITER", JOB)
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
