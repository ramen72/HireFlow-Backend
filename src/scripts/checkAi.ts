import { prisma } from "../config/prisma.js";
import { getChatModel, getVectorStore } from "../modules/chat/chat.ai.js";
import { reindexJobs } from "../modules/chat/chat.indexer.js";

async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    console.log(`OK   ${name}:`, await run());
  } catch (error) {
    console.error(
      `FAIL ${name}:`,
      error instanceof Error ? error.message : error,
    );
    await prisma.$disconnect();
    process.exit(1);
  }
}

await step("database + job_embeddings table", async () => {
  return `${await prisma.jobEmbedding.count()} rows`;
});
await step(
  "chat model",
  async () => (await getChatModel().invoke("Say hi")).text,
);
await step("indexing (embeddings + jobs API)", async () => {
  if ((await prisma.jobEmbedding.count()) === 0) await reindexJobs();
  return `${await prisma.jobEmbedding.count()} jobs indexed`;
});
await step("vector search", async () => {
  const docs = await getVectorStore().similaritySearch("developer", 3);
  return `${docs.length} results`;
});

await prisma.$disconnect();
process.exit(0);
