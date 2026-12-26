import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { optionalAuth } from "../../middlewares/optionalAuth.js";
import { validateBody } from "../../middlewares/validate.js";
import * as controller from "./chat.controller.js";
import { sendChatMessageSchema } from "./chat.validation.js";

const chatLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many AI requests, please slow down and try again shortly.",
    errors: [],
  },
});

const router = Router();

// Public endpoints. If the user is logged in, the answer is personalised by role.
router.post(
  "/",
  chatLimiter,
  optionalAuth,
  validateBody(sendChatMessageSchema),
  controller.streamMessage,
);
router.post(
  "/message",
  chatLimiter,
  optionalAuth,
  validateBody(sendChatMessageSchema),
  controller.sendMessage,
);

export default router;
