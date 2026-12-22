import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./invitation.controller.js";
import {
  sendInvitationSchema, bulkInvitationSchema, acceptInvitationSchema, rejectInvitationSchema,
  invitationParamsSchema, invitationQuerySchema
} from "./invitation.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN");
const viewers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR", "HIRING_MANAGER", "INTERVIEWER");

router.post("/accept", authenticate, validateBody(acceptInvitationSchema), controller.accept);
router.post("/reject", authenticate, validateBody(rejectInvitationSchema), controller.reject);
router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(sendInvitationSchema), controller.create);
router.post("/bulk", resolveOrganizationContext, managers, validateBody(bulkInvitationSchema), controller.bulk);
router.get("/", resolveOrganizationContext, viewers, validateQuery(invitationQuerySchema), controller.list);
router.get("/:id", validateParams(invitationParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.post("/:id/resend", validateParams(invitationParamsSchema), resolveOrganizationContext, managers, controller.resend);
router.patch("/:id/cancel", validateParams(invitationParamsSchema), resolveOrganizationContext, managers, controller.cancel);

export default router;
