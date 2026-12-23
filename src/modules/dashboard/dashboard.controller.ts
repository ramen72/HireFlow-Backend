import type { NextFunction, Request, Response } from "express";
import { dashboardService } from "./dashboard.service.js";
import { success } from "../../utils/response.js";

export async function overview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await dashboardService.overview(req.organizationContext!.organizationId);
    success(res, "Dashboard overview retrieved", data);
  } catch (error) { next(error); }
}

export async function funnel(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await dashboardService.funnel(
      req.organizationContext!.organizationId,
      (req.query as { jobId?: string }).jobId
    );
    success(res, "Recruitment funnel retrieved", data);
  } catch (error) { next(error); }
}

export async function timeInStage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await dashboardService.timeInStage(
      req.organizationContext!.organizationId,
      (req.query as { jobId?: string }).jobId
    );
    success(res, "Time-in-stage analytics retrieved", data);
  } catch (error) { next(error); }
}
