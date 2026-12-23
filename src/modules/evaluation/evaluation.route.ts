import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./evaluation.controller.js";
import {
  createEvaluationFormSchema,
  updateEvaluationFormSchema,
  submitEvaluationSchema,
  evaluationFormParamsSchema,
  interviewEvaluationParamsSchema,
  evaluationFormQuerySchema
} from "./evaluation.validation.js";

const formManagers = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER"
);
const viewers = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER",
  "INTERVIEWER"
);
const evaluationParamsSchema = evaluationFormParamsSchema;

export const evaluationFormRouter = Router();
evaluationFormRouter.use(authenticate);
evaluationFormRouter.post(
  "/",
  resolveOrganizationContext,
  formManagers,
  validateBody(createEvaluationFormSchema),
  controller.createForm
);
evaluationFormRouter.get(
  "/",
  resolveOrganizationContext,
  viewers,
  validateQuery(evaluationFormQuerySchema),
  controller.listForms
);
evaluationFormRouter.get(
  "/:id",
  validateParams(evaluationFormParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.getForm
);
evaluationFormRouter.patch(
  "/:id",
  validateParams(evaluationFormParamsSchema),
  resolveOrganizationContext,
  formManagers,
  validateBody(updateEvaluationFormSchema),
  controller.updateForm
);

export const interviewEvaluationRouter = Router({ mergeParams: true });
interviewEvaluationRouter.use(authenticate);
interviewEvaluationRouter.post(
  "/",
  validateParams(interviewEvaluationParamsSchema),
  resolveOrganizationContext,
  viewers,
  validateBody(submitEvaluationSchema),
  controller.submitEvaluation
);
interviewEvaluationRouter.get(
  "/",
  validateParams(interviewEvaluationParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.listEvaluations
);
interviewEvaluationRouter.get(
  "/summary",
  validateParams(interviewEvaluationParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.getEvaluationSummary
);

export const evaluationRouter = Router();
evaluationRouter.use(authenticate);
evaluationRouter.get(
  "/:id",
  validateParams(evaluationParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.getEvaluation
);
