import type { NextFunction, Request, RequestHandler, Response } from "express";
import { notificationService } from "./notification.service.js";
import { success } from "../../utils/response.js";
import { UnauthorizedError } from "../../utils/errors.js";

export const listOwn: RequestHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.auth?.sub) throw new UnauthorizedError();
    const data = await notificationService.listForUser(req.auth.sub, req.query as never);
    success(res, "Notifications retrieved", data);
  } catch (error) { next(error); }
};

export const markOwnRead: RequestHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.auth?.sub) throw new UnauthorizedError();
    const notification = await notificationService.markReadForUser(
      req.auth.sub,
      req.params.id as string
    );
    success(res, "Notification marked as read", { notification });
  } catch (error) { next(error); }
};

export const listOrganization: RequestHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const data = await notificationService.listForOrganization(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.query as never
    );
    success(res, "Notifications retrieved", data);
  } catch (error) { next(error); }
};

export const markOrganizationRead: RequestHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const notification = await notificationService.markReadForOrganization(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Notification marked as read", { notification });
  } catch (error) { next(error); }
};
