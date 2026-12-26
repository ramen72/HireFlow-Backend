/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — HTTP controllers
 * Part of the HireFlow team project; please keep this credit intact.
 */
import type { NextFunction, Request, Response } from "express";
import { aiShortlistingService } from "./ai-shortlisting.service.js";
import { aiFeaturesService } from "./ai-features.service.js";
import { success } from "../../utils/response.js";

export async function run(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await aiShortlistingService.run(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.body
    );
    success(res, "AI shortlisting completed", data, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await aiShortlistingService.list(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.query as never
    );
    success(res, "AI shortlist retrieved", data);
  } catch (error) { next(error); }
}

export async function getScore(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await aiShortlistingService.getScore(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string
    );
    success(res, "AI score retrieved", data);
  } catch (error) { next(error); }
}

export async function addFeedback(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await aiShortlistingService.addFeedback(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.body
    );
    success(res, "AI score feedback recorded", data);
  } catch (error) { next(error); }
}


export async function candidateSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await aiFeaturesService.candidateSummary(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string
    );
    success(res, "AI candidate summary generated", data);
  } catch (error) { next(error); }
}

export async function interviewQuestions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await aiFeaturesService.interviewQuestions(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      (req.body as { count: number }).count
    );
    success(res, "AI interview questions generated", data);
  } catch (error) { next(error); }
}

export async function interviewFeedbackSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await aiFeaturesService.interviewFeedbackSummary(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string
    );
    success(res, "AI interview feedback summary generated", data);
  } catch (error) { next(error); }
}

export async function pipelineInsights(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await aiFeaturesService.pipelineInsights(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string
    );
    success(res, "AI pipeline insights retrieved", data);
  } catch (error) { next(error); }
}
