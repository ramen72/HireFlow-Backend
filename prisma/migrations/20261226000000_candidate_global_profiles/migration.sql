-- Candidate profiles become user-owned platform records independent of organizations.
-- Resumes become candidate-owned; organization access to a candidate is tracked through
-- OrganizationCandidate links (talent pool entries) and applications.

-- CreateTable
CREATE TABLE "OrganizationCandidate" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "candidateId" UUID NOT NULL,
    "status" "CandidateStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OrganizationCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationCandidate_organizationId_candidateId_key" ON "OrganizationCandidate"("organizationId", "candidateId");

-- CreateIndex
CREATE INDEX "OrganizationCandidate_organizationId_status_idx" ON "OrganizationCandidate"("organizationId", "status");

-- CreateIndex
CREATE INDEX "OrganizationCandidate_candidateId_idx" ON "OrganizationCandidate"("candidateId");

-- CreateIndex
CREATE INDEX "OrganizationCandidate_createdById_idx" ON "OrganizationCandidate"("createdById");

-- Backfill organization links from the previous per-organization profile rows.
INSERT INTO "OrganizationCandidate" ("id", "organizationId", "candidateId", "status", "createdById", "createdAt", "updatedAt", "deletedAt")
SELECT gen_random_uuid(), p."organizationId", p."id", p."status", NULL, p."createdAt", p."updatedAt", p."deletedAt"
FROM "CandidateProfile" p
ON CONFLICT ("organizationId", "candidateId") DO NOTHING;

-- Collapse duplicate per-organization profiles that represent the same person
-- (same normalized email or same linked user) into one global profile.
DO $$
DECLARE
  dup RECORD;
  canonical_id UUID;
BEGIN
  LOOP
    SELECT p."id", p."email", p."userId"
      INTO dup
    FROM "CandidateProfile" p
    WHERE EXISTS (
      SELECT 1
      FROM "CandidateProfile" q
      WHERE q."id" <> p."id"
        AND (
          lower(q."email") = lower(p."email")
          OR (p."userId" IS NOT NULL AND q."userId" = p."userId")
        )
    )
    ORDER BY
      (p."userId" IS NOT NULL) DESC,
      (p."status" = 'ACTIVE') DESC,
      p."createdAt" ASC,
      p."id" ASC
    LIMIT 1;

    EXIT WHEN dup IS NULL;

    SELECT q."id"
      INTO canonical_id
    FROM "CandidateProfile" q
    WHERE q."id" <> dup."id"
      AND (
        lower(q."email") = lower(dup."email")
        OR (dup."userId" IS NOT NULL AND q."userId" = dup."userId")
      )
    ORDER BY
      (q."userId" IS NOT NULL) DESC,
      (q."status" = 'ACTIVE') DESC,
      q."createdAt" ASC,
      q."id" ASC
    LIMIT 1;

    IF canonical_id IS NULL THEN
      EXIT;
    END IF;

    -- Preserve any fields that only the duplicate has.
    UPDATE "CandidateProfile" c
    SET
      "fullName" = COALESCE(NULLIF(c."fullName", ''), d."fullName"),
      "phone" = COALESCE(c."phone", d."phone"),
      "location" = COALESCE(c."location", d."location"),
      "headline" = COALESCE(c."headline", d."headline"),
      "summary" = COALESCE(c."summary", d."summary"),
      "skills" = CASE WHEN cardinality(c."skills") = 0 THEN d."skills" ELSE c."skills" END,
      "experienceYears" = COALESCE(c."experienceYears", d."experienceYears"),
      "linkedinUrl" = COALESCE(c."linkedinUrl", d."linkedinUrl"),
      "portfolioUrl" = COALESCE(c."portfolioUrl", d."portfolioUrl"),
      "userId" = COALESCE(c."userId", d."userId")
    FROM "CandidateProfile" d
    WHERE c."id" = canonical_id AND d."id" = dup."id";

    -- Move organization links to the canonical profile.
    INSERT INTO "OrganizationCandidate" ("id", "organizationId", "candidateId", "status", "createdById", "createdAt", "updatedAt", "deletedAt")
    SELECT gen_random_uuid(), l."organizationId", canonical_id, l."status", l."createdById", l."createdAt", l."updatedAt", l."deletedAt"
    FROM "OrganizationCandidate" l
    WHERE l."candidateId" = dup."id"
    ON CONFLICT ("organizationId", "candidateId") DO NOTHING;

    DELETE FROM "OrganizationCandidate" WHERE "candidateId" = dup."id";

    UPDATE "Resume" SET "candidateId" = canonical_id WHERE "candidateId" = dup."id";
    UPDATE "Offer" SET "candidateId" = canonical_id WHERE "candidateId" = dup."id";

    -- Repoint applications; exact duplicate applications (same org/job/candidate) collapse to one.
    UPDATE "Application" a
    SET "candidateId" = canonical_id
    WHERE a."candidateId" = dup."id"
      AND NOT EXISTS (
        SELECT 1
        FROM "Application" b
        WHERE b."organizationId" = a."organizationId"
          AND b."jobId" = a."jobId"
          AND b."candidateId" = canonical_id
      );

    DELETE FROM "Application" a
    WHERE a."candidateId" = dup."id";

    DELETE FROM "CandidateProfile" WHERE "id" = dup."id";
  END LOOP;
END $$;

-- Normalize emails and make the global profile active; per-organization state lives on links.
UPDATE "CandidateProfile" SET "email" = lower("email");
UPDATE "CandidateProfile" SET "status" = 'ACTIVE', "deletedAt" = NULL;

-- DropForeignKey
ALTER TABLE "CandidateProfile" DROP CONSTRAINT IF EXISTS "CandidateProfile_organizationId_fkey";
ALTER TABLE "Resume" DROP CONSTRAINT IF EXISTS "Resume_organizationId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "CandidateProfile_organizationId_status_idx";
DROP INDEX IF EXISTS "CandidateProfile_organizationId_fullName_idx";
DROP INDEX IF EXISTS "CandidateProfile_organizationId_createdAt_idx";
DROP INDEX IF EXISTS "CandidateProfile_organizationId_email_key";
DROP INDEX IF EXISTS "CandidateProfile_organizationId_userId_key";
DROP INDEX IF EXISTS "CandidateProfile_userId_idx";
DROP INDEX IF EXISTS "Resume_organizationId_candidateId_idx";

-- AlterTable
ALTER TABLE "CandidateProfile" DROP COLUMN "organizationId";
ALTER TABLE "Resume" DROP COLUMN "organizationId";

-- CreateIndex
CREATE UNIQUE INDEX "CandidateProfile_email_key" ON "CandidateProfile"("email");
CREATE UNIQUE INDEX "CandidateProfile_userId_key" ON "CandidateProfile"("userId");
CREATE INDEX "CandidateProfile_status_idx" ON "CandidateProfile"("status");
CREATE INDEX "CandidateProfile_fullName_idx" ON "CandidateProfile"("fullName");
CREATE INDEX "CandidateProfile_createdAt_idx" ON "CandidateProfile"("createdAt");

-- AddForeignKey
ALTER TABLE "OrganizationCandidate" ADD CONSTRAINT "OrganizationCandidate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganizationCandidate" ADD CONSTRAINT "OrganizationCandidate_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "CandidateProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganizationCandidate" ADD CONSTRAINT "OrganizationCandidate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
