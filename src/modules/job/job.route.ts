import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./job.controller.js";
import {
  createJobSchema,
  updateJobSchema,
  publishJobSchema,
  jobParamsSchema,
  jobQuerySchema
} from "./job.validation.js";

const router = Router();
const jobManagers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR");
const jobViewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");
const organizationAdmins = requireOrganizationRoles("ORGANIZATION_ADMIN");

router.use(authenticate);
router.post("/", resolveOrganizationContext, jobManagers, validateBody(createJobSchema), controller.create);
router.get("/", resolveOrganizationContext, jobViewers, validateQuery(jobQuerySchema), controller.list);
router.get("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, jobViewers, controller.get);
router.patch("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, jobManagers, validateBody(updateJobSchema), controller.update);
router.post("/:id/publish", validateParams(jobParamsSchema), resolveOrganizationContext, jobManagers, validateBody(publishJobSchema), controller.publish);
router.post("/:id/close", validateParams(jobParamsSchema), resolveOrganizationContext, jobManagers, controller.close);
router.delete("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, organizationAdmins, controller.remove);

export default router;
