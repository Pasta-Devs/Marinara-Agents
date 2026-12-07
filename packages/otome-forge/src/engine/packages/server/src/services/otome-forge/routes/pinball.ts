// ──────────────────────────────────────────────
// Otome Hearth: Pinball's routes (0.65.0)
// ──────────────────────────────────────────────
// POST /runs/:run/pinball/finish {li, round, me, partner} → PinballFinishResult {grants, capped, replay, starlight}
//                                                        A finish never calls a model or paints an image
//                                                        (S/minigames/pinball.ts), and is answered once per game id:
//                                                        the same body sent again (a lost answer, a double tap) is a
//                                                        replay that pays nothing
// POST /runs/:run/pinball/table {prompt?, negativePrompt?} → {art}: the tap that paints the table's backdrop (Paint,
//                                                        Retry, Repaint). ONE paid image; waits for it; never pays
//                                                        twice (S/minigames/pinball-table.ts)
// POST /runs/:run/pinball/table/prompt                   → {prompt, negativePrompt}; for the prompt review
// The best scores and the painted table come with GET /runs/:run/play (S/routes/claw.ts).
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import { z } from "zod";
import {
  PINBALL_ROUND_ID,
  PINBALL_SCORE_MAX,
  type PinballFinishResult,
} from "../../../../../client/src/features/otome-forge/shared/pinball.js";
import { OtomeForgeError, debugModeOf, parseBody, runParam, type OtomeRouter, type RouteDeps } from "../http.js";
import { isLiId, runDocTarget, stateId, unitId } from "../ids.js";
import { assertNotEnded } from "../hearth/hearth.js";
import { assertFreeToDate, assertNotHeld } from "../minigames/date-night.js";
import { finishPinballGame } from "../minigames/pinball.js";
import { paintTableNow, tablePromptFor } from "../minigames/pinball-table.js";
import { normalizeState } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import { ArtBody } from "./items.js";

const Score = z.number().int().min(0).max(PINBALL_SCORE_MAX);
const FinishBody = z.object({
  li: z.string().min(1).max(80),
  round: z.string().regex(PINBALL_ROUND_ID),
  me: Score,
  partner: Score,
});
const NoFields = z.object({});

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");

export function registerPinballRoutes(
  router: OtomeRouter,
  deps: Pick<RouteDeps, "store" | "handle" | "runtime" | "images" | "art">,
): void {
  const { store, handle } = deps;
  router.post(
    "/runs/:run/pinball/finish",
    handle(async (request) => {
      const body = parseBody(FinishBody, request.body);
      const { runId } = runParam(request);
      if (!isLiId(body.li)) throw liNotFound();
      const unit = await store.readDoc(unitId(runId, body.li), normalizeUnit);
      if (!unit) throw liNotFound();
      // As Kitty Cards': a game pays nothing, and is not counted, while his grievance with her stands.
      await assertFreeToDate(store, runId, body.li);
      const at = new Date().toISOString();
      const dayKey = forgeDayKey(Date.now());
      // Set by the change that was saved (updateDoc applies it again after a stale revision).
      let result = null as PinballFinishResult | null;
      const saved = await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
        if (!current.lis[body.li]) throw liNotFound();
        // Again on the state being written: the story may end, or his grievance begin, after the checks above.
        assertNotEnded(current);
        assertNotHeld(current, body.li);
        const finished = finishPinballGame(current, unit, body, { at, dayKey });
        result = finished.result;
        return finished.state;
      });
      if (!saved || !result) throw runNotFound();
      return result;
    }),
  );

  router.post(
    "/runs/:run/pinball/table",
    handle(async (request) => {
      const { prompt, negativePrompt } = parseBody(ArtBody, request.body);
      const art = await paintTableNow(deps, runParam(request).runId, {
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/pinball/table/prompt",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const { prompt, negativePrompt } = await tablePromptFor(deps, runParam(request).runId);
      return { prompt, negativePrompt };
    }),
  );
}
