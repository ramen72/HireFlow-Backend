// import { app } from "./app.js";
// import { env } from "./config/env.js";
// import { prisma } from "./config/prisma.js";
// import { logger } from "./config/logger.js";
// import {
//   startJobExpiryScheduler,
//   stopJobExpiryScheduler,
// } from "./modules/job/job.scheduler.js";
// import {
//   startReminderScheduler,
//   stopReminderScheduler,
// } from "./modules/reminder/reminder.scheduler.js";

// const server = app.listen(env.PORT, () => {
//   logger.info({ port: env.PORT }, "Authentication API started");
//   console.log(`Server is running at http://localhost:${env.PORT}`);
// });
// const jobExpiryScheduler = startJobExpiryScheduler();
// const reminderScheduler = startReminderScheduler();

// async function shutdown(signal: string): Promise<void> {
//   logger.info({ signal }, "Shutting down");
//   server.close(async () => {
//     stopJobExpiryScheduler();
//     stopReminderScheduler();
//     await prisma.$disconnect();
//     process.exit(0);
//   });
// }

// process.on("SIGINT", () => void shutdown("SIGINT"));
// process.on("SIGTERM", () => void shutdown("SIGTERM"));
// // lrjgdjfkldfjkgldjfgkldk

import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { logger } from "./config/logger.js";
import { closeVectorStore } from "./services/ai/vector-store.js";
import {
  startJobExpiryScheduler,
  stopJobExpiryScheduler,
} from "./modules/job/job.scheduler.js";
import {
  startReminderScheduler,
  stopReminderScheduler,
} from "./modules/reminder/reminder.scheduler.js";
import {
  startChatIndexScheduler,
  stopChatIndexScheduler,
} from "./modules/chat/chat.scheduler.js";

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "Authentication API started");
  console.log(`Server is running at http://localhost:${env.PORT}`);
});
const jobExpiryScheduler = startJobExpiryScheduler();
const reminderScheduler = startReminderScheduler();
startChatIndexScheduler();

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down");
  server.close(async () => {
    stopJobExpiryScheduler();
    stopReminderScheduler();
    stopChatIndexScheduler();
    await closeVectorStore();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
// lrjgdjfkldfjkgldjfgkldk
