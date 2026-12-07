// ──────────────────────────────────────────────
// Otome Hearth: Pinball's numbers, pay and wire shapes, shared by both bundles (0.65.0)
// ──────────────────────────────────────────────
// Pinball is played on a date with one love interest, taking turns: her ball, then his, PINBALL_BALLS each. The
// client runs the table (C/lib/pinball-physics.ts) and plays his balls itself, with no model call; the server pays her
// score (S/minigames/pinball.ts), trusting it within the day's caps as Kitty Cards' finish does.
//
// The scores are known to everyone: each love interest's best and hers (`best`) go into Messages and the group chat
// as one line (S/minigames/pinball.ts pinballStandings), so every love interest knows them, not only her partner.
import type { ActivityGrant, LiId, Paint } from "./api-types";
import { STARLIGHT_EARNINGS } from "./economy";

/** Balls each, played in turn: hers first. */
export const PINBALL_BALLS = 3;
/** The most a finish may name for either player (the server's check). */
export const PINBALL_SCORE_MAX = 9_999_990;
/** Her score buys STARLIGHT_EARNINGS.pinballScore for each step of this many points, up to PINBALL_SCORE_BONUS_MAX. */
export const PINBALL_SCORE_STEP = 5_000;
export const PINBALL_SCORE_BONUS_MAX = 80;

/** `p-<time base36>-<6 [a-z0-9]>`: made by the client when a game starts; a finish sent again names the same one. */
export const PINBALL_ROUND_ID = /^p-[0-9a-z]{1,12}-[0-9a-z]{6}$/;

/** What a game of hers pays in Starlight before the day's cap: the game, and more the higher she scored. */
export function pinballStarlight(score: number): number {
  const steps = Math.floor(Math.max(0, score) / PINBALL_SCORE_STEP);
  return STARLIGHT_EARNINGS.pinballGame + Math.min(PINBALL_SCORE_BONUS_MAX, steps * STARLIGHT_EARNINGS.pinballScore);
}

export type PinballResult = "win" | "lose" | "draw";
export const pinballResult = (me: number, partner: number): PinballResult =>
  me > partner ? "win" : me < partner ? "lose" : "draw";

/** POST /runs/:run/pinball/finish: both scores of a finished game. */
export interface PinballFinishInput {
  li: LiId;
  round: string;
  me: number;
  partner: number;
}

export interface PinballFinishResult {
  grants: ActivityGrant[];
  /** The day's caps held back some of what the game would have paid. */
  capped: boolean;
  /** The game was already paid: nothing was paid again. */
  replay: boolean;
  starlight: number;
}

/** A finished game, kept as Kitty Cards' are (each love interest's newest), for his memory of it. */
export interface PinballRound {
  id: string;
  li: LiId;
  /** His name when they played. */
  name: string;
  at: string;
  me: number;
  partner: number;
  paid: { starlight: number; affection: number };
  capped: boolean;
}

/** The best scores, kept beyond the rounds: hers, and each love interest's, with whom it was played. */
export interface PinballBest {
  me: number;
  lis: Record<LiId, number>;
}

/** `state.pinball`: the kept games, the best scores, and (with images on) the story's painted table. */
export interface PinballState {
  rounds: PinballRound[];
  best: PinballBest;
  /** The table's painted backdrop (S/minigames/pinball-table.ts): only a tap paints it. */
  table?: Paint;
}

/** GET /runs/:run/play's `pinball`. */
export interface PinballView {
  best: PinballBest;
  /** The painted table, or null before any paint. */
  table: Paint | null;
}

export const emptyPinball = (): PinballState => ({ rounds: [], best: { me: 0, lis: {} } });

/** Whether a game was played: her best counts from then on, even a best of 0 (a game records each partner's best). */
export const pinballPlayed = (best: PinballBest): boolean => best.me > 0 || Object.keys(best.lis).length > 0;
