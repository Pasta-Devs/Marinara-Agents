// Otome Hearth: the `${R}:chapter:${key}` and `${R}:beat:${key}:${i}` documents, read back into their full shapes
// Both are written once by the story (S/story/*) and only ever read here, so a damaged list item is dropped and a
// damaged field takes its default; a document with no key or no index reads as missing (null), and is written again.
// The hidden parts (node guides, the ledger, a node's side-with and sex marks, a main chapter's copy of Your thoughts…
// and the earlier chapters it recalls, a birthday scene's gift, the moment his side retells, a beat's effects, a date's
// plan and its scores) are stripped by toChapterView and toBeatView before anything reaches the client.
import { z, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import { LIS_MAX } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import { FRIEND_MAX_LEVEL, FRIEND_STORY_KINDS } from "../../../../../client/src/features/otome-forge/shared/friends.js";
import type {
  Beat,
  BeatView,
  Chapter,
  ChapterLedger,
  ChapterNode,
  ChapterView,
  Confrontation,
  ConfrontationOption,
  Effect,
  ForgeChoice,
  HisSideNote,
  Segment,
  StateUndo,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { rewriteBlock } from "../story/rewrite-undo.js";
import {
  CLOSER_ENDINGS,
  CLOSER_MOVES,
  CONFRONTATION_ENDINGS,
  CONFRONTATION_ROUNDS,
  FIRST_STAGE,
  HIS_SIDE_MOMENTS,
  LAST_STAGE,
  QUESTION_ANSWER_MAX,
  QUESTION_MAX,
  QUESTIONS_MAX,
  RIDDLE_ANSWER_MAX,
  RIDDLE_CHOICE,
  RIDDLE_QUESTION_MAX,
  STANCES,
} from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { IMAGE_RATINGS, LIMIT_IDS } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  PRESTIGE_KINDS,
  TENSION_MAX,
  TENSION_MIN,
  TRUST_MAX,
  TRUST_MIN,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  DATE_PLACE_KINDS,
  type DatePlan,
  type DateScore,
} from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { FACES, MUSIC_MOODS } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import {
  HAPTIC_ACTIONS,
  HAPTIC_CUES_MAX,
  HAPTIC_PATTERNS,
} from "../../../../../client/src/features/otome-forge/shared/haptics.js";
import { HEARTH_MOODS } from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { GIFT_IDS } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { THOUGHTS_MAX } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { SCENE_OFFERED_MAX } from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import { isChapterKey, isLiId } from "../ids.js";
import { RECALLED_MAX } from "../memory/recall-index.js";
import { FilmSchema, PaintSchema, readFields, validItems } from "./common.js";
import { ARCS_MAX, JUDGMENT_ANSWER, JUDGMENT_QUESTION } from "./story-arc.js";
import { TrackSchema } from "./world.js";

const short = (max = 600) => z.string().max(max);

/** #2155: a big moment his side may retell (LiState.hisSide, and the side chapter's own copy). */
export const HisSideNoteSchema: ZodType<HisSideNote> = z.object({
  arc: z.number().int().min(0).max(ARCS_MAX),
  ref: short(120),
  moment: z.enum(HIS_SIDE_MOMENTS),
  stage: z.number().int().min(FIRST_STAGE).max(LAST_STAGE),
  trust: z.number().int().min(TRUST_MIN).max(TRUST_MAX),
  tension: z.number().int().min(TENSION_MIN).max(TENSION_MAX),
  open: z.array(short(80)).max(200),
  rupture: z.object({ grievanceId: short(80), since: z.string() }).nullable(),
  at: short(40),
});

/** A segment's haptic cues as normalizeHapticCues keeps them (SH/haptics.ts). */
export const HapticCuesSchema = z
  .array(
    z.object({
      action: z.enum(HAPTIC_ACTIONS),
      pattern: z.enum(HAPTIC_PATTERNS).optional(),
      intensity: z.number().min(0).max(1).optional(),
      device: short(80).optional(),
    }),
  )
  .max(HAPTIC_CUES_MAX);

export const SegmentSchema: ZodType<Segment> = z.object({
  speaker: short(120),
  text: short(4000),
  thought: z.boolean().optional(),
  expression: z.union([z.enum(FACES), z.literal("")]).optional(),
  place: short(120).optional(),
  gender: short(20).optional(),
  exits: z.array(z.string()).optional(),
  haptic: HapticCuesSchema.optional(),
  voiced: short(4000).optional(),
  // #2585: a narration line's sound cue: at most 200 characters between its brackets (S/story/beats.ts
  // SOUND_CUE_MAX), each up to two UTF-16 units.
  sound: short(400).optional(),
  // #2924: how many times the player saved a change to the line (S/story/beats.ts editLines).
  edited: z.number().int().min(1).optional(),
});

/** #3154: where in a picked option a key image opens (CgLine). */
const CgBranchSchema = z.object({ choice: short(40), option: short(40), step: z.number().int().min(0) });

const CgPicksSchema = z.record(short(40), short(40));
export const CgLineSchema = z.object({
  at: z.number().int().min(0),
  branch: CgBranchSchema.optional(),
  picks: CgPicksSchema.optional(),
});

const ChoiceSchema: ZodType<ForgeChoice> = z.object({
  id: short(40),
  kind: z.enum(["small", "big"]),
  at: z.number().int().min(0),
  options: z.array(
    z.object({
      id: short(40),
      text: short(400),
      selection: z.object({ kind: z.enum(["dialogue", "action"]), text: short(400) }),
      segments: z.array(SegmentSchema),
    }),
  ),
});

export const EffectSchema: ZodType<Effect> = z.object({
  li: z.string(),
  trust: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
  tension: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
  grievance: z
    .object({
      by: z.enum(["li", "protagonist"]),
      text: short(),
      severity: z.enum(["minor", "major", "rupture"]),
    })
    .optional(),
  disclose: short().optional(),
  resolve: z.object({ id: short(80), status: z.enum(["addressed", "forgiven", "festering"]) }).optional(),
  affection: z.number().int().min(-300).max(300).optional(),
});

const NodeSchema: ZodType<ChapterNode> = z.object({
  i: z.number().int().min(0),
  kind: z.enum(["beat", "moment", "confrontation", "closer"]),
  moment: z.enum(["read-him", "call", "date"]).optional(),
  guide: short(4000),
  cast: z.array(z.string()),
  place: short(120).optional(),
  cg: z.boolean().optional(),
  gate: z.boolean().optional(),
  resolves: z.array(short(80)).optional(),
  reveals: z.array(short(80)).optional(),
  reveal: z
    .union([z.object({ kind: z.literal("piece"), li: z.string() }), z.object({ kind: z.literal("truth") })])
    .optional(),
  arcEvent: z.literal(true).optional(),
  animated: z.literal(true).optional(),
  sideWith: z.literal(true).optional(),
  // The arc's caps (S/schemas/story-arc.ts judgmentOf), so a node carrying one is never dropped for it.
  judgment: z
    .object({ question: short(JUDGMENT_QUESTION), answers: z.array(short(JUDGMENT_ANSWER)).min(2).max(4) })
    .optional(),
  riddle: z.literal(true).optional(),
  sex: z.literal(true).optional(),
  intimate: z.literal(true).optional(),
});

const LedgerSchema: ZodType<ChapterLedger> = z.object({
  relationship: z.array(z.object({ li: z.string(), line: short() })),
  conflict: z.array(
    z.object({
      id: short(80),
      li: z.string(),
      type: short(80),
      action: z.enum(["plant", "escalate", "complicate", "resolve"]),
    }),
  ),
  offscreen: z.array(z.object({ li: z.string(), line: short() })),
});

const emptyLedger = (): ChapterLedger => ({ relationship: [], conflict: [], offscreen: [] });

const QuestionSchema: ZodType<NonNullable<Chapter["questions"]>[number]> = z.object({
  node: z.number().int().min(0),
  question: short(QUESTION_MAX).min(1),
  answer: short(QUESTION_ANSWER_MAX).min(1).optional(),
  answeredAt: z.string().optional(),
});

const SelectionSchema = z.object({ kind: z.enum(["dialogue", "action"]), text: short(400) });
const StanceOptionSchema: ZodType<ConfrontationOption> = z.object({
  label: short(200),
  selection: SelectionSchema,
  segments: z.array(SegmentSchema).min(1),
  composure: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
});
const RoundSchema = z.object({
  his: z.array(SegmentSchema).min(1),
  options: z.object({
    press: StanceOptionSchema,
    hold: StanceOptionSchema,
    yield: StanceOptionSchema,
    reveal: StanceOptionSchema,
  }),
});
const CloserRoundSchema = z.object({
  his: z.array(SegmentSchema).min(1),
  options: z.object({
    reassure: StanceOptionSchema,
    tease: StanceOptionSchema,
    mirror: StanceOptionSchema,
    ask: StanceOptionSchema,
  }),
});
const EndingSegments = z.array(SegmentSchema).min(1);
const rounds = <T extends z.ZodTypeAny>(round: T) => z.array(round).min(CONFRONTATION_ROUNDS).max(CONFRONTATION_ROUNDS);

/**
 * A stored climax game (S/story/confrontation.ts writes it): three rounds, three endings, the picks so far. A
 * Confrontation has no `kind` (as every game stored before the Closer); a Closer (#1938) has `kind: "closer"` and its
 * own moves and endings. A game whose picks or ending are not its kind's fails, so it is never read half one, half the
 * other.
 */
export const ConfrontationSchema: ZodType<Confrontation> = z.union([
  z.object({
    li: z.string(),
    rounds: rounds(RoundSchema),
    endings: z.object({ truth: EndingSegments, walkout: EndingSegments, standoff: EndingSegments }),
    grievance: z.object({ text: short(), severity: z.literal("major") }),
    disclosure: short(),
    picks: z.array(z.enum(STANCES)).max(CONFRONTATION_ROUNDS),
    ending: z.enum(CONFRONTATION_ENDINGS).optional(),
  }),
  z.object({
    kind: z.literal("closer"),
    li: z.string(),
    rounds: rounds(CloserRoundSchema),
    endings: z.object({ opened: EndingSegments, almost: EndingSegments, shut: EndingSegments }),
    grievance: z.object({ text: short(), severity: z.literal("minor") }),
    disclosure: short(),
    picks: z.array(z.enum(CLOSER_MOVES)).max(CONFRONTATION_ROUNDS),
    ending: z.enum(CLOSER_ENDINGS).optional(),
  }),
]);

/**
 * A date's plan (SH/dates.ts); a damaged one reads as none, so the chapter is not a playable date. #2128's `gift`,
 * #2156's `clearAir`, #2283's `second`, #2303's pulled date (`item`, `cast`, `newcomers`, `grand`), #2424's `invited`
 * and #2933's `planned` are optional, as every date planned before them has none.
 */
const DatePlanSchema: ZodType<DatePlan> = z.object({
  li: z.string(),
  place: z.enum(DATE_PLACE_KINDS as [DatePlan["place"], ...DatePlan["place"][]]),
  placeName: short(120),
  herLook: short(80),
  hisLook: short(80),
  goesWrong: z.boolean(),
  makeItRight: short(80).nullable(),
  keepsake: z.object({ brief: short(1200), art: PaintSchema.optional() }),
  gift: z.enum(GIFT_IDS).optional(),
  clearAir: z.literal(true).optional(),
  // A double date's invited love interest (#2283), as planned; inviting the date's own love interest was refused when
  // the date started, not read back here.
  second: short(80).optional(),
  // #2303: a date won from Wish: its item, everyone taken on it (`li` first), those on it for the first time, and a
  // 5★ date's key image.
  item: short(80).optional(),
  cast: z.array(short(80)).min(1).max(20).optional(),
  newcomers: z.array(short(80)).max(20).optional(),
  grand: z.literal(true).optional(),
  // #2424: the date he asked her on in Messages, by his message's id.
  invited: short(60).optional(),
  // #2933: a date she planned herself (its `cast` is everyone she invited).
  planned: z.literal(true).optional(),
});

const SCORE_VALUES: ReadonlySet<unknown> = new Set([-1, 0, 1]);

/** A date beat's hidden scores: choiceId → optionId → −1/0/1; anything else is dropped. */
function readScores(value: unknown): Beat["scores"] {
  if (!isRecord(value)) return undefined;
  const scores: NonNullable<Beat["scores"]> = {};
  for (const [choice, options] of Object.entries(value)) {
    if (!isRecord(options)) continue;
    const kept = Object.entries(options).filter(([, score]) => SCORE_VALUES.has(score));
    if (kept.length) scores[choice] = Object.fromEntries(kept) as Record<string, DateScore>;
  }
  return Object.keys(scores).length ? scores : undefined;
}

/** `value` without its `key` field when that field is undefined (an optional field is absent, never undefined). */
function withoutEmpty<T extends object, K extends keyof T>(value: T, key: K): T {
  if (value[key] !== undefined) return value;
  const { [key]: _empty, ...rest } = value;
  return rest as T;
}

/** A stored chapter plan, or null when there is none (or it has no valid key). */
export function normalizeChapter(data: unknown): Chapter | null {
  if (!isRecord(data) || !isChapterKey(data.key)) return null;
  const read = readFields<Chapter>(
    {
      key: z.string(),
      kind: z.enum(["prologue", "main", "route", "repair", "story", "date"]),
      number: z.number().int().min(1).optional(),
      li: z.string().optional(),
      stage: z.number().int().min(FIRST_STAGE).max(LAST_STAGE).optional(),
      grievance: short(80).optional(),
      lead: z.string(),
      foil: z.string().optional(),
      arc: z.number().int().min(1).optional(),
      title: short(200),
      tags: (value) => validItems(short(40), value, 12),
      summary: short(1200),
      nodes: (value) => validItems(NodeSchema, value),
      ledger: (value) => (LedgerSchema.safeParse(value).success ? (value as ChapterLedger) : emptyLedger()),
      plannedAt: z.string(),
      connectionId: z.string(),
      music: z.object({ prompt: z.string().min(1).max(1000).optional(), track: TrackSchema.optional() }).optional(),
      voicedLine: short().optional(),
      date: (value) => {
        const parsed = DatePlanSchema.safeParse(value);
        return parsed.success ? parsed.data : undefined;
      },
      prestige: z.object({ kind: z.enum(PRESTIGE_KINDS), premise: short(600) }).optional(),
      bond: z.object({ rank: z.number().int().min(11).max(20), reveal: short(600) }).optional(),
      thoughts: z.string().min(1).max(THOUGHTS_MAX).optional(),
      // #2503: its plan's questions about the protagonist, and the player's answers once given.
      questions: (value) => {
        const questions = validItems(QuestionSchema, value, QUESTIONS_MAX);
        return questions.length ? questions : undefined;
      },
      gift: z.enum(GIFT_IDS).optional(),
      hisSide: HisSideNoteSchema.optional(),
      friendStory: z
        .object({
          kind: z.enum(FRIEND_STORY_KINDS),
          friends: z.array(z.string().refine(isLiId)).min(1).max(LIS_MAX),
          level: z.number().int().min(2).max(FRIEND_MAX_LEVEL).optional(),
          place: short(200).optional(),
          look: z.object({ name: short(80), outfitLine: short(600) }).optional(),
          herLook: z.string().min(1).max(80).optional(),
          pendingInvite: z.string().min(1).max(60).optional(),
          memento: z.object({ brief: short(1200), art: PaintSchema.optional() }).optional(),
        })
        .optional(),
      ending: z.enum(["finale", "epilogue"]).optional(),
      // #2542: a home scene's mood (S/items/character-story.ts homeStoryChapter).
      home: z.object({ mood: z.enum(HEARTH_MOODS) }).optional(),
      friends: z
        .array(z.object({ id: z.string().refine(isLiId), level: z.number().int().min(1).max(FRIEND_MAX_LEVEL) }))
        .max(LIS_MAX)
        .optional(),
      // #2615: no fixed count any more (the room of what is recalled by meaning decides), so only a
      // generous bound on a saved list (S/memory/recall-index.ts RECALLED_MAX).
      // An empty list means the plan selected public passages only.
      recalled: z.array(z.string().refine(isChapterKey)).max(RECALLED_MAX).optional(),
      recallPieces: z
        .array(
          z.object({
            key: z.string().refine(isChapterKey),
            index: z.number().int().nonnegative().optional(),
            fingerprint: z.string().length(22).optional(),
            excerpt: z.boolean().optional(),
            publicOnly: z.boolean().optional(),
          }),
        )
        .max(RECALLED_MAX)
        .optional(),
      // The story context its plan or first scene read, sent by every scene (S/story/beats.ts). Bounded by no
      // length on read: older saves may exceed the current prompt limit (#2262).
      context: z
        .object({
          overview: z.string(),
          details: z.array(z.object({ kind: z.string(), title: z.string(), content: z.string() })),
          prefix: z.string(),
          fate: z.string(),
          optional: z.array(z.string()),
          // The timeline form it was read from. Optional, so a context saved without one reads with none.
          form: z.number().int().optional(),
          // #2614: the memory size it was read at. Optional: one saved before reads as the default's.
          memoryTokens: z.number().int().positive().optional(),
        })
        .optional(),
      // Its small memories' ids, [] when it has none (S/story/beats.ts).
      memories: z.array(z.string().min(1).max(300)).max(200).optional(),
      // #2710: its cast as its first scene wrote it (S/prompts.ts chapterCastText).
      cards: z.string().max(200_000).optional(),
      cardsNotebooks: z.string().max(64).optional(),
      // #2509: the looks its scenes may dress each person in, and what they start in (S/story/scene-looks.ts).
      wardrobe: z
        .object({
          offered: z.record(z.string().max(80), z.array(z.string().min(1).max(80)).min(1).max(SCENE_OFFERED_MAX)),
          start: z.record(z.string().max(80), z.string().min(1).max(80)),
        })
        .optional(),
    },
    () => ({
      key: data.key as string,
      kind: "main",
      lead: "",
      title: "",
      tags: [],
      summary: "",
      nodes: [],
      ledger: emptyLedger(),
      plannedAt: "",
      connectionId: "",
    }),
    data,
  );
  const chapter = withoutEmpty(withoutEmpty(read, "date"), "questions");
  return chapter.nodes.length ? chapter : null;
}

/** One change a scene made to the story state (S/story/rewrite-undo.ts), as stored on its beat. */
const UndoSchema: ZodType<StateUndo> = z.object({
  kind: z.enum(["pick", "finish"]),
  choice: z.string().max(40).optional(),
  covers: z.array(z.string().max(40)).max(8).optional(),
  blocked: z.enum(["chapter", "stage", "repair", "his-side", "clearing"]).optional(),
  before: z.record(z.string(), z.unknown()),
  after: z.record(z.string(), z.unknown()),
});

/** A beat holds a few picks and one read; more is not a record any Rewrite reads. */
const UNDO_MAX = 16;

/**
 * A stored beat, or null when there is none (or it has no valid key or index, or no segments; only a node eased off
 * before it was written has none).
 */
export function normalizeBeat(data: unknown): Beat | null {
  if (!isRecord(data) || !isChapterKey(data.key) || !Number.isInteger(data.i)) return null;
  const read = readFields<Beat>(
    {
      key: z.string(),
      i: z.number().int().min(0),
      kind: z.enum(["beat", "moment", "confrontation", "closer"]),
      places: (value) => validItems(z.object({ name: short(120), tags: short() }), value, 8),
      segments: (value) => validItems(SegmentSchema, value),
      choices: (value) => validItems(ChoiceSchema, value, 3),
      choiceCanon: z.record(z.string(), z.string()),
      effects: z.record(z.string(), z.record(z.string(), z.array(EffectSchema))),
      applied: (value) =>
        Object.fromEntries(
          Object.entries(isRecord(value) ? value : {})
            .filter(([, flag]) => flag === true)
            .map(([id]) => [id, true as const]),
        ),
      scores: readScores,
      musicMood: z.enum(MUSIC_MOODS),
      cg: z
        .object({
          at: z.number().int().min(0),
          brief: short(1200).optional(),
          cast: z.array(short(120)),
          explicit: z.literal(true).optional(),
          asked: z.literal(true).optional(),
          branch: CgBranchSchema.optional(),
          picks: CgPicksSchema.optional(),
          art: PaintSchema.optional(),
          prompt: z
            .object({
              text: short(4000),
              captions: z
                .array(
                  z.object({
                    name: short(120),
                    prompt: short(1200),
                    negativePrompt: short(600).optional(),
                    position: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
                  }),
                )
                .max(6)
                .optional(),
              rating: z.enum(IMAGE_RATINGS).optional(),
              basis: short(64).optional(),
            })
            .optional(),
          film: FilmSchema.optional(),
          offPlan: z.literal(true).optional(),
          filmPrompt: z
            .object({
              text: z.string().min(1),
              seconds: z.number().positive(),
              basis: short(64),
              end: z.string().min(1).optional(),
            })
            .optional(),
          filmEnd: z.object({ file: short(200), basis: short(64) }).optional(),
        })
        .optional(),
      readThrough: z.number().int().min(0),
      easedOff: z.object({ at: z.number().int().min(0), veil: z.array(z.enum(LIMIT_IDS)).optional() }).optional(),
      written: z.object({ at: z.string(), connectionId: z.string(), model: z.string() }),
      rewrites: z.number().int().min(0),
      shown: z.literal(true).optional(),
      confrontation: ConfrontationSchema.optional(),
      sideWith: z.object({ choice: short(40), backs: z.record(z.string(), z.string()) }).optional(),
      riddle: z.object({ question: short(RIDDLE_QUESTION_MAX), answer: short(RIDDLE_ANSWER_MAX) }).optional(),
      undo: (value) => {
        const entries = validItems(UndoSchema, value, UNDO_MAX);
        return entries.length ? entries : undefined;
      },

      wear: z.record(z.string().max(80), z.string().min(1).max(80)).optional(),
      sexAt: z.array(CgLineSchema).max(400).optional(),
    },
    () => ({
      key: data.key as string,
      i: data.i as number,
      kind: "beat",
      places: [],
      segments: [],
      choices: [],
      choiceCanon: {},
      effects: {},
      applied: {},
      musicMood: "tender",
      readThrough: 0,
      written: { at: "", connectionId: "", model: "" },
      rewrites: 0,
    }),
    data,
  );
  const beat = withoutEmpty(withoutEmpty(read, "scores"), "undo");
  return beat.segments.length || beat.easedOff ? beat : null;
}

/**
 * The plan as the client sees it: no guides, casts, reveals, ledger, the grievance a repair is for, a date's plan
 * (GET .../dates shows a date), an extra story's premise (#2025), the Your thoughts… its plan read (#2127; Home shows
 * the player only the ones still waiting), a birthday scene's gift (#2153), the moment his side retells (#2155), the
 * earlier chapters it recalls or its small memories. A main chapter's questions about the protagonist
 * (#2503) go with it, so the reader can ask them.
 */
export function toChapterView(chapter: Chapter): ChapterView {
  const {
    nodes,
    ledger: _ledger,
    connectionId: _connection,
    grievance: _grievance,
    date: _date,
    prestige: _prestige,
    bond: _bond,
    thoughts: _thoughts,
    gift: _gift,
    hisSide: _hisSide,
    recalled: _recalled,
    recallPieces: _recallPieces,
    memories: _memories,
    friends: _friends,
    context: _context,
    wardrobe: _wardrobe,
    cards: _cards,
    cardsNotebooks: _cardsNotebooks,
    music,
    friendStory,
    ...rest
  } = chapter;
  // #2458: a friend's story shows its kind, friends, level, place and memento's paint; never the plan's look or brief.
  const { look: _look, pendingInvite: _pending, memento, ...story } = friendStory ?? { kind: "rank", friends: [] };
  return {
    ...rest,
    ...(friendStory ? { friendStory: { ...story, ...(memento?.art ? { memento: { art: memento.art } } : {}) } } : {}),
    ...(music?.track ? { music: { track: music.track } } : {}),
    nodes: nodes.map(({ i, kind, moment, cg, gate }) => ({
      i,
      kind,
      ...(moment ? { moment } : {}),
      ...(cg ? { cg } : {}),
      ...(gate ? { gate } : {}),
    })),
  };
}

/**
 * The beat as the client sees it: without its effects, its stored confrontation (it gets a view) or a date beat's
 * scores. A riddle goes without its answer, and the word the player answered it with is that option's label, never
 * the canon's (S/story/beats.ts chooseOption), which says whether it was right.
 */
export function toBeatView(beat: Beat): BeatView {
  const {
    effects: _effects,
    applied: _applied,
    confrontation: _confrontation,
    scores: _scores,
    undo: _undo,
    wear: _wear,
    sexAt: _sexAt,
    riddle,
    ...rest
  } = beat;
  const view: BeatView = riddle
    ? {
        ...rest,
        riddle: { question: riddle.question },
        choices: rest.choices.map((choice) =>
          choice.id === RIDDLE_CHOICE
            ? { ...choice, options: choice.options.map((option) => ({ ...option, text: option.selection.text })) }
            : choice,
        ),
      }
    : rest;
  // Only a scene a Rewrite cannot take back says so.
  return rewriteBlock(beat) ? { ...view, rewritable: false } : view;
}
