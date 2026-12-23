import type { NextFunction, Request, Response } from "express";
import { evaluationService } from "./evaluation.service.js";
import { success } from "../../utils/response.js";

export async function createForm(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const form = await evaluationService.createForm(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.body
    );
    success(res, "Evaluation form created", { form }, 201);
  } catch (error) { next(error); }
}

export async function listForms(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await evaluationService.listForms(
      req.organizationContext!.organizationId,
      req.query as never
    );
    success(res, "Evaluation forms retrieved", data);
  } catch (error) { next(error); }
}

export async function getForm(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const form = await evaluationService.getForm(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Evaluation form retrieved", { form });
  } catch (error) { next(error); }
}

export async function updateForm(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const form = await evaluationService.updateForm(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.body
    );
    success(res, "Evaluation form updated", { form });
  } catch (error) { next(error); }
}

export async function submitEvaluation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const evaluation = await evaluationService.submitEvaluation(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.interviewId as string,
      req.body
    );
    success(res, "Evaluation submitted", { evaluation }, 201);
  } catch (error) { next(error); }
}

export async function listEvaluations(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await evaluationService.listEvaluations(
      req.organizationContext!.organizationId,
      req.params.interviewId as string
    );
    success(res, "Evaluations retrieved", data);
  } catch (error) { next(error); }
}

export async function getEvaluation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const evaluation = await evaluationService.getEvaluation(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Evaluation retrieved", { evaluation });
  } catch (error) { next(error); }
}

export async function getEvaluationSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await evaluationService.getEvaluationSummary(
      req.organizationContext!.organizationId,
      req.params.interviewId as string
    );
    success(res, "Evaluation summary retrieved", { summary });
  } catch (error) { next(error); }
}
