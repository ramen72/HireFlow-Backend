/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import { Router } from "express";

import { UserRole } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { AiShortlistController } from "./aiShortlist.controller";
import { RankCandidatesZodSchema } from "./zodSchema";

const router = Router();

// HR-side feature: only admin/manager roles can rank candidates.
// When company/HR roles are added to UserRole, add them here.
router.post(
	"/rank",
	auth(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER),
	validateRequest(RankCandidatesZodSchema),
	AiShortlistController.rankCandidates,
);

export const AiShortlistRoutes = router;
