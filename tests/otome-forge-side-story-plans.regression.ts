// Otome Hearth (#3107): a route or repair chapter, an extra, bond or friend's story and the ending are planned while the
// player goes on. The request is answered before the model is; Messages and the games, which share the run's foreground
// queue, are not held; GET /story says what is planned, then the chapter or why it failed; and what allowed the story is
// checked again right before it is saved, since a reply sent meanwhile can open a grievance.
import assert from "node:assert/strict";
import test from "node:test";
import type { LiState } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { bondStoryKey } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bond.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  BOND_MAX_POINTS,
  levelFloor,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import {
  runDocTarget,
  stateId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { readChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import { until } from "./fixtures/otome-forge-art.ts";
import {
  CAST,
  KAI,
  KAVEH,
  at,
  holdModel,
  json,
  planReply,
  seedFriend,
  storyWorld,
} from "./fixtures/otome-forge-story.ts";

type World = Awaited<ReturnType<typeof storyWorld>>;

/** His serious break with her, its space already given (saved before space was counted). */
const RUPTURE: Partial<LiState> = {
  grievances: [
    { id: "g-1", li: KAI, by: "li", text: "She lied.", severity: "rupture", opened: "main-1/2", status: "open" },
  ],
  rupture: { grievanceId: "g-1", since: at },
};
const setKai = (t: World, changes: Partial<LiState>) =>
  t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, ...changes } },
  }));
/** Every bond rank's story read, with each of `ids`. */
const playBonds = (t: World, ids: string[]) =>
  t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: Object.fromEntries(
      ids.flatMap((id) =>
        Array.from({ length: 10 }, (_, i) => [bondStoryKey(id, 11 + i), { beatsRead: 1, completed: "x", applied: [] }]),
      ),
    ),
  }));

const ROUTE = { path: "/runs/:run/routes/:li/next", kai: { points: levelFloor(3) } };
const ALL_BONDS = { stage: 6, points: BOND_MAX_POINTS + 900 };
const KINDS: Array<{
  kind: string;
  path: string;
  li?: string;
  kai?: Partial<LiState>;
  prepare?: (t: World) => Promise<unknown>;
}> = [
  { kind: "route", ...ROUTE },
  { kind: "repair", path: "/runs/:run/repairs/:li", kai: RUPTURE },
  { kind: "bond", path: "/runs/:run/bond/:li", kai: { stage: 6, points: levelFloor(11) } },
  { kind: "prestige", path: "/runs/:run/prestige/:li", kai: ALL_BONDS, prepare: (t) => playBonds(t, [KAI]) },
  { kind: "rank", path: "/runs/:run/friends/:li/rank", li: KAVEH, prepare: (t) => seedFriend(t, {}, 100_000) },
  {
    kind: "mend",
    path: "/runs/:run/friends/:li/mend",
    li: KAVEH,
    prepare: async (t) => {
      await seedFriend(t);
      await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
        ...state,
        friends: {
          [KAVEH]: {
            ...state.friends![KAVEH]!,
            grievance: { text: "She forgot him.", severity: "major" as const, opened: "main-1/1", space: 1 },
          },
        },
      }));
    },
  },
  {
    kind: "ending",
    path: "/runs/:run/ending",
    li: "",
    prepare: async (t) => {
      await playBonds(
        t,
        CAST.map((li) => li.id),
      );
      await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
        ...state,
        lis: Object.fromEntries(Object.entries(state.lis).map(([id, li]) => [id, { ...li, ...ALL_BONDS }])),
      }));
    },
  },
];

const sideStory = async (t: World) => (await t.call("GET", "/runs/:run/story")).body.sideStory;
const ended = (t: World) => until(async () => (await sideStory(t))?.state !== "planning", "the plan's end");

for (const [index, { kind, path, li = KAI, kai = {}, prepare }] of KINDS.entries()) {
  test(`#3107: ${kind}: the request returns and Messages go on while it is planned; a failure stays until it is seen`, async () => {
    const t = await storyWorld({
      runKey: `r-side-aaaaa${index}`,
      lis: { [KAI]: kai },
      replies: Array.from({ length: 4 }, () => json({})),
      cancellation: true,
    });
    await prepare?.(t);
    const params = li ? { li } : {};
    const hold = holdModel(t);
    let id = "";
    try {
      const asked = t.call("POST", path, { background: true }, params);
      const answer = await Promise.race([asked, new Promise<null>((done) => setTimeout(() => done(null), 500))]);
      assert.ok(answer, "the plan must not keep the window waiting");
      assert.equal(answer.status, 200, JSON.stringify(answer.body));
      const { plan } = answer.body;
      assert.deepEqual([plan.state, plan.kind, plan.cast], ["planning", kind, li ? [li] : []]);
      await until(hold.started, "the planner");
      assert.deepEqual(await sideStory(t), plan);
      const replied = await Promise.race([
        runForeground(t.runId, async () => "replied"),
        new Promise((done) => setTimeout(() => done("still waiting"), 500)),
      ]);
      assert.equal(replied, "replied");
      const second = await t.call("POST", path, { background: true }, params);
      assert.deepEqual([second.status, second.body.code], [409, "conflict"], "one story at a time");
      id = plan.id;
    } finally {
      hold.release();
    }
    await ended(t);
    const failed = await sideStory(t);
    assert.deepEqual([failed.id, failed.state, failed.status, failed.body.code], [id, "failed", 502, "bad-format"]);
    // Its window closed: the failure is not shown on the next visit.
    await t.call("POST", "/runs/:run/side-stories/cancel", { id: "another" });
    assert.equal((await sideStory(t)).id, id);
    await t.call("POST", "/runs/:run/side-stories/cancel", { id });
    assert.equal(await sideStory(t), null);
  });
}

const routePlan = json({
  title: "The North Light",
  tags: [],
  summary: "Kai takes her up to the lamp.",
  nodes: [0, 1, 2, 3].map((i) => ({ kind: "beat", guide: `Kai at the lamp, moment ${i}.`, cast: [KAI] })),
  ledger: { relationship: [], conflict: [], offscreen: [] },
});

/** `t`'s story at `path` planned in the background while `meanwhile` happens; answers with how Story shows it then. */
async function planDuring(
  t: World,
  path: string,
  params: Record<string, string>,
  meanwhile: (t: World, id: string) => Promise<unknown>,
) {
  const hold = holdModel(t);
  try {
    const { plan } = (await t.call("POST", path, { background: true }, params)).body;
    await until(hold.started, "the planner");
    await meanwhile(t, plan.id);
  } finally {
    hold.release();
  }
  await ended(t);
  const story = (await t.call("GET", "/runs/:run/story")).body;
  return { t, plan: story.sideStory, chapters: story.chapters as Array<{ key: string }> };
}

/** Kai's next route chapter, the same way. */
const routeDuring = async (runKey: string, meanwhile: (t: World, id: string) => Promise<unknown>) =>
  planDuring(
    await storyWorld({ runKey, lis: { [KAI]: ROUTE.kai }, replies: [routePlan], cancellation: true }),
    ROUTE.path,
    { li: KAI },
    meanwhile,
  );
const changeContent = (t: World) =>
  t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: { ...defaultContent(), heat: "explicit" as const },
  }));

test("#3107: a route chapter planned in the background is saved once, and Story names it for the window still open", async () => {
  const { t, plan, chapters } = await routeDuring("r-side-bbbbb1", async () => {});
  assert.equal(plan.state, "ready", JSON.stringify(plan));
  assert.deepEqual(
    chapters.map((chapter) => chapter.key),
    [plan.key],
  );
  assert.ok(await readChapter(t.store, t.runId, plan.key));
  assert.equal(t.calls.length, 1);
});

test("#3107: a route chapter is not saved once he holds a grievance or the content settings changed, nor when cancelled", async () => {
  const held = await routeDuring("r-side-ccccc1", (t) => setKai(t, RUPTURE));
  assert.deepEqual([held.plan.state, held.plan.status, held.plan.code], ["failed", 409, "locked"]);
  assert.deepEqual(held.chapters, []);
  const changed = await routeDuring("r-side-ccccc2", changeContent);
  assert.deepEqual([changed.plan.state, changed.plan.code], ["failed", "conflict"]);
  assert.deepEqual(changed.chapters, []);
  const cancelled = await routeDuring("r-side-ccccc3", (t, id) =>
    t.call("POST", "/runs/:run/side-stories/cancel", { id }),
  );
  assert.equal(cancelled.plan, null);
  assert.deepEqual(cancelled.chapters, []);
});

test("#3107: Cancel names the window's own request: its plan stops, one still on its way never begins, another goes on", async () => {
  const t = await storyWorld({
    runKey: "r-side-ccccc4",
    lis: { [KAI]: ROUTE.kai },
    replies: [routePlan, routePlan],
    cancellation: true,
  });
  const ask = (name: string) => t.call("POST", ROUTE.path, { background: true, ask: name }, { li: KAI });
  const cancel = (name: string) => t.call("POST", "/runs/:run/side-stories/cancel", { ask: name });
  const first = holdModel(t);
  try {
    const { plan } = (await ask("first")).body;
    assert.equal(plan.ask, "first");
    await until(first.started, "the planner");
    await t.call("POST", "/runs/:run/side-stories/cancel", { id: plan.id });
  } finally {
    first.release();
  }
  await ended(t);
  assert.equal(await sideStory(t), null);
  assert.equal((await ask("first")).status, 409, "a copy of the request that comes late begins nothing");
  // This Cancel overtook its request.
  await cancel("second");
  const late = await ask("second");
  assert.deepEqual([late.status, late.body.code], [409, "conflict"]);
  assert.equal(await sideStory(t), null);
  // Asked for again: neither Cancel is about this one, even when the first is heard twice.
  const third = holdModel(t);
  try {
    const { plan } = (await ask("third")).body;
    await until(third.started, "the planner");
    await cancel("first");
    // Sent again after its answer was lost: the plan it began. Another request still waits.
    assert.deepEqual((await ask("third")).body, { plan });
    assert.equal((await ask("fourth")).status, 409);
  } finally {
    third.release();
  }
  await ended(t);
  const plan = await sideStory(t);
  assert.deepEqual([plan.ask, plan.state], ["third", "ready"], JSON.stringify(plan));
  assert.deepEqual((await ask("third")).body, { plan });
});

test("#3107: the finale, planned with the main chapters, is not saved either once the content settings changed", async () => {
  const { path, prepare } = KINDS.find(({ kind }) => kind === "ending")!;
  const finaleDuring = async (runKey: string, meanwhile: (t: World) => Promise<unknown>) => {
    const t = await storyWorld({ runKey, replies: [json(planReply())], cancellation: true });
    await prepare!(t);
    return planDuring(t, path, {}, meanwhile);
  };
  const changed = await finaleDuring("r-side-ddddd1", changeContent);
  assert.deepEqual([changed.plan.state, changed.plan.code], ["failed", "conflict"]);
  assert.deepEqual(changed.chapters, []);
  const kept = await finaleDuring("r-side-ddddd2", async () => {});
  assert.deepEqual([kept.plan.state, kept.plan.key], ["ready", kept.chapters[0]?.key]);
});

test("#3107: a plan that ends while Story is read is still named as planned, so Story is read once more", async () => {
  const t = await storyWorld({ runKey: "r-side-eeeee1" });
  const plan = { id: "p-1", kind: "bond" as const, cast: [KAI], state: "planning" as const };
  const slots = (t.deps.sideStories ??= new Map());
  slots.set(t.runId, plan);
  const list = t.store.listRun.bind(t.store);
  t.store.listRun = async (...args: Parameters<typeof list>) => {
    slots.set(t.runId, { ...plan, state: "ready", key: "story-bond" });
    return list(...args);
  };
  assert.deepEqual(await sideStory(t), plan);
});
