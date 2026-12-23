import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import { uploadSingleFile } from "../../middlewares/upload.js";
import * as controller from "./candidate.controller.js";
import {
  createCandidateSchema,
  updateCandidateSchema,
  candidateParamsSchema,
  resumeParamsSchema,
  candidateQuerySchema
} from "./candidate.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");
const organizationAdmins = requireOrganizationRoles("ORGANIZATION_ADMIN");

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createCandidateSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(candidateQuerySchema), controller.list);
router.get("/:id", validateParams(candidateParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch("/:id", validateParams(candidateParamsSchema), resolveOrganizationContext, managers, validateBody(updateCandidateSchema), controller.update);
router.delete("/:id", validateParams(candidateParamsSchema), resolveOrganizationContext, organizationAdmins, controller.remove);
router.post("/:id/resumes", validateParams(candidateParamsSchema), resolveOrganizationContext, managers, uploadSingleFile("resume"), controller.uploadResume);
router.get("/:id/resumes/:resumeId/download", validateParams(resumeParamsSchema), resolveOrganizationContext, viewers, controller.downloadResume);

export default router;
