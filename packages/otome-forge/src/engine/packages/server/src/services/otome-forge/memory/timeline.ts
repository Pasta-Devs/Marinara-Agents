// Otome Hearth: the story's timeline (#2066), the one summary every story prompt carries
// The kit keeps one record per chapter (its detail summary, written once) and asks Otome to fold each new record into
// its overview (S/memory/memory.ts summarize). Otome's overview is this timeline: a condensed head plus the chapter
// summaries added since, each kept whole and in story order. A new summary is only appended, which costs no model call;
// once a new summary takes the story so far past the run's size for it (SH/memory.ts memoryBudget's `summaries`, 65%
// of the memory size the player chose since #2614, three quarters before: 13k at the default), everything but the
// newest entries (KEPT_ENTRIES, or fewer: keptCount) is condensed into a new head of at most about `foldWords` words
// (4,300 at the default), and appending goes on. A size lowered in Settings condenses a timeline already past it
// without waiting for a new summary, or shortens its head alone when it has nothing to condense (S/memory/memory.ts
// condenseSaved).
// #2614 (strict 65%): the story so far is measured as a prompt sends it (`Measure`,
// S/story/canon.ts storyMeasure: the timeline under its tags, and the blocks the storyline chapters' prompts send beside
// it, the last Character Story and the home scenes not covered yet), never as saved, and it never goes past its part:
// a condensing keeps the three newest entries only while the head at its longest (headTokens) and they, with those
// blocks, stay within it, else two, one or none (keptCount), the rest folded into the head.
// The newest chapter goes to the next prompt in full (S/story/canon.ts recallText leaves
// its entry out of the timeline), and the two before it stay as their summaries where the size holds them, so the last
// chapters are always remembered better than the head. A head that comes back longer than it may be is shortened, then
// refused, unless its shortest reply is still shorter than the timeline it condenses: #2614 keeps that one
// (S/memory/memory.ts). Such a head (`triedAt`) is the one way the story so far stays past its part, until new canon or
// another size condenses it again; so is a last Character Story or home scenes with no room beside the head at its
// longest (keptCount's floor).
// ponytail: a prompt's previous chapter in full is its storyline's (the main story's for a main scene), which need not be
// the newest entry; once newer chapters follow it past what is kept, its entry is condensed and it goes in beside its
// chapter in full until a newer chapter of its storyline completes. The upgrade path is keeping each storyline's newest
// entry apart, with a bound on what that holds back.
// Stored in the kit's overview content as JSON. Anything else (an overview of an earlier form) reads as a head alone.
// Every story prompt reads it as saved (savedStory: the timeline, the sources it covers and each one's summary),
// whatever state the memory is in (S/story/canon.ts recallText). Its size never follows a model's context: it grows
// and is condensed at the run's own sizes whatever the memory model; the context that model reports only splits the
// condensing into as many calls as it needs (one call when it reports none; S/memory/memory.ts summaryJob), or fails
// it, saying so, when not even one entry fits.
// #2614: what the upkeep still owes a saved timeline at the run's size (owedAt) is one test, which the upkeep acts on
// (S/memory/memory.ts condenseSaved) and every story prompt reads (S/story/canon.ts recallText: a prompt that finds it
// owed queues the upkeep and saves no chapter context as current), both with the same measure. A head a condensing at
// this size kept though it came back over its length (`triedAt`, S/memory/memory.ts shortened) owes nothing more at
// that size: only new canon or another size asks for it again.
// #2675 ("allow the user to open the saved summaries and edit them. No pinning"): Settings
// → Connections lists what the prompts may send by its summary (savedSummaries: the condensed head, then each chapter's
// own summary, small memories left out) and saves the player's text for one (editedSummary): a chapter's summary is its
// record's content, and its entry's text while the timeline holds it whole; one already condensed is part of the head,
// which is edited as its own entry. Its triedAt stays: an edit is no condensing. Nothing else changes, so a chapter's
// edit stays as written through the upkeep, while the head's lasts until the next condensing writes the head again
// (S/memory/memory.ts `edit`, which also refuses one whose timeline the kit would not keep).
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { SUMMARY_HEAD_KEY, type MemoryBudget } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { isItemStoryKey } from "../ids.js";

export interface TimelineEntry {
  /** The kit's source key, JSON [kind, id]. */
  key: string;
  title: string;
  text: string;
}

export interface Timeline {
  /** What earlier condensing left: the story before the entries, as one recollection. */
  head: string;
  entries: TimelineEntry[];
  /**
   * #2614: the `foldWords` of the size whose condensing kept this head though it came back longer than that size keeps
   * (its shortest reply, still shorter than the timeline it condensed; S/memory/memory.ts shortened). Absent on every
   * other head, so a new head clears it.
   */
  triedAt?: number;
}

const FORM = 3;

export function parseTimeline(content: string | null | undefined): Timeline {
  const text = (content ?? "").trim();
  if (!text) return { head: "", entries: [] };
  try {
    const value = JSON.parse(text) as { v?: unknown; head?: unknown; entries?: unknown };
    if (value?.v === FORM && typeof value.head === "string" && Array.isArray(value.entries)) {
      const entries = value.entries.flatMap((entry) =>
        entry && typeof entry.key === "string" && typeof entry.text === "string"
          ? [{ key: entry.key, title: typeof entry.title === "string" ? entry.title : "", text: entry.text }]
          : [],
      );
      const triedAt = (value as { triedAt?: unknown }).triedAt;
      return { head: value.head, entries, ...(typeof triedAt === "number" ? { triedAt } : {}) };
    }
  } catch {
    // Not a timeline: an earlier overview's prose.
  }
  return { head: text, entries: [] };
}

export const serializeTimeline = ({ head, entries, triedAt }: Timeline) =>
  JSON.stringify({ v: FORM, head, entries, ...(triedAt ? { triedAt } : {}) });

/**
 * A summary as the timeline holds it: trimmed, with markdown headings turned into plain lines so nothing in it reads as
 * the start of another entry.
 */
export const cleanSummary = (text: string) => text.trim().replace(/^#{1,6}\s+/gmu, "");

/** The timeline as prompt text: the head, then each entry under its title, leaving out the entries for `without`. */
export function renderTimeline({ head, entries }: Timeline, ...without: Array<string | undefined>): string {
  return [
    head.trim(),
    ...entries
      .filter((entry) => !without.includes(entry.key))
      .map((entry) => (entry.title ? `${entry.title}\n${entry.text.trim()}` : entry.text.trim())),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The timeline as a recollection to read: the head and every entry's text, no titles. */
export const timelineParagraphs = ({ head, entries }: Timeline) =>
  [head, ...entries.map((entry) => entry.text)].map((text) => text.trim()).filter(Boolean);

/**
 * The most newest entries condensing leaves whole: the newest chapter and the two before it (see the header).
 * #2614: fewer where the size cannot hold them (keptCount).
 */
export const KEPT_ENTRIES = 3;

/**
 * #2614: the estimated tokens of the story so far a prompt sends for a timeline (see the header). S/story/canon.ts
 * storyMeasure builds the one every story prompt and the upkeep use; `savedMeasure`, the timeline as saved, stands in
 * where there is no story to read it with.
 */
export type Measure = (timeline: Timeline) => number;
export const savedMeasure: Measure = (timeline) => estimateTextTokens(renderTimeline(timeline));

/**
 * The longest condensed head kept, in estimated tokens: the run's `foldWords` (SH/memory.ts memoryBudget) at
 * the estimator's 1.35 tokens a word, with a quarter of leeway. A longer one is shortened (S/memory/memory.ts).
 */
export const headTokens = (foldWords: number) => Math.round(foldWords * 1.35 * 1.25);

/**
 * #2614 (strict 65%, see the header): how many of the newest entries a condensing leaves whole: KEPT_ENTRIES, or the
 * most of them that, with a head at its longest (headTokens) before them and the blocks beside it, `measure` keeps
 * within the story so far's part, down to none. The head stands in as plain letters, four to an estimated token (the
 * estimator's count for them), so it is measured at exactly that length under its tag.
 */
export function keptCount(timeline: Timeline, { summaries, foldWords }: MemoryBudget, measure: Measure): number {
  const head = "x".repeat(headTokens(foldWords) * 4);
  for (let kept = Math.min(KEPT_ENTRIES, timeline.entries.length); kept > 0; kept -= 1) {
    if (measure({ head, entries: timeline.entries.slice(-kept) }) <= summaries) return kept;
  }
  return 0;
}

/** The part a condensing call folds: the head and every entry before the `kept` newest (see the header). */
export const foldedPart = (timeline: Timeline, kept = KEPT_ENTRIES): Timeline => ({
  head: timeline.head,
  entries: timeline.entries.slice(0, Math.max(timeline.entries.length - kept, 0)),
});

/** The entries condensing leaves apart: the `kept` newest (see the header). */
export const keptPart = (timeline: Timeline, kept = KEPT_ENTRIES): TimelineEntry[] =>
  timeline.entries.slice(Math.max(timeline.entries.length - kept, 0));

/**
 * #2571, #2614: what the upkeep owes the saved `timeline` at the run's size (see the header), the story so far as
 * `measure` gives it: "crossed", past the size for the story so far with an entry more than a condensing keeps
 * (keptCount) to condense; "head", past it with none and a head longer than this size keeps, which is shortened alone,
 * unless a condensing at this size kept that head (`triedAt`); null for nothing. A head within its length is left as
 * it is even when the story so far stays past the size (keptCount's floor), as after any condensing at this size, so a
 * head is never shortened twice.
 */
export function owedAt(
  timeline: Timeline,
  budget: MemoryBudget,
  measure: Measure = savedMeasure,
): "crossed" | "head" | null {
  const { summaries, foldWords } = budget;
  if (measure(timeline) <= summaries) return null;
  if (timeline.entries.length > keptCount(timeline, budget, measure)) return "crossed";
  return timeline.triedAt !== foldWords && estimateTextTokens(timeline.head) > headTokens(foldWords) ? "head" : null;
}

/**
 * The overview's form, kept on the memory document: 4 is #2066's timeline with Character Stories in it (3 left
 * them out, 2 was the prose timeline, rewritten whole with every chapter). A document without it
 * is read with no overview, so the kit's next maintenance folds a new one from the saved records, one at a time; with
 * no overview every source is owed, so recall reports the memory lagging and queues that (S/story/canon.ts recallText).
 * Records, detail summaries and status are read as saved. Every overview the kit writes after that was folded over the
 * empty one, so its write stamps the form, and the reads after it use the overview again: one rebuild, never a second.
 * Until then the earlier overview is kept beside it as `legacyOverview` (the kit carries fields it does not know), so
 * What happened so far… can still show it when a fold fails before the first new one lands. 5 is the timeline
 * condensed by the newest three entries with its head's length checked: a rebuild that brings back what a long head lost.
 * Since 5 the earlier overview stays until the rebuild's status is ready (S/memory/memory.ts stampedForm), so
 * `rebuilding` says the whole of it, its later folds included.
 */
export const OVERVIEW_STYLE = 5;

/** What the story memory has saved for a run, as every story prompt reads it (see the header). */
export interface SavedStory {
  /** The timeline (the kit's overview content), the earlier one while a rebuild runs; "" before the first one. */
  timeline: string;
  /** The kit's source keys (JSON [kind, id]) the timeline covers: a date's too, though a date is never in its text. */
  covered: ReadonlySet<string>;
  /** Each source's saved summary by its key: its first record, as the kit's keepFirstCanon keeps it. */
  summaries: ReadonlyMap<string, string>;
  /** Avoid replaying an original account after the player corrected its summary. */
  edited?: ReadonlySet<string>;
  /**
   * An overview of an earlier form waits for its rebuild, or the rebuild has not finished: a chapter's saved
   * story context is not replaced from what the story holds meanwhile (S/story/beats.ts).
   */
  rebuilding: boolean;
}

/**
 * The saved memory document's data (the kit's v1 store, `${R}:memory`) as a SavedStory.
 * While a rebuild runs, prompts read the earlier timeline and what it covered, never the
 * half-rebuilt one. A half-rebuilt timeline covers only its first chapters, so every later chapter went in as its own
 * summary: a 94-chapter story's chapter plan reached 168,875 tokens. The earlier one is `legacyOverview`, or the
 * overview itself before the rebuild's first fold; one with no text leaves the half-rebuilt one in use.
 * ponytail: reads the kit's v1 store and, unlike the kit's own recall, trusts the saved overview without checking that
 * every source it covers is still canon: Otome never takes a completed chapter back. The upgrade path is the kit
 * returning its overview and records in every phase.
 */
export function savedStory(data: unknown): SavedStory {
  type Overview = { content?: unknown; sources?: unknown } | null | undefined;
  const saved = data as {
    overview?: Overview;
    overviewStyle?: unknown;
    legacyOverview?: Overview;
    records?: unknown;
  } | null;
  const rebuilding = !!saved?.legacyOverview || (!!saved?.overview && saved.overviewStyle !== OVERVIEW_STYLE);
  const earlier = saved?.legacyOverview ?? (rebuilding ? saved?.overview : undefined);
  const read: Overview =
    rebuilding && typeof earlier?.content === "string" && earlier.content.trim()
      ? earlier
      : saved?.overviewStyle === OVERVIEW_STYLE
        ? saved.overview
        : undefined;
  const content = read?.content;
  const stamps = typeof content === "string" && Array.isArray(read?.sources) ? read.sources : [];
  const covered = new Set<string>();
  for (const stamp of stamps) if (Array.isArray(stamp) && typeof stamp[0] === "string") covered.add(stamp[0]);
  const summaries = new Map<string, string>();
  const edited = new Set<string>();
  for (const record of Array.isArray(saved?.records) ? (saved.records as unknown[]) : []) {
    const { key, content: summary, playerEdited } = (record ?? {}) as SavedRecord;
    if (typeof key === "string" && !summaries.has(key) && typeof summary === "string" && summary.trim()) {
      summaries.set(key, summary.trim());
      if (playerEdited === true) edited.add(key);
    }
  }
  return {
    timeline: typeof content === "string" ? content : "",
    covered,
    summaries,
    rebuilding,
    ...(edited.size ? { edited } : {}),
  };
}

/** A source key (JSON [kind, id]) as its kind and id, or null for anything else. */
function sourceOfKey(key: string): { kind: string; id: string } | null {
  try {
    const [kind, id] = JSON.parse(key) as unknown[];
    return typeof kind === "string" && typeof id === "string" ? { kind, id } : null;
  } catch {
    return null;
  }
}

/** Whether a source key (JSON [kind, id]) is a timeline chapter's: a storyline chapter or his side, or a Character Story. */
export function inTimeline(key: string): boolean {
  const source = sourceOfKey(key);
  return source?.kind === "chapter" || (source?.kind === "character-story" && isItemStoryKey(source.id));
}

/** The kit's saved records, as the memory document holds them. */
type SavedRecord = { key?: unknown; content?: unknown; order?: unknown } & Record<string, unknown>;
const recordsOf = (data: unknown): SavedRecord[] => {
  const records = (data as { records?: unknown } | null)?.records;
  return Array.isArray(records) ? (records as SavedRecord[]) : [];
};

/** #2675: one saved summary as Settings → Connections lists it (see the header). */
export interface SavedSummary {
  /** The kit's source key, or SUMMARY_HEAD_KEY for the condensed head. */
  key: string;
  /** The chapter key it summarizes; none for the head. */
  id?: string;
  text: string;
  /** Its chapter is condensed into the head, whose text an edit of this summary leaves as it is. */
  condensed?: true;
}

/**
 * #2675: what the saved memory document's data holds by its summary, as every story prompt reads it (savedStory): the
 * timeline's condensed head when it has one, then each chapter's and side story's summary (a date's too, which recall
 * sends) in story order (the sources' order, as the kit sorts them), never a small memory (`chat`), which is kept as
 * written and is no summary.
 */
export function savedSummaries(data: unknown): SavedSummary[] {
  const { timeline, covered, summaries } = savedStory(data);
  const { head, entries } = parseTimeline(timeline);
  const whole = new Set(entries.map((entry) => entry.key));
  const orders = new Map<string, number>();
  for (const { key, order } of recordsOf(data)) {
    if (typeof key === "string" && !orders.has(key)) orders.set(key, typeof order === "number" ? order : 0);
  }
  const chapters = [...summaries].flatMap(([key, text]): SavedSummary[] => {
    const source = sourceOfKey(key);
    if (!source || source.kind === "chat") return [];
    const condensed = covered.has(key) && !whole.has(key) && inTimeline(key);
    return [{ key, id: source.id, text, ...(condensed ? { condensed: true as const } : {}) }];
  });
  chapters.sort((a, b) => orders.get(a.key)! - orders.get(b.key)! || a.key.localeCompare(b.key));
  return [...(head.trim() ? [{ key: SUMMARY_HEAD_KEY, text: head.trim() }] : []), ...chapters];
}

/**
 * #2675: the saved memory document's `data` with the player's `text` for the summary `key` (see the header), or null
 * when it holds no such summary: the head, while the timeline has one; a chapter's, each record of its key (the kit
 * keeps one), with any vector the kit kept for its old text let go, and its timeline entry while that is whole. Read
 * for an overview of the current form only (S/memory/memory.ts `edit` waits out a rebuild).
 */
export function editedSummary(data: unknown, key: string, text: string): Record<string, unknown> | null {
  const saved = (data ?? {}) as { overview?: { content?: unknown } | null } & Record<string, unknown>;
  const content = saved.overview?.content;
  const timeline = typeof content === "string" ? parseTimeline(content) : null;
  const withTimeline = (next: Timeline) => ({ overview: { ...saved.overview, content: serializeTimeline(next) } });
  if (key === SUMMARY_HEAD_KEY) {
    return timeline?.head.trim() ? { ...saved, ...withTimeline({ ...timeline, head: cleanSummary(text) }) } : null;
  }
  const source = sourceOfKey(key);
  const records = recordsOf(data);
  if (!source || source.kind === "chat" || !records.some((record) => record.key === key)) return null;
  const edited = records.map((record) => {
    if (record.key !== key) return record;
    const { embedding: _vector, embeddingSpaceId: _space, ...rest } = record;
    return { ...rest, content: text.trim(), playerEdited: true };
  });
  const at = timeline?.entries.findIndex((entry) => entry.key === key) ?? -1;
  if (!timeline || at < 0) return { ...saved, records: edited };
  const entries = timeline.entries.map((entry, index) =>
    index === at ? { ...entry, text: cleanSummary(text) } : entry,
  );
  return { ...saved, records: edited, ...withTimeline({ ...timeline, entries }) };
}
