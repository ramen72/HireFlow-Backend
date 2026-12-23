import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { uploadSingleFile } from "../../middlewares/upload.js";
import * as controller from "./candidate-portal.controller.js";
import {
  portalProfileParamsSchema,
  portalResumeParamsSchema,
  portalApplicationParamsSchema,
  portalInterviewParamsSchema,
  portalOfferParamsSchema,
  portalListQuerySchema,
  portalApplicationQuerySchema,
  portalInterviewQuerySchema,
  updatePortalProfileSchema,
  createPortalApplicationSchema,
  publicApplyBySlugParamsSchema,
  publicApplyBySlugSchema,
  withdrawPortalApplicationSchema,
  respondPortalInterviewSchema
} from "./candidate-portal.validation.js";
import { candidateOfferQuerySchema, declineOfferSchema } from "../offer/offer.validation.js";
import { createRescheduleRequestSchema } from "../interview/interview.validation.js";

const publicApplyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false
});

export const publicApplyRouter = Router();
publicApplyRouter.post(
  "/jobs/:slug/apply",
  publicApplyLimiter,
  validateParams(publicApplyBySlugParamsSchema),
  validateBody(publicApplyBySlugSchema),
  controller.applyPublicBySlug
);

const router = Router();
router.use(authenticate);

router.get("/profiles", validateQuery(portalListQuerySchema), controller.listProfiles);
router.get("/profiles/:id", validateParams(portalProfileParamsSchema), controller.getProfile);
router.patch(
  "/profiles/:id",
  validateParams(portalProfileParamsSchema),
  validateBody(updatePortalProfileSchema),
  controller.updateProfile
);
router.post(
  "/profiles/:id/resumes",
  validateParams(portalProfileParamsSchema),
  uploadSingleFile("resume"),
  controller.uploadResume
);
router.get(
  "/profiles/:id/resumes/:resumeId/download",
  validateParams(portalResumeParamsSchema),
  controller.downloadResume
);

router.post(
  "/applications",
  validateBody(createPortalApplicationSchema),
  controller.apply
);
router.get(
  "/applications",
  validateQuery(portalApplicationQuerySchema),
  controller.listApplications
);
router.get(
  "/applications/:id",
  validateParams(portalApplicationParamsSchema),
  controller.getApplication
);
router.post(
  "/applications/:id/withdraw",
  validateParams(portalApplicationParamsSchema),
  validateBody(withdrawPortalApplicationSchema),
  controller.withdrawApplication
);

router.get(
  "/interviews",
  validateQuery(portalInterviewQuerySchema),
  controller.listInterviews
);
router.post(
  "/interviews/:id/respond",
  validateParams(portalInterviewParamsSchema),
  validateBody(respondPortalInterviewSchema),
  controller.respondInterview
);
router.post(
  "/interviews/:id/reschedule-requests",
  validateParams(portalInterviewParamsSchema),
  validateBody(createRescheduleRequestSchema),
  controller.requestInterviewReschedule
);

router.get("/offers", validateQuery(candidateOfferQuerySchema), controller.listOffers);
router.get("/offers/:id", validateParams(portalOfferParamsSchema), controller.getOffer);
router.post("/offers/:id/accept", validateParams(portalOfferParamsSchema), controller.acceptOffer);
router.post(
  "/offers/:id/decline",
  validateParams(portalOfferParamsSchema),
  validateBody(declineOfferSchema),
  controller.declineOffer
);

export default router;
