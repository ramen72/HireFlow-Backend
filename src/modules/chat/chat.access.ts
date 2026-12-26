import { prisma } from "../../config/prisma.js";
import type { Role } from "../../types/index.js";

export type StaffRole = "ORGANIZATION_ADMIN" | "RECRUITER" | "HR" | "HIRING_MANAGER" | "INTERVIEWER";

export interface ChatViewer {
  userId: string | null;
  /** Shown to the model: PUBLIC, CANDIDATE, or the organization role. */
  role: string;
  organizationId: string | null;
  organizationRole: StaffRole | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Same tenant rules as resolveOrganizationContext, but it never rejects the request:
 * without a valid membership the user simply gets no organization data.
 */
export async function resolveViewer(
  auth: { sub: string; role: Role } | undefined,
  requestedOrganizationId: string | undefined
): Promise<ChatViewer> {
  const viewer: ChatViewer = {
    userId: auth?.sub ?? null,
    role: auth ? auth.role : "PUBLIC",
    organizationId: null,
    organizationRole: null
  };
  if (!auth) return viewer;
  if (requestedOrganizationId && !UUID_PATTERN.test(requestedOrganizationId)) return viewer;

  const membership = await prisma.organizationMember.findFirst({
    where: {
      userId: auth.sub,
      organization: { status: "ACTIVE" },
      ...(requestedOrganizationId
        ? { organizationId: requestedOrganizationId }
        : { role: { not: "CANDIDATE" } })
    },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true, role: true }
  });

  if (membership) {
    if (membership.role !== "CANDIDATE") {
      viewer.organizationId = membership.organizationId;
      viewer.organizationRole = membership.role;
      viewer.role = membership.role;
    }
    return viewer;
  }

  if (auth.role === "SUPER_ADMIN" && requestedOrganizationId) {
    const organization = await prisma.organization.findFirst({
      where: { id: requestedOrganizationId, status: "ACTIVE" },
      select: { id: true }
    });
    if (organization) {
      viewer.organizationId = organization.id;
      viewer.organizationRole = "ORGANIZATION_ADMIN";
    }
  }
  return viewer;
}
