// ──────────────────────────────────────────────
// Otome Hearth: the Hearth (#2542): her own home, its furniture and wallpapers, and what happens there
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles: the server checks and charges by these rules (S/hearth, S/routes/hearth.ts,
// S/routes/shop.ts) and the client draws the room and plays Cook together by them.
// - The Hearth opens once one love interest stands at HEARTH_UNLOCK_LEVEL, the level the Story screen shows
//   (RunLiView.level). Every love interest at that level is a guest: he may be at her home, cook with her, leave her
//   letters and spend time there.
// - A home piece is a furniture piece or a wallpaper. The starter set (STARTER_PIECES) is built in, owned from the
//   start and never sold. Every other piece is written with a banner (P20, S/wish/replies.ts): the Memories banner's
//   plan writes the rotation's wallpaper, each other banner's one furniture piece (a welcome banner, #2584, writes
//   none). It is sold once in the Shop (HEARTH_PRICES) and stays on sale until bought, whatever rotation it came from.
//   A starter piece's name and tags are English, for the prompts; the client names it through its own literal map of
//   ui.otomeForge.hearth.* keys.
// - The room has one wallpaper and one furniture piece at most in each spot (HEARTH_SPOTS), each spot taking the
//   shapes that fit it (SPOT_SHAPES), and a piece stands in one spot only (designProblem).
// - Cook together is a mini-game that calls no model: five timed presses (COOK_STEPS) on a marker that crosses a track
//   faster each time, each with a target zone that shrinks. A round is a pure function of its seed and when she
//   pressed; the client plays it and the server pays it from its hits (S/minigames/cook.ts), as it pays Kitty Cards.
// - A home scene is a one-scene Character Story with no item behind it, `story-home-<li>-<n>`, made with no model call
//   when she spends time with him (S/items/character-story.ts homeStoryChapter).
// - At most one letter a local day waits at home, written by one model call when it is opened and kept to reread; with
//   images on it may come with a drawing, painted only on a tap.
import { mulberry32 } from "../lib/claw-physics";
import type { ActivityGrant, HomeLook, HomeView, LiId, Paint } from "./api-types";
import { parseBannerKey, type RotationKind } from "./wish";

/** The affection level (RunLiView.level, 1–20) at which a love interest may be at her home; the first opens the Hearth. */
export const HEARTH_UNLOCK_LEVEL = 10;

/** True for a love interest at a level that makes him a guest. */
export const isHearthGuest = (level: number) => level >= HEARTH_UNLOCK_LEVEL;

// ── Pieces ──

export const FURNITURE_SHAPES = [
  "sofa",
  "armchair",
  "bed",
  "table",
  "desk",
  "bookshelf",
  "cabinet",
  "lamp",
  "plant",
  "rug",
  "mirror",
  "picture",
] as const;
export type FurnitureShape = (typeof FURNITURE_SHAPES)[number];

export const WALLPAPER_PATTERNS = [
  "plain",
  "stripes",
  "dots",
  "checks",
  "diamonds",
  "florals",
  "stars",
  "waves",
] as const;
export type WallpaperPattern = (typeof WALLPAPER_PATTERNS)[number];

/** Every shape a piece may have: a furniture piece's, or a wallpaper's pattern. */
export const HOME_SHAPES = [...FURNITURE_SHAPES, ...WALLPAPER_PATTERNS] as const;
export type HomeShape = (typeof HOME_SHAPES)[number];

export const isFurnitureShape = (value: unknown): value is FurnitureShape =>
  typeof value === "string" && (FURNITURE_SHAPES as readonly string[]).includes(value);
export const isWallpaperPattern = (value: unknown): value is WallpaperPattern =>
  typeof value === "string" && (WALLPAPER_PATTERNS as readonly string[]).includes(value);

export const HOME_PIECE_KINDS = ["furniture", "wallpaper"] as const;
export type HomePieceKind = (typeof HOME_PIECE_KINDS)[number];

/** The shape a piece takes when its plan named none of its kind's. */
export const DEFAULT_SHAPES: Readonly<Record<HomePieceKind, HomeShape>> = { furniture: "table", wallpaper: "plain" };
/** The two colours a piece takes when its plan gave none that read. */
export const DEFAULT_PIECE_COLORS: readonly [string, string] = ["#b9a48c", "#7d6a58"];
/** A piece's colour: six hex digits, lower case. */
export const PIECE_COLOR = /^#[0-9a-f]{6}$/;

/** Starlight per piece: each is sold once. */
export const HEARTH_PRICES: Readonly<Record<HomePieceKind, number>> = { furniture: 800, wallpaper: 600 };

/**
 * One piece for her home. `name` and `line` (one sentence on what it is) are in the world's language; `tags` are English,
 * visual-only tags for the painted room. `shape` is a furniture piece's shape or a wallpaper's pattern, which the drawn
 * room draws in its two `colors`.
 */
export interface HomePiece {
  /** `home-<banner key>` (hearthPieceId), or a starter piece's `starter-…`. */
  id: string;
  kind: HomePieceKind;
  name: string;
  line: string;
  shape: HomeShape;
  colors: [string, string];
  tags: string;
  /** The banner it was written with; none on a starter piece. */
  banner?: string;
}

/** A piece whose shape is one of its kind's. */
export const pieceIsWhole = (piece: Pick<HomePiece, "kind" | "shape">) =>
  piece.kind === "wallpaper" ? isWallpaperPattern(piece.shape) : isFurnitureShape(piece.shape);

/**
 * The starter set, owned from the start and never sold. Names and tags are English and model-facing (the home scene's
 * guide, the painted room's prompt); the client shows its own localized names and lines for these ids.
 */
export const STARTER_PIECES: readonly HomePiece[] = [
  {
    id: "starter-wallpaper",
    kind: "wallpaper",
    name: "plain wallpaper",
    line: "",
    shape: "plain",
    colors: ["#f1e7d6", "#e2d3ba"],
    tags: "plain cream",
  },
  {
    id: "starter-sofa",
    kind: "furniture",
    name: "sofa",
    line: "",
    shape: "sofa",
    colors: ["#8d93a3", "#5e6474"],
    tags: "simple sofa",
  },
  {
    id: "starter-table",
    kind: "furniture",
    name: "table",
    line: "",
    shape: "table",
    colors: ["#b07a52", "#7b5236"],
    tags: "small wooden table",
  },
  {
    id: "starter-lamp",
    kind: "furniture",
    name: "lamp",
    line: "",
    shape: "lamp",
    colors: ["#f2d27a", "#56535e"],
    tags: "floor lamp",
  },
];

export const isStarterPiece = (id: string) => STARTER_PIECES.some((piece) => piece.id === id);

const PIECE_PREFIX = "home-";

/** `home-<banner key>`: the id of the piece a banner's plan wrote, so writing a banner twice never makes two pieces. */
export const hearthPieceId = (bannerKey: string) => `${PIECE_PREFIX}${bannerKey}`;

/** The banner key a piece id names, or null for a starter piece and anything else. */
export function bannerOfPiece(id: string): string | null {
  const key = id.startsWith(PIECE_PREFIX) ? id.slice(PIECE_PREFIX.length) : "";
  return parseBannerKey(key) ? key : null;
}

/** True for an id a piece can have: a starter piece's, or a banner's. */
export const isPieceId = (value: unknown): value is string =>
  typeof value === "string" && (isStarterPiece(value) || bannerOfPiece(value) !== null);

/**
 * What a banner's plan writes for her home: the Memories banner the rotation's wallpaper, every other one a furniture
 * piece. Only a rotation's banner writes one: a welcome banner (#2584) has no piece.
 */
export const pieceKindOf = (kind: RotationKind): HomePieceKind => (kind === "memories" ? "wallpaper" : "furniture");

// ── The room ──

/** The room's spots, in the order the room is told and painted. */
export const HEARTH_SPOTS = ["wallLeft", "wallRight", "tallLeft", "tallRight", "seat", "surface", "floor"] as const;
export type HearthSpot = (typeof HEARTH_SPOTS)[number];

const WALL: readonly FurnitureShape[] = ["mirror", "picture"];
const TALL: readonly FurnitureShape[] = ["bookshelf", "cabinet", "lamp", "plant"];

/** The shapes that fit each spot. */
export const SPOT_SHAPES: Readonly<Record<HearthSpot, readonly FurnitureShape[]>> = {
  wallLeft: WALL,
  wallRight: WALL,
  tallLeft: TALL,
  tallRight: TALL,
  seat: ["sofa", "armchair", "bed"],
  surface: ["table", "desk"],
  floor: ["rug"],
};

export const isHearthSpot = (value: unknown): value is HearthSpot =>
  typeof value === "string" && (HEARTH_SPOTS as readonly string[]).includes(value);

/** The spots a furniture piece of this shape may stand in. */
export const spotsFor = (shape: HomeShape): HearthSpot[] =>
  HEARTH_SPOTS.filter((spot) => (SPOT_SHAPES[spot] as readonly string[]).includes(shape));

/** The room as she decorated it: one wallpaper, and a furniture piece's id for each spot that holds one. */
export interface HearthDesign {
  wallpaper: string;
  placed: Partial<Record<HearthSpot, string>>;
}

/** The room a new Hearth has: the starter set, placed. */
export const starterDesign = (): HearthDesign => ({
  wallpaper: "starter-wallpaper",
  placed: { tallLeft: "starter-lamp", seat: "starter-sofa", surface: "starter-table" },
});

/**
 * What is wrong with a design, in English for the logs, or null: its wallpaper is one of `pieces` and a wallpaper, each
 * placed piece is one of `pieces`, furniture, in a spot its shape fits and in that spot only. `pieces` are the pieces
 * she owns.
 */
export function designProblem(design: HearthDesign, pieces: readonly HomePiece[]): string | null {
  const owned = new Map(pieces.map((piece) => [piece.id, piece]));
  if (owned.get(design.wallpaper)?.kind !== "wallpaper") return "The wallpaper is not one of your wallpapers.";
  const seen = new Set<string>();
  for (const [spot, id] of Object.entries(design.placed)) {
    if (!isHearthSpot(spot)) return `No such spot: ${spot}`;
    const piece = id ? owned.get(id) : undefined;
    if (!piece || piece.kind !== "furniture") return `The piece for ${spot} is not one of your furniture pieces.`;
    if (!(SPOT_SHAPES[spot] as readonly string[]).includes(piece.shape))
      return `A ${piece.shape} does not fit ${spot}.`;
    if (seen.has(piece.id)) return "A piece can stand in one spot only.";
    seen.add(piece.id);
  }
  return null;
}

/** The pieces a design shows, as far as `pieces` has them: its wallpaper, and its furniture in HEARTH_SPOTS order. */
export function designPieces(
  design: HearthDesign,
  pieces: readonly HomePiece[],
): { wallpaper: HomePiece | undefined; furniture: HomePiece[] } {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  return {
    wallpaper: byId.get(design.wallpaper),
    furniture: HEARTH_SPOTS.flatMap((spot) => byId.get(design.placed[spot] ?? "") ?? []),
  };
}

/**
 * What a painted room was painted from: its wallpaper and its furniture in HEARTH_SPOTS order. Two designs with the
 * same fingerprint paint the same prompt, so the painting still shows the room.
 */
export const designFingerprint = (design: HearthDesign) =>
  [design.wallpaper, ...HEARTH_SPOTS.flatMap((spot) => design.placed[spot] ?? [])].join("|");

// ── Cook together ──

/** The built-in dishes; the client names each through its own ui.otomeForge.hearth.* keys. */
export const COOK_DISHES = ["omelette", "soup", "pancakes", "dumplings"] as const;
export type CookDish = (typeof COOK_DISHES)[number];

/** A round's five presses, in order. */
export const COOK_STEPS = ["chop", "stir", "season", "flip", "plate"] as const;
export type CookStep = (typeof COOK_STEPS)[number];

/** Each press's target zone, as a share of the track: it shrinks. */
export const COOK_ZONE_WIDTHS: readonly number[] = [0.3, 0.26, 0.22, 0.19, 0.16];
/** How long the marker takes to cross the track once at each press, in seconds: it quickens. */
export const COOK_SWEEP_SECONDS: readonly number[] = [1.7, 1.5, 1.35, 1.2, 1.05];
/** A press not made within this many seconds is a miss, and the round moves on. */
export const COOK_PRESS_SECONDS = 8;

export const COOK_RESULTS = ["burnt", "fine", "delicious"] as const;
export type CookResult = (typeof COOK_RESULTS)[number];
/** The hits a dish needs to come out fine, and delicious. */
export const COOK_HITS = { fine: 2, delicious: 4 } as const;

/** `c-<time base36>-<6 [a-z0-9]>`, as a Claw round's: made by the client when a round starts; a finish sent again names the same one. */
export const COOK_ROUND_ID = /^c-[0-9a-z]{1,12}-[0-9a-z]{6}$/;

export interface CookZone {
  /** Where the zone starts on the track, 0 to 1 − width. */
  start: number;
  width: number;
}

/** The round's target zones, one per press, from its seed (mulberry32, as Kitty Cards deals). */
export function cookZones(seed: number): CookZone[] {
  const next = mulberry32(seed);
  return COOK_ZONE_WIDTHS.map((width) => ({ start: next() * (1 - width), width }));
}

/**
 * Where the marker is on the track (0–1) `seconds` after press `step` began: it starts at the left and goes back and
 * forth. With reduced motion the client may show it in steps; the press is judged by the same place.
 */
export function cookMarker(step: number, seconds: number): number {
  const sweep = COOK_SWEEP_SECONDS[step] ?? COOK_SWEEP_SECONDS.at(-1)!;
  const phase = (Math.max(0, seconds) / sweep) % 2;
  return phase <= 1 ? phase : 2 - phase;
}

/** True when a press with the marker at `position` lands in the zone. */
export const cookHit = (zone: CookZone, position: number) =>
  position >= zone.start && position <= zone.start + zone.width;

/** How the dish came out, from its presses. */
export function cookResult(hits: readonly boolean[]): CookResult {
  const landed = hits.filter(Boolean).length;
  return landed >= COOK_HITS.delicious ? "delicious" : landed >= COOK_HITS.fine ? "fine" : "burnt";
}

export const isCookDish = (value: unknown): value is CookDish =>
  typeof value === "string" && (COOK_DISHES as readonly string[]).includes(value);

/** POST /runs/:run/hearth/cook: who she cooked with, what, and whether each press landed (COOK_STEPS.length of them). */
export interface CookFinishInput {
  gameId: string;
  li: LiId;
  dish: CookDish;
  hits: boolean[];
}

/** One finished round as `state.hearth.cook.rounds` keeps it: answered again on a replay. */
export interface CookRound {
  id: string;
  li: LiId;
  at: string;
  dish: CookDish;
  /** How many presses landed. */
  hits: number;
  result: CookResult;
  paid: { starlight: number; affection: number };
  /** The daily cap took some of what the round would have paid. */
  capped: boolean;
}

/** What POST .../hearth/cook answers, the same again for a round already paid (`replay`). */
export interface CookFinishResult {
  result: CookResult;
  grants: ActivityGrant[];
  capped: boolean;
  replay: boolean;
  /** The wallet after the round. */
  starlight: number;
}

// ── Spend time ──

/** What she asks for when she spends time with him at home: Relax, Talk, Get close. */
export const HEARTH_MOODS = ["relax", "talk", "close"] as const;
export type HearthMood = (typeof HEARTH_MOODS)[number];

export const isHearthMood = (value: unknown): value is HearthMood =>
  typeof value === "string" && (HEARTH_MOODS as readonly string[]).includes(value);

/**
 * The chapter key of the `n`th home scene, with this love interest: a Character Story (`story-`) with no item behind
 * it, made when she spends time with him at home (S/hearth/hearth.ts startVisit).
 */
export const homeSceneKey = (li: LiId, n: number) => `story-home-${li}-${n}`;

const HOME_SCENE = /^story-home-(li-[a-z0-9-]+)-([1-9]\d{0,5})$/;

/** The love interest and number a home scene's key names, or null for any other chapter. */
export function homeSceneOf(key: string): { li: LiId; n: number } | null {
  const match = HOME_SCENE.exec(key);
  return match ? { li: match[1]!, n: Number(match[2]) } : null;
}

// ── Letters ──

/** The letters the state keeps, newest last; an older one goes, with its drawing. */
export const HEARTH_LETTERS_KEPT = 60;
/** What the letter's prompt asks for, in words. */
export const LETTER_WORDS = { min: 60, max: 140 } as const;
/** Characters a stored letter may hold (scripts written without spaces are not bounded by the word count). */
export const LETTER_TEXT_MAX = 2400;
/** Characters a drawing's tags may hold. */
export const DRAWING_TAGS_MAX = 400;

/** `l-<local day>`: a letter's id; there is at most one a day. */
export const letterId = (day: string) => `l-${day}`;
export const LETTER_ID = /^l-\d{4}-\d{2}-\d{2}$/;

/**
 * A letter a guest left at her home. One that waits has no `text` yet: it is written when it is opened. `drawing` is
 * what he drew with it (images on only): English tags, and its paint once she asked for it.
 */
export interface HearthLetter {
  id: string;
  li: LiId;
  /** The local day it was left, "YYYY-MM-DD". */
  day: string;
  text?: string;
  /** When it was opened (an ISO time). */
  opened?: string;
  drawing?: { tags: string; art?: Paint };
}

/** A letter as the client sees it: a drawing without its English tags, its paint null until she asks for it. */
export type HearthLetterView = Omit<HearthLetter, "drawing"> & { drawing?: { art: Paint | null } };

// ── The state and the wire shapes ──

/** `state.hearth`; absent until something of the Hearth is saved (defaultHearth). */
export interface HearthState extends HearthDesign {
  /** The ids of the pieces bought in the Shop, in the order bought. The starter set is not among them. */
  owned: string[];
  /** Who is at home with her, when she chose; else the first guest in cast order. */
  guest?: LiId;
  /** The painted room, and the fingerprint (designFingerprint) of the design it shows. */
  art?: Paint & { design?: string };
  /** The opened letters, oldest first (HEARTH_LETTERS_KEPT at most). */
  letters: HearthLetter[];
  /** Each guest's newest finished Cook together rounds, kept as Kitty Cards' games are. */
  cook: { rounds: CookRound[] };
  /** How many home scenes she has started. */
  visits: number;
}

export const defaultHearth = (): HearthState => ({
  ...starterDesign(),
  owned: [],
  letters: [],
  cook: { rounds: [] },
  visits: 0,
});

/** A guest as the Hearth lists him: `held` while his grievance with her stands, when nothing at home is done with him. */
export interface HearthGuestView {
  li: LiId;
  held?: true;
}

/** The painted room as the client sees it: `current` while it shows the room as it is decorated now. */
export type HearthArtView = Paint & { current: boolean };

/** A home scene started and not read to its end yet. */
export interface HearthSceneView {
  key: string;
  li: LiId;
  mood: HearthMood;
}

/** GET /runs/:run/hearth. */
export interface HearthView {
  /** False until a love interest stands at HEARTH_UNLOCK_LEVEL: nothing below is offered yet. */
  unlocked: boolean;
  /** The story has ended: the Hearth only opens to look at. */
  ended: boolean;
  starlight: number;
  /** The world has an image connection: the room and a letter's drawing can be painted. */
  images: boolean;
  /** Every guest, in cast order. */
  guests: HearthGuestView[];
  /** Who is at home: her choice while he is a guest she can be with, else the first such guest; null for none. */
  guest: LiId | null;
  /** The guest at home as Home stands him up: his worn look and its ready faces, each with its cut-out once made. */
  look: HomeLook | null;
  faces: HomeView["faces"];
  /**
   * Whether a rupture stands between her and the guest at home, and his cold lines for it (Home's, as GET /play gives
   * them; none until his pack is written): Cook together then has him say one of them once, and nothing else. False
   * and none with nobody at home.
   */
  rupture: boolean;
  cold: string[];
  design: HearthDesign;
  /** Every piece she owns: the starter set, then what she bought, in the order bought. */
  pieces: HomePiece[];
  /** The painted room, or null before its first paint. */
  art: HearthArtView | null;
  /** Today's letter while it waits unopened, and the opened ones, newest first. */
  letters: { waiting: HearthLetterView | null; kept: HearthLetterView[] };
  /** Today's capped earnings, as the Dates hub shows them: Cook together pays within them. */
  cook: {
    starlight: { earned: number; cap: number };
    affection: { earned: Record<LiId, number>; cap: number };
  };
  /** The home scenes started and not read to their end, oldest first. */
  scenes: HearthSceneView[];
}

/**
 * POST /runs/:run/hearth/design: the whole design (Decorate's Save) or none of it (a guest change, which leaves the
 * stored design as it is), and who is at home (absent: as it was; null: the first guest).
 */
export interface HearthDesignInput extends Partial<HearthDesign> {
  guest?: LiId | null;
}

/** POST /runs/:run/hearth/visit {li, mood}: the scene's chapter key; `resumed` for one already started with him. */
export interface HearthVisitResult {
  key: string;
  resumed: boolean;
}

/** A banner's piece on the Shop's shelf. */
export interface ShopHomeView extends HomePiece {
  price: number;
  /** Bought: it is sold, and hers to place. */
  owned: boolean;
}
