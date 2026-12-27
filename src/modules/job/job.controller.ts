import type { NextFunction, Request, Response } from "express";
import { jobService } from "./job.service.js";
import type { CreateJobInput, UpdateJobInput } from "./job.validation.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    // req.body is the parsed createJobSchema output (validateBody ran first):
    // skills are trimmed/deduped and any body organizationId has been
    // stripped, so the context organization is the only tenant source.
    const job = await jobService.create(req.organizationContext!.organizationId, req.auth!.sub, req.body as CreateJobInput);
    success(res, "Job created", { job }, 201);
  } catch (error) { next(error); }
}
export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await jobService.list(req.organizationContext!.organizationId, req.query as unknown as Record<string, unknown>);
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
    const job = await jobService.update(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, req.body as UpdateJobInput);
    success(res, "Job updated", { job });
  } catch (error) { next(error); }
}
export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await jobService.remove(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.auth!.sub
    );
    success(res, "Job deleted", {});
  } catch (error) { next(error); }
}
export async function publish(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.changeStatus(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, "PUBLISHED", req.body.reason, req.body.expiresAt);
    success(res, "Job published", { job });
  } catch (error) { next(error); }
}
export async function unpublish(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.changeStatus(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, "DRAFT", req.body.reason);
    success(res, "Job unpublished", { job });
  } catch (error) { next(error); }
}
export async function pause(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.changeStatus(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, "PAUSED", req.body.reason);
    success(res, "Job paused", { job });
  } catch (error) { next(error); }
}
export async function close(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.changeStatus(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, "CLOSED", req.body.reason);
    success(res, "Job closed", { job });
  } catch (error) { next(error); }
}
export async function archive(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.changeStatus(req.organizationContext!.organizationId, req.params.id as string, req.auth!.sub, "ARCHIVED", req.body.reason);
    success(res, "Job archived", { job });
  } catch (error) { next(error); }
}
export async function history(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const items = await jobService.history(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Job status history retrieved", { history: items });
  } catch (error) { next(error); }
}
export async function stats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await jobService.stats(req.organizationContext!.organizationId);
    success(res, "Job statistics retrieved", data);
  } catch (error) { next(error); }
}
export async function publicList(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await jobService.publicList(req.query as unknown as Record<string, unknown>);
    success(res, "Public jobs retrieved", data);
  } catch (error) { next(error); }
}
export async function publicGet(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const job = await jobService.publicGetBySlug(req.params.slug as string);
    success(res, "Public job retrieved", { job });
  } catch (error) { next(error); }
}
