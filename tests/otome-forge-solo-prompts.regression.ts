import assert from "node:assert/strict";
import test from "node:test";
import {
  arcPlanMessages,
  beatMessages,
  chapterPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { readRun } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeArc } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story-arc.ts";
import { KAI, MIR, SOL, at, storyWorld } from "./fixtures/otome-forge-story.ts";

const text = (messages: { content: string }[]) => messages.map((message) => message.content).join("\n");

test("No one gives the protagonist the chapter while keeping the arc's guests and reveals", async () => {
  const { store, runId } = await storyWorld({
    runKey: "r-solo-bbbbbb",
    lis: {
      [KAI]: { known: [{ id: "rm-kai0001-aaaaaa/0", category: "dreams", text: "PRIVATE-NOTE", verdict: "right", at }] },
    },
  });
  const run = await readRun(store, runId);
  assert.ok(run);
  const input = { ...run, memory: "", number: 1 };
  const arcPrompt = text(arcPlanMessages({ ...input, previous: [], chapters: [], from: 1 }));
  assert.match(arcPrompt, /"appearances": \[\{"chapter": 1, "li":/u);
  const arc = normalizeArc({
    number: 1,
    from: 1,
    endsAt: 8,
    plan: [
      { n: 1, purpose: "The pier closes.", appearances: [MIR] },
      ...Array.from({ length: 6 }, (_, index) => ({ n: index + 2, purpose: "Search the harbour." })),
      { n: 8, purpose: "The lights return." },
    ],
    endsWith: { n: 8, what: "The beacon burns again." },
    reveals: [
      { n: 1, kind: "piece", li: KAI, what: "Kai lost the key." },
      { n: 8, kind: "truth", what: "The harbour master did it." },
    ],
    newcomer: { li: SOL, how: "Sol arrives by ferry." },
  });
  assert.ok(arc);
  const first = text(chapterPlanMessages({ ...input, arc, lead: "", sideWith: true, climax: "closer" }));
  assert.match(first, /"kind": "beat\|moment"/u);
  assert.match(first, /cast \[\]/u);
  assert.match(first, /at least one node: Mireille \(id li-mireille-cd34\)/u);
  assert.match(first, /Sol arrives by ferry/u);
  assert.match(first, /Kai must be in that node's cast/u);
  assert.doesNotMatch(
    first,
    /"foil"|THE LEAD|SIDE WITH|PRIVATE-NOTE|every love interest appears|harbour master did it/u,
  );
  const last = text(chapterPlanMessages({ ...input, arc, number: 8, lead: "", judgment: true }));
  assert.match(last, /last node must be an ordinary beat.*The beacon burns again/u);
  assert.match(last, /may close on a judgment/u);
  assert.match(last, /The harbour master did it/u);
  assert.doesNotMatch(last, /the Lead|put any climax|Sol arrives by ferry/u);
  assert.match(text(chapterPlanMessages({ ...input, lead: KAI })), /PRIVATE-NOTE/u);

  const node = { i: 0, kind: "beat" as const, guide: "Meet Orla, the new ferryman.", cast: [], riddle: true };
  const chapter = { kind: "main" as const, number: 5, lead: "", title: "At the pier", nodes: [node] };
  const scene = text(beatMessages({ ...input, chapter, node, storySoFar: [] }));
  assert.match(scene, /No love interest is in this node/u);
  assert.match(scene, /Meet Orla, the new ferryman/u);
  assert.match(scene, /Other people named in the guide may appear without a cast id/u);
  assert.match(scene, /Of the love interests on the roster, only those in this node's cast may appear/u);
  assert.match(scene, /protagonist is pursuing their own goal/u);
  assert.match(scene, /End this node on a riddle/u);
  assert.doesNotMatch(scene, /PRIVATE-NOTE/u);
});
