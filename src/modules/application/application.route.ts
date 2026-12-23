import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./application.controller.js";
import {
  createApplicationSchema,
  updateApplicationSchema,
  changeStageSchema,
  applicationParamsSchema,
  applicationQuerySchema,
  pipelineQuerySchema,
  screeningReviewSchema
} from "./application.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR");
const stageManagers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");
const organizationAdmins = requireOrganizationRoles("ORGANIZATION_ADMIN");

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createApplicationSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(applicationQuerySchema), controller.list);
router.get("/pipeline", resolveOrganizationContext, viewers, validateQuery(pipelineQuerySchema), controller.pipeline);
router.get("/:id", validateParams(applicationParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch("/:id", validateParams(applicationParamsSchema), resolveOrganizationContext, managers, validateBody(updateApplicationSchema), controller.update);
router.post("/:id/stage", validateParams(applicationParamsSchema), resolveOrganizationContext, stageManagers, validateBody(changeStageSchema), controller.changeStage);
router.get("/:id/screening", validateParams(applicationParamsSchema), resolveOrganizationContext, viewers, controller.getScreening);
router.post("/:id/screening-reviews", validateParams(applicationParamsSchema), resolveOrganizationContext, viewers, validateBody(screeningReviewSchema), controller.addScreeningReview);
router.delete("/:id", validateParams(applicationParamsSchema), resolveOrganizationContext, organizationAdmins, controller.remove);

export default router;
