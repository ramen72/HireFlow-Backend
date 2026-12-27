import { HumanMessage } from "@langchain/core/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const AI_ENV_KEYS = [
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_BASE_URL",
  "GEMINI_EMBEDDING_MODEL",
  "GEMINI_EMBEDDING_DIMENSIONS"
] as const;

let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = Object.fromEntries(AI_ENV_KEYS.map((key) => [key, process.env[key]]));
  // Start every test from a clean, unconfigured AI setup.
  process.env.GEMINI_API_KEY = "";
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_BASE_URL;
  delete process.env.GEMINI_EMBEDDING_MODEL;
  delete process.env.GEMINI_EMBEDDING_DIMENSIONS;
  vi.resetModules();
});

afterEach(() => {
  for (const key of AI_ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("Gemini AI provider (chat + embeddings)", () => {
  it("reports AI as unavailable when GEMINI_API_KEY is missing", async () => {
    process.env.GEMINI_API_KEY = "   ";
    const llm = await import("../src/services/ai/llm.js");
    const { AppError } = await import("../src/utils/errors.js");

    expect(llm.hasEmbeddings()).toBe(false);
    expect(() => llm.getChatModel()).toThrowError(AppError);
    expect(() => llm.getChatModel()).toThrowError(/GEMINI_API_KEY/);
    expect(() => llm.getEmbeddings()).toThrowError(/GEMINI_API_KEY/);
  });

  it("configures both chat and embeddings through Gemini with env overrides", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-test-chat";
    process.env.GEMINI_BASE_URL = "https://gemini.example.test";
    process.env.GEMINI_EMBEDDING_MODEL = "text-embedding-004";
    process.env.GEMINI_EMBEDDING_DIMENSIONS = "512";

    const llm = await import("../src/services/ai/llm.js");
    const { ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings } = await import(
      "@langchain/google-genai"
    );

    expect(llm.hasEmbeddings()).toBe(true);
    const chat = llm.getChatModel();
    expect(chat).toBeInstanceOf(ChatGoogleGenerativeAI);
    expect(llm.getChatModel()).toBe(chat);
    expect((chat as unknown as { model: string }).model).toBe("gemini-test-chat");

    const embeddings = llm.getEmbeddings();
    expect(embeddings).toBeInstanceOf(GoogleGenerativeAIEmbeddings);
    expect((embeddings as unknown as { model: string }).model).toBe("text-embedding-004");
    expect((embeddings as unknown as { outputDimensionality: number }).outputDimensionality).toBe(
      512
    );
    expect(llm.getEmbeddingConfigKey()).toBe("text-embedding-004:512");
  });

  it("falls back to Gemini defaults when optional settings are omitted", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const llm = await import("../src/services/ai/llm.js");

    const chat = llm.getChatModel() as unknown as { model: string };
    const embeddings = llm.getEmbeddings() as unknown as {
      model: string;
      outputDimensionality: number;
    };
    expect(chat.model).toBe("gemini-2.5-flash");
    expect(embeddings.model).toBe("gemini-embedding-001");
    expect(embeddings.outputDimensionality).toBe(768);
    expect(llm.getEmbeddingConfigKey()).toBe("gemini-embedding-001:768");
  });

  it("calls Gemini embedContent with the API key header, model and dimensions", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_BASE_URL = "https://gemini.example.test";
    process.env.GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
    process.env.GEMINI_EMBEDDING_DIMENSIONS = "256";

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ embedding: { values: [0.1, 0.2, 0.3] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const llm = await import("../src/services/ai/llm.js");
    const vector = await llm.getEmbeddings().embedQuery("hello");

    expect(vector).toEqual([0.1, 0.2, 0.3]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://gemini.example.test/v1beta/models/gemini-embedding-001:embedContent"
    );
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    const body = JSON.parse(String(init.body)) as {
      content?: { parts?: Array<{ text?: string }> };
      outputDimensionality?: number;
    };
    expect(body.content?.parts?.[0]?.text).toBe("hello");
    expect(body.outputDimensionality).toBe(256);
  });

  it("invokes the chat model through Gemini generateContent", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_BASE_URL = "https://gemini.example.test";
    process.env.GEMINI_MODEL = "gemini-test-chat";

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: { role: "model", parts: [{ text: "Hello from Gemini" }] },
              finishReason: "STOP",
              index: 0
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const llm = await import("../src/services/ai/llm.js");
    const reply = await llm.getChatModel().invoke([new HumanMessage("Hi")]);

    expect(reply.content).toBe("Hello from Gemini");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://gemini.example.test/v1beta/models/gemini-test-chat:generateContent"
    );
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-gemini-key");
  });
});
