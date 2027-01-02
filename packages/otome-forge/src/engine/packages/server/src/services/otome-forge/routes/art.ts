// Otome Hearth: the scene art routes: places, story CGs and their unlock
// GET  /runs/:run/art/scene?key&i                          → SceneArt: the beat's places and CG with their paints, and
//                                                            each love interest's ready faces (the reader polls it
//                                                            while something is painting); in his 5★ look's
//                                                            first-wear scene, him in that look (`looks`; #2509:
//                                                            in any scene, the look it dresses him in), and
//                                                            `lookComing` while that look paints or is cut out;
//                                                            its recurring side speakers' sprites (`sides`)
// POST /runs/:run/art/place {place, prompt?, negativePrompt?} → {place, world}; paints that place now (the tap)
// POST /runs/:run/art/place/background {place, url}        → {place, world}; #2147: a background from the Engine's
//                                                            library as that place's picture, painting nothing
// POST /runs/:run/art/place/prompt {place}                 → {prompt, negativePrompt}; for the prompt review dialog
// POST /runs/:run/art/cg {key, i, prompt?, negativePrompt?}  → {art}; paints that beat's CG now (the tap)
// POST /runs/:run/art/cg/prompt {key, i}                   → {prompt, negativePrompt}
// POST /runs/:run/art/cg/seen {key, i}                     → {unlocked, album}; 409 until it is ready and shown
// POST /runs/:run/art/film {key, i}                        → {film}; #3169: makes that animated scene's film now, from
//                                                            the picture it has (Try again), and answers once it has
//                                                            started; the reader's scene poll brings the rest. 409
//                                                            while the picture is not painted: its own tap (art/cg)
//                                                            makes both. The film itself is served by S/art/film.ts
// POST /runs/:run/stickers                                 → {started}; the phone opened: with images on, the
//                                                            protagonist's five stickers start (#2044, once)
// POST /runs/:run/art/sticker {sticker, prompt?, negativePrompt?} → {art}; paints that sticker now (the tap)
// POST /runs/:run/art/sticker/prompt {sticker}             → {prompt, negativePrompt}
// POST /runs/:run/art/kitten {owner, repaint?, prompt?, negativePrompt?} → {art}; paints that Kitty Cards
//                                                            kitten now (`player` or a love interest's id,
//                                                            S/art/kittens.ts); `repaint`, the Album's
//                                                            Repaint, paints a painted one again
// POST /runs/:run/art/kitten/prompt {owner}                → {prompt, negativePrompt}
// POST /runs/:run/art/side {key, repaint?, prompt?, negativePrompt?} → {art}; paints that side character's sprite now
// POST /runs/:run/art/side/prompt {key}                    → {prompt, negativePrompt} (S/art/side-sprites.ts)
// A tap is the consent Ask before painting waits for, and the Retry for a failed or stopped paint: it waits for the
// paint and answers with the record as left (`ready`, or `failed` with Retry). A tap on a ready image changes nothing,
// and a second tap while one paints waits for that same paint, so no tap pays twice. An edited prompt keeps its
// rating and adult tags. Automatic paints start from the beat writer (OtomeArt.queueScenePaints), never from here.
// The looks' own art routes are in routes/setup.ts.
// A his-look5's first-wear scene (`story-<item>`, S/items/character-story.ts) is about that look, so he stands in it
// there instead of the look he wears on Home, on every read of it, also after he wears another: its image (the item's
// own art, so it shows the moment it is painted) cut out like every stage picture (free), and its faces only when a
// set is ready from wearing it. The scene can be read while the look still paints (the first open paints it in the
// background, or after Paint under Ask before painting): his worn look stands in meanwhile, and `lookComing` keeps the
// reader polling until he stands in the new one, cut out. A look waiting for Paint, failed or stopped is not waited
// for. No face set is painted for it here: faces are paid for when he wears a look (S/routes/wardrobe.ts), so the
// scene does not pay for one he may never wear. Worn now, it is his stage look already and needs nothing. A her-look5's
// first-wear scene pins nothing: the protagonist is never on stage, and he stands in the look he wears now.
// #2509: every other scene stands him in the look it dresses him in (S/story/scene-looks.ts), his everyday look too,
// whenever that is not the look he wears on Home: its cut-out once ready, and its faces once its set is, painted as the
// scene is served (S/story/beats.ts queueFaces). A chapter from before scene looks stands him in his Home look.
import { z } from "zod";
import type {
  SceneArt,
  SideSpriteView,
  Unit,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { cutoutsPending, queueCutouts } from "../art/cutout.js";
import { cgPromptFor, cgView, filmNow, markCgSeen, paintCgNow } from "../art/cg.js";
import { itemArtView, outfitOf } from "../art/outfits.js";
import { paintStickerNow, startPlayerStickers, stickerPromptFor } from "../art/stickers.js";
import { kittenPromptFor, paintKittenNow } from "../art/kittens.js";
import { STICKER_ID } from "../../../../../client/src/features/otome-forge/shared/stickers.js";
import { chooseBackground, paintPlaceNow, placePromptFor, readPlace, withPlaceViews } from "../art/places.js";
import { paintSideNow, sidePromptFor } from "../art/side-sprites.js";
import {
  debugModeOf,
  parseBody,
  runParam,
  type OtomeRequest,
  type RegisterRoutes,
  runNotFound,
  notFound,
} from "../http.js";
import { isChapterKey, isItemStoryKey } from "../ids.js";
import { CgLineSchema } from "../schemas/story.js";
import { CG_PEOPLE_MAX } from "../prompts.js";
import { readItem } from "../items/open.js";
import { wornLookUrl } from "../schemas/common.js";
import { cleanedFaces, facesComing, readRun, readyCutout, stageArtUrls } from "../schemas/state.js";
import { toWorldView } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";
import { readBeat, readChapter } from "../story/canon.js";
import { beatLooks, dressed, lookOf } from "../story/scene-looks.js";
import { BASE_LOOK } from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import { namesPerson, refreshSideLook, sceneSides } from "../story/side-cast.js";
import { SIDE_NAME_MAX, canonicalSideKey } from "../schemas/side-cast.js";

const PROMPT_MAX = 4000;
const BEAT_MAX = 99;

const Edited = {
  prompt: z.string().max(PROMPT_MAX).optional(),
  negativePrompt: z.string().max(PROMPT_MAX).optional(),
};
const PlaceName = z.string().min(1).max(120);
const PlacePromptBody = z.object({ place: PlaceName, savedPlace: PlaceName.optional() });
const PlaceBody = PlacePromptBody.extend(Edited);
const BackgroundBody = PlacePromptBody.extend({ url: z.string().min(1).max(2000) });
const BeatRef = { key: z.string().min(1).max(120), i: z.number().int().min(0).max(BEAT_MAX) };
// A key image's reviewed prompt carries each person's NovelAI caption as a paragraph of its own (S/prompts.ts cgPrompt
// showCaptions), so it has room for the shared prompt and one caption each.
const CgBody = z.object({
  ...BeatRef,
  // #3154: the line the player asks for a picture on.
  line: CgLineSchema.optional(),
  ...Edited,
  prompt: z
    .string()
    .max(PROMPT_MAX * (1 + CG_PEOPLE_MAX))
    .optional(),
});
const CgRefBody = z.object(BeatRef);
const CgPromptBody = z.object({ ...BeatRef, line: CgLineSchema.optional() });
const StickerRef = { sticker: z.string().regex(STICKER_ID) };
const StickerBody = z.object({ ...StickerRef, ...Edited });
const StickerRefBody = z.object(StickerRef);
// A love interest's id is at most 80 characters, as every other route reads it; one owed no kitten is a 404.
const KittenRef = { owner: z.string().min(1).max(80) };
const KittenBody = z.object({ ...KittenRef, repaint: z.boolean().optional(), ...Edited });
const KittenRefBody = z.object(KittenRef);
const SideRef = { key: z.string().min(1).max(SIDE_NAME_MAX) };
// `repaint` paints a sprite that is already there again (its Repaint chip); the other taps leave a ready one alone.
const SideBody = z.object({ ...SideRef, repaint: z.boolean().optional(), ...Edited });
const SideRefBody = z.object(SideRef);
const NoFields = z.object({});

/** A beat named by `key` and `i`, or a 404 (a malformed one names no beat). */
function beatRef(key: unknown, i: unknown): { key: string; i: number } {
  const index = typeof i === "string" && /^\d{1,2}$/.test(i) ? Number(i) : i;
  if (!isChapterKey(key)) throw notFound("chapter");
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > BEAT_MAX) {
    throw notFound("beat");
  }
  return { key, i: index };
}

const queryOf = (request: OtomeRequest) =>
  request.query && typeof request.query === "object" ? (request.query as Record<string, unknown>) : {};

/** The his-look5 whose first-wear scene chapter `key` is (`story-<item>`), else null. */
async function firstWearItem(store: Pick<OtomeStore, "readDoc">, runId: string, key: string) {
  if (!isItemStoryKey(key)) return null;
  const item = await readItem(store, runId, key.slice("story-".length));
  return item?.kind === "his-look5" && item.li ? item : null;
}

export const registerArtRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;

  router.get(
    "/runs/:run/art/scene",
    handle(async (request) => {
      const { runId } = runParam(request);
      const query = queryOf(request);
      const { key, i } = beatRef(query.key, query.i);
      const [run, beat, item, chapter] = await Promise.all([
        readRun(store, runId),
        readBeat(store, runId, key, i),
        firstWearItem(store, runId, key),
        readChapter(store, runId, key),
      ]);
      if (!run) throw runNotFound();
      if (!beat) throw notFound("beat");
      // The look this scene is about once painted (a look's outfit id is its item's), on him while he does not wear it.
      const painted = item && outfitOf(item);
      const firstWear = (unit: Unit) =>
        painted && unit.id === item?.li && unit.wornOutfit !== painted.id ? painted : undefined;
      // #2509: else the look the scene dresses him in (S/story/scene-looks.ts), on him while it is not his Home look.
      const looksHere = chapter ? await beatLooks(store, runId, chapter, i) : null;
      const sceneLook = (unit: Unit) => {
        const look = looksHere ? lookOf(looksHere, unit.id) : (unit.wornOutfit ?? BASE_LOOK);
        if (look === (unit.wornOutfit ?? BASE_LOOK)) return undefined;
        if (look !== BASE_LOOK) return unit.outfits.find((outfit) => outfit.id === look);
        return unit.portrait ? { id: BASE_LOOK, url: unit.portrait } : undefined;
      };
      const standsIn = (unit: Unit) => firstWear(unit) ?? sceneLook(unit);
      const units = await Promise.all(
        run.units.map((unit) => queueCutouts(deps, runId, unit, stageArtUrls(run.world, unit, standsIn(unit)?.url))),
      );
      const faces: SceneArt["faces"] = {};
      const looks: NonNullable<SceneArt["looks"]> = {};
      for (const unit of units) {
        const look = standsIn(unit);
        const ready = cleanedFaces(run.world, unit, look?.url);
        if (ready) faces[unit.id] = ready;
        if (!look) continue;
        const cutout = readyCutout(unit, look.url);
        looks[unit.id] = {
          worn: { id: look.id, url: cutout ?? look.url },
          expressions: ready ?? {},
          cut: [cutout, ...Object.values(ready ?? {})].filter((url): url is string => !!url),
        };
      }
      // Its look still paints, or its free cut-out is on the way: the reader polls, with expressions off too.
      const lookComing =
        (!!item && !painted && itemArtView(runId, item)?.state === "pending") ||
        units.some((unit) => !!looks[unit.id] && cutoutsPending(runId, [unit]));
      // #2458: her friends who speak in this scene stand in their own sprites and faces, whatever the side toggle says.
      const speakers = [
        ...beat.segments,
        ...beat.choices.flatMap((choice) => choice.options.flatMap((o) => o.segments)),
      ]
        .filter((line) => !line.thought)
        .map((line) => line.speaker.trim());
      const friendSides: Record<string, SideSpriteView> = {};
      for (const friend of run.friends ?? []) {
        const names = [...new Set(speakers.filter((name) => namesPerson(name, friend.name)))];
        if (!names.length) continue;
        const unit = await queueCutouts(deps, runId, friend, stageArtUrls(run.world, friend));
        const base = wornLookUrl(unit);
        const cutout = readyCutout(unit, base);
        const sprite: SideSpriteView = {
          key: `friend:${unit.id}`,
          art: unit.art ?? null,
          ...(base ? { url: cutout ?? base } : {}),
          ...(cutout ? { cut: true as const } : {}),
          ...(cutoutsPending(runId, [unit]) || facesComing(run.world, unit) ? { coming: true as const } : {}),
          friend: true,
          faces: cleanedFaces(run.world, unit) ?? {},
        };
        for (const name of names) friendSides[name] = sprite;
      }
      const sideSprites = await sceneSides(deps, runId, run, beat);
      const sides = sideSprites || Object.keys(friendSides).length ? { ...sideSprites, ...friendSides } : undefined;
      const scene: SceneArt = {
        places: beat.places.map((place) => readPlace(run.world, runId, place.name) ?? place),
        cg: cgView(runId, beat),
        faces,
        // A first-wear look's faces come only from wearing it: only its free cut-outs are waited for here. A scene's
        // look gets its faces as it is served (S/story/beats.ts queueFaces), so they are waited for.
        facesComing: units
          .filter(
            (unit) =>
              (!firstWear(unit) &&
                facesComing(run.world, looksHere ? dressed(unit, lookOf(looksHere, unit.id)) : unit)) ||
              cutoutsPending(runId, [unit]),
          )
          .map((unit) => unit.id),
        ...(Object.keys(looks).length ? { looks } : {}),
        ...(lookComing ? { lookComing } : {}),
        ...(sides ? { sides } : {}),
      };
      return scene;
    }),
  );

  router.post(
    "/runs/:run/art/place",
    handle(async (request) => {
      const { place, savedPlace, prompt, negativePrompt } = parseBody(PlaceBody, request.body);
      const { runId } = runParam(request);
      const painted = await paintPlaceNow(deps, runId, place, {
        savedPlace,
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
      });
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      return { place: painted, world: toWorldView(withPlaceViews(runId, run.world)) };
    }),
  );

  router.post(
    "/runs/:run/art/place/background",
    handle(async (request) => {
      const { place, savedPlace, url } = parseBody(BackgroundBody, request.body);
      const { runId } = runParam(request);
      const chosen = await chooseBackground(deps, runId, place, url, savedPlace);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      return { place: chosen, world: toWorldView(withPlaceViews(runId, run.world)) };
    }),
  );

  router.post(
    "/runs/:run/art/place/prompt",
    handle(async (request) => {
      const { place, savedPlace } = parseBody(PlacePromptBody, request.body);
      const { runId } = runParam(request);
      const { prompt, negativePrompt } = await placePromptFor(deps, runId, place, {}, savedPlace);
      return { prompt, negativePrompt };
    }),
  );

  router.post(
    "/runs/:run/art/cg",
    handle(async (request) => {
      const body = parseBody(CgBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatRef(body.key, body.i);
      const art = await paintCgNow(deps, runId, key, i, {
        debugMode: debugModeOf(request),
        edited: { prompt: body.prompt, negativePrompt: body.negativePrompt },
        line: body.line,
      });
      return { art: art ?? null };
    }),
  );

  router.post(
    "/runs/:run/art/film",
    handle(async (request) => {
      const body = parseBody(CgRefBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatRef(body.key, body.i);
      return {
        film: await filmNow(deps, runId, key, i, { debugMode: debugModeOf(request), active: deps.art?.active }),
      };
    }),
  );

  router.post(
    "/runs/:run/art/cg/prompt",
    handle(async (request) => {
      const body = parseBody(CgPromptBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatRef(body.key, body.i);
      const { prompt, negativePrompt } = await cgPromptFor(deps, runId, key, i, {}, debugModeOf(request), body.line);
      return { prompt, negativePrompt };
    }),
  );

  router.post(
    "/runs/:run/stickers",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      return { started: await startPlayerStickers(deps, runParam(request).runId) };
    }),
  );

  router.post(
    "/runs/:run/art/sticker",
    handle(async (request) => {
      const body = parseBody(StickerBody, request.body);
      const { runId } = runParam(request);
      const art = await paintStickerNow(deps, runId, body.sticker, {
        debugMode: debugModeOf(request),
        edited: { prompt: body.prompt, negativePrompt: body.negativePrompt },
        active: deps.art?.active,
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/art/sticker/prompt",
    handle(async (request) => {
      const { sticker } = parseBody(StickerRefBody, request.body);
      const { prompt, negativePrompt } = await stickerPromptFor(deps, runParam(request).runId, sticker);
      return { prompt, negativePrompt };
    }),
  );

  router.post(
    "/runs/:run/art/kitten",
    handle(async (request) => {
      const body = parseBody(KittenBody, request.body);
      const art = await paintKittenNow(deps, runParam(request).runId, body.owner, {
        debugMode: debugModeOf(request),
        edited: { prompt: body.prompt, negativePrompt: body.negativePrompt },
        active: deps.art?.active,
        repaint: body.repaint === true,
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/art/kitten/prompt",
    handle(async (request) => {
      const { owner } = parseBody(KittenRefBody, request.body);
      const { prompt, negativePrompt } = await kittenPromptFor(deps, runParam(request).runId, owner);
      return { prompt, negativePrompt };
    }),
  );

  router.post(
    "/runs/:run/art/side",
    handle(async (request) => {
      const body = parseBody(SideBody, request.body);
      const key = canonicalSideKey(body.key);
      // A look written before canon names is written again before this tap paints (S/story/side-cast.ts).
      await refreshSideLook(deps, runParam(request).runId, key, debugModeOf(request));
      const art = await paintSideNow(deps, runParam(request).runId, key, {
        debugMode: debugModeOf(request),
        edited: { prompt: body.prompt, negativePrompt: body.negativePrompt },
        repaint: body.repaint,
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/art/side/prompt",
    handle(async (request) => {
      const key = canonicalSideKey(parseBody(SideRefBody, request.body).key);
      // The reviewed prompt is the one the paint will send, so an old look is written again first here too.
      await refreshSideLook(deps, runParam(request).runId, key, debugModeOf(request));
      const { prompt, negativePrompt } = await sidePromptFor(deps, runParam(request).runId, key);
      return { prompt, negativePrompt };
    }),
  );

  router.post(
    "/runs/:run/art/cg/seen",
    handle(async (request) => {
      const body = parseBody(CgRefBody, request.body);
      const { runId } = runParam(request);
      const { key, i } = beatRef(body.key, body.i);
      return markCgSeen(deps, runId, key, i);
    }),
  );
};
