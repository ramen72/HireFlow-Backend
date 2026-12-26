import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AI shortlisting tests.
 *
 * The scoring core and the Gemini enrichment are pure / fetch-injected, so
 * they are unit-tested directly. The service is tested against an in-memory
 * fake Prisma (mocked below) that honours the organization scoping in each
 * query's `where`, which exercises org isolation and the hiring-manager
 * RBAC rule without a database. No real AI call is ever made: fetch is
 * always a mock and GEMINI_API_KEY is removed unless a test sets a fake one.
 */

const db = vi.hoisted(() => {
  interface JobRow {
    id: string;
    organizationId: string;
    title: string;
    status: string;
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
    resumeId: string | null;
    candidate: {
      id: string;
      fullName: string;
      email: string;
      headline: string | null;
      summary: string | null;
      location: string | null;
      linkedinUrl: string | null;
      portfolioUrl: string | null;
      skills: string[];
      experienceYears: number | null;
    };
  }
  type ScoreRow = Record<string, unknown> & {
    id: string;
    organizationId: string;
    jobId: string;
    applicationId: string;
    createdAt: Date;
    updatedAt: Date;
  };

  const state = {
    jobs: [] as JobRow[],
    applications: [] as ApplicationRow[],
    scores: [] as ScoreRow[],
    sequence: 0
  };

  const prisma = {
    job: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; organizationId: string } }) =>
          state.jobs.find(
            (job) =>
              job.id === where.id &&
              job.organizationId === where.organizationId &&
              job.deletedAt === null
          ) ?? null
      )
    },
    application: {
      findMany: vi.fn(
        async ({
          where
        }: {
          where: {
            organizationId: string;
            jobId: string;
            status: { in: string[] };
            id?: { in: string[] };
          };
        }) =>
          state.applications.filter(
            (application) =>
              application.organizationId === where.organizationId &&
              application.jobId === where.jobId &&
              where.status.in.includes(application.status) &&
              (!where.id || where.id.in.includes(application.id))
          )
      ),
      findFirst: vi.fn(
        async ({
          where
        }: {
          where: { id: string; organizationId: string };
        }) => {
          const application = state.applications.find(
            (row) =>
              row.id === where.id && row.organizationId === where.organizationId
          );
          if (!application) return null;
          const job = state.jobs.find((row) => row.id === application.jobId);
          return {
            id: application.id,
            jobId: application.jobId,
            status: application.status,
            job: { hiringManagerId: job?.hiringManagerId ?? null }
          };
        }
      ),
      // Present only so tests can prove scoring/feedback never move a stage.
      update: vi.fn(async () => {
        throw new Error("application.update must not be called by AI shortlisting");
      })
    },
    applicationAiScore: {
      create: vi.fn(
        async ({ data }: { data: Record<string, unknown> }) => {
          state.sequence += 1;
          const row = {
            overrideScore: null,
            feedback: null,
            ...data,
            id: `score-${state.sequence}`,
            createdAt: new Date(1_700_000_000_000 + state.sequence * 1000),
            updatedAt: new Date(1_700_000_000_000 + state.sequence * 1000)
          } as unknown as ScoreRow;
          state.scores.push(row);
          return row;
        }
      ),
      findMany: vi.fn(
        async ({
          where
        }: {
          where: { organizationId: string; jobId: string };
        }) =>
          state.scores
            .filter(
              (row) =>
                row.organizationId === where.organizationId &&
                row.jobId === where.jobId
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      ),
      findFirst: vi.fn(
        async ({
          where
        }: {
          where: { organizationId: string; applicationId: string };
        }) =>
          state.scores
            .filter(
              (row) =>
                row.organizationId === where.organizationId &&
                row.applicationId === where.applicationId
            )
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ??
          null
      ),
      update: vi.fn(
        async ({
          where,
          data
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const row = state.scores.find((score) => score.id === where.id);
          if (!row) throw new Error("score row not found");
          Object.assign(row, data);
          return row;
        }
      )
    },
    $transaction: vi.fn(async (operations: Promise<unknown>[]) =>
      Promise.all(operations)
    )
  };

  return { state, prisma };
});

vi.mock("../src/config/prisma.js", () => ({ prisma: db.prisma }));

import { normalizeSkill, samiulScoreBlend } from "../src/modules/ai-shortlisting/scoring.js";
import {
  enrichScore,
  sanitizeForAi,
  type AiEnrichmentInput
} from "../src/modules/ai-shortlisting/ai-enrichment.js";
import { aiShortlistingService } from "../src/modules/ai-shortlisting/ai-shortlisting.service.js";
import { requireOrganizationRoles } from "../src/middlewares/organization.js";
import { ForbiddenError, NotFoundError } from "../src/utils/errors.js";

const ORG_A = "00000000-0000-4000-8000-0000000000a1";
const ORG_B = "00000000-0000-4000-8000-0000000000b1";
const JOB_A = "00000000-0000-4000-8000-0000000000a2";
const RECRUITER = "00000000-0000-4000-8000-0000000000a3";
const HIRING_MANAGER = "00000000-0000-4000-8000-0000000000a4";
const OTHER_MANAGER = "00000000-0000-4000-8000-0000000000a5";

const savedGeminiKey = process.env.GEMINI_API_KEY;
const savedGeminiModel = process.env.GEMINI_MODEL;

beforeEach(() => {
  vi.clearAllMocks();
  db.state.jobs = [];
  db.state.applications = [];
  db.state.scores = [];
  db.state.sequence = 0;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
});

afterEach(() => {
  if (savedGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = savedGeminiKey;
  if (savedGeminiModel === undefined) delete process.env.GEMINI_MODEL;
  else process.env.GEMINI_MODEL = savedGeminiModel;
  vi.unstubAllGlobals();
});

describe("normalizeSkill (alias normalization)", () => {
  it.each([
    ["React.js", "react"],
    ["ReactJS", "react"],
    ["Node", "node.js"],
    ["NodeJS", "node.js"],
    ["Postgres", "postgresql"],
    ["JS", "javascript"],
    ["TypeScript", "typescript"],
    ["k8s", "kubernetes"],
    ["  React (Hooks) ", "react"],
    ["React 18", "react"],
    ["machine-learning", "machine learning"],
    ["C++", "c++"],
    ["Some Obscure Tool", "some obscure tool"],
    ["", ""],
    ["   ", ""]
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeSkill(input)).toBe(expected);
  });
});

describe("samiulScoreBlend (deterministic scoring)", () => {
  it("matches skills through aliases and reports matched/missing canonically", () => {
    const result = samiulScoreBlend({
      requiredSkills: ["React", "Node.js", "PostgreSQL", "TypeScript"],
      candidateSkills: ["React.js", "Node", "Postgres"]
    });

    expect(result.status).toBe("scored");
    expect(result.reason).toBeNull();
    // Only the required component has data, so its 70 points are
    // redistributed to a 0-100 scale: 3 of 4 matched = 75.
    expect(result.score).toBe(75);
    expect(result.matchedRequiredSkills).toEqual(["react", "node.js", "postgresql"]);
    expect(result.missingRequiredSkills).toEqual(["typescript"]);
    expect(result.matchedSkills).toEqual(["react", "node.js", "postgresql"]);
    expect(result.missingSkills).toEqual(["typescript"]);
    expect(result.breakdown.required).toMatchObject({
      points: 75,
      maxPoints: 100,
      weight: 70,
      ratio: 0.75,
      total: 4
    });
    expect(result.breakdown.preferred.maxPoints).toBe(0);
    expect(result.breakdown.experienceProfile.maxPoints).toBe(0);
    expect(result.explanation.join(" ")).toContain("missing: typescript");
  });

  it("expands composite stacks on both sides (MERN)", () => {
    const candidateListsParts = samiulScoreBlend({
      requiredSkills: ["MERN"],
      candidateSkills: ["MongoDB", "Express.js", "React.js", "Node"]
    });
    expect(candidateListsParts.score).toBe(100);
    expect(candidateListsParts.matchedRequiredSkills).toEqual([
      "mongodb",
      "express",
      "react",
      "node.js"
    ]);

    const candidateListsStack = samiulScoreBlend({
      requiredSkills: ["React", "Node.js"],
      candidateSkills: ["MERN stack"]
    });
    expect(candidateListsStack.score).toBe(100);
    expect(candidateListsStack.normalizedCandidateSkills).toEqual([
      "mongodb",
      "express",
      "react",
      "node.js"
    ]);
  });

  it("blends required, preferred and experience/profile at 70/20/10", () => {
    const result = samiulScoreBlend({
      requiredSkills: ["React", "TypeScript"],
      preferredSkills: ["Docker", "Kubernetes"],
      candidateSkills: ["React", "TypeScript", "Docker"],
      minExperienceYears: 4,
      experienceYears: 4,
      profileCompleteness: 1
    });

    // 70 (all required) + 10 (half of preferred) + 10 (experience/profile).
    expect(result.score).toBe(90);
    expect(result.breakdown.required.points).toBe(70);
    expect(result.breakdown.preferred.points).toBe(10);
    expect(result.breakdown.experienceProfile.points).toBe(10);
    expect(result.matchedPreferredSkills).toEqual(["docker"]);
    expect(result.missingPreferredSkills).toEqual(["kubernetes"]);
  });

  it("scores partial experience against the job minimum, redistributing absent components", () => {
    const result = samiulScoreBlend({
      requiredSkills: ["React"],
      candidateSkills: ["React"],
      minExperienceYears: 4,
      experienceYears: 2
    });

    // Present weight is 80 (70 + 10), scaled by 1.25:
    // required 87.5/87.5, experience 6.25/12.5 -> 93.75, rounded to 94.
    expect(result.score).toBe(94);
    expect(result.breakdown.required.maxPoints).toBe(87.5);
    expect(result.breakdown.experienceProfile).toMatchObject({
      points: 6.25,
      maxPoints: 12.5,
      ratio: 0.5
    });
  });

  it("does not double-count a skill listed as both required and preferred", () => {
    const result = samiulScoreBlend({
      requiredSkills: ["React"],
      preferredSkills: ["React.js", "Docker"],
      candidateSkills: ["React"]
    });

    expect(result.breakdown.preferred.total).toBe(1);
    expect(result.missingPreferredSkills).toEqual(["docker"]);
    // Present weight 90 (70 + 20) redistributed: required 77.78, preferred 0.
    expect(result.score).toBe(78);
  });

  it("is deterministic: identical input yields an identical result", () => {
    const input = {
      requiredSkills: ["React", "Node.js"],
      preferredSkills: ["Docker"],
      candidateSkills: ["Node", "Docker", "React.js"],
      minExperienceYears: 3,
      experienceYears: 5
    };
    expect(samiulScoreBlend(input)).toEqual(samiulScoreBlend(input));
  });

  it.each([
    [
      "job lists no skills",
      { requiredSkills: [], preferredSkills: [], candidateSkills: ["React"] },
      /Job lists no required or preferred skills/
    ],
    [
      "candidate lists no skills",
      { requiredSkills: ["React"], candidateSkills: [] },
      /Candidate lists no skills/
    ],
    [
      "only blank skills on both sides",
      { requiredSkills: [" ", ""], candidateSkills: ["  "] },
      /Job lists no required or preferred skills/
    ],
    ["empty input", {}, /Job lists no required or preferred skills/]
  ])("returns insufficient_data with a null score when %s", (_label, input, reason) => {
    const result = samiulScoreBlend(input);

    expect(result.status).toBe("insufficient_data");
    expect(result.score).toBeNull();
    expect(result.reason).toMatch(reason);
    expect(result.matchedSkills).toEqual([]);
    expect(result.breakdown.required.points).toBe(0);
    expect(result.breakdown.required.maxPoints).toBe(0);
  });

  it("still lists the job's skills as missing on insufficient_data", () => {
    const result = samiulScoreBlend({
      requiredSkills: ["React", "Node.js"],
      preferredSkills: ["Docker"],
      candidateSkills: []
    });

    expect(result.status).toBe("insufficient_data");
    expect(result.missingSkills).toEqual(["react", "node.js", "docker"]);
  });

  it("legacy numeric form blends 40% rule + 60% AI and clamps to 0-100", () => {
    expect(samiulScoreBlend(80, 50)).toBe(62);
    expect(samiulScoreBlend(100, 100)).toBe(100);
    expect(samiulScoreBlend(0, 0)).toBe(0);
    expect(samiulScoreBlend(150, -20)).toBe(40);
  });
});

describe("sanitizeForAi (bias guard)", () => {
  it("strips emails, phone numbers and URLs from free text", () => {
    const cleaned = sanitizeForAi(
      "Reach me at jane.doe@example.com or +880 1712-345678, " +
        "see https://linkedin.example.com/in/jane and www.example.com/jane. " +
        "Built React apps from 2020-2023, cut load time by 40%."
    );

    expect(cleaned).not.toContain("jane.doe@example.com");
    expect(cleaned).not.toContain("1712");
    expect(cleaned).not.toContain("linkedin.example.com");
    expect(cleaned).not.toContain("www.example.com");
    // Ordinary experience evidence survives.
    expect(cleaned).toContain("Built React apps from 2020-2023");
    expect(cleaned).toContain("40%");
  });

  it("keeps only the whitelisted fields, dropping smuggled identity data", () => {
    const input = {
      candidateSkills: ["React", "react", " Node.js ", "jane@example.com"],
      experienceSummary: "5 years of React. Call 555-123-4567.",
      jobSkills: ["React", "TypeScript"],
      // Fields a caller must never be able to send to the model:
      fullName: "Jane Doe",
      email: "jane@example.com",
      phone: "+8801712345678",
      age: 31,
      gender: "female",
      photoUrl: "https://example.com/jane.png"
    };

    const sanitized = sanitizeForAi(input as unknown as AiEnrichmentInput);

    expect(Object.keys(sanitized).sort()).toEqual([
      "candidateSkills",
      "experienceSummary",
      "jobSkills"
    ]);
    expect(sanitized.candidateSkills).toEqual(["React", "Node.js"]);
    expect(sanitized.jobSkills).toEqual(["React", "TypeScript"]);
    expect(sanitized.experienceSummary).not.toContain("555-123-4567");
    expect(JSON.stringify(sanitized)).not.toContain("Jane");
    expect(JSON.stringify(sanitized)).not.toContain("female");
  });

  it("caps oversized summaries and skill lists", () => {
    const sanitized = sanitizeForAi({
      candidateSkills: Array.from({ length: 80 }, (_, index) => `skill-${index}`),
      experienceSummary: "x".repeat(5000),
      jobSkills: ["React"]
    });

    expect(sanitized.candidateSkills.length).toBeLessThanOrEqual(50);
    expect(sanitized.experienceSummary.length).toBeLessThanOrEqual(2000);
  });
});

describe("enrichScore (Gemini enrichment fallback)", () => {
  const input = {
    candidateSkills: ["React", "Node.js"],
    experienceSummary: "4 years building React and Node.js services.",
    jobSkills: ["React", "TypeScript"]
  };

  function geminiResponse(text: string, ok = true): Response {
    return {
      ok,
      status: ok ? 200 : 500,
      json: async () => ({
        candidates: [{ content: { parts: [{ text }] } }]
      }),
      body: { cancel: async () => undefined }
    } as unknown as Response;
  }

  it("returns null without an API key and never calls fetch", async () => {
    const fetchFn = vi.fn(async () => geminiResponse("{}"));

    await expect(enrichScore(input, { fetchFn })).resolves.toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("returns null when the key is blank or there is nothing to judge", async () => {
    const fetchFn = vi.fn(async () => geminiResponse("{}"));

    await expect(
      enrichScore(input, { apiKey: "   ", fetchFn })
    ).resolves.toBeNull();
    await expect(
      enrichScore(
        { candidateSkills: ["React"], experienceSummary: "", jobSkills: [] },
        { apiKey: "test-key", fetchFn }
      )
    ).resolves.toBeNull();
    await expect(
      enrichScore(
        { candidateSkills: [], experienceSummary: "", jobSkills: ["React"] },
        { apiKey: "test-key", fetchFn }
      )
    ).resolves.toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("falls back to null on network failure, non-2xx and invalid JSON", async () => {
    await expect(
      enrichScore(input, {
        apiKey: "test-key",
        fetchFn: vi.fn(async () => {
          throw new Error("network down");
        }) as never
      })
    ).resolves.toBeNull();

    await expect(
      enrichScore(input, {
        apiKey: "test-key",
        fetchFn: vi.fn(async () => geminiResponse("error", false)) as never
      })
    ).resolves.toBeNull();

    await expect(
      enrichScore(input, {
        apiKey: "test-key",
        fetchFn: vi.fn(async () => geminiResponse("not json at all")) as never
      })
    ).resolves.toBeNull();

    await expect(
      enrichScore(input, {
        apiKey: "test-key",
        fetchFn: vi.fn(async () =>
          geminiResponse(JSON.stringify({ explanation: "no score here" }))
        ) as never
      })
    ).resolves.toBeNull();
  });

  it("returns the advisory score and sends only sanitized skills data", async () => {
    const fetchFn = vi.fn(async () =>
      geminiResponse(
        JSON.stringify({
          aiScore: 82,
          explanation: "Matches React; TypeScript not evidenced; 4 years of relevant work."
        })
      )
    );

    const result = await enrichScore(
      {
        candidateSkills: ["React", "Node.js"],
        experienceSummary:
          "Jane Doe, jane@example.com, +880 1712-345678. 4 years of React.",
        jobSkills: ["React", "TypeScript"]
      },
      { apiKey: "test-key", fetchFn: fetchFn as never }
    );

    expect(result).toEqual({
      aiScore: 82,
      explanation:
        "Matches React; TypeScript not evidenced; 4 years of relevant work.",
      source: "gemini"
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [
      string,
      { headers: Record<string, string>; body: string }
    ];
    // Key travels in a header, never in the URL.
    expect(url).not.toContain("test-key");
    expect(init.headers["x-goog-api-key"]).toBe("test-key");
    expect(init.body).not.toContain("jane@example.com");
    expect(init.body).not.toContain("1712-345678");
    expect(init.body).toContain("React");
  });

  it("discards an explanation that mentions protected attributes or recommends rejection", async () => {
    for (const explanation of [
      "Strong React skills, but reject this candidate.",
      "Good match; the candidate is female with solid React experience.",
      "Not suitable for the role despite matching skills."
    ]) {
      await expect(
        enrichScore(input, {
          apiKey: "test-key",
          fetchFn: vi.fn(async () =>
            geminiResponse(JSON.stringify({ aiScore: 90, explanation }))
          ) as never
        })
      ).resolves.toBeNull();
    }
  });

  it("clamps an out-of-range model score to 0-100", async () => {
    const result = await enrichScore(input, {
      apiKey: "test-key",
      fetchFn: vi.fn(async () =>
        geminiResponse(
          JSON.stringify({ aiScore: 140, explanation: "Matches React well." })
        )
      ) as never
    });

    expect(result?.aiScore).toBe(100);
  });
});

describe("aiShortlistingService (org isolation, RBAC, persistence)", () => {
  function seedJob(overrides: Partial<(typeof db.state.jobs)[number]> = {}) {
    const job = {
      id: JOB_A,
      organizationId: ORG_A,
      title: "Frontend Engineer",
      status: "PUBLISHED",
      hiringManagerId: HIRING_MANAGER,
      requiredSkills: ["React", "Node.js"],
      preferredSkills: ["Docker"],
      experienceMin: 0,
      deletedAt: null,
      ...overrides
    };
    db.state.jobs.push(job);
    return job;
  }

  function seedApplication(
    id: string,
    candidate: Partial<(typeof db.state.applications)[number]["candidate"]>,
    overrides: Partial<(typeof db.state.applications)[number]> = {}
  ) {
    const application = {
      id,
      organizationId: ORG_A,
      jobId: JOB_A,
      status: "APPLIED",
      createdAt: new Date(1_700_000_000_000),
      resumeId: null,
      ...overrides,
      candidate: {
        id: `${id}-candidate`,
        fullName: "Candidate",
        email: "candidate@example.com",
        headline: null,
        summary: null,
        location: null,
        linkedinUrl: null,
        portfolioUrl: null,
        skills: [],
        experienceYears: null,
        ...candidate
      }
    };
    db.state.applications.push(application);
    return application;
  }

  it("runs rule-only scoring with no Gemini key, ranks, and persists append-only rows", async () => {
    seedJob();
    seedApplication(
      "app-strong",
      {
        skills: ["React.js", "Node", "Docker"],
        headline: "Frontend engineer",
        summary: "Ships React apps.",
        location: "Dhaka",
        linkedinUrl: "https://linkedin.example.com/in/x",
        portfolioUrl: "https://example.com",
        experienceYears: 4
      },
      { resumeId: "resume-1", createdAt: new Date(1_700_000_100_000) }
    );
    seedApplication("app-partial", { skills: ["React"] });
    seedApplication("app-empty", { skills: [] });

    const result = await aiShortlistingService.run(
      ORG_A,
      RECRUITER,
      "RECRUITER",
      JOB_A,
      {}
    );

    expect(result).toMatchObject({
      jobId: JOB_A,
      modelVersion: "samiulScoreBlend-v1",
      total: 3,
      scored: 2,
      insufficientData: 1
    });

    const [strong, partial, empty] = result.items;
    // 70 required + 20 preferred + 10 complete profile.
    expect(strong).toMatchObject({ rank: 1 });
    expect(strong?.aiScore).toMatchObject({
      status: "scored",
      score: 100,
      effectiveScore: 100,
      source: "rule",
      matchedSkills: ["react", "node.js", "docker"],
      missingSkills: []
    });
    // Half the required skills, no preferred, empty profile: 35 + 0 + 0.
    expect(partial).toMatchObject({ rank: 2 });
    expect(partial?.aiScore).toMatchObject({ status: "scored", score: 35 });
    // No skills: honest insufficient_data, null score, unranked, last.
    expect(empty).toMatchObject({ rank: null });
    expect(empty?.aiScore).toMatchObject({
      status: "insufficient_data",
      score: null,
      effectiveScore: null
    });

    // One persisted row per application, all scoped to the caller's org/job.
    expect(db.state.scores).toHaveLength(3);
    for (const row of db.state.scores) {
      expect(row.organizationId).toBe(ORG_A);
      expect(row.jobId).toBe(JOB_A);
      expect(row.modelVersion).toBe("samiulScoreBlend-v1");
      expect(row.createdById).toBe(RECRUITER);
    }
    // Scoring never moves an application stage (no auto-reject, ever).
    expect(db.prisma.application.update).not.toHaveBeenCalled();
  });

  it("hides another organization's job and applications (org isolation)", async () => {
    seedJob();
    seedApplication("app-1", { skills: ["React"] });

    await expect(
      aiShortlistingService.run(ORG_B, RECRUITER, "RECRUITER", JOB_A, {})
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      aiShortlistingService.list(ORG_B, RECRUITER, "RECRUITER", JOB_A, {
        page: 1,
        limit: 20
      })
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      aiShortlistingService.getScore(ORG_B, RECRUITER, "RECRUITER", "app-1")
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      aiShortlistingService.addFeedback(ORG_B, RECRUITER, "RECRUITER", "app-1", {
        feedback: "cross-org attempt"
      })
    ).rejects.toBeInstanceOf(NotFoundError);

    // The job lookup itself is organization-scoped, not just id-scoped.
    expect(db.prisma.job.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: JOB_A, organizationId: ORG_B })
      })
    );
    expect(db.state.scores).toHaveLength(0);
  });

  it("rejects a run naming an application outside this job/org", async () => {
    seedJob();
    seedApplication("app-1", { skills: ["React"] });
    seedApplication(
      "app-foreign",
      { skills: ["React"] },
      { organizationId: ORG_B }
    );

    await expect(
      aiShortlistingService.run(ORG_A, RECRUITER, "RECRUITER", JOB_A, {
        applicationIds: ["app-1", "app-foreign"]
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(db.state.scores).toHaveLength(0);
  });

  it("allows a hiring manager only on jobs assigned to them", async () => {
    seedJob();
    seedApplication("app-1", { skills: ["React", "Node.js", "Docker"] });

    await expect(
      aiShortlistingService.run(ORG_A, OTHER_MANAGER, "HIRING_MANAGER", JOB_A, {})
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      aiShortlistingService.list(ORG_A, OTHER_MANAGER, "HIRING_MANAGER", JOB_A, {
        page: 1,
        limit: 20
      })
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      aiShortlistingService.getScore(ORG_A, OTHER_MANAGER, "HIRING_MANAGER", "app-1")
    ).rejects.toBeInstanceOf(ForbiddenError);

    const board = await aiShortlistingService.list(
      ORG_A,
      HIRING_MANAGER,
      "HIRING_MANAGER",
      JOB_A,
      { page: 1, limit: 20 }
    );
    expect(board.items).toHaveLength(1);
    expect(board.items[0]?.aiScore).toBeNull();
  });

  it("stores feedback/override on the latest row without touching the stage", async () => {
    seedJob();
    seedApplication("app-1", { skills: ["React"] });
    await aiShortlistingService.run(ORG_A, RECRUITER, "RECRUITER", JOB_A, {});

    const updated = await aiShortlistingService.addFeedback(
      ORG_A,
      RECRUITER,
      "RECRUITER",
      "app-1",
      { feedback: "Strong portfolio, score understates fit.", overrideScore: 80 }
    );

    expect(updated.aiScore).toMatchObject({
      score: 35,
      overrideScore: 80,
      effectiveScore: 80,
      feedback: "Strong portfolio, score understates fit."
    });

    const fetched = await aiShortlistingService.getScore(
      ORG_A,
      RECRUITER,
      "RECRUITER",
      "app-1"
    );
    expect(fetched.aiScore?.effectiveScore).toBe(80);
    expect(db.prisma.application.update).not.toHaveBeenCalled();
  });
});

describe("requireOrganizationRoles (route RBAC for the shortlist board)", () => {
  const shortlisters = requireOrganizationRoles(
    "ORGANIZATION_ADMIN",
    "RECRUITER",
    "HR",
    "HIRING_MANAGER"
  );

  function invoke(role: string) {
    const next = vi.fn();
    const req = { organizationContext: { organizationId: ORG_A, role } };
    shortlisters(req as never, {} as never, next);
    return next;
  }

  it.each(["ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER"])(
    "allows %s",
    (role) => {
      expect(invoke(role)).toHaveBeenCalledWith();
    }
  );

  it.each(["INTERVIEWER", "CANDIDATE"])("blocks %s with 403", (role) => {
    const next = invoke(role);
    expect(next).toHaveBeenCalledTimes(1);
    const error = next.mock.calls[0]?.[0] as ForbiddenError;
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error.statusCode).toBe(403);
  });

  it("blocks a request with no organization context", () => {
    const next = vi.fn();
    shortlisters({} as never, {} as never, next);
    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(ForbiddenError);
  });
});
