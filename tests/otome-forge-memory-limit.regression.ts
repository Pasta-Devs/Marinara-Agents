import { specificMatches } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/continuity.js";
import assert from "node:assert/strict";
import test from "node:test";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { forgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import {
  arcId,
  chapterId,
  memoryId,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.js";
import {
  chapterContextOf,
  frozenContext,
  recallText,
  type StoryContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.js";
import {
  OVERVIEW_STYLE,
  serializeTimeline,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/timeline.js";
import {
  fitChapterMemory,
  fitStoryMemory,
  renderMemory,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/limit.js";
import { sharedEvidence } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/evidence.js";
import {
  conversationHistory,
  fitConversation,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/history.js";

const kai = "li-kai-ab12",
  sol = "li-sol-cd34";
const textOf = (memory: StoryContext) =>
  [memory.text, memory.pool?.text, memory.recalls?.text, memory.evidence?.text].filter(Boolean).join("\n\n");

test("chapter 107 can use the original arc summaries and the right private notes after repeated condensation", async () => {
  const run = "r-memory107-abcdef";
  const docs = new Map<string, unknown>();
  const store = {
    async readDoc<T>(id: string, normalize: (data: unknown) => T) {
      return docs.has(id) ? normalize(docs.get(id)) : null;
    },
  };
  const state = {
    lis: { [kai]: {}, [sol]: {} },
    chapters: {} as Record<string, unknown>,
    relationshipEdits: [
      { id: "note-0000000000000001", li: kai, text: "Kai buried the key.", pinned: true },
      { id: "note-0000000000000002", li: sol, text: "Sol took the letter.", pinned: true },
    ],
  };
  const records = [];
  for (let n = 1; n <= 106; n++) {
    const key = "main-" + n;
    const lead = n === 20 ? sol : kai;
    state.chapters[key] = { completed: new Date(Date.UTC(2026, 1, n)).toISOString(), beatsRead: 1, applied: [] };
    docs.set(chapterId(run, key), {
      key,
      number: n,
      kind: "main",
      lead,
      arc: Math.ceil(n / 10),
      title: "Night " + n,
      nodes: [{ i: 0, kind: "beat", guide: "In the garden", cast: [lead] }],
    });
    const content =
      n === 10
        ? "[Public] The harbor was renamed. [/Public]"
        : n === 20
          ? "Sol hid the ring."
          : n === 106
            ? "[Public] The guest arrived. [/Public]"
            : "An ordinary day.";
    records.push({ key: JSON.stringify(["chapter", key]), fingerprint: key, content });
  }
  docs.set(arcId(run, 11), {
    number: 11,
    from: 101,
    plan: Array.from({ length: 10 }, (_, i) => ({ n: 101 + i, purpose: "Hidden future plan" })),
  });
  docs.set(stateId(run), state);
  docs.set(unitId(run, kai), { id: kai, name: "Kai" });
  docs.set(unitId(run, sol), { id: sol, name: "Sol" });
  docs.set(worldId(run), { memoryTokens: 20_000 });
  docs.set(memoryId(run), {
    version: 1,
    records,
    overviewStyle: OVERVIEW_STYLE,
    overview: {
      content: serializeTimeline({ head: "Spring ended.", entries: [] }),
      sources: records.map((row) => [row.key, row.fingerprint]),
    },
  });
  const read = (cast: string[]) =>
    recallText({ store }, run, { job: "structured", cast, cached: {}, continues: "main" });
  const mine = await read([kai]);
  assert.match(textOf(mine), /Arc 1 .*The harbor was renamed/u);
  assert.match(textOf(mine), /Arc 10 /u);
  assert.match(textOf(mine), /\[Pinned\].*Kai buried the key/u);
  assert.doesNotMatch(textOf(mine), /Sol hid|Sol took|Arc 11 |Hidden future plan/u);
  const shared = chapterContextOf(mine);
  assert.doesNotMatch(JSON.stringify(shared), /buried the key/u);
  const other = frozenContext(shared, await read([sol]));
  assert.match(textOf(other), /Sol took the letter/u);
  assert.match(textOf(other), /Sol hid the ring/u);
  assert.doesNotMatch(textOf(other), /buried the key/u);
  const both = await read([kai, sol]);
  assert.doesNotMatch(textOf(both), /Sol hid|Sol took|Kai buried/u);
  assert.match(textOf(both), /The harbor was renamed/u);
  const solo = await recallText({ store }, run, {
    job: "narration",
    cast: [kai, sol],
    sceneCast: [sol],
    cached: {},
    continues: "main",
  });
  assert.match(textOf(frozenContext(chapterContextOf(both), solo)), /Sol took the letter/u);
  assert.doesNotMatch(JSON.stringify(chapterContextOf(solo)), /Sol took|Kai buried/u);
  assert.doesNotMatch(textOf(frozenContext(chapterContextOf(solo), both)), /Sol took|Kai buried/u);
  records[9]!.content = "[Public] The harbor reopened. [/Public]";
  const after = textOf(await read([sol]));
  assert.match(after, /harbor reopened/u);
  assert.doesNotMatch(after, /harbor was renamed/u);
  const chapter = docs.get(chapterId(run, "main-10")) as { nodes: Array<{ reveals?: string[] }> };
  chapter.nodes[0]!.reveals = ["secret"];
  assert.doesNotMatch(textOf(await read([sol])), /harbor reopened/u, "a public tag cannot override a scheduled reveal");
});

test("all memory sizes bound one prompt across old snapshots, pending scenes, conversations, pins and recall", () => {
  const main = forgeMemoryContext(
    { overview: "物語".repeat(24000) },
    { prefix: "# Previous chapter in full: Night 106\n\n" + "⚓🌊".repeat(30000) + "THE END", renderMemory },
  );
  const recalls = forgeMemoryContext(
    { details: [{ kind: "relationship", title: "Private", content: "[Pinned] The green key." }] },
    { prefix: "Line\n".repeat(7000), renderMemory },
  );
  const pool = forgeMemoryContext(
    {
      details: [
        {
          kind: "recall",
          title: "Small memories",
          content: Array.from({ length: 50 }, (_, i) => "# Recalled memory: " + i + "\n" + "a".repeat(500)).join(
            "\n\n",
          ),
        },
      ],
    },
    { renderMemory },
  );
  const evidence = forgeMemoryContext(
    { details: [{ kind: "evidence", title: "Shared visits", content: "秘".repeat(500) + "The pier again." }] },
    { renderMemory },
  );
  const stored = chapterContextOf({ ...main, memoryTokens: 30_000 });
  for (const memoryTokens of [10000, 15000, 20000, 25000, 30000]) {
    const live = fitStoryMemory({ ...main, recalls, pool, evidence, memoryTokens });
    const frozen = frozenContext(stored, live);
    for (const story of [live, frozen]) {
      const text = textOf(story);
      assert.ok(estimateTextTokens(text) <= memoryTokens);
      assert.doesNotMatch(text, /[\ud800-\udfff]/u);
      assert.match(text, /The green key/u);
      assert.match(text, /THE END/u);
      assert.match(text, /Recalled memory: 49/u);
      // Prior scenes in this chapter are extra messages beside the story context.
      // Exercise both an oversized last scene and a long history of smaller scenes.
      for (const scenes of [
        ["Early scene.", "月".repeat(60_000) + "🌿 She closed the door."],
        [...Array<string>(28).fill("An earlier reply. ".repeat(260)), "She closed the door."],
      ]) {
        const fitted = fitChapterMemory(story, scenes, memoryTokens);
        const sent = [textOf(fitted.memory), "The chapter so far:", ...fitted.storySoFar].join("\n\n");
        assert.ok(estimateTextTokens(sent) + 80 <= memoryTokens);
        assert.match(sent, /She closed the door\.$/u);
        assert.match(sent, /The green key/u);
        assert.match(sent, /The pier again/u);
        assert.doesNotMatch(sent, /[\ud800-\udfff]/u);
      }
      for (const group of [false, true]) {
        const chat = fitConversation(
          story,
          Array.from({ length: 6 }, (_, start) => ({
            start,
            count: 1,
            closedAt: "",
            memory: { text: "月".repeat(1500), quote: "夕暮れ" + start },
          })),
          group,
        );
        const history = conversationHistory(chat.memories, group);
        assert.match(history, /夕暮れ5/u);
        assert.ok(estimateTextTokens(textOf(chat.story) + "\n\n" + history) <= memoryTokens);
      }
    }
  }
  assert.equal(stored.prefix, main.prefix);
});

test("what was said before goes in by whole exchanges within the Memory size, and the timeline stays (#3146)", () => {
  const exchange = (mark: string, letters: string) => ({
    li: kai,
    name: "Kai",
    place: "The Old Pier",
    question: `Q-${mark} typewriter ${letters}`,
    text: `A-${mark} typewriter ${letters} END`,
  });
  // Two whole exchanges of the longest lines a story saves come to about 10700 tokens of Chinese, 4000 of English.
  for (const [memoryTokens, letters, whole] of [
    [10_000, "秘".repeat(3950), []],
    [30_000, "秘".repeat(3950), ["one", "two"]],
    [10_000, "a".repeat(3950), ["one"]],
    [30_000, "a".repeat(3950), ["one", "two"]],
  ] as const) {
    const detail = sharedEvidence(
      [
        {
          kind: "chapter",
          id: "main-1",
          title: "",
          content: "",
          spoken: ["one", "two"].map((m) => exchange(m, letters)),
        },
      ],
      { viewer: kai, places: ["The Old Pier"], query: { plan: "Ask about the typewriter." } },
    )!;
    const evidence = forgeMemoryContext({ details: [detail] }, { renderMemory });
    const overview = `TIMELINE-START ${"Rain. ".repeat(4000)}`;
    // A scene has them beside its context, a chapter's plan among its recalls.
    const main = forgeMemoryContext({ overview }, { renderMemory });
    for (const story of [
      { ...main, evidence },
      { ...main, recalls: evidence },
    ]) {
      const text = textOf(fitStoryMemory({ ...story, memoryTokens }));
      assert.ok(estimateTextTokens(text) + 80 <= memoryTokens);
      assert.match(text, /# Canon to date\nTIMELINE-START (?:Rain\. ){1000}/u);
      assert.match(text, /Already visited together: "The Old Pier"/u);
      for (const mark of ["one", "two"]) {
        const { question, text: answer } = exchange(mark, letters);
        const said = text.includes(JSON.stringify(question)) && text.includes(JSON.stringify(answer));
        assert.equal(said, (whole as readonly string[]).includes(mark), `${memoryTokens}: ${mark}`);
        if (!said) assert.ok(!text.includes(`Q-${mark}`) && !text.includes(`A-${mark}`), "whole or not at all");
      }
    }
  }
});

test("shortening a cached chapter never attributes a private ending to someone else", () => {
  const header = "# Last Character Story, by its summary: Sol (private between Sol and her)";
  const prefix =
    "# Previous chapter in full: Kai\n\n" +
    "Rain. ".repeat(3600) +
    "\n\n" +
    header +
    "\n" +
    "Moon. ".repeat(7200) +
    "Sol's secret";
  const source = forgeMemoryContext({ overview: "Sun. ".repeat(4800) }, { prefix, renderMemory });
  const sent = fitStoryMemory({ ...source, memoryTokens: 10_000 });
  assert.match(sent.text, /Sol's secret/u);
  assert.ok(sent.text.includes(header));
  assert.ok(!sent.text.includes("in full: Kai"));
  const atLimit = forgeMemoryContext({ overview: "a".repeat(39960) }, { renderMemory });
  assert.ok(estimateTextTokens(fitStoryMemory({ ...atLimit, memoryTokens: 10000 }).text) + 80 <= 10000);
});

test("specific cues rank above an ending repeated throughout the story", () => {
  const common = Array.from({ length: 100 }, (_, i) => ({
    key: "storm" + i,
    summary: "The harbor was hit by a storm.",
  }));
  const unique = { key: "old-bell", summary: "The harbor bell became a brooch." };
  const chosen = specificMatches(["The harbor bell"], [...common, unique]);
  assert.deepEqual([...chosen], ["old-bell"]);
});
