import { prisma } from "../config/prisma.js";
import { UnauthorizedError } from "../utils/errors.js";

interface ClaimedUser {
  id: string;
  name: string;
  email: string;
}

/**
 * Links unowned CandidateProfile rows (created by recruiters or matching the
 * authenticated account email) to the candidate user so the candidate portal can
 * expose their profiles, applications, interviews and offers across organizations.
 */
export async function claimCandidateProfiles(userId: string): Promise<ClaimedUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true }
  });
  if (!user) throw new UnauthorizedError("User not found");

  const email = user.email.toLowerCase();
  const unlinked = await prisma.candidateProfile.findMany({
    where: {
      email: { equals: email, mode: "insensitive" },
      userId: null,
      status: { not: "DELETED" }
    },
    select: { id: true, organizationId: true }
  });

  for (const profile of unlinked) {
    const existing = await prisma.candidateProfile.findUnique({
      where: { organizationId_userId: { organizationId: profile.organizationId, userId } },
      select: { id: true }
    });
    if (!existing) {
      await prisma.candidateProfile.updateMany({
        where: { id: profile.id, userId: null },
        data: { userId }
      });
    }
  }

  return user;
}
