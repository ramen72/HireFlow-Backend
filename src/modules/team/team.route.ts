import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./team.controller.js";
import { createTeamSchema, updateTeamSchema, teamParamsSchema, teamMemberParamsSchema, teamQuerySchema, teamMemberSchema } from "./team.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createTeamSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(teamQuerySchema), controller.list);
router.get("/:id", validateParams(teamParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch("/:id", validateParams(teamParamsSchema), resolveOrganizationContext, managers, validateBody(updateTeamSchema), controller.update);
router.delete("/:id", validateParams(teamParamsSchema), resolveOrganizationContext, managers, controller.remove);
router.post("/:id/members", validateParams(teamParamsSchema), resolveOrganizationContext, managers, validateBody(teamMemberSchema), controller.addMember);
router.delete("/:id/members/:memberId", validateParams(teamMemberParamsSchema), resolveOrganizationContext, managers, controller.removeMember);

export default router;
