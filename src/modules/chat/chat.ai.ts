import { ChatAnthropic } from "@langchain/anthropic";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { PGVectorStore } from "@langchain/pgvector";
import pg from "pg";
import { env } from "../../config/env.js";
const baseURL = "https://openrouter.ai/api/v1";

function openRouterKey(): string {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY is missing");
  return key;
}

export function getChatModel() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey) {
    return new ChatAnthropic({
      apiKey,
      model: process.env.ANTHROPIC_CHAT_MODEL || "claude-haiku-5-5",
      temperature: 0.2,
    });
  }
  const model = process.env.OPENROUTER_CHAT_MODEL || "openai/gpt-4o-mini";
  const fallbacks = (process.env.OPENROUTER_FALLBACK_CHAT_MODELS ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return new ChatOpenAI({
    apiKey: openRouterKey(),
    model,
    modelKwargs: { models: [model, ...fallbacks] },
    temperature: 0.2,
    configuration: { baseURL },
  });
}

let store: PGVectorStore | undefined;

export function getVectorStore(): PGVectorStore {
  if (store) return store;
  const embeddings = new OpenAIEmbeddings({
    apiKey: openRouterKey(),
    model:
      process.env.OPENROUTER_EMBEDDING_MODEL || "openai/text-embedding-3-small",
    encodingFormat: "float",
    configuration: { baseURL },
  });
  store = new PGVectorStore(embeddings, {
    pool: new pg.Pool({ connectionString: env.DATABASE_URL }),
    tableName: "job_embeddings",
    columns: {
      idColumnName: "id",
      vectorColumnName: "embedding",
      contentColumnName: "content",
      metadataColumnName: "metadata",
    },
    distanceStrategy: "cosine",
  });
  return store;
}
