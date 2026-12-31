// Otome Hearth: painted places. Each place a beat is set in is painted once, into world.places
// A place is recorded the first time a written beat names it, under placeKey(name), with the beat's English tags. With
// an image connection it is painted then, in the background, unless Ask before painting is on (or the player reviews
// image prompts): then it waits for the tap (`waiting-consent`). A place with no tags is never painted; it takes the
// tags of a later beat that describes it. Only a tap paints a failed or stopped place again, or repaints a
// ready one; an automatic pass always leaves a ready place alone. Without an image connection the place is kept with no
// gradient. Painting goes through paintRecord (art/paint.ts): one paid image at a time per connection, the record
// re-checked right before the call, and the image saved only onto the record that asked for it.
// #2147: the player may instead choose a background from the Engine's library for any place (chooseBackground), which
// paints nothing. With a connection and Ask before painting off, a new place is painted as soon as its beat is written,
// so the choice replaces it; Ask before painting lets places wait, to choose before anything is paid for.
// ponytail: the painting a background replaces is kept on the place (`painted`) and leaves the gallery only with the
// story, so a stray tap in the picker never loses a paid image; nothing shows it again yet. The upgrade path is a
// "Your painting" tile in the picker that sets it back.
// #2712: with Settings → Images & videos "Use my backgrounds" on, a place with no picture yet takes the library's closest
// background instead (art/library.ts), as a choice would, with or without an image connection.
import type { Paint, PlaceArt, World } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { placeKey, samePlace } from "../../../../../client/src/features/otome-forge/shared/places.js";
import { runForeground } from "../generation.js";
import { runNotFound, notFound, badRequest, conflict, busy, noConnection } from "../http.js";
import { runDocTarget, worldId } from "../ids.js";
import { makeRoom, normalizeWorld } from "../schemas/world.js";
import { GALLERY_REF_PREFIX, imageConnectionFor, worldStyle } from "./image-client.js";
import { libraryMatches } from "./library.js";
import { type ImagePrompt, SCENE_SIZE, placePrompt } from "../prompts.js";
import {
  imagesOf,
  paintIsLive,
  paintRecord,
  paintView,
  releaseReplacedImage,
  repainting,
  startPaint,
  tapPaint,
  updateIfChanged,
  withKeptPicture,
  type ArtDeps,
  type PaintCheck,
  type PaintOwner,
} from "./paint.js";

const NAME_MAX = 120;
const TAGS_MAX = 600;

export { placeKey };

const ownerOf = (key: string): PaintOwner => `place:${key}`;
const worldTarget = (runId: string) => runDocTarget("world", worldId(runId));
// A picker or prompt review can stay open while the story changes. Never redirect a choice
// to another painting if the saved record the player saw has disappeared.
function selectedKey(name: string, places: World["places"] | undefined, savedPlace?: string): string {
  if (!savedPlace) return placeKey(name, places);
  const key = placeKey(savedPlace);
  if (!samePlace(name, savedPlace) || places?.[key]?.name !== savedPlace) throw notFound("place in this story");
  return key;
}

/** A tap holds to the rule automatic paints keep: a place with no tags is never painted. */
const untagged = () => conflict("This place has no description to paint yet.");

/** The place as the client should see it: a pending paint this process is not painting reads as stopped. */
export function placeView(runId: string, key: string, place: PlaceArt): PlaceArt {
  const art = paintView(runId, ownerOf(key), place.art);
  return art ? { ...place, art } : place;
}

/** The world as the client should see it (S/schemas/world.ts toWorldView takes it): every place through placeView. */
export function withPlaceViews<T extends Pick<World, "places">>(runId: string, world: T): T {
  const places = Object.fromEntries(
    Object.entries(world.places).map(([key, place]) => [key, placeView(runId, key, place)]),
  );
  return { ...world, places };
}

/** The world's place for `name` as the client should see it, or null. */
export function readPlace(world: Pick<World, "places">, runId: string, name: string): PlaceArt | null {
  const key = placeKey(name, world.places);
  const place = world.places[key];
  return place ? placeView(runId, key, place) : null;
}

export interface PaintOptions {
  debugMode: boolean;
  /** The player is reviewing image prompts: an automatic paint waits for the tap, as with Ask before painting. */
  review?: boolean;
  /** False once the art service is torn down (S/art/expressions.ts createOtomeArt). */
  active?: () => boolean;
  /** Await only saved registration; paid images continue outside the run's foreground queue. */
  registrationOnly?: boolean;
  /** Record the places and paint nothing (an ended story): their Paint then works, and no image is paid for. */
  recordOnly?: boolean;
}

/** What an automatic paint does with a place's record: paint it, leave it waiting for the tap, or leave it be. */
function automatic(art: Paint | undefined, wait: boolean): "paint" | "wait" | "keep" {
  // Ready is never repainted; failed, stopped and a pending one left by a restart wait for a tap.
  if (art && art.state !== "waiting-consent") return "keep";
  return wait ? (art ? "keep" : "wait") : "paint";
}

/**
 * Records the beat's places and paints each new one in the background (or leaves it waiting for the tap). Never
 * throws: a failure is logged. Resolves once every paint it started has ended (tests wait on it).
 */
export async function paintBeatPlaces(
  deps: ArtDeps,
  runId: string,
  places: ReadonlyArray<{ name: string; tags: string }>,
  options: PaintOptions,
): Promise<void> {
  if (!places.length) return;
  // Include places already named in this beat. Recheck the latest save inside the run queue:
  // a different scene may have registered the same room while the library was being searched.
  const wantedFor = (world: World | null) => {
    const known = { ...world?.places };
    const wanted = new Map<string, { name: string; tags: string }>();
    for (const place of places) {
      const name = place.name.trim().slice(0, NAME_MAX);
      if (!name) continue;
      const key = placeKey(name, known);
      const first = wanted.get(key);
      if (first?.tags.trim()) continue;
      const entry = { name: first?.name ?? name, tags: place.tags.slice(0, TAGS_MAX) };
      wanted.set(key, entry);
      known[key] ??= entry;
    }
    return wanted;
  };
  // #2712: matched before anything is recorded, outside the run queue; a library choice is written as a ready place.
  const before = await deps.store.readDoc(worldId(runId), normalizeWorld).catch(() => null);
  const initial = wantedFor(before);
  if (!initial.size) return;
  const unpictured = (world: World, key: string) => {
    const art = world.places[key]?.art;
    return !art || art.state === "waiting-consent";
  };
  // The saved key may change during the lookup. Keep the match against the requested name.
  const matches =
    before?.images.library === true
      ? await libraryMatches(
          deps,
          before,
          [...initial].filter(([key]) => unpictured(before, key)).map(([, place]) => ({ key: place.name, ...place })),
        )
      : new Map<string, string>();
  /** A place's record after this beat, and what an automatic paint does with it (`mine`: this pass holds its paint). */
  const step = (current: World, key: string, place: { name: string; tags: string }, mine: boolean) => {
    const existing = current.places[key];
    // A place first named with no description (the planned one the narrator did not list) takes the tags a later beat
    // gives it, until it is painted; with none it is never painted (an image of nothing in particular).
    const retag = !!existing && !existing.tags.trim() && !!place.tags.trim() && existing.art?.state !== "ready";
    const record: PlaceArt = existing ? (retag ? { ...existing, tags: place.tags } : existing) : place;
    // #2712: with Use my backgrounds on, a place with no picture is never painted automatically: one with no match
    // (an empty or unreadable library) is recorded as a story without images records it.
    const action = options.recordOnly
      ? ("keep" as const)
      : current.images.library === true && unpictured(current, key)
        ? mine && matches.has(place.name)
          ? ("library" as const)
          : "keep"
        : mine && current.images.connectionId && record.tags.trim()
          ? automatic(record.art, current.images.ask || options.review === true)
          : "keep";
    return { existing, retag, record, action };
  };
  // Only the places this pass paints or leaves waiting are claimed: a tap on any other (a failed place's Retry) goes
  // ahead at once. One another request is painting right now is only recorded here.
  const releases = new Map<string, () => void>();
  const at = new Date().toISOString();
  /** The places with their new records, and the keys this call paints; null when nothing changes. */
  const plan = (current: World, wanted = wantedFor(current)) => {
    const next = { ...current.places };
    const paints: string[] = [];
    let changed = false;
    const named = (key: string) => wanted.has(key) || paintIsLive(runId, ownerOf(key));
    for (const [key, place] of wanted) {
      // A world at its place limit makes room for a place this beat names (S/schemas/world.ts makeRoom). Before, the
      // place was simply left out, so its scenes showed no background and Paint answered 404 ("No such place in this
      // story.") for it forever.
      if (!next[key] && !makeRoom(next, named)) continue;
      const { existing, retag, record, action } = step(current, key, place, releases.has(key));
      if (action === "library") {
        changed = true;
        next[key] = { ...record, art: { state: "ready", at, url: matches.get(place.name)! } };
        continue;
      }
      if (action === "paint") paints.push(key);
      if (action === "keep" && existing && !retag) continue;
      changed = true;
      next[key] =
        action === "keep"
          ? record
          : { ...record, art: { state: action === "wait" ? "waiting-consent" : "pending", at } };
    }
    return changed ? { places: next, paints } : null;
  };
  let claimed: string[] = [];
  let connectionId = "";
  try {
    if (options.registrationOnly) {
      const world = before;
      if (
        world &&
        [...initial].every(([key, place]) => {
          const { existing, retag, action } = step(world, key, place, true);
          return !!existing && !retag && action === "keep";
        })
      )
        return;
    }
    // The writer starts this without awaiting it inside its run queue. A served beat can then await registration
    // outside that queue, including an earlier pass, without waiting for either pass's paid image.
    await runForeground(runId, async () => {
      // Most beats revisit known places: then nothing is written.
      const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!world) return;
      const wanted = wantedFor(world);
      for (const [key, place] of wanted) {
        if (step(world, key, place, true).action === "keep") continue;
        const release = startPaint(runId, ownerOf(key));
        if (release) releases.set(key, release);
      }
      if (plan(world, wanted)) {
        const result = await updateIfChanged(deps.store, worldTarget(runId), normalizeWorld, (current) => {
          const planned = plan(current);
          claimed = planned?.paints ?? [];
          return planned ? { ...current, places: planned.places } : undefined;
        });
        connectionId = result ? (imageConnectionFor(result.value.images, "background") ?? "") : "";
        if (!result?.changed || !connectionId) claimed = [];
      }
    });
  } catch (error) {
    claimed = [];
    deps.runtime.logger.warn(
      "[otome-forge] places not recorded: %s",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    for (const [key, release] of releases) if (!claimed.includes(key)) release();
  }
  const painting = Promise.all(
    claimed.map((key) =>
      paintPlace(deps, runId, key, at, connectionId, { ...options, consent: false })
        .catch((error: unknown) =>
          deps.runtime.logger.warn(
            "[otome-forge] painting place %s stopped: %s",
            key,
            error instanceof Error ? error.message : String(error),
          ),
        )
        .finally(() => releases.get(key)?.()),
    ),
  );
  if (!options.registrationOnly) await painting;
}

/** The prompt a place's paint sends (the review dialog shows it), with `edited` text kept and made safe. */
export async function placePromptFor(
  deps: ArtDeps,
  runId: string,
  name: string,
  edited: Partial<ImagePrompt> = {},
  savedPlace?: string,
): Promise<ImagePrompt> {
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  if (!world) throw runNotFound();
  const place = world.places[selectedKey(name, world.places, savedPlace)];
  if (!place) throw notFound("place in this story");
  const style = await worldStyle(imagesOf(deps), world.images, "background");
  return placePrompt({ name: place.name, tags: place.tags, world, style }, edited);
}

/** Paints a place the caller has marked pending at `at`; resolves its record as left. */
async function paintPlace(
  deps: ArtDeps,
  runId: string,
  key: string,
  at: string,
  connectionId: string,
  options: PaintOptions & { consent: boolean; edited?: Partial<ImagePrompt> },
): Promise<Paint | null> {
  const ours = (world: World | null) => {
    const art = world?.places[key]?.art;
    return art?.state === "pending" && art.at === at;
  };
  const images = imagesOf(deps);
  /** The world as `check` read it, right before the paid call: the prompt is built from it. */
  let latest: World | null = null;
  return paintRecord(deps, {
    connectionId,
    label: `place ${key}`,
    active: options.active,
    async check(): Promise<PaintCheck> {
      latest = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!latest || !ours(latest)) return "gone";
      if (imageConnectionFor(latest.images, "background") !== connectionId) return "stopped";
      // An automatic paint waits for the tap once Ask before painting is turned on.
      if (!options.consent && latest.images.ask) return "waiting-consent";
      return "paint";
    },
    async paint() {
      // Built now, so the rating and the 18+ gate are the ones in force at the paid call.
      const world = latest!;
      const place = world.places[key]!;
      const style = await worldStyle(images, world.images, "background");
      const { prompt, negativePrompt } = placePrompt(
        { name: place.name, tags: place.tags, world, style },
        options.edited,
      );
      const image = await images.generateImage({
        connectionId,
        name: place.name,
        prompt,
        negativePrompt,
        ...SCENE_SIZE,
        debugMode: options.debugMode,
      });
      return images.uploadToGallery({ image, name: place.name, prompt });
    },
    async save(art) {
      let replaced: Paint | undefined;
      const result = await updateIfChanged(deps.store, worldTarget(runId), normalizeWorld, (current) => {
        if (!ours(current)) return undefined;
        replaced = current.places[key]!.art;
        return {
          ...current,
          places: { ...current.places, [key]: { ...current.places[key]!, art: withKeptPicture(art, replaced) } },
        };
      });
      if (!result?.changed) return false;
      // A repaint replaces the picture it painted over; only a gallery image of ours is deleted.
      if (result.value.places[key]?.art?.state === "ready")
        await releaseReplacedImage(deps, replaced, result.value.places[key]?.art);
      return true;
    },
  });
}

/**
 * POST /runs/:run/art/place: the tap that paints a place now (its consent, Retry, or a repaint of a ready one).
 * Waits for the paint and resolves the place as left; a tap while it is painting waits for that same paint, so no tap
 * pays twice.
 */
export async function paintPlaceNow(
  deps: ArtDeps,
  runId: string,
  name: string,
  {
    debugMode,
    edited,
    active,
    savedPlace,
  }: { debugMode: boolean; edited?: Partial<ImagePrompt>; active?: () => boolean; savedPlace?: string },
): Promise<PlaceArt> {
  const key = selectedKey(name, (await deps.store.readDoc(worldId(runId), normalizeWorld))?.places, savedPlace);
  const read = async () => {
    const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
    const place = world?.places[key];
    if (!place || (savedPlace && place.name !== savedPlace)) throw notFound("place in this story");
    return placeView(runId, key, place);
  };
  return tapPaint(
    runId,
    async () => ownerOf(key),
    async () => {
      const place = await read();
      return { value: place, art: place.art };
    },
    async () => {
      const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!world) throw runNotFound();
      if (!world.places[key]) throw notFound("place in this story");
      if (!world.places[key].tags.trim()) throw untagged();
      const connectionId = imageConnectionFor(world.images, "background");
      if (!connectionId) throw noConnection();
      const at = new Date().toISOString();
      const claim = await updateIfChanged(deps.store, worldTarget(runId), normalizeWorld, (current) => {
        const place = current.places[key];
        if (!place || (savedPlace && place.name !== savedPlace)) throw notFound("place in this story");
        if (!place.tags.trim()) throw untagged();
        return imageConnectionFor(current.images, "background") === connectionId
          ? { ...current, places: { ...current.places, [key]: { ...place, art: repainting(place.art, at) } } }
          : undefined;
      });
      if (!claim) throw runNotFound();
      if (claim.changed)
        await paintPlace(deps, runId, key, at, connectionId, { debugMode, consent: true, edited, active });
      return read();
    },
  );
}

/**
 * POST /runs/:run/art/place/background (#2147): a background from the Engine's library (the player's or a Game Assets
 * one) as the place's picture, chosen by the player; nothing is painted, and a place with no description can have one
 * too. A painting it replaces is kept as `painted` (the header). 400 for a url the library does not list, 409 `busy`
 * while the place paints, 404 for a place the story has not been to.
 */
export async function chooseBackground(
  deps: ArtDeps,
  runId: string,
  name: string,
  url: string,
  savedPlace?: string,
): Promise<PlaceArt> {
  const images = imagesOf(deps);
  if (!((await images.backgrounds?.()) ?? []).some((background) => background.url === url)) {
    throw badRequest("That background is not in your Engine library.");
  }
  const key = selectedKey(name, (await deps.store.readDoc(worldId(runId), normalizeWorld))?.places, savedPlace);
  const release = startPaint(runId, ownerOf(key));
  if (!release) throw busy("This place is being painted.");
  try {
    const art: Paint = { state: "ready", at: new Date().toISOString(), url };
    const world = await deps.store.updateDoc(worldTarget(runId), normalizeWorld, (current) => {
      const place = current.places[key];
      if (!place || (savedPlace && place.name !== savedPlace)) throw notFound("place in this story");
      // A ready place is never painted again, so it has at most this one painting to keep.
      const painted = place.art?.ref?.startsWith(GALLERY_REF_PREFIX) ? place.art : place.painted;
      return { ...current, places: { ...current.places, [key]: { ...place, art, ...(painted ? { painted } : {}) } } };
    });
    if (!world) throw runNotFound();
    return placeView(runId, key, world.places[key]!);
  } finally {
    release();
  }
}
