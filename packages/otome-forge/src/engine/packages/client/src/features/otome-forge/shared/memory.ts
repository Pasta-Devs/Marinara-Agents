// ──────────────────────────────────────────────
// Otome Hearth: the story memory's size (#2571, 0.53.0)
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles. Settings → Connections lets the player choose how many estimated tokens of
// each story prompt memory may use (`World.memoryTokens`; absent is the default). The server checks the value on save
// (S/routes/runs.ts) and sizes every run's memory from it (S/memory/memory.ts, S/story/canon.ts); the client steps it
// by MEMORY_TOKENS_STEP between the two ends.
// The size is always split the same way (the maintainer's, 2026-12-01; #2614 and #2615, 2026-12-03: 65, 10 and 25 of
// every hundred, in every prompt):
// - 65% for the story so far: the timeline (its condensed head and the chapter summaries after it, Character Stories
//   among them), and the blocks a storyline chapter's prompts send beside it (the last Character Story, the home
//   scenes not covered yet);
// - 10% for what is recalled by meaning: the earlier chapters long-term recall brings back in detail (a chapter's plan,
//   Messages and the group chat), and in Messages and the group chat the older small memories their newest messages
//   bring back, ranked together with those chapters;
// - 25% for the small memories: closed conversations, Snapshots, dates by their summaries, games and readings.
// #2675 (the maintainer's, 2026-12-08): Settings → Connections lists the saved summaries and lets the player edit one
// (S/routes/memory.ts, S/memory/timeline.ts savedSummaries); SUMMARY_HEAD_KEY names the condensed story so far among
// them and SUMMARY_TEXT_MAX bounds the text the server takes.

/** The size a story has until the player changes it. */
export const MEMORY_TOKENS_DEFAULT = 20_000;
export const MEMORY_TOKENS_MIN = 10_000;
export const MEMORY_TOKENS_MAX = 30_000;
/** Settings changes the size by this much at a time; only whole steps from the smallest are valid sizes. */
export const MEMORY_TOKENS_STEP = 5_000;

/** Whether `value` is a size a story may have: 10,000, 15,000, 20,000, 25,000 or 30,000. */
export const isMemoryTokens = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= MEMORY_TOKENS_MIN &&
  value <= MEMORY_TOKENS_MAX &&
  (value - MEMORY_TOKENS_MIN) % MEMORY_TOKENS_STEP === 0;

/** What a memory size allows, in estimated tokens, and how long a condensed head may be, in words. */
export interface MemoryBudget {
  /** The story so far: the timeline is condensed once it passes this. */
  summaries: number;
  /**
   * #2615: what is recalled by meaning (see the header): earlier chapters in detail, and in Messages and the group
   * chat the older small memories chosen with them. Its own room beside `summaries`: 2,000 tokens at the default.
   */
  recall: number;
  /** The small memories: the recall pool holds at most this. */
  memories: number;
  /** About how many words the timeline's condensed head is asked for and checked against. */
  foldWords: number;
}

/**
 * The split of a memory size. The head is asked for at 0.45 of the story's part, at the estimator's 1.35 tokens a
 * word, which is a third of that part in words, to the nearest hundred: 2,200 words at 10,000 tokens, 4,300 at 20,000
 * and 6,500 at 30,000.
 */
export function memoryBudget(tokens: number = MEMORY_TOKENS_DEFAULT): MemoryBudget {
  const summaries = (tokens * 65) / 100;
  return {
    summaries,
    recall: tokens / 10,
    memories: tokens / 4,
    foldWords: Math.round(summaries / 300) * 100,
  };
}

/** #2675: the condensed story so far among the saved summaries; no memory source key is ever this. */
export const SUMMARY_HEAD_KEY = "head";
/**
 * #2675: the longest summary the player may save, in characters. A chapter's summary is at most 1000 words and the
 * condensed head about 6,500 at the largest size (some 45,000 characters), so this leaves room for both. It does not
 * bound the story so far by itself (60,000 Han characters are some 40,000 tokens): the server refuses an edit whose
 * timeline is past the kit's own ceiling for it (S/memory/memory.ts `edit`).
 */
export const SUMMARY_TEXT_MAX = 60_000;
