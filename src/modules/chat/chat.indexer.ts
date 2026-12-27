import { createHash } from "node:crypto";
import { Document } from "@langchain/core/documents";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { getEmbeddingConfigKey, hasEmbeddings } from "../../services/ai/llm.js";
import { getVectorStore } from "../../services/ai/vector-store.js";

const INDEX_BATCH_SIZE = 20;
const MAX_DOCUMENT_CHARS = 6000;

/** Same visibility rule as GET /public/jobs. */
export const publicJobWhere = (now = new Date()) => ({
  status: "PUBLISHED" as const,
  organization: { status: "ACTIVE" as const },
  AND: [
    { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] }
  ]
});

// Candidate profiles are platform-wide; an organization may only search the
// candidates actively linked to its own talent pool.
export const searchableCandidateWhere = (organizationId: string) => ({
  status: "ACTIVE" as const,
  deletedAt: null,
  organizationLinks: {
    some: {
      organizationId,
      status: "ACTIVE" as const,
      deletedAt: null,
      organization: { status: "ACTIVE" as const }
    }
  }
});

// Free text may contain contact details; they must not be sent to the embeddings API.
export const redactContacts = (text: string) =>
  text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[phone]");

const lines = (values: Array<string | false | null | undefined>) =>
  values.filter(Boolean).join("\n").slice(0, MAX_DOCUMENT_CHARS);

function toDocument(
  id: string,
  content: string,
  metadata: { type: "job" | "candidate"; organizationId: string },
  refId = id
) {
  // Include the embedding model/dimensions so switching providers or models
  // invalidates old vectors instead of mixing incompatible embedding spaces.
  const embeddingModel = getEmbeddingConfigKey();
  const hash = createHash("sha256").update(`${embeddingModel}\n${content}`).digest("hex");
  return {
    id,
    document: new Document({
      pageContent: content,
      metadata: { ...metadata, refId, hash, embeddingModel }
    })
  };
}

// One indexed document per (candidate, organization) link; deterministic UUID
// keeps the pgvector id column valid and stable across re-index runs.
function candidateDocumentId(candidateId: string, organizationId: string): string {
  const hex = createHash("sha256").update(`${candidateId}:${organizationId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function buildDocuments() {
  const [jobs, candidates] = await Promise.all([
    prisma.job.findMany({
      where: publicJobWhere(),
      include: { organization: { select: { name: true } }, department: { select: { name: true } } }
    }),
    prisma.candidateProfile.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        organizationLinks: {
          some: {
            status: "ACTIVE",
            deletedAt: null,
            organization: { status: "ACTIVE" }
          }
        }
      },
      include: {
        organizationLinks: {
          where: {
            status: "ACTIVE",
            deletedAt: null,
            organization: { status: "ACTIVE" }
          },
          select: { organizationId: true }
        }
      }
    })
  ]);

  return [
    ...jobs.map((job) =>
      toDocument(
        job.id,
        lines([
          `Job: ${job.title}`,
          `Company: ${job.organization.name}`,
          job.department && `Department: ${job.department.name}`,
          `Type: ${job.employmentType}, ${job.workplaceType}, ${job.experienceLevel} level`,
          (job.city || job.country) && `Location: ${[job.city, job.country].filter(Boolean).join(", ")}`,
          job.description && `Description: ${job.description}`,
          job.requirements && `Requirements: ${job.requirements}`,
          job.responsibilities && `Responsibilities: ${job.responsibilities}`,
          job.qualifications && `Qualifications: ${job.qualifications}`
        ]),
        { type: "job", organizationId: job.organizationId }
      )
    ),
    // No name / email / phone here: this text is sent to the embeddings API.
    ...candidates.flatMap((candidate) => {
      const content = redactContacts(
        lines([
          "Candidate profile",
          candidate.headline && `Headline: ${candidate.headline}`,
          candidate.skills.length > 0 && `Skills: ${candidate.skills.join(", ")}`,
          candidate.experienceYears !== null && `Experience: ${candidate.experienceYears} years`,
          candidate.location && `Location: ${candidate.location}`,
          candidate.summary && `Summary: ${candidate.summary}`
        ])
      );
      return candidate.organizationLinks.map((link) =>
        toDocument(
          candidateDocumentId(candidate.id, link.organizationId),
          content,
          { type: "candidate", organizationId: link.organizationId },
          candidate.id
        )
      );
    })
  ];
}

/** Embeds only what is new or changed, and removes what is no longer searchable. */
export async function syncChatIndex() {
  const documents = await buildDocuments();
  const existing = await prisma.chatEmbedding.findMany({ select: { id: true, metadata: true } });
  const indexed = new Map(
    existing.map((row) => [row.id, (row.metadata as { hash?: string } | null)?.hash])
  );

  const currentIds = new Set(documents.map((item) => item.id));
  const staleIds = existing.map((row) => row.id).filter((id) => !currentIds.has(id));
  if (staleIds.length) {
    await prisma.chatEmbedding.deleteMany({ where: { id: { in: staleIds } } });
  }

  const changed = documents.filter((item) => indexed.get(item.id) !== item.document.metadata.hash);
  for (let i = 0; i < changed.length; i += INDEX_BATCH_SIZE) {
    const batch = changed.slice(i, i + INDEX_BATCH_SIZE);
    const ids = batch.map((item) => item.id);
    const store = getVectorStore();
    await store.delete({ ids });
    await store.addDocuments(
      batch.map((item) => item.document),
      { ids }
    );
  }

  return { indexed: changed.length, removed: staleIds.length, total: documents.length };
}

let running = false;
let queued = false;

/** Fire-and-forget helper for services: never breaks the main request. */
export function requestChatIndexSync(): void {
  if (env.NODE_ENV === "test" || !hasEmbeddings()) return;
  if (running) {
    queued = true;
    return;
  }
  running = true;
  void syncChatIndex()
    .then((result) => {
      if (result.indexed || result.removed) logger.info(result, "Chat index updated");
    })
    .catch((error) => logger.error({ error }, "Chat index sync failed"))
    .finally(() => {
      running = false;
      if (queued) {
        queued = false;
        requestChatIndexSync();
      }
    });
}
