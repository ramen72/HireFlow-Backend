/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlist module — HireFlow
 * Part of the HireFlow team project; please keep this credit intact.
 */
import config from "../config";

/**
 * Minimal AI provider wrapper.
 *
 * The rest of the codebase only calls `generateJson(prompt)` and gets parsed
 * JSON back, so the provider (Gemini or OpenAI) can be swapped through
 * environment variables without touching feature code:
 *
 *   AI_PROVIDER=gemini | openai
 *   AI_MODEL=gemini-2.0-flash        (optional, provider default otherwise)
 *   GEMINI_API_KEY=...
 *   OPENAI_API_KEY=...
 */

export type AiProvider = "gemini" | "openai";

const DEFAULT_MODELS: Record<AiProvider, string> = {
	gemini: "gemini-2.0-flash",
	openai: "gpt-4o-mini",
};

export const getAiProvider = (): AiProvider =>
	config.ai_provider === "openai" ? "openai" : "gemini";

export const getAiModel = (): string =>
	config.ai_model || DEFAULT_MODELS[getAiProvider()];

export const isAiConfigured = (): boolean =>
	getAiProvider() === "openai"
		? Boolean(config.openai_api_key)
		: Boolean(config.gemini_api_key);

const callGemini = async (prompt: string): Promise<string> => {
	const model = getAiModel();
	const response = await fetch(
		`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"x-goog-api-key": config.gemini_api_key as string,
			},
			body: JSON.stringify({
				contents: [{ parts: [{ text: prompt }] }],
				generationConfig: {
					temperature: 0.2,
					responseMimeType: "application/json",
				},
			}),
		},
	);

	if (!response.ok) {
		throw new Error(`Gemini request failed with status ${response.status}`);
	}

	const data = (await response.json()) as {
		candidates?: { content?: { parts?: { text?: string }[] } }[];
	};
	const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
	if (!text) {
		throw new Error("Gemini returned an empty response");
	}
	return text;
};

const callOpenAi = async (prompt: string): Promise<string> => {
	const response = await fetch("https://api.openai.com/v1/chat/completions", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${config.openai_api_key}`,
		},
		body: JSON.stringify({
			model: getAiModel(),
			temperature: 0.2,
			response_format: { type: "json_object" },
			messages: [{ role: "user", content: prompt }],
		}),
	});

	if (!response.ok) {
		throw new Error(`OpenAI request failed with status ${response.status}`);
	}

	const data = (await response.json()) as {
		choices?: { message?: { content?: string } }[];
	};
	const text = data.choices?.[0]?.message?.content;
	if (!text) {
		throw new Error("OpenAI returned an empty response");
	}
	return text;
};

/**
 * Sends a prompt that asks for JSON and returns the parsed object.
 * Throws when no API key is configured or the provider call fails, so
 * callers can fall back to non-AI behaviour.
 */
export const generateJson = async <T>(prompt: string): Promise<T> => {
	if (!isAiConfigured()) {
		throw new Error("AI provider API key is not configured");
	}

	const text =
		getAiProvider() === "openai"
			? await callOpenAi(prompt)
			: await callGemini(prompt);

	return JSON.parse(text) as T;
};
