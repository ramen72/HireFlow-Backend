import type { NextFunction, Request, Response } from "express";
import { userService, type UserActor } from "./user.service.js";
import { success } from "../../utils/response.js";
import type { ListUsersQuery, UserRoleInput, UserStatusInput } from "./user.validation.js";

function actor(req: Request): UserActor {
  return { id: req.auth!.sub, role: req.auth!.role };
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await userService.list(actor(req), req.query as unknown as ListUsersQuery);
    success(res, "Users retrieved", data);
  } catch (error) {
    next(error);
  }
}

export async function stats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await userService.stats(actor(req));
    success(res, "User statistics retrieved", data);
  } catch (error) {
    next(error);
  }
}

export async function updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await userService.updateRole(actor(req), req.params.id as string, req.body.role as UserRoleInput);
    success(res, "User role updated", { user });
  } catch (error) {
    next(error);
  }
}

export async function updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await userService.updateStatus(
      actor(req),
      req.params.id as string,
      req.body.status as UserStatusInput
    );
    success(res, "User status updated", { user });
  } catch (error) {
    next(error);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await userService.remove(actor(req), req.params.id as string);
    success(res, "User deleted", {});
  } catch (error) {
    next(error);
  }
}
