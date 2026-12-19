// The last closed conversations are rendered beside the rest of the story. Count their actual
// text before sending the prompt, including quotations, chapter tags and separators.
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import type { PhoneSession } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { MEMORY_TOKENS_DEFAULT } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { fitStoryMemory } from "../memory/limit.js";
import type { StoryContext } from "../story/canon.js";

type Session = PhoneSession & { tag?: string };

export function conversationHistory(memories: readonly Session[], group = false) {
  return memories.length
    ? [
        group ? "CONVERSATIONS THAT ARE OVER (in this group chat)" : "CONVERSATIONS THAT ARE OVER",
        ...memories.map(
          (session) =>
            `- ${[session.tag, session.memory.text].filter(Boolean).join(" ")}${session.memory.quote ? ` One line from it: "${session.memory.quote}"` : ""}`,
        ),
        "They already happened. Bring one up only where it fits; never replay it or start from it again.",
      ].join("\n")
    : "";
}

export function retainedHistory(sessions: readonly Session[], memoryTokens = MEMORY_TOKENS_DEFAULT, group = false) {
  const memories = [...sessions];
  while (memories.length && estimateTextTokens(conversationHistory(memories, group)) > memoryTokens / 4)
    memories.shift();
  return memories;
}

export function fitConversation(story: StoryContext, sessions: readonly Session[], group = false) {
  const memories = retainedHistory(sessions, story.memoryTokens, group);
  return { story: fitStoryMemory(story, estimateTextTokens(conversationHistory(memories, group)) + 1), memories };
}
