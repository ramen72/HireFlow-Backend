import { prisma } from "../config/prisma.js";
import { reindexJobs } from "../modules/chat/chat.indexer.js";

try {
  console.log(`Indexed ${await reindexJobs()} jobs`);
} catch (error) {
  console.error("Indexing failed:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  process.exit();
}
