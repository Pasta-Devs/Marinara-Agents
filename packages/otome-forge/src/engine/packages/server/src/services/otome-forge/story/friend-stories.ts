// Otome Hearth: a friend's own stories (#2458) and the epilogue (#2459), planned in one call each
// POST /runs/:run/friends/:id/rank   → the rank story waiting for them: their next rank (2 to 5, in order) once their
//                                      level reaches it, while no grievance of theirs stands. Level 5's is their
//                                      finale; it also picks out a look for her (its `look`), her reward.
// POST /runs/:run/friends/:id/mend   → their make-up story while their grievance stands and has had its space.
// POST /runs/:run/hangouts {friends, place, herLook, topic?, background?} → a hangout with friends whose grievance does
//                                      not stand: her look worn first, then three scenes planned (#2502: around
//                                      what she wants to talk about, when the player says). #2939: a Cancel
//                                      before the write that saves it keeps nothing; one while it lands answers
//                                      with the hangout saved.
// Each is a `story-` chapter (SH/friends.ts keys) with `friendStory`, planned by friendPlanMessages through the run's
// foreground queue (readOrGenerate), except #3072: a background hangout uses its own queue until the final save. Its
// nodes hold no love interest (cast []): the friends come through the story context (S/prompts.ts friendsBlock) and
// the scene framing (friendStoryFraming). What finishing one pays is S/state/rewards.ts's (readBeatToEnd).
// #2615: a friend's story's plan chooses the earlier chapters closest in meaning (long-term recall, S/story/canon.ts),
// by its rank's theme, grievance or place and topic, the friends, and how the previous chapter ended, among those every
// scene of it may know (shared, or its first friend's own), and saves them (`recalled`), so each of its scenes sends
// exactly those. The epilogue's chooses them too, by everyone in it and how the finale
// ended, among the shared chapters alone: its scenes are everyone's, as a main chapter's are. #2676: once the plan
// names its places (a hangout's asked-for place with them), one the story has been to
// chooses them again, and that list is saved when it differs (S/story/canon.ts recallAtPlaces).
import { z } from "zod";
import type {
  Chapter,
  ChapterNode,
  LiId,
  RunState,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  type FriendBible,
  type FriendState,
  FRIEND_MAX_LEVEL,
  friendHeld,
  friendLevelOf,
  friendMendKey,
  friendRankKey,
  hangoutKey,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { LIS_MAX } from "../../../../../client/src/features/otome-forge/shared/cast.js";
import { generateJson, readOrGenerate, saveBackgroundPlan, sideStoryLane } from "../generation.js";
import { notFound, locked, badRequest, conflict } from "../http.js";
import { chapterId, runDocTarget } from "../ids.js";
import { childrenOfStory, childWorld, friendPlanMessages, type FriendPlanFor } from "../prompts.js";
import { readRun, type RunDocuments } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { mendOpen } from "../state/friends.js";
import { clean, planTags, type ChapterDeps } from "./chapters.js";
import { readChapter, recallAtPlaces, recallText, type RecallTextOptions } from "./canon.js";
import { dressed } from "./scene-looks.js";
import { BASE_LOOK } from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import { friendCards } from "./friends.js";
import { assertStillOpen, type SideStoryOptions } from "./side-story-plan.js";

/** How many scenes each kind of friend story has. */
export const FRIEND_STORY_NODES = { rank: 3, mend: 2, hangout: 3, epilogue: 3 } as const;
/** The words a plan's look keeps. */
const LOOK_NAME_MAX = 80;
const LOOK_LINE_MAX = 600;

export const FriendPlanSchema = z.object({
  title: z.string(),
  tags: z.array(z.string()),
  summary: z.string(),
  nodes: z.array(z.object({ guide: z.string(), place: z.string().optional() })),
  look: z.object({ name: z.string(), outfitLine: z.string() }).optional(),
  memento: z.string().optional(),
});
type FriendPlanReply = z.infer<typeof FriendPlanSchema>;

/** #3072: neither a date nor a game shares the hangout's queue or Cancel. */
export const hangoutPlanLane = (runId: string) => `${runId}#hangout-plan`;

interface FriendPlanOptions {
  debugMode: boolean;
  signal?: AbortSignal;
  /** Recheck a background plan in the run's save queue, after the player has been free to play. */
  beforeBackgroundSave?: (planned: RunDocuments) => Promise<void>;
  /** The background plan's lane: the hangouts' unless said otherwise. */
  lane?: string;
}

/** #3107: `options` for a friend's story or the epilogue, checked again by `check` when planned in the background. */
export const sideStoryPlanOptions = (
  deps: Pick<ChapterDeps, "store">,
  runId: string,
  { background, ...options }: SideStoryOptions,
  check?: (run: RunDocuments) => void,
): FriendPlanOptions =>
  background
    ? {
        ...options,
        lane: sideStoryLane(runId),
        beforeBackgroundSave: (planned) => assertStillOpen(deps.store, runId, planned.world, check),
      }
    : options;

/** The reply as a chapter's plan, or the first rule it breaks. */
export function normalizeFriendPlan(
  reply: FriendPlanReply,
  { world, nodes, cast, look }: { world: RunDocuments["world"]; nodes: number; cast: LiId[]; look: boolean },
):
  | {
      title: string;
      tags: string[];
      summary: string;
      nodes: ChapterNode[];
      look?: { name: string; outfitLine: string };
    }
  | string {
  if (reply.nodes.length !== nodes) return `the story needs exactly ${nodes} nodes, not ${reply.nodes.length}`;
  const planned = reply.nodes.map(({ guide, place }, i): ChapterNode => ({
    i,
    kind: "beat",
    guide: clean(guide, 1200),
    cast,
    ...(clean(place, 200) ? { place: clean(place, 200) } : {}),
  }));
  if (planned.some((node) => !node.guide)) return "every node needs a guide";
  const tags = planTags(reply, world);
  if (typeof tags === "string") return tags;
  const name = clean(reply.look?.name, LOOK_NAME_MAX);
  const outfitLine = clean(reply.look?.outfitLine, LOOK_LINE_MAX);
  if (look && (!name || !outfitLine)) return "the finale needs the look they pick out for her";
  return {
    title: clean(reply.title, 200) || "Untitled",
    tags,
    summary: clean(reply.summary, 1200),
    nodes: planned,
    ...(look ? { look: { name, outfitLine } } : {}),
  };
}

/** The friend's story chapters already saved of a kind, by key prefix. */
async function savedKeys(deps: ChapterDeps, runId: string, prefix: string): Promise<Chapter[]> {
  return (await deps.store.listRun("chapter", runId))
    .map((record) => normalizeChapter(record.data))
    .filter((chapter): chapter is Chapter => !!chapter?.key.startsWith(prefix));
}

/**
 * #2615: what a friend's story is about, to choose its earlier chapters by: the rank's theme, the grievance, the place;
 * the epilogue's, her friends and the love interests in it (`cast`).
 */
function chooseFriendBy(plan: FriendPlanFor, cast: string[]): string[] {
  switch (plan.kind) {
    case "rank":
      return [
        plan.friend.unit.friend?.growth[String(plan.level) as keyof FriendBible["growth"]] ?? "",
        plan.friend.unit.name,
      ];
    case "mend":
      return [plan.grievance, plan.friend.unit.name];
    case "hangout":
      return [plan.place, plan.topic ?? "", ...plan.friends.map((card) => card.unit.name)];
    case "epilogue":
      return [...plan.friends.map((card) => card.unit.name), ...cast];
  }
}

/**
 * Plans one friend story (or the epilogue) as chapter `key`, once: the chapter it already has is returned as it is.
 * `planFor` names what it is for; `cast` the love interests in each node ([] for a friend's story).
 */
export async function planFriendChapter(
  deps: ChapterDeps,
  runId: string,
  run: RunDocuments,
  {
    key,
    planFor,
    nodes,
    cast,
    story,
    look = false,
  }: {
    key: string;
    planFor: FriendPlanFor;
    nodes: number;
    cast: LiId[];
    story: Pick<Chapter, "friendStory" | "ending">;
    look?: boolean;
  },
  { debugMode, signal, beforeBackgroundSave, lane = hangoutPlanLane(runId) }: FriendPlanOptions,
): Promise<Chapter> {
  const read = () => deps.store.readDoc(chapterId(runId, key), normalizeChapter);
  return readOrGenerate(beforeBackgroundSave ? lane : runId, read, async () => {
    signal?.throwIfAborted();
    const reader = story.friendStory?.friends ?? [];
    const ownFriend = story.friendStory && story.friendStory.kind !== "hangout" ? reader[0] : undefined;
    const recallOptions: RecallTextOptions = {
      job: "narration",
      cast: [...reader, ...cast],
      // #2643: a friend's rank or make-up story continues their own earlier friend stories.
      ...(ownFriend ? { continues: { story: ownFriend } } : {}),
      query: { plan: "", speakers: run.units.map((unit) => unit.name) },
      // #2615, long-term recall (S/story/canon.ts): a friend's story's earlier chapters, among those every scene of it
      // may know (shared, or the friend's own), saved below for its scenes; the epilogue's, among the shared alone.
      recallFor: reader[0] ? { li: reader[0] } : {},
      // #3124: a hangout's, the earlier stories and hangouts with every friend who comes.
      ...(story.friendStory?.kind === "hangout" ? { friends: reader } : {}),
      chooseBy: chooseFriendBy(
        planFor,
        run.units.filter((unit) => cast.includes(unit.id)).map((unit) => unit.name),
      ),
      signal,
      debugMode,
    };
    // #3124: a hangout's picked place is known before its plan, so the plan recalls by it too.
    const memory = await recallText(deps, runId, { ...recallOptions, places: [story.friendStory?.place] });
    // #3150: a child friend's own story is planned without Heat, as it is written (S/prompts.ts friendPlanMessages).
    const childStory = planFor.kind !== "epilogue" && childrenOfStory(story, run.friends).length > 0;
    const context = { world: childStory ? childWorld(run.world) : run.world, nodes, cast, look };
    const { value, connectionId } = await generateJson(deps, {
      runId,
      job: "narration",
      label: `friend-plan/${key}`,
      messages: friendPlanMessages({
        world: run.world,
        // #2509: in the look picked for a hangout, else her everyday one (the story never reads her Home look).
        player: dressed(run.player, story.friendStory?.herLook ?? BASE_LOOK),
        units: run.units,
        for: planFor,
        memory: memory.text,
        nodes,
      }),
      memory,
      schema: FriendPlanSchema,
      normalize: (reply) => {
        const plan = normalizeFriendPlan(reply, context);
        return typeof plan === "string" ? plan : reply;
      },
      maxTokens: 4000,
      debugMode,
      lane: "foreground",
      ...(signal ? { signal } : {}),
    });
    signal?.throwIfAborted();
    const plan = normalizeFriendPlan(value, context) as Exclude<ReturnType<typeof normalizeFriendPlan>, string>;
    const { look: chosen, ...planned } = plan;
    // #2676: its scenes recall by its places too (S/story/canon.ts recallAtPlaces).
    const places = [...plan.nodes.map((node) => node.place), story.friendStory?.place];
    const placed = await recallAtPlaces(deps, runId, recallOptions, memory, places);
    const memento = story.friendStory?.kind === "hangout" ? clean(value.memento, 1200) : "";
    const chapter: Chapter = {
      key,
      kind: "story",
      lead: "",
      ...planned,
      ...(story.friendStory
        ? {
            friendStory: {
              ...story.friendStory,
              ...(chosen ? { look: chosen } : {}),
              ...(memento ? { memento: { brief: memento } } : {}),
            },
          }
        : {}),
      ...(story.ending ? { ending: story.ending } : {}),
      ledger: { relationship: [], conflict: [], offscreen: [] },
      plannedAt: new Date().toISOString(),
      connectionId,
      ...(placed.recalled ? { recalled: placed.recalled, recallPieces: placed.recallPieces } : {}),
    };
    const save = async () =>
      (await deps.store.mutateDoc(runDocTarget("chapter", chapterId(runId, key)), normalizeChapter, (current) => {
        if (current?.key) return current;
        // #2939: a hangout cancelled before this write keeps nothing; once it lands, it is saved, and the route
        // answers with it (S/story/beats.ts cancellableSave). Each hangout takes a new key, so one kept behind a
        // Cancel would stay beside the next; the others' keys are fixed, and a plan kept is opened by the next tap.
        if (story.friendStory?.kind === "hangout") signal?.throwIfAborted();
        return chapter;
      })) ?? chapter;
    if (!beforeBackgroundSave) return save();
    return saveBackgroundPlan(runId, signal, async () => {
      await beforeBackgroundSave(run);
      return save();
    });
  });
}

/** The run and the friend `id`, or a 404; a 409 while the world is being forged. */
async function friendRun(deps: ChapterDeps, runId: string, id: LiId) {
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  const unit = run.friends?.find((friend) => friend.id === id);
  const state = run.state.friends[id];
  if (!unit?.friend || !state) throw notFound("friend");
  return { run, unit, state };
}

/** The rank whose story waits for friend `id`: the next one, in order, once their level reaches it; null for none. */
export function waitingRank(state: RunState, id: LiId): number | null {
  const friend = state.friends[id];
  if (!friend) return null;
  let next = 2;
  while (next <= FRIEND_MAX_LEVEL && state.chapters[friendRankKey(id, next)]?.completed) next += 1;
  return next <= FRIEND_MAX_LEVEL && friendLevelOf(friend.points) >= next ? next : null;
}

/** POST /runs/:run/friends/:id/rank (see the header). */
export async function openRankStory(
  deps: ChapterDeps,
  runId: string,
  id: LiId,
  options: SideStoryOptions,
): Promise<Chapter> {
  const { run, unit, state } = await friendRun(deps, runId, id);
  const assertOpen = (friend: FriendState | undefined) => {
    if (friendHeld(friend)) throw locked(`${unit.name} needs you to make it right first.`);
  };
  assertOpen(state);
  const level = waitingRank(run.state, id);
  if (!level) throw locked(`No rank story waits with ${unit.name} yet.`);
  const card = friendCards(run, "story", true)?.find((entry) => entry.unit.id === id);
  if (!card) throw notFound("friend");
  return planFriendChapter(
    deps,
    runId,
    run,
    {
      key: friendRankKey(id, level),
      planFor: { kind: "rank", friend: card, level, look: level === FRIEND_MAX_LEVEL },
      nodes: FRIEND_STORY_NODES.rank,
      cast: [],
      story: { friendStory: { kind: "rank", friends: [id], level } },
      look: level === FRIEND_MAX_LEVEL,
    },
    sideStoryPlanOptions(deps, runId, options, (latest) => assertOpen(latest.state.friends[id])),
  );
}

/** POST /runs/:run/friends/:id/mend (see the header). */
export async function openMendStory(
  deps: ChapterDeps,
  runId: string,
  id: LiId,
  options: SideStoryOptions,
): Promise<Chapter> {
  const { run, unit, state } = await friendRun(deps, runId, id);
  const assertOpen = (friend: FriendState | undefined) => {
    if (!mendOpen(friend)) throw locked(`${unit.name} needs some space before you can make it right.`);
  };
  const saved = await savedKeys(deps, runId, `story-friend-mend-${id}-`);
  const open = saved.find((chapter) => !run.state.chapters[chapter.key]?.completed);
  if (open) return open;
  assertOpen(state);
  const card = friendCards(run, "story", true)?.find((entry) => entry.unit.id === id);
  if (!card) throw notFound("friend");
  return planFriendChapter(
    deps,
    runId,
    run,
    {
      key: friendMendKey(id, saved.length + 1),
      planFor: { kind: "mend", friend: card, grievance: state.grievance?.text ?? "" },
      nodes: FRIEND_STORY_NODES.mend,
      cast: [],
      story: { friendStory: { kind: "mend", friends: [id] } },
    },
    sideStoryPlanOptions(deps, runId, options, (latest) => assertOpen(latest.state.friends[id])),
  );
}

/**
 * Who comes to a hangout, checked before anything is worn or planned: her friends, once each (400 for none or too
 * many), every one of them hers (404) and holding no grievance with her (409 `locked`). 409 while the world is forged.
 */
export function hangoutCompany(run: RunDocuments, friends: readonly LiId[]) {
  if (run.world.forge.phase !== "ready") throw conflict("The world is still being forged.");
  const company = [...new Set(friends)];
  if (!company.length || company.length > LIS_MAX) throw badRequest("Choose who comes.");
  const cards = friendCards(run, "story", true) ?? [];
  const coming = company.map((id) => cards.find((card) => card.unit.id === id));
  if (coming.some((card) => !card)) throw notFound("friend");
  const held = company.find((id) => friendHeld(run.state.friends[id]));
  if (held) throw locked(`${cards.find((card) => card.unit.id === held)!.unit.name} needs you to make it right first.`);
  return { company, coming: coming as NonNullable<(typeof coming)[number]>[] };
}

/** POST /runs/:run/hangouts (see the header): her look is worn by the caller first. */
export async function startHangout(
  deps: ChapterDeps,
  runId: string,
  {
    friends,
    place,
    topic,
    herLook,
    pendingInvite,
  }: { friends: LiId[]; place: string; topic?: string; herLook?: string; pendingInvite?: string },
  options: FriendPlanOptions,
): Promise<Chapter> {
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const { company, coming } = hangoutCompany(run, friends);
  const saved = await savedKeys(deps, runId, "story-hangout-");
  // Only one hangout can be saved at a time. If both acceptance and its read-back failed, check the last
  // chapter again before assigning the next number. A failed read leaves it intact for another attempt.
  const key = hangoutKey(saved.length);
  const last = saved.find((entry) => entry.key === key);
  let next = saved.length + 1;
  if (last?.friendStory?.pendingInvite && !(await readChapter(deps.store, runId, key))) {
    await deps.store.removeDoc(chapterId(runId, key));
    next--;
  }
  return planFriendChapter(
    deps,
    runId,
    run,
    {
      key: hangoutKey(next),
      planFor: { kind: "hangout", friends: coming, place, ...(topic ? { topic } : {}) },
      nodes: FRIEND_STORY_NODES.hangout,
      cast: [],
      // #2509: the look picked for her (S/story/scene-looks.ts dresses her in it for the hangout).
      story: {
        friendStory: {
          kind: "hangout",
          friends: company,
          ...(pendingInvite ? { pendingInvite } : {}),
          ...(place ? { place } : {}),
          // Her everyday look too: a hangout picked in it starts her in it, never in what the last chapter left.
          ...(herLook ? { herLook } : {}),
        },
      },
    },
    options,
  );
}
