import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { hasEmbeddings } from "../../services/ai/llm.js";
import { getVectorStore } from "../../services/ai/vector-store.js";
import type { ChatViewer, StaffRole } from "./chat.access.js";
import {
  publicJobWhere,
  redactContacts,
  searchableCandidateWhere,
} from "./chat.indexer.js";

const TOP_K_JOBS = 5;
const TOP_K_CANDIDATES = 4;
const MAX_TEXT_PER_FIELD = 500;

export const RESTRICTED_CANDIDATES_TEXT =
  "Candidate profiles are not available to this user.";

const CANDIDATE_SEARCH_ROLES: StaffRole[] = [
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
];

export const canSearchCandidates = (viewer: ChatViewer) =>
  viewer.organizationRole !== null &&
  CANDIDATE_SEARCH_ROLES.includes(viewer.organizationRole);

const fmt = (date: Date) =>
  `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date)} UTC`;

const clip = (text: string) =>
  text.length > MAX_TEXT_PER_FIELD
    ? `${text.slice(0, MAX_TEXT_PER_FIELD)}...`
    : text;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "any",
  "job",
  "jobs",
  "you",
  "have",
  "with",
  "show",
  "find",
  "what",
  "which",
  "who",
  "there",
  "can",
  "how",
  "available",
  "open",
  "candidate",
  "candidates",
]);

const keywords = (query: string) =>
  query
    .toLowerCase()
    .split(/[^\p{L}\p{N}+#.]+/u)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .slice(0, 6);

async function vectorSearch(
  query: string,
  k: number,
  filter: Record<string, string>,
): Promise<string[]> {
  if (!hasEmbeddings()) return [];
  try {
    const results = await getVectorStore().similaritySearchWithScore(
      query,
      k,
      filter,
    );
    const maxDistance = env.CHAT_MAX_DISTANCE
      ? Number(env.CHAT_MAX_DISTANCE)
      : undefined;
    return results
      .filter(
        ([, distance]) => maxDistance === undefined || distance <= maxDistance,
      )
      .map(([document]) => String(document.metadata.refId));
  } catch (error) {
    logger.warn({ error }, "Chat: vector search failed, using database search");
    return [];
  }
}

/* ------------------------------- public jobs ------------------------------- */

const jobSelect = {
  id: true,
  title: true,
  slug: true,
  employmentType: true,
  workplaceType: true,
  experienceLevel: true,
  city: true,
  country: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  isSalaryDisclosed: true,
  applicationDeadline: true,
  description: true,
  requirements: true,
  organization: { select: { name: true } },
} as const;

export async function getJobsText(query: string): Promise<string> {
  const total = await prisma.job.count({ where: publicJobWhere() });
  if (!total) return "There are no open jobs right now.";

  const ids = await vectorSearch(query, TOP_K_JOBS, { type: "job" });
  let jobs = ids.length
    ? await prisma.job.findMany({
        where: { id: { in: ids }, ...publicJobWhere() },
        select: jobSelect,
      })
    : [];
  jobs.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  let note =
    "Most relevant open jobs for the question (they may not all match):";

  const words = keywords(query);
  if (!jobs.length && words.length) {
    const base = publicJobWhere();
    jobs = await prisma.job.findMany({
      where: {
        ...base,
        AND: [
          ...base.AND,
          {
            OR: words.flatMap((word) => [
              { title: { contains: word, mode: "insensitive" as const } },
              { description: { contains: word, mode: "insensitive" as const } },
              {
                requirements: { contains: word, mode: "insensitive" as const },
              },
              { city: { contains: word, mode: "insensitive" as const } },
            ]),
          },
        ],
      },
      orderBy: { publishedAt: "desc" },
      take: TOP_K_JOBS,
      select: jobSelect,
    });
    note = "Open jobs containing words from the question:";
  }
  if (!jobs.length) {
    jobs = await prisma.job.findMany({
      where: publicJobWhere(),
      orderBy: { publishedAt: "desc" },
      take: TOP_K_JOBS,
      select: jobSelect,
    });
    note = "No direct match was found. These are only the latest open jobs:";
  }

  const list = jobs.map((job, index) => {
    const salary =
      job.isSalaryDisclosed && (job.salaryMin || job.salaryMax)
        ? `${[job.salaryMin, job.salaryMax].filter(Boolean).join(" - ")} ${job.salaryCurrency} per ${job.salaryPeriod.toLowerCase()}`
        : "not disclosed";
    return [
      `Job ${index + 1}: ${job.title} at ${job.organization.name}`,
      `- Link: /jobs/${job.slug}`,
      `- Type: ${job.employmentType}, ${job.workplaceType}, ${job.experienceLevel} level`,
      `- Location: ${[job.city, job.country].filter(Boolean).join(", ") || "not listed"}`,
      `- Salary: ${salary}`,
      job.applicationDeadline
        ? `- Apply before: ${fmt(job.applicationDeadline)}`
        : "",
      job.requirements ? `- Requirements: ${clip(job.requirements)}` : "",
      job.description ? `- About: ${clip(job.description)}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

  return [`Total open jobs on the platform: ${total}.`, note, ...list].join(
    "\n\n",
  );
}

/* ------------------- candidates (organization managers) -------------------- */

export async function getCandidatesText(
  viewer: ChatViewer,
  query: string,
): Promise<string> {
  const organizationId = viewer.organizationId;
  if (!organizationId || !canSearchCandidates(viewer))
    return RESTRICTED_CANDIDATES_TEXT;

  // The organization filter is applied twice (vector index and database) for tenant isolation.
  const scope = { ...searchableCandidateWhere, organizationId };
  const select = {
    id: true,
    fullName: true,
    headline: true,
    summary: true,
    skills: true,
    experienceYears: true,
    location: true,
    applications: {
      where: { status: { not: "DELETED" as const } },
      orderBy: { createdAt: "desc" as const },
      take: 3,
      select: { status: true, job: { select: { title: true } } },
    },
  };

  const ids = await vectorSearch(query, TOP_K_CANDIDATES, {
    type: "candidate",
    organizationId,
  });
  let candidates = ids.length
    ? await prisma.candidateProfile.findMany({
        where: { ...scope, id: { in: ids } },
        select,
      })
    : [];
  candidates.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));

  const words = keywords(query);
  if (!candidates.length && words.length) {
    candidates = await prisma.candidateProfile.findMany({
      where: {
        ...scope,
        OR: words.flatMap((word) => [
          { headline: { contains: word, mode: "insensitive" as const } },
          { summary: { contains: word, mode: "insensitive" as const } },
          {
            skills: {
              hasSome: [
                word,
                word.toUpperCase(),
                word.charAt(0).toUpperCase() + word.slice(1),
              ],
            },
          },
        ]),
      },
      take: TOP_K_CANDIDATES,
      select,
    });
  }

  if (!candidates.length)
    return "No matching candidates were found in this organization.";

  return candidates
    .map((candidate, index) =>
      [
        `Candidate ${index + 1}: ${candidate.fullName}`,
        candidate.headline
          ? `- Headline: ${redactContacts(candidate.headline)}`
          : "",
        `- Skills: ${candidate.skills.join(", ") || "none listed"}`,
        candidate.experienceYears !== null
          ? `- Experience: ${candidate.experienceYears} years`
          : "",
        candidate.location ? `- Location: ${candidate.location}` : "",
        candidate.summary
          ? `- About: ${redactContacts(clip(candidate.summary))}`
          : "",
        candidate.applications.length
          ? `- Applications: ${candidate.applications.map((a) => `${a.job.title} (${a.status})`).join("; ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

/* --------------------------- the user's own data --------------------------- */

// Only what the candidate portal shows: no internal notes, ratings or evaluations.
async function getApplicantText(userId: string): Promise<string> {
  const applications = await prisma.application.findMany({
    where: { candidate: { userId }, status: { not: "DELETED" } },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      status: true,
      createdAt: true,
      job: {
        select: { title: true, organization: { select: { name: true } } },
      },
      interviews: {
        where: { status: "SCHEDULED", scheduledAt: { gte: new Date() } },
        orderBy: { scheduledAt: "asc" },
        select: {
          title: true,
          mode: true,
          scheduledAt: true,
          candidateResponse: true,
        },
      },
      offers: {
        where: { status: { not: "DRAFT" } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { status: true, expiresAt: true },
      },
    },
  });
  if (!applications.length) return "The user has no job applications yet.";

  return [
    `The user's ${applications.length} most recent applications:`,
    ...applications.map((application, index) =>
      [
        `Application ${index + 1}: ${application.job.title} at ${application.job.organization.name}`,
        `  Status: ${application.status}, applied ${fmt(application.createdAt)}`,
        ...application.interviews.map(
          (i) =>
            `  Interview: ${i.title} (${i.mode}) on ${fmt(i.scheduledAt)}, your response: ${i.candidateResponse}`,
        ),
        ...application.offers.map(
          (o) => `  Offer: ${o.status}, expires ${fmt(o.expiresAt)}`,
        ),
      ].join("\n"),
    ),
  ].join("\n");
}

async function getOrganizationText(
  userId: string,
  organizationId: string,
  role: StaffRole,
): Promise<string> {
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  const sections = [
    `Organization: ${organization.name}. The user's role: ${role}.`,
  ];
  const ownInterviewsOnly = role === "INTERVIEWER";

  const interviews = await prisma.interview.findMany({
    where: {
      organizationId,
      status: "SCHEDULED",
      scheduledAt: { gte: new Date() },
      ...(ownInterviewsOnly
        ? {
            OR: [
              { interviewerId: userId },
              { panelists: { some: { userId } } },
            ],
          }
        : {}),
    },
    orderBy: { scheduledAt: "asc" },
    take: 5,
    select: {
      title: true,
      mode: true,
      scheduledAt: true,
      application: {
        select: {
          candidate: { select: { fullName: true } },
          job: { select: { title: true } },
        },
      },
    },
  });
  sections.push(
    interviews.length
      ? `Next ${interviews.length} scheduled interviews${ownInterviewsOnly ? " assigned to the user" : ""}:\n${interviews
          .map(
            (i) =>
              `- ${fmt(i.scheduledAt)}: ${i.title} (${i.mode}) with ${i.application.candidate.fullName} for ${i.application.job.title}`,
          )
          .join("\n")}`
      : "There are no upcoming interviews.",
  );
  if (ownInterviewsOnly) return sections.join("\n\n");

  const [jobs, applications] = await Promise.all([
    prisma.job.groupBy({
      by: ["status"],
      where: { organizationId, status: { not: "DELETED" } },
      _count: { _all: true },
    }),
    prisma.application.groupBy({
      by: ["status"],
      where: { organizationId, status: { not: "DELETED" } },
      _count: { _all: true },
    }),
  ]);
  const counts = (rows: { status: string; _count: { _all: number } }[]) =>
    rows.map((row) => `${row.status}: ${row._count._all}`).join(", ") || "none";
  sections.push(
    `Jobs by status: ${counts(jobs)}`,
    `Applications by stage: ${counts(applications)}`,
  );

  if (CANDIDATE_SEARCH_ROLES.includes(role)) {
    const offers = await prisma.offer.groupBy({
      by: ["status"],
      where: { organizationId },
      _count: { _all: true },
    });
    sections.push(`Offers by status: ${counts(offers)}`);
  }
  return sections.join("\n\n");
}

export async function getUserDataText(viewer: ChatViewer): Promise<string> {
  if (!viewer.userId)
    return "The user is not logged in, so no personal data is available.";
  if (viewer.organizationId && viewer.organizationRole) {
    return getOrganizationText(
      viewer.userId,
      viewer.organizationId,
      viewer.organizationRole,
    );
  }
  return getApplicantText(viewer.userId);
}
