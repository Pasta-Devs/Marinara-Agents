// ──────────────────────────────────────────────
// Otome Forge: the art of items won on Wish (plan M4 "First open", §1.8): Memory, Moment and Snapshot illustrations, every look, and a couple set's
// pair portrait
// ──────────────────────────────────────────────
// An item's art is painted once, on its first open (S/items/open.ts), and only under the player's image settings: with
// an image connection; waiting for the tap while Ask before painting is on or the player reviews image prompts (the
// Engine's reviewImagePromptsBeforeSend); with the world's image rating and an adult tag for every person (the rating
// itself is held to the 18+ gate where it is set). Its record is `item.art`, with GF's rules for paid work
// (art/paint.ts): claimed `pending` (or `waiting-consent`) in one revision-checked write of the item, so concurrent
// opens paint once; checked again right before the paid call; saved only onto the record that asked; a failure is
// kept and repainted only on a tap; a `pending` record with no live paint in this process reads as `stopped`.
// - memory5: the CG from the item's English brief (P20), with each person in it as a reference (the protagonist's
//   persona avatar when she is in it; art/cg.ts cgSubjects), 768×1344, through generateBannerArt.
// - moment4: its saved premise (or title), with its own love interest and protagonist (when its saved cast names her
//   in any way art/cg.ts resolveCast knows), without another text call.
// - his-look5, his-look4: his new look (generateOutfit, 832×1216 full body on grey), keeping his card or portrait as
//   the likeness reference. her-look5, her-look4: the protagonist's.
// - date4: its place with nobody in it, painted as a scene's place is (#2303; a 5★ date's is its banner's art).
// A look's image, once ready, is added to its wearer's `outfits` (the kit's outfit shape), which is what makes it
// wearable; his faces for it are painted when he wears it (S/routes/wardrobe.ts, through M2b's expressions).
// Home cuts out his worn look and its ready faces lazily, on the next Home read (S/art/cutout.ts queueCutouts, plan M3
// "Cut-outs"), so a new look needs no cut-out call here.
// A banner's featured 5★ and the banner share one picture (S/wish/banners.ts): an open while the banner's art paints
// waits for it rather than paying again, and whichever of the two is painted first becomes the other's art too, in
// the same paint slot, so the other's paint queued behind it finds its record replaced and pays for nothing.
// A couple set's pair portrait is painted only by its tap ("Paint a pair portrait (1 image)"): both looks, both people,
// one paid image. It is kept in the Album (`state.album.cgs`, key `pair:<her look's id>`), so the state holds it once.
// #2299: a tap repaints a kept one; the old portrait stays on screen while it paints and after a failure, and once the
// new one is kept in its place the old image leaves the gallery.
import type {
  AlbumCg,
  Outfit,
  Paint,
  Player,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { parseAltFormItemId } from "../../../../../client/src/features/otome-forge/shared/alternate-form.js";
import {
  bannerKey,
  isLookKind,
  itemIdOf,
  parseBannerKey,
  type Item,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { OtomeForgeError } from "../http.js";
import { bannerId, itemId, playerId, runDocTarget, stateId, unitId, worldId } from "../ids.js";
import { normalizePlayer } from "../schemas/player.js";
import { STATE_LIMITS, keepNewest, normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeBanner, normalizeItem } from "../schemas/wish.js";
import { normalizeWorld } from "../schemas/world.js";
import { withPersonaImageAppearance } from "../setup/cast.js";
import type { OtomeArt } from "./expressions.js";
import { cgReferences, cgSubjects, loadedCutouts, outfitCutouts, resolveCast, warnUnmatched } from "./cg.js";
import { galleryRef, worldStyle, type ImageSubject, type PaintedImage } from "./image-client.js";
import {
  imagesOf,
  paintIsLive,
  paintRecord,
  paintSettled,
  paintSlot,
  paintView,
  readSubject,
  releaseReplacedImage,
  repainting,
  samePicture,
  startPaint,
  tapPaint,
  updateIfChanged,
  withKeptPicture,
  type ArtDeps,
  type PaintCheck,
  type PaintOwner,
} from "./paint.js";
import {
  type CaptionedPrompt,
  type CgPerson,
  type ImagePrompt,
  LOOK_SIZE,
  SCENE_SIZE,
  cgPrompt,
  lookPrompt,
  memoryArtBrief,
  placePrompt,
  withCaptionLines,
} from "../prompts.js";

export interface ItemArtDeps extends ArtDeps {
  /** The activation's art service: once torn down, nothing more is paid for. */
  art?: Pick<OtomeArt, "active">;
}

export interface ItemPaintOptions {
  debugMode: boolean;
  /** The player reviews image prompts first: the first open's paint waits for the tap, as with Ask before painting. */
  review?: boolean;
}

const ERROR_MAX = 300;

const notFound = (what: string) => new OtomeForgeError(404, `No such ${what}.`, "not-found");
const noConnection = () => new OtomeForgeError(503, "This world has no image connection.", "no-connection");
const itemTarget = (runId: string, id: string) => runDocTarget("item", itemId(runId, id));
/** The live-paint owner of an item's art. */
export const itemArtOwner = (id: string): PaintOwner => `item:${id}`;
const pairOwner = (hers: string): PaintOwner => `item:${hers}/pair`;
/** The Album's key for a couple set's pair portrait. */
export const pairKey = (hers: string) => `pair:${hers}`;
const activeOf = (deps: ItemArtDeps) => () => !deps.art || deps.art.active();
/** The live-paint owner of a banner's art; banner art is a scene paint like a story CG. */
export const bannerArtOwner = (key: string): PaintOwner => `cg:banner/${key}`;
/** True for its banner's featured 5★, whose picture is also the banner's art. */
const isFeatured = (item: Pick<Item, "id" | "banner">) => item.id === itemIdOf(item.banner, "f");
const bannerPaints = (runId: string, item: Pick<Item, "id" | "banner">) =>
  isFeatured(item) && paintIsLive(runId, bannerArtOwner(item.banner));

/** An illustrated reward or a look. Moments and legacy Snapshots use their saved text without another planner call. */
export const hasArt = (item: Pick<Item, "kind" | "cg" | "look" | "text" | "premise" | "title" | "place">) =>
  (item.kind === "date4" && !!item.place?.name.trim() && !!item.place.tags.trim()) ||
  (item.kind === "snapshot3" && !!item.text?.trim()) ||
  (item.kind === "moment4" && !!(item.premise?.trim() || item.title.trim())) ||
  (item.kind === "memory5" && !!item.cg?.brief.trim()) ||
  (isLookKind(item.kind) && !!item.look);

/** Whose look an item is: the protagonist (her-look*) or the love interest who wears it (his-look*). */
export const lookWearer = (item: Pick<Item, "kind" | "li">): "player" | `li:${string}` | null =>
  item.kind.startsWith("her-") ? "player" : item.kind.startsWith("his-") && item.li ? `li:${item.li}` : null;

/**
 * The item's art as the client should see it: a pending paint this process is not painting reads as stopped, and a
 * featured 5★ with none reads as pending while its banner's art (the same picture) paints.
 */
export function itemArtView(runId: string, item: Pick<Item, "id" | "art" | "banner">): Paint | null {
  const art = paintView(runId, itemArtOwner(item.id), item.art ?? undefined) ?? null;
  return !art && bannerPaints(runId, item) ? { state: "pending", at: new Date().toISOString() } : art;
}

/**
 * A featured 5★'s painted picture becomes its banner's art too, so the banner never pays for it again — and (0.24.0) a
 * repaint of it replaces the banner's copy of the picture it painted over. Never throws: the item's own art is saved
 * already, and its image must stay.
 */
async function shareWithBanner(
  deps: Pick<ArtDeps, "store" | "runtime">,
  runId: string,
  item: Item,
  replaced?: Paint | null,
): Promise<void> {
  const art = item.art;
  if (!isFeatured(item) || art?.state !== "ready") return;
  try {
    await updateIfChanged(
      deps.store,
      runDocTarget("banner", bannerId(runId, item.banner)),
      normalizeBanner,
      (banner) =>
        banner.key === item.banner && (banner.art?.state !== "ready" || samePicture(banner.art, replaced))
          ? { ...banner, art }
          : undefined,
    );
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] sharing item %s's art with its banner failed: %s",
      item.id,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * A painted look in the kit's outfit shape; null until it has a picture. A repaint keeps the picture it paints over on
 * its record (art/paint.ts repainting/withKeptPicture), so a look stays its wearer's while that paints and after a
 * failure: the picture on screen is still the one to wear, and the Wardrobe never drops the entry under it.
 */
export function outfitOf(item: Item): Outfit | null {
  const art = item.art;
  if (!isLookKind(item.kind) || !item.look || !art?.url) return null;
  return {
    id: item.id,
    name: item.look.name,
    outfitLine: item.look.outfitLine,
    url: art.url,
    ...(art.ref ? { ref: art.ref } : {}),
    at: art.at,
    ...(item.look.keepLikeness === false ? { keepLikeness: false } : {}),
  };
}

/**
 * Adds a painted look to its wearer's `outfits` (the wardrobe can wear it from then on), and (0.24.0) keeps that entry
 * on the picture a repaint of the look now shows. With `repoint`, only an entry already there is moved: a repaint of a
 * look's picture elsewhere (its banner's) never makes a look the player has not opened wearable. Resolves the wearer's
 * document as saved or as it stands, or null when the look is not painted or the run is gone.
 */
export async function addOutfit(
  deps: Pick<ArtDeps, "store">,
  runId: string,
  item: Item,
  { repoint = false }: { repoint?: boolean } = {},
): Promise<Unit | Player | null> {
  const outfit = outfitOf(item);
  const wearer = lookWearer(item);
  if (!outfit || !wearer) return null;
  const add = <T extends { outfits: Outfit[] }>(current: T) => {
    const at = current.outfits.findIndex((entry) => entry.id === outfit.id);
    if (at < 0) return repoint ? undefined : { ...current, outfits: [...current.outfits, outfit] };
    const existing = current.outfits[at]!;
    if (
      existing.url === outfit.url &&
      existing.name === outfit.name &&
      existing.outfitLine === outfit.outfitLine &&
      existing.keepLikeness === outfit.keepLikeness
    ) {
      return undefined;
    }
    const outfits = [...current.outfits];
    outfits[at] = outfit;
    return { ...current, outfits };
  };
  const saved =
    wearer === "player"
      ? await updateIfChanged(deps.store, runDocTarget("player", playerId(runId)), normalizePlayer, add)
      : await updateIfChanged(deps.store, runDocTarget("unit", unitId(runId, wearer.slice(3))), normalizeUnit, add);
  return saved?.value ?? null;
}

/**
 * Dresses the featured love interest and protagonist (in memory only, never written) in the 5★ outfits belonging to a
 * Memory's banner so its key image wears the banner's 5★ looks instead of whatever they currently wear at home:
 * - `memories-<n>`: `his-wardrobe-<n>-f` (for its love interest) and `my-wardrobe-<n>-f` (for the protagonist).
 * - `welcome-<n>`: `welcome-<n>-f2` (the newcomer's 5★ look).
 * Each look uses its painted picture when available (cut out for free by `outfitCutouts`); while unpainted it still
 * supplies the 5★ `outfitLine` with an empty `url` so `cgSubjects` sends the likeness avatar rather than a worn look.
 */
export async function dressForMemoryBanner<T extends Pick<RunDocuments, "units" | "player">>(
  store: Pick<ArtDeps["store"], "readDoc">,
  runId: string,
  item: Pick<Item, "kind" | "banner">,
  run: T,
): Promise<T> {
  if (item.kind !== "memory5") return run;
  const parsed = parseBannerKey(item.banner);
  if (!parsed) return run;
  const hisId =
    parsed.kind === "memories"
      ? itemIdOf(bannerKey("his-wardrobe", parsed.rotation), "f")
      : parsed.kind === "welcome"
        ? itemIdOf(item.banner, "f2")
        : null;
  const herId = parsed.kind === "memories" ? itemIdOf(bannerKey("my-wardrobe", parsed.rotation), "f") : null;
  if (!hisId && !herId) return run;
  const [hisLook, herLook] = await Promise.all([
    hisId ? readItem({ store }, runId, hisId) : null,
    herId ? readItem({ store }, runId, herId) : null,
  ]);
  const bannerOutfit = (lookItem: Item | null): Outfit | null => {
    if (!lookItem || !isLookKind(lookItem.kind) || !lookItem.look) return null;
    return (
      outfitOf(lookItem) ?? {
        id: lookItem.id,
        name: lookItem.look.name,
        outfitLine: lookItem.look.outfitLine,
        url: "",
        at: lookItem.createdAt,
        ...(lookItem.look.keepLikeness === false ? { keepLikeness: false } : {}),
      }
    );
  };
  const wear = <P extends { outfits: Outfit[]; wornOutfit?: string }>(person: P, outfit: Outfit): P => ({
    ...person,
    outfits: [...person.outfits.filter((entry) => entry.id !== outfit.id), outfit],
    wornOutfit: outfit.id,
  });
  const hisOutfit = hisLook?.kind === "his-look5" && hisLook.li ? bannerOutfit(hisLook) : null;
  const herOutfit = herLook?.kind === "her-look5" ? bannerOutfit(herLook) : null;
  if (!hisOutfit && !herOutfit) return run;
  return {
    ...run,
    units: hisOutfit ? run.units.map((unit) => (unit.id === hisLook!.li ? wear(unit, hisOutfit) : unit)) : run.units,
    player: herOutfit ? wear(run.player, herOutfit) : run.player,
  };
}

// ── Prompts ──

interface BuiltArt extends CaptionedPrompt {
  world: World;
  /** Paints the image with the built prompt (one paid call, uploaded to the gallery). */
  paint(connectionId: string, debugMode: boolean): Promise<PaintedImage>;
}

/** The prompt and the paid call for the item's art, built from the documents as they are now. */
async function buildItemArt(
  deps: ArtDeps,
  runId: string,
  item: Item,
  edited: Partial<ImagePrompt>,
  debugMode: boolean,
): Promise<BuiltArt> {
  if (!hasArt(item)) throw notFound("art for this item");
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  run.player = await withPersonaImageAppearance(deps.runtime, run.player);
  const images = imagesOf(deps);
  const style = await worldStyle(images, run.world.images);
  // #2303: a 4★ date's place, with nobody in it, as the Dates banner shows its 5★'s.
  if (item.kind === "date4" && item.place) {
    const place = item.place;
    const prompt = placePrompt({ name: place.name, tags: place.tags, world: run.world, style }, edited);
    return {
      ...prompt,
      world: run.world,
      paint: async (connectionId, debug) => {
        const image = await images.generateImage({
          connectionId,
          name: place.name,
          prompt: prompt.prompt,
          negativePrompt: prompt.negativePrompt,
          ...SCENE_SIZE,
          debugMode: debug,
        });
        return images.uploadToGallery({ image, name: place.name, prompt: prompt.prompt });
      },
    };
  }
  const privateScene = item.kind === "snapshot3" || item.kind === "moment4";
  if (item.kind === "memory5" || privateScene) {
    const li = privateScene ? run.units.find((unit) => unit.id === item.li) : null;
    if (privateScene && !li) throw notFound("love interest");
    // Older rewards have no English art brief. Keep their saved text as scene context, never reroll the banner or
    // pay a text model to rewrite it. Only its own love interest and protagonist can enter this private picture.
    const cg = privateScene
      ? {
          brief:
            item.cg?.brief ||
            (item.kind === "snapshot3"
              ? `Illustrate this saved everyday moment without adding events or people. Snapshot text: ${item.text}`
              : `Illustrate this saved Moment's premise without adding plot turns or people. Moment premise: ${item.premise?.trim() || item.title}`),
          // The protagonist when the saved cast names her in any way it may ("You", a title, her first name).
          cast: [
            li!.id,
            ...(!item.cg || resolveCast(item.cg.cast, [li!], run.player).some((member) => "player" in member)
              ? ["protagonist"]
              : []),
          ],
        }
      : item.cg!;
    // A 5★ Memory wears its rotation's (or welcome banner's) 5★ outfits rather than whatever LI/MC currently wear.
    const dressed = privateScene ? run : await dressForMemoryBanner(deps.store, runId, item, run);
    // 0.36.5: each person's outfit goes cut out first (free, art/cg.ts), for the paint and its prompt review alike.
    const subjects = await outfitCutouts(deps, runId, cgSubjects(cg.cast, li ? [li] : dressed.units, dressed.player));
    // Collectible illustrations stay clothed (at most Suggestive), independently of a later Character Story, a
    // Memory's cover too (#2467).
    const brief = privateScene ? cg.brief : memoryArtBrief(item.cg, item.title);
    const prompt = cgPrompt(
      {
        brief,
        people: subjects.map((subject) => subject.person),
        world: run.world,
        style,
        use: "clothed",
        references: cgReferences(subjects).labels,
      },
      edited,
    );
    return {
      ...prompt,
      world: run.world,
      paint: (connectionId, debug) => {
        warnUnmatched(deps.runtime.logger, `item ${item.id}`, subjects);
        return images.generateBannerArt({
          connectionId,
          // The Engine matches the override as `avatar:<slug of the first person's first name>`.
          name: subjects[0]?.person.name.split(/\s+/)[0] || "Memory",
          units: cgReferences(subjects).units,
          prompt: prompt.prompt,
          negativePrompt: prompt.negativePrompt,
          characterPrompts: prompt.characterPrompts,
          ...SCENE_SIZE,
          debugMode: debug,
        });
      },
    };
  }
  const wearer = lookWearer(item);
  if (!wearer) throw notFound("love interest");
  const subject = await readSubject(deps, runId, run.world, wearer, debugMode);
  // #2646: an alternate form paints a single figure from its own visualDescription:
  // - keepLikeness === false drops both the likeness reference and base identityLine;
  // - keepLikeness === true with a reference portrait omits base identityLine so original/disguised traits do not clash
  //   with the alternate form's description and cause image models to draw two figures side by side.
  const isAltForm = parseAltFormItemId(item.id) !== null;
  const keepLikeness = item.look!.keepLikeness !== false;
  const hasReference = keepLikeness && Boolean(subject.image.cardId || subject.image.portrait);
  const prompt = lookPrompt(
    {
      ...subject,
      ...(isAltForm ? { alternateForm: true } : {}),
      ...(isAltForm && hasReference ? { identityLine: "" } : {}),
      ...(keepLikeness ? {} : { identityLine: "", noLikenessReference: true }),
      outfitLine: item.look!.outfitLine,
      world: run.world,
      style,
      matte: true,
    },
    edited,
  );
  return {
    ...prompt,
    world: run.world,
    paint: keepLikeness
      ? (connectionId, debug) =>
          images.generateOutfit({
            connectionId,
            name: subject.name,
            // The likeness, never a look he wears: the card or persona avatar, else the base portrait.
            unit: { ...subject.image, outfits: [], who: subject.name },
            prompt: prompt.prompt,
            negativePrompt: prompt.negativePrompt,
            ...LOOK_SIZE,
            debugMode: debug,
          })
      : async (connectionId, debug) => {
          const name = item.look!.name || subject.name;
          const image = await images.generateImage({
            connectionId,
            name,
            prompt: prompt.prompt,
            negativePrompt: prompt.negativePrompt,
            ...LOOK_SIZE,
            debugMode: debug,
          });
          return images.uploadToGallery({ image, name, prompt: prompt.prompt });
        },
  };
}

/** The prompt the item's paint would send (the review dialog shows it), with `edited` text kept and made safe. */
export async function itemArtPrompt(
  deps: ArtDeps,
  runId: string,
  item: Item,
  edited: Partial<ImagePrompt> = {},
  debugMode = false,
): Promise<ImagePrompt> {
  return withCaptionLines(await buildItemArt(deps, runId, item, edited, debugMode));
}

// ── Painting ──

const readItem = (deps: { store: Pick<ArtDeps["store"], "readDoc"> }, runId: string, id: string) =>
  deps.store.readDoc(itemId(runId, id), normalizeItem).then((item) => (item?.id ? item : null));

/** Paints the item's art, which the caller has marked pending at `at`, in the connection's lane. */
async function paintItem(
  deps: ItemArtDeps,
  runId: string,
  item: Item,
  at: string,
  connectionId: string,
  { debugMode, consent, edited }: { debugMode: boolean; consent: boolean; edited?: Partial<ImagePrompt> },
): Promise<Paint | null> {
  // The picture this paint replaced, kept until the wearer has moved off it (released below).
  let replaced: Paint | undefined;
  const save = async (art: Paint) => {
    let previous: Paint | undefined;
    const saved = await updateIfChanged(deps.store, itemTarget(runId, item.id), normalizeItem, (current) => {
      if (!(current.id && current.art?.state === "pending" && current.art.at === at)) return undefined;
      previous = current.art;
      return { ...current, art: withKeptPicture(art, previous) };
    });
    if (!saved?.changed) return false;
    replaced ??= previous;
    // Still in the slot: the banner's own paint, queued behind this one, then finds its record replaced.
    await shareWithBanner(deps, runId, saved.value, previous);
    return true;
  };
  const left = await paintRecord(deps, {
    connectionId,
    label: `item ${item.id}`,
    active: activeOf(deps),
    async check(): Promise<PaintCheck> {
      const [current, world, banner] = await Promise.all([
        readItem(deps, runId, item.id),
        deps.store.readDoc(worldId(runId), normalizeWorld),
        isFeatured(item) ? deps.store.readDoc(bannerId(runId, item.banner), normalizeBanner) : null,
      ]);
      if (!current || !world || current.art?.state !== "pending" || current.art.at !== at) return "gone";
      // Its banner's art (the same picture) is painted: it is this item's art too, and nothing more is paid for.
      // 0.24.0: unless it is the very picture this repaint replaces, which the pending record still shows.
      if (banner?.key === item.banner && banner.art?.state === "ready" && !samePicture(banner.art, current.art)) {
        await save(banner.art);
        return "gone";
      }
      if (world.images.connectionId !== connectionId) return "stopped";
      if (!consent && world.images.ask) return "waiting-consent";
      return "paint";
    },
    // Built now, so the rating, latest look description, and everyone's looks are the ones in force at the paid call.
    paint: async () =>
      (await buildItemArt(deps, runId, (await readItem(deps, runId, item.id)) ?? item, edited ?? {}, debugMode)).paint(
        connectionId,
        debugMode,
      ),
    save,
  });
  const saved = await readItem(deps, runId, item.id);
  if (saved?.art?.state === "ready") {
    // The wearer's entry moves to the new picture before the old one is released: the Engine refuses to delete an image
    // a document still holds, so releasing first would leave the replaced picture in the gallery.
    await addOutfit(deps, runId, saved);
    // 0.24.0: a repaint replaces the picture it painted over; only a gallery image of ours is deleted.
    await releaseReplacedImage(deps, replaced, saved.art);
  }
  return left;
}

/**
 * The first open's paint: claims the item's art once (`pending`, or `waiting-consent` under Ask before painting or
 * prompt review) and paints it in the background. Without an image connection nothing is claimed: a later open with
 * one paints it then. Resolves the record as the open leaves it; never waits for the paint.
 */
export async function queueItemArt(
  deps: ItemArtDeps,
  runId: string,
  item: Item,
  { debugMode, review }: ItemPaintOptions,
): Promise<Paint | null> {
  // A featured 5★ whose banner's art is painting now waits for that picture (it becomes this item's art).
  if (!hasArt(item) || item.art || bannerPaints(runId, item)) return itemArtView(runId, item);
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  if (!world) throw notFound("Otome Hearth story");
  const connectionId = world.images.connectionId;
  if (!connectionId || !activeOf(deps)()) return null;
  const owner = itemArtOwner(item.id);
  const release = startPaint(runId, owner);
  // Another paint of it is live in this process: the open shows that one.
  if (!release) return itemArtView(runId, (await readItem(deps, runId, item.id)) ?? item);
  let handed = false;
  try {
    const wait = world.images.ask || review === true;
    const at = new Date().toISOString();
    const art: Paint = { state: wait ? "waiting-consent" : "pending", at };
    const claimed = await updateIfChanged(deps.store, itemTarget(runId, item.id), normalizeItem, (current) =>
      current.id && !current.art ? { ...current, art } : undefined,
    );
    if (!claimed) throw notFound("item");
    if (!claimed.changed || wait) return itemArtView(runId, claimed.value);
    handed = true;
    void paintItem(deps, runId, claimed.value, at, connectionId, { debugMode, consent: false })
      .catch((error: unknown) =>
        deps.runtime.logger.warn(
          "[otome-forge] painting item %s stopped: %s",
          item.id,
          error instanceof Error ? error.message : String(error),
        ),
      )
      .finally(release);
    return claimed.value.art;
  } finally {
    if (!handed) release();
  }
}

/** #2646: latest repaint request queued while an active paint of `${runId}|${itemId}` is still settling. */
const trailingRepaints = new Map<string, { deps: ItemArtDeps; options: ItemPaintOptions }>();

/**
 * #2646: schedules a background repaint of an item whose visual description or likeness setting changed (keeping any
 * existing picture on screen until the new one lands, or holding for consent under Ask before painting / prompt review).
 * If images are currently disconnected, records the owed repaint (`waiting-consent` with kept picture) so reconnecting
 * preserves it. If a paint is already live, queues one trailing repaint once it settles so newer edits are never lost.
 */
export async function requeueItemArt(
  deps: ItemArtDeps,
  runId: string,
  item: Item,
  { debugMode, review }: ItemPaintOptions,
): Promise<Paint | null> {
  if (!hasArt(item)) return itemArtView(runId, item);
  if (!item.art) return queueItemArt(deps, runId, item, { debugMode, review });
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  if (!world) throw notFound("Otome Hearth story");
  const connectionId = world.images.connectionId;
  if (!connectionId) {
    const at = new Date().toISOString();
    const held = await updateIfChanged(deps.store, itemTarget(runId, item.id), normalizeItem, (current) =>
      current.id
        ? { ...current, art: withKeptPicture({ state: "waiting-consent", at }, current.art ?? undefined) }
        : undefined,
    );
    return itemArtView(runId, held?.value ?? item);
  }
  if (!activeOf(deps)()) return itemArtView(runId, item);
  const owner = itemArtOwner(item.id);
  const release = startPaint(runId, owner);
  if (!release) {
    const key = `${runId}|${item.id}`;
    const alreadyWaiting = trailingRepaints.has(key);
    trailingRepaints.set(key, { deps, options: { debugMode, review } });
    if (!alreadyWaiting) {
      void paintSettled(runId, owner).then(async () => {
        const queued = trailingRepaints.get(key);
        trailingRepaints.delete(key);
        if (!queued || !activeOf(queued.deps)()) return;
        const latest = await readItem(queued.deps, runId, item.id);
        if (!latest || !hasArt(latest)) return;
        await requeueItemArt(queued.deps, runId, latest, queued.options).catch((error: unknown) =>
          queued.deps.runtime.logger.warn(
            "[otome-forge] trailing repaint for item %s stopped: %s",
            item.id,
            error instanceof Error ? error.message : String(error),
          ),
        );
      });
    }
    return itemArtView(runId, (await readItem(deps, runId, item.id)) ?? item);
  }
  let handed = false;
  try {
    const wait = world.images.ask || review === true;
    const at = new Date().toISOString();
    const claimed = await updateIfChanged(deps.store, itemTarget(runId, item.id), normalizeItem, (current) => {
      if (!current.id) return undefined;
      const next: Paint = wait
        ? withKeptPicture({ state: "waiting-consent", at }, current.art ?? undefined)
        : repainting(current.art, at);
      return { ...current, art: next };
    });
    if (!claimed) throw notFound("item");
    if (!claimed.changed || wait) return itemArtView(runId, claimed.value);
    handed = true;
    void paintItem(deps, runId, claimed.value, at, connectionId, { debugMode, consent: false })
      .catch((error: unknown) =>
        deps.runtime.logger.warn(
          "[otome-forge] repainting item %s stopped: %s",
          item.id,
          error instanceof Error ? error.message : String(error),
        ),
      )
      .finally(release);
    return claimed.value.art;
  } finally {
    if (!handed) release();
  }
}

/**
 * POST /runs/:run/items/:item/art: the tap that paints an owned item's art now (Ask's consent, a reviewed prompt, or
 * Retry), or (0.24.0) repaints a ready one. Waits for the paint and resolves the record as left; a tap while it paints
 * waits for that paint, so no tap pays twice. A repainted look's picture is its `outfits` entry's too.
 */
export async function paintItemNow(
  deps: ItemArtDeps,
  runId: string,
  id: string,
  { debugMode, edited }: { debugMode: boolean; edited?: Partial<ImagePrompt> },
): Promise<Paint | null> {
  const read = async () => {
    const item = await readItem(deps, runId, id);
    if (!item) throw notFound("item");
    if (!hasArt(item)) throw notFound("art for this item");
    return item;
  };
  // The banner's art is the same picture: a tap while it paints waits for it, and pays only if it did not land.
  const first = await read();
  // Only a picture that was already painted when the tap began is one the tap repaints (0.24.0). One that lands while the
  // tap waits for it — the banner's shared paint above — is the tap's answer, so adopting it is what keeps a tap from
  // paying twice for the same picture.
  const painted = first.art?.state === "ready";
  if (isFeatured(first)) await paintSettled(runId, bannerArtOwner(first.banner));
  return tapPaint(
    runId,
    async () => itemArtOwner(id),
    async () => {
      const art = itemArtView(runId, await read());
      return { value: art, art: art ?? undefined };
    },
    async () => {
      const current = await read();
      if (!painted && current.art?.state === "ready") {
        await addOutfit(deps, runId, current);
        return itemArtView(runId, current);
      }
      const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!world) throw notFound("Otome Hearth story");
      const connectionId = world.images.connectionId;
      if (!connectionId) throw noConnection();
      const at = new Date().toISOString();
      const claimed = await updateIfChanged(deps.store, itemTarget(runId, id), normalizeItem, (current) =>
        current.id ? { ...current, art: repainting(current.art, at) } : undefined,
      );
      if (!claimed) throw notFound("item");
      if (claimed.changed)
        await paintItem(deps, runId, claimed.value, at, connectionId, { debugMode, consent: true, edited });
      return itemArtView(runId, await read());
    },
  );
}

// ── A couple set's pair portrait ──

/** The last failed pair portrait per `${runId}|${hers}`, until one is painted (never stored). */
const pairFailures = new Map<string, Paint>();

/**
 * The pair portrait of the set whose her-look is `hers`: pending while it paints, failed after a tap that failed, and
 * ready once kept in the Album. A kept one's picture stays on the record while a repaint paints and after it failed
 * (#2299), as a repainted look's does.
 */
export function pairView(runId: string, cgs: readonly AlbumCg[], hers: string): Paint | null {
  const kept = cgs.find((entry) => entry.key === pairKey(hers));
  const picture = kept ? { url: kept.url, ref: kept.ref } : {};
  if (paintIsLive(runId, pairOwner(hers))) return { state: "pending", at: new Date().toISOString(), ...picture };
  const failure = pairFailures.get(`${runId}|${hers}`);
  if (failure) return { ...failure, ...picture };
  return kept ? { state: "ready", at: kept.at, ...picture } : null;
}

/** The couple set of `hers`: both items, owned and painted, or the reason the pair cannot be painted. */
async function readPair(deps: ArtDeps, runId: string, hers: string) {
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const her = await readItem(deps, runId, hers);
  if (!her || her.kind !== "her-look5" || !her.coupleWith) throw notFound("couple set");
  const his = await readItem(deps, runId, her.coupleWith);
  if (!his) throw notFound("couple set");
  const owned = new Set(run.state.owned.items);
  if (!owned.has(her.id) || !owned.has(his.id)) {
    throw new OtomeForgeError(409, "Both looks of the couple set are needed first.", "locked");
  }
  const herOutfit = outfitOf(her);
  const hisOutfit = outfitOf(his);
  if (!herOutfit || !hisOutfit) throw new OtomeForgeError(409, "Both looks need painting first.", "conflict");
  const unit = run.units.find((candidate) => candidate.id === his.li);
  if (!unit) throw notFound("love interest");
  return { run, her, his, unit, herOutfit, hisOutfit };
}

/** The pair portrait's prompt and the paid call, from both painted looks (each look is its wearer's reference). */
async function buildPair(deps: ArtDeps, runId: string, hers: string, edited: Partial<ImagePrompt>) {
  const pair = await readPair(deps, runId, hers);
  const { run, unit, herOutfit, hisOutfit } = pair;
  run.player = await withPersonaImageAppearance(deps.runtime, run.player);
  const style = await worldStyle(imagesOf(deps), run.world.images);
  const first = (name: string, fallback: string) => name.trim().split(/\s+/)[0] || fallback;
  const people: CgPerson[] = [
    {
      name: unit.name,
      identityLine: unit.identityLine || unit.bible?.look.identityLine || "",
      outfitLine: hisOutfit.outfitLine,
      presentation: unit.bible?.look.presentation ?? "person",
      // Each reference is the pair look itself, so it dresses them (0.36.5, cgPrompt).
      outfitPictured: true,
    },
    {
      name: run.player.name || "Protagonist",
      identityLine: run.player.look.identityLine,
      outfitLine: herOutfit.outfitLine,
      presentation: run.player.look.presentation,
      outfitPictured: true,
    },
  ];
  const him = first(unit.name, "them");
  const her = first(run.player.name, "the protagonist");
  // Knee-up rather than "in full view": two full bodies in a portrait frame leave each hand a few dozen pixels.
  const brief = `A couple portrait of ${him} and ${her} together, side by side and shown from the knees up, sharing a quiet moment, soft romantic light.`;
  const prompt = cgPrompt(
    {
      brief,
      people,
      world: run.world,
      style,
      use: "clothed",
      references: [`${him} in this outfit`, `${her} in this outfit`],
    },
    edited,
  );
  // One reference each, the pair's looks (each painted from its wearer's likeness): with his card's full body beside
  // his look, the model got two standing pictures of him and merged bodies (2026-11-03). Each look goes cut out of its
  // backdrop, as a scene's people do (0.36.7, art/cg.ts loadedCutouts, for the paint and its prompt review alike); one
  // that cannot be cut is sent as painted, since the look is what this portrait shows. A look that does not load
  // stops the paint: the labels say each picture is them in this outfit.
  const cutoutOf = await loadedCutouts(deps, runId, [
    { owner: unit.id, url: hisOutfit.url },
    { owner: "player", url: herOutfit.url },
  ]);
  const units: ImageSubject[] = [
    { kind: "character", portrait: cutoutOf(unit.id, hisOutfit.url) ?? hisOutfit.url, who: unit.name },
    {
      kind: "character",
      portrait: cutoutOf("player", herOutfit.url) ?? herOutfit.url,
      who: run.player.name || "Protagonist",
    },
  ];
  return { ...pair, ...prompt, units, name: first(unit.name, "Couple") };
}

export async function pairPrompt(
  deps: ArtDeps,
  runId: string,
  hers: string,
  edited: Partial<ImagePrompt> = {},
): Promise<ImagePrompt> {
  return withCaptionLines(await buildPair(deps, runId, hers, edited));
}

/**
 * POST /runs/:run/wardrobe/pair: the tap that paints the set's pair portrait (one image), or (#2299) repaints the one
 * kept. Waits for it; a second tap while it paints waits for that paint, so no tap pays twice. A failure is answered,
 * never stored: the offer stays, and its next tap tries again.
 */
export async function paintPairNow(
  deps: ItemArtDeps,
  runId: string,
  hers: string,
  { debugMode, edited = {} }: { debugMode: boolean; edited?: Partial<ImagePrompt> },
): Promise<Paint> {
  const key = `${runId}|${hers}`;
  const asked = new Date().toISOString();
  const cgs = async () => (await deps.store.readDoc(stateId(runId), normalizeState))?.album.cgs ?? [];
  const kept = async () => pairView(runId, await cgs(), hers);
  /** The portrait kept now, as ready: the tap's own answer, read while its paint is still live. */
  const keptReady = async (): Promise<Paint | null> => {
    const entry = (await cgs()).find((item) => item.key === pairKey(hers));
    return entry ? { state: "ready", at: entry.at, url: entry.url, ref: entry.ref } : null;
  };
  // Only the portrait kept when the tap began is one it repaints: one that lands while it waits is its answer.
  const first = await keptReady();
  const art = await tapPaint(
    runId,
    async () => pairOwner(hers),
    async ({ threw }) => {
      // A tap that waited on a paint answers with what it left, so a double tap never pays twice. A failure from before
      // this tap is no answer to it, nor (#2299) is the portrait it came to repaint, left as it was by a paint that was
      // refused: the tap then paints itself, or is refused in turn.
      const left = await kept();
      const stale = left?.state === "failed" ? left.at < asked : threw && samePicture(left, first);
      const answer = stale ? undefined : (left ?? undefined);
      return { value: answer ?? null, art: answer };
    },
    async (): Promise<Paint | null> => {
      const already = await keptReady();
      if (already && !samePicture(already, first)) return already;
      // Refused before it waits in the lane: no set, a half not owned or not painted, no connection.
      const connectionId = (await readPair(deps, runId, hers)).run.world.images.connectionId;
      if (!connectionId) throw noConnection();
      const images = imagesOf(deps);
      let painted: { image: PaintedImage; built: Awaited<ReturnType<typeof buildPair>> };
      try {
        painted = await paintSlot(connectionId, async () => {
          if (!activeOf(deps)()) throw new Error("Otome Hearth stopped before painting");
          // Built now, so the run, both looks, the rating (and its 18+ gate) and the connection are the ones in force
          // once it leaves the queue behind other paints. Building waits for the looks' free cut-outs (0.36.7), as a
          // scene paint waits for its people's; a connection changed during that wait paints on the one it started on.
          const built = await buildPair(deps, runId, hers, edited);
          if (built.run.world.images.connectionId !== connectionId) {
            throw new OtomeForgeError(409, "The image connection changed before painting; try again.", "conflict");
          }
          const image = await images.generateBannerArt({
            connectionId,
            name: built.name,
            units: built.units,
            prompt: built.prompt,
            negativePrompt: built.negativePrompt,
            characterPrompts: built.characterPrompts,
            ...SCENE_SIZE,
            debugMode,
          });
          return { image, built };
        });
      } catch (error) {
        // A refusal (the run, a look or the connection gone meanwhile) is answered as it is; nothing was paid for.
        if (error instanceof OtomeForgeError) throw error;
        const message = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_MAX);
        deps.runtime.logger.warn("[otome-forge] painting the pair portrait %s failed: %s", hers, message);
        const failed: Paint = { state: "failed", at: new Date().toISOString(), error: message };
        pairFailures.set(key, failed);
        return failed;
      }
      pairFailures.delete(key);
      const { image, built } = painted;
      const entry: AlbumCg = {
        key: pairKey(hers),
        url: image.url,
        ref: image.id ? galleryRef(image.id) : "",
        at: new Date().toISOString(),
        ...(built.his.li ? { li: built.his.li } : {}),
      };
      let saved = false;
      let replaced: AlbumCg | undefined;
      try {
        const result = await updateIfChanged(
          deps.store,
          runDocTarget("state", stateId(runId)),
          normalizeState,
          (current) => {
            const cgs = current.album.cgs;
            const at = cgs.findIndex((item) => item.key === entry.key);
            if (at < 0) {
              return {
                ...current,
                album: { ...current.album, cgs: keepNewest([...cgs, entry], STATE_LIMITS.album) },
              };
            }
            // A repaint takes the old portrait's place (and its date, so the Album keeps its order); a portrait kept
            // meanwhile by someone else stays.
            if (!samePicture(cgs[at], first)) return undefined;
            replaced = cgs[at];
            const next = [...cgs];
            next[at] = { ...entry, at: cgs[at]!.at };
            return { ...current, album: { ...current.album, cgs: next } };
          },
        );
        saved = !!result?.changed;
      } finally {
        // Kept already (another process) or the run was deleted: nothing refers to this image.
        if (!saved && image.id) await images.deleteGalleryImage(image.id);
      }
      if (saved) await releaseReplacedImage(deps, replaced, entry);
      // Once its portrait is saved this paint never throws, so a tap waiting on it takes that portrait (tapPaint
      // `threw`).
      return (await keptReady().catch(() => null)) ?? { state: "ready", at: entry.at, url: entry.url, ref: entry.ref };
    },
  );
  return art ?? { state: "failed", at: new Date().toISOString(), error: "The pair portrait was not painted." };
}
