/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import type { Request, Response } from "express";
import httpStatus from "http-status";

import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AiShortlistService } from "./aiShortlist.service";

const rankCandidates = catchAsync(async (req: Request, res: Response) => {
	const result = await AiShortlistService.rankCandidates(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: result.aiUsed
			? "AI shortlist generated successfully"
			: "Shortlist generated successfully (rule-based, AI unavailable)",
		data: result,
	});
});

export const AiShortlistController = {
	rankCandidates,
};
