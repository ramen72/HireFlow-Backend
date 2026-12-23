import { jobService } from "./job.service.js";

let scheduler: NodeJS.Timeout | undefined;

export function startJobExpiryScheduler(intervalMs = 15 * 60 * 1000): NodeJS.Timeout {
  if (scheduler) return scheduler;
  void jobService.expireJobs();
  scheduler = setInterval(() => {
    void jobService.expireJobs();
  }, intervalMs);
  return scheduler;
}

export function stopJobExpiryScheduler(): void {
  if (scheduler) {
    clearInterval(scheduler);
    scheduler = undefined;
  }
}
