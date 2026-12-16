/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Features module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import type { Request, Response } from "express";
import httpStatus from "http-status";

import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AppError } from "../../utils/AppError";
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

const parseResumeUpload = catchAsync(async (req: Request, res: Response) => {
	const file = req.file;
	if (!file) {
		throw new AppError(httpStatus.BAD_REQUEST, "Resume file is required");
	}
	const isText =
		file.mimetype.startsWith("text/") ||
		file.originalname.toLowerCase().endsWith(".txt") ||
		file.originalname.toLowerCase().endsWith(".md");
	if (!isText) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Only .txt/.md resumes can be parsed directly for now. PDF/DOCX text extraction needs the candidate module's upload pipeline.",
		);
	}
	const result = await AiFeaturesService.parseResume({
		resumeText: file.buffer.toString("utf-8"),
	});
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Resume parsed successfully",
		data: result,
	});
});

export const AiFeaturesController = {
	parseResumeUpload,
	parseResume,
	summariseCandidate,
	generateInterviewQuestions,
	summariseInterviewFeedback,
	recruitmentInsights,
};
