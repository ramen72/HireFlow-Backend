import { Router } from "express";
import { authenticate, authorizeRoles } from "../../middlewares/auth.js";
import { validateBody } from "../../middlewares/validate.js";
import * as controller from "./reminder.controller.js";
import { dispatchRemindersSchema } from "./reminder.validation.js";

const router = Router();
router.post(
  "/dispatch",
  authenticate,
  authorizeRoles("SUPER_ADMIN"),
  validateBody(dispatchRemindersSchema),
  controller.dispatch
);

export default router;
