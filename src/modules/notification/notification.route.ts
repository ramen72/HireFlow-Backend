import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./notification.controller.js";
import { notificationParamsSchema, notificationQuerySchema } from "./notification.validation.js";

export const ownNotificationRouter = Router();
ownNotificationRouter.use(authenticate);
ownNotificationRouter.get("/", validateQuery(notificationQuerySchema), controller.listOwn);
ownNotificationRouter.post("/:id/read", validateParams(notificationParamsSchema), controller.markOwnRead);

const organizationNotificationRouter = Router();
const viewers = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER",
  "INTERVIEWER",
  "CANDIDATE"
);
organizationNotificationRouter.use(authenticate);
organizationNotificationRouter.get(
  "/",
  resolveOrganizationContext,
  viewers,
  validateQuery(notificationQuerySchema),
  controller.listOrganization
);
organizationNotificationRouter.post(
  "/:id/read",
  validateParams(notificationParamsSchema),
  resolveOrganizationContext,
  viewers,
  controller.markOrganizationRead
);

export default organizationNotificationRouter;
