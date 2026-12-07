// ──────────────────────────────────────────────
// Otome Hearth: Pinball's server side (0.65.0): a game's pay, the best scores, and what the love interests know
// ──────────────────────────────────────────────
// The table runs in the client (C/lib/pinball-physics.ts), which also plays his balls. Nothing here calls a model or
// paints an image, and the route never starts memory upkeep: as a Kitty Cards game's (S/minigames/kitty.ts), a game's
// memory is written by us, and the kit records a `chat` source as it stands on the next upkeep.
//
// finishPinballGame is the whole state change of a finished game, applied inside one revision-checked write of
// `${R}:state`, so the pay, the record and the best scores land together, once:
// - a game id already in `pinball.rounds` is a replay: the same answer, and nothing is paid again; the same id with
//   another love interest is a 409;
// - every game pays SH/pinball.ts pinballStarlight(her score) and 30 affection with the partner, within the day's
//   activity caps (S/state/rewards.ts grant). The caps limit rewards, never play;
// - `best` keeps her best score and each love interest's own, beyond the kept games.
// ponytail: the server trusts the client's scores within PINBALL_SCORE_MAX and the daily cap, as Kitty Cards' finish
// trusts its points; someone calling the route by hand earns at most that cap and can name a best score. The upgrade
// path is a start-token document with the seed and the inputs, replayed on the server.
//
// pinballMemorySources makes each kept game a `chat` source with `audience: [li]`, as a Kitty Cards game is: the game
// itself is theirs. The scores are not: pinballStandings is one line every love interest's Messages and the group chat
// get (S/prompts.ts chatReplyMessages, groupChatMessages), so each of them knows hers and everyone's best.
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import type {
  ActivityGrant,
  LiId,
  RunState,
  Unit,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { AFFECTION_EARNINGS } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  emptyPinball,
  pinballPlayed,
  pinballResult,
  pinballStarlight,
  type PinballFinishInput,
  type PinballFinishResult,
  type PinballRound,
  type PinballState,
} from "../../../../../client/src/features/otome-forge/shared/pinball.js";
import { OtomeForgeError } from "../http.js";
import { clipText, keepClawRounds } from "../schemas/state.js";
import { grant } from "../state/rewards.js";
import { orderOf } from "./claw.js";

const NAME_MAX = 200;

export const pinballOf = (state: Pick<RunState, "pinball">): PinballState => state.pinball ?? emptyPinball();

function grantsOf(round: Pick<PinballRound, "li" | "paid">): ActivityGrant[] {
  const grants: ActivityGrant[] = [];
  if (round.paid.starlight) grants.push({ source: "pinball", starlight: round.paid.starlight });
  if (round.paid.affection) grants.push({ source: "pinball", li: round.li, affection: round.paid.affection });
  return grants;
}

const resultFor = (round: PinballRound, state: RunState, replay: boolean): PinballFinishResult => ({
  grants: grantsOf(round),
  capped: round.capped,
  replay,
  starlight: state.wallet.starlight,
});

/**
 * The state after the game `input` is finished with `unit` (his name), and the answer. A 409 for a game id already
 * used with another love interest. `dayKey` is the request's local day.
 */
export function finishPinballGame(
  state: RunState,
  unit: Pick<Unit, "name">,
  input: PinballFinishInput,
  { at, dayKey }: { at: string; dayKey: string },
): { state: RunState; result: PinballFinishResult } {
  const pinball = pinballOf(state);
  const kept = pinball.rounds.find((round) => round.id === input.round);
  if (kept) {
    if (kept.li !== input.li) throw new OtomeForgeError(409, "That game was played with someone else.", "conflict");
    return { state, result: resultFor(kept, state, true) };
  }
  const starlight = pinballStarlight(input.me);
  const affection = AFFECTION_EARNINGS.pinballGame;
  const paid = grant(state, { source: "pinball", starlight, li: input.li, affection }, dayKey);
  const round: PinballRound = {
    id: input.round,
    li: input.li,
    // By UTF-16 units, as the state's schema counts them: a longer name would drop the game (and its replay guard).
    name: clipText(unit.name, NAME_MAX),
    at,
    me: input.me,
    partner: input.partner,
    paid: { starlight: paid.granted.starlight, affection: paid.granted.affection },
    capped: paid.granted.starlight < starlight || paid.granted.affection < affection,
  };
  const best = {
    me: Math.max(pinball.best.me, input.me),
    lis: { ...pinball.best.lis, [input.li]: Math.max(pinball.best.lis[input.li] ?? 0, input.partner) },
  };
  const next: RunState = {
    ...paid.state,
    pinball: { ...pinball, rounds: keepClawRounds([...pinball.rounds, round]), best },
  };
  return { state: next, result: resultFor(round, next, false) };
}

// ── What they know ──

const points = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "point" : "points"}`;

/** What he remembers of a game, in plain words and without pronouns. */
export function pinballMemoryText(round: PinballRound, protagonist: string): string {
  const name = round.name || "they";
  const player = protagonist || "the protagonist";
  const result = pinballResult(round.me, round.partner);
  return [
    `${player} and ${name} played pinball together, taking turns.`,
    result === "win"
      ? `${player} won, ${points(round.me)} to ${round.partner.toLocaleString("en-US")}.`
      : result === "lose"
        ? `${name} won, ${points(round.partner)} to ${round.me.toLocaleString("en-US")}.`
        : `It was a draw, ${points(round.me)} each.`,
  ].join(" ");
}

/** Each kept game of a love interest the run still has, as a `chat` source only he recalls. */
export function pinballMemorySources(state: RunState, protagonist: string): ForgeMemorySource[] {
  return pinballOf(state)
    .rounds.filter((round) => state.lis[round.li])
    .map((round) => ({
      id: `pinball:${round.id}`,
      kind: "chat" as const,
      // Private, as a Kitty Cards game is titled: a scene with others in it recalls it as theirs alone.
      title: `Pinball with ${round.name || "a love interest"} (private: only ${round.name || "that love interest"} and the protagonist know how it went)`,
      content: pinballMemoryText(round, protagonist),
      order: orderOf(state, round.at),
      audience: [round.li as LiId],
    }));
}

/**
 * The best scores as one line every love interest is given (S/prompts.ts), highest first: hers and the best of each
 * love interest the run still has who played, a best of 0 included; "" before any game.
 */
export function pinballStandings(
  state: Pick<RunState, "pinball" | "lis">,
  units: ReadonlyArray<Pick<Unit, "id" | "name">>,
  protagonist: string,
): string {
  const { best } = pinballOf(state);
  const scores = [
    ...(pinballPlayed(best) ? [{ name: protagonist || "the protagonist", score: best.me }] : []),
    ...units
      .filter((unit) => state.lis[unit.id] && best.lis[unit.id] !== undefined)
      .map((unit) => ({ name: unit.name, score: best.lis[unit.id]! })),
  ].sort((a, b) => b.score - a.score);
  if (!scores.length) return "";
  return `Everyone knows the best Pinball scores so far: ${scores.map(({ name, score }) => `${name} ${score.toLocaleString("en-US")}`).join("; ")}.`;
}
