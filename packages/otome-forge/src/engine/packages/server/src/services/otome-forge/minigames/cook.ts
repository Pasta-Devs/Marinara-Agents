// ──────────────────────────────────────────────
// Otome Hearth: Cook together's server side (#2542): a round's pay
// ──────────────────────────────────────────────
// The round runs in the client by SH/hearth.ts's rules, with a guest at her home. Nothing here calls a model or paints
// an image, and a round is no memory source: his reaction lines are the client's own.
//
// finishCookRound is the whole state change of a finished round, applied inside one revision-checked write of
// `${R}:state`, so the pay and the record land together, once:
// - a round id already in `hearth.cook.rounds` is a replay: the same answer, and nothing is paid again (each guest's
//   newest rounds are kept, as Kitty Cards' games are, schemas/state.ts keepClawRounds); the same id with another love
//   interest is a 409;
// - he must be a guest she can be with (S/hearth/hearth.ts assertGuest: 404, or 409 `locked` below the level that makes
//   him one and while his grievance with her stands), and the story not ended;
// - the result is the one its presses make (SH/hearth.ts cookResult), never the client's word for it;
// - every round pays 20 Starlight and 30 affection with him, and a delicious dish 20 Starlight more, within the day's
//   activity caps (S/state/rewards.ts grant). The caps limit rewards, never play.
// ponytail: the server trusts which presses landed within the daily activity cap, as Kitty Cards trusts its points; the
// ceiling is that someone calling the route by hand earns at most that cap, and the upgrade path is a start-token
// document holding the seed and the press times, so the server can judge each press.
import type { ActivityGrant, RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  AFFECTION_EARNINGS,
  STARLIGHT_EARNINGS,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  cookResult,
  type CookFinishInput,
  type CookFinishResult,
  type CookRound,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { assertGuest, assertNotEnded, hearthOf } from "../hearth/hearth.js";
import { OtomeForgeError } from "../http.js";
import { keepClawRounds } from "../schemas/state.js";
import { grant } from "../state/rewards.js";

function grantsOf(round: Pick<CookRound, "li" | "paid">): ActivityGrant[] {
  const grants: ActivityGrant[] = [];
  if (round.paid.starlight) grants.push({ source: "cook", starlight: round.paid.starlight });
  if (round.paid.affection) grants.push({ source: "cook", li: round.li, affection: round.paid.affection });
  return grants;
}

const resultFor = (round: CookRound, state: RunState, replay: boolean): CookFinishResult => ({
  result: round.result,
  grants: grantsOf(round),
  capped: round.capped,
  replay,
  starlight: state.wallet.starlight,
});

/**
 * The state after the round `input` is finished, and the answer (see the header). `dayKey` is the request's local
 * day.
 */
export function finishCookRound(
  state: RunState,
  input: CookFinishInput,
  { at, dayKey }: { at: string; dayKey: string },
): { state: RunState; result: CookFinishResult } {
  const hearth = hearthOf(state);
  const kept = hearth.cook.rounds.find((round) => round.id === input.gameId);
  if (kept) {
    if (kept.li !== input.li) throw new OtomeForgeError(409, "That round was cooked with someone else.", "conflict");
    return { state, result: resultFor(kept, state, true) };
  }
  assertNotEnded(state);
  assertGuest(state, input.li);
  const result = cookResult(input.hits);
  const starlight = STARLIGHT_EARNINGS.cookRound + (result === "delicious" ? STARLIGHT_EARNINGS.cookDelicious : 0);
  const affection = AFFECTION_EARNINGS.cookRound;
  const paid = grant(state, { source: "cook", starlight, li: input.li, affection }, dayKey);
  const round: CookRound = {
    id: input.gameId,
    li: input.li,
    at,
    dish: input.dish,
    hits: input.hits.filter(Boolean).length,
    result,
    paid: { starlight: paid.granted.starlight, affection: paid.granted.affection },
    capped: paid.granted.starlight < starlight || paid.granted.affection < affection,
  };
  const next: RunState = {
    ...paid.state,
    hearth: { ...hearth, cook: { rounds: keepClawRounds([...hearth.cook.rounds, round]) } },
  };
  return { state: next, result: resultFor(round, next, false) };
}
