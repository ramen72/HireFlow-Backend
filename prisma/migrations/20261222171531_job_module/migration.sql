CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'TEMPORARY');
CREATE TYPE "WorkplaceType" AS ENUM ('ONSITE', 'REMOTE', 'HYBRID');
CREATE TYPE "ExperienceLevel" AS ENUM ('ENTRY', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'EXECUTIVE');
CREATE TYPE "JobStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'EXPIRED', 'CLOSED', 'ARCHIVED');

CREATE TABLE "Job" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "departmentId" UUID,
  "hiringManagerId" UUID,
  "createdById" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "jobCode" TEXT NOT NULL,
  "description" TEXT,
  "responsibilities" TEXT,
  "requirements" TEXT,
  "qualifications" TEXT,
  "employmentType" "EmploymentType" NOT NULL,
  "workplaceType" "WorkplaceType" NOT NULL,
  "experienceLevel" "ExperienceLevel" NOT NULL,
  "experienceMin" INTEGER NOT NULL DEFAULT 0,
  "experienceMax" INTEGER,
  "educationLevel" TEXT,
  "vacancies" INTEGER NOT NULL DEFAULT 1,
  "country" TEXT,
  "city" TEXT,
  "address" TEXT,
  "salaryMin" DECIMAL(12,2),
  "salaryMax" DECIMAL(12,2),
  "salaryCurrency" TEXT NOT NULL DEFAULT 'USD',
  "salaryPeriod" TEXT NOT NULL DEFAULT 'YEAR',
  "isSalaryDisclosed" BOOLEAN NOT NULL DEFAULT false,
  "status" "JobStatus" NOT NULL DEFAULT 'DRAFT',
  "applicationDeadline" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Job_jobCode_key" ON "Job"("jobCode");
CREATE UNIQUE INDEX "Job_organizationId_slug_key" ON "Job"("organizationId", "slug");
CREATE INDEX "Job_organizationId_status_idx" ON "Job"("organizationId", "status");
CREATE INDEX "Job_departmentId_idx" ON "Job"("departmentId");
CREATE INDEX "Job_hiringManagerId_idx" ON "Job"("hiringManagerId");
CREATE INDEX "Job_employmentType_idx" ON "Job"("employmentType");
CREATE INDEX "Job_workplaceType_idx" ON "Job"("workplaceType");
CREATE INDEX "Job_experienceLevel_idx" ON "Job"("experienceLevel");
CREATE INDEX "Job_country_city_idx" ON "Job"("country", "city");
CREATE INDEX "Job_publishedAt_idx" ON "Job"("publishedAt");
CREATE INDEX "Job_expiresAt_idx" ON "Job"("expiresAt");
CREATE INDEX "Job_applicationDeadline_idx" ON "Job"("applicationDeadline");
ALTER TABLE "Job" ADD CONSTRAINT "Job_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Job" ADD CONSTRAINT "Job_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Job" ADD CONSTRAINT "Job_hiringManagerId_fkey" FOREIGN KEY ("hiringManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Job" ADD CONSTRAINT "Job_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "JobStatusHistory" (
  "id" UUID NOT NULL,
  "jobId" UUID NOT NULL,
  "previousStatus" "JobStatus" NOT NULL,
  "newStatus" "JobStatus" NOT NULL,
  "changedById" UUID NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "JobStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "JobStatusHistory_jobId_createdAt_idx" ON "JobStatusHistory"("jobId", "createdAt");
CREATE INDEX "JobStatusHistory_changedById_idx" ON "JobStatusHistory"("changedById");
ALTER TABLE "JobStatusHistory" ADD CONSTRAINT "JobStatusHistory_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobStatusHistory" ADD CONSTRAINT "JobStatusHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
