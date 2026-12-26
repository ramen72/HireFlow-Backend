import { prisma } from "../config/prisma.js";
import { ConflictError, UnauthorizedError } from "../utils/errors.js";

interface ClaimedUser {
  id: string;
  name: string;
  email: string;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Ensures the authenticated user has their single platform-level CandidateProfile.
 * A recruiter-created profile that has not been claimed yet is attached by matching
 * email; otherwise a fresh profile is provisioned immediately (no application needed).
 */
export async function claimCandidateProfiles(userId: string): Promise<ClaimedUser> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true }
  });
  if (!user) throw new UnauthorizedError("User not found");

  const linked = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: { id: true }
  });
  if (linked) return user;

  const email = user.email.toLowerCase();
  const byEmail = await prisma.candidateProfile.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, userId: true, status: true }
  });

  if (byEmail) {
    if (byEmail.userId && byEmail.userId !== userId) {
      throw new ConflictError("Candidate profile is linked to another account");
    }
    if (byEmail.status === "DELETED") {
      throw new ConflictError("Candidate profile is no longer active");
    }
    if (!byEmail.userId) {
      await prisma.candidateProfile.updateMany({
        where: { id: byEmail.id, userId: null },
        data: { userId }
      });
    }
    return user;
  }

  try {
    await prisma.candidateProfile.create({
      data: { userId, fullName: user.name, email }
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const existing = await prisma.candidateProfile.findFirst({
      where: { OR: [{ userId }, { email: { equals: email, mode: "insensitive" } }] },
      select: { id: true }
    });
    if (!existing) throw error;
  }

  return user;
}
