// Otome Hearth: bond stories
// POST /runs/:run/bond/:li writes the story of the bond rank he stands at (C/shared/bond.ts), once, on the tap: a canon
// Character Story of his (`story-bond-<li>-<level>`, no new chapter regex) whose heart is that rank's reveal, planned by
// bondPlanMessages in the post-confession register. Playing it is what opens the next rank (bondRankOf counts the played
// ones), so the ranks cannot be skipped and every one of them is read.
// Canon, unlike an extra story (#2025): kept in the ledger, written to the timeline and recall like any Character Story,
// and its reveal joins his bible (S/bond.ts fillBondReveals, read on the next scene). It pays its beats as a side story
// does, and nothing more (S/state/rewards.ts PAYS_BEATS).
// #2615: its plan chooses the earlier chapters closest in meaning (long-term recall, S/story/canon.ts), by the rank's
// focus, its reveal, him, and how the previous chapter ended, among those every scene of it may know (shared, or his
// own), and saves them (`recalled`), so each of its scenes sends exactly those. #2676:
// once the plan names its places, one the story has been to chooses them again, and that list is saved when it differs
// (S/story/canon.ts recallAtPlaces).
import type { Chapter, LiId } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  bondRankAt,
  bondStoriesPlayed,
  bondStoryKey,
  type BondRank,
} from "../../../../../client/src/features/otome-forge/shared/bond.js";
import { LAST_STAGE } from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { sexHandoff } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { bondRankOf } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import { generateJson, readOrGenerate } from "../generation.js";
import { notFound, locked, conflict } from "../http.js";
import { chapterId, runDocTarget } from "../ids.js";
import { BondPlanSchema, STORY_PLAN_TOKENS, type BondPlanReply } from "../items/replies.js";
import { fillBondReveals } from "../bond.js";
import { bondPlanMessages } from "../prompts.js";
import { readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { sideStoryNodes, type StoryPlanContext } from "../items/character-story.js";
import { clean, planLedger, type ChapterDeps, type PlannedChapter } from "../story/chapters.js";
import { recallAtPlaces, recallText, type RecallTextOptions } from "../story/canon.js";
import { laneOf, saveSideStory, type SideStoryOptions } from "./side-story-plan.js";

/**
 * The bond plan's reply as a bond story, or the first rule it breaks: a side story's nodes and tags (sideStoryNodes),
 * his ledger rows only, and the rank it settles. It carries no voiced line: a bond story is not a Memory.
 */
export function normalizeBondPlan(
  reply: BondPlanReply,
  context: StoryPlanContext,
  bond: { rank: BondRank; reveal: string },
): (Omit<PlannedChapter, "foil"> & { bond: { rank: number; reveal: string } }) | string {
  const { li } = context;
  const side = sideStoryNodes(reply, context);
  if (typeof side === "string") return side;
  // Number 0: a side story is never a main chapter, so no misunderstanding falls due in it.
  const ledger = planLedger(reply, { ...context, number: 0 }, new Set([li]), {
    main: false,
    idPrefix: `c-${context.key}`,
    knows: [li],
  });
  if (typeof ledger === "string") return ledger;
  return {
    title: clean(reply.title, 200),
    tags: side.tags,
    summary: clean(reply.summary, 1200),
    nodes: side.nodes,
    ledger: {
      relationship: ledger.relationship.filter((row) => row.li === li),
      conflict: ledger.conflict.filter((row) => row.li === li),
      offscreen: [],
    },
    bond: { rank: bond.rank.level, reveal: bond.reveal },
  };
}

/**
 * The rank whose story is waiting for him: the one he stands at, once his finale is read, while it is unplayed. It is
 * always at most one beyond the played ones (bondRankOf), so a rank cannot be skipped by banking affection.
 */
export function waitingBondRank(liState: { points: number; stage: number }, played: number): BondRank | undefined {
  if (liState.stage < LAST_STAGE) return undefined;
  const level = bondRankOf(liState.points, true, played);
  return bondRankAt(level);
}

/**
 * POST /runs/:run/bond/:li: the story of the bond rank he stands at, written now (one structured call), or the one
 * written already; 409 `locked` before his finale or once that rank's story is played. May fail as any plan does (503
 * `no-connection`, 422 `declined`, 502 `bad-format`); nothing is saved then, and the next tap tries again.
 */
export async function ensureBondStory(
  deps: ChapterDeps,
  runId: string,
  li: LiId,
  options: SideStoryOptions,
): Promise<Chapter> {
  const { debugMode, signal } = options;
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  const unit = run.units.find((candidate) => candidate.id === li && candidate.bible);
  const liState = run.state.lis[li];
  if (!unit || !liState) throw notFound("love interest");
  if (liState.stage < LAST_STAGE) throw locked(`Bond ranks open after ${unit.name}'s finale.`);
  const played = bondStoriesPlayed(run.state.chapters, li);
  const rank = waitingBondRank(liState, played);
  if (!rank) throw locked(`Every bond rank with ${unit.name} is played for now.`);
  const key = bondStoryKey(li, rank.level);
  const read = () => deps.store.readDoc(chapterId(runId, key), normalizeChapter);
  const stored = await read();
  if (stored) return stored;
  // The reveal is his bible's entry for this rank; it is written first (one call, once) so the story is planned around
  // the same truth the scenes will later know.
  const reveals = await fillBondReveals(deps, runId, li, { debugMode, signal, lane: laneOf(runId, options) });
  const reveal = reveals.find((entry) => entry.level === rank.level)?.truth ?? "";
  signal?.throwIfAborted();
  const assertOpen = ({ state }: Pick<RunDocuments, "state">) => {
    const nowState = state.lis[li];
    if (!nowState || nowState.stage < LAST_STAGE) throw locked(`Bond ranks open after ${unit.name}'s finale.`);
    if (bondStoriesPlayed(state.chapters, li) > played)
      throw locked(`${unit.name} has moved on: open the next bond rank instead.`);
  };
  return readOrGenerate(laneOf(runId, options), read, async () => {
    signal?.throwIfAborted();
    // Read again in the queue: the state the story is written against is the one of this moment.
    const now = (await readRun(deps.store, runId)) ?? run;
    assertOpen(now);
    const recallOptions: RecallTextOptions = {
      job: "narration",
      cast: [li],
      // #2643: continues his own character chapters (his previous bond story, Character Story or route finale in full,
      // his own last Character Story if different, and his earlier character chapters prioritized in recall).
      continues: { story: li },
      lastStory: true,
      // #3132: the small memories, by what this story is about.
      query: { plan: [rank.focus, reveal].filter(Boolean).join("\n"), speakers: [unit.name] },
      // #2615, long-term recall (S/story/canon.ts): the earlier chapters this story is about, among those every scene of
      // it may know (shared, or his own), saved below for its scenes.
      recallFor: { li },
      chooseBy: [rank.focus, reveal, unit.name],
      signal,
      debugMode,
    };
    const memory = await recallText(deps, runId, recallOptions);
    const context = { units: now.units, state: now.state, world: now.world, li, key, sex: sexHandoff(now.world) };
    const { value, connectionId } = await generateJson(deps, {
      runId,
      job: "narration",
      label: `bond-plan/${key}`,
      messages: bondPlanMessages({
        world: now.world,
        player: now.player,
        unit,
        state: now.state,
        rank,
        reveal,
        memory: memory.text,
      }),
      memory,
      schema: BondPlanSchema,
      normalize: (reply) => {
        const plan = normalizeBondPlan(reply, context, { rank, reveal });
        return typeof plan === "string" ? plan : reply;
      },
      maxTokens: STORY_PLAN_TOKENS,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const plan = normalizeBondPlan(value, context, { rank, reveal }) as Exclude<
      ReturnType<typeof normalizeBondPlan>,
      string
    >;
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
      kind: "story",
      li,
      lead: li,
      ...plan,
      plannedAt: new Date().toISOString(),
      connectionId,
      ...(placed.recalled ? { recalled: placed.recalled, recallPieces: placed.recallPieces } : {}),
    };
    // One another request saved first wins.
    return saveSideStory(
      deps.store,
      runId,
      options,
      now.world,
      assertOpen,
      async () =>
        (await deps.store.mutateDoc(
          runDocTarget("chapter", chapterId(runId, key)),
          normalizeChapter,
          (current) => current ?? chapter,
        )) ?? chapter,
    );
  });
}
