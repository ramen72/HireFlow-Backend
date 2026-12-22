import type { NextFunction, Request, Response } from "express";
import { invitationService } from "./invitation.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const invitation = await invitationService.create(req.organizationContext!.organizationId, req.auth!.sub, req.body);
    success(res, "Invitation sent", { invitation }, 201);
  } catch (error) { next(error); }
}
export async function bulk(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const invitations = await invitationService.bulkCreate(req.organizationContext!.organizationId, req.auth!.sub, req.body.invitations);
    success(res, "Invitations sent", { invitations }, 201);
  } catch (error) { next(error); }
}
export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await invitationService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Invitations retrieved", data);
  } catch (error) { next(error); }
}
export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const invitation = await invitationService.get(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Invitation retrieved", { invitation });
  } catch (error) { next(error); }
}
export async function resend(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await invitationService.resend(req.organizationContext!.organizationId, req.auth!.sub, req.params.id as string);
    success(res, "Invitation resent", {});
  } catch (error) { next(error); }
}
export async function cancel(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await invitationService.cancel(req.organizationContext!.organizationId, req.params.id as string);
    success(res, "Invitation cancelled", {});
  } catch (error) { next(error); }
}
export async function accept(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const invitation = await invitationService.accept(req.body.token, req.auth!.sub);
    success(res, "Invitation accepted", { invitation });
  } catch (error) { next(error); }
}
export async function reject(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await invitationService.reject(req.body.token, req.auth!.sub);
    success(res, "Invitation rejected", {});
  } catch (error) { next(error); }
}
