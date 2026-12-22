import type { NextFunction, Request, Response } from "express";
import { teamService } from "./team.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await teamService.create(req.organizationContext!.organizationId, req.body);
    success(res, "Team created", { team }, 201);
  } catch (error) { next(error); }
}
export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await teamService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Teams retrieved", data);
  } catch (error) { next(error); }
}
export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await teamService.get(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Team retrieved", { team });
  } catch (error) { next(error); }
}
export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const team = await teamService.update(req.organizationContext!.organizationId, req.params.id as string, req.body);
    success(res, "Team updated", { team });
  } catch (error) { next(error); }
}
export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await teamService.remove(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Team deleted", {});
  } catch (error) { next(error); }
}
export async function addMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const member = await teamService.addMember(req.organizationContext!.organizationId, req.params.id as string, req.body.userId);
    success(res, "Team member added", { member }, 201);
  } catch (error) { next(error); }
}
export async function removeMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await teamService.removeMember(req.organizationContext!.organizationId, req.params.id as string, req.params.memberId as string);
    success(res, "Team member removed", {});
  } catch (error) { next(error); }
}
