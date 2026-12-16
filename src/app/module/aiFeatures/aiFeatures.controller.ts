/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import type { Request, Response } from "express";
import httpStatus from "http-status";

import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AiFeaturesService } from "./aiFeatures.service";

const parseResume = catchAsync(async (req: Request, res: Response) => {
	const result = await AiFeaturesService.parseResume(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Resume parsed successfully",
		data: result,
	});
});

const summariseCandidate = catchAsync(async (req: Request, res: Response) => {
	const result = await AiFeaturesService.summariseCandidate(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Candidate summary generated successfully",
		data: result,
	});
});

const generateInterviewQuestions = catchAsync(
	async (req: Request, res: Response) => {
		const result = await AiFeaturesService.generateInterviewQuestions(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Interview questions generated successfully",
			data: result,
		});
	},
);

const summariseInterviewFeedback = catchAsync(
	async (req: Request, res: Response) => {
		const result = await AiFeaturesService.summariseInterviewFeedback(req.body);
		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: "Interview feedback summarised successfully",
			data: result,
		});
	},
);

const recruitmentInsights = catchAsync(async (req: Request, res: Response) => {
	const result = AiFeaturesService.recruitmentInsights(req.body);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Recruitment insights generated successfully",
		data: result,
	});
});

export const AiFeaturesController = {
	parseResume,
	summariseCandidate,
	generateInterviewQuestions,
	summariseInterviewFeedback,
	recruitmentInsights,
};
