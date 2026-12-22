import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./department.controller.js";
import { createDepartmentSchema, updateDepartmentSchema, departmentParamsSchema, departmentQuerySchema } from "./department.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createDepartmentSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(departmentQuerySchema), controller.list);
router.get("/:id", validateParams(departmentParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch("/:id", validateParams(departmentParamsSchema), resolveOrganizationContext, managers, validateBody(updateDepartmentSchema), controller.update);
router.delete("/:id", validateParams(departmentParamsSchema), resolveOrganizationContext, managers, controller.remove);
router.get("/:id/members", validateParams(departmentParamsSchema), resolveOrganizationContext, viewers, controller.members);

export default router;
