import { Router } from "express";
import { authenticate, authorizeRoles } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import * as controller from "./user.controller.js";
import {
  listUsersQuerySchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  userIdParamsSchema
} from "./user.validation.js";

const router = Router();
// Read access is scoped in the service: SUPER_ADMIN sees all users, ORGANIZATION_ADMIN is read-only.
const platformAdmins = authorizeRoles("SUPER_ADMIN", "ORGANIZATION_ADMIN");
const superAdmins = authorizeRoles("SUPER_ADMIN");

router.use(authenticate);

router.get("/stats", platformAdmins, controller.stats);
router.get("/", platformAdmins, validateQuery(listUsersQuerySchema), controller.list);
router.patch("/:id/role", superAdmins, validateParams(userIdParamsSchema), validateBody(updateUserRoleSchema), controller.updateRole);
router.patch("/:id/status", superAdmins, validateParams(userIdParamsSchema), validateBody(updateUserStatusSchema), controller.updateStatus);
router.delete("/:id", superAdmins, validateParams(userIdParamsSchema), controller.remove);

export default router;
