import type { NextFunction, Request, Response } from "express";
import { reminderService } from "./reminder.service.js";
import { success } from "../../utils/response.js";

export async function dispatch(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await reminderService.dispatchDueReminders(req.body ?? {});
    success(res, "Reminders dispatched", { dispatch: result });
  } catch (error) { next(error); }
}
