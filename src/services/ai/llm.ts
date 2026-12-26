import { ChatAnthropic } from "@langchain/anthropic";
import { Embeddings, type EmbeddingsParams } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";

const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";
const DEFAULT_OPENROUTER_MODEL = "openai/gpt-4o-mini";
const DEFAULT_EMBEDDING_MODEL = "openai/text-embedding-3-small";

const openRouterBaseUrl = () => env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1";

const notConfigured = (what: string) =>
  new AppError(503, `AI features are not configured on this server (${what} is missing)`);

// Models are created lazily, so the server still starts when no AI key is set.
let chatModel: BaseChatModel | null = null;

/**
 * - ANTHROPIC_API_KEY set  -> Claude
 * - otherwise OPENROUTER_API_KEY -> OpenRouter with fallback models
 */
export function getChatModel(): BaseChatModel {
  if (chatModel) return chatModel;

  if (env.ANTHROPIC_API_KEY) {
    chatModel = new ChatAnthropic({
      model: env.ANTHROPIC_CHAT_MODEL || DEFAULT_ANTHROPIC_MODEL,
      apiKey: env.ANTHROPIC_API_KEY,
      maxTokens: 1024,
      maxRetries: 3
    });
    return chatModel;
  }

  if (env.OPENROUTER_API_KEY) {
    const model = env.OPENROUTER_CHAT_MODEL || DEFAULT_OPENROUTER_MODEL;
    const fallbacks = (env.OPENROUTER_FALLBACK_CHAT_MODELS ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);

    chatModel = new ChatOpenAI({
      model,
      apiKey: env.OPENROUTER_API_KEY,
      temperature: 0.2,
      maxTokens: 1024,
      maxRetries: 3,
      modelKwargs: { models: [model, ...fallbacks] },
      configuration: {
        baseURL: openRouterBaseUrl(),
        defaultHeaders: { "HTTP-Referer": env.FRONTEND_URL, "X-Title": "HireFlow" }
      }
    });
    return chatModel;
  }

  throw notConfigured("ANTHROPIC_API_KEY or OPENROUTER_API_KEY");
}

type EmbeddingResponse = { data: { embedding: number[]; index: number }[] };

class OpenRouterEmbeddings extends Embeddings {
  constructor(
    private readonly model: string,
    private readonly apiKey: string,
    params: EmbeddingsParams = {}
  ) {
    super(params);
  }

  private async embed(input: string[]): Promise<number[][]> {
    const response = await fetch(`${openRouterBaseUrl()}/embeddings`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.model, input, encoding_format: "float" }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) {
      throw new Error(`OpenRouter embeddings failed: ${response.status} ${await response.text()}`);
    }
    const result = (await response.json()) as EmbeddingResponse;
    return result.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return this.caller.call(() => this.embed(texts));
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.caller.call(() => this.embed([text]));
    if (!vector) throw new Error("OpenRouter returned no embedding");
    return vector;
  }
}

export const hasEmbeddings = () => Boolean(env.OPENROUTER_API_KEY);

// Anthropic has no embeddings API, so embeddings always go through OpenRouter.
export function getEmbeddings(): Embeddings {
  if (!env.OPENROUTER_API_KEY) throw notConfigured("OPENROUTER_API_KEY");
  return new OpenRouterEmbeddings(
    env.OPENROUTER_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL,
    env.OPENROUTER_API_KEY,
    { maxRetries: 2 }
  );
}
