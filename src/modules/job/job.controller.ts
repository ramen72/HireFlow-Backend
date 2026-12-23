import type { NextFunction, Request, Response } from "express";
import { jobService } from "./job.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.create(req.organizationContext!.organizationId, req.auth!.sub, req.body);
    success(res, "Job created", { job }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await jobService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Jobs retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.get(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Job retrieved", { job });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.update(req.organizationContext!.organizationId, req.params.id as string, req.body);
    success(res, "Job updated", { job });
  } catch (error) { next(error); }
}

export async function publish(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.publish(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string,
      req.body
    );
    success(res, "Job published", { job });
  } catch (error) { next(error); }
}

export async function close(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.close(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Job closed", { job });
  } catch (error) { next(error); }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await jobService.remove(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Job deleted", {});
  } catch (error) { next(error); }
}
