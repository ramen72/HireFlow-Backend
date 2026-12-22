import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import * as controller from "../controllers/auth.controller.js";
import { authenticate } from "../middlewares/auth.js";
import { validateBody, validateParams } from "../middlewares/validate.js";
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  refreshTokenSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  sessionParamsSchema
} from "../validations/auth.validation.js";

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const recoveryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

router.post("/register", authLimiter, validateBody(registerSchema), controller.register);
router.post("/login", authLimiter, validateBody(loginSchema), controller.login);
router.post("/refresh-token", validateBody(refreshTokenSchema), controller.refreshToken);
router.post("/logout", controller.logout);
router.post("/logout-all", authenticate, controller.logoutAll);
router.get("/me", authenticate, controller.me);
router.post("/forgot-password", recoveryLimiter, validateBody(forgotPasswordSchema), controller.forgotPassword);
router.post("/reset-password", recoveryLimiter, validateBody(resetPasswordSchema), controller.resetPassword);
router.post("/change-password", authenticate, validateBody(changePasswordSchema), controller.changePassword);
router.post("/verify-email", validateBody(verifyEmailSchema), controller.verifyEmail);
router.post("/resend-verification", recoveryLimiter, validateBody(resendVerificationSchema), controller.resendVerification);
router.get("/sessions", authenticate, controller.sessions);
router.delete("/sessions/:sessionId", authenticate, validateParams(sessionParamsSchema), controller.revokeSession);

export default router;
