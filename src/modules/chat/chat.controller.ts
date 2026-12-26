import { createSession } from "better-sse";
import type { NextFunction, Request, Response } from "express";
import { success } from "../../utils/response.js";
import { resolveViewer } from "./chat.access.js";
import { openSession } from "./chat.history.js";
import { chatService } from "./chat.service.js";
import type { SendChatMessageInput } from "./chat.validation.js";

async function prepare(req: Request) {
  const { message, sessionId } = req.body as SendChatMessageInput;
  const viewer = await resolveViewer(req.auth, req.header("x-organization-id"));
  const session = await openSession(sessionId, viewer.userId);
  return { message, viewer, session };
}

// POST /chat/message -> one JSON answer
export async function sendMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { message, viewer, session } = await prepare(req);
    const data = await chatService.sendMessage(message, session, viewer);
    success(res, "Chat reply generated", data);
  } catch (error) {
    next(error);
  }
}

// POST /chat -> Server-Sent Events: "session", many "text", then "done" (or "error")
export async function streamMessage(req: Request, res: Response, next: NextFunction): Promise<void> {
  let prepared: Awaited<ReturnType<typeof prepare>>;
  try {
    prepared = await prepare(req);
  } catch (error) {
    next(error);
    return;
  }
  const { message, viewer, session } = prepared;

  const abort = new AbortController();
  const sse = await createSession(req, res);
  sse.once("disconnected", () => abort.abort());

  try {
    sse.push({ sessionId: session.sessionId }, "session");
    await chatService.streamMessage(message, session, viewer, (text) => sse.push({ text }, "text"), abort.signal);
    if (!abort.signal.aborted) sse.push({}, "done");
  } catch (error) {
    if (!abort.signal.aborted) {
      sse.push({ message: error instanceof Error ? error.message : "Failed to generate answer" }, "error");
    }
  } finally {
    if (!res.writableEnded && !res.destroyed) res.end();
  }
}
