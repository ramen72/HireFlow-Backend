import type { MessageContent } from "@langchain/core/messages";

export function textFromContent(content: MessageContent): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block) => block.type === "text")
    .map((block) => String((block as unknown as { text: string }).text))
    .join("");
}
