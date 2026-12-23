import type { NextFunction, Request, Response } from "express";
import { interviewService } from "./interview.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interview = await interviewService.create(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.body
    );
    success(res, "Interview scheduled", { interview }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await interviewService.list(
      req.organizationContext!.organizationId,
      req.query as never
    );
    success(res, "Interviews retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interview = await interviewService.get(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Interview retrieved", { interview });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interview = await interviewService.update(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.body
    );
    success(res, "Interview updated", { interview });
  } catch (error) { next(error); }
}

export async function changeStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const interview = await interviewService.changeStatus(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.organizationContext!.role,
      req.params.id as string,
      req.body
    );
    success(res, "Interview status updated", { interview });
  } catch (error) { next(error); }
}
