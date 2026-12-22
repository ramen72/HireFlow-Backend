import type { NextFunction, Request, Response } from "express";
import { departmentService } from "./department.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const department = await departmentService.create(req.organizationContext!.organizationId, req.body);
    success(res, "Department created", { department }, 201);
  } catch (error) { next(error); }
}
export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await departmentService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Departments retrieved", data);
  } catch (error) { next(error); }
}
export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const department = await departmentService.get(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Department retrieved", { department });
  } catch (error) { next(error); }
}
export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const department = await departmentService.update(req.organizationContext!.organizationId, req.params.id as string, req.body);
    success(res, "Department updated", { department });
  } catch (error) { next(error); }
}
export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await departmentService.remove(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Department deleted", {});
  } catch (error) { next(error); }
}
export async function members(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await departmentService.members(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Department members retrieved", { members: data });
  } catch (error) { next(error); }
}
