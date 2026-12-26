import { logger } from "../../config/logger.js";
import { requestChatIndexSync } from "./chat.indexer.js";
import { purgeOldConversations } from "./chat.history.js";

let scheduler: NodeJS.Timeout | undefined;

function run(): void {
  requestChatIndexSync();
  void purgeOldConversations().catch((error) => logger.error({ error }, "Chat history purge failed"));
}

export function startChatIndexScheduler(intervalMs = 5 * 60 * 1000): NodeJS.Timeout {
  if (scheduler) return scheduler;
  run();
  scheduler = setInterval(run, intervalMs);
  return scheduler;
}

export function stopChatIndexScheduler(): void {
  if (scheduler) {
    clearInterval(scheduler);
    scheduler = undefined;
  }
}
