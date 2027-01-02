// Otome Hearth: the `${R}:state` document (Starlight and each love interest's points and stage), and the RunView
// Later features add their own fields here, each with a default, so older states keep reading: `home`,
// `pity`, `owned`, `selector` and `pulls` (S/wish/pull.ts writes them, in the same write as the Starlight they cost).
// Each love interest's `tellsLearned`, the plush shelf (`owned.plush`), each love interest's newest Claw Machine
// rounds (`claw.rounds`) and the newest paid Read Him sets (`readHim.paid`).
// The period tracker and caring messages never reach a server document.
// #1945: each love interest's notebook (`known`, what they know about the protagonist) and the newest paid
// Read Me sets (`readMe.paid`), written in the same write.
// #2128: the Shop's gifts and figurines (`owned.gifts`, `owned.figurines`) and the newest purchases by request
// id (`purchases`), written in the same write as the Starlight they cost (S/routes/shop.ts).
// #2151: the newest paid Tarot night readings (`tarot.paid`), written in the same write as their pay.
// #2155: each love interest's big moment of each story arc his side may retell (`hisSide`, S/story/his-side.ts),
// written in the same write as the read that made it.
// #2127: Your thoughts… waiting for the next main chapter (`thoughts`, S/routes/home.ts writes them and
// S/story/chapters.ts lets them go); a damaged or too long one reads as none.
// The items won from Wish not looked at yet (`owned.unseen`, S/wish/pull.ts adds them in the pull's write,
// S/routes/items.ts `seen` lets one go); the RunView counts them by where they are kept, for the dock's dots.
// Each love interest's newest Kitty Cards games (`kitty.rounds`), kept as the Claw's rounds are.
// #2504: each love interest's notes from his Messages thread (`notes`, S/phone/chat.ts keepNotes), absent while none.
// `gated`, set at setup (S/routes/runs.ts): the story's Wish and Games start locked in the menu (runLocks).
// #2542: her own home (`hearth`, SH/hearth.ts, S/hearth/hearth.ts): its design, the pieces bought, the painted room,
// the letters opened, the newest Cook together rounds and the home scenes started. Absent until something of it is
// saved, so a state without it reads exactly as before; each part of a damaged one takes its default on its own.
// Pinball (`pinball`, SH/pinball.ts): each love interest's newest games (kept as the Claw's rounds are), the
// best scores, kept beyond them, and the painted table. Absent until a game or a paint, as `hearth` is.
// #2673: `ledgers.promises`, the promises and plans chapter summaries record
// (S/memory/memory.ts), each open, kept or broken. Bounded like the other ledgers, but the oldest closed ones go before
// any open one (keepPromises); a state saved before it reads them as [].
// #2933: the dates she planned herself, per local week (`plannedWeekly`, S/minigames/date-night.ts), absent until she
// plans one; a damaged one starts over.
import { forgeStoryExpressionCast, forgeStoryExpressionsOn } from "@forge-kit/story-expressions-server.mjs";
import { z, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import type {
  AlbumCg,
  ChapterProgress,
  Child,
  Favorite,
  Grievance,
  HomeState,
  Ledgers,
  LiState,
  Player,
  PlayerThoughts,
  RunState,
  RunFriendView,
  RunLiView,
  RunView,
  ShopPurchaseRecord,
  TimelineEntry,
  Unit,
  WishPullRecord,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { FIRST_STAGE, LAST_STAGE, affectionLevel } from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { bondRankAt, bondStoriesPlayed } from "../../../../../client/src/features/otome-forge/shared/bond.js";
import {
  CLAW_MAX_CATCHES,
  CLAW_ROUNDS_KEPT,
  CLAW_ROUND_ID,
  isPlushSeries,
  plushLi,
  type ClawRound,
} from "../../../../../client/src/features/otome-forge/shared/claw.js";
import {
  KITTY_POINTS_MAX,
  KITTY_ROUND_ID,
  type KittyRound,
} from "../../../../../client/src/features/otome-forge/shared/kitty.js";
import {
  PINBALL_ROUND_ID,
  PINBALL_SCORE_MAX,
  type PinballRound,
  type PinballState,
} from "../../../../../client/src/features/otome-forge/shared/pinball.js";
import {
  READ_HIM_PAID_KEPT,
  READ_HIM_SET_ID,
  type ReadHimPaid,
} from "../../../../../client/src/features/otome-forge/shared/read-him.js";
import {
  NOTEBOOK_CATEGORIES,
  NOTEBOOK_MAX,
  READ_ME_PAID_KEPT,
  READ_ME_SET_ID,
  READ_ME_VERDICTS,
  READ_ME_WORDS_MAX,
  type NotebookEntry,
  type ReadMePaid,
} from "../../../../../client/src/features/otome-forge/shared/read-me.js";
import {
  TAROT_PAID_KEPT,
  TAROT_READING_ID,
  type TarotPaid,
} from "../../../../../client/src/features/otome-forge/shared/tarot.js";
import {
  STARTING_STARLIGHT,
  TENSION_MAX,
  TENSION_MIN,
  TRUST_MAX,
  TRUST_MIN,
  BOND_MAX_LEVEL,
  MIN_LEVEL,
  affectionProgressOf,
  prestigeOf,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import { isEngineArt } from "../../../../../client/src/features/otome-forge/shared/engine-art.js";
import { FACES, type Face } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import {
  COOK_DISHES,
  COOK_RESULTS,
  COOK_ROUND_ID,
  COOK_STEPS,
  DRAWING_TAGS_MAX,
  HEARTH_LETTERS_KEPT,
  HEARTH_SPOTS,
  LETTER_ID,
  LETTER_TEXT_MAX,
  bannerOfPiece,
  isPieceId,
  starterDesign,
  type CookRound,
  type HearthLetter,
  type HearthState,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { isGiftId } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { THOUGHTS_MAX } from "../../../../../client/src/features/otome-forge/shared/home.js";
import {
  BANNER_KINDS,
  FOUR_STAR_EVERY,
  HARD_PITY,
  isItemId,
  unseenCounts,
  type BannerKind,
  type PityCounter,
} from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { LIS_MAX } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import {
  friendLevelOf,
  friendProgressOf,
  isChildAge,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import {
  arcId,
  isChapterKey,
  isLiId,
  mainChapterKey,
  mainChapterNumber,
  playerId,
  stateId,
  unitId,
  worldId,
} from "../ids.js";
import { EDITS_PER_LI, JournalSetting, SavedRelationshipEdit } from "../memory/relationships.js";
import { HIS_NOTE_MAX, HIS_NOTES_KEPT } from "../phone/replies.js";
import { readChapterDelta } from "../state/relationship.js";
import type { OtomeStore } from "../store.js";
import { PaintSchema, field, readFields, validItems, wornLookUrl } from "./common.js";
import { normalizePlayer, toPlayerView } from "./player.js";
import { ARCS_MAX, normalizeArc } from "./story-arc.js";
import { HisSideNoteSchema } from "./story.js";
import { hasTastes, normalizeUnit } from "./unit.js";
import { PhoneDailySchema, normalizeWorld, toWorldView } from "./world.js";

export { FIRST_STAGE, LAST_STAGE };

const TEXT_MAX = 600;
const LIST_MAX = 200;
const LEDGER_MAX = 300;
/** Rolls off only Snapshot and couple lines (keepTimeline): every stage and first stays. */
const TIMELINE_MAX = 500;
// ponytail: the 301st favourite drops the oldest, and the 501st CG seen drops the oldest from the Album (the state is
// rewritten on every read, so these lists stay bounded). Ceiling: 300 starred lines, 500 CGs (about 200 chapters).
// Upgrade path: favourites and the Album's CGs in documents of their own, or a refusal with Unstar in the Album.
const FAVORITES_MAX = 300;
const ALBUM_MAX = 500;
/** Pulls remembered for a retried request id (S/wish/pull.ts). */
const PULLS_MAX = 20;
/** Shop purchases remembered for a retried request id (S/routes/shop.ts). */
const PURCHASES_MAX = 20;
/** Tells are 3–5 per bible; the room covers a hand-edited one. */
const TELLS_MAX = 20;

const wholeNumber = (value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;

const short = (max = TEXT_MAX) => z.string().max(max);

const GrievanceSchema: ZodType<Grievance> = z.object({
  id: short(80),
  li: z.string(),
  by: z.enum(["li", "protagonist"]),
  text: short(),
  severity: z.enum(["minor", "major", "rupture"]),
  opened: short(120),
  status: z.enum(["open", "addressed", "forgiven", "festering"]),
  // #2156: the chapter whose resolve closed it (see Grievance in api-types).
  closedBy: z.string().max(160).optional(),
});

const DisclosureSchema = z.object({ text: short(), at: z.string(), ref: short(120) });
const ThoughtsSchema: ZodType<PlayerThoughts> = z.object({ text: z.string().min(1).max(THOUGHTS_MAX), at: short(40) });

const RelationshipLineSchema = z.object({ key: short(120), li: z.string(), line: short() });
const ConflictSchema: ZodType<Ledgers["conflicts"][number]> = z.object({
  id: short(80),
  li: z.string(),
  type: short(80),
  status: z.enum(["open", "resolved"]),
  chapter: z.number().int().min(0),
  key: short(120).optional(),
});
type PromiseRow = Ledgers["promises"][number];
const PromiseFields = z.object({
  id: z.string().regex(/^p[1-9]\d{0,8}$/),
  li: z.string(),
  line: short(),
  key: short(120),
  chapter: z.number().int().min(0),
  status: z.enum(["open", "kept", "broken"]),
});
// A malformed journal correction must not discard the promise or notebook entry it belongs to.
const PromiseSchema: ZodType<PromiseRow> = z.union([PromiseFields.extend({ journal: JournalSetting }), PromiseFields]);
const TimelineSchema: ZodType<TimelineEntry> = z.object({
  at: z.string(),
  li: z.string(),
  kind: short(60),
  text: short(),
  ref: short(200).optional(),
});
const FavoriteSchema: ZodType<Favorite> = z.object({
  at: z.string(),
  li: z.string().optional(),
  text: short(2000),
  ref: short(200),
  voiced: short(4000).optional(),
});

const AlbumCgSchema: ZodType<AlbumCg> = z.object({
  key: short(200),
  url: z.string().max(2000),
  ref: short(200),
  at: z.string(),
  li: z.string().optional(),
  film: z.object({ url: z.string().max(2000), seconds: z.number().positive() }).optional(),
});

const ClawPlayerSchema = z.enum(["me", "partner"]);
const ClawCheatSchema = z.enum(["steady", "nudge", "extra", "freeze", "calculate"]);
const ClawRoundSchema: ZodType<ClawRound> = z.object({
  id: z.string().regex(CLAW_ROUND_ID),
  li: z.string(),
  name: short(200),
  at: z.string(),
  first: ClawPlayerSchema,
  caught: z.array(z.object({ prize: short(100), by: ClawPlayerSchema })).max(CLAW_MAX_CATCHES),
  cheat: ClawCheatSchema.nullable(),
  paid: z.object({ starlight: z.number().int().min(0), affection: z.number().int().min(0) }),
  capped: z.boolean(),
  newPlush: z.array(short(100)).max(CLAW_MAX_CATCHES),
  firstPlush: z.boolean(),
  line: short(300).optional(),
});
const KittyPointsSchema = z.number().int().min(0).max(KITTY_POINTS_MAX);
/** His cheat moment in a finished Kitty Cards game (SH/kitty.ts KittyCheat); the finish route checks the same shape. */
export const KittyCheatSchema = z.object({ kind: ClawCheatSchema, caught: z.boolean() });
const KittyRoundSchema: ZodType<KittyRound> = z.object({
  id: z.string().regex(KITTY_ROUND_ID),
  li: z.string(),
  name: short(200),
  at: z.string(),
  first: ClawPlayerSchema,
  result: z.enum(["win", "lose", "draw"]),
  me: KittyPointsSchema,
  partner: KittyPointsSchema,
  cheat: KittyCheatSchema.nullable(),
  paid: z.object({ starlight: z.number().int().min(0), affection: z.number().int().min(0) }),
  capped: z.boolean(),
});
const PinballScoreSchema = z.number().int().min(0).max(PINBALL_SCORE_MAX);
const PinballRoundSchema: ZodType<PinballRound> = z.object({
  id: z.string().regex(PINBALL_ROUND_ID),
  li: z.string(),
  name: short(200),
  at: z.string(),
  me: PinballScoreSchema,
  partner: PinballScoreSchema,
  paid: z.object({ starlight: z.number().int().min(0), affection: z.number().int().min(0) }),
  capped: z.boolean(),
});
const ReadHimPaidSchema: ZodType<ReadHimPaid> = z.object({
  setId: z.string().regex(READ_HIM_SET_ID),
  li: z.string(),
  starlight: z.number().int().min(0),
  affection: z.number().int().min(0),
});
const ReadMePaidSchema: ZodType<ReadMePaid> = z.object({
  setId: z.string().regex(READ_ME_SET_ID),
  li: z.string(),
  starlight: z.number().int().min(0),
  affection: z.number().int().min(0),
});
const TarotPaidSchema: ZodType<TarotPaid> = z.object({
  id: z.string().regex(TAROT_READING_ID),
  li: z.string(),
  starlight: z.number().int().min(0),
  affection: z.number().int().min(0),
});
const CookRoundSchema: ZodType<CookRound> = z.object({
  id: z.string().regex(COOK_ROUND_ID),
  li: z.string(),
  at: z.string(),
  dish: z.enum(COOK_DISHES),
  hits: z.number().int().min(0).max(COOK_STEPS.length),
  result: z.enum(COOK_RESULTS),
  paid: z.object({ starlight: z.number().int().min(0), affection: z.number().int().min(0) }),
  capped: z.boolean(),
});
/** #2542: an opened letter; one that never got its text is no letter. */
const HearthLetterSchema: ZodType<HearthLetter> = z.object({
  id: z.string().regex(LETTER_ID),
  li: z.string(),
  day: z.string().max(10),
  text: z.string().min(1).max(LETTER_TEXT_MAX),
  opened: z.string().max(40).optional(),
  drawing: z.object({ tags: short(DRAWING_TAGS_MAX), art: PaintSchema.optional() }).optional(),
});
const HearthArtSchema = PaintSchema.and(z.object({ design: z.string().max(800).optional() }));
/** One notebook entry (SH/read-me.ts); one damaged entry is dropped, never the notebook. */
const NotebookFields = z.object({
  id: short(120),
  category: z.enum(NOTEBOOK_CATEGORIES),
  text: short(300),
  verdict: z.enum(READ_ME_VERDICTS),
  words: short(READ_ME_WORDS_MAX).optional(),
  at: z.string(),
});
export const NotebookEntrySchema: ZodType<NotebookEntry> = z.union([
  NotebookFields.extend({ journal: JournalSetting }),
  NotebookFields,
]);

/** A plush id the shelf can hold: a series plush, or `li:<li id>`. */
const isPlushId = (id: string) => isPlushSeries(id) || isLiId(plushLi(id));

/** The learned tells as distinct indexes, in the order they were learned. */
function normalizeTells(value: unknown): number[] {
  const tells: number[] = [];
  for (const index of validItems(
    z
      .number()
      .int()
      .min(0)
      .max(TELLS_MAX - 1),
    value,
  )) {
    if (!tells.includes(index)) tells.push(index);
  }
  return tells.slice(0, TELLS_MAX);
}

/**
 * Learned tells, as indexes into the mask tells `before` an edit, now as indexes into the tells `after` it. A tell the
 * edit removed or reworded is no longer one the protagonist read, so it is dropped.
 */
export function remapLearnedTells(
  learned: readonly number[],
  before: readonly string[],
  after: readonly string[],
): number[] {
  const remapped: number[] = [];
  for (const index of learned) {
    const tell = before[index];
    const next = tell === undefined ? -1 : after.indexOf(tell);
    if (next >= 0 && !remapped.includes(next)) remapped.push(next);
  }
  return remapped;
}

/** A love interest's state with every field defaulted (trust and tension 0, no grievances, never led). */
export const defaultLiState = (): LiState => ({
  points: 0,
  stage: FIRST_STAGE,
  trust: 0,
  tension: 0,
  chapterDelta: {},
  grievances: [],
  rupture: null,
  grievanceArc: null,
  upset: null,
  asked: null,
  disclosures: [],
  revealed: [],
  lastLead: null,
  angst: [],
  firsts: {},
  firstKiss: null,
  firstTime: null,
  firstConfession: null,
  wedding: null,
  tellsLearned: [],
  known: [],
  hisSide: [],
});

/** The longest romantic-first sentence kept (LiState.firstKiss and the rest). */
export const FIRST_SENTENCE_MAX = 400;

/**
 * #2504: one of his notes; a damaged one is dropped on its own. A note is cut to HIS_NOTE_MAX characters (code points),
 * which zod counts as up to twice as many (UTF-16), so an emoji-laden note is never dropped.
 */
const HisNoteSchema = z.object({ text: short(HIS_NOTE_MAX * 2), at: z.string().max(40) });

/** #3227: the longest child's name kept, and the most children a love interest's state holds. */
export const CHILD_NAME_MAX = 80;
export const CHILDREN_MAX = 40;
const ChildSchema: ZodType<Child> = z.object({
  name: z.string().min(1).max(CHILD_NAME_MAX),
  line: z.string().max(FIRST_SENTENCE_MAX),
});

const fingerprint = z.string().regex(/^[A-Za-z0-9_-]{22}$/u);
const LearnedSchema = z.object({
  fact: fingerprint,
  proof: fingerprint,
  via: z.enum(["told", "learned"]),
  ref: short(256),
  at: z.string().min(1).max(40),
});

function normalizeLiState(raw: unknown): LiState {
  const learned = keepNewest(validItems(LearnedSchema, field(raw, "learned")), LIST_MAX);
  // #2504: his notes stay absent while he has none, so a state without them reads exactly as before.
  const notes = keepNewest(validItems(HisNoteSchema, field(raw, "notes")), HIS_NOTES_KEPT);
  const children = keepNewest(validItems(ChildSchema, field(raw, "children")), CHILDREN_MAX);
  const liState = readFields<Omit<LiState, "notes" | "learned" | "children">>(
    {
      points: (value) => wholeNumber(value, 0, 0),
      stage: (value) => wholeNumber(value, FIRST_STAGE, FIRST_STAGE, LAST_STAGE),
      trust: (value) => wholeNumber(value, 0, TRUST_MIN, TRUST_MAX),
      tension: (value) => wholeNumber(value, 0, TENSION_MIN, TENSION_MAX),
      chapterDelta: readChapterDelta,
      grievances: (value) => validItems(GrievanceSchema, value, LIST_MAX),
      // #2156: a rupture without `space` (saved before it) has its space waived.
      rupture: z
        .object({
          grievanceId: short(80),
          since: z.string(),
          space: z.number().int().min(0).optional(),
          // #2458: the friend who talked to him for her (the rank-5 Wingman); they appear in his repair.
          helper: z.string().max(80).optional(),
        })
        .nullable(),
      grievanceArc: z.number().int().min(0).nullable(),
      upset: z.object({ since: z.string().max(40) }).nullable(),
      asked: z.string().max(40).nullable(),
      disclosures: (value) => validItems(DisclosureSchema, value, LIST_MAX),
      revealed: (value) => validItems(short(80), value, LIST_MAX),
      lastLead: z.number().int().min(0).nullable(),
      angst: (value) => validItems(short(80), value, LIST_MAX),
      firsts: z.record(z.string(), z.string()),
      firstKiss: z.string().max(FIRST_SENTENCE_MAX).nullable(),
      firstTime: z.string().max(FIRST_SENTENCE_MAX).nullable(),
      firstConfession: z.string().max(FIRST_SENTENCE_MAX).nullable(),
      wedding: z.string().max(FIRST_SENTENCE_MAX).nullable(),
      tellsLearned: normalizeTells,
      known: (value) => keepNewest(validItems(NotebookEntrySchema, value), NOTEBOOK_MAX),
      hisSide: (value) => keepNewest(validItems(HisSideNoteSchema, value), ARCS_MAX + 1),
    },
    defaultLiState,
    isRecord(raw) ? raw : undefined,
  );
  return {
    ...liState,
    ...(notes.length ? { notes } : {}),
    ...(learned.length ? { learned } : {}),
    ...(children.length ? { children } : {}),
  };
}

const defaultLedgers = (): Ledgers => ({ relationship: [], conflicts: [], offscreen: [], promises: [] });

/**
 * #2673: the promises within LEDGER_MAX: over it the oldest kept or broken ones go first, and an open one only once
 * none of those is left. The newest row is never dropped (a recording appends open ones), so the next id, one past the
 * highest kept (S/memory/memory.ts), is never one used before.
 */
export function keepPromises(rows: readonly PromiseRow[]): PromiseRow[] {
  const extra = rows.length - LEDGER_MAX;
  if (extra <= 0) return [...rows];
  const dropped = new Set(rows.filter((row) => row.status !== "open").slice(0, extra));
  return rows.filter((row) => !dropped.has(row)).slice(extra - dropped.size);
}

const PullRecordSchema: ZodType<WishPullRecord> = z.object({
  id: short(80),
  banner: short(80),
  at: z.string(),
  results: z
    .array(
      z.object({
        item: short(80),
        rarity: z.union([z.literal(3), z.literal(4), z.literal(5)]),
        isNew: z.boolean(),
        refund: z.number().int().min(0),
      }),
    )
    .max(10),
});

const PurchaseRecordSchema: ZodType<ShopPurchaseRecord> = z.object({ id: short(80), what: short(80), at: z.string() });

/** Each banner kind's pity: counts below the 5★ guarantee; a damaged counter starts again from 0. */
function normalizePity(raw: unknown): Record<BannerKind, PityCounter> {
  const pity = {} as Record<BannerKind, PityCounter>;
  for (const kind of BANNER_KINDS) {
    const counter = field(raw, kind);
    pity[kind] = {
      count: wholeNumber(field(counter, "count"), 0, 0, HARD_PITY - 1),
      since4: wholeNumber(field(counter, "since4"), 0, 0, FOUR_STAR_EVERY - 1),
    };
  }
  return pity;
}

/**
 * The owned item ids, each once, in the order won, and when each was won (kept only for an owned id), the plush
 * shelf: plush id → how many, and the Shop's (#2128): gift id → how many, and love interest → when their figurine
 * was bought. Never capped: ownership is never dropped.
 */
function normalizeOwned(raw: unknown): RunState["owned"] {
  const rawItems = field(raw, "items");
  const items = [...new Set((Array.isArray(rawItems) ? rawItems : []).filter(isItemId))];
  const at: Record<string, string> = {};
  for (const id of items) {
    const won = field(field(raw, "at"), id);
    if (typeof won === "string" && won.length <= 40) at[id] = won;
  }
  const plush: Record<string, number> = {};
  const rawPlush = field(raw, "plush");
  if (isRecord(rawPlush)) {
    for (const [id, count] of Object.entries(rawPlush)) {
      const value = wholeNumber(count, 0, 0);
      if (isPlushId(id) && value > 0) plush[id] = value;
    }
  }
  const gifts: RunState["owned"]["gifts"] = {};
  const rawGifts = field(raw, "gifts");
  if (isRecord(rawGifts)) {
    for (const [id, count] of Object.entries(rawGifts)) {
      const value = wholeNumber(count, 0, 0);
      if (isGiftId(id) && value > 0) gifts[id] = value;
    }
  }
  const figurines: RunState["owned"]["figurines"] = {};
  const rawFigurines = field(raw, "figurines");
  if (isRecord(rawFigurines)) {
    for (const [li, bought] of Object.entries(rawFigurines)) {
      if (isLiId(li) && typeof bought === "string" && bought.length <= 40) figurines[li] = bought;
    }
  }
  // Only owned items, each once: a state from before 0.21.0 has none unseen.
  const rawUnseen = field(raw, "unseen");
  const ownedIds = new Set(items);
  const unseen = [...new Set((Array.isArray(rawUnseen) ? rawUnseen : []).filter((id) => ownedIds.has(id)))];
  return { items, at, unseen, plush, gifts, figurines };
}

/** Who Home shows: a love interest of the run, else the first in cast order; him unless the player picked Me. */
function normalizeHome(raw: unknown, lis: RunState["lis"]): HomeState {
  const li = field(raw, "li");
  return {
    li: typeof li === "string" && lis[li] ? li : null,
    show: field(raw, "show") === "me" ? "me" : "him",
  };
}

/**
 * #2542: her home, or undefined while nothing of it is saved. A wallpaper or a placed piece whose id does not read
 * falls back to the starter room's; the pieces bought are never capped or dropped (ownership is never dropped), and
 * who is at home is a love interest of the run. Whether each piece is owned and fits its spot is checked where the
 * design is saved and shown (S/hearth/hearth.ts).
 */
function normalizeHearth(raw: unknown, lis: RunState["lis"]): HearthState | undefined {
  if (!isRecord(raw)) return undefined;
  const starter = starterDesign();
  const placed: HearthState["placed"] = {};
  // A damaged `placed` keeps the starter room; a read one keeps each spot she left empty empty.
  const rawPlaced = isRecord(raw.placed) ? raw.placed : starter.placed;
  for (const spot of HEARTH_SPOTS) {
    const id = rawPlaced[spot];
    if (isPieceId(id)) placed[spot] = id;
  }
  const rawOwned = Array.isArray(raw.owned) ? raw.owned : [];
  const owned = [
    ...new Set(rawOwned.filter((id): id is string => typeof id === "string" && bannerOfPiece(id) !== null)),
  ];
  const art = HearthArtSchema.safeParse(raw.art);
  const guest = raw.guest;
  return {
    wallpaper: isPieceId(raw.wallpaper) ? raw.wallpaper : starter.wallpaper,
    placed,
    owned,
    ...(typeof guest === "string" && lis[guest] ? { guest } : {}),
    ...(art.success ? { art: art.data } : {}),
    letters: keepNewest(validItems(HearthLetterSchema, raw.letters), HEARTH_LETTERS_KEPT),
    cook: { rounds: keepClawRounds(validItems(CookRoundSchema, field(raw.cook, "rounds"))) },
    visits: wholeNumber(raw.visits, 0, 0),
  };
}

/** Pinball, or undefined while nothing of it is saved; a best score of a love interest the run lost is dropped. */
function normalizePinball(raw: unknown, lis: RunState["lis"]): PinballState | undefined {
  if (!isRecord(raw)) return undefined;
  const score = (value: unknown) => {
    const parsed = PinballScoreSchema.safeParse(value);
    return parsed.success ? parsed.data : 0;
  };
  const best = isRecord(raw.best) ? raw.best : {};
  const bestLis = isRecord(best.lis) ? best.lis : {};
  const table = PaintSchema.safeParse(raw.table);
  return {
    rounds: keepClawRounds(validItems(PinballRoundSchema, raw.rounds)),
    best: {
      me: score(best.me),
      lis: Object.fromEntries(
        Object.keys(bestLis)
          .filter((li) => lis[li])
          .map((li) => [li, score(bestLis[li])]),
      ),
    },
    ...(table.success ? { table: table.data } : {}),
  };
}

/** #2459: a moment's record ({at}), or null. */
const stamp = (value: unknown): { at: string } | null =>
  isRecord(value) && typeof value.at === "string" ? { at: clipText(value.at, 40) } : null;

/** Your thoughts… waiting (#2127), or null: none, a damaged one, or one longer than the player may write. */
function normalizeThoughts(raw: unknown): PlayerThoughts | null {
  const parsed = ThoughtsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function normalizeState(data: unknown): RunState {
  const lis: RunState["lis"] = {};
  const rawLis = field(data, "lis");
  if (isRecord(rawLis)) {
    for (const [id, raw] of Object.entries(rawLis)) {
      if (isLiId(id)) lis[id] = normalizeLiState(raw);
    }
  }
  const chapters: RunState["chapters"] = {};
  const rawChapters = field(data, "chapters");
  if (isRecord(rawChapters)) {
    for (const [key, raw] of Object.entries(rawChapters)) {
      if (!isChapterKey(key)) continue;
      chapters[key] = readFields<ChapterProgress>(
        {
          beatsRead: (value) => wholeNumber(value, 0, 0),
          completed: z.string().nullable(),
          applied: (value) => validItems(short(120), value),
        },
        () => ({ beatsRead: 0, completed: null, applied: [] }),
        isRecord(raw) ? raw : undefined,
      );
    }
  }
  const rawDaily = field(data, "daily");
  const affection: Record<string, number> = {};
  const rawAffection = field(rawDaily, "affection");
  if (isRecord(rawAffection)) {
    for (const [id, value] of Object.entries(rawAffection)) {
      if (isLiId(id)) affection[id] = wholeNumber(value, 0, 0);
    }
  }
  const rawLedgers = field(data, "ledgers");
  const relationshipEdits = validItems(
    SavedRelationshipEdit,
    field(data, "relationshipEdits"),
    LIS_MAX * EDITS_PER_LI,
  ).filter((row) => lis[row.li]);
  const hearth = normalizeHearth(field(data, "hearth"), lis);
  const pinball = normalizePinball(field(data, "pinball"), lis);
  const plannedWeekly = PhoneDailySchema.safeParse(field(data, "plannedWeekly"));
  const selector: RunState["selector"] = {};
  const rawSelector = field(data, "selector");
  if (isRecord(rawSelector)) {
    for (const [id, used] of Object.entries(rawSelector)) {
      // An item id is the Memory it claimed; `true` is a claim from before that was recorded (it never replays).
      if (isLiId(id) && (isItemId(used) || used === true)) selector[id] = used;
    }
  }
  return {
    version: 1,
    wallet: { starlight: wholeNumber(field(field(data, "wallet"), "starlight"), STARTING_STARLIGHT, 0) },
    lis,
    daily: {
      dayKey: typeof field(rawDaily, "dayKey") === "string" ? (field(rawDaily, "dayKey") as string) : "",
      starlight: wholeNumber(field(rawDaily, "starlight"), 0, 0),
      affection,
    },
    chapters,
    ...(relationshipEdits.length ? { relationshipEdits } : {}),
    ledgers: isRecord(rawLedgers)
      ? {
          relationship: validItems(RelationshipLineSchema, rawLedgers.relationship, LEDGER_MAX),
          conflicts: validItems(ConflictSchema, rawLedgers.conflicts, LEDGER_MAX),
          offscreen: validItems(RelationshipLineSchema, rawLedgers.offscreen, LEDGER_MAX),
          promises: keepPromises(validItems(PromiseSchema, rawLedgers.promises)),
        }
      : defaultLedgers(),
    timeline: keepTimeline(validItems(TimelineSchema, field(data, "timeline"))),
    favorites: validItems(FavoriteSchema, field(data, "favorites"), FAVORITES_MAX),
    home: normalizeHome(field(data, "home"), lis),
    album: { cgs: validItems(AlbumCgSchema, field(field(data, "album"), "cgs"), ALBUM_MAX) },
    pity: normalizePity(field(data, "pity")),
    owned: normalizeOwned(field(data, "owned")),
    selector,
    pulls: validItems(PullRecordSchema, field(data, "pulls"), PULLS_MAX),
    purchases: keepNewest(validItems(PurchaseRecordSchema, field(data, "purchases")), PURCHASES_MAX),
    claw: { rounds: keepClawRounds(validItems(ClawRoundSchema, field(field(data, "claw"), "rounds"))) },
    kitty: { rounds: keepClawRounds(validItems(KittyRoundSchema, field(field(data, "kitty"), "rounds"))) },
    readHim: {
      paid: keepNewest(validItems(ReadHimPaidSchema, field(field(data, "readHim"), "paid")), READ_HIM_PAID_KEPT),
    },
    readMe: {
      paid: keepNewest(validItems(ReadMePaidSchema, field(field(data, "readMe"), "paid")), READ_ME_PAID_KEPT),
    },
    tarot: {
      paid: keepNewest(validItems(TarotPaidSchema, field(field(data, "tarot"), "paid")), TAROT_PAID_KEPT),
    },
    thoughts: normalizeThoughts(field(data, "thoughts")),
    friends: normalizeFriends(field(data, "friends"), lis),
    // #2459: the finale read to its end, then the epilogue, after which the story only opens to look at.
    finale: stamp(field(data, "finale")),
    ended: stamp(field(data, "ended")),
    // Absent from every story begun before 0.51.0, which is never locked.
    ...(field(data, "gated") === true ? { gated: true as const } : {}),
    ...(hearth ? { hearth } : {}),
    ...(pinball ? { pinball } : {}),
    ...(plannedWeekly.success ? { plannedWeekly: plannedWeekly.data } : {}),
    ...(field(data, "familyRead") === true ? { familyRead: true as const } : {}),
  };
}

const FriendGrievanceSchema = z.object({
  text: short(),
  severity: z.enum(["major", "rupture"]),
  opened: short(40),
  space: z.number().int().min(0).max(1000),
});

/**
 * #2458: her friends, in the order they joined, at most as many as love interests can be. A friend never shares an id
 * with a love interest; a damaged entry is dropped.
 */
function normalizeFriends(raw: unknown, lis: RunState["lis"]): RunState["friends"] {
  const friends: RunState["friends"] = {};
  if (!isRecord(raw)) return friends;
  for (const [id, entry] of Object.entries(raw)) {
    if (!isLiId(id) || Object.hasOwn(lis, id) || !isRecord(entry)) continue;
    if (Object.keys(friends).length >= LIS_MAX) break;
    const grievance = FriendGrievanceSchema.safeParse(entry.grievance);
    const upset = isRecord(entry.upset) && typeof entry.upset.since === "string" ? { since: entry.upset.since } : null;
    const arcOrNull = (value: unknown) => (value === null || value === undefined ? null : wholeNumber(value, 0, 0));
    friends[id] = {
      points: wholeNumber(entry.points, 0, 0),
      arc: wholeNumber(entry.arc, 0, 0),
      joinedAt: typeof entry.joinedAt === "string" ? clipText(entry.joinedAt, 40) : "",
      grievance: grievance.success ? grievance.data : null,
      grievanceArc: arcOrNull(entry.grievanceArc),
      upset,
      asked: typeof entry.asked === "string" ? clipText(entry.asked, 40) : null,
      wingmanArc: arcOrNull(entry.wingmanArc),
    };
  }
  return friends;
}

/** Lists the state keeps bounded: the newest `max` entries (ledgers, timeline and favorites grow by appending). */
export function keepNewest<T>(items: readonly T[], max: number): T[] {
  return items.length > max ? items.slice(items.length - max) : [...items];
}
/**
 * Love Timeline kinds that are never trimmed: each stage reached, each `first-<what>` and each `child-<n>` (#3227), a
 * few per love interest. They are the calendar's yearly anniversaries (S/routes/care.ts), and nothing unlocked is
 * taken back.
 */
export const LASTING_TIMELINE = /^(?:stage-\d+|first-[a-z0-9-]+|child-\d+)$/;

/**
 * The Love Timeline within its cap: once full, the oldest Snapshot and couple-set lines go first (their items stay
 * owned in the Album, dated by `owned.at`), and every stage and first stays.
 */
export function keepTimeline(entries: readonly TimelineEntry[]): TimelineEntry[] {
  let extra = entries.length - TIMELINE_MAX;
  if (extra <= 0) return [...entries];
  const kept: TimelineEntry[] = [];
  for (const entry of entries) {
    if (extra > 0 && !LASTING_TIMELINE.test(entry.kind)) {
      extra -= 1;
      continue;
    }
    kept.push(entry);
  }
  return kept;
}

export const STATE_LIMITS = {
  ledger: LEDGER_MAX,
  timeline: TIMELINE_MAX,
  favorites: FAVORITES_MAX,
  list: LIST_MAX,
  album: ALBUM_MAX,
  pulls: PULLS_MAX,
  purchases: PURCHASES_MAX,
  /** A timeline entry's text and the other short texts, in UTF-16 units (clipText). */
  text: TEXT_MAX,
};

/**
 * His painted faces for `look` (the kit's forgeStoryExpressionCast: a ready set only, and only while expressions are
 * on); by default the look he wears now, his worn outfit else his portrait, the base art/expressions.ts paints
 * them on. Sets are kept per look, so a look he wore before keeps its faces. #2147: otherwise the set's faces that are
 * his Engine sprites (S/art/engine-art.ts), whatever its state or the switch, since they cost nothing; a painted face
 * of a set that is not ready stays hidden.
 */
export function readyFaces(
  world: Pick<World, "images">,
  unit: Unit,
  look = wornLookUrl(unit),
): Partial<Record<Face, string>> | undefined {
  const { expressions } = forgeStoryExpressionCast(world.images, unit, look, FACES);
  if (expressions) return expressions as Partial<Record<Face, string>>;
  const set = (look ? unit.expressions[look] : undefined) as { images?: Record<string, { url?: unknown }> } | undefined;
  const engine = FACES.flatMap((face) => {
    const url = set?.images?.[face]?.url;
    return isEngineArt(url) ? [[face, url] as const] : [];
  });
  return engine.length ? (Object.fromEntries(engine) as Partial<Record<Face, string>>) : undefined;
}

/** The cut-out of `url`, keeping an older derivative visible while a free replacement is pending. */
export function readyCutout(unit: Pick<Unit, "cutouts">, url: string | undefined): string | undefined {
  const record = url ? unit.cutouts[url] : undefined;
  return record?.url;
}

/** Stage faces use only cleaned derivatives; missing or failed cleanup keeps the neutral look on stage. */
export function cleanedFaces(
  world: Pick<World, "images">,
  unit: Unit,
  look?: string,
): Partial<Record<Face, string>> | undefined {
  const faces = readyFaces(world, unit, look);
  return faces
    ? (Object.fromEntries(
        Object.entries(faces).flatMap(([face, url]) => {
          const cutout = readyCutout(unit, url);
          return cutout ? [[face, cutout]] : [];
        }),
      ) as Partial<Record<Face, string>>)
    : undefined;
}

/**
 * Every image he stands on stage in (base look, the look he stands in, by default the one worn now, and its ready
 * faces): what the cut-outs are made of.
 */
export function stageArtUrls(world: Pick<World, "images">, unit: Unit, look = wornLookUrl(unit)): string[] {
  return [unit.portrait, look, ...Object.values(readyFaces(world, unit, look) ?? {})].filter(
    (url): url is string => !!url,
  );
}

/**
 * True while the faces for the look worn now may still arrive: expressions are on, there is a look, and its set is
 * neither ready nor given up. The kit never repaints a failed or stopped set by itself, so its faces never come.
 */
export function facesComing(world: Pick<World, "images">, unit: Unit): boolean {
  const base = wornLookUrl(unit);
  if (!base || !forgeStoryExpressionsOn(world.images)) return false;
  const state = (unit.expressions[base] as { state?: unknown } | undefined)?.state;
  return state !== "ready" && state !== "failed" && state !== "stopped";
}

/**
 * The Claw Machine rounds the state keeps, in the order they were played: each love interest's newest
 * CLAW_ROUNDS_KEPT, and each one's first-plush round as well, so one love interest's play never evicts another's.
 * Kitty Cards' games are kept the same way; they have no first plush.
 * ponytail: a love interest's rounds older than his newest CLAW_ROUNDS_KEPT leave his memory and the replay guard (a
 * finish of one sent again by hand would pay again, within the day's cap); the upgrade path is rounds kept as their own
 * documents, as Read Him sets are, or a digest of each love interest's older rounds.
 */
export function keepClawRounds<T extends Pick<ClawRound, "li"> & { firstPlush?: boolean }>(
  rounds: readonly T[],
  max = CLAW_ROUNDS_KEPT,
): T[] {
  const room = new Map<string, number>();
  const kept: T[] = [];
  for (let index = rounds.length - 1; index >= 0; index -= 1) {
    const round = rounds[index]!;
    const left = room.get(round.li) ?? max;
    if (left > 0 || round.firstPlush) kept.push(round);
    if (left > 0) room.set(round.li, left - 1);
  }
  return kept.reverse();
}

/** `text` cut to at most `max` UTF-16 units (what the state's schemas count), never inside a surrogate pair. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  let clipped = "";
  for (const character of text) {
    if (clipped.length + character.length > max) break;
    clipped += character;
  }
  return clipped;
}

/**
 * #2542: the level the run view gives a love interest (bondView's, 1–20), from the state alone; MIN_LEVEL for one the
 * run does not have.
 */
export function levelIn(state: Pick<RunState, "lis" | "chapters">, id: string): number {
  const li = state.lis[id];
  if (!li) return MIN_LEVEL;
  return affectionLevel(li, li.stage >= LAST_STAGE ? bondStoriesPlayed(state.chapters, id) : 0);
}

/**
 * His level and its progress (1–20): 1–10 through route chapters, and past his finale one bond rank at a time,
 * each rank's story played before the next opens. `prestige` appears only at the last rank, and only then does the
 * infinite loop (#2025) open; `bond` names the rank he stands at, for the Story screen.
 */
function bondView(
  id: string,
  points: number,
  stage: number,
  state: RunState,
): Pick<RunLiView, "level" | "affectionProgress"> & { bond?: RunLiView["bond"]; prestige?: RunLiView["prestige"] } {
  const open = stage >= LAST_STAGE;
  const played = open ? bondStoriesPlayed(state.chapters, id) : 0;
  const level = affectionLevel({ points, stage }, played);
  const rank = bondRankAt(level);
  return {
    level,
    affectionProgress: affectionProgressOf(points, open, played, level),
    ...(rank
      ? { bond: { level: rank.level, name: rank.name, played, next: bondRankAt(rank.level + 1)?.level ?? null } }
      : {}),
    // #2025: past level 20, his affection fills prestige points (only the derived numbers, never the points).
    ...(level === BOND_MAX_LEVEL ? { prestige: prestigeOf(points, open) } : {}),
  };
}

/**
 * What the menu keeps locked for now (RunView `locked`), in a story begun on 0.51.0 or later (`state.gated`):
 * Wish until a main chapter is read to its end (the prologue is none), Games until the story's first arc is (every main
 * chapter it covers) or the story has ended. Each is present only while locked; undefined when nothing is.
 * ponytail: the lock is the menu's only: the Wish and Games routes still answer a request made by hand. Upgrade path: a
 * 409 `locked` on those routes, from this same check.
 */
export async function runLocks(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: RunState,
): Promise<RunView["locked"]> {
  if (!state.gated) return undefined;
  const read = (key: string) => !!state.chapters[key]?.completed;
  const wish = !Object.keys(state.chapters).some((key) => mainChapterNumber(key) !== null && read(key));
  // With no main chapter read, no arc is finished, so the arc is read only once one is.
  const arc = wish || state.ended ? null : await store.readDoc(arcId(runId, 1), normalizeArc);
  const games =
    !state.ended &&
    !(arc && Array.from({ length: arc.endsAt - arc.from + 1 }, (_, n) => mainChapterKey(arc.from + n)).every(read));
  return wish || games ? { ...(wish ? { wish: true } : {}), ...(games ? { games: true } : {}) } : undefined;
}

/** A unit's pictures as the client sees them (each as its cut-out once one is ready), shared by love interests and friends. */
function looksOf(world: World, unit: Unit): Omit<RunFriendView, "level" | "affectionProgress" | "arc"> {
  // Each image as its cut-out once one is ready, so he stands on every screen without a backdrop; `cut` lists the
  // cut-outs, which the client frames whole instead of cropping and fading.
  const cut: string[] = [];
  const shown = (url: string) => {
    const cutout = readyCutout(unit, url);
    if (cutout) cut.push(cutout);
    return cutout ?? url;
  };
  // Phone stickers keep the original while cleanup waits or fails; only URLs in `cut` may stand on stage.
  const faces = readyFaces(world, unit);
  const expressions = faces
    ? (Object.fromEntries(Object.entries(faces).map(([face, url]) => [face, url ? shown(url) : url])) as typeof faces)
    : undefined;
  const worn = unit.wornOutfit ? unit.outfits.find((outfit) => outfit.id === unit.wornOutfit) : undefined;
  const portrait = unit.portrait ? shown(unit.portrait) : undefined;
  const wornUrl = worn ? shown(worn.url) : undefined;
  const look = unit.bible?.look ?? unit.friend?.look;
  return {
    id: unit.id,
    name: unit.name,
    pronouns: unit.pronouns,
    source: unit.source,
    ...(unit.cardId ? { cardId: unit.cardId } : {}),
    voiceGender: unit.voiceGender,
    accent: unit.accent,
    ...(unit.accentSampler ? { accentSampler: unit.accentSampler } : {}),
    look: {
      identityLine: unit.identityLine || look?.identityLine || "",
      outfitLine: unit.outfitLine || look?.outfitLine || "",
    },
    ...(portrait ? { portrait } : {}),
    ...(unit.art ? { art: unit.art } : {}),
    ...(expressions ? { expressions } : {}),
    ...(worn && wornUrl ? { worn: { id: worn.id, url: wornUrl } } : {}),
    ...(cut.length ? { cut } : {}),
  };
}

/**
 * What GET /runs/:run returns. LIs follow the order of `state.lis` (setup order); a unit missing from it goes last.
 * #2458: her friends follow `state.friends`, each with a level of 1–5.
 */
export function toRunView(
  runKey: string,
  world: World,
  player: Player,
  units: Unit[],
  state: RunState,
  friends: readonly Unit[] = [],
): RunView {
  const order = Object.keys(state.lis);
  const rank = (unit: Unit) => {
    const index = order.indexOf(unit.id);
    return index < 0 ? order.length : index;
  };
  return {
    runKey,
    world: toWorldView(world),
    // #2570: never what the player typed for their bible, and its intimacy block only under NSFW Heat.
    player: toPlayerView(player, world.content),
    lis: [...units]
      .sort((a, b) => rank(a) - rank(b))
      .map((unit) => {
        const progress = state.lis[unit.id] ?? defaultLiState();
        const { expressions, worn, cut, ...looks } = looksOf(world, unit);
        return {
          ...looks,
          ...(hasTastes(unit.bible?.intimacy) ? { intimacy: true as const } : {}),
          ...bondView(unit.id, progress.points, progress.stage, state),
          stage: progress.stage,
          ...(expressions ? { expressions } : {}),
          ...(worn ? { worn } : {}),
          ...(cut ? { cut } : {}),
        };
      }),
    forge: world.forge,
    starlight: state.wallet.starlight,
    unseen: unseenCounts(state.owned.unseen),
    ...(state.ended ? { ended: state.ended.at } : {}),
    friends: friends.flatMap((unit) => {
      const friend = state.friends[unit.id];
      return friend
        ? [
            {
              ...looksOf(world, unit),
              level: friendLevelOf(friend.points),
              affectionProgress: friendProgressOf(friend.points),
              arc: friend.arc,
              ...(unit.friend && isChildAge(unit.friend.age) ? { child: true as const } : {}),
            },
          ]
        : [];
    }),
  };
}

export interface RunDocuments {
  world: World;
  player: Player;
  units: Unit[];
  state: RunState;
  /** #2458: her friends' units, in the order they joined (readFriendUnits); never counted among the love interests. */
  friends?: Unit[];
}

/**
 * Every setup document of the run, normalized; null when the run has no world. The units are read by id, in cast order
 * (`state.lis`, written with them at setup and never changed), never listed: the Engine's list returns every world's
 * units, and this runs on nearly every request (3 worlds made it parse 3 times the units it needs).
 */
export async function readRun(store: Pick<OtomeStore, "readDoc">, runId: string): Promise<RunDocuments | null> {
  const [world, player, stored] = await Promise.all([
    store.readDoc(worldId(runId), normalizeWorld),
    store.readDoc(playerId(runId), normalizePlayer),
    store.readDoc(stateId(runId), normalizeState),
  ]);
  if (!world) return null;
  const state = stored ?? normalizeState(undefined);
  const [units, friends] = await Promise.all([
    readCastUnits(store, runId, state),
    readFriendUnits(store, runId, state),
  ]);
  return { world, player: player ?? normalizePlayer(undefined), units, state, friends };
}

/** #2458: her friends' units, in the order they joined; a unit without its friend bible is not one yet. */
export async function readFriendUnits(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state?: RunState | null,
): Promise<Unit[]> {
  const friends = (state ?? (await store.readDoc(stateId(runId), normalizeState)))?.friends ?? {};
  const units = await Promise.all(Object.keys(friends).map((id) => store.readDoc(unitId(runId, id), normalizeUnit)));
  return units.filter((unit): unit is Unit => !!unit?.friend);
}

/**
 * The cast's units, in cast order (`state.lis`). Every caller that means the love interests reads these, never every
 * stored unit: a newcomer whose arc plan failed keeps their unit and bible out of the cast (S/story/introduce.ts).
 */
export async function readCastUnits(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state?: RunState | null,
): Promise<Unit[]> {
  const lis = (state ?? (await store.readDoc(stateId(runId), normalizeState)))?.lis ?? {};
  const units = await Promise.all(Object.keys(lis).map((li) => store.readDoc(unitId(runId, li), normalizeUnit)));
  return units.filter((unit): unit is Unit => !!unit);
}
