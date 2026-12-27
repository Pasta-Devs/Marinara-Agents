// Otome Hearth: extra stories, unlocked by prestige past level 10 (#2025)
// Past level 10 a love interest's affection keeps counting: every 300 is a prestige point, and every three points
// unlock one extra story with him (SH/economy.ts prestigeOf, derived from his points, which are never capped; a choice
// loss never takes an unlocked story back: affectionFloorOf). POST /runs/:run/prestige/:li writes the next one on the
// player's tap: his chapter `prestige-<li>-<n>`, planned by the extra story plan (S/prompts.ts prestigePlanMessages)
// and then read like a Character Story (kind "story", him alone in every node, no stage move, each beat read to its
// end paying its Starlight).
// It is something the two of them imagine or play out for fun, so it is never canon: its picks change nothing between
// them (S/story/beats.ts), it is no memory source (S/story/canon.ts) and its plan has no ledger. Writing is
// idempotent: the chapter docs are the record of what was claimed, planning runs in the run's foreground queue, which
// reads the chapter again first, and with nothing new unlocked the latest one is returned, so two taps write one story.
// #2615: its plan chooses the earlier chapters closest in meaning (long-term recall, S/story/canon.ts), by what he
// wants, him, and how the previous chapter ended, among those every scene of it may know (shared, or his own), and
// saves them (`recalled`), so each of its scenes sends exactly those. #2676: once the
// plan names its places, one the story has been to chooses them again, and that list is saved when it differs
// (S/story/canon.ts recallAtPlaces).
import type { Chapter, LiId } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { LAST_STAGE } from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { bondStoriesPlayed } from "../../../../../client/src/features/otome-forge/shared/bond.js";
import { sexHandoff } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  BOND_MAX_LEVEL,
  bondRankOf,
  nextPrestige,
  prestigeOf,
  type PrestigeKind,
} from "../../../../../client/src/features/otome-forge/shared/economy.js";
import { generateJson, readOrGenerate } from "../generation.js";
import { notFound, locked, conflict } from "../http.js";
import { chapterId, prestigeKey, runDocTarget } from "../ids.js";
import { readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import type { OtomeStore } from "../store.js";
import { recallAtPlaces, recallText, type RecallTextOptions } from "../story/canon.js";
import { clean, type ChapterDeps, type PlannedChapter } from "../story/chapters.js";
import { laneOf, saveSideStory, type SideStoryOptions } from "../story/side-story-plan.js";
import { sideStoryNodes, type StoryPlanContext } from "./character-story.js";
import { prestigePlanMessages } from "../prompts.js";
import { PrestigePlanSchema, STORY_PLAN_TOKENS, prestigeKindsFor, type PrestigePlanReply } from "./replies.js";

/**
 * The extra story plan's reply as an extra story, or the first rule it breaks: a kind this world may have (a kink only
 * under NSFW Heat), a premise, and a side story's nodes and tags (sideStoryNodes). It carries no ledger: nothing in it
 * is canon.
 */
export function normalizePrestigePlan(
  reply: PrestigePlanReply,
  context: Omit<StoryPlanContext, "key">,
): (Omit<PlannedChapter, "foil"> & { prestige: { kind: PrestigeKind; premise: string } }) | string {
  const kinds = prestigeKindsFor(context.world);
  const kind = kinds.find((candidate) => candidate === reply.kind.trim().toLowerCase());
  if (!kind) return `kind must be one of ${kinds.join(", ")}`;
  const premise = clean(reply.premise, 600);
  if (!premise) return "premise is empty";
  const side = sideStoryNodes(reply, context);
  if (typeof side === "string") return side;
  return {
    title: clean(reply.title, 200),
    tags: side.tags,
    summary: clean(reply.summary, 1200),
    nodes: side.nodes,
    ledger: { relationship: [], conflict: [], offscreen: [] },
    prestige: { kind, premise },
  };
}

/** His extra stories written so far, oldest first. */
export async function prestigeStories(store: Pick<OtomeStore, "listRun">, runId: string, li: LiId) {
  const number = (chapter: Chapter) => Number(chapter.key.slice(chapter.key.lastIndexOf("-") + 1));
  return (await store.listRun("chapter", runId))
    .map((record) => normalizeChapter(record.data))
    .filter((chapter): chapter is Chapter => !!chapter?.prestige && chapter.li === li)
    .sort((a, b) => number(a) - number(b));
}

/**
 * POST /runs/:run/prestige/:li: his next unlocked extra story, written now (one structured call), or his latest
 * one when nothing new is unlocked; 409 `locked` before the first unlocks. May fail as any plan does (503
 * `no-connection`, 422 `declined`, 502 `bad-format`); nothing is saved then, and the next tap tries again.
 */
export async function ensurePrestigeStory(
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
  const written = await prestigeStories(deps.store, runId, li);
  // The extra stories open at the last bond rank, not merely past the finale.
  const lastRank =
    bondRankOf(liState.points, liState.stage >= LAST_STAGE, bondStoriesPlayed(run.state.chapters, li)) ===
    BOND_MAX_LEVEL;
  const n = (lastRank ? nextPrestige(liState.points, written.length, true) : null) ?? written.length;
  if (!n) throw locked(`No extra story with ${unit.name} is unlocked yet.`);
  const key = prestigeKey(li, n);
  const read = () => deps.store.readDoc(chapterId(runId, key), normalizeChapter);
  const stored = await read();
  if (stored) return stored;
  const assertOpen = ({ state }: Pick<RunDocuments, "state">) => {
    const nowState = state.lis[li];
    const stillLast =
      bondRankOf(
        nowState?.points ?? 0,
        (nowState?.stage ?? 0) >= LAST_STAGE,
        bondStoriesPlayed(state.chapters, li),
      ) === BOND_MAX_LEVEL;
    if (!stillLast || prestigeOf(nowState?.points ?? 0, true).unlocked < n) {
      throw locked(`No extra story with ${unit.name} is unlocked yet.`);
    }
  };
  return readOrGenerate(laneOf(runId, options), read, async () => {
    signal?.throwIfAborted();
    // Read again in the queue: the state the story is written against is the one of this moment.
    const now = (await readRun(deps.store, runId)) ?? run;
    assertOpen(now);
    const recallOptions: RecallTextOptions = {
      job: "narration",
      cast: [li],
      query: { plan: unit.bible?.want ?? "", speakers: [unit.name] },
      // #2615, long-term recall (S/story/canon.ts): the earlier chapters this story is about, among those every scene of
      // it may know (shared, or his own), saved below for its scenes.
      recallFor: { li },
      chooseBy: [unit.bible?.want ?? "", unit.name],
      signal,
      debugMode,
    };
    const memory = await recallText(deps, runId, recallOptions);
    const context = { units: now.units, state: now.state, world: now.world, li, sex: sexHandoff(now.world) };
    const { value, connectionId } = await generateJson(deps, {
      runId,
      job: "narration",
      label: `prestige-plan/${key}`,
      messages: prestigePlanMessages({
        world: now.world,
        player: now.player,
        unit,
        state: now.state,
        n,
        earlier: written.map((chapter) => ({
          title: chapter.title,
          kind: chapter.prestige!.kind,
          premise: chapter.prestige!.premise,
        })),
        memory: memory.text,
      }),
      memory,
      schema: PrestigePlanSchema,
      normalize: (reply) => {
        const plan = normalizePrestigePlan(reply, context);
        return typeof plan === "string" ? plan : reply;
      },
      maxTokens: STORY_PLAN_TOKENS,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const plan = normalizePrestigePlan(value, context) as Exclude<ReturnType<typeof normalizePrestigePlan>, string>;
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
