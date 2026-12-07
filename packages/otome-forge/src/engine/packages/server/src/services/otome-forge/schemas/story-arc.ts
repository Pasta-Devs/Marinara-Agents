// ──────────────────────────────────────────────
// Otome Forge: the `${R}:arc:<n>` document (story arcs, #1980): a long-term plan for a run of main chapters.
// ──────────────────────────────────────────────
// One document per arc, read only by the arc path and storyView, never sent raw. The hidden story lives here (goal, the
// big event, the reveal schedule, the antagonist), so only toArcView may describe it, and only with the few fields a
// player may see. Outside the story, only Tarot night's roadAhead (S/minigames/tarot.ts) reads it: the covering arc's
// goal and the next two chapters' purposes, as hints for the Future card, never a reveal, the ending, the antagonist,
// the judgment or a newcomer. Chapter numbers are absolute main chapter numbers and never reset: an arc says which it
// covers, and nothing is renumbered. An arc has ended when main chapter `endsAt` is completed in the state; that is
// derived, never written here, so the plan and the progress cannot drift.
//
// The model never writes a chapter number: a reply gives purposes and reveal positions as 1-based indices and
// normalizeArcPlan stamps `from + index - 1`. Off-by-one in a twelve-chapter schedule is the likeliest structural
// failure, and this removes it. The prompt asks for one short sentence per purpose; a longer one is kept, not refused.
import { z, type ZodType } from "zod";
import type {
  ArcJudgment,
  LiId,
  StoryArc,
  StoryArcView,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
export type { StoryArc, StoryArcView };
import { isRecord, readFields, validItems } from "./common.js";

/** The chapters a story arc covers, and a breathing arc's. */
export const ARC_LENGTH_MIN = 8;
export const ARC_LENGTH_MAX = 12;
export const BREATHING_LENGTH_MIN = 3;
export const BREATHING_LENGTH_MAX = 5;

/** A purpose is a moment, not prose: the prompt asks for one short sentence of at most this many words. */
export const ARC_PURPOSE_WORDS = 20;
/**
 * The longest purpose kept, in characters. Far above what the prompt asks for: a planner that writes a few sentences
 * still plans the arc, because refusing it cost the player the whole arc (a thinking model often runs long).
 */
const PURPOSE = 1200;

/** The three ways a player may ask for the next arc (S/story/arcs #1983 M2). */
export const ARC_CHOICES = ["continue", "breathe", "newcomer"] as const;

/** How many arcs a run may hold (each is 8–12 chapters, so this is far beyond any played story). */
export const ARCS_MAX = 40;

/** A judgment's question and each answer (#2047): one short line each, as a big choice's labels are. */
export const JUDGMENT_QUESTION = 300;
export const JUDGMENT_ANSWER = 160;

const text = (max = 600) => z.string().max(max);
/** The longest an arc's directions are kept (0.51.0): one or two short sentences, cut here when a reply runs on. */
const DIRECTIONS_MAX = 400;

/**
 * An arc's judgment (#2047), or undefined when it breaks a rule: a question, 2–4 distinct answers, and at least one
 * chapter left once those outside [from, endsAt] or not before the truth's chapter are dropped (`offset` turns a
 * reply's 1-based positions into chapter numbers). The answers are sorted so their order never says which is true (a
 * planner tends to list it first, and the narrator keeps the order it is given).
 */
function judgmentOf(
  raw: unknown,
  { from, endsAt, truthAt, offset }: { from: number; endsAt: number; truthAt?: number; offset: number },
): (ArcJudgment & { chapters: number[] }) | undefined {
  if (!isRecord(raw) || typeof raw.question !== "string" || !Array.isArray(raw.answers)) return undefined;
  const question = raw.question.trim();
  const answers = raw.answers.map((answer) => (typeof answer === "string" ? answer.trim() : ""));
  if (!question || question.length > JUDGMENT_QUESTION || answers.length < 2 || answers.length > 4) return undefined;
  if (answers.some((answer) => !answer || answer.length > JUDGMENT_ANSWER)) return undefined;
  if (new Set(answers.map((answer) => answer.toLowerCase())).size !== answers.length) return undefined;
  const last = truthAt === undefined ? endsAt : Math.min(endsAt, truthAt - 1);
  const chapters = (Array.isArray(raw.chapters) ? raw.chapters : [])
    .map((value) => (typeof value === "number" ? value + offset : NaN))
    .filter((n) => Number.isInteger(n) && n >= from && n <= last);
  if (!chapters.length) return undefined;
  return { question, answers: answers.sort(), chapters: [...new Set(chapters)].sort((a, b) => a - b) };
}

const PlanEntrySchema: ZodType<StoryArc["plan"][number]> = z.object({
  n: z.number().int().min(1),
  purpose: text(PURPOSE),
});

const RevealSchema: ZodType<StoryArc["reveals"][number]> = z.object({
  n: z.number().int().min(1),
  kind: z.enum(["piece", "truth"]),
  li: z.string().max(120).optional(),
  what: text(),
});

const AntagonistSchema: ZodType<NonNullable<StoryArc["antagonist"]>> = z.object({
  name: text(200),
  want: text(400),
  whyNow: text(400),
});

/** A stored arc, or null when it has no valid number (a damaged arc is never played on). */
export function normalizeArc(data: unknown): StoryArc | null {
  if (!isRecord(data)) return null;
  const number = typeof data.number === "number" ? Math.trunc(data.number) : 0;
  if (!Number.isInteger(number) || number < 1 || number > ARCS_MAX) return null;
  const arc = readFields<StoryArc>(
    {
      version: z.number().int().min(1),
      number: z.number().int().min(1).max(ARCS_MAX),
      kind: z.enum(["story", "breathing"]),
      label: text(200),
      theme: text(400),
      goal: text(600),
      directions: text(DIRECTIONS_MAX).optional(),
      from: z.number().int().min(1),
      endsAt: z.number().int().min(1),
      plan: (value) => validItems(PlanEntrySchema, value, ARC_LENGTH_MAX),
      endsWith: z.object({ n: z.number().int().min(1), what: text(600) }).nullable(),
      reveals: (value) => validItems(RevealSchema, value, ARC_LENGTH_MAX),
      antagonist: (value) => (AntagonistSchema.safeParse(value).success ? (value as StoryArc["antagonist"]) : null),
      choice: (value) =>
        isRecord(value) && ARC_CHOICES.includes(value.kind as StoryArc["choice"]["kind"])
          ? ({ kind: value.kind as StoryArc["choice"]["kind"] } as StoryArc["choice"])
          : ({ kind: "continue" } as StoryArc["choice"]),
      newcomer: (value) =>
        isRecord(value) && typeof value.li === "string"
          ? { li: value.li, how: typeof value.how === "string" ? value.how.slice(0, 600) : "" }
          : null,
      // Read below, once the arc's range and its truth's chapter are known.
      judgment: () => undefined,
      plannedAt: z.string(),
      connectionId: z.string(),
    },
    () => ({
      version: 1,
      number,
      kind: "story",
      label: "",
      theme: "",
      goal: "",
      from: 1,
      endsAt: 1,
      plan: [],
      endsWith: null,
      reveals: [],
      antagonist: null,
      newcomer: null,
      choice: { kind: "continue" },
      plannedAt: "",
      connectionId: "",
    }),
    data,
  );
  if (!arc.plan.length) return null;
  // The ending follows from the plan, whatever a damaged document says.
  arc.endsAt = arc.from + arc.plan.length - 1;
  // A reveal outside the arc, or out of order, is dropped rather than played early or late.
  arc.reveals = arc.reveals
    .filter((reveal) => reveal.n >= arc.from && reveal.n <= arc.endsAt && reveal.what)
    .sort((a, b) => a.n - b.n);
  // A breathing arc neither advances nor replaces the mystery.
  if (arc.kind === "breathing") {
    arc.reveals = [];
    arc.endsWith = null;
    arc.antagonist = null;
    arc.newcomer = null;
  }
  if (arc.kind === "story" && !arc.endsWith) arc.endsWith = { n: arc.endsAt, what: arc.goal };
  const truthAt = arc.reveals.find((reveal) => reveal.kind === "truth")?.n;
  const judgment =
    arc.kind === "story"
      ? judgmentOf(data.judgment, { from: arc.from, endsAt: arc.endsAt, truthAt, offset: 0 })
      : undefined;
  if (judgment) arc.judgment = judgment;
  else delete arc.judgment;
  if (!arc.label.trim()) arc.label = String(arc.number);
  return arc;
}

export interface ArcPlanReply {
  kind: "story" | "breathing";
  label: string;
  theme: string;
  goal: string;
  /** 0.51.0, optional: general direction for the arc's writers (StoryArc.directions). */
  directions?: string | null;
  /** One short sentence each, in play order; the server stamps the chapter numbers. */
  chapters: string[];
  /** How the arc ends, as one short sentence, and its 1-based position in `chapters` (0: the last). */
  endsWith: { what: string; chapter?: number | null };
  /** A piece or the truth, with the 1-based position of the chapter that reveals it. */
  reveals: Array<{ chapter: number; kind: "piece" | "truth"; li?: string | null; what: string }>;
  antagonist: { name: string; want: string; whyNow: string } | null;
  /** When a newcomer arrives, the one sentence naming the scene they are met in. */
  newcomer?: { how: string } | null;
  /** #2047, optional: a question the protagonist may answer wrong, its 2–4 answers, and the 1-based chapters it fits. */
  judgment?: { question: string; answers: string[]; chapters: number[] } | null;
}

export const ArcPlanSchema = z.object({
  kind: z.enum(["story", "breathing"]),
  label: text(200).min(1),
  theme: text(400),
  goal: text(600).min(1),
  // No length limit here, so a long one never refuses the arc: normalizeArcPlan cuts it.
  directions: z.string().nullish(),
  chapters: z.array(text(PURPOSE).min(1)).min(1).max(24),
  endsWith: z.object({ what: text(600), chapter: z.number().int().nullable().optional() }).nullable(),
  reveals: z
    .array(
      z.object({
        chapter: z.number().int().min(1).max(24),
        kind: z.enum(["piece", "truth"]),
        li: text(120).nullable().optional(),
        what: text().min(1),
      }),
    )
    .max(24)
    // Missing means none, as null does: the prompt asks for an optional field to be omitted rather than null, and a
    // planner told to leave reveals empty (or with no antagonist) may leave the key out (#2172).
    .nullish(),
  antagonist: z.object({ name: text(200).min(1), want: text(400), whyNow: text(400) }).nullish(),
  newcomer: z
    .object({ how: text(600) })
    .nullable()
    .optional(),
  // Checked by normalizeArcPlan, never here: a broken judgment is dropped, not a reason to plan the arc again.
  judgment: z.unknown().optional(),
});

export interface ArcPlanContext {
  number: number;
  from: number;
  /** Resolves a love interest named by id or exact name, or null. */
  resolveLi: (value: unknown) => string | null;
  /** The pieces already revealed earlier in the run, by love interest. */
  revealed: ReadonlySet<string>;
  /** The truth was already told: a new arc schedules no truth. */
  truthTold: boolean;
  /** True when the world has no central mystery: drop any stray reveals from a story arc without validating them. */
  noReveals?: boolean;
  /** The newcomer this arc brings in (#1983 M3), when the player asked for one. */
  newcomer?: { id: LiId; how?: string } | null;
  /** How the player asked for this arc. */
  choice?: StoryArc["choice"]["kind"];
}

/**
 * The reply as an arc, or the first rule it breaks (the repair turn names it). The whole schedule is stamped here: the
 * model's 1-based positions become chapter numbers, and nothing it wrote as a number survives.
 */
export function normalizeArcPlan(reply: z.infer<typeof ArcPlanSchema>, context: ArcPlanContext): StoryArc | string {
  // The player's choice decides the kind: breathing room is a breathing arc whatever the model wrote, and the story
  // going on (or someone new) is a story arc.
  const kind = context.choice === "breathe" ? "breathing" : context.choice ? "story" : reply.kind;
  const chapters = reply.chapters.map((purpose) => purpose.trim()).filter(Boolean);
  const count = chapters.length;
  const [min, max] =
    kind === "breathing" ? [BREATHING_LENGTH_MIN, BREATHING_LENGTH_MAX] : [ARC_LENGTH_MIN, ARC_LENGTH_MAX];
  if (count < min || count > max) return `a ${kind} arc needs ${min} to ${max} chapters, not ${count}`;
  const endsAt = context.from + count - 1;
  if (!reply.label.trim()) return "the arc needs a short label the player will see";
  const from = context.from;

  const plan = chapters.map((purpose, index) => ({ n: from + index, purpose }));

  const directions = (reply.directions ?? "").trim().slice(0, DIRECTIONS_MAX);
  const how = (reply.newcomer?.how ?? "").trim();
  if (context.newcomer && !how) return "say how the newcomer meets the protagonist, in one sentence (newcomer.how)";
  if (kind === "breathing") {
    if (reply.reveals?.length) return "a breathing arc reveals nothing: leave reveals empty";
    if (reply.antagonist) return "a breathing arc has no antagonist";
    return {
      version: 1,
      number: context.number,
      kind,
      label: reply.label.trim(),
      theme: reply.theme.trim(),
      goal: reply.goal.trim(),
      ...(directions ? { directions } : {}),
      from,
      endsAt,
      plan,
      endsWith: null,
      reveals: [],
      antagonist: null,
      newcomer: null,
      choice: { kind: context.choice ?? "continue" },
      plannedAt: "",
      connectionId: "",
    };
  }

  // Story arc: one ending, scheduled reveals in order, no repeat, nothing before its chapter, at most one per chapter.
  // A reveal the run already holds (a piece told before, the truth once told, the same piece or the truth twice in this
  // arc) is dropped, never refused: the player already knows it, so the arc loses nothing, and refusing it cost the
  // player the whole arc when the planner could not fix it in its one repair turn (#2172).
  // The big event is always the arc's last chapter (chapters.ts carries it there), so its position is not the model's.
  const endsWith = reply.endsWith?.what.trim() ? { n: endsAt, what: reply.endsWith.what.trim() } : null;
  if (!endsWith) return "a story arc needs endsWith: how the arc ends, in one sentence";
  const reveals: StoryArc["reveals"] = [];
  const seenChapters = new Set<number>();
  const scheduled = new Set<LiId>();
  let sawTruth = false;
  if (!context.noReveals) {
    for (const reveal of [...(reply.reveals ?? [])].sort((a, b) => a.chapter - b.chapter)) {
      const n = from + reveal.chapter - 1;
      if (reveal.chapter > count)
        return `a reveal is scheduled past the arc's last chapter (in chapter ${reveal.chapter})`;
      if (reveal.kind === "truth") {
        if (context.truthTold || sawTruth) continue;
        if (seenChapters.has(n)) return `chapter ${n} is scheduled to reveal twice; one reveal per chapter`;
        seenChapters.add(n);
        sawTruth = true;
        reveals.push({ n, kind: "truth", what: reveal.what.trim() });
        continue;
      }
      const li = context.resolveLi(reveal.li);
      if (!li) return `a piece reveal must name one of the cast (got ${JSON.stringify(reveal.li ?? null)})`;
      // A love interest holds one piece: told before, or already scheduled earlier in this arc, it is said once.
      if (context.revealed.has(li) || scheduled.has(li)) continue;
      if (seenChapters.has(n)) return `chapter ${n} is scheduled to reveal twice; one reveal per chapter`;
      seenChapters.add(n);
      scheduled.add(li);
      reveals.push({ n, kind: "piece", li, what: reveal.what.trim() });
    }
  }
  // The truth comes after every piece this arc schedules, and the arc ends with it when it reveals it at all.
  const truthAt = reveals.find((reveal) => reveal.kind === "truth")?.n;
  if (truthAt !== undefined) {
    const late = reveals.find((reveal) => reveal.kind === "piece" && reveal.n > truthAt);
    if (late) return "the truth is revealed before one of the pieces; schedule the pieces first";
    if (truthAt !== endsAt) return "the truth is revealed in the arc's last chapter";
  }
  const judgment = judgmentOf(reply.judgment, { from, endsAt, truthAt, offset: from - 1 });
  return {
    version: 1,
    number: context.number,
    kind,
    label: reply.label.trim(),
    theme: reply.theme.trim(),
    goal: reply.goal.trim(),
    ...(directions ? { directions } : {}),
    from,
    endsAt,
    plan,
    endsWith,
    reveals,
    antagonist: reply.antagonist
      ? {
          name: reply.antagonist.name.trim(),
          want: reply.antagonist.want.trim(),
          whyNow: reply.antagonist.whyNow.trim(),
        }
      : null,
    newcomer: context.newcomer ? { li: context.newcomer.id, how } : null,
    choice: { kind: context.choice ?? "continue" },
    ...(judgment ? { judgment } : {}),
    plannedAt: "",
    connectionId: "",
  };
}

/** An arc's own mystery text: its scheduled reveal in chapter `n`, or undefined. */
export function revealAt(arc: StoryArc, n: number): StoryArc["reveals"][number] | undefined {
  return arc.reveals.find((reveal) => reveal.n === n);
}

/** The arc as a player sees it: never its goal, plan, ending, antagonist, reveals, judgment or any hidden text. */
export function toArcView(arc: StoryArc, read: number): StoryArcView {
  return {
    number: arc.number,
    kind: arc.kind,
    label: arc.label,
    from: arc.from,
    endsAt: arc.endsAt,
    read: Math.max(0, Math.min(read, arc.plan.length)),
    done: read >= arc.plan.length,
  };
}
