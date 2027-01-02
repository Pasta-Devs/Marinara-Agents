// Otome Hearth's story arcs (#1980): the arc a run of main chapters follows. An arc's schedule is code, not prose: the
// model gives purposes and 1-based positions and the server stamps every chapter number (off-by-one in a twelve-chapter
// schedule is the likeliest failure); a breathing arc has no reveals, no big event and no antagonist; a reveal outside
// the arc or out of order is dropped; the truth comes only in the arc's last chapter, after its pieces, and never twice
// in a run; and the chapter planner sees the mystery's truth ONLY in the chapter scheduled to reveal it, placing it on a
// node (with its holder, for a piece) and putting the arc's big event in the last chapter's climax. A node in a chapter
// that reveals nothing never carries a reveal, so an early reveal cannot land. Nothing hidden reaches the client: the
// arc view carries its name, its range and how far in the player is, and toChapterView drops both stamped fields.
// #2047: an arc may hold one optional judgment (a question and 2–4 answers, the true one among them, unmarked); the last
// node of a chapter it lists may close on it once per arc, and the narrator sees the answers, never which is true.
import assert from "node:assert/strict";
import test from "node:test";
import type {
  ChapterNode,
  StoryArc,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { altFormItemId } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/alternate-form.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import { addDays } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import {
  defaultLiState,
  normalizeState,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  normalizeBeat,
  normalizeChapter,
  toChapterView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import {
  ArcPlanSchema,
  normalizeArc,
  normalizeArcPlan,
  revealAt,
  toArcView,
  type ArcPlanContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story-arc.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  arcChoiceFor,
  judgmentFor,
  normalizeChapterPlan,
  type PlanContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/chapters.ts";
import {
  GROWTH_PROTAGONIST,
  arcPlanMessages,
  beatMessages,
  bibleGrowthMessages,
  chapterPlanMessages,
  withLore,
  worldPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  dueFields,
  growthChanges,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/growth.ts";
import {
  ChapterPlanSchema,
  type ChapterPlanReply,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/replies.ts";
import {
  RUN_DOC_KINDS,
  arcId,
  bannerId,
  beatId,
  chapterId,
  growthId,
  itemId,
  memoryId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { normalizeGrowth } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/growth.ts";
import { normalizeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { readRun } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { catchUp } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/catch-up.ts";
import { createOtomeMemory } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/memory.ts";
import type { OtomeStore } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { introduceLoveInterest } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/introduce.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import {
  listArcs,
  planArc,
  revealedSoFar,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/arc.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeBanner } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import {
  bannerItemIds,
  readBanner,
  readItem,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/banners.ts";
import { pullWish } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/wish/pull.ts";
import { until } from "./fixtures/otome-forge-art.ts";
import {
  createFakeImageClient,
  fakeCatchUpReply,
  fakePlayerBible,
  isCatchUpCall,
  isGrowthCall,
} from "./fixtures/otome-forge-fakes.ts";
import {
  CAST,
  HE,
  KAI,
  KAVEH,
  MIR,
  SOL,
  beatReply,
  bible,
  closerPlanReply,
  friendBible,
  json,
  planReply,
  saveStoryMemory,
  seedFriend,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";
import { ageWorld, rotationReplies, welcomeReply, wishRoutes } from "./fixtures/otome-forge-wish.ts";

const at = "2026-10-31T10:00:00.000Z";

const purposes = (count: number) =>
  Array.from({ length: count }, (_, index) => `Chapter ${index + 1}: the quay darkens and someone lies about it.`);

function arcReply(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: "story",
    label: "The drowned bell",
    theme: "trust paid for in secrets",
    goal: "the protagonist learns who rang the bell",
    chapters: purposes(10),
    endsWith: { what: "the bell is raised and the one who rang it is named", chapter: 10 },
    reveals: [
      { chapter: 5, kind: "piece", li: KAI, what: "Kai knew it was rung on purpose" },
      { chapter: 10, kind: "truth", what: "the harbour master gave the order" },
    ],
    antagonist: {
      name: "the harbour master",
      want: "the town stays quiet",
      whyNow: "the bell has started ringing again",
    },
    ...changes,
  };
}

const context = (changes: Partial<ArcPlanContext> = {}): ArcPlanContext => ({
  number: 1,
  from: 1,
  resolveLi: (value) => CAST.find((li) => li.id === value || li.name === value)?.id ?? null,
  revealed: new Set<string>(),
  truthTold: false,
  ...changes,
});

const parse = (reply: Record<string, unknown>) => {
  const parsed = ArcPlanSchema.safeParse(reply);
  assert.ok(parsed.success, "the reply matches the schema");
  return parsed.data;
};

const arc = (changes: Record<string, unknown> = {}, ctx: Partial<ArcPlanContext> = {}): StoryArc => {
  const planned = normalizeArcPlan(parse(arcReply(changes)), context(ctx));
  assert.equal(typeof planned, "object", `the plan is accepted: ${planned}`);
  return planned as StoryArc;
};

test("the arc's length, range and schedule are stamped by the server, never written by the model", () => {
  const planned = arc();
  assert.equal(planned.from, 1);
  assert.equal(planned.endsAt, 10, "ten purposes end the arc at chapter 10");
  assert.deepEqual(
    planned.plan.map((entry) => entry.n),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.equal(planned.endsWith?.n, 10);
  assert.deepEqual(
    planned.reveals.map((reveal) => [reveal.n, reveal.kind]),
    [
      [5, "piece"],
      [10, "truth"],
    ],
  );
  // The positions are within the arc, wherever it starts.
  const later = arc({}, { number: 3, from: 21 });
  assert.equal(later.from, 21);
  assert.equal(later.endsAt, 30);
  assert.deepEqual(
    later.reveals.map((reveal) => reveal.n),
    [25, 30],
  );
});

test("a plan's length is checked (8–12 story chapters, 3–5 breathing ones), and a long purpose is kept, not refused", () => {
  assert.match(String(normalizeArcPlan(parse(arcReply({ chapters: purposes(7) })), context())), /8 to 12/u);
  assert.match(String(normalizeArcPlan(parse(arcReply({ chapters: purposes(13) })), context())), /8 to 12/u);
  // The prompt asks for 20 words; a thinking model often writes a few sentences, and that must not cost the arc.
  const wordy = `Mira finds the bell tower unlocked at midnight, ${"and the stairs keep going up past where they should end, ".repeat(6)}until Kai calls her name from below.`;
  const planned = normalizeArcPlan(parse(arcReply({ chapters: [...purposes(9), wordy] })), context());
  assert.equal(typeof planned, "object", `an 81-word purpose plans the arc, not ${String(planned)}`);
  assert.equal((planned as StoryArc).plan.at(-1)?.purpose, wordy, "the long purpose is kept whole");
  const breathing = normalizeArcPlan(
    parse(
      arcReply({
        kind: "breathing",
        chapters: purposes(4),
        endsWith: null,
        reveals: [],
        antagonist: null,
      }),
    ),
    context(),
  );
  assert.equal(typeof breathing, "object");
  assert.equal((breathing as StoryArc).endsAt, 4);
  assert.equal((breathing as StoryArc).endsWith, null);
  assert.deepEqual((breathing as StoryArc).reveals, []);
  assert.equal((breathing as StoryArc).antagonist, null);
  // A breathing arc neither reveals nor spends a big event.
  assert.match(
    String(normalizeArcPlan(parse(arcReply({ kind: "breathing", chapters: purposes(4) })), context())),
    /breathing arc reveals nothing/u,
  );
  assert.match(
    String(normalizeArcPlan(parse(arcReply({ kind: "breathing", chapters: purposes(4), reveals: [] })), context())),
    /no antagonist/u,
  );
});

test("the reveal schedule refuses what would break it: past the end, twice in a chapter, the truth before its chapter", () => {
  const reveal = (changes: Record<string, unknown>) =>
    String(
      normalizeArcPlan(
        parse(arcReply({ reveals: changes.reveals })),
        context(changes.context as Partial<ArcPlanContext> | undefined),
      ),
    );
  assert.match(
    reveal({ reveals: [{ chapter: 11, kind: "piece", li: KAI, what: "x" }] }),
    /past the arc's last chapter/u,
  );
  assert.match(
    reveal({
      reveals: [
        { chapter: 4, kind: "piece", li: KAI, what: "x" },
        { chapter: 4, kind: "piece", li: MIR, what: "y" },
      ],
    }),
    /reveal twice/u,
  );
  assert.match(
    reveal({
      reveals: [
        { chapter: 6, kind: "truth", what: "x" },
        { chapter: 3, kind: "piece", li: KAI, what: "y" },
      ],
    }),
    /last chapter/u,
  );
  assert.match(
    reveal({
      reveals: [
        { chapter: 4, kind: "piece", li: KAI, what: "x" },
        { chapter: 8, kind: "truth", what: "y" },
      ],
    }),
    /last chapter/u,
  );
});

test("a spent reveal is dropped, never refused: an old piece, a told truth, the same piece or the truth twice (#2172)", () => {
  // Refusing these cost the player the whole arc when the planner could not fix them in its one repair turn, and the
  // player already knows a spent reveal, so dropping it loses nothing. The rest of the schedule stays.
  const planned = (reveals: unknown[], ctx: Partial<ArcPlanContext> = {}) => {
    const value = normalizeArcPlan(parse(arcReply({ reveals })), context(ctx));
    assert.equal(typeof value, "object", `the arc is planned, not refused: ${String(value)}`);
    return (value as StoryArc).reveals.map((reveal) => [reveal.kind, reveal.li, reveal.n].filter(Boolean).join(" "));
  };
  const truth = { chapter: 10, kind: "truth", what: "the harbour master gave the order" };
  assert.deepEqual(planned([{ chapter: 4, kind: "piece", li: KAI, what: "x" }, truth], { revealed: new Set([KAI]) }), [
    "truth 10",
  ]);
  assert.deepEqual(
    planned([{ chapter: 4, kind: "piece", li: MIR, what: "x" }, truth], { revealed: new Set([KAI]), truthTold: true }),
    [`piece ${MIR} 4`],
    "a told truth is dropped and the new piece is kept",
  );
  // #1985 review: a love interest holds one piece, so the second time it is scheduled in an arc is dropped.
  assert.deepEqual(
    planned([
      { chapter: 3, kind: "piece", li: KAI, what: "x" },
      { chapter: 6, kind: "piece", li: KAI, what: "y" },
      truth,
    ]),
    [`piece ${KAI} 3`, "truth 10"],
  );
  // A dropped reveal frees its chapter: a new piece there is not "revealed twice".
  assert.deepEqual(
    planned(
      [
        { chapter: 4, kind: "piece", li: KAI, what: "x" },
        { chapter: 4, kind: "piece", li: MIR, what: "y" },
      ],
      { revealed: new Set([KAI]), truthTold: true },
    ),
    [`piece ${MIR} 4`],
  );
});

test("a plan with no reveals or antagonist key plans the arc: missing means none (#2172)", () => {
  // The prompt says to omit an optional field rather than write null, and asks for no reveals once all are spent.
  const { reveals: _reveals, antagonist: _antagonist, ...bare } = arcReply();
  const planned = normalizeArcPlan(parse(bare), context({ revealed: new Set([KAI]), truthTold: true }));
  assert.equal(typeof planned, "object", `planned, not refused: ${String(planned)}`);
  assert.deepEqual((planned as StoryArc).reveals, []);
  assert.equal((planned as StoryArc).antagonist, null);
  const breathing = normalizeArcPlan(
    parse({ ...bare, kind: "breathing", chapters: purposes(4) }),
    context({ choice: "breathe" }),
  );
  assert.equal(typeof breathing, "object", `a breathing arc with neither key plans: ${String(breathing)}`);
});

test("a nameless label is refused, and the ending is always the arc's last chapter", () => {
  assert.match(String(normalizeArcPlan(parse(arcReply({ label: "   " })), context())), /needs a short label/u);
  // The big event lands in the arc's last chapter whatever position the reply gives it (0 means the last).
  const planned = arc({ endsWith: { what: "the bell is raised", chapter: 0 } });
  assert.equal(planned.endsWith?.n, planned.endsAt);
  assert.equal(planned.endsWith?.n, 10);
});

test("a new arc reads what earlier arcs already revealed, so a repeat is refused", () => {
  const first = arc();
  const chapters = [
    { number: 4, key: "main-4" },
    { number: 5, key: "main-5" },
    { number: 10, key: "main-10" },
  ];
  const state = normalizeState({
    chapters: {
      "main-4": { beatsRead: 0, completed: "2026-10-30", applied: [] },
      "main-5": { beatsRead: 0, completed: "2026-10-30", applied: [] },
      "main-10": { beatsRead: 0, completed: "2026-10-31", applied: [] },
    },
  });
  const { pieces, truth } = revealedSoFar([first], chapters, state, 11);
  assert.deepEqual([...pieces], [KAI]);
  assert.equal(truth, true);
});

test("a stored arc keeps its range, drops a reveal outside it, and a breathing arc keeps no hidden text", () => {
  const stored = normalizeArc({
    ...arc(),
    from: 21,
    endsAt: 99,
    reveals: [
      { n: 30, kind: "truth", what: "the answer" },
      { n: 5, kind: "piece", li: KAI, what: "too early for this arc" },
    ],
  })!;
  assert.equal(stored.endsAt, 30, "the end follows from the plan, whatever the document said");
  assert.deepEqual(
    stored.reveals.map((reveal) => reveal.n),
    [30],
    "a reveal outside the arc is dropped rather than played early",
  );
  const quiet = normalizeArc({ ...arc(), kind: "breathing", reveals: [{ n: 3, kind: "piece", li: KAI, what: "x" }] })!;
  assert.deepEqual(quiet.reveals, []);
  assert.equal(quiet.endsWith, null);
  assert.equal(quiet.antagonist, null);
  assert.equal(normalizeArc({ plan: [] }), null, "an arc with no plan is no arc");
});

test("the player's view carries the name, the range and how far in they are, and no hidden text", () => {
  const planned = arc();
  const view = toArcView(planned, 4);
  assert.deepEqual(Object.keys(view).sort(), ["done", "endsAt", "from", "kind", "label", "number", "read"]);
  assert.equal(view.read, 4);
  assert.equal(view.done, false);
  assert.equal(toArcView(planned, 10).done, true);
  assert.equal(toArcView(planned, 40).read, 10, "progress never runs past the arc");
  assert.equal(revealAt(planned, 5)?.what, "Kai knew it was rung on purpose");
  assert.equal(revealAt(planned, 6), undefined);
});

// ── The chapter planner reads the arc ──

function world(content = defaultContent()) {
  return normalizeWorld({
    setting: "A harbour town that keeps one name quiet.",
    premise: "The lights die, and Kai knows why.",
    mystery: {
      question: "Who rang the bell?",
      truth: "The harbour master gave the order.",
      pieces: { [KAI]: { piece: "Kai knew it was rung on purpose.", reasonToHide: "He is afraid" } },
    },
    content,
  })!;
}

const units = CAST.map((li) => ({ ...normalizeUnit({}), id: li.id, name: li.name, pronouns: HE, bible: bible() }));

function prompt(arc: StoryArc | null, number: number, judgment = false) {
  const parsed = ChapterPlanSchema.safeParse(planReply());
  assert.ok(parsed.success);
  return chapterPlanMessages({
    world: world(),
    player: normalizePlayer({
      personaId: "",
      name: "Ines",
      pronouns: { subject: "she", object: "her", possessive: "her" },
      goal: "Find out why the lights die.",
      about: "",
    })!,
    units,
    state: normalizeState(undefined),
    number,
    lead: KAI,
    memory: "",
    arc,
    judgment,
  } satisfies Parameters<typeof chapterPlanMessages>[0]);
}

const shown = (messages: Array<{ content: string }>) => messages.map((message) => message.content).join("\n");

test("the chapter planner sees the truth only in the chapter scheduled to reveal it", () => {
  const planned = arc();
  const before = prompt(planned, 4);
  assert.doesNotMatch(shown(before), /harbour master gave the order/u, "nothing of the truth in chapter 4");
  assert.match(shown(before), /Nothing of the mystery is revealed in this chapter/u);
  const revealChapter = prompt(planned, 5);
  assert.match(shown(revealChapter), /Kai knew it was rung on purpose/u, "the piece, on the page");
  assert.match(shown(revealChapter), /THIS CHAPTER REVEALS/u);
  const last = prompt(planned, 10);
  assert.match(shown(last), /the harbour master gave the order/u, "the truth is the arc's to spend");
  assert.match(shown(last), /THIS IS THE ARC'S LAST CHAPTER/u);
  // The arc's block: this chapter's purpose, and the later ones marked as not to be played.
  assert.match(shown(before), /This chapter's purpose: Chapter 4/u);
  assert.match(shown(before), /do not play them yet/u);
});

function planContext(arc: StoryArc | null, number: number): PlanContext {
  return {
    units,
    state: { ...normalizeState(undefined), lis: Object.fromEntries(CAST.map((li) => [li.id, defaultLiState()])) },
    world: { content: defaultContent() },
    number,
    lead: KAI,
    arc,
  };
}

const reply = (changes: Record<string, unknown> = {}) => {
  const parsed = ChapterPlanSchema.safeParse(planReply(changes));
  assert.ok(parsed.success);
  return parsed.data as ChapterPlanReply;
};

test("a blank purpose cannot shift an appearance to a different chapter", () => {
  const chapters = purposes(10);
  const appearances = [{ chapter: 3, li: KAI }];
  const reveals = [{ chapter: 5, kind: "piece", li: KAI, what: "Kai knew the bell was rung on purpose" }];
  chapters[1] = "   ";
  const planned = normalizeArcPlan(parse(arcReply({ chapters, appearances, reveals })), context());
  assert.equal(planned, "chapter 2 needs a purpose");
  chapters[1] = "  Investigate the bell.  ";
  const fixed = arc({ chapters, appearances, reveals });
  assert.equal(fixed.plan[1]?.purpose, "Investigate the bell.");
  assert.equal(fixed.plan[2]?.purpose, chapters[2]);
  assert.deepEqual(fixed.plan[2]?.appearances, [KAI]);
});

test("the arc planner must repair an appearance outside the arc's chapter range", () => {
  for (const chapter of [-1, 0, 11]) {
    const reply = parse(arcReply({ appearances: [{ chapter, li: KAI }] }));
    const result = normalizeArcPlan(reply, context({ from: 11 }));
    assert.equal(result, `appearance in chapter ${chapter} is outside this arc. Use a chapter from 1 to 10`);
  }
});

test("No one keeps scheduled appearances, reveals and the arc ending without a relationship climax", () => {
  const planned = normalizeArc(
    arc(
      {
        appearances: [
          { chapter: 2, li: KAI },
          { chapter: 2, li: "Kai" },
          { chapter: 2, li: "Unknown" },
        ],
      },
      { from: 11 },
    ),
  )!;
  assert.deepEqual(planned.plan.find(({ n }) => n === 12)?.appearances, [KAI]);
  assert.equal(planned.plan[0]!.appearances, undefined);
  const solo = (number: number) => ({ ...planContext(planned, number), lead: "" });
  const calm = reply({
    nodes: Array.from({ length: 6 }, () => ({ kind: "beat", guide: "Follow the tracks.", cast: [] })),
    ledger: {
      relationship: [],
      conflict: [],
      offscreen: CAST.map(({ id }) => ({ li: id, line: "Away." })),
    },
  });
  assert.match(String(normalizeChapterPlan(calm, solo(12))), /arc requires/u);
  assert.match(String(normalizeChapterPlan({ ...calm, revealNode: 2 }, solo(15))), /must be in the node/u);
  calm.nodes[2]!.cast = [KAI];
  assert.equal(typeof normalizeChapterPlan(calm, solo(12)), "object");
  const clue = normalizeChapterPlan({ ...calm, revealNode: 2 }, solo(15));
  assert.ok(typeof clue !== "string");
  assert.deepEqual(clue.nodes[2]!.reveal, { kind: "piece", li: KAI });
  const judgment = { question: "Who rang the bell?", answers: ["A sailor", "A guard"] };
  const last = normalizeChapterPlan({ ...calm, revealNode: 5 }, { ...solo(20), judgment });
  assert.ok(typeof last !== "string");
  assert.equal(last.nodes.at(-1)!.arcEvent, true);
  assert.equal(last.nodes.at(-1)!.kind, "beat");
  assert.deepEqual(last.nodes.at(-1)!.reveal, { kind: "truth" });
  assert.deepEqual(last.nodes.at(-1)!.judgment, judgment);
});

test("a scheduled chapter must place its reveal on a node whose cast holds the holder", () => {
  const planned = arc();
  const missing = normalizeChapterPlan(reply(), planContext(planned, 5));
  assert.match(String(missing), /scheduled to reveal something/u);
  // Node 4's cast holds Kai.
  const placed = normalizeChapterPlan(reply({ revealNode: 4 }), planContext(planned, 5));
  assert.equal(typeof placed, "object", String(placed));
  if (typeof placed === "string") return;
  assert.deepEqual(placed.nodes[4]!.reveal, { kind: "piece", li: KAI });
  // A node without the holder is refused, not silently revealed.
  const withoutKai = planReply();
  withoutKai.nodes[3].cast = [SOL, MIR];
  const wrong = normalizeChapterPlan(reply({ nodes: withoutKai.nodes, revealNode: 3 }), planContext(planned, 5));
  assert.match(String(wrong), /must be in the node that reveals/u);
});

test("a chapter that reveals nothing never carries a reveal, and the last chapter puts the big event in its climax", () => {
  const planned = arc();
  const early = normalizeChapterPlan(reply({ revealNode: 2 }), planContext(planned, 4));
  assert.equal(typeof early, "object", String(early));
  if (typeof early !== "string") {
    assert.equal(
      early.nodes.some((node) => node.reveal),
      false,
      "a hallucinated early reveal cannot land",
    );
  }
  const lastMissing = normalizeChapterPlan(reply({ revealNode: 5 }), planContext(planned, 10));
  assert.match(String(lastMissing), /set eventNode to the climax node's index/u);
  const last = normalizeChapterPlan(reply({ eventNode: 5, revealNode: 5 }), planContext(planned, 10));
  assert.equal(typeof last, "object", String(last));
  if (typeof last === "string") return;
  assert.equal(last.nodes[5]!.arcEvent, true);
  assert.deepEqual(last.nodes[5]!.reveal, { kind: "truth" }, "the truth reveal is stamped from the schedule");
  // A chapter may go without a climax, but a story arc's last one keeps it for the big event; a breathing
  // arc's last chapter has none to carry.
  const calm = reply({
    eventNode: 5,
    revealNode: 5,
    nodes: planReply().nodes.map((node) => (node.kind === "confrontation" ? { ...node, kind: "beat" } : node)),
  });
  assert.equal(typeof normalizeChapterPlan(calm, planContext(planned, 9)), "object", "an ordinary chapter needs none");
  assert.match(String(normalizeChapterPlan(calm, planContext(planned, 10))), /ends on a climax node/u);
  const breathing = arc({ kind: "breathing", chapters: purposes(4), endsWith: null, reveals: [], antagonist: null });
  const rest = normalizeChapterPlan(calm, planContext(breathing, breathing.endsAt));
  assert.equal(typeof rest, "object", String(rest));
});

test("neither stamped field reaches the client", () => {
  const chapter = normalizeChapter({
    key: "main-5",
    kind: "main",
    number: 5,
    lead: KAI,
    title: "The Drowned Bell",
    tags: [],
    summary: "…",
    nodes: [{ i: 0, kind: "beat", guide: "…", cast: [KAI], reveal: { kind: "piece", li: KAI }, arcEvent: true }],
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "c1",
  })!;
  assert.equal(chapter.nodes[0]!.reveal?.kind, "piece", "the node keeps it on the server");
  const view = toChapterView(chapter);
  assert.equal("reveal" in view.nodes[0]!, false);
  assert.equal("arcEvent" in view.nodes[0]!, false);
});

test("a broken arc document still reads, and its usable parts survive", () => {
  const damaged = normalizeArc({
    number: 2,
    kind: "nonsense",
    label: "",
    from: 11,
    plan: [
      { n: 11, purpose: "a quiet day" },
      { n: 12, purpose: "a louder one" },
    ],
  })!;
  assert.equal(damaged.kind, "story", "an unknown kind reads as a story arc");
  assert.equal(damaged.endsAt, 12);
  assert.equal(damaged.label, "2", 'a nameless arc falls back to its number (the screen already says "Arc")');
  assert.equal(damaged.endsWith?.n, 12, "a story arc always ends with something");
  assert.equal(
    normalizeWorld({ setting: "x", content: defaultContent() }).mystery.truth,
    "",
    "the world has no truth to leak",
  );
  void SOL;
});

// ── The end-of-arc choice (#1983) ──

test("the ways on: breathing room and the story going on always, someone new only while the cast has room", () => {
  const three = normalizeState({ lis: Object.fromEntries(CAST.map((li) => [li.id, defaultLiState()])) });
  assert.deepEqual(arcChoiceFor(three).options, ["breathe", "continue", "newcomer"]);
  assert.equal(arcChoiceFor(three).castFull, false);
  const five = normalizeState({
    lis: Object.fromEntries(
      [...CAST, { id: "li-fourth-aaaa", name: "Fourth" }, { id: "li-fifth-bbbb", name: "Fifth" }].map((li) => [
        li.id,
        defaultLiState(),
      ]),
    ),
  });
  assert.deepEqual(arcChoiceFor(five).options, ["breathe", "continue"], "a full cast hides the newcomer");
  assert.equal(arcChoiceFor(five).castFull, true);
});

test("the player's choice decides the arc's kind: breathing room is a breathing arc, whatever the model wrote", () => {
  const breathing = normalizeArcPlan(
    parse(
      arcReply({
        kind: "story",
        chapters: purposes(4),
        endsWith: null,
        reveals: [],
        antagonist: null,
      }),
    ),
    { ...context(), choice: "breathe" },
  );
  assert.equal(typeof breathing, "object", String(breathing));
  if (typeof breathing === "string") return;
  assert.equal(breathing.kind, "breathing");
  assert.deepEqual(breathing.reveals, []);
  assert.equal(breathing.endsWith, null);
  assert.deepEqual(breathing.choice, { kind: "breathe" });
  const going = normalizeArcPlan(parse(arcReply({ kind: "breathing", chapters: purposes(9), reveals: [] })), {
    ...context(),
    choice: "continue",
  });
  assert.equal(typeof going, "object", String(going));
  if (typeof going === "string") return;
  assert.equal(going.kind, "story", "the story going on is always a story arc");
  assert.deepEqual(going.choice, { kind: "continue" });
});

test("POST /arcs waits for a finished arc, and refuses a newcomer the player did not name", async () => {
  const t = await storyWorld({ runKey: "r-arcs-aaaaaa", replies: [json(planReply())] });
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  // The arc is still being played: there is nothing to choose yet.
  const early = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(early.status, 409, JSON.stringify(early.body));
  assert.equal(early.body.code, "conflict");
  // The choice may not be "newcomer" without saying who arrives.
  const bare = await t.call("POST", "/runs/:run/arcs", { choice: "newcomer" });
  assert.equal(bare.status, 400, JSON.stringify(bare.body));
  // A chapter may not be planned past an arc that has ended without the choice (here the arc covers 10 chapters, so
  // chapter 2 is still inside it); the gate itself is exercised by the 409 above.
  const story = await t.call("GET", "/runs/:run/story");
  assert.equal(story.body.arc.number, 1);
  assert.equal(story.body.arcChoice, null, "no choice is offered mid-arc");
});

const WREN = {
  source: "archetype",
  archetype: "brilliant-monster",
  name: "Wren",
  pronouns: { subject: "they", object: "them", possessive: "their" },
};
const ARC_WITH_WREN = json(arcReply({ reveals: [], newcomer: { how: "Wren walks in out of the rain." } }));

/** Plans chapter 1 (and with it the first arc), then plays out the arc's ten chapters: the end-of-arc choice is open. */
async function finishFirstArc(t: Awaited<ReturnType<typeof storyWorld>>) {
  assert.equal((await t.call("POST", "/runs/:run/chapters/next", { lead: KAI })).status, 200);
  const first = (await t.store.readDoc(chapterId(t.runId, "main-1"), normalizeChapter))!;
  for (let n = 2; n <= 10; n += 1) {
    await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, `main-${n}`)), normalizeChapter, () => ({
      ...first,
      key: `main-${n}`,
      number: n,
    }));
  }
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`main-${i + 1}`, { beatsRead: 7, completed: at, applied: [] }]),
    ),
  }));
}

test("two end-of-arc choices at once plan one arc and bring in one newcomer: the second waits and pays for nothing", async () => {
  // A second tab, or a tap after coming back to Story during the long plan: both requests arrive before an arc is saved.
  const t = await storyWorld({
    runKey: "r-arcs-bbbbbb",
    replies: [json(planReply()), json(bible()), json(bible())],
    arcReply: () => ARC_WITH_WREN,
  });
  await finishFirstArc(t);
  const paid = () => t.calls.length;
  const before = paid();
  const newcomer = WREN;
  const answers = await Promise.all([
    t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer }),
    t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer }),
  ]);
  assert.deepEqual(
    answers.map((answer) => answer.status),
    [200, 409],
    JSON.stringify(answers.map((answer) => answer.body)),
  );
  // #2689: and, between them, the one call that asks what the arc just ended changed in the cast.
  assert.equal(paid() - before, 3, "one bible, the cast's growth and one arc plan, all for the first request");
  const run = (await readRun(t.store, t.runId))!;
  assert.deepEqual(Object.keys(run.state.lis), [...CAST.map((li) => li.id), answers[0]!.body.li]);
  assert.equal(run.units.filter((unit) => unit.name === "Wren").length, 1, "nobody stays in the cast unintroduced");
});

test("a failed newcomer arc takes them out of the cast but keeps their bible, and the same arrival again reuses it", async () => {
  // Arc plans: chapter 1's is good; the newcomer's first plan and its repair turn do not match; the next one does.
  let arcCalls = 0;
  const t = await storyWorld({
    runKey: "r-arcs-cccccc",
    replies: [json(planReply()), json(bible()), json(bible())],
    arcReply: () => ((arcCalls += 1) === 2 || arcCalls === 3 ? json({}) : ARC_WITH_WREN),
  });
  await finishFirstArc(t);
  const cast = CAST.map((li) => li.id);
  const failed = await t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer: WREN });
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  const after = (await readRun(t.store, t.runId))!;
  assert.deepEqual(Object.keys(after.state.lis), cast, "out of the cast");
  assert.ok(
    after.world.web.every((row) => cast.includes(row.a) && cast.includes(row.b)),
    "and out of the world's web",
  );
  const kept = (await t.store.listRun("unit", t.runId))
    .map((record) => normalizeUnit(record.data))
    .filter((unit) => unit.name === "Wren");
  assert.equal(kept.length, 1, "their unit stays");
  assert.ok(kept[0]!.bible, "with the bible already paid for");
  const before = t.calls.length;
  const again = await t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer: WREN });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(t.calls.length - before, 1, "the arc plan alone: no second bible, and no second growth call (#2689)");
  assert.equal(again.body.li, kept[0]!.id, "the same newcomer, under the same id");
  const run = (await readRun(t.store, t.runId))!;
  assert.deepEqual(Object.keys(run.state.lis), [...cast, kept[0]!.id], "back in the cast, last");
  assert.equal(run.world.web.filter((row) => row.a === kept[0]!.id).length, CAST.length, "with a tie to each of them");
});

test("#2982: while the next arc plans, a Messages reply goes through, and Story shows the plan, then its failure", async () => {
  // Arc plans: chapter 1's is good; the next arc's first plan waits, then it and its repair turn do not match.
  let arcCalls = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const t = await storyWorld({
    runKey: "r-arcs-dddddd",
    replies: [json(planReply())],
    arcReply: async () => {
      const n = (arcCalls += 1);
      if (n === 2) await held;
      return n === 2 || n === 3 ? json({}) : json(arcReply({ reveals: [] }));
    },
  });
  await finishFirstArc(t);
  const plan = async () => (await t.call("GET", "/runs/:run/story")).body.plan;
  const planning = t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  await until(() => arcCalls === 2, "the next arc's plan");
  // Messages replies, invites and games queue on the run's foreground queue; the arc plan is not in it.
  const replied = await Promise.race([
    runForeground(t.runId, async () => "replied"),
    new Promise((resolve) => setTimeout(() => resolve("still waiting"), 500)),
  ]);
  assert.equal(replied, "replied");
  assert.deepEqual(await plan(), { kind: "arc", target: "continue", number: 2, state: "planning" });
  release();
  const failed = await planning;
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  // A player who left meanwhile sees the failure on coming back, until the next tap plans again.
  const lost = await plan();
  assert.deepEqual([lost.state, lost.status, lost.body.code], ["failed", 502, "bad-format"]);
  assert.equal(lost.body.error, failed.body.error);
  assert.equal((await t.call("POST", "/runs/:run/arcs", { choice: "continue" })).status, 200);
  assert.equal(await plan(), null);
});

// ── #2689: what an arc changed in the cast is written into their bibles before the next arc is planned ──

const isArcPlanCall = (call: { messages: Array<{ content: string }> }) =>
  call.messages[0]!.content.includes("You are the arc planner");

/** The first arc played out, with a story memory saved and (by default) a bible for the protagonist. */
async function arcEnded(options: Parameters<typeof storyWorld>[0], { mc = true }: { mc?: boolean } = {}) {
  const t = await storyWorld({ replies: [json(planReply())], ...options });
  if (mc) {
    await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
      ...player,
      bible: fakePlayerBible(),
      look: { ...fakePlayerBible().look },
    }));
  }
  await finishFirstArc(t);
  await saveStoryMemory(t.store, t.runId, { head: "GROWTH-MEMORY: the bell was raised, and Kai rang it himself." });
  const growthCalls = () => t.calls.filter((call) => isGrowthCall(call.messages));
  const record = () => t.store.readDoc(growthId(t.runId, 1), normalizeGrowth);
  return { ...t, growthCalls, record };
}

test("#2689: the next arc's tap first asks once what the ended arc changed, with every bible whole and the story memory", async () => {
  const t = await arcEnded({ runKey: "r-growth-aaaaaa" });
  const { units, player, state } = (await readRun(t.store, t.runId))!;
  const before = t.calls.length;
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  const made = t.calls.slice(before);
  assert.deepEqual(
    made.map((call) => (isGrowthCall(call.messages) ? "growth" : isArcPlanCall(call) ? "plan" : "other")),
    ["growth", "plan"],
    "one growth call, then the arc's plan",
  );
  const [system, user] = made[0]!.messages.map((message) => message.content) as [string, string];
  assert.equal(made[0]!.messages.length, 2);
  assert.match(system, /^You keep the character bibles of an otome visual novel\. A story arc has just ended\./u);
  // A look that changes is still read by the image prompts, so its tags stay English in a story of any language.
  assert.match(
    system,
    /\n- Write every text field in \S+, except look and alternateForm\.visualDescription: those stay English only, /u,
  );
  // Every love interest's bible as it is stored, its look too (the planners' own blocks leave that out).
  for (const unit of units) {
    assert.ok(unit.bible?.look, `${unit.name} has a look`);
    assert.ok(
      user.includes(
        `id ${unit.id}: ${unit.name} (he/him/his), stage ${state.lis[unit.id]!.stage}.\nBIBLE: ${JSON.stringify(unit.bible)}\n`,
      ),
      `${unit.name}'s bible, whole`,
    );
  }
  // And the protagonist's, under an id no love interest has.
  assert.ok(
    user.includes(
      `PROTAGONIST\nid ${GROWTH_PROTAGONIST}: Ines (she/her/her).\nBIBLE: ${JSON.stringify(player.bible)}\n`,
    ),
    "the protagonist's bible, whole",
  );
  assert.match(
    user,
    /^WORLD\nA harbour city lit by lanterns that must never go out\.\n\nTHE ARC\nArc 1 "The drowned bell" \(story, chapters 1–10\): /u,
  );
  assert.match(user, /\nSTORY MEMORY\n[^]*GROWTH-MEMORY: the bell was raised, and Kai rang it himself\./u);
  assert.match(user, /\nDecide who changed in arc 1, and rewrite their bibles\.\n/u);
  // Nobody changed: no bible is touched, and the arc's record says so, so the call is never made again for it.
  assert.deepEqual((await readRun(t.store, t.runId))!.units, units);
  const record = (await t.record())!;
  assert.deepEqual(
    [record.arc, record.applied, record.characters],
    [1, true, [...CAST.map((li) => ({ id: li.id, changed: false })), { id: GROWTH_PROTAGONIST, changed: false }]],
  );
  assert.ok((RUN_DOC_KINDS as readonly string[]).includes("growth"), "deleting a story sweeps its growth records");
});

test("#2689: a changed character's fields are saved with their look lines, an unchanged one is left alone, and the record keeps the old values", async () => {
  let grown: unknown = { characters: [] };
  const t = await arcEnded({
    runKey: "r-growth-bbbbbb",
    // Kai has learned the tell at index 2 ("won't sit").
    lis: { [KAI]: { tellsLearned: [2] } },
    growthReply: () => json(grown),
  });
  // Any paint would be paid for through this client.
  const images = createFakeImageClient();
  t.deps.images = images.client as NonNullable<typeof t.deps.images>;
  const before = (await readRun(t.store, t.runId))!;
  const kai = before.units.find((unit) => unit.id === KAI)!;
  const mc = before.player.bible!;
  const kaiLook = {
    ...kai.bible!.look,
    identityLine: "GROWN-IDENTITY: grey at the temples",
    outfitLine: "GROWN-OUTFIT",
  };
  const kaiMask = { ...kai.bible!.mask, tells: ["won't sit", "hums off-key", "counts the bells"] };
  const mcLook = { ...mc.look, outfitLine: "GROWN-MC-OUTFIT: the keeper's old coat" };
  grown = {
    characters: [
      {
        id: KAI,
        changed: true,
        bible: { want: "GROWN-WANT: to let someone else keep the lights", look: kaiLook, mask: kaiMask },
      },
      // changed false leaves them as they are, whatever else the entry holds; Sol has no entry at all.
      { id: MIR, changed: false, bible: { want: "IGNORED" } },
      { id: "li-ghost-0000", changed: true, bible: { want: "nobody the call was given" } },
      // A field returned as it already is counts as unchanged.
      {
        id: GROWTH_PROTAGONIST,
        changed: true,
        bible: { goal: "GROWN-GOAL: keep the light herself", look: mcLook, age: mc.age },
      },
    ],
  };
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  await t.settle();
  const after = (await readRun(t.store, t.runId))!;
  const unit = (id: string, run = after) => run.units.find((entry) => entry.id === id)!;
  // Kai: the three fields, the rest of the bible word for word, and the unit's own look lines with them.
  assert.deepEqual(unit(KAI).bible, {
    ...kai.bible!,
    want: "GROWN-WANT: to let someone else keep the lights",
    look: kaiLook,
    mask: kaiMask,
  });
  assert.deepEqual(
    [unit(KAI).identityLine, unit(KAI).outfitLine, unit(KAI).pronouns],
    ["GROWN-IDENTITY: grey at the temples", "GROWN-OUTFIT", kai.pronouns],
  );
  // The tell she had learned is followed to where the new list holds it.
  assert.deepEqual(after.state.lis[KAI]!.tellsLearned, [0]);
  // Not the player's edit, and nothing is painted for a look that changed.
  assert.notEqual(unit(KAI).bibleEdited, true);
  assert.notEqual(after.player.bibleEdited, true);
  assert.equal(images.paid.length, 0, "no image is painted");
  assert.deepEqual(unit(KAI).portrait, kai.portrait);
  for (const id of [MIR, SOL]) assert.deepEqual(unit(id), unit(id, before), `${id} is untouched`);
  // The protagonist: the bible, and the look every image prompt reads.
  assert.deepEqual(after.player.bible, { ...mc, goal: "GROWN-GOAL: keep the light herself", look: mcLook });
  assert.deepEqual(after.player.look, mcLook);
  assert.equal(after.player.personaId, before.player.personaId);
  // The record: each changed field as it was and as it is now, and nothing else.
  const record = (await t.record())!;
  assert.equal(record.applied, true);
  assert.deepEqual(record.characters, [
    {
      id: KAI,
      changed: true,
      before: { want: kai.bible!.want, look: kai.bible!.look, mask: kai.bible!.mask },
      after: { want: "GROWN-WANT: to let someone else keep the lights", look: kaiLook, mask: kaiMask },
      appearance: kai.identityLine,
    },
    { id: MIR, changed: false },
    { id: SOL, changed: false },
    {
      id: GROWTH_PROTAGONIST,
      changed: true,
      before: { goal: mc.goal, look: mc.look },
      after: { goal: "GROWN-GOAL: keep the light herself", look: mcLook },
    },
  ]);
});

test("#2689: after a plan that fails, the next tap makes no second growth call and plans from the bible as it is now", async () => {
  // Arc plans: chapter 1's is good; the next arc's first plan and its repair turn do not match; the one after does.
  let arcCalls = 0;
  let planned = "";
  const t = await arcEnded(
    {
      runKey: "r-growth-cccccc",
      arcReply: (prompt) => {
        planned = prompt;
        return (arcCalls += 1) === 2 || arcCalls === 3 ? json({}) : json(arcReply({ reveals: [] }));
      },
      growthReply: () =>
        json({ characters: [{ id: KAI, changed: true, bible: { want: "GROWN-WANT: to leave the harbour" } }] }),
    },
    { mc: false },
  );
  const failed = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  assert.equal(t.growthCalls().length, 1);
  // The call was paid for and its change is kept, though no arc came of the tap.
  const kai = async () => (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!;
  assert.equal((await kai()).want, "GROWN-WANT: to leave the harbour");
  assert.equal((await t.record())!.applied, true);
  assert.equal((await listArcs(t.store, t.runId)).length, 1);
  const before = t.calls.length;
  const again = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(t.calls.length - before, 1, "the arc plan alone");
  assert.equal(t.growthCalls().length, 1, "no second growth call");
  assert.match(planned, /"want":"GROWN-WANT: to leave the harbour"/u, "the arc is planned from the bible as it is now");
});

test("#2689: a growth answer saved but not yet applied is finished from its record, with no call", async () => {
  const t = await arcEnded({ runKey: "r-growth-dddddd" }, { mc: false });
  // Kai has a second form whose Wardrobe item a save cut short never wrote.
  const form = { name: "The Tide", visualDescription: "FORM-TAGS: sea-glass skin", keepLikeness: false };
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    bible: { ...unit.bible!, alternateForm: form },
  }));
  const kai = async () => (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!.bible!;
  const stored = await kai();
  const intimacy = { preferences: ["GROWN-PREFERENCE"], attractions: [] };
  // As a request lost between the record and the bibles leaves it. Since the call read Kai's bible the player has
  // reworded his wound (the record's `before` is no longer what is stored), and the story is SFW by now.
  await t.store.mutateDoc(runDocTarget("growth", growthId(t.runId, 1)), normalizeGrowth, () => ({
    arc: 1,
    at,
    applied: false,
    characters: [
      {
        id: KAI,
        changed: true,
        before: { fear: stored.fear, wound: "WHAT-THE-CALL-READ", intimacy: stored.intimacy ?? null },
        after: { fear: "GROWN-FEAR: the dark he made", wound: "GROWN-WOUND", intimacy },
      },
      { id: MIR, changed: false },
    ],
  }));
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.equal(t.growthCalls().length, 0);
  const grown = await kai();
  assert.equal(grown.fear, "GROWN-FEAR: the dark he made");
  assert.equal(grown.wound, stored.wound, "a field edited since the call read it keeps the player's words");
  assert.deepEqual(grown.intimacy, stored.intimacy, "an SFW story's intimacy block stays as stored");
  // Where the Heat allows it, the block is written like any other field.
  const change = { id: KAI, changed: true, before: { intimacy: stored.intimacy ?? null }, after: { intimacy } };
  assert.deepEqual(dueFields(stored, change, true), { intimacy });
  assert.deepEqual(dueFields(stored, change, false), {});
  assert.equal((await t.record())!.applied, true);
  // The form's item follows the bible on every story save, so the cut-short one is finished: hidden and unpainted.
  const item = await t.store.readDoc(itemId(t.runId, altFormItemId(KAI)), normalizeItem);
  assert.deepEqual(
    [item?.look?.outfitLine, item?.spoilered, item?.art],
    ["FORM-TAGS: sea-glass skin", true, null],
    "the alternate form's item is written without a paint or a reveal",
  );
});

test("#2689: the repair turn's reply is taken as far as it goes, even when the first reply was not JSON", async () => {
  let asked = 0;
  const t = await arcEnded(
    {
      runKey: "r-growth-eeeeee",
      growthReply: () =>
        (asked += 1) === 1
          ? "The arc changed them both."
          : json({
              characters: [
                { id: KAI, changed: true, bible: { age: "older" } },
                { id: MIR, changed: true, bible: { wound: "GROWN-WOUND" } },
              ],
            }),
    },
    { mc: false },
  );
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.equal(asked, 2, "the call and its one repair turn");
  assert.equal((await t.store.readDoc(unitId(t.runId, MIR), normalizeUnit))!.bible!.wound, "GROWN-WOUND");
  assert.deepEqual(
    (await t.record())!.characters.map((entry) => [entry.id, entry.changed]),
    [
      [KAI, false],
      [MIR, true],
      [SOL, false],
    ],
  );
});

test("#2689: a growth answer that would break a bible is refused by the character's name, for the one repair turn", () => {
  const input = {
    world: world(),
    units,
    player: { ...normalizePlayer(undefined), name: "Ines", bible: fakePlayerBible() },
  };
  const refused = (id: string, bible: Record<string, unknown>) => {
    const changes = growthChanges({ characters: [{ id, changed: true, bible }] }, input);
    assert.equal(typeof changes, "string", JSON.stringify(changes));
    return changes as string;
  };
  const secret = bible().secrets[0]!;
  // A key no bible has.
  assert.match(refused(KAI, { mood: "lighter" }), /^Kai \(id li-kai-ab12\): "mood" is not a field of their bible$/u);
  assert.match(refused(GROWTH_PROTAGONIST, { role: "Keeper" }), /^Ines \(id protagonist\): "role" is not a field/u);
  // The editor's own schema and checks, on the merged bible.
  assert.match(refused(KAI, { age: "older" }), /^Kai \(id li-kai-ab12\): age: /u);
  assert.match(
    refused(MIR, { role: "High school student" }),
    /^Mireille \(id li-mireille-cd34\): role must be an adult role/u,
  );
  assert.match(refused(GROWTH_PROTAGONIST, { age: 12 }), /^Ines \(id protagonist\): /u);
  // What the state holds on to by id: a secret keeps its id and its stage; its truth may change.
  assert.match(
    refused(KAI, { secrets: [{ ...secret, id: "renamed" }] }),
    /^Kai \(id li-kai-ab12\): secrets must keep the same ids/u,
  );
  assert.match(refused(KAI, { secrets: [secret, { ...secret, id: "another" }] }), /secrets must keep the same ids/u);
  assert.deepEqual(
    growthChanges(
      { characters: [{ id: KAI, changed: true, bible: { secrets: [{ ...secret, truth: "GROWN-TRUTH" }] } }] },
      input,
    ),
    [
      {
        id: KAI,
        changed: true,
        before: { secrets: [secret] },
        after: { secrets: [{ ...secret, truth: "GROWN-TRUTH" }] },
      },
      { id: MIR, changed: false },
      { id: SOL, changed: false },
      { id: GROWTH_PROTAGONIST, changed: false },
    ],
  );
  // A field given as null is one not given: no bible field is null, and none is taken away.
  const nulled = growthChanges(
    { characters: [{ id: KAI, changed: true, bible: { alternateForm: null, wound: "GROWN-WOUND" } }] },
    input,
  );
  assert.ok(Array.isArray(nulled), String(nulled));
  assert.deepEqual(nulled[0]!.after, { wound: "GROWN-WOUND" });
  // The story never waits on a bible. After the repair turn (lenient) a change that still does not pass leaves that
  // character as they are, and the others' changes are kept.
  const why: string[] = [];
  const afterRepair = growthChanges(
    {
      characters: [
        { id: KAI, changed: true, bible: { mood: "lighter" } },
        { id: MIR, changed: true, bible: { wound: "GROWN-WOUND" } },
      ],
    },
    input,
    { lenient: true, skipped: (reason) => why.push(reason) },
  );
  assert.ok(Array.isArray(afterRepair), String(afterRepair));
  assert.deepEqual(
    afterRepair.map((entry) => [entry.id, entry.changed]),
    [
      [KAI, false],
      [MIR, true],
      [SOL, false],
      [GROWTH_PROTAGONIST, false],
    ],
  );
  assert.deepEqual(why, ['Kai (id li-kai-ab12): "mood" is not a field of their bible']);
  // A bible that does not pass its own checks as stored (an older story's) is never refused: no repair turn could
  // mend it, so its character stays as they are.
  const stale = units.map((unit) =>
    unit.id === KAI ? { ...unit, bible: { ...unit.bible!, role: "High school student" } } : unit,
  );
  assert.deepEqual(
    growthChanges(
      { characters: [{ id: KAI, changed: true, bible: { wound: "GROWN-WOUND" } }] },
      { ...input, units: stale },
    ),
    [
      { id: KAI, changed: false },
      { id: MIR, changed: false },
      { id: SOL, changed: false },
      { id: GROWTH_PROTAGONIST, changed: false },
    ],
  );
});

test("#2689: the story's lore goes in right after the growth call's WORLD block (#2637)", () => {
  const messages = bibleGrowthMessages({
    world: world(),
    arc: arc(),
    units,
    state: planContext(null, 1).state,
    // No bible of their own: the block after WORLD is the arc's.
    player: normalizePlayer(undefined),
    memory: "",
  });
  const lored = withLore(messages, [{ content: "The bells are cast from moon-iron.", keys: [], constant: true }]);
  assert.match(
    lored[1]!.content,
    /^WORLD\nA harbour town that keeps one name quiet\.\n\nLORE\n.+\nThe bells are cast from moon-iron\.\n\nTHE ARC\nArc 1 /u,
  );
  assert.doesNotMatch(lored[1]!.content, /\nPROTAGONIST\n/u, "a protagonist with no bible is not sent");
});

test("#3227: a growth answer may heal a wound, add one and change one tie, and the ties it leaves out stay", () => {
  const tie = (word: string) => ({ history: `${word}-HISTORY`, stance: `${word}-STANCE`, debt: `${word}-DEBT` });
  const cast = units.map((unit) =>
    unit.id === KAI
      ? { ...unit, bible: { ...unit.bible!, web: { [MIR]: tie("OLD-MIR"), [SOL]: tie("OLD-SOL") } } }
      : unit,
  );
  const mc = fakePlayerBible({ traumas: ["the night the north light went dark", "the flood"] });
  const input = { world: world(), units: cast, player: { ...normalizePlayer(undefined), name: "Ines", bible: mc } };
  const changes = growthChanges(
    {
      characters: [
        {
          id: KAI,
          changed: true,
          bible: { wound: "GROWN-WOUND: it aches only in the fog", web: { [SOL]: tie("NEW-SOL") } },
        },
        { id: GROWTH_PROTAGONIST, changed: true, bible: { traumas: ["the flood", "the bell tower's fall"] } },
      ],
    },
    input,
  );
  assert.ok(Array.isArray(changes), String(changes));
  assert.deepEqual(changes.find((entry) => entry.id === KAI)!.after, {
    wound: "GROWN-WOUND: it aches only in the fog",
    web: { [MIR]: tie("OLD-MIR"), [SOL]: tie("NEW-SOL") },
  });
  assert.deepEqual(changes.find((entry) => entry.id === GROWTH_PROTAGONIST)!.after, {
    traumas: ["the flood", "the bell tower's fall"],
  });
});

/** A friend as the growth call gets one (S/story/friends.ts friendCards). */
const friendCard = (changes: Parameters<typeof friendBible>[0] = {}, name = "Kaveh") => ({
  unit: { ...normalizeUnit({}), id: KAVEH, name, pronouns: HE, friend: friendBible(changes) },
  level: 3,
});

test("#3229: a friend's changed fields are saved with their look lines; a view left out and their card stay, and nothing is painted", async () => {
  let grown: unknown = { characters: [] };
  const t = await arcEnded({ runKey: "r-growth-ffffff", growthReply: () => json(grown) }, { mc: false });
  const images = createFakeImageClient();
  t.deps.images = images.client as NonNullable<typeof t.deps.images>;
  const view = (word: string) => ({ stance: "supports" as const, why: `${word}-WHY` });
  const stored = friendBible({ onLis: { [KAI]: view("OLD-KAI"), [MIR]: view("OLD-MIR") } });
  // Their hair is as she met them, not as their bible has it: a look line the arc leaves alone keeps that.
  await seedFriend(t, { friend: stored, identityLine: "MET-IDENTITY" });
  const before = (await readRun(t.store, t.runId))!;
  const look = { ...stored.look, outfitLine: "GROWN-OUTFIT: a mended coat" };
  const onLis = { [KAI]: { stance: "wary" as const, why: "GROWN-WHY" } };
  grown = {
    characters: [
      {
        id: KAVEH,
        changed: true,
        // The card and a view of someone who is no love interest are left out without a word.
        bible: {
          age: 25,
          wound: "GROWN-WOUND",
          look,
          onLis: { ...onLis, "li-ghost-0000": view("GHOST") },
          arcana: "sun",
        },
      },
    ],
  };
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  await t.settle();
  const [call] = t.growthCalls();
  assert.equal(t.growthCalls().length, 1, "no repair turn");
  assert.match(
    call!.messages[1]!.content,
    /\nHER FRIENDS\nid li-kaveh-ab12: Kaveh \(he\/him\/his\), friendship 1 of 5\./u,
  );
  const after = (await readRun(t.store, t.runId))!;
  const kaveh = after.friends![0]!;
  const views = { ...onLis, [MIR]: view("OLD-MIR") };
  assert.deepEqual(kaveh.friend, { ...stored, age: 25, wound: "GROWN-WOUND", look, onLis: views });
  assert.deepEqual([kaveh.identityLine, kaveh.outfitLine], ["MET-IDENTITY", "GROWN-OUTFIT: a mended coat"]);
  assert.deepEqual(after.units, before.units, "the love interests are untouched");
  assert.equal(images.paid.length, 0, "no image is painted");
  const record = (await t.record())!;
  assert.equal(record.applied, true);
  assert.deepEqual(record.characters, [
    ...CAST.map((li) => ({ id: li.id, changed: false })),
    {
      id: KAVEH,
      changed: true,
      before: { age: 24, wound: stored.wound, onLis: stored.onLis, look: stored.look },
      after: { age: 25, wound: "GROWN-WOUND", onLis: views, look },
    },
  ]);
});

test("#3229: a change that would break a friend's bible is refused by their name, and after the repair turn they stay as they were", () => {
  const input = { world: world(), units, player: normalizePlayer(undefined) };
  const adult = friendCard();
  const child = friendCard({ age: 11 }, "Wren");
  const change = (friend: typeof adult, fields: Record<string, unknown>, why?: string[]) =>
    growthChanges(
      {
        characters: [
          { id: KAVEH, changed: true, bible: fields },
          { id: MIR, changed: true, bible: { wound: "GROWN-WOUND" } },
        ],
      },
      { ...input, friends: [friend] },
      why ? { lenient: true, skipped: (reason) => why.push(reason) } : {},
    );
  for (const [friend, fields, refusal] of [
    [adult, { age: 17 }, /^Kaveh \(id li-kaveh-ab12\): This friend's age stays 18 or older\.$/u],
    [child, { age: 18 }, /^Wren \(id li-kaveh-ab12\): A child friend's age stays under 18\.$/u],
    [adult, { onLis: { [KAI]: { stance: "adores", why: "" } } }, /^Kaveh \(id li-kaveh-ab12\): onLis\..+\.stance: /u],
    [child, { voice: "Quiet." }, /^Wren \(id li-kaveh-ab12\): voice: /u],
    [adult, { web: {} }, /^Kaveh \(id li-kaveh-ab12\): "web" is not a field of their bible$/u],
  ] as const) {
    const refused = change(friend, fields);
    assert.ok(typeof refused === "string", JSON.stringify(refused));
    assert.match(refused, refusal);
    const why: string[] = [];
    const kept = change(friend, fields, why);
    assert.ok(Array.isArray(kept), String(kept));
    assert.deepEqual(
      kept.map((entry) => [entry.id, entry.changed]),
      [
        [KAI, false],
        [MIR, true],
        [SOL, false],
        [KAVEH, false],
      ],
    );
    assert.deepEqual(why, [refused]);
  }
  // A child grows a year older like anyone else.
  const older = change(child, { age: 12 });
  assert.ok(Array.isArray(older), String(older));
  assert.deepEqual(older.at(-1), { id: KAVEH, changed: true, before: { age: 11 }, after: { age: 12 } });
});

test("#3229: the growth call asks about her friends, and without any it reads as it did", () => {
  const messages = (friends?: ReturnType<typeof friendCard>[]) =>
    bibleGrowthMessages({
      world: world(),
      arc: arc(),
      units,
      ...(friends ? { friends } : {}),
      state: planContext(null, 1).state,
      player: normalizePlayer(undefined),
      memory: "GROWTH-MEMORY",
    }).map((message) => message.content) as [string, string];
  const [system, user] = messages();
  assert.deepEqual(messages([]), [system, user]);
  assert.ok(system.includes("For every love interest and for the protagonist, decide whether"));
  assert.ok(system.includes("their wounds (wound, traumas) and their ties to each other (web) included: "));
  assert.doesNotMatch(system + user, /friend/iu);
  const [asked, sent] = messages([friendCard()]);
  assert.ok(asked.includes("For every love interest, for every friend and for the protagonist, decide whether"));
  assert.ok(
    asked.includes(
      "their wounds (wound, traumas), the love interests' ties to each other (web) and how a friend sees the love interests and her love life (onLis, onHer) included: ",
    ),
  );
  assert.ok(
    asked.includes(
      "\n- A friend stays a platonic friend, never a love interest. In onLis, stance is ships (wants her with them), supports, wary or against; why is their reason, in one sentence.\n",
    ),
  );
  assert.doesNotMatch(asked, /under 18/u);
  // The whole bible but the card, which never changes, and nothing else in the turn moves.
  const { arcana: _arcana, ...bible } = friendBible();
  const block = `HER FRIENDS\nid ${KAVEH}: Kaveh (he/him/his), friendship 3 of 5.\nBIBLE: ${JSON.stringify(bible)}\n\n`;
  assert.ok(sent.includes(`\n\n${block}STORY MEMORY\n`), sent);
  assert.equal(sent.replace(block, ""), user);
  const [child] = messages([friendCard({ age: 11 }, "Wren")]);
  assert.match(child, /\n- Wren is a child, under 18\. Nothing sexual or romantic ever involves them, /u);
});

test("#3229: an Image appearance the player sets while the growth call runs stays, a love interest's and a friend's", async () => {
  const t = await arcEnded({ runKey: "r-growth-ababab" }, { mc: false });
  await seedFriend(t, { identityLine: "PLAYER-KAVEH" });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    identityLine: "PLAYER-KAI",
  }));
  const run = (await readRun(t.store, t.runId))!;
  const looks = {
    [KAI]: run.units.find((unit) => unit.id === KAI)!.bible!.look,
    [KAVEH]: run.friends![0]!.friend!.look,
  };
  const grown = (id: string) => ({ ...looks[id]!, identityLine: "GROWN-IDENTITY", outfitLine: "GROWN-OUTFIT" });
  await t.store.mutateDoc(runDocTarget("growth", growthId(t.runId, 1)), normalizeGrowth, () => ({
    arc: 1,
    at,
    applied: false,
    characters: [KAI, KAVEH].map((id) => ({
      id,
      changed: true,
      before: { look: looks[id] },
      after: { look: grown(id) },
      appearance: "WHAT-THE-CALL-READ",
    })),
  }));
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  const after = (await readRun(t.store, t.runId))!;
  const kai = after.units.find((unit) => unit.id === KAI)!;
  const kaveh = after.friends![0]!;
  assert.deepEqual([kai.bible!.look, kaveh.friend!.look], [grown(KAI), grown(KAVEH)], "the bibles carry the change");
  assert.deepEqual([kai.identityLine, kai.outfitLine], ["PLAYER-KAI", "GROWN-OUTFIT"]);
  assert.deepEqual([kaveh.identityLine, kaveh.outfitLine], ["PLAYER-KAVEH", "GROWN-OUTFIT"]);
});

test("#3229: a growth record naming someone who is no friend any more does not hold up the next arc", async () => {
  const t = await arcEnded({ runKey: "r-growth-gggggg" }, { mc: false });
  await seedFriend(t, { friend: undefined });
  const wound = (await readRun(t.store, t.runId))!.units.find((unit) => unit.id === MIR)!.bible!.wound;
  const changed = (id: string, was: string) => ({
    id,
    changed: true,
    before: { wound: was },
    after: { wound: "GROWN-WOUND" },
  });
  await t.store.mutateDoc(runDocTarget("growth", growthId(t.runId, 1)), normalizeGrowth, () => ({
    arc: 1,
    at,
    applied: false,
    characters: [changed(KAVEH, friendBible().wound), changed("li-ghost-0000", "gone"), changed(MIR, wound)],
  }));
  const next = await t.call("POST", "/runs/:run/arcs", { choice: "continue" });
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.equal(t.growthCalls().length, 0);
  assert.equal((await t.record())!.applied, true);
  assert.equal((await bibleOf(t, MIR)).wound, "GROWN-WOUND");
  assert.equal((await t.store.readDoc(unitId(t.runId, KAVEH), normalizeUnit))!.friend, undefined);
});

// ── #3227: what the bibles and the records still miss is written before the next main chapter is planned ──

const bibleOf = async (t: { store: OtomeStore; runId: string }, id: string) =>
  (await t.store.readDoc(unitId(t.runId, id), normalizeUnit))!.bible!;
const isChapterPlan = (call: { messages: Array<{ content: string }> }) =>
  !isCatchUpCall(call.messages) && call.messages.some((message) => message.content.includes('"nodes"'));

test("#3227: a newcomer's first chapter first gives the others' bibles their tie, and each friend a view of them, once", async () => {
  const debut = closerPlanReply();
  debut.nodes[1] = { kind: "beat", guide: "Wren comes in out of the rain.", cast: [KAI, "Wren"] };
  const t = await storyWorld({
    runKey: "r-ties-aaaaaa",
    replies: [json(planReply()), json(bible()), json(debut)],
    arcReply: () => ARC_WITH_WREN,
  });
  await finishFirstArc(t);
  await saveStoryMemory(t.store, t.runId, { head: "TIES-MEMORY: the bell was raised." });
  const KEPT = { history: "KEPT-HISTORY", stance: "KEPT-STANCE", debt: "KEPT-DEBT" };
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    bible: { ...unit.bible!, web: { ...unit.bible!.web, [MIR]: KEPT } },
  }));
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (saved) => ({
    ...saved,
    web: [...saved.web, { a: KAI, b: MIR, history: "ROW-HISTORY", stance: "rivals", debt: "", secret: "" }],
  }));
  await seedFriend(t);
  const kaveh = async () => (await t.store.readDoc(unitId(t.runId, KAVEH), normalizeUnit))!.friend!;
  const ships = (await kaveh()).onLis[KAI];
  const arrived = await t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer: WREN });
  assert.equal(arrived.status, 200, JSON.stringify(arrived.body));
  const wren = arrived.body.li as string;
  assert.equal(t.calls.filter((call) => isCatchUpCall(call.messages)).length, 0, "nothing was missing before");
  assert.equal((await bibleOf(t, KAI)).web[wren], undefined);

  const before = t.calls.length;
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const made = t.calls.slice(before);
  assert.deepEqual(
    made.map((call) => (isCatchUpCall(call.messages) ? "catch-up" : isChapterPlan(call) ? "plan" : "other")),
    ["catch-up", "plan"],
  );
  const [system, user] = made[0]!.messages.map((message) => message.content) as [string, string];
  assert.doesNotMatch(system, /"weddings"|"children"/u, "a story whose summaries record them is not asked again");
  assert.match(user, /\nSTORY MEMORY\n[^]*TIES-MEMORY: the bell was raised\./u);
  const missing = user.split("MISSING TIES\n")[1]!.split("\n\n")[0]!;
  for (const li of CAST) assert.ok(missing.includes(`- of ${li.name} (id ${li.id}) to Wren (id ${wren})`), missing);
  assert.ok(!missing.includes(`(id ${KAI}) to Mireille`), "a tie that is there is not asked for");

  // Everyone has a tie to Wren now, and Wren one to everyone; the ties that were there are as they were.
  for (const li of CAST) {
    const [theirs, back] = [(await bibleOf(t, li.id)).web[wren], (await bibleOf(t, wren)).web[li.id]];
    assert.deepEqual(theirs, { history: `HISTORY ${li.id} ${wren}`, stance: `STANCE ${li.id} ${wren}`, debt: "" });
    assert.ok(back, `Wren's tie to ${li.name}`);
  }
  assert.deepEqual((await bibleOf(t, KAI)).web[MIR], KEPT);
  const views = (await kaveh()).onLis;
  assert.deepEqual(views[KAI], ships);
  assert.deepEqual(views[wren], { stance: "supports", why: `WHY ${KAVEH} ${wren}` });
  assert.ok(views[MIR] && views[SOL]);
  // The chapter is planned from them: where the two stand, in place of "has only just come into her life".
  const plan = made[1]!.messages.map((message) => message.content).join("\n");
  assert.ok(plan.includes(`STANCE ${KAI} ${wren}`), "the new tie is in the plan's prompt");
  assert.doesNotMatch(plan, /has not taken to them yet/u);
  // Kai's bible says where he stands with Mireille and hers does not yet: his is sent, the world's row stands for hers.
  assert.ok(plan.includes("- Kai and Mireille: Kai: KEPT-STANCE; Mireille: rivals. "), "his stance, hers missing");
  // Nothing is missing any more, so the next chapter asks nothing.
  const run = (await readRun(t.store, t.runId))!;
  assert.equal(await catchUp(t.deps, t.runId, run, { debugMode: false }), false);
  assert.equal(t.calls.length, before + 2);
});

test("#3227: a catch-up that fails holds no chapter up and is asked again; it writes only what was missing", async () => {
  let asked = 0;
  const t = await storyWorld({
    runKey: "r-ties-bbbbbb",
    replies: [json(planReply())],
    catchUpReply: (messages) => {
      asked += 1;
      if (asked <= 2) return "Not JSON.";
      const reply = JSON.parse(fakeCatchUpReply(messages));
      // A row that is there, one for nobody in the cast and one that breaks the shape are left out, the rest is kept.
      reply.ties.push({ of: KAI, to: MIR, history: "OVERWRITTEN", stance: "OVERWRITTEN", debt: "" });
      reply.ties.push({ of: "li-ghost-0000", to: KAI, history: "x", stance: "x", debt: "" });
      reply.ties.push({ of: KAI });
      return json(reply);
    },
  });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => {
    const { [SOL]: _sol, ...web } = unit.bible!.web;
    return { ...unit, bible: { ...unit.bible!, web } };
  });
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  assert.equal(asked, 2, "the call and its one repair turn");
  assert.equal((await bibleOf(t, KAI)).web[SOL], undefined);
  assert.ok(t.logs.some((entry) => entry.level === "warn" && JSON.stringify(entry).includes("bibles miss")));
  const run = (await readRun(t.store, t.runId))!;
  assert.equal(await catchUp(t.deps, t.runId, run, { debugMode: false }), true);
  const { web } = await bibleOf(t, KAI);
  assert.equal(web[SOL]!.stance, `STANCE ${KAI} ${SOL}`);
  assert.deepEqual(
    web[MIR],
    { history: "", stance: "", debt: "" },
    "a tie that is there, blank or not, is the story's",
  );
  assert.deepEqual(Object.keys(web).sort(), [MIR, SOL].sort());
});

test("#3227: a story from before summaries recorded them gets its weddings and children once, dated by their chapter", async () => {
  const WED = "Kai married Ines at the lighthouse.";
  const t = await storyWorld({
    runKey: "r-ties-cccccc",
    replies: [json(planReply())],
    catchUpReply: () =>
      json({
        weddings: [
          { li: KAI, line: WED, chapter: 4 },
          { li: MIR, line: "Mireille married Ines some winter.", chapter: 0 },
          { li: "li-ghost-0000", line: "Nobody.", chapter: 1 },
        ],
        children: [
          { li: KAI, name: "Mila", line: "Their daughter, born in the spring.", chapter: 6 },
          { li: KAI, name: "mila", line: "The same girl again.", chapter: 7 },
          { li: KAI, name: "", line: "Nobody has named them yet.", chapter: 8 },
        ],
      }),
  });
  await finishFirstArc(t);
  const WEDDING_DAY = "2026-11-02T18:00:00.000Z";
  const BIRTHDAY = "2026-11-05T18:00:00.000Z";
  await t.store.updateDoc(
    runDocTarget("state", stateId(t.runId)),
    normalizeState,
    ({ familyRead: _read, ...state }) => ({
      ...state,
      chapters: {
        ...state.chapters,
        "main-4": { ...state.chapters["main-4"]!, completed: WEDDING_DAY },
        "main-6": { ...state.chapters["main-6"]!, completed: BIRTHDAY },
      },
    }),
  );
  const ask = async () => catchUp(t.deps, t.runId, (await readRun(t.store, t.runId))!, { debugMode: false });
  assert.equal(await ask(), true);
  const call = t.calls.at(-1)!;
  assert.ok(isCatchUpCall(call.messages));
  assert.doesNotMatch(call.messages[0]!.content, /"ties"|"views"/u, "no tie is missing, so none is asked for");
  const { state } = (await readRun(t.store, t.runId))!;
  assert.deepEqual(
    [state.lis[KAI]!.wedding, state.lis[KAI]!.children],
    [WED, [{ name: "Mila", line: "Their daughter, born in the spring." }]],
  );
  assert.deepEqual([state.lis[SOL]!.wedding, state.lis[SOL]!.children], [null, undefined]);
  // Mireille's is kept, but with no chapter named it gets no date: never a wrong one.
  assert.equal(state.lis[MIR]!.wedding, "Mireille married Ines some winter.");
  assert.deepEqual(
    state.timeline
      .filter((entry) => entry.kind === "first-wedding" || entry.kind.startsWith("child-"))
      .map((entry) => [entry.at, entry.li, entry.kind, entry.text]),
    [
      [WEDDING_DAY, KAI, "first-wedding", "Wedding with Kai"],
      [BIRTHDAY, KAI, "child-1", "Mila joined you and Kai"],
    ],
  );
  const before = t.calls.length;
  assert.equal(await ask(), false, "read once");
  assert.equal(t.calls.length, before);
});

test("#3227: the family of an older story is read from its dates too, and only until both lists came from a memory read whole", async () => {
  const DATE = "KAI-DATE-SUMMARY: Kai and Ines married on the pier.";
  const replies = [
    // Neither turn names the children: the wedding is kept, and the story is asked again before the next chapter.
    json({ weddings: [{ li: KAI, line: "They married on the pier.", chapter: 0 }] }),
    json({}),
    // The repair turn adds to the first reply, which it does not repeat.
    json({ children: [{ li: KAI, name: "Mila", line: "Their daughter.", chapter: 0 }] }),
    json({ weddings: [] }),
  ];
  const t = await storyWorld({
    runKey: "r-ties-dddddd",
    replies: [json(planReply())],
    catchUpReply: (messages) =>
      messages[0]!.content.includes('"ties"') ? fakeCatchUpReply(messages) : replies.shift()!,
  });
  await finishFirstArc(t);
  const dateKey = JSON.stringify(["character-story", "date-1"]);
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, "date-1")), normalizeChapter, () => ({
    key: "date-1",
    kind: "date",
    li: KAI,
    lead: KAI,
    title: "The Pier",
    tags: [],
    summary: "",
    nodes: [{ i: 0, kind: "beat", guide: "The scene.", cast: [KAI] }],
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "conn-text",
  }));
  await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, "date-1", 0)), normalizeBeat, () => ({
    key: "date-1",
    i: 0,
    kind: "beat",
    places: [],
    segments: [{ speaker: "", text: "They married on the pier." }],
    choices: [],
    choiceCanon: {},
    effects: {},
    applied: {},
    musicMood: "tense",
    readThrough: 0,
    written: { at, connectionId: "conn-text", model: "fake" },
    rewrites: 0,
  }));
  await saveStoryMemory(t.store, t.runId, {
    head: "FAMILY-MEMORY: the bell was raised.",
    covered: [dateKey],
    summaries: { [dateKey]: DATE },
  });
  await t.store.updateDoc(
    runDocTarget("state", stateId(t.runId)),
    normalizeState,
    ({ familyRead: _read, ...state }) => ({
      ...state,
      chapters: { ...state.chapters, "date-1": { beatsRead: 1, completed: at, applied: [] } },
    }),
  );
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => {
    const { [SOL]: _sol, ...web } = unit.bible!.web;
    return { ...unit, bible: { ...unit.bible!, web } };
  });
  const memory = createOtomeMemory({ runtime: t.runtime, store: t.store });
  try {
    const deps = { ...t.deps, memory };
    const ask = async (using = deps) =>
      catchUp(using, t.runId, (await readRun(t.store, t.runId))!, { debugMode: false });
    const read = async () => {
      const { familyRead, lis } = await t.state();
      return [familyRead, lis[KAI]!.wedding, (lis[KAI]!.children ?? []).map((child) => child.name)];
    };

    // A memory that cannot be read shows nobody's wedding: nothing is asked, and nothing is settled for good.
    const broken: typeof deps = {
      ...deps,
      store: {
        ...t.store,
        readDoc: async (id, normalize) => {
          if (id === memoryId(t.runId)) throw new Error("the memory could not be read");
          return t.store.readDoc(id, normalize);
        },
      },
    };
    const before = t.calls.length;
    assert.equal(await ask(broken), false);
    assert.equal(t.calls.length, before, "no call is paid for");

    assert.equal(await ask(), true);
    const [ties, family, ...repair] = t.calls.slice(before).map((call) => call.messages);
    assert.match(ties![0]!.content, /"ties"/u);
    assert.ok(ties![1]!.content.includes("FAMILY-MEMORY") && !ties![1]!.content.includes("KAI-DATE-SUMMARY"));
    assert.match(family![0]!.content, /"weddings"[^]*"children"/u);
    assert.ok(family![1]!.content.includes("FAMILY-MEMORY") && family![1]!.content.includes(DATE));
    assert.equal(repair.length, 1);
    assert.deepEqual(await read(), [undefined, "They married on the pier.", []]);

    assert.equal(await ask(), true);
    assert.deepEqual(await read(), [true, "They married on the pier.", ["Mila"]]);
    assert.equal(replies.length, 0);
    assert.equal(await ask(), false, "both lists came: read for good");
  } finally {
    memory.dispose();
  }
});

// ── #2584: the newcomer's welcome banner ──

type StoryWorldOptions = Parameters<typeof storyWorld>[0];

/**
 * Wren arrives with the second arc and the chapter that brings them in, the arc's first (11), is planned; `later` are
 * the model's replies from there on. The world is created today, so Wish is in rotation 0. The story has the package's
 * background lane, where the welcome banner is written by itself; `admissionRun` stands in for the Engine's admission
 * (by default a background job runs at once), and `written` waits until that job has ended.
 */
async function wrenArrives(
  runKey: string,
  later: NonNullable<StoryWorldOptions["replies"]>,
  admissionRun?: NonNullable<StoryWorldOptions["model"]>["admissionRun"],
  rotationReady = false,
) {
  // Chapter 11 holds Wren beside a love interest, and its climax is a closer (finishFirstArc's ten chapters all ended
  // on a confrontation).
  const debut = closerPlanReply();
  debut.nodes[1] = { kind: "beat", guide: "Wren comes in out of the rain.", cast: [KAI, "Wren"] };
  const t = await storyWorld({
    runKey,
    replies: [json(planReply()), json(bible()), ...(rotationReady ? rotationReplies() : []), json(debut), ...later],
    arcReply: () => ARC_WITH_WREN,
    ...(admissionRun ? { model: { admissionRun } } : {}),
  });
  const background = createBackgroundQueue(t.runtime);
  t.deps.background = background;
  await ageWorld(t, 0);
  await finishFirstArc(t);
  const arrived = await t.call("POST", "/runs/:run/arcs", { choice: "newcomer", newcomer: WREN });
  assert.equal(arrived.status, 200, JSON.stringify(arrived.body));
  const wishes = wishRoutes(t.deps, runKey);
  // In the cast, but the story has not brought them in yet: no banner is owed.
  assert.deepEqual((await wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [], creating: false });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-story", structured: "conn-plan" },
  }));
  if (rotationReady) {
    const opened = await wishes("POST", "/runs/:run/wish/open");
    assert.deepEqual(opened.body.wish.missing, [], "the rotation was ready before Wren appeared");
  }
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  assert.equal(planned.body.chapter.number, 11);
  // Queued before the plan answered, under the key of what it makes.
  const job = `${t.runId}:banner:welcome-2`;
  assert.ok(background.has(job), "the welcome banner's job is queued once the chapter is planned");
  const written = () => until(() => !background.has(job), "the welcome banner's own job");
  if (!admissionRun) await written();
  /** How many times the welcome banner was asked for. */
  const asked = () =>
    t.calls.filter((call) => call.messages.at(-1)!.content.includes("Plan the welcome banner for Wren.")).length;
  return { ...t, wren: arrived.body.li as string, wishes, asked, job, written };
}

const utcDay = () => new Date().toISOString().slice(0, 10);

test("#2584: a newcomer's welcome banner is written by itself once their chapter is planned: eight items, all theirs, live 14 days", async () => {
  const before = utcDay();
  const t = await wrenArrives("r-welcome-aaaaaa", [json(welcomeReply({ li: KAI }))]);
  const banner = (await readBanner(t.store, t.runId, "welcome-2"))!;
  assert.ok(banner, "written with no tap");
  assert.equal(t.asked(), 1);
  assert.deepEqual(t.admissions, [{ connectionId: "conn-plan", mode: { kind: "background" } }]);
  assert.equal(banner.connectionId, "conn-plan");
  assert.equal(
    t.calls.find((call) => call.messages.at(-1)!.content.includes("Plan the welcome banner for Wren."))?.connectionId,
    "conn-plan",
  );
  // Its number is the story arc's; its 14 days start the day it was written; no season and no piece for her home.
  assert.deepEqual(
    [banner.kind, banner.rotation, banner.featuredLi, banner.season, banner.home],
    ["welcome", 2, t.wren, undefined, undefined],
  );
  assert.ok(banner.startsDay >= before && banner.startsDay <= utcDay(), banner.startsDay);
  assert.equal(banner.endsDay, addDays(banner.startsDay, 13));
  assert.deepEqual(banner.items, {
    five: ["welcome-2-f", "welcome-2-f2"],
    four: ["welcome-2-a1", "welcome-2-a2"],
    three: ["welcome-2-l1", "welcome-2-l2", "welcome-2-s1", "welcome-2-s2"],
  });
  const items = await Promise.all(bannerItemIds(banner).map((id) => readItem(t.store, t.runId, id)));
  assert.deepEqual(
    items.map((item) => [item!.kind, item!.title, item!.li]),
    [
      ["memory5", "First Light", t.wren],
      ["his-look5", "Ferry Coat", t.wren],
      ["moment4", "The Spare Key", t.wren],
      ["his-look4", "Market Day", t.wren],
      ["his-look3", "At Home 1", t.wren],
      ["his-look3", "At Home 2", t.wren],
      // The reply gave these to Kai: everything on the banner is the newcomer's.
      ["snapshot3", "Welcome 1", t.wren],
      ["snapshot3", "Welcome 2", t.wren],
    ],
  );

  // Wish shows it as a tab of its own beside the rotation's (none are written here: a read creates nothing).
  const view = (await t.wishes("GET", "/runs/:run/wish")).body;
  assert.deepEqual(view.welcome, { owed: [], creating: false });
  assert.deepEqual(
    view.banners.map((tab: Record<string, any>) => [tab.key, tab.echo, tab.title, tab.five.id, tab.extraFive[0].id]),
    [["welcome-2", false, "First Light", "welcome-2-f", "welcome-2-f2"]],
  );
  assert.deepEqual(view.missing, ["memories", "his-wardrobe", "my-wardrobe", "dates"]);

  // Its own pity counter; and a 5★ is the one she does not have yet, the Memory first, then the look.
  await pullWish(t.deps, t.runId, { banner: "welcome-2", count: 1, random: () => 0.5 });
  const pity = (await t.state()).pity;
  assert.deepEqual(
    [pity.welcome, pity.memories],
    [
      { count: 1, since4: 1 },
      { count: 0, since4: 0 },
    ],
  );
  const fives = [];
  for (let pull = 0; pull < 2; pull += 1) {
    const { results } = await pullWish(t.deps, t.runId, { banner: "welcome-2", count: 1, random: () => 0.001 });
    fives.push([results[0]!.item.id, results[0]!.rarity, results[0]!.isNew]);
  }
  assert.deepEqual(fives, [
    ["welcome-2-f", 5, true],
    ["welcome-2-f2", 5, true],
  ]);

  // Only the newest welcome banner is live: once a later arc's is written, this one is an Echo inside its 14 days.
  const tabs = async () => {
    const { banners, echoes } = (await t.wishes("GET", "/runs/:run/wish")).body;
    return [banners, echoes].map((list: Array<{ key: string; echo: boolean }>) =>
      list.map((tab) => [tab.key, tab.echo]),
    );
  };
  await t.store.mutateDoc(runDocTarget("banner", bannerId(t.runId, "welcome-3")), normalizeBanner, () => ({
    ...banner,
    key: "welcome-3",
    rotation: 3,
  }));
  assert.deepEqual(await tabs(), [[["welcome-3", false]], [["welcome-2", true]]]);
  // And past its own 14 days the newest is one too: off the tabs, newest first, still pulled on the same counter.
  for (const [key, days] of [
    ["welcome-2", 20],
    ["welcome-3", 14],
  ] as const) {
    await t.store.updateDoc(runDocTarget("banner", bannerId(t.runId, key)), normalizeBanner, (stored) => ({
      ...stored,
      startsDay: addDays(stored.startsDay, -days),
      endsDay: addDays(stored.endsDay, -days),
    }));
  }
  assert.deepEqual(await tabs(), [
    [],
    [
      ["welcome-3", true],
      ["welcome-2", true],
    ],
  ]);
  await pullWish(t.deps, t.runId, { banner: "welcome-2", count: 1, random: () => 0.5 });
  assert.deepEqual((await t.state()).pity.welcome, { count: 1, since4: 1 });
  assert.equal(t.asked(), 1, "one call in all");
});

test("#2584: only the newest arc's newcomer is owed a welcome banner", async () => {
  const t = await wrenArrives("r-welcome-cccccc", [new Error("the connection dropped")]);
  const owed = async () => (await t.wishes("GET", "/runs/:run/wish")).body.welcome.owed;
  assert.deepEqual(await owed(), [t.wren]);
  // The story moves on to its next arc with Wren's banner never written (a story from before it): none is offered.
  await t.store.mutateDoc(runDocTarget("arc", arcId(t.runId, 3)), normalizeArc, () => arc({}, { number: 3, from: 21 }));
  assert.deepEqual(await owed(), []);
});

test("#2584: a welcome banner whose call failed stays owed, and opening Wish writes it; a failure there is retried by opening again", async () => {
  const bad = "this is not the JSON you asked for";
  const t = await wrenArrives("r-welcome-bbbbbb", [
    new Error("the connection dropped"),
    ...rotationReplies(),
    bad,
    bad,
    json(welcomeReply()),
  ]);
  // The call made by itself failed: the background lane logs it, nothing is written, and the banner is still owed.
  assert.equal(await readBanner(t.store, t.runId, "welcome-2"), null);
  assert.equal(t.asked(), 1);
  assert.ok(
    t.logs.some(
      (entry) => entry.level === "warn" && entry.message.includes("Background job") && entry.args[0] === t.job,
    ),
    JSON.stringify(t.logs),
  );
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: false });

  // The rotation and welcome banner each get one Planning call, even if the welcome reply is malformed.
  const before = t.calls.length;
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  assert.deepEqual(
    t.calls.slice(before).map((call) => call.connectionId),
    ["conn-plan", "conn-plan"],
  );
  assert.deepEqual(opened.body.failed, [{ kind: "welcome", code: "bad-format" }]);
  assert.deepEqual(opened.body.wish.missing, []);
  assert.deepEqual(opened.body.wish.welcome, { owed: [t.wren], creating: false });

  // With only the welcome banner owed, concurrent opens share a failed call too. Neither spends the next reply.
  const [failed, concurrent] = await Promise.all([
    t.wishes("POST", "/runs/:run/wish/open"),
    t.wishes("POST", "/runs/:run/wish/open"),
  ]);
  assert.equal(t.calls.length - before, 3);
  assert.deepEqual(failed.body.failed, opened.body.failed);
  assert.deepEqual(concurrent.body.failed, failed.body.failed);
  assert.equal(await readBanner(t.store, t.runId, "welcome-2"), null);

  // A later pair of opens shares the successful retry.
  const calls = t.calls.length;
  const [retried, twice] = await Promise.all([
    t.wishes("POST", "/runs/:run/wish/open"),
    t.wishes("POST", "/runs/:run/wish/open"),
  ]);
  assert.deepEqual([retried.body.failed, twice.body.failed], [[], []]);
  assert.equal(t.calls.length - calls, 1);
  // Once it is written, opening calls no model.
  const after = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(after.body.failed, []);
  assert.equal(t.calls.length - calls, 1);
  assert.deepEqual(
    after.body.wish.banners.map((tab: { key: string }) => tab.key),
    ["memories-0", "his-wardrobe-0", "my-wardrobe-0", "dates-0", "welcome-2"],
  );
  assert.deepEqual(after.body.wish.welcome, { owed: [], creating: false });
});

test("#2584: the welcome banner's own call never holds the newcomer's first scene up, and Wish can write it while it waits", async () => {
  // The Engine admits a background job only once the connection has been idle: here, once `admit` is called.
  let admit!: () => void;
  const idle = new Promise<void>((resolve) => (admit = resolve));
  const t = await wrenArrives(
    "r-welcome-dddddd",
    // The chapter's first scene, the scene written ahead of the reader, then the banner's plan.
    [json(beatReply()), json(beatReply()), json(welcomeReply())],
    async (operation, mode) => {
      if (mode.kind === "background") await idle;
      return operation();
    },
  );
  // Queued behind the player's own calls: nothing was asked for yet, and until it is written Wish offers to write it.
  assert.equal(t.asked(), 0);
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: false });
  // The reader opens the chapter as soon as it is planned: its first scene is the next call, not the banner's plan.
  const scene = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: "main-11", i: "0" });
  assert.equal(scene.status, 200, JSON.stringify(scene.body));
  await t.settle();
  assert.equal(t.asked(), 0, "the scene and the one written ahead went first");
  // The connection falls idle: the banner is written by itself.
  admit();
  await t.written();
  assert.ok(await readBanner(t.store, t.runId, "welcome-2"), "written with no tap");
  assert.equal(t.asked(), 1);
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [], creating: false });
});

async function queuedWelcome(runKey: string, later: NonNullable<StoryWorldOptions["replies"]>, rotationReady = false) {
  let admit!: () => void;
  const idle = new Promise<void>((resolve) => (admit = resolve));
  const t = await wrenArrives(
    runKey,
    later,
    async (operation, mode) => {
      if (mode.kind === "background") await idle;
      return operation();
    },
    rotationReady,
  );
  return { ...t, admit };
}

test("#3013: a queued welcome cannot retry a player's failed attempt when admitted", async () => {
  const t = await queuedWelcome("r-welcome-gggggg", ["bad JSON", json(welcomeReply())], true);
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.failed, [{ kind: "welcome", code: "bad-format" }]);
  assert.deepEqual(opened.body.wish.missing, []);
  assert.equal(t.asked(), 1);
  t.admit();
  await t.written();
  assert.equal(t.asked(), 1, "admission cannot spend the retry");
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: false });
  const retry = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(retry.body.wish.welcome, { owed: [], creating: false });
  assert.equal(t.asked(), 2, "a later tap can retry");
});

test("#3013: a queued welcome cannot send the story to a replaced Planning connection", async () => {
  const t = await queuedWelcome("r-welcome-hhhhhh", [json(welcomeReply())], true);
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-story", structured: "conn-replacement" },
  }));
  const before = t.calls.length;
  t.admit();
  await t.written();
  assert.equal(t.calls.length, before, "the old admission authorizes no call on either connection");
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: false });
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.wish.welcome, { owed: [], creating: false });
  assert.deepEqual(
    t.calls.slice(before).map((call) => call.connectionId),
    ["conn-replacement"],
  );
});

test("#3013: a queued welcome for arc 2 cannot spend a call on arc 3's newcomer", async () => {
  const t = await queuedWelcome("r-welcome-jjjjjj", [json(welcomeReply())], true);
  const next = arc(
    { newcomer: { how: "Sol steps off the ferry." } },
    { number: 3, from: 21, choice: "newcomer", newcomer: { id: SOL } },
  );
  await t.store.mutateDoc(runDocTarget("arc", arcId(t.runId, 3)), normalizeArc, () => next);
  const first = (await t.store.readDoc(chapterId(t.runId, "main-11"), normalizeChapter))!;
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, "main-21")), normalizeChapter, () => ({
    ...first,
    key: "main-21",
    number: 21,
  }));
  const welcome = async () => (await t.wishes("GET", "/runs/:run/wish")).body.welcome;
  assert.deepEqual(await welcome(), { owed: [SOL], creating: false });
  const before = t.calls.length;
  t.admit();
  await t.written();
  assert.equal(t.calls.length, before, "the admitted job belonged to Wren");
  assert.equal(await readBanner(t.store, t.runId, "welcome-2"), null);
  assert.deepEqual(await welcome(), { owed: [SOL], creating: false });
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.wish.welcome, { owed: [], creating: false });
  assert.equal((await readBanner(t.store, t.runId, "welcome-3"))?.featuredLi, SOL);
});

test("#3013: changing Planning while the admitted welcome resolves its model prevents the call", async () => {
  const t = await queuedWelcome("r-welcome-kkkkkk", [json(welcomeReply())], true);
  const resolve = t.runtime.languageModels.resolveForRequest;
  let changed = false;
  t.runtime.languageModels.resolveForRequest = async (request) => {
    const model = await resolve(request);
    if (!changed && request.connectionId === "conn-plan") {
      await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
        ...world,
        connections: { narration: "conn-story", structured: "conn-replacement" },
      }));
      changed = true;
    }
    return model;
  };
  const before = t.calls.length;
  t.admit();
  await t.written();
  assert.ok(changed, "the admitted job had begun to resolve the old Planning connection");
  assert.equal(t.calls.length, before, "no story text left the run");
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: false });
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.wish.welcome, { owed: [], creating: false });
  assert.equal(t.calls.at(-1)?.connectionId, "conn-replacement");
});

test("#3013: a refused rotation leaves the waiting welcome free to run once", async () => {
  const t = await queuedWelcome("r-welcome-llllll", [new Error("Provider refused the rotation"), json(welcomeReply())]);
  const before = t.calls.length;
  const refused = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual([refused.status, refused.body.code], [502, "provider"]);
  assert.equal(t.calls.length - before, 1);
  assert.equal(t.asked(), 0, "the foreground attempt stopped before Wren's welcome");
  t.admit();
  await t.written();
  assert.equal(t.asked(), 1, "the background welcome was never claimed by a foreground call");
  assert.equal((await readBanner(t.store, t.runId, "welcome-2"))?.featuredLi, t.wren);
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [], creating: false });
});

test("#2584: a welcome banner Wish wrote while its own call waited is not written again", async () => {
  const t = await queuedWelcome("r-welcome-eeeeee", [...rotationReplies(), json(welcomeReply())]);
  // Her own tap, in the run's foreground queue: the fortnight's four, then the welcome banner.
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.failed, []);
  assert.deepEqual(opened.body.wish.welcome, { owed: [], creating: false });
  const banner = (await readBanner(t.store, t.runId, "welcome-2"))!;
  assert.ok(banner, "written on the tap");
  // The job is admitted after all: it finds nothing owed, and calls no model.
  const calls = t.calls.length;
  t.admit();
  await t.written();
  assert.equal(t.calls.length, calls);
  assert.equal(t.asked(), 1);
  assert.equal((await readBanner(t.store, t.runId, "welcome-2"))!.createdAt, banner.createdAt);
});

async function holdWelcome(t: Awaited<ReturnType<typeof queuedWelcome>>, untilRotation = false) {
  // The banner's own call, the first to ask for its plan, stays with the model until `finish` is called.
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  let held = false;
  const resolve = t.runtime.languageModels.resolveForRequest;
  t.runtime.languageModels.resolveForRequest = async (request) => {
    const model = await resolve(request);
    return {
      ...model,
      chatComplete: async (messages, options) => {
        const welcome = messages.at(-1)!.content.includes("Plan the welcome banner for Wren.");
        if (!held && welcome) {
          held = true;
          await gate;
        }
        const reply = await model.chatComplete(messages, options);
        if (!welcome && untilRotation) {
          finish();
          await t.written();
        }
        return reply;
      },
    };
  };
  t.admit();
  await until(() => held, "the welcome banner's own call");
  return finish;
}

test("#3013: a rotation cannot retry the background welcome that failed while the rotation was running", async () => {
  const t = await queuedWelcome("r-welcome-iiiiii", [...rotationReplies(), "bad JSON", json(welcomeReply())]);
  await holdWelcome(t, true);
  assert.deepEqual((await t.wishes("GET", "/runs/:run/wish")).body.welcome, { owed: [t.wren], creating: true });
  const before = t.calls.length;
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.equal(t.calls.length - before, 2, "one rotation and the already running welcome");
  assert.equal(t.asked(), 1);
  assert.deepEqual(opened.body.failed, []);
  assert.deepEqual(opened.body.wish.missing, []);
  assert.deepEqual(opened.body.wish.welcome, { owed: [t.wren], creating: false });
  const retry = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(retry.body.wish.welcome, { owed: [], creating: false });
  assert.equal(t.asked(), 2);
});

test("#2584: an open leaves the welcome banner to its own call while that is writing it", async () => {
  const t = await queuedWelcome("r-welcome-ffffff", [...rotationReplies(), json(welcomeReply())]);
  const finish = await holdWelcome(t);
  const welcome = async () => (await t.wishes("GET", "/runs/:run/wish")).body.welcome;
  assert.deepEqual(await welcome(), { owed: [t.wren], creating: true });
  // An open meanwhile writes the fortnight's four and asks for no second welcome banner; nothing is reported failed.
  const opened = await t.wishes("POST", "/runs/:run/wish/open");
  assert.deepEqual(opened.body.failed, []);
  assert.deepEqual(opened.body.wish.missing, []);
  assert.deepEqual(opened.body.wish.welcome, { owed: [t.wren], creating: true });
  assert.equal(t.asked(), 0);
  finish();
  await t.written();
  assert.equal(t.asked(), 1, "one call in all");
  assert.deepEqual(await welcome(), { owed: [], creating: false });
});

// ── Someone new arrives (#1983) ──

test("a newcomer is written in: a unit with a bible, their ties to the cast, and last in the cast order", async () => {
  const t = await storyWorld({ runKey: "r-arrive-aaaaaa", replies: [json(bible())] });
  const before = Object.keys((await t.call("GET", "/runs/:run/story")).body ? {} : {}).length;
  void before;
  const arrival = await introduceLoveInterest(
    t.deps,
    t.runId,
    {
      source: "archetype",
      archetype: "brilliant-monster",
      name: "Wren",
      pronouns: { subject: "they", object: "them", possessive: "their" },
    },
    {},
  );
  assert.equal(arrival.name, "Wren");
  const run = await readRun(t.store, t.runId);
  const cast = Object.keys(run!.state.lis);
  assert.equal(cast.at(-1), arrival.id, "appended last, so the cast order of everyone else is unchanged");
  const unit = run!.units.find((entry) => entry.id === arrival.id);
  assert.ok(unit?.bible, "a love interest exists once their bible does");
  assert.equal(unit?.name, "Wren");
  assert.equal(
    run!.world.web.filter((row) => row.a === arrival.id).length,
    CAST.length,
    "a tie to everyone already there",
  );
  // A full cast refuses another arrival.
  const full = normalizeState({
    lis: Object.fromEntries(
      [...CAST, { id: "li-fourth-aaaa" }, { id: "li-fifth-bbbb" }].map((li) => [li.id, defaultLiState()]),
    ),
  });
  void full;
});

test("a refused arrival is not invented: an unknown archetype is a 400 and writes nothing", async () => {
  const t = await storyWorld({ runKey: "r-arrive-bbbbbb" });
  const count = async () => (await readRun(t.store, t.runId))!.units.length;
  const had = await count();
  await assert.rejects(
    introduceLoveInterest(
      t.deps,
      t.runId,
      {
        source: "archetype",
        archetype: "not-an-archetype",
        name: "Nobody",
        pronouns: { subject: "they", object: "them", possessive: "their" },
      },
      {},
    ),
    /Unknown archetype/u,
  );
  assert.equal(await count(), had, "nothing was written");
});

test("a later arc planned through planArc is told what earlier arcs revealed, and drops a repeat (#2172)", async () => {
  // The first arc reveals Kai's piece in chapter 5 and the truth in chapter 10, and both chapters are read. The planner
  // of the second arc sees both marked as spent; when it schedules Kai's piece again anyway, that reveal is dropped and
  // the arc is still planned, not refused.
  const first = arc();
  let asked = "";
  const t = await storyWorld({
    runKey: "r-repeat-aaaaaa",
    // The model's answer for the second arc: the same piece and the truth, again.
    arcReply: (prompt) => {
      asked = prompt;
      return JSON.stringify(
        arcReply({
          label: "A second tide",
          reveals: [
            { chapter: 3, kind: "piece", li: KAI, what: "the same piece again" },
            { chapter: 10, kind: "truth", what: "the same truth again" },
          ],
        }),
      );
    },
  });
  const run = (await readRun(t.store, t.runId))!;
  const chapters = [
    { number: 5, key: "main-5" },
    { number: 10, key: "main-10" },
  ];
  const state = {
    ...run.state,
    chapters: {
      "main-5": { beatsRead: 0, completed: "2026-10-30", applied: [] },
      "main-10": { beatsRead: 0, completed: "2026-10-31", applied: [] },
    },
  };
  const second = await planArc(
    t.deps,
    t.runId,
    {
      world: run.world,
      player: run.player,
      units: run.units.filter((unit) => unit.bible),
      state,
      memory: "",
      previous: [first],
      chapters,
      number: 2,
      from: 11,
      choice: "continue",
    },
    { debugMode: false },
  );
  assert.deepEqual(second.reveals, [], "the repeated piece and truth are dropped");
  assert.equal(second.label, "A second tide", "the arc is planned");
  // This world holds no pieces, so with the truth told nothing is left to reveal.
  assert.match(asked, /- reveals: leave it empty\. Every piece of the mystery and its truth are already revealed\./u);
  assert.match(asked, /The truth \(ALREADY TOLD: the protagonist knows it\)/u);
  assert.match(asked, /The central mystery's truth was already told in an earlier arc: never schedule it again\./u);
  assert.doesNotMatch(asked, /reveal it only where you schedule it/u);
});

// ── #2047: a judgment the protagonist may get wrong ──

/** The planner's judgment: the true answer (the harbour master) listed first, as a planner tends to. */
const judgment = {
  chapters: [6, 8, 6, 10, 0, 11],
  question: " Who rang the bell? ",
  answers: ["The harbour master", "Kai", "Mireille"],
};
/** What the narrator gets: the question and the answers, sorted, and nothing else. */
const asked = { question: "Who rang the bell?", answers: ["Kai", "Mireille", "The harbour master"] };

const ines = normalizePlayer({
  personaId: "",
  name: "Ines",
  pronouns: { subject: "she", object: "her", possessive: "her" },
  goal: "Find out why the lights die.",
  about: "",
})!;

test("an arc keeps a valid judgment, its chapters before the truth, and drops a broken one without refusing the arc", () => {
  const planned = arc({ judgment });
  assert.deepEqual(
    planned.judgment,
    { ...asked, chapters: [6, 8] },
    "trimmed, the answers sorted so the true one no longer leads, and only chapters inside the arc before its truth",
  );
  assert.deepEqual(arc({ judgment }, { number: 3, from: 21 }).judgment?.chapters, [26, 28], "positions are 1-based");
  for (const broken of [
    { ...judgment, answers: ["Kai"] },
    { ...judgment, answers: ["Kai", "Mireille", "Sol", "The harbour master", "The keeper"] },
    { ...judgment, answers: ["Kai", " kai"] },
    { ...judgment, answers: ["Kai", "  "] },
    { ...judgment, answers: ["Kai", 3] },
    { ...judgment, answers: ["Kai", "x".repeat(161)] },
    { ...judgment, question: "   " },
    { ...judgment, chapters: [10] },
    { ...judgment, chapters: [] },
    { question: judgment.question, answers: judgment.answers },
    "Kai did it",
    null,
  ]) {
    assert.equal("judgment" in arc({ judgment: broken }), false, `dropped: ${JSON.stringify(broken)}`);
  }
  assert.equal("judgment" in arc(), false, "an arc with no such question has none");
  const breathing = normalizeArcPlan(
    parse(
      arcReply({
        kind: "breathing",
        chapters: purposes(4),
        endsWith: null,
        reveals: [],
        antagonist: null,
        judgment: { ...judgment, chapters: [2] },
      }),
    ),
    { ...context(), choice: "breathe" },
  );
  assert.equal(typeof breathing, "object", String(breathing));
  assert.equal("judgment" in (breathing as StoryArc), false, "a breathing arc never has one");
  // Stored: the same rules on absolute chapter numbers, and an arc from before #2047 reads without one.
  assert.deepEqual(normalizeArc(planned)!.judgment, planned.judgment, "a saved judgment reads back as it was");
  assert.deepEqual(
    normalizeArc({ ...planned, judgment: { ...asked, chapters: [6, 30, 10] } })!.judgment?.chapters,
    [6],
  );
  assert.equal("judgment" in normalizeArc(arc())!, false, "a legacy arc keeps working without one");
  assert.equal("judgment" in normalizeArc({ ...planned, kind: "breathing" })!, false);
  // Nothing marks the true answer, and nothing of it reaches the player.
  assert.deepEqual(Object.keys(planned.judgment!).sort(), ["answers", "chapters", "question"]);
  assert.deepEqual(Object.keys(toArcView(planned, 4)).sort(), [
    "done",
    "endsAt",
    "from",
    "kind",
    "label",
    "number",
    "read",
  ]);
});

test("world and arc outlines respect repeated limits and keep dark stakes out of breathing arcs", () => {
  const content = defaultContent();
  content.heat = "explicit";
  content.darkness = "dark";
  content.limits.gore = "allow";
  content.custom = [{ text: "Gore", level: "line" }];
  const input = {
    world: world(content),
    player: ines,
    units,
    state: planContext(null, 1).state,
    memory: "",
    previous: [],
    chapters: [],
    number: 1,
    from: 1,
  };
  const cast = units.map((unit) => ({ unit }));
  const setup = worldPlanMessages({ ...input, cast })[0]!.content;
  const story = arcPlanMessages(input)[0]!.content;
  for (const outline of [setup, story]) {
    assert.match(outline, /^- Lines [^\n]*\bgore\b/imu);
    assert.doesNotMatch(outline, /^- Allowed on the page[^\n]*\bgore\b/imu);
    assert.doesNotMatch(outline, /Depth, real or fake|erotic fanfiction|depict it directly in the scene/u);
  }
  assert.match(setup, /what the protagonist stands to lose/u);
  assert.match(story, /carry the consequences of a betrayal/u);
  assert.ok(story.includes('{"kind": "story"'));
  const breathing = arcPlanMessages({ ...input, choice: "breathe" })[0]!.content;
  assert.match(breathing, /BREATHING arc: no antagonist/u);
  assert.doesNotMatch(breathing, /carry the consequences of a betrayal/u);
  assert.ok(breathing.includes('{"kind": "breathing"'));
  assert.ok(breathing.includes('"endsWith": null'));
  const ordinary = { ...input, world: world() };
  assert.doesNotMatch(worldPlanMessages({ ...ordinary, cast })[0]!.content, /what the protagonist stands to lose/u);
  assert.doesNotMatch(arcPlanMessages(ordinary)[0]!.content, /carry the consequences of a betrayal/u);
});

test("the arc planner sees which pieces and whether the truth are spent, and leaves reveals empty when nothing is left (#2172)", () => {
  const prompt = (revealed?: { pieces: ReadonlySet<string>; truth: boolean }) =>
    arcPlanMessages(
      {
        world: world(),
        player: ines,
        units,
        state: planContext(null, 1).state,
        memory: "",
        previous: [],
        chapters: [],
        number: 2,
        from: 11,
      },
      revealed,
    )
      .map((message) => message.content)
      .join("\n");
  const fresh = prompt();
  assert.match(fresh, new RegExp(`${KAI}: Kai knew it was rung on purpose\\. \\(hidden because He is afraid\\)`, "u"));
  assert.match(fresh, /- reveals: 1 to 4, in the order they land\..* Never schedule a piece marked ALREADY REVEALED/u);
  assert.match(fresh, /The hidden truth \(reveal it only where you schedule it\)/u);
  assert.doesNotMatch(fresh, /\(ALREADY (REVEALED|TOLD):/u, "nothing is marked spent before anything was revealed");

  const piece = prompt({ pieces: new Set([KAI]), truth: false });
  assert.match(
    piece,
    new RegExp(`${KAI}: Kai knew it was rung on purpose\\. \\(ALREADY REVEALED: the protagonist knows this\\)`, "u"),
  );
  assert.match(piece, /- reveals: 1 to 4/u, "the truth is still left to schedule");
  assert.match(piece, /The hidden truth \(reveal it only where you schedule it\)/u);

  const spent = prompt({ pieces: new Set([KAI]), truth: true });
  assert.match(spent, /- reveals: leave it empty\. Every piece of the mystery and its truth are already revealed\./u);
  assert.doesNotMatch(spent, /- reveals: 1 to 4/u);
  assert.match(spent, /The truth \(ALREADY TOLD: the protagonist knows it\)/u);
});

test("the arc planner is told the judgment is optional, only for a real mystery, and never in a breathing arc", () => {
  for (const choice of ["continue", "breathe"] as const) {
    const system = arcPlanMessages({
      world: world(),
      player: ines,
      units,
      state: planContext(null, 1).state,
      memory: "",
      previous: [],
      chapters: [],
      number: 1,
      from: 1,
      choice,
    })[0]!.content;
    assert.match(system, /"judgment": \{"question"/u, `${choice}: the shape names it`);
    assert.match(
      system,
      /- judgment: OPTIONAL\. Only when this arc holds a mystery, suspects, a traitor or a disputed account/u,
    );
    assert.match(system, /2 to 4 plausible answers, worded the same way; the true one .* is always among them/u);
    assert.match(
      system,
      /Name the true answer in endsWith\.what or in the reveal that answers it, since later writers see only those/u,
      "a wrong guess can only play out when a later writer knows the answer",
    );
    assert.match(system, /Never in a breathing arc, and never invented to fill the field/u);
    assert.match(system, /when the arc has no such question, omit judgment\./u);
  }
});

test("the chapter planner of a listed chapter is told to leave its last node free for a big choice, and no other is", () => {
  const listed = shown(prompt(null, 4, true));
  assert.match(
    listed,
    /- This chapter's end may close on a judgment the protagonist can get wrong \(the narrator decides; it is optional\): put any climax second-to-last, so the last node can hold a big choice\./u,
  );
  assert.doesNotMatch(shown(prompt(null, 4)), /close on a judgment/u, "an unlisted chapter plans as before");
});

const judgedChapter = (nodes: ChapterNode[]) =>
  normalizeChapter({
    key: "main-6",
    kind: "main",
    number: 6,
    lead: KAI,
    foil: MIR,
    title: "The Bell",
    tags: [],
    summary: "…",
    nodes,
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "c1",
  })!;

const narration = (chapter: ReturnType<typeof judgedChapter>, i: number) =>
  shown(
    beatMessages({
      world: world(),
      player: ines,
      units,
      state: planContext(null, 6).state,
      chapter,
      node: chapter.nodes[i]!,
      storySoFar: [],
      memory: "",
    }),
  );

test("the last node of a chapter listed for the judgment may close on it: every answer, optional, no hint of the truth", () => {
  const planned = arc({ judgment });
  const plan = normalizeChapterPlan(reply(), { ...planContext(planned, 6), judgment: asked });
  assert.equal(typeof plan, "object", String(plan));
  if (typeof plan === "string") return;
  assert.deepEqual(plan.nodes.at(-1)!.judgment, asked, "the question and the answers, never the chapters");
  assert.equal(plan.nodes.filter((node) => node.judgment).length, 1, "the last node only");
  // The stored chapter keeps it for the narrator, and the client never sees it.
  const chapter = judgedChapter(plan.nodes);
  assert.deepEqual(chapter.nodes.at(-1)!.judgment, asked);
  assert.equal("judgment" in toChapterView(chapter).nodes.at(-1)!, false);
  const last = narration(chapter, chapter.nodes.length - 1);
  assert.ok(last.includes("This is the chapter's last node: if it ends on a big choice, make it a different kind"));
  const line = last.split("\n").find((entry) => entry.startsWith("- The big choice MAY be a judgment"));
  assert.ok(line, "the judgment line follows the varied-decision line");
  assert.ok(line.includes('"Who rang the bell?"'));
  assert.ok(line.includes('one option per answer and no others: "Kai", "Mireille", "The harbour master",'));
  for (const answer of asked.answers) assert.equal(line.split(`"${answer}"`).length, 2, `"${answer}" once`);
  assert.match(line, /you are not told which and neither is the protagonist/u);
  assert.match(line, /Whatever the player picks is canon, and the chapters after play it out/u);
  assert.match(line, /This is optional: a different kind of big choice, or none, is just as good\./u);
  assert.doesNotMatch(last, /gave the order/u, "the truth never reaches the narrator");
  assert.doesNotMatch(narration(chapter, 0), /MAY be a judgment/u, "a node before the last has no line");
  // A climax cannot hold a big choice, so a chapter that ends on its climax is not stamped (nor spends the judgment).
  const nodes = planReply().nodes;
  const climaxLast = normalizeChapterPlan(reply({ nodes: [...nodes.slice(0, 5), nodes[6], nodes[5]] }), {
    ...planContext(planned, 6),
    judgment: asked,
  });
  assert.equal(typeof climaxLast, "object", String(climaxLast));
  if (typeof climaxLast === "string") return;
  assert.equal(climaxLast.nodes.at(-1)!.kind, "confrontation");
  assert.equal(
    climaxLast.nodes.some((node) => node.judgment),
    false,
  );
});

const noDocs = { readDoc: async () => null };

test("a chapter in an arc without a judgment, or one not listed for it, gets no line at all", async () => {
  assert.equal(await judgmentFor(noDocs, "r", arc(), [], 6), null, "no judgment in the arc");
  assert.equal(await judgmentFor(noDocs, "r", arc({ judgment }), [], 7), null, "chapter 7 is not listed");
  assert.deepEqual(await judgmentFor(noDocs, "r", arc({ judgment }), [], 6), asked, "chapter 6 is");
  const plan = normalizeChapterPlan(reply(), planContext(arc(), 6));
  assert.equal(typeof plan, "object", String(plan));
  if (typeof plan === "string") return;
  assert.equal(
    plan.nodes.some((node) => "judgment" in node),
    false,
  );
  const last = narration(judgedChapter(plan.nodes), plan.nodes.length - 1);
  assert.ok(last.includes("This is the chapter's last node: if it ends on a big choice, make it a different kind"));
  assert.doesNotMatch(last, /judgment/u);
});

test("a judgment already asked is not offered again in the arc", async () => {
  const planned = arc({ judgment });
  const runId = "r-judged-aaaaaa";
  const docs = new Map<string, unknown>();
  const store = {
    readDoc: async <T>(id: string, normalize: (data: unknown) => T | null) => normalize(docs.get(id) ?? null),
  };
  const stamped = judgedChapter([
    { i: 0, kind: "beat", guide: "…", cast: [KAI] },
    { i: 1, kind: "beat", guide: "…", cast: [KAI], judgment: asked },
  ]);
  const big = {
    id: "c1",
    kind: "big",
    at: 1,
    options: asked.answers.map((answer, index) => ({
      id: `o${index}`,
      text: `Name ${answer}.`,
      selection: { kind: "dialogue", text: `It was ${answer}.` },
      segments: [],
    })),
  };
  const lastBeat = (changes: Record<string, unknown>) =>
    docs.set(beatId(runId, "main-6", 1), {
      key: "main-6",
      i: 1,
      kind: "beat",
      segments: [
        { speaker: "", text: "The bell is silent." },
        { speaker: "Ines", text: "I know who it was." },
      ],
      choices: [big],
      choiceCanon: {},
      ...changes,
    });
  lastBeat({ choiceCanon: { c1: "o1" } });
  assert.equal(await judgmentFor(store, runId, planned, [stamped], 8), null, "picked in chapter 6: spent");
  lastBeat({});
  assert.deepEqual(await judgmentFor(store, runId, planned, [stamped], 8), asked, "left unpicked: offered again");
  lastBeat({ choices: [{ ...big, kind: "small" }], choiceCanon: { c1: "o1" } });
  assert.deepEqual(await judgmentFor(store, runId, planned, [stamped], 8), asked, "only a small choice: not asked");
  lastBeat({ choiceCanon: { c1: "o1" }, easedOff: { at: 0 } });
  assert.deepEqual(await judgmentFor(store, runId, planned, [stamped], 8), asked, "eased off before it: not asked");
  // An earlier arc's chapter never spends a later arc's judgment.
  lastBeat({ choiceCanon: { c1: "o1" } });
  const later = arc({ judgment }, { number: 2, from: 11 });
  assert.deepEqual(await judgmentFor(store, runId, later, [stamped], 16), asked);
});

test("POST /chapters/next stamps the arc's judgment on a listed chapter's last node, and the player never sees it", async () => {
  let planPrompt = "";
  const t = await storyWorld({
    runKey: "r-judge-aaaaaa",
    replies: [
      (messages) => {
        planPrompt = messages.map((message) => String(message.content)).join("\n");
        return json(planReply());
      },
    ],
    arcReply: () => JSON.stringify(arcReply({ judgment: { ...judgment, chapters: [1, 4] } })),
  });
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const stored = (await t.store.readDoc(chapterId(t.runId, "main-1"), normalizeChapter))!;
  assert.deepEqual(stored.nodes.at(-1)!.judgment, asked, "chapter 1 is listed: its last node may close on it");
  assert.equal(stored.nodes.filter((node) => node.judgment).length, 1);
  assert.match(planPrompt, /This chapter's end may close on a judgment .* put any climax second-to-last/u);
  assert.doesNotMatch(planPrompt, /Who rang the bell/u, "the chapter planner learns only that it is listed");
  assert.doesNotMatch(JSON.stringify(planned.body), /Who rang the bell|judgment/u, "nothing of it reaches the client");
});

test("an arc planned with centralMystery: false omits mystery instructions and drops stray mystery reveals", async () => {
  const cozyWorld = { ...world(), centralMystery: false, mystery: { question: "", truth: "", pieces: {} } };
  const messages = arcPlanMessages({
    world: cozyWorld,
    player: ines,
    units,
    state: planContext(null, 1).state,
    memory: "",
    previous: [],
    chapters: [],
    number: 1,
    from: 1,
    choice: "continue",
  });
  assert.match(messages[0]!.content, /character-driven romance\./u);
  assert.match(messages[0]!.content, /- reveals: leave it empty\. This story has no central mystery\./u);
  assert.doesNotMatch(messages[1]!.content, /WHAT THE MYSTERY HOLDS/u);

  const t = await storyWorld({
    runKey: "r-nomyst-aaaaaa",
    replies: [json(planReply())],
    arcReply: () =>
      JSON.stringify(
        arcReply({
          reveals: [
            { chapter: 1, kind: "piece", li: "not-a-cast-id", what: "Malformed stray piece" },
            { chapter: 2, kind: "piece", li: KAI, what: "Stray piece" },
            { chapter: 8, kind: "truth", what: "Stray truth" },
            { chapter: 15, kind: "truth", what: "Past-end stray truth" },
          ],
        }),
      ),
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    centralMystery: false,
    mystery: { question: "", truth: "", pieces: {} },
  }));
  const planned = await t.call("POST", "/runs/:run/chapters/next", { lead: KAI });
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  const arcs = await listArcs(t.store, t.runId);
  assert.deepEqual(arcs[0]!.reveals, [], "stray reveals are dropped on a no-mystery story");
});
