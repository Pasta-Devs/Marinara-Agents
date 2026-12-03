// ──────────────────────────────────────────────
// Otome Hearth: Goodnight (#2587): its level, its length and its wire shapes
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles. A goodnight is an ASMR the love interest on Home gives the protagonist as they
// go to bed: only he speaks, there is no narration and the protagonist says nothing. It opens at affection level
// GOODNIGHT_LEVEL with him, and never while a rupture stands between them (the server refuses both with 409 `locked`).
// - One a night for each love interest: the local day's first request writes it (one model call, S/home/goodnight.ts,
//   S/prompts.ts goodnightMessages) and every later request that day reads the same one back.
// - With the story's voices on it is written to be listened to (`listen`): each spoken line is voiced, with its
//   delivery cues when Emotion cues are on, and with Sound cues on a sound is a line of its own. With voices off it is a
//   message to read, written without cues or sounds.
// - With the story's Haptics on a line may carry `haptic` cues, which the client starts as the playthrough reaches it.
// - It is not a scene of the story: nothing in the run's state, ledgers or story memory changes because of it.
// A night's lines are Segments (SH/api-types.ts):
//   a spoken line  { speaker: <his exact name>, text: <the line without cues>, voiced?: <the line as written>, haptic? }
//   a sound line   { speaker: "", text: "…", sound: <the words inside the brackets>, haptic? }
import type { LiId, Segment } from "./api-types";

/** The affection level with a love interest at which their goodnight opens (the maintainer's, 2026-12-02). */
export const GOODNIGHT_LEVEL = 5;

/** Whether a love interest at this affection level gives a goodnight. A rupture locks it too, which is checked apart. */
export const goodnightOpen = (level: number) => level >= GOODNIGHT_LEVEL;

/** The words a night's spoken lines come to, about: some six minutes aloud. */
export const GOODNIGHT_WORDS = 700;
/** The most words the prompt allows a night. */
export const GOODNIGHT_WORDS_MAX = 1000;
/** The fewest words a night's spoken lines may come to; a reply with fewer is sent back, as no goodnight. */
export const GOODNIGHT_WORDS_MIN = 250;
/** The most lines a night keeps, spoken and sound lines together; a reply with more is sent back. */
export const GOODNIGHT_LINES_MAX = 200;
/** The earlier nights whose gists the prompt sees, so he does not repeat himself. */
export const RECENT_GOODNIGHTS = 5;

/**
 * The stable ref of a night's line for the voice it is spoken with (the Engine keeps a clip under its ref, so a replay
 * costs nothing): `index` is the line's place in the night's lines.
 */
export const goodnightLineRef = (li: LiId, dayKey: string, index: number) => `goodnight:${li}:${dayKey}:${index}`;

/** One night's goodnight, as the client plays or shows it. */
export interface GoodnightView {
  li: LiId;
  /** The local day it was written for (YYYY-MM-DD in the request's time zone, as the note of the day's). */
  dayKey: string;
  title: string;
  /** Written to be listened to: the story's voices were on when it was written. */
  listen: boolean;
  /** Spoken lines and sound lines, in order (see the header). */
  lines: Segment[];
}

/** POST /runs/:run/home/goodnight {li} → tonight's goodnight from that love interest, written now if there is none. */
export interface GoodnightResult {
  goodnight: GoodnightView;
}
