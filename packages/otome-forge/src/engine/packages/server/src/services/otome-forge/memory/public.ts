import type { Chapter } from "../../../../../client/src/features/otome-forge/shared/api-types.js";

/** Only main chapters may opt a world event into another lead's recall. Never infer visibility from keywords. */
export const PUBLIC_EVENTS_ASK =
  "In the summary of this main chapter, mark each event that became common knowledge on its own line as [Public] one short sentence [/Public]. Write the sentence in the story's language. Only public facts belong inside those markers. Keep thoughts, disclosures, secrets, private conversations, intimate scenes and anything uncertain outside them. If nothing became common knowledge, use no markers.";

/** An incomplete marker or a line with other text cannot turn a private scene into a shared one. */
export function publicEvents(summary: string, chapter?: Chapter): string {
  if (!summary.includes("[Public]")) return "";
  // A summary has no reliable per-scene offsets. Do not let a model's label
  // override a known private scene when selecting text for another lead.
  if (
    chapter &&
    (chapter.kind !== "main" ||
      !chapter.nodes.length ||
      chapter.nodes.some((node) => node.reveals?.length || node.reveal || node.intimate || node.sex))
  )
    return "";
  return summary
    .split(/\r?\n/u)
    .flatMap((line) => {
      const match = /^\[Public\][ \t]+([^\[\]]+?)[ \t]+\[\/Public\]$/u.exec(line.trim());
      return match?.[1]?.trim() || [];
    })
    .join("\n");
}
