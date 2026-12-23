import type { NextFunction, Request, Response } from "express";
import { organizationService } from "./organization.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const organization = await organizationService.create(req.body, req.auth!.sub);
    success(res, "Organization created", { organization }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await organizationService.list(req.auth!.sub, req.auth!.role === "SUPER_ADMIN", req.query as never);
    success(res, "Organizations retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const organization = await organizationService.get(req.params.id as string);
    success(res, "Organization retrieved", { organization });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const organization = await organizationService.update(req.params.id as string, req.body);
    success(res, "Organization updated", { organization });
  } catch (error) { next(error); }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await organizationService.softDelete(req.params.id as string);
    success(res, "Organization deleted", {});
  } catch (error) { next(error); }
}

export async function updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const organization = await organizationService.updateStatus(req.params.id as string, req.body.status);
    success(res, "Organization status updated", { organization });
  } catch (error) { next(error); }
}

export async function members(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await organizationService.members(req.params.id as string);
    success(res, "Organization members retrieved", { members: data });
  } catch (error) { next(error); }
}

export async function updateMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const member = await organizationService.updateMember(
      req.params.id as string,
      req.params.memberId as string,
      req.body.role,
      req.organizationContext!.role
    );
    success(res, "Organization member updated", { member });
  } catch (error) { next(error); }
}

export async function removeMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await organizationService.removeMember(req.params.id as string, req.params.memberId as string);
    success(res, "Organization member removed", {});
  } catch (error) { next(error); }
}

export async function stats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await organizationService.stats(req.params.id as string);
    success(res, "Organization statistics retrieved", data);
  } catch (error) { next(error); }
}
