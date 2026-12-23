import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./interview.controller.js";
import {
  createInterviewSchema,
  updateInterviewSchema,
  changeInterviewStatusSchema,
  respondRescheduleRequestSchema,
  interviewParamsSchema,
  rescheduleRequestParamsSchema,
  interviewQuerySchema
} from "./interview.validation.js";

const router = Router();
const managers = requireOrganizationRoles(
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

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createInterviewSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(interviewQuerySchema), controller.list);
router.get("/:id", validateParams(interviewParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch(
  "/:id",
  validateParams(interviewParamsSchema),
  resolveOrganizationContext,
  viewers,
  validateBody(updateInterviewSchema),
  controller.update
);
router.post(
  "/:id/status",
  validateParams(interviewParamsSchema),
  resolveOrganizationContext,
  viewers,
  validateBody(changeInterviewStatusSchema),
  controller.changeStatus
);
router.get(
  "/:id/reschedule-requests",
  validateParams(interviewParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.listRescheduleRequests
);
router.post(
  "/:id/reschedule-requests/:requestId/respond",
  validateParams(rescheduleRequestParamsSchema),
  resolveOrganizationContext,
  viewers,
  validateBody(respondRescheduleRequestSchema),
  controller.respondRescheduleRequest
);

export default router;
