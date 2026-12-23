import type { Prisma } from "../../generated/prisma/client.js";
import type { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../utils/errors.js";
import type {
  createEvaluationFormSchema,
  evaluationFormQuerySchema,
  submitEvaluationSchema,
  updateEvaluationFormSchema
} from "./evaluation.validation.js";
import { EVALUATION_RECOMMENDATIONS } from "./evaluation.validation.js";

type CreateEvaluationFormInput = z.infer<typeof createEvaluationFormSchema>;
type UpdateEvaluationFormInput = z.infer<typeof updateEvaluationFormSchema>;
type EvaluationFormQuery = z.infer<typeof evaluationFormQuerySchema>;
type SubmitEvaluationInput = z.infer<typeof submitEvaluationSchema>;
type OrganizationRole =
  | "ORGANIZATION_ADMIN"
  | "RECRUITER"
  | "HR"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

const MANAGER_ROLES = ["ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER"] as const;

const evaluationInclude = {
  evaluator: { select: { id: true, name: true, email: true } },
  form: { select: { id: true, title: true } },
  scores: {
    include: {
      criterion: { select: { id: true, name: true, maxScore: true, weight: true, sortOrder: true } }
    }
  }
} satisfies Prisma.InterviewEvaluationInclude;

function criteriaCreateData(
  criteria: Array<{
    name: string;
    description?: string | undefined;
    maxScore: number;
    weight: number;
    sortOrder?: number | undefined;
  }>
) {
  return criteria.map((criterion, index) => ({
    name: criterion.name,
    description: criterion.description ?? null,
    maxScore: criterion.maxScore,
    weight: criterion.weight,
    sortOrder: criterion.sortOrder ?? index
  }));
}

async function validateFormJob(organizationId: string, jobId: string | null | undefined) {
  if (!jobId) return;
  const job = await prisma.job.findFirst({
    where: { id: jobId, organizationId },
    select: { id: true }
  });
  if (!job) throw new ConflictError("Job must belong to this organization");
}

async function findForm(organizationId: string, id: string) {
  const form = await prisma.evaluationForm.findFirst({
    where: { id, organizationId },
    include: { criteria: { orderBy: { sortOrder: "asc" } } }
  });
  if (!form) throw new NotFoundError("Evaluation form not found");
  return form;
}

export const evaluationService = {
  async createForm(organizationId: string, userId: string, input: CreateEvaluationFormInput) {
    await validateFormJob(organizationId, input.jobId);
    return prisma.evaluationForm.create({
      data: {
        organizationId,
        createdById: userId,
        title: input.title,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.jobId !== undefined ? { jobId: input.jobId } : {}),
        criteria: { create: criteriaCreateData(input.criteria) }
      },
      include: { criteria: { orderBy: { sortOrder: "asc" } } }
    });
  },

  async listForms(organizationId: string, query: EvaluationFormQuery) {
    const where: Prisma.EvaluationFormWhereInput = {
      organizationId,
      ...(query.jobId ? { jobId: query.jobId } : {}),
      ...(query.status ? { status: query.status } : {})
    };
    const [items, total] = await Promise.all([
      prisma.evaluationForm.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: "desc" },
        include: { criteria: { orderBy: { sortOrder: "asc" } } }
      }),
      prisma.evaluationForm.count({ where })
    ]);
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    };
  },

  async getForm(organizationId: string, id: string) {
    return findForm(organizationId, id);
  },

  async updateForm(organizationId: string, id: string, input: UpdateEvaluationFormInput) {
    const existing = await prisma.evaluationForm.findFirst({
      where: { id, organizationId },
      include: { _count: { select: { evaluations: true } } }
    });
    if (!existing) throw new NotFoundError("Evaluation form not found");
    if (input.jobId !== undefined) await validateFormJob(organizationId, input.jobId);
    if (input.criteria !== undefined && existing._count.evaluations > 0) {
      throw new ConflictError("Cannot replace criteria after evaluations have been submitted");
    }

    return prisma.$transaction(async (tx) => {
      const data: Prisma.EvaluationFormUncheckedUpdateInput = {};
      if (input.title !== undefined) data.title = input.title;
      if (input.description !== undefined) data.description = input.description;
      if (input.jobId !== undefined) data.jobId = input.jobId;
      if (input.status !== undefined) data.status = input.status;
      if (Object.keys(data).length > 0) {
        await tx.evaluationForm.update({ where: { id }, data });
      }
      if (input.criteria !== undefined) {
        await tx.evaluationCriterion.deleteMany({ where: { formId: id } });
        await tx.evaluationCriterion.createMany({
          data: criteriaCreateData(input.criteria).map((criterion) => ({
            ...criterion,
            formId: id
          }))
        });
      }
      return tx.evaluationForm.findUniqueOrThrow({
        where: { id },
        include: { criteria: { orderBy: { sortOrder: "asc" } } }
      });
    });
  },

  async submitEvaluation(
    organizationId: string,
    userId: string,
    role: OrganizationRole,
    interviewId: string,
    input: SubmitEvaluationInput
  ) {
    const interview = await prisma.interview.findFirst({
      where: { id: interviewId, organizationId },
      include: {
        application: { select: { id: true, jobId: true } },
        panelists: { select: { userId: true } }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");

    const isManager = (MANAGER_ROLES as readonly string[]).includes(role);
    const isAssignedInterviewer =
      role === "INTERVIEWER" &&
      (interview.interviewerId === userId ||
        interview.panelists.some((panelist) => panelist.userId === userId));
    if (!isManager && !isAssignedInterviewer) {
      throw new ForbiddenError(
        "Only managers or assigned interviewers/panelists can evaluate this interview"
      );
    }
    if (interview.status === "CANCELLED") {
      throw new ConflictError("Cannot evaluate a cancelled interview");
    }
    if (interview.status !== "COMPLETED") {
      throw new ConflictError("Interview must be completed before submitting an evaluation");
    }

    const existing = await prisma.interviewEvaluation.findFirst({
      where: { organizationId, interviewId, evaluatorId: userId },
      select: { id: true }
    });
    if (existing) throw new ConflictError("Evaluator has already submitted an evaluation for this interview");

    const form = await prisma.evaluationForm.findFirst({
      where: { id: input.formId, organizationId },
      include: { criteria: { orderBy: { sortOrder: "asc" } } }
    });
    if (!form) throw new ConflictError("Evaluation form must belong to this organization");
    if (form.status !== "ACTIVE") throw new ConflictError("Evaluation form is not active");
    if (form.jobId && form.jobId !== interview.application.jobId) {
      throw new ConflictError("Evaluation form is not assigned to this interview's job");
    }

    const criteriaById = new Map(form.criteria.map((criterion) => [criterion.id, criterion]));
    if (input.scores.length !== criteriaById.size) {
      throw new ConflictError("All form criteria must be scored exactly once");
    }
    for (const score of input.scores) {
      const criterion = criteriaById.get(score.criterionId);
      if (!criterion) throw new ConflictError("Score references a criterion outside this form");
      if (score.score > criterion.maxScore) {
        throw new ConflictError(`Score for ${criterion.name} exceeds maxScore ${criterion.maxScore}`);
      }
    }

    return prisma.$transaction(async (tx) => {
      const evaluation = await tx.interviewEvaluation.create({
        data: {
          organizationId,
          interviewId,
          formId: form.id,
          evaluatorId: userId,
          recommendation: input.recommendation,
          overallRating: input.overallRating,
          ...(input.strengths !== undefined ? { strengths: input.strengths } : {}),
          ...(input.weaknesses !== undefined ? { weaknesses: input.weaknesses } : {}),
          ...(input.comments !== undefined ? { comments: input.comments } : {}),
          scores: {
            create: input.scores.map((score) => ({
              criterionId: score.criterionId,
              score: score.score,
              ...(score.comment !== undefined ? { comment: score.comment } : {})
            }))
          }
        }
      });
      return tx.interviewEvaluation.findUniqueOrThrow({
        where: { id: evaluation.id },
        include: evaluationInclude
      });
    });
  },

  async listEvaluations(organizationId: string, interviewId: string) {
    const interview = await prisma.interview.findFirst({
      where: { id: interviewId, organizationId },
      select: { id: true }
    });
    if (!interview) throw new NotFoundError("Interview not found");
    const evaluations = await prisma.interviewEvaluation.findMany({
      where: { organizationId, interviewId },
      include: evaluationInclude,
      orderBy: { submittedAt: "asc" }
    });
    return { evaluations };
  },

  async getEvaluation(organizationId: string, id: string) {
    const evaluation = await prisma.interviewEvaluation.findFirst({
      where: { id, organizationId },
      include: {
        ...evaluationInclude,
        interview: {
          select: {
            id: true,
            applicationId: true,
            interviewerId: true,
            status: true,
            scheduledAt: true
          }
        }
      }
    });
    if (!evaluation) throw new NotFoundError("Evaluation not found");
    return evaluation;
  },

  async getEvaluationSummary(organizationId: string, interviewId: string) {
    const interview = await prisma.interview.findFirst({
      where: { id: interviewId, organizationId },
      select: {
        id: true,
        organizationId: true,
        applicationId: true,
        title: true,
        status: true,
        scheduledAt: true,
        completedAt: true,
        interviewer: { select: { id: true, name: true, email: true } },
        application: {
          select: {
            id: true,
            status: true,
            job: { select: { id: true, title: true } },
            candidate: { select: { id: true, fullName: true, email: true } }
          }
        },
        panelists: {
          orderBy: { createdAt: "asc" },
          select: {
            userId: true,
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });
    if (!interview) throw new NotFoundError("Interview not found");

    const evaluations = await prisma.interviewEvaluation.findMany({
      where: { organizationId, interviewId },
      include: {
        form: { select: { id: true, title: true } },
        scores: {
          include: {
            criterion: {
              select: {
                id: true,
                name: true,
                maxScore: true,
                weight: true,
                sortOrder: true
              }
            }
          }
        }
      },
      orderBy: { submittedAt: "asc" }
    });

    const recommendationCounts: Record<string, number> = {};
    for (const recommendation of EVALUATION_RECOMMENDATIONS) {
      recommendationCounts[recommendation] = 0;
    }
    let ratingTotal = 0;
    for (const evaluation of evaluations) {
      recommendationCounts[evaluation.recommendation] =
        (recommendationCounts[evaluation.recommendation] ?? 0) + 1;
      ratingTotal += evaluation.overallRating;
    }

    const nonZeroRecommendations = EVALUATION_RECOMMENDATIONS.filter(
      (recommendation) => (recommendationCounts[recommendation] ?? 0) > 0
    );
    let consensusRecommendation: string | null = null;
    if (nonZeroRecommendations.length > 0) {
      let highestCount = 0;
      let highestRecommendations: string[] = [];
      for (const recommendation of nonZeroRecommendations) {
        const count = recommendationCounts[recommendation] ?? 0;
        if (count > highestCount) {
          highestCount = count;
          highestRecommendations = [recommendation];
        } else if (count === highestCount) {
          highestRecommendations.push(recommendation);
        }
      }
      if (highestRecommendations.length === 1) {
        consensusRecommendation = highestRecommendations[0] ?? null;
      }
    }

    const criteriaMap = new Map<
      string,
      {
        criterionId: string;
        criterionName: string;
        formId: string;
        formTitle: string;
        maxScore: number;
        weight: number;
        sortOrder: number;
        scoreCount: number;
        scoreTotal: number;
        highestScore: number;
        lowestScore: number;
      }
    >();
    for (const evaluation of evaluations) {
      for (const score of evaluation.scores) {
        const criterion = score.criterion;
        const existing = criteriaMap.get(criterion.id);
        if (existing) {
          existing.scoreCount += 1;
          existing.scoreTotal += score.score;
          existing.highestScore = Math.max(existing.highestScore, score.score);
          existing.lowestScore = Math.min(existing.lowestScore, score.score);
        } else {
          criteriaMap.set(criterion.id, {
            criterionId: criterion.id,
            criterionName: criterion.name,
            formId: evaluation.form.id,
            formTitle: evaluation.form.title,
            maxScore: criterion.maxScore,
            weight: criterion.weight,
            sortOrder: criterion.sortOrder,
            scoreCount: 1,
            scoreTotal: score.score,
            highestScore: score.score,
            lowestScore: score.score
          });
        }
      }
    }

    const round2 = (value: number) => Math.round(value * 100) / 100;
    const criteria = Array.from(criteriaMap.values())
      .sort((a, b) => a.sortOrder - b.sortOrder || a.criterionName.localeCompare(b.criterionName))
      .map((criterion) => ({
        criterionId: criterion.criterionId,
        criterionName: criterion.criterionName,
        formId: criterion.formId,
        formTitle: criterion.formTitle,
        maxScore: criterion.maxScore,
        weight: criterion.weight,
        scoreCount: criterion.scoreCount,
        averageScore: round2(criterion.scoreTotal / criterion.scoreCount),
        highestScore: criterion.highestScore,
        lowestScore: criterion.lowestScore,
        averagePercent: round2((criterion.scoreTotal / (criterion.scoreCount * criterion.maxScore)) * 100)
      }));

    const evaluationsByEvaluator = new Map(
      evaluations.map((evaluation) => [evaluation.evaluatorId, evaluation])
    );
    const panelSource =
      interview.panelists.length > 0
        ? interview.panelists.map((panelist) => panelist.user)
        : [interview.interviewer];
    const panelMembers = panelSource.map((member) => {
      const evaluation = evaluationsByEvaluator.get(member.id);
      return {
        userId: member.id,
        user: { id: member.id, name: member.name, email: member.email },
        submitted: Boolean(evaluation),
        evaluationId: evaluation?.id ?? null,
        submittedAt: evaluation?.submittedAt.toISOString() ?? null,
        recommendation: evaluation?.recommendation ?? null
      };
    });
    const submittedPanelCount = panelMembers.filter((member) => member.submitted).length;

    return {
      interview: {
        id: interview.id,
        organizationId: interview.organizationId,
        applicationId: interview.applicationId,
        title: interview.title,
        status: interview.status,
        scheduledAt: interview.scheduledAt.toISOString(),
        completedAt: interview.completedAt?.toISOString() ?? null,
        interviewer: interview.interviewer,
        application: interview.application
      },
      evaluationCount: evaluations.length,
      averageOverallRating:
        evaluations.length > 0 ? round2(ratingTotal / evaluations.length) : null,
      recommendationCounts,
      consensusRecommendation,
      criteria,
      panel: {
        total: panelMembers.length,
        submitted: submittedPanelCount,
        pending: panelMembers.length - submittedPanelCount,
        members: panelMembers
      }
    };
  }
};
