// Otome Hearth's private memory: each love interest knows only what he saw or was told. A `chat` source (a phone
// session) with audience [A] is recalled only for reader A or a scene whose cast includes A, never into the shared
// overview and never by a call that names nobody; the latest chapter is left to the caller, who sends it in full.
// Summaries run on the background lane with the `summary` contract and its summary wording, never with the knowledge
// boundary, which the story's own writers (P5, P6) carry, and each leaves a thinking model at least 10240 tokens to
// reply (or the connection's own lower cap), also on a small context (#2039). The memory routes report the status and
// queue a Retry, and give the overview as plain paragraphs for "What happened so far…" (#2040): [] before the first
// one, no heading or source key, never the private chat, 404 for an unknown run. A request in the queue's release gap,
// or a job admission refuses before it starts, never leaves the status pending. An overview fold is told the overview is
// the story's timeline, a recollection in prose; one saved in an earlier form is folded again from the records, once,
// in the background; the panel shows no bold label or markdown emphasis.
// #2066: the overview is the story's timeline. A chapter's summary (at most 1000 words, said in its prompt) joins it with
// no model call, and only a timeline past the story's part of the memory size is condensed (all but its newest three
// entries, #2091, in as few calls as the memory model's context allows; a fold that adds nothing condenses
// nothing); a date is never in it (a Character Story joins it, titled private). Memory never waits for a context size:
// a memory model that reports none writes every summary, each request whole, and condenses in one call; a summary its
// provider refuses is status `error` with the provider's own message, which Retry clears, and Retry runs at once even
// while the player reads (foreground admission), its banner gone until it fails again, while upkeep queued by itself
// meanwhile keeps the failure and its Retry until it is admitted; one that reports a context too small for any summary
// or condensing fails with no call, its message saying so in Otome's own words (reason `context-too-small`, a wording
// for each); a run with no connection for it says so in its status, with how many chapters wait for a summary; and a
// status the earlier gate saved never waits for setup: it reads as behind and catches up, or as ready. Recall sends no
// ranked details and no recent canon: the small memories this prompt may know come back as `recalls`, newest first
// within their quarter of the memory size, never one the caller lists in full; the Home note, Read Him and Read Me take
// the newest.
// #2572, what happens at her home (the Hearth): an opened letter and a finished Cook together round are each their
// love interest's private memory, a `chat` source titled private, in story order, recalled only by him; a letter that
// waits unopened is none, nor is a letter or round of a love interest the run no longer has, and a guest whose
// grievance with her stands keeps his. A home scene is his own chapter: once read it is a memory source, and once
// summarized it reaches a main chapter led by someone else through the timeline. Until the timeline covers it, the
// storyline chapters' plans and scenes get it whoever is in them, private between her and him, and the chapter keeps
// it in every scene; it is no last Character Story and takes no hand-off. The Home note, Read Him, Read Me and
// a new letter's own prompt send one memory without its title, so they never take a letter, however many he left. A
// new round and an opened letter queue memory upkeep, so a summary they landed on is written again.
// #2571: the sizes are the run's own, from the memory size its player chose (Settings → Connections; SH/memory.ts
// memoryBudget): three quarters for the story so far, where the timeline is condensed (15k at the default 20k, where it
// was 13k and 1k of leeway), and one quarter for the recalls (5k, where it was 5k and 1k).
// The condensed head's words, its length check and its reply room follow the size; a size lowered in Settings
// condenses the saved timeline with no new summary; and every recall's title says where it falls among the chapters.
// From #2571's review: with nothing to condense, a lowered size shortens a head written for a larger one alone;
// a size raised back clears a condensing that failed; and on a small context each condensing call leaves the room the
// size's longest head may take.
// #2571 on #2572: a letter and a Cook together round are titled with where they fall as every other small memory is
// ("[Between chapters 1 and 2] A letter …"), the one memory the Home note, Read Him and Read Me send opens with it
// ("[Before chapter 1 ended] Ines and Kai cooked …"), and a home scene's block carries the same new wording.
// #2614: a condensing whose replies all stay over the head's length keeps the shortest that still shortens the
// timeline, and owes nothing more at that size; a story prompt that finds the saved timeline past the run's size queues
// the upkeep itself (a restart drops the one Settings queued), and its context is not current until it ran.
// #2614, #2615: every size is split 65 / 10 / 25: the story so far, where the timeline is condensed (13k at the
// default, a head of 4,300 words), what is recalled by meaning (2k), and the small memories (5k). The fixtures below
// are sized for that split.
// #2614, strict 65%: a condensing keeps the newest three summaries whole only where a head at its longest and they fit
// the story so far's part, else two, one or none, so the long summaries below keep fewer.
// #2673: a chapter summary also reports, right after the romantic firsts, the promises and plans made in it and which
// listed open ones it keeps or breaks. It lists only those its source may close (all of its own love interest's, only
// the shared ones for a main chapter), saves each one made once by name, ignores unknown names and unlisted ids, and
// dates it by the main chapter finished before it.
// #2675: Settings → Connections lists the saved summaries (the condensed head, then each chapter's in story order,
// never a small memory) and saves the player's text for one, no pinning: a whole entry's summary and its timeline
// entry, a condensed one's summary alone, the head as its own; each save asks the recall index to index again, and the
// edits stand through the next upkeep with nothing summarized again. An edit is refused while the upkeep job runs or a
// rebuild is under way.
// From #2675's review: an edit whose timeline is past what the kit keeps, measured as the kit measures it with every
// entry, is refused with nothing changed (a 400 from the route), though its text is within SUMMARY_TEXT_MAX.
// From #2673's review: a friend's story, whose audience is no love interest, is shown the shared open promises, and a
// summary is shown at most the newest RECENT_LEDGER (8) open promises and closes only those.
// #2722: Cook together's five steps are each a game of its own (chop, stir, season, cook, plate), judged by pure rules
// from the round's seed, still one hit or miss each, so a round's memory reads as it did.
import assert from "node:assert/strict";
import test from "node:test";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import type { ForgeMemorySource } from "@forge-kit/story-memory.mjs";
import {
  MEMORY_TOKENS_DEFAULT,
  SUMMARY_HEAD_KEY,
  SUMMARY_TEXT_MAX,
  isMemoryTokens,
  memoryBudget,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/memory.ts";
import {
  memoryNotice,
  nextMemoryView,
  type MemoryView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/memory-notice.ts";
import type {
  Beat,
  Bible,
  Chapter,
  ChapterNode,
  MemoryStatus,
  RunState,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { levelFloor } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import {
  COOK_PAN_AT,
  COOK_STEPS,
  HEARTH_UNLOCK_LEVEL,
  STIR_KEYS,
  chopHit,
  cookHit,
  cookMarker,
  cookPlan,
  cookResult,
  homeSceneKey,
  letterId,
  platePlace,
  plateHit,
  pourLevel,
  pourVerdict,
  stirDelta,
  stirHit,
  stirKeyTurn,
  stirTurns,
  type CookDish,
  type HearthLetter,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/hearth.ts";
import {
  hearthOf,
  startVisit,
  waitingLetter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/hearth/hearth.ts";
import {
  letterMemorySources,
  openLetter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/hearth/letters.ts";
import {
  createHandle,
  type OtomeReply,
  type RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  beatId,
  chapterId,
  memoryId,
  playerId,
  runDocTarget,
  runIdOf,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  CHAPTER_SUMMARY_WORDING,
  OVERVIEW_WORDING,
  SUMMARY_WORDING,
  beatMessages,
  betweenYou,
  chapterPlanMessages,
  closerMessages,
  confrontationMessages,
  romanticFirstsAsk,
  timelineFoldWording,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  KEPT_ENTRIES,
  OVERVIEW_STYLE,
  foldedPart,
  keptCount,
  keptPart,
  parseTimeline,
  renderTimeline,
  savedMeasure,
  savedStory,
  savedSummaries,
  serializeTimeline,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/timeline.ts";
import { recalledLine as noteRecalledLine } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/note.ts";
import { finishCookRound } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/cook.ts";
import { recalledLine } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/read-him.ts";
import {
  createOtomeMemory,
  timelineOutputTokens,
  type OtomeMemory,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/memory.ts";
import { pastFacts } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/knowledge.ts";
import { fingerprintOf } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/recall-index.ts";
import { readMemorySources } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/sources.ts";
import {
  overviewParagraphs,
  registerMemoryRoutes,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/memory.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  STATE_LIMITS,
  defaultLiState,
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { calendarView } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/care.ts";
import { registerHearthRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/hearth.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import {
  normalizeBible,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { createOtomeStore } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { recallText } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import {
  createFakeDocuments,
  createFakeRuntime,
  fakePlayerBible,
  within,
  type FakeReply,
  type FakeRuntimeOptions,
} from "./fixtures/otome-forge-fakes.ts";
import {
  SOL,
  beatReply,
  json,
  planReply,
  saveStoryMemory,
  storyWorld,
  withMireillesPrivateRows,
} from "./fixtures/otome-forge-story.ts";

const RUN = runIdOf("r-memory-abcdef");
const KAI = "li-kai-ab12";
const MIR = "li-mireille-cd34";
const PRIVATE = "lighthouse";

const SOURCES: ForgeMemorySource[] = [
  {
    id: "main-1",
    kind: "chapter",
    title: "The Observatory",
    content: "Ava met Kai and Mireille at the observatory. The great telescope had been sabotaged.",
    order: 10000,
  },
  // A side story of the kit's own kind, as Otome's dates are (S/story/canon.ts): summarized, never in the timeline,
  // recalled only for its love interest; otome-forge-beats.regression.ts checks them with memory ready. A Character
  // Story (a `story-` key) joins the timeline instead (checked below).
  {
    id: "route-li-mireille-cd34-2",
    kind: "character-story",
    title: "Mireille's Ledger",
    content: "Mireille showed Ava the forged ledger hidden in the archive.",
    order: 15000,
    audience: [MIR],
  },
  {
    id: "date-1",
    kind: "chat",
    title: "Kai's date",
    content: `On the ${PRIVATE} stairs Kai confessed that he keeps the brass ${PRIVATE} key.`,
    order: 15001,
    audience: [KAI],
  },
];

/** The fake summarizer: a detail echoes its source, a condensing says what it condensed. */
function summarizer(messages: Array<{ content: string }>) {
  const input = JSON.parse(messages.at(-1)!.content);
  if (input.source) return JSON.stringify({ summary: `${input.source.title}: ${input.source.content}` });
  return JSON.stringify({ summary: `CONDENSED ${[...input.timeline].length}` });
}

async function setup(
  connections: Record<string, string> = { narration: "conn-story", compress: "conn-memory" },
  options: Pick<
    FakeRuntimeOptions,
    "replies" | "admissionRun" | "admissionFailures" | "maxContext" | "maxOutputTokens"
  > & {
    sources?: ForgeMemorySource[];
    /** #2571: the story's memory size; none saved is the default. */
    memoryTokens?: number;
    /** #2675: what the memory calls once an upkeep job ends or a summary is edited (the recall index's ensure). */
    afterUpkeep?: (runId: string) => void;
  } = {},
) {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const runtime = createFakeRuntime({
    documents: fake.documents,
    replies: Array.from({ length: 12 }, () => summarizer),
    ...options,
  });
  await store.mutateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
    ...world,
    connections: connections as typeof world.connections,
    ...(options.memoryTokens ? { memoryTokens: options.memoryTokens } : {}),
  }));
  for (const [id, name] of [
    [KAI, "Kai"],
    [MIR, "Mireille"],
  ] as const) {
    await store.mutateDoc(runDocTarget("unit", unitId(RUN, id)), normalizeUnit, (unit) => ({ ...unit, id, name }));
  }
  await store.mutateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    lis: { [KAI]: defaultLiState(), [MIR]: defaultLiState() },
  }));
  // `failReads` makes the next reads of the wrapper fail while later ones (the kit's own) succeed; #2675: `hold` keeps
  // every read waiting until it settles, and `held` says one waits.
  const reads: { fail: number; hold?: Promise<void>; held?: boolean } = { fail: 0 };
  const memory = createOtomeMemory({
    runtime: runtime.runtime,
    store,
    ...(options.afterUpkeep ? { afterUpkeep: options.afterUpkeep } : {}),
    readSources: async () => {
      if (reads.hold) {
        reads.held = true;
        await reads.hold;
      }
      if (reads.fail > 0) {
        reads.fail -= 1;
        throw new Error("the sources could not be read");
      }
      return options.sources ?? SOURCES;
    },
  });
  return { fake, store, memory, reads, ...runtime };
}

/** Waits for the queued maintenance to finish (status leaves `pending`). */
async function settle(memory: OtomeMemory) {
  for (let turn = 0; turn < 2000; turn += 1) {
    const status = await memory.status(RUN);
    if (status.phase !== "pending") return status;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("The memory maintenance never finished");
}

test("a chapter summary records each romantic first once, never asks again for one, and never overwrites it", async () => {
  // First kiss, first time, first confession, null until a chapter's summary reports them, then one sentence sent with
  // that love interest from then on.
  const asked: string[] = [];
  const KISS = 'Kai kissed Ava under the broken telescope in "The Observatory".';
  const summaryWithFirsts = (messages: Array<{ content: string }>) => {
    const input = JSON.parse(messages.at(-1)!.content);
    if (!input.source) return JSON.stringify({ summary: "CONDENSED" });
    asked.push(messages[0]!.content);
    if (input.source.id === "main-1") {
      return JSON.stringify({
        summary: "S1",
        firsts: { Kai: { firstKiss: KISS, firstTime: null, firstConfession: null }, Nobody: { firstKiss: "Who?" } },
      });
    }
    // A later chapter reports Kai's kiss again: the first one stays.
    return JSON.stringify({
      summary: "S2",
      firsts: {
        Kai: { firstKiss: "OVERWRITTEN", firstConfession: 'Kai told Ava he loves her in "The Ledger".' },
        mireille: { firstTime: 'Mireille and Ava spent the night together in "The Ledger".' },
      },
    });
  };
  const { store, memory } = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => summaryWithFirsts),
    sources: [
      SOURCES[0]!,
      { id: "main-2", kind: "chapter", title: "The Ledger", content: "Later that night.", order: 10001 },
    ],
  });
  const FINISHED = "2026-02-14T19:00:00.000Z";
  await store.updateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, "main-1": { completed: FINISHED, applied: [] } as never },
  }));
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const both = (fields: string) =>
    `"Kai":${fields},"Mireille":{"firstKiss":null,"firstTime":null,"firstConfession":null,"wedding":null}`;
  assert.ok(
    asked[0]!.includes(both('{"firstKiss":null,"firstTime":null,"firstConfession":null,"wedding":null}')),
    asked[0],
  );
  assert.ok(
    asked[1]!.includes(both('{"firstTime":null,"firstConfession":null,"wedding":null}')),
    "a recorded first is not asked again",
  );
  const state = (await store.readDoc(stateId(RUN), normalizeState))!;
  assert.deepEqual(
    [KAI, MIR].map((li) => [state.lis[li]!.firstKiss, state.lis[li]!.firstTime, state.lis[li]!.firstConfession]),
    [
      [KISS, null, 'Kai told Ava he loves her in "The Ledger".'],
      [null, 'Mireille and Ava spent the night together in "The Ledger".', null],
    ],
    "set once by name (any case), never overwritten, and someone outside the cast is ignored",
  );
  // Each one is dated on the Love Timeline, once, so the calendar marks it every year as "First kiss with Kai".
  assert.deepEqual(
    state.timeline
      .filter((entry) => entry.kind.startsWith("first-"))
      .map((entry) => [entry.li, entry.kind, entry.text]),
    [
      [KAI, "first-kiss", "First kiss with Kai"],
      [KAI, "first-confession", "First confession with Kai"],
      [MIR, "first-time", "First time with Mireille"],
    ],
    "never a second entry for the kiss a later summary reported again",
  );
  assert.ok(state.lis[KAI]!.firsts.kiss && state.lis[KAI]!.firsts.confession && state.lis[MIR]!.firsts.time);
  // Dated by the day its chapter was finished, not by when its summary ran.
  assert.equal(state.timeline.find((entry) => entry.kind === "first-kiss")!.at, FINISHED);
  const calendar = calendarView((await readRun(store, RUN))!, [], "2026-11-10");
  assert.deepEqual(
    calendar.anniversaries.filter((row) => row.label.startsWith("First")).map((row) => [row.label, row.li]),
    [
      ["First kiss with Kai", KAI],
      ["First confession with Kai", KAI],
      ["First time with Mireille", MIR],
    ],
  );
  // From then on it goes with them wherever their card does; nothing is sent while a first is null.
  const kai = betweenYou({ name: "Kai" }, state.lis[KAI]!);
  assert.ok(kai.includes(`Kai and the protagonist's first kiss has already happened: ${KISS}`), kai);
  assert.ok(kai.includes(`Kai and the protagonist's first confession has already happened: Kai told Ava`), kai);
  const mireille = betweenYou({ name: "Mireille" }, state.lis[MIR]!);
  assert.ok(mireille.includes("Mireille and the protagonist's first time has already happened: Mireille and Ava"));
  assert.doesNotMatch(
    kai + mireille,
    /\(the first time/u,
    "the card reads the short label, never the ask's clarification",
  );
  assert.doesNotMatch(betweenYou({ name: "Kai" }, defaultLiState()), /already happened/u);
  // Once every first is recorded, the summary asks for nothing more.
  const done = { ...state.lis[KAI]!, firstTime: "x", firstKiss: "y", firstConfession: "z", wedding: "w" };
  assert.equal(romanticFirstsAsk([{ id: KAI, name: "Kai" }], { ...state, lis: { [KAI]: done } }), "");
  // A story saved before the firsts reads them as null.
  const old = normalizeState({ lis: { [KAI]: { points: 300, stage: 2 } } });
  assert.deepEqual(
    [old.lis[KAI]!.firstKiss, old.lis[KAI]!.firstTime, old.lis[KAI]!.firstConfession, old.lis[KAI]!.wedding],
    [null, null, null, null],
  );
  assert.equal(old.lis[KAI]!.children, undefined);
});

test("#3227: a wedding or a child the player edits out while the summary is written is not recorded", async () => {
  const sources = [{ ...SOURCES[0]! }];
  const late = (messages: Array<{ content: string }>) => {
    const input = JSON.parse(messages.at(-1)!.content);
    if (!input.source) return JSON.stringify({ summary: "CONDENSED" });
    // The chapter loses the line while the model still answers from the old one.
    sources[0] = { ...sources[0]!, content: "They only shook hands." };
    return JSON.stringify({
      summary: "S",
      firsts: { Kai: { wedding: "Kai and Ava married on the quay." } },
      children: [{ li: "Kai", name: "Mila", line: "Mila was born in the lighthouse." }],
    });
  };
  const { store, memory } = await setup(undefined, { replies: [late], sources });
  await store.updateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, "main-1": { completed: "2026-02-14T19:00:00.000Z", applied: [] } as never },
  }));
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).reason, "source-changed");
  const state = (await store.readDoc(stateId(RUN), normalizeState))!;
  assert.deepEqual([state.lis[KAI]!.wedding, state.lis[KAI]!.children], [null, undefined]);
  assert.deepEqual(state.timeline, []);
});

test("#3227: a chapter summary records the wedding and each child once, dated, and every prompt about them knows", async () => {
  const WED = "Kai and Ava married on the quay.";
  const replies: Record<string, object> = {
    "main-1": {
      firsts: { Kai: { wedding: WED } },
      children: [
        { li: "kai", name: " Mila ", line: "Mila was born in the lighthouse." },
        { li: "Nobody", name: "Who", line: "Someone outside the cast." },
        { li: "Kai", line: "Without a name." },
        "not an entry",
      ],
    },
    "main-2": {
      firsts: { Kai: { wedding: "OVERWRITTEN" } },
      children: [
        { li: "Kai", name: "Mila", line: "OVERWRITTEN" },
        { li: "Kai", name: "Tomas", line: "Kai and Ava adopted Tomas." },
      ],
    },
  };
  const asked = new Map<string, string>();
  const summarize = (messages: Array<{ content: string }>) => {
    const input = JSON.parse(messages.at(-1)!.content);
    if (!input.source) return JSON.stringify({ summary: "CONDENSED" });
    asked.set(input.source.id, messages[0]!.content);
    return JSON.stringify({ summary: "S", ...replies[input.source.id] });
  };
  const { store, memory } = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => summarize),
    sources: [
      SOURCES[0]!,
      { id: "main-2", kind: "chapter", title: "The Ledger", content: "Later that year.", order: 10001 },
    ],
  });
  const FINISHED = "2026-02-14T19:00:00.000Z";
  await store.updateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, "main-1": { completed: FINISHED, applied: [] } as never },
  }));
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.match(asked.get("main-1")!, /Also return "children"[^\n]* Only children the supplied source shows; \[\]/u);
  assert.match(
    asked.get("main-2")!,
    /who are not listed here already; \[\] when there is none\. Their children so far: Kai: Mila\./u,
    "the one recorded is listed, so it is not reported again",
  );
  const state = (await store.readDoc(stateId(RUN), normalizeState))!;
  assert.equal(state.lis[KAI]!.wedding, WED);
  assert.deepEqual(state.lis[KAI]!.children, [
    { name: "Mila", line: "Mila was born in the lighthouse." },
    { name: "Tomas", line: "Kai and Ava adopted Tomas." },
  ]);
  assert.deepEqual([state.lis[MIR]!.wedding, state.lis[MIR]!.children], [null, undefined]);
  const family = state.timeline.filter((entry) => /^(?:first-wedding|child-\d+)$/u.test(entry.kind));
  assert.deepEqual(
    family.map((entry) => [entry.li, entry.kind, entry.text]),
    [
      [KAI, "first-wedding", "Wedding with Kai"],
      [KAI, "child-1", "Mila joined you and Kai"],
      [KAI, "child-2", "Tomas joined you and Kai"],
    ],
  );
  assert.deepEqual([family[0]!.at, family[1]!.at], [FINISHED, FINISHED], "on the day the chapter was finished");
  const calendar = calendarView((await readRun(store, RUN))!, [], "2026-11-10");
  const days = calendar.anniversaries.map((row) => row.label);
  for (const entry of family) assert.ok(days.includes(entry.text), `${entry.text} comes back every year`);
  const kai = betweenYou({ name: "Kai" }, state.lis[KAI]!);
  assert.ok(kai.includes(`Kai and the protagonist's wedding has already happened: ${WED}`), kai);
  assert.ok(
    kai.includes(
      "Kai and the protagonist's children: Mila (Mila was born in the lighthouse.); Tomas (Kai and Ava adopted Tomas.)",
    ),
    kai,
  );
  assert.doesNotMatch(betweenYou({ name: "Mireille" }, state.lis[MIR]!), /wedding|children/u);
});

test("#2673: a chapter summary records promises made, kept and broken, shown only the open ones it may close", async () => {
  // In the romantic firsts' call, after their ask and the children's, in the approved wording.
  const ASK =
    'Also return "promises", shaped exactly like {"made": [{"li": "<love interest\'s name>", "line": "..."}], "kept": ["<id>"], "broken": ["<id>"]}. In "made", put ONE sentence for each promise or plan for later made in the supplied source between a love interest and the protagonist and not yet kept by its end: who promised or planned what. In "kept" and "broken", put the ids of the open promises listed here that the supplied source keeps or breaks; leave a list empty when nothing fits.';
  const PRIVATE_ROUTE = `route-${MIR}-2`;
  // A friend's rank story: its audience is the friend, who is no love interest.
  const FRIEND_STORY = "story-friend-li-kaveh-ef56-2";
  const asked = new Map<string, string>();
  const replies: Record<string, object> = {
    // The unlisted p1 (Mireille's own) and the unknown p99 are ignored; Kai's duplicate and Nobody are not saved.
    "main-1": {
      made: [
        { li: "Kai", line: "Kai promised to show Ava the lighthouse." },
        { li: "kai", line: "Kai promised to show Ava the lighthouse." },
        { li: "Nobody", line: "Who?" },
        { li: "Mireille", line: "Mireille planned a trip to the archive with Ava." },
      ],
      kept: ["p1"],
      broken: ["p99"],
    },
    // Kai's own date sees only his own: p3 is Mireille's, so it stays open.
    "date-2": { made: [{ li: "Kai", line: "Kai planned a picnic on the cliffs." }], kept: ["p2", "p3"], broken: [] },
    "main-2": {
      made: [{ li: "Kai", line: "Kai promised Ava a dance at the festival." }],
      kept: [],
      broken: ["p3", "p4"],
    },
    // A friend's story sees the shared ones, as a main chapter does.
    [FRIEND_STORY]: { made: [], kept: ["p5"], broken: [] },
  };
  const summarize = (messages: Array<{ content: string }>) => {
    const input = JSON.parse(messages.at(-1)!.content);
    if (!input.source) return JSON.stringify({ summary: "CONDENSED" });
    asked.set(input.source.id, messages[0]!.content);
    return JSON.stringify({ summary: `S ${input.source.id}`, promises: replies[input.source.id] });
  };
  const { store, memory } = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => summarize),
    sources: [
      SOURCES[0]!,
      { id: "date-2", kind: "character-story", title: "Kai's date", content: "A walk.", order: 15000, audience: [KAI] },
      { id: "main-2", kind: "chapter", title: "The Ledger", content: "Later that night.", order: 20000 },
      {
        id: FRIEND_STORY,
        kind: "character-story",
        title: "Kaveh's rank story",
        content: "Kaveh and Ava.",
        order: 25000,
        audience: ["li-kaveh-ef56"],
      },
    ],
  });
  await store.updateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    chapters: {
      "main-1": { beatsRead: 3, completed: "2026-02-14T19:00:00.000Z", applied: [] },
      "date-2": { beatsRead: 2, completed: "2026-02-15T19:00:00.000Z", applied: [] },
      "main-2": { beatsRead: 3, completed: "2026-02-16T19:00:00.000Z", applied: [] },
    },
    ledgers: {
      ...state.ledgers,
      promises: [
        {
          id: "p1",
          li: MIR,
          line: "MIR-PRIVATE: Mireille swore to burn the ledger.",
          key: PRIVATE_ROUTE,
          chapter: 0,
          status: "open",
        },
      ],
    },
  }));
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).phase, "ready");

  // Each chapter summary carries the ask after the firsts' ask; a main chapter lists only promises made in one.
  const main1 = asked.get("main-1")!;
  assert.match(
    main1,
    /\nAlso return "firsts", [^\n]+\nAlso return "children", [^\n]+\nAlso return "promises", [^\n]+$/u,
  );
  assert.ok(main1.endsWith(`\n${ASK}`), "nothing listed, no list");
  assert.doesNotMatch(main1, /MIR-PRIVATE/u);
  assert.ok(
    asked.get("date-2")!.endsWith(`${ASK} Open promises: p2 (Kai): Kai promised to show Ava the lighthouse.`),
    "his own date lists all of his open ones and no one else's",
  );
  assert.ok(
    asked
      .get("main-2")!
      .endsWith(`${ASK} Open promises: p3 (Mireille): Mireille planned a trip to the archive with Ava.`),
    "a main chapter never lists a private one: neither Mireille's route's nor Kai's date's",
  );
  assert.ok(
    asked.get(FRIEND_STORY)!.endsWith(`${ASK} Open promises: p5 (Kai): Kai promised Ava a dance at the festival.`),
    "a friend's story lists the shared ones",
  );

  const { promises } = (await store.readDoc(stateId(RUN), normalizeState))!.ledgers;
  assert.deepEqual(promises, [
    {
      id: "p1",
      li: MIR,
      line: "MIR-PRIVATE: Mireille swore to burn the ledger.",
      key: PRIVATE_ROUTE,
      chapter: 0,
      status: "open",
    },
    { id: "p2", li: KAI, line: "Kai promised to show Ava the lighthouse.", key: "main-1", chapter: 1, status: "kept" },
    {
      id: "p3",
      li: MIR,
      line: "Mireille planned a trip to the archive with Ava.",
      key: "main-1",
      chapter: 1,
      status: "broken",
    },
    // Since chapter 1, the main chapter finished before the date was, not the newest.
    { id: "p4", li: KAI, line: "Kai planned a picnic on the cliffs.", key: "date-2", chapter: 1, status: "open" },
    { id: "p5", li: KAI, line: "Kai promised Ava a dance at the festival.", key: "main-2", chapter: 2, status: "kept" },
  ]);

  // A story saved before them reads none; over the bound, the oldest closed one goes before any open one.
  assert.deepEqual(normalizeState({ ledgers: { relationship: [] } }).ledgers.promises, []);
  const row = (n: number, status: "open" | "kept") => ({
    id: `p${n}`,
    li: KAI,
    line: `L${n}`,
    key: "main-1",
    chapter: 1,
    status,
  });
  const full = Array.from({ length: STATE_LIMITS.ledger + 1 }, (_, i) => row(i + 1, i === 1 ? "kept" : "open"));
  const kept = normalizeState({ ledgers: { promises: full } }).ledgers.promises;
  assert.deepEqual([kept.length, kept[0]!.id, kept[1]!.id], [STATE_LIMITS.ledger, "p1", "p3"]);
  const allOpen = normalizeState({ ledgers: { promises: full.map((item) => ({ ...item, status: "open" })) } });
  assert.deepEqual(allOpen.ledgers.promises[0]!.id, "p2");
});

test("#2673: a chapter summary is shown at most the newest eight open promises, and closes only those", async () => {
  const asked: string[] = [];
  const { store, memory } = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (!input.source) return JSON.stringify({ summary: "CONDENSED" });
      asked.push(messages[0]!.content);
      return JSON.stringify({ summary: "S", promises: { made: [], kept: ["p1", "p10"], broken: ["p2", "p3"] } });
    }),
    sources: [{ id: "main-2", kind: "chapter", title: "The Ledger", content: "Later that night.", order: 20000 }],
  });
  const line = (n: number) => `Kai promised Ava the ${n}th lantern.`;
  await store.updateDoc(runDocTarget("state", stateId(RUN)), normalizeState, (state) => ({
    ...state,
    ledgers: {
      ...state.ledgers,
      promises: Array.from({ length: 10 }, (_, i) => ({
        id: `p${i + 1}`,
        li: KAI,
        line: line(i + 1),
        key: "main-1",
        chapter: 1,
        status: "open" as const,
      })),
    },
  }));
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const listed = [3, 4, 5, 6, 7, 8, 9, 10].map((n) => `p${n} (Kai): ${line(n)}`).join("; ");
  assert.ok(asked[0]!.endsWith(`Open promises: ${listed}`), asked[0]);
  const { promises } = (await store.readDoc(stateId(RUN), normalizeState))!.ledgers;
  assert.deepEqual(
    promises.filter((row) => row.status !== "open").map((row) => [row.id, row.status]),
    [
      ["p3", "broken"],
      ["p10", "kept"],
    ],
    "p1 and p2 were not listed, so they stay open",
  );
});

test("a Character Story joins the timeline in story order, private to its love interest; a date never does", async () => {
  // Love interests must know what happened in their Character Stories, and as recalls they were often left out of the
  // 5k.
  const STORY = {
    id: "story-item-mem-0001",
    kind: "character-story" as const,
    title: 'Kai\'s own story chapter "The Brass Key" (private: only the people in its scenes know what happened in it)',
    content: "Kai gave Ava the brass key to the bell tower.",
    order: 10000 + 5000.5,
    audience: [KAI],
  };
  const { fake, memory } = await setup(undefined, { sources: [SOURCES[0]!, SOURCES[1]!, STORY] });
  assert.equal(await memory.maintain({ runId: RUN, debugMode: false }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const saved = fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } };
  const timeline = parseTimeline(saved.overview.content);
  assert.deepEqual(
    timeline.entries.map((entry) => entry.key),
    [JSON.stringify(["chapter", "main-1"]), JSON.stringify(["character-story", STORY.id])],
    "after the main chapter it followed; the date-like side story stays out",
  );
  assert.match(timeline.entries[1]!.title, /private/u, "titled private to him");
  assert.ok(timeline.entries[1]!.text.includes("brass key"));
  // It is the timeline's, so it is no recall any more: his own prompt has it once.
  const recall = await memory.recall({ runId: RUN, job: "narration", cast: [KAI] });
  assert.ok(!(recall.recalls ?? []).some((item) => item.id === STORY.id), "not a recall too");
  const reply = await memory.recall({ runId: RUN, job: "chat", reader: KAI });
  assert.ok(
    !(reply.recalls ?? []).some((item) => item.id === STORY.id),
    "nor in his messages, which carry the timeline",
  );
  // The Home note, Read Him and Read Me carry no timeline: they take it as his newest recall.
  const own = await memory.recall({ runId: RUN, job: "chat", reader: KAI, ownStories: true });
  assert.equal(own.recalls?.at(-1)?.id, STORY.id, "his newest memory, where no timeline goes");
  const hers = await memory.recall({ runId: RUN, job: "chat", reader: MIR, ownStories: true });
  assert.ok(!(hers.recalls ?? []).some((item) => item.id === STORY.id), "and never another love interest's");
});

test("summaries run on the background lane with the summary wording; a private chat never reaches the overview", async () => {
  const { fake, memory, calls, admissions, logs } = await setup();
  assert.equal(await memory.maintain({ runId: RUN, debugMode: true }), true);
  const status = await settle(memory);
  assert.equal(status.phase, "ready");

  // Two detail summaries; each joins the timeline with no call (#2066), and the chat is its own record, so it is never
  // summarized.
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.connectionId === "conn-memory"));
  assert.deepEqual(admissions, [{ connectionId: "conn-memory", mode: { kind: "background" } }]);
  for (const call of calls) {
    const system = call.messages[0]!.content;
    assert.ok(system.includes(SUMMARY_WORDING), "the summary wording");
    assert.ok(system.includes("CONTENT CONTRACT") && system.includes("Heat: SFW"), "the summary contract");
    assert.ok(!system.includes(forgeKnowledgeBoundary), "no knowledge boundary for the summarizer");
    assert.ok(!JSON.stringify(call.messages).includes(PRIVATE), "the private chat reaches no summary prompt");
  }
  const logged = logs.filter((entry) => entry.level === "debugOverride" && entry.override === true);
  assert.deepEqual(new Set(logged.map((entry) => entry.args[0])), new Set(["memory-detail"]));

  const saved = fake.rows.get(memoryId(RUN))!.data as {
    overview: { content: string; sources: Array<[string, string]> };
    records: Array<{ kind: string; content: string }>;
  };
  assert.deepEqual(parseTimeline(saved.overview.content), {
    head: "",
    entries: [
      {
        key: JSON.stringify(["chapter", "main-1"]),
        title: "The Observatory",
        text: `The Observatory: ${SOURCES[0]!.content}`,
      },
    ],
  });
  assert.ok(!saved.overview.content.includes("forged ledger"), "a Character Story is its love interest's own (#2066)");
  assert.ok(!saved.overview.content.includes(PRIVATE));
  assert.ok(saved.overview.sources.every(([key]) => JSON.parse(key)[0] !== "chat"));
  assert.ok(saved.records.some((record) => record.kind === "chat" && record.content.includes(PRIVATE)));
});

/**
 * Filler that estimates to a known size (its made-up words cost about 1.72 estimated tokens each; real prose about
 * 1.35, so 1000 words of a summary are some 1350 tokens).
 */
const filler = (marker: string, words: number) =>
  `${marker} ${Array.from({ length: words }, (_, w) => `tide${w % 89}`).join(" ")}`;

const mainChapters = (count: number): ForgeMemorySource[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `main-${index + 1}`,
    kind: "chapter",
    title: `Night ${index + 1}`,
    content: `NIGHT-${index + 1}: the bell rings.`,
    order: (index + 1) * 10000,
  }));

/** The condensing call's input timeline: its first user message's JSON (a shortening says its length after it). */
const foldedInput = (messages: Array<{ role?: string; content: string }>) =>
  JSON.parse(messages.find((message) => message.role === "user")!.content.split("\n\n")[0]!) as {
    source?: { id: string };
    timeline?: string;
  };
/** A shortening call: a condensed head over its length, sent back alone. */
const shortening = (messages: Array<{ content: string }>) =>
  messages[0]!.content.startsWith("Shorten only the supplied recollection");
/** A repair turn's note (S/generation.ts): the reply before it was refused. */
const repairNote = (messages: Array<{ content: string }>) =>
  messages.at(-1)!.content.startsWith("That reply did not match") ? messages.at(-1)!.content : null;

test("the timeline grows with no call and is condensed only past the story's part of the memory size, all but the newest entries it holds (#2066, 0.34.0, #2571, #2614)", async () => {
  // Six summaries of about 2400 estimated tokens: five (about 12.1k) are within the default size's 13k for the story so
  // far, so nothing is condensed; the sixth takes it past, and all but the newest are. #2614 (strict 65%): a head at its
  // longest (7,256) and three of these (7.2k) would pass 13k, so the newest two are kept whole, not KEPT_ENTRIES.
  const long = (n: number) => filler(`CHAPTER-${n}`, 1400);
  const whole = (count: number) =>
    renderTimeline({
      head: "",
      entries: Array.from({ length: count }, (_, n) => ({ key: `k${n}`, title: `Night ${n + 1}`, text: long(n + 1) })),
    });
  // #2571: the sizes at the default, 20k together, with no leeway past any part; #2614, #2615:
  // the story so far at most 13k, what is recalled by meaning 2k and the small memories 5k.
  assert.deepEqual(memoryBudget(), { summaries: 13_000, recall: 2_000, memories: 5_000, foldWords: 4300 });
  assert.equal(KEPT_ENTRIES, 3, "at most the newest chapter (sent in full) and the two summaries before it");
  const six = Array.from({ length: 6 }, (_, n) => ({ key: `k${n}`, title: `Night ${n + 1}`, text: long(n + 1) }));
  assert.equal(
    keptCount({ head: "", entries: six }, memoryBudget(), savedMeasure),
    2,
    "two beside a head at its longest",
  );
  assert.ok(estimateTextTokens(whole(5)) <= memoryBudget().summaries, "five are within the size");
  assert.ok(estimateTextTokens(whole(6)) > memoryBudget().summaries, "the sixth takes it past");
  let condensed = 0;
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 131_072,
    maxOutputTokens: null,
    sources: mainChapters(6),
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) return JSON.stringify({ summary: long(Number(input.source.id.slice(5))) });
      condensed += 1;
      return JSON.stringify({ summary: `CONDENSED-${condensed}` });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const input = (call: (typeof calls)[number]) => JSON.parse(call.messages.at(-1)!.content);
  const kinds = calls.map((call) => (input(call).source ? "detail" : "timeline"));
  assert.deepEqual(kinds, [...Array.from({ length: 6 }, () => "detail"), "timeline"]);
  for (const [index, call] of calls.entries()) {
    const system = call.messages[0]!.content;
    const detail = kinds[index] === "detail";
    assert.ok(system.includes(SUMMARY_WORDING), "every summary keeps the summary wording");
    // A story's own periods and pregnancies are remembered like anything else that happened.
    assert.doesNotMatch(system, /period or cycle/iu, "no summary is told to leave out a period or cycle");
    assert.equal(system.includes(CHAPTER_SUMMARY_WORDING), detail, "a chapter summary: at most 1000 words, said");
    assert.match(CHAPTER_SUMMARY_WORDING, /at most 1000 words/u);
    assert.match(system, /who visited each important place/u, "keep visits through summary and condensation");
    assert.match(system, /speaker.*reasons, negations, timing and later corrections/u, "preserve attributed claims");
    assert.equal(system.includes(timelineFoldWording(4300)), !detail, "condensing: at most 4300 words, said");
    if (!detail) {
      // The length first, and that it must come back far shorter; what gives way, and what never does.
      assert.ok(system.includes("at most 4300 words"), "a third of the 13k it condenses at, in words");
      assert.ok(system.includes("far shorter than the timeline you are given: never copy it out"));
      assert.ok(system.includes("Compress the oldest parts the most"));
      // Fitting comes first, and details may go; only what matters most is kept.
      assert.ok(system.includes("Fitting the length comes first: to fit, leave details out entirely"));
      assert.ok(system.includes("Keep only what still matters most"));
      assert.doesNotMatch(system, /every big choice|the turns that brought it there/u, "no keep-everything list");
      // Nothing after the limit asks to keep every event, which brought heads back at ~7,400 words.
      assert.doesNotMatch(system, /keep every/iu, "no keep-everything line fights the 4300-word limit");
    }
    assert.equal(system.includes(OVERVIEW_WORDING), !detail, "the condensed part reads as a recollection");
    assert.ok(call.options!.maxTokens! >= 10240, "the word limits are the prompt's; the reply room stays 10240");
  }
  // The condensing folds Nights 1–4, never Nights 5–6, which stay whole after it.
  const folded = input(calls[6]!).timeline as string;
  assert.deepEqual(folded.match(/CHAPTER-\d/gu), ["CHAPTER-1", "CHAPTER-2", "CHAPTER-3", "CHAPTER-4"]);
  const saved = fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } };
  const timeline = parseTimeline(saved.overview.content);
  assert.equal(timeline.head, "CONDENSED-1");
  assert.deepEqual(
    timeline.entries.map((entry) => [entry.title, entry.text.slice(0, 10)]),
    [
      ["Night 5", "CHAPTER-5 "],
      ["Night 6", "CHAPTER-6 "],
    ],
  );
  // The newest chapter goes to the next prompt in full, so its prompt leaves its entry out (#2091): one summary stays.
  const told = renderTimeline(timeline, JSON.stringify(["chapter", "main-6"]));
  assert.ok(!told.includes("CHAPTER-4") && told.includes("CHAPTER-5") && !told.includes("CHAPTER-6"));
  assert.ok(estimateTextTokens(renderTimeline(timeline)) <= memoryBudget().summaries, "within 65% after it");
});

test("condensing folds all but the three newest entries, whatever their kind (0.34.0)", () => {
  const entry = (kind: string, id: string) => ({ key: JSON.stringify([kind, id]), title: id, text: id });
  const main = entry("chapter", "main-12");
  const route = entry("chapter", `route-${KAI}-2`);
  const story = entry("character-story", "story-lamp");
  const side = entry("chapter", `side-${KAI}-2`);
  const later = entry("chapter", "main-13");
  const split = (...entries: ReturnType<typeof entry>[]) => [
    foldedPart({ head: "HEAD", entries }).entries.map((item) => item.text),
    keptPart({ head: "HEAD", entries }).map((item) => item.text),
  ];
  assert.deepEqual(split(main, route, story, side, later), [
    [main.text, route.text],
    [story.text, side.text, later.text],
  ]);
  assert.deepEqual(split(route, main, story, side), [[route.text], [main.text, story.text, side.text]]);
  assert.deepEqual(split(main, story, route), [[], [main.text, story.text, route.text]], "three are never condensed");
  assert.deepEqual(split(main), [[], [main.text]], "a lone entry is never condensed");
});

test("a small memory model condenses the timeline in pieces it can hold, each with its whole reply room (#2066)", async () => {
  // A 16k compress model: about 5500 tokens of prompt fit beside a 10240-token reply. Eight summaries of about 1700
  // tokens each take the timeline past 13k; the first five are condensed a few at a time, oldest first.
  const summary = (n: number) => filler(`CHAPTER-${n}`, 1000);
  let condensed = 0;
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 16_384,
    maxOutputTokens: null,
    sources: mainChapters(8),
    replies: Array.from({ length: 20 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) return JSON.stringify({ summary: summary(Number(input.source.id.slice(5))) });
      condensed += 1;
      return JSON.stringify({ summary: `CONDENSED-${condensed}` });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready", "condensed, never failed");
  const pieces = calls
    .map((call) => JSON.parse(call.messages.at(-1)!.content).timeline as string | undefined)
    .filter((timeline): timeline is string => timeline !== undefined);
  assert.ok(pieces.length > 1, `more than one call: ${pieces.length}`);
  for (const call of calls) assert.ok(call.options!.maxTokens! >= 10240, "every call keeps its whole reply room");
  // Oldest first, each piece folding the head the one before wrote; Nights 6–8 are never condensed.
  const order = pieces.map((piece) => (piece.match(/CHAPTER-\d/gu) ?? []).join(","));
  assert.deepEqual(order.join(",").split(",").filter(Boolean), [
    "CHAPTER-1",
    "CHAPTER-2",
    "CHAPTER-3",
    "CHAPTER-4",
    "CHAPTER-5",
  ]);
  for (const [index, piece] of pieces.entries()) {
    if (index) assert.ok(piece.startsWith(`CONDENSED-${index}`), "the head the piece before wrote comes first");
  }
  const timeline = parseTimeline(
    (fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content,
  );
  assert.equal(timeline.head, `CONDENSED-${pieces.length}`);
  assert.deepEqual(
    timeline.entries.map((entry) => entry.title),
    ["Night 6", "Night 7", "Night 8"],
  );
});

test("condensing the timeline has room for its 5000 words and a thinking model's reasoning, unlike a chapter summary", async () => {
  // Claude Opus 5.5 was cut off on every condensing call ("the reply was cut") with a chapter summary's 10240 tokens.
  const summary = (n: number) => filler(`CHAPTER-${n}`, 1150);
  const { memory, calls } = await setup(undefined, {
    maxContext: 1_000_000,
    maxOutputTokens: null,
    sources: mainChapters(8),
    replies: Array.from({ length: 20 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) return JSON.stringify({ summary: summary(Number(input.source.id.slice(5))) });
      return JSON.stringify({ summary: "CONDENSED" });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready", "condensed, never failed");
  const condensing = calls.filter((call) => JSON.parse(call.messages.at(-1)!.content).timeline !== undefined);
  const summaries = calls.filter((call) => JSON.parse(call.messages.at(-1)!.content).source !== undefined);
  assert.equal(condensing.length, 1, "a large model condenses in one call");
  assert.ok(condensing[0]!.options!.maxTokens! >= 24_576 + 16_000, `it may write ${condensing[0]!.options!.maxTokens}`);
  for (const call of summaries)
    assert.ok(call.options!.maxTokens! < 24_576 + 16_000, "chapter summaries keep their room");
});

test("a condensed head over its length goes back alone, told how many words to cut, and a date's fold condenses nothing (0.34.2)", async () => {
  // A real story's condensing came back about 13,000 words, nearly the whole timeline copied, and four chapters at its
  // end were gone; nothing checked it. Sending the whole timeline again with the long reply was copied out a
  // second time; now the long head goes back alone, with its length and the words to cut, and the shorter one is kept.
  // Then a date is folded in: it adds no summary, so nothing is condensed. #2614 (strict 65%): with summaries of about
  // 5,200 tokens, the third already takes the story so far past 13k and only one more beside a head at its longest
  // fits, so Night 3 is the one kept whole, and Night 4 is appended after it.
  const sources: ForgeMemorySource[] = [
    ...mainChapters(4),
    {
      id: "date-1",
      kind: "character-story",
      title: "Kai's date",
      content: "DATE: tea.",
      order: 45000,
      audience: [KAI],
    },
  ];
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 131_072,
    maxOutputTokens: null,
    sources,
    replies: Array.from({ length: 12 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: filler(`SUMMARY-${input.source.id}`, 3000) });
      return JSON.stringify({ summary: shortening(messages) ? "SHORT-HEAD" : filler("LONG-HEAD", 7000) });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const kinds = calls.map((call) => (foldedInput(call.messages).source ? "detail" : "timeline"));
  assert.deepEqual(kinds, ["detail", "detail", "detail", "detail", "detail", "timeline", "timeline"]);
  assert.ok(!calls.some((call) => repairNote(call.messages)), "no repair turn sends the whole timeline again");
  const shorten = calls[6]!.messages;
  assert.ok(shortening(shorten));
  assert.equal(foldedInput(shorten).timeline, filler("LONG-HEAD", 7000), "the long head alone");
  assert.ok(!JSON.stringify(shorten).includes("SUMMARY-main-"), "none of the chapters it was condensed from");
  assert.ok(shorten[0]!.content.includes("leave details out entirely"), "a shortening may drop details too (0.34.4)");
  const [, words, cut] = shorten[0]!.content.match(
    /It is about (\d+) words\. Rewrite it in at most 4300 words: cut at least (\d+) words\./u,
  )!;
  assert.equal(Number(cut), Number(words) - 4300, "the words it is over");
  assert.ok(shorten.at(-1)!.content.endsWith(`cut at least ${cut} words.`), "said again after it");
  const timeline = parseTimeline(
    (fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content,
  );
  assert.equal(timeline.head, "SHORT-HEAD", "the long one is never saved");
  assert.deepEqual(
    timeline.entries.map((entry) => entry.title),
    ["Night 3", "Night 4"],
  );
  // Another maintenance owes nothing: no call at all.
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(calls.length, 7);
});

test("a condensed head still over its length after three shortenings fails with Otome's own words, and nothing of it is saved (0.34.2)", async () => {
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 131_072,
    maxOutputTokens: null,
    sources: mainChapters(4),
    replies: Array.from({ length: 12 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: filler(`SUMMARY-${input.source.id}`, 3000) });
      return JSON.stringify({ summary: filler("LONG-HEAD", 7000) });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  const failed = await settle(memory);
  assert.deepEqual([failed.phase, failed.retryable, failed.reason], ["error", true, "timeline-too-long"]);
  assert.match(
    failed.message!,
    /^The Memory connection's model condensed the story's timeline and shortened it 3 times, but it still came back at about [\d,]+ words, past the 4,300 it may keep, so nothing was saved\./u,
  );
  const timelineCalls = calls.filter((call) => !foldedInput(call.messages).source);
  assert.deepEqual(
    timelineCalls.map((call) => shortening(call.messages)),
    [false, true, true, true],
    "the condensing and three shortenings",
  );
  const content = (fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content;
  assert.ok(!content.includes("LONG-HEAD"), "the long head is never saved");
  // #2614: the third chapter (of about 5,200 tokens each) already takes it past 13k, with only one kept whole.
  assert.deepEqual(
    parseTimeline(content).entries.map((entry) => entry.title),
    ["Night 1", "Night 2"],
    "the timeline stays as it was before the chapter that took it past",
  );
});

test("a Retry after a failed shortening goes on from its last reply, with no second condensing (0.34.3)", async () => {
  // A Retry seemed to start the whole process again. Its condensing and three shortenings ran from the start each time,
  // about nine minutes a call on their model. Now it shortens the last reply again.
  let round = 0;
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 131_072,
    maxOutputTokens: null,
    sources: mainChapters(4),
    replies: Array.from({ length: 16 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: filler(`SUMMARY-${input.source.id}`, 3000) });
      if (!shortening(messages)) return JSON.stringify({ summary: filler("CONDENSED", 7000) });
      round += 1;
      // Each shortening cuts a little; the fourth, the first of the Retry, gets under the limit.
      return JSON.stringify({ summary: round < 4 ? filler(`SHORTER-${round}`, 7000 - round) : "SHORT-ENOUGH" });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).reason, "timeline-too-long");
  const before = calls.length;
  assert.equal(await memory.maintain({ runId: RUN, retry: true }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const retried = calls.slice(before);
  assert.deepEqual(
    retried.map((call) =>
      foldedInput(call.messages).source ? "detail" : shortening(call.messages) ? "shorten" : "condense",
    ),
    ["shorten"],
    "nothing summarized or condensed again: one shortening",
  );
  assert.equal(foldedInput(retried[0]!.messages).timeline, filler("SHORTER-3", 6997), "from the last reply");
  const content = (fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content;
  assert.equal(parseTimeline(content).head, "SHORT-ENOUGH");
});

test("while a rebuild runs, prompts read the earlier timeline and what it covered, never the half-rebuilt one (0.34.2)", () => {
  // A 94-chapter story's half-rebuilt timeline covered six chapters, so every later one went in as its own summary and
  // a chapter plan reached 168,875 tokens. The rule: the earlier timeline until the new one is ready.
  const key = (n: number) => JSON.stringify(["chapter", `main-${n}`]);
  const earlier = {
    content: serializeTimeline({ head: "EARLIER HEAD", entries: [{ key: key(4), title: "Night 4", text: "N4" }] }),
    sources: [1, 2, 3, 4].map((n) => [key(n), "f"]),
  };
  const half = {
    content: serializeTimeline({ head: "", entries: [{ key: key(1), title: "Night 1", text: "HALF" }] }),
    sources: [[key(1), "f"]],
  };
  // Before the rebuild's first fold (the overview of an earlier form), and during it (the earlier one kept beside).
  for (const data of [
    { overview: earlier, overviewStyle: 4 },
    { overview: half, overviewStyle: OVERVIEW_STYLE, legacyOverview: earlier, status: { phase: "pending" } },
  ]) {
    const saved = savedStory(data);
    assert.equal(saved.rebuilding, true, "a chapter's saved context is still not replaced meanwhile");
    assert.equal(parseTimeline(saved.timeline).head, "EARLIER HEAD");
    assert.deepEqual([...saved.covered], [1, 2, 3, 4].map(key), "no chapter it covered goes in by itself");
  }
  // An earlier one with no text leaves the half-rebuilt one in use; once ready, the new one alone.
  const empty = savedStory({ overview: half, overviewStyle: OVERVIEW_STYLE, legacyOverview: { content: "" } });
  assert.equal(parseTimeline(empty.timeline).entries[0]!.text, "HALF");
  const ready = savedStory({ overview: half, overviewStyle: OVERVIEW_STYLE });
  assert.deepEqual([ready.rebuilding, [...ready.covered]], [false, [key(1)]]);
});

test("a memory model that reports no context size writes every summary whole and condenses in one call", async () => {
  // Memory sends its requests as they are, the summary prompt and the chapter. Before, the kit waited for configuration
  // and never wrote a summary. Night 1 is far longer than any context the fake has;
  // eight summaries of about 1700 tokens take the timeline past 13k, as on the small model above.
  const summary = (n: number) => filler(`CHAPTER-${n}`, 1000);
  const chapters = mainChapters(8);
  chapters[0] = { ...chapters[0]!, content: filler("NIGHT-1", 60_000) };
  let condensed = 0;
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: null,
    maxOutputTokens: null,
    sources: chapters,
    replies: Array.from({ length: 20 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) return JSON.stringify({ summary: summary(Number(input.source.id.slice(5))) });
      condensed += 1;
      return JSON.stringify({ summary: `CONDENSED-${condensed}` });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const inputs = calls.map((call) => JSON.parse(call.messages.at(-1)!.content));
  assert.deepEqual(
    inputs.map((input) => (input.source ? input.source.id : "timeline")),
    [...chapters.map((chapter) => chapter.id), "timeline"],
    "each chapter in one call, then one condensing",
  );
  const night1 = inputs[0]!.source;
  assert.ok(estimateTextTokens(night1.content) > 60_000, "Night 1 went whole");
  assert.deepEqual(night1.range, { from: 0, to: night1.range.total, total: night1.range.total });
  const folded = (inputs.at(-1)!.timeline as string).match(/CHAPTER-\d/gu);
  assert.deepEqual(
    folded,
    [1, 2, 3, 4, 5].map((n) => `CHAPTER-${n}`),
    "all but Nights 6–8 in the one call",
  );
  const timeline = parseTimeline(
    (fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content,
  );
  assert.deepEqual(
    [timeline.head, timeline.entries.map((entry) => entry.title)],
    ["CONDENSED-1", ["Night 6", "Night 7", "Night 8"]],
  );
});

test("a status the earlier context gate saved never waits for setup: it reads as behind, or ready with nothing owed", async () => {
  // A ready memory the gate saved with a reader it knew no context for (the chat job on an on-device model, say): the
  // kit read it as waiting for setup, and with nothing owed no upkeep ever wrote it again.
  const done = await setup();
  assert.equal(await done.memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(done.memory)).phase, "ready");
  const row = done.fake.rows.get(memoryId(RUN))!;
  const data = row.data as { status: object };
  done.fake.rows.set(row.id, { ...row, data: { ...data, status: { ...data.status, unknownReaders: ["chat"] } } });
  const ready = await done.memory.status(RUN);
  assert.deepEqual([ready.phase, ready.reason, "unknownReaders" in ready], ["ready", undefined, false]);

  const { fake, store, memory, calls } = await setup();
  await fake.documents.create({
    ...runDocTarget("memory", memoryId(RUN)),
    packageId: "otome-forge",
    description: "",
    data: {
      version: 1,
      records: [],
      work: [],
      overview: null,
      status: { phase: "context-unknown", retryable: false, reason: "configure-context", operationId: "op-gate" },
    },
    createdAt: "2026-11-03T08:00:00.000Z",
    updatedAt: "2026-11-03T08:00:00.000Z",
  });
  assert.deepEqual((({ phase, retryable }) => ({ phase, retryable }))(await memory.status(RUN)), {
    phase: "stale",
    retryable: true,
  });
  await recallText({ store, memory }, RUN, { job: "narration", cast: [KAI] });
  for (let turn = 0; turn < 2000 && calls.length < 2; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await settle(memory)).phase, "ready", "queued by the prompt, with no Retry");
  assert.equal(calls.length, 2, "both chapters summarized");
});

test("a newcomer kept out of the cast after a failed arc plan is named in no summary's content contract", async () => {
  const { store, memory, calls } = await setup();
  // As a failed or cancelled arc plan leaves them (S/story/introduce.ts removeLoveInterest): a unit, not in state.lis.
  const wren = "li-wren-ef56";
  await store.mutateDoc(runDocTarget("unit", unitId(RUN, wren)), normalizeUnit, (unit) => ({
    ...unit,
    id: wren,
    name: "Wren",
  }));
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.ok(calls.length > 0);
  for (const call of calls) {
    const system = call.messages[0]!.content;
    assert.ok(system.includes("Kai, Mireille are adults"), "the cast is named");
    assert.ok(!system.includes("Wren"), "and nobody the story never introduced");
  }
});

test("an overview saved before the timeline is folded again from the records in the background, once", async () => {
  const { fake, store, memory, calls } = await setup();
  const [main, route, chat] = SOURCES as [ForgeMemorySource, ForgeMemorySource, ForgeMemorySource];
  const MAIN = "SUMMARY: the great telescope was sabotaged.";
  const ROUTE = "SUMMARY: the forged ledger in the archive.";
  const rangeOf = (text: string) => ({ from: 0, to: [...text].length, total: [...text].length });
  const record = (source: ForgeMemorySource, content: string) => ({
    id: source.id,
    kind: source.kind,
    title: source.title,
    order: source.order,
    key: JSON.stringify([source.kind, source.id]),
    fingerprint: `fp-${source.id}`,
    content,
  });
  // As 0.6.18 saved it: every record summarized, an overview over the shared ones that reads like notes, memory ready.
  const old = {
    version: 1,
    records: [record(main, MAIN), record(route, ROUTE), record(chat, chat.content)],
    work: [],
    overview: {
      content: "**Persona:** OLD-OVERVIEW Ava, a stargazer.\n**Choices:**\n- She trusted Mireille.",
      sources: [
        [JSON.stringify(["chapter", main.id]), `fp-${main.id}`],
        [JSON.stringify(["character-story", route.id]), `fp-${route.id}`],
      ],
    },
    status: { phase: "ready", retryable: false, operationId: "op-0.6.18" },
  };
  await fake.documents.create({
    ...runDocTarget("memory", memoryId(RUN)),
    packageId: "otome-forge",
    description: "",
    data: structuredClone(old),
    createdAt: "2026-11-02T08:00:00.000Z",
    updatedAt: "2026-11-02T08:00:00.000Z",
  });
  const saved = () =>
    fake.rows.get(memoryId(RUN))!.data as typeof old & { overviewStyle?: number; overview: { content: string } };

  // Until it is rebuilt, recall leaves the old overview out and sends the saved summaries beside the chapter instead.
  const before = await memory.recall({ runId: RUN, job: "narration", cast: [MIR] });
  assert.equal(before.status.phase, "ready");
  assert.equal(before.overview, "");
  assert.equal(before.lagging, true, "the rebuild is owed, so recall queues it");
  assert.ok(!before.text.includes("OLD-OVERVIEW"));
  // What a story prompt reads meanwhile (S/story/canon.ts): the earlier overview and what it covered, and every saved
  // summary.
  const read = savedStory(saved());
  assert.equal(read.timeline, old.overview.content);
  assert.deepEqual(
    [...read.covered],
    old.overview.sources.map(([key]) => key),
  );
  assert.deepEqual(
    [main, route].map((source) => read.summaries.get(JSON.stringify([source.kind, source.id]))),
    [MAIN, ROUTE],
  );
  // The story's own recall queues it, with no Retry.
  await recallText({ store, memory }, RUN, { job: "narration", cast: [MIR] });
  for (let turn = 0; turn < 2000 && saved().overviewStyle !== OVERVIEW_STYLE; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal((await settle(memory)).phase, "ready");

  // #2066: rebuilt from the saved summaries alone, with no model call at all: nothing is summarized again, the old
  // overview is never read, and the Character Story stays out of the timeline.
  assert.equal(calls.length, 0, "no call: the saved summaries are the timeline");
  assert.deepEqual(saved().records, old.records, "records and detail summaries are kept as they were");
  assert.equal(saved().overviewStyle, OVERVIEW_STYLE, "the new overview carries its form");
  assert.equal("legacyOverview" in saved(), false, "the earlier overview is let go once the rebuild is ready");
  assert.equal(savedStory(saved()).rebuilding, false);
  assert.deepEqual(parseTimeline(saved().overview.content), {
    head: "",
    entries: [{ key: JSON.stringify(["chapter", main.id]), title: main.title, text: MAIN }],
  });
  assert.ok(!saved().overview.content.includes("OLD-OVERVIEW"), "the old overview is never folded in");
  assert.equal(rangeOf(MAIN).total, [...MAIN].length);
  const after = await memory.recall({ runId: RUN, job: "narration", cast: [MIR] });
  assert.equal(after.overview, saved().overview.content);
  assert.equal(after.lagging, false);
  assert.deepEqual(
    after.recalls?.map((item) => [item.id, item.content]),
    [[route.id, ROUTE]],
    "her Character Story comes back to her as a small memory, by its saved summary",
  );

  // Nothing is owed any more: another maintenance folds nothing, and the overview stays.
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(calls.length, 0, "no second rebuild");
  assert.equal(saved().overview.content, after.overview);
});

test("while the rebuild has not folded anything yet, What happened so far… keeps the earlier overview, tidied", async () => {
  // Every summary call fails, so the rebuild never writes a new overview.
  const { fake, memory } = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => new Error("the summary model is down")),
  });
  const [main] = SOURCES as [ForgeMemorySource];
  const MAIN = "SUMMARY: the great telescope was sabotaged.";
  await fake.documents.create({
    ...runDocTarget("memory", memoryId(RUN)),
    packageId: "otome-forge",
    description: "",
    data: {
      version: 1,
      records: [
        {
          id: main.id,
          kind: main.kind,
          title: main.title,
          order: main.order,
          key: JSON.stringify([main.kind, main.id]),
          fingerprint: `fp-${main.id}`,
          content: MAIN,
        },
      ],
      work: [],
      overview: {
        content: "**Choices:**\nShe trusted **Mireille** with the key.",
        sources: [[JSON.stringify(["chapter", main.id]), `fp-${main.id}`]],
      },
      status: { phase: "ready", retryable: false, operationId: "op-0.6.18" },
    },
    createdAt: "2026-11-02T08:00:00.000Z",
    updatedAt: "2026-11-02T08:00:00.000Z",
  });
  await memory.maintain({ runId: RUN });
  const status = await settle(memory);
  assert.notEqual(status.phase, "ready", "the fold failed");
  const stored = fake.rows.get(memoryId(RUN))!.data;
  assert.equal((stored as { overviewStyle?: number }).overviewStyle, undefined, "nothing new was written");
  assert.deepEqual(overviewParagraphs(stored), ["She trusted Mireille with the key."], "the earlier one still shows");
});

test("What happened so far… reads as prose: no bold label line or markdown emphasis, every sentence kept", () => {
  const content = [
    "**Choices:**",
    "- **Ava chose** to stay at the observatory with __Kai__.",
    "__Persona__:",
    "She *never* told Mireille about the _forged_ ledger; ***that*** night was hers.",
    "**She left the pier before dawn.**",
    "2 * 3 lanterns, and the snake_case_label on the crate, stay as written.",
    "**Choices:** she kept the brass key.",
  ].join("\n");
  assert.deepEqual(overviewParagraphs({ overview: { content } }), [
    "Ava chose to stay at the observatory with Kai.",
    "She never told Mireille about the forged ledger; that night was hers.",
    "She left the pier before dawn.",
    "2 * 3 lanterns, and the snake_case_label on the crate, stay as written.",
    "Choices: she kept the brass key.",
  ]);
});

test("a private chat is recalled only for its own love interest, or a scene he is in", async () => {
  const { memory } = await setup();
  await memory.maintain({ runId: RUN });
  await settle(memory);
  const recall = (who: { cast?: string[]; reader?: string }) =>
    memory.recall({ runId: RUN, job: "narration", query: { cues: [`the brass ${PRIVATE} key Kai keeps`] }, ...who });

  for (const [who, sees] of [
    [{ cast: [KAI] }, true],
    [{ cast: [MIR, KAI] }, true],
    [{ reader: KAI }, true],
    [{ cast: [MIR] }, false],
    [{ cast: [] }, false],
    [{ reader: MIR }, false],
    [{}, false],
  ] as const) {
    const result = await recall(who);
    assert.equal(result.status.phase, "ready", JSON.stringify(who));
    const recalled = (result.recalls ?? []).map((item) => item.content).join("\n");
    assert.equal(recalled.includes(PRIVATE), sees, JSON.stringify(who));
    assert.ok(!result.overview.includes(PRIVATE), "never in the overview");
    // The story's chapters are the caller's to send (S/story/canon.ts): no recent canon, and never a ranked detail.
    assert.equal("recent" in result, false);
    assert.ok(result.details.every((detail) => detail.id !== "main-1"));
  }
});

test("the recalls are the newest small memories within their quarter of the memory size, the oldest left out (#2066, #2571)", async () => {
  // Twelve of Kai's closed conversations of about 600 tokens each, oldest first, one of Mireille's, newest of all, and
  // one of his far too long to ever fit, newer than his twelve.
  const talk = (n: number) => `TALK-${n} ${Array.from({ length: 300 }, (_, w) => `lamp${(n + w) % 83}`).join(" ")}`;
  const sources: ForgeMemorySource[] = [
    ...Array.from({ length: 12 }, (_, n): ForgeMemorySource => ({
      id: `phone-${n}`,
      kind: "chat",
      title: `Kai's talk ${n}`,
      content: talk(n),
      order: 10000 + n,
      audience: [KAI],
    })),
    { id: "phone-mir", kind: "chat", title: "Mireille's talk", content: "TALK-MIR", order: 20000, audience: [MIR] },
    {
      id: "phone-huge",
      kind: "chat",
      title: "Kai's long talk",
      content: filler("TALK-HUGE", 4000),
      order: 15000,
      audience: [KAI],
    },
  ];
  const { memory, calls } = await setup(undefined, { sources });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(calls.length, 0, "a conversation is its own record");
  const { recalls = [] } = await memory.recall({ runId: RUN, job: "chat", reader: KAI });
  assert.ok(!recalls.some((item) => item.id === "phone-huge"), "one that could never fit is passed over");
  const kept = recalls.map((item) => Number(item.id.slice(6)));
  assert.ok(kept.length > 3 && kept.length < 12, `some, never all: ${kept}`);
  assert.deepEqual(
    kept,
    Array.from({ length: kept.length }, (_, n) => 12 - kept.length + n),
    "the newest, in order",
  );
  // Counted as the prompt shows them (S/story/canon.ts renderMemory), each title with where it falls (#2571).
  // #2571: the pool holds at most the run's quarter of the memory size, 5000 tokens at the default, with no leeway past
  // it (it was 5000 and 1k of leeway).
  const shownAs = (title: string, content: string) => `\n\n# Recalled memory: ${title}\n${content}`;
  const shown = recalls.map((item) => shownAs(item.title, item.content)).join("");
  const limit = memoryBudget().memories;
  assert.equal(limit, 5000);
  assert.ok(estimateTextTokens(shown) <= limit, `${estimateTextTokens(shown)} tokens`);
  const older = kept[0]! - 1;
  assert.ok(
    estimateTextTokens(shown + shownAs(`[After chapter 1] Kai's talk ${older}`, talk(older))) > limit,
    "the room is used before the oldest are left out",
  );
  assert.deepEqual(
    recalls.map((item) => item.title),
    kept.map((n) => `[After chapter 1] Kai's talk ${n}`),
    "each says where it falls, and the pool counts those words",
  );
  assert.ok(!recalls.some((item) => item.content.includes("TALK-MIR")), "never another love interest's");

  // What the caller lists in full (P17's newest conversations) is never recalled again, so older ones take its room.
  const listed = await memory.recall({ runId: RUN, job: "chat", reader: KAI, listed: ["phone-11", "phone-10"] });
  const without = (listed.recalls ?? []).map((item) => Number(item.id.slice(6)));
  assert.ok(!without.includes(11) && !without.includes(10), `${without}`);
  assert.equal(without.at(-1), 9);
  assert.ok(Math.min(...without) < Math.min(...kept), "older ones take the listed ones' room");
});

test("#2571, #2614, #2615: a memory size is 65% the story so far, 10% what is recalled by meaning and 25% small memories, at every size", () => {
  // 65 / 10 / 25 in every prompt (three quarters and one quarter before).
  assert.deepEqual(memoryBudget(10_000), { summaries: 6_500, recall: 1_000, memories: 2_500, foldWords: 2_200 });
  assert.deepEqual(memoryBudget(20_000), { summaries: 13_000, recall: 2_000, memories: 5_000, foldWords: 4_300 });
  assert.deepEqual(memoryBudget(30_000), { summaries: 19_500, recall: 3_000, memories: 7_500, foldWords: 6_500 });
  assert.deepEqual(memoryBudget(), memoryBudget(MEMORY_TOKENS_DEFAULT), "no size saved is the default");
  assert.equal(MEMORY_TOKENS_DEFAULT, 20_000);
  for (const tokens of [10_000, 15_000, 20_000, 25_000, 30_000]) {
    const { summaries, recall, memories, foldWords } = memoryBudget(tokens);
    assert.equal(summaries + recall + memories, tokens, "the three parts are the whole size");
    assert.deepEqual([summaries, recall, memories], [tokens * 0.65, tokens * 0.1, tokens * 0.25]);
    assert.equal(foldWords % 100, 0, "a round number of words for the prompt");
  }
  // Only whole steps between the two ends are sizes.
  assert.deepEqual(
    [5_000, 10_000, 12_500, 15_000, 20_000, 20_000.5, 25_000, 30_000, 35_000, "20000", null].map(isMemoryTokens),
    [false, true, false, true, true, false, true, true, false, false, false],
  );
  // A stored world keeps one of the five; anything else reads as none saved, so the story has the default.
  assert.equal(normalizeWorld({ memoryTokens: 10_000 }).memoryTokens, 10_000);
  assert.equal(normalizeWorld({ memoryTokens: 12_345 }).memoryTokens, undefined);
  assert.equal(normalizeWorld({}).memoryTokens, undefined);
  // A condensing call's reply room: the floor up to the default's head, more for a longer one.
  assert.deepEqual([2_200, 4_300, 6_500].map(timelineOutputTokens), [24_576, 24_576, 31_850]);
});

/** What a run's timeline calls were and what it saved, once its upkeep is done. */
async function condensedAt(
  memoryTokens: number | undefined,
  chapters: number,
  summary: (n: number) => string,
  head = "CONDENSED",
  maxContext = 1_000_000,
) {
  const t = await setup(undefined, {
    maxContext,
    maxOutputTokens: null,
    sources: mainChapters(chapters),
    memoryTokens,
    replies: Array.from({ length: 40 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: summary(Number(input.source.id.slice(5))) });
      return JSON.stringify({ summary: shortening(messages) ? "SHORT-HEAD" : head });
    }),
  });
  assert.equal(await t.memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(t.memory)).phase, "ready");
  const timelineCalls = t.calls.filter((call) => !foldedInput(call.messages).source);
  const saved = parseTimeline(
    (t.fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content,
  );
  return { ...t, timelineCalls, saved, titles: saved.entries.map((entry) => entry.title) };
}

test("#2571: the timeline is condensed at the run's own size, its head asked for, checked and given room by that size", async () => {
  // Six summaries of about 1210 tokens, near a chapter's longest (7.3k together): past the smallest size's 6.5k for the
  // story so far, well within the default's 13k. The same story is left whole at 20,000 and condensed at 10,000, where
  // (#2614, strict 65%) a head at its longest (3,713) and three of them would pass 6.5k, so two stay whole.
  const short = (n: number) => filler(`CHAPTER-${n}`, 700);
  const whole = estimateTextTokens(
    renderTimeline({
      head: "",
      entries: [1, 2, 3, 4, 5, 6].map((n) => ({ key: `k${n}`, title: `Night ${n}`, text: short(n) })),
    }),
  );
  assert.ok(whole > memoryBudget(10_000).summaries && whole < memoryBudget().summaries, `${whole} tokens`);
  const atDefault = await condensedAt(undefined, 6, short);
  assert.equal(atDefault.timelineCalls.length, 0, "within the default size: appended, never condensed");
  assert.equal(atDefault.titles.length, 6);
  const small = await condensedAt(10_000, 6, short);
  assert.equal(small.timelineCalls.length, 1, "past the smallest size: condensed");
  assert.deepEqual([small.saved.head, small.titles], ["CONDENSED", ["Night 5", "Night 6"]]);
  const asked = small.timelineCalls[0]!.messages[0]!.content;
  assert.ok(asked.includes(timelineFoldWording(2200)), "its head is asked for at the size's own length");
  assert.ok(asked.includes("at most 2200 words") && asked.includes("never go past 2200 words"), asked.slice(0, 400));
  assert.ok(!asked.includes("4300 words"), "never the default's");

  // The largest size: six summaries of 2700 tokens (16.1k), which the default condenses, stay whole within its 19.5k;
  // eight (21.5k) are condensed, the head asked for at 6500 words and its reply given the room a longer head needs.
  const long = (n: number) => filler(`CHAPTER-${n}`, 1560);
  assert.equal((await condensedAt(undefined, 6, long)).timelineCalls.length, 1, "the default condenses these");
  const large = await condensedAt(30_000, 6, long);
  assert.equal(large.timelineCalls.length, 0, "the largest size keeps them whole");
  const larger = await condensedAt(30_000, 8, long);
  assert.equal(larger.timelineCalls.length, 1);
  assert.ok(larger.timelineCalls[0]!.messages[0]!.content.includes(timelineFoldWording(6500)));
  assert.deepEqual(larger.titles, ["Night 6", "Night 7", "Night 8"]);
  assert.ok(
    larger.timelineCalls[0]!.options!.maxTokens! >= 31_850 + 16_000,
    `a 6500-word head may write ${larger.timelineCalls[0]!.options!.maxTokens}`,
  );
  assert.ok(small.timelineCalls[0]!.options!.maxTokens! < 31_850 + 16_000, "a shorter head keeps the floor");

  // The length check follows the size too. A head of about 6900 tokens is kept at the default (4300 words and a
  // quarter, 7256 tokens at most) and goes back to be shortened at the smallest size (3713 at most), told its limit.
  const head = filler("LONG-HEAD", 4000);
  // Six summaries of about 2400 tokens, condensed once at the default, at the sixth.
  const kept = await condensedAt(undefined, 6, (n) => filler(`CHAPTER-${n}`, 1400), head);
  assert.deepEqual([kept.timelineCalls.length, kept.saved.head], [1, head], "within the default's length: kept");
  const cut = await condensedAt(10_000, 6, short, head);
  assert.deepEqual(
    cut.timelineCalls.map((call) => shortening(call.messages)),
    [false, true],
    "over the smallest size's length: sent back once",
  );
  const [, words, over] = cut.timelineCalls[1]!.messages[0]!.content.match(
    /It is about (\d+) words\. Rewrite it in at most 2200 words: cut at least (\d+) words\./u,
  )!;
  assert.equal(Number(over), Number(words) - 2200, "the words it is over its own limit");
  assert.equal(cut.saved.head, "SHORT-HEAD");
});

test("#2571: the recall pool fills to the run's own quarter, read again on each recall", async () => {
  // Sixteen of Kai's closed conversations of about 600 tokens each: more than the largest size's 7.5k holds.
  const talk = (n: number) => `TALK-${n} ${Array.from({ length: 300 }, (_, w) => `lamp${(n + w) % 83}`).join(" ")}`;
  const sources: ForgeMemorySource[] = Array.from({ length: 16 }, (_, n) => ({
    id: `phone-${n}`,
    kind: "chat",
    title: `Kai's talk ${n}`,
    content: talk(n),
    order: 10000 + n,
    audience: [KAI],
  }));
  const { memory, store } = await setup(undefined, { sources });
  const kept: number[] = [];
  for (const tokens of [10_000, 20_000, 30_000]) {
    // Saved as Settings saves it: the next recall follows it, with no upkeep in between.
    await store.updateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
      ...world,
      memoryTokens: tokens,
    }));
    const { recalls = [] } = await memory.recall({ runId: RUN, job: "chat", reader: KAI });
    const shownAs = (title: string, content: string) => `\n\n# Recalled memory: ${title}\n${content}`;
    const shown = recalls.map((item) => shownAs(item.title, item.content)).join("");
    const limit = memoryBudget(tokens).memories;
    assert.ok(estimateTextTokens(shown) <= limit, `${tokens}: ${estimateTextTokens(shown)} of ${limit} tokens`);
    assert.ok(recalls.length > 0 && recalls.length < 16, `${tokens}: some, never all (${recalls.length})`);
    const older = Number(recalls[0]!.id.slice(6)) - 1;
    assert.ok(
      estimateTextTokens(shown + shownAs(`[After chapter 1] Kai's talk ${older}`, talk(older))) > limit,
      `${tokens}: one more would not fit, so only the oldest are left out`,
    );
    assert.equal(recalls.at(-1)!.id, "phone-15", "the newest always");
    kept.push(recalls.length);
  }
  assert.ok(kept[0]! < kept[1]! && kept[1]! < kept[2]!, `a larger size remembers more: ${kept}`);
});

test("#2571: the pool counts each memory as the prompt tells it, the words that say where it falls included", async () => {
  // Eighty short memories at the smallest size (2,500 tokens for them): the tag is about a tenth of what each costs, so
  // a pool that counted the titles without it would hold several too many.
  const note = (n: number) => `NOTE-${n} ${Array.from({ length: 20 }, (_, w) => `lamp${(n + w) % 83}`).join(" ")}`;
  const sources: ForgeMemorySource[] = Array.from({ length: 80 }, (_, n) => ({
    id: `phone-${n}`,
    kind: "chat",
    title: `Talk ${n}`,
    content: note(n),
    order: 10000 + n,
    audience: [KAI],
  }));
  const { memory } = await setup(undefined, { sources, memoryTokens: 10_000 });
  const { recalls = [] } = await memory.recall({ runId: RUN, job: "chat", reader: KAI });
  const shownAs = (title: string, content: string) => `\n\n# Recalled memory: ${title}\n${content}`;
  const limit = memoryBudget(10_000).memories;
  const shown = recalls.map((item) => shownAs(item.title, item.content)).join("");
  assert.ok(recalls.length > 10 && recalls.length < 80, `${recalls.length} kept`);
  assert.ok(recalls.every((item) => item.title.startsWith("[After chapter 1] Talk ")));
  assert.ok(estimateTextTokens(shown) <= limit, `${estimateTextTokens(shown)} of ${limit} tokens`);
  // The fixture tells the two counts apart: without the tags, the next older one would still have fit.
  const older = Number(recalls[0]!.id.slice(6)) - 1;
  const bare = [older, ...recalls.map((item) => Number(item.id.slice(6)))].map((n) => shownAs(`Talk ${n}`, note(n)));
  assert.ok(estimateTextTokens(bare.join("")) <= limit, "untagged, one more fits");
});

test("#2571: a memory size lowered in Settings condenses the saved timeline with no new summary; one that fails waits for Retry", async () => {
  // Six chapters summarized at the default size: about 8k of timeline, whole. Nothing new is ever added after that.
  const short = (n: number) => filler(`CHAPTER-${n}`, 780);
  let stubborn = true;
  const { memory, calls, fake, store } = await setup(undefined, {
    maxContext: 1_000_000,
    maxOutputTokens: null,
    sources: mainChapters(6),
    replies: Array.from({ length: 40 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: short(Number(input.source.id.slice(5))) });
      // While it is stubborn, the model copies the timeline out however often it is asked to shorten it.
      return JSON.stringify({ summary: stubborn ? filler("LONG-HEAD", 7000) : "SHORT-HEAD" });
    }),
  });
  const saved = () =>
    fake.rows.get(memoryId(RUN))!.data as { overview: { content: string; sources: unknown[] }; status: unknown };
  const timeline = () => parseTimeline(saved().overview.content);
  const resize = (memoryTokens: number) =>
    store.updateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({ ...world, memoryTokens }));
  const upkeep = async (retry = false) => {
    assert.equal(await memory.maintain({ runId: RUN, retry }), true);
    return settle(memory);
  };
  assert.equal((await upkeep()).phase, "ready");
  const summarized = calls.length;
  assert.equal(summarized, 6, "six chapter summaries, no condensing at the default size");
  assert.deepEqual([timeline().head, timeline().entries.length], ["", 6]);
  const covered = JSON.stringify(saved().overview.sources);

  // Raised: nothing to do.
  await resize(30_000);
  assert.equal((await upkeep()).phase, "ready");
  assert.equal(calls.length, summarized, "a larger size costs no call");

  // Lowered: the upkeep Settings queues condenses the timeline where it stands. Here the model fails to keep to the
  // length, so nothing is saved and the status says so in the new size's words, as a failed summary does.
  await resize(10_000);
  const failed = await upkeep();
  assert.deepEqual([failed.phase, failed.retryable, failed.reason], ["error", true, "timeline-too-long"]);
  assert.match(failed.message!, /past the 2,200 it may keep, so nothing was saved\./u);
  assert.deepEqual([timeline().head, timeline().entries.length], ["", 6], "the timeline stays as it was");
  const tried = calls.slice(summarized);
  assert.deepEqual(
    tried.map((call) =>
      foldedInput(call.messages).source ? "detail" : shortening(call.messages) ? "shorten" : "condense",
    ),
    ["condense", "shorten", "shorten", "shorten"],
    "no chapter summarized again",
  );
  assert.ok(tried[0]!.messages[0]!.content.includes(timelineFoldWording(2200)));
  assert.deepEqual(
    foldedInput(tried[0]!.messages).timeline!.match(/CHAPTER-\d/gu),
    ["CHAPTER-1", "CHAPTER-2", "CHAPTER-3", "CHAPTER-4"],
    "all but the newest two: three would take a head at its longest past 6.5k (#2614)",
  );

  // Raised back (#2571's review): the upkeep Settings queues owes nothing at that size, so the failure and its banner go
  // with no call.
  await resize(20_000);
  const raised = calls.length;
  const cleared = await upkeep();
  assert.deepEqual([cleared.phase, cleared.message], ["ready", undefined]);
  assert.equal(calls.length, raised, "no call");

  // Lowered again, then Retry: it goes on from the last reply, and the condensed timeline is saved, covering what it
  // covered before.
  await resize(10_000);
  stubborn = false;
  const before = calls.length;
  assert.equal((await upkeep(true)).phase, "ready");
  assert.deepEqual(
    calls.slice(before).map((call) => shortening(call.messages)),
    [true],
    "one shortening, no second condensing",
  );
  assert.equal(timeline().head, "SHORT-HEAD");
  assert.deepEqual(
    timeline().entries.map((entry) => entry.title),
    ["Night 5", "Night 6"],
  );
  assert.equal(JSON.stringify(saved().overview.sources), covered, "the same six chapters covered");
  assert.equal(savedStory(saved()).covered.size, 6);
  // Within the size now: another upkeep owes nothing.
  const done = calls.length;
  assert.equal((await upkeep()).phase, "ready");
  assert.equal(calls.length, done);
});

test("#2571: a lowered size shortens a head written for a larger one alone when nothing is left to condense", async () => {
  // Twenty-five chapters of about 520 tokens condensed at the default: a head of about 6900 tokens (within the default's
  // 7256) and the newest three entries, about 8.5k. At 10,000 (6,500 for the story so far, a head of 3713 at most) the
  // three still fit beside a head at its longest (#2614, keptCount), so there is no entry to condense: the head alone is
  // past the size.
  const brief = (n: number) => filler(`CHAPTER-${n}`, 300);
  const head = filler("LONG-HEAD", 4000);
  const t = await condensedAt(undefined, 25, brief, head);
  assert.deepEqual([t.saved.head, t.titles], [head, ["Night 23", "Night 24", "Night 25"]]);
  assert.equal(keptCount(t.saved, memoryBudget(10_000), savedMeasure), 3, "the three fit at 10,000 too");
  const saved = () => t.fake.rows.get(memoryId(RUN))!.data as { overview: { content: string; sources: unknown[] } };
  const before = { entries: t.saved.entries, sources: JSON.stringify(saved().overview.sources) };
  await t.store.updateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
    ...world,
    memoryTokens: 10_000,
  }));
  const upkeep = async () => {
    const calls = t.calls.length;
    assert.equal(await t.memory.maintain({ runId: RUN }), true);
    assert.equal((await settle(t.memory)).phase, "ready");
    return t.calls.slice(calls);
  };
  // The head alone goes back, told the new size's length, and the three entries stay as they were.
  const tried = await upkeep();
  assert.deepEqual(
    tried.map((call) => shortening(call.messages)),
    [true],
    "one shortening, no condensing",
  );
  assert.match(tried[0]!.messages[0]!.content, /Rewrite it in at most 2200 words: cut at least \d+ words\./u);
  assert.ok(JSON.stringify(tried[0]!.messages).includes("LONG-HEAD tide0"), "the saved head itself");
  const timeline = parseTimeline(saved().overview.content);
  assert.equal(timeline.head, "SHORT-HEAD");
  assert.deepEqual(timeline.entries, before.entries, "the same three entries, as they were");
  assert.equal(JSON.stringify(saved().overview.sources), before.sources, "the same chapters covered");
  // Within the size now: nothing more is tried.
  assert.ok(estimateTextTokens(renderTimeline(timeline)) <= memoryBudget(10_000).summaries);
  assert.deepEqual(await upkeep(), [], "a head within its length is never shortened again");
});

test("#2571: on a small context, each condensing call leaves the room the largest size's head may take", async () => {
  // The largest size keeps a head of up to 10,969 tokens (6,500 words and a quarter), past a summary's 10,240 of reply
  // room. A Memory model with a 24,000-token context and no output cap takes fewer of the oldest entries a call, so
  // each call still has that room, rather than cut a long head off.
  const long = (n: number) => filler(`CHAPTER-${n}`, 1560);
  const small = await condensedAt(30_000, 8, long, "CONDENSED", 24_000);
  assert.ok(small.timelineCalls.length > 1, `in ${small.timelineCalls.length} calls`);
  for (const call of small.timelineCalls) {
    assert.ok(call.options!.maxTokens! >= 10_969, `${call.options!.maxTokens} tokens of room`);
  }
  assert.deepEqual(small.titles, ["Night 6", "Night 7", "Night 8"]);
});

/**
 * #2614: nine chapters summarized at the default size, about 12k of timeline kept whole, then the size lowered to
 * 10,000 (6,500 for the story so far, a head of 3,713 tokens at most) with no upkeep run yet. Asked to condense or
 * shorten, its Memory model writes `heads` words in turn (each about 1.72 tokens), the last again after them.
 */
async function lowered(heads: readonly number[]) {
  let replied = 0;
  const t = await setup(undefined, {
    maxContext: 1_000_000,
    maxOutputTokens: null,
    sources: mainChapters(9),
    replies: Array.from({ length: 40 }, () => (messages: Array<{ role?: string; content: string }>) => {
      const input = foldedInput(messages);
      if (input.source) return JSON.stringify({ summary: filler(`CHAPTER-${input.source.id}`, 780) });
      replied += 1;
      return JSON.stringify({ summary: filler(`HEAD-${replied}`, heads[replied - 1] ?? heads.at(-1)!) });
    }),
  });
  assert.equal(await t.memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(t.memory)).phase, "ready");
  await t.store.updateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
    ...world,
    memoryTokens: 10_000,
  }));
  const timeline = () =>
    parseTimeline((t.fake.rows.get(memoryId(RUN))!.data as { overview: { content: string } }).overview.content);
  const whole = estimateTextTokens(renderTimeline(timeline()));
  assert.ok(whole > memoryBudget(10_000).summaries && whole < memoryBudget().summaries, `${whole} tokens`);
  return { ...t, timeline, whole };
}

test("#2614: a condensing whose replies all stay over the head's length keeps the shortest that still shortens the timeline", async () => {
  // Before: it failed (`timeline-too-long`) and saved nothing, so a wordy Memory model left the timeline at the larger
  // size's whatever the player chose. One that shortens nothing still fails, as the #2571 test above checks with a
  // model that copies it out.
  const t = await lowered([3000, 2800, 2600, 2900]);
  const calls = t.calls.length;
  assert.equal(await t.memory.maintain({ runId: RUN, retry: true }), true);
  const status = await settle(t.memory);
  assert.deepEqual([status.phase, status.reason, status.message], ["ready", undefined, undefined]);
  assert.deepEqual(
    t.calls.slice(calls).map((call) => shortening(call.messages)),
    [false, true, true, true],
    "condensed, then shortened three times, each still over 3,713 tokens",
  );
  const saved = t.timeline();
  assert.ok(saved.head.startsWith("HEAD-3 "), "the shortest of the four replies");
  // #2614 (strict 65%): a head at its longest (3,713) and three of these (about 1,345 each) would pass 6.5k: two stay.
  assert.deepEqual(
    saved.entries.map((entry) => entry.title),
    ["Night 8", "Night 9"],
  );
  assert.equal(saved.triedAt, 2200, "marked as kept over this size's length");
  assert.ok(estimateTextTokens(renderTimeline(saved)) < t.whole);
  assert.ok(t.logs.some((entry) => entry.level === "warn" && /its shortest reply/u.test(entry.message)));
});

test("#2614: a timeline left over the size by a condensing at that size queues no more condensing, and a context settles", async () => {
  // Its head kept over its length (above), it owes nothing more at this size: before `triedAt`, every recall would have
  // queued the shortening again, and no chapter context read from it would ever have been current.
  const t = await lowered([3000, 2800, 2600, 2900]);
  assert.equal(await t.memory.maintain({ runId: RUN, retry: true }), true);
  assert.equal((await settle(t.memory)).phase, "ready");
  assert.ok(estimateTextTokens(renderTimeline(t.timeline())) > memoryBudget(10_000).summaries, "still over the size");
  const calls = t.calls.length;
  for (let n = 0; n < 3; n += 1) {
    const context = await recallText({ store: t.store, memory: t.memory }, RUN, { job: "narration", cast: [KAI] });
    assert.equal(context.settled, true, "current: a chapter keeps the context it saves from it");
    assert.equal((await t.memory.status(RUN)).phase, "ready", "no upkeep queued");
  }
  assert.equal((await settle(t.memory)).phase, "ready");
  assert.equal(t.calls.length, calls, "no Memory call");
});

test("#2614: a story prompt that finds the saved timeline past the run's size queues the upkeep, after a restart dropped it", async () => {
  // Before: the upkeep Settings queued was the only one, and a restart lost it; status stayed ready, so Retry was
  // hidden, and every prompt sent the larger timeline until new canon arrived.
  const t = await lowered([1000]);
  t.memory.dispose();
  const fresh = createOtomeMemory({ runtime: t.runtime, store: t.store, readSources: async () => mainChapters(9) });
  const calls = t.calls.length;
  const asked = () => recallText({ store: t.store, memory: fresh }, RUN, { job: "narration", cast: [KAI] });
  assert.equal((await asked()).settled, undefined, "owed the upkeep: no chapter saves it as current");
  await asked();
  assert.equal((await settle(fresh)).phase, "ready");
  assert.deepEqual(
    t.calls.slice(calls).map((call) => shortening(call.messages)),
    [false],
    "one condensing",
  );
  assert.ok(estimateTextTokens(renderTimeline(t.timeline())) <= memoryBudget(10_000).summaries);
  assert.equal((await asked()).settled, true);
  assert.equal((await settle(fresh)).phase, "ready");
  assert.equal(t.calls.length, calls + 1, "nothing more is owed");
  fresh.dispose();
});

test("the Home note, Read Him and Read Me draw on the newest small memory he holds (#2066)", async () => {
  const { memory } = await setup();
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  // Kai holds his private conversation; Mireille her Character Story, by its summary.
  assert.match(await recalledLine(memory, RUN, { id: KAI, name: "Kai" }, false), /brass lighthouse key/u);
  assert.match(
    await recalledLine(memory, RUN, { id: MIR, name: "Mireille" }, false),
    /Mireille's Ledger: Mireille showed Ava the forged ledger/u,
  );
});

test("a failed source read never recalls another love interest's canon: recall rejects and the caller falls back", async () => {
  const { memory, reads } = await setup();
  await memory.maintain({ runId: RUN });
  await settle(memory);
  // Only the wrapper's own read fails; the kit's read a moment later would succeed.
  reads.fail = 1;
  await assert.rejects(
    memory.recall({
      runId: RUN,
      job: "narration",
      query: { cues: [`the brass ${PRIVATE} key Kai keeps`] },
      cast: [MIR],
    }),
    /the sources could not be read/u,
  );
});

test("every summary leaves a thinking model at least 10240 tokens to reply, or the connection's lower cap", async () => {
  for (const [maxOutputTokens, least] of [
    [null, 10240],
    [65536, 10240],
    [4096, 4096],
  ] as const) {
    const { memory, calls } = await setup(undefined, { maxContext: 131_072, maxOutputTokens });
    assert.equal(await memory.maintain({ runId: RUN }), true);
    assert.equal((await settle(memory)).phase, "ready", `cap ${maxOutputTokens}: summarized, never failed`);
    const sent = calls.map((call) => [JSON.parse(call.messages.at(-1)!.content).source ? "detail" : "overview", call]);
    assert.deepEqual(
      sent.map(([kind]) => kind),
      ["detail", "detail"],
    );
    for (const [kind, call] of sent as Array<[string, (typeof calls)[number]]>) {
      const maxTokens = call.options!.maxTokens!;
      assert.ok(maxTokens >= least, `cap ${maxOutputTokens}: a ${kind} summary may write ${maxTokens}`);
      if (maxOutputTokens) assert.ok(maxTokens <= maxOutputTokens, "never past the connection's own cap");
    }
  }
});

test("a small-context summary model still summarizes, with 10240 tokens of reply room, not GF's 24k headroom", async () => {
  // About 2000 tokens of source on a 16k compress model with no output cap: before #2039 every summary asked for
  // outputBudget's 24192, so no piece ever fit and memory stopped at summary-context-too-small.
  const long: ForgeMemorySource = {
    id: "main-1",
    kind: "chapter",
    title: "The Observatory",
    content: `Ava met Kai at the observatory. ${"The great telescope turned through the night. ".repeat(180)}`,
    order: 10000,
  };
  // A summary much shorter than its source, as a real one is (the overview has a tenth of the context).
  const short = (messages: Array<{ content: string }>) => {
    const input = JSON.parse(messages.at(-1)!.content);
    return JSON.stringify({ summary: input.source ? "Ava met Kai at the observatory." : "Ava met Kai." });
  };
  const { memory, calls, logs } = await setup(undefined, {
    maxContext: 16_384,
    maxOutputTokens: null,
    sources: [long],
    replies: Array.from({ length: 4 }, () => short),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  const status = await settle(memory);
  assert.equal(status.phase, "ready", JSON.stringify(logs.filter((entry) => entry.level === "warn")));
  const detail = calls.find((call) => JSON.parse(call.messages.at(-1)!.content).source)!;
  assert.ok(detail.options!.maxTokens! >= 10240, `the detail may write ${detail.options!.maxTokens}`);
});

test("a second request while maintenance waits or runs folds into the same job and summarizes nothing twice", async () => {
  const { memory, calls, admissions } = await setup();
  assert.deepEqual(
    await Promise.all([memory.maintain({ runId: RUN }), memory.maintain({ runId: RUN, debugMode: true })]),
    [true, true],
  );
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(admissions.length, 1);
  assert.equal(calls.length, 2);
});

const shown = ({ phase, retryable }: { phase: string; retryable: boolean }) => ({ phase, retryable });

test("a request in the queue's release gap never leaves the status pending, so a failed summary offers Retry", async () => {
  // The host still holds the admission slot a moment after the job body ends, and the last detail summary fails.
  let failing = true;
  let details = 0;
  let held = true;
  let bodyDone!: () => void;
  const ended = new Promise<void>((resolve) => (bodyDone = resolve));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const gap = await setup(undefined, {
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      const detail = !!JSON.parse(messages.at(-1)!.content).source;
      if (failing && detail && (details += 1) > 1) throw new Error("The summary failed");
      return summarizer(messages);
    }),
    admissionRun: async (operation) => {
      const result = await operation();
      if (held) {
        held = false;
        bodyDone();
        await gate;
      }
      return result;
    },
  });
  assert.equal(await gap.memory.maintain({ runId: RUN }), true);
  await ended;
  assert.equal(await gap.memory.maintain({ runId: RUN }), true, "folded into the job whose body just ended");
  release();
  assert.deepEqual(shown(await settle(gap.memory)), { phase: "error", retryable: true }, "Retry is offered");
  assert.equal(gap.admissions.length, 1);
  failing = false;
  assert.equal(await gap.memory.maintain({ runId: RUN }), true);
  assert.equal(gap.admissions.length, 2, "the Retry is a new job");
  assert.equal((await settle(gap.memory)).phase, "ready");
});

test("a job admission refuses before it starts, with an error that is not its own, leaves nothing pending", async () => {
  let refuse = true;
  const refused = await setup(undefined, {
    admissionRun: async (operation) => {
      if (!refuse) return operation();
      refuse = false;
      throw new Error("refused");
    },
  });
  assert.equal(await refused.memory.maintain({ runId: RUN }), true);
  assert.deepEqual(shown(await settle(refused.memory)), { phase: "stale", retryable: true });
  assert.equal(await refused.memory.maintain({ runId: RUN }), true);
  assert.equal(refused.admissions.length, 2);
  assert.equal((await settle(refused.memory)).phase, "ready");
});

test("maintenance needs a world with a connection, and recall before it holds nothing up", async () => {
  const { memory, calls } = await setup({ narration: "" });
  assert.equal(await memory.maintain({ runId: RUN }), false);
  assert.equal(await memory.maintain({ runId: runIdOf("r-nothing-zzzzzz") }), false);
  const result = await memory.recall({ runId: RUN, job: "narration", cast: [KAI] });
  assert.equal(result.text, "");
  assert.equal(calls.length, 0);
});

test("the memory routes report the memory, queue a Retry and give the overview as paragraphs", async () => {
  const { store, memory, runtime } = await setup();
  const routes = new Map<string, RouteHandler>();
  registerMemoryRoutes(
    {
      get: (path, handler) => routes.set(`GET ${path}`, handler),
      post: (path, handler) => routes.set(`POST ${path}`, handler),
    },
    { store, handle: createHandle(runtime.logger), memory },
  );
  const call = async (method: "GET" | "POST", path: string, run: string) => {
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(value) {
        payload = value;
        return reply;
      },
    };
    const result = await routes.get(`${method} ${path}`)!(
      { params: { run }, body: method === "POST" ? { timeZone: "UTC", debugMode: false } : undefined },
      reply,
    );
    return { status, payload: payload ?? result };
  };

  const missing = await call("GET", "/runs/:run/memory/status", "r-nothing-zzzzzz");
  assert.deepEqual([missing.status, (missing.payload as { code: string }).code], [404, "not-found"]);
  const nowhere = await call("GET", "/runs/:run/memory/overview", "r-nothing-zzzzzz");
  assert.deepEqual([nowhere.status, (nowhere.payload as { code: string }).code], [404, "not-found"]);
  const overview = async () => {
    const result = await call("GET", "/runs/:run/memory/overview", "r-memory-abcdef");
    assert.equal(result.status, 200);
    return result.payload as { paragraphs: string[] };
  };
  assert.deepEqual(await overview(), { paragraphs: [] }, "nothing before the first summary");
  const before = await call("GET", "/runs/:run/memory/status", "r-memory-abcdef");
  assert.deepEqual((before.payload as { status: { phase: string; reason: string } }).status.phase, "stale");
  const retry = await call("POST", "/runs/:run/memory/retry", "r-memory-abcdef");
  assert.equal((retry.payload as { status: { phase: string } }).status.phase, "pending");
  assert.equal((await settle(memory)).phase, "ready");

  // What happened so far: the saved overview as written, with the shared chapters and never the private chat; only the
  // paragraphs leave the server.
  const shown = await overview();
  assert.deepEqual(Object.keys(shown), ["paragraphs"]);
  const text = shown.paragraphs.join("\n");
  assert.ok(text.includes("The Observatory"), text);
  assert.ok(!text.includes("forged ledger"), "a Character Story is never the timeline's (#2066)");
  assert.ok(!text.includes(PRIVATE), "the private chat is never in the overview");
  assert.ok(!text.includes("main-1") && !text.includes("Canon to date"), "no source key or heading");
  // A heading or bullet a model wrote is dropped from its line, and each line is a paragraph.
  await store.mutateDoc(
    runDocTarget("memory", memoryId(RUN)),
    (data) => data as Record<string, any>,
    (data) => ({
      ...data,
      overview: {
        ...data.overview,
        content: "# Canon to date\nFirst.\n\n- Second.\n  ## The pier\nCanon to date:\nThird *as written*.",
      },
    }),
  );
  assert.deepEqual((await overview()).paragraphs, ["First.", "Second.", "The pier", "Third as written."]);

  // No connection to summarize with: the Retry says so.
  const bare = await setup({ narration: "" });
  const bareRoutes = new Map<string, RouteHandler>();
  registerMemoryRoutes(
    {
      get: (path, handler) => bareRoutes.set(`GET ${path}`, handler),
      post: (path, handler) => bareRoutes.set(`POST ${path}`, handler),
    },
    { store: bare.store, handle: createHandle(bare.runtime.logger), memory: bare.memory },
  );
  let code = 0;
  let body: unknown;
  const reply: OtomeReply = {
    status(value) {
      code = value;
      return reply;
    },
    send(value) {
      body = value;
      return reply;
    },
  };
  await bareRoutes.get("POST /runs/:run/memory/retry")!({ params: { run: "r-memory-abcdef" }, body: {} }, reply);
  assert.deepEqual([code, (body as { code: string }).code], [503, "no-connection"]);
  // The status says why it waits, and how many chapters wait for a summary (a chat is its own record).
  const waiting = (await bareRoutes.get("GET /runs/:run/memory/status")!(
    { params: { run: "r-memory-abcdef" } },
    reply,
  )) as {
    status: { noConnection: boolean; unsummarized: number };
  };
  assert.deepEqual([waiting.status.noConnection, waiting.status.unsummarized], [true, 2]);
  const ready = (await call("GET", "/runs/:run/memory/status", "r-memory-abcdef")).payload as {
    status: { noConnection: boolean; unsummarized: number };
  };
  assert.deepEqual([ready.status.noConnection, ready.status.unsummarized], [false, 0]);
});

test("#2675: an edited summary changes its record, its timeline entry while whole, or the head, and is indexed again", async () => {
  // The timeline of the six long chapters above: Nights 1–4 condensed into the head, Nights 5 and 6 whole after it.
  const long = (n: number) => filler(`CHAPTER-${n}`, 1400);
  const indexed: string[] = [];
  const { memory, calls, fake } = await setup(undefined, {
    maxContext: 131_072,
    maxOutputTokens: null,
    sources: mainChapters(6),
    afterUpkeep: (runId) => indexed.push(runId),
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      const input = JSON.parse(messages.at(-1)!.content);
      if (input.source) return JSON.stringify({ summary: long(Number(input.source.id.slice(5))) });
      return JSON.stringify({ summary: "CONDENSED-1" });
    }),
  });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const data = () => fake.rows.get(memoryId(RUN))!.data;
  const timeline = () => parseTimeline((data() as { overview: { content: string } }).overview.content);
  const key = (n: number) => JSON.stringify(["chapter", `main-${n}`]);
  assert.deepEqual(
    savedSummaries(data()).map((summary) => [summary.key, summary.condensed === true]),
    [[SUMMARY_HEAD_KEY, false], ...[1, 2, 3, 4].map((n) => [key(n), true]), [key(5), false], [key(6), false]],
    "the head first, then every chapter in story order, those in the head marked condensed",
  );
  const summarized = calls.length;
  indexed.length = 0;

  // A whole entry: its summary, which recall and every prompt read, and its entry in the story so far.
  assert.equal(await memory.edit(RUN, key(6), "  Ava rang the bell at last.  "), "saved");
  assert.equal(savedStory(data()).summaries.get(key(6)), "Ava rang the bell at last.");
  assert.equal(timeline().entries.at(-1)!.text, "Ava rang the bell at last.");
  // A condensed one: its own summary alone; the condensed text stays as it was.
  assert.equal(await memory.edit(RUN, key(2), "Kai found the second key."), "saved");
  assert.equal(savedStory(data()).summaries.get(key(2)), "Kai found the second key.");
  assert.equal(timeline().head, "CONDENSED-1");
  assert.ok(!renderTimeline(timeline()).includes("second key"));
  // The head, as its own entry: the entries after it stay.
  assert.equal(await memory.edit(RUN, SUMMARY_HEAD_KEY, "# The bells\nEverything before the fifth night."), "saved");
  assert.equal(timeline().head, "The bells\nEverything before the fifth night.");
  assert.deepEqual(
    timeline().entries.map((entry) => entry.key),
    [key(5), key(6)],
  );
  assert.deepEqual(indexed, [RUN, RUN, RUN], "each save asks the recall index to index again");
  // Within SUMMARY_TEXT_MAX but past the kit's 40,000 tokens for the timeline (60,000 Han characters are some 40,200),
  // or past them only with the other entries (59,000 are some 39,530, and Night 5 stays beside it): refused, and the
  // kit never finds a timeline it would rebuild from the records without the edits.
  const before = structuredClone(fake.rows.get(memoryId(RUN)));
  assert.equal(await memory.edit(RUN, SUMMARY_HEAD_KEY, "漢".repeat(SUMMARY_TEXT_MAX)), "too-long");
  assert.equal(await memory.edit(RUN, key(6), "漢".repeat(59_000)), "too-long");
  assert.deepEqual(fake.rows.get(memoryId(RUN)), before, "nothing changes");
  assert.deepEqual(indexed, [RUN, RUN, RUN], "nor is anything indexed again");
  // A small memory is no summary, and a chapter with none has nothing to edit.
  assert.equal(await memory.edit(RUN, JSON.stringify(["chat", "date-1"]), "Not a summary."), "missing");
  assert.equal(await memory.edit(RUN, key(9), "No such chapter."), "missing");

  // Retry: nothing is summarized again, and every edit stands.
  assert.equal(await memory.maintain({ runId: RUN, retry: true }), true);
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(calls.length, summarized, "no summary or condensing call");
  assert.equal(savedStory(data()).summaries.get(key(2)), "Kai found the second key.");
  assert.equal(timeline().entries.at(-1)!.text, "Ava rang the bell at last.");
  assert.equal(timeline().head, "The bells\nEverything before the fifth night.");
});

test("#2675: an edit is refused while the upkeep job runs or the story so far is being rebuilt", async () => {
  const indexed: string[] = [];
  const { memory, reads, store } = await setup(undefined, { afterUpkeep: (runId) => indexed.push(runId) });
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const key = JSON.stringify(["chapter", "main-1"]);
  // The next job waits while it reads the sources: it runs, and would write the timeline it read.
  let release!: () => void;
  reads.hold = new Promise<void>((resolve) => (release = resolve));
  assert.equal(await memory.maintain({ runId: RUN }), true);
  for (let turn = 0; turn < 2000 && !reads.held; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(reads.held, "the job runs");
  indexed.length = 0;
  assert.equal(await memory.edit(RUN, key, "Ava met Kai."), "busy");
  reads.hold = undefined;
  release();
  assert.equal((await settle(memory)).phase, "ready");
  assert.equal(await memory.edit(RUN, key, "Ava met Kai."), "saved");
  assert.deepEqual(indexed, [RUN, RUN], "the job's end, then the save");
  // An overview of an earlier form waits for its rebuild, which folds the records again.
  await store.mutateDoc(
    runDocTarget("memory", memoryId(RUN)),
    (data) => data as Record<string, unknown>,
    (data) => ({ ...data, overviewStyle: 4 }),
  );
  assert.equal(await memory.edit(RUN, key, "Ava met Kai at dawn."), "busy");
});

test("#2675: the memory routes list the saved summaries with their chapters, and save the player's text", async () => {
  const { store, memory, runtime } = await setup();
  assert.equal(await memory.maintain({ runId: RUN }), true);
  assert.equal((await settle(memory)).phase, "ready");
  const chapter = (key: string, changes: Partial<Chapter>): Chapter => ({
    key,
    kind: "main",
    lead: KAI,
    title: key,
    tags: [],
    summary: "",
    nodes: [{ i: 0, kind: "beat", guide: "The scene.", cast: [KAI] }],
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: "2026-01-01T00:00:00.000Z",
    connectionId: "conn-story",
    ...changes,
  });
  for (const saved of [
    chapter("main-1", { number: 1, title: "The Observatory" }),
    chapter("route-li-mireille-cd34-2", { kind: "route", li: MIR, lead: MIR, title: "Mireille's Ledger" }),
  ]) {
    await store.mutateDoc(runDocTarget("chapter", chapterId(RUN, saved.key)), normalizeChapter, () => saved);
  }
  const routes = new Map<string, RouteHandler>();
  registerMemoryRoutes(
    {
      get: (path, handler) => routes.set(`GET ${path}`, handler),
      post: (path, handler) => routes.set(`POST ${path}`, handler),
    },
    { store, handle: createHandle(runtime.logger), memory },
  );
  const call = async (method: "GET" | "POST", path: string, body?: object) => {
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(value) {
        payload = value;
        return reply;
      },
    };
    const result = await routes.get(`${method} ${path}`)!({ params: { run: "r-memory-abcdef" }, body }, reply);
    return { status, payload: (payload ?? result) as Record<string, unknown> };
  };
  const main = JSON.stringify(["chapter", "main-1"]);
  const side = JSON.stringify(["character-story", "route-li-mireille-cd34-2"]);
  const listed = await call("GET", "/runs/:run/memory/summaries");
  assert.deepEqual(listed.payload, {
    summaries: [
      {
        key: main,
        chapter: { key: "main-1", kind: "main", title: "The Observatory", number: 1 },
        text: "The Observatory: Ava met Kai and Mireille at the observatory. The great telescope had been sabotaged.",
      },
      {
        key: side,
        chapter: { key: "route-li-mireille-cd34-2", kind: "route", title: "Mireille's Ledger", li: MIR },
        text: "Mireille's Ledger: Mireille showed Ava the forged ledger hidden in the archive.",
      },
    ],
  });

  const empty = await call("POST", "/runs/:run/memory/summaries", { key: main, text: "   " });
  assert.deepEqual([empty.status, empty.payload.code], [400, "bad-request"]);
  const chat = await call("POST", "/runs/:run/memory/summaries", {
    key: JSON.stringify(["chat", "date-1"]),
    text: "x",
  });
  assert.deepEqual([chat.status, chat.payload.code], [404, "not-found"]);
  const over = await call("POST", "/runs/:run/memory/summaries", { key: main, text: "漢".repeat(SUMMARY_TEXT_MAX) });
  assert.deepEqual([over.status, over.payload.code], [400, "bad-request"]);
  const saved = await call("POST", "/runs/:run/memory/summaries", { key: main, text: "Ava met Kai at the pier." });
  assert.equal(saved.status, 200);
  assert.equal((saved.payload.summaries as Array<{ text: string }>)[0]!.text, "Ava met Kai at the pier.");
  // What happened so far… reads the edited entry.
  assert.deepEqual((await call("GET", "/runs/:run/memory/overview")).payload, {
    paragraphs: ["Ava met Kai at the pier."],
  });
});

test("a summary the provider refuses as too long is status error with its own message, and Retry writes it", async () => {
  // A memory model that reports no context size, behind a provider whose window is too small for the chapter.
  const TOO_LONG =
    "400 This model's maximum context length is 8192 tokens. However, your messages resulted in 9100 tokens.";
  let refuse = true;
  const { store, memory, runtime } = await setup(undefined, {
    maxContext: null,
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      if (refuse) throw new Error(TOO_LONG);
      return summarizer(messages);
    }),
  });
  const routes = new Map<string, RouteHandler>();
  registerMemoryRoutes(
    {
      get: (path, handler) => routes.set(`GET ${path}`, handler),
      post: (path, handler) => routes.set(`POST ${path}`, handler),
    },
    { store, handle: createHandle(runtime.logger), memory },
  );
  const reply: OtomeReply = { status: () => reply, send: () => reply };
  type Shown = {
    status: { phase: string; retryable: boolean; reason?: string; message?: string; unsummarized?: number };
  };
  const shown = async (method: "GET" | "POST", path: string) =>
    (await routes.get(`${method} ${path}`)!({ params: { run: "r-memory-abcdef" }, body: {} }, reply)) as Shown;

  assert.equal(await memory.maintain({ runId: RUN }), true);
  await settle(memory);
  const failed = (await shown("GET", "/runs/:run/memory/status")).status;
  assert.deepEqual(
    [failed.phase, failed.retryable, failed.reason, failed.message, failed.unsummarized],
    ["error", true, "generation-failed", TOO_LONG, 2],
    "the provider's own words, retryable",
  );
  // Nothing retries it by itself; Retry does, and the message goes with the failure.
  refuse = false;
  const retried = (await shown("POST", "/runs/:run/memory/retry")).status;
  assert.deepEqual([retried.phase, retried.message], ["pending", undefined]);
  const done = await settle(memory);
  assert.deepEqual([done.phase, done.message, done.unsummarized], ["ready", undefined, 0]);
});

test("Retry runs at once while the player reads: its banner goes until it fails again, in the new words, or is done", async () => {
  // The Engine refuses background work on a connection while the player's own calls run on it and for 30 s after each
  // (connection-admission.ts): here, every time once the player reads on. Before, Retry's job waited for that
  // admission, backing off for as long as the player read, and the status stayed pending ("Trying the summary
  // again…") all that time.
  const TOO_LONG = "400 This model's maximum context length is 8192 tokens. However, your messages resulted in 9100.";
  const AGAIN = "Upstream 413: the request is larger than this model's 8192-token context.";
  const BUSY = new Error("Connection conn-memory is not available for background generation.");
  let failure: string | null = TOO_LONG;
  let reading = false;
  const { store, memory, runtime, admissions, calls } = await setup(undefined, {
    maxContext: null,
    admissionFailures: new Set([BUSY]),
    admissionRun: async (operation, mode) => {
      if (reading && mode.kind === "background") throw BUSY;
      return operation();
    },
    replies: Array.from({ length: 12 }, () => (messages: Array<{ content: string }>) => {
      if (failure) throw new Error(failure);
      return summarizer(messages);
    }),
  });
  const routes = new Map<string, RouteHandler>();
  registerMemoryRoutes(
    {
      get: (path, handler) => routes.set(`GET ${path}`, handler),
      post: (path, handler) => routes.set(`POST ${path}`, handler),
    },
    { store, handle: createHandle(runtime.logger), memory },
  );
  const reply: OtomeReply = { status: () => reply, send: () => reply };
  const answer = async (method: "GET" | "POST", path: string) =>
    (
      (await routes.get(`${method} ${path}`)!({ params: { run: "r-memory-abcdef" }, body: {} }, reply)) as {
        status: MemoryStatus;
      }
    ).status;
  // The client as it caches each answer (Retry's, then every poll) and the banner each one shows, until it settles.
  let view: MemoryView | undefined;
  const retry = async () => {
    // Pressed, Retry hides the banner at once, while its request is on its way.
    assert.equal(memoryNotice(view, true), null);
    view = nextMemoryView(view, await answer("POST", "/runs/:run/memory/retry"));
    const shown = [memoryNotice(view)];
    for (let turn = 0; view.phase === "pending"; turn += 1) {
      if (turn > 2000) throw new Error("The retried summary never ran: its status stayed pending");
      await new Promise((resolve) => setImmediate(resolve));
      view = nextMemoryView(view, await answer("GET", "/runs/:run/memory/status"));
      shown.push(memoryNotice(view));
    }
    return shown;
  };

  try {
    assert.equal(await memory.maintain({ runId: RUN }), true);
    await settle(memory);
    view = nextMemoryView(view, await answer("GET", "/runs/:run/memory/status"));
    assert.deepEqual(memoryNotice(view), { kind: "failed", message: TOO_LONG });

    // The player reads on and presses Retry; the summary fails again. Nothing shows until it has: then the new words.
    reading = true;
    failure = AGAIN;
    const again = await retry();
    assert.deepEqual([view.phase, view.message], ["error", AGAIN], "the retry ran and failed again");
    assert.deepEqual(again.at(-1), { kind: "failed", message: AGAIN });
    assert.ok(again.length > 1 && again.slice(0, -1).every((notice) => notice === null), JSON.stringify(again));

    // A chapter ends as she reads: its upkeep is refused and backs off. Nobody pressed Retry and no summary was tried,
    // so the failed banner stays, with its Retry (before, the status read `pending`: the banner went, the summary never
    // ran, and nothing offered a Retry).
    failure = null;
    const tried = calls.length;
    assert.equal(await memory.maintain({ runId: RUN }), true);
    for (let poll = 0; poll < 50; poll += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      view = nextMemoryView(view, await answer("GET", "/runs/:run/memory/status"));
      assert.deepEqual(
        [view.phase, view.retrying, memoryNotice(view)],
        ["error", undefined, { kind: "failed", message: AGAIN }],
        `poll ${poll}`,
      );
    }
    assert.equal(calls.length, tried, "the waiting upkeep made no summary call");
    // The Retry pressed then runs that job at once, and this one writes the summary: nothing shows, before or after.
    const done = await retry();
    assert.deepEqual([view.phase, view.message, view.unsummarized], ["ready", undefined, 0]);
    assert.ok(
      done.every((notice) => notice === null),
      JSON.stringify(done),
    );
    assert.deepEqual(
      admissions.map(({ mode }) => (mode as { kind: string }).kind),
      ["background", "foreground", "background", "foreground"],
      "each Retry runs as the player's own request; the upkeep waits for an idle connection",
    );
  } finally {
    memory.dispose();
  }
});

test("a memory model too small for any summary or condensing fails with no call, its status saying why", async () => {
  // The rule: the player sees an error and switches the connection. An 8k model leaves no piece of a chapter room
  // beside the summary's reply, so the kit stops with no call; before, the status gave no reason.
  const small = await setup(undefined, { maxContext: 8192, maxOutputTokens: null });
  assert.equal(await small.memory.maintain({ runId: RUN }), true);
  const failed = await settle(small.memory);
  // Otome's own words, not the provider's: their own reason, so the client shows them without "The connection said".
  assert.deepEqual(
    [failed.phase, failed.retryable, failed.reason, failed.message],
    [
      "error",
      true,
      "context-too-small",
      "The Memory connection's model (8,192 tokens of context) is too small to write a summary. Choose a connection with a larger context.",
    ],
  );
  assert.equal(small.calls.length, 0, "no provider call");
  // A 16k model writes each summary, but its timeline's oldest entry alone leaves the condensing no reply room.
  const long = (n: number) => filler(`CHAPTER-${n}`, 3900);
  const condensing = await setup(undefined, {
    maxContext: 16_384,
    maxOutputTokens: null,
    sources: mainChapters(4),
    replies: Array.from(
      { length: 12 },
      () => (messages: Array<{ content: string }>) =>
        JSON.stringify({ summary: long(Number(JSON.parse(messages.at(-1)!.content).source.id.slice(5))) }),
    ),
  });
  assert.equal(await condensing.memory.maintain({ runId: RUN }), true);
  const stuck = await settle(condensing.memory);
  // It has just written every summary, so it is too small for the condensing, not for a summary.
  assert.deepEqual(
    [stuck.phase, stuck.retryable, stuck.reason, stuck.message],
    [
      "error",
      true,
      "context-too-small",
      "The Memory connection's model (16,384 tokens of context) is too small to condense the story's timeline. Choose a connection with a larger context.",
    ],
  );
  assert.equal(condensing.calls.length, 4, "the four summaries, and no condensing call");
});

// ── #2572: what happens at her home (the Hearth) ──

type HearthWorld = Awaited<ReturnType<typeof storyWorld>>;

/** A story whose Hearth is open: Kai and Mireille stand at the level that makes them guests, Sol does not. */
function hearthWorld(runKey: string, replies: FakeReply[] = []) {
  const guest = { stage: 5, points: levelFloor(HEARTH_UNLOCK_LEVEL) };
  return storyWorld({ runKey, replies, lis: { [KAI]: guest, [MIR]: guest } });
}

const changeState = (t: HearthWorld, change: (state: RunState) => RunState) =>
  t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, change);

/** Keeps these letters at her home, as opened ones are kept. */
const keepLetters = (t: HearthWorld, letters: HearthLetter[]) =>
  changeState(t, (state) => ({
    ...state,
    hearth: { ...hearthOf(state), letters },
  }));

/** A finished Cook together round with `li`, through the route's own state change; `hits` presses landed. */
async function cook(t: HearthWorld, li: string, gameId: string, dish: CookDish, hits: number, at: string) {
  await changeState(
    t,
    (state) =>
      finishCookRound(
        state,
        { gameId, li, dish, hits: COOK_STEPS.map((_, step) => step < hits) },
        { at, dayKey: at.slice(0, 10) },
      ).state,
  );
}

/** Main chapter `n`, read to its end at `completed`; `changes` make it another chapter. */
async function completeMain(
  t: HearthWorld,
  n: number,
  completed: string,
  changes: Partial<Chapter> = {},
  scenes: Partial<Beat>[] = [{}],
) {
  const chapter: Chapter = {
    key: `main-${n}`,
    kind: "main",
    number: n,
    lead: MIR,
    title: `Night ${n}`,
    tags: [],
    summary: "",
    nodes: [{ i: 0, kind: "beat", guide: "The scene.", cast: [MIR] }],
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
    segments: [{ speaker: "", text: `TEXT-${chapter.key}` }],
    choices: [],
    choiceCanon: {},
    effects: {},
    applied: {},
    musicMood: "tense",
    readThrough: 0,
    written: { at: completed, connectionId: "conn-text", model: "fake" },
    rewrites: 0,
  };
  for (const [i, scene] of scenes.entries()) {
    await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, chapter.key, i)), normalizeBeat, () => ({
      ...beat,
      ...scene,
      i,
    }));
  }
  await changeState(t, (state) => ({
    ...state,
    chapters: { ...state.chapters, [chapter.key]: { beatsRead: scenes.length, completed, applied: [] } },
  }));
}

/** The memory's status once no upkeep job waits or runs. */
async function idle(t: HearthWorld, memory: OtomeMemory) {
  for (let turn = 0; turn < 2000 && (await memory.status(t.runId)).phase === "pending"; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  return memory.status(t.runId);
}

/** The run's real memory (or `memory`), its upkeep run to the end. */
async function upkeep(t: HearthWorld, memory = createOtomeMemory({ runtime: t.runtime, store: t.store })) {
  assert.equal(await memory.maintain({ runId: t.runId }), true);
  assert.equal((await idle(t, memory)).phase, "ready");
  return memory;
}

async function avasPast(t: HearthWorld) {
  const player = await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (current) => ({
    ...current,
    name: "Ava",
    bible: fakePlayerBible({ backstory: "Ava nearly drowned.", traumas: [], fears: ["Tarantulas"] }),
  }));
  assert.ok(player);
  return pastFacts(player)[0]!.id;
}

async function riverScene(segments: Beat["segments"], reply: FakeReply) {
  const t = await storyWorld({ runKey: "r-report-aaaaaa", replies: [reply] });
  const fact = await avasPast(t);
  const at = "2026-11-01T10:00:00.000Z";
  const nodes: ChapterNode[] = [{ i: 0, kind: "beat", guide: "On the riverbank.", cast: [KAI] }];
  await completeMain(t, 1, at, { lead: KAI, nodes }, [{ segments, shown: true }]);
  return { t, fact, at };
}

test("Kai can learn from a report he reads aloud, but his own words cannot count as Ava telling him", async () => {
  const text = "It says you nearly drowned.";
  const quote = `Kai: ${text}`;
  for (const via of ["told", "learned"]) {
    const { t, fact, at } = await riverScene(
      [
        { speaker: "", text: "Kai opens a rescue report." },
        { speaker: "Kai", text },
      ],
      json({
        summary: "Kai reads the rescue report.",
        learned: [{ li: KAI, fact: 1, via, quote }],
      }),
    );
    const memory = await upkeep(t);
    try {
      const expected = via === "learned" ? [{ fact, via, ref: "main-1", at, proof: fingerprintOf(quote) }] : undefined;
      assert.deepEqual((await t.state()).lis[KAI]!.learned, expected, via);
    } finally {
      memory.dispose();
    }
  }
});

const riverDisclosure = { li: KAI, fact: 1, via: "told", quote: "Ava: I nearly drowned." };

function disclosureScene() {
  return riverScene(
    [
      { speaker: "Kai", text: "Why avoid the river?" },
      { speaker: "Ava", text: "I nearly drowned." },
    ],
    json({ summary: "Ava told Kai she nearly drowned.", learned: [riverDisclosure] }),
  );
}

async function editRiverLine(t: HearthWorld, at: number, speaker: string, text: string, thought = false) {
  const saved = await t.call(
    "POST",
    "/runs/:run/chapters/:key/beats/:i/lines",
    { rewrites: 0, lines: [{ at, speaker, text, thought }] },
    { key: "main-1", i: "0" },
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
}

test("a late summary cannot teach Kai a disclosure that became a private thought during the call", async () => {
  const { t } = await disclosureScene();
  // Change only the played line before returning the paid reply. The chapter's completion stamp stays the same.
  const resolveModel = t.runtime.languageModels.resolveForRequest;
  t.runtime.languageModels.resolveForRequest = async (request) => {
    const model = await resolveModel(request);
    return {
      ...model,
      async chatComplete(messages, options) {
        const reply = await model.chatComplete(messages, options);
        await editRiverLine(t, 1, "Ava", "I nearly drowned.", true);
        return reply;
      },
    };
  };
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  try {
    assert.equal(await memory.maintain({ runId: t.runId }), true);
    const status = await idle(t, memory);
    const request = JSON.parse(t.calls[0]!.messages.at(-1)!.content);
    assert.ok(request.source.content.includes(riverDisclosure.quote));
    assert.deepEqual(request.privateBackground.listeners, [{ id: KAI, name: "Kai" }]);
    const edited = await t.store.readDoc(beatId(t.runId, "main-1", 0), normalizeBeat);
    assert.equal(edited!.segments[1]!.thought, true);
    assert.equal((await t.state()).lis[KAI]!.learned, undefined);
    assert.equal(status.reason, "source-changed");
  } finally {
    memory.dispose();
  }
});

test("editing another line keeps Kai's knowledge until the disclosure itself becomes a private thought", async () => {
  const { t, fact, at } = await disclosureScene();
  const memory = await upkeep(t);
  try {
    const learned = [{ fact, via: "told", ref: "main-1", at, proof: fingerprintOf(riverDisclosure.quote) }];
    assert.deepEqual((await t.state()).lis[KAI]!.learned, learned);
    await editRiverLine(t, 0, "Kai", "Why stay away from the river?");
    assert.deepEqual((await t.state()).lis[KAI]!.learned, learned);
    await editRiverLine(t, 1, "Ava", "I nearly drowned.", true);
    assert.equal((await t.state()).lis[KAI]!.learned, undefined);
    assert.equal(t.calls.length, 1, "edits do not need another summary");
  } finally {
    memory.dispose();
  }
});

test("questions, denials and partial matches send no private background to the summary model", async () => {
  const { t } = await riverScene(
    [
      { speaker: "Kai", text: "Ava, you nearly drowned?" },
      { speaker: "Ava", text: "I never nearly drowned." },
      { speaker: "Ava", text: "I nearly slipped." },
      { speaker: "Kai", text: "I heard a sailor drowned." },
    ],
    json({ summary: "Ava denied the rumour." }),
  );
  const memory = await upkeep(t);
  try {
    assert.equal(JSON.parse(t.calls[0]!.messages.at(-1)!.content).privateBackground, undefined);
  } finally {
    memory.dispose();
  }
});

test("a chapter summary can credit only the listener who heard or discovered a private fact in played canon", async () => {
  const told = riverDisclosure;
  const indirect = "Mireille reads the rescue report and learns that Ava nearly drowned.";
  const discovered = { li: MIR, fact: 1, via: "learned", quote: indirect };
  const reports = [
    [
      told,
      { ...told, li: MIR },
      { ...told, li: SOL },
      { ...told, li: MIR, quote: "Ava: I like bread." },
      { ...told, li: MIR, quote: "Ava: I nearly drowned in a lake." },
      { ...told, li: MIR, quote: "Ava (thought): I still remember the water." },
      { ...told, li: MIR, quote: "Ava: I almost died in the river." },
    ],
    undefined,
    [],
    discovered, // The optional field must be an array.
    [
      { ...discovered, li: "Mireille" },
      { ...discovered, fact: 0 },
      { ...discovered, fact: 2 },
      { ...discovered, via: "told" },
      { ...discovered, via: "guess" },
      { ...discovered, quote: "" },
      { ...discovered, quote: "Ava nearly drowned." },
    ],
    [told, discovered],
  ];
  const t = await storyWorld({
    runKey: "r-listeners-aaaaaa",
    replies: reports.map((learned) => json({ summary: "Ava and Kai walked along the river.", learned })),
  });
  const fact = await avasPast(t);
  const nodes: ChapterNode[] = [KAI, MIR].map((li, i) => ({
    i,
    kind: "beat",
    guide: "On the riverbank.",
    cast: i ? [li] : [li, MIR, SOL],
  }));
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  const date = (n: number) => `2026-11-0${n}T10:00:00.000Z`;
  const first = [{ fact, via: "told", ref: "main-1", at: date(1), proof: fingerprintOf(told.quote) }];
  try {
    for (let n = 1; n <= reports.length; n++) {
      await completeMain(t, n, date(n), { lead: KAI, nodes }, [
        {
          segments: [
            { speaker: "Kai", text: "Why avoid the river?" },
            { speaker: "Ava", text: "I nearly drowned." },
          ],
        },
        n === 1
          ? {
              segments: [
                { speaker: "Mireille", text: "Tell me about the river." },
                { speaker: "Ava", text: "I still remember the water.", thought: true },
                { speaker: "Ava", text: "I like bread." },
                { speaker: "", text: "Mireille leaves.", exits: [MIR] },
                { speaker: "Ava", text: "I nearly drowned in a lake." },
              ],
              choices: [
                {
                  id: "fork",
                  kind: "small",
                  at: 1,
                  options: ["wait", "tell"].map((id) => ({
                    id,
                    text: id,
                    selection: { kind: "action" as const, text: id },
                    segments: id === "tell" ? [{ speaker: "Ava", text: "I almost died in the river." }] : [],
                  })),
                },
              ],
              choiceCanon: { fork: "wait" },
            }
          : {
              segments: [
                { speaker: "Mireille", text: "I found a file." },
                { speaker: "", text: indirect },
              ],
            },
      ]);
      await upkeep(t, memory);
      assert.equal(t.calls.length, n, "optional evidence must never trigger a retry");
      const lis = (await t.state()).lis;
      if (n === 1) {
        const { messages } = t.calls[0]!;
        assert.match(messages[0]!.content, /learned/u);
        const { source, privateBackground } = JSON.parse(messages.at(-1)!.content);
        assert.deepEqual(privateBackground, {
          facts: [["nearly", "drowned"]],
          listeners: [
            { id: KAI, name: "Kai" },
            { id: MIR, name: "Mireille" },
          ],
        });
        assert.ok(source.content.includes(told.quote));
        assert.match(source.content, /Ava \(thought\): I still remember the water/u);
        assert.doesNotMatch(source.content, /almost died/u);
      }
      assert.deepEqual(lis[KAI]!.learned, first, "later summaries preserve the original disclosure");
      assert.equal(lis[SOL]!.learned, undefined, "an absent character gains nothing");
      if (n < reports.length) assert.equal(lis[MIR]!.learned, undefined, "no proof from her scene");
    }
    const reloaded = await readRun(createOtomeStore(t.fake.documents), t.runId);
    assert.ok(reloaded);
    assert.deepEqual(reloaded.state.lis[KAI]!.learned, first);
    assert.deepEqual(reloaded.state.lis[MIR]!.learned, [
      { fact, via: "learned", ref: `main-${reports.length}`, at: date(reports.length), proof: fingerprintOf(indirect) },
    ]);
  } finally {
    memory.dispose();
  }
});

/** The Hearth's POST routes on a fake router, each answering with its body. */
function hearthRoutes(t: HearthWorld, runKey: string) {
  const routes = new Map<string, RouteHandler>();
  registerHearthRoutes(
    { get: () => undefined, post: (path, handler) => routes.set(path, handler as RouteHandler) },
    t.deps,
  );
  const reply: OtomeReply = { status: () => reply, send: () => reply };
  return (path: string, body: object) =>
    routes.get(path)!({ params: { run: runKey }, body: { timeZone: "UTC", ...body } }, reply) as Promise<
      Record<string, unknown>
    >;
}

/** `count` opened letters from `li`, one a day from `2026-11-01`, oldest first; each reads `${mark}-${n}` and `body`. */
const lettersFrom = (li: string, mark: string, count: number, body = ""): HearthLetter[] =>
  Array.from({ length: count }, (_, index) => {
    const day = `2026-11-${String(index + 1).padStart(2, "0")}`;
    return { id: letterId(day), li, day, text: `${mark}-${index + 1}${body}`, opened: `${day}T20:00:00.000Z` };
  });

/** What a prompt for `who` recalls of the small memories, as it is told them. */
const recalledBy = async (memory: OtomeMemory, runId: string, who: { reader?: string; cast?: string[] }) =>
  ((await memory.recall({ runId, job: "chat", ...who })).recalls ?? [])
    .map((item) => `${item.title}\n${item.content}`)
    .join("\n");

const hearthSources = async (t: HearthWorld, prefix: "letter:" | "cook:") =>
  (await readMemorySources(t.store, t.runId)).filter((source) => source.id.startsWith(prefix));

test("#2572: an opened letter is its writer's private memory, with what he drew; one that waits unopened is none", async () => {
  const TEXT = "I left the kettle warm and the lamp lit.\nCome home before the tide turns.";
  const t = await hearthWorld("r-hearthletter-aaaaaa", [
    json({ text: TEXT, drawing: "pencil sketch, a kettle, a lit lamp" }),
    summarizer,
  ]);
  // With an image connection the letter comes with what he drew.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    images: { ...world.images, connectionId: "conn-image" },
  }));
  await completeMain(t, 1, "2026-11-01T10:00:00.000Z");
  // Yesterday's letter, from Mireille, is kept; today's waits, and is Kai's to write.
  const now = Date.parse("2026-12-01T09:00:00.000Z");
  await keepLetters(t, [
    { id: letterId("2026-11-30"), li: MIR, day: "2026-11-30", text: "MIR-LETTER", opened: "2026-11-30T20:00:00.000Z" },
  ]);
  const waiting = waitingLetter(await t.state(), "2026-12-01");
  assert.equal(waiting?.li, KAI, "today's letter waits unopened");
  assert.deepEqual(
    (await hearthSources(t, "letter:")).map((source) => source.id),
    ["letter:l-2026-11-30"],
    "a letter that waits is no memory: nothing of it is written yet",
  );
  // One with no text in the list (nothing stores one) is none either.
  const unopened = { ...(await t.state()), hearth: { ...hearthOf(await t.state()), letters: [waiting!] } };
  assert.deepEqual(await letterMemorySources(t.store, t.runId, unopened), []);

  const letter = await openLetter({ runtime: t.runtime, store: t.store }, t.runId, { debugMode: false, now });
  assert.equal(letter.text, TEXT);
  const sources = await hearthSources(t, "letter:");
  assert.deepEqual(
    sources.map((source) => [source.id, source.kind, source.audience]),
    [
      ["letter:l-2026-11-30", "chat", [MIR]],
      ["letter:l-2026-12-01", "chat", [KAI]],
    ],
  );
  const kai = sources[1]!;
  assert.equal(
    kai.title,
    "A letter Kai left at the protagonist's home (private: only Kai and the protagonist know what it says)",
  );
  assert.equal(kai.content, `${TEXT}\nKai drew with it: pencil sketch, a kettle, a lit lamp`);
  assert.equal(sources[0]!.content, "MIR-LETTER", "a letter with no drawing is its text alone");
  // In story order by when it was opened: after the main chapter read before it, as a Claw round is.
  assert.equal(Math.floor(kai.order! / 10000), 1);
  assert.ok(kai.order! > sources[0]!.order! && kai.order! < 20000);

  // Through the real memory: only he recalls it, a scene without him never, and no model call writes it.
  const before = t.calls.length;
  const memory = await upkeep(t);
  assert.match(await recalledBy(memory, t.runId, { reader: KAI }), /A letter Kai left[^\n]*\nI left the kettle warm/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { reader: KAI }), /MIR-LETTER/u);
  assert.match(await recalledBy(memory, t.runId, { cast: [KAI, SOL] }), /Kai drew with it/u);
  assert.match(await recalledBy(memory, t.runId, { reader: MIR }), /MIR-LETTER/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { reader: MIR }), /kettle/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { cast: [SOL] }), /letter/iu);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { cast: [] }), /letter/iu);
  // The main chapter was summarized (one call); the letters are their own records.
  assert.equal(t.calls.length, before + 1, "no model call for a letter's memory");
  memory.dispose();
});

test("#2572: a new letter's prompt lists his newest letters once, and recalls something of his that is no letter", async () => {
  const t = await hearthWorld("r-hearthnext-aaaaaa", [json({ text: "A NEW LETTER" })]);
  // Kai cooked with her, then left nine letters: two more than a new letter's prompt lists. Mireille left one after.
  await cook(t, KAI, "c-one-abcdef", "pancakes", 3, "2026-10-20T18:00:00.000Z");
  await keepLetters(t, [
    ...lettersFrom(KAI, "KAI-LETTER", 9),
    { id: letterId("2026-11-30"), li: MIR, day: "2026-11-30", text: "MIR-LETTER", opened: "2026-11-30T20:00:00.000Z" },
  ]);
  const real = await upkeep(t);
  const queued: unknown[] = [];
  const memory = { ...real, maintain: (options: { runId: string }) => (queued.push(options), real.maintain(options)) };
  const now = Date.parse("2026-12-01T09:00:00.000Z");
  const open = () => openLetter({ runtime: t.runtime, store: t.store, memory }, t.runId, { debugMode: false, now });
  const letter = await open();
  assert.equal(letter.li, KAI, "the guest who left one least recently");
  const user = t.calls.at(-1)!.messages.at(-1)!.content;
  // The seven newest are listed once, under their own heading; the two older ones are his memories in other prompts.
  const [above, listed] = user.split("EARLIER LETTERS (newest first; do not repeat)\n");
  assert.deepEqual(
    listed!.split("\n").slice(0, 8),
    [9, 8, 7, 6, 5, 4, 3].map((n) => `- KAI-LETTER-${n}`).concat(""),
    "his seven newest letters, and then the list ends",
  );
  assert.ok(!above!.includes("KAI-LETTER"), "no letter of his is sent as what he may know of the story");
  assert.ok(!user.includes("KAI-LETTER-2") && !user.includes("KAI-LETTER-1\n"), "nor one older than the list");
  // #2571 on #2572: the one memory says where it falls, as every small memory does.
  assert.match(
    above!,
    /What Kai may know of the story[^\n]*\n\[Before chapter 1 ended\] Ines and Kai cooked pancakes together at Ines's home\. 3 of the 5 steps/u,
    "his newest memory that is no letter",
  );
  assert.ok(!user.includes("MIR-LETTER"), "never another love interest's letter");
  // The letter kept is new canon for his memory: the write queues the upkeep, once (the day's second open reads back).
  assert.equal(queued.length, 1, "the opened letter queues memory upkeep");
  assert.equal((await idle(t, real)).phase, "ready");
  assert.equal((await open()).text, "A NEW LETTER");
  assert.equal(queued.length, 1);
  real.dispose();
});

test("#2572: the Home note, Read Him and Read Me never send a letter as their one memory, however many he left", async () => {
  const t = await hearthWorld("r-hearthslot-aaaaaa");
  const kai = { id: KAI, name: "Kai" };
  // #2571 on #2572: the one memory says where it falls, as every small memory does.
  const COOKED =
    "[Before chapter 1 ended] Ines and Kai cooked pancakes together at Ines's home. 3 of the 5 steps went right, and the dish came out fine.";
  // Kai cooked with her, then left a letter: the letter is his newest small memory, the round the one before it.
  await cook(t, KAI, "c-one-abcdef", "pancakes", 3, "2026-10-20T18:00:00.000Z");
  await keepLetters(t, lettersFrom(KAI, "KAI-LETTER", 1));
  const one = await upkeep(t);
  // A prompt that titles its memories has both; the readers that send one by its text alone take the round.
  assert.match(
    await recalledBy(one, t.runId, { reader: KAI }),
    /cooked pancakes[\s\S]*A letter Kai left[^\n]*\nKAI-LETTER-1/u,
  );
  assert.equal(await noteRecalledLine(one, t.runId, kai, false), COOKED, "the Home note's, and a letter's own prompt");
  assert.equal(await recalledLine(one, t.runId, kai, false), COOKED, "Read Him's and Read Me's");
  one.dispose();
  // Thirty long letters, more than his whole recall pool holds: the round is still what those readers take.
  const LONG = ` ${Array.from({ length: 150 }, (_, word) => `word${word}`).join(" ")}`;
  await keepLetters(t, lettersFrom(KAI, "KAI-LETTER", 30, LONG));
  const many = await upkeep(t);
  assert.match(await recalledBy(many, t.runId, { reader: KAI }), /A letter Kai left[^\n]*\nKAI-LETTER-30 word0/u);
  assert.equal(await noteRecalledLine(many, t.runId, kai, false), COOKED);
  assert.equal(await recalledLine(many, t.runId, kai, false), COOKED);
  // With nothing but letters, they send nothing.
  await changeState(t, (state) => ({ ...state, hearth: { ...hearthOf(state), cook: { rounds: [] } } }));
  assert.equal(await noteRecalledLine(many, t.runId, kai, false), "");
  assert.equal(await recalledLine(many, t.runId, kai, false), "");
  many.dispose();
});

test("#2722: each Cook together step is a game of its own, judged by pure rules from the round's seed", () => {
  const close = (actual: number, expected: number, message?: string) =>
    assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? "close"}: ${actual} is not ${expected}`);
  assert.deepEqual(COOK_STEPS, ["chop", "stir", "season", "cook", "plate"]);

  // The plan: the same seed plays the same round, every target within its range, every count reached.
  assert.deepEqual(cookPlan(42), cookPlan(42));
  assert.notDeepEqual(cookPlan(42), cookPlan(43));
  const plans = Array.from({ length: 500 }, (_, seed) => cookPlan(seed + 1));
  for (const plan of plans) {
    assert.ok(plan.band.start >= 0.35 && plan.band.start + plan.band.width <= 0.88 + 1e-9, "the band fits the meter");
    assert.ok(plan.zone.start >= 0 && plan.zone.start + plan.zone.width <= 1, "the zone fits the track");
    assert.ok(plan.plate.sweep >= 1.6 && plan.plate.sweep <= 2.4);
    assert.ok(!plateHit(plan.plate.rest, COOK_PAN_AT), "a plate standing still is never under the pan");
  }
  assert.deepEqual(
    [...new Set(plans.map((plan) => plan.chops))].sort((a, b) => a - b),
    [8, 9, 10, 11, 12],
  );
  assert.deepEqual(
    [...new Set(plans.map((plan) => plan.turns))].sort((a, b) => a - b),
    [2, 3],
  );

  // Chop: the plan's chops within four seconds of the first.
  assert.equal(chopHit({ chops: 10 }, 10, 4), true);
  assert.equal(chopHit({ chops: 10 }, 12, 2), true);
  assert.equal(chopHit({ chops: 10 }, 9, 1), false, "too few");
  assert.equal(chopHit({ chops: 10 }, 10, 4.01), false, "too slow");

  // Stir: the angle stirred round the pot, the short way between two pointer angles.
  const quarter = Math.PI / 2;
  close(stirDelta(0, quarter), quarter);
  close(stirDelta(quarter, 0), -quarter, "back the other way");
  close(stirDelta(Math.PI - 0.1, -Math.PI + 0.1), 0.2, "across the seam a small step on");
  close(stirDelta(-Math.PI + 0.1, Math.PI - 0.1), -0.2, "and a small step back");
  const circle = (steps: number, direction: 1 | -1) => {
    let last = Math.atan2(0, 1);
    let total = 0;
    for (let step = 1; step <= steps; step += 1) {
      const angle = (direction * step * 2 * Math.PI) / steps;
      const now = Math.atan2(Math.sin(angle), Math.cos(angle));
      total += stirDelta(last, now);
      last = now;
    }
    return total;
  };
  close(stirTurns(circle(36, 1)), 1, "a circle is one turn");
  close(circle(36, -1), -2 * Math.PI, "the other way round");
  close(stirTurns(circle(36, -1)), 1, "and counts the same");
  close(stirTurns(circle(36, 1) + circle(36, -1)), 0, "turning back takes it away");
  assert.equal(stirHit({ turns: 2 }, circle(72, 1) * 2, 6), true);
  assert.equal(stirHit({ turns: 2 }, circle(72, -1) * 2, 6), true, "either way round");
  assert.equal(stirHit({ turns: 2 }, circle(72, 1) * 1.9, 3), false, "not round enough");
  assert.equal(stirHit({ turns: 2 }, circle(72, 1) * 2, 6.01), false, "too slow");

  // Stir by keyboard: the next arrow round the circle is a quarter either way, anything else nothing.
  close(stirKeyTurn("ArrowRight", "ArrowDown"), quarter);
  close(stirKeyTurn("ArrowDown", "ArrowRight"), -quarter);
  close(stirKeyTurn("ArrowUp", "ArrowRight"), quarter, "on round past the top");
  close(stirKeyTurn("ArrowRight", "ArrowUp"), -quarter);
  for (const [last, key] of [
    [null, "ArrowRight"],
    ["ArrowRight", "ArrowRight"],
    ["ArrowRight", "ArrowLeft"],
    ["ArrowRight", "Enter"],
    ["toString", "ArrowRight"],
  ] as const)
    assert.equal(stirKeyTurn(last, key), 0, `${last} then ${key}`);
  let keyed = 0;
  let last: string | null = null;
  for (const key of [...STIR_KEYS, ...STIR_KEYS, "ArrowRight"]) {
    keyed += stirKeyTurn(last, key);
    last = key;
  }
  assert.equal(stirHit({ turns: 2 }, keyed, 5), true, "eight quarters are two turns");

  // Season: the pour fills the meter in 2.4 seconds and stops full; letting go inside the band hits.
  close(pourLevel(0), 0);
  close(pourLevel(1.2), 0.5);
  assert.equal(pourLevel(10), 1);
  assert.equal(pourLevel(-1), 0);
  const band = { start: 0.5, width: 0.18 };
  assert.equal(pourVerdict(band, 0.49), "little");
  assert.equal(pourVerdict(band, 0.5), "hit");
  assert.equal(pourVerdict(band, 0.67), "hit");
  assert.equal(pourVerdict(band, 0.69), "much");

  // Cook: the first game's press, back and forth along the track.
  close(cookMarker(0), 0);
  close(cookMarker(0.6), 0.5);
  close(cookMarker(1.2), 1);
  close(cookMarker(1.8), 0.5, "and back");
  assert.equal(cookHit({ start: 0.4, width: 0.19 }, 0.5), true);
  assert.equal(cookHit({ start: 0.4, width: 0.19 }, 0.6), false);

  // Plate: the plate slides end to end in its sweep, or stands at its rest; a drop within half its width lands.
  const plate = { sweep: 2, rest: 0.7 };
  close(platePlace(plate, 0, false), 0.12, "it starts at the far left");
  close(platePlace(plate, 1, false), 0.5);
  close(platePlace(plate, 2, false), 0.88, "at the far right");
  close(platePlace(plate, 3, false), 0.5, "and back");
  assert.equal(platePlace(plate, 1, true), 0.7, "reduced motion: it stands still");
  assert.equal(plateHit(0.5, 0.61), true);
  assert.equal(plateHit(0.5, 0.39), true);
  assert.equal(plateHit(0.5, 0.63), false);

  // Five steps, one hit or miss each: two make it fine and four delicious, as before.
  assert.equal(cookResult([true, false, false, false, false]), "burnt");
  assert.equal(cookResult([true, false, true, false, false]), "fine");
  assert.equal(cookResult([true, true, false, true, true]), "delicious");
});

test("#2572: a finished Cook together round is his private memory, in plain words from the round's own facts", async () => {
  const t = await hearthWorld("r-hearthcook-aaaaaa");
  await cook(t, KAI, "c-one-abcdef", "omelette", 5, "2026-12-01T10:00:00.000Z");
  await cook(t, KAI, "c-two-abcdef", "dumplings", 1, "2026-12-01T10:05:00.000Z");
  await cook(t, MIR, "c-three-abcdef", "soup", 2, "2026-12-01T10:10:00.000Z");
  const sources = await hearthSources(t, "cook:");
  assert.deepEqual(
    sources.map((source) => [source.id, source.kind, source.audience, source.content]),
    [
      [
        "cook:c-one-abcdef",
        "chat",
        [KAI],
        "Ines and Kai cooked an omelette together at Ines's home. 5 of the 5 steps went right, and the dish came out delicious.",
      ],
      [
        "cook:c-two-abcdef",
        "chat",
        [KAI],
        "Ines and Kai cooked dumplings together at Ines's home. 1 of the 5 steps went right, and the dish came out burnt.",
      ],
      [
        "cook:c-three-abcdef",
        "chat",
        [MIR],
        "Ines and Mireille cooked soup together at Ines's home. 2 of the 5 steps went right, and the dish came out fine.",
      ],
    ],
  );
  assert.equal(
    sources[0]!.title,
    "Cooking together with Kai at the protagonist's home (private: only Kai and the protagonist know how it went)",
  );
  for (const source of sources) assert.doesNotMatch(source.content, /\b(?:he|him|his|she|her)\b/iu, "no pronouns");
  assert.ok(sources[0]!.order! < sources[1]!.order!, "in the order they were cooked");

  const memory = await upkeep(t);
  assert.match(await recalledBy(memory, t.runId, { reader: KAI }), /cooked an omelette/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { reader: KAI }), /cooked soup/u);
  assert.match(await recalledBy(memory, t.runId, { reader: MIR }), /cooked soup/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { reader: MIR }), /omelette|dumplings/u);
  assert.doesNotMatch(await recalledBy(memory, t.runId, { cast: [] }), /cooked/u);
  assert.equal(t.calls.length, 0, "a round's memory is its own record: no model call");
  memory.dispose();
});

test("#2572: a letter or a round of a love interest the run no longer has is no memory; a held guest keeps his", async () => {
  const t = await hearthWorld("r-hearthgone-aaaaaa");
  await keepLetters(t, [
    { id: letterId("2026-11-29"), li: KAI, day: "2026-11-29", text: "KAI-LETTER", opened: "2026-11-29T20:00:00.000Z" },
    { id: letterId("2026-11-30"), li: MIR, day: "2026-11-30", text: "MIR-LETTER", opened: "2026-11-30T20:00:00.000Z" },
  ]);
  await cook(t, KAI, "c-kai-abcdef", "pancakes", 4, "2026-11-30T21:00:00.000Z");
  await cook(t, MIR, "c-mir-abcdef", "soup", 3, "2026-11-30T21:05:00.000Z");
  // Kai's grievance with her stands: nothing at home is done with him, and no letter of his waits.
  await changeState(t, (state) => withMireillesPrivateRows(state, { rupture: true }));
  const held = await t.state();
  assert.equal(waitingLetter(held, "2026-12-01")?.li, MIR, "a held guest leaves no new letter");
  assert.throws(() =>
    finishCookRound(
      held,
      { gameId: "c-held-abcdef", li: KAI, dish: "soup", hits: COOK_STEPS.map(() => true) },
      { at: "2026-12-01T10:00:00.000Z", dayKey: "2026-12-01" },
    ),
  );
  // What he left and cooked before is still his to remember.
  const ids = async () => (await readMemorySources(t.store, t.runId)).map((source) => source.id);
  assert.deepEqual(
    (await ids()).filter((id) => /^(?:letter|cook):/u.test(id)),
    ["letter:l-2026-11-29", "letter:l-2026-11-30", "cook:c-kai-abcdef", "cook:c-mir-abcdef"],
  );
  const memory = await upkeep(t);
  assert.match(await recalledBy(memory, t.runId, { reader: KAI }), /KAI-LETTER[\s\S]*cooked pancakes/u);
  memory.dispose();

  // Mireille leaves the run: her letter and her round are nobody's memory, and Kai's stay.
  await changeState(t, (state) => {
    const { [MIR]: _gone, ...lis } = state.lis;
    return { ...state, lis };
  });
  assert.deepEqual(
    (await ids()).filter((id) => /^(?:letter|cook):/u.test(id)),
    ["letter:l-2026-11-29", "cook:c-kai-abcdef"],
  );
});

test("#2572: time at her home is his own chapter, and once summarized a main chapter reads it in the timeline", async () => {
  const t = await hearthWorld("r-hearthscene-aaaaaa", [json(beatReply()), summarizer, summarizer]);
  // The story's own memory, its upkeep counted here and run below, so what a prompt gets before it is told apart.
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  let queued = 0;
  t.deps.memory = { ...memory, maintain: async () => ((queued += 1), true) };
  await completeMain(t, 1, "2026-11-01T10:00:00.000Z");
  // Spend time: the scene is made with no call, written when the reader opens it, and read to its end.
  const { key } = await startVisit(t.deps, t.runId, KAI, "talk");
  assert.equal(key, homeSceneKey(KAI, 1));
  const written = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  const before = queued;
  const read = await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, { key, i: "0" });
  assert.equal(read.body.chapterDone, true, JSON.stringify(read.body));
  assert.equal(queued, before + 1, "the read that ends the scene queues memory upkeep, as any chapter's does");

  // It is canon: his own chapter, private to him, after the main chapter read before it.
  const TITLE = `Kai's own story chapter "At Home with Kai" (private: only the people in its scenes know what happened in it)`;
  const source = (await readMemorySources(t.store, t.runId)).find((entry) => entry.id === key);
  assert.deepEqual([source?.kind, source?.audience, source?.title], ["character-story", [KAI], TITLE]);
  assert.match(source!.content, /Kai: You came back\. How inefficient of you\./u);
  assert.equal(Math.floor(source!.order! / 10000), 1);

  // The next main chapter, led by Mireille: its plan, and a scene of it Kai is not in.
  const plan = { job: "structured" as const, continues: "main" as const, cached: {}, lastStory: true, cast: [MIR] };
  // Until the timeline covers it, the storyline chapters' prompts are given it whoever is in them: in full while it has
  // no summary, once, in the part every call of the chapter shares, private between her and him.
  for (const cast of [[MIR], [SOL], [MIR, KAI]]) {
    const context = await recallText({ store: t.store }, t.runId, { ...plan, cast });
    assert.ok(context.text.includes(`# Canon in full: ${HOME_BRIDGE}\n`), context.text);
    assert.equal(context.text.split("How inefficient").length, 2);
    assert.ok(!context.recalls?.text.includes("How inefficient"));
  }
  // Any other prompt keeps it his own, as before: Kai's messages have it, Mireille's do not.
  const his = await recallText({ store: t.store }, t.runId, { job: "chat", reader: KAI });
  assert.ok(his.text.includes(`# Canon in full: [After chapter 1] ${TITLE}\n`), his.text);
  assert.ok(
    !(await recallText({ store: t.store }, t.runId, { job: "chat", reader: MIR })).text.includes("inefficient"),
  );

  // Memory upkeep summarizes it and adds its summary to the timeline, after the chapter it followed.
  await upkeep(t, memory);
  memory.dispose();
  const saved = t.fake.rows.get(memoryId(t.runId))!.data as { overview: { content: string } };
  assert.deepEqual(
    parseTimeline(saved.overview.content).entries.map((entry) => entry.key),
    [JSON.stringify(["chapter", "main-1"]), JSON.stringify(["character-story", key])],
  );
  // Now every main prompt has it, whoever is in it: in the timeline, under its tag, titled private, and only there.
  for (const cast of [[MIR], [SOL], []]) {
    const { text } = await recallText({ store: t.store }, t.runId, { ...plan, cast });
    const timeline = text.slice(text.indexOf("# Canon to date\n"));
    assert.ok(timeline.startsWith(`# Canon to date\n[After chapter 1] ${TITLE}\n`), text);
    assert.match(timeline, /Kai: You came back\. How inefficient of you\./u, "by its summary");
    assert.equal(text.split("How inefficient").length, 2, text);
    assert.ok(!text.includes("private between Ines and Kai"));
  }
});

/** A home scene's title in the storyline chapters' prompts until the timeline covers it (S/story/canon.ts). */
const HOME_BRIDGE = `[After chapter 1] "At Home with Kai" (a side story set between main chapters, now in the past, which the main story does not pick up from; private between Ines and Kai; nobody else knows what happened in it)`;

test("#2572: the next chapter another leads is planned and written with her time at home with him, before its summary", async () => {
  // The reported path: she reads a Spend time scene to its end and plans the next main chapter straight away, before
  // Memory has summarized the scene. The plan's story context is what every scene of the chapter sends.
  const RUN_KEY = "r-hearthbridge-aaaaaa";
  const plans = planReply({
    foil: "Sol",
    nodes: [{ kind: "beat", guide: "Mireille opens the ledger at dawn.", cast: [MIR] }, ...planReply().nodes.slice(1)],
  });
  const isPlan = (messages: Array<{ role: string; content: string }>) =>
    messages.some((message) => message.role === "system" && message.content.includes("chapter planner"));
  const t = await hearthWorld(
    RUN_KEY,
    Array.from(
      { length: 20 },
      () => (messages: Array<{ role: string; content: string }>) => json(isPlan(messages) ? plans : beatReply()),
    ),
  );
  await completeMain(t, 1, "2026-11-01T10:00:00.000Z");
  // A bond story with Mireille, then the home scene with Kai.
  await completeMain(t, 0, "2026-11-01T10:30:00.000Z", {
    key: `story-bond-${MIR}-11`,
    kind: "story",
    number: undefined,
    li: MIR,
    title: "The Ledger Room",
    bond: { rank: 11, reveal: "She keeps every page she ever forged." },
  });
  const { key } = await startVisit(t.deps, t.runId, KAI, "talk");
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" })).status, 200);
  const read = await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, { key, i: "0" });
  assert.equal(read.body.chapterDone, true, JSON.stringify(read.body));

  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: MIR });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const main2 = (i: number) => ({ key: "main-2", i: String(i) });
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, main2(0))).status, 200);
  await t.settle();
  const planned2 = t.calls.findIndex((call) => isPlan(call.messages));
  const plan = t.calls[planned2]!.messages;
  const first = t.calls
    .slice(planned2)
    .find((call) => /Narrate node 1 of/u.test(call.messages.at(-1)!.content))!.messages;
  const told = `# Canon in full: ${HOME_BRIDGE}\n`;
  assert.ok(plan[0]!.content.includes(told), plan[0]!.content);
  assert.match(plan[0]!.content, /How inefficient of you/u);
  assert.equal(first[0]!.content, plan[0]!.content, "a scene Kai is not in shares the plan's story context");
  // It is no last Character Story: the bond story before it still is, and still hands off to this chapter.
  assert.match(
    plan[0]!.content,
    /# Last Character Story in full: \[Character Story 1, after chapter 1\] "The Ledger Room"/u,
  );
  assert.match(plan.at(-1)!.content, /The Ledger Room/u, "the hand-off");
  const context = { job: "narration" as const, continues: "main" as const, cached: {}, lastStory: true, cast: [SOL] };
  assert.equal((await recallText({ store: t.store }, t.runId, context)).handOff, "The Ledger Room");

  // By its summary once it has one and the timeline does not cover it yet.
  const homeKey = JSON.stringify(["character-story", key]);
  await saveStoryMemory(t.store, t.runId, { summaries: { [homeKey]: "HOME-SUMMARY" } });
  const summarized = (await recallText({ store: t.store }, t.runId, context)).text;
  assert.ok(summarized.includes(`# Recent canon summary: ${HOME_BRIDGE}\nHOME-SUMMARY`), summarized);
  assert.ok(!summarized.includes("How inefficient"));
  // Once the timeline covers it, the chapter already planned keeps it in every later scene, as its plan had it.
  const TITLE = `Kai's own story chapter "At Home with Kai" (private: only the people in its scenes know what happened in it)`;
  await saveStoryMemory(t.store, t.runId, {
    entries: [{ key: homeKey, title: TITLE, text: "HOME-SUMMARY" }],
    summaries: { [homeKey]: "HOME-SUMMARY" },
  });
  const covered = (await recallText({ store: t.store }, t.runId, context)).text;
  assert.ok(!covered.includes("private between Ines and Kai") && covered.includes(`${TITLE}\nHOME-SUMMARY`), covered);
  const before = t.calls.length;
  const read0 = await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, main2(0));
  assert.equal(read0.status, 200, JSON.stringify(read0.body));
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, main2(1))).status, 200);
  await t.settle();
  const later = t.calls.slice(before);
  assert.ok(later.length > 0, "a scene written after the timeline covered it");
  for (const call of later) assert.equal(call.messages[0]!.content, plan[0]!.content);
});

test("#2572: a round cooked while her home scene is being summarized queues the upkeep again, so the summary is written", async () => {
  const RUN_KEY = "r-hearthrace-aaaaaa";
  const t = await hearthWorld(RUN_KEY, [summarizer, json(beatReply()), summarizer, summarizer]);
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  let queued = 0;
  t.deps.memory = { ...memory, maintain: (options) => ((queued += 1), memory.maintain(options)) };
  const hearth = hearthRoutes(t, RUN_KEY);
  await completeMain(t, 1, "2026-11-01T10:00:00.000Z");
  await upkeep(t, memory);
  const { key } = await startVisit(t.deps, t.runId, KAI, "talk");
  assert.equal((await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" })).status, 200);
  // The next model call is the scene's summary: its reply is held back until the round below is saved.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let begun!: () => void;
  const summarizing = new Promise<void>((resolve) => (begun = resolve));
  const resolveModel = t.runtime.languageModels.resolveForRequest;
  t.runtime.languageModels.resolveForRequest = async (request) => {
    const model = await resolveModel(request);
    return {
      ...model,
      chatComplete: async (messages, options) => {
        const reply = await model.chatComplete(messages, options);
        begun();
        await gate;
        return reply;
      },
    };
  };
  try {
    const read = await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, { key, i: "0" });
    assert.equal(read.body.chapterDone, true, JSON.stringify(read.body));
    await within(summarizing, "the home scene's summary call");
    assert.equal(t.calls.length, 3, "main chapter 1's summary, the scene, and the scene's summary on its way");
    // She cooks with him meanwhile: the round is a new memory source, so the kit does not save the summary in flight.
    const before = queued;
    const body = { gameId: "c-race-abcdef", li: KAI, dish: "soup", hits: COOK_STEPS.map(() => true) };
    assert.equal((await hearth("/runs/:run/hearth/cook", body)).replay, false);
    assert.equal(queued, before + 1, "a new round queues memory upkeep");
    // The queued upkeep folds into the job that is running, which then goes round once more.
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    release();
    assert.equal((await idle(t, memory)).phase, "ready", "not left stale until some later prompt's recall");
    const saved = t.fake.rows.get(memoryId(t.runId))!.data as { overview: { content: string } };
    assert.deepEqual(
      parseTimeline(saved.overview.content).entries.map((entry) => entry.key),
      [JSON.stringify(["chapter", "main-1"]), JSON.stringify(["character-story", key])],
      "her time at home with him is in the timeline",
    );
    assert.equal(t.calls.length, 4, "the summary the round landed on was paid for and written again, once");
    assert.match(await recalledBy(memory, t.runId, { reader: KAI }), /Ines and Kai cooked soup together/u);
    // The same round sent again changes nothing, and queues nothing.
    assert.equal((await hearth("/runs/:run/hearth/cook", body)).replay, true);
    assert.equal(queued, before + 1);
  } finally {
    release();
    memory.dispose();
  }
});

test("#2571 on #2572: letters, Cook together rounds and time at her home say between which chapters they happened", async () => {
  const t = await hearthWorld("r-hearthwhere-aaaaaa");
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  await completeMain(t, 1, "2026-11-01T10:00:00.000Z");
  // After chapter 1: a letter from Kai, a round cooked with him and an afternoon at her home with him.
  const letter = (day: string, text: string) => ({
    id: letterId(day),
    li: KAI,
    day,
    text,
    opened: `${day}T20:00:00.000Z`,
  });
  await keepLetters(t, [letter("2026-11-02", "KAI-LETTER-ONE")]);
  await cook(t, KAI, "c-where-abcdef", "soup", 2, "2026-11-03T18:00:00.000Z");
  const home = homeSceneKey(KAI, 1);
  await completeMain(t, 0, "2026-11-03T19:00:00.000Z", {
    key: home,
    kind: "story",
    number: undefined,
    li: KAI,
    lead: KAI,
    title: "At Home with Kai",
    nodes: [{ i: 0, kind: "beat", guide: "Time at home.", cast: [KAI] }],
  });
  const LETTER =
    "A letter Kai left at the protagonist's home (private: only Kai and the protagonist know what it says)";
  const COOKING =
    "Cooking together with Kai at the protagonist's home (private: only Kai and the protagonist know how it went)";
  // Until chapter 2 is completed, each is "after chapter 1", as every other small memory is.
  const before = await recalledBy(memory, t.runId, { reader: KAI });
  assert.ok(before.includes(`[After chapter 1] ${LETTER}\nKAI-LETTER-ONE`), before);
  assert.ok(before.includes(`[After chapter 1] ${COOKING}\nInes and Kai cooked soup`), before);

  // Chapter 2, then a second letter after it.
  await completeMain(t, 2, "2026-11-05T10:00:00.000Z");
  await keepLetters(t, [letter("2026-11-02", "KAI-LETTER-ONE"), letter("2026-11-06", "KAI-LETTER-TWO")]);
  const after = await recalledBy(memory, t.runId, { reader: KAI });
  assert.ok(after.includes(`[Between chapters 1 and 2] ${LETTER}\nKAI-LETTER-ONE`), after);
  assert.ok(after.includes(`[Between chapters 1 and 2] ${COOKING}\nInes and Kai cooked soup`), after);
  assert.ok(after.includes(`[After chapter 2] ${LETTER}\nKAI-LETTER-TWO`), after);
  // The home scene not covered by the timeline yet goes into the next storyline chapter under the same words.
  const { text } = await recallText({ store: t.store }, t.runId, {
    job: "structured",
    continues: "main",
    cached: {},
    lastStory: true,
    cast: [MIR],
  });
  assert.ok(
    text.includes(`# Canon in full: ${HOME_BRIDGE.replace("[After chapter 1]", "[Between chapters 1 and 2]")}\n`),
    text,
  );
  memory.dispose();
});

test("the chapter planner (P5) and the beat narrator (P6) carry the knowledge boundary", () => {
  const bible = (): Bible => ({
    ...normalizeBible({})!,
    age: 30,
    pronouns: { subject: "he", object: "him", possessive: "his" },
    mask: { presents: "Courteous", tells: ["taps the rail", "too still", "looks at the door"] },
    secrets: [{ id: "s", truth: "He broke the telescope.", tells: ["avoids the dome"], revealAt: { stage: 4 } }],
  });
  const units = [
    { ...normalizeUnit({}), id: KAI, name: "Kai", bible: bible() },
    { ...normalizeUnit({}), id: MIR, name: "Mireille", bible: bible() },
  ];
  const world = normalizeWorld({ connections: { narration: "conn-story" } });
  const player = { ...normalizePlayer({}), name: "Ava" };
  const state = normalizeState({ lis: { [KAI]: {}, [MIR]: {} } });
  const nodes: ChapterNode[] = [
    { i: 0, kind: "beat", guide: "They meet at the observatory.", cast: [KAI, MIR] },
    { i: 1, kind: "confrontation", guide: "Kai and Ava argue about the telescope.", cast: [KAI] },
  ];
  const plan = chapterPlanMessages({ world, player, units, state, number: 1, lead: KAI, memory: "" });
  const beat = beatMessages({
    world,
    player,
    units,
    state,
    chapter: { kind: "main", number: 1, title: "The Observatory", lead: KAI, foil: MIR, nodes },
    node: nodes[0]!,
    storySoFar: [],
    memory: "",
  });
  for (const [name, messages] of [
    ["P5", plan],
    ["P6", beat],
  ] as const) {
    // In the story context they share (#2066).
    assert.ok(messages[0]!.content.includes(forgeKnowledgeBoundary), `${name} carries the knowledge boundary`);
    assert.equal(messages[0]!.cacheBreakpoint, true);
  }
});

test("only a prompt a later call continues is marked past its story context, and P5 only on the scenes' connection (#2091)", () => {
  const units = [
    { ...normalizeUnit({}), id: KAI, name: "Kai", bible: normalizeBible({})! },
    { ...normalizeUnit({}), id: MIR, name: "Mireille", bible: normalizeBible({})! },
  ];
  const world = normalizeWorld({ connections: { narration: "conn-story" } });
  const player = { ...normalizePlayer({}), name: "Ava" };
  const state = normalizeState({ lis: { [KAI]: {}, [MIR]: {} } });
  const nodes: ChapterNode[] = [
    { i: 0, kind: "beat", guide: "They meet at the observatory.", cast: [KAI] },
    { i: 1, kind: "beat", guide: "The bell.", cast: [KAI] },
    { i: 2, kind: "confrontation", guide: "Kai and Ava argue.", cast: [KAI] },
  ];
  const chapter = { kind: "main" as const, number: 1, title: "The Observatory", lead: KAI, foil: MIR, nodes };
  const input = { world, player, units, state, chapter, storySoFar: ["SCENE-1", "SCENE-2"], memory: "" };
  const marks = (messages: Array<{ cacheBreakpoint?: boolean }>) =>
    messages.map((message) => !!message.cacheBreakpoint);
  const plan = (sharesCache?: boolean) =>
    chapterPlanMessages({
      world,
      player,
      units,
      state,
      number: 1,
      lead: KAI,
      memory: "",
      ...(sharesCache === undefined ? {} : { sharesCache }),
    });
  assert.deepEqual(marks(plan()), [true, false, false]);
  assert.deepEqual(
    marks(plan(false)),
    [false, false, false],
    "nothing reads a plan's cache on a connection of its own",
  );
  // A scene's instructions and settled scenes are continued by the next scene; a Confrontation's and a Closer's are not.
  // The chapter part (#2710) is shared by every scene of the chapter, the Confrontation and the Closer included.
  assert.deepEqual(marks(beatMessages({ ...input, node: nodes[1]! })), [true, true, true, true, false]);
  for (const build of [confrontationMessages, closerMessages]) {
    assert.deepEqual(marks(build({ ...input, node: nodes[2]!, li: KAI })), [true, true, false, false, false]);
  }
});
