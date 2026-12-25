import type { Request, Response, NextFunction } from "express";
import * as paymentService from "./payment.service.js";
import { AppError } from "../../utils/errors.js";

export async function getPlans(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const plans = await paymentService.listPlans();
    res.status(200).json({ success: true, data: plans });
  } catch (error) {
    next(error);
  }
}

export async function getCurrentSubscription(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.headers["x-organization-id"] as string;
    if (!organizationId) {
      throw new AppError(400, "x-organization-id header is required");
    }

    const subscription = await paymentService.getSubscription(organizationId);
    res.status(200).json({ success: true, data: subscription });
  } catch (error) {
    next(error);
  }
}

export async function createCheckout(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.headers["x-organization-id"] as string;
    if (!organizationId) {
      throw new AppError(400, "x-organization-id header is required");
    }

    const userEmail = (req as any).user?.email || "";
    const session = await paymentService.createCheckoutSession(
      organizationId,
      userEmail,
      req.body
    );

    res.status(200).json({ success: true, data: session });
  } catch (error) {
    next(error);
  }
}

export async function createPortal(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.headers["x-organization-id"] as string;
    if (!organizationId) {
      throw new AppError(400, "x-organization-id header is required");
    }

    const session = await paymentService.createPortalSession(
      organizationId,
      req.body
    );

    res.status(200).json({ success: true, data: session });
  } catch (error) {
    next(error);
  }
}

export async function stripeWebhook(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const signature = req.headers["stripe-signature"] as string;
    if (!signature) {
      throw new AppError(400, "Missing stripe-signature header");
    }

    const result = await paymentService.handleWebhookEvent(
      req.body as Buffer,
      signature
    );

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}