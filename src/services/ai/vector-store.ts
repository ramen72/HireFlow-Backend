import { PGVectorStore } from "@langchain/pgvector";
import pg from "pg";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { getEmbeddings } from "./llm.js";

let store: PGVectorStore | null = null;

// Lazy: no DB pool / embeddings client is created until the chatbot is really used.
export function getVectorStore(): PGVectorStore {
  if (store) return store;

  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    idleTimeoutMillis: 10_000,
    keepAlive: true
  });
  pool.on("error", (error) => {
    logger.error({ error }, "Vector store: idle database connection error");
  });

  store = new PGVectorStore(getEmbeddings(), {
    pool,
    tableName: "chat_embeddings",
    columns: {
      idColumnName: "id",
      vectorColumnName: "embedding",
      contentColumnName: "content",
      metadataColumnName: "metadata"
    },
    distanceStrategy: "cosine"
  });

  return store;
}

export async function closeVectorStore(): Promise<void> {
  if (store) await store.end();
  store = null;
}
