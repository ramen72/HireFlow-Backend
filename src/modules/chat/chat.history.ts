import { randomUUID } from "node:crypto";
import { AIMessage, HumanMessage, type BaseMessage } from "@langchain/core/messages";
import { prisma } from "../../config/prisma.js";

const MAX_HISTORY_MESSAGES = 10;
const HISTORY_TTL_MS = 60 * 60 * 1000;
const RETENTION_MS = 24 * 60 * 60 * 1000;

export interface ChatSession {
  sessionId: string;
  history: BaseMessage[];
}

/** A session belongs to one user (or to a guest); nobody can read it by guessing the id. */
export async function openSession(
  requestedId: string | undefined,
  userId: string | null
): Promise<ChatSession> {
  if (!requestedId) return { sessionId: randomUUID(), history: [] };

  const conversation = await prisma.chatConversation.findUnique({
    where: { id: requestedId },
    select: { userId: true }
  });
  if (!conversation) return { sessionId: requestedId, history: [] };
  if (conversation.userId !== userId) return { sessionId: randomUUID(), history: [] };

  const rows = await prisma.chatMessage.findMany({
    where: { conversationId: requestedId, createdAt: { gt: new Date(Date.now() - HISTORY_TTL_MS) } },
    orderBy: { createdAt: "desc" },
    take: MAX_HISTORY_MESSAGES
  });

  return {
    sessionId: requestedId,
    history: rows
      .reverse()
      .map((row) => (row.role === "USER" ? new HumanMessage(row.content) : new AIMessage(row.content)))
  };
}

export async function saveExchange(input: {
  sessionId: string;
  userId: string | null;
  organizationId: string | null;
  question: string;
  answer: string;
}): Promise<void> {
  const now = Date.now();
  await prisma.chatConversation.upsert({
    where: { id: input.sessionId },
    create: {
      id: input.sessionId,
      userId: input.userId,
      organizationId: input.organizationId,
      title: input.question.slice(0, 80)
    },
    update: { updatedAt: new Date(now), organizationId: input.organizationId }
  });
  await prisma.chatMessage.createMany({
    data: [
      { conversationId: input.sessionId, role: "USER", content: input.question, createdAt: new Date(now) },
      { conversationId: input.sessionId, role: "ASSISTANT", content: input.answer, createdAt: new Date(now + 1) }
    ]
  });
}

export async function purgeOldConversations(): Promise<void> {
  await prisma.chatConversation.deleteMany({
    where: { updatedAt: { lt: new Date(Date.now() - RETENTION_MS) } }
  });
}
