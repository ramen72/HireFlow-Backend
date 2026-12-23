import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { resolveOrganizationContext, requireOrganizationRoles } from "../../middlewares/organization.js";
import * as controller from "./offer.controller.js";
import {
  createOfferSchema,
  updateOfferSchema,
  offerParamsSchema,
  offerQuerySchema
} from "./offer.validation.js";

const router = Router();
const managers = requireOrganizationRoles("ORGANIZATION_ADMIN", "RECRUITER", "HR");
const viewers = requireOrganizationRoles(
  "ORGANIZATION_ADMIN",
  "RECRUITER",
  "HR",
  "HIRING_MANAGER"
);

router.use(authenticate);
router.post("/", resolveOrganizationContext, managers, validateBody(createOfferSchema), controller.create);
router.get("/", resolveOrganizationContext, viewers, validateQuery(offerQuerySchema), controller.list);
router.get("/:id", validateParams(offerParamsSchema), resolveOrganizationContext, viewers, controller.get);
router.patch(
  "/:id",
  validateParams(offerParamsSchema),
  resolveOrganizationContext,
  managers,
  validateBody(updateOfferSchema),
  controller.update
);
router.post(
  "/:id/send",
  validateParams(offerParamsSchema),
  resolveOrganizationContext,
  managers,
  controller.send
);
router.post(
  "/:id/withdraw",
  validateParams(offerParamsSchema),
  resolveOrganizationContext,
  managers,
  controller.withdraw
);

export default router;
