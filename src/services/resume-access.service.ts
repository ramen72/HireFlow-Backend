import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../config/prisma.js";

const STAFF_ORGANIZATION_ROLES = [
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER",
  "INTERVIEWER"
] as const;

/**
 * A resume belongs to the candidate globally. An organization may only list or
 * download it when a staff member of that organization uploaded it, or when
 * the candidate attached it to an application in that organization.
 */
export function organizationVisibleResumesWhere(
  organizationId: string,
  candidateId: string
): Prisma.ResumeWhereInput {
  return {
    candidateId,
    deletedAt: null,
    OR: [
      {
        uploadedBy: {
          organizationMemberships: {
            some: {
              organizationId,
              role: { in: [...STAFF_ORGANIZATION_ROLES] }
            }
          }
        }
      },
      {
        applications: {
          some: {
            organizationId,
            candidateId,
            deletedAt: null,
            status: { not: "DELETED" }
          }
        }
      }
    ]
  };
}

export function canOrganizationAccessResume(
  organizationId: string,
  candidateId: string,
  resumeId: string
): Promise<boolean> {
  return prisma.resume
    .findFirst({
      where: {
        id: resumeId,
        ...organizationVisibleResumesWhere(organizationId, candidateId)
      },
      select: { id: true }
    })
    .then((resume) => Boolean(resume));
}
