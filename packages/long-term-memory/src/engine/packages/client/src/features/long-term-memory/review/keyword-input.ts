import { uniqueLtmKeywords } from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";

export const MAX_REVIEW_KEYWORDS = 30;
const MAX_KEYWORD_LENGTH = 80;

/** What the add box does with typed text: the keywords to add, or the sentence naming why it cannot. */
export function parseKeywordInput(
  input: string,
  current: readonly string[],
): { add: string[] } | { error: "tooLong" | "limit" } {
  const values = input
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (values.some((value) => value.length > MAX_KEYWORD_LENGTH)) return { error: "tooLong" };
  const add = uniqueLtmKeywords([...current, ...values]).slice(uniqueLtmKeywords(current).length);
  if (uniqueLtmKeywords(current).length + add.length > MAX_REVIEW_KEYWORDS) return { error: "limit" };
  return { add };
}
