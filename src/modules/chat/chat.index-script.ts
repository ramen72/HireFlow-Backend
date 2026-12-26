import { prisma } from "../../config/prisma.js";
import { closeVectorStore } from "../../services/ai/vector-store.js";
import { syncChatIndex } from "./chat.indexer.js";

// Run after the migration (and after seeding):  npm run index:chat
try {
  const result = await syncChatIndex();
  console.log(`Chat index ready: ${result.indexed} embedded, ${result.removed} removed, ${result.total} total`);
} catch (error) {
  console.error("Indexing failed:", error);
  process.exitCode = 1;
} finally {
  await closeVectorStore();
  await prisma.$disconnect();
}
