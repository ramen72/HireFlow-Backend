import type { NextFunction, Request, Response } from "express";
import { offerService } from "./offer.service.js";
import { success } from "../../utils/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await offerService.create(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.body
    );
    success(res, "Offer draft created", { offer }, 201);
  } catch (error) { next(error); }
}

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await offerService.list(req.organizationContext!.organizationId, req.query as never);
    success(res, "Offers retrieved", data);
  } catch (error) { next(error); }
}

export async function get(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await offerService.get(
      req.organizationContext!.organizationId,
      req.params.id as string
    );
    success(res, "Offer retrieved", { offer });
  } catch (error) { next(error); }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await offerService.update(
      req.organizationContext!.organizationId,
      req.params.id as string,
      req.body
    );
    success(res, "Offer updated", { offer });
  } catch (error) { next(error); }
}

export async function send(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await offerService.send(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Offer sent", { offer });
  } catch (error) { next(error); }
}

export async function withdraw(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const offer = await offerService.withdraw(
      req.organizationContext!.organizationId,
      req.auth!.sub,
      req.params.id as string
    );
    success(res, "Offer withdrawn", { offer });
  } catch (error) { next(error); }
}
