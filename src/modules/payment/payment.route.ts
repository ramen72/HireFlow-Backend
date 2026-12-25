import { Router } from "express";
import * as paymentController from "./payment.controller.js";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody } from "../../middlewares/validate.js";
import {
  createCheckoutSchema,
  createPortalSchema
} from "./payment.validation.js";

const router = Router();
export const paymentWebhookRouter = Router();

// Public webhook endpoint (mounted with express.raw in app.ts)
paymentWebhookRouter.post("/", paymentController.stripeWebhook);

// Public: list active billing plans
router.get("/plans", paymentController.getPlans);

// Authenticated organization billing endpoints
router.use(authenticate);
router.get("/subscription", paymentController.getCurrentSubscription);
router.post(
  "/checkout",
  validateBody(createCheckoutSchema),
  paymentController.createCheckout
);
router.post(
  "/portal",
  validateBody(createPortalSchema),
  paymentController.createPortal
);

export default router;