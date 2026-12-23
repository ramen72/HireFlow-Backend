import { logger } from "../../config/logger.js";
import { reminderService } from "./reminder.service.js";

let scheduler: NodeJS.Timeout | undefined;

async function runDispatch(): Promise<void> {
  try {
    await reminderService.dispatchDueReminders();
  } catch (error) {
    logger.error({ error }, "Reminder dispatch failed");
  }
}

export function startReminderScheduler(intervalMs = 15 * 60 * 1000): NodeJS.Timeout {
  if (scheduler) return scheduler;
  void runDispatch();
  scheduler = setInterval(() => {
    void runDispatch();
  }, intervalMs);
  return scheduler;
}

export function stopReminderScheduler(): void {
  if (scheduler) {
    clearInterval(scheduler);
    scheduler = undefined;
  }
}
