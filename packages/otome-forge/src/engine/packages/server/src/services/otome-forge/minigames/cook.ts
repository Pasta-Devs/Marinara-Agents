// ──────────────────────────────────────────────
// Otome Hearth: Cook together's server side (#2542): a round's pay and his memory of it
// ──────────────────────────────────────────────
// The round runs in the client by SH/hearth.ts's rules, with a guest at her home. Nothing here calls a model or paints
// an image: as a Kitty Cards game's (S/minigames/kitty.ts), a round's memory is written by us, and the kit records a
// `chat` source as it stands, with no model call. His reaction lines are his pack's, written ahead (#2722, GET /hearth's
// `cookLines`), or the client's own, and no part of it.
// The route (S/routes/hearth.ts) queues memory upkeep after a new round, as a finished Read Him set does. A round is
// played at her home right after Spend time, and a summary being written while a new source lands is not saved (the
// kit's rule for sources that change under it): without that upkeep the home scene's summary was dropped and nothing
// wrote it again until a later prompt's recall. With it, the job that is running goes round once more.
//
// finishCookRound is the whole state change of a finished round, applied inside one revision-checked write of
// `${R}:state`, so the pay and the record land together, once:
// - a round id already in `hearth.cook.rounds` is a replay: the same answer, and nothing is paid again (each guest's
//   newest rounds are kept, as Kitty Cards' games are, schemas/state.ts keepClawRounds); the same id with another love
//   interest is a 409;
// - he must be a guest she can be with (S/hearth/hearth.ts assertGuest: 404, or 409 `locked` below the level that makes
//   him one and while his grievance with her stands), and the story not ended;
// - the result is the one its steps make (SH/hearth.ts cookResult), never the client's word for it;
// - every round pays 20 Starlight and 30 affection with him, and a delicious dish 20 Starlight more, within the day's
//   activity caps (S/state/rewards.ts grant). The caps limit rewards, never play.
// ponytail: the server trusts which steps went right within the daily activity cap, as Kitty Cards trusts its points;
// the ceiling is that someone calling the route by hand earns at most that cap, and the upgrade path is a start-token
// document holding the seed and each step's inputs and times, so the server can judge each step by SH/hearth.ts.
//
// #2572: cookMemorySources makes each kept round a `chat` source with `audience: [li]`, titled private as a Kitty Cards
// game is: only his own readers and scenes he is in recall it, never the shared overview. Its text is the round's own
// facts and nothing else: the dish, how many steps went right and how it came out.
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import type { ActivityGrant, RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  AFFECTION_EARNINGS,
  STARLIGHT_EARNINGS,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  COOK_STEPS,
  cookResult,
  type CookDish,
  type CookFinishInput,
  type CookFinishResult,
  type CookResult,
  type CookRound,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { assertGuest, assertNotEnded, guestNames, hearthOf } from "../hearth/hearth.js";
import { OtomeForgeError } from "../http.js";
import { keepClawRounds } from "../schemas/state.js";
import { grant } from "../state/rewards.js";
import type { OtomeStore } from "../store.js";
import { orderOf } from "./claw.js";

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

// ── His private memory of each round ──

/** Each dish as his memory names it, in English (the client names it in the player's language). */
const DISH_MEMORY: Record<CookDish, string> = {
  omelette: "an omelette",
  soup: "soup",
  pancakes: "pancakes",
  dumplings: "dumplings",
};

/** How the dish came out, as his memory says it. */
const RESULT_MEMORY: Record<CookResult, string> = {
  burnt: "the dish came out burnt",
  fine: "the dish came out fine",
  delicious: "the dish came out delicious",
};

/** What he remembers of a round, in plain words and without pronouns: the round's own facts (`name` is his). */
export function cookMemoryText(round: CookRound, name: string, protagonist: string): string {
  const player = protagonist || "the protagonist";
  return [
    `${player} and ${name} cooked ${DISH_MEMORY[round.dish]} together at ${player}'s home.`,
    `${round.hits} of the ${COOK_STEPS.length} steps went right, and ${RESULT_MEMORY[round.result]}.`,
  ].join(" ");
}

/** Each kept round of a love interest the run still has, as a `chat` source only he recalls. */
export async function cookMemorySources(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: RunState,
  protagonist: string,
): Promise<ForgeMemorySource[]> {
  const { rounds } = hearthOf(state).cook;
  const names = await guestNames(
    store,
    runId,
    state,
    rounds.map((round) => round.li),
  );
  return rounds.flatMap((round) => {
    const name = names.get(round.li);
    if (!name) return [];
    return [
      {
        id: `cook:${round.id}`,
        kind: "chat" as const,
        // Private, as a Kitty Cards game is titled: a scene with others in it recalls it as theirs alone.
        title: `Cooking together with ${name} at the protagonist's home (private: only ${name} and the protagonist know how it went)`,
        content: cookMemoryText(round, name, protagonist),
        order: orderOf(state, round.at),
        audience: [round.li],
      },
    ];
  });
}
