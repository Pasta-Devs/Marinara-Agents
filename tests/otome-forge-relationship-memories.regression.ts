import assert from "node:assert/strict";
import test from "node:test";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import type { RelationshipMemory } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  chapterId,
  runDocTarget,
  stateId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  knowsAboutYou,
  KNOWN_TOKENS,
  noteMessages,
  letterMessages,
  goodnightMessages,
  readMeMessages,
  readHimMessages,
  ledgerBlock,
  ownView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { NOTEBOOK_MAX } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/read-me.ts";
import {
  applyReadMe,
  changeNotebook,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/read-me.ts";
import { registerMemoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/memory.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import {
  EDITS_PER_LI,
  editRelationship,
  relationshipMemories,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/relationships.ts";
import { routesOf } from "./fixtures/otome-forge-art.ts";
import { KAI, MIR, storyWorld } from "./fixtures/otome-forge-story.ts";
async function setup() {
  const { deps, store, runId } = await storyWorld({ runKey });
  const memory = {
    maintain: async () => true,
    status: async () => ({}) as never,
    edit: async () => "missing" as const,
  };
  const routes = routesOf(
    (router, { handle }) => registerMemoryRoutes(router, { store, handle, memory }),
    deps,
    runKey,
  );
  return {
    store,
    runId,
    call: (body?: object) => routes(body ? "POST" : "GET", "/runs/:run/memory/relationships", body),
  };
}

const runKey = "r-journal-abcdef";
const played = { beatsRead: 1, completed: "2026-03-16T08:30:00Z", applied: [] };
const present = { i: 0, kind: "beat", guide: "In the garden", cast: [KAI] };
const first = "Kai asked the protagonist to keep the key.";
const second = "Kai took the key back.";
const main = normalizeChapter({
  key: "main-18",
  kind: "main",
  lead: KAI,
  title: "At the lock",
  number: 18,
  nodes: [present],
  ledger: {
    relationship: [
      { li: KAI, line: first },
      { li: KAI, line: second },
      { li: MIR, line: "Away elsewhere." },
    ],
    conflict: [],
    offscreen: [],
  },
})!;

test("relationship memories follow completed chapters beyond the rolling ledger and respect private owners", () => {
  const story = normalizeChapter({
    ...main,
    kind: "route",
    key: `route-${MIR}-2`,
    number: undefined,
    li: MIR,
    lead: MIR,
    ledger: {
      relationship: [
        { li: MIR, line: "She kept the second key." },
        { li: KAI, line: "A secret he could not know." },
      ],
      conflict: [],
      offscreen: [],
    },
  })!;
  const surprise = normalizeChapter({
    ...main,
    key: "story-birthday",
    kind: "story",
    li: KAI,
    gift: "flowers",
    ledger: undefined,
  })!;
  const state = normalizeState({
    lis: { [KAI]: {}, [MIR]: {} },
    chapters: { [main.key]: played, [story.key]: played, [surprise.key]: played },
  });
  const chapters = [main, story, surprise, { ...main, key: "main-107", title: "Still unread" }].map((chapter) => ({
    chapter,
  }));
  const rows = relationshipMemories(state, chapters);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.filter((row) => row.li === MIR).map((row) => row.text),
    ["She kept the second key."],
  );
  assert.match(rows[0]!.text, /bouquet of flowers/u);
  assert.equal(rows[0]!.sourceNumber, undefined);
  assert.ok(rows.every((row) => row.source !== "main-107"));
  assert.equal(state.ledgers.relationship.length, 0);
  const pinned = editRelationship(state, chapters, { id: rows[3]!.id, li: KAI, text: first, pinned: true });
  assert.equal(relationshipMemories(normalizeState(pinned), chapters)[0]!.text, first);
});

test("private corrections, pins and removals survive a reload and never replace the public planner ledger", async () => {
  const { store, runId, call } = await setup();
  await store.mutateDoc(runDocTarget("chapter", chapterId(runId, main.key)), normalizeChapter, () => main);
  const target = runDocTarget("state", stateId(runId));
  await store.mutateDoc(target, normalizeState, (state) => ({
    ...state,
    chapters: { [main.key]: played },
    ledgers: {
      ...state.ledgers,
      relationship: main.ledger.relationship.slice(0, 2).map((row) => ({ ...row, key: main.key })),
    },
  }));
  const read = async () => (await call()).body.memories as RelationshipMemory[];
  const [original, older] = await read();
  assert.equal(original!.text, second);
  assert.equal(original!.sourceNumber, 18);
  assert.equal(original!.sourceTitle, "At the lock");
  const correction = { li: KAI, id: original!.id, pinned: true, text: "They buried it under the roses." };
  assert.equal((await call({ ...correction, li: MIR })).status, 404);
  assert.equal((await call({ li: "li-unknown-ab12", text: first, pinned: true })).status, 404);
  assert.equal((await call({ ...correction, text: "  " })).status, 400);
  assert.equal((await call({ ...correction, text: "A".repeat(601) })).status, 400);
  assert.equal((await call({ ...correction, remove: true })).status, 400);
  assert.equal((await call(correction)).status, 200);
  const afterEdit = (await store.readDoc(stateId(runId), normalizeState))!;
  assert.equal(ownView(afterEdit, KAI).relationship, first);
  assert.ok(!ledgerBlock(afterEdit, [], [MIR]).includes(correction.text));
  assert.ok(!ledgerBlock(afterEdit, [], [MIR]).includes(second));
  const created = await call({ li: MIR, text: "  No lilacs. ", pinned: false });
  assert.equal(created.status, 200);
  const [pin, note] = await read();
  assert.deepEqual(pin, { ...original, ...correction });
  assert.equal(note!.text, "No lilacs.");
  assert.equal((await call({ ...correction, pinned: false })).status, 200);
  assert.equal((await read())[0]!.pinned, false);
  assert.equal((await call({ li: KAI, id: original!.id, remove: true })).status, 200);
  assert.equal((await call({ li: MIR, id: note!.id, remove: true })).status, 200);
  assert.deepEqual(await read(), [older]);
  assert.equal((await call(correction)).status, 404);
  const full = normalizeState({
    ...afterEdit,
    relationshipEdits: Array.from({ length: EDITS_PER_LI }, (_, i) => ({
      li: KAI,
      id: "note-" + String(i).padStart(16, "0"),
      text: first,
      pinned: false,
    })),
  });
  assert.throws(() => editRelationship(full, [], { li: KAI, text: first, pinned: true }), { code: "capacity" });
  assert.equal(relationshipMemories(full, []).length, EDITS_PER_LI);
});

test("Read Me uses only confirmed facts and the player's answers, and a later notebook edit or deletion wins", async () => {
  const { store, runId, call } = await setup();
  const favorite = {
    id: "rm-harbor-abc123/0",
    category: "likes",
    text: "She loves roses.",
    verdict: "right",
    at: played.completed,
  };
  const wrong = { ...favorite, id: "rm-harbor-abc123/1", text: "She likes crowds.", verdict: "wrong" };
  const words = { ...wrong, id: "rm-harbor-abc123/2", words: "Only small gatherings." };
  await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => ({
    ...state,
    lis: {
      ...state.lis,
      [KAI]: { ...state.lis[KAI]!, known: [favorite, wrong, words] as (typeof state.lis)[string]["known"] },
    },
  }));
  const state = async () => (await store.readDoc(stateId(runId), normalizeState))!;
  const read = async () => (await call()).body.memories as RelationshipMemory[];
  const [answer, guess] = await read();
  assert.deepEqual(
    (await read()).map((row) => row.text),
    [words.words, favorite.text],
  );
  assert.equal(guess!.kind, "preference");
  assert.equal(
    relationshipMemories(await state(), [], true).length,
    0,
    "unedited entries already have their own prompt",
  );
  const correction = { id: guess!.id, li: KAI, text: "She prefers tulips.", pinned: true };
  assert.equal((await call(correction)).status, 200);
  const edited = await state();
  assert.equal(edited.lis[KAI]!.known[0]!.verdict, "right");
  assert.equal(relationshipMemories(edited, [], true)[0]!.text, correction.text);
  assert.ok(!knowsAboutYou({ name: "Kai" }, edited.lis[KAI]!).includes(favorite.text));
  assert.deepEqual(edited.relationshipEdits, undefined, "no duplicate saved separately");
  await changeNotebook(store, runId, KAI, { action: "edit", id: favorite.id, words: "Actually gardenias." });
  assert.equal((await read()).find((row) => row.id === guess!.id)?.text, "Actually gardenias.");
  assert.equal(relationshipMemories(await state(), [], true).length, 0);
  assert.equal((await call({ ...correction, id: answer!.id })).status, 200);
  await changeNotebook(store, runId, KAI, { action: "delete", id: words.id });
  assert.ok(!(await read()).some((row) => row.id === answer!.id));
  assert.equal((await call({ id: guess!.id, li: KAI, remove: true })).status, 200);
  assert.equal((await read()).length, 0);
  assert.ok(!knowsAboutYou({ name: "Kai" }, (await state()).lis[KAI]!).includes("gardenias"));
});

test("an open promise keeps its own state and its journal correction disappears once the promise closes", () => {
  const pending = { id: "p1", li: KAI, line: "He promised roses.", key: main.key, chapter: 18, status: "open" };
  const state = normalizeState({
    lis: { [KAI]: {}, [MIR]: {} },
    chapters: { [main.key]: played },
    ledgers: { promises: [pending] },
  });
  const chapters = [{ chapter: main }];
  const row = relationshipMemories(state, chapters).find((entry) => entry.kind === "promise")!;
  assert.equal(row.text, pending.line);
  const corrected = normalizeState(
    editRelationship(state, chapters, { li: KAI, id: row.id, pinned: true, text: "He promised gardenias." }),
  );
  assert.equal(corrected.ledgers.promises[0]!.status, "open");
  assert.equal(corrected.ledgers.promises[0]!.line, pending.line);
  assert.deepEqual(ownView(corrected, KAI).promises, []);
  assert.equal(relationshipMemories(corrected, chapters, true)[0]!.text, "He promised gardenias.");
  assert.ok(!ledgerBlock(corrected, [], [MIR]).includes("gardenias"));
  for (const status of ["kept", "broken"] as const) {
    const closed = normalizeState({
      ...corrected,
      ledgers: { promises: [{ ...corrected.ledgers.promises[0], status }] },
    });
    assert.ok(!relationshipMemories(closed, chapters, true).some((entry) => entry.kind === "promise"));
    assert.throws(() => editRelationship(closed, chapters, { li: KAI, id: row.id, remove: true }), { statusCode: 404 });
  }
});

function privatePrompts(state: ReturnType<typeof normalizeState>, li = KAI) {
  const input = {
    ...ownView(state, li),
    unit: normalizeUnit({ id: li, name: li === KAI ? "Kai" : "Mireille" }),
    player: normalizePlayer({ name: "Ada" }),
    world: normalizeWorld({ setting: "A harbour city." }),
    today: { weekday: "Monday", hour: 10, special: [] },
    recalled: "The lantern lit up.",
    recent: [],
    lately: [],
  };
  return [
    readMeMessages(input),
    readHimMessages(input),
    noteMessages({ ...input, curt: false }),
    letterMessages({ ...input, images: false }),
    goodnightMessages(input),
  ].map((messages) => messages[1]!.content);
}

test("Read Me, Read Them, notes, letters and goodnights fit only the owner's live journal preferences", () => {
  const tea = {
    id: "rm-harbor-abc123/0",
    category: "likes",
    text: "Tea with honey.",
    verdict: "right",
    at: played.completed,
  };
  const state = normalizeState({ lis: { [KAI]: { known: [tea] }, [MIR]: {} } });
  const id = relationshipMemories(state, [])[0]!.id;
  const pinned = editRelationship(state, [], { li: KAI, id, text: tea.text, pinned: true });
  const corrected = editRelationship(pinned, [], { li: KAI, id, text: 'Only "lemon".', pinned: false });
  const removed = editRelationship(corrected, [], { li: KAI, id, remove: true });
  for (const prompt of privatePrompts(pinned)) {
    assert.equal(prompt.split(tea.text).length, 2);
    assert.ok(prompt.includes("The lantern lit up."));
  }
  for (const prompt of privatePrompts(corrected)) {
    assert.ok(prompt.includes(JSON.stringify('Only "lemon".')));
    assert.ok(!prompt.includes(tea.text));
  }
  for (const prompt of [...privatePrompts(removed), ...privatePrompts(corrected, MIR)]) {
    assert.doesNotMatch(prompt, /Tea with honey|lemon/u);
  }
  const busy = normalizeState({
    lis: {
      [KAI]: {
        known: [
          pinned.lis[KAI]!.known[0],
          ...Array.from({ length: 10 }, (_, n) => ({
            ...tea,
            id: "rm-harbor-abc123/" + (n + 1),
            journal: { text: "海".repeat(590), pinned: false },
          })),
        ],
      },
    },
  });
  for (const prompt of privatePrompts(busy)) {
    const line = prompt.split("\n").find((text) => text.includes(tea.text));
    assert.ok(line && estimateTextTokens(line) <= KNOWN_TOKENS);
  }
});

test("automatic notebook rotation preserves a pinned preference as an editable note within its reserved slot", () => {
  const at = played.completed;
  const known = Array.from({ length: NOTEBOOK_MAX }, (_, i) => ({
    id: `rm-old-${String(i).padStart(6, "0")}/0`,
    category: "likes",
    verdict: "right",
    text: "Old preference " + i,
    at,
  }));
  const state = normalizeState({ lis: { [KAI]: { known } } });
  const oldest = relationshipMemories(state, []).at(-1)!;
  const pinned = editRelationship(state, [], { li: KAI, id: oldest.id, pinned: true, text: "Tea with lemon." });
  const full = normalizeState({
    ...pinned,
    relationshipEdits: Array.from({ length: EDITS_PER_LI - 1 }, (_, i) => ({
      li: KAI,
      id: "note-" + String(i).padStart(16, "0"),
      text: first,
      pinned: false,
    })),
  });
  assert.throws(() => editRelationship(full, [], { li: KAI, text: first, pinned: false }), { code: "capacity" });
  const reaction = { line: "Yes.", face: "" as const };
  const next = applyReadMe(
    full,
    {
      version: 1,
      setId: "rm-next-abcdef",
      li: KAI,
      names: { li: "Kai", player: "Ada" },
      context: "Tea?",
      finished: null,
      createdAt: at,
      connectionId: "text",
      model: "test",
      guesses: [
        {
          category: "likes",
          line: "Sugar?",
          face: "",
          fact: "No sugar.",
          reactions: { right: reaction, wrong: reaction, close: reaction },
        },
      ],
      answers: [{ verdict: "right", at }],
    },
    { at, dayKey: "2026-03-16" },
  );
  const saved = normalizeState(next.state);
  assert.equal(saved.lis[KAI]!.known.length, NOTEBOOK_MAX);
  assert.ok(!saved.lis[KAI]!.known.some((entry) => entry.id === known[0]!.id));
  assert.equal(saved.relationshipEdits!.length, EDITS_PER_LI);
  const [pin] = relationshipMemories(saved, []);
  assert.equal(pin!.text, "Tea with lemon.");
  for (const prompt of privatePrompts(saved)) assert.ok(prompt.includes(pin!.text));
  for (const prompt of privatePrompts(saved, MIR)) assert.ok(!prompt.includes(pin!.text));
  const changed = editRelationship(saved, [], { li: KAI, id: pin!.id, pinned: true, text: "Iced tea." });
  assert.equal(relationshipMemories(changed, [], true)[0]!.text, "Iced tea.");
  for (const prompt of privatePrompts(changed)) assert.ok(prompt.includes("Iced tea."));
  const removed = editRelationship(changed, [], { li: KAI, id: pin!.id, remove: true });
  assert.equal(removed.relationshipEdits!.length, EDITS_PER_LI - 1);
  for (const prompt of privatePrompts(removed)) assert.doesNotMatch(prompt, /Tea with lemon|Iced tea/u);
  assert.ok(!relationshipMemories(removed, [], true).some((row) => row.pinned));
});

test("a journal save refuses a state revision that ended after route admission", async () => {
  const { store, runId, call } = await setup();
  const list = store.listRun.bind(store);
  store.listRun = async (...args) => {
    const chapters = await list(...args);
    await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => ({
      ...state,
      ended: { at: played.completed },
    }));
    return chapters;
  };
  const save = await call({ li: KAI, text: first, pinned: true });
  assert.equal(save.status, 409);
  assert.equal((await store.readDoc(stateId(runId), normalizeState))!.relationshipEdits, undefined);
  assert.equal((await call()).status, 200);
});

test("date guests can manage their own promises without exposing them to the host or a nonparticipant", () => {
  const key = "date-1";
  const guest = { id: "p1", li: MIR, line: "She promised roses.", key, chapter: 18, status: "open" };
  const other = "li-sol-ab12";
  const state = normalizeState({
    lis: { [KAI]: {}, [MIR]: {}, [other]: {} },
    chapters: { [key]: played },
    ledgers: { promises: [guest, { ...guest, id: "p2", li: other }] },
  });
  for (const participants of [{ second: MIR }, { cast: [KAI, MIR] }]) {
    const chapter = normalizeChapter({
      ...main,
      key,
      kind: "date",
      li: KAI,
      ledger: undefined,
      date: {
        li: KAI,
        place: "cafe",
        placeName: "The Rose",
        herLook: "",
        hisLook: "",
        goesWrong: false,
        makeItRight: null,
        keepsake: { brief: "Two roses" },
        ...participants,
      },
    })!;
    const chapters = [{ chapter }];
    assert.deepEqual(
      relationshipMemories(state, chapters).map((row) => row.li),
      [MIR],
    );
    const id = "promise:p1";
    assert.throws(() => editRelationship(state, chapters, { li: KAI, id, remove: true }), { statusCode: 404 });
    const edited = editRelationship(state, chapters, { li: MIR, id, text: "She promised tulips.", pinned: true });
    assert.equal(relationshipMemories(edited, chapters, true)[0]?.text, "She promised tulips.");
    const removed = editRelationship(edited, chapters, { li: MIR, id, remove: true });
    assert.deepEqual(relationshipMemories(removed, chapters), []);
  }
});
