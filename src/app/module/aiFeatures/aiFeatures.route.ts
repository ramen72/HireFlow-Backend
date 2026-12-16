/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import { Router } from "express";

import { UserRole } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { AiFeaturesController } from "./aiFeatures.controller";
import {
	CandidateSummaryZodSchema,
	InsightsZodSchema,
	InterviewFeedbackZodSchema,
	InterviewQuestionsZodSchema,
	ResumeParseZodSchema,
} from "./zodSchema";

const router = Router();

// HR-side AI features: admin/manager roles only, same as ai-shortlist.
// When company/HR/interviewer roles are added to UserRole, add them here.
const hrOnly = auth(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER);

router.post(
	"/resume-parse",
	hrOnly,
	validateRequest(ResumeParseZodSchema),
	AiFeaturesController.parseResume,
);

router.post(
	"/resume-upload",
	hrOnly,
	upload.single("resume"),
	AiFeaturesController.parseResumeUpload,
);

router.post(
	"/candidate-summary",
	hrOnly,
	validateRequest(CandidateSummaryZodSchema),
	AiFeaturesController.summariseCandidate,
);

router.post(
	"/interview-questions",
	hrOnly,
	validateRequest(InterviewQuestionsZodSchema),
	AiFeaturesController.generateInterviewQuestions,
);

router.post(
	"/interview-feedback",
	hrOnly,
	validateRequest(InterviewFeedbackZodSchema),
	AiFeaturesController.summariseInterviewFeedback,
);

router.post(
	"/insights",
	hrOnly,
	validateRequest(InsightsZodSchema),
	AiFeaturesController.recruitmentInsights,
);

export const AiFeaturesRoutes = router;
