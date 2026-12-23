import type { NextFunction, Request, Response } from "express";
import { applicationService } from "./application.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await applicationService.create(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.body
    );
    success(res, "Application created", { application }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await applicationService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Applications retrieved", data);
  } catch (error) { next(error); }
}

export async function pipeline(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await applicationService.pipeline(
      req.organizationContext!.organizationId,
      (req.query as { jobId: string }).jobId
    );
    success(res, "Pipeline retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await applicationService.get(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Application retrieved", { application });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await applicationService.update(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.body
    );
    success(res, "Application updated", { application });
  } catch (error) { next(error); }
}

export async function changeStage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const application = await applicationService.changeStage(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.body
    );
    success(res, "Application stage updated", { application });
  } catch (error) { next(error); }
}

export async function addScreeningReview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await applicationService.addScreeningReview(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Screening review recorded", data, 201);
  } catch (error) { next(error); }
}

export async function getScreening(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await applicationService.getScreening(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Screening summary retrieved", { screening: data });
  } catch (error) { next(error); }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await applicationService.remove(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Application deleted", {});
  } catch (error) { next(error); }
}
