// Otome Hearth's economy and angst state: the pinned numbers; trust and tension in their ranges, capped per beat and
// per chapter, also across a save; a grievance never closes in the beat that opened it, and closes only where its node
// allows; a rupture never takes anything unlocked back, and moves to another rupture still owed instead of closing; a
// pick applies once (first play only) and names whom it touched; reading pays each beat and each chapter once; hostile
// first-play picks cost affection above the reached level's floor; a side-with pick (#2046) gains uncapped and loses
// only above that floor, once; the daily caps follow the player's own midnight in each zone; a date's affection
// (#2608) is never capped and never counts toward the day's; and Your thoughts… (#2127) survive a save, while a
// damaged or too long one reads as none. Pinball pays by her score, once per game, and keeps the best scores every
// love interest knows. #2673: a chapter's ledger saved on its last read keeps the promises the chapter summaries
// recorded.
import assert from "node:assert/strict";
import test from "node:test";
import { forgeTimeZoneRoutes } from "@forge-kit/time-zone-server.mjs";
import type {
  Chapter,
  Effect,
  RunState,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import type { ClimaxEnding } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/arcs.ts";
import * as economy from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import { THOUGHTS_MAX } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/home.ts";
import {
  normalizeState,
  toRunView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  applyChoiceEffects,
  type ChoiceContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/state/relationship.ts";
import {
  applyTarot,
  type TarotReading,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/tarot.ts";
import {
  finishPinballGame,
  pinballMemorySources,
  pinballStandings,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/pinball.ts";
import { pinballStarlight } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/pinball.ts";
import {
  grant,
  readBeatToEnd,
  type ReadChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/state/rewards.ts";

const KAI = "li-kai-ab12";
const MIR = "li-mireille-cd34";
const AT = "2026-10-28T10:00:00.000Z";
const DAY = "2026-10-28";

const fresh = (): RunState => normalizeState({ lis: { [KAI]: {}, [MIR]: {} } });
/** The state as the next request reads it back from storage. */
const saved = (state: RunState): RunState => normalizeState(JSON.parse(JSON.stringify(state)));

function pick(state: RunState, effects: Effect[], where: Partial<ChoiceContext> & Pick<ChoiceContext, "i">) {
  return applyChoiceEffects(state, effects, { key: "main-1", choice: "choice-1", at: AT, ...where });
}

test("the economy's numbers are pinned", () => {
  assert.deepEqual(
    {
      start: economy.STARTING_STARLIGHT,
      wish: economy.WISH_COST,
      tenWishes: economy.TEN_WISH_COST,
      starlight: economy.STARLIGHT_EARNINGS,
      activityCap: economy.ACTIVITY_STARLIGHT_DAILY_CAP,
      perLevel: economy.POINTS_PER_LEVEL,
      levels: [economy.MIN_LEVEL, economy.MAX_LEVEL],
      affection: economy.AFFECTION_EARNINGS,
      lead: economy.LEAD_AFFECTION,
      outsideCap: economy.OUTSIDE_AFFECTION_DAILY_CAP,
      sideWith: economy.SIDE_WITH_AFFECTION,
      trust: [economy.TRUST_MIN, economy.TRUST_MAX],
      tension: [economy.TENSION_MIN, economy.TENSION_MAX],
      shifts: [economy.BEAT_SHIFT_MAX, economy.CHAPTER_SHIFT_MAX],
      sources: economy.REWARD_SOURCES,
      story: economy.REWARD_SOURCES.filter(economy.isStoryReward),
    },
    {
      start: 2000,
      wish: 100,
      tenWishes: 1000,
      starlight: {
        beat: 30,
        soloBeat: 50,
        chapter: 160,
        routeChapter: 300,
        date: 120,
        readHim: 40,
        readMe: 40,
        tarot: 40,
        clawRound: 20,
        clawPlush: 30,
        // Kitty Cards pays like the Claw, and a win 20 more.
        kittyGame: 20,
        kittyWin: 20,
        // #2542: Cook together pays like Kitty Cards, and a delicious dish 20 more.
        cookRound: 20,
        cookDelicious: 20,
        // Proposal: Pinball pays like Kitty Cards, and 10 more for every 5,000 points, up to 80 more.
        pinballGame: 20,
        pinballScore: 10,
      },
      activityCap: 300,
      perLevel: 300,
      levels: [1, 10],
      affection: {
        // Shared by everyone in a main chapter beside its Lead (it was 50 for the Foil alone).
        others: 100,
        date: 100,
        readHim: 40,
        readMe: 20,
        readMeRight: 10,
        readMeClose: 5,
        tarot: 40,
        clawRound: 30,
        kittyGame: 30,
        cookRound: 30,
        pinballGame: 30,
        closeAndRemember: 5,
        showHim: 5,
      },
      // The Lead earns by the chapter's climax, none paying the tie (was 150 flat).
      lead: { won: 150, tie: 100, lost: 50 },
      // #2133: lowered from 300.
      outsideCap: 150,
      sideWith: { backed: 30, passedOver: 10 },
      trust: [-3, 3],
      tension: [0, 3],
      shifts: [1, 2],
      sources: [
        "beat",
        "chapter",
        "route-chapter",
        "date",
        "read-him",
        "read-me",
        "tarot",
        "claw",
        "kitty",
        "pinball",
        // #2542: Cook together, an activity as Kitty Cards is.
        "cook",
        "close-and-remember",
        "show-him",
      ],
      story: ["beat", "chapter", "route-chapter"],
    },
  );
  assert.deepEqual(
    [0, 199, 200, 449, 450, 3599, 3600, 99_999, -50, Number.NaN].map(economy.levelOf),
    [1, 1, 2, 2, 3, 9, 10, 10, 1, 1],
  );
  // Each level costs 50 more than the one before, from 200 for level 2 to 600 for level 10.
  assert.deepEqual(economy.LEVEL_COSTS, [200, 250, 300, 350, 400, 450, 500, 550, 600]);
  assert.equal(economy.MAX_LEVEL_POINTS, 3600);
});

test("the public run projects current-level affection without exposing private relationship state", () => {
  const world = normalizeWorld({});
  const player = normalizePlayer({});
  const unit = normalizeUnit({ id: KAI, name: "Kai", source: "archetype" });
  assert.ok(unit);
  for (const [stage, points, level, current, required] of [
    [1, 0, 1, 0, 200],
    [1, 199, 1, 199, 200],
    [1, 200, 2, 0, 250],
    [1, 449, 2, 249, 250],
    [1, 450, 3, 0, 300],
    [1, 99_999, 3, 300, 300],
    [5, 3599, 9, 599, 600],
    [5, 3600, 10, 600, 600],
    [5, 99_999, 10, 600, 600],
  ]) {
    const state = normalizeState({ lis: { [KAI]: { stage, points, trust: -2, tension: 3 } } });
    const before = structuredClone(state);
    const view = JSON.parse(JSON.stringify(toRunView("r-affection-abcdef", world, player, [unit], state)));
    assert.equal(view.lis[0].level, level);
    assert.deepEqual(view.lis[0].affectionProgress, { current, required });
    for (const hidden of ["points", "trust", "tension", "grievances", "disclosures", "bible"]) {
      assert.equal(hidden in view.lis[0], false, `${hidden} remains private`);
    }
    assert.deepEqual(state, before, "a view does not change earned affection or relationship state");
  }
});

test("trust and tension stay in their ranges however many chapters push them", () => {
  let state = fresh();
  for (let chapter = 1; chapter <= 6; chapter += 1) {
    for (let i = 0; i < 3; i += 1) {
      state = pick(
        state,
        [
          { li: KAI, trust: 1, tension: 1 },
          { li: MIR, trust: -1, tension: -1 },
        ],
        {
          key: `main-${chapter}`,
          i,
        },
      ).state;
    }
  }
  assert.deepEqual([state.lis[KAI]!.trust, state.lis[KAI]!.tension], [3, 3]);
  assert.deepEqual([state.lis[MIR]!.trust, state.lis[MIR]!.tension], [-3, 0]);
});

test("a beat moves each axis at most one step, across its picks and across a save", () => {
  // Two effects in one option count once.
  let state = pick(
    fresh(),
    [
      { li: KAI, trust: 1 },
      { li: KAI, trust: 1 },
    ],
    { i: 0 },
  ).state;
  assert.equal(state.lis[KAI]!.trust, 1);
  // A second choice in the same beat, read back from storage first: the beat's step is spent.
  const second = pick(saved(state), [{ li: KAI, trust: 1 }], { i: 0, choice: "choice-2" });
  assert.equal(second.state.lis[KAI]!.trust, 1);
  assert.equal(second.remembered, false, "nothing moved, so nothing is remembered");
  // Moving back within the beat is allowed, and so is the next beat's step.
  state = pick(second.state, [{ li: KAI, trust: -1 }], { i: 0, choice: "choice-3" }).state;
  assert.equal(state.lis[KAI]!.trust, 0);
  state = pick(state, [{ li: KAI, trust: 1 }], { i: 1 }).state;
  assert.equal(state.lis[KAI]!.trust, 1);
});

test("a chapter moves each axis at most two steps; the next chapter starts again", () => {
  let state = fresh();
  for (let i = 0; i < 4; i += 1) state = saved(pick(state, [{ li: KAI, trust: -1, tension: 1 }], { i }).state);
  assert.deepEqual([state.lis[KAI]!.trust, state.lis[KAI]!.tension], [-2, 2]);
  state = pick(state, [{ li: KAI, trust: -1, tension: 1 }], { key: "main-2", i: 0 }).state;
  assert.deepEqual([state.lis[KAI]!.trust, state.lis[KAI]!.tension], [-3, 3]);
  // A step lost at the end of the range does not use up the chapter: the way back is open.
  state = pick(state, [{ li: KAI, trust: -1 }], { key: "main-2", i: 1 }).state;
  state = pick(state, [{ li: KAI, trust: 1 }], { key: "main-2", i: 2 }).state;
  assert.equal(state.lis[KAI]!.trust, -2);
});

test("each chapter keeps its own cap while route and repair chapters are read alongside a main one", () => {
  let state = fresh();
  const step = (key: string, i: number, trust: -1 | 1) => {
    state = saved(pick(state, [{ li: KAI, trust }], { key, i }).state);
  };
  step("main-2", 0, -1);
  step("main-2", 1, -1);
  step(`repair-${KAI}-1`, 0, 1);
  step("main-2", 2, -1);
  step("main-2", 3, -1);
  assert.equal(state.lis[KAI]!.trust, -1, "main-2 moved trust by −2 in all, the repair by +1");
  // A finished chapter's counters are let go; the unfinished ones stay.
  state = { ...state, chapters: { ...state.chapters, "main-2": { ...state.chapters["main-2"]!, completed: AT } } };
  step(`route-${KAI}-2`, 0, 1);
  assert.deepEqual(Object.keys(state.lis[KAI]!.chapterDelta).sort(), [`repair-${KAI}-1`, `route-${KAI}-2`]);
  // A state saved with the older single slot keeps its chapter's counters.
  const legacy = normalizeState({
    lis: {
      [KAI]: {
        trust: -2,
        chapterDelta: { key: "main-1", trust: -2, tension: 0, beat: { i: 1, trust: -1, tension: 0 } },
      },
    },
  });
  assert.deepEqual(legacy.lis[KAI]!.chapterDelta, {
    "main-1": { trust: -2, tension: 0, beat: { i: 1, trust: -1, tension: 0 } },
  });
  assert.equal(pick(legacy, [{ li: KAI, trust: -1 }], { i: 2 }).state.lis[KAI]!.trust, -2, "the cap still holds");
});

test("a pick applies once: a replay changes nothing", () => {
  const first = pick(fresh(), [{ li: KAI, trust: 1, disclose: "She told him her brother drowned." }], { i: 2 });
  assert.equal(first.remembered, true);
  assert.deepEqual(first.rememberedBy, [KAI]);
  assert.equal(first.replay, false);
  assert.deepEqual(first.state.chapters["main-1"]!.applied, ["2/choice-1"]);
  assert.deepEqual(first.state.lis[KAI]!.disclosures, [
    { text: "She told him her brother drowned.", at: AT, ref: "main-1/2" },
  ]);
  const replay = pick(saved(first.state), [{ li: KAI, trust: 1, disclose: "Something else." }], { i: 2 });
  assert.equal(replay.replay, true);
  assert.equal(replay.remembered, false);
  assert.deepEqual(replay.rememberedBy, []);
  assert.deepEqual(replay.state, saved(first.state));
  // Effects for a love interest the run does not have are skipped, and no effects remember nothing.
  const stranger = pick(fresh(), [{ li: "li-nobody-zz99", trust: 1 }], { i: 0 });
  assert.equal(stranger.remembered, false);
  assert.deepEqual(stranger.state.lis, fresh().lis);
});

test("a grievance never closes in its own beat, and closes only where its node lists it", () => {
  const opened = pick(
    fresh(),
    [{ li: KAI, grievance: { by: "li", text: "She read his letters.", severity: "major" } }],
    {
      i: 2,
    },
  );
  const id = "g-main-1-2-0";
  assert.deepEqual(opened.state.lis[KAI]!.grievances, [
    { id, li: KAI, by: "li", text: "She read his letters.", severity: "major", opened: "main-1/2", status: "open" },
  ]);
  const forgive: Effect = { li: KAI, resolve: { id, status: "forgiven" } };
  // The same beat, even where the node lists it.
  let state = pick(opened.state, [forgive], { i: 2, choice: "choice-2", resolves: [id] }).state;
  assert.equal(state.lis[KAI]!.grievances[0]!.status, "open");
  // A later beat whose node does not list it.
  state = pick(state, [forgive], { i: 3 }).state;
  assert.equal(state.lis[KAI]!.grievances[0]!.status, "open");
  // A later beat whose node lists it.
  const closed = pick(saved(state), [forgive], { i: 4, resolves: [id] });
  assert.equal(closed.state.lis[KAI]!.grievances[0]!.status, "forgiven");
  assert.equal(closed.remembered, true);
  // Closed stays closed.
  state = pick(closed.state, [{ li: KAI, resolve: { id, status: "festering" } }], { i: 5, resolves: [id] }).state;
  assert.equal(state.lis[KAI]!.grievances[0]!.status, "forgiven");
  // Both directions, numbered within the beat.
  const both = pick(
    fresh(),
    [
      { li: KAI, grievance: { by: "li", text: "One.", severity: "minor" } },
      { li: MIR, grievance: { by: "protagonist", text: "Two.", severity: "minor" } },
    ],
    { i: 0 },
  );
  assert.deepEqual(
    [both.state.lis[KAI]!.grievances[0]!.id, both.state.lis[MIR]!.grievances[0]!.id],
    ["g-main-1-0-0", "g-main-1-0-1"],
  );
});

test("a rupture opens with its grievance, holds while it festers, and never takes anything unlocked back", () => {
  const before = fresh();
  // #2156: a serious break, his trust falling to −2 with it.
  before.lis[KAI] = { ...before.lis[KAI]!, points: economy.levelFloor(5), stage: 3, trust: -1 };
  const broken = pick(
    before,
    [{ li: KAI, trust: -1, grievance: { by: "li", text: "She sold him out.", severity: "rupture" } }],
    { i: 1 },
  ).state;
  const id = "g-main-1-1-0";
  assert.deepEqual(broken.lis[KAI]!.rupture, { grievanceId: id, since: AT, space: 0 });
  assert.deepEqual([broken.lis[KAI]!.points, broken.lis[KAI]!.stage], [economy.levelFloor(5), 3]);
  // A second rupture-grade grievance does not replace the open rupture: #2156 saves it as a major one.
  let state = pick(broken, [{ li: KAI, grievance: { by: "li", text: "Again.", severity: "rupture" } }], {
    i: 1,
    choice: "choice-2",
  }).state;
  assert.equal(state.lis[KAI]!.rupture?.grievanceId, id);
  assert.equal(state.lis[KAI]!.grievances[1]!.severity, "major");
  // A save from before #2156 may owe a second rupture: here it does.
  const owed = state.lis[KAI]!.grievances.map((item, n) =>
    n === 1 ? { ...item, severity: "rupture" as const } : item,
  );
  state = { ...state, lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, grievances: owed } } };
  state = pick(state, [{ li: KAI, resolve: { id, status: "festering" } }], { i: 2, resolves: [id] }).state;
  assert.equal(state.lis[KAI]!.rupture?.grievanceId, id);
  // Repairing the first leaves the second owed: the rupture moves to it, and his gates stay shut.
  const second = "g-main-1-1-1";
  const repaired = pick(state, [{ li: KAI, resolve: { id, status: "addressed" } }], { i: 3, resolves: [id] });
  state = repaired.state;
  assert.deepEqual(state.lis[KAI]!.rupture, { grievanceId: second, since: AT });
  assert.deepEqual(repaired.rememberedBy, [KAI]);
  state = pick(saved(state), [{ li: KAI, resolve: { id: second, status: "forgiven" } }], {
    i: 4,
    resolves: [second],
  }).state;
  assert.equal(state.lis[KAI]!.rupture, null, "no rupture is left once every rupture is repaired");
  assert.deepEqual([state.lis[KAI]!.points, state.lis[KAI]!.stage], [economy.levelFloor(5), 3]);
});

const chapter = (changes: Partial<ReadChapter> = {}): ReadChapter => ({
  key: "main-1",
  kind: "main",
  number: 1,
  lead: KAI,
  foil: MIR,
  nodes: [0, 1, 2].map((i) => ({ i, kind: "beat", guide: "", cast: [KAI] })) as Chapter["nodes"],
  ledger: {
    relationship: [{ li: KAI, line: "He let her hold the lantern." }],
    conflict: [{ id: "c1-1", li: KAI, type: "pride", action: "plant" }],
    offscreen: [{ li: MIR, line: "Mireille audits the vault." }],
  },
  ...changes,
});

test("a solo choice keeps trust and tension changes without affection gains or losses", () => {
  const before = fresh();
  before.lis[MIR]!.points = 80;
  const result = pick(
    before,
    [
      { li: KAI, trust: 1, affection: 30 },
      { li: MIR, trust: -1, tension: 1, affection: -10 },
    ],
    { i: 0, solo: true },
  );
  assert.deepEqual(result.affection, []);
  assert.deepEqual(result.rememberedBy, [KAI, MIR]);
  const { lis } = result.state;
  assert.deepEqual([lis[KAI]!.points, lis[MIR]!.points], [0, 80]);
  assert.deepEqual([lis[KAI]!.trust, lis[MIR]!.trust, lis[MIR]!.tension], [1, -1, 1]);
});

test("a main chapter without a lead pays 50 per scene once, keeps its ledger and never pays a stray foil", () => {
  const solo = chapter({ lead: "" });
  let state = fresh();
  for (const { i } of solo.nodes) {
    const read = readBeatToEnd(saved(state), solo, i, { at: AT, dayKey: DAY });
    const final = i === solo.nodes.length - 1;
    assert.deepEqual(read.grants, [
      { source: "beat", starlight: 50 },
      ...(final ? [{ source: "chapter", starlight: 160 }] : []),
    ]);
    assert.equal(read.chapterDone, final);
    state = saved(read.state);
    assert.deepEqual(readBeatToEnd(state, solo, i).grants, []);
  }
  assert.equal(state.wallet.starlight, 2000 + 3 * 50 + 160);
  assert.deepEqual([state.lis[KAI]!.points, state.lis[MIR]!.points], [0, 0]);
  assert.equal(state.lis[KAI]!.lastLead, fresh().lis[KAI]!.lastLead);
  assert.equal(state.ledgers.relationship[0]!.line, solo.ledger.relationship[0]!.line);
  const prologue = chapter({ key: "prologue", kind: "prologue", lead: "" });
  assert.deepEqual(readBeatToEnd(fresh(), prologue, 0).grants, [{ source: "beat", starlight: 30 }]);
});

test("reading pays each beat once and the chapter once, saves its ledger and records the Lead", () => {
  const read = (state: RunState, i: number, of = chapter()) =>
    readBeatToEnd(saved(state), of, i, { at: AT, dayKey: DAY });
  // #2673: a promise a chapter summary recorded stays when a chapter's ledger is saved.
  const promise = {
    id: "p1",
    li: KAI,
    line: "He promised her the bell.",
    key: "main-1",
    chapter: 1,
    status: "open",
  } as const;
  let outcome = read({ ...fresh(), ledgers: { ...fresh().ledgers, promises: [promise] } }, 0);
  assert.deepEqual(outcome.grants, [{ source: "beat", starlight: 30 }]);
  assert.equal(outcome.state.wallet.starlight, 2030);
  // Read again, or out of order: nothing.
  for (const i of [0, 2, 7]) {
    const again = read(outcome.state, i);
    assert.deepEqual([again.grants, again.state], [[], saved(outcome.state)]);
  }
  outcome = read(outcome.state, 1);
  assert.equal(outcome.chapterDone, false);
  outcome = read(outcome.state, 2);
  assert.equal(outcome.chapterDone, true);
  assert.deepEqual(outcome.grants, [
    { source: "beat", starlight: 30 },
    { source: "chapter", starlight: 160 },
    // A chapter without a climax pays its Lead the tie.
    { source: "lead", li: KAI, affection: 100 },
    { source: "foil", li: MIR, affection: 100 },
  ]);
  const done = outcome.state;
  assert.equal(done.wallet.starlight, 2000 + 3 * 30 + 160);
  assert.deepEqual([done.lis[KAI]!.points, done.lis[MIR]!.points], [100, 100]);
  assert.deepEqual(done.chapters["main-1"], { beatsRead: 3, completed: AT, applied: [] });
  assert.equal(done.lis[KAI]!.lastLead, 1);
  assert.deepEqual(done.lis[KAI]!.angst, ["pride"]);
  assert.deepEqual(done.ledgers, {
    relationship: [{ key: "main-1", li: KAI, line: "He let her hold the lantern." }],
    conflicts: [{ id: "c1-1", li: KAI, type: "pride", status: "open", chapter: 1, key: "main-1" }],
    offscreen: [{ key: "main-1", li: MIR, line: "Mireille audits the vault." }],
    promises: [promise],
  });
  assert.equal(read(done, 2).chapterDone, true);
  assert.deepEqual(read(done, 2).grants, []);

  // A later chapter resolving it; a route chapter pays 300 and leaves lastLead alone.
  const route = chapter({
    key: "route-li-kai-ab12-2",
    kind: "route",
    number: undefined,
    nodes: chapter().nodes.slice(0, 1),
    ledger: { relationship: [], conflict: [{ id: "c1-1", li: KAI, type: "pride", action: "resolve" }], offscreen: [] },
  });
  const after = read(done, 0, route);
  assert.deepEqual(
    after.grants.map((entry) => entry.starlight ?? entry.affection),
    [30, 300, 100],
  );
  assert.equal(after.state.ledgers.conflicts[0]!.status, "resolved");
  assert.equal(after.state.lis[KAI]!.lastLead, 1);
});

test("#3164: everyone else in a main chapter shares 100 affection evenly, whoever the Foil is", () => {
  const ids = [KAI, MIR, "li-jack-ef56", "li-jill-ab78", "li-noor-cd90"];
  const [, , JACK, JILL, NOOR] = ids as [string, string, string, string, string];
  const everyone = () => normalizeState({ lis: Object.fromEntries(ids.map((id) => [id, {}])) });
  const paid = (casts: string[][], changes: Partial<ReadChapter> = {}, start = everyone()) => {
    const nodes = casts.map((cast, i) => ({ i, kind: "beat", guide: "", cast })) as Chapter["nodes"];
    const last = casts.length - 1;
    const of = chapter({ nodes, ...changes });
    const waiting = { ...start, chapters: { [of.key]: { beatsRead: last, completed: null, applied: [] } } };
    const read = readBeatToEnd(waiting, of, last, { at: AT, dayKey: DAY });
    for (const { li, affection } of read.grants) if (li) assert.equal(read.state.lis[li]!.points, affection);
    return Object.fromEntries(read.grants.flatMap(({ li, affection }) => (li ? [[li, affection]] : [])));
  };
  assert.deepEqual(paid([[KAI], [KAI, MIR]]), { [KAI]: 100, [MIR]: 100 }, "one other: all of it");
  assert.deepEqual(paid([[KAI, JACK], [MIR]]), { [KAI]: 100, [MIR]: 50, [JACK]: 50 }, "in any scene, once each");
  assert.deepEqual(
    paid([[KAI, JACK, JILL], [MIR, JACK], [KAI]]),
    { [KAI]: 100, [MIR]: 34, [JACK]: 33, [JILL]: 33 },
    "no point is lost, and someone who isn't in the chapter earns nothing",
  );
  assert.deepEqual(paid([ids]), { [KAI]: 100, [MIR]: 25, [JACK]: 25, [JILL]: 25, [NOOR]: 25 });
  // #2156: one whose grievance with her stands earns nothing, and the others share it all.
  const wary = everyone();
  wary.lis[JACK]!.trust = -1;
  const hurt = pick(
    wary,
    [{ li: JACK, trust: -1, grievance: { by: "li", text: "She left him at the gate.", severity: "rupture" } }],
    { i: 0 },
  ).state;
  assert.deepEqual(paid([[KAI, MIR, JACK, JILL]], {}, hurt), { [KAI]: 100, [MIR]: 50, [JILL]: 50 });
  // Nobody but the Lead: nothing more. A route chapter stays the Lead's alone.
  assert.deepEqual(paid([[KAI]], { foil: undefined }), { [KAI]: 100 });
  assert.deepEqual(paid([[KAI, MIR]], { key: `route-${KAI}-2`, kind: "route", number: undefined }), { [KAI]: 100 });
});

test("the Lead earns by the chapter's climax: 150 won, 100 tied or none, 50 lost, in main, route and repair chapters", () => {
  const lead = (of: ReadChapter, climax?: ClimaxEnding) =>
    readBeatToEnd(fresh(), of, 0, { at: AT, dayKey: DAY, climax }).grants.find((entry) => entry.source === "lead");
  const nodes = [{ i: 0, kind: "confrontation", guide: "", cast: [KAI] }] as Chapter["nodes"];
  const chapters = [
    chapter({ nodes }),
    ...(["route", "repair"] as const).map((kind) =>
      chapter({ key: `${kind}-${KAI}-2`, kind, number: undefined, nodes }),
    ),
  ];
  const cases = [
    ["truth", 150],
    ["opened", 150],
    ["standoff", 100],
    ["almost", 100],
    ["walkout", 50],
    ["shut", 50],
    [undefined, 100],
  ] as const;
  for (const of of chapters) {
    for (const [climax, affection] of cases) {
      assert.deepEqual(lead(of, climax), { source: "lead", li: KAI, affection }, `${of.kind} ${String(climax)}`);
    }
  }
});

test("Tarot night (#2151) is an activity: its pay shares the day's caps with every other activity", () => {
  let state = fresh();
  // Read Me and a claw round have used up today's affection with Kai, and all but 30 of today's Starlight.
  state = grant(
    state,
    { source: "read-me", li: KAI, starlight: economy.ACTIVITY_STARLIGHT_DAILY_CAP - 60, affection: 100 },
    DAY,
  ).state;
  state = grant(state, { source: "claw", li: KAI, starlight: 30, affection: 50 }, DAY).state;
  const reading = {
    id: "tr-abc123-aaaaaa",
    li: KAI,
    context: "Kai lays three cards on the sea wall.",
    names: { li: "Kai", player: "Ines" },
  } as TarotReading;
  const outcome = applyTarot(state, reading, { at: AT, dayKey: DAY });
  assert.deepEqual(outcome.grants, [{ source: "tarot", starlight: 30 }]);
  assert.equal(outcome.state.daily.starlight, economy.ACTIVITY_STARLIGHT_DAILY_CAP);
  assert.equal(outcome.state.daily.affection[KAI], economy.OUTSIDE_AFFECTION_DAILY_CAP);
  assert.equal(outcome.state.lis[KAI]!.points, 150);
  // Mireille still earns her affection; the day's Starlight is spent.
  const other = applyTarot(outcome.state, { ...reading, li: MIR }, { at: AT, dayKey: DAY });
  assert.deepEqual(other.grants, [{ source: "tarot", li: MIR, affection: economy.AFFECTION_EARNINGS.tarot }]);
});

test("Pinball (0.65.0) pays more the higher she scores, once per game, and keeps the best scores everyone knows", () => {
  assert.deepEqual(
    [0, 4_999, 5_000, 23_400, 40_000, 2_000_000].map(pinballStarlight),
    [20, 20, 30, 60, 100, 100],
    "20 a game, 10 more for every 5,000 points, up to 80 more",
  );
  const units = [
    { id: KAI, name: "Kai" },
    { id: MIR, name: "Mireille" },
  ];
  const at = { at: AT, dayKey: DAY };
  const first = finishPinballGame(
    fresh(),
    { name: "Kai" },
    { li: KAI, round: "p-a1-aaaaaa", me: 23_400, partner: 31_000 },
    at,
  );
  assert.deepEqual(first.result.grants, [
    { source: "pinball", starlight: 60 },
    { source: "pinball", li: KAI, affection: economy.AFFECTION_EARNINGS.pinballGame },
  ]);
  // Sent again it is a replay: the same answer, nothing paid again; with someone else, a 409.
  const again = finishPinballGame(
    first.state,
    { name: "Kai" },
    { li: KAI, round: "p-a1-aaaaaa", me: 99_000, partner: 0 },
    at,
  );
  assert.deepEqual([again.result.replay, again.result.grants, again.state], [true, first.result.grants, first.state]);
  assert.throws(
    () =>
      finishPinballGame(first.state, { name: "Mireille" }, { li: MIR, round: "p-a1-aaaaaa", me: 1, partner: 1 }, at),
    /someone else/u,
  );
  // A lower game keeps her best; Mireille gets her own. The line names everyone's best, highest first, and survives a
  // save.
  const second = finishPinballGame(
    first.state,
    { name: "Mireille" },
    { li: MIR, round: "p-a2-bbbbbb", me: 9_000, partner: 12_500 },
    at,
  );
  const state = saved(second.state);
  assert.deepEqual(state.pinball?.best, { me: 23_400, lis: { [KAI]: 31_000, [MIR]: 12_500 } });
  assert.equal(
    pinballStandings(state, units, "Ines"),
    "Everyone knows the best Pinball scores so far: Kai 31,000; Ines 23,400; Mireille 12,500.",
  );
  assert.equal(pinballStandings(fresh(), units, "Ines"), "", "no line before any game");
  // A game where nobody scored still counts: both bests of 0 are named, once saved; Mireille never played.
  const scoreless = saved(
    finishPinballGame(fresh(), { name: "Kai" }, { li: KAI, round: "p-a3-cccccc", me: 0, partner: 0 }, at).state,
  );
  assert.equal(
    pinballStandings(scoreless, units, "Ines"),
    "Everyone knows the best Pinball scores so far: Ines 0; Kai 0.",
  );
  // Each game is its partner's own memory.
  assert.deepEqual(
    pinballMemorySources(state, "Ines").map((source) => [source.audience, source.content]),
    [
      [[KAI], "Ines and Kai played pinball together, taking turns. Kai won, 31,000 points to 23,400."],
      [[MIR], "Ines and Mireille played pinball together, taking turns. Mireille won, 12,500 points to 9,000."],
    ],
  );
});

test("reward grants remain earning-only", () => {
  const state = fresh();
  state.lis[KAI] = { ...state.lis[KAI]!, points: 600 };
  for (const source of ["chapter", "date"] as const) {
    const result = grant(state, { source, li: KAI, affection: -250, starlight: -40 }, DAY);
    assert.deepEqual(result.granted, { starlight: 0, affection: 0 });
    assert.equal(result.state, state);
  }
  assert.equal(economy.levelOf(state.lis[KAI]!.points), 3);
});

test("hostile choices lose 15 affection without ever losing a reached level, including after earning a new one", () => {
  for (const points of [0, 5, 199, 200, 205, 449, 450, 455, 3599, 3600, 3605, 99_999]) {
    const before = fresh();
    before.lis[KAI] = { ...before.lis[KAI]!, points };
    const after = pick(before, [{ li: KAI, trust: -1 }], { i: 0 }).state;
    const expected = new Map([
      [0, 0],
      [5, 0],
      [199, 184],
      [200, 200],
      [205, 200],
      [449, 434],
      [450, 450],
      [455, 450],
      [3599, 3584],
      [3600, 3600],
      [3605, 3600],
      [99_999, 99_984],
    ]).get(points);
    assert.equal(after.lis[KAI]!.points, expected, `loss from ${points}`);
    assert.equal(economy.levelOf(after.lis[KAI]!.points), economy.levelOf(points));
    assert.equal(saved(after).lis[KAI]!.points, expected, "the next request retains the protected level");
  }
  const before = fresh();
  before.lis[KAI] = { ...before.lis[KAI]!, points: 199 };
  let state = grant(before, { source: "chapter", li: KAI, affection: 30 }, DAY).state;
  assert.equal(economy.levelOf(state.lis[KAI]!.points), 2);
  state = pick(state, [{ li: KAI, trust: -1 }], { i: 0 }).state;
  assert.equal(state.lis[KAI]!.points, 214);
  state = pick(saved(state), [{ li: KAI, trust: -1 }], { i: 1 }).state;
  assert.equal(state.lis[KAI]!.points, 200, "the newly earned level becomes the next loss floor");
});

test("harm costs affection once per LI and canonical pick; an existing grievance, tension and replay do not", () => {
  const before = fresh();
  before.lis[KAI] = { ...before.lis[KAI]!, points: 945, trust: -3 };
  before.lis[MIR] = { ...before.lis[MIR]!, points: 945 };
  const grievance = { by: "li" as const, text: "She read his letters.", severity: "major" as const };
  const first = pick(
    before,
    [
      { li: KAI, trust: -1, grievance },
      { li: KAI, trust: -1, grievance },
      { li: MIR, tension: 1, grievance: { ...grievance, by: "protagonist" } },
      { li: "li-missing-zz99", trust: -1 },
    ],
    { i: 0 },
  );
  assert.equal(
    first.state.lis[KAI]!.points,
    930,
    "negative trust counts even at its hidden cap, without double charging",
  );
  assert.equal(
    first.state.lis[MIR]!.points,
    945,
    "tension and the protagonist's own grievance do not cost his affection",
  );
  const replay = pick(saved(first.state), [{ li: KAI, trust: -1 }], { i: 0 });
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.state, saved(first.state));
  const repeated = pick(replay.state, [{ li: KAI, grievance: { ...grievance, text: "  She read   his letters. " } }], {
    i: 1,
  });
  assert.equal(repeated.state.lis[KAI]!.points, 930, "repeating an unresolved grievance is not new harm");
  const newHurt = pick(repeated.state, [{ li: MIR, grievance }], { i: 2 });
  assert.equal(newHurt.state.lis[MIR]!.points, 930, "a genuinely new grievance alone also costs 15");
  const legacy = pick(saved(newHurt.state), [{ li: KAI, tension: 1, disclose: "She told him the truth." }], { i: 3 });
  assert.equal(legacy.state.lis[KAI]!.points, 930, "older effects without harm remain unchanged");
});

test("affection loss preserves daily earning caps and unlocked progress, and completion rewards still pay normally", () => {
  const before = fresh();
  before.lis[KAI] = {
    ...before.lis[KAI]!,
    points: 945,
    stage: 3,
    revealed: ["secret-1"],
    firsts: { date: AT },
    lastLead: 1,
  };
  before.daily = { dayKey: DAY, starlight: 400, affection: { [KAI]: 300 } };
  const after = pick(before, [{ li: KAI, trust: -1 }], { i: 0 }).state;
  assert.equal(after.lis[KAI]!.points, 930);
  assert.equal(after.daily, before.daily, "losing affection never refunds the day's earned amount");
  assert.equal(after.wallet, before.wallet);
  for (const key of ["stage", "revealed", "firsts", "lastLead"] as const) {
    assert.deepEqual(after.lis[KAI]![key], before.lis[KAI]![key], key);
  }
  assert.deepEqual(grant(after, { source: "claw", li: KAI, affection: 30, starlight: 20 }, DAY).granted, {
    starlight: 0,
    affection: 0,
  });
  const done = readBeatToEnd(after, chapter({ nodes: chapter().nodes.slice(0, 1) }), 0, { at: AT, dayKey: DAY });
  // The Lead's tie (no climax), uncapped though the day's affection is spent.
  assert.equal(done.state.lis[KAI]!.points, 1030);
  assert.equal(done.state.lis[MIR]!.points, 100);
  assert.equal(done.state.wallet.starlight, before.wallet.starlight + 190);
  assert.equal(done.state.daily, before.daily);
  assert.equal(done.state.chapters["main-1"]!.completed, AT);
  assert.deepEqual(readBeatToEnd(saved(done.state), chapter(), 0, { at: AT, dayKey: DAY }).grants, []);
});

test("daily caps follow the player's own midnight in each time zone", (t) => {
  // 03:30 UTC on 28 October 2026 is 23:30 on the 27th in New York (EDT) and 12:30 on the 28th in Tokyo.
  const late = Date.parse("2026-10-28T03:30:00.000Z");
  let now = late;
  t.mock.method(Date, "now", () => now);
  const handlers: Record<string, (request: unknown) => unknown> = {};
  const router = forgeTimeZoneRoutes({
    get: (path: string, handler: (request: unknown) => unknown) => void (handlers[`GET ${path}`] = handler),
    post: (path: string, handler: (request: unknown) => unknown) => void (handlers[`POST ${path}`] = handler),
  });
  router.post("/run", (request: { body: { run: () => unknown } }) => request.body.run());
  const inZone = <T>(timeZone: string, run: () => T) => handlers["POST /run"]!({ body: { timeZone, run } }) as T;

  for (const zone of ["America/New_York", "Asia/Tokyo"]) {
    now = late;
    let state = fresh();
    const earn = (request: Parameters<typeof grant>[1]) =>
      inZone(zone, () => {
        const result = grant(state, request);
        state = result.state;
        return result.granted;
      });
    const rounds = [1, 2, 3, 4].map(() => earn({ source: "claw", starlight: 120, li: KAI, affection: 100 }));
    // Affection stops at the day's 150 (#2133), Starlight at its 300.
    assert.deepEqual(rounds, [
      { starlight: 120, affection: 100 },
      { starlight: 120, affection: 50 },
      { starlight: 60, affection: 0 },
      { starlight: 0, affection: 0 },
    ]);
    assert.deepEqual(earn({ source: "read-him", starlight: 40, li: MIR, affection: 40 }), {
      starlight: 0,
      affection: 40,
    });
    // Story earnings are never capped.
    assert.deepEqual(earn({ source: "chapter", starlight: 160, li: KAI, affection: 150 }), {
      starlight: 160,
      affection: 150,
    });
    assert.equal(state.wallet.starlight, 2000 + 300 + 160);
    assert.equal(state.lis[KAI]!.points, 300);
    assert.equal(state.daily.dayKey, zone === "America/New_York" ? "2026-10-27" : "2026-10-28");

    now = late + 60 * 60 * 1000; // 00:30 in New York, a new day; 13:30 in Tokyo, the same day
    const next = earn({ source: "claw", starlight: 120, li: KAI, affection: 100 });
    assert.deepEqual(
      next,
      zone === "America/New_York" ? { starlight: 120, affection: 100 } : { starlight: 0, affection: 0 },
      zone,
    );
  }
});

test("#2608: a date's affection is never capped and leaves the games' cap alone; its Starlight still counts", () => {
  // The games have used today's affection with Kai, and all but 50 of today's Starlight.
  const capped = fresh();
  capped.daily = {
    dayKey: DAY,
    starlight: economy.ACTIVITY_STARLIGHT_DAILY_CAP - 50,
    affection: { [KAI]: economy.OUTSIDE_AFFECTION_DAILY_CAP },
  };
  const date = grant(capped, { source: "date", starlight: 120, li: KAI, affection: 100 }, DAY);
  assert.deepEqual(date.granted, { starlight: 50, affection: 100 });
  assert.equal(date.state.lis[KAI]!.points, 100);
  assert.deepEqual(date.state.daily, { ...capped.daily, starlight: economy.ACTIVITY_STARLIGHT_DAILY_CAP });
  // A date played first leaves all of the day's 150 to the games.
  let state = grant(fresh(), { source: "date", li: MIR, affection: 100 }, DAY).state;
  assert.deepEqual(state.daily.affection, {});
  state = grant(state, { source: "claw", li: MIR, affection: 200 }, DAY).state;
  assert.equal(state.lis[MIR]!.points, 100 + economy.OUTSIDE_AFFECTION_DAILY_CAP);
});

test("Side with (#2046): the one backed gains past the daily cap; one passed over never loses a level or a story", () => {
  const side = (backed: string, over: string): Effect[] => [
    { li: backed, trust: 1, affection: economy.SIDE_WITH_AFFECTION.backed },
    { li: over, tension: 1, affection: -economy.SIDE_WITH_AFFECTION.passedOver },
  ];
  for (const [points, expected] of [
    [0, 0],
    [5, 0],
    [199, 189],
    [200, 200],
    [205, 200],
    [215, 205],
    [economy.MAX_LEVEL_POINTS + 5, economy.MAX_LEVEL_POINTS],
  ] as const) {
    const before = fresh();
    before.lis[MIR] = { ...before.lis[MIR]!, points };
    const outcome = pick(before, side(KAI, MIR), { i: 0 });
    assert.equal(outcome.state.lis[MIR]!.points, expected, `loss from ${points}`);
    assert.equal(economy.levelOf(outcome.state.lis[MIR]!.points), economy.levelOf(points));
    // Below the finale's gate there are no bond ranks and no prestige, so a loss only ever stops at a level's floor.
    assert.equal(economy.prestigeOf(outcome.state.lis[MIR]!.points).unlocked, 0);
    assert.equal(economy.prestigeOf(points).unlocked, 0);
    assert.deepEqual(outcome.affection, [
      { li: KAI, amount: 30 },
      ...(expected !== points ? [{ li: MIR, amount: expected - points }] : []),
    ]);
  }
  // A day's outside affection already spent: the side-with gain is a story's, never capped, and leaves the cap alone.
  const capped = fresh();
  capped.daily = { dayKey: DAY, starlight: 0, affection: { [KAI]: economy.OUTSIDE_AFFECTION_DAILY_CAP } };
  capped.lis[KAI] = { ...capped.lis[KAI]!, points: 290 };
  const first = pick(capped, side(KAI, MIR), { i: 0 });
  assert.equal(first.state.lis[KAI]!.points, 320, "a level reached by siding with him");
  assert.deepEqual(first.state.daily, capped.daily);
  assert.deepEqual(first.rememberedBy, [KAI, MIR], "both will remember it (his trust, her tension)");
  // Never a hostile pick: no 15-point loss on top, and trust is never lowered.
  assert.equal(first.state.lis[MIR]!.trust, 0);
  const replay = pick(saved(first.state), side(KAI, MIR), { i: 0 });
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.affection, []);
  assert.deepEqual(replay.state, saved(first.state), "a replay changes nothing");
  assert.equal(saved(first.state).lis[KAI]!.points, 320, "the next request reads it back");
});

test("Your thoughts… (#2127) survive a save; a damaged or too long one reads as none", () => {
  assert.equal(fresh().thoughts, null, "none wait in a new story");
  const thoughts = { text: "I can't stop thinking about the bell.", at: AT };
  assert.deepEqual(saved({ ...fresh(), thoughts }).thoughts, thoughts);
  const read = (value: unknown) => normalizeState({ lis: { [KAI]: {} }, thoughts: value }).thoughts;
  assert.equal(read({ text: "x".repeat(THOUGHTS_MAX), at: AT })?.text.length, THOUGHTS_MAX, "the longest kept whole");
  assert.deepEqual(read({ ...thoughts, extra: true }), thoughts, "an unknown field is dropped");
  for (const value of [
    { text: "x".repeat(THOUGHTS_MAX + 1), at: AT },
    { text: "", at: AT },
    { text: 7, at: AT },
    { text: "Hello." },
    "Hello.",
    [thoughts],
    null,
  ]) {
    assert.equal(read(value), null, JSON.stringify(value)?.slice(0, 40));
  }
});
