// ──────────────────────────────────────────────
// Otome Hearth: the Hearth's routes (#2542): her own home, opened from Home once a love interest stands at level 10
// ──────────────────────────────────────────────
// GET  /runs/:run/hearth                              → HearthView: whether it is unlocked, the guests and who is at
//                                                       home (with his look and faces, as Home stands him up, and
//                                                       whether a rupture stands with him, with his cold lines, and
//                                                       #2722 his own Cook together lines), the room's design and the pieces she owns, the painted room and
//                                                       whether it still shows the room, today's letter while it
//                                                       waits and the opened ones, today's capped earnings, and the
//                                                       home scenes not read to their end. Before the unlock it
//                                                       answers `unlocked: false` with the starter room (never a 409)
// POST /runs/:run/hearth/design {wallpaper?, placed?, guest?} → {hearth}: the whole design, who is at home, or both,
//                                                       in one write. A body with no design (a guest change) leaves
//                                                       the stored one as it is. 400 for half a design, and for a
//                                                       piece that is not hers or does not fit
// POST /runs/:run/hearth/art {prompt?, negativePrompt?, design?} → {art}: the tap that paints the room (Paint, Retry,
//                                                       Repaint). ONE paid image; waits for it; never pays twice.
//                                                       `design` is the fingerprint the reviewed prompt came with:
//                                                       409 `conflict`, unpaid, once the room is no longer that one
// POST /runs/:run/hearth/art/prompt                   → {prompt, negativePrompt, design}; for the prompt review
//                                                       (`design`: the fingerprint of the room the prompt is for)
// POST /runs/:run/hearth/cook {gameId, li, dish, hits} → CookFinishResult {result, grants, capped, replay, starlight}:
//                                                       a finished Cook together round, paid once per game id; a new
//                                                       round queues memory upkeep (#2572)
// POST /runs/:run/hearth/letters/open                 → {letter}: today's letter, written by ONE model call the first
//                                                       time and read back after. 404 when none waits
// POST /runs/:run/hearth/letters/:id/drawing {prompt?, negativePrompt?} → {letter}: the tap that paints its drawing.
//                                                       ONE paid image; a ready one is answered as it is
// POST /runs/:run/hearth/letters/:id/drawing/prompt   → {prompt, negativePrompt}; for the prompt review
// POST /runs/:run/hearth/visit {li, mood}             → {key, resumed}: a home scene with him, made with no model call;
//                                                       the reader writes it (ONE model call) through the chapter
//                                                       routes (S/routes/story.ts) under its key
// Reading the Hearth paints nothing and never waits for a model: it queues, free, the cut-outs of the guest at home, as
// a Home read does, and (#2722), for each guest whose fixed pack was written before Cook together's lines, the one
// background job that writes only those (S/home/lines.ts ensureGameLines: 1 call per love interest, once). His cold
// lines and his Cook together lines are read from the pack he has (S/home/lines.ts linesView and servableFixed, which
// queue nothing), so Cook together never reads GET /play, whose read queues plush drawings, the other games' lines and
// kitten paints.
// Every POST answers 409 `locked` before the Hearth is unlocked, for a love interest who is no guest yet or whose
// grievance with her stands, and once the story has ended (S/routes/ended.ts: an ended story's Hearth only opens to
// look at). The paints answer 503 `no-connection` without an image connection; the letter may fail as any model call
// does (503, 413, 422, 502), and then nothing is stored. The pieces are bought in the Shop (S/routes/shop.ts).
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import { z } from "zod";
import {
  ACTIVITY_STARLIGHT_DAILY_CAP,
  OUTSIDE_AFFECTION_DAILY_CAP,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  COOK_DISHES,
  COOK_ROUND_ID,
  COOK_STEPS,
  HEARTH_MOODS,
  LETTER_ID,
  type CookFinishResult,
  type HearthSceneView,
  type HearthView,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  guestAtHome,
  hearthGuests,
  hearthOf,
  hearthUnlocked,
  openHomeScenes,
  ownedPieces,
  saveDesign,
  shownDesign,
  startVisit,
  waitingLetter,
} from "../hearth/hearth.js";
import { drawingPrompt, openLetter, paintDrawingNow, toLetterView } from "../hearth/letters.js";
import { ensureGameLines, linesView, servableFixed } from "../home/lines.js";
import { paintRoomNow, roomArtPrompt, roomArtView } from "../hearth/room-art.js";
import {
  OtomeForgeError,
  debugModeOf,
  param,
  parseBody,
  runParam,
  type OtomeRequest,
  type RegisterRoutes,
} from "../http.js";
import { chapterId, isLiId, runDocTarget, stateId } from "../ids.js";
import { finishCookRound } from "../minigames/cook.js";
import { normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { himAtHome, type HomeRouteDeps } from "./home.js";
import { ArtBody } from "./items.js";

const NoFields = z.object({});
const PieceId = z.string().min(1).max(80);
const DesignBody = z
  .object({
    wallpaper: PieceId.optional(),
    placed: z.record(z.string().max(20), PieceId).optional(),
    guest: z.string().min(1).max(80).nullable().optional(),
  })
  // The design comes whole (Decorate's Save) or not at all (a guest change, which leaves the stored one as it is).
  .refine((body) => (body.wallpaper === undefined) === (body.placed === undefined), {
    message: "A design needs both its wallpaper and its placed pieces.",
    path: ["placed"],
  });
const CookBody = z.object({
  gameId: z.string().regex(COOK_ROUND_ID),
  li: z.string().min(1).max(80),
  dish: z.enum(COOK_DISHES),
  hits: z.array(z.boolean()).length(COOK_STEPS.length),
});
const VisitBody = z.object({ li: z.string().min(1).max(80), mood: z.enum(HEARTH_MOODS) });
/** The room's paint: the reviewed prompt, and the design fingerprint POST .../hearth/art/prompt answered with it. */
const RoomArtBody = ArtBody.extend({ design: z.string().max(1000).optional() });

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");

/** The `:id` param as a letter's id, or a 404 (a malformed id names no letter). */
function letterParam(request: OtomeRequest): string {
  const id = param(request, "id");
  if (typeof id !== "string" || !LETTER_ID.test(id)) throw new OtomeForgeError(404, "No such letter.", "not-found");
  return id;
}

/** The Hearth as the client shows it on the local day `today` (see the header). */
export async function hearthView(
  deps: HomeRouteDeps,
  runId: string,
  run: RunDocuments,
  today: string,
): Promise<HearthView> {
  const { state, world } = run;
  const hearth = hearthOf(state);
  const pieces = await ownedPieces(deps.store, runId, hearth);
  const design = shownDesign(hearth, pieces);
  const guest = guestAtHome(state);
  const unit = guest ? run.units.find((entry) => entry.id === guest) : undefined;
  const guestState = guest ? state.lis[guest] : undefined;
  // Cook together's cold lines, read as GET /play reads them and with nothing queued, and (#2722) his own lines for
  // it, none during a rupture (he says a cold line instead).
  const lines = unit && guestState ? linesView(unit, guestState, world.content) : null;
  const cookLines = unit && lines && !lines.rupture ? servableFixed(unit, world.content)?.cook : undefined;
  const [standing, scenes] = await Promise.all([
    unit ? himAtHome(deps, runId, world, unit, run.player) : { look: null, faces: {} },
    // A scene's mood is on its chapter; there is one open scene a guest at most.
    Promise.all(
      openHomeScenes(state).map(async ({ key, li }): Promise<HearthSceneView[]> => {
        const mood = (await deps.store.readDoc(chapterId(runId, key), normalizeChapter))?.home?.mood;
        return mood ? [{ key, li, mood }] : [];
      }),
    ),
  ]);
  const waiting = waitingLetter(state, today);
  const earnedToday = state.daily.dayKey === today;
  return {
    unlocked: hearthUnlocked(state),
    ended: !!state.ended,
    starlight: state.wallet.starlight,
    images: !!world.images.connectionId,
    guests: hearthGuests(state),
    guest,
    ...standing,
    rupture: lines?.rupture ?? false,
    cold: lines?.cold ?? [],
    ...(cookLines ? { cookLines } : {}),
    design,
    pieces,
    art: roomArtView(runId, hearth, design),
    letters: {
      waiting: waiting ? toLetterView(runId, waiting) : null,
      kept: hearth.letters.map((letter) => toLetterView(runId, letter)).reverse(),
    },
    cook: {
      starlight: { earned: earnedToday ? state.daily.starlight : 0, cap: ACTIVITY_STARLIGHT_DAILY_CAP },
      affection: { earned: earnedToday ? { ...state.daily.affection } : {}, cap: OUTSIDE_AFFECTION_DAILY_CAP },
    },
    scenes: scenes.flat(),
  };
}

export const registerHearthRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;

  router.get(
    "/runs/:run/hearth",
    handle(async (request) => {
      const { runId } = runParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      // #2722: a guest's fixed pack from before Cook together's lines gains them in the background; until then the
      // game plays the catalog's. An ended story writes no more.
      const guests = hearthGuests(run.state).map((guest) => guest.li);
      if (!run.state.ended && guests.length)
        void ensureGameLines(deps, runId, guests, "cook", { debugMode: debugModeOf(request) }).catch((error: unknown) =>
          deps.runtime.logger.warn(
            "[otome-forge] cook lines not queued: %s",
            error instanceof Error ? error.message : String(error),
          ),
        );
      return hearthView(deps, runId, run, forgeDayKey(Date.now()));
    }),
  );

  router.post(
    "/runs/:run/hearth/design",
    handle(async (request) => {
      const body = parseBody(DesignBody, request.body);
      const { runId } = runParam(request);
      if (body.guest && !isLiId(body.guest)) throw liNotFound();
      await saveDesign(deps, runId, body);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      return { hearth: await hearthView(deps, runId, run, forgeDayKey(Date.now())) };
    }),
  );

  router.post(
    "/runs/:run/hearth/art",
    handle(async (request) => {
      const { prompt, negativePrompt, design } = parseBody(RoomArtBody, request.body);
      const { runId } = runParam(request);
      const art = await paintRoomNow(deps, runId, {
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
        reviewed: design,
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/hearth/art/prompt",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      return roomArtPrompt(deps, runParam(request).runId);
    }),
  );

  router.post(
    "/runs/:run/hearth/cook",
    handle(async (request) => {
      const body = parseBody(CookBody, request.body);
      const { runId } = runParam(request);
      if (!isLiId(body.li)) throw liNotFound();
      const at = new Date().toISOString();
      const dayKey = forgeDayKey(Date.now());
      // Set by the change that was saved (updateDoc applies it again after a stale revision).
      let result = null as CookFinishResult | null;
      const saved = await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (current) => {
        const finished = finishCookRound(current, body, { at, dayKey });
        result = finished.result;
        return finished.state;
      });
      if (!saved || !result) throw runNotFound();
      // #2572: a new round is new canon for his memory (S/minigames/cook.ts); a replayed one changed nothing.
      if (!result.replay) {
        void Promise.resolve(deps.memory?.maintain({ runId, debugMode: debugModeOf(request) })).catch(() => undefined);
      }
      return result;
    }),
  );

  router.post(
    "/runs/:run/hearth/letters/open",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const { runId } = runParam(request);
      const letter = await openLetter(deps, runId, { debugMode: debugModeOf(request) });
      return { letter: toLetterView(runId, letter) };
    }),
  );

  router.post(
    "/runs/:run/hearth/letters/:id/drawing",
    handle(async (request) => {
      const { prompt, negativePrompt } = parseBody(ArtBody, request.body);
      const { runId } = runParam(request);
      const letter = await paintDrawingNow(deps, runId, letterParam(request), {
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
      });
      return { letter };
    }),
  );

  router.post(
    "/runs/:run/hearth/letters/:id/drawing/prompt",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      return drawingPrompt(deps, runParam(request).runId, letterParam(request));
    }),
  );

  router.post(
    "/runs/:run/hearth/visit",
    handle(async (request) => {
      const { li, mood } = parseBody(VisitBody, request.body);
      const { runId } = runParam(request);
      if (!isLiId(li)) throw liNotFound();
      return startVisit(deps, runId, li, mood);
    }),
  );
};
