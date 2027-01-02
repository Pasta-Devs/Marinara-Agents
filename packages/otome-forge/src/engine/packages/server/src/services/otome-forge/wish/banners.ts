// Otome Hearth: banners: the 14-day rotation, Echoes, banner creation and banner art
// Rotation = floor(days(world created → today) / 14), both days in the request's time zone. A rotation's four banners
// (Memories, His Wardrobe, My Wardrobe, Dates) are created only on POST .../wish/open, never by a read: GET .../wish lists
// what exists and which kinds are missing. Past banners stay as Echoes, pullable with the same pity, and nothing
// expires. A rotation nobody opened is never created.
// A month's first rotation (its start day the 1st to the 14th, SH/wish.ts rotationSeason) is seasonal: its four banners
// are planned on that month's theme and keep it as `season`, which their views (Echoes too) carry for the badge. Any
// later rotation that month is the planner's free choice, as before; a banner written before 0.6.5 has no season.
// One P20 call plans all missing banners in the run's foreground queue. Concurrent opens share it.
// A banner's items are written first and the banner last, so a banner that
// exists always has its items; ids follow the banner (`memories-3-f`), so a retry after a failed write rewrites the
// same documents. A run deleted meanwhile gets nothing back: what was written is removed again.
// The featured love interest is the one featured least recently in that kind (never featured first, then cast order);
// My Wardrobe features His Wardrobe's love interest of the same rotation, and its 5★ pairs with his 5★ look.
// A banner's art is its featured item's own image (a Memory's key image, a look on its wearer), painted when the banner
// is created through the paid-paint rules (art/paint.ts): with an image connection, at once in the background, or held
// for a tap with Ask before painting or while the player reviews image prompts; a failed one waits for Retry. Once
// ready it is also the featured item's art, so the item's first open (S/items/open.ts) pays for nothing more.
// Owned Snapshots are private memory: itemMemorySources gives each to the kit as a `chat` with audience [its love
// interest], so only that love interest recalls it (S/memory/sources.ts).
// The view shows a look's art, and a wardrobe banner's, as its wearer's saved cut-out once ready (`cut` says so) and
// queues the missing ones, free, as Home does (S/art/cutout.ts viewCutouts); the client cleans the rest meanwhile.
// #2542: a banner's plan also writes one piece for her home, kept on the banner as `home` (a wallpaper on Memories, a
// furniture piece on every other): sold in the Shop once the Hearth is unlocked (S/routes/shop.ts), never pulled, and
// absent from a banner written before or whose plan gave none that reads.
// #2584: a love interest who arrives mid-story (S/story/introduce.ts) gets a welcome banner, kind "welcome", outside the
// rotation. It is owed (owedWelcome) once the chapter that brings them in, their arc's first, is planned, and only to
// the newest arc's newcomer: one of an earlier arc who never got one is not offered one. It is written by itself, one
// P20 call: a job of the background lane (S/background-queue.ts), queued as soon as that chapter is planned
// (startWelcomeBanner, from S/routes/story.ts), which yields to the player's own calls, so the chapter's first scene
// never waits behind it. POST .../wish/open writes it too, in the run's foreground queue: while that job still waits
// for an idle connection, when its call failed, or when the story is from before. One writes at a time
// (writeOwedWelcome), so the two never write it twice. Its key is `welcome-<n>`, n the arc's number, which its `rotation`
// holds too: never a fortnight's number. Everything on it is the newcomer's: two 5★s (a Memory, the featured item whose
// key image is the banner's art as on a Memories banner, and a look), two 4★s (a Moment and a look) and four 3★s (two
// looks and two Snapshots); no piece for her home, no season, no couple set. It is live for 14 days from the day it is
// written (in the request's time zone) and an Echo after, or as soon as a newer welcome banner is written: only the
// newest is live (SH/wish.ts bannerIsEcho, which every "is this an Echo" here asks). Banners are listed by their first
// day, then by kind (readBanners), so a welcome banner stands among the fortnight's it was written in.
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import { forgeDayKey } from "@forge-kit/time-zone-server.mjs";
import type {
  LiId,
  Paint,
  RunState,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { MAX_LEVEL } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import { hearthPieceId } from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  BANNER_ITEM_KINDS,
  BANNER_KINDS,
  ROTATION_KINDS,
  WELCOME_ITEM_KINDS,
  bannerIsEcho,
  bannerKey,
  isLookKind,
  itemIdOf,
  newestWelcome,
  parseBannerKey,
  pityView,
  rotationOf,
  rotationSeason,
  rotationWindow,
  welcomeBannerKey,
  welcomeWindow,
  type Banner,
  type BannerKind,
  type BannerView,
  type Item,
  type ItemSlot,
  type ItemView,
  type PityView,
  type RotationKind,
  type SelectorView,
  type WishOpenResult,
  type WishView,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { cgReferences, cgSubjects, cutLikeness, drawable, outfitCutouts, warnUnmatched } from "../art/cg.js";
import { viewCutouts } from "../art/cutout.js";
import { worldStyle, type ImageSubject, type PaintedImage } from "../art/image-client.js";
import { addOutfit, bannerArtOwner, dressForMemoryBanner, itemArtOwner, lookWearer } from "../art/outfits.js";
import {
  imagesOf,
  paintRecord,
  paintSettled,
  paintView,
  releaseReplacedImage,
  repainting,
  samePicture,
  startPaint,
  tapPaint,
  updateIfChanged,
  withKeptPicture,
  type PaintCheck,
} from "../art/paint.js";
import {
  type ImagePrompt,
  LOOK_SIZE,
  SCENE_SIZE,
  bannerPlanMessages,
  cgPrompt,
  lookPrompt,
  memoryArtBrief,
  momentBriefs,
  placePrompt,
  withCaptionLines,
} from "../prompts.js";
import { generateJson, resolveConnectionId, runForeground } from "../generation.js";
import { itemView } from "../items/open.js";
import { OtomeForgeError, type RouteDeps, runNotFound, notFound, conflict, noConnection } from "../http.js";
import {
  bannerId,
  chapterId,
  itemId,
  mainChapterKey,
  mainChapterNumber,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../ids.js";
import { normalizePlayer } from "../schemas/player.js";
import { levelIn, normalizeState, readCastUnits, readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeBanner, normalizeItem } from "../schemas/wish.js";
import { normalizeWorld } from "../schemas/world.js";
import { withPersonaImageAppearance } from "../setup/cast.js";
import type { OtomeStore } from "../store.js";
import { listArcs } from "../story/arc.js";
import { cancellable } from "../story/beats.js";
import { recallText } from "../story/canon.js";
import {
  BANNER_PLAN_TOKENS,
  BannerPlanSchema,
  RotationPlanSchema,
  WelcomePlanSchema,
  normalizeBannerPlan,
  normalizeWelcomePlan,
  type BannerPlan,
  type WelcomePlan,
} from "./replies.js";

export type WishDeps = Pick<
  RouteDeps,
  "runtime" | "store" | "images" | "memory" | "cancellation" | "cutouts" | "background"
>;

export { bannerArtOwner };

// Reading

/**
 * Every banner of the run, oldest first: by first day, then kinds in BANNER_KINDS order. #2584: never by `rotation`
 * across kinds, which is a story arc's number on a welcome banner and a fortnight's on any other; it only orders two
 * of one kind that start the same day (two welcome banners written that day).
 */
export async function readBanners(store: Pick<OtomeStore, "listRun">, runId: string): Promise<Banner[]> {
  return (await store.listRun("banner", runId))
    .map((record) => normalizeBanner(record.data))
    .filter(isComplete)
    .sort(
      (a, b) =>
        a.startsDay.localeCompare(b.startsDay) ||
        BANNER_KINDS.indexOf(a.kind) - BANNER_KINDS.indexOf(b.kind) ||
        a.rotation - b.rotation,
    );
}

/** A banner whose key, kind and rotation agree and that holds a full set of items. */
function isComplete(banner: Banner): boolean {
  const parsed = parseBannerKey(banner.key);
  return (
    !!parsed &&
    parsed.kind === banner.kind &&
    parsed.rotation === banner.rotation &&
    banner.items.five.length > 0 &&
    banner.items.four.length > 0 &&
    banner.items.three.length > 0
  );
}

export async function readBanner(store: Pick<OtomeStore, "readDoc">, runId: string, key: string) {
  if (!parseBannerKey(key)) return null;
  const banner = await store.readDoc(bannerId(runId, key), normalizeBanner);
  return banner && banner.key === key && isComplete(banner) ? banner : null;
}

export async function readItem(store: Pick<OtomeStore, "readDoc">, runId: string, id: string) {
  const item = await store.readDoc(itemId(runId, id), normalizeItem);
  return item && item.id === id ? item : null;
}

/** The items named, by id; one that does not exist is left out. */
export async function readItems(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  ids: readonly string[],
): Promise<Map<string, Item>> {
  const items = await Promise.all([...new Set(ids)].map((id) => readItem(store, runId, id)));
  return new Map(items.filter((item): item is Item => !!item).map((item) => [item.id, item]));
}

/** Every item id a banner holds, the 5★ first. */
export const bannerItemIds = (banner: Pick<Banner, "items">) => [
  ...banner.items.five,
  ...banner.items.four,
  ...banner.items.three,
];

/** The current rotation in the request's time zone, counted from the world's creation day, and `today` there. */
export function currentRotation(world: { createdAt: string }, now = Date.now()) {
  const today = forgeDayKey(now);
  // The kit reads a number (an ISO string would read as now), so the creation time goes in as milliseconds.
  const created = Date.parse(world.createdAt);
  const createdDay = Number.isFinite(created) ? forgeDayKey(created) : today;
  const number = rotationOf(createdDay, today);
  return { number, createdDay, today, ...rotationWindow(createdDay, number) };
}

/**
 * Whether a banner of the run is an Echo now (SH/wish.ts bannerIsEcho): `banners` are all of the run's, which say
 * which welcome banner is the newest. `at` is the currentRotation the caller already read, so a midnight between the
 * two reads cannot list a banner as both live and an Echo.
 */
export function echoCheck(
  world: { createdAt: string },
  banners: readonly Banner[],
  at: Pick<ReturnType<typeof currentRotation>, "number" | "today"> = currentRotation(world),
) {
  const { number, today } = at;
  const newest = newestWelcome(banners);
  return (banner: Pick<Banner, "kind" | "rotation" | "endsDay">) => bannerIsEcho(banner, number, today, newest);
}

// Views

/** An item as the client sees it (S/items/open.ts itemView: no key image brief, a Snapshot's text only once owned). */
export const toItemView = (runId: string, item: Item, owned: ReadonlySet<string>): ItemView =>
  itemView(runId, item, owned.has(item.id));

const bannerArtView = (runId: string, banner: Banner): Paint | null =>
  paintView(runId, bannerArtOwner(banner.key), banner.art ?? undefined) ?? null;

/**
 * The banner as the client sees it, or null while one of its items is missing. `echo`: it is a past banner (echoCheck).
 * #2584: `extraFive` holds a welcome banner's second 5★, so `five` stays the featured item.
 */
export function toBannerView(
  runId: string,
  banner: Banner,
  items: ReadonlyMap<string, Item>,
  owned: ReadonlySet<string>,
  echo: boolean,
): BannerView | null {
  const views = (ids: readonly string[]) => ids.map((id) => items.get(id)).filter((item): item is Item => !!item);
  const fives = views(banner.items.five);
  const [five, ...extraFive] = fives;
  const four = views(banner.items.four);
  const three = views(banner.items.three);
  if (
    !five ||
    fives.length !== banner.items.five.length ||
    four.length !== banner.items.four.length ||
    three.length !== banner.items.three.length
  ) {
    return null;
  }
  return {
    key: banner.key,
    kind: banner.kind,
    rotation: banner.rotation,
    startsDay: banner.startsDay,
    endsDay: banner.endsDay,
    ...(banner.season ? { season: banner.season } : {}),
    featuredLi: banner.featuredLi,
    title: five.title,
    echo,
    five: toItemView(runId, five, owned),
    ...(extraFive.length ? { extraFive: extraFive.map((item) => toItemView(runId, item, owned)) } : {}),
    four: four.map((item) => toItemView(runId, item, owned)),
    three: three.map((item) => toItemView(runId, item, owned)),
    art: bannerArtView(runId, banner),
  };
}

export function pityViews(state: Pick<RunState, "pity">): Record<BannerKind, PityView> {
  return Object.fromEntries(BANNER_KINDS.map((kind) => [kind, pityView(state.pity[kind])])) as Record<
    BannerKind,
    PityView
  >;
}

/**
 * Each love interest's Memory Selector, in cast order (S/wish/pull.ts claimSelector uses it): its choices are their
 * unowned Memories on Echoes, the banners whose keys `echoes` holds (echoCheck; #2584: a welcome banner's Memory too,
 * once its banner is one).
 */
export function selectorViews(
  runId: string,
  state: RunState,
  items: Iterable<Item>,
  owned: ReadonlySet<string>,
  echoes: ReadonlySet<string>,
): SelectorView[] {
  const all = [...items];
  const isEcho = (item: Item) => echoes.has(item.banner);
  return Object.keys(state.lis).map((li) => {
    const used = !!state.selector[li];
    const available = !used && levelIn(state, li) >= MAX_LEVEL;
    const choices = available
      ? all
          .filter((item) => item.kind === "memory5" && item.li === li && !owned.has(item.id) && isEcho(item))
          .map((item) => toItemView(runId, item, owned))
      : [];
    return { li, available, used, choices };
  });
}

/** Concurrent opens share the result, including a partial failure. Only a new tap can ask for a retry. */
type Opening = {
  readers: number;
  progress: { rotation: boolean; welcome: string | null };
  result: Promise<WishOpenResult["failed"]>;
};
const creating = new Map<string, { world: Promise<World | null>; rotations: Map<number, Opening> }>();
/** Runs whose welcome banner is being written by a background job or an open. */
const welcoming = new Set<string>();
// A tap can take over a welcome job before its admission slot opens. The queued job then stands down even
// if the player's attempt failed or was cancelled. The queue owns these marks so teardown releases them.
const claimedWelcomes = new WeakMap<NonNullable<WishDeps["background"]>, Set<string>>();
const welcomeJobKey = (runId: string, arc: number) => `${runId}:banner:${welcomeBannerKey(arc)}`;

/**
 * GET /runs/:run/wish. Never creates anything.
 * ponytail: reads every banner's ten items on each view; the ceiling is a few hundred banners (years of two-week
 * rotations), and the upgrade path is the item fields a view needs copied onto the banner document.
 */
export async function wishView(
  deps: Pick<WishDeps, "store" | "runtime" | "cutouts">,
  runId: string,
): Promise<WishView> {
  const { store } = deps;
  // Asked before the reads: a welcome banner that lands while they run then answers "on its way", never "owed".
  const welcomeOnItsWay = welcoming.has(runId);
  const [world, state, banners, player, owed] = await Promise.all([
    store.readDoc(worldId(runId), normalizeWorld),
    store.readDoc(stateId(runId), normalizeState),
    readBanners(store, runId),
    store.readDoc(playerId(runId), normalizePlayer),
    owedWelcome(store, runId),
  ]);
  if (!world || !state) throw runNotFound();
  const rotation = currentRotation(world);
  const isEcho = echoCheck(world, banners, rotation);
  const [items, units] = await Promise.all([
    readItems(store, runId, banners.flatMap(bannerItemIds)),
    readCastUnits(store, runId, state),
  ]);
  const owned = new Set(state.owned.items);
  const cutouts = viewCutouts(deps, runId);
  const wearers = new Map<string, Pick<Unit, "id" | "cutouts">>([
    ["player", { id: "player", cutouts: player?.cutouts ?? {} }],
    ...units.map((unit) => [`li:${unit.id}`, unit] as const),
  ]);
  /** A look's art (`look` is its item) as its wearer's cut-out once ready, which `cut` says. */
  const cutArt = <T extends { art: Paint | null; cut?: true }>(view: T, look: Pick<ItemView, "kind" | "li">): T => {
    const wearer = isLookKind(look.kind) ? wearers.get(lookWearer(look) ?? "") : undefined;
    const url = view.art?.state === "ready" ? view.art.url : undefined;
    const cutout = wearer && url ? cutouts.ready(wearer, url) : undefined;
    return cutout && view.art ? { ...view, art: { ...view.art, url: cutout }, cut: true } : view;
  };
  const views = banners
    .map((banner) => toBannerView(runId, banner, items, owned, isEcho(banner)))
    .filter((view): view is BannerView => !!view)
    // A banner's art is its featured 5★'s picture, on its wearer.
    .map((view) => ({
      ...cutArt(view, view.five),
      five: cutArt(view.five, view.five),
      // #2584: a welcome banner's 5★ look.
      ...(view.extraFive ? { extraFive: view.extraFive.map((item) => cutArt(item, item)) } : {}),
      four: view.four.map((item) => cutArt(item, item)),
      // #2303: a wardrobe banner's 3★ looks.
      three: view.three.map((item) => cutArt(item, item)),
    }));
  await cutouts.queue();
  // The current rotation's banners, then the welcome banner while it is live (its `rotation` is no fortnight's).
  const current = views
    .filter((view) => (view.kind === "welcome" ? !view.echo : view.rotation === rotation.number))
    .sort((a, b) => BANNER_KINDS.indexOf(a.kind) - BANNER_KINDS.indexOf(b.kind));
  return {
    starlight: state.wallet.starlight,
    banners: current,
    // Newest first.
    echoes: views.filter((view) => view.echo).reverse(),
    pity: pityViews(state),
    creating: creating.get(runId)?.rotations.get(rotation.number)?.progress.rotation ?? false,
    missing: ROTATION_KINDS.filter((kind) => !current.some((view) => view.kind === kind)),
    rotation: { number: rotation.number, startsDay: rotation.startsDay, endsDay: rotation.endsDay },
    selectors: selectorViews(
      runId,
      state,
      items.values(),
      owned,
      new Set(banners.filter(isEcho).map((banner) => banner.key)),
    ),
    welcome: { owed: owed ? [owed.li] : [], creating: welcomeOnItsWay },
  };
}

// Creating a rotation's banners

/**
 * The love interest featured least recently in `kind` (never featured first), ties in cast order. A welcome banner
 * (#2584) is no rotation's: a newcomer is still the one never featured.
 */
export function leastRecentlyFeatured(cast: readonly Unit[], banners: readonly Banner[], kind: RotationKind): Unit {
  const last = (li: string) =>
    banners.reduce(
      (latest, banner) =>
        banner.kind === kind && banner.featuredLi === li ? Math.max(latest, banner.rotation) : latest,
      -1,
    );
  return cast.reduce((best, unit) => (last(unit.id) < last(best.id) ? unit : best), cast[0]!);
}

/** The cast in setup order, each with a bible. */
const castOf = (run: RunDocuments) =>
  Object.keys(run.state.lis)
    .map((li) => run.units.find((unit) => unit.id === li && unit.bible))
    .filter((unit): unit is Unit => !!unit);

interface CreateOptions {
  debugMode: boolean;
  /** The run's Cancel (story-cancel-server): a Cancel stops the P20 call and every banner not written yet. */
  signal?: AbortSignal;
  /** The player reviews image prompts: the art waits for the tap, as with Ask before painting. */
  review: boolean;
  /** False once the package is torn down: nothing more is paid for. */
  active?: () => boolean;
  /** Holds launching the background paint until the caller flushes it (used so Memories paints after the 5★ looks). */
  deferPaint?: (start: () => void) => void;
}

/** A new item of banner `key` in `slot`, with nothing painted or written yet. */
const blankItem =
  (key: string, at: string) =>
  (slot: ItemSlot, kind: Item["kind"], li: string | null, title: string): Item => ({
    id: itemIdOf(key, slot),
    kind,
    banner: key,
    li,
    title,
    art: null,
    story: null,
    createdAt: at,
  });

/**
 * The items a plan writes, in banner order (5★, 4★s, then the 3★s: #2303, a wardrobe banner's looks before its
 * Snapshots). A date (#2303) is no one's: the player takes whoever they like on it.
 */
function itemsOf(
  key: string,
  kind: RotationKind,
  plan: BannerPlan,
  featured: Unit,
  coupleWith: string | undefined,
  at: string,
) {
  const kinds = BANNER_ITEM_KINDS[kind];
  const base = blankItem(key, at);
  const dated = (entry: { place?: Item["place"]; scenes?: number }) => ({
    ...(entry.place ? { place: entry.place } : {}),
    ...(entry.scenes ? { scenes: entry.scenes } : {}),
  });
  const five: Item = {
    ...base("f", kinds.five, kind === "dates" ? null : featured.id, plan.featured.title),
    ...(plan.featured.premise ? { premise: plan.featured.premise } : {}),
    ...(plan.featured.sex ? { sex: true } : {}),
    ...(plan.featured.look ? { look: plan.featured.look } : {}),
    ...(plan.featured.cg ? { cg: plan.featured.cg } : {}),
    ...(coupleWith ? { coupleWith } : {}),
    ...dated(plan.featured),
  };
  const four = plan.four.map((entry, index): Item => ({
    ...base(`a${index + 1}` as ItemSlot, kinds.four, entry.li, entry.title),
    ...(entry.premise ? { premise: entry.premise } : {}),
    ...(entry.sex ? { sex: true } : {}),
    ...(entry.look ? { look: entry.look } : {}),
    ...(entry.cg ? { cg: entry.cg } : {}),
    ...dated(entry),
  }));
  // His Wardrobe's 3★ looks are the featured love interest's; My Wardrobe's are the protagonist's.
  const looks = kinds.looks3
    ? plan.looks.map((entry, index): Item => ({
        ...base(`l${index + 1}` as ItemSlot, kinds.looks3!, kind === "his-wardrobe" ? featured.id : null, entry.title),
        look: entry.look,
      }))
    : [];
  const snapshots = plan.snapshots.map((entry, index): Item => ({
    ...base(`s${index + 1}` as ItemSlot, kinds.three, entry.li, entry.title),
    text: entry.text,
    ...(entry.cg ? { cg: entry.cg } : {}),
  }));
  return { five: [five], four, three: [...looks, ...snapshots] };
}

/**
 * #2584: the items a welcome banner's plan writes, every one `li`'s (the newcomer): the Memory (`f`, featured) and the
 * 5★ look (`f2`), the Moment (`a1`) and the 4★ look (`a2`), the everyday looks (`l1`, `l2`) and the Snapshots.
 */
function welcomeItemsOf(key: string, plan: WelcomePlan, li: LiId, at: string) {
  const kinds = WELCOME_ITEM_KINDS;
  const base = blankItem(key, at);
  const look = (slot: ItemSlot, kind: Item["kind"], entry: WelcomePlan["look5"]): Item => ({
    ...base(slot, kind, li, entry.title),
    look: entry.look,
  });
  const { title, ...memory } = plan.featured;
  return {
    five: [{ ...base("f", kinds.five[0], li, title), ...memory }, look("f2", kinds.five[1], plan.look5)],
    four: [
      { ...base("a1", kinds.four[0], li, plan.moment.title), premise: plan.moment.premise },
      look("a2", kinds.four[1], plan.look4),
    ],
    three: [
      ...plan.looks.map((entry, index) => look(`l${index + 1}` as ItemSlot, kinds.looks3, entry)),
      ...plan.snapshots.map((entry, index): Item => ({
        ...base(`s${index + 1}` as ItemSlot, kinds.three, li, entry.title),
        text: entry.text,
        ...(entry.cg ? { cg: entry.cg } : {}),
      })),
    ],
  };
}

/** Writes the banner (after its items) unless one is stored already; null when the run was deleted meanwhile. */
async function saveBanner(deps: WishDeps, runId: string, banner: Banner, items: Item[]): Promise<Banner | null> {
  const { store } = deps;
  const exists = async () => !!(await store.readDoc(worldId(runId), normalizeWorld));
  if (!(await exists())) return null;
  for (const item of items) {
    await store.mutateDoc(runDocTarget("item", itemId(runId, item.id)), normalizeItem, () => item);
  }
  // ponytail: a second server writing the same banner at once would rewrite its items under the first one's banner;
  // the ceiling is one Engine process per data directory (the foreground queue serializes within it), and the upgrade
  // path is items written inside the banner's own revision-checked document.
  const saved = await store.mutateDoc(
    runDocTarget("banner", bannerId(runId, banner.key)),
    normalizeBanner,
    (current) => (current.key ? current : banner),
  );
  if (await exists()) return saved;
  // Deleted while this wrote: nothing of it stays.
  for (const id of [...items.map((item) => itemId(runId, item.id)), bannerId(runId, banner.key)]) {
    await store.removeDoc(id).catch(() => false);
  }
  return null;
}

/** The run a banner is planned for, with its cast; a 409 while the world is forged or has no love interest. */
async function planRun(store: OtomeStore, runId: string) {
  const run = await readRun(store, runId);
  if (!run) throw runNotFound();
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  const cast = castOf(run);
  if (!cast.length) throw conflict("This story has no love interests yet.");
  return { run, cast };
}

/**
 * The story so far for a banner's plan. Recall as a scene with nobody in it: the overview of the whole timeline (a love
 * interest's own chapter only as the overview tells it, titled private) and the main story's previous chapter, never
 * his own details.
 */
const planRecall = (deps: WishDeps, runId: string, cast: readonly Unit[], featured: Unit, options: CreateOptions) =>
  recallText(deps, runId, {
    job: "structured",
    cast: [],
    continues: "main",
    query: { plan: featured.bible?.want ?? "", speakers: cast.map((unit) => unit.name) },
    debugMode: options.debugMode,
    signal: options.signal,
  });

/**
 * Writes a planned banner (`planned`, without its item ids and its art) with its `items`, and starts its art: painted
 * in the background, or left waiting for the tap under Ask before painting or prompt review; none without an image
 * connection.
 */
async function writeBanner(
  deps: WishDeps,
  runId: string,
  world: World,
  planned: Omit<Banner, "items" | "art">,
  items: Record<keyof Banner["items"], Item[]>,
  options: CreateOptions,
): Promise<Banner> {
  const { key, createdAt: at } = planned;
  const ids = (list: Item[]) => list.map((item) => item.id);
  const imageConnection = world.images.connectionId;
  const wait = world.images.ask || options.review;
  const banner: Banner = {
    ...planned,
    items: { five: ids(items.five), four: ids(items.four), three: ids(items.three) },
    art: imageConnection ? { state: wait ? "waiting-consent" : "pending", at } : null,
  };
  // Marked live before the pending record is saved, so no view ever reads it as stopped while it paints.
  const release = banner.art?.state === "pending" ? startPaint(runId, bannerArtOwner(key)) : null;
  let saved: Banner | null = null;
  try {
    saved = await saveBanner(deps, runId, banner, [...items.five, ...items.four, ...items.three]);
  } catch (error) {
    release?.();
    throw error;
  }
  if (!saved) {
    release?.();
    throw runNotFound();
  }
  if (release) {
    if (saved.createdAt === at && imageConnection) {
      const launch = () => {
        void paintBanner(deps, runId, key, at, imageConnection, { ...options, consent: false })
          .catch((error: unknown) =>
            deps.runtime.logger.warn(
              "[otome-forge] banner art %s stopped: %s",
              key,
              error instanceof Error ? error.message : String(error),
            ),
          )
          .finally(release);
      };
      if (options.deferPaint) options.deferPaint(launch);
      else launch();
    } else {
      release();
    }
  }
  return saved;
}

/** Only a recoverable, coded error belongs to an individual banner. */
function failureCode(error: unknown, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (
    !(error instanceof OtomeForgeError) ||
    !error.code ||
    error.code === "not-found" ||
    error.code === "capacity" ||
    error.provider
  )
    throw error;
  return error.code;
}

/** One Planning call, then independent checks and saves in rotation order. */
async function createRotation(
  deps: WishDeps,
  runId: string,
  rotation: number,
  banners: Banner[],
  missing: RotationKind[],
  options: CreateOptions,
  failed: WishOpenResult["failed"],
) {
  const { store } = deps;
  const { run, cast } = await planRun(store, runId);
  const window = rotationWindow(currentRotation(run.world).createdDay, rotation);
  const season = rotationSeason(window.startsDay);
  const earlier = banners.filter((banner) => banner.kind !== "welcome" && missing.includes(banner.kind));
  const items = await readItems(
    store,
    runId,
    earlier.map((banner) => banner.items.five[0]!),
  );
  const titles = (kind: RotationKind, seasonal = false) =>
    earlier
      .filter((banner) => banner.kind === kind && (!seasonal || banner.season === season))
      .flatMap((banner) => items.get(banner.items.five[0]!)?.title || []);

  // When only her look needs a retry, pair it with the actual saved look, never a new choice of wearer.
  const his = banners.find((banner) => banner.key === bannerKey("his-wardrobe", rotation));
  const partner = his && missing.includes("my-wardrobe") ? await readItem(store, runId, his.items.five[0]!) : null;
  let partnerId = partner?.id;
  const tasks = missing.flatMap((kind) => {
    const featured =
      kind === "my-wardrobe" && his
        ? partner?.look && cast.find((unit) => unit.id === partner.li)
        : leastRecentlyFeatured(cast, banners, kind === "my-wardrobe" ? "his-wardrobe" : kind);
    if (!featured) {
      failed.push({ kind, code: "conflict" });
      return [];
    }
    return {
      kind,
      featured,
      earlierTitles: titles(kind),
      ...(kind === "my-wardrobe" && partner?.look ? { partnerLook: { ...partner.look, title: partner.title } } : {}),
      ...(season ? { season: { id: season, earlierTitles: titles(kind, true) } } : {}),
    };
  });

  if (!tasks.length) return;
  const memory = await planRecall(deps, runId, cast, tasks[0]!.featured, options);
  const { value, connectionId, model } = await generateJson(deps, {
    runId,
    job: "structured",
    label: `banner-plan/rotation-${rotation}`,
    messages: bannerPlanMessages({
      banners: tasks,
      world: run.world,
      player: run.player,
      units: cast,
      state: run.state,
      memory: memory.text,
    }),
    memory,
    schema: RotationPlanSchema,
    allowRepair: false,
    maxTokens: BANNER_PLAN_TOKENS * tasks.length,
    debugMode: options.debugMode,
    lane: "foreground",
    signal: options.signal,
  });

  // Let the new wardrobe art enter the paint queue before the Memory that uses it.
  const deferred: Array<() => void> = [];
  try {
    for (const { kind, featured } of tasks) {
      options.signal?.throwIfAborted();
      if (kind === "dates") deferred.shift()?.();
      const parsed = BannerPlanSchema.safeParse(value[kind]);
      const plan = parsed.success
        ? normalizeBannerPlan(parsed.data, {
            kind,
            units: cast,
            featured,
            playerName: run.player.name,
            moments: momentBriefs(kind, run.world),
            heat: run.world.content.heat,
          })
        : null;
      if (!plan || typeof plan === "string" || (kind === "my-wardrobe" && !partnerId)) {
        const partnerFailure =
          kind === "my-wardrobe" && !partnerId ? failed.find((entry) => entry.kind === "his-wardrobe") : undefined;
        failed.push({ kind, code: partnerFailure?.code ?? "bad-format" });
        continue;
      }
      const key = bannerKey(kind, rotation);
      const at = new Date().toISOString();
      try {
        const banner = await writeBanner(
          deps,
          runId,
          run.world,
          {
            key,
            kind,
            rotation,
            ...window,
            ...(season ? { season } : {}),
            featuredLi: featured.id,
            ...(plan.home ? { home: { ...plan.home, id: hearthPieceId(key), banner: key } } : {}),
            createdAt: at,
            connectionId,
            model,
          },
          itemsOf(key, kind, plan, featured, kind === "my-wardrobe" ? partnerId : undefined, at),
          kind === "memories" ? { ...options, deferPaint: (start) => deferred.push(start) } : options,
        );
        if (kind === "his-wardrobe") partnerId = banner.items.five[0];
      } catch (error) {
        failed.push({ kind, code: failureCode(error, options.signal) });
      }
    }
  } finally {
    deferred.shift()?.();
  }
}

// #2584: a newcomer's welcome banner

/**
 * The newcomer whose welcome banner is still to be written, or null: the newest story arc's, once the chapter that
 * brings them in (`from`, the arc's first) is planned, while they are in the cast with a bible and no banner
 * `welcome-<arc>` exists. A newcomer of an earlier arc who never got one (a story from before) is never owed one.
 */
export async function owedWelcome(
  store: Pick<OtomeStore, "listRun" | "readDoc">,
  runId: string,
): Promise<{ li: LiId; arc: number; from: number } | null> {
  const arc = (await listArcs(store, runId)).at(-1);
  const li = arc?.newcomer?.li;
  if (!arc || !li) return null;
  const [chapter, banner, state, unit] = await Promise.all([
    store.readDoc(chapterId(runId, mainChapterKey(arc.from)), normalizeChapter),
    readBanner(store, runId, welcomeBannerKey(arc.number)),
    store.readDoc(stateId(runId), normalizeState),
    store.readDoc(unitId(runId, li), normalizeUnit),
  ]);
  return chapter && !banner && state?.lis[li] && unit?.bible ? { li, arc: arc.number, from: arc.from } : null;
}

/** A welcome banner's write. `connectionId`: inside a background job, the connection its admission slot is held on. */
type WelcomeOptions = CreateOptions & { connectionId?: string };

/** P20 for the welcome banner of `li`, whom story arc `arc` brought in; written and painted as any banner is. */
async function createWelcomeBanner(
  deps: WishDeps,
  runId: string,
  { li, arc }: { li: LiId; arc: number },
  options: WelcomeOptions,
): Promise<Banner | null> {
  const key = welcomeBannerKey(arc);
  const { run, cast } = await planRun(deps.store, runId);
  // Admission may have waited while the player changed or cleared their Planning connection.
  if (options.connectionId && options.connectionId !== resolveConnectionId(run.world, "structured")) return null;
  const featured = cast.find((unit) => unit.id === li);
  if (!featured) throw conflict("They are not in this story's cast yet.");
  const memory = await planRecall(deps, runId, cast, featured, options);
  const context = { featured, playerName: run.player.name };
  const { value, connectionId, model } = await generateJson(deps, {
    runId,
    job: "structured",
    label: `banner-plan/${key}`,
    messages: bannerPlanMessages({
      kind: "welcome",
      world: run.world,
      player: run.player,
      units: cast,
      state: run.state,
      featured,
      earlierTitles: [],
      memory: memory.text,
    }),
    memory,
    schema: WelcomePlanSchema,
    allowRepair: false,
    normalize: (reply) => {
      const plan = normalizeWelcomePlan(reply, context);
      return typeof plan === "string" ? plan : reply;
    },
    maxTokens: BANNER_PLAN_TOKENS,
    debugMode: options.debugMode,
    ...(options.connectionId
      ? {
          lane: "background" as const,
          connectionId: options.connectionId,
          beforeSend: async () => {
            const [current, world] = await Promise.all([
              owedWelcome(deps.store, runId),
              deps.store.readDoc(worldId(runId), normalizeWorld),
            ]);
            if (
              current?.arc !== arc ||
              current.li !== li ||
              resolveConnectionId(world, "structured") !== options.connectionId
            ) {
              throw conflict("The welcome banner or its Planning connection changed.");
            }
          },
        }
      : { lane: "foreground" as const }),
    signal: options.signal,
  });
  options.signal?.throwIfAborted();
  const at = new Date().toISOString();
  return writeBanner(
    deps,
    runId,
    run.world,
    {
      key,
      kind: "welcome",
      // The story arc's number, never a fortnight's.
      rotation: arc,
      // Its own 14 days, from today in the request's time zone, as every banner's days are.
      ...welcomeWindow(currentRotation(run.world).today),
      featuredLi: li,
      createdAt: at,
      connectionId,
      model,
    },
    welcomeItemsOf(key, normalizeWelcomePlan(value, context) as WelcomePlan, li, at),
    options,
  );
}

/**
 * Writes the welcome banner that is owed, if one is: one P20 call. One writes at a time per run (`welcoming`, the
 * view's `welcome.creating`), so the job that writes it by itself and a Wish open never write it twice: the later one
 * leaves it to the first, and what is owed is read only once the mark is held, so a banner just written is not written
 * again. Resolves the banner, or null when none is owed or it is being written already.
 */
async function writeOwedWelcome(
  deps: WishDeps,
  runId: string,
  arc: number,
  options: WelcomeOptions,
): Promise<Banner | null> {
  if (welcoming.has(runId)) return null;
  welcoming.add(runId);
  try {
    const owed = await owedWelcome(deps.store, runId);
    if (owed?.arc !== arc) return null;
    // Leave the queued job alone until this writer actually takes over its banner.
    if (!options.connectionId && deps.background) {
      const key = welcomeJobKey(runId, arc);
      if (deps.background.waiting(key)) {
        const claimed = claimedWelcomes.get(deps.background) ?? new Set<string>();
        claimed.add(key);
        claimedWelcomes.set(deps.background, claimed);
      }
    }
    return await createWelcomeBanner(deps, runId, owed, options);
  } finally {
    welcoming.delete(runId);
  }
}

/**
 * After main chapter `planned` was planned (S/routes/story.ts): when it is the one that brings the newest arc's
 * newcomer in, their welcome banner is written by itself, with no tap: a job of the background lane
 * (S/background-queue.ts) on the Planning connection, queued here and never waited for. It yields to the player's own
 * calls and stands outside the run's foreground queue, so the chapter's first scene never waits behind it, and
 * teardown drops it while it waits. Never throws. Until the job has written it the banner stays owed and Wish offers
 * to write it (POST .../wish/open): while the job waits for an idle connection, and after its call failed, which the
 * lane logs. Without a background lane or a Planning connection nothing is queued.
 */
export async function startWelcomeBanner(
  deps: WishDeps,
  runId: string,
  planned: number,
  options: Omit<CreateOptions, "signal">,
): Promise<void> {
  try {
    const owed = await owedWelcome(deps.store, runId);
    if (!deps.background || owed?.from !== planned) return;
    const connectionId = resolveConnectionId(await deps.store.readDoc(worldId(runId), normalizeWorld), "structured");
    if (!connectionId) return;
    const key = welcomeJobKey(runId, owed.arc);
    const queue = deps.background;
    queue.ensure({
      key,
      connectionId,
      run: async () => {
        if (claimedWelcomes.get(queue)?.delete(key)) return;
        await writeOwedWelcome(deps, runId, owed.arc, { ...options, connectionId });
      },
    });
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] the welcome banner after chapter %d was not queued: %s",
      planned,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** A rotation and an owed welcome banner have separate cost lines in Wish. Neither retries automatically. */
export async function openWish(
  deps: WishDeps,
  runId: string,
  options: Omit<CreateOptions, "signal">,
): Promise<WishOpenResult> {
  const now = Date.now();
  const welcomeInFlight = welcoming.has(runId);
  // Share the first read too. A slow read must never turn an overlapping tap into a paid retry.
  let run = creating.get(runId);
  if (!run) {
    run = { world: deps.store.readDoc(worldId(runId), normalizeWorld), rotations: new Map() };
    creating.set(runId, run);
  }
  const { rotations } = run;
  try {
    const world = await run.world;
    if (!world) throw runNotFound();
    const rotation = currentRotation(world, now).number;
    let pending = rotations.get(rotation);
    if (!pending) {
      const progress: Opening["progress"] = { rotation: false, welcome: null };
      pending = { readers: 0, progress, result: planMissing(rotation, progress) };
      rotations.set(rotation, pending);
    }
    // Read each view in its own time zone. Share the generation until the last open has its view.
    pending.readers++;
    try {
      const failed = await pending.result;
      pending.progress.rotation = false;
      return { wish: await wishView(deps, runId), failed };
    } finally {
      if (--pending.readers === 0) rotations.delete(rotation);
    }
  } finally {
    if (!rotations.size && creating.get(runId) === run) creating.delete(runId);
  }

  async function planMissing(rotation: number, progress: Opening["progress"]) {
    const missingFrom = (banners: Banner[]) =>
      ROTATION_KINDS.filter((kind) => !banners.some((banner) => banner.key === bannerKey(kind, rotation)));
    const missing = missingFrom(await readBanners(deps.store, runId));
    // The screen quotes no welcome cost while its own generation is in flight.
    const owed = welcomeInFlight ? null : await owedWelcome(deps.store, runId);

    if (!missing.length && !owed) return [];
    // A second rotation can open across midnight. Its banners are new, but the welcome is still the same job.
    const welcome = owed ? welcomeJobKey(runId, owed.arc) : null;
    const takeWelcome = welcome && ![...rotations.values()].some((entry) => entry.progress.welcome === welcome);
    progress.rotation = missing.length > 0;
    progress.welcome = welcome;
    const queued = welcome && deps.background?.waiting(welcome);
    return cancellable(deps, runId, (signal) =>
      runForeground(runId, async () => {
        const failed: WishOpenResult["failed"] = [];
        signal?.throwIfAborted();
        if (missing.length) {
          const banners = await readBanners(deps.store, runId);
          const kinds = missingFrom(banners);
          if (kinds.length) {
            try {
              await createRotation(deps, runId, rotation, banners, kinds, { ...options, signal }, failed);
            } catch (error) {
              const code = failureCode(error, signal);
              for (const kind of kinds) {
                if (!failed.some((entry) => entry.kind === kind)) failed.push({ kind, code });
              }
            }
          }
        }
        // A welcome job admitted during rotation planning already took its turn, even if it failed.
        if (takeWelcome && owed && (!queued || deps.background?.waiting(welcome))) {
          signal?.throwIfAborted();
          try {
            await writeOwedWelcome(deps, runId, owed.arc, { ...options, signal });
          } catch (error) {
            failed.push({ kind: "welcome", code: failureCode(error, signal) });
          }
        }
        return failed;
      }),
    );
  }
}

// The banner's art

/** The prompt and the paid call for a banner's art, built from the documents as they stand now. */
async function buildBannerArt(deps: WishDeps, runId: string, banner: Banner, edited: Partial<ImagePrompt> = {}) {
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  run.player = await withPersonaImageAppearance(deps.runtime, run.player);
  const five = await readItem(deps.store, runId, banner.items.five[0] ?? "");
  if (!five) throw notFound("banner");
  const images = imagesOf(deps);
  const style = await worldStyle(images, run.world.images);
  // #2303: a Dates banner shows its 5★ date's place with nobody in it, painted as a scene's place is (S/art/places.ts).
  if (banner.kind === "dates") {
    if (!five.place) throw notFound("banner");
    const place = five.place;
    const prompt = placePrompt({ name: place.name, tags: place.tags, world: run.world, style }, edited);
    return {
      ...prompt,
      paint: async (connectionId: string, debugMode: boolean): Promise<PaintedImage> => {
        const image = await images.generateImage({
          connectionId,
          name: place.name,
          prompt: prompt.prompt,
          negativePrompt: prompt.negativePrompt,
          ...SCENE_SIZE,
          debugMode,
        });
        return images.uploadToGallery({ image, name: place.name, prompt: prompt.prompt });
      },
    };
  }
  // A Memory's key image: a Memories banner's, and (#2584) a welcome banner's, whose featured item is one too.
  if (five.kind === "memory5") {
    // Dress LI and protagonist in the banner's 5★ outfits rather than whatever they currently wear at home.
    const dressed = await dressForMemoryBanner(deps.store, runId, five, run);
    // Each person's outfit goes cut out first (free, art/cg.ts), for the paint and its prompt review alike.
    const subjects = await outfitCutouts(
      deps,
      runId,
      cgSubjects(five.cg?.cast ?? [], drawable({ units: dressed.units, friends: run.friends }), dressed.player),
    );
    // Banner art stays clothed (at most Suggestive), a Memory's cover too (#2467).
    const brief = memoryArtBrief(five.cg, five.title);
    const prompt = cgPrompt(
      {
        brief,
        people: subjects.map((subject) => subject.person),
        friends: run.friends,
        world: run.world,
        style,
        use: "clothed",
        references: cgReferences(subjects).labels,
      },
      edited,
    );
    return {
      ...prompt,
      paint: (connectionId: string, debugMode: boolean): Promise<PaintedImage> => {
        warnUnmatched(deps.runtime.logger, `banner ${banner.key}`, subjects);
        return images.generateBannerArt({
          connectionId,
          // The Engine matches the override as `avatar:<slug of the first person's first name>`.
          name: subjects[0]?.person.name.split(/\s+/)[0] || "Memory",
          units: cgReferences(subjects).units,
          prompt: prompt.prompt,
          negativePrompt: prompt.negativePrompt,
          characterPrompts: prompt.characterPrompts,
          ...SCENE_SIZE,
          debugMode,
        });
      },
    };
  }
  // A look on its wearer: his (His Wardrobe) or the protagonist's (My Wardrobe), with the look's outfit line.
  const unit = banner.kind === "his-wardrobe" ? run.units.find((candidate) => candidate.id === five.li) : undefined;
  if (banner.kind === "his-wardrobe" && !unit) throw notFound("banner");
  const person = unit
    ? {
        name: unit.name,
        identityLine: unit.identityLine || unit.bible?.look.identityLine || "",
        presentation: unit.bible?.look.presentation ?? ("person" as const),
      }
    : {
        name: run.player.name || "Protagonist",
        identityLine: run.player.look.identityLine,
        presentation: run.player.look.presentation,
      };
  const subject: ImageSubject = unit
    ? {
        kind: "character",
        ...(unit.cardId ? { cardId: unit.cardId } : {}),
        ...(unit.portrait ? { portrait: unit.portrait } : {}),
      }
    : {
        kind: "character",
        personaId: run.player.personaId,
        ...(run.player.portrait ? { portrait: run.player.portrait } : {}),
      };
  const prompt = lookPrompt(
    { ...person, outfitLine: five.look?.outfitLine ?? "", world: run.world, style, matte: true },
    edited,
  );
  return {
    ...prompt,
    paint: async (connectionId: string, debugMode: boolean): Promise<PaintedImage> =>
      images.generatePortrait({
        connectionId,
        name: person.name,
        unit: { ...(await cutLikeness(deps, runId, unit?.id ?? "player", subject)), who: person.name },
        prompt: prompt.prompt,
        negativePrompt: prompt.negativePrompt,
        ...LOOK_SIZE,
        debugMode,
      }),
  };
}

/** POST .../wish/art/prompt: what the art's paid call would send (the review dialog shows and edits it). */
export async function bannerArtPromptFor(deps: WishDeps, runId: string, key: string): Promise<ImagePrompt> {
  const banner = await readBanner(deps.store, runId, key);
  if (!banner) throw notFound("banner");
  return withCaptionLines(await buildBannerArt(deps, runId, banner));
}

/** Paints the art of banner `key`, whose record the caller marked pending at `at`; resolves the record as left. */
function paintBanner(
  deps: WishDeps,
  runId: string,
  key: string,
  at: string,
  connectionId: string,
  options: { debugMode: boolean; consent: boolean; edited?: Partial<ImagePrompt>; active?: () => boolean },
): Promise<Paint | null> {
  const target = runDocTarget("banner", bannerId(runId, key));
  const mine = (banner: Banner | null) =>
    banner?.key === key && banner.art?.state === "pending" && banner.art.at === at;
  const save = async (art: Paint) => {
    let replaced: Paint | null | undefined;
    const saved = await updateIfChanged(deps.store, target, normalizeBanner, (banner) => {
      if (!mine(banner)) return undefined;
      replaced = banner.art;
      return { ...banner, art: withKeptPicture(art, replaced) };
    });
    if (!saved?.changed) return false;
    // The banner's art is its featured item's own picture: the item takes it while its own is not painted, and
    // while its own is the picture this repaint replaces, so one repaint moves both rather than leaving the item behind.
    // Still in the slot, and never thrown: the banner's art is saved already, and its image must stay.
    const five = saved.value.items.five[0];
    if (art.state === "ready" && five) {
      const shared = await updateIfChanged(
        deps.store,
        runDocTarget("item", itemId(runId, five)),
        normalizeItem,
        (item) =>
          item.id === five && (item.art?.state !== "ready" || samePicture(item.art, replaced))
            ? { ...item, art: withKeptPicture(art, item.art ?? undefined) }
            : undefined,
      ).catch((error: unknown) => {
        deps.runtime.logger.warn(
          "[otome-forge] sharing banner %s's art with its item failed: %s",
          key,
          error instanceof Error ? error.message : String(error),
        );
        return null;
      });
      // A wardrobe banner's 5★ is a look: its place in the wardrobe follows the picture the banner now shows too.
      // Never thrown, for the same reason as the item update: the banner's art is saved, and its image must stay.
      if (shared?.changed)
        await addOutfit(deps, runId, shared.value, { repoint: true }).catch((error: unknown) => {
          deps.runtime.logger.warn(
            "[otome-forge] moving banner %s's look in the wardrobe failed: %s",
            key,
            error instanceof Error ? error.message : String(error),
          );
          return null;
        });
    }
    // A repaint replaces the picture it painted over; only a gallery image neither the banner nor its item still
    // holds is deleted (the Engine refuses to delete one a document refers to).
    if (saved.value.art?.state === "ready") await releaseReplacedImage(deps, replaced, saved.value.art);
    return true;
  };
  return paintRecord(deps, {
    connectionId,
    label: `banner ${key}`,
    active: options.active,
    async check(): Promise<PaintCheck> {
      const [banner, world] = await Promise.all([
        readBanner(deps.store, runId, key),
        deps.store.readDoc(worldId(runId), normalizeWorld),
      ]);
      if (!world || !banner || !mine(banner)) return "gone";
      // Its featured item's art (the same picture) is painted: it is the banner's art too, and nothing more is paid.
      // Unless it is the very picture this repaint replaces, which the pending record still shows.
      const five = banner.items.five[0];
      const featured = five ? await readItem(deps.store, runId, five) : null;
      if (featured?.art?.state === "ready" && !samePicture(featured.art, banner.art)) {
        await save(featured.art);
        return "gone";
      }
      if (world.images.connectionId !== connectionId) return "stopped";
      if (!options.consent && world.images.ask) return "waiting-consent";
      return "paint";
    },
    async paint() {
      // Built now, so the rating, the 18+ gate and everyone's looks are the ones in force at the paid call.
      const banner = await readBanner(deps.store, runId, key);
      if (!banner) throw notFound("banner");
      const built = await buildBannerArt(deps, runId, banner, options.edited);
      return built.paint(connectionId, options.debugMode);
    },
    save,
  });
}

/**
 * POST /runs/:run/wish/art: the tap that paints a banner's art now (its consent, Retry, or a repaint of a ready
 * one, which its featured item follows). A tap while it paints waits for that paint, so no tap pays twice.
 */
export async function paintBannerArtNow(
  deps: WishDeps,
  runId: string,
  key: string,
  options: { debugMode: boolean; edited?: Partial<ImagePrompt>; active?: () => boolean },
): Promise<Paint | null> {
  const read = async () => {
    const banner = await readBanner(deps.store, runId, key);
    if (!banner) throw notFound("banner");
    return banner;
  };
  const owner = bannerArtOwner(key);
  const before = await read();
  // The featured item's art is the same picture: a tap while that paints waits for it (it then becomes this art).
  const five = before.items.five[0];
  // Only a picture that was already painted when the tap began is one the tap repaints. One that lands while the
  // tap waits — the item's shared paint above — is the tap's answer, so adopting it keeps a tap from paying twice.
  const painted = before.art?.state === "ready";
  if (five) await paintSettled(runId, itemArtOwner(five));
  return tapPaint(
    runId,
    async () => owner,
    async () => {
      const art = bannerArtView(runId, await read());
      return { value: art, art: art ?? undefined };
    },
    async () => {
      const current = await read();
      if (!painted && current.art?.state === "ready") return bannerArtView(runId, current);
      const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
      if (!world) throw runNotFound();
      const connectionId = world.images.connectionId;
      if (!connectionId) throw noConnection();
      const at = new Date().toISOString();
      const saved = await updateIfChanged(
        deps.store,
        runDocTarget("banner", bannerId(runId, key)),
        normalizeBanner,
        (current) => (current.key === key ? { ...current, art: repainting(current.art, at) } : undefined),
      );
      if (!saved?.value.key) throw notFound("banner");
      if (saved.changed) await paintBanner(deps, runId, key, at, connectionId, { ...options, consent: true });
      return bannerArtView(runId, await read());
    },
  );
}

// Memory

/**
 * Owned Snapshots as memory sources (S/memory/sources.ts): each a `chat` with audience [its love interest], so only
 * they recall it, placed in story order at the time it was won (its timeline entry), after the main chapters completed
 * before then.
 */
export async function itemMemorySources(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: RunState,
): Promise<ForgeMemorySource[]> {
  // Snapshots hold the `s1`–`s6` slots, so no other owned item is read.
  const ids = state.owned.items.filter((id) => /-s[1-6]$/.test(id));
  const snapshots = [...(await readItems(store, runId, ids)).values()].filter(
    (item) => item.kind === "snapshot3" && item.li && state.lis[item.li] && item.text?.trim(),
  );
  if (!snapshots.length) return [];
  const mainDone = Object.entries(state.chapters)
    .filter(([key, progress]) => progress.completed && mainChapterNumber(key) !== null)
    .map(([, progress]) => progress.completed!);
  const names = new Map<string, string>();
  for (const li of new Set(snapshots.map((item) => item.li!))) {
    const unit = await store.readDoc(unitId(runId, li), normalizeUnit);
    names.set(li, unit?.name || "a love interest");
  }
  return snapshots.map((item) => {
    const won =
      state.timeline.find((entry) => entry.kind === "snapshot" && entry.ref === item.id)?.at ?? item.createdAt;
    const before = mainDone.filter((completed) => completed < won).length;
    const name = names.get(item.li!)!;
    return {
      id: item.id,
      kind: "chat" as const,
      title: `${name}'s own Snapshot "${item.title}" (private: only ${name} and the protagonist know it)`,
      content: item.text!,
      order: before * 10000 + 5000 + (Date.parse(won) || 0) / 1e13,
      audience: [item.li!],
    };
  });
}
