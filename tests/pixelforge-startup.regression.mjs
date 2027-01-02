import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// Run the actual package lifecycle without canvas/DOM rendering or paid models.
const root = new URL("../packages/pixelforge/src/", import.meta.url);
globalThis.HTMLElement = class {};
globalThis.customElements = { get: () => undefined, define() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { querySelectorAll: () => [] };
const frames = new Map();
let nextFrame = 0;
globalThis.requestAnimationFrame = (fn) => {
  frames.set(++nextFrame, fn);
  return nextFrame;
};
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
const source = readdirSync(root)
  .filter((name) => name.endsWith(".js") && name !== "40-render.js")
  .sort()
  .map((name) => readFileSync(new URL(name, root), "utf8"))
  .join("\n");
const PF = new Function(`${source}\nreturn PF;`)();
PF.assets.load = async () => {};
PF.spatial.refresh = async () => {};
PF.Hud = class {
  destroy() {}
  update() {}
  refreshChips() {}
  toast() {}
};
const core = PF.core;
const declarations = [];
const stored = new Map();
let posts = 0;
const requests = [];
let failGeneration = false;
let refuseLongText = null;
let releaseStorage;
const storageWait = new Promise((resolve) => {
  releaseStorage = resolve;
});
PF.api.getExperienceState = async () => ({ available: false, status: 404 });
PF.api.patchMetadata = async (chatId, patch) => {
  if (patch.pixelforgeBrief && chatId === "fresh") await storageWait;
  stored.set(chatId, { ...stored.get(chatId), ...patch });
};
PF.api.postExperienceGeneration = async (_chatId, request) => {
  posts++;
  requests.push(request);
  if (refuseLongText && request.userContent.length > 8000) return refuseLongText;
  return failGeneration
    ? { status: 503, body: { error: "Synthetic unavailable model" } }
    : {
        status: 200,
        body: {
          ok: true,
          lorebook: { includedEntries: 2, skippedEntries: [] },
          data: {
            scale: "village",
            name: "Slateport",
            prosperity: "modest",
            backgroundPopulation: 8,
            situation: "The lighthouse went dark while the harbor bells rang.",
            cast: [
              { name: "Ada Flint", role: "keeper", kind: "host", tint: "amber", home: "Slateport", household: 1 },
              { name: "Oren Vale", role: "carpenter", kind: "maker", tint: "teal", home: "Slateport", household: 2 },
            ],
          },
        },
      };
};
const mount = () => ({ style: {}, inert: false });
const props = (chatId, chatMeta) => ({
  chatId,
  chatMeta,
  startup: true,
  setStartupReady: (context) => declarations.push(context),
  setExperienceChrome() {},
});
const config = {
  gameSetupConfig: {
    setting: "A sealed colony in orbit around a frozen moon.",
    tone: "Hopeful",
    difficulty: "hard",
    rating: "mature",
    playerGoals: "Find the lost expedition.",
    partyCharacterIds: ["player-picked-companion"],
    activeLorebookEntryIds: ["orbital-station", "expedition"],
    experienceConfig: { generate: true, seed: 4242 },
  },
};
const settle = () => new Promise((resolve) => setImmediate(resolve));
const frame = () => {
  const [id, run] = frames.entries().next().value;
  frames.delete(id);
  run(performance.now() + 40);
};

try {
  const first = mount();
  core.attachMain(first, props("fresh", config));
  await settle();
  assert.equal(posts, 1);
  assert.deepEqual(requests[0].lorebookEntryIds, config.gameSetupConfig.activeLorebookEntryIds);
  for (const text of ["A sealed colony in orbit", "Hopeful", "hard", "mature", "Find the lost expedition."]) {
    assert.ok(requests[0].userContent.includes(text), `Engine setup reaches world preparation: ${text}`);
  }
  assert.equal(declarations.at(-1), null, "an unpersisted world cannot enable Start");
  assert.equal(PF.save.gateHolds(core), true);
  assert.equal(first.inert, false, "the existing loading/retry controls remain reachable");
  assert.equal(stored.has("fresh"), false);
  core.detach(first);
  const second = mount();
  core.attachMain(second, props("fresh", config));
  await settle();
  assert.equal(posts, 1, "startup remount does not launch duplicate preparation");
  releaseStorage();
  await settle();
  await PF.save._flushChain;
  const pendingIntro = { world: false, zone: "earlier-turn" };
  core.sim._pendingIntro = pendingIntro;
  const intro = structuredClone(core.sim.intro);
  frame();
  assert.ok(stored.get("fresh").pixelforgeBrief, "the actual generated brief was persisted first");
  assert.equal(
    stored.get("fresh").pixelforgeBrief.theme,
    "sci-fi-colony",
    "Engine Setting resolves the missing model artTheme and is sealed in metadata",
  );
  const context = declarations.at(-1);
  assert.equal(typeof context, "string");
  assert.ok(context.length <= 8000);
  assert.match(context, /Slateport/);
  assert.match(context, /lighthouse went dark/);
  const residents = core.sim.world.zones[core.sim.world.startZone].npcs;
  assert.ok(residents.length > 0);
  for (const npc of residents) assert.ok(context.includes(`${npc.name} (${npc.role})`));
  assert.deepEqual(core.sim.intro, intro, "readiness never burns intro flags");
  assert.equal(core.sim._pendingIntro, pendingIntro, "readiness never replaces a pending turn receipt");
  assert.equal(second.inert, true, "ready play controls stay frozen behind Engine Continue");
  const sim = core.sim;
  let steps = 0;
  const step = sim.step;
  sim.step = () => {
    steps++;
    return { zoneChanged: false };
  };
  core._keyDown({ key: "w", target: null, preventDefault() {} });
  assert.equal(core.input.up, false);
  core.openTalk(residents[0]);
  assert.equal(sim.talkAnchorId, null);
  frame();
  assert.equal(steps, 0, "the clock and movement do not step behind Continue");
  core.detach(second);
  const normal = mount();
  core.attachMain(normal, { ...props("fresh", config), startup: false });
  frame();
  assert.equal(core.sim, sim, "the normal surface remount reuses the prepared world");
  assert.equal(posts, 1);
  assert.equal(normal.inert, false);
  assert.ok(steps > 0, "Continue restores normal stepping");
  sim.step = step;

  // Saved worlds do not need another paid preparation call.
  core.onMainProps(
    props("saved", {
      ...config,
      gameSetupConfig: { ...config.gameSetupConfig, setting: "A cozy village beside an orchard." },
      ...stored.get("fresh"),
    }),
  );
  await settle();
  await PF.save._flushChain;
  frame();
  assert.equal(posts, 1);
  assert.equal(core.sim.world.theme, "sci-fi-colony", "later Setting edits cannot repaint the sealed world");
  assert.equal(typeof declarations.at(-1), "string");

  failGeneration = true;
  core.onMainProps(props("retry", config));
  await settle();
  frame();
  assert.equal(PF.save.gate.state, "failed");
  assert.equal(declarations.at(-1), null, "failed preparation cannot enable Start");
  assert.equal(normal.inert, false, "Retry remains interactive after failure");
  failGeneration = false;
  assert.equal(await PF.save.retryGeneration(core), true);
  await settle();
  await PF.save._flushChain;
  frame();
  assert.equal(typeof declarations.at(-1), "string", "the existing retry completes startup");
  assert.ok(stored.get("retry").pixelforgeBrief);

  // A long Setting reaches world preparation whole. When the Engine or the model's window refuses it, one
  // shortened request follows and its answer becomes the world.
  const setting = `A sealed colony ${"in orbit around a frozen moon ".repeat(500)}where the story ends.`;
  const longConfig = { gameSetupConfig: { ...config.gameSetupConfig, setting } };
  for (const [chatId, refusal] of [
    ["long-accepted", null],
    ["long-old-engine", { status: 400, body: { error: "Validation error" } }],
    ["long-small-window", { status: 422, body: { code: "context_limit", truncated: false } }],
  ]) {
    refuseLongText = refusal;
    const before = requests.length;
    core.onMainProps(props(chatId, longConfig));
    await settle();
    await PF.save._flushChain;
    frame();
    const [whole, shortened, ...more] = requests.slice(before);
    assert.ok(whole.userContent.includes(setting), `${chatId}: the first request carries the whole Setting`);
    assert.ok(whole.userContent.includes("Find the lost expedition."), `${chatId}: and the answers after it`);
    if (refusal) {
      assert.ok(shortened.userContent.length <= 8000, `${chatId}: the second request is the shortened one`);
      assert.ok(whole.userContent.startsWith(shortened.userContent.slice(0, -1)));
      assert.deepEqual({ ...shortened, userContent: "" }, { ...whole, userContent: "" }, `${chatId}: same request`);
    } else assert.equal(shortened, undefined, `${chatId}: one request`);
    assert.equal(more.length, 0);
    assert.equal(stored.get(chatId)?.pixelforgeBrief?.name, "Slateport", `${chatId}: the answer is the world`);
  }
  refuseLongText = null;
  assert.equal(longConfig.gameSetupConfig.setting, setting, "the stored Setting stays whole");

  const count = declarations.length;
  core.onMainProps({ chatId: "legacy", chatMeta: {} });
  await settle();
  frame();
  assert.equal(declarations.length, count, "hosts without startup callbacks keep their existing behavior");
  assert.equal(normal.inert, false);
} finally {
  releaseStorage();
  PF.save.reset();
  frames.clear();
}
console.log("Pixelforge startup: persistence, readiness, remount, input freeze, retry, and legacy controls passed.");
