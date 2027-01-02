// Otome Hearth's long-term recall (S/memory/recall-index.ts, S/story/canon.ts recallText): each chapter's
// original summary is indexed by meaning in the background (pieces of about 180 words, best piece scores, the Engine's
// caps per embed call, a fingerprint per summary and the model's spaceId), when a story opens, after memory upkeep and
// when the Memory recall embeddings change (checked on save). A main chapter's plan chooses up to three earlier chapters
// the condensed head holds, that every scene of it may know, at least RECALL_MIN_SIMILARITY alike, and saves them; each
// of its scenes sends exactly those, between the head and the newest entries, so its cached story context stays the
// same. No embeddings: the prompt is as before. A failed index waits for Retry indexing; no prompt ever carries the
// index; a deleted story keeps none. #2430: the small memories (`chat` sources) are indexed too, and when the recall pool
// leaves some out, the few that stand out in meaning from the others go in first, in the pool's own room, only where
// they may be known; a deleted one never comes back, and nothing is embedded when nothing is left out. P17 and the group
// chat's take them apart, after their cached part, which stays the same through a conversation; a query's vectors are
// waited for 1.5 s at most; a reader of the newest memory alone embeds nothing.
// #2571: the recalled chapters count inside the story's part of the run's memory size (three quarters of it): a plan
// keeps each only while the timeline it sends plus those kept stays within it, closest first, and its scenes send
// exactly what it kept. The recall pool's room is the size's other quarter (5k at the default, where it was 5k and 1k
// of leeway), and every small memory's title says where it falls ("[After chapter 1] …"); a chapter that is no main one
// falls "between chapters 4 and 5" once main chapter 5 is completed.
// #2571 on #2572: the last Character Story and the home scenes the timeline does not cover yet, which every storyline
// chapter's prompt gets beside the timeline, count inside that part too, so fewer recalled chapters fit.
// #2614: a chapter whose context was saved at a larger size than the run's has its recalled chapters fitted again,
// once, by its first scene that reads a timeline the upkeep owes nothing at the new size.
// #2615: Messages and the group chat bring earlier chapters back by their newest messages too, only those their reader
// may know (the group chat's, shared canon alone), after their cached part, which stays the same through a
// conversation; the timeline and they keep within three quarters less the reserve (a tenth of the size), which the
// small memories chosen by meaning keep within there. No index, no vectors or vectors too late: the prompt as before,
// after one wait.
// #2615: a date's, a route or repair chapter's, a Character Story's (bond and extra stories too) and a friend's story's
// plan chooses them as a main chapter's does, fitted the same way, among what every scene of its chapter may know
// (never another love interest's private chapter), and saves them for its scenes; a Moment's first scene chooses them,
// having no plan.
// #2614, #2615 (superseding the parts above where they differ): the memory size is split 65 / 10 / 25. What is recalled
// by meaning has its own room, a tenth of the size: earlier chapters in every prompt that recalls them, with no count
// of their own (as many as are close enough and fit, closest first), and in Messages and the group chat the older small
// memories chosen by meaning, ranked together with those chapters by how close each is.
// Past the story so far's own part (a timeline the upkeep has not condensed yet, or one at its floor), that room is what
// is left of both together, so nothing recalled takes the prompt past its size.
// Later: the End the Story epilogue's plan chooses them too, among the shared chapters alone, and a route or repair
// chapter's plan also chooses among his own Character Stories, never another love interest's; each chapter's scenes
// send exactly what its plan chose.
// #2676 (memory by place): an earlier chapter whose scenes were set at one of the chapter's planned places, one the
// story has been to, gets a bonus on its similarity: it comes before one as close elsewhere, and one a little under the
// floor comes back, never one about nothing in the plan. Recall's room is as it was. A plan chooses again once it names
// its places, and its chapter's scenes send that choice; the plan read the first.
// A plan cancelled while the story's places are read is not saved, even when none of its places is one to choose by.
import {
  embeddingOptions,
  embeddingsChoosable,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/recall-choice.ts";
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import type { CapabilityEmbeddingHost, CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import {
  BOND_RANKS,
  bondStoryKey,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bond.ts";
import {
  BOND_MAX_POINTS,
  levelFloor,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import {
  EPILOGUE_KEY,
  friendRankKey,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/friends.ts";
import { homeSceneKey } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/hearth.ts";
import { GROUP_THREAD } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/home.ts";
import { memoryBudget } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/memory.ts";
import { placeKey } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/places.ts";
import { BASE_LOOK } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wardrobe.ts";
import type { Item } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import type {
  Beat,
  Chapter,
  RunState,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import {
  RUN_DOC_KINDS,
  beatId,
  chapterId,
  recallId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { createOtomeMemory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/memory.ts";
import { readMemorySources } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/sources.ts";
import { recalledLine } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/read-him.ts";
import {
  chatReplyMessages,
  groupChatMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  EMBED_CHARACTERS_MAX,
  EMBED_TEXTS_MAX,
  LOCAL_LANE,
  MEMORY_QUERY_MS,
  MEMORY_RECALL_MARGIN,
  RECALL_CHUNK_WORDS,
  RECALL_MIN_SIMILARITY,
  chapterScore,
  createRecallIndex,
  fingerprintOf,
  memoryKey,
  normalizeRecallIndex,
  recallChunks,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/recall-index.ts";
import { registerMemoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/memory.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { ensureItemStory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/character-story.ts";
import { ensurePrestigeStory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/prestige.ts";
import { planDate } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/date-night.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  normalizeBeat,
  normalizeChapter,
  toChapterView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { ensureBondStory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/bond.ts";
import {
  readStorySources,
  recallAtPlaces,
  recallText,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import {
  FRIEND_STORY_NODES,
  planFriendChapter,
  startHangout,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/friend-stories.ts";
import {
  planRepairChapter,
  planRouteChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/routes-plan.ts";
import { routesOf } from "./fixtures/otome-forge-art.ts";
import { createFakeEmbedder, fakeArcReply } from "./fixtures/otome-forge-fakes.ts";
import {
  KAI,
  KAVEH,
  MIR,
  SOL,
  beatReply,
  bible,
  friendBible,
  json,
  planReply,
  saveStoryMemory,
  seedFriend,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";

type World = Awaited<ReturnType<typeof storyWorld>>;

/** The topics the fake topic embedder sees; any other word only counts when a text names none of them. */
const TOPICS = ["lighthouse", "ledger", "festival", "storm", "bell"];
/** A vector of how often a text names each topic, so similarities are exact: one shared topic of two is 0.707. */
function topicVector(text: string): number[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const counts = TOPICS.map((topic) => words.filter((word) => word === topic).length);
  return [...counts, counts.some(Boolean) ? 0 : 1];
}

const keyOf = (id: string, kind = "chapter") => JSON.stringify([kind, id]);
const HEAD = "HEAD: the harbour's first nights, condensed.";
/** The tag the prompts give the condensed head, the main chapters it holds (S/story/canon.ts headTag). */
const HEAD_TAG = "[Chapters 1–4]";
/** A chapter recalled by meaning: "# Chapter 3 in detail: …", "# Earlier, in detail: [Between chapters 4 and 5] …". */
const IN_DETAIL = /^# [^\n]* in detail[:,]/mu;
/** How the story names Mireille's route chapter "Her First" (S/story/canon.ts titleOf). */
const HER_FIRST =
  'Mireille\'s own route chapter "Her First" (private: only the people in its scenes know what happened in it)';

/** A chapter of one node, completed at `completed`, with `text` as its one line. */
async function complete(
  t: World,
  changes: Partial<Chapter> & Pick<Chapter, "key" | "kind" | "lead" | "title">,
  text: string,
  completed: string,
) {
  const chapter: Chapter = {
    tags: [],
    summary: "",
    nodes: [{ i: 0, kind: "beat", guide: "The scene.", cast: [changes.lead] }],
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: completed,
    connectionId: "conn-text",
    ...changes,
  };
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, chapter.key)), normalizeChapter, () => chapter);
  const beat: Beat = {
    key: chapter.key,
    i: 0,
    kind: "beat",
    places: [],
    segments: [{ speaker: "", text }],
    choices: [],
    choiceCanon: {},
    effects: {},
    applied: {},
    musicMood: "tense",
    readThrough: 0,
    written: { at: completed, connectionId: "conn-text", model: "fake" },
    rewrites: 0,
  };
  await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, chapter.key, 0)), normalizeBeat, () => beat);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, [chapter.key]: { beatsRead: 1, completed, applied: [] } },
  }));
}

/** Each main chapter's summary in the harbour story: topics chosen so a lighthouse query scores 1, .71, .58, .5. */
const SUMMARIES: Record<string, string> = {
  [keyOf("main-1")]: "NIGHT-ONE-SUMMARY: the lighthouse keeper hides the brass key.",
  [keyOf("main-2")]: "NIGHT-TWO-SUMMARY: the lighthouse ledger goes missing.",
  [keyOf("main-3")]: "NIGHT-THREE-SUMMARY: lighthouse ledger festival on the pier.",
  [keyOf("main-4")]: "NIGHT-FOUR-SUMMARY: lighthouse ledger festival storm at once.",
  [keyOf(`route-${MIR}-2`)]: "HER-FIRST-SUMMARY: the lighthouse from her archive window.",
  [keyOf("date-1", "character-story")]: "KAI-DATE-SUMMARY: the lighthouse at dusk.",
  [keyOf("main-5")]: "NIGHT-FIVE-SUMMARY: the lighthouse goes dark.",
  [keyOf("main-6")]: "NIGHT-SIX-SUMMARY: the lighthouse is lit again.",
  [keyOf(`side-${KAI}-1`)]: "KAI-SIDE-SUMMARY: the lighthouse, as he saw it.",
};
/** His side of Night 6 (#2155), as the story names it (S/story/canon.ts titleOf). */
const KAI_SIDE = 'Kai\'s side of "Night 6"';

/**
 * The harbour story: six main chapters, Mireille's route chapter, Kai's date and his side of Night 6 done. The
 * timeline's head condensed Nights 1–4, her chapter, his date and his side; Night 5 and Night 6 are its entries, and
 * Night 6 is the previous chapter.
 */
async function harbour(
  runKey: string,
  {
    embedder = createFakeEmbedder({ vectorOf: topicVector }),
    older = false,
    thoughts = "lighthouse",
    modes,
    replies = router(),
    arcReply,
  }: {
    embedder?: ReturnType<typeof createFakeEmbedder>;
    older?: boolean;
    thoughts?: string;
    modes?: string[];
    replies?: ReturnType<typeof router>;
    arcReply?: (prompt: string) => string;
  } = {},
) {
  const t = await storyWorld({
    runKey,
    replies,
    ...(arcReply ? { arcReply } : {}),
    model: {
      ...(older
        ? { embeddings: embedder.host }
        : { embeddingsFor: async (id: string | null) => (id === null ? embedder.host : null) }),
      ...(modes
        ? {
            admissionRun: <T>(operation: () => Promise<T>, mode: { kind: string }) => {
              modes.push(mode.kind);
              return operation();
            },
          }
        : {}),
    },
  });
  const hour = (h: number) => `2026-10-28T${String(h).padStart(2, "0")}:00:00.000Z`;
  for (const n of [1, 2, 3, 4]) {
    await complete(
      t,
      { key: `main-${n}`, kind: "main", number: n, lead: KAI, title: `Night ${n}` },
      `NIGHT-${n}`,
      hour(n),
    );
  }
  await complete(
    t,
    { key: `route-${MIR}-2`, kind: "route", li: MIR, lead: MIR, stage: 2, title: "Her First" },
    "HERS",
    hour(4).replace(":00:00", ":30:00"),
  );
  await complete(
    t,
    { key: "date-1", kind: "date", li: KAI, lead: KAI, title: "Jellyfish Hour" },
    "DATE",
    hour(4).replace(":00:00", ":40:00"),
  );
  await complete(t, { key: "main-5", kind: "main", number: 5, lead: KAI, title: "Night 5" }, "NIGHT-5", hour(5));
  await complete(
    t,
    { key: "main-6", kind: "main", number: 6, lead: KAI, title: "Night 6" },
    "NIGHT-6: the quay at last light.",
    hour(6),
  );
  const side = {
    arc: 1,
    ref: "main-6/0",
    moment: "truth" as const,
    stage: 2,
    trust: 1,
    tension: 0,
    open: [],
    rupture: null,
    at: hour(6),
  };
  await complete(
    t,
    { key: `side-${KAI}-1`, kind: "story", li: KAI, lead: KAI, title: "Night 6", hisSide: side },
    "HIS-SIDE",
    hour(6).replace(":00:00", ":30:00"),
  );
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(keyOf("date-1", "character-story")),
    summaries: SUMMARIES,
  });
  if (thoughts) {
    await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      thoughts: { text: thoughts, at: hour(7) },
    }));
  }
  const background = createBackgroundQueue(t.runtime);
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background });
  t.deps.recall = recall;
  return { ...t, embedder, recall, background };
}

/** Waits for the story's indexing, queued in the background by a request just made, to end; its status then. */
async function settled(recall: ReturnType<typeof createRecallIndex>, runId: string) {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  for (let turn = 0; turn < 4000 && (await recall.status(runId)).phase === "indexing"; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  return recall.status(runId);
}

/** A story prompt's system messages: the shared story context, then its own instructions (#2066). */
const system = (messages: CapabilityLanguageModelMessage[]) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
const isPlanner = (messages: CapabilityLanguageModelMessage[]) =>
  system(messages).includes("chapter planner") && !system(messages).startsWith("You are the arc planner");
const isScene = (messages: CapabilityLanguageModelMessage[]) => /Narrate node \d+ of/u.test(messages.at(-1)!.content);
/** Answers the chapter planner with planReply and every narrator with beatReply. */
const router = () =>
  Array.from(
    { length: 40 },
    () => (messages: CapabilityLanguageModelMessage[]) => json(isPlanner(messages) ? planReply() : beatReply()),
  );

/** The part of a prompt long-term recall shapes: from the timeline to the previous chapter in full. */
function storyPart(messages: CapabilityLanguageModelMessage[]): string {
  const text = messages.map((message) => message.content).join("\n\n");
  const from = text.indexOf("# Canon to date\n");
  const to = text.indexOf("# Previous chapter in full");
  assert.ok(from >= 0 && to > from, text.slice(0, 2000));
  return text.slice(from, to);
}

const words = (n: number, word = (k: number) => `w${k}`) => Array.from({ length: n }, (_, k) => word(k)).join(" ");

test("a summary is embedded in pieces of about 180 words, any language, and a chapter scores its best piece", () => {
  assert.deepEqual(recallChunks("   "), []);
  assert.deepEqual(recallChunks("One short summary."), ["One short summary."]);
  const long = recallChunks(words(400));
  assert.equal(long.length, 3, "400 words: three pieces");
  for (const piece of long) assert.ok(piece.split(" ").length <= RECALL_CHUNK_WORDS && piece.split(" ").length >= 130);
  assert.equal(long.join(" "), words(400), "every word once, in order");
  // A language written without spaces is cut at its words too, never sent whole.
  const japanese = "灯台の守り人は真鍮の鍵を隠した。".repeat(40);
  const pieces = recallChunks(japanese);
  assert.ok(pieces.length > 1, `${pieces.length} pieces`);
  assert.equal(pieces.join(""), japanese);
  // The best piece's similarity; a piece of another model's size is passed over.
  const unit = (values: number[]) => Float32Array.from(values, (v) => v / Math.hypot(...values));
  const query = unit([1, 0, 0]);
  assert.equal(chapterScore(query, [unit([0, 1, 0]), unit([1, 0, 0]), unit([0, 0, 1])]), 1);
  assert.ok(Math.abs(chapterScore(query, [unit([1, 1, 0]), unit([0, 1, 1])]) - Math.SQRT1_2) < 1e-6);
  assert.equal(chapterScore(query, [unit([1, 0])]), -1);
});

test("indexing respects the Engine's caps per call, re-embeds a rewritten summary only, and rebuilds for another model", async () => {
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  let host: CapabilityEmbeddingHost = embedder.host;
  const t = await storyWorld({
    runKey: "r-recallcap-aaaaaa",
    model: { embeddingsFor: async (id) => (id === null ? host : null) },
  });
  // 30 summaries of 900 long words: 150 pieces of some 2.9k characters, past both caps for one call.
  const summaries = Object.fromEntries(
    Array.from({ length: 30 }, (_, n) => [keyOf(`main-${n + 1}`), words(900, (k) => `chapter${n}word${k}`)]),
  );
  await saveStoryMemory(t.store, t.runId, { summaries });
  const recall = createRecallIndex({
    runtime: t.runtime,
    store: t.store,
    background: createBackgroundQueue(t.runtime),
  });
  assert.equal(await recall.ensure(t.runId), true);
  const ready = await settled(recall, t.runId);
  assert.deepEqual({ ...ready, choosable: true }, { phase: "ready", indexed: 30, total: 30, choosable: true });
  assert.ok(embedder.calls.length >= 2, `${embedder.calls.length} calls`);
  for (const call of embedder.calls) {
    assert.ok(call.texts.length <= EMBED_TEXTS_MAX, `${call.texts.length} texts`);
    assert.ok(call.texts.reduce((n, text) => n + text.length, 0) <= EMBED_CHARACTERS_MAX);
    assert.equal(call.inputType, "document");
  }
  assert.equal(embedder.calls.flatMap((call) => call.texts).length, 150, "each piece once");
  const index = (await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!;
  assert.equal(index.spaceId, "fake:words:v1");
  assert.equal(index.connectionId, null);
  assert.equal(index.chapters[keyOf("main-1")]!.vectors.length, 5);

  // Nothing new: nothing queued, nothing embedded.
  embedder.calls.length = 0;
  assert.equal(await recall.ensure(t.runId), false);
  // One summary rewritten: only its pieces are embedded again.
  await saveStoryMemory(t.store, t.runId, {
    summaries: { ...summaries, [keyOf("main-2")]: "REWRITTEN: the ledger, in short." },
  });
  assert.equal(await recall.ensure(t.runId), true);
  await settled(recall, t.runId);
  assert.deepEqual(
    embedder.calls.flatMap((call) => call.texts),
    ["REWRITTEN: the ledger, in short."],
    "the rewritten summary only, by its fingerprint",
  );
  // Another model (an Engine update, another connection): every summary again, in the new space.
  const other = createFakeEmbedder({ spaceId: "fake:other:v2", vectorOf: topicVector });
  host = other.host;
  assert.equal(await recall.ensure(t.runId), true);
  await settled(recall, t.runId);
  assert.equal(other.calls.flatMap((call) => call.texts).length, 146);
  assert.equal((await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!.spaceId, "fake:other:v2");
});

test("opening a story indexes its summaries once, in the background; a story with none queues nothing", async () => {
  const modes: string[] = [];
  const t = await harbour("r-recallopen-aaaaaa", { modes });
  const runs = routesOf(registerRunRoutes, t.deps, "r-recallopen-aaaaaa");
  // Twice at once: one job, and the second open never waits for it.
  const [first, second] = await Promise.all([runs("GET", "/runs/:run"), runs("GET", "/runs/:run")]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const status = await settled(t.recall, t.runId);
  assert.equal(status.phase, "ready");
  assert.equal(status.indexed, 8, "every timeline chapter's summary, never the date's");
  assert.equal(status.total, 8);
  assert.deepEqual(modes, ["background"], "one job, under background admission");
  const embedded = t.embedder.calls.flatMap((call) => call.texts);
  assert.equal(embedded.length, 8, "each summary once");
  assert.ok(!embedded.some((text) => text.startsWith("KAI-DATE")), "a date is no timeline chapter");
  // Opened again with everything indexed: nothing.
  await runs("GET", "/runs/:run");
  await settled(t.recall, t.runId);
  assert.equal(modes.length, 1);

  const fresh = await storyWorld({
    runKey: "r-recallnone-aaaaaa",
    model: {
      embeddingsFor: async () => createFakeEmbedder().host,
      admissionRun: <T>(operation: () => Promise<T>, mode: { kind: string }) => {
        modes.push(mode.kind);
        return operation();
      },
    },
  });
  fresh.deps.recall = createRecallIndex({
    runtime: fresh.runtime,
    store: fresh.store,
    background: createBackgroundQueue(fresh.runtime),
  });
  assert.equal((await routesOf(registerRunRoutes, fresh.deps, "r-recallnone-aaaaaa")("GET", "/runs/:run")).status, 200);
  await settled(fresh.deps.recall, fresh.runId);
  assert.equal(modes.length, 1, "no summaries: no job");
  assert.equal(await fresh.store.readDoc(recallId(fresh.runId), normalizeRecallIndex), null, "and no index");
});

test("a failed index says why and waits for Retry indexing, which runs at once; opening the story never retries it", async () => {
  const modes: string[] = [];
  const t = await harbour("r-recallfail-aaaaaa", { modes });
  const memory = { maintain: async () => true, status: async () => ({}) as never };
  const routes = routesOf(
    (router, deps) =>
      registerMemoryRoutes(router, { store: deps.store, handle: deps.handle, memory, recall: t.recall }),
    t.deps,
    "r-recallfail-aaaaaa",
  );
  const runs = routesOf(registerRunRoutes, t.deps, "r-recallfail-aaaaaa");
  t.embedder.fail("throw");
  await runs("GET", "/runs/:run");
  let status = await settled(t.recall, t.runId);
  assert.deepEqual(status, { phase: "failed", indexed: 0, total: 8, message: "FAKE-EMBEDDINGS-DOWN", choosable: true });
  assert.deepEqual((await routes("GET", "/runs/:run/memory/recall")).body, { status });
  // Opened again: it stays failed, with no new job.
  await runs("GET", "/runs/:run");
  await settled(t.recall, t.runId);
  assert.deepEqual(modes, ["background"]);
  // An embedder that answers with no vectors fails too, in its own words.
  t.embedder.fail("null");
  await routes("POST", "/runs/:run/memory/recall/retry");
  status = await settled(t.recall, t.runId);
  assert.equal(status.message, "The embedding model gave no vectors.");
  // Retry, with the embedder back: the player's request, under foreground admission.
  t.embedder.fail(false);
  const retried = await routes("POST", "/runs/:run/memory/recall/retry");
  assert.equal(retried.status, 200);
  assert.deepEqual(modes, ["background", "foreground", "foreground"]);
  status = await settled(t.recall, t.runId);
  assert.deepEqual(status, { phase: "ready", indexed: 8, total: 8, choosable: true });
  assert.equal((await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!.failure, undefined);
  // A failure on a summary that is then gone: Retry has nothing to embed, and still clears it.
  t.embedder.fail("throw");
  await saveStoryMemory(t.store, t.runId, { summaries: { ...SUMMARIES, [keyOf("main-9")]: "A summary taken back." } });
  await routes("POST", "/runs/:run/memory/recall/retry");
  assert.equal((await settled(t.recall, t.runId)).phase, "failed");
  t.embedder.fail(false);
  await saveStoryMemory(t.store, t.runId, { summaries: SUMMARIES });
  await routes("POST", "/runs/:run/memory/recall/retry");
  assert.deepEqual(await settled(t.recall, t.runId), { phase: "ready", indexed: 8, total: 8, choosable: true });
});

test("only chapters the head condensed, that every scene may know, at least the minimum alike, as many as fit, in story order", async () => {
  const t = await harbour("r-recallpick-aaaaaa");
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const offered: string[][] = [];
  const spy = {
    choose: async (runId: string, options: Parameters<typeof t.recall.choose>[1]) => {
      offered.push(options.candidates.map((candidate) => candidate.title));
      return t.recall.choose(runId, options);
    },
  };
  const plan = (chooseBy: string[], cast = [KAI]) =>
    recallText({ store: t.store, recall: spy }, t.runId, {
      job: "structured",
      cast,
      continues: "main",
      cached: {},
      lastStory: true,
      chooseBy,
    });
  const lighthouse = await plan(["lighthouse"]);
  // Not Night 5 (an entry), Night 6 (in full), her private route chapter or his date: Nights 1–4 only.
  assert.deepEqual(offered[0], ["Night 1", "Night 2", "Night 3", "Night 4"]);
  // Four alike enough (1, .71, .58, .5): #2615, all four, with no count of their own (they fit the tenth of the size),
  // told in story order.
  assert.deepEqual(lighthouse.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  // The minimum: Night 2 is one topic of four alike (.35), so only Nights 4 and 3 come back.
  assert.deepEqual((await plan(["ledger festival storm bell"])).recalled, ["main-3", "main-4"]);
  assert.ok(RECALL_MIN_SIMILARITY > 0.36 && RECALL_MIN_SIMILARITY < 0.57);
  // Nothing alike enough: none.
  const none = await plan(["bell"]);
  assert.equal(none.recalled, undefined);
  assert.ok(!IN_DETAIL.test(none.text), none.text);
  // Without `cached`, her chapter is hers to know: a prompt for her may recall it, one for Sol never.
  const forHer = await recallText({ store: t.store, recall: spy }, t.runId, {
    job: "structured",
    cast: [MIR],
    continues: "main",
    chooseBy: ["lighthouse"],
  });
  assert.ok(offered.at(-1)!.includes(HER_FIRST));
  assert.ok(
    forHer.text.includes(`# Earlier, in detail: [Between chapters 4 and 5] ${HER_FIRST}\nHER-FIRST-SUMMARY`),
    forHer.text,
  );
  // His side of the previous chapter goes in full beside it, so it is never recalled, not even for him; nor is his date,
  // which is never in the timeline.
  assert.ok(!offered.at(-1)!.some((title) => title.startsWith(KAI_SIDE)), offered.at(-1)!.join("\n"));
  await recallText({ store: t.store, recall: spy }, t.runId, {
    job: "structured",
    cast: [KAI],
    continues: "main",
    chooseBy: ["lighthouse"],
  });
  assert.deepEqual(offered.at(-1), ["Night 1", "Night 2", "Night 3", "Night 4"]);
  await recallText({ store: t.store, recall: spy }, t.runId, {
    job: "structured",
    cast: [SOL],
    continues: "main",
    chooseBy: ["lighthouse"],
  });
  assert.ok(!offered.at(-1)!.includes(HER_FIRST));
  // The previous chapter condensed into the head too (S/memory/timeline.ts's ponytail): it goes in full, never recalled.
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    covered: Object.keys(SUMMARIES),
    summaries: SUMMARIES,
  });
  await plan(["lighthouse"]);
  assert.deepEqual(offered.at(-1), ["Night 1", "Night 2", "Night 3", "Night 4", "Night 5"]);
  // How the previous chapter ended is part of what the plan is about: its last words alone choose here.
  await complete(
    t,
    { key: "main-6", kind: "main", number: 6, lead: KAI, title: "Night 6" },
    "NIGHT-6: the ledger burned.",
    "2026-10-28T06:00:00.000Z",
  );
  assert.deepEqual((await plan(["Nothing in particular."])).recalled, ["main-2", "main-3", "main-4"]);
});

test("the protagonist can recall a solo chapter in later main plans and scenes with or without a lead", async () => {
  const t = await harbour("r-recallsolo-aaaaaa");
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, "main-1")), normalizeChapter, (chapter) =>
    chapter ? { ...chapter, lead: "", nodes: [{ i: 0, kind: "beat", guide: "Explore.", cast: [] }] } : chapter,
  );
  const summaries = {
    [keyOf("main-1")]: "You found the bell beneath the pier.",
    [keyOf("main-2")]: "Kai kept the bell's secret.",
  };
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: Object.keys(summaries), summaries });
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  for (const recallLed of [null, SOL]) {
    const options = { cast: recallLed ? [recallLed] : [], continues: "main" as const, cached: {}, recallLed };
    const plan = await recallText({ store: t.store, recall: t.recall }, t.runId, {
      ...options,
      job: "structured",
      chooseBy: ["bell"],
    });
    assert.deepEqual(plan.recalled, ["main-1"]);
    const scene = await recallText({ store: t.store }, t.runId, {
      ...options,
      job: "narration",
      recalled: plan.recalled,
      recallPieces: plan.recallPieces,
    });
    for (const prompt of [plan, scene]) {
      assert.match(prompt.text, /You found the bell beneath the pier/);
      assert.doesNotMatch(prompt.text, /Kai kept/);
    }
  }
});

test("a new lead recalls marked public events and old scenes witnessed together, never another lead's private details", async () => {
  const t = await harbour("r-recallpublic-aaaaaa");
  const cast = [KAI, SOL];
  const together = { i: 0, kind: "beat" as const, guide: "Together.", cast };
  const alone = { ...together, cast: [SOL] };
  for (const [at, nodes] of [[alone], [together], [together, { ...alone, i: 1 }], [alone]].entries()) {
    await t.store.updateDoc(
      runDocTarget("chapter", chapterId(t.runId, "main-" + (at + 1))),
      normalizeChapter,
      (chapter) =>
        chapter ? { ...chapter, lead: SOL, nodes, title: at === 0 ? "Private title" : chapter.title } : chapter,
    );
  }
  const summaries = {
    [keyOf("main-1")]: "Sol's secret ledger.\n[Public] The bell melted into a brooch. [/Public]\nNobody knew his plan.",
    [keyOf("main-2")]: "The bell was raised before them both.",
    [keyOf("main-3")]: "They discussed the bell in private.",
    [keyOf("main-4")]: "[Public] A malformed bell record. [/Public] Followed by private text.",
    [keyOf("route-" + MIR + "-2")]: "[Public] A private route's bell. [/Public]",
  };
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: Object.keys(summaries), summaries });
  await t.recall.ensure(t.runId);
  const indexed = await settled(t.recall, t.runId);
  assert.deepEqual([indexed.indexed, indexed.total], [5, 5]);
  const options = { job: "structured" as const, cast: [KAI], continues: "main" as const, cached: {}, recallLed: KAI };
  const plan = (topic: string) =>
    recallText({ store: t.store, recall: t.recall }, t.runId, { ...options, chooseBy: [topic] });
  const result = await plan("bell");
  // An older reader sees only the keys it can safely render in full, even when it refits the plan.
  assert.deepEqual(result.recalled, ["main-2"]);
  assert.ok(result.text.includes("The bell melted into a brooch.") && result.text.includes("before them both"));
  assert.doesNotMatch(result.text, /ledger|Nobody knew|Private title|in private|malformed|private route/);
  assert.equal((await plan("ledger")).recalled, undefined, "a secret cannot trigger another lead's recall");
  const scene = await recallText({ store: t.store }, t.runId, {
    ...options,
    recalled: result.recalled,
    recallPieces: result.recallPieces,
  });
  assert.equal(scene.text, result.text);
  // No one is a deliberate choice. A later scene can have a guest who did not witness any of these chapters.
  const solo = { ...options, cast: [], recallLed: null };
  const independent = await recallText({ store: t.store, recall: t.recall }, t.runId, {
    ...solo,
    chooseBy: ["bell"],
  });
  const guest = await recallText({ store: t.store }, t.runId, {
    ...solo,
    job: "narration",
    cast: [MIR],
    recalled: ["main-2", "main-3"],
    recallPieces: independent.recallPieces,
  });
  for (const context of [independent, guest]) {
    assert.match(context.text, /The bell melted into a brooch/);
    assert.doesNotMatch(
      context.text,
      /ledger|Nobody knew|Private title|before them both|in private|malformed|private route/,
    );
  }
  const publicOnly = normalizeChapter({
    ...(await t.store.readDoc(chapterId(t.runId, "main-2"), normalizeChapter)),
    recalled: [],
    recallPieces: result.recallPieces,
  })!;
  const replay = () =>
    recallText({ store: t.store }, t.runId, {
      ...options,
      recalled: publicOnly.recalled,
      recallPieces: publicOnly.recallPieces,
    });
  assert.match((await replay()).text, /The bell melted into a brooch/);
  for (const reader of [KAI, GROUP_THREAD]) {
    const chat = await recallText({ store: t.store, recall: t.recall }, t.runId, {
      job: "chat",
      reader,
      apart: true,
      query: { cues: ["bell"] },
    });
    assert.match(chat.recalls!.text, /The bell melted into a brooch/);
    assert.doesNotMatch(chat.recalls!.text, /ledger|Nobody knew|Private title|malformed|private route/);
  }
  const date = await recallText({ store: t.store, recall: t.recall }, t.runId, {
    job: "structured",
    cast: [KAI],
    recallFor: { li: KAI },
    chooseBy: ["bell"],
  });
  assert.match(date.text, /The bell melted into a brooch/);
  assert.doesNotMatch(date.text, /ledger|Nobody knew|Private title|malformed|private route/);
  const own = await recallText({ store: t.store, recall: t.recall }, t.runId, {
    ...options,
    cast: [SOL],
    recallLed: SOL,
    chooseBy: ["ledger"],
  });
  assert.ok(own.text.includes("Sol's secret ledger."));
  // A later edit can remove the public passage. Even a chapter witnessed by both leads must not broaden that grant.
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, "main-1")), normalizeChapter, (chapter) => ({
    ...chapter,
    nodes: [together],
  }));
  summaries[keyOf("main-1")] = "Sol's secret ledger.";
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: Object.keys(summaries), summaries });
  assert.doesNotMatch((await replay()).text, /secret ledger|Private title|melted into a brooch/);
});

test("a long summary returns the winning late passage within the smallest recall budget", async () => {
  const t = await harbour("r-recallpiece-aaaaaa");
  const long = "An unrelated introduction. " + words(1400, (n) => "tide" + (n % 89)) + " The bell became a brooch.";
  const key = keyOf("main-1");
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: [key], summaries: { [key]: long } });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    memoryTokens: 10_000,
  }));
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const options = { job: "structured" as const, cast: [KAI], continues: "main" as const, cached: {}, recallLed: KAI };
  const plain = await recallText({ store: t.store }, t.runId, options);
  const result = await recallText({ store: t.store, recall: t.recall }, t.runId, { ...options, chooseBy: ["bell"] });
  assert.deepEqual(result.recalled, ["main-1"]);
  assert.deepEqual(result.recallPieces, [
    { key: "main-1", index: recallChunks(long).length - 1, fingerprint: fingerprintOf(long), excerpt: true },
  ]);
  assert.match(result.text, /The bell became a brooch/);
  assert.doesNotMatch(result.text, /unrelated introduction/);
  assert.ok(estimateTextTokens(result.overview) <= estimateTextTokens(plain.overview) + recallRoom(10_000));
  const scene = () =>
    recallText({ store: t.store }, t.runId, {
      ...options,
      job: "narration",
      recalled: result.recalled,
      recallPieces: result.recallPieces,
    });
  assert.equal((await scene()).text, result.text);
  // The same index in a revised summary points at an unrelated passage. The whole replacement cannot fit.
  const edited = long.replace("The bell became a brooch.", "A completely unrelated tide.");
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: [key], summaries: { [key]: edited } });
  assert.equal((await scene()).recalled, undefined);
  await saveStoryMemory(t.store, t.runId, { head: HEAD, covered: [key], summaries: { [key]: "The bell was sold." } });
  const short = await scene();
  assert.match(short.overview, /The bell was sold/);
  assert.equal(short.recallPieces, undefined);
});

test("#2304: another lead’s unwitnessed unmarked chapter stays out of the plan and its scenes", async () => {
  const t = await harbour("r-recalllead-aaaaaa");
  // Night 2 was Sol's to lead; the lighthouse query scores it .71, so it would be chosen if any lead's counted.
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, "main-2")), normalizeChapter, (chapter) => ({
    ...chapter,
    lead: SOL,
  }));
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const offered: string[][] = [];
  const spy = {
    choose: async (runId: string, options: Parameters<typeof t.recall.choose>[1]) => {
      offered.push(options.candidates.map((candidate) => candidate.title));
      return t.recall.choose(runId, options);
    },
  };
  const plan = (recallLed?: string) =>
    recallText({ store: t.store, recall: spy }, t.runId, {
      job: "structured",
      cast: recallLed ? [recallLed] : [KAI],
      continues: "main",
      cached: {},
      lastStory: true,
      chooseBy: ["lighthouse"],
      ...(recallLed ? { recallLed } : {}),
    });
  assert.deepEqual((await plan()).recalled, ["main-1", "main-2", "main-3", "main-4"], "without a lead, as before");
  assert.deepEqual((await plan(KAI)).recalled, ["main-1", "main-3", "main-4"], "Kai's own, Sol's Night 2 left out");
  assert.deepEqual(offered.at(-1), ["Night 1", "Night 3", "Night 4"]);
  assert.equal((await plan(SOL)).recalled?.join(), "main-2", "Sol's one chapter");
  // Mireille led no main chapter, but her own route chapter is hers: recalled, titled private, in the shared context.
  const hers = await plan(MIR);
  assert.deepEqual(hers.recalled, [`route-${MIR}-2`]);
  assert.ok(
    hers.text.includes(`# Earlier, in detail: [Between chapters 4 and 5] ${HER_FIRST}\nHER-FIRST-SUMMARY`),
    hers.text,
  );
  // Her chapter's scenes send it too, for every cast, as the plan saved it; without the Lead a scene could not.
  const scene = (recallLed?: string) =>
    recallText({ store: t.store }, t.runId, {
      job: "narration",
      cast: [SOL],
      continues: "main",
      cached: {},
      lastStory: true,
      recalled: [`route-${MIR}-2`],
      ...(recallLed ? { recallLed } : {}),
    });
  assert.equal((await scene(MIR)).text, hers.text, "byte for byte, as the plan cached it");
  assert.equal((await scene()).recalled, undefined);

  // The plan behind POST /chapters/next does the same, and saves it for the chapter's scenes.
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const chapter = (await t.store.readDoc(chapterId(t.runId, "main-7"), normalizeChapter))!;
  assert.deepEqual(chapter.recalled, ["main-1", "main-3", "main-4"]);
  const story = storyPart(t.calls.find((call) => isPlanner(call.messages))!.messages);
  assert.ok(!story.includes(SUMMARIES[keyOf("main-2")]), "Sol's Night 2 is not recalled in detail");
  assert.ok(story.includes(SUMMARIES[keyOf("main-4")]), story);
});

/**
 * The harbour story with a long condensed head (about 12.1k tokens, within the default's 13k for the story so far) and a
 * long summary for Night 2 (about 2.4k, past the default's 2k recalled by meaning, within the largest size's 3k); every
 * other summary is a sentence. A lighthouse plan chooses Night 1 (1), Night 2 (.71), Night 3 (.58) and Night 4 (.5),
 * closest first.
 */
async function longHarbour(runKey: string, summaries: Record<string, string> = {}) {
  const t = await harbour(runKey);
  const head = `${HEAD} ${words(7000, (w) => `tide${w % 89}`)}`;
  const long = `${SUMMARIES[keyOf("main-2")]} ${words(1400, (w) => `tide${w % 89}`)}`;
  await saveStoryMemory(t.store, t.runId, {
    head,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(keyOf("date-1", "character-story")),
    summaries: { ...SUMMARIES, [keyOf("main-2")]: long, ...summaries },
  });
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const options = { job: "structured" as const, cast: [KAI], continues: "main" as const, cached: {}, lastStory: true };
  const plan = () =>
    recallText({ store: t.store, recall: t.recall, runtime: t.runtime }, t.runId, {
      ...options,
      chooseBy: ["lighthouse"],
    });
  const resize = (memoryTokens: number) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({ ...world, memoryTokens }));
  return { t, long, options, plan, resize };
}

/** The run's size for the story so far, at this memory size. */
const room = (tokens?: number) => memoryBudget(tokens).summaries;
/** #2615: the room of what is recalled by meaning, at this memory size. */
const recallRoom = (tokens?: number) => memoryBudget(tokens).recall;

test("#2571, #2615: recalled chapters have their own room, a tenth of the memory size, fitted when the plan chooses them and kept by its scenes", async () => {
  const { t, long, options, plan, resize } = await longHarbour("r-recallfit-aaaaaa");
  const plain = await recallText({ store: t.store }, t.runId, options);
  const timeline = estimateTextTokens(plain.overview);
  assert.ok(timeline > room(10_000) && timeline < room(), `the timeline alone is ${timeline} tokens`);
  const night2 = estimateTextTokens(long);
  assert.ok(night2 > recallRoom() && night2 + 200 < recallRoom(30_000), `Night 2's summary is ${night2} tokens`);

  // Night 2 cannot fit whole at the default. Its matching piece fits alongside the other three summaries.
  const atDefault = await plan();
  assert.deepEqual(atDefault.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(
    atDefault.text.includes("# Chapter 1 in detail: Night 1") && atDefault.text.includes("# Chapter 4 in detail"),
  );
  assert.ok(atDefault.text.includes("[Excerpt] NIGHT-TWO-SUMMARY") && !atDefault.text.includes(long));
  const piece = { key: "main-2", index: 0, fingerprint: fingerprintOf(long) };
  assert.deepEqual(atDefault.recallPieces, [{ ...piece, excerpt: true }]);
  const sent = (context: { overview: string }) => estimateTextTokens(context.overview);
  assert.ok(sent(atDefault) <= timeline + recallRoom(), `${sent(atDefault)} tokens`);
  assert.ok(sent(atDefault) > timeline, "a partial summary did fit");
  // The largest size (3k recalled by meaning): all four fit.
  await resize(30_000);
  const large = await plan();
  assert.deepEqual(large.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(sent(large) <= timeline + recallRoom(30_000));
  assert.ok(large.text.includes(long));
  assert.deepEqual(large.recallPieces, [piece]);
  const scene = ({ recalled, recallPieces }: typeof large) =>
    recallText({ store: t.store }, t.runId, { ...options, job: "narration", recalled, recallPieces });
  assert.equal((await scene(large)).text, large.text, "the plan and its scenes use the same passage without a search");
  assert.equal((await scene(atDefault)).text, atDefault.text, "an excerpt stays an excerpt at a larger size");
  // The smallest (6.5k for the story so far): the timeline alone is past it and past its 1k recalled by meaning too, so
  // none goes in, and the prompt is as it is without recall.
  await resize(10_000);
  assert.ok(timeline > room(10_000) + recallRoom(10_000));
  const small = await plan();
  assert.equal(small.recalled, undefined);
  assert.equal((await scene(large)).recalled, undefined, "a previously larger plan cannot exceed the new limit");
});

test("#2571 on #2572, #2615: a home scene the timeline does not cover yet, and the last Character Story, are part of the story so far", async () => {
  // Both go into every storyline chapter's prompt beside the timeline. #2615: they are part of the story so far's 65%,
  // so once it is past that part, what is recalled by meaning has only what is left of both together.
  // An afternoon at her home with Kai and then a Character Story, both after Night 6, summarized but not in the
  // timeline yet: each goes in by its long summary.
  const HOME = `HOME-SUMMARY ${words(1500, (w) => `kettle${w % 53}`)}`;
  const STORY = `STORY-SUMMARY ${words(2000, (w) => `lantern${w % 61}`)}`;
  const homeKey = homeSceneKey(KAI, 1);
  const { t, long, options, plan, resize } = await longHarbour("r-recallhome-aaaaaa", {
    [keyOf(homeKey, "character-story")]: HOME,
    [keyOf("story-memory-kai-1", "character-story")]: STORY,
  });
  assert.deepEqual((await plan()).recalled, ["main-1", "main-2", "main-3", "main-4"], "without them, as above");
  const timeline = estimateTextTokens((await recallText({ store: t.store }, t.runId, options)).overview);
  await complete(
    t,
    { key: homeKey, kind: "story", li: KAI, lead: KAI, title: "At Home with Kai" },
    "HOME-SCENE",
    "2026-10-28T06:45:00.000Z",
  );
  const home = estimateTextTokens(HOME);
  assert.ok(timeline + home > room() + recallRoom(), `${timeline} + ${home}`);
  const withHome = await plan();
  assert.ok(withHome.text.includes('# Recent canon summary: [After chapter 6] "At Home with Kai"'), withHome.text);
  assert.equal(withHome.recalled, undefined, "at the default size, nothing is left beside it");
  await resize(30_000);
  assert.ok(timeline + home < room(30_000));
  assert.deepEqual((await plan()).recalled, ["main-1", "main-2", "main-3", "main-4"], "at the largest, all four do");
  // The last Character Story is part of it too. Night 2 no longer fits whole in what is left.
  await complete(
    t,
    { key: "story-memory-kai-1", kind: "story", li: KAI, lead: KAI, title: "The Lantern Vow" },
    "STORY-SCENE",
    "2026-10-28T06:50:00.000Z",
  );
  const story = estimateTextTokens(STORY);
  const both = timeline + home + story;
  assert.ok(both > room(30_000), `${both}`);
  assert.ok(both + estimateTextTokens(long) > room(30_000) + recallRoom(30_000), "Night 2 would pass both together");
  assert.ok(both + 300 < room(30_000) + recallRoom(30_000), "Nights 1, 3 and 4 still fit");
  const withStory = await plan();
  assert.ok(withStory.text.includes("# Last Character Story, by its summary: "), withStory.text);
  assert.deepEqual(withStory.recalled, ["main-1", "main-2", "main-3", "main-4"]);
});

test("#2614: a chapter's recalled chapters are fitted again to a lowered size, once the upkeep owes the timeline nothing", async () => {
  // The chapter in progress shrinks too. Its first scene after the upkeep (S/story/ beats.ts, `fit`) fits what its plan
  // chose at the larger size as a plan would, and saves what is left.
  const { t, long, options, plan, resize } = await longHarbour("r-recallrefit-aaaaaa");
  await resize(30_000);
  const planned = await plan();
  const chosen = planned.recalled!;
  assert.deepEqual(chosen, ["main-1", "main-2", "main-3", "main-4"]);
  const scene = (fit: boolean) =>
    recallText({ store: t.store, recall: t.recall }, t.runId, {
      ...options,
      job: "narration",
      recalled: chosen,
      recallPieces: planned.recallPieces,
      ...(fit ? { fit } : {}),
    });
  const timeline = async () => estimateTextTokens((await recallText({ store: t.store }, t.runId, options)).overview);
  // At the default size only Night 2’s best matching passage fits.
  await resize(20_000);
  const fitted = await scene(true);
  assert.deepEqual([fitted.recalled, fitted.settled], [["main-1", "main-2", "main-3", "main-4"], true]);
  const before = await timeline();
  assert.ok(estimateTextTokens(fitted.overview) <= before + recallRoom(), `${estimateTextTokens(fitted.overview)}`);
  assert.deepEqual((await scene(false)).overview, fitted.overview, "the budget applies while waiting for upkeep too");
  // Before the upkeep the long head exhausts the smaller budget.
  await resize(10_000);
  const owed = await scene(true);
  assert.deepEqual([owed.recalled, owed.settled], [undefined, undefined]);
  // After it (a head of about 5k, within 10k's 6.5k with the entries): fitted to that size's 1k.
  const covered = ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`].map((id) => keyOf(id));
  await saveStoryMemory(t.store, t.runId, {
    head: `${HEAD} ${words(3000, (w) => `tide${w % 89}`)}`,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: [...covered, keyOf("date-1", "character-story")],
    summaries: { ...SUMMARIES, [keyOf("main-2")]: long },
  });
  const after = await scene(true);
  assert.deepEqual([after.recalled, after.settled], [["main-1", "main-2", "main-3", "main-4"], true]);
  const condensed = await timeline();
  assert.ok(condensed <= room(10_000), `${condensed}`);
  assert.ok(
    estimateTextTokens(after.overview) <= condensed + recallRoom(10_000),
    `${estimateTextTokens(after.overview)}`,
  );
  assert.ok(estimateTextTokens(long) > recallRoom(10_000), "Night 2 would not have fit");
});

test("a chapter's plan saves what it recalls, between the head and the newest entries, and its scenes send exactly that", async () => {
  const t = await harbour("r-recallplan-aaaaaa");
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const chapter = (await t.store.readDoc(chapterId(t.runId, "main-7"), normalizeChapter))!;
  // #2615: no count of their own, so four are saved (the saved list was at most three).
  assert.deepEqual(chapter.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(!("recalled" in toChapterView(chapter)), "never sent to the client");
  const planPrompt = t.calls.find((call) => isPlanner(call.messages))!.messages;
  const story = storyPart(planPrompt);
  // The head, then each recalled chapter's whole original summary, then the newest entries, as before.
  const at = (text: string) => {
    const index = story.indexOf(text);
    assert.ok(index >= 0, `${text} in\n${story}`);
    return index;
  };
  const order = [
    at(`# Canon to date\n${HEAD_TAG}\n${HEAD}`),
    at(`# Chapter 1 in detail: Night 1\n${SUMMARIES[keyOf("main-1")]}`),
    at(`# Chapter 2 in detail: Night 2\n${SUMMARIES[keyOf("main-2")]}`),
    at(`# Chapter 3 in detail: Night 3\n${SUMMARIES[keyOf("main-3")]}`),
    at(`# Chapter 4 in detail: Night 4\n${SUMMARIES[keyOf("main-4")]}`),
    at("# Canon to date, continued\n[Chapter 5] Night 5\nENTRY-FIVE: the dark."),
  ];
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.ok(!story.includes("ENTRY-SIX"), "the previous chapter's entry stays out, as before");
  // The debug log names each candidate's score and which were recalled.
  const logged = t.logs.find((entry) => entry.level === "debugOverride" && entry.args[0] === "recall");
  assert.ok(logged && logged.override === true, "logged in debug mode");
  assert.deepEqual(JSON.parse(String(logged.args[3])), [
    { title: "Night 1", score: 1, recalled: true },
    { title: "Night 2", score: 0.707, recalled: true },
    { title: "Night 3", score: 0.577, recalled: true },
    { title: "Night 4", score: 0.5, recalled: true },
  ]);

  // The index changes after the plan (the embedder is gone): the scenes still send exactly what the plan chose.
  t.embedder.fail("throw");
  await t.store.removeDoc(recallId(t.runId));
  for (const i of ["0", "1"]) {
    const served = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-7", i });
    assert.equal(served.status, 200, JSON.stringify(served.body));
    await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 99 }, { key: "main-7", i });
  }
  await t.settle();
  const scenes = t.calls.filter((call) => isScene(call.messages));
  assert.ok(scenes.length >= 2, `${scenes.length} scene prompts`);
  for (const scene of scenes) assert.equal(storyPart(scene.messages), story, "byte for byte, as the plan cached it");
  // Two scenes with different casts read the same story context.
  const scene = (cast: string[]) =>
    recallText({ store: t.store }, t.runId, {
      job: "narration",
      cast,
      continues: "main",
      cached: {},
      lastStory: true,
      recalled: chapter.recalled,
    });
  const [kai, sol] = [await scene([KAI]), await scene([SOL, MIR])];
  assert.equal(kai.text, sol.text);
  assert.deepEqual(kai.recalled, ["main-1", "main-2", "main-3", "main-4"]);

  // No prompt ever carries the index: none of its vectors, nor the document.
  t.embedder.fail(false);
  await t.recall.ensure(t.runId, { retry: true });
  await settled(t.recall, t.runId);
  const index = (await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!;
  const vectors = Object.values(index.chapters).flatMap((entry) => entry.vectors);
  assert.equal(vectors.length, 8);
  const sent = t.calls.flatMap((call) => call.messages.map((message) => message.content)).join("\n");
  for (const vector of vectors) assert.ok(!sent.includes(vector.slice(0, 24)));
  assert.ok(!sent.includes("spaceId") && !sent.includes("fake:words") && !sent.includes(recallId(t.runId)));
  const sources = JSON.stringify(await readMemorySources(t.store, t.runId));
  assert.ok(!vectors.some((vector) => sources.includes(vector.slice(0, 24))), "and it is no memory source");
});

test("with no embeddings, or no index, the prompt is exactly what it was, and the plan saves nothing", async () => {
  const options = { job: "structured" as const, cast: [KAI], continues: "main" as const, cached: {}, lastStory: true };
  const t = await harbour("r-recallnoemb-aaaaaa");
  const before = await recallText({ store: t.store }, t.runId, options);
  assert.ok(
    before.text.includes(`# Canon to date\n${HEAD_TAG}\n${HEAD}\n\n[Chapter 5] Night 5\nENTRY-FIVE`),
    before.text,
  );
  // No index yet.
  const unindexed = await recallText({ store: t.store, recall: t.recall }, t.runId, {
    ...options,
    chooseBy: ["lighthouse"],
  });
  assert.equal(unindexed.text, before.text);
  assert.equal(unindexed.recalled, undefined);
  // An index, and an embedder that fails, or gives no vectors.
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  for (const mode of ["throw", "null"] as const) {
    t.embedder.fail(mode);
    const failed = await recallText({ store: t.store, recall: t.recall }, t.runId, {
      ...options,
      chooseBy: ["lighthouse"],
    });
    assert.equal(failed.text, before.text, mode);
    assert.equal(failed.recalled, undefined);
  }
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const chapter = (await t.store.readDoc(chapterId(t.runId, "main-7"), normalizeChapter))!;
  assert.equal(chapter.recalled, undefined, "nothing recalled, nothing saved");
  assert.ok(!IN_DETAIL.test(storyPart(t.calls.find((call) => isPlanner(call.messages))!.messages)));
  // An older chapter with no `recalled` sends none.
  const scene = await recallText({ store: t.store }, t.runId, { ...options, job: "narration" });
  assert.equal(scene.text, before.text);
});

// ── #2615: every chapter's plan recalls earlier chapters by meaning ──

/** Kaveh's rank 2 story (#2458), his own, which the head condensed: a lighthouse query scores it 1, as Night 1. */
const KAVEH_TWO = friendRankKey(KAVEH, 2);
const KAVEH_SUMMARY = "KAVEH-TWO-SUMMARY: the lighthouse bridge, sketched on the pier.";
const NIGHTS = ["Night 1", "Night 2", "Night 3", "Night 4"];

/** A date scene's reply: one small choice whose options score 1, 0 and -1. */
const dateBeat = () =>
  beatReply({
    musicMood: "date",
    choices: [
      {
        kind: "small",
        at: 1,
        options: [1, 0, -1].map((score) => ({
          text: `Answer ${score}`,
          selection: { kind: "dialogue", text: `Line ${score}.` },
          segments: [{ speaker: "Kai", text: "Hm." }],
          score,
        })),
      },
    ],
  });

/** A valid reply for each planner the plans below call, and a narrator's for every scene. */
function plansRouter() {
  const ledger = { relationship: [], conflict: [], offscreen: [] };
  const beats = (n: number, cast: string[] = []) =>
    Array.from({ length: n }, (_, i) => ({ kind: "beat", guide: `Scene ${i + 1}.`, cast }));
  return Array.from({ length: 80 }, () => (messages: CapabilityLanguageModelMessage[]) => {
    const prompt = system(messages);
    if (prompt.includes("You plan one DATE")) {
      return json({
        title: "Lamp Hour",
        place: "The Lantern Pier",
        tags: [],
        goesWrong: false,
        beats: [1, 2, 3].map((n) => ({ guide: `Date scene ${n}.` })),
        keepsake: { brief: "The pier at night, from behind." },
      });
    }
    if (prompt.includes("route planner")) {
      const nodes = beats(4, [KAI]);
      nodes[1] = { ...nodes[1]!, kind: "moment", moment: "read-him" } as (typeof nodes)[number];
      return json({ title: "The North Light", tags: [], summary: "Up to the lamp.", nodes, ledger });
    }
    if (prompt.includes("repair planner")) {
      return json({ title: "Low Tide", tags: [], summary: "He comes back.", nodes: beats(2, [KAI]), ledger });
    }
    if (/(?:Character|Bond|Extra) Story planner/u.test(prompt)) {
      return json({
        kind: "what-if",
        premise: "PREMISE: the lamp never went out.",
        title: "Side Light",
        tags: [],
        summary: "A quiet night.",
        voicedLine: "Stay a while.",
        nodes: beats(3),
        ledger,
      });
    }
    if (prompt.includes("You are a story planner")) {
      return json({ title: "Bridge Lights", tags: [], summary: "A long walk.", nodes: beats(FRIEND_STORY_NODES.rank) });
    }
    const date = messages.some((message) => message.content.includes("This chapter is a DATE"));
    return json(date ? dateBeat() : beatReply());
  });
}

/**
 * The harbour story (above) with Kaveh, her friend, and his rank 2 story, which the head condensed with Nights 1–4. What
 * Kai wants, his rank 11 reveal and Kaveh's rank 3 theme name the lighthouse, so each plan below chooses by it. With
 * `long`, longHarbour's head and Night 2; with no `index`, nothing is indexed. `offered`: what each choice was offered.
 */
async function plansHarbour(runKey: string, { long = false, index = true } = {}) {
  const t = await harbour(runKey, { replies: plansRouter() });
  await seedFriend(t, {
    friend: friendBible({ growth: { ...friendBible().growth, "3": "RANK-THREE: the lighthouse they both keep." } }),
  });
  const bond = BOND_RANKS.map(({ level }) => ({ level, truth: `BOND-TRUTH-${level}: the lighthouse he never left.` }));
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    bible: bible({ want: "to keep the lighthouse burning", bond }),
  }));
  // His date, as a date is saved, so the dates below are the next ones.
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, "date-1")), normalizeChapter, (chapter) => ({
    ...chapter,
    date: {
      li: KAI,
      place: "aquarium",
      placeName: "The Lantern Aquarium",
      herLook: BASE_LOOK,
      hisLook: BASE_LOOK,
      goesWrong: false,
      makeItRight: null,
      keepsake: { brief: "The jellyfish tank." },
    },
  }));
  await complete(
    t,
    {
      key: KAVEH_TWO,
      kind: "story",
      lead: "",
      title: "Bridge Plans",
      friendStory: { kind: "rank", friends: [KAVEH], level: 2 },
      nodes: [{ i: 0, kind: "beat", guide: "The pier.", cast: [] }],
    },
    "KAVEH-TWO",
    "2026-10-28T04:50:00.000Z",
  );
  const tide = (n: number) => words(n, (w) => `tide${w % 89}`);
  await saveStoryMemory(t.store, t.runId, {
    head: long ? `${HEAD} ${tide(7000)}` : HEAD,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(keyOf("date-1", "character-story"), keyOf(KAVEH_TWO, "character-story")),
    summaries: {
      ...SUMMARIES,
      ...(long ? { [keyOf("main-2")]: `${SUMMARIES[keyOf("main-2")]} ${tide(1400)}` } : {}),
      [keyOf(KAVEH_TWO, "character-story")]: KAVEH_SUMMARY,
    },
  });
  if (index) {
    await t.recall.ensure(t.runId);
    await settled(t.recall, t.runId);
  }
  const offered: string[][] = [];
  t.deps.recall = {
    choose: async (runId: string, options: Parameters<typeof t.recall.choose>[1]) => {
      offered.push(options.candidates.map((candidate) => candidate.title));
      return t.recall.choose(runId, options);
    },
  };
  const state = (change: (state: RunState) => RunState) =>
    t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, change);
  const setLi = (li: string, changes: Partial<RunState["lis"][string]>) =>
    state((current) => ({ ...current, lis: { ...current.lis, [li]: { ...current.lis[li]!, ...changes } } }));
  const resize = (memoryTokens: number) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({ ...world, memoryTokens }));
  return { ...t, offered, state, setLi, resize };
}
type PlansWorld = Awaited<ReturnType<typeof plansHarbour>>;

/** Kai's date (#2424, his invitation), Mireille along. */
async function planKaiDate(t: PlansWorld) {
  const run = (await readRun(t.store, t.runId))!;
  const units = [KAI, MIR].map((li) => run.units.find((unit) => unit.id === li)!);
  const invited = { message: "msg-lamp", text: "Come up the lighthouse with me tonight." };
  return (
    await planDate(t.deps, t.runId, run, { units, cast: [KAI, MIR], herLook: BASE_LOOK, invited }, { debugMode: true })
  ).chapter;
}

/** A Memory or a Moment of `li`'s, about `premise`. */
const memoryItem = (li: string, kind: Item["kind"], premise: string): Item => ({
  id: `memories-0-${li === KAI ? "f" : "a1"}`,
  kind,
  banner: "memories-0",
  li,
  title: kind === "memory5" ? "Archive Light" : "Dusk Watch",
  premise,
  art: null,
  story: null,
  createdAt: "2026-10-28T07:00:00.000Z",
});

/** Writes the chapter's first scene; the prompt it was written from. */
async function firstScene(t: PlansWorld, key: string) {
  await t.state((state) =>
    state.chapters[key]
      ? state
      : { ...state, chapters: { ...state.chapters, [key]: { beatsRead: 0, completed: null, applied: [] } } },
  );
  const from = t.calls.length;
  const served = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" });
  assert.equal(served.status, 200, JSON.stringify(served.body));
  await t.settle();
  return t.calls.slice(from).find((call) => /Narrate node 1 of/u.test(call.messages.at(-1)!.content))!.messages;
}

const isPlan = (messages: CapabilityLanguageModelMessage[]) => /planner|You plan one DATE/u.test(system(messages));

/** A closed conversation as a memory source, private to `li`; `filler` ones are about no topic and fill the pool. */
const talkOf = (li: string, id: string, content: string, order: number): ForgeMemorySource => ({
  id,
  kind: "chat",
  title: `${id} (private)`,
  content,
  order,
  audience: [li],
});
const filler = Array.from({ length: 12 }, (_, n) =>
  talkOf(KAI, `kai-${n}`, `TALK-${n} ${words(300, (w) => `lamp${(n + w) % 83}`)}`, 10000 + n),
);

test("#3132: a chapter's plan brings back the older small memories it is about, not those about what its lead wants", async () => {
  /** The harbour story, its next arc about a bell, with Kai's older conversations about several things. */
  const world = async (runKey: string, replies = router()) => {
    const t = await harbour(runKey, {
      thoughts: "Take me to the festival.",
      replies,
      arcReply: (prompt) => {
        const arc = JSON.parse(fakeArcReply(prompt)) as { chapters: string[] };
        return json({ ...arc, chapters: arc.chapters.map(() => "Someone rings the bell at dawn.") });
      },
    });
    const bond = BOND_RANKS.map(({ level }) => ({ level, truth: "He never rang the bell that night." }));
    await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
      ...unit,
      bible: bible({ want: "to keep the lighthouse burning", bond }),
    }));
    const readSources = async () => [
      talkOf(KAI, "kai-want", "KAI-WANT: he showed her the lighthouse stairs.", 9000),
      ...[1, 2, 3, 4, 5, 6].map((n) =>
        talkOf(KAI, `kai-bell-${n}`, `KAI-BELL-${n}: he is afraid of the bell in a storm.`, 9000 + n),
      ),
      talkOf(KAI, "kai-festival", "KAI-FESTIVAL: he hid from the festival.", 9007),
      talkOf(MIR, "mir-bell", "MIR-BELL: she broke the bell.", 9008),
      ...filler,
    ];
    const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background: t.background, readSources });
    const memory = createOtomeMemory({
      runtime: t.runtime,
      store: t.store,
      background: t.background,
      readSources,
      recall,
    });
    Object.assign(t.deps, { recall, memory });
    await recall.ensure(t.runId);
    await settled(recall, t.runId);
    const end = () => {
      memory.dispose();
      recall.dispose();
      t.recall.dispose();
    };
    return { ...t, end };
  };

  // A main chapter: by its purpose in the arc and her thoughts. Seven of his fit and five may come, never Mireille's.
  const main = await world("r-planabout-aaaaaa");
  try {
    const planned = await main.call("POST", "/runs/:run/chapters/next", { lead: KAI });
    assert.equal(planned.status, 200, JSON.stringify(planned.body));
    const plan = JSON.stringify(main.calls.find((call) => isPlanner(call.messages))!.messages);
    assert.equal(new Set(plan.match(/KAI-BELL-\d/gu)).size, 4, "what the chapter is about, in the room left of five");
    assert.ok(plan.includes("KAI-FESTIVAL"), "what her thoughts are about");
    assert.ok(!plan.includes("KAI-WANT"), "not what he always wants");
    assert.ok(!plan.includes("MIR-BELL"), "never another love interest's");
    assert.ok(plan.includes("TALK-11"), "the newest still fill the rest");
  } finally {
    main.end();
  }

  // A bond story: by its rank's focus and the reveal.
  const bond = await world("r-bondabout-aaaaaa", plansRouter());
  try {
    await bond.store.updateDoc(runDocTarget("state", stateId(bond.runId)), normalizeState, (state) => ({
      ...state,
      lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, stage: 6, points: levelFloor(11) } },
    }));
    await ensureBondStory(bond.deps, bond.runId, KAI, { debugMode: true });
    const plan = JSON.stringify(bond.calls.find((call) => isPlan(call.messages))!.messages);
    assert.ok(plan.includes("KAI-BELL-1"), "what the story is about");
    assert.ok(!plan.includes("KAI-WANT"), "not what he always wants");
  } finally {
    bond.end();
  }
});

test("#3132: a plan's older small memories need to stand out less than a scene's or a message's", async () => {
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  const t = await storyWorld({ runKey: "r-planwider-aaaaaa", model: { embeddingsFor: async () => embedder.host } });
  // One mention of the bell among seven of the storm: between the two margins above the rest.
  const faint = talkOf(KAI, "kai-faint", `The bell, and ${words(7, () => "storm")}.`, 9000);
  const readSources = async () => [faint, ...filler];
  const background = createBackgroundQueue(t.runtime);
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background, readSources });
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store, background, readSources, recall });
  try {
    await recall.ensure(t.runId);
    await settled(recall, t.runId);
    const has = async (options: { planning?: boolean; pool?: { cast: string[] } }) => {
      const job = "structured" as const;
      const query = { plan: "the bell" };
      const { recalls } = await memory.recall({ runId: t.runId, job, cast: [KAI], query, ...options });
      return (recalls ?? []).some((item) => item.id === "kai-faint");
    };
    assert.equal(await has({ planning: true }), true);
    assert.equal(await has({}), false);
    assert.equal(await has({ pool: { cast: [KAI] } }), false, "a chapter's scenes choose as before");
  } finally {
    memory.dispose();
    recall.dispose();
  }
});

test("#2615: every kind of chapter's plan recalls earlier chapters by meaning, only what its scenes may know, and they send exactly those", async () => {
  const kaiStory = { offered: NIGHTS, recalled: ["main-1", "main-2", "main-3", "main-4"] };
  const cases: Array<{
    name: string;
    setup?: (t: PlansWorld) => Promise<unknown>;
    plan: (t: PlansWorld) => Promise<Chapter | null>;
    offered: string[];
    recalled: string[];
  }> = [
    // Mireille comes along, but her route chapter is hers: the date's scenes are Kai's, so it is never offered.
    { name: "date", plan: planKaiDate, ...kaiStory },
    {
      name: "route",
      setup: (t) => t.setLi(KAI, { points: levelFloor(5) }),
      plan: (t) => planRouteChapter(t.deps, t.runId, KAI, { debugMode: true }),
      ...kaiStory,
    },
    {
      name: "repair",
      setup: (t) =>
        t.setLi(KAI, {
          grievances: [
            {
              id: "g-main-1-4-0",
              li: KAI,
              by: "protagonist",
              text: "She left the lighthouse dark.",
              severity: "rupture",
              opened: "main-1/4",
              status: "open",
            },
          ],
          rupture: { grievanceId: "g-main-1-4-0", since: "2026-10-28T06:00:00.000Z" },
        }),
      plan: (t) => planRepairChapter(t.deps, t.runId, KAI, { debugMode: true }),
      ...kaiStory,
    },
    // Her own Character Story continues her route chapter in full (#2643), so semantic recall fills remaining room with
    // the shared nights; Kai's never sees her route chapter.
    {
      name: "her Character Story",
      plan: (t) =>
        ensureItemStory(t.deps, t.runId, memoryItem(MIR, "memory5", "The lighthouse from her archive."), {
          debugMode: true,
        }),
      ...kaiStory,
    },
    {
      name: "his Character Story",
      plan: (t) =>
        ensureItemStory(t.deps, t.runId, memoryItem(KAI, "memory5", "The lighthouse at dawn."), { debugMode: true }),
      ...kaiStory,
    },
    {
      name: "bond story",
      setup: (t) => t.setLi(KAI, { stage: 6, points: levelFloor(11) }),
      plan: (t) => ensureBondStory(t.deps, t.runId, KAI, { debugMode: true }),
      ...kaiStory,
    },
    {
      name: "extra story",
      setup: async (t) => {
        await t.setLi(KAI, { stage: 6, points: BOND_MAX_POINTS + 900 });
        await t.state((state) => ({
          ...state,
          chapters: {
            ...state.chapters,
            ...Object.fromEntries(
              BOND_RANKS.map(({ level }) => [bondStoryKey(KAI, level), { beatsRead: 1, completed: "x", applied: [] }]),
            ),
          },
        }));
      },
      plan: (t) => ensurePrestigeStory(t.deps, t.runId, KAI, { debugMode: true }),
      ...kaiStory,
    },
    // Kaveh's own earlier story goes in full as his previous chapter (#2643); semantic recall fills remaining room with
    // the shared nights, and nobody else's private chapter.
    {
      name: "friend's story",
      plan: async (t) => {
        const run = (await readRun(t.store, t.runId))!;
        const unit = run.friends!.find((friend) => friend.id === KAVEH)!;
        return planFriendChapter(
          t.deps,
          t.runId,
          run,
          {
            key: friendRankKey(KAVEH, 3),
            planFor: { kind: "rank", friend: { unit, level: 3 }, level: 3, look: false },
            nodes: FRIEND_STORY_NODES.rank,
            cast: [],
            story: { friendStory: { kind: "rank", friends: [KAVEH], level: 3 } },
          },
          { debugMode: true },
        );
      },
      ...kaiStory,
    },
  ];
  for (const [n, entry] of cases.entries()) {
    const t = await plansHarbour(`r-plans${n}-aaaaaa`);
    await entry.setup?.(t);
    const from = t.calls.length;
    const planned = (await entry.plan(t))!;
    assert.deepEqual(t.offered, [entry.offered], entry.name);
    const chapter = (await t.store.readDoc(chapterId(t.runId, planned.key), normalizeChapter))!;
    assert.deepEqual(chapter.recalled, entry.recalled, `${entry.name}: saved for its scenes`);
    const plan = storyPart(t.calls.slice(from).find((call) => isPlan(call.messages))!.messages);
    assert.ok(plan.includes(`# Chapter 1 in detail: Night 1\n${SUMMARIES[keyOf("main-1")]}`), `${entry.name}\n${plan}`);
    // Its first scene sends exactly the story so far its plan read, recalled chapters and all, byte for byte.
    assert.equal(storyPart(await firstScene(t, planned.key)), plan, entry.name);
  }
});

test("#2615: the epilogue's plan recalls the shared earlier chapters by meaning, and its scenes send exactly those", async () => {
  // Before: the End the Story epilogue chose none. Its scenes are everyone's, as a main chapter's are, so it chooses
  // among the shared chapters alone: never her route chapter nor Kaveh's own story.
  const t = await plansHarbour("r-plansepil-aaaaaa");
  // The finale, read to its end: the epilogue follows it, some time later.
  await complete(
    t,
    { key: "main-7", kind: "main", number: 7, lead: KAI, title: "Night 7", ending: "finale" },
    "NIGHT-SEVEN: the lighthouse burns on, and they stay.",
    "2026-10-28T07:00:00.000Z",
  );
  const run = (await readRun(t.store, t.runId))!;
  const kaveh = run.friends!.find((friend) => friend.id === KAVEH)!;
  const from = t.calls.length;
  const planned = await planFriendChapter(
    t.deps,
    t.runId,
    run,
    {
      key: EPILOGUE_KEY,
      planFor: { kind: "epilogue", friends: [{ unit: kaveh, level: 3 }] },
      nodes: FRIEND_STORY_NODES.epilogue,
      cast: [KAI, MIR],
      story: { ending: "epilogue" },
    },
    { debugMode: true },
  );
  assert.deepEqual(t.offered, [NIGHTS]);
  const chapter = (await t.store.readDoc(chapterId(t.runId, planned.key), normalizeChapter))!;
  assert.deepEqual(chapter.recalled, ["main-1", "main-2", "main-3", "main-4"], "saved for its scenes");
  const plan = storyPart(t.calls.slice(from).find((call) => isPlan(call.messages))!.messages);
  assert.ok(plan.includes(`# Chapter 1 in detail: Night 1\n${SUMMARIES[keyOf("main-1")]}`), plan);
  assert.ok(!plan.includes("HER-FIRST-SUMMARY") && !plan.includes(KAVEH_SUMMARY), plan);
  assert.equal(storyPart(await firstScene(t, planned.key)), plan, "its first scene sends the same, byte for byte");
});

/** #2615 (d): Kai's own Character Story, Mireille's, and her newer one, the last Character Story, all condensed. */
const KAI_STORY = "story-memories-0-k";
const KAI_STORY_SUMMARY = "KAI-STORY-SUMMARY: the lighthouse lamp he trimmed with her.";
const MIR_OLDER_SUMMARY = "MIR-STORY-SUMMARY: the lighthouse in her archive.";

test("#2615, #2643: a route or repair chapter gets his own last Character Story and prioritizes his earlier Character Stories without leaking another LI's", async () => {
  // #2615 + #2643: Kai's own newest Character Story ("Lamp Oil") goes directly as his Last Character Story even when
  // Mireille has a newer one ("Late Ink"), and his earlier Character Story ("Brass Lantern") is prioritized directly
  // into recall even without semantic match. Mireille's stories never leak.
  const KAI_OLDER_STORY = "story-memories-0-k0";
  const KAI_OLDER_SUMMARY = "KAI-OLDER-SUMMARY: a quiet tea by the brazier.";
  const KAI_OLDER_TITLE =
    'Kai\'s own story chapter "Brass Lantern" (private: only the people in its scenes know what happened in it)';
  for (const kind of ["route", "repair"] as const) {
    const t = await plansHarbour(`r-${kind}cs-aaaaaa`);
    const at = (minute: number) => `2026-10-28T04:${minute}:00.000Z`;
    await complete(
      t,
      { key: KAI_OLDER_STORY, kind: "story", li: KAI, lead: KAI, title: "Brass Lantern" },
      "BRASS",
      at(41),
    );
    await complete(t, { key: KAI_STORY, kind: "story", li: KAI, lead: KAI, title: "Lamp Oil" }, "LAMP", at(42));
    await complete(
      t,
      { key: "story-memories-0-m", kind: "story", li: MIR, lead: MIR, title: "Archive Dust" },
      "DUST",
      at(44),
    );
    await complete(
      t,
      { key: "story-memories-0-n", kind: "story", li: MIR, lead: MIR, title: "Late Ink" },
      "INK",
      at(46),
    );
    await saveStoryMemory(t.store, t.runId, {
      head: HEAD,
      entries: [
        { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
        { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
      ],
      covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
        .map((id) => keyOf(id))
        .concat(
          [KAVEH_TWO, "date-1", KAI_OLDER_STORY, KAI_STORY, "story-memories-0-m", "story-memories-0-n"].map((id) =>
            keyOf(id, "character-story"),
          ),
        ),
      summaries: {
        ...SUMMARIES,
        [keyOf(KAVEH_TWO, "character-story")]: KAVEH_SUMMARY,
        [keyOf(KAI_OLDER_STORY, "character-story")]: KAI_OLDER_SUMMARY,
        [keyOf(KAI_STORY, "character-story")]: KAI_STORY_SUMMARY,
        [keyOf("story-memories-0-m", "character-story")]: MIR_OLDER_SUMMARY,
        [keyOf("story-memories-0-n", "character-story")]: "MIR-LAST-SUMMARY: ink on her sleeve.",
      },
    });
    await t.recall.ensure(t.runId);
    await settled(t.recall, t.runId);
    if (kind === "route") await t.setLi(KAI, { points: levelFloor(5) });
    else {
      await t.setLi(KAI, {
        grievances: [
          {
            id: "g-main-1-4-0",
            li: KAI,
            by: "protagonist",
            text: "She left the lighthouse dark.",
            severity: "rupture",
            opened: "main-1/4",
            status: "open",
          },
        ],
        rupture: { grievanceId: "g-main-1-4-0", since: "2026-10-28T06:00:00.000Z" },
      });
    }
    const from = t.calls.length;
    const planned =
      kind === "route"
        ? await planRouteChapter(t.deps, t.runId, KAI, { debugMode: true })
        : await planRepairChapter(t.deps, t.runId, KAI, { debugMode: true });
    // Semantic recall only needs to score the remaining main chapters he led; his own Character Stories are already
    // handled directly (newest as Last Character Story, older prioritized in recall).
    assert.deepEqual(t.offered, [NIGHTS], `${kind}: remaining shared chapters only`);
    const chapter = (await t.store.readDoc(chapterId(t.runId, planned.key), normalizeChapter))!;
    assert.deepEqual(chapter.recalled, ["main-1", "main-2", "main-3", "main-4", KAI_OLDER_STORY], kind);
    const plan = storyPart(t.calls.slice(from).find((call) => isPlan(call.messages))!.messages);
    assert.ok(plan.includes(`in detail, between chapters 4 and 5: ${KAI_OLDER_TITLE}\n${KAI_OLDER_SUMMARY}`), plan);
    assert.ok(
      plan.includes(`# Last Character Story, by its summary: [Character Story 2, between chapters 4 and 5] "Lamp Oil"`),
      plan,
    );
    assert.ok(plan.includes(KAI_STORY_SUMMARY), plan);
    assert.ok(
      !plan.includes(MIR_OLDER_SUMMARY) && !plan.includes("MIR-LAST-SUMMARY"),
      `${kind}: Mireille's stories never leak\n${plan}`,
    );
    assert.equal(storyPart(await firstScene(t, planned.key)), plan, `${kind}: its first scene sends the same`);
  }
});

test("#2643: Character Stories and Bond Stories remember his previous character chapters even with no embeddings or unrelated topic", async () => {
  // No recall index at all: Kai's Character Story and Bond Story still get his previous character chapter in full and
  // his earlier condensed route and Character Story summaries newest-first inside the 10% recall budget.
  const t = await plansHarbour("r-csmemory-aaaaaa", { index: false });
  const at = (minute: number) => `2026-10-28T04:${minute}:00.000Z`;
  await complete(
    t,
    { key: `route-${KAI}-2`, kind: "route", li: KAI, lead: KAI, stage: 2, title: "His Watch" },
    "KAI-ROUTE-2-FULL",
    at(41),
  );
  await complete(
    t,
    { key: "story-memories-0-k1", kind: "story", li: KAI, lead: KAI, title: "Salt and Wax" },
    "KAI-CS-1-FULL",
    at(42),
  );
  await complete(
    t,
    { key: "story-memories-0-k2", kind: "story", li: KAI, lead: KAI, title: "Harbour Fog" },
    "KAI-CS-2-FULL",
    at(43),
  );
  await complete(
    t,
    { key: "story-memories-0-m1", kind: "story", li: MIR, lead: MIR, title: "Her Secret" },
    "MIR-CS-FULL",
    at(44),
  );
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `route-${KAI}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(
        ["date-1", "story-memories-0-k1", "story-memories-0-k2", "story-memories-0-m1"].map((id) =>
          keyOf(id, "character-story"),
        ),
      ),
    summaries: {
      ...SUMMARIES,
      [keyOf(`route-${KAI}-2`)]: "KAI-ROUTE-2-SUMMARY: he gave her his spare coat on the pier.",
      [keyOf("story-memories-0-k1", "character-story")]: "KAI-CS-1-SUMMARY: he patched her umbrella with wax thread.",
      [keyOf("story-memories-0-k2", "character-story")]: "KAI-CS-2-SUMMARY: they waited out the fog under the bell.",
      [keyOf("story-memories-0-m1", "character-story")]: "MIR-CS-SUMMARY: Mireille's private ledger.",
    },
  });
  const from = t.calls.length;
  // Unrelated premise ("baking bread"), no recall index:
  const story = (await ensureItemStory(
    t.deps,
    t.runId,
    memoryItem(KAI, "memory5", "Baking sourdough on a rainy afternoon."),
    { debugMode: true },
  ))!;
  const saved = (await t.store.readDoc(chapterId(t.runId, story.key), normalizeChapter))!;
  // His newest character chapter (story-memories-0-k2) goes in full; his earlier route and Character Story go in recalled.
  assert.deepEqual(saved.recalled, [`route-${KAI}-2`, "story-memories-0-k1"]);
  const planCall = t.calls.slice(from).find((call) => isPlan(call.messages))!.messages;
  const plan = storyPart(planCall);
  const fullPlan = planCall.map((m) => m.content).join("\n");
  assert.ok(fullPlan.includes("KAI-CS-2-FULL"), "newest Character Story goes in full as previous chapter");
  assert.ok(plan.includes("KAI-ROUTE-2-SUMMARY"), "earlier route chapter summary prioritized in recall");
  assert.ok(plan.includes("KAI-CS-1-SUMMARY"), "earlier Character Story summary prioritized in recall");
  assert.ok(
    !fullPlan.includes("MIR-CS-SUMMARY") && !fullPlan.includes("HER-FIRST-SUMMARY"),
    "Mireille's private chapters never leak",
  );
  const sceneCall = await firstScene(t, story.key);
  assert.equal(storyPart(sceneCall), plan, "first scene matches plan byte-for-byte");
  assert.ok(
    sceneCall
      .map((m) => m.content)
      .join("\n")
      .includes("KAI-CS-2-FULL"),
    "first scene carries newest Character Story in full",
  );

  // A Bond Story for Kai gets the same continuity, and matches byte-for-byte in its first scene.
  await t.setLi(KAI, { stage: 6, points: levelFloor(11) });
  const bondFrom = t.calls.length;
  const bond = await ensureBondStory(t.deps, t.runId, KAI, { debugMode: true });
  const bondCall = t.calls.slice(bondFrom).find((call) => isPlan(call.messages))!.messages;
  const bondPlan = storyPart(bondCall);
  assert.ok(
    bondCall
      .map((m) => m.content)
      .join("\n")
      .includes("KAI-CS-2-FULL"),
  );
  assert.ok(bondPlan.includes("KAI-CS-1-SUMMARY") && bondPlan.includes("KAI-ROUTE-2-SUMMARY"));
  assert.equal(storyPart(await firstScene(t, bond.key)), bondPlan, "bond first scene matches plan byte-for-byte");
});

test("#2643: Character Story falling back to main excludes another LI's hisSide, and hangouts never count as a friend's own chapter", async () => {
  const t = await plansHarbour("r-csguard-aaaaaa", { index: false });
  await complete(
    t,
    {
      key: `side-${MIR}-6`,
      kind: "story",
      li: MIR,
      lead: MIR,
      title: "Night 6",
      hisSide: {
        ref: "main-6/0",
        li: MIR,
        title: "Night 6",
        moment: "truth",
        stage: 2,
        trust: 1,
        tension: 0,
        open: [],
        rupture: null,
        at: "2026-10-28T06:35:00.000Z",
      },
    },
    "MIR-PRIVATE-SIDE-FULL",
    "2026-10-28T06:35:00.000Z",
  );
  // Kai has no completed character chapters yet, so his Character Story falls back to main-6. Mireille's hisSide of
  // main-6 must never leak into his Character Story prompt.
  const from = t.calls.length;
  const story = (await ensureItemStory(t.deps, t.runId, memoryItem(KAI, "memory5", "Tea on the quiet porch."), {
    debugMode: true,
  }))!;
  const planText = t.calls
    .slice(from)
    .find((call) => isPlan(call.messages))!
    .messages.map((m) => m.content)
    .join("\n");
  assert.ok(!planText.includes("MIR-PRIVATE-SIDE-FULL"), "another LI's hisSide must not leak on main fallback");
  const sceneText = (await firstScene(t, story.key)).map((m) => m.content).join("\n");
  assert.ok(!sceneText.includes("MIR-PRIVATE-SIDE-FULL"), "first scene also excludes another LI's hisSide");

  // A shared hangout with Kaveh listed first must not displace Kaveh's own rank-2 story as his previous full chapter.
  await complete(
    t,
    {
      key: "story-hangout-1",
      kind: "story",
      title: "Market Square",
      friendStory: { kind: "hangout", friends: [KAVEH, "f-other"] },
    },
    "HANGOUT-SHARED-FULL",
    "2026-10-28T07:00:00.000Z",
  );
  const friendRecall = await recallText({ store: t.store }, t.runId, {
    job: "narration",
    cast: [KAVEH],
    continues: { story: KAVEH },
  });
  assert.ok(
    !friendRecall.text.includes("HANGOUT-SHARED-FULL"),
    "shared hangout must not be selected as Kaveh's previous full chapter",
  );
  assert.ok(
    friendRecall.text.includes("# Previous chapter in full:") && friendRecall.text.includes("Bridge Plans"),
    "Kaveh's own rank-2 story stays his previous full chapter",
  );
});

/**
 * #3124: the plans' harbour with two more friends. Kaveh's rank 2 story, at the pier, is the oldest. After it come
 * three hangouts with Mei, one with Mei and Kaveh, and a story of Lin's own. The head condensed them all, and
 * `filler` lengthens each one's summary by so many words, and the newest hangout's ends with `ending`.
 */
const MEI = "li-mei-cd34";
const LIN = "li-lin-ef56";
async function hangoutHarbour(runKey: string, filler = 0, ending = "") {
  const t = await plansHarbour(runKey, { index: false });
  for (const [id, name] of [
    [MEI, "Mei"],
    [LIN, "Lin"],
  ] as const) {
    await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, id)), normalizeUnit, (unit) => ({
      ...unit,
      id,
      name,
      friend: friendBible(),
      createdAt: "2026-11-24T10:00:00.000Z",
    }));
  }
  await t.state((state) => ({
    ...state,
    friends: { ...state.friends, [MEI]: { ...state.friends[KAVEH]! }, [LIN]: { ...state.friends[KAVEH]! } },
  }));
  const stories = [
    ["story-hangout-1", "hangout", [MEI]],
    ["story-hangout-2", "hangout", [MEI]],
    ["story-hangout-3", "hangout", [MEI, KAVEH]],
    ["story-hangout-4", "hangout", [MEI]],
    [friendRankKey(LIN, 2), "rank", [LIN]],
  ] as const;
  for (const [i, [key, kind, friends]] of stories.entries()) {
    await complete(
      t,
      { key, kind: "story", lead: "", title: `Outing ${i + 1}`, friendStory: { kind, friends: [...friends] } },
      `FULL-${key}`,
      `2026-10-28T05:0${i}:00.000Z`,
    );
  }
  await setAt(t, KAVEH_TWO);
  const long = (n: number) => (filler ? ` ${words(filler, (w) => `out${n}x${w}`)}` : "");
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(["date-1", KAVEH_TWO, ...stories.map(([key]) => key)].map((id) => keyOf(id, "character-story"))),
    summaries: {
      ...SUMMARIES,
      [keyOf(KAVEH_TWO, "character-story")]: `${KAVEH_SUMMARY}${long(0)}`,
      ...Object.fromEntries(
        stories.map(([key], i) => [
          keyOf(key, "character-story"),
          `SUMMARY-${key}: an outing.${long(i + 1)}${key === "story-hangout-4" ? ending : ""}`,
        ]),
      ),
    },
  });
  const hangout = async (friends: string[], place = "", topic = "") => {
    const from = t.calls.length;
    const { key } = await startHangout(t.deps, t.runId, { friends, place, topic }, { debugMode: true });
    const chapter = (await t.store.readDoc(chapterId(t.runId, key), normalizeChapter))!;
    return { chapter, plan: storyPart(t.calls.slice(from).find((call) => isPlan(call.messages))!.messages) };
  };
  return { ...t, hangout };
}

test("#3124: a hangout is planned with the earlier stories and hangouts of every friend who comes, and of nobody else", async () => {
  // Before: with nothing about the pier in its topic, the plan got none of these, and a friend who was not the first
  // on the list had no story of theirs offered at all.
  const t = await hangoutHarbour("r-hangoutall-aaaaaa");
  const { chapter, plan } = await t.hangout([MEI, KAVEH]);
  const outings = ["story-hangout-1", "story-hangout-2", "story-hangout-3", "story-hangout-4"];
  assert.deepEqual(chapter.recalled, [KAVEH_TWO, ...outings]);
  assert.ok(plan.includes(KAVEH_SUMMARY), plan);
  for (const key of outings) assert.ok(plan.includes(`SUMMARY-${key}:`), key);
  assert.match(plan, /Kaveh's own story chapter "Bridge Plans" \(private: only the people in its scenes know/u);
  assert.ok(!plan.includes(`SUMMARY-${friendRankKey(LIN, 2)}`), "Lin does not come, so Lin's story stays out");
  assert.equal(storyPart(await firstScene(t, chapter.key)), plan, "its scenes send the same");
  // One friend alone: the hangout they shared with Mei is theirs too, and hers alone are not.
  const alone = await t.hangout([KAVEH]);
  assert.deepEqual(alone.chapter.recalled, [KAVEH_TWO, "story-hangout-3"]);
});

test("#3124: when room is short, a hangout recalls the visit to its place first, then each friend in turn", async () => {
  // About 480 tokens each, in the 1,000 that the smallest memory size has for recalled chapters: two fit.
  const t = await hangoutHarbour("r-hangoutroom-aaaaaa", 160);
  await t.resize(10_000);
  assert.deepEqual((await t.hangout([MEI, KAVEH])).chapter.recalled, ["story-hangout-3", "story-hangout-4"]);
  const { chapter, plan } = await t.hangout([MEI, KAVEH], PIER);
  assert.deepEqual(chapter.recalled, [KAVEH_TWO, "story-hangout-4"]);
  assert.ok(plan.includes(KAVEH_SUMMARY), "the plan knows the last visit, not only the scenes");
});

test("#3124: a friend's hangout too long for the room goes in as its closest passage", async () => {
  const t = await hangoutHarbour("r-hangoutlong-aaaaaa", 900, " The bell became a brooch.");
  await t.resize(10_000);
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const { chapter, plan } = await t.hangout([MEI], "", "the bell");
  assert.deepEqual(chapter.recalled, ["story-hangout-4"]);
  assert.match(plan, /\[Excerpt\][^\n]*The bell became a brooch\./u);
  assert.ok(!plan.includes("SUMMARY-story-hangout-4"), "only the passage, not the whole summary");
  assert.equal(storyPart(await firstScene(t, chapter.key)), plan, "its scenes send the same");
});

test("#2615: a Moment, with no plan, chooses its earlier chapters in its first scene and saves them", async () => {
  const t = await plansHarbour("r-plansmoment-aaaaaa");
  const moment = (await ensureItemStory(
    t.deps,
    t.runId,
    memoryItem(KAI, "moment4", "MOMENT: the lighthouse at dusk."),
    {
      debugMode: true,
    },
  ))!;
  assert.equal(moment.connectionId, "", "no planning call");
  assert.deepEqual(t.offered, [], "nothing chosen yet");
  const scene = storyPart(await firstScene(t, moment.key));
  assert.deepEqual(t.offered, [NIGHTS], "his, never Mireille's");
  const chapter = (await t.store.readDoc(chapterId(t.runId, moment.key), normalizeChapter))!;
  assert.deepEqual(chapter.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(scene.includes(`# Chapter 3 in detail: Night 3\n${SUMMARIES[keyOf("main-3")]}`), scene);
  // A scene that writes it again sends the same ones, without choosing again.
  const again = await recallText({ store: t.store, recall: t.deps.recall }, t.runId, {
    job: "narration",
    cast: [KAI],
    cached: { li: KAI },
    recalled: chapter.recalled,
  });
  assert.equal(t.offered.length, 1);
  assert.deepEqual(again.recalled, chapter.recalled);
  assert.ok(scene.startsWith(`# Canon to date\n${again.overview.trim()}`), scene);
});

test("#2615: a non-main plan's recalled chapters fit the tenth of the memory size; with no index it is as before", async () => {
  const t = await plansHarbour("r-plansfit-aaaaaa", { long: true });
  // The scenes' story so far, as each date's first scene sends it (S/story/beats.ts: his, cached).
  const sent = async (chapter?: Chapter) =>
    estimateTextTokens(
      (
        await recallText({ store: t.store }, t.runId, {
          job: "narration",
          cast: [KAI, MIR],
          cached: { li: KAI },
          recalled: chapter?.recalled,
          recallPieces: chapter?.recallPieces,
        })
      ).overview,
    );
  const timeline = await sent(undefined);
  // The default keeps Night 2 as an excerpt.
  const atDefault = await planKaiDate(t);
  assert.deepEqual(atDefault.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(atDefault.recallPieces?.[0]?.excerpt);
  assert.ok((await sent(atDefault)) <= timeline + recallRoom());
  await t.resize(30_000);
  const large = await planKaiDate(t);
  assert.deepEqual(large.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok((await sent(large)) <= timeline + recallRoom(30_000));
  // The smallest (6.5k for the story so far): the timeline alone is past it and its 1k, so none goes in.
  await t.resize(10_000);
  const small = await planKaiDate(t);
  assert.equal(small.recalled, undefined);
  // A route chapter's plan (`cached`, with the last Character Story beside it) is fitted the same way.
  await t.resize(20_000);
  await t.setLi(KAI, { points: levelFloor(5) });
  const route = await planRouteChapter(t.deps, t.runId, KAI, { debugMode: true });
  assert.deepEqual(route.recalled, ["main-1", "main-2", "main-3", "main-4"]);

  // No index: no chapter is recalled, and the plan and its scenes read the story as they did before.
  const bare = await plansHarbour("r-plansbare-aaaaaa", { index: false });
  const from = bare.calls.length;
  const date = await planKaiDate(bare);
  assert.equal(date.recalled, undefined);
  const plan = storyPart(bare.calls.slice(from).find((call) => isPlan(call.messages))!.messages);
  assert.ok(!IN_DETAIL.test(plan), plan);
  const before = await recallText({ store: bare.store }, bare.runId, { job: "narration", cast: [KAI, MIR] });
  assert.ok(plan.startsWith(`# Canon to date\n${before.overview.trim()}`), plan);
});

test("Memory recall embeddings: a connection is checked on save, and a new one rebuilds the index; an older Engine has only Built-in", async () => {
  const local = createFakeEmbedder({ vectorOf: topicVector });
  const remote = createFakeEmbedder({ spaceId: "remote:multilingual", vectorOf: topicVector });
  const asked: Array<string | null> = [];
  const t = await storyWorld({
    runKey: "r-recallset-aaaaaa",
    model: {
      embeddingsFor: async (id) => {
        asked.push(id);
        return id === null ? local.host : id === "conn-embed" ? remote.host : null;
      },
    },
  });
  await saveStoryMemory(t.store, t.runId, { summaries: { [keyOf("main-1")]: "NIGHT-ONE: the lighthouse." } });
  // Which admission slot each job takes.
  const admitted: string[] = [];
  const background = createBackgroundQueue({
    logger: t.runtime.logger,
    integrations: {
      admission: {
        run: <T>(connectionId: string, _mode: unknown, operation: () => Promise<T>) => {
          admitted.push(connectionId);
          return operation();
        },
        isFailure: () => false,
      },
    } as never,
  });
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background });
  t.deps.recall = recall;
  await recall.ensure(t.runId);
  await settled(recall, t.runId);
  assert.deepEqual(admitted, [LOCAL_LANE], "the built-in model's own lane");
  const runs = routesOf(registerRunRoutes, t.deps, "r-recallset-aaaaaa");
  const world = async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;

  const refused = await runs("POST", "/runs/:run/settings", {
    connections: { narration: "conn-text", embeddings: "conn-plain" },
  });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.code, "no-embeddings");
  assert.equal((await world()).connections.embeddings, undefined, "nothing saved");

  const saved = await runs("POST", "/runs/:run/settings", {
    connections: { narration: "conn-text", embeddings: "conn-embed" },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.world.connections.embeddings, "conn-embed");
  await settled(recall, t.runId);
  const index = (await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!;
  assert.deepEqual([index.spaceId, index.connectionId], ["remote:multilingual", "conn-embed"], "rebuilt with it");
  assert.deepEqual(
    remote.calls.flatMap((call) => call.texts),
    ["NIGHT-ONE: the lighthouse."],
  );
  assert.equal(admitted.at(-1), "conn-embed", "in that connection's admission slot");
  // A concurrent save between the route's first read and its write: the route read a stale "conn-embed" while the
  // stored choice is Built-in by the time it writes "conn-embed" again. The write replaced Built-in, so it rebuilds.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    connections: { ...current.connections, embeddings: null },
  }));
  const ensured: string[] = [];
  const ensure = recall.ensure.bind(recall);
  recall.ensure = (runId, options) => {
    ensured.push(runId);
    return ensure(runId, options);
  };
  const realRead = t.store.readDoc.bind(t.store);
  let stale = true;
  t.store.readDoc = (async (id: string, normalize: (value: unknown) => unknown) => {
    const value = await realRead(id, normalize as never);
    if (stale && id === worldId(t.runId) && value) {
      stale = false;
      const world = value as ReturnType<typeof normalizeWorld>;
      return { ...world, connections: { ...world.connections, embeddings: "conn-embed" } };
    }
    return value;
  }) as typeof t.store.readDoc;
  const raced = await runs("POST", "/runs/:run/settings", {
    connections: { narration: "conn-text", embeddings: "conn-embed" },
  });
  t.store.readDoc = realRead;
  assert.equal(raced.status, 200, JSON.stringify(raced.body));
  assert.deepEqual(ensured, [t.runId], "the persisted change rebuilds, whatever the stale read said");
  recall.ensure = ensure;
  await settled(recall, t.runId);
  // Saved again unchanged (another field): not checked again, nothing rebuilt.
  asked.length = 0;
  const again = await runs("POST", "/runs/:run/settings", {
    connections: { narration: "conn-text", embeddings: "conn-embed" },
    dailyMessages: 2,
  });
  assert.equal(again.status, 200);
  assert.deepEqual(asked, []);
  // Back to Built-in: allowed, and rebuilt with it.
  assert.equal((await runs("POST", "/runs/:run/settings", { connections: { narration: "conn-text" } })).status, 200);
  await settled(recall, t.runId);
  assert.equal((await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!.spaceId, "fake:words:v1");

  // An older Engine (no embeddingsFor): Built-in only, and the status says so.
  const older = await storyWorld({ runKey: "r-recallold-aaaaaa", model: { embeddings: local.host } });
  const oldRecall = createRecallIndex({
    runtime: older.runtime,
    store: older.store,
    background: createBackgroundQueue(older.runtime),
  });
  older.deps.recall = oldRecall;
  const oldRuns = routesOf(registerRunRoutes, older.deps, "r-recallold-aaaaaa");
  const oldRefused = await oldRuns("POST", "/runs/:run/settings", {
    connections: { narration: "conn-text", embeddings: "conn-embed" },
  });
  assert.equal(oldRefused.status, 400);
  assert.equal(oldRefused.body.code, "no-embeddings");
  assert.equal((await oldRecall.status(older.runId)).choosable, false);
  // Its built-in model still indexes.
  await saveStoryMemory(older.store, older.runId, { summaries: { [keyOf("main-1")]: "NIGHT-ONE: the lighthouse." } });
  await oldRecall.ensure(older.runId);
  assert.equal((await settled(oldRecall, older.runId)).indexed, 1);
});

test("a story deleted while it is indexed keeps no index", async () => {
  assert.ok((RUN_DOC_KINDS as readonly string[]).includes("recall"), "deleting a story sweeps its index");
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  const story: { world?: World } = {};
  const deleting: CapabilityEmbeddingHost = {
    ...embedder.host,
    // The story is deleted while its summaries are embedded.
    async embed(texts, signal, inputType) {
      await story.world!.store.removeDoc(worldId(story.world!.runId));
      return embedder.host.embed(texts, signal, inputType);
    },
  };
  const t = await storyWorld({ runKey: "r-recalldel-aaaaaa", model: { embeddingsFor: async () => deleting } });
  story.world = t;
  await saveStoryMemory(t.store, t.runId, { summaries: { [keyOf("main-1")]: "NIGHT-ONE: the lighthouse." } });
  const recall = createRecallIndex({
    runtime: t.runtime,
    store: t.store,
    background: createBackgroundQueue(t.runtime),
  });
  assert.equal(await recall.ensure(t.runId), true);
  await settled(recall, t.runId);
  assert.equal(embedder.calls.length, 1, "it was embedding");
  assert.equal(await t.store.readDoc(recallId(t.runId), normalizeRecallIndex), null);
});

test("after memory upkeep writes a chapter's summary, it is indexed too", async () => {
  const summary = "SUMMARY-main-1: the lighthouse.\n[Public] The bell melted. [/Public]";
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  const t = await storyWorld({
    runKey: "r-recallkeep-aaaaaa",
    replies: Array.from({ length: 10 }, () => (messages: CapabilityLanguageModelMessage[]) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) assert.match(messages[0]!.content, /\[Public\].*\[\/Public\]/);
      return json({ summary: input.source ? summary : "CONDENSED" });
    }),
    model: { embeddingsFor: async () => embedder.host },
  });
  await complete(
    t,
    { key: "main-1", kind: "main", number: 1, lead: KAI, title: "Night 1" },
    "NIGHT-1",
    "2026-10-28T01:00:00.000Z",
  );
  const background = createBackgroundQueue(t.runtime);
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background });
  const memory = createOtomeMemory({
    runtime: t.runtime,
    store: t.store,
    background,
    afterUpkeep: (runId) => void recall.ensure(runId),
  });
  try {
    assert.equal(await memory.maintain({ runId: t.runId }), true);
    for (let turn = 0; turn < 4000 && (await memory.status(t.runId)).phase === "pending"; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const status = await settled(recall, t.runId);
    assert.deepEqual([status.phase, status.indexed, status.total], ["ready", 1, 1]);
    assert.deepEqual(
      embedder.calls.flatMap((call) => call.texts),
      [summary, "The bell melted."],
    );
  } finally {
    memory.dispose();
  }
});

test("Settings offers an embedding connection only once the recall status confirms the Engine lets it choose", () => {
  // While the status loads or fails, the picker behaves as on an older Engine (Built-in alone).
  assert.equal(embeddingsChoosable(undefined), false, "loading");
  assert.equal(embeddingsChoosable(null), false, "failed");
  assert.equal(embeddingsChoosable({}), false, "no answer");
  assert.equal(embeddingsChoosable({ choosable: false }), false, "an older Engine");
  assert.equal(embeddingsChoosable({ choosable: true }), true, "capability API 1.818");
  // The options: all once confirmed, none on an older Engine, and while unknown only the saved one (by its name).
  const all = [{ id: "conn-a" }, { id: "conn-b" }];
  assert.deepEqual(embeddingOptions({ choosable: true }, all, "conn-a"), all);
  assert.deepEqual(embeddingOptions({ choosable: false }, all, "conn-a"), []);
  assert.deepEqual(
    embeddingOptions(undefined, all, "conn-a"),
    [{ id: "conn-a" }],
    "loading: the saved one, never Missing",
  );
  assert.deepEqual(embeddingOptions(null, all, ""), [], "failed, with Built-in saved: nothing new offered");
});

test("#2430: an older small memory comes back by meaning, in the recall pool's own room, only where it may be known", async () => {
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  // Query vectors that take `slow` ms, as the built-in model's while it loads: it never heeds the signal.
  let slow = 0;
  const host: CapabilityEmbeddingHost = {
    ...embedder.host,
    embed: async (texts, signal, inputType) => {
      if (slow && inputType === "query") await new Promise((resolve) => setTimeout(resolve, slow));
      return embedder.host.embed(texts, signal, inputType);
    },
  };
  const t = await storyWorld({ runKey: "r-recallchat-aaaaaa", model: { embeddingsFor: async () => host } });
  // Kai's twelve newest conversations, of about 600 tokens each and about none of the topics, fill the pool. Older
  // still: one of his about the lighthouse, one of Mireille's and one of the group chat with him and Sol in it.
  const talk = (n: number) => `TALK-${n} ${words(300, (w) => `lamp${(n + w) % 83}`)}`;
  const chat = (id: string, content: string, order: number, audience: string[]): ForgeMemorySource => ({
    id,
    kind: "chat",
    title: `${id} (private)`,
    content,
    order,
    audience,
  });
  const kaiOld = chat("kai-old", "KAI-OLD: he showed her the lighthouse stairs.", 9000, [KAI]);
  const groupOld = chat("group-old", "GROUP-OLD: they argued about the lighthouse.", 9002, [KAI, SOL, "group"]);
  let sources: ForgeMemorySource[] = [
    kaiOld,
    chat("mir-old", "MIR-OLD: she kept the lighthouse ledger.", 9001, [MIR]),
    groupOld,
    ...Array.from({ length: 12 }, (_, n) => chat(`kai-${n}`, talk(n), 10000 + n, [KAI])),
  ];
  let broken = false;
  const readSources = async () => {
    if (broken) throw new Error("SOURCES-DOWN");
    return sources;
  };
  const background = createBackgroundQueue(t.runtime);
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background, readSources });
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store, background, readSources, recall });
  const lighthouse = { cues: ["Do you still think about the lighthouse?"] };
  const pool = async (who: { reader?: string; cast?: string[] }, query: unknown) =>
    (await memory.recall({ runId: t.runId, job: "chat", query, ...who })).recalls ?? [];
  const ids = async (who: { reader?: string; cast?: string[] }, query: unknown) =>
    (await pool(who, query)).map((item) => item.id);
  const newest = (count: number) => Array.from({ length: count }, (_, n) => `kai-${12 - count + n}`);
  try {
    // Before anything is indexed: the newest only, as before, and nothing is embedded.
    const before = await ids({ reader: KAI }, lighthouse);
    assert.ok(before.length > 3 && before.length < 12, before.join());
    assert.deepEqual(before, newest(before.length));
    assert.equal(embedder.calls.length, 0);

    // Indexed in the background beside the chapter summaries (none here): every small memory, by its text as written.
    assert.equal(await recall.ensure(t.runId), true);
    assert.deepEqual(await settled(recall, t.runId), { phase: "ready", indexed: 15, total: 15, choosable: true });
    assert.ok(embedder.calls.flatMap((call) => call.texts).includes(kaiOld.content));
    assert.ok(embedder.calls.every((call) => call.inputType === "document"));

    // The two older ones about the lighthouse that he may know go in first, then the newest that fit beside them, all
    // in story order, within the pool's own room. Mireille's never does.
    const recalled = await pool({ reader: KAI }, lighthouse);
    const got = recalled.map((item) => item.id);
    assert.deepEqual(got, ["kai-old", "group-old", ...newest(got.length - 2)]);
    assert.ok(got.length - 2 <= before.length && got.length - 2 >= before.length - 1, got.join());
    const shown = recalled.map((item) => `\n\n# Recalled memory: ${item.title}\n${item.content}`).join("");
    assert.ok(estimateTextTokens(shown) <= memoryBudget().memories, `${estimateTextTokens(shown)} tokens`);
    // #2571: each says where it falls: the older ones before chapter 1 ended, his newest after it.
    assert.deepEqual(
      recalled.slice(0, 3).map((item) => item.title),
      [
        "[Before chapter 1 ended] kai-old (private)",
        "[Before chapter 1 ended] group-old (private)",
        `[After chapter 1] kai-${12 - (got.length - 2)} (private)`,
      ],
    );
    assert.equal(embedder.calls.at(-1)!.inputType, "query");
    // Each prompt's story context carries it, and debug mode logs the scores.
    const story = await recallText({ store: t.store, memory }, t.runId, {
      job: "chat",
      reader: KAI,
      query: lighthouse,
      debugMode: true,
    });
    assert.ok(
      story.text.includes(`# Recalled memory: [Before chapter 1 ended] kai-old (private)\n${kaiOld.content}`),
      story.text.slice(0, 400),
    );
    const logged = t.logs.find((entry) => entry.level === "debugOverride" && entry.args[0] === "recall-memories");
    assert.ok(logged && logged.override === true, "logged in debug mode");
    // Each candidate by its id and first words, only those this prompt may know: never Mireille's.
    const scores = JSON.parse(String(logged.args[3])) as Array<{ title: string; recalled: boolean }>;
    assert.ok(scores.some((entry) => entry.title === `kai-old: ${kaiOld.content}` && entry.recalled));
    assert.equal(scores.length, 14, "his twelve, his own older one and the group chat's");
    assert.ok(!scores.some((entry) => entry.title.includes("MIR-OLD")), "never a memory this prompt may not know");

    // P17 and the group chat's cache the story context through a conversation, so they ask for them `apart`: the pool
    // is the newest alone, the same from reply to reply, and what each reply's newest messages bring back follows it,
    // in the turn that is not cached.
    const unit = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
    const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
    const liState = (await t.store.readDoc(stateId(t.runId), normalizeState))!.lis[KAI]!;
    const player = {
      name: "Ines",
      pronouns: { subject: "she", object: "her", possessive: "her" },
      traits: [],
      about: "",
    };
    const reply = async (cue: string) => {
      const context = await recallText({ store: t.store, memory }, t.runId, {
        job: "chat",
        reader: KAI,
        apart: true,
        query: { cues: [cue] },
      });
      const input = { world, player, unit, liState, tail: [], memories: [], story: context.text };
      const messages = chatReplyMessages({ ...input, recalls: context.recalls?.text ?? "" });
      return { context, messages, without: chatReplyMessages(input) };
    };
    const asked = await reply(lighthouse.cues[0]!);
    const bye = await reply("ok, good night");
    assert.equal(asked.messages[1]!.content, bye.messages[1]!.content, "the cached part is the same");
    assert.equal(asked.context.text, bye.context.text);
    assert.ok(!asked.context.text.includes("KAI-OLD") && !asked.context.text.includes("GROUP-OLD"));
    assert.ok(
      asked.context.text.includes("# Recalled memory: [After chapter 1] kai-11 (private)"),
      "the newest stay in the cached part",
    );
    assert.ok(asked.messages[2]!.content.startsWith("OLDER MEMORIES THE THREAD BRINGS BACK"));
    assert.ok(asked.messages[2]!.content.includes(asked.context.recalls!.text), "the fitter finds it as it is");
    assert.ok(
      asked.context.recalls!.text.includes(kaiOld.content) && asked.context.recalls!.text.includes("GROUP-OLD"),
    );
    // #2571: what the thread brings back says where it falls too.
    assert.ok(
      asked.context.recalls!.text.startsWith("# Recalled memory: [Before chapter 1 ended] kai-old (private)\n"),
      asked.context.recalls!.text.slice(0, 200),
    );
    assert.equal(bye.context.recalls, undefined, "nothing stands out: nothing follows");
    assert.equal(bye.messages[2]!.content, bye.without[2]!.content, "and the turn is as it was");
    assert.ok(bye.messages[2]!.content.startsWith("THE THREAD NOW"));

    // The Home note, Read Him and Read Me read only the newest he holds, which no older one replaces: nothing embedded.
    embedder.calls.length = 0;
    await recalledLine(memory, t.runId, { id: KAI, name: "Kai" }, false);
    assert.equal(embedder.calls.length, 0);

    // Only where it may be known: Mireille's for her alone, the group chat's for its members, Kai's for him.
    assert.deepEqual(await ids({ reader: MIR }, lighthouse), ["mir-old"]);
    assert.deepEqual(await ids({ cast: [SOL] }, lighthouse), ["group-old"]);
    assert.deepEqual(await ids({ cast: [] }, lighthouse), []);
    // A query about none of them, or no vectors for it: the pool as before.
    assert.deepEqual(await ids({ reader: KAI }, { cues: ["Shall we ring the bell?"] }), before);
    embedder.fail("throw");
    assert.deepEqual(await ids({ reader: KAI }, lighthouse), before);
    embedder.fail(false);
    // Chosen by how far they stand out from the others offered: two equally close to the query, offered alone, do not.
    const candidate = (source: ForgeMemorySource) => ({
      key: memoryKey(source.id),
      title: source.id,
      summary: source.content,
    });
    const alone = { query: "the lighthouse", margin: MEMORY_RECALL_MARGIN, label: "test" };
    assert.deepEqual(await recall.choose(t.runId, { ...alone, candidates: [kaiOld, groupOld].map(candidate) }), []);

    // A chapter's saved pool keeps them for its later scenes, with nothing embedded again.
    const chapter = await memory.recall({
      runId: t.runId,
      job: "narration",
      cast: [KAI],
      query: lighthouse,
      pool: { cast: [KAI] },
    });
    const saved = (chapter.recalls ?? []).map((item) => item.id);
    assert.ok(saved.includes("kai-old"), saved.join());
    embedder.calls.length = 0;
    const later = await memory.recall({
      runId: t.runId,
      job: "narration",
      cast: [SOL],
      query: { cues: ["the bell"] },
      pool: { cast: [KAI], ids: saved },
    });
    assert.deepEqual(
      (later.recalls ?? []).map((item) => item.id),
      saved,
    );
    assert.equal(embedder.calls.length, 0);

    // A deleted one never comes back, though its vector waits for the next job to let it go.
    sources = sources.filter((source) => source !== kaiOld);
    assert.deepEqual((await ids({ reader: KAI }, lighthouse))[0], "group-old");
    sources = [...sources, chat("kai-12", talk(12), 10012, [KAI])];
    assert.equal(await recall.ensure(t.runId), true);
    await settled(recall, t.runId);
    const index = (await t.store.readDoc(recallId(t.runId), normalizeRecallIndex))!;
    assert.ok(!(memoryKey("kai-old") in index.chapters) && memoryKey("kai-12") in index.chapters);
    // Sources that cannot be read let go of nothing: no job is queued (opening the story logs it) and every vector stays.
    broken = true;
    await assert.rejects(recall.ensure(t.runId), /SOURCES-DOWN/);
    assert.deepEqual(await t.store.readDoc(recallId(t.runId), normalizeRecallIndex), index);
    broken = false;

    // A query's vectors that come late never hold the prompt up past 1.5 s: the pool goes as the newest alone.
    const newestOnly = await ids({ reader: KAI }, { cues: ["Shall we ring the bell?"] });
    assert.notDeepEqual(await ids({ reader: KAI }, lighthouse), newestOnly);
    slow = 4000;
    const started = performance.now();
    assert.deepEqual(await ids({ reader: KAI }, lighthouse), newestOnly);
    assert.ok(performance.now() - started < 3000, `${Math.round(performance.now() - started)} ms`);
  } finally {
    memory.dispose();
    recall.dispose();
  }
});

// ── #2615: Messages and the group chat ──

/** Mireille's Character Story, after Night 4 and condensed into the head: hers alone, and about the lighthouse. */
const MIR_STORY = "story-memory-mir-1";
const MIR_STORY_SUMMARY = "MIR-STORY-SUMMARY: the lighthouse lens she polished alone.";

/**
 * The harbour story, its head holding Mireille's Character Story too, with small memories beside it: Kai's twelve
 * newest conversations about none of the topics (about 600 tokens each) and three older ones of his about the
 * lighthouse (about 660 each). Its memory reads them with the story's own sources and never runs upkeep, so the saved
 * timeline stays as written. Query vectors take `slow.ms` when set, as the built-in model's while it loads, and
 * `slow.asked` is called as each query starts embedding. `night2`: Night 2's summary in place of its sentence.
 */
async function harbourChat(runKey: string, { night2 }: { night2?: string } = {}) {
  const slow = { ms: 0, asked: (): void => undefined };
  const fake = createFakeEmbedder({ vectorOf: topicVector });
  const host: CapabilityEmbeddingHost = {
    ...fake.host,
    embed: async (texts, signal, inputType) => {
      if (inputType === "query") {
        slow.asked();
        if (slow.ms) await new Promise((resolve) => setTimeout(resolve, slow.ms));
      }
      return fake.host.embed(texts, signal, inputType);
    },
  };
  const t = await harbour(runKey, { embedder: { ...fake, host } });
  await complete(
    t,
    { key: MIR_STORY, kind: "story", li: MIR, lead: MIR, title: "The Lens" },
    "MIR-STORY",
    "2026-10-28T04:50:00.000Z",
  );
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    entries: [
      { key: keyOf("main-5"), title: "Night 5", text: "ENTRY-FIVE: the dark." },
      { key: keyOf("main-6"), title: "Night 6", text: "ENTRY-SIX: lit again." },
    ],
    covered: ["main-1", "main-2", "main-3", "main-4", `route-${MIR}-2`, `side-${KAI}-1`]
      .map((id) => keyOf(id))
      .concat(keyOf("date-1", "character-story"), keyOf(MIR_STORY, "character-story")),
    summaries: {
      ...SUMMARIES,
      ...(night2 ? { [keyOf("main-2")]: night2 } : {}),
      [keyOf(MIR_STORY, "character-story")]: MIR_STORY_SUMMARY,
    },
  });
  const chat = (id: string, content: string, order: number): ForgeMemorySource => ({
    id,
    kind: "chat",
    title: `${id} (private)`,
    content,
    order,
    audience: [KAI],
  });
  const extra = [
    ...[1, 2, 3].map((n) =>
      chat(`kai-old-${n}`, `KAI-OLD-${n}: the lighthouse. ${words(380, (w) => `lamp${(n + w) % 83}`)}`, 25000 + n),
    ),
    ...Array.from({ length: 12 }, (_, n) =>
      chat(`kai-${n}`, `TALK-${n} ${words(300, (w) => `lamp${(n + w) % 83}`)}`, 65000 + n),
    ),
  ];
  const readSources = async (runId: string) => [...(await readMemorySources(t.store, runId)), ...extra];
  const recall = createRecallIndex({ runtime: t.runtime, store: t.store, background: t.background, readSources });
  const memory = createOtomeMemory({
    runtime: t.runtime,
    store: t.store,
    background: t.background,
    readSources,
    recall,
  });
  assert.equal(await recall.ensure(t.runId), true);
  await settled(recall, t.runId);
  const deps = {
    store: t.store,
    runtime: t.runtime,
    recall,
    memory: { recall: memory.recall, maintain: async () => false },
  };
  const [world, state, units] = await Promise.all([
    t.store.readDoc(worldId(t.runId), normalizeWorld),
    t.store.readDoc(stateId(t.runId), normalizeState),
    Promise.all([KAI, SOL, MIR].map((li) => t.store.readDoc(unitId(t.runId, li), normalizeUnit))),
  ]);
  const unitOf = (li: string) => units.find((unit) => unit?.id === li)!;
  const player = {
    name: "Ines",
    pronouns: { subject: "she", object: "her", possessive: "her" },
    traits: [],
    about: "",
  };
  /** P17's story context and prompt for `cue`, in Kai's thread (or `reader`'s), apart as Messages asks. */
  const p17 = async (cue: string, reader: string = KAI) => {
    const context = await recallText(deps, t.runId, { job: "chat", reader, apart: true, query: { cues: [cue] } });
    const input = { world: world!, player, unit: unitOf(reader), liState: state!.lis[reader]!, tail: [], memories: [] };
    return {
      context,
      messages: chatReplyMessages({ ...input, story: context.text, recalls: context.recalls?.text ?? "" }),
    };
  };
  /** The group chat's (P17g), with Kai and Sol in it. */
  const group = async (cue: string) => {
    const context = await recallText(deps, t.runId, {
      job: "chat",
      reader: GROUP_THREAD,
      apart: true,
      query: { cues: [cue] },
    });
    const members = [KAI, SOL].map((li) => ({ unit: unitOf(li), liState: state!.lis[li]!, stickers: [] }));
    return {
      context,
      messages: groupChatMessages({
        world: world!,
        player,
        members,
        yours: [],
        tail: [],
        memories: [],
        story: context.text,
        recalls: context.recalls?.text ?? "",
      }),
    };
  };
  const resize = (memoryTokens: number) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (saved) => ({ ...saved, memoryTokens }));
  const dispose = () => {
    memory.dispose();
    recall.dispose();
  };
  return { t, fake, slow, deps, memory, p17, group, resize, dispose };
}

/** The earlier chapters a context sends in detail, by their headings' names, in the order they go. */
const inDetail = (text = "") => [...text.matchAll(/^# ([^\n]*?) in detail[:,]/gmu)].map((match) => match[1]);

const LIGHTHOUSE = "Do you still think about the lighthouse?";
/** About nothing any chapter or small memory is about. */
const BELL = "Shall we ring the bell?";

test("#2615: Messages and the group chat bring earlier chapters back by meaning after their cached part, only those their reader may know", async () => {
  const h = await harbourChat("r-recallmsg-aaaaaa");
  try {
    // P17: the chapters the head condensed that he may know and that are close enough, as many as fit (all four here),
    // in story order, after the older small memories the thread brings back, under the headings a plan sends them with.
    const asked = await h.p17(LIGHTHOUSE);
    const bye = await h.p17(BELL);
    const recalls = asked.context.recalls?.text ?? "";
    assert.deepEqual(inDetail(recalls), ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]);
    assert.ok(recalls.includes(`# Chapter 2 in detail: Night 2\n${SUMMARIES[keyOf("main-2")]}`), recalls.slice(-600));
    assert.ok(recalls.indexOf("# Recalled memory: ") < recalls.indexOf("# Chapter 1 in detail"), "memories first");
    // Never another love interest's private chapter: not Mireille's route chapter, nor her Character Story.
    assert.ok(!recalls.includes("HER-FIRST-SUMMARY") && !recalls.includes("MIR-STORY-SUMMARY"), recalls.slice(-600));
    // The cached part is the same whatever the newest messages are about, and holds none of them.
    assert.equal(asked.context.text, bye.context.text);
    assert.deepEqual(asked.messages.slice(0, 2), bye.messages.slice(0, 2), "byte for byte through a conversation");
    assert.deepEqual(inDetail(asked.context.text), []);
    assert.ok(asked.messages[2]!.content.startsWith("OLDER MEMORIES THE THREAD BRINGS BACK"));
    assert.ok(asked.messages[2]!.content.includes(recalls), "the fitter finds it as it is");
    assert.equal(bye.context.recalls, undefined, "nothing close: nothing follows");
    assert.ok(bye.messages[2]!.content.startsWith("THE THREAD NOW"));

    // Mireille's own thread may get hers, in the prompt written as her.
    const mine = await h.p17(LIGHTHOUSE, MIR);
    const hers = inDetail(mine.context.recalls?.text);
    assert.ok(hers.includes("Chapter 1") && hers.some((name) => name.startsWith("Character Story")), hers.join());
    assert.ok(
      mine.messages.some((message) => message.content.includes("You are Mireille (")),
      "written as her",
    );
    assert.ok(mine.messages[2]!.content.includes(mine.context.recalls!.text), "the fitter finds it as it is");
    assert.ok(mine.messages[2]!.content.includes(`${HER_FIRST}\nHER-FIRST-SUMMARY`), mine.messages[2]!.content);

    // The group chat: only what every member may know, so the main chapters alone; its cached part stays the same.
    const together = await h.group(LIGHTHOUSE);
    const groupRecalls = together.context.recalls?.text ?? "";
    assert.deepEqual(inDetail(groupRecalls), ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]);
    for (const secret of ["HER-FIRST-SUMMARY", "MIR-STORY-SUMMARY", "KAI-SIDE-SUMMARY", "KAI-OLD-"]) {
      assert.ok(!groupRecalls.includes(secret), secret);
    }
    const quiet = await h.group(BELL);
    assert.deepEqual(together.messages.slice(0, 2), quiet.messages.slice(0, 2));
    assert.ok(together.messages[2]!.content.startsWith("OLDER MEMORIES THE GROUP CHAT BRINGS BACK"));
    assert.ok(together.messages[2]!.content.includes(groupRecalls));
    assert.equal(quiet.context.recalls, undefined);
  } finally {
    h.dispose();
  }
});

test("#2615: in Messages the small memories and chapters chosen by meaning share the tenth of the size, ranked together, and the newest keep their quarter", async () => {
  // Night 2's summary is about 1k tokens here, and about the lighthouse and the ledger.
  const night2 = `${SUMMARIES[keyOf("main-2")]} ${words(560, (w) => `tide${w % 89}`)}`;
  const h = await harbourChat("r-recallres-aaaaaa", { night2 });
  try {
    const cost = (items: Array<{ title: string; content: string }> = []) =>
      items.reduce(
        (total, item) => total + estimateTextTokens(`\n\n# Recalled memory: ${item.title}\n${item.content}`),
        0,
      );
    const memoriesIn = (text = "") => [...text.matchAll(/^# Recalled memory: [^\n]*(kai-old-\d)/gmu)].map((m) => m[1]);
    for (const size of [10_000, 20_000]) {
      await h.resize(size);
      const { recall, memories } = memoryBudget(size);
      const apart = await h.memory.recall({
        runId: h.t.runId,
        job: "chat",
        reader: KAI,
        apart: true,
        query: { cues: [LIGHTHOUSE] },
      });
      // Every one close enough comes back, closest first with its score, for the prompt to fit (three here, about 660
      // tokens each): no count of their own.
      assert.deepEqual(
        apart.pinned?.map((item) => [item.id, item.score]),
        [
          ["kai-old-1", 1],
          ["kai-old-2", 1],
          ["kai-old-3", 1],
        ],
        `${size}`,
      );
      // The newest fill their whole quarter, as before.
      assert.ok(cost(apart.recalls) <= memories && cost(apart.recalls) + 700 > memories, `${cost(apart.recalls)}`);
      assert.ok(apart.recalls!.every((item) => !item.id.startsWith("kai-old")));
      // Other prompts are unchanged: without `apart` the ones chosen share the pool's quarter, three at most, as before.
      const shared = await h.memory.recall({
        runId: h.t.runId,
        job: "chat",
        reader: KAI,
        query: { cues: [LIGHTHOUSE] },
      });
      assert.equal(shared.recalls!.filter((item) => item.id.startsWith("kai-old")).length, 3, `${size}`);
      assert.ok(cost(shared.recalls) <= memories);
      // What P17 sends after its cached part: the memories and the chapters, ranked together by how close each is
      // (the memories and Night 1 at 1, Night 2 at .71), kept closest first while they fit the tenth of the size.
      const { context } = await h.p17(LIGHTHOUSE);
      const sent = estimateTextTokens(context.recalls!.text);
      assert.ok(sent <= recall, `${size}: ${sent} tokens of ${recall}`);
      assert.deepEqual(
        [memoriesIn(context.recalls!.text), inDetail(context.recalls!.text)],
        size === 10_000
          ? [["kai-old-1"], ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]]
          : [
              ["kai-old-1", "kai-old-2"],
              ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"],
            ],
        `${size}`,
      );
    }
    // About the lighthouse and the ledger, Night 2 (1) and Night 3 (.82) come before the memories (.71): Night 2 takes
    // most of the room, and one memory fits beside it.
    const { context } = await h.p17("Do you still think about the lighthouse ledger?");
    assert.deepEqual(
      [memoriesIn(context.recalls!.text), inDetail(context.recalls!.text)],
      [["kai-old-1"], ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]],
    );
    assert.ok(estimateTextTokens(context.recalls!.text) <= memoryBudget(20_000).recall);
  } finally {
    h.dispose();
  }
});

test("#2615: what Messages bring back by meaning keeps within the tenth of the size, and never past the story so far's part", async () => {
  // longHarbour's story: a head of about 12.1k tokens and a long Night 2 (about 2.4k).
  const { t, long, options, resize } = await longHarbour("r-recallmsgfit-aaaaaa");
  const chat = () =>
    recallText({ store: t.store, recall: t.recall, runtime: t.runtime }, t.runId, {
      job: "chat",
      reader: KAI,
      apart: true,
      query: { cues: [LIGHTHOUSE] },
    });
  const timeline = estimateTextTokens((await recallText({ store: t.store }, t.runId, options)).overview);
  const after = (context: Awaited<ReturnType<typeof chat>>) => estimateTextTokens(context.recalls?.text ?? "");
  // The default keeps an excerpt of Night 2 and the other three in full.
  assert.ok(timeline < room() && estimateTextTokens(long) > recallRoom(), `${timeline}`);
  const atDefault = await chat();
  assert.deepEqual(inDetail(atDefault.recalls?.text), ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]);
  assert.ok(atDefault.recalls?.text.includes("[Excerpt] NIGHT-TWO-SUMMARY") && !atDefault.recalls.text.includes(long));
  assert.ok(after(atDefault) <= recallRoom(), `${after(atDefault)} of ${recallRoom()}`);
  // 30k: all four fit within 3k.
  await resize(30_000);
  const large = await chat();
  assert.deepEqual(inDetail(large.recalls?.text), ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]);
  assert.ok(after(large) <= recallRoom(30_000), `${after(large)} of ${recallRoom(30_000)}`);
  // 10k: the timeline alone is past 6.5k and its 1k together (the upkeep has not condensed it yet), so none; the
  // cached part is as it is with nothing recalled.
  await resize(10_000);
  assert.ok(timeline > room(10_000) + recallRoom(10_000), `${timeline}`);
  const small = await chat();
  assert.equal(small.recalls, undefined);
  assert.equal(
    small.text,
    (await recallText({ store: t.store }, t.runId, { job: "chat", reader: KAI, apart: true })).text,
  );
});

test("#2615: with no index, no vectors or vectors too late, Messages send what they sent before, and wait once", async () => {
  const h = await harbourChat("r-recallmsgno-aaaaaa");
  try {
    // About nothing: the prompt as it was before anything was chosen by meaning.
    const quiet = await h.p17(BELL);
    assert.equal(quiet.context.recalls, undefined);
    assert.ok(inDetail((await h.p17(LIGHTHOUSE)).context.recalls?.text).length, "with an index and vectors, some");
    const unchanged = async (what: string) => {
      const { context, messages } = await h.p17(LIGHTHOUSE);
      assert.equal(context.recalls, undefined, what);
      assert.deepEqual(messages, quiet.messages, what);
    };
    await h.t.store.removeDoc(recallId(h.t.runId));
    await unchanged("no index");
    assert.equal(await h.deps.recall.ensure(h.t.runId), true);
    await settled(h.deps.recall, h.t.runId);
    for (const mode of ["throw", "null"] as const) {
      h.fake.fail(mode);
      await unchanged(mode);
    }
    h.fake.fail(false);
    // Vectors that come late, on a mocked clock: the small memories and the chapters share the one wait, so once it
    // passes the reply goes on, and the chapters never ask for vectors of their own.
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      h.slow.ms = 4 * MEMORY_QUERY_MS;
      const asked = () => new Promise<"asked">((resolve) => (h.slow.asked = () => resolve("asked")));
      const first = asked();
      const late = h.p17(LIGHTHOUSE);
      await first;
      const again = asked();
      mock.timers.tick(MEMORY_QUERY_MS);
      const replied = await Promise.race([late, again]);
      assert.notEqual(replied, "asked", "the chapters waited for vectors of their own");
      const { context, messages } = replied as Awaited<typeof late>;
      assert.equal(context.recalls, undefined);
      assert.deepEqual(messages, quiet.messages);
    } finally {
      mock.timers.reset();
      h.slow.asked = () => undefined;
    }
    // A scene's story context, which chooses no chapters by its query, is as it was with the index there too.
    h.slow.ms = 0;
    const scene = { job: "narration" as const, cast: [KAI], continues: "main" as const, cached: {}, lastStory: true };
    const withIndex = await recallText({ store: h.t.store, recall: h.deps.recall }, h.t.runId, {
      ...scene,
      query: { cues: [LIGHTHOUSE] },
    });
    assert.equal(withIndex.text, (await recallText({ store: h.t.store }, h.t.runId, scene)).text);
    assert.equal(withIndex.recalls, undefined);
  } finally {
    h.dispose();
  }
});

test("#2615: a plan's choice of earlier chapters waits for its vectors no longer than any choice by meaning does", async () => {
  // Before: a Character Story's plan, as every plan, waited for the embedder however long it took.
  const t = await plansHarbour("r-plansslow-aaaaaa");
  let choosing!: () => void;
  const chosen = new Promise<void>((resolve) => (choosing = resolve));
  const held = {
    choose: () => {
      choosing();
      return new Promise<never>(() => undefined);
    },
  };
  const flushed = async () => {
    for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    return "held" as const;
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    // As the plan of his Character Story asks for its story context (S/items/character-story.ts ensureItemStory).
    const planning = recallText({ store: t.store, recall: held }, t.runId, {
      job: "narration",
      cast: [KAI],
      query: { plan: "The lighthouse at dawn.", speakers: ["Kai"] },
      recallFor: KAI,
      chooseBy: ["Archive Light", "The lighthouse at dawn.", "Kai"],
    });
    await chosen;
    mock.timers.tick(MEMORY_QUERY_MS);
    const memory = await Promise.race([planning, flushed()]);
    if (memory === "held") assert.fail("the plan still waits for the vectors");
    assert.equal(memory.recalled, undefined);
    assert.ok(!IN_DETAIL.test(memory.text), memory.text);
  } finally {
    mock.timers.reset();
  }
});

test("#2614, #2615: a size lowered between a plan and its first scene fits the earlier chapters the plan recalled", async () => {
  // Before: a plan that saves no story context (a date here) kept what it chose at 30k for every scene at 20k: all
  // four, 2.4k of earlier chapters against 20k's 2k.
  const t = await plansHarbour("r-plansrefit-aaaaaa", { long: true });
  await t.resize(30_000);
  const date = await planKaiDate(t);
  assert.deepEqual(date.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  await t.resize(20_000);
  // The date's scenes' story so far (S/story/beats.ts: his, cached), with nothing recalled.
  const scenes = { job: "narration" as const, cast: [KAI, MIR], cached: { li: KAI } };
  const timeline = estimateTextTokens((await recallText({ store: t.store }, t.runId, scenes)).overview);
  const first = storyPart(await firstScene(t, date.key));
  assert.deepEqual(inDetail(first), ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"], first);
  const saved = (await t.store.readDoc(chapterId(t.runId, date.key), normalizeChapter))!;
  assert.deepEqual([saved.recalled, saved.context?.memoryTokens], [["main-1", "main-2", "main-3", "main-4"], 20_000]);
  assert.deepEqual(saved.recallPieces, [{ ...date.recallPieces![0], key: "main-2", index: 0, excerpt: true }]);
  assert.ok(!("recallPieces" in toChapterView(saved)));
  const sent = (
    await recallText({ store: t.store }, t.runId, {
      ...scenes,
      recalled: saved.recalled,
      recallPieces: saved.recallPieces,
    })
  ).overview;
  assert.ok(sent.includes("[Excerpt] NIGHT-TWO-SUMMARY") && first.includes("[Excerpt] NIGHT-TWO-SUMMARY"));
  assert.ok(estimateTextTokens(sent) <= timeline + recallRoom(), `${estimateTextTokens(sent)} of ${timeline}`);
});

test("#2615: a route chapter whose stage has a blank seed chooses its earlier chapters by what he wants", async () => {
  // Before: a seed of spaces left the choice only his name and how the last chapter ended, about nothing.
  const t = await plansHarbour("r-plansseed-aaaaaa");
  await t.setLi(KAI, { points: levelFloor(5) });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) =>
    unit?.bible
      ? {
          ...unit,
          bible: {
            ...unit.bible,
            arc: Object.fromEntries(
              Object.entries(unit.bible.arc).map(([stage, step]) => [stage, { ...step, seed: "  " }]),
            ) as typeof unit.bible.arc,
          },
        }
      : unit,
  );
  const route = await planRouteChapter(t.deps, t.runId, KAI, { debugMode: true });
  assert.deepEqual(route.recalled, ["main-1", "main-2", "main-3", "main-4"]);
});

test("#2615: every earlier chapter close enough comes back while the room holds it, with no count", async () => {
  // Before: a choice kept the 30 closest, so a long story's 31st was never tried against the room. 40 short nights,
  // all about the lighthouse; the head condensed the first 38.
  const embedder = createFakeEmbedder({ vectorOf: topicVector });
  const t = await storyWorld({
    runKey: "r-recallmany-aaaaaa",
    replies: router(),
    model: { embeddingsFor: async (id) => (id === null ? embedder.host : null) },
  });
  const nights = Array.from({ length: 40 }, (_, k) => k + 1);
  for (const n of nights) {
    const at = new Date(Date.UTC(2026, 9, 28, 0, n)).toISOString();
    await complete(t, { key: `main-${n}`, kind: "main", number: n, lead: KAI, title: `Night ${n}` }, `NIGHT-${n}`, at);
  }
  await saveStoryMemory(t.store, t.runId, {
    head: HEAD,
    entries: [39, 40].map((n) => ({ key: keyOf(`main-${n}`), title: `Night ${n}`, text: `ENTRY-${n}.` })),
    covered: nights.slice(0, 38).map((n) => keyOf(`main-${n}`)),
    summaries: Object.fromEntries(nights.map((n) => [keyOf(`main-${n}`), `NIGHT-${n}-SUMMARY: the lighthouse.`])),
  });
  const recall = createRecallIndex({
    runtime: t.runtime,
    store: t.store,
    background: createBackgroundQueue(t.runtime),
  });
  assert.equal(await recall.ensure(t.runId), true);
  await settled(recall, t.runId);
  const deps = { store: t.store, recall, runtime: t.runtime };
  const all = nights.slice(0, 38).map((n) => `main-${n}`);
  // A main chapter's plan, and the chapter that saves them.
  const plan = await recallText(deps, t.runId, {
    job: "structured",
    cast: [KAI],
    continues: "main",
    cached: {},
    lastStory: true,
    recallLed: KAI,
    chooseBy: ["the lighthouse"],
  });
  assert.deepEqual(plan.recalled, all);
  assert.ok(estimateTextTokens(plan.overview) < room() + recallRoom());
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, "main-40")), normalizeChapter, (chapter) =>
    chapter ? { ...chapter, recalled: plan.recalled } : chapter,
  );
  assert.deepEqual((await t.store.readDoc(chapterId(t.runId, "main-40"), normalizeChapter))?.recalled, all);
  // His messages, by their newest.
  const chat = await recallText(deps, t.runId, {
    job: "chat",
    reader: KAI,
    apart: true,
    query: { cues: [LIGHTHOUSE] },
  });
  assert.equal(inDetail(chat.recalls?.text).length, 38);
  assert.ok(estimateTextTokens(chat.recalls!.text) <= recallRoom());
  recall.dispose();
});

// ── #2676: memory by place ──

const PIER = "The Old Pier";

test("#3069: only the guest who spoke on the chosen branch remembers the visit", async () => {
  const t = await storyWorld({ runKey: "r-forkguest-aaaaaa", replies: [] });
  const key = "story-item-fork-0001";
  await complete(
    t,
    {
      key,
      kind: "story",
      li: KAI,
      lead: KAI,
      title: "The call",
      nodes: [{ i: 0, kind: "beat", guide: "Who visits?", cast: [KAI, MIR, SOL] }],
    },
    "Someone approaches.",
    "2026-10-28T07:00:00.000Z",
  );
  const line = "I left my typewriter here by choice.";
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, key, 0)), normalizeBeat, (beat) => ({
    ...beat,
    segments: [
      { speaker: "Sol", text: "I miss the pier.", thought: true },
      { speaker: "Kai", text: "Who did you invite?" },
      { speaker: "Sol", text: "I came anyway.", place: PIER },
    ],
    choices: [
      {
        id: "guest",
        kind: "small",
        at: 1,
        options: ["Mireille", "Sol"].map((speaker, index) => ({
          id: String(index),
          text: speaker,
          selection: { kind: "dialogue" as const, text: speaker },
          segments: [{ speaker, text: line, place: PIER }],
        })),
      },
    ],
    choiceCanon: { guest: "0" },
    easedOff: { at: 1 },
  }));
  const audience = async (name: string) =>
    (await readStorySources(t.store, t.runId, await t.state(), name))[0]?.audience;
  assert.deepEqual(await audience("Ines"), [KAI, MIR]);
  assert.deepEqual(await audience("Mireille"), [KAI], "a name shared with the protagonist is ambiguous");
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  for (const li of [MIR, SOL]) {
    const scene = await recallText({ store: t.store, memory }, t.runId, {
      job: "narration",
      sceneCast: [li],
      cast: [li],
      scenePlace: PIER,
      query: { plan: "Ask about the typewriter." },
    });
    assert.equal(scene.text.includes(line), li === MIR);
    if (li === MIR) {
      assert.ok(scene.evidence?.text.includes(line));
      assert.ok(scene.evidence.text.includes(PIER));
    } else assert.equal(scene.evidence, undefined);
  }
  memory.dispose();
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, SOL)), normalizeUnit, (unit) => ({
    ...unit,
    name: "Mireille Vale",
  }));
  assert.deepEqual(await audience("Ines"), [KAI], "a shared first name grants neither guest access");
});

test("#3069: a return to the pier recalls both earlier chapters and what Kai actually said", async () => {
  const t = await harbour("r-sharedpier-aaaaaa");
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store, background: t.background });
  const reason = "The typewriter works. I choose to write by hand.";
  for (const [key, text] of [
    ["main-1", reason],
    ["main-2", "We meet here again."],
  ] as const) {
    await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, key, 0)), normalizeBeat, (beat) => ({
      ...beat,
      segments: [
        { speaker: "Kai", text, place: PIER },
        { speaker: "Kai", text: "The typewriter hides a will.", thought: true, place: PIER },
      ],
    }));
  }
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, "main-3", 0)), normalizeBeat, (beat) => ({
    ...beat,
    segments: [
      { speaker: "Ines", text: "Which way?" },
      { speaker: "Kai", text: "The typewriter is missing.", place: PIER },
    ],
    choices: [
      {
        id: "fork",
        kind: "small",
        at: 0,
        options: ["stay", "go"].map((id) => ({
          id,
          text: id,
          selection: { kind: "action" as const, text: id },
          segments: id === "stay" ? [] : [{ speaker: "Kai", text: "The typewriter broke.", place: PIER }],
        })),
      },
    ],
    choiceCanon: { fork: "stay" },
    easedOff: { at: 0 },
  }));
  const scene = (sceneCast: string[]) =>
    recallText({ store: t.store, memory }, t.runId, {
      job: "narration",
      cast: [KAI, MIR],
      sceneCast,
      scenePlace: "OLD-pier",
      cached: {},
      continues: "main",
      recalled: [],
      query: { plan: "Ask about the typewriter." },
    });
  const kai = await scene([KAI]);
  assert.ok(kai.evidence?.text.includes(PIER), "remember a shared visit without a picture or an embedding");
  assert.match(kai.evidence.text, /Chapter 1.*Chapter 2/u);
  assert.ok(kai.evidence.text.includes(reason));
  assert.doesNotMatch(kai.evidence.text, /hides a will|Chapter 3|missing|broke/u);
  assert.ok(!kai.text.includes(reason), "the chapter's shared context must stay unchanged");
  assert.equal((await scene([MIR])).evidence, undefined);
  assert.equal((await scene([KAI, MIR])).evidence, undefined);
  const plan = await recallText({ store: t.store, memory }, t.runId, {
    job: "structured",
    cast: [KAI],
    cached: {},
    chooseBy: ["Ines wants to ask Kai about the typewriter at The Old Pier."],
  });
  assert.ok(plan.recalls?.text.includes(reason));
  assert.match(plan.recalls.text, /Already visited together.*The Old Pier/u);
  assert.ok(!plan.text.includes(reason));
  assert.equal(await memory.edit(t.runId, keyOf("main-1"), "Kai gave the typewriter away."), "saved");
  const corrected = (await scene([KAI])).evidence!.text;
  assert.match(corrected, /Chapter 2/u);
  assert.doesNotMatch(corrected, /Chapter 1|write by hand/u);
  memory.dispose();
  t.recall.dispose();
});

test("#3069: the scene guide retrieves a whole exchange even when the plan missed it", async () => {
  const plan = planReply();
  const prompt = "Ines asks Kai about the typewriter.";
  plan.nodes[0] = { ...plan.nodes[0], place: PIER, guide: prompt };
  const replies = Array.from(
    { length: 10 },
    () => (messages: CapabilityLanguageModelMessage[]) => json(isPlanner(messages) ? plan : beatReply()),
  );
  const t = await harbour("r-sharedanswer-aaaaaa", { replies });
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store, background: t.background });
  t.deps.memory = memory;
  const question = "Why is your typewriter gathering dust?";
  // #3146: the quote is whole, however long.
  const answer = `It works. I choose to write by hand.${" Every letter I sent, I wrote slowly.".repeat(60)} ANSWER-END.`;
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, "main-1", 0)), normalizeBeat, (beat) => ({
    ...beat,
    segments: [
      { speaker: "Ines", text: question, place: PIER },
      { speaker: "Kai", text: answer },
      ...Array.from({ length: 50 }, (_, i) => ({ speaker: "Kai", text: "Ines, I found the ledger on page " + i })),
    ],
  }));
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const served = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-7", i: "0" });
  assert.equal(served.status, 200, JSON.stringify(served.body));
  await t.settle();
  const planner = t.calls.find((call) => isPlanner(call.messages))!;
  const scene = t.calls.find((call) => isScene(call.messages))!;
  const partOfIt = "choose to write by hand";
  assert.ok(!JSON.stringify(planner.messages).includes(partOfIt));
  assert.ok(!JSON.stringify(scene.messages.slice(0, -1)).includes(partOfIt));
  const task = scene.messages.at(-1)!.content;
  assert.ok(task.includes(question) && task.includes(answer), task);
  assert.match(task, /Already visited together.*The Old Pier/u);
  assert.doesNotMatch(task, /found the ledger on page/u);
  const saved = await t.store.readDoc(chapterId(t.runId, "main-7"), normalizeChapter);
  assert.ok(!JSON.stringify(saved?.context).includes(partOfIt));
  memory.dispose();
  t.recall.dispose();
});

test("#3069: a specific topic outranks old scene cues, and different rooms stay distinct", async () => {
  const t = await harbour("r-sharedrooms-aaaaaa");
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store, background: t.background });
  const wing = "The Observatory " + "West ".repeat(14);
  const reason = "I stopped using that typewriter on purpose.";
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, "main-1", 0)), normalizeBeat, (beat) => ({
    ...beat,
    segments: [
      reason,
      "Too late, Ines. Why?",
      "Where is Ines?",
      "I read the paper. Your keys are on the table.",
      "Tell me the truth, Ines.",
      "Ines!",
      ...Array.from({ length: 50 }, (_, i) => "Another ordinary night " + i),
    ].map((text) => ({ speaker: "Kai", text, place: wing + "1" })),
  }));
  const read = (plan: string, recent = "") =>
    recallText({ store: t.store, memory }, t.runId, {
      job: "narration",
      sceneCast: [KAI],
      cast: [KAI],
      scenePlace: wing + "2",
      cached: {},
      recalled: [],
      query: { plan, cues: [recent, plan], speakers: ["Kai", "Ines"] },
    });
  const result = await read(
    "Kai asks Ines about the typewriter.",
    "Ines: You were late! Kai: Truth is, I forgot the paper and keys on the table.",
  );
  assert.ok(result.evidence?.text.includes(reason));
  assert.doesNotMatch(result.evidence.text, /Observatory|paper|Ines/u);
  assert.equal((await read("Ines and Kai.")).evidence, undefined);
  const recent = await read("Ines and Kai.", "Ines: And your typewriter?");
  assert.ok(recent.evidence?.text.includes(reason));
  memory.dispose();
  t.recall.dispose();
});

/** #2676: chapter `key`'s scene was set at `place`, as its written beat saves it, and the story has been there. */
async function setAt(t: Pick<World, "store" | "runId">, key: string, place = PIER, savedAs = place) {
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, key, 0)), normalizeBeat, (beat) => ({
    ...beat,
    places: [{ name: place, tags: "" }],
  }));
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { ...world.places, [placeKey(savedAs)]: { name: savedAs, tags: "" } },
  }));
}

test("#2676: an earlier chapter set at a planned place the story has been to passes the floor; no other is brought in", async () => {
  // Before: a plan chose by what it is about alone, so Night 2, set where the chapter goes back to, stayed under the
  // floor (.35) and was not recalled.
  const t = await harbour("r-recallplace-aaaaaa");
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  const scenesRead: string[] = [];
  const store: Pick<typeof t.store, "readDoc"> = {
    readDoc: (id, normalize) => {
      if (id.startsWith(`${t.runId}:beat:`)) scenesRead.push(id);
      return t.store.readDoc(id, normalize);
    },
  };
  const plan = (places?: string[]) =>
    recallText({ store, recall: t.recall, runtime: t.runtime }, t.runId, {
      job: "structured",
      cast: [KAI],
      continues: "main",
      cached: {},
      lastStory: true,
      recallLed: KAI,
      chooseBy: ["ledger festival storm bell"],
      ...(places ? { places } : {}),
      debugMode: true,
    });
  const before = await plan();
  const readBefore = scenesRead.length;
  assert.deepEqual(before.recalled, ["main-3", "main-4"]);
  // Nights 1 and 2 were set at the Old Pier; Night 5, a timeline entry and never recalled, at the market.
  await setAt(t, "main-1");
  await setAt(t, "main-2");
  await setAt(t, "main-5", "The Harbour Market");
  // A place the story has never been to, or none of the chapters offered was set at: the choice is as it was, and a
  // place never been to reads no scene.
  for (const places of [["The Moon Garden"], ["The Harbour Market"], []]) {
    scenesRead.length = 0;
    const unchanged = await plan(places);
    assert.deepEqual([unchanged.recalled, unchanged.byPlace], [before.recalled, undefined], places.join());
    assert.equal(unchanged.text, before.text, places.join());
    if (places[0] !== "The Harbour Market") assert.equal(scenesRead.length, readBefore, places.join());
  }
  // At the Old Pier, by its name or its saved key: Night 2 passes the floor (.35 + .1); Night 1, about none of it, does
  // not (0 + .1).
  for (const places of [[PIER], [placeKey(PIER)]]) {
    const pier = await plan(places);
    assert.deepEqual([pier.recalled, pier.byPlace], [["main-2", "main-3", "main-4"], true], places.join());
    assert.ok(pier.text.includes(`# Chapter 2 in detail: Night 2\n${SUMMARIES[keyOf("main-2")]}`), pier.text);
  }
  // Debug mode logs each score with its bonus.
  const logged = t.logs.filter((entry) => entry.level === "debugOverride" && entry.args[0] === "recall").at(-1)!;
  const scores = JSON.parse(String(logged.args[3])) as Array<{ title: string }>;
  assert.deepEqual(
    ["Night 1", "Night 2", "Night 3"].map((title) => scores.find((entry) => entry.title === title)),
    [
      { title: "Night 1", score: 0.1, bonus: 0.1, recalled: false },
      { title: "Night 2", score: 0.454, bonus: 0.1, recalled: true },
      { title: "Night 3", score: 0.577, recalled: true },
    ],
  );
});

test("#2676: a plan cancelled while its places are read is not saved, though it names no place the story has been to", async () => {
  const controller = new AbortController();
  // Cancel comes while the world is read; the story has been to no place.
  const store = {
    readDoc: async () => {
      controller.abort();
      return null;
    },
  };
  const first = { overview: "" } as Awaited<ReturnType<typeof recallText>>;
  await assert.rejects(
    recallAtPlaces(
      { store },
      "r-recallcancel-aaaaaa",
      { job: "structured", chooseBy: ["the bell"], signal: controller.signal },
      first,
      ["The Moon Garden"],
    ),
    { name: "AbortError" },
  );
});

test("#2676: of two chapters as close, the one set at the planned place comes first, and recall's room still bounds them", async () => {
  // Nights 1 and 2 both about the lighthouse and its ledger (.71 each); Night 1 about 1.2k tokens, Night 2 2.4k
  // (longHarbour), so at most one of them fits beside Nights 3 and 4 in the largest size's 3k.
  const night1 = `NIGHT-ONE-SUMMARY: the lighthouse ledger, kept. ${words(700, (w) => `tide${w % 89}`)}`;
  const { t, long, options, resize } = await longHarbour("r-recallroomp-aaaaaa", { [keyOf("main-1")]: night1 });
  const [one, two] = [estimateTextTokens(night1), estimateTextTokens(long)];
  assert.ok(one + two > recallRoom(30_000) && one + 200 < recallRoom() && two + 200 < recallRoom(30_000));
  const plan = (places?: string[]) =>
    recallText({ store: t.store, recall: t.recall, runtime: t.runtime }, t.runId, {
      ...options,
      chooseBy: ["lighthouse"],
      ...(places ? { places } : {}),
    });
  const timeline = estimateTextTokens((await recallText({ store: t.store }, t.runId, options)).overview);
  // Both the earlier beat and the new plan name the pier in reverse order from its saved background.
  const pier = "The Old Pier, Harbour";
  await setAt(t, "main-2", pier, "Harbour, The Old Pier");
  // Night 2 fits only as an excerpt, at the planned place or not.
  assert.deepEqual((await plan()).recalled, ["main-1", "main-2", "main-3", "main-4"]);
  const tight = await plan([pier]);
  assert.deepEqual(tight.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(estimateTextTokens(tight.overview) <= timeline + recallRoom());
  // At 30k the higher-ranked match fits whole. The other contributes just its matching passage.
  await resize(30_000);
  const first = await plan();
  assert.deepEqual(first.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(first.text.includes(night1) && !first.text.includes(long));
  const placed = await recallAtPlaces(
    { store: t.store, recall: t.recall, runtime: t.runtime },
    t.runId,
    { ...options, chooseBy: ["lighthouse"] },
    first,
    [pier],
  );
  assert.ok(!placed.text.includes(night1) && placed.text.includes(long));
  assert.deepEqual(placed.recalled, ["main-1", "main-2", "main-3", "main-4"]);
  assert.ok(estimateTextTokens(placed.overview) <= timeline + recallRoom(30_000));
});

test("#2676: once a plan names a place the story has been to, its scenes recall what happened there; the plan read the first", async () => {
  // A main chapter whose first scene is at the Old Pier, where Night 2 was set; the player's thoughts are about the
  // ledger, the festival, the storm and the bell, so by meaning alone Night 2 (.35) is under the floor.
  const atPier = (reply: Record<string, any>) => ({
    ...reply,
    nodes: reply.nodes.map((node: Record<string, unknown>, i: number) => (i === 0 ? { ...node, place: PIER } : node)),
  });
  const replies = Array.from(
    { length: 40 },
    () => (messages: CapabilityLanguageModelMessage[]) => json(isPlanner(messages) ? atPier(planReply()) : beatReply()),
  );
  const t = await harbour("r-recallplanp-aaaaaa", { thoughts: "ledger festival storm bell", replies });
  await t.recall.ensure(t.runId);
  await settled(t.recall, t.runId);
  await setAt(t, "main-2");
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const chapter = (await t.store.readDoc(chapterId(t.runId, "main-7"), normalizeChapter))!;
  assert.deepEqual(chapter.recalled, ["main-2", "main-3", "main-4"]);
  const night2 = `# Chapter 2 in detail: Night 2\n${SUMMARIES[keyOf("main-2")]}`;
  const plan = storyPart(t.calls.find((call) => isPlanner(call.messages))!.messages);
  assert.ok(!plan.includes(night2) && plan.includes("# Chapter 3 in detail"), plan);
  assert.ok(chapter.context?.overview.includes(night2), chapter.context?.overview);
  const served = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-7", i: "0" });
  assert.equal(served.status, 200, JSON.stringify(served.body));
  await t.settle();
  assert.ok(storyPart(t.calls.find((call) => isScene(call.messages))!.messages).includes(night2));

  // A date: one whose plan picks the Lantern Pier, where Night 2 was set, chooses again with it; one pulled there
  // chooses once, with its place.
  const d = await plansHarbour("r-plansplace-aaaaaa");
  await setAt(d, "main-2", "The Lantern Pier");
  const run = (await readRun(d.store, d.runId))!;
  const units = [run.units.find((unit) => unit.id === KAI)!];
  const invited = { message: "msg-bell", text: "The ledger, the festival, the storm, the bell: come anyway." };
  const picked = await planDate(
    d.deps,
    d.runId,
    run,
    { units, cast: [KAI], herLook: BASE_LOOK, invited },
    {
      debugMode: true,
    },
  );
  assert.deepEqual([picked.chapter.recalled, d.offered.length], [["main-2", "main-3", "main-4"], 2]);
  const item: Item = {
    id: "dates-0-a1",
    kind: "date4",
    banner: "dates-0",
    li: null,
    title: "Pier Lights",
    premise: "An evening on the pier.",
    place: { name: "The Lantern Pier", tags: "" },
    scenes: 3,
    art: null,
    story: null,
    createdAt: "2026-10-28T07:00:00.000Z",
  };
  const pulled = await planDate(
    d.deps,
    d.runId,
    (await readRun(d.store, d.runId))!,
    { units, cast: [KAI], herLook: BASE_LOOK, invited, pulled: { item, newcomers: [] } },
    { debugMode: true },
  );
  assert.deepEqual([pulled.chapter.recalled, d.offered.length], [["main-2", "main-3", "main-4"], 3]);
});
