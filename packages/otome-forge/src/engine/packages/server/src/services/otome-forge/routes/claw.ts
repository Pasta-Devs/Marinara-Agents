// ──────────────────────────────────────────────
// Otome Forge: the Dates hub's view and the Claw Machine (plan M5)
// ──────────────────────────────────────────────
// GET  /runs/:run/play                                      → PlayView: today's capped earnings, the plush shelf, and
//                                                             how each love interest plays (bible.play), whether a
//                                                             rupture stands between them or holds their dates, and
//                                                             their claw and cold lines; 0.35.0, with images on, Kitty
//                                                             Cards' painted kittens (`kittens`, `kittensPending`)
//                                                             and 0.65.0 Pinball's best scores and painted table
// POST /runs/:run/claw/finish {li, round, first, caught, cheered} → ClawFinishResult {grants, newPlush, firstPlush,
//                                                             line?, capped, replay, plush, starlight}
// A finish never calls a model or paints an image (S/minigames/claw.ts). GET /play only queues, in the background, the
// drawing of a love interest's own plush when they have none yet (#1954, S/minigames/plush.ts), his Kitty Cards
// (0.35.0) and Pinball (0.66.0) lines when his fixed pack was written before them (S/home/lines.ts ensureGameLines)
// and, with images on, the kittens' paints and free cut-outs (S/art/kittens.ts); it never waits for any of them.
// A finish is answered once per round id: the same body sent again (a lost answer, a double tap) is a replay that pays
// nothing.
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import { z } from "zod";
import {
  CLAW_MAX_CATCHES,
  CLAW_ROUND_ID,
  type ClawFinishResult,
} from "../../../../../client/src/features/otome-forge/shared/claw.js";
import { kittensView, queueKittenCutouts, queueKittens } from "../art/kittens.js";
import { pinballOf } from "../minigames/pinball.js";
import { tableView } from "../minigames/pinball-table.js";
import { ensureGameLines } from "../home/lines.js";
import {
  OtomeForgeError,
  debugModeOf,
  parseBody,
  reviewModeOf,
  runParam,
  type OtomeRouter,
  type RouteDeps,
} from "../http.js";
import { isLiId, runDocTarget, stateId, unitId, worldId } from "../ids.js";
import { finishClawRound, playView } from "../minigames/claw.js";
import { assertFreeToDate } from "../minigames/date-night.js";
import { ensurePlushArt } from "../minigames/plush.js";
import { normalizeState, readRun } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";

const ClawPlayer = z.enum(["me", "partner"]);
const FinishBody = z.object({
  li: z.string().min(1).max(80),
  round: z.string().regex(CLAW_ROUND_ID),
  first: ClawPlayer,
  caught: z.array(z.object({ prize: z.string().min(1).max(100), by: ClawPlayer })).max(CLAW_MAX_CATCHES),
  cheered: z.boolean(),
});

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");

export function registerClawRoutes(
  router: OtomeRouter,
  deps: Pick<RouteDeps, "store" | "handle" | "runtime" | "background" | "images" | "cutouts" | "art">,
): void {
  const { store, handle, runtime } = deps;
  router.get(
    "/runs/:run/play",
    handle(async (request) => {
      const { runId } = runParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const lis = Object.keys(run.state.lis);
      const debugMode = debugModeOf(request);
      // #2459: an ended story writes and draws no more.
      const ended = !!run.state.ended;
      // Each love interest's own plush is drawn once, in the background; until then theirs wears their look.
      if (!ended)
        void ensurePlushArt(deps, runId, lis, { debugMode }).catch((error: unknown) =>
          runtime.logger.warn(
            "[otome-forge] Plushies not queued: %s",
            error instanceof Error ? error.message : String(error),
          ),
        );
      // A fixed pack from before Kitty Cards (0.35.0) or Pinball's lines (0.66.0) gains his lines for that game; until
      // then the client plays the catalog's.
      if (!ended)
        for (const game of ["kitty", "pinball"] as const)
          void ensureGameLines(deps, runId, lis, game, { debugMode }).catch((error: unknown) =>
            runtime.logger.warn(
              "[otome-forge] %s lines not queued: %s",
              game,
              error instanceof Error ? error.message : String(error),
            ),
          );
      // 0.35.0: with images on, each painted kitten is cut out (free), and those owed are painted one at a time in the
      // background (or wait for the tap under Ask or review); nothing here waits for them.
      const shown = await queueKittenCutouts(deps, runId, run);
      const art = deps.art;
      if (art && !ended)
        void queueKittens(deps, runId, { debugMode, review: reviewModeOf(request), active: art.active });
      return {
        ...playView(run.state, run.units, run.world.content, forgeDayKey(Date.now())),
        ...kittensView(runId, shown, !!art),
        pinball: { best: pinballOf(run.state).best, table: tableView(runId, run.state) },
      };
    }),
  );

  router.post(
    "/runs/:run/claw/finish",
    handle(async (request) => {
      const body = parseBody(FinishBody, request.body);
      const { runId } = runParam(request);
      if (!isLiId(body.li)) throw liNotFound();
      const [unit, world] = await Promise.all([
        store.readDoc(unitId(runId, body.li), normalizeUnit),
        // #2152: the world's Heat decides whether his own plush line may be said.
        store.readDoc(worldId(runId), normalizeWorld),
      ]);
      if (!unit) throw liNotFound();
      if (!world) throw runNotFound();
      // #2156: a round pays nothing, and is not counted, while his grievance with her stands.
      await assertFreeToDate(store, runId, body.li);
      const at = new Date().toISOString();
      const dayKey = forgeDayKey(Date.now());
      // Set by the change that was saved (updateDoc applies it again after a stale revision).
      let result = null as ClawFinishResult | null;
      const saved = await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
        if (!current.lis[body.li]) throw liNotFound();
        const finished = finishClawRound(current, unit, body, { at, dayKey, content: world.content });
        result = finished.result;
        return finished.state;
      });
      if (!saved || !result) throw runNotFound();
      return result;
    }),
  );
}
