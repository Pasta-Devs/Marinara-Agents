// Otome Hearth: main chapters. Who may lead the next one, its plan (P5), and the story's chapter list
// The server offers two Lead candidates: the love interest featured least recently (lowest
// lastLead; never led counts lowest; ties by cast order), and the one with the ripest open conflict (highest
// ripeness above 0: tension + 2 × unresolved grievances + 3 for a rupture; ties by cast order). When nobody's conflict
// is ripe, or the ripest is also the least recent, the second candidate is the next least recent. The player picks
// one; the planner picks the Foil. #2156: a love interest whose grievance with her stands is never offered or accepted
// as the Lead (he may still be in the chapter); in a story where every one of them holds one (only from before #2156)
// the usual pair is offered. "No one" leaves lead empty, with no Foil, mandatory moment or relationship climax.
// A plan is checked before it is saved (normalizeChapterPlan): 6–9 nodes, 1–2 moments, at most one climax node (a
// Confrontation, or a Closer with the Lead in it: #1938; none when the chapter does not build to one, except a
// story arc's last, which carries its big event) as the second-to-last or last node, the other kind after the last two
// climaxes were alike (requiredClimax; counted over main and route chapters together, in the order planned), at
// most two CG nodes, the Lead and the Foil each in at least one node (#2627: a cast of one has no Foil), every love
// interest in chapter 1,
// an off-screen line for each absent one, no tag for a Line, and conflict seeds that never repeat that love interest's
// last two kinds of angst, counting the seeds planted earlier in the same plan (at most one open misunderstanding
// each, resolved within two chapters). A failed check is the generation core's one repair turn. A side-with mark
// (#2046) is kept on the first beat node with two to four love interests while one may come (sideWithOpen), and every
// other mark is dropped without a repair turn.
// #3169: while the animated scenes are on, the chapter its arc gives one (S/schemas/story-arc.ts animatedScene) has one
// node that carries it, with a key image on top of the two (animatedNode). A plan that marks none or several is never
// repaired for it.
// Your thoughts… (#2127): the thoughts the player left on Home are read as the plan is written, given to it after its
// cached part, and copied onto the chapter for its scenes (S/story/beats.ts); the write that registers the chapter lets
// them go, unless newer ones were sent meanwhile. A plan that fails, is cancelled or refused saves nothing and keeps
// them.
// Long-term recall (S/story/canon.ts recallText): the plan chooses the earlier chapters its story context
// recalls in detail, by its arc's purpose for it, its Lead and cast, those thoughts and how the previous chapter ended,
// after its arc is known, from the Lead’s own chapters (#2304) and public events in other main chapters, and
// saves them on the chapter (`recalled`), so each of its scenes sends exactly those; #2614: but for a memory size
// lowered since, to which its first scene after the upkeep fits them once (S/story/beats.ts). #2676: once the plan
// names its places, they are chosen again with those the story has been to, and that list
// and its story context are saved when it differs; the plan read the first (S/story/canon.ts recallAtPlaces).
// #2503: the plan asks the player 1 to QUESTIONS_MAX questions about the protagonist (required), each for
// the node that first needs the answer; one that names no node of the plan or asks nothing is dropped, never repaired,
// and a plan that asks none still goes ahead. They are saved on
// the chapter, and its scenes wait for the answers (S/story/beats.ts, S/routes/story.ts). #2932: the plan reads the
// questions the earlier main chapters asked, with their answers, so it asks something new (S/prompts.ts).
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type {
  ArcJudgment,
  Chapter,
  ChapterDetail,
  ChapterLedger,
  ChapterNode,
  LeadReason,
  LiId,
  LiState,
  FriendStoryEntry,
  OpenStoryEntry,
  Player,
  RunState,
  StoryChapterEntry,
  StoryPlanView,
  StoryView,
  Unit,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  FRIEND_SPACE_CHAPTERS,
  friendAirOfKey,
  friendBlock,
  friendHeld,
  friendRankKey,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { finaleRead } from "./friend-rewards.js";
import { needsSpace } from "../state/stages.js";
import { waitingRank } from "./friend-stories.js";
import { endingView, readEpilogue } from "./ending.js";
import { friendCards } from "./friends.js";
import {
  LAST_STAGE,
  QUESTIONS_MAX,
  SOLO_PLAN_TARGET,
  type ClimaxKind,
} from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { bondStoriesPlayed, bondStoryKey } from "../../../../../client/src/features/otome-forge/shared/bond.js";
import { LIS_MAX } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import {
  LIMIT_IDS,
  effectiveContent,
  sexHandoff,
  videosOn,
  type LimitId,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import type { ArcSurvey } from "../../../../../client/src/features/otome-forge/shared/survey.js";
import { heldAgainst } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import {
  BOND_MAX_LEVEL,
  bondRankOf,
  nextPrestige,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import {
  generateJson,
  planLane,
  readOrGenerate,
  resolveConnectionId,
  runForeground,
  type GenerationDeps,
} from "../generation.js";
import { notFound, badRequest, conflict, errorReply, locked } from "../http.js";
import {
  PROLOGUE_KEY,
  beatId,
  chapterId,
  isItemStoryKey,
  itemStoryKey,
  mainChapterKey,
  mainChapterNumber,
  prestigeKey,
  runDocTarget,
  stateId,
} from "../ids.js";
import { readItems } from "../items/open.js";
import { animatedScene, revealAt, toArcView, type StoryArc } from "../schemas/story-arc.js";
import { arcCovering, arcRead, listArcs, planArc, revealedSoFar } from "./arc.js";
import { defaultLiState, normalizeState, readRun } from "../schemas/state.js";
import { normalizeBeat, normalizeChapter, toChapterView } from "../schemas/story.js";
import { validItems } from "../schemas/common.js";
import { repairOffers, routeEntries } from "../state/stages.js";
import type { OtomeStore } from "../store.js";
import { withPersonaStoryAbout } from "../setup/cast.js";
import { cancellable, type BeatDeps } from "./beats.js";
import { catchUp } from "./catch-up.js";
import { growBibles, type GrowthDeps } from "./growth.js";
import { hisSideOffers } from "./his-side.js";
import { removeLoveInterest } from "./introduce.js";
import { saveSideStory } from "./side-story-plan.js";
import type { RecallIndex } from "../memory/recall-index.js";
import {
  chapterContextOf,
  readBeat,
  readChapter,
  recallAtPlaces,
  recallText,
  type RecallTextOptions,
  type StoryMemory,
} from "./canon.js";
import { waitingBondRank } from "./bond.js";
import { mentionsPerson } from "../names.js";
import { chapterPlanMessages, childNames, choiceBoundaries, contentBoundaries, knownRows } from "../prompts.js";
import {
  ANGST_TYPES,
  CHAPTER_TAGS,
  ChapterPlanSchema,
  NODES_MAX,
  NODES_MIN,
  PlanQuestionSchema,
  sideWithFits,
  type ChapterPlanReply,
} from "./replies.js";

export interface ChapterDeps extends GenerationDeps {
  runtime: GenerationDeps["runtime"] & Pick<CapabilityRuntimeHost, "resources">;
  store: OtomeStore;
  memory?: StoryMemory;
  /** Long-term recall's index (S/memory/recall-index.ts); without it a plan recalls no earlier chapter in detail. */
  recall?: Pick<RecallIndex, "choose">;
}

// Lead candidates

/** His grievances still owed: open, or left to fester. */
const unresolved = (liState: LiState) =>
  liState.grievances.filter((item) => item.status === "open" || item.status === "festering");

/** How ripe his conflict is: tension + 2 × unresolved grievances, + 3 while a rupture stands. */
export function ripeness(liState: LiState): number {
  return liState.tension + 2 * unresolved(liState).length + (liState.rupture ? 3 : 0);
}

/** #2156: who may lead the next main chapter: everyone in `cast` whose grievance with her doesn't stand, else all. */
export function leaders(state: RunState, cast: readonly LiId[]): LiId[] {
  const free = cast.filter((li) => !heldAgainst(state.lis[li]));
  return free.length ? free : [...cast];
}

/** The two Lead candidates for the next main chapter, from `cast` (LI ids in cast order) as leaders() allows. */
export function leadCandidates(state: RunState, all: readonly LiId[]): Array<{ li: LiId; reason: LeadReason }> {
  const lastLead = (li: LiId) => state.lis[li]?.lastLead ?? -1;
  const ripe = (li: LiId) => ripeness(state.lis[li] ?? defaultLiState());
  const cast = leaders(state, all);
  const byRecency = cast
    .map((li, order) => ({ li, order }))
    .sort((a, b) => lastLead(a.li) - lastLead(b.li) || a.order - b.order)
    .map(({ li }) => li);
  const leastRecent = byRecency[0];
  if (!leastRecent) return [];
  // Only a conflict that is there at all is ripe: with nothing between anyone, the next least recent leads instead.
  const ripest = cast.reduce<LiId | undefined>(
    (best, li) => (ripe(li) > (best ? ripe(best) : 0) ? li : best),
    undefined,
  );
  const ripeOther = ripest !== undefined && ripest !== leastRecent ? ripest : undefined;
  const second = ripeOther ?? byRecency[1];
  return [
    { li: leastRecent, reason: "least-recent" as const },
    ...(second ? [{ li: second, reason: ripeOther ? ("ripe-conflict" as const) : ("least-recent" as const) }] : []),
  ];
}

// P5 normalization

export interface PlanContext {
  /** Every love interest, in cast order. */
  units: ReadonlyArray<Pick<Unit, "id" | "name">>;
  state: RunState;
  world: Pick<World, "content">;
  number: number;
  lead: LiId;
  /**
   * The climax this chapter must use if it has one, after CLIMAX_STREAK climaxes alike; absent, the planner picks. A
   * route chapter whose stage asks for no confrontation holds none while it is `closer` (S/story/routes-plan.ts).
   */
  climax?: ClimaxKind;
  /** The story arc this chapter belongs to (#1980), when the run has one. */
  arc?: StoryArc | null;
  /** #2046: this chapter may hold a side-with scene (sideWithOpen); without it every side-with mark is dropped. */
  sideWith?: boolean;
  /** The arc's judgment this chapter may close on (#2047, judgmentFor): its question and answers, never which is true. */
  judgment?: ArcJudgment;
  /** This chapter's last node ends on the arc's riddle (riddleChapter), in place of the judgment. */
  riddle?: boolean;
  /** #3169: this chapter holds an animated scene, so one node carries it (animatedNode). */
  animated?: boolean;
  /** #2728: whether the player selected a separate writer for these scenes at plan time (sexHandoff). */
  sex?: boolean;
  /** #3150: her child friends, by name (S/prompts.ts childNames): never in a node that reaches sex. */
  children?: readonly string[];
}

/**
 * Once an arc, of any kind, a chapter ends on a riddle the player answers in one word.
 * It is the arc's middle chapter, so a story in progress gets one in its next arc whose middle is still to come.
 */
export const riddleChapter = (arc: Pick<StoryArc, "from" | "plan">, number: number) =>
  number === arc.from + Math.floor(arc.plan.length / 2);

/** How many climaxes in a row may be the same kind (2, so the two alternate often). */
export const CLIMAX_STREAK = 2;

/** A chapter's climax: the kind of its confrontation or closer node, or null when it has none. */
export function climaxOfChapter(chapter: Pick<Chapter, "nodes"> | undefined): ClimaxKind | null {
  const node = chapter?.nodes.find((candidate) => candidate.kind === "confrontation" || candidate.kind === "closer");
  return node?.kind === "confrontation" || node?.kind === "closer" ? node.kind : null;
}

/**
 * The climax the next chapter must use if it has one: the other kind once the last CLIMAX_STREAK climaxes of `chapters`
 * (climaxChapters, in the order planned) were alike, else null. Chapters without one are skipped.
 */
export function requiredClimax(chapters: ReadonlyArray<Pick<Chapter, "nodes">>): ClimaxKind | null {
  const last = chapters
    .map(climaxOfChapter)
    .filter((kind) => kind !== null)
    .slice(-CLIMAX_STREAK);
  const first = last[0];
  if (last.length < CLIMAX_STREAK || !first || last.some((kind) => kind !== first)) return null;
  return first === "closer" ? "confrontation" : "closer";
}

/** #2046: main chapters that complete between two side-with scenes, so there is one every SIDE_WITH_GAP + 1 at most. */
export const SIDE_WITH_GAP = 3;

/**
 * Whether main chapter `number` may hold a side-with scene: SIDE_WITH_GAP main chapters have completed since the last
 * chapter planned with one. The marker is the stored plans themselves, so nothing new is kept in the run's state. A
 * story with none counts from before chapter 1: chapter 4 is the first that may, and a story already past it (one
 * begun before this) may in its next chapter. Only when the planner finds a real disagreement there; it is never forced.
 * ponytail: a planned side-with scene counts even when it was eased off, or declined, before its pick, so that chapter
 * still spends the gap. Upgrade path: count only chapters whose side-with beat holds a first-play pick.
 */
export function sideWithOpen(mains: ReadonlyArray<Pick<Chapter, "number" | "nodes">>, number: number): boolean {
  const last = mains.filter((chapter) => chapter.nodes.some((node) => node.sideWith)).at(-1)?.number ?? 0;
  return number - last > SIDE_WITH_GAP;
}

/** A love interest named by id or, failing that, by exact name (case-insensitive). */
export function resolveLi(units: PlanContext["units"], value: unknown): LiId | null {
  const key = typeof value === "string" ? value.trim() : "";
  if (!key) return null;
  const byId = units.find((unit) => unit.id === key);
  if (byId) return byId.id;
  const byName = units.filter((unit) => unit.name.trim().toLowerCase() === key.toLowerCase());
  return byName.length === 1 ? byName[0]!.id : null;
}

export const clean = (value: unknown, max = 4000) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export type PlannedChapter = Pick<Chapter, "title" | "tags" | "foil" | "summary" | "nodes" | "ledger" | "questions">;

/**
 * The reply's nodes in the chapter's shape: casts resolved to ids, and `resolves` kept only for grievances still owed,
 * never his grievance with her (#2156: only his repair clears it, and normalizeRepairPlan gives its last node that).
 * Only the hand-off mark can switch writers or add a key image. A cue for Story stays with Story even if the
 * player turns on the hand-off later.
 */
export function planNodes(
  reply: Pick<ChapterPlanReply, "nodes">,
  context: Pick<PlanContext, "units" | "state" | "world" | "sex">,
): ChapterNode[] {
  const { units, state } = context;
  const storyOnly = !context.sex && context.world.content.heat === "explicit";
  const grievanceIds = new Set(
    units.flatMap((unit) => {
      const liState = state.lis[unit.id] ?? defaultLiState();
      const held = heldAgainst(liState) ? liState.rupture?.grievanceId : undefined;
      return unresolved(liState).flatMap((item) => (item.id === held ? [] : [item.id]));
    }),
  );
  return reply.nodes.map((raw, i) => {
    const cast = [...new Set(raw.cast.map((value) => resolveLi(units, value)).filter((li): li is LiId => !!li))];
    const place = clean(raw.place, 120);
    const resolves = (raw.resolves ?? []).map((id) => clean(id, 80)).filter((id) => grievanceIds.has(id));
    return {
      i,
      kind: raw.kind,
      ...(raw.kind === "moment" ? { moment: raw.moment ?? "read-him" } : {}),
      guide: clean(raw.guide),
      cast,
      ...(place ? { place } : {}),
      ...(raw.cg ? { cg: true } : {}),
      ...(resolves.length ? { resolves } : {}),
      ...(context.sex && raw.sex === true ? { sex: true as const } : {}),
      ...(storyOnly && raw.sex === true ? { intimate: true as const } : {}),
    };
  });
}

/**
 * #3169: the node that carries the chapter's animated scene: the one the planner marked. With none or several marked, one
 * with a love interest in it (of those marked, if any), an ordinary scene before a climax and one with a key image
 * before one without, and the last of these. One that names a child friend only when every node does: its picture gets
 * no film (S/art/cg.ts cgPlan).
 */
function animatedNode(
  all: readonly ChapterNode[],
  reply: Pick<ChapterPlanReply, "nodes">,
  children: readonly string[] = [],
): ChapterNode {
  const prefer = (from: readonly ChapterNode[], test: (node: ChapterNode) => unknown) =>
    from.some(test) ? from.filter(test) : from;
  const nodes = prefer(all, (node) => !children.some((name) => mentionsPerson(node.guide, name)));
  const marked = nodes.filter((node) => reply.nodes[node.i]?.animated === true);
  if (marked.length === 1) return marked[0]!;
  const cast = prefer(marked.length ? marked : nodes, (node) => node.cast.length);
  const ordinary = prefer(cast, (node) => node.kind === "beat" || node.kind === "moment");
  return prefer(ordinary, (node) => node.cg).at(-1)!;
}

/** #3150: the first node that reaches sex and names a child friend in its guide, as the repair turn is told; "" for none. */
export function childNodeProblem(nodes: readonly ChapterNode[], children: readonly string[] = []): string {
  for (const node of nodes) {
    const child = node.sex || node.intimate ? children.find((name) => mentionsPerson(node.guide, name)) : undefined;
    if (child)
      return `${child} is a child: node ${node.i + 1} reaches sex, so leave ${child} out of its guide completely`;
  }
  return "";
}

/** The reply's content tags that exist, or the problem when one reaches for a Line. */
export function planTags(
  reply: Pick<ChapterPlanReply, "tags">,
  world: PlanContext["world"],
  subject: "chapter" | "date" = "chapter",
): string[] | string {
  const tags = [
    ...new Set(reply.tags.map((tag) => tag.trim().toLowerCase()).filter((tag) => CHAPTER_TAGS.includes(tag))),
  ];
  const { limits } = effectiveContent(world.content);
  const lines = tags.filter(
    (tag): tag is LimitId => (LIMIT_IDS as readonly string[]).includes(tag) && limits[tag as LimitId] === "line",
  );
  return lines.length ? `the ${subject} reaches for a Line (${lines.join(", ")}); plan around it instead` : tags;
}

/** Only a limit or an actual player choice in recalled canon can excuse an omitted scene at planning time. */
export function planBoundaries(world: World, player: Pick<Player, "name">, units: readonly Unit[], memory: string) {
  return [...contentBoundaries(world, units), ...choiceBoundaries(player, memory, units)];
}

/** A Memory or Date may depart from a promised scene only for a limit or choice from the supplied context. */
export function promisedSceneProblem(marked: boolean, limited: unknown, sources: readonly string[]): string | null {
  if (marked) {
    return limited != null && limited !== false
      ? 'Honour the quoted limit or decision. A plan with "limited" cannot also mark a sex scene.'
      : null;
  }
  const quote = typeof limited === "string" ? limited.trim() : "";
  return quote && sources.some((source) => source.trim() === quote)
    ? null
    : 'Give the promised scene its own guide with sex: true, or quote the limit or earlier decision that prevents it in "limited".';
}

/**
 * The reply's ledger, or the first rule it breaks: conflict seeds never repeat a love interest's last two kinds of
 * angst (counting seeds planted earlier in this plan), at most one open misunderstanding each, one two chapters old is
 * resolved now (`main`, which counts main chapters), and (`main`) an off-screen line for every love interest absent.
 */
export function planLedger(
  reply: ChapterPlanReply,
  context: Pick<PlanContext, "units" | "state" | "number">,
  present: ReadonlySet<LiId>,
  { main, idPrefix, knows }: { main: boolean; idPrefix: string; knows: readonly LiId[] },
): ChapterLedger | string {
  const { units, state, number } = context;
  const ledger: ChapterLedger = { relationship: [], conflict: [], offscreen: [] };
  for (const row of reply.ledger.relationship) {
    const li = resolveLi(units, row.li);
    const line = clean(row.line, 600);
    if (li && line) ledger.relationship.push({ li, line });
  }
  // Only the conflicts the planner was shown (S/prompts.ts knownRows): one from another love interest's own chapter is
  // neither escalated, resolved nor owed here.
  const openConflicts = knownRows(state.ledgers.conflicts, knows).filter((row) => row.status === "open");
  const resolved = new Set<string>();
  // The kinds planted earlier in this plan, per love interest: they count as his newest angst and open conflicts.
  const plantedNow = new Map<LiId, string[]>();
  let planted = 0;
  for (const row of reply.ledger.conflict) {
    const li = resolveLi(units, row.li);
    const type = clean(row.type, 80).toLowerCase();
    if (!li) continue;
    if (row.action === "plant") {
      if (!(ANGST_TYPES as readonly string[]).includes(type))
        return `conflict type must be one of: ${ANGST_TYPES.join(", ")}`;
      const sofar = plantedNow.get(li) ?? [];
      const recent = [...(state.lis[li]?.angst ?? []), ...sofar].slice(-2);
      if (recent.includes(type)) {
        return `a new ${type} conflict for ${li} repeats one of their last two kinds of angst (${recent.join(", ")})`;
      }
      if (
        type === "misunderstanding" &&
        (sofar.includes("misunderstanding") ||
          openConflicts.some((open) => open.li === li && open.type === "misunderstanding" && !resolved.has(open.id)))
      ) {
        return `${li} already has an open misunderstanding; resolve it before planting another`;
      }
      plantedNow.set(li, [...sofar, type]);
      planted += 1;
      ledger.conflict.push({ id: `${idPrefix}-${planted}`, li, type, action: "plant" });
      continue;
    }
    const open = openConflicts.find((item) => item.id === clean(row.id, 80));
    if (!open) continue;
    if (row.action === "resolve") resolved.add(open.id);
    ledger.conflict.push({ id: open.id, li: open.li, type: open.type, action: row.action });
  }
  if (main) {
    const overdue = openConflicts.find(
      (open) => open.type === "misunderstanding" && number - open.chapter >= 2 && !resolved.has(open.id),
    );
    if (overdue) return `the misunderstanding ${overdue.id} must be resolved in this chapter`;
  }
  for (const row of reply.ledger.offscreen) {
    const li = resolveLi(units, row.li);
    const line = clean(row.line, 600);
    if (li && line && !present.has(li) && !ledger.offscreen.some((entry) => entry.li === li)) {
      ledger.offscreen.push({ li, line });
    }
  }
  if (main) {
    const absent = units
      .map((unit) => unit.id)
      .filter((li) => !present.has(li) && !ledger.offscreen.some((entry) => entry.li === li));
    if (absent.length)
      return `ledger.offscreen needs a line for every love interest not in the chapter: ${absent.join(", ")}`;
  }
  return ledger;
}

/** The plan in the chapter's shape, or the first rule it breaks (the repair turn names it). */
export function normalizeChapterPlan(reply: ChapterPlanReply, context: PlanContext): PlannedChapter | string {
  const { units, number, lead } = context;
  const ids = units.map((unit) => unit.id);
  const solo = lead === "";
  const needsFoil = !solo && units.length > 1;
  const foil = needsFoil ? resolveLi(units, reply.foil) : null;
  if (needsFoil && (!foil || foil === lead)) return "foil must be the id of a love interest other than the Lead";
  if (reply.nodes.length < NODES_MIN || reply.nodes.length > NODES_MAX) {
    return `the chapter needs ${NODES_MIN} to ${NODES_MAX} nodes, not ${reply.nodes.length}`;
  }
  const nodes = planNodes(reply, context);
  const childProblem = childNodeProblem(nodes, context.children);
  if (childProblem) return childProblem;
  const moments = nodes.filter((node) => node.kind === "moment").length;
  if (solo && moments > 2) return "a protagonist-led chapter allows at most 2 moment nodes";
  if (!solo && (moments < 1 || moments > 2)) return `the chapter needs 1 or 2 moment nodes, not ${moments}`;
  // A chapter that does not build to a climax has none.
  const climaxes = nodes.filter((node) => node.kind === "confrontation" || node.kind === "closer");
  if (solo && climaxes.length) return "a protagonist-led chapter has no confrontation or closer; use ordinary beats";
  if (climaxes.length > 1) {
    return `the chapter has at most one climax node (a confrontation or a closer), not ${climaxes.length}`;
  }
  const climax = climaxes[0];
  if (climax && climax.i < nodes.length - 2) return `the ${climax.kind} must be the second-to-last or last node`;
  if (climax && context.climax && climax.kind !== context.climax) {
    return `this chapter's climax must be a ${context.climax} node, not a ${climax.kind}: the last two climaxes were both ${climax.kind}s`;
  }
  // Its trust, first and grievance are the Lead's: a Closer is played with them.
  if (climax?.kind === "closer" && !climax.cast.includes(lead)) return "the Lead must be in the closer node";
  // A node may be the protagonist's alone (#1955), but a moment and the climax are played with a love interest.
  const empty = nodes.find((node) => node.kind !== "beat" && !node.cast.length);
  if (empty) return `the ${empty.kind} node ${empty.i + 1} needs a love interest in its cast`;
  // #3169: the animated scene's key image comes on top of the two.
  if (context.animated) Object.assign(animatedNode(nodes, reply, context.children), { animated: true, cg: true });
  if (nodes.filter((node) => node.cg && !node.animated).length > 2) return "at most 2 nodes may have cg";
  if (!solo && !nodes.some((node) => node.cast.includes(lead))) return "the Lead must appear in the chapter";
  if (foil && !nodes.some((node) => node.cast.includes(foil))) return "the Foil must appear in at least one node";
  const present = new Set(nodes.flatMap((node) => node.cast));
  const arc = context.arc ?? null;
  const scheduledCast = arc?.plan.find((entry) => entry.n === number)?.appearances ?? [];
  const missingCast = scheduledCast.filter((li) => ids.includes(li) && !present.has(li));
  if (missingCast.length) return `the arc requires these love interests on the page: ${missingCast.join(", ")}`;
  // #1983: an arc that brings someone in introduces them on the page beside another love interest.
  const debut = arc?.newcomer?.li ?? null;
  if (debut && arc && number === arc.from && ids.includes(debut)) {
    const withThem = nodes.some((node) => node.cast.includes(debut) && node.cast.some((li) => li !== debut));
    if (!withThem) {
      return `this chapter brings ${debut} in: one node must hold them beside another love interest`;
    }
  }
  if (!solo && number === 1) {
    const missing = ids.filter((li) => !present.has(li));
    if (missing.length) return `chapter 1 must bring in every love interest; missing: ${missing.join(", ")}`;
  }
  // #1980: the arc's schedule is what makes a reveal real. A scheduled chapter must place it on a node (with its holder
  // when it is a piece); a node in an unscheduled chapter is dropped, so a hallucinated early reveal cannot land; the
  // arc's last chapter carries its big event in the climax (a breathing arc's has none, so its climax is optional).
  const scheduled = arc ? revealAt(arc, number) : undefined;
  if (scheduled) {
    const index = typeof reply.revealNode === "number" ? reply.revealNode : -1;
    const node = nodes.find((entry) => entry.i === index);
    if (!node) return "this chapter is scheduled to reveal something: set revealNode to the node that carries it";
    if (scheduled.kind === "piece" && scheduled.li && !node.cast.includes(scheduled.li)) {
      const holder = units.find((unit) => unit.id === scheduled.li);
      return `${holder?.name ?? scheduled.li} must be in the node that reveals their part of the mystery`;
    }
    node.reveal = scheduled.kind === "truth" ? { kind: "truth" } : { kind: "piece", li: scheduled.li! };
  }
  const final = nodes.at(-1)!;
  if (arc && number === arc.endsAt && (climax || arc.endsWith)) {
    if (solo) {
      if (final.kind !== "beat") return "the arc's big event needs an ordinary beat as the last node";
      final.arcEvent = true;
    } else {
      if (!climax) return "this is the arc's last chapter: it ends on a climax node that carries its big event";
      if (reply.eventNode !== climax.i)
        return "this is the arc's last chapter: set eventNode to the climax node's index";
      climax.arcEvent = true;
    }
  }
  // #2046: one side-with scene at most, on the first marked node it fits, and only while one may come. Any other mark
  // is dropped, never repaired, so the scene is never forced. Never the riddle's node: the riddle takes its last
  // segment, where the side-with choice may be.
  const side =
    !solo && context.sideWith
      ? nodes.find(
          (node) =>
            !(context.riddle && node === final) && reply.nodes[node.i]?.sideWith === true && sideWithFits(node, units),
        )
      : undefined;
  if (side) side.sideWith = true;
  // #2047: the last node may close on the arc's judgment, unless it is the climax: a stance game holds no big choice.
  const climaxLast = final.kind === "confrontation" || final.kind === "closer";
  if (context.riddle) {
    if (climaxLast) return "this chapter's last node ends on a riddle: put any climax second-to-last";
    final.riddle = true;
  } else if (context.judgment && !climaxLast) {
    final.judgment = { question: context.judgment.question, answers: [...context.judgment.answers] };
  }
  const tags = planTags(reply, context.world);
  if (typeof tags === "string") return tags;
  const ledger = planLedger(reply, context, present, { main: true, idPrefix: `c${number}`, knows: solo ? [] : [lead] });
  if (typeof ledger === "string") return ledger;
  // #2503: the planner's questions about the protagonist, each on a node of this plan; any other is dropped, never
  // repaired, so asking never fails a plan.
  const questions = validItems(PlanQuestionSchema, reply.ask)
    .map((entry) => ({ node: entry.node, question: entry.question.trim() }))
    .filter((entry) => entry.question && entry.node < nodes.length)
    .slice(0, QUESTIONS_MAX);
  return {
    title: clean(reply.title, 200),
    tags,
    ...(foil ? { foil } : {}),
    summary: clean(reply.summary, 1200),
    nodes,
    ledger,
    ...(questions.length ? { questions } : {}),
  };
}

// Planning

/** #2982: each run's next arc or main chapter plan: the one running, else the last that failed, until the next starts. */
const plans = new Map<string, StoryPlanView>();

/**
 * #2982: `work`, an arc's or main chapter's plan past its gates, kept in the run's plan status for GET /story, which a
 * Story screen whose request was lost (a locked phone, a closed app) reads: `planning` while it runs, the route's
 * answer once it fails (a Cancel's stop is forgotten), and nothing once it is saved. In memory only: a restart, which
 * stops the plan, forgets it too.
 */
async function tracked<T>(
  runId: string,
  plan: Pick<StoryPlanView, "kind" | "target" | "number">,
  cancelled: () => boolean,
  work: () => Promise<T>,
): Promise<T> {
  const running: StoryPlanView = { ...plan, state: "planning" };
  plans.set(runId, running);
  try {
    return await work();
  } catch (error) {
    if (plans.get(runId) === running && !cancelled())
      plans.set(runId, { ...plan, state: "failed", ...errorReply(error) });
    throw error;
  } finally {
    if (plans.get(runId) === running) plans.delete(runId);
  }
}

/** The main chapters planned so far, by number. */
export async function mainChapters(store: OtomeStore, runId: string): Promise<Chapter[]> {
  return (await store.listRun("chapter", runId))
    .map((record) => normalizeChapter(record.data))
    .filter((chapter): chapter is Chapter => !!chapter && chapter.kind === "main")
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
}

/**
 * The chapters whose climaxes the streak counts (requiredClimax): main and route chapters together, in the
 * order they were planned. Counting main chapters alone let every route chapter between them hold a confrontation.
 */
export async function climaxChapters(store: Pick<OtomeStore, "listRun">, runId: string): Promise<Chapter[]> {
  return (await store.listRun("chapter", runId))
    .map((record) => normalizeChapter(record.data))
    .filter((chapter): chapter is Chapter => !!chapter && (chapter.kind === "main" || chapter.kind === "route"))
    .sort((a, b) => a.plannedAt.localeCompare(b.plannedAt));
}

/**
 * The arc's judgment (#2047) main chapter `number` may close on: only in a chapter the arc planner listed, and only while
 * no earlier chapter of the arc whose last node carried it ended on a picked big choice. Every earlier chapter is
 * complete when the next is planned (nextMain), so its canon is settled.
 */
export async function judgmentFor(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  arc: StoryArc,
  mains: readonly Chapter[],
  number: number,
): Promise<ArcJudgment | null> {
  const judgment = arc.judgment;
  if (!judgment?.chapters.includes(number)) return null;
  // ponytail: any big choice picked on a last node that carried the judgment spends it, because a beat does not record
  // which kind of big choice it was; that keeps it to once per arc and errs toward offering it less. Upgrade path: the
  // narrator tags its judgment choice and the beat keeps the tag.
  for (const chapter of mains) {
    if ((chapter.number ?? 0) < arc.from || !chapter.nodes.at(-1)?.judgment) continue;
    const beat = await readBeat(store, runId, chapter.key, chapter.nodes.length - 1);
    const cut = beat?.easedOff?.at ?? Infinity;
    const picked = beat?.choices.some(
      (choice) => choice.kind === "big" && choice.at <= cut && !!beat.choiceCanon[choice.id],
    );
    if (picked) return null;
  }
  return { question: judgment.question, answers: judgment.answers };
}

/** The number the next main chapter takes, and whether the player may start it (the latest one is done). */
function nextMain(chapters: readonly Chapter[], state: RunState): { number: number; open: boolean } {
  const latest = chapters.at(-1);
  if (!latest) return { number: 1, open: true };
  return { number: (latest.number ?? chapters.length) + 1, open: !!state.chapters[latest.key]?.completed };
}

/**
 * Plans the next main chapter with `lead` (POST /chapters/next). Idempotent: the chapter that number already has is
 * returned as it is. 409 `conflict` while the latest chapter is unfinished, 404 for a love interest not in the run,
 * and 409 `locked` for one leaders() refuses (#2156). #2982: written in the run's plan lane, so nothing but another
 * plan waits for it, and kept in the plan status (tracked) but for the finale, which the Story screen plans as an
 * arc's chapters are.
 */
export async function planNextChapter(
  deps: ChapterDeps,
  runId: string,
  lead: LiId,
  {
    debugMode,
    signal,
    finale = false,
    background,
  }: {
    debugMode: boolean;
    signal?: AbortSignal;
    /** #2459: the story's finale (S/story/ending.ts): planned outside any arc, with no riddle or judgment. */
    finale?: boolean;
    /** #3107: the finale, planned while the player goes on: checked again before it is saved (saveSideStory). */
    background?: boolean;
  },
): Promise<Chapter> {
  const found = await readRun(deps.store, runId);
  if (!found) throw notFound("Otome Hearth story");
  let run = found;
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  const cast = Object.keys(run.state.lis).filter((li) => run.units.some((unit) => unit.id === li && unit.bible));
  const solo = lead === "" && !finale;
  if (!cast.length || (!solo && !cast.includes(lead))) throw notFound("love interest");
  if (!solo && !leaders(run.state, cast).includes(lead)) {
    throw locked("They need space, and can't lead a chapter until you make it right.");
  }
  const mains = await mainChapters(deps.store, runId);
  // #2459: after the finale, the story goes on only to its epilogue.
  if (!finale && (run.state.ended || mains.some((chapter) => chapter.ending === "finale"))) {
    throw locked("The story is ending: no more chapters come.");
  }
  const { number, open } = nextMain(mains, run.state);
  const key = mainChapterKey(number);
  if (!open) {
    throw conflict("Finish the current chapter before starting the next one.");
  }
  const read = () => deps.store.readDoc(chapterId(runId, key), normalizeChapter);
  const write = async (): Promise<Chapter> => {
    signal?.throwIfAborted();
    // #3227: what the bibles miss since someone joined, before the plan reads them.
    if (!finale && (await catchUp(deps, runId, run, { debugMode, signal })))
      run = (await readRun(deps.store, runId)) ?? run;
    const units = cast.map((li) => run.units.find((unit) => unit.id === li)!);
    const climax = solo ? null : requiredClimax(await climaxChapters(deps.store, runId));
    const sideWith = !solo && sideWithOpen(mains, number);
    // #1980: the arc this chapter belongs to, planned right here when the run has none covering it (the first arc, or
    // the one after a finished one). Planned inline, never through a nested readOrGenerate: that would queue behind
    // this task on the run's plan lane and hang.
    const arcs = await listArcs(deps.store, runId);
    const covering = arcCovering(arcs, number);
    // #1983: an arc that has ended waits for the player's choice before the next chapter is planned. The first arc
    // of a run, and an arc still being played, plan here as they do; a finished one does not.
    const latest = arcs.at(-1);
    if (!finale && !covering && latest && nextMain(mains, run.state).number > latest.endsAt) {
      throw conflict("Choose how the story goes on.");
    }
    // #2459: the finale ends the arc in progress, or follows the last one; it never plans an arc of its own.
    const finaleArc = finale ? (covering ?? latest ?? null) : null;
    const arcMemory =
      covering || finale
        ? null
        : await recallText(deps, runId, {
            job: "structured",
            cast: [],
            continues: "main",
            query: { plan: run.player.goal ?? "", speakers: units.map((unit) => unit.name) },
            signal,
            debugMode,
          });
    // #2459: a finale in a story that never had an arc (one from before arcs) is planned with none.
    const arc: StoryArc | null =
      covering ??
      finaleArc ??
      (finale
        ? null
        : await planArc(
            deps,
            runId,
            {
              world: run.world,
              player: await withPersonaStoryAbout(deps.runtime, run.player),
              units,
              state: run.state,
              memory: arcMemory!.text,
              previous: arcs,
              chapters: mains,
              number: arcs.length + 1,
              from: number,
            },
            { debugMode, ...(signal ? { signal } : {}), memory: arcMemory! },
          ));
    // #3169: a chapter outside every arc has none (animatedScene).
    const animated = videosOn(run.world) ? animatedScene(arc, number) : null;
    const riddle = finale || !arc ? false : riddleChapter(arc, number);
    const judgment = riddle || finale || !arc ? null : await judgmentFor(deps.store, runId, arc, mains, number);
    // #2459: the finale tells the mystery's truth if no arc has yet, nor schedules it for this very chapter.
    const truthTold =
      finale &&
      (revealedSoFar(arcs, mains, run.state, number).truth ||
        (!!covering && revealAt(covering, number)?.kind === "truth"));
    // #2127: the thoughts waiting now, after the arc's plan: `run.state` was read before this task was queued.
    const thoughts = (await deps.store.readDoc(stateId(runId), normalizeState))?.thoughts ?? null;
    // ponytail: private recalls for the Lead only, since the planner picks the Foil (cast [lead, foil]).
    // The Lead's own route and repair chapters reach the plan; the Foil's and everyone else's never do, in recall
    // (S/story/canon.ts mayKnow) or in the ledgers (S/prompts.ts knownTo), but for the last Character Story, whoever's
    // it is, titled private between the protagonist and its love interest (#2126, `lastStory`). Upgrade path: a
    // second recall for the Foil after the plan names them, or keep [lead] so another love interest's private canon
    // never reaches the node guides.
    const leadUnit = units.find((unit) => unit.id === lead);
    const leadName = leadUnit?.name ?? "";
    const others = units.filter((unit) => unit.id !== lead).map((unit) => unit.name);
    const purpose = arc?.plan.find((entry) => entry.n === number)?.purpose ?? "";
    const recallOptions: RecallTextOptions = {
      job: "structured",
      cast: solo ? [] : [lead],
      continues: "main",
      // The recalls follow the Lead, so they go after the story context the chapter's scenes share (#2066, #2091).
      cached: {},
      // As every scene of the chapter is, so the story context stays theirs (S/story/beats.ts generateBeat).
      lastStory: true,
      // #3132: the small memories, by what this chapter is about. What the lead wants is the same in every chapter, so it
      // only stands in for a purpose the arc doesn't give.
      query: {
        plan: purpose || ((solo ? run.player.goal : leadUnit?.bible?.want) ?? ""),
        cues: [thoughts?.text ?? ""],
        speakers: units.map((u) => u.name),
      },
      // Long-term recall (see the header): their own chapters and public events from other main chapters,
      // saved below for its scenes.
      recallLed: solo ? null : lead,
      chooseBy: [
        purpose,
        solo
          ? (run.player.goal ?? "")
          : others.length
            ? `${leadName} leads, with ${others.join(", ")}.`
            : `${leadName} leads.`,
        thoughts?.text ?? "",
      ],
      signal,
      debugMode,
    };
    const memory = await recallText(deps, runId, recallOptions);
    const context: PlanContext = {
      units,
      state: run.state,
      world: run.world,
      number,
      lead,
      arc,
      sideWith,
      sex: sexHandoff(run.world),
      children: childNames(run.friends),
      ...(climax ? { climax } : {}),
      ...(judgment ? { judgment } : {}),
      ...(riddle ? { riddle } : {}),
      ...(animated ? { animated: true } : {}),
    };
    const { value, connectionId } = await generateJson(deps, {
      runId,
      job: "structured",
      label: `chapter-plan/${key}`,
      messages: chapterPlanMessages({
        world: run.world,
        player: await withPersonaStoryAbout(deps.runtime, run.player),
        units,
        state: run.state,
        number,
        lead,
        memory: memory.text,
        recalls: memory.recalls?.text ?? "",
        climax,
        lastClimax: climaxOfChapter(mains.at(-1)),
        // #2459: a finale after the last arc ended is in none, as its scenes' story context has it (S/story/beats.ts).
        arc: finale && !covering ? null : arc,
        sideWith,
        judgment: !!judgment,
        riddle,
        thoughts: thoughts?.text ?? "",
        // #2932: every main chapter before this one, which is not written yet.
        earlier: mains,
        // It picks up from the last Character Story when that is the newest thing that happened (S/story/canon.ts).
        handOff: memory.handOff ?? "",
        // The scenes read the story context it caches only on the same connection (#2091).
        sharesCache: resolveConnectionId(run.world, "structured") === resolveConnectionId(run.world, "narration"),
        friends: friendCards(run, "main"),
        ...(finale ? { finale: { truth: truthTold ? "" : run.world.mystery.truth } } : {}),
        animated,
      }),
      memory,
      schema: ChapterPlanSchema,
      normalize: (reply) => {
        const plan = normalizeChapterPlan(reply, context);
        return typeof plan === "string" ? plan : reply;
      },
      maxTokens: 10000,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const plan = normalizeChapterPlan(value, context) as PlannedChapter;
    // #2459: the finale tells the truth when no arc has, as an arc's last chapter would: on its last node free of a
    // reveal, unless the plan already put it on one.
    if (
      finale &&
      !truthTold &&
      !!run.world.mystery.truth.trim() &&
      !plan.nodes.some((n) => n.reveal?.kind === "truth")
    ) {
      const at = plan.nodes.map((node) => !node.reveal).lastIndexOf(true);
      if (at >= 0) plan.nodes = plan.nodes.map((node, i) => (i === at ? { ...node, reveal: { kind: "truth" } } : node));
    }
    // #2676: its scenes recall by its places too (S/story/canon.ts recallAtPlaces).
    const placed = await recallAtPlaces(
      deps,
      runId,
      recallOptions,
      memory,
      plan.nodes.map((node) => node.place),
    );
    const chapter: Chapter = {
      key,
      kind: "main",
      number,
      lead,
      ...(arc ? { arc: arc.number } : {}),
      ...plan,
      ...(finale ? { ending: "finale" as const } : {}),
      plannedAt: new Date().toISOString(),
      connectionId,
      ...(thoughts ? { thoughts: thoughts.text } : {}),
      ...(placed.recalled ? { recalled: placed.recalled, recallPieces: placed.recallPieces } : {}),
      // The story context the plan read, which every scene of the chapter sends (S/story/beats.ts). #2614:
      // marked with the memory size it was read at; one read while the timeline is owed the upkeep is not current.
      // #2676: or the one chosen again at its places.
      ...(placed.text ? { context: chapterContextOf(placed) } : {}),
    };
    const save = async () => {
      const saved = await deps.store.mutateDoc(
        runDocTarget("chapter", chapterId(runId, key)),
        normalizeChapter,
        (current) => current ?? chapter,
      );
      // ponytail: the thoughts are let go only here, after the chapter is saved, so a state write that gives up on a
      // conflict (409 after its retries) leaves them waiting for the following chapter too. Ceiling: a rare conflict.
      // Upgrade path: let them go, by their time, wherever a saved main chapter that carries them is read back.
      await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => {
        const chapters = state.chapters[key]
          ? state.chapters
          : { ...state.chapters, [key]: { beatsRead: 0, completed: null, applied: [] } };
        // The ones this plan read, by their time: thoughts sent while it was written wait for the next chapter.
        const used = !!thoughts && state.thoughts?.at === thoughts.at;
        return chapters === state.chapters && !used
          ? state
          : { ...state, chapters, ...(used ? { thoughts: null } : {}) };
      });
      return saved ?? chapter;
    };
    return saveSideStory(deps.store, runId, { background, signal }, run.world, undefined, save);
  };
  const plan = { kind: "chapter" as const, target: solo ? SOLO_PLAN_TARGET : lead, number };
  return readOrGenerate(planLane(runId), read, () =>
    finale ? write() : tracked(runId, plan, () => !!signal?.aborted, write),
  );
}

/**
 * POST /runs/:run/arcs {choice} (#1983): plan the arc that follows a finished one, as the player asked. One document
 * is written and nothing else, so a lost request cannot half-apply. The gates, the newcomer's arrival and the plan are
 * one task in the run's plan lane (#2982: nothing but another plan waits for it, and a lost request does not stop it):
 * a repeat call made while the first plans (another tab, a tap after coming back to Story) waits, then gets the 409
 * without a model call or a second newcomer. 409 while the current arc is unfinished or a next arc already exists. `survey`, the player's survey of the arc just finished, goes to the arc's plan and nowhere
 * else.
 * #2689: before the plan, one more call writes what the arc just finished changed in the cast into their bibles
 * (S/story/growth.ts), so the arc is planned from who they are now. It is made once for that arc: after a plan that
 * failed, the next tap finds it done and pays for the plan alone. It fails the tap as a failed plan does.
 */
export async function startArc(
  deps: BeatDeps & GrowthDeps,
  runId: string,
  choice: StoryArc["choice"]["kind"],
  {
    debugMode,
    newcomer,
    arrive,
    survey,
  }: {
    debugMode: boolean;
    newcomer?: { id: LiId; name: string };
    /** Writes the newcomer, called only once every gate above has passed (#1983): a refused choice writes no one. */
    arrive?: () => Promise<{ id: LiId; name: string }>;
    /** The player's survey of the arc just finished (SH/survey.ts), for the arc's plan alone. */
    survey?: ArcSurvey;
  },
): Promise<StoryArc> {
  return runForeground(planLane(runId), async () => {
    const run = await readRun(deps.store, runId);
    if (!run) throw notFound("Otome Hearth story");
    if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
    const arcs = await listArcs(deps.store, runId);
    const latest = arcs.at(-1);
    if (!latest) throw conflict("This story has no arc yet: plan a chapter first.");
    const mains = await mainChapters(deps.store, runId);
    // #2459: after the finale, no arc comes.
    if (run.state.ended || mains.some((chapter) => chapter.ending === "finale")) {
      throw locked("The story is ending: no more arcs come.");
    }
    if (arcRead(latest, mains, run.state) < latest.plan.length) {
      throw conflict("Finish the current arc before choosing the next one.");
    }
    if (arcs.some((arc) => arc.number === latest.number + 1)) {
      throw conflict("The next arc is already planned.");
    }
    if (choice === "newcomer" && !newcomer && !arrive) {
      throw badRequest("Say who arrives, or choose another way on.");
    }
    // #2982: past the gates the plan is kept in the plan status (tracked), the newcomer's arrival included.
    let signal: AbortSignal | undefined;
    const plan = { kind: "arc" as const, target: choice, number: latest.number + 1 };
    return tracked(
      runId,
      plan,
      () => !!signal?.aborted,
      async () => {
        const arriving = newcomer ?? (arrive ? await arrive() : undefined);
        // The newcomer is written before the arc, so a plan that fails, is declined or is cancelled takes them back:
        // nobody stays in the cast that no arc introduces (#1985). Their paid bible is kept for the same arrival's next
        // attempt. A rollback never hides the original failure.
        const rollback = async () => {
          if (!arriving || newcomer) return;
          await removeLoveInterest(deps, runId, arriving.id).catch(() => undefined);
        };
        const cast = Object.keys(run.state.lis).filter((li) => run.units.some((unit) => unit.id === li && unit.bible));
        const units = cast.map((li) => run.units.find((unit) => unit.id === li)!);
        const from = mains.at(-1) ? (mains.at(-1)!.number ?? mains.length) + 1 : 1;
        try {
          return await cancellable(deps, planLane(runId), async (stop) => {
            signal = stop;
            const memory = await recallText(deps, runId, {
              job: "structured",
              cast: [],
              continues: "main",
              query: { plan: run.player.goal ?? "", speakers: units.map((unit) => unit.name) },
              signal: stop,
              debugMode,
            });
            // #2689: someone who arrived on this tap is the next arc's newcomer; the arc that ended is not theirs.
            await growBibles(
              deps,
              runId,
              {
                world: run.world,
                arc: latest,
                units,
                friends: friendCards(run, "main"),
                state: run.state,
                player: run.player,
                memory: memory.text,
              },
              { debugMode, signal: stop, memory },
            );
            // The story as it stands now, for the same cast: the bibles that call changed, and the world's settings
            // (its Heat) as they are after the wait, which a change in Settings meanwhile may have moved.
            const now = (await readRun(deps.store, runId)) ?? run;
            return planArc(
              deps,
              runId,
              {
                world: now.world,
                player: await withPersonaStoryAbout(deps.runtime, now.player),
                units: cast.flatMap((li) => now.units.filter((unit) => unit.id === li && unit.bible)),
                state: now.state,
                memory: memory.text,
                previous: arcs,
                chapters: mains,
                number: latest.number + 1,
                from,
                choice,
                ...(arriving && choice === "newcomer" ? { newcomer: arriving } : {}),
                ...(survey ? { survey } : {}),
              },
              { debugMode, signal: stop, memory },
            );
          });
        } catch (error) {
          await rollback();
          throw error;
        }
      },
    );
  });
}

// The story view

/**
 * GET /runs/:run/story: every chapter planned so far but dates, the next main chapter's candidates when it may start,
 * each love interest's stage and next route chapter, a repair for each rupture, and each side waiting (#2155).
 * And `open`, every story open to play, the dates and hangouts `chapters` leaves out too, and `plan`, the next arc's or
 * main chapter's plan running or failed (#2982, tracked).
 */
/** The prologue first, then main chapters by number, then every other chapter. */
const storyOrder = (key: string) => (key === PROLOGUE_KEY ? 0 : (mainChapterNumber(key) ?? Infinity));
/** The Story screen's chapter order: storyOrder, then the order planned. The Album's chapter themes keep it too. */
export const byStoryOrder = (a: Chapter, b: Chapter) =>
  storyOrder(a.key) - storyOrder(b.key) || a.plannedAt.localeCompare(b.plannedAt);

export async function storyView(deps: { store: OtomeStore }, runId: string): Promise<StoryView> {
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const all = (await deps.store.listRun("chapter", runId))
    .map((record) => normalizeChapter(record.data))
    .filter((chapter): chapter is Chapter => !!chapter);
  // Dates are played from Dates, not listed with the story.
  const chapters = all
    // #2458: hangouts are played from the Album's Hangouts tab, as dates are from theirs.
    .filter((chapter) => chapter.kind !== "date" && chapter.friendStory?.kind !== "hangout")
    .sort(byStoryOrder);
  const arcs = await listArcs(deps.store, runId);
  const entryOf = (chapter: Chapter): StoryChapterEntry => {
    const progress = run.state.chapters[chapter.key];
    const arc = chapter.number != null ? arcCovering(arcs, chapter.number) : undefined;
    return {
      key: chapter.key,
      kind: chapter.kind,
      title: chapter.title,
      ...(chapter.li ? { li: chapter.li } : {}),
      ...(chapter.kind === "route" && chapter.stage ? { stage: chapter.stage } : {}),
      lead: chapter.lead,
      state: progress?.completed ? "done" : "in-progress",
      beatsRead: progress?.beatsRead ?? 0,
      nodes: chapter.nodes.length,
      ...(arc ? { arc: arc.number } : {}),
      // #2458, #2459: a friend's story and the ending name themselves in the list.
      ...(chapter.friendStory
        ? {
            friendStory: {
              kind: chapter.friendStory.kind,
              friends: chapter.friendStory.friends,
              ...(chapter.friendStory.level ? { level: chapter.friendStory.level } : {}),
            },
          }
        : {}),
      ...(chapter.ending ? { ending: chapter.ending } : {}),
    };
  };
  const entries = chapters.map(entryOf);
  // Every story open to play: each chapter not read to its end that its screen opens by key (the reader, or
  // the date screen for a date), a main chapter first, then the oldest first. Left out: a date without its plan (the
  // date screen lists none), a route chapter while his rupture stands (S/story/beats.ts refuses its scenes), and every
  // chapter once the story has ended (it is then read again but never counted, so it could never leave the list).
  const openChapters = run.state.ended
    ? []
    : all
        .filter(
          (chapter) =>
            !run.state.chapters[chapter.key]?.completed &&
            (chapter.kind !== "date" || !!chapter.date) &&
            !(chapter.kind === "route" && !!chapter.li && !!run.state.lis[chapter.li]?.rupture),
        )
        .sort(
          (a, b) => Number(b.kind === "main") - Number(a.kind === "main") || a.plannedAt.localeCompare(b.plannedAt),
        );
  // An item's own story says which kind of item it came from; the items are read once, and only when one may be.
  const items = openChapters.some((chapter) => isItemStoryKey(chapter.key)) ? await readItems(deps.store, runId) : [];
  const ready = run.world.forge.phase === "ready";
  const cast = Object.keys(run.state.lis).filter((li) => run.units.some((unit) => unit.id === li && unit.bible));
  const { number, open } = nextMain(
    chapters.filter((chapter) => chapter.kind === "main"),
    run.state,
  );
  // #1980: the arc being played, once there is one; its length and progress are all the screen needs.
  const current = arcs.at(-1);
  const arcReading = current ? arcRead(current, chapters, run.state) : 0;
  const arc = current ? toArcView(current, arcReading) : null;
  // #1983: once an arc ends, the next one waits for the player's choice; until it is made there is no next chapter.
  const ended = !!arc?.done && !arcs.some((entry) => entry.number === current!.number + 1);
  // #2459: once the finale is planned, no other main chapter or arc comes.
  const ending = endingView(
    run,
    chapters.filter((chapter) => chapter.kind === "main"),
    await readEpilogue(deps, runId),
  );
  const closing = !!ending.finale || !!run.state.ended;
  const arcChoice = ended && !closing ? arcChoiceFor(run.state) : null;
  // #2459: an ended story offers nothing more to play: no repair, extra or bond story, nor his side.
  const playable = ready && !run.state.ended;
  return {
    chapters: entries,
    open: openChapters.map((chapter): OpenStoryEntry => {
      const item = isItemStoryKey(chapter.key)
        ? items.find((entry) => itemStoryKey(entry.id) === chapter.key)
        : undefined;
      return { ...entryOf(chapter), ...(item ? { item: item.kind } : {}) };
    }),
    next:
      ready && open && cast.length && !ended && !closing
        ? { kind: "main", number, candidates: leadCandidates(run.state, cast) }
        : null,
    routes: ready ? routeEntries(run.state, cast) : [],
    repairs: playable ? repairOffers(chapters, run.state, cast) : [],
    arc,
    arcChoice,
    // #2025: an extra story unlocked and not written yet, per love interest (S/items/prestige.ts writes it on the tap).
    prestige: playable
      ? cast.flatMap((li) => {
          const liState = run.state.lis[li];
          const played = bondStoriesPlayed(run.state.chapters, li);
          // The extra stories open at the last bond rank, not merely past the finale.
          const n =
            bondRankOf(liState?.points ?? 0, (liState?.stage ?? 0) >= LAST_STAGE, played) === BOND_MAX_LEVEL
              ? nextPrestige(
                  liState?.points ?? 0,
                  chapters.filter((chapter) => chapter.prestige && chapter.li === li).length,
                  true,
                )
              : null;
          return n ? [{ li, key: prestigeKey(li, n) }] : [];
        })
      : [],
    // Each love interest's bond rank whose story is waiting, once his finale is read (S/story/bond.ts).
    bond: playable
      ? cast.flatMap((li) => {
          const liState = run.state.lis[li];
          if (!liState) return [];
          const played = bondStoriesPlayed(run.state.chapters, li);
          const rank = waitingBondRank(liState, played);
          return rank && !chapters.some((chapter) => chapter.key === bondStoryKey(li, rank.level))
            ? [{ li, key: bondStoryKey(li, rank.level), rank: rank.level, name: rank.name }]
            : [];
        })
      : [],
    // #2155: each love interest's side waiting in Routes, or being read (S/story/his-side.ts).
    hisSides: playable ? hisSideOffers(chapters, run.state, cast) : [],
    // #2458: why no friend may join now, or null when one may.
    friendBlock: !ready
      ? "full"
      : closing
        ? "ending"
        : friendBlock(cast.length, Object.values(run.state.friends), current?.number ?? 0),
    ending,
    friendStories: playable ? friendStoryEntries(run.state, chapters, current?.number ?? 0) : [],
    plan: plans.get(runId) ?? null,
  };
}

/** #2458: what Story offers with each friend (StoryView.friendStories). */
function friendStoryEntries(state: RunState, chapters: readonly Chapter[], arc: number): FriendStoryEntry[] {
  const held = Object.entries(state.lis).flatMap(([li, his]) => (needsSpace(his) ? [li] : []));
  return Object.entries(state.friends).map(([id, friend]) => {
    const level = waitingRank(state, id);
    const mend = chapters.find(
      (chapter) => chapter.key.startsWith(`story-friend-mend-${id}-`) && !state.chapters[chapter.key]?.completed,
    );
    const air = chapters.find((chapter) => {
      const scene = friendAirOfKey(chapter.key);
      return scene?.id === id && !state.chapters[chapter.key]?.completed;
    });
    const finale = finaleRead(state, id);
    return {
      id,
      rank: level && !friendHeld(friend) ? { level, key: friendRankKey(id, level) } : null,
      held: friend.grievance
        ? {
            text: friend.grievance.text,
            space: friend.grievance.space,
            need: FRIEND_SPACE_CHAPTERS,
            ...(mend ? { key: mend.key } : {}),
          }
        : null,
      upset: !!friend.upset,
      ...(air ? { air: air.key } : {}),
      finale,
      wingman: finale && friend.wingmanArc !== arc ? held : [],
    };
  });
}

/** The ways on at the end of an arc: breathing room, the story going on, and someone new while the cast has room. */
export function arcChoiceFor(state: RunState): NonNullable<StoryView["arcChoice"]> {
  const castFull = Object.keys(state.lis).length >= LIS_MAX;
  return { options: castFull ? ["breathe", "continue"] : ["breathe", "continue", "newcomer"], castFull };
}

/** GET /runs/:run/chapters/:key: the plan as the client sees it, and each node's beat state. */
export async function chapterDetail(deps: { store: OtomeStore }, runId: string, key: string): Promise<ChapterDetail> {
  const [chapter, state] = await Promise.all([
    readChapter(deps.store, runId, key),
    deps.store.readDoc(stateId(runId), normalizeState),
  ]);
  if (!chapter) throw notFound("chapter");
  // A main chapter stored before 0.6.9 carries no arc of its own: the covering arc names it, exactly as the list does.
  if (chapter.kind === "main" && chapter.arc == null && chapter.number != null) {
    const covering = arcCovering(await listArcs(deps.store, runId), chapter.number);
    if (covering) chapter.arc = covering.number;
  }
  const read = state?.chapters[key]?.beatsRead ?? 0;
  const written = await Promise.all(
    chapter.nodes.map(async ({ i }) => i < read || !!(await deps.store.readDoc(beatId(runId, key, i), normalizeBeat))),
  );
  return {
    chapter: toChapterView(chapter),
    beats: chapter.nodes.map(({ i }) => ({ i, state: i < read ? "read" : written[i] ? "ready" : "unwritten" })),
  };
}
