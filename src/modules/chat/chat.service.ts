import { AIMessageChunk } from "@langchain/core/messages";
import { logger } from "../../config/logger.js";
import { AppError } from "../../utils/errors.js";
import type { ChatViewer } from "./chat.access.js";
import { ANSWER_NODE, chatGraph } from "./chat.graph.js";
import { saveExchange, type ChatSession } from "./chat.history.js";
import { textFromContent } from "./chat.utils.js";

const unavailable = (error: unknown) => {
  if (error instanceof AppError) return error;
  logger.error({ error }, "Chat: failed to generate answer");
  return new AppError(
    503,
    "Chat is temporarily unavailable. Please try again later.",
  );
};

const graphInput = (
  message: string,
  session: ChatSession,
  viewer: ChatViewer,
) => ({
  messages: session.history,
  question: message,
  viewer,
});

const save = (
  session: ChatSession,
  viewer: ChatViewer,
  question: string,
  answer: string,
) =>
  saveExchange({
    sessionId: session.sessionId,
    userId: viewer.userId,
    organizationId: viewer.organizationId,
    question,
    answer,
  });

export const chatService = {
  // Normal JSON answer (no streaming)
  async sendMessage(message: string, session: ChatSession, viewer: ChatViewer) {
    try {
      const { answer } = await chatGraph.invoke(
        graphInput(message, session, viewer),
      );
      await save(session, viewer, message, answer);
      return { sessionId: session.sessionId, answer };
    } catch (error) {
      throw unavailable(error);
    }
  },

  // Streaming answer: onToken is called for every piece of text
  async streamMessage(
    message: string,
    session: ChatSession,
    viewer: ChatViewer,
    onToken: (text: string) => void,
    signal: AbortSignal,
  ) {
    try {
      const stream = await chatGraph.stream(
        graphInput(message, session, viewer),
        {
          streamMode: "messages",
          signal,
        },
      );

      let answer = "";
      for await (const [chunk, metadata] of stream) {
        if (
          metadata.langgraph_node !== ANSWER_NODE ||
          !AIMessageChunk.isInstance(chunk)
        )
          continue;
        const text = textFromContent(chunk.content);
        if (text) {
          answer += text;
          onToken(text);
        }
      }

      if (!signal.aborted && answer) {
        try {
          await save(session, viewer, message, answer);
        } catch (error) {
          logger.error({ err: error }, "Chat: could not save history");
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      throw unavailable(error);
    }
  },
};
