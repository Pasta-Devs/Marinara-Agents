// ──────────────────────────────────────────────
// Otome Hearth: the story memory's size (#2571, 0.53.0)
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles. Settings → Connections lets the player choose how many estimated tokens of
// each story prompt memory may use (`World.memoryTokens`; absent is the default). The server checks the value on save
// (S/routes/runs.ts) and sizes every run's memory from it (S/memory/memory.ts, S/story/canon.ts); the client steps it
// by MEMORY_TOKENS_STEP between the two ends.
// The size is always split the same way (the maintainer's, 2026-12-01):
// - three quarters for the story so far: the timeline (its condensed head and the chapter summaries after it,
//   Character Stories among them) and the earlier chapters long-term recall brings back in detail;
// - one quarter for the small memories: closed conversations, Snapshots, dates by their summaries, games and readings.
// #2615 (the maintainer's, 2026-12-03): in Messages and the group chat, a tenth of the size (`reserve`) is taken from
// the story so far's part for the older small memories their newest messages bring back by meaning, so there the story
// so far and the earlier chapters it brings back keep within three quarters less that tenth.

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
  /** The story so far: the timeline is condensed once it passes this, and recalled chapters must fit beside it. */
  summaries: number;
  /** The small memories: the recall pool holds at most this. */
  memories: number;
  /** About how many words the timeline's condensed head is asked for and checked against. */
  foldWords: number;
  /**
   * #2615: in Messages and the group chat, the room of the older small memories chosen by meaning, taken from
   * `summaries` there: 1,000 tokens at 10,000, 2,000 at 20,000.
   */
  reserve: number;
}

/**
 * The split of a memory size. The head is asked for at 0.45 of the story's part, at the estimator's 1.35 tokens a
 * word, which is a third of that part in words, to the nearest hundred: 2,500 words at 10,000 tokens, 5,000 at 20,000
 * and 7,500 at 30,000.
 */
export function memoryBudget(tokens: number = MEMORY_TOKENS_DEFAULT): MemoryBudget {
  const summaries = (tokens * 3) / 4;
  return { summaries, memories: tokens / 4, foldWords: Math.round(summaries / 300) * 100, reserve: tokens / 10 };
}
