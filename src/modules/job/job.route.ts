import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./job.controller.js";
import {
  createJobSchema, updateJobSchema, jobStatusActionSchema, jobParamsSchema,
  publicJobSlugSchema, jobHistoryParamsSchema, jobQuerySchema, publicJobQuerySchema
} from "./job.validation.js";

export const publicJobRouter = Router();
publicJobRouter.get("/jobs", validateQuery(publicJobQuerySchema), controller.publicList);
publicJobRouter.get("/jobs/:slug", validateParams(publicJobSlugSchema), controller.publicGet);

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN");
const creators = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");

router.get("/statistics", authenticate, resolveOrganizationContext, viewers, controller.stats);
router.use(authenticate);
router.post("/", resolveOrganizationContext, creators, validateBody(createJobSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(jobQuerySchema), controller.list);
router.get("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, creators, validateBody(updateJobSchema), controller.update);
router.delete("/:id", validateParams(jobParamsSchema), resolveOrganizationContext, managers, controller.remove);
router.post("/:id/publish", validateParams(jobParamsSchema), resolveOrganizationContext, creators, validateBody(jobStatusActionSchema), controller.publish);
router.post("/:id/unpublish", validateParams(jobParamsSchema), resolveOrganizationContext, creators, validateBody(jobStatusActionSchema), controller.unpublish);
router.post("/:id/pause", validateParams(jobParamsSchema), resolveOrganizationContext, creators, validateBody(jobStatusActionSchema), controller.pause);
router.post("/:id/close", validateParams(jobParamsSchema), resolveOrganizationContext, managers, validateBody(jobStatusActionSchema), controller.close);
router.post("/:id/archive", validateParams(jobParamsSchema), resolveOrganizationContext, managers, validateBody(jobStatusActionSchema), controller.archive);
router.get("/:id/history", validateParams(jobHistoryParamsSchema), resolveOrganizationContext, viewers, controller.history);

export default router;
