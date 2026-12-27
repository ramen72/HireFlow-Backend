import type { Prisma } from "../generated/prisma/client.js";

export interface ExperienceRecord {
  id: string;
  candidateId: string;
  company: string;
  title: string;
  location: string | null;
  startDate: Date | null;
  endDate: Date | null;
  isCurrent: boolean;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EducationRecord {
  id: string;
  candidateId: string;
  institution: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: Date | null;
  endDate: Date | null;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const MONTH_PATTERN = /^((?:19|20)\d{2})-(0[1-9]|1[0-2])$/;

export function monthStringToDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = MONTH_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month - 1, 1));
}

export function dateToMonthString(value: Date | null | undefined): string | null {
  if (!value) return null;
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function sortExperienceRecords<T extends { startDate: Date | null; isCurrent: boolean; createdAt: Date }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    const aStart = a.startDate?.getTime() ?? 0;
    const bStart = b.startDate?.getTime() ?? 0;
    if (aStart !== bStart) return bStart - aStart;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

export function sortEducationRecords<T extends { startDate: Date | null; createdAt: Date }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const aStart = a.startDate?.getTime() ?? 0;
    const bStart = b.startDate?.getTime() ?? 0;
    if (aStart !== bStart) return bStart - aStart;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

export function serializeExperience(experience: ExperienceRecord) {
  return {
    id: experience.id,
    candidateId: experience.candidateId,
    company: experience.company,
    title: experience.title,
    location: experience.location,
    startDate: dateToMonthString(experience.startDate),
    endDate: dateToMonthString(experience.endDate),
    isCurrent: experience.isCurrent,
    description: experience.description,
    createdAt: experience.createdAt.toISOString(),
    updatedAt: experience.updatedAt.toISOString()
  };
}

export function serializeEducation(education: EducationRecord) {
  return {
    id: education.id,
    candidateId: education.candidateId,
    institution: education.institution,
    degree: education.degree,
    fieldOfStudy: education.fieldOfStudy,
    startDate: dateToMonthString(education.startDate),
    endDate: dateToMonthString(education.endDate),
    description: education.description,
    createdAt: education.createdAt.toISOString(),
    updatedAt: education.updatedAt.toISOString()
  };
}

export interface ParseDraftRecord {
  id: string;
  candidateId: string;
  resumeId: string | null;
  parser: string;
  status: string;
  draft: Prisma.JsonValue;
  warnings: string[];
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  resume?: { id: string; originalName: string } | null;
}

export function serializeParseDraft(record: ParseDraftRecord) {
  return {
    id: record.id,
    candidateId: record.candidateId,
    resumeId: record.resumeId,
    parser: record.parser,
    status: record.status,
    draft: record.draft,
    warnings: record.warnings,
    resume: record.resume ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    resolvedAt: record.resolvedAt?.toISOString() ?? null
  };
}
