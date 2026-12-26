import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../config/prisma.js";
import { serializeParseDraft } from "../../utils/profile-sections.js";
import { resumeParserService } from "./resume-parser.service.js";

const PARSE_STORAGE_ERROR_MESSAGE =
  "We couldn't save resume suggestions right now. You can still attach the file and fill in your profile manually.";

const parseDraftSelect = {
  id: true,
  candidateId: true,
  resumeId: true,
  parser: true,
  status: true,
  draft: true,
  warnings: true,
  createdAt: true,
  updatedAt: true,
  resolvedAt: true,
  resume: { select: { id: true, originalName: true } }
} satisfies Prisma.ResumeParseDraftSelect;

export interface StoredParseDraftResult {
  parseDraft: ReturnType<typeof serializeParseDraft> | null;
  parseMessage: string | null;
}

/**
 * Parses an already-stored resume and persists its suggestions as a review
 * draft. Parsing is best-effort: uploads must succeed even when the file is
 * unreadable, AI is unavailable, or draft persistence fails.
 */
export async function parseAndStoreResumeDraft(
  candidateId: string,
  resume: { id: string; mimeType: string },
  buffer: Buffer
): Promise<StoredParseDraftResult> {
  let outcome;
  try {
    outcome = await resumeParserService.parse(buffer, resume.mimeType);
  } catch (error) {
    logger.warn({ error, candidateId, resumeId: resume.id }, "Resume parsing failed");
    return {
      parseDraft: null,
      parseMessage:
        "We couldn't parse this resume right now. You can still attach the file and fill in your profile manually."
    };
  }

  if (!outcome.draft) {
    return { parseDraft: null, parseMessage: outcome.message };
  }

  try {
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      await tx.resumeParseDraft.updateMany({
        where: { candidateId, status: "PENDING_REVIEW" },
        data: { status: "SUPERSEDED", resolvedAt: now }
      });
      return tx.resumeParseDraft.create({
        data: {
          candidateId,
          resumeId: resume.id,
          parser: outcome.parser,
          status: "PENDING_REVIEW",
          draft: outcome.draft as Prisma.InputJsonValue,
          warnings: outcome.warnings
        },
        select: parseDraftSelect
      });
    });
    return { parseDraft: serializeParseDraft(created), parseMessage: null };
  } catch (error) {
    logger.warn({ error, candidateId, resumeId: resume.id }, "Could not store resume parse draft");
    return { parseDraft: null, parseMessage: PARSE_STORAGE_ERROR_MESSAGE };
  }
}
