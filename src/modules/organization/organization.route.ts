import { Router } from "express";
import { authenticate, authorizeRoles } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles, requirePlatformAdmin } from "../../middlewares/organization.js";
import * as controller from "./organization.controller.js";
import {
  createOrganizationSchema, updateOrganizationSchema, organizationParamsSchema,
  memberParamsSchema, organizationQuerySchema, updateMemberSchema
} from "./organization.validation.js";

const router = Router();
const organizationManagers = requireOrganizationRoles("ORGANIZATION_ADMIN");
const organizationAccess = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");

router.post("/", authenticate, authorizeRoles("SUPER_ADMIN", "ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER", "CANDIDATE"), validateBody(createOrganizationSchema), controller.create);
router.get("/", authenticate, validateQuery(organizationQuerySchema), controller.list);
router.get("/:id", authenticate, validateParams(organizationParamsSchema), resolveOrganizationContext, organizationAccess, controller.get);
router.patch("/:id", authenticate, validateParams(organizationParamsSchema), resolveOrganizationContext, organizationManagers, validateBody(updateOrganizationSchema), controller.update);
router.delete("/:id", authenticate, validateParams(organizationParamsSchema), resolveOrganizationContext, organizationManagers, controller.remove);
router.get("/:id/members", authenticate, validateParams(organizationParamsSchema), resolveOrganizationContext, organizationAccess, controller.members);
router.patch("/:id/members/:memberId", authenticate, validateParams(memberParamsSchema), resolveOrganizationContext, organizationManagers, validateBody(updateMemberSchema), controller.updateMember);
router.delete("/:id/members/:memberId", authenticate, validateParams(memberParamsSchema), resolveOrganizationContext, organizationManagers, controller.removeMember);
router.get("/:id/stats", authenticate, validateParams(organizationParamsSchema), resolveOrganizationContext, organizationAccess, controller.stats);

export default router;
