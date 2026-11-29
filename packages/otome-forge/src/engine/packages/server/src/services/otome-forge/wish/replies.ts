// ──────────────────────────────────────────────
// Otome Forge: what P20, the banner plan, sends back, and how a banner is written from it (plan M4 "P20 banner-plan")
// ──────────────────────────────────────────────
// One structured call per banner, when the banner is created (Wish open); the prompt is in
// S/prompts.ts. normalizeBannerPlan reads the reply as the banner (love interests named by id or by name, every text
// clipped to its document's limit) or names what is wrong for the repair turn. Pulls never call a model.
// #2542: the plan also writes one piece for her home (`home`, SH/hearth.ts): a wallpaper on the Memories banner, a
// furniture piece on any other. It is read apart from the rest (cleanHome): a reply without one that reads still makes
// its banner, with no piece, and never costs a repair turn.
import { z } from "zod";
import type { Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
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
  snapshotsOf,
  type BannerKind,
  type ItemLook,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { isRecord } from "../schemas/common.js";
import { ITEM_LIMITS } from "../schemas/wish.js";

export const BANNER_PLAN_TOKENS = 3000;

// ── The reply ──

const Look = z.object({ name: z.string().min(1), outfitLine: z.string().min(1) });
/** #2303: a pulled date's place (its name in the world's language, English picture tags) and its number of scenes. */
const Place = z.object({ name: z.string().min(1), tags: z.string().min(1) });
const Scenes = z.number().nullable().optional();

export const BannerPlanSchema = z.object({
  featured: z.object({
    title: z.string().min(1),
    premise: z.string().optional(),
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
      look: Look.optional(),
      cgBrief: z.string().optional(),
      cgCast: z.array(z.string()).optional(),
      place: Place.optional(),
      scenes: Scenes,
    }),
  ),
  /** #2303: a wardrobe banner's 3★ looks. */
  looks: z.array(z.object({ title: z.string().min(1), look: Look })).optional(),
  snapshots: z.array(
    z.object({
      li: z.string().min(1),
      title: z.string().optional(),
      text: z.string().min(1),
      cgBrief: z.string().optional(),
      cgCast: z.array(z.string()).optional(),
    }),
  ),
  /** #2542: the piece for her home, read by cleanHome; anything here parses, so it never fails a banner. */
  home: z.unknown().optional(),
});
export type BannerPlanReply = z.infer<typeof BannerPlanSchema>;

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
    look?: ItemLook;
    cg?: { brief: string; cast: string[]; explicit?: true; clothed?: string };
  } & Partial<DatePlace>;
  four: Array<
    {
      li: string | null;
      title: string;
      premise?: string;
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
export function cleanHome(raw: unknown, kind: BannerKind): PlannedHome | undefined {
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
 * The reply as a BannerPlan, or a string naming what is wrong (the generation core's one repair turn). `units` is the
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
  }: {
    kind: BannerKind;
    units: readonly Unit[];
    featured: Unit;
    playerName?: string;
    moments?: boolean;
  },
): BannerPlan | string {
  const liOf = (value: string | undefined) => {
    const named = (value ?? "").trim();
    return units.find((unit) => unit.id === named) ?? units.find((unit) => sameName(named, unit.name)) ?? null;
  };
  const { featured: top } = reply;
  const snapshots = snapshotsOf(kind);
  const looks3 = !!BANNER_ITEM_KINDS[kind].looks3;
  if (reply.four.length < BANNER_SIZES.four) return `"four" needs ${BANNER_SIZES.four} entries`;
  if (reply.snapshots.length < snapshots) return `"snapshots" needs ${snapshots} entries`;
  if (looks3 && (reply.looks?.length ?? 0) < WARDROBE_LOOKS3) return `"looks" needs ${WARDROBE_LOOKS3} entries`;

  const plan: BannerPlan = {
    featured: { title: clip(top.title, ITEM_LIMITS.title) },
    four: [],
    snapshots: [],
    looks: looks3
      ? reply.looks!.slice(0, WARDROBE_LOOKS3).map((entry) => ({
          title: clip(entry.title, ITEM_LIMITS.title),
          look: cleanLook(entry.look),
        }))
      : [],
  };
  if (kind === "dates") {
    if (!top.premise?.trim()) return "featured.premise is missing";
    const date = cleanDate(top, DATE_SCENES.five, "featured");
    if (typeof date === "string") return date;
    Object.assign(plan.featured, { premise: clip(top.premise, ITEM_LIMITS.premise), ...date });
  } else if (kind === "memories") {
    if (!top.premise?.trim()) return "featured.premise is missing";
    if (!top.cgBrief?.trim()) return "featured.cgBrief is missing";
    // The featured love interest is always in the key image, first; anyone else only when the planner put them in.
    const others = (top.cgCast ?? [])
      .map((name) => name.trim())
      .filter((name) => name && !sameName(name, featured.name));
    plan.featured.premise = clip(top.premise, ITEM_LIMITS.premise);
    plan.featured.cg = {
      brief: clip(top.cgBrief, ITEM_LIMITS.brief),
      cast: [featured.name, ...new Set(others)].slice(0, 3),
    };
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
    const text = clip(entry.text, ITEM_LIMITS.snapshot);
    // A missing title takes the Snapshot's first words, or its first characters when it has no spaces (as in Japanese).
    const title =
      entry.title?.trim() ||
      `${/\s/.test(text) ? text.split(/\s+/).slice(0, 5).join(" ") : [...text].slice(0, 12).join("")}…`;
    plan.snapshots.push({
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
    });
  }
  const home = cleanHome(reply.home, kind);
  if (home) plan.home = home;
  return plan;
}
