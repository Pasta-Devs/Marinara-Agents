/** Only main chapters may opt a world event into another lead's recall. Never infer visibility from keywords. */
export const PUBLIC_EVENTS_ASK =
  "In the summary of this main chapter, mark each event that became common knowledge on its own line as [Public] one short sentence [/Public]. Write the sentence in the story's language. Only public facts belong inside those markers. Keep thoughts, disclosures, secrets, private conversations, intimate scenes and anything uncertain outside them. If nothing became common knowledge, use no markers.";

/** An incomplete marker or a line with other text cannot turn a private scene into a shared one. */
export function publicEvents(summary: string): string {
  if (!summary.includes("[Public]")) return "";
  return summary
    .split(/\r?\n/u)
    .flatMap((line) => {
      const match = /^\[Public\][ \t]+([^\[\]]+?)[ \t]+\[\/Public\]$/u.exec(line.trim());
      return match?.[1]?.trim() || [];
    })
    .join("\n");
}
