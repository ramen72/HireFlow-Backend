import { prisma } from "../../config/prisma.js";
import { NotFoundError } from "../../utils/errors.js";
import { jobService } from "../job/job.service.js";

const JOB_STATUSES = ["DRAFT", "PUBLISHED", "PAUSED", "EXPIRED", "CLOSED", "ARCHIVED"] as const;
const INTERVIEW_STATUSES = ["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
const FORM_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
const PIPELINE_STAGES = [
  "APPLIED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW",
  "OFFER",
  "HIRED",
  "REJECTED",
  "WITHDRAWN"
] as const;
const FUNNEL_STAGES = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFER", "HIRED"] as const;
const TIME_STAGES = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "OFFER"] as const;

type FunnelStage = (typeof FUNNEL_STAGES)[number];
type TimeStage = (typeof TIME_STAGES)[number];

const FUNNEL_STAGE_SET = new Set<string>(FUNNEL_STAGES);
const TIME_STAGE_SET = new Set<string>(TIME_STAGES);

function zeroFilled<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

async function assertJobInOrganization(organizationId: string, jobId: string) {
  const job = await prisma.job.findFirst({
    where: { id: jobId, organizationId, status: { not: "DELETED" } },
    select: { id: true }
  });
  if (!job) throw new NotFoundError("Job not found");
}

export const dashboardService = {
  async overview(organizationId: string) {
    await jobService.expireJobs(organizationId);

    const [
      jobGroups,
      vacancyAggregate,
      candidateGroups,
      applicationGroups,
      interviewGroups,
      evaluationCount,
      formGroups
    ] = await Promise.all([
      prisma.job.groupBy({
        by: ["status"],
        where: { organizationId, status: { not: "DELETED" } },
        _count: { _all: true }
      }),
      prisma.job.aggregate({
        where: { organizationId, status: "PUBLISHED" },
        _sum: { vacancies: true }
      }),
      prisma.organizationCandidate.groupBy({
        by: ["status"],
        where: {
          organizationId,
          status: { not: "DELETED" },
          deletedAt: null,
          candidate: { status: { not: "DELETED" }, deletedAt: null }
        },
        _count: { _all: true }
      }),
      prisma.application.groupBy({
        by: ["status"],
        where: { organizationId, status: { not: "DELETED" }, deletedAt: null },
        _count: { _all: true }
      }),
      prisma.interview.groupBy({
        by: ["status"],
        where: { organizationId },
        _count: { _all: true }
      }),
      prisma.interviewEvaluation.count({ where: { organizationId } }),
      prisma.evaluationForm.groupBy({
        by: ["status"],
        where: { organizationId },
        _count: { _all: true }
      })
    ]);

    const jobsByStatus = zeroFilled(JOB_STATUSES);
    for (const row of jobGroups) {
      if (row.status !== "DELETED") jobsByStatus[row.status] = row._count._all;
    }
    const jobsTotal = Object.values(jobsByStatus).reduce((sum, count) => sum + count, 0);

    const candidatesByStatus: Record<"ACTIVE" | "ARCHIVED", number> = { ACTIVE: 0, ARCHIVED: 0 };
    for (const row of candidateGroups) {
      if (row.status !== "DELETED") candidatesByStatus[row.status] = row._count._all;
    }
    const candidatesTotal = candidatesByStatus.ACTIVE + candidatesByStatus.ARCHIVED;

    const applicationsByStatus = zeroFilled(PIPELINE_STAGES);
    for (const row of applicationGroups) {
      if (row.status !== "DELETED") applicationsByStatus[row.status] = row._count._all;
    }
    const applicationsTotal = Object.values(applicationsByStatus).reduce(
      (sum, count) => sum + count,
      0
    );
    const activeApplications =
      applicationsByStatus.APPLIED +
      applicationsByStatus.SCREENING +
      applicationsByStatus.SHORTLISTED +
      applicationsByStatus.INTERVIEW +
      applicationsByStatus.OFFER;

    const interviewsByStatus = zeroFilled(INTERVIEW_STATUSES);
    for (const row of interviewGroups) interviewsByStatus[row.status] = row._count._all;
    const interviewsTotal = Object.values(interviewsByStatus).reduce((sum, count) => sum + count, 0);

    const formsByStatus = zeroFilled(FORM_STATUSES);
    for (const row of formGroups) formsByStatus[row.status] = row._count._all;
    const formsTotal = formsByStatus.ACTIVE + formsByStatus.ARCHIVED;

    return {
      organizationId,
      generatedAt: new Date().toISOString(),
      jobs: {
        total: jobsTotal,
        draft: jobsByStatus.DRAFT,
        published: jobsByStatus.PUBLISHED,
        paused: jobsByStatus.PAUSED,
        expired: jobsByStatus.EXPIRED,
        closed: jobsByStatus.CLOSED,
        archived: jobsByStatus.ARCHIVED,
        activeVacancies: vacancyAggregate._sum.vacancies ?? 0
      },
      candidates: {
        total: candidatesTotal,
        active: candidatesByStatus.ACTIVE,
        archived: candidatesByStatus.ARCHIVED
      },
      applications: {
        total: applicationsTotal,
        active: activeApplications,
        byStatus: applicationsByStatus
      },
      interviews: {
        total: interviewsTotal,
        scheduled: interviewsByStatus.SCHEDULED,
        completed: interviewsByStatus.COMPLETED,
        cancelled: interviewsByStatus.CANCELLED,
        noShow: interviewsByStatus.NO_SHOW
      },
      evaluations: { total: evaluationCount },
      evaluationForms: {
        total: formsTotal,
        active: formsByStatus.ACTIVE,
        archived: formsByStatus.ARCHIVED
      }
    };
  },

  async funnel(organizationId: string, jobId?: string) {
    if (jobId) await assertJobInOrganization(organizationId, jobId);

    const applications = await prisma.application.findMany({
      where: {
        organizationId,
        status: { not: "DELETED" },
        deletedAt: null,
        ...(jobId ? { jobId } : {})
      },
      select: {
        status: true,
        statusHistory: {
          select: { toStatus: true },
          orderBy: { createdAt: "asc" }
        }
      }
    });

    const reached = zeroFilled(FUNNEL_STAGES);
    const currentByStatus = zeroFilled(PIPELINE_STAGES);

    for (const application of applications) {
      if (application.status !== "DELETED") currentByStatus[application.status] += 1;

      const reachedStages = new Set<FunnelStage>();
      for (const row of application.statusHistory) {
        if (FUNNEL_STAGE_SET.has(row.toStatus)) reachedStages.add(row.toStatus as FunnelStage);
      }
      if (FUNNEL_STAGE_SET.has(application.status)) {
        reachedStages.add(application.status as FunnelStage);
      }
      for (const stage of reachedStages) reached[stage] += 1;
    }

    const totalApplications = applications.length;
    return {
      filters: { jobId: jobId ?? null },
      generatedAt: new Date().toISOString(),
      totalApplications,
      stages: FUNNEL_STAGES.map((stage) => {
        const count = reached[stage];
        return {
          stage,
          count,
          conversionRate: totalApplications === 0 ? 0 : round(count / totalApplications, 4)
        };
      }),
      rejected: currentByStatus.REJECTED,
      withdrawn: currentByStatus.WITHDRAWN,
      currentByStatus
    };
  },

  async timeInStage(organizationId: string, jobId?: string) {
    if (jobId) await assertJobInOrganization(organizationId, jobId);

    const applications = await prisma.application.findMany({
      where: {
        organizationId,
        status: { not: "DELETED" },
        deletedAt: null,
        ...(jobId ? { jobId } : {})
      },
      select: {
        status: true,
        statusHistory: {
          select: { toStatus: true, createdAt: true },
          orderBy: { createdAt: "asc" }
        }
      }
    });

    const completedDurations = new Map<TimeStage, number[]>(
      TIME_STAGES.map((stage) => [stage, []])
    );
    const currentDurations = new Map<TimeStage, number[]>(
      TIME_STAGES.map((stage) => [stage, []])
    );
    const now = Date.now();

    for (const application of applications) {
      const history = application.statusHistory;
      for (let index = 0; index < history.length; index += 1) {
        const row = history[index]!;
        if (!TIME_STAGE_SET.has(row.toStatus)) continue;
        const stage = row.toStatus as TimeStage;
        const next = history[index + 1];
        if (next) {
          const elapsedMs = Math.max(0, next.createdAt.getTime() - row.createdAt.getTime());
          completedDurations.get(stage)!.push(elapsedMs / 3_600_000);
        } else if (application.status === stage) {
          const elapsedMs = Math.max(0, now - row.createdAt.getTime());
          currentDurations.get(stage)!.push(elapsedMs / 3_600_000);
        }
      }
    }

    return {
      filters: { jobId: jobId ?? null },
      generatedAt: new Date().toISOString(),
      stages: TIME_STAGES.map((stage) => {
        const completed = completedDurations.get(stage)!;
        const active = currentDurations.get(stage)!;
        return {
          stage,
          completedCount: completed.length,
          averageHours:
            completed.length === 0
              ? null
              : round(completed.reduce((sum, hours) => sum + hours, 0) / completed.length, 2),
          medianHours: completed.length === 0 ? null : round(median(completed), 2),
          currentCount: active.length,
          oldestCurrentHours: active.length === 0 ? null : round(Math.max(...active), 2)
        };
      })
    };
  }
};
