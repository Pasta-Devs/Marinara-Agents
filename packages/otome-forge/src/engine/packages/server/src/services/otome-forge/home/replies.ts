// ──────────────────────────────────────────────
// Otome Forge: what P15 (line pack) and P16 (message of the day) send back, and its checks (plan M3 "Home server")
// ──────────────────────────────────────────────
// The prompts are in S/prompts.ts. Here: the reply shapes, and the check the repair turn names (S/home/lines.ts,
// S/home/note.ts, and the care note's S/care/care-note.ts): a question mark in any script.
import { z, type ZodType } from "zod";
import type {
  CookLines,
  KittyLines,
  PinballLines,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { NOTE_TEXT_MAX, type TimeOfDay } from "../../../../../client/src/features/otome-forge/shared/home.js";

/** A question mark in any script P15 and P16 may write: neither the note nor a line asks one. */
export const QUESTION_MARK = /[?？¿؟]/u;

// ── P15's reply: the line pack (the prompt: S/prompts.ts linePackMessages) ──

const line = z.string().max(400);
const lines = z.array(line).max(16);
const times = z.object({ morning: lines, day: lines, night: lines });
const claw = z.object({ cheer: lines, cheat: lines, win: lines, miss: lines, plush: lines });
const kitty = z.object({ start: lines, good: lines, cheat: lines, caught: lines, win: lines, lose: lines });
const pinball = z.object({
  start: lines,
  turn: lines,
  cheer: lines,
  good: lines,
  proud: lines,
  oops: lines,
  win: lines,
  lose: lines,
  draw: lines,
});
const cook = z.object({ start: lines, hit: lines, miss: lines, burnt: lines, fine: lines, delicious: lines });

type Times = Record<TimeOfDay, string[]>;

export interface LinePackReply {
  /** #2152: cheek in every pack and crotch under NSFW Heat; normalizeLinePack asks for the zones the world opens. */
  tap: { head: Times; cheek?: Times; heart: Times; hand: Times; crotch?: Times };
  /**
   * #2152: a face per zone, decoration only (C/lib/tap-mood.ts ZONE_FACE stands in), so any value parses and
   * normalizeLinePack keeps the faces that are one of the five: an odd one never costs a repair turn.
   */
  faces?: unknown;
  annoyed: string[];
  cold: string[];
  comfort?: string[] | null;
  claw?: { cheer: string[]; cheat: string[]; win: string[]; miss: string[]; plush: string[] } | null;
  /** 0.35.0: Kitty Cards' lines, written with the claw lines. */
  kitty?: KittyLines | null;
  /** 0.66.0: Pinball's lines, written with the claw lines. */
  pinball?: PinballLines | null;
  /** #2722: Cook together's lines, written with the claw lines. */
  cook?: CookLines | null;
}

export const LinePackReplySchema: ZodType<LinePackReply> = z.object({
  tap: z.object({ head: times, cheek: times.optional(), heart: times, hand: times, crotch: times.optional() }),
  faces: z.unknown().optional(),
  annoyed: lines,
  cold: lines,
  comfort: lines.nullable().optional(),
  claw: claw.nullable().optional(),
  kitty: kitty.nullable().optional(),
  pinball: pinball.nullable().optional(),
  cook: cook.nullable().optional(),
});

/**
 * One game's lines alone, for a fixed pack written before them (S/home/lines.ts writeGameLines): Kitty Cards' (0.35.0),
 * Pinball's (0.66.0) or Cook together's (#2722). The job asks for one; the others are absent.
 */
export interface GameLinesReply {
  kitty?: KittyLines;
  pinball?: PinballLines;
  cook?: CookLines;
}

export const GameLinesReplySchema: ZodType<GameLinesReply> = z.object({
  kitty: kitty.optional(),
  pinball: pinball.optional(),
  cook: cook.optional(),
});

// ── P16's reply: the message of the day (the prompt: S/prompts.ts noteMessages) ──

export interface NoteReply {
  text: string;
  face?: string | null;
  mood: { word: string; reason: string };
}

export const NoteReplySchema: ZodType<NoteReply> = z.object({
  text: z.string().min(1).max(NOTE_TEXT_MAX),
  face: z.string().max(40).nullable().optional(),
  mood: z.object({ word: z.string().min(1).max(60), reason: z.string().max(120) }),
});
