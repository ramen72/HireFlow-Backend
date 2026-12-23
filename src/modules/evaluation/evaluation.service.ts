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
      include: { application: { select: { id: true, jobId: true } } }
    });
    if (!interview) throw new NotFoundError("Interview not found");

    const isManager = (MANAGER_ROLES as readonly string[]).includes(role);
    if (!isManager && !(role === "INTERVIEWER" && interview.interviewerId === userId)) {
      throw new ForbiddenError("Only managers or the assigned interviewer can evaluate this interview");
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
  }
};
