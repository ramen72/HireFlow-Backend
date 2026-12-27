/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — routes
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Mounted at /api/v1 in app.ts because the endpoints span two resources:
 *   POST /api/v1/jobs/:id/ai-shortlist/run
 *   GET  /api/v1/jobs/:id/ai-shortlist?page&limit
 *   GET  /api/v1/jobs/:id/ai-shortlist/insights
 *   GET  /api/v1/applications/:id/ai-score
 *   POST /api/v1/applications/:id/ai-score/feedback
 *   POST /api/v1/applications/:id/ai-candidate-summary
 *   POST /api/v1/interviews/:id/ai-questions
 *   POST /api/v1/interviews/:id/ai-feedback-summary
 *
 * RBAC: ORGANIZATION_ADMIN / RECRUITER / HR, plus HIRING_MANAGER for jobs
 * assigned to them (enforced in the service, same as stage changes).
 * INTERVIEWER and CANDIDATE are blocked. Organization isolation comes from
 * the x-organization-id header via resolveOrganizationContext.
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import { ForbiddenError } from "../../utils/errors.js";
import * as controller from "./ai-shortlisting.controller.js";
import {
  aiCandidateSummarySchema,
  aiFeedbackSummarySchema,
  aiInterviewQuestionsSchema,
  aiScoreFeedbackSchema,
  aiShortlistQuerySchema,
  aiShortlistingParamsSchema,
  runAiShortlistSchema
} from "./ai-shortlisting.validation.js";

const router = Router();
const shortlisters = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER"
);

/**
 * resolveOrganizationContext falls back to req.params.id when the header is
 * absent; on these routes :id is a job/application id, never an organization
 * id, so require the header explicitly instead of failing confusingly.
 */
function requireOrganizationHeader(req: Request, _res: Response, next: NextFunction): void {
  if (!req.headers["x-organization-id"]) {
    next(new ForbiddenError("Organization context is required"));
    return;
  }
  next();
}

// authenticate is applied per-route, never router.use(): this router mounts
// at /api/v1, so a blanket middleware would also guard unrelated routes
// mounted after it (e.g. the public job board) and turn 404s into 401s.
router.post(
  "/jobs/:id/ai-shortlist/run",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateBody(runAiShortlistSchema),
  controller.run
);
router.get(
  "/jobs/:id/ai-shortlist",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateQuery(aiShortlistQuerySchema),
  controller.list
);
router.get(
  "/applications/:id/ai-score",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  controller.getScore
);
router.post(
  "/applications/:id/ai-score/feedback",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateBody(aiScoreFeedbackSchema),
  controller.addFeedback
);


// AI features (ai-features.service.ts): DB-derived by id only — the body
// carries no candidate data. Same auth/org/RBAC chain as shortlisting;
// HIRING_MANAGER assigned-job check is enforced in the service.
router.get(
  "/jobs/:id/ai-shortlist/insights",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  controller.pipelineInsights
);
router.post(
  "/applications/:id/ai-candidate-summary",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateBody(aiCandidateSummarySchema),
  controller.candidateSummary
);
router.post(
  "/interviews/:id/ai-questions",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateBody(aiInterviewQuestionsSchema),
  controller.interviewQuestions
);
router.post(
  "/interviews/:id/ai-feedback-summary",
  authenticate,
  validateParams(aiShortlistingParamsSchema),
  requireOrganizationHeader,
  resolveOrganizationContext,
  shortlisters,
  validateBody(aiFeedbackSummarySchema),
  controller.interviewFeedbackSummary
);

export default router;
