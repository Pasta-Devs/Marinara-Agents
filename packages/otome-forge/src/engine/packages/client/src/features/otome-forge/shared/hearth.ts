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
// - Cook together is a mini-game that calls no model: five steps (COOK_STEPS), each a little game of its own (#2722:
//   chop, stir, season, cook and plate), each one hit or miss. A round's targets are a pure function of its seed
//   (cookPlan) and each step is judged by the pure rules below from what she did and when; the client plays it and
//   the server pays it from its hits (S/minigames/cook.ts), as it pays Kitty Cards.
// - A home scene is a one-scene Character Story with no item behind it, `story-home-<li>-<n>`, made with no model call
//   when she spends time with him (S/items/character-story.ts homeStoryChapter).
// - At most one letter a local day waits at home, written by one model call when it is opened and kept to reread; with
//   images on it may come with a drawing, painted only on a tap.
import { mulberry32 } from "../lib/claw-physics";
import type { ActivityGrant, CookLines, HomeLook, HomeView, LiId, Paint } from "./api-types";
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

/**
 * A round's five steps, in order (#2722: "flip" became "cook", since soup and dumplings are not flipped). Each is one
 * hit or miss, so a round is still `hits`, one boolean per step.
 */
export const COOK_STEPS = ["chop", "stir", "season", "cook", "plate"] as const;
export type CookStep = (typeof COOK_STEPS)[number];

/**
 * A step she has not begun within this many seconds is a miss ("too slow"), and the round moves on: the first chop,
 * the first stir, the pour and the cook press. Plate's drop has COOK_PLATE_SECONDS.
 */
export const COOK_PRESS_SECONDS = 8;

/** Chop: this many chops (seeded, inclusive), all within COOK_CHOP_SECONDS of the first. */
export const COOK_CHOPS = { min: 8, max: 12 } as const;
export const COOK_CHOP_SECONDS = 4;
/** Stir: this many full turns round the pot (seeded, inclusive), within COOK_STIR_SECONDS of the first movement. */
export const COOK_TURNS = { min: 2, max: 3 } as const;
export const COOK_STIR_SECONDS = 6;
/** Season: the pour fills the meter from empty to full in this many seconds; letting go inside the band hits. */
export const COOK_POUR_SECONDS = 2.4;
export const COOK_BAND_WIDTH = 0.18;
/** Cook: the press of the first game (#2542), at the zone and pace it had in fourth place. */
export const COOK_ZONE_WIDTH = 0.19;
export const COOK_SWEEP_SECONDS = 1.2;
/** Plate: the plate is this wide a share of the counter and crosses it once in a seeded time (seconds). */
export const COOK_PLATE_WIDTH = 0.24;
export const COOK_PLATE_SWEEP = { min: 1.6, max: 2.4 } as const;
/** Plate: the dish must be down within this many seconds; it starts in the pan, here along the counter. */
export const COOK_PLATE_SECONDS = 10;
export const COOK_PAN_AT = 0.08;

export const COOK_RESULTS = ["burnt", "fine", "delicious"] as const;
export type CookResult = (typeof COOK_RESULTS)[number];
/** The hits a dish needs to come out fine, and delicious. */
export const COOK_HITS = { fine: 2, delicious: 4 } as const;

/** `c-<time base36>-<6 [a-z0-9]>`, as a Claw round's: made by the client when a round starts; a finish sent again names the same one. */
export const COOK_ROUND_ID = /^c-[0-9a-z]{1,12}-[0-9a-z]{6}$/;

export interface CookZone {
  /** Where the zone starts on its track or meter, 0 to 1 − width. */
  start: number;
  width: number;
}

/** A round's targets, from its seed: the same seed plays the same round. */
export interface CookPlan {
  /** Chop: how many chops. */
  chops: number;
  /** Stir: how many full turns. */
  turns: number;
  /** Season: where on the meter the pour must stop. */
  band: CookZone;
  /** Cook: the bright zone on the track. */
  zone: CookZone;
  /** Plate: how long the plate takes to cross the counter once, and where it stands still under reduced motion. */
  plate: { sweep: number; rest: number };
}

/** The round's targets (mulberry32, as Kitty Cards deals). */
export function cookPlan(seed: number): CookPlan {
  const next = mulberry32(seed);
  const between = (min: number, max: number) => min + next() * (max - min);
  const count = ({ min, max }: { min: number; max: number }) => min + Math.floor(next() * (max - min + 1));
  return {
    chops: count(COOK_CHOPS),
    turns: count(COOK_TURNS),
    band: { start: between(0.35, 0.7), width: COOK_BAND_WIDTH },
    zone: { start: between(0, 1 - COOK_ZONE_WIDTH), width: COOK_ZONE_WIDTH },
    // Under reduced motion the plate stands well away from the pan, so the dish has to be carried to it.
    plate: { sweep: between(COOK_PLATE_SWEEP.min, COOK_PLATE_SWEEP.max), rest: between(0.55, 0.85) },
  };
}

/**
 * Where a marker is on its track (0–1) `seconds` after it set off, crossing it once every `sweep` seconds: it starts
 * at the start and goes back and forth. With reduced motion the client may show it in steps; a press is judged by
 * the same place.
 */
export function cookMarker(seconds: number, sweep = COOK_SWEEP_SECONDS): number {
  const phase = (Math.max(0, seconds) / sweep) % 2;
  return phase <= 1 ? phase : 2 - phase;
}

/** True when a press with the marker at `position` (or a pour stopped at that level) lands in the zone. */
export const cookHit = (zone: CookZone, position: number) =>
  position >= zone.start && position <= zone.start + zone.width;

/** Chop: true once `chops` reach the plan's within COOK_CHOP_SECONDS of the first (`seconds` since it). */
export const chopHit = (plan: Pick<CookPlan, "chops">, chops: number, seconds: number) =>
  chops >= plan.chops && seconds <= COOK_CHOP_SECONDS;

const TURN = 2 * Math.PI;

/**
 * Stir: how far the pointer turned round the pot's centre between two angles (radians, Math.atan2's), the short way
 * round, in (−π, π]: crossing from just under π to just over −π is a small step, never a whole turn back.
 */
export function stirDelta(from: number, to: number): number {
  const delta = (to - from) % TURN;
  return delta > Math.PI ? delta - TURN : delta <= -Math.PI ? delta + TURN : delta;
}

/** Stir: the full turns in `total` radians stirred, one way; turning back takes turns away. */
export const stirTurns = (total: number) => Math.abs(total) / TURN;

/** Stir: true once the turns reach the plan's within COOK_STIR_SECONDS of the first movement. */
export const stirHit = (plan: Pick<CookPlan, "turns">, total: number, seconds: number) =>
  // A turn of four keyed quarters adds up to 2π give or take a rounding error.
  stirTurns(total) >= plan.turns - 1e-9 && seconds <= COOK_STIR_SECONDS;

/** Stir by keyboard: the arrow keys clockwise round the pot from the right, a quarter apart (screen axes: y grows down). */
export const STIR_KEYS = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"] as const;

/** Stir by keyboard: an arrow key's place round the pot (radians, as Math.atan2 measures), or null for another key. */
export function stirKeyAngle(key: string): number | null {
  const at = (STIR_KEYS as readonly string[]).indexOf(key);
  return at < 0 ? null : (at * Math.PI) / 2;
}

/**
 * Stir by keyboard: the turn `key` adds after `last` (null before the first): a quarter either way when it is the
 * next arrow round the circle, else none (the first key, the same key again, or the opposite one).
 */
export function stirKeyTurn(last: string | null, key: string): number {
  const from = last === null ? null : stirKeyAngle(last);
  const to = stirKeyAngle(key);
  if (from === null || to === null) return 0;
  const delta = stirDelta(from, to);
  return Math.abs(Math.abs(delta) - Math.PI / 2) < 1e-9 ? delta : 0;
}

/** Season: the meter's level (0–1) `seconds` into the pour; it stops full. */
export const pourLevel = (seconds: number) => Math.min(1, Math.max(0, seconds) / COOK_POUR_SECONDS);

/** Season: how a pour stopped at `level` went: under the band, in it, or over it. */
export const pourVerdict = (band: CookZone, level: number): "little" | "hit" | "much" =>
  level < band.start ? "little" : level > band.start + band.width ? "much" : "hit";

/**
 * Plate: where the plate's middle is on the counter (0–1) `seconds` into the step: it slides from end to end and
 * back, or, `still` (reduced motion), stands at its resting place.
 */
export function platePlace(plate: CookPlan["plate"], seconds: number, still: boolean): number {
  if (still) return plate.rest;
  return COOK_PLATE_WIDTH / 2 + cookMarker(seconds, plate.sweep) * (1 - COOK_PLATE_WIDTH);
}

/** Plate: true when the dish, put down at `at` along the counter with the plate's middle at `place`, is on the plate. */
export const plateHit = (place: number, at: number) => Math.abs(at - place) <= COOK_PLATE_WIDTH / 2;

/** How the dish came out, from its steps. */
export function cookResult(hits: readonly boolean[]): CookResult {
  const landed = hits.filter(Boolean).length;
  return landed >= COOK_HITS.delicious ? "delicious" : landed >= COOK_HITS.fine ? "fine" : "burnt";
}

export const isCookDish = (value: unknown): value is CookDish =>
  typeof value === "string" && (COOK_DISHES as readonly string[]).includes(value);

/** POST /runs/:run/hearth/cook: who she cooked with, what, and whether each step went right (COOK_STEPS.length of them). */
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
  /** How many steps went right. */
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
  /**
   * #2722: the guest's own Cook together lines (his fixed pack's, written ahead with it, or for an older pack by the job
   * GET /hearth queues); absent until they are written and during a rupture, when the game says the catalog's or a
   * cold line.
   */
  cookLines?: CookLines;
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
