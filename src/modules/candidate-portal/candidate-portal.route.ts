import { Router } from "express";
import { authenticate } from "../../middlewares/auth.js";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.js";
import { uploadSingleFile } from "../../middlewares/upload.js";
import * as controller from "./candidate-portal.controller.js";
import {
  portalProfileParamsSchema,
  portalResumeParamsSchema,
  portalExperienceParamsSchema,
  portalEducationParamsSchema,
  portalParseDraftParamsSchema,
  portalApplicationParamsSchema,
  portalInterviewParamsSchema,
  portalOfferParamsSchema,
  portalListQuerySchema,
  portalApplicationQuerySchema,
  portalInterviewQuerySchema,
  updatePortalProfileSchema,
  createPortalExperienceSchema,
  updatePortalExperienceSchema,
  createPortalEducationSchema,
  updatePortalEducationSchema,
  applyPortalParseDraftSchema,
  createPortalApplicationSchema,
  withdrawPortalApplicationSchema,
  respondPortalInterviewSchema
} from "./candidate-portal.validation.js";
import { candidateOfferQuerySchema, declineOfferSchema } from "../offer/offer.validation.js";
import { createRescheduleRequestSchema } from "../interview/interview.validation.js";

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
  "/profiles/:id/experiences",
  validateParams(portalProfileParamsSchema),
  validateBody(createPortalExperienceSchema),
  controller.createExperience
);
router.patch(
  "/profiles/:id/experiences/:experienceId",
  validateParams(portalExperienceParamsSchema),
  validateBody(updatePortalExperienceSchema),
  controller.updateExperience
);
router.delete(
  "/profiles/:id/experiences/:experienceId",
  validateParams(portalExperienceParamsSchema),
  controller.deleteExperience
);
router.post(
  "/profiles/:id/education",
  validateParams(portalProfileParamsSchema),
  validateBody(createPortalEducationSchema),
  controller.createEducation
);
router.patch(
  "/profiles/:id/education/:educationId",
  validateParams(portalEducationParamsSchema),
  validateBody(updatePortalEducationSchema),
  controller.updateEducation
);
router.delete(
  "/profiles/:id/education/:educationId",
  validateParams(portalEducationParamsSchema),
  controller.deleteEducation
);
router.post(
  "/profiles/:id/parse-drafts/:draftId/apply",
  validateParams(portalParseDraftParamsSchema),
  validateBody(applyPortalParseDraftSchema),
  controller.applyParseDraft
);
router.post(
  "/profiles/:id/parse-drafts/:draftId/dismiss",
  validateParams(portalParseDraftParamsSchema),
  controller.dismissParseDraft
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
