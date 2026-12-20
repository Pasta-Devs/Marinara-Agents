// Otome Hearth: what P20, the banner plan, sends back, and how a banner is written from it
// One Planning call for a rotation's missing banners and one for a welcome banner; the prompt is in
// S/prompts.ts. normalizeBannerPlan reads the reply as the banner (love interests named by id or by name, every text
// clipped to its document's limit) or names what is wrong. Pulls never call a model.
// #2542: the plan also writes one piece for her home (`home`, SH/hearth.ts): a wallpaper on the Memories banner, a
// furniture piece on any other. It is read apart from the rest (cleanHome): a reply without one that reads still makes
// its banner, with no piece, and never costs a repair turn.
// #2584: a newcomer's welcome banner has a plan of its own shape (WelcomePlanSchema, normalizeWelcomePlan): a Memory and
// a look (its two 5★s), a Moment and a look (its 4★s), two everyday looks and two Snapshots, every one the newcomer's
// whatever the reply names, and no piece for her home.
import { z } from "zod";
import { isRecord } from "@helper-kit/readers";
import type { Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import type { Heat } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { sameName } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import {
  DEFAULT_PIECE_COLORS,
  DEFAULT_SHAPES,
  FURNITURE_SHAPES,
  PIECE_COLOR,
  WALLPAPER_PATTERNS,
  pieceKindOf,
  type HomePiece,
  type HomeShape,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  BANNER_ITEM_KINDS,
  BANNER_SIZES,
  DATE_SCENES,
  WARDROBE_LOOKS3,
  WELCOME_SIZES,
  snapshotsOf,
  type ItemLook,
  type RotationKind,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { ITEM_LIMITS } from "../schemas/wish.js";

export const BANNER_PLAN_TOKENS = 3000;

// The reply

const Look = z.object({ name: z.string().min(1), outfitLine: z.string().min(1) });
/** #2303: a pulled date's place (its name in the world's language, English picture tags) and its number of scenes. */
const Place = z.object({ name: z.string().min(1), tags: z.string().min(1) });
const Scenes = z.number().nullable().optional();

/** A look with its own title: a wardrobe banner's 3★ look (#2303), each of a welcome banner's looks (#2584). */
const TitledLook = z.object({ title: z.string().min(1), look: Look });
const Snapshot = z.object({
  li: z.string().min(1),
  title: z.string().optional(),
  text: z.string().min(1),
  cgBrief: z.string().optional(),
  cgCast: z.array(z.string()).optional(),
});

// Read each requested kind separately so one malformed plan cannot discard the others.
export const RotationPlanSchema = z.record(z.string(), z.unknown());

export const BannerPlanSchema = z.object({
  featured: z.object({
    title: z.string().min(1),
    premise: z.string().optional(),
    sex: z.unknown().optional(),
    look: Look.optional(),
    cgBrief: z.string().optional(),
    cgCast: z.array(z.string()).optional(),
    place: Place.optional(),
    scenes: Scenes,
  }),
  four: z.array(
    z.object({
      li: z.string().optional(),
      title: z.string().min(1),
      premise: z.string().optional(),
      sex: z.unknown().optional(),
      look: Look.optional(),
      cgBrief: z.string().optional(),
      cgCast: z.array(z.string()).optional(),
      place: Place.optional(),
      scenes: Scenes,
    }),
  ),
  /** #2303: a wardrobe banner's 3★ looks. */
  looks: z.array(TitledLook).optional(),
  snapshots: z.array(Snapshot),
  /** #2542: the piece for her home, read by cleanHome; anything here parses, so it never fails a banner. */
  home: z.unknown().optional(),
});
export type BannerPlanReply = z.infer<typeof BannerPlanSchema>;

/**
 * #2584: a welcome banner's plan. A Snapshot's `li` may be left out or name anyone: every one is the newcomer's
 * (normalizeWelcomePlan).
 */
export const WelcomePlanSchema = z.object({
  featured: z.object({
    title: z.string().min(1),
    premise: z.string().optional(),
    cgBrief: z.string().optional(),
    cgCast: z.array(z.string()).optional(),
  }),
  look5: TitledLook,
  moment: z.object({ title: z.string().min(1), premise: z.string().optional() }),
  look4: TitledLook,
  looks: z.array(TitledLook),
  snapshots: z.array(Snapshot.extend({ li: z.string().optional() })),
});
export type WelcomePlanReply = z.infer<typeof WelcomePlanSchema>;

/** #2542: a banner's home piece as its plan wrote it; the banner gives it its id (SH/hearth.ts hearthPieceId). */
export type PlannedHome = Omit<HomePiece, "id" | "banner">;

/** #2303: a pulled date's place and scenes, as its item keeps them. */
export interface DatePlace {
  place: { name: string; tags: string };
  scenes: number;
}

/** The plan as the banner is written from it: love interests as ids, every text clipped to its document's limit. */
export interface BannerPlan {
  featured: {
    title: string;
    premise?: string;
    sex?: true;
    look?: ItemLook;
    cg?: { brief: string; cast: string[]; explicit?: true; clothed?: string };
  } & Partial<DatePlace>;
  four: Array<
    {
      li: string | null;
      title: string;
      premise?: string;
      sex?: true;
      look?: ItemLook;
      cg?: { brief: string; cast: string[] };
    } & Partial<DatePlace>
  >;
  snapshots: Array<{ li: string; title: string; text: string; cg?: { brief: string; cast: string[] } }>;
  /** #2303: a wardrobe banner's 3★ looks (none on another kind). */
  looks: Array<{ title: string; look: ItemLook }>;
  /** #2542: the piece for her home; absent when the reply gave none that reads. */
  home?: PlannedHome;
}

/** A Memory's premise and key image, as its item keeps them. */
interface PlannedMemory {
  premise: string;
  cg: { brief: string; cast: string[] };
}

/** #2584: a welcome banner's plan as it is written from: every item the newcomer's, every text clipped. */
export interface WelcomePlan {
  /** The Memory, the banner's featured item. */
  featured: { title: string } & PlannedMemory;
  /** The 5★ look, with a first-wear scene. */
  look5: BannerPlan["looks"][number];
  moment: { title: string; premise: string };
  look4: BannerPlan["looks"][number];
  /** The WELCOME_SIZES.looks3 everyday looks. */
  looks: BannerPlan["looks"];
  /** The WELCOME_SIZES.snapshots Snapshots, each with the newcomer as its `li`. */
  snapshots: BannerPlan["snapshots"];
}

const clip = (value: string, max: number) => {
  const text = value.replace(/\s+/g, " ").trim();
  return [...text].length <= max
    ? text
    : `${[...text]
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`;
};

const cleanLook = (look: { name: string; outfitLine: string }): ItemLook => ({
  name: clip(look.name, ITEM_LIMITS.title),
  outfitLine: clip(look.outfitLine, ITEM_LIMITS.line),
});

const titledLook = (entry: z.infer<typeof TitledLook>) => ({
  title: clip(entry.title, ITEM_LIMITS.title),
  look: cleanLook(entry.look),
});

/**
 * A Memory's premise and key image as kept, or what is missing. The featured love interest is always in the key image,
 * first; anyone else only when the planner put them in.
 */
function cleanMemory(
  top: { premise?: string; cgBrief?: string; cgCast?: string[] },
  featured: Unit,
): PlannedMemory | string {
  if (!top.premise?.trim()) return "featured.premise is missing";
  if (!top.cgBrief?.trim()) return "featured.cgBrief is missing";
  const others = (top.cgCast ?? []).map((name) => name.trim()).filter((name) => name && !sameName(name, featured.name));
  return {
    premise: clip(top.premise, ITEM_LIMITS.premise),
    cg: { brief: clip(top.cgBrief, ITEM_LIMITS.brief), cast: [featured.name, ...new Set(others)].slice(0, 3) },
  };
}

/** A Snapshot of `li` as kept: its vignette, a title, and its illustration's brief with `li` and (when named) her. */
function cleanSnapshot(
  entry: { title?: string; text: string; cgBrief?: string; cgCast?: string[] },
  li: Unit,
  playerName?: string,
): BannerPlan["snapshots"][number] {
  const text = clip(entry.text, ITEM_LIMITS.snapshot);
  // A missing title takes the Snapshot's first words, or its first characters when it has no spaces (as in Japanese).
  const title =
    entry.title?.trim() ||
    `${/\s/.test(text) ? text.split(/\s+/).slice(0, 5).join(" ") : [...text].slice(0, 12).join("")}…`;
  return {
    li: li.id,
    title: clip(title, ITEM_LIMITS.title),
    text,
    ...(entry.cgBrief?.trim()
      ? {
          cg: {
            brief: entry.cgBrief.trim(),
            cast: [
              li.name,
              ...(playerName && entry.cgCast?.some((name) => sameName(name, playerName)) ? [playerName] : []),
            ],
          },
        }
      : {}),
  };
}

/** #2303: a date's place and scenes as kept, its scenes held to `range` (a missing or odd count takes the middle). */
function cleanDate(
  entry: { place?: { name: string; tags: string }; scenes?: number | null },
  range: { min: number; max: number },
  at: string,
): DatePlace | string {
  if (!entry.place?.name.trim() || !entry.place.tags.trim()) return `${at}.place needs a name and tags`;
  // A count left out or null takes the middle (Number(null) would be 0, the minimum).
  const asked = typeof entry.scenes === "number" ? Math.round(entry.scenes) : Number.NaN;
  const scenes = Number.isFinite(asked)
    ? Math.min(range.max, Math.max(range.min, asked))
    : Math.round((range.min + range.max) / 2);
  return {
    place: { name: clip(entry.place.name, ITEM_LIMITS.placeName), tags: clip(entry.place.tags, ITEM_LIMITS.line) },
    scenes,
  };
}

/**
 * #2542: the reply's `home` as the banner keeps it, or undefined for one that does not read (no name). Its kind follows
 * the banner; a shape that is none of its kind's takes the one its words name, else the kind's default; colours that
 * are not six hex digits take the defaults; missing tags take the shape's own word.
 */
export function cleanHome(raw: unknown, kind: RotationKind): PlannedHome | undefined {
  if (!isRecord(raw)) return undefined;
  const words = (value: unknown, max: number) => (typeof value === "string" ? clip(value, max) : "");
  const name = words(raw.name, ITEM_LIMITS.homeName);
  if (!name) return undefined;
  const pieceKind = pieceKindOf(kind);
  const shapes: readonly HomeShape[] = pieceKind === "wallpaper" ? WALLPAPER_PATTERNS : FURNITURE_SHAPES;
  const asked = words(raw.shape, 80).toLowerCase();
  // The shape as asked, else the one its words name last ("bedside table" is a table), else the kind's default.
  const named = shapes
    .filter((entry) => asked.includes(entry))
    .sort((a, b) => asked.lastIndexOf(b) - asked.lastIndexOf(a))[0];
  const shape = shapes.find((entry) => entry === asked) ?? named ?? DEFAULT_SHAPES[pieceKind];
  const given = (Array.isArray(raw.colors) ? raw.colors : [])
    .map((colour) =>
      typeof colour === "string"
        ? colour
            .trim()
            .toLowerCase()
            .replace(/^(?!#)/, "#")
        : "",
    )
    .filter((colour) => PIECE_COLOR.test(colour));
  // Two different colours always, so a pattern and a two-tone shape show: a missing or repeated second colour takes
  // the first other one given, else a default.
  const first = given[0] ?? DEFAULT_PIECE_COLORS[0];
  const second = given.find((colour) => colour !== first) ?? DEFAULT_PIECE_COLORS.find((colour) => colour !== first)!;
  return {
    kind: pieceKind,
    name,
    line: words(raw.line, ITEM_LIMITS.homeLine),
    shape,
    colors: [first, second],
    tags: words(raw.tags, ITEM_LIMITS.line) || shape,
  };
}

/**
 * The reply as a BannerPlan, or a string naming what is wrong. `units` is the
 * cast; a love interest may be named by id or by name.
 */
export function normalizeBannerPlan(
  reply: BannerPlanReply,
  {
    kind,
    units,
    featured,
    playerName,
    moments = false,
    heat,
  }: {
    kind: RotationKind;
    units: readonly Unit[];
    featured: Unit;
    playerName?: string;
    moments?: boolean;
    heat?: Heat;
  },
): BannerPlan | string {
  const liOf = (value: string | undefined) => {
    const named = (value ?? "").trim();
    return units.find((unit) => unit.id === named) ?? units.find((unit) => sameName(named, unit.name)) ?? null;
  };
  const { featured: top } = reply;
  const storyIntent = (sex: unknown) => (heat === "explicit" && sex === true ? { sex: true as const } : {});
  const snapshots = snapshotsOf(kind);
  const looks3 = !!BANNER_ITEM_KINDS[kind].looks3;
  if (reply.four.length < BANNER_SIZES.four) return `"four" needs ${BANNER_SIZES.four} entries`;
  if (reply.snapshots.length < snapshots) return `"snapshots" needs ${snapshots} entries`;
  if (looks3 && (reply.looks?.length ?? 0) < WARDROBE_LOOKS3) return `"looks" needs ${WARDROBE_LOOKS3} entries`;

  const plan: BannerPlan = {
    featured: { title: clip(top.title, ITEM_LIMITS.title) },
    four: [],
    snapshots: [],
    looks: looks3 ? reply.looks!.slice(0, WARDROBE_LOOKS3).map(titledLook) : [],
  };
  if (kind === "dates") {
    if (!top.premise?.trim()) return "featured.premise is missing";
    const date = cleanDate(top, DATE_SCENES.five, "featured");
    if (typeof date === "string") return date;
    Object.assign(plan.featured, { premise: clip(top.premise, ITEM_LIMITS.premise) }, date, storyIntent(top.sex));
  } else if (kind === "memories") {
    const memory = cleanMemory(top, featured);
    if (typeof memory === "string") return memory;
    Object.assign(plan.featured, memory, storyIntent(top.sex));
  } else {
    if (!top.look) return "featured.look is missing";
    plan.featured.look = cleanLook(top.look);
  }

  for (const [index, entry] of reply.four.slice(0, BANNER_SIZES.four).entries()) {
    // #2303: a date is played with whoever the player takes, so it is no one's.
    if (kind === "dates") {
      if (!entry.premise?.trim()) return `four[${index}].premise is missing`;
      const date = cleanDate(entry, DATE_SCENES.four, `four[${index}]`);
      if (typeof date === "string") return date;
      plan.four.push({
        li: null,
        title: clip(entry.title, ITEM_LIMITS.title),
        premise: clip(entry.premise, ITEM_LIMITS.premise),
        ...date,
        ...storyIntent(entry.sex),
      });
      continue;
    }
    if (kind === "my-wardrobe") {
      if (!entry.look) return `four[${index}].look is missing`;
      plan.four.push({ li: null, title: clip(entry.title, ITEM_LIMITS.title), look: cleanLook(entry.look) });
      continue;
    }
    const li = liOf(entry.li);
    if (!li) return `four[${index}].li is not one of the love interest ids given`;
    if (kind === "his-wardrobe") {
      if (!entry.look) return `four[${index}].look is missing`;
      if (li.id === featured.id && units.length > 1) return `four[${index}] must be another love interest's look`;
      plan.four.push({ li: li.id, title: clip(entry.title, ITEM_LIMITS.title), look: cleanLook(entry.look) });
    } else {
      if (!entry.premise?.trim()) return `four[${index}].premise is missing`;
      if (moments && !entry.cgBrief?.trim()) return `four[${index}].cgBrief is missing`;
      plan.four.push({
        li: li.id,
        title: clip(entry.title, ITEM_LIMITS.title),
        premise: clip(entry.premise, ITEM_LIMITS.premise),
        ...storyIntent(entry.sex),
        ...(entry.cgBrief?.trim()
          ? {
              cg: {
                brief: clip(entry.cgBrief, ITEM_LIMITS.brief),
                cast: [
                  li.name,
                  ...(playerName && entry.cgCast?.some((name) => sameName(name, playerName)) ? [playerName] : []),
                ],
              },
            }
          : {}),
      });
    }
  }

  for (const [index, entry] of reply.snapshots.slice(0, snapshots).entries()) {
    const li = liOf(entry.li);
    if (!li) return `snapshots[${index}].li is not one of the love interest ids given`;
    plan.snapshots.push(cleanSnapshot(entry, li, playerName));
  }
  const home = cleanHome(reply.home, kind);
  if (home) plan.home = home;
  return plan;
}

/**
 * #2584: the reply as a WelcomePlan, or a string naming what is wrong. Everything on a welcome
 * banner is `featured`'s, the newcomer: the Memory's key image holds them first, and every Snapshot is theirs whatever
 * `li` the reply gave.
 */
export function normalizeWelcomePlan(
  reply: WelcomePlanReply,
  { featured, playerName }: { featured: Unit; playerName?: string },
): WelcomePlan | string {
  const { looks3, snapshots } = WELCOME_SIZES;
  if (reply.looks.length < looks3) return `"looks" needs ${looks3} entries`;
  if (reply.snapshots.length < snapshots) return `"snapshots" needs ${snapshots} entries`;
  const memory = cleanMemory(reply.featured, featured);
  if (typeof memory === "string") return memory;
  if (!reply.moment.premise?.trim()) return "moment.premise is missing";
  // The schema's required texts pass as whitespace, which clips to nothing (a look with no outfit, a Snapshot with no
  // vignette): the first such one is reported.
  const looks: Array<[string, z.infer<typeof TitledLook>]> = [
    ["look5", reply.look5],
    ["look4", reply.look4],
    ...reply.looks.slice(0, looks3).map((entry, index): [string, typeof entry] => [`looks[${index}]`, entry]),
  ];
  const blank = [
    ["featured.title", reply.featured.title],
    ["moment.title", reply.moment.title],
    ...looks.flatMap(([at, { title, look }]) => [
      [`${at}.title`, title],
      [`${at}.look.name`, look.name],
      [`${at}.look.outfitLine`, look.outfitLine],
    ]),
    ...reply.snapshots.slice(0, snapshots).map((entry, index) => [`snapshots[${index}].text`, entry.text]),
  ].find(([, text]) => !text!.trim());
  if (blank) return `${blank[0]} is missing`;
  return {
    featured: { title: clip(reply.featured.title, ITEM_LIMITS.title), ...memory },
    look5: titledLook(reply.look5),
    moment: {
      title: clip(reply.moment.title, ITEM_LIMITS.title),
      premise: clip(reply.moment.premise, ITEM_LIMITS.premise),
    },
    look4: titledLook(reply.look4),
    looks: reply.looks.slice(0, looks3).map(titledLook),
    snapshots: reply.snapshots.slice(0, snapshots).map((entry) => cleanSnapshot(entry, featured, playerName)),
  };
}
