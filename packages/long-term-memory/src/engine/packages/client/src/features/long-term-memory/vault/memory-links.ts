import type { LtmLink, LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { activeKeywordValues } from "./active-keywords";

/** The link types a person can choose, the ones used most first. `extracted_from` is the app's own record. */
export const LINK_RELATIONS = [
  "caused_by",
  "involves",
  "triggered_by",
  "resolved_in",
  "evidenced_by",
  "occurred_in",
  "blocks",
  "planted_in",
  "paid_off_in",
  "affects_character",
  "affects_relationship",
] as const satisfies readonly LtmLink["relation"][];
export const MOST_USED_RELATIONS = 5;

const USUAL_RELATION: Record<string, LtmLink["relation"]> = {
  "timeline_event>timeline_event": "caused_by",
  "relationship>timeline_event": "caused_by",
  "thread>timeline_event": "caused_by",
  "character>timeline_event": "caused_by",
  "world>timeline_event": "planted_in",
  "timeline_event>world": "occurred_in",
  "character>world": "occurred_in",
};

/** The link type a new link starts with: the usual one between these two kinds of memory. */
export const usualLinkRelation = (from: LtmNote["type"], to: LtmNote["type"]) =>
  USUAL_RELATION[`${from}>${to}`] ?? "involves";

/** One row of a memory's linked list. `link` is set when the link lives on this memory, so it can be removed here. */
export type LinkedMemoryEntry = { id: string; relation: LtmLink["relation"]; link?: LtmLink };

/** A memory's own links, then the ones that live on other memories and point here: one entry per link. */
export function linkedMemoryEntries(
  noteId: string,
  outgoing: readonly LtmLink[],
  incoming: readonly LtmNote[],
): LinkedMemoryEntry[] {
  return [
    ...outgoing.map((link) => ({ id: link.target, relation: link.relation, link })),
    ...incoming.flatMap((note) =>
      note.links.filter((link) => link.target === noteId).map((link) => ({ id: note.id, relation: link.relation })),
    ),
  ];
}

// Common words of four letters or more say nothing about what two memories share.
const COMMON_WORDS = new Set(
  (
    "with from into this that than then them they their there these those which while when what where were will would could " +
    "should have been being does done never ever only just also even still " +
    "again away before after about over under every everyone someone anyone nobody anybody something anything nothing " +
    "open says said always knows likes known because between through during other another more most some such very"
  ).split(" "),
);
// Words of these scripts carry in two letters what an alphabet needs four for.
const DENSE_SCRIPT = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const noteText = (note: LtmNote) =>
  [note.title, ...activeKeywordValues(note), ...Object.values(note.sections).map((section) => section.text)].join("\n");

export function memoryWords(note: LtmNote): Set<string> {
  const words = new Set<string>();
  for (const match of noteText(note)
    .toLowerCase()
    .matchAll(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
    // A possessive is its name and a contraction is its first word: "didn't" is "did", "they're" is "they".
    const word = match[0].replace(/(?:n['’]t|['’](?:s|re|ve|ll|d|m))$/u, "");
    if (word.length >= (DENSE_SCRIPT.test(word) ? 2 : 4) && !COMMON_WORDS.has(word)) words.add(word);
  }
  return words;
}

export type LinkSuggestion = { score: number; shared: string[] };

/**
 * How much each memory has in common with `from`: every word both use counts, a word few memories use counts most.
 * `shared` holds the two rarest ones, to show why a memory is near the top. Source notes hold whole conversations, so
 * they would match everything; they get no score.
 */
export function linkSuggestions(from: LtmNote, candidates: readonly LtmNote[]): Map<string, LinkSuggestion> {
  const own = memoryWords(from);
  const sharedById = new Map<string, string[]>();
  const uses = new Map<string, number>();
  for (const note of candidates) {
    const shared = note.type === "source" ? [] : [...memoryWords(note)].filter((word) => own.has(word));
    for (const word of shared) uses.set(word, (uses.get(word) ?? 0) + 1);
    sharedById.set(note.id, shared);
  }
  return new Map(
    [...sharedById].map(([id, shared]) => [
      id,
      {
        score: shared.reduce((sum, word) => sum + 1 / uses.get(word)!, 0),
        shared: shared.sort((left, right) => uses.get(left)! - uses.get(right)!).slice(0, 2),
      },
    ]),
  );
}

export type LinkSort = "suggested" | "newest" | "title";

const newestFirst = (left: LtmNote, right: LtmNote) => right.createdAt.localeCompare(left.createdAt);

export function sortLinkCandidates(
  notes: readonly LtmNote[],
  sort: LinkSort,
  suggestions: ReadonlyMap<string, LinkSuggestion>,
  titleOf: (note: LtmNote) => string,
  locale: string,
): LtmNote[] {
  if (sort === "newest") return [...notes].sort(newestFirst);
  if (sort === "title") return [...notes].sort((left, right) => titleOf(left).localeCompare(titleOf(right), locale));
  return [...notes].sort(
    (left, right) =>
      Number(left.type === "source") - Number(right.type === "source") ||
      (suggestions.get(right.id)?.score ?? 0) - (suggestions.get(left.id)?.score ?? 0) ||
      newestFirst(left, right),
  );
}

/** Every typed word has to appear somewhere in the memory: its title, keywords, text or type. */
export function matchesLinkSearch(note: LtmNote, query: string, labels: readonly string[]) {
  const words = query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  if (!words.length) return true;
  const text = [...labels, noteText(note)].join("\n").toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}
