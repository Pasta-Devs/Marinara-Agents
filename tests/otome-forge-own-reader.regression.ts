// Otome Forge's knowledge boundary across M2b and M3: another love interest's route or repair chapter never reaches a
// love interest's message of the day (P16), line pack (P15) or chat reply (P17), through recall, the ledgers or the
// grievances and disclosures it left behind, while the shared story and their own chapters do; since 0.6.17 a route or
// repair chapter is summarized into the overview of the whole timeline, titled private, and reaches another love
// interest's chat reply only there; a closed phone session stays a `chat` source for its own love interest beside the
// private chapters, out of the overview, and never reaches another one's reply.
// 2026-12-08 (#2673, #2674, the maintainer's): the open promises a chapter summary recorded reach the planners that may
// know them, right after the open conflicts, and his own reach his chat reply, as do his newest relationship lines,
// each capped and oldest first; with none, the chat reply is as it was. The note sends what it sent.
import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import type {
  Beat,
  Chapter,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import { ensureLinePacks } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/lines.ts";
import { serveNote } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/note.ts";
import {
  beatId,
  chapterId,
  runDocTarget,
  stateId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  createOtomeMemory,
  type OtomeMemory,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/memory.ts";
import { readMemorySources } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/sources.ts";
import { sendMessage } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/chat.ts";
import {
  closeAndRemember,
  closeJobKey,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/memory.ts";
import {
  chatReplyMessages,
  ledgerBlock,
  ownView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { recallText } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import { KAI, MIR, json, storyWorld } from "./fixtures/otome-forge-story.ts";

type Messages = CapabilityLanguageModelMessage[];
// #2066: a story prompt opens with the shared story context, then its own instructions: both are system messages.
const system = (messages: Messages) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
const text = (messages: Messages) => messages.map((message) => message.content).join("\n");
const kindOf = (messages: Messages) =>
  system(messages).includes("message of the day")
    ? "note"
    : system(messages).includes("pre-written Home lines")
      ? "pack"
      : system(messages).includes("in your private message thread")
        ? "chat"
        : system(messages).includes("have just finished exchanging messages")
          ? "chat-memory"
          : "summary";

const times = (prefix: string) => ({
  morning: [`${prefix} m1.`, `${prefix} m2.`, `${prefix} m3.`],
  day: [`${prefix} d1.`, `${prefix} d2.`, `${prefix} d3.`],
  night: [`${prefix} n1.`, `${prefix} n2.`, `${prefix} n3.`],
});
const many = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}.`);

/**
 * Answers each prompt by its kind. The summarizer keeps a source's marked lines (`MARKER: …`), never its prose, so its
 * text stands for its summary; an overview adds each record to the one before.
 */
function reply(messages: Messages): string {
  switch (kindOf(messages)) {
    case "note":
      return json({
        text: "The lamp room was warm today.",
        face: "tender",
        mood: { word: "calm", reason: "quiet harbour" },
      });
    case "pack":
      return json({
        tap: { head: times("Head"), cheek: times("Cheek"), hand: times("Hand"), heart: times("Heart") },
        annoyed: many("Enough", 4),
        cold: many("Cold", 6),
        comfort: many("Rest", 8),
        claw: {
          cheer: many("Go", 4),
          cheat: many("Tilt", 3),
          win: many("Won", 3),
          miss: many("Missed", 3),
          plush: many("Plush", 3),
        },
        kitty: {
          start: many("Deal", 2),
          good: many("Match", 3),
          cheat: many("Swap", 3),
          caught: many("Caught", 2),
          win: many("Yours", 3),
          lose: many("Mine", 3),
        },
        pinball: {
          start: many("Pin start", 2),
          turn: many("Pin turn", 2),
          cheer: many("Pin cheer", 2),
          good: many("Pin good", 3),
          proud: many("Pin proud", 2),
          oops: many("Pin oops", 2),
          win: many("Pin win", 3),
          lose: many("Pin lose", 3),
          draw: many("Pin draw", 2),
        },
        cook: {
          start: many("Cook start", 2),
          hit: many("Cook hit", 3),
          miss: many("Cook miss", 3),
          burnt: many("Cook burnt", 2),
          fine: many("Cook fine", 2),
          delicious: many("Cook delicious", 2),
        },
      });
    case "chat":
      return json({ messages: [{ text: "Awake. Barely." }], suggestions: ["Sleep.", "Me too."] });
    case "chat-memory":
      return json({ memory: "PRIVATE-PHONE-KAI: Kai admitted the bell keeps him up.", quote: "Awake. Barely." });
    default: {
      const input = JSON.parse(messages.at(-1)!.content);
      const marked = (text: string) =>
        text
          .split("\n")
          .filter((line) => /^[A-Z][A-Z-]+:/u.test(line))
          .join(" ");
      if (input.source) return json({ summary: `${input.source.title}: ${marked(input.source.content)}` });
      const records = input.records.map((record: { content: string }) => record.content);
      return json({ summary: [input.previousOverview, ...records].filter(Boolean).join(" ") });
    }
  }
}

/** The prompt without its "# Canon to date" timeline, which tells everyone the storyline (#2066: up to the next block). */
const beyondOverview = (prompt: string) => prompt.replace(/# Canon to date\n[^]*?(?=\n\n# |\n\n[A-Z]{2}|$)/u, "");
/** The timeline alone. */
const overviewOf = (prompt: string) => /# Canon to date\n([^]*?)(?=\n\n# |\n\n[A-Z]{2}|$)/u.exec(prompt)?.[1] ?? "";

const at = (hour: number) => `2026-10-28T${String(hour).padStart(2, "0")}:00:00.000Z`;

async function boundaryWorld() {
  const t = await storyWorld({ runKey: "r-own-aaaaaa", replies: Array.from({ length: 80 }, () => reply) });
  /** Completes a chapter whose node i reads lines[i] (one segment, or several). */
  const complete = async (
    chapter: Omit<Chapter, "tags" | "summary" | "ledger" | "connectionId">,
    ...lines: (string | string[])[]
  ) => {
    await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, chapter.key)), normalizeChapter, () => ({
      tags: [],
      summary: "",
      ledger: { relationship: [], conflict: [], offscreen: [] },
      connectionId: "conn-text",
      ...chapter,
    }));
    for (const [i, line] of lines.entries()) {
      const beat: Beat = {
        key: chapter.key,
        i,
        kind: "beat",
        places: [],
        segments: [line].flat().map((text) => ({ speaker: "", text })),
        choices: [],
        choiceCanon: {},
        effects: {},
        applied: {},
        musicMood: "tense",
        readThrough: 0,
        written: { at: chapter.plannedAt, connectionId: "conn-text", model: "fake" },
        rewrites: 0,
      };
      await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, chapter.key, i)), normalizeBeat, () => beat);
    }
    await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      chapters: {
        ...state.chapters,
        [chapter.key]: { beatsRead: lines.length, completed: chapter.plannedAt, applied: [] },
      },
    }));
  };
  const node = (li: string, count = 1) =>
    Array.from({ length: count }, (_, i) => ({ i, kind: "beat" as const, guide: "The scene.", cast: [li] }));
  // A node at the narrator's length (BEAT_WORDS, about 650 words, in 13 segments), so a route chapter outgrows P17's
  // small budget.
  const prose = (n: number) =>
    Array.from({ length: 13 }, (_, k) =>
      Array.from({ length: 50 }, (_, w) => `tower${(n * 650 + k * 50 + w) % 211}`).join(" "),
    );
  await complete(
    { key: "main-1", kind: "main", number: 1, lead: KAI, title: "Night 1", nodes: node(KAI), plannedAt: at(9) },
    "SHARED-QUAY: the lanterns along the quay go dark.",
  );
  await complete(
    {
      key: `route-${MIR}-2`,
      kind: "route",
      li: MIR,
      lead: MIR,
      title: "Mireille's Ledger",
      nodes: node(MIR),
      plannedAt: at(10),
    },
    "PRIVATE-LEDGER: Mireille shows Ines the forged pages.",
  );
  await complete(
    {
      key: `repair-${MIR}-1`,
      kind: "repair",
      li: MIR,
      lead: MIR,
      title: "Making It Right",
      nodes: node(MIR),
      plannedAt: at(11),
    },
    "PRIVATE-REPAIR: Mireille gives back the key she took.",
  );
  await complete(
    {
      key: `route-${KAI}-2`,
      kind: "route",
      li: KAI,
      lead: KAI,
      title: "The Bell Tower",
      nodes: node(KAI, 4),
      plannedAt: at(12),
    },
    ["KAI-ROUTE-OPENING: Kai unlocks the tower.", ...prose(0)],
    prose(1),
    prose(2),
    [...prose(3), "KAI-OWN-ROUTE: Kai rings the bell for Ines alone."],
  );
  // What Mireille's own chapters left on Kai's rows, beside what the shared story left.
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => {
    const kai = state.lis[KAI]!;
    return {
      ...state,
      ledgers: {
        ...state.ledgers,
        relationship: [
          { key: "main-1", li: KAI, line: "MAIN-RELATIONSHIP-KAI: he let her hold the lamp." },
          { key: `repair-${MIR}-1`, li: KAI, line: "MIR-REPAIR-RELATIONSHIP-KAI: he saw the key change hands." },
        ],
        offscreen: [
          { key: "main-1", li: KAI, line: "MAIN-OFFSCREEN-KAI: Kai rewired the bell." },
          { key: `route-${MIR}-2`, li: KAI, line: "MIR-ROUTE-OFFSCREEN-KAI: Kai watched Mireille burn a page." },
        ],
        // #2673: a promise of Kai's made in Mireille's repair chapter is hers to know, as its lines are.
        promises: [
          {
            id: "p1",
            li: KAI,
            line: "MAIN-PROMISE-KAI: he will ring the bell for her.",
            key: "main-1",
            chapter: 1,
            status: "open",
          },
          {
            id: "p2",
            li: KAI,
            line: "MIR-REPAIR-PROMISE-KAI: he will keep her key.",
            key: `repair-${MIR}-1`,
            chapter: 1,
            status: "open",
          },
        ],
      },
      lis: {
        ...state.lis,
        [KAI]: {
          ...kai,
          grievances: [
            {
              id: "g-1",
              li: KAI,
              by: "li",
              text: "KAI-MAIN-GRIEVANCE: the lamp.",
              severity: "minor",
              opened: "main-1/0",
              status: "open",
            },
            {
              id: "g-2",
              li: KAI,
              by: "li",
              text: "MIR-ROUTE-GRIEVANCE: the burned page.",
              severity: "minor",
              opened: `route-${MIR}-2/0`,
              status: "open",
            },
          ],
          disclosures: [
            { text: "KAI-MAIN-DISCLOSURE: she fears the sea.", at: at(9), ref: "main-1/0" },
            { text: "MIR-REPAIR-DISCLOSURE: she kept the key.", at: at(11), ref: `repair-${MIR}-1/0` },
          ],
        },
      },
    };
  });
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  const ready = async () => {
    await memory.maintain({ runId: t.runId });
    for (let turn = 0; turn < 4000 && (await memory.status(t.runId)).phase === "pending"; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal((await memory.status(t.runId)).phase, "ready", "the story memory is ready");
  };
  const recalls: unknown[] = [];
  const watched: OtomeMemory = {
    ...memory,
    recall: (options) => {
      recalls.push(options);
      return memory.recall(options);
    },
  };
  const background = createBackgroundQueue(t.runtime);
  const deps = { ...t.deps, memory: watched, background };
  const prompts = (kind: string) =>
    t.calls.filter((call) => kindOf(call.messages) === kind).map((call) => text(call.messages));
  return { ...t, memory, ready, recalls, background, deps, prompts };
}

const MIREILLE_ONLY = [
  "PRIVATE-LEDGER",
  "PRIVATE-REPAIR",
  "Mireille's Ledger",
  "Making It Right",
  "MIR-REPAIR-RELATIONSHIP-KAI",
  "MIR-ROUTE-OFFSCREEN-KAI",
  "MIR-ROUTE-GRIEVANCE",
  "MIR-REPAIR-DISCLOSURE",
  "MIR-REPAIR-PROMISE-KAI",
];
const leaked = (prompt: string) => MIREILLE_ONLY.filter((marker) => prompt.includes(marker));

test("another love interest's route or repair chapter never reaches a note, a line pack or a chat reply", async () => {
  const t = await boundaryWorld();
  try {
    await t.ready();
    const sources = await readMemorySources(t.store, t.runId);
    assert.deepEqual(
      sources.map((source) => [source.id, source.kind, source.audience ?? null]),
      [
        ["main-1", "chapter", null],
        [`route-${MIR}-2`, "chapter", [MIR]],
        [`repair-${MIR}-1`, "chapter", [MIR]],
        [`route-${KAI}-2`, "chapter", [KAI]],
      ],
      "Mireille's own chapters are hers",
    );

    // P16: Kai's note. His latest off-screen line is the shared story's, never one Mireille's route left behind.
    await serveNote(t.deps, t.runId, KAI, { debugMode: false });
    const [note] = t.prompts("note");
    assert.ok(note, "the note was written");
    assert.deepEqual(leaked(note), [], "nothing of Mireille's own chapters in Kai's note");
    assert.ok(note.includes("MAIN-OFFSCREEN-KAI"), "his off-screen line from the shared story");
    // #2673, #2674: his promises and how things moved are P17's alone; the note sends what it sent.
    assert.ok(!note.includes("MAIN-PROMISE-KAI") && !note.includes("How things have moved"), "the note as it was");
    assert.ok(
      note.includes("KAI-MAIN-GRIEVANCE") && note.includes("KAI-MAIN-DISCLOSURE"),
      "his own grievance and disclosure",
    );
    const noteRecall = t.recalls[0] as { reader?: string; query?: unknown };
    assert.equal(noteRecall.reader, KAI, "the note recalls as Kai's own reader");
    // #2430: it reads only the newest memory he holds, so nothing cues it: no row of anyone's goes to an embedder.
    assert.equal(noteRecall.query, undefined, "recall is cued by nothing");

    // P15: Kai's line pack reads only his card and stage.
    assert.deepEqual(await ensureLinePacks(t.deps, t.runId, [KAI], { debugMode: false }), [KAI]);
    for (let turn = 0; turn < 400 && !t.prompts("pack").length; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const [pack] = t.prompts("pack");
    assert.ok(pack, "the line pack was written");
    assert.deepEqual(leaked(pack), [], "nothing of Mireille's own chapters in Kai's line pack");
    assert.ok(!pack.includes("KAI-OWN-ROUTE") && !pack.includes("SHARED-QUAY"), "a pack reads no story at all");

    // P17: Kai's reply knows the shared story and his own route, Mireille's only as the overview tells it; hers knows
    // her own. His route, his newest chapter, goes in whole as the previous chapter, as GF's chat gets it.
    await sendMessage(t.deps, t.runId, KAI, { text: "Are you awake?" }, { debugMode: false });
    const [kaiChat] = t.prompts("chat");
    assert.deepEqual(leaked(beyondOverview(kaiChat!)), [], "nothing of Mireille's own chapters beyond the overview");
    assert.match(overviewOf(kaiChat!), /Mireille's Ledger[^]*PRIVATE-LEDGER/u, "hers, titled private");
    assert.ok(kaiChat!.includes("SHARED-QUAY") && kaiChat!.includes("KAI-OWN-ROUTE"), "the shared story and his own");
    assert.ok(
      kaiChat!.includes('# Previous chapter in full: [After chapter 1] Kai\'s own route chapter "The Bell Tower"') &&
        kaiChat!.includes("KAI-ROUTE-OPENING") &&
        kaiChat!.includes("tower210"),
      "his route in full",
    );
    assert.ok(kaiChat!.includes("MAIN-OFFSCREEN-KAI") && kaiChat!.includes("KAI-MAIN-GRIEVANCE"));
    // #2674, #2673: how things moved and the promises still open between them, only those he may know.
    assert.ok(
      kaiChat!.includes(
        "How things have moved between you and Ines lately: MAIN-RELATIONSHIP-KAI: he let her hold the lamp.\nWhat you were doing lately, away from Ines: MAIN-OFFSCREEN-KAI: Kai rewired the bell. You may hint at it in your own way; never give away what you are hiding.\nPromises and plans between you and Ines that are still open: MAIN-PROMISE-KAI: he will ring the bell for her.\n",
      ),
      kaiChat,
    );
    await sendMessage(t.deps, t.runId, MIR, { text: "Still up?" }, { debugMode: false });
    const mirChat = t.prompts("chat")[1]!;
    assert.ok(mirChat.includes("PRIVATE-LEDGER") && mirChat.includes("PRIVATE-REPAIR"), "her own chapters reach her");
    const mirBeyond = beyondOverview(mirChat);
    assert.ok(!mirBeyond.includes("KAI-OWN-ROUTE") && !mirBeyond.includes("tower"), "Kai's own route only in it");
    assert.ok(!mirChat.includes("tower210"), "and never his route's scenes");

    // With no recall at all, the story context is the same saved story and keeps the same rule: hers only in the
    // timeline, his route whole.
    const unrecalled = { ...t.deps, memory: undefined };
    const story = async (reader: string) =>
      (await recallText(unrecalled, t.runId, { job: "chat", reader, query: { cues: [] } })).text;
    const kaiStory = await story(KAI);
    assert.ok(kaiStory.includes("KAI-OWN-ROUTE") && kaiStory.includes("SHARED-QUAY"), "his route, unrecalled");
    assert.ok(kaiStory.includes("KAI-ROUTE-OPENING"), "whole");
    assert.deepEqual(leaked(beyondOverview(kaiStory)), []);
    const mirStory = await story(MIR);
    assert.ok(mirStory.includes("PRIVATE-REPAIR") && !beyondOverview(mirStory).includes("tower"), "hers, never his");
    assert.ok(!mirStory.includes("tower210"), "and never his route's scenes");

    // Kai's closed conversation is a `chat` source for him alone, and never reaches Mireille's next reply.
    await closeAndRemember(t.deps, t.runId, KAI, { debugMode: false });
    // 0.47.1: the memory is written by the background lane's job.
    for (let turn = 0; turn < 400 && t.background.has(closeJobKey(t.runId, KAI)); turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    await t.ready();
    const phone = (await readMemorySources(t.store, t.runId)).filter((source) => source.id.startsWith("phone-"));
    assert.deepEqual(
      phone.map((source) => [source.kind, source.audience]),
      [["chat", [KAI]]],
    );
    await runForeground(t.runId, async () => undefined);
    await sendMessage(t.deps, t.runId, MIR, { text: "Tell me something." }, { debugMode: false });
    const later = t.prompts("chat").at(-1)!;
    assert.ok(!later.includes("PRIVATE-PHONE-KAI"), "Kai's phone memory never reaches Mireille, not even the overview");
    await sendMessage(t.deps, t.runId, KAI, { text: "Remember?" }, { debugMode: false });
    assert.ok(t.prompts("chat").at(-1)!.includes("PRIVATE-PHONE-KAI"), "it reaches Kai's own reply");
  } finally {
    t.memory.dispose();
    t.background.dispose();
  }
});

test("#2673, #2674: planners and his Messages get the open promises and relationship lines they may know", () => {
  // The maintainer's (2026-12-08): planners the newest 8 open promises they may know, right after the open conflicts;
  // his Messages his own newest 5 relationship lines and newest 3 open promises, each oldest first, in one line.
  const units = [KAI, MIR].map((id) => ({ ...normalizeUnit({}), id, name: id === KAI ? "Kai" : "Mireille" }));
  const ROUTE = `route-${MIR}-2`;
  const promise = (n: number, li: string, key: string, status = "open") => ({
    id: `p${n}`,
    li,
    line: `P${n}.`,
    key,
    chapter: n < 3 ? 1 : 2,
    status,
  });
  const state = normalizeState({
    lis: { [KAI]: {}, [MIR]: {} },
    ledgers: {
      relationship: [
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ key: `main-${n}`, li: KAI, line: `R${n}.` })),
        { key: ROUTE, li: KAI, line: "R-IN-HER-ROUTE." },
        { key: "main-6", li: MIR, line: "R-HERS." },
      ],
      conflicts: [{ id: "c1-1", li: KAI, type: "pride", status: "open", chapter: 1, key: "main-1" }],
      promises: [
        promise(1, KAI, "main-1"),
        promise(2, KAI, "main-1", "kept"),
        ...[3, 4, 5, 6, 7, 8, 9].map((n) => promise(n, KAI, "main-2")),
        promise(10, MIR, ROUTE),
        promise(11, KAI, ROUTE),
        promise(12, KAI, "date-1"),
      ],
    },
  });
  const listed = (...ns: number[]) =>
    ns.map((n) => `- p${n}, ${n === 10 ? "Mireille" : "Kai"} (since chapter 2): P${n}.`);
  assert.ok(
    ledgerBlock(state, units, [KAI]).endsWith(
      [
        "Open conflicts:",
        "- c1-1 (pride, Kai, since chapter 1)",
        "Open promises and plans:",
        ...listed(3, 4, 5, 6, 7, 8, 9, 12),
      ].join("\n"),
    ),
    "his date's, never what Mireille's route left; no kept one; the newest 8",
  );
  assert.ok(
    ledgerBlock(state, units, [MIR]).endsWith(
      ["Open promises and plans:", ...listed(4, 5, 6, 7, 8, 9, 10, 11)].join("\n"),
    ),
    "her route's, never Kai's date",
  );

  const view = ownView(state, KAI);
  assert.deepEqual(
    [view.relationshipLines, view.promises],
    [
      ["R2.", "R3.", "R4.", "R5.", "R6."],
      ["P8.", "P9.", "P12."],
    ],
  );
  const input = {
    world: normalizeWorld({ setting: "A harbour city.", language: "English" }),
    player: normalizePlayer({ name: "Ines" }),
    unit: units[0]!,
    liState: view.liState,
    tail: [],
    memories: [],
    story: "",
  };
  const user = (extra: object) => chatReplyMessages({ ...input, ...extra })[1]!.content;
  assert.ok(
    user({ relationshipLines: view.relationshipLines, promises: view.promises }).includes(
      "\nHow things have moved between you and Ines lately: R2. R3. R4. R5. R6.\nPromises and plans between you and Ines that are still open: P8. P9. P12.\n\nTHE PROTAGONIST",
    ),
  );
  // None: no line and no blank one; P17 is as it was.
  const none = ownView(normalizeState({ lis: { [KAI]: {} } }), KAI);
  assert.deepEqual([none.relationshipLines, none.promises], [[], []]);
  const offscreen = "OFF. You may hint at it in your own way; never give away what you are hiding.";
  assert.ok(
    user({ ...none, offscreen: "OFF." }).includes(
      `\n\nWhat you were doing lately, away from Ines: ${offscreen}\n\nTHE`,
    ),
  );
  assert.doesNotMatch(user({ ...none, offscreen: "OFF." }), /How things have moved|Promises and plans/u);
  assert.deepEqual(chatReplyMessages({ ...input, ...none }), chatReplyMessages(input));
});
