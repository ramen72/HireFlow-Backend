-- AlterTable
ALTER TABLE "Job" ADD COLUMN "preferredSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "requiredSkills" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ApplicationAiScore" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "createdById" UUID,
    "status" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "overrideScore" DOUBLE PRECISION,
    "breakdown" JSONB NOT NULL DEFAULT '{}',
    "matchedSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "missingSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "explanation" TEXT,
    "feedback" TEXT,
    "modelVersion" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationAiScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApplicationAiScore_applicationId_createdAt_idx" ON "ApplicationAiScore"("applicationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApplicationAiScore_organizationId_jobId_createdAt_idx" ON "ApplicationAiScore"("organizationId", "jobId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ApplicationAiScore_organizationId_jobId_status_idx" ON "ApplicationAiScore"("organizationId", "jobId", "status");

-- CreateIndex
CREATE INDEX "ApplicationAiScore_createdById_idx" ON "ApplicationAiScore"("createdById");

-- AddForeignKey
ALTER TABLE "ApplicationAiScore" ADD CONSTRAINT "ApplicationAiScore_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationAiScore" ADD CONSTRAINT "ApplicationAiScore_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationAiScore" ADD CONSTRAINT "ApplicationAiScore_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationAiScore" ADD CONSTRAINT "ApplicationAiScore_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
