// ──────────────────────────────────────────────
// Otome Forge: Wish (plan §1.11 "Wish rates", M4 "Wish server"): banners, items, pity and their wire shapes
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles: the server rolls and charges by these numbers (S/wish/pull.ts), and the
// client shows the exact pity count and the costs from them. A regression pins every number here
// (tests/otome-forge-pity.regression.ts), so a change is always on purpose.
//
// The roll is Gacha Forge's (server.mjs `MA`, the summon-rates regression) with Otome's constants: a 5★ chance of 1.5%
// that, from pull 46, rises by (1 − 1.5%) / 15 a pull, so pull 60 is certain; a 4★ chance of 10% with every 10th pull
// a 4★ at least; a 5★ resets both counters. There is no 50/50: the 5★ is always the banner's featured item, and the
// 4★ and 3★ are uniform over their lists. Pity is kept per banner kind and carries over from banner to banner, so an
// Echo (a past banner, never expired) pulls on the same counter. The design's "7.5% per pull from 46" would reach
// 100% at pull 59, so it could not also be "guaranteed at 60"; this keeps "guaranteed at 60" (flagged for the
// maintainer). Duplicate refunds are a proposal.
//
// #2584: a love interest who arrives mid-story gets a welcome banner (kind "welcome"), written once for them outside
// the fortnight's rotation: everything on it is theirs (two 5★s, two 4★s, four 3★s; no piece for her home, no season,
// no couple set), it is live for WELCOME_DAYS from the day it is written and an Echo after (bannerIsEcho), and every
// welcome banner of a story pulls on one pity counter of its own. Its key is `welcome-<n>`, n the number of the story
// arc that introduced them, and its `rotation` holds that n, which is no fortnight number. A 5★ pull on it gives the
// one of its two the player does not own yet (the Memory before the look), then either (S/wish/pull.ts).
import { ALT_FORM_ITEM_PATTERN, parseAltFormItemId } from "./alternate-form";
import type { LiId, Paint } from "./api-types";
import { COSTUME_ITEM_PATTERN, parseCostumeItemId } from "./costumes";
import { TEN_WISH_COST, WISH_COST } from "./economy";
import type { Face } from "./faces";
import type { HomePiece } from "./hearth";

/**
 * The kinds that rotate every fortnight. #2303: "dates" came last, so a story's earlier banners keep their order and
 * My Wardrobe still follows His.
 */
export const ROTATION_KINDS = ["memories", "his-wardrobe", "my-wardrobe", "dates"] as const;
export type RotationKind = (typeof ROTATION_KINDS)[number];

/** Every kind of banner: a rotation's, then (#2584) "welcome", a newcomer's own banner, which never rotates. */
export const BANNER_KINDS = [...ROTATION_KINDS, "welcome"] as const;
export type BannerKind = (typeof BANNER_KINDS)[number];

export function isBannerKind(value: unknown): value is BannerKind {
  return typeof value === "string" && (BANNER_KINDS as readonly string[]).includes(value);
}

/** True for a kind of the fortnight's rotation: every kind but "welcome". */
export const isRotationKind = (kind: BannerKind): kind is RotationKind => kind !== "welcome";

/** Banners rotate every 14 days, counted from the world's creation day; a rotation is created on the next Wish open. */
export const ROTATION_DAYS = 14;
/** #2584: a welcome banner is live for 14 days, counted from the day it is written; after them it is an Echo. */
export const WELCOME_DAYS = 14;

export const FIVE_STAR_RATE = 0.015;
/** The pull number from which the 5★ chance rises. */
export const SOFT_PITY_FROM = 46;
/** The pull number that is always a 5★. */
export const HARD_PITY = 60;
export const FOUR_STAR_RATE = 0.1;
/** Every 10th pull without a 4★ or 5★ is a 4★. */
export const FOUR_STAR_EVERY = 10;

export type Rarity = 3 | 4 | 5;
/** Starlight back for an item already owned (proposal). */
export const DUPLICATE_REFUNDS: Record<Rarity, number> = { 5: 400, 4: 60, 3: 10 };

export const PULL_COUNTS = [1, 10] as const;
export type PullCount = (typeof PULL_COUNTS)[number];

/** How many items of each rarity a rotation's banner holds. */
export const BANNER_SIZES = { five: 1, four: 3, three: 6 } as const;
/**
 * #2584: what a welcome banner holds, all of it the newcomer's: two 5★s (a Memory, then a look), two 4★s (a Moment,
 * then a look) and four 3★s (`looks3` everyday looks, then `snapshots` Snapshots).
 */
export const WELCOME_SIZES = { five: 2, four: 2, looks3: 2, snapshots: 2 } as const;
/** #2303: how many of a wardrobe banner's 3★ items are looks (the rest are Snapshots); a banner from before has none. */
export const WARDROBE_LOOKS3 = 3;
/** #2303: how many scenes a pulled date has: a 4★ is a place to go (1–3), a 5★ a scenario of its own (4–6). */
export const DATE_SCENES = { four: { min: 1, max: 3 }, five: { min: 4, max: 6 } } as const;

/** GF's counter names: `count` pulls since the last 5★, `since4` pulls since the last 4★ or 5★. */
export interface PityCounter {
  count: number;
  since4: number;
}

export const freshPity = (): PityCounter => ({ count: 0, since4: 0 });

/** The 5★ chance of the next pull after `count` pulls without one (GF's interpolation, Otome's constants). */
export function fiveStarChance(count: number): number {
  const pull = Math.max(0, Math.trunc(count) || 0) + 1;
  if (pull >= HARD_PITY) return 1;
  if (pull < SOFT_PITY_FROM) return FIVE_STAR_RATE;
  return FIVE_STAR_RATE + (pull - SOFT_PITY_FROM + 1) * ((1 - FIVE_STAR_RATE) / (HARD_PITY - SOFT_PITY_FROM + 1));
}

/**
 * One pull on `counter` (GF's `MA`): the rarity and the counter after it. `random` is Math.random in play; a seeded one
 * in the regressions. Two draws at most, in GF's order: the 5★ first, then (when that misses) the 4★.
 */
export function rollRarity(
  counter: PityCounter,
  random: () => number = Math.random,
): { rarity: Rarity; pity: PityCounter } {
  if (random() < fiveStarChance(counter.count)) return { rarity: 5, pity: freshPity() };
  const count = counter.count + 1;
  const since4 = counter.since4 + 1;
  if (since4 >= FOUR_STAR_EVERY || random() < FOUR_STAR_RATE) return { rarity: 4, pity: { count, since4: 0 } };
  return { rarity: 3, pity: { count, since4 } };
}

/** What the client shows: "5★ in 23" (the pull that is certain to be one, counting this one) and the 4★ likewise. */
export interface PityView {
  fiveIn: number;
  fourIn: number;
}

export function pityView(counter: PityCounter): PityView {
  return {
    fiveIn: Math.max(1, HARD_PITY - counter.count),
    fourIn: Math.max(1, FOUR_STAR_EVERY - counter.since4),
  };
}

/** The Starlight one pull, or ten, costs (SH/economy.ts: 100 each, no discount for ten). */
export const wishCost = (count: PullCount) => (count === 10 ? TEN_WISH_COST : WISH_COST);

// ── Days and rotations (day keys are "YYYY-MM-DD", the kit's forgeDayKey in the request's time zone) ──

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a day key; NaN for anything else. */
export function dayNumber(dayKey: string): number {
  const match = DAY_KEY.exec(dayKey);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS : Number.NaN;
}

/** The day key `days` after `dayKey`. */
export function addDays(dayKey: string, days: number): string {
  return new Date((dayNumber(dayKey) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** `floor(days(created → today) / 14)`; 0 before or on the creation day, or for a day key that does not read. */
export function rotationOf(createdDay: string, today: string): number {
  const days = dayNumber(today) - dayNumber(createdDay);
  return Number.isFinite(days) && days > 0 ? Math.floor(days / ROTATION_DAYS) : 0;
}

/** The first and last day of rotation `rotation`. */
export function rotationWindow(createdDay: string, rotation: number): { startsDay: string; endsDay: string } {
  const startsDay = addDays(createdDay, rotation * ROTATION_DAYS);
  return { startsDay, endsDay: addDays(startsDay, ROTATION_DAYS - 1) };
}

/**
 * Each month's seasonal theme, January first (Northern Hemisphere): the planner's English cue is in S/prompts.ts,
 * the badge's label in the locale. A banner stores the id, not the cue, so its badge reads in the player's language.
 */
export const SEASONS = [
  "new-year",
  "valentines-day",
  "white-day",
  "cherry-blossoms",
  "gardens-in-bloom",
  "june-bride",
  "summer-festival",
  "summer-nights",
  "harvest-moon",
  "halloween",
  "autumn",
  "christmas",
] as const;
export type Season = (typeof SEASONS)[number];

/**
 * The season of the rotation that starts on `startsDay`. A month's first rotation, the one that starts on day 1–14 (a
 * 14-day rotation starts there exactly once a month), carries that month's theme on its three banners; a later one that
 * month is the planner's free choice (null), as is every rotation of a story begun after the 14th until next month's.
 * Null for a day key that is not a real day.
 */
export function rotationSeason(startsDay: string): Season | null {
  const match = DAY_KEY.exec(startsDay);
  // A real day only: "2026-02-30" would read as March 2nd.
  if (!match || addDays(startsDay, 0) !== startsDay || Number(match[3]) > ROTATION_DAYS) return null;
  return SEASONS[Number(match[2]) - 1]!;
}

/** #2584: a welcome banner's own window: the day it is written (`today`) and the 13 days after it. */
export const welcomeWindow = (today: string): { startsDay: string; endsDay: string } => ({
  startsDay: today,
  endsDay: addDays(today, WELCOME_DAYS - 1),
});

/**
 * `${kind}-${rotation}`: a banner's key, and its document id's tail. #2584: a welcome banner's is `welcome-<n>`, n the
 * number of the story arc that introduced its love interest (welcomeBannerKey), never a fortnight's number.
 */
export const bannerKey = (kind: BannerKind, rotation: number) => `${kind}-${rotation}`;

/** #2584: `welcome-<arc>`: the key of the welcome banner of the love interest story arc `arc` brought in. */
export const welcomeBannerKey = (arc: number) => bannerKey("welcome", arc);

const KIND_PATTERN = BANNER_KINDS.join("|");
const BANNER_KEY = new RegExp(`^(${KIND_PATTERN})-(0|[1-9]\\d{0,5})$`);

/** The kind and number a banner key names; a welcome banner's `rotation` is its story arc's number (#2584). */
export function parseBannerKey(value: unknown): { kind: BannerKind; rotation: number } | null {
  const match = typeof value === "string" ? BANNER_KEY.exec(value) : null;
  return match ? { kind: match[1] as BannerKind, rotation: Number(match[2]) } : null;
}

/**
 * #2584: the story arc of the story's newest welcome banner (the highest `welcome-<n>`); 0 when it has none (arcs
 * count from 1). Only that one can be live: bannerIsEcho takes it.
 */
export const newestWelcome = (banners: ReadonlyArray<{ kind: BannerKind; rotation: number }>) =>
  banners.reduce((newest, banner) => (banner.kind === "welcome" ? Math.max(newest, banner.rotation) : newest), 0);

/**
 * True for a past banner (an Echo): still pullable, on the same pity. A rotation's banner is one once its rotation is
 * before `rotation`, the current one. #2584: a welcome banner is one after its last day (`today` is the day key in the
 * request's time zone, as its days are), or as soon as a newer welcome banner exists (`newest`, newestWelcome of the
 * story's banners), so only one is live at a time; its `rotation` is a story arc's number and is never compared with
 * `rotation`.
 */
export function bannerIsEcho(
  banner: { kind: BannerKind; rotation: number; endsDay: string },
  rotation: number,
  today: string,
  newest = 0,
): boolean {
  if (banner.kind !== "welcome") return banner.rotation < rotation;
  return today > banner.endsDay || banner.rotation < newest;
}

// ── Items ──

/**
 * memory5: a CG, a 3–5 beat Character Story and a voiced line · moment4: a one-beat Moment · snapshot3: a 2–3 sentence
 * vignette with an illustration (his Love Timeline and his private memory) · his-look5: his look, a first-wear beat and repainted faces ·
 * his-look4: another love interest's look · her-look5: her look, a first-wear beat with him and a couple set with his ·
 * her-look4: a look of hers · #2303: date5: a date scenario of its own (4–6 scenes and a key image) · date4: a place to
 * go together (1–3 scenes) · his-look3: another everyday look of the featured love interest's · her-look3: one of hers.
 */
export const ITEM_KINDS = [
  "memory5",
  "moment4",
  "snapshot3",
  "his-look5",
  "his-look4",
  "her-look5",
  "her-look4",
  "date5",
  "date4",
  "his-look3",
  "her-look3",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const ITEM_RARITY: Record<ItemKind, Rarity> = {
  memory5: 5,
  moment4: 4,
  snapshot3: 3,
  "his-look5": 5,
  "his-look4": 4,
  "her-look5": 5,
  "her-look4": 4,
  date5: 5,
  date4: 4,
  "his-look3": 3,
  "her-look3": 3,
};

/**
 * What each kind of a rotation's banner holds at each rarity. #2303: `looks3`, the kind of a wardrobe banner's 3★ looks
 * (WARDROBE_LOOKS3 of its six 3★ items; the rest are Snapshots). #2584: a welcome banner holds two kinds at each
 * rarity (WELCOME_ITEM_KINDS).
 */
export const BANNER_ITEM_KINDS: Record<
  RotationKind,
  { five: ItemKind; four: ItemKind; three: ItemKind; looks3?: ItemKind }
> = {
  memories: { five: "memory5", four: "moment4", three: "snapshot3" },
  "his-wardrobe": { five: "his-look5", four: "his-look4", three: "snapshot3", looks3: "his-look3" },
  "my-wardrobe": { five: "her-look5", four: "her-look4", three: "snapshot3", looks3: "her-look3" },
  dates: { five: "date5", four: "date4", three: "snapshot3" },
};

/**
 * #2584: what a welcome banner holds, in the order of its slots (`f`, `f2`; `a1`, `a2`; `l1`, `l2`, `s1`, `s2`): a
 * Memory and a look with a first-wear scene, a Moment and a look, two everyday looks and two Snapshots, every one the
 * newcomer's.
 */
export const WELCOME_ITEM_KINDS = {
  five: ["memory5", "his-look5"],
  four: ["moment4", "his-look4"],
  looks3: "his-look3",
  three: "snapshot3",
} as const satisfies { five: readonly ItemKind[]; four: readonly ItemKind[]; looks3: ItemKind; three: ItemKind };

/**
 * #2303: how many Snapshots a rotation's banner of `kind` holds: a wardrobe banner's six 3★ items are WARDROBE_LOOKS3
 * looks and the rest Snapshots.
 */
export const snapshotsOf = (kind: RotationKind) =>
  BANNER_ITEM_KINDS[kind].looks3 ? BANNER_SIZES.three - WARDROBE_LOOKS3 : BANNER_SIZES.three;

/** True for the looks (a his-look is his or another love interest's; a her-look is the protagonist's). */
export const isLookKind = (kind: ItemKind) => kind.includes("-look");

/** #2303: a pulled date (Dates banner): a 5★ scenario or a 4★ place, played with whoever the player takes. */
export const isDateKind = (kind: ItemKind) => kind === "date5" || kind === "date4";

/**
 * #2303: a date whose own place picture can be painted: a 4★ with a named place (S/art/outfits.ts hasArt; the banner
 * plan never keeps a date without its place's tags). A 5★'s picture is its banner's art, painted on Wish.
 */
export const datePlacePaintable = (item: { kind: ItemKind; place?: { name: string } }) =>
  item.kind === "date4" && !!item.place?.name.trim();

/**
 * An item's slot on its banner: `f` the 5★, `a1`–`a3` the 4★s, `s1`–`s6` the Snapshots, and (#2303) `l1`–`l3` a
 * wardrobe banner's 3★ looks. #2584: `f2` is a welcome banner's second 5★, its look (`f` is its Memory, the featured
 * item; `a1` its Moment, `a2` its 4★ look, `l1`–`l2` its everyday looks, `s1`–`s2` its Snapshots).
 */
/** #2458: `g1`–`g5` are gifts no banner writes: a friend's look for her, given at their rank-5 finale. */
export type ItemSlot =
  "f" | "f2" | `a${1 | 2 | 3}` | `s${1 | 2 | 3 | 4 | 5 | 6}` | `l${1 | 2 | 3}` | `g${1 | 2 | 3 | 4 | 5}`;

/**
 * `${bannerKey}-${slot}` (e.g. `memories-3-f`): an item's id, the tail of its document id, and of its Character
 * Story's chapter key `story-<itemId>`. Ids follow the banner, so writing a banner twice never makes two items.
 */
export const itemIdOf = (key: string, slot: ItemSlot) => `${key}-${slot}`;

// Only ever widened: a narrower pattern would drop owned items (S/schemas/state.ts normalizeOwned). #2583: a costume,
// which no banner writes, has its own id (SH/costumes.ts costumeItemId); #2646: an alternate form likewise
// (SH/alternate-form.ts altFormItemId).
const ITEM_ID = new RegExp(
  `^(?:(?:${KIND_PATTERN})-(?:0|[1-9]\\d{0,5})-(?:f2?|a[1-3]|s[1-6]|l[1-3]|g[1-5])|${COSTUME_ITEM_PATTERN}|${ALT_FORM_ITEM_PATTERN})$`,
);

export function isItemId(value: unknown): value is string {
  return typeof value === "string" && ITEM_ID.test(value);
}

/** The banner key an item id belongs to. A costume (#2583) has none: its id comes back as it is, which names no banner. */
export const bannerKeyOfItem = (itemId: string) => itemId.replace(/-(?:f2?|a[1-3]|s[1-6]|l[1-3]|g[1-5])$/, "");

/** #2458: the look a friend gives her at their rank-5 finale (the `n`th friend to give one, 1–5). */
export const friendGiftItemId = (n: number) => itemIdOf("my-wardrobe-0", `g${n}` as ItemSlot);

/**
 * Where an owned item is kept (0.21.0): a wardrobe banner's looks (its 5★, 4★s and, #2303, 3★ `l` looks), (#2583)
 * every costume and (#2584) a welcome banner's looks (`f2`, `a2`, `l1`, `l2`) in the Wardrobe, all else in the Album
 * (a pulled date in its Dates tab).
 */
export type CollectionScreen = "wardrobe" | "album";

const WARDROBE_ITEM = /^(?:(?:his|my)-wardrobe-\d+-(?:f|a[1-3]|l[1-3]|g[1-5])|welcome-\d+-(?:f2|a2|l[12]))$/;

export const collectionOf = (itemId: string): CollectionScreen =>
  WARDROBE_ITEM.test(itemId) || parseCostumeItemId(itemId) || parseAltFormItemId(itemId) ? "wardrobe" : "album";

/** 0.21.0: how many items won from Wish wait unseen in each (the dock's dots). */
export type UnseenCounts = Record<CollectionScreen, number>;

export function unseenCounts(unseen: readonly string[]): UnseenCounts {
  const counts: UnseenCounts = { wardrobe: 0, album: 0 };
  for (const id of unseen) counts[collectionOf(id)] += 1;
  return counts;
}

/** A look's name (the world's language) and its English, visual-only outfit line. */
export interface ItemLook {
  name: string;
  outfitLine: string;
  /** #2646: alternate form only: false paints purely from outfitLine without the wearer's base likeness. */
  keepLikeness?: boolean;
}

/**
 * `${R}:item:${itemId}`: written with its banner (P20); `art`, `story` and `voicedLine` are filled on first open
 * (S/items/open.ts). Hidden from the client: `cg` (an English brief) and, until owned, a Snapshot's `text`.
 * #2583: a costume is an item no banner writes (SH/costumes.ts, S/items/costume.ts): its `look` is written by its own
 * call, at purchase or on its first open.
 */
export interface Item {
  id: string;
  kind: ItemKind;
  /** The banner key it was written for; a costume's is COSTUME_BANNER ("shop"), which is no banner's key. */
  banner: string;
  /**
   * Whose item it is: the love interest it is about or for; null for a look of the protagonist's own (her-look4). A
   * costume bought for the protagonist (her-look5) names the love interest who sees it first.
   */
  li: LiId | null;
  title: string;
  /** memory5 and moment4: the situation, never a plot turn; how close they are follows their stage when opened. */
  premise?: string;
  /** snapshot3: the vignette. */
  text?: string;
  look?: ItemLook;
  /** her-look5: the item id of his look it pairs with (the his-wardrobe banner's 5★ of the same rotation). */
  coupleWith?: string;
  /**
   * #2303, date5 and date4: where the date happens, named in the world's language, with English tags for its picture,
   * and how many scenes it has (DATE_SCENES).
   */
  place?: { name: string; tags: string };
  scenes?: number;
  /**
   * memory5 and new snapshot3: the illustration's English brief and cast (at most 3), as a beat's `cg`. `explicit`:
   * a memory5 brief the banner plan marked explicit, painted so only under Explicit Heat and the Explicit rating;
   * `clothed`, the same moment clothed, is painted in its place under lower settings.
   */
  cg?: { brief: string; cast: string[]; explicit?: true; clothed?: string };
  art: Paint | null;
  /** The Character Story (memory5), Moment (moment4) or first-wear beat (his-look5, her-look5), once written. */
  story: { key: string } | null;
  voicedLine?: string;
  /** Saved Wardrobe Show off reactions per love interest id (S/routes/wardrobe.ts showLook). */
  shownReactions?: Record<LiId, { line: string; face?: Face }>;
  /** #2646: alternate form only: hidden behind a spoiler card in the Wardrobe until revealed in a scene or manually. */
  spoilered?: true;
  createdAt: string;
}

/** `${R}:banner:${kind}-${rotation}`. `art` is the featured item's art, painted when the banner is created. */
export interface Banner {
  key: string;
  kind: BannerKind;
  /** The fortnight it was written for; #2584: a welcome banner's is the number of the story arc that brought them in. */
  rotation: number;
  /** Its first and last day; #2584: a welcome banner's are the day it was written and the 13 days after (welcomeWindow). */
  startsDay: string;
  endsDay: string;
  /** The month's theme its plan followed (rotationSeason); none on a later rotation or a banner written before 0.6.5. */
  season?: Season;
  /** Whose banner it is; #2584: a welcome banner's is the newcomer, whose every item on it is. */
  featuredLi: LiId;
  /**
   * Its items' ids, the featured 5★ first. #2584: a welcome banner holds two 5★s (its Memory, then its look), two 4★s
   * (its Moment, then its look) and four 3★s (two looks, then two Snapshots).
   */
  items: { five: string[]; four: string[]; three: string[] };
  /** Null without an image connection (the client shows a gradient in his accent colour). */
  art: Paint | null;
  /**
   * #2542: the piece for her home its plan wrote (SH/hearth.ts): a wallpaper on a Memories banner, a furniture piece on
   * any other. Sold in the Shop, never pulled; none on a banner written before, or whose plan gave none that reads.
   */
  home?: HomePiece;
  createdAt: string;
  connectionId: string;
  model: string;
}

// ── Wire shapes ──

/** An item as the client sees it: no CG brief, and a Snapshot's text only once owned. */
export interface ItemView {
  id: string;
  kind: ItemKind;
  rarity: Rarity;
  banner: string;
  li: LiId | null;
  title: string;
  premise?: string;
  text?: string;
  look?: { name: string };
  coupleWith?: string;
  /** #2303: a pulled date's place, by name, and its number of scenes. */
  place?: { name: string };
  scenes?: number;
  owned: boolean;
  art: Paint | null;
  /**
   * A look's `art.url` is its wearer's saved cut-out (no backdrop; set by the Wish view only): shown as it is, never
   * cleaned in the browser.
   */
  cut?: true;
  story: { key: string } | null;
  voicedLine?: string;
}

export interface BannerView {
  key: string;
  kind: BannerKind;
  rotation: number;
  startsDay: string;
  endsDay: string;
  /** A seasonal banner's theme (its badge); absent otherwise. */
  season?: Season;
  featuredLi: LiId;
  /** The featured item's title. */
  title: string;
  /** True for a past banner (an Echo, bannerIsEcho): still pullable, on the same pity. */
  echo: boolean;
  /** The featured 5★. */
  five: ItemView;
  /** #2584: the 5★s after the featured one; only a welcome banner has any (its look). */
  extraFive?: ItemView[];
  four: ItemView[];
  three: ItemView[];
  art: Paint | null;
  /** A wardrobe banner's `art.url` is its wearer's saved cut-out, as an ItemView's `cut`. */
  cut?: true;
}

/** A love interest's Memory Selector: at affection 10, once, claim one of their Memories from an Echo not owned yet. */
export interface SelectorView {
  li: LiId;
  /** Level 10 reached and not used yet. */
  available: boolean;
  used: boolean;
  /** Their memory5 items on Echoes (past banners, bannerIsEcho) that are not owned (only while available). */
  choices: ItemView[];
}

/** GET /runs/:run/wish */
export interface WishView {
  starlight: number;
  /**
   * The live banners, in BANNER_KINDS order: the current rotation's (fewer until POST .../wish/open creates them),
   * then (#2584) the welcome banner while it is live.
   */
  banners: BannerView[];
  /** Past banners, newest first. */
  echoes: BannerView[];
  pity: Record<BannerKind, PityView>;
  /** Banners are being created right now (an open is running): ask again shortly. */
  creating: boolean;
  /** The current rotation's kinds that have no banner yet: Wish open creates them. Never "welcome" (see `welcome`). */
  missing: RotationKind[];
  rotation: { number: number; startsDay: string; endsDay: string };
  selectors: SelectorView[];
  /**
   * #2584: the welcome banner still to be written. `owed`: the newcomers who have none yet (the newest story arc's
   * alone, so at most one), once the chapter that brings them in is planned; it is written by itself then, in the
   * background behind the player's own calls, and POST .../wish/open writes it while that still waits, when its call
   * failed or when the story is from before. `creating`: it is being written right now (ask again shortly).
   */
  welcome?: { owed: LiId[]; creating: boolean };
}

/**
 * POST /runs/:run/wish/open: the view, and each kind whose banner could not be created (open again to retry); #2584:
 * "welcome" for an owed welcome banner.
 */
export interface WishOpenResult {
  wish: WishView;
  failed: Array<{ kind: BannerKind; code: string }>;
}

export interface PullResult {
  item: ItemView;
  rarity: Rarity;
  /** False for a duplicate, which refunds `refund` Starlight instead. */
  isNew: boolean;
  refund: number;
}

/** POST /runs/:run/wish/pull {banner, count, requestId?}. A retried requestId answers with the same pull. */
export interface WishPullResponse {
  results: PullResult[];
  starlight: number;
  pity: Record<BannerKind, PityView>;
}

/** POST /runs/:run/selector/:li {item} */
export interface SelectorResult {
  item: ItemView;
  selector: SelectorView;
}
