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

export function fitConversation(story: StoryContext, sessions: readonly Session[], group = false) {
  const memories = [...sessions];
  const size = () => estimateTextTokens(conversationHistory(memories, group));
  const max = (story.memoryTokens ?? MEMORY_TOKENS_DEFAULT) / 4;
  while (memories.length && size() > max) memories.shift();
  return { story: fitStoryMemory(story, size() + 1), memories };
}
