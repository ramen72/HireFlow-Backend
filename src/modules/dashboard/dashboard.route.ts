import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./dashboard.controller.js";
import { dashboardQuerySchema } from "./dashboard.validation.js";

const router = Router();
const viewers = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER",
  "INTERVIEWER"
);

router.use(authenticate);
router.get("/overview", resolveOrganizationContext, viewers, controller.overview);
router.get(
  "/funnel",
  resolveOrganizationContext,
  viewers,
  validateQuery(dashboardQuerySchema),
  controller.funnel
);
router.get(
  "/time-in-stage",
  resolveOrganizationContext,
  viewers,
  validateQuery(dashboardQuerySchema),
  controller.timeInStage
);

export default router;
