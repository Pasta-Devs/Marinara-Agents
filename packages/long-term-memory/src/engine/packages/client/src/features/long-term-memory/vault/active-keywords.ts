import type { LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmKeywordIntent,
  ltmKeywordKey,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";

/** The keywords a memory has now, split by who made them. One both lists hold counts as generated. */
export function activeKeywords(note: LtmNote): { manual: string[]; generated: string[] } {
  const intent = getLtmKeywordIntent(note);
  const seen = new Set(intent.suppressed.map(ltmKeywordKey));
  const unseen = (keyword: string) => {
    const key = ltmKeywordKey(keyword);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const generated = intent.generated.filter(unseen);
  return { manual: intent.manual.filter(unseen), generated };
}

export function activeKeywordValues(note: LtmNote) {
  const { manual, generated } = activeKeywords(note);
  return [...generated, ...manual];
}
