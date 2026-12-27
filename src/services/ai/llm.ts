import type { Embeddings } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
const DEFAULT_EMBEDDING_DIMENSIONS = 768;

const notConfigured = (what: string) =>
  new AppError(503, `AI features are not configured on this server (${what} is missing)`);

const geminiApiKey = () => (env.GEMINI_API_KEY ?? "").trim();
const geminiBaseUrl = () => env.GEMINI_BASE_URL?.trim() || undefined;
const geminiModel = () => env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
const embeddingModel = () => env.GEMINI_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;
const embeddingDimensions = () => env.GEMINI_EMBEDDING_DIMENSIONS ?? DEFAULT_EMBEDDING_DIMENSIONS;

// Models are created lazily, so the server still starts when no AI key is set.
let chatModel: BaseChatModel | null = null;

/**
 * Chatbot model. All AI features go through the same Gemini provider:
 * - GEMINI_API_KEY -> Google Gemini (chat uses GEMINI_MODEL)
 */
export function getChatModel(): BaseChatModel {
  if (chatModel) return chatModel;

  const apiKey = geminiApiKey();
  if (!apiKey) throw notConfigured("GEMINI_API_KEY");

  const baseUrl = geminiBaseUrl();
  chatModel = new ChatGoogleGenerativeAI({
    model: geminiModel(),
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
    temperature: 0.2,
    maxOutputTokens: 1024,
    maxRetries: 3
  });
  return chatModel;
}

export const hasEmbeddings = () => Boolean(geminiApiKey());

/**
 * Identifies the embedding space. Stored document hashes include this key so
 * switching embedding model or dimensions re-embeds the whole vector index.
 */
export const getEmbeddingConfigKey = () =>
  `${embeddingModel()}:${embeddingDimensions()}`;

export function getEmbeddings(): Embeddings {
  const apiKey = geminiApiKey();
  if (!apiKey) throw notConfigured("GEMINI_API_KEY");

  const baseUrl = geminiBaseUrl();
  return new GoogleGenerativeAIEmbeddings({
    model: embeddingModel(),
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
    outputDimensionality: embeddingDimensions(),
    maxRetries: 2
  });
}
