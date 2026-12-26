import type { BaseMessage } from "@langchain/core/messages";
import { END, MessagesValue, START, StateGraph, StateSchema } from "@langchain/langgraph";
import { z } from "zod";
import { getChatModel } from "../../services/ai/llm.js";
import type { ChatViewer } from "./chat.access.js";
import { getCandidatesText, getJobsText, getUserDataText } from "./chat.context.js";
import { CHAT_PROMPT, CONDENSE_PROMPT } from "./chat.prompt.js";
import { textFromContent } from "./chat.utils.js";

export const ANSWER_NODE = "generateAnswer" as const;

// `messages` carries the previous conversation (loaded from the database by the service).
const State = new StateSchema({
  messages: MessagesValue,
  question: z.string(),
  viewer: z.custom<ChatViewer>(),
  searchQuery: z.string().default(""),
  jobs: z.string().default(""),
  candidates: z.string().default(""),
  userData: z.string().default(""),
  answer: z.string().default("")
});

type S = typeof State.State;

// 1. Turn a follow-up ("and remote ones?") into a standalone search query.
async function condense(state: S) {
  if (state.messages.length === 0) return { searchQuery: state.question };

  const messages = await CONDENSE_PROMPT.formatMessages({
    history: state.messages as BaseMessage[],
    question: state.question
  });
  const result = await getChatModel().invoke(messages);
  return { searchQuery: textFromContent(result.content).trim() || state.question };
}

// 2. Gather context. What is visible depends on the viewer, like the REST API.
async function retrieve(state: S) {
  const [jobs, candidates, userData] = await Promise.all([
    getJobsText(state.searchQuery),
    getCandidatesText(state.viewer, state.searchQuery),
    getUserDataText(state.viewer)
  ]);
  return { jobs, candidates, userData };
}

// 3. Answer. Tokens of this node are streamed to the client.
async function generateAnswer(state: S) {
  const messages = await CHAT_PROMPT.formatMessages({
    role: state.viewer.role,
    jobs: state.jobs,
    candidates: state.candidates,
    userData: state.userData,
    history: state.messages as BaseMessage[],
    question: state.question
  });
  const result = await getChatModel().invoke(messages);
  return { answer: textFromContent(result.content) };
}

export const chatGraph = new StateGraph(State)
  .addNode("condense", condense)
  .addNode("retrieve", retrieve)
  .addNode(ANSWER_NODE, generateAnswer)
  .addEdge(START, "condense")
  .addEdge("condense", "retrieve")
  .addEdge("retrieve", ANSWER_NODE)
  .addEdge(ANSWER_NODE, END)
  .compile();
