-- AlterEnum
ALTER TYPE "JobStatus" ADD VALUE IF NOT EXISTS 'DELETED';

-- AlterTable
ALTER TABLE "Job" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Add tenant scoping to append-only job history. Backfill existing rows from their job before enforcing NOT NULL.
ALTER TABLE "JobStatusHistory" ADD COLUMN "organizationId" UUID;
UPDATE "JobStatusHistory" AS history
SET "organizationId" = job."organizationId"
FROM "Job" AS job
WHERE history."jobId" = job."id";
ALTER TABLE "JobStatusHistory" ALTER COLUMN "organizationId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "JobStatusHistory_organizationId_createdAt_idx" ON "JobStatusHistory"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "JobStatusHistory" ADD CONSTRAINT "JobStatusHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
