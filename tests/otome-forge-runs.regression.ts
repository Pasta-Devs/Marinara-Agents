// Otome Forge's run routes (M1): the 18+ gate is stored with a timestamp and enforced by the server (raising a gated
// setting needs it, lowering never does, revoking drops every world), bibles stay behind the spoiler gate and are
// validated on edit, and deleting a run removes every one of its documents and gallery images and nothing else.
// Settings → Connections' love interests who message you each day (#2044) is 0 to 24, off by default, kept by every
// other save, and its quota never reaches the client. Its memory size (#2571) is one of five, the default until saved,
// and another one queues the memory upkeep, #2614 a lowered one as the player's own request. #2570: a new story's
// protagonist is an Engine persona or is made new with the quiz and the sheet (no persona); their kinks are kept only
// under NSFW Heat, and what the player typed for the bible call never reaches the client.
import assert from "node:assert/strict";
import test from "node:test";
import type { Bible } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import type { ImageClient } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { ARCHETYPE_IDS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/archetypes.ts";
import {
  LIMIT_DEFAULTS,
  defaultContent,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  createHandle,
  type OtomeReply,
  type RouteDeps,
  type RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  INDEX_ID,
  INDEX_TARGET,
  playerId,
  runDocTarget,
  runIdOf,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { normalizeIndex } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/index.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBible,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { forgeSettled } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/forge.ts";
import { createOtomeStore } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { createFakeDocuments, createFakeRuntime } from "./fixtures/otome-forge-fakes.ts";

const RUN_KEY = "r-runs-abcdef";
const OTHER_KEY = "r-other-ghijkl";
const KAI = "li-kai-ab12";
const MIR = "li-mireille-cd34";
const at = "2026-10-28T10:00:00.000Z";

const bible = (changes: Partial<Bible> = {}): Bible => ({
  ...normalizeBible({})!,
  age: 29,
  pronouns: { subject: "he", object: "him", possessive: "his" },
  role: "Court physician",
  mask: { presents: "Polite, unreadable", tells: ["adjusts his cuffs", "too-even voice", "never sits"] },
  secrets: [
    { id: "poison", truth: "He poisoned the old king.", tells: ["his hands shake near wine"], revealAt: { stage: 4 } },
  ],
  ...changes,
});

async function setup({ galleryWorks = true, memory }: { galleryWorks?: boolean; memory?: RouteDeps["memory"] } = {}) {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, logs } = createFakeRuntime({
    documents: fake.documents,
    characters: [
      { id: "card-kai", data: { name: "Kai", description: "A duelist." } },
      { id: "card-vale", data: JSON.stringify({ name: "Vale", description: "A spymaster." }) },
      { id: "card-nameless", data: { description: "No name." } },
    ],
    personas: [{ id: "persona-ava", data: { name: "Ava", description: "A cartographer." } }],
  });
  const deleted: string[] = [];
  const deps: RouteDeps = {
    runtime,
    store,
    handle: createHandle(runtime.logger),
    // Only the gallery delete is used here; the forge's paints are agent B's tests.
    images: { deleteGalleryImage: async (id: string) => (deleted.push(id), galleryWorks) } as unknown as ImageClient,
    ...(memory ? { memory } : {}),
  };
  const routes = new Map<string, RouteHandler>();
  registerRunRoutes(
    {
      get: (path, handler) => routes.set(`GET ${path}`, handler),
      post: (path, handler) => routes.set(`POST ${path}`, handler),
    },
    deps,
  );

  for (const runKey of [RUN_KEY, OTHER_KEY]) {
    const runId = runIdOf(runKey);
    await store.mutateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (world) => ({
      ...world,
      title: runKey === RUN_KEY ? "Moonlit Court" : "Other",
      mystery: {
        question: "Who opened the gate?",
        truth: "The Duke is alive.",
        pieces: { [KAI]: { piece: "a key", reasonToHide: "guilt" } },
      },
      web: [{ a: KAI, b: MIR, history: "duel", stance: "rivals", debt: "a life", secret: "They share a father." }],
      images: { ...world.images, connectionId: "conn-image" },
      connections: { narration: "conn-text" },
    }));
    await store.mutateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (player) => ({
      ...player,
      name: "Ava",
      portraitRef: "global-gallery:player-1",
    }));
    await store.mutateDoc(runDocTarget("unit", unitId(runId, KAI)), normalizeUnit, (unit) => ({
      ...unit,
      id: KAI,
      name: "Kai",
      bible: bible(),
      art: { state: "ready", at, url: "/api/global-gallery/file/kai-1.png", ref: "global-gallery:kai-1" },
      portraitRef: "global-gallery:kai-1",
    }));
    await store.mutateDoc(runDocTarget("unit", unitId(runId, MIR)), normalizeUnit, (unit) => ({
      ...unit,
      id: MIR,
      name: "Mireille",
    }));
    await store.mutateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => ({
      ...state,
      lis: { [KAI]: { points: 0, stage: 1 }, [MIR]: { points: 0, stage: 1 } },
    }));
  }
  await store.mutateDoc(INDEX_TARGET, normalizeIndex, (index) => ({
    ...index,
    runs: [
      { runKey: RUN_KEY, title: "Moonlit Court", createdAt: at, lastPlayedAt: null },
      { runKey: OTHER_KEY, title: "Other", createdAt: at, lastPlayedAt: null },
      // A run still being created: in the index, no world yet. No route may create its world.
      { runKey: "r-empty-mnopqr", title: "Empty", createdAt: at, lastPlayedAt: null },
    ],
    activeRun: RUN_KEY,
  }));

  const call = async (
    method: "GET" | "POST",
    path: string,
    {
      params = {},
      body,
      query = {},
    }: { params?: Record<string, string>; body?: unknown; query?: Record<string, string> } = {},
  ) => {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is registered`);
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
    const result = await handler({ method, url: path, params, query, body: body ?? {} }, reply);
    return { status, body: (result === reply ? payload : result) as any };
  };
  const world = (runKey = RUN_KEY) => store.readDoc(worldId(runIdOf(runKey)), normalizeWorld);
  const run = { run: RUN_KEY };
  return { fake, store, call, world, run, deleted, logs };
}

const HE = { subject: "he", object: "him", possessive: "his" };

test("GET run exposes intended appearance without opening spoiler-heavy bibles or generating images", async () => {
  const { call, store, run, fake } = await setup();
  await store.mutateDoc(runDocTarget("unit", unitId(runIdOf(RUN_KEY), KAI)), normalizeUnit, (unit) => ({
    ...unit,
    identityLine: "adult man, silver hair, amber eyes",
    outfitLine: "navy coat, brass buttons",
  }));
  // The normal first run read refreshes the legacy persona fallback; measure descriptions after that migration.
  await call("GET", "/runs/:run", { params: run });
  const before = structuredClone([...fake.rows]);
  const response = await call("GET", "/runs/:run", { params: run });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.view.lis.find((li: { id: string }) => li.id === KAI).look, {
    identityLine: "adult man, silver hair, amber eyes",
    outfitLine: "navy coat, brass buttons",
  });
  assert.doesNotMatch(JSON.stringify(response.body), /poisoned the old king|The Duke is alive|share a father/u);
  assert.deepEqual([...fake.rows], before, "describing an appearance does not mutate the run");
});
const SHE = { subject: "she", object: "her", possessive: "her" };
const THEY = { subject: "they", object: "them", possessive: "their" };

const setupInput = (changes: Record<string, unknown> = {}) => ({
  title: "",
  premise: "A masked court where every vow binds.",
  language: "English",
  protagonist: { personaId: "persona-ava", pronouns: SHE, traits: [" curious ", ""], goal: "Find her brother." },
  lis: [
    { source: "card", cardId: "card-kai", pronouns: HE },
    { source: "card", cardId: "card-vale", pronouns: THEY },
    { source: "archetype", archetype: ARCHETYPE_IDS[0], name: " Kai ", pronouns: SHE, notes: " Speaks in riddles. " },
  ],
  content: { ...defaultContent(), limits: { ...LIMIT_DEFAULTS.angst, "non-consent": "allow" } },
  images: { connectionId: "conn-image", rating: "sfw", ask: false, expressions: true },
  connections: { narration: "conn-text", structured: "" },
  ...changes,
});

test("POST /runs checks the setup and the 18+ gate, then writes the run and starts the forge", async () => {
  const { call, fake, store } = await setup();
  const rows = () => [...fake.rows.keys()].sort();
  const before = rows();
  const base = setupInput();
  for (const [why, input] of [
    ["one love interest", setupInput({ lis: base.lis.slice(0, 1) })],
    [
      "six love interests",
      setupInput({ lis: [...base.lis, ...base.lis.slice(2), ...base.lis.slice(2), ...base.lis.slice(2)] }),
    ],
    ["the same card twice", setupInput({ lis: [base.lis[0], base.lis[0]] })],
    ["no premise", setupInput({ premise: "   " })],
    ["a missing persona", setupInput({ protagonist: { ...base.protagonist, personaId: "persona-gone" } })],
    ["a missing card", setupInput({ lis: [base.lis[0], { source: "card", cardId: "card-gone", pronouns: HE }] })],
    [
      "a card without a name",
      setupInput({ lis: [base.lis[0], { source: "card", cardId: "card-nameless", pronouns: HE }] }),
    ],
    ["an unknown archetype", setupInput({ lis: [base.lis[0], { ...base.lis[2], archetype: "pirate" }] })],
    ["six traits", setupInput({ protagonist: { ...base.protagonist, traits: ["a", "b", "c", "d", "e", "f"] } })],
  ] as const) {
    const refused = await call("POST", "/runs", { body: { setup: input } });
    assert.equal(refused.status, 400, why);
    assert.equal(refused.body.code, "bad-request", why);
  }
  for (const input of [
    setupInput({ content: { ...base.content, heat: "fade" } }),
    setupInput({ content: { ...base.content, darkness: "dark" } }),
    setupInput({ images: { ...base.images, rating: "suggestive" } }),
  ]) {
    const refused = await call("POST", "/runs", { body: { setup: input } });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, "age-gate");
  }
  assert.deepEqual(rows(), before, "a refused setup writes nothing");

  const created = await call("POST", "/runs", { body: { setup: base, debugMode: false } });
  assert.equal(created.status, 200);
  const { run, view } = created.body;
  assert.equal(view.runKey, run);
  const runId = runIdOf(run);
  const written = rows().filter((id) => !before.includes(id));
  assert.equal(written.length, 6, "world, player, state and three units");
  assert.ok(written.every((id) => id.startsWith(`${runId}:`) && id.startsWith("otome-forge:")));

  assert.deepEqual(
    view.lis.map((li: { name: string; pronouns: unknown; source: string }) => [li.name, li.pronouns, li.source]),
    [
      ["Kai", HE, "card"],
      ["Vale", THEY, "card"],
      ["Kai", SHE, "archetype"],
    ],
    "the view says which LIs come from a card (only those show Card canon wins)",
  );
  const ids: string[] = view.lis.map((li: { id: string }) => li.id);
  assert.equal(new Set(ids).size, 3, "two LIs named Kai still get different ids");
  assert.equal(view.player.name, "Ava");
  assert.deepEqual(view.player.traits, ["curious"]);
  assert.equal(view.starlight, 2000);
  assert.equal(view.world.content.limits["non-consent"], "line", "the server enforces the content again");
  assert.deepEqual(view.world.connections, { narration: "conn-text" });
  assert.deepEqual(
    view.forge.steps.map((step: { id: string; state: string }) => [step.id, step.state]),
    [
      // #2570: a new story's forge writes the protagonist's bible first, then the world plan and the bibles.
      ["player-bible", "pending"],
      ["world-plan", "pending"],
      ...ids.map((id) => [`bible:${id}`, "pending"]),
      // With an image connection, and neither Ask before painting nor prompt review, each look paints by itself.
      ...ids.map((id) => [`paint:${id}`, "pending"]),
      ["paint:player", "pending"],
    ],
  );
  const archetype = (await store.readDoc(unitId(runId, ids[2]!), normalizeUnit))!;
  assert.equal(archetype.archetype, ARCHETYPE_IDS[0]);
  assert.equal(archetype.notes, "Speaks in riddles.", "the player's notes reach the bible prompt");
  assert.equal((await store.readDoc(unitId(runId, ids[0]!), normalizeUnit))?.cardId, "card-kai");
  const index = (await store.readDoc(INDEX_ID, normalizeIndex))!;
  assert.equal(index.activeRun, run);
  assert.deepEqual(index.runs.at(-1), {
    runKey: run,
    title: "",
    createdAt: index.runs.at(-1)!.createdAt,
    lastPlayedAt: index.runs.at(-1)!.createdAt,
  });
  // The forge started: with no model reply scripted, its first step fails and waits for Retry.
  await forgeSettled(runId);
  const after = await call("GET", "/runs/:run", { params: { run } });
  assert.equal(after.body.view.forge.steps[0].state, "failed");

  // No image connection, no paint steps; with the gate, NSFW Heat is allowed.
  await call("POST", "/age-gate", { body: { confirm: true } });
  const plain = await call("POST", "/runs", {
    body: {
      setup: setupInput({
        images: { ...base.images, connectionId: null },
        content: { ...base.content, heat: "explicit" },
      }),
    },
  });
  assert.equal(plain.status, 200);
  assert.ok(plain.body.view.forge.steps.every((step: { id: string }) => !step.id.startsWith("paint:")));
  assert.equal(plain.body.view.world.content.heat, "explicit");
  // Settings → Connections' three numbers are set at setup when asked (#2424), and left off otherwise.
  assert.deepEqual(
    [plain.body.view.world.dailyMessages, plain.body.view.world.groupSquabbles, plain.body.view.world.dateInvites],
    [undefined, undefined, undefined],
  );
  await forgeSettled(runIdOf(plain.body.run));
  const numbered = await call("POST", "/runs", {
    body: {
      setup: setupInput({
        images: { ...base.images, connectionId: null },
        dailyMessages: 3,
        groupSquabbles: 0,
        dateInvites: 2,
      } as never),
    },
  });
  assert.equal(numbered.status, 200, JSON.stringify(numbered.body));
  assert.deepEqual(
    [
      numbered.body.view.world.dailyMessages,
      numbered.body.view.world.groupSquabbles,
      numbered.body.view.world.dateInvites,
    ],
    [3, undefined, 2],
  );
  await forgeSettled(runIdOf(numbered.body.run));
  const tooMany = await call("POST", "/runs", { body: { setup: setupInput({ dateInvites: 8 } as never) } });
  assert.deepEqual([tooMany.status, tooMany.body.code], [400, "bad-request"]);

  // Ask before painting, or the Engine's prompt review, holds every look for the tap.
  for (const body of [
    { setup: setupInput({ images: { ...base.images, ask: true } }) },
    { setup: base, reviewImagePrompts: true },
  ]) {
    const held = await call("POST", "/runs", { body });
    assert.equal(held.status, 200);
    assert.deepEqual(
      held.body.view.forge.steps
        .filter((step: { id: string }) => step.id.startsWith("paint:"))
        .map((step: { state: string }) => step.state),
      ["waiting-consent", "waiting-consent", "waiting-consent", "waiting-consent"],
    );
    await forgeSettled(runIdOf(held.body.run));
  }
});

test("#2570: POST /runs makes a new protagonist from the quiz with no persona, and keeps kinks only under NSFW Heat", async () => {
  const { call, fake, store } = await setup();
  const rows = () => [...fake.rows.keys()].sort();
  const before = rows();
  const made = {
    source: "quiz",
    name: "  Wren  ",
    age: 31,
    pronouns: THEY,
    traits: ["wry"],
    goal: "Find the door.",
    quiz: { picks: { hurt: "quiet", fear: "spiders", nope: "say" }, statements: { social1: 5, social2: 0, made1: 3 } },
    sheet: { backstory: "  Grew up at sea. ", likes: "   " },
    kinks: "  KINKS-TEXT  ",
  };
  const plain = { images: { connectionId: null, rating: "sfw", ask: false, expressions: true } };
  const post = (protagonist: object, changes: Record<string, unknown> = {}) =>
    call("POST", "/runs", { body: { setup: setupInput({ ...plain, ...changes, protagonist }) } });
  for (const [why, protagonist] of [
    ["no name", { ...made, name: "   " }],
    ["a name too long", { ...made, name: "x".repeat(61) }],
    ["a minor", { ...made, age: 17 }],
    ["half an age", { ...made, age: 20.5 }],
    ["a backstory over its cap", { ...made, sheet: { backstory: "x".repeat(3001) } }],
    ["a sheet field over its cap", { ...made, sheet: { likes: "x".repeat(1001) } }],
    ["kinks over their cap", { ...made, kinks: "x".repeat(1001) }],
    ["no quiz", { ...made, quiz: undefined }],
    ["a picture that is no image", { ...made, avatar: "data:image/png;base64,bm90IGEgcGljdHVyZQ==" }],
    ["a source nobody has", { ...made, source: "dream" }],
  ] as const) {
    const refused = await post(protagonist);
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], why);
  }
  assert.deepEqual(rows(), before, "a refused setup writes nothing");

  // SFW Heat: no persona is read or needed, and the kinks typed are dropped before anything is stored.
  const created = await post(made);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { view } = created.body;
  assert.deepEqual(
    [view.player.name, view.player.personaId, view.player.origin, view.player.pronouns],
    ["Wren", "", "quiz", THEY],
  );
  assert.ok(!("creation" in view.player) && !("about" in view.player) && !("portrait" in view.player));
  assert.equal(view.forge.steps[0].id, "player-bible", "their bible is the forge's first step");
  const stored = async (run: string) => (await store.readDoc(playerId(runIdOf(run)), normalizePlayer))!;
  assert.deepEqual((await stored(created.body.run)).creation, {
    age: 31,
    quiz: { picks: { hurt: "quiet" }, statements: { social1: 5 } },
    sheet: { backstory: "Grew up at sea." },
  });
  assert.doesNotMatch(JSON.stringify([created.body, await stored(created.body.run)]), /KINKS-TEXT/u);
  await forgeSettled(runIdOf(created.body.run));
  // A persona protagonist under SFW Heat stores nothing for the bible call, kinks or not.
  const persona = await post({ ...setupInput().protagonist, source: "persona", kinks: "KINKS-TEXT" });
  assert.equal(persona.status, 200);
  assert.ok(!("creation" in (await stored(persona.body.run))) && !("origin" in (await stored(persona.body.run))));
  await forgeSettled(runIdOf(persona.body.run));

  // NSFW Heat (behind the 18+ gate): the kinks are kept for the bible call, for either kind of protagonist, and still
  // never shown.
  await call("POST", "/age-gate", { body: { confirm: true } });
  const heat = { content: { ...defaultContent(), heat: "explicit" } };
  for (const protagonist of [made, { ...setupInput().protagonist, kinks: made.kinks }]) {
    const adult = await post(protagonist, heat);
    assert.equal(adult.status, 200, JSON.stringify(adult.body));
    assert.equal((await stored(adult.body.run)).creation?.kinks, "KINKS-TEXT");
    assert.doesNotMatch(JSON.stringify(adult.body), /KINKS-TEXT/u);
    const read = await call("GET", "/runs/:run", { params: { run: adult.body.run } });
    assert.doesNotMatch(JSON.stringify(read.body), /KINKS-TEXT/u);
    await forgeSettled(runIdOf(adult.body.run));
  }
});

test("GET /runs/:run shows a forge step a restart left running as failed", async () => {
  const { call, store, run } = await setup();
  await store.mutateDoc(runDocTarget("world", worldId(runIdOf(RUN_KEY))), normalizeWorld, (world) => ({
    ...world,
    forge: { phase: "forging", steps: [{ id: "world-plan", state: "running" }] },
  }));
  const { body } = await call("GET", "/runs/:run", { params: run });
  assert.deepEqual(body.view.forge.steps, [{ id: "world-plan", state: "failed", error: "stopped" }]);
  assert.equal((await call("GET", "/runs/:run", { params: { run: "r-gone-stuvwx" } })).status, 404);
});

test("the 18+ gate is stored once with a timestamp", async () => {
  const { call, store } = await setup();
  assert.equal((await call("POST", "/age-gate", { body: { confirm: false } })).status, 400);
  assert.equal((await call("POST", "/age-gate")).status, 400, "it takes an explicit confirm");
  const first = await call("POST", "/age-gate", { body: { confirm: true, timeZone: "UTC", debugMode: false } });
  assert.equal(first.status, 200);
  assert.match(first.body.ageGate.confirmedAt, /^\d{4}-\d\d-\d\dT/);
  const again = await call("POST", "/age-gate", { body: { confirm: true } });
  assert.deepEqual(again.body, first.body, "confirming again keeps the first timestamp");
  assert.deepEqual((await store.readDoc(INDEX_ID, normalizeIndex))?.ageGate, first.body.ageGate);
});

test("settings: raising a gated setting needs the gate, lowering never does, and content is always enforced", async () => {
  const { call, world, run } = await setup();
  const content = (await world())!.content;
  const asked = (changes: object) => ({ params: run, body: { content: { ...content, ...changes } } });

  for (const raise of [
    asked({ heat: "fade" }),
    asked({ darkness: "dark", limits: LIMIT_DEFAULTS.dark }),
    { params: run, body: { images: { rating: "suggestive" } } },
  ]) {
    const refused = await call("POST", "/runs/:run/settings", raise);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, "age-gate");
  }
  assert.deepEqual((await world())!.content, content, "a refused raise writes nothing");

  // Lowering, or changing what the gate does not guard, never asks.
  const gentle = await call("POST", "/runs/:run/settings", {
    params: run,
    body: {
      content: { ...content, darkness: "gentle", limits: { ...LIMIT_DEFAULTS.gentle, "non-consent": "allow" } },
      language: " Polski ",
      connections: { narration: "conn-b", chat: "" },
      images: { connectionId: null, ask: true },
    },
  });
  assert.equal(gentle.status, 200);
  assert.equal(gentle.body.world.content.darkness, "gentle");
  assert.equal(gentle.body.world.content.limits["non-consent"], "line", "a limit that cannot apply stays a Line");
  assert.equal(gentle.body.world.language, "Polski");
  assert.deepEqual(gentle.body.world.connections, { narration: "conn-b" });
  assert.equal(gentle.body.world.images.connectionId, null);
  assert.equal(gentle.body.world.images.ask, true);
  assert.deepEqual(
    gentle.body.world.mystery,
    { question: "Who opened the gate?" },
    "the hidden story stays on the server",
  );
  assert.equal(gentle.body.world.web[0].secret, undefined);

  // With the gate: Dark romance and NSFW Heat are allowed, and non-consent may move only then.
  await call("POST", "/age-gate", { body: { confirm: true } });
  const dark = await call("POST", "/runs/:run/settings", {
    params: run,
    body: {
      content: {
        ...content,
        heat: "explicit",
        darkness: "dark",
        limits: { ...LIMIT_DEFAULTS.dark, "non-consent": "veil" },
      },
      images: { rating: "explicit" },
    },
  });
  assert.equal(dark.status, 200);
  assert.equal(dark.body.world.content.heat, "explicit");
  assert.equal(dark.body.world.content.limits["non-consent"], "veil");
  assert.equal(dark.body.world.images.rating, "explicit");
  const sfwDark = await call(
    "POST",
    "/runs/:run/settings",
    asked({ heat: "sfw", darkness: "dark", limits: { ...LIMIT_DEFAULTS.dark, "non-consent": "veil" } }),
  );
  assert.equal(sfwDark.body.world.content.limits["non-consent"], "line", "SFW Heat keeps non-consent a Line");
  assert.equal(sfwDark.body.world.content.limits["dubious-consent"], "line");

  // Bad input is a 400; an unknown run a 404 that creates nothing.
  assert.equal((await call("POST", "/runs/:run/settings", asked({ heat: "spicy" }))).status, 400);
  assert.equal(
    (await call("POST", "/runs/:run/settings", { params: run, body: { connections: { narration: "" } } })).status,
    400,
  );
  assert.equal(
    (await call("POST", "/runs/:run/settings", { params: { run: "r-empty-mnopqr" }, body: {} })).status,
    404,
  );
  assert.equal(await world("r-empty-mnopqr"), null);
  assert.equal((await call("POST", "/runs/:run/settings", { params: { run: "../index" }, body: {} })).status, 404);
});

test("settings: love interests who message you each day is 0 to 24, off by default, kept by other saves, its quota hidden", async () => {
  const { call, world, run, store } = await setup();
  assert.equal((await world())!.dailyMessages, undefined, "off by default");
  assert.equal((await call("GET", "/runs/:run", { params: run })).body.view.world.dailyMessages, undefined);
  for (const value of [24, 3]) {
    const saved = await call("POST", "/runs/:run/settings", { params: run, body: { dailyMessages: value } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.world.dailyMessages, value);
  }
  for (const bad of [25, -1, 1.5, "3", null]) {
    const refused = await call("POST", "/runs/:run/settings", { params: run, body: { dailyMessages: bad } });
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], String(bad));
  }
  assert.equal((await world())!.dailyMessages, 3);
  // Other saves keep it, and S/phone/daily.ts's quota stays on the server.
  await store.mutateDoc(runDocTarget("world", worldId(runIdOf(RUN_KEY))), normalizeWorld, (current) => ({
    ...current,
    phoneDaily: { days: { "2026-11-02": { attempts: 1, nextAt: 1 } }, last: { li: KAI, at } },
  }));
  const other = await call("POST", "/runs/:run/settings", {
    params: run,
    body: { language: "Deutsch", connections: { narration: "conn-b" } },
  });
  assert.equal(other.body.world.dailyMessages, 3);
  assert.equal(other.body.world.phoneDaily, undefined);
  assert.equal((await call("GET", "/runs/:run", { params: run })).body.view.world.phoneDaily, undefined);
  const off = await call("POST", "/runs/:run/settings", { params: run, body: { dailyMessages: 0 } });
  assert.equal(off.body.world.dailyMessages, 0);
  assert.equal((await world())!.phoneDaily!.days["2026-11-02"]!.attempts, 1, "turning it off keeps today's count");
});

test("settings: date invitations each week is 0 to 7, off by default, kept by other saves, its quota hidden", async () => {
  // #2424.
  const { call, world, run, store } = await setup();
  assert.equal((await world())!.dateInvites, undefined, "off by default");
  const saved = await call("POST", "/runs/:run/settings", { params: run, body: { dateInvites: 7 } });
  assert.deepEqual([saved.status, saved.body.world.dateInvites], [200, 7]);
  for (const bad of [8, -1, 0.5, "2"]) {
    const refused = await call("POST", "/runs/:run/settings", { params: run, body: { dateInvites: bad } });
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], String(bad));
  }
  await store.mutateDoc(runDocTarget("world", worldId(runIdOf(RUN_KEY))), normalizeWorld, (current) => ({
    ...current,
    inviteWeekly: { days: { "2026-11-02": { attempts: 1, nextAt: 1, wrote: [KAI] } }, last: { li: KAI, at } },
  }));
  const other = await call("POST", "/runs/:run/settings", { params: run, body: { dailyMessages: 2 } });
  assert.deepEqual([other.body.world.dateInvites, other.body.world.inviteWeekly], [7, undefined]);
  assert.equal((await call("GET", "/runs/:run", { params: run })).body.view.world.inviteWeekly, undefined);
  assert.equal((await world())!.inviteWeekly!.days["2026-11-02"]!.attempts, 1);
});

test("settings: the memory size is one of five, the default until saved, kept by other saves, and another one queues the upkeep (#2571)", async () => {
  const queued: string[] = [];
  // #2614: a lowered size's upkeep is the player's own request (`retry`, foreground admission), so it starts at once.
  const foreground: boolean[] = [];
  const memory = {
    async maintain({ runId, retry }: { runId: string; retry?: boolean }) {
      queued.push(runId);
      foreground.push(retry === true);
      return true;
    },
  } as unknown as RouteDeps["memory"];
  const { call, world, run } = await setup({ memory });
  const save = (memoryTokens: unknown) => call("POST", "/runs/:run/settings", { params: run, body: { memoryTokens } });
  assert.equal((await world())!.memoryTokens, undefined, "none saved: the default, 20,000");
  assert.equal((await call("GET", "/runs/:run", { params: run })).body.view.world.memoryTokens, undefined);
  // The five sizes, smallest first, each another one than the story had (the default first).
  // 2026-12-02 (#2571 review): a larger size queues the upkeep too. It owes no call, but clears a condensing that
  // failed at the smaller size, whose banner otherwise stayed until Retry or the next chapter.
  for (const [size, upkeeps] of [
    [10_000, 1],
    [15_000, 2],
    [20_000, 3],
    [25_000, 4],
    [30_000, 5],
  ] as const) {
    const saved = await save(size);
    assert.deepEqual([saved.status, saved.body.world.memoryTokens], [200, size], JSON.stringify(saved.body));
    assert.equal(queued.length, upkeeps, `after ${size}: one upkeep for each change`);
  }
  for (const bad of [5_000, 35_000, 12_500, 20_001, 20_000.5, 0, -10_000, "20000", null]) {
    const refused = await save(bad);
    assert.deepEqual([refused.status, refused.body.code], [400, "bad-request"], String(bad));
  }
  assert.equal((await world())!.memoryTokens, 30_000, "a refused size saves nothing");
  // Lowered: the upkeep is queued for this run, so a timeline past the new size is condensed without a new chapter.
  assert.equal((await save(20_000)).status, 200);
  assert.deepEqual(
    queued,
    Array.from({ length: 6 }, () => runIdOf(RUN_KEY)),
  );
  assert.deepEqual(foreground, [true, false, false, false, false, true], "only a lowered size's, at once");
  // The same size again, and any other save, keep it and queue nothing.
  assert.equal((await save(20_000)).status, 200);
  const other = await call("POST", "/runs/:run/settings", { params: run, body: { dailyMessages: 2 } });
  assert.equal(other.body.world.memoryTokens, 20_000);
  assert.equal(queued.length, 6);
  assert.equal((await call("GET", "/runs/:run", { params: run })).body.view.world.memoryTokens, 20_000);
});

test("revoking the gate drops every world to SFW, Angst at most and SFW images; changes after it lower without asking", async () => {
  const { call, world, run, store } = await setup();
  await call("POST", "/age-gate", { body: { confirm: true } });
  const content = (await world())!.content;
  for (const runKey of [RUN_KEY, OTHER_KEY]) {
    await call("POST", "/runs/:run/settings", {
      params: { run: runKey },
      body: {
        content: {
          ...content,
          heat: "explicit",
          darkness: "dark",
          limits: { ...LIMIT_DEFAULTS.dark, "non-consent": "allow" },
        },
        images: { rating: "suggestive" },
      },
    });
  }
  const revoked = await call("POST", "/age-gate/revoke");
  assert.deepEqual(revoked.body, { ageGate: null });
  assert.equal((await store.readDoc(INDEX_ID, normalizeIndex))?.ageGate, null);
  for (const runKey of [RUN_KEY, OTHER_KEY]) {
    const lowered = (await world(runKey))!;
    assert.equal(lowered.content.heat, "sfw");
    assert.equal(lowered.content.darkness, "angst");
    assert.equal(lowered.images.rating, "sfw");
    for (const id of ["non-consent", "dubious-consent", "violence-to-protagonist"] as const) {
      assert.equal(lowered.content.limits[id], "line", id);
    }
  }
  assert.equal(await world("r-empty-mnopqr"), null, "a run without a world gets none");

  // A world that is somehow still NSFW without the gate is lowered by any change, and the change never asks.
  await store.mutateDoc(runDocTarget("world", worldId(runIdOf(RUN_KEY))), normalizeWorld, (current) => ({
    ...current,
    content: { ...current.content, heat: "explicit" },
    images: { ...current.images, rating: "explicit" },
  }));
  const language = await call("POST", "/runs/:run/settings", { params: run, body: { language: "Deutsch" } });
  assert.equal(language.status, 200);
  assert.equal(language.body.world.content.heat, "sfw");
  assert.equal(language.body.world.images.rating, "sfw");
});

test("#2570: kinks waiting for a bible not written yet go when Heat drops to SFW, by a save or the revoked gate", async () => {
  const { call, world, store } = await setup();
  await call("POST", "/age-gate", { body: { confirm: true } });
  const content = (await world())!.content;
  // What POST /runs kept for the `player-bible` step, which failed and waits for Retry.
  const waiting = { sheet: { backstory: "Grew up at sea." }, kinks: "KINKS-TEXT" };
  const typed = (runKey: string) => store.readDoc(playerId(runIdOf(runKey)), normalizePlayer).then((p) => p!.creation);
  const keep = (runKey: string, creation: object) =>
    store.mutateDoc(runDocTarget("player", playerId(runIdOf(runKey))), normalizePlayer, (player) => ({
      ...player,
      creation,
    }));
  for (const runKey of [RUN_KEY, OTHER_KEY]) {
    await keep(runKey, waiting);
    const hot = await call("POST", "/runs/:run/settings", {
      params: { run: runKey },
      body: { content: { ...content, heat: "explicit" } },
    });
    assert.equal(hot.status, 200);
  }
  // A save that leaves Heat NSFW keeps them for the Retry.
  await call("POST", "/runs/:run/settings", { params: { run: RUN_KEY }, body: { language: "Deutsch" } });
  assert.deepEqual(await typed(RUN_KEY), waiting);
  // Heat lowered in Settings → Content: the kinks go, the rest of what was typed stays for the Retry.
  const lowered = await call("POST", "/runs/:run/settings", {
    params: { run: RUN_KEY },
    body: { content: { ...content, heat: "sfw" } },
  });
  assert.equal(lowered.status, 200);
  assert.deepEqual(await typed(RUN_KEY), { sheet: waiting.sheet });
  assert.deepEqual(await typed(OTHER_KEY), waiting, "another story keeps its own");
  // The 18+ gate revoked: every story lets them go, and one that had nothing else keeps nothing.
  await keep(RUN_KEY, { kinks: "KINKS-TEXT" });
  assert.equal((await call("POST", "/age-gate/revoke")).status, 200);
  assert.deepEqual(await typed(OTHER_KEY), { sheet: waiting.sheet });
  assert.equal(await typed(RUN_KEY), undefined);
});

test("a world that cannot be lowered on revoke never stops the rest; the revoke fails and lowers it when repeated", async () => {
  const { call, world, fake, logs } = await setup();
  await call("POST", "/age-gate", { body: { confirm: true } });
  const content = (await world())!.content;
  for (const runKey of [RUN_KEY, OTHER_KEY]) {
    await call("POST", "/runs/:run/settings", {
      params: { run: runKey },
      body: { content: { ...content, heat: "explicit" }, images: { rating: "suggestive" } },
    });
  }
  // The first world in the index loses every write attempt.
  for (let attempt = 0; attempt < 4; attempt += 1) fake.interfere(worldId(runIdOf(RUN_KEY)));
  const failed = await call("POST", "/age-gate/revoke");
  assert.equal(failed.status, 500, "the player is told, so they can revoke again");
  assert.equal((await world(OTHER_KEY))!.content.heat, "sfw", "the world after the failed one is still lowered");
  assert.equal((await world(OTHER_KEY))!.images.rating, "sfw");
  assert.equal((await world(RUN_KEY))!.content.heat, "explicit");
  assert.ok(
    logs.some((entry) => entry.level === "error" && entry.args.includes(RUN_KEY)),
    "the failed run is logged",
  );

  const again = await call("POST", "/age-gate/revoke");
  assert.equal(again.status, 200);
  assert.equal((await world(RUN_KEY))!.content.heat, "sfw");
  assert.equal((await world(RUN_KEY))!.images.rating, "sfw");
});

test("activate marks the run played and active; an unknown run is a 404", async () => {
  const { call, store } = await setup();
  const activated = await call("POST", "/runs/:run/activate", { params: { run: OTHER_KEY } });
  assert.equal(activated.body.index.activeRun, OTHER_KEY);
  assert.match(activated.body.index.runs[1].lastPlayedAt, /^\d{4}-/);
  assert.equal(activated.body.index.runs[0].lastPlayedAt, null);
  assert.equal((await call("POST", "/runs/:run/activate", { params: { run: "r-gone-stuvwx" } })).status, 404);
  assert.equal((await store.readDoc(INDEX_ID, normalizeIndex))?.activeRun, OTHER_KEY);
});

test("bibles: only behind the spoiler gate, validated on edit, and an edit is marked", async () => {
  const { call, store, run } = await setup();
  const kai = { ...run, li: KAI };
  assert.equal((await call("GET", "/runs/:run/lis/:li/bible", { params: kai })).status, 400, "no spoilers=1, no bible");
  const read = await call("GET", "/runs/:run/lis/:li/bible", {
    params: kai,
    query: { spoilers: "1", debugMode: "false" },
  });
  assert.deepEqual(read.body, { bible: bible() });
  assert.deepEqual(
    (await call("GET", "/runs/:run/lis/:li/bible", { params: { ...run, li: MIR }, query: { spoilers: "1" } })).body,
    { bible: null },
  );
  assert.equal(
    (
      await call("GET", "/runs/:run/lis/:li/bible", {
        params: { ...run, li: "li-nobody-zz99" },
        query: { spoilers: "1" },
      })
    ).status,
    404,
  );
  assert.equal(
    (await call("GET", "/runs/:run/lis/:li/bible", { params: { ...run, li: "kai" }, query: { spoilers: "1" } })).status,
    404,
  );

  for (const invalid of [
    bible({ age: 17 }),
    bible({ role: "Transfer student at the academy" }),
    bible({ role: "High school fencing champion" }),
    bible({ secrets: [{ id: "s", truth: "t", tells: [], revealAt: { stage: 2 } }] }),
    { ...bible(), mask: { presents: "x", tells: ["only one"] } },
  ]) {
    const refused = await call("POST", "/runs/:run/lis/:li/bible", { params: kai, body: { bible: invalid } });
    assert.equal(refused.status, 400, JSON.stringify(invalid).slice(0, 80));
    assert.equal(refused.body.code, "bad-request");
  }
  const row = { history: "a duel", stance: "rivals", debt: "a life" };
  const edited = bible({
    pronouns: { subject: "they", object: "them", possessive: "their" },
    want: "To be forgiven.",
    look: { identityLine: "scarred brow, grey eyes", outfitLine: "harbour-master's coat", presentation: "person" },
  });
  const saved = await call("POST", "/runs/:run/lis/:li/bible", {
    params: kai,
    body: { bible: { ...edited, web: { mireille: row } } },
  });
  assert.deepEqual(
    saved.body,
    { bible: { ...edited, web: { [MIR]: row } } },
    "a web row named for another LI moves to his id",
  );
  const unit = (await store.readDoc(unitId(runIdOf(RUN_KEY), KAI), normalizeUnit))!;
  assert.equal(unit.bibleEdited, true);
  assert.deepEqual(unit.pronouns, edited.pronouns, "his pronouns follow the bible");
  assert.deepEqual(
    [unit.identityLine, unit.outfitLine],
    [edited.look.identityLine, edited.look.outfitLine],
    "the next paint draws the edited look",
  );

  const unwritten = await call("POST", "/runs/:run/lis/:li/bible", {
    params: { ...run, li: MIR },
    body: { bible: edited },
  });
  assert.equal(unwritten.status, 409, "a bible still being written cannot be edited");
  assert.equal(
    (
      await call("POST", "/runs/:run/lis/:li/bible", {
        params: { ...run, li: "li-nobody-zz99" },
        body: { bible: edited },
      })
    ).status,
    404,
  );
  assert.equal(await store.readDoc(unitId(runIdOf(RUN_KEY), "li-nobody-zz99"), normalizeUnit), null, "nothing created");
});

test("a bible edit keeps no web row for a newcomer kept out of the cast after a failed arc plan", async () => {
  const { call, store, run } = await setup();
  // As a failed or cancelled arc plan leaves them (S/story/introduce.ts removeLoveInterest): a unit, not in state.lis.
  const wren = "li-wren-ef56";
  await store.mutateDoc(runDocTarget("unit", unitId(runIdOf(RUN_KEY), wren)), normalizeUnit, (unit) => ({
    ...unit,
    id: wren,
    name: "Wren",
    bible: bible(),
  }));
  const row = { history: "a duel", stance: "rivals", debt: "a life" };
  const saved = await call("POST", "/runs/:run/lis/:li/bible", {
    params: { ...run, li: KAI },
    body: { bible: { ...bible(), web: { [MIR]: row, [wren]: row, Wren: row } } },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.bible.web, { [MIR]: row }, "only rows for the cast, by id or by name");
});

test("accent: a hex colour, saved upper-case on the unit and shown in the run view", async () => {
  const { call, run } = await setup();
  const kai = { ...run, li: KAI };
  assert.equal(
    (await call("POST", "/runs/:run/lis/:li/accent", { params: kai, body: { accent: "rose" } })).status,
    400,
  );
  assert.deepEqual(
    (await call("POST", "/runs/:run/lis/:li/accent", { params: kai, body: { accent: "#a1b2c3" } })).body,
    { accent: "#A1B2C3" },
  );
  const view = await call("GET", "/runs/:run", { params: run });
  assert.equal(view.body.view.lis.find((li: { id: string }) => li.id === KAI).accent, "#A1B2C3");
  assert.equal(
    (
      await call("POST", "/runs/:run/lis/:li/accent", {
        params: { ...run, li: "li-nobody-zz99" },
        body: { accent: "#a1b2c3" },
      })
    ).status,
    404,
  );
});

test("delete: the typed title must match; then every document of the run and its gallery images go, and nothing else", async () => {
  const { call, fake, run, deleted, store } = await setup();
  const mine = (id: string) => id.startsWith(`${runIdOf(RUN_KEY)}:`);
  const before = [...fake.rows.keys()];
  assert.equal(before.filter(mine).length, 5);

  const wrong = await call("POST", "/runs/:run/delete", { params: run, body: { confirmTitle: "Moonlit" } });
  assert.equal(wrong.status, 400);
  assert.deepEqual([...fake.rows.keys()], before, "a wrong title removes nothing");

  const removed = await call("POST", "/runs/:run/delete", { params: run, body: { confirmTitle: " Moonlit Court " } });
  assert.equal(removed.status, 200);
  assert.deepEqual(
    removed.body.index.runs.map((entry: { runKey: string }) => entry.runKey),
    [OTHER_KEY, "r-empty-mnopqr"],
  );
  assert.equal(removed.body.index.activeRun, null, "the active run is cleared");
  assert.deepEqual([...fake.rows.keys()].filter(mine), []);
  assert.deepEqual(deleted.sort(), ["kai-1", "player-1"], "each gallery image once");
  assert.ok(fake.rows.has(worldId(runIdOf(OTHER_KEY))), "another run is untouched");
  assert.equal(fake.rows.get("index")?.packageId, "gacha-forge", "so is Gacha Forge's index");
  // A forge step that ends after the delete writes through updateDoc and cannot bring the run back.
  const late = await store.updateDoc(
    runDocTarget("unit", unitId(runIdOf(RUN_KEY), KAI)),
    normalizeUnit,
    (unit) => unit,
  );
  assert.equal(late, null);
  assert.deepEqual([...fake.rows.keys()].filter(mine), []);
  assert.equal(
    (await call("POST", "/runs/:run/delete", { params: run, body: { confirmTitle: "Moonlit Court" } })).status,
    404,
  );

  // When the gallery delete fails the documents still go, and the kept images are logged.
  const bare = await setup({ galleryWorks: false });
  assert.equal(
    (await bare.call("POST", "/runs/:run/delete", { params: bare.run, body: { confirmTitle: "Moonlit Court" } }))
      .status,
    200,
  );
  assert.deepEqual(
    bare.logs.filter((entry) => entry.level === "warn").map((entry) => entry.args),
    [[RUN_KEY, 2]],
  );
});

test("delete sweeps Tarot night's readings and deck, and the deck's painted cards (#2151)", async () => {
  const { call, fake, run, deleted, store } = await setup();
  const runId = runIdOf(RUN_KEY);
  const card = { state: "ready", at, url: "/api/global-gallery/file/card-1.png", ref: "global-gallery:card-1" };
  await store.mutateDoc(
    runDocTarget("deck", `${runId}:deck`),
    (data) => data,
    () => ({ version: 1, cards: { fool: { card: "fool", figure: "you", art: card } } }),
  );
  await store.mutateDoc(
    runDocTarget("tarot", `${runId}:tarot:tr-abc123-aaaaaa`),
    (data) => data,
    () => ({ id: "tr-abc123-aaaaaa" }),
  );
  const removed = await call("POST", "/runs/:run/delete", { params: run, body: { confirmTitle: "Moonlit Court" } });
  assert.equal(removed.status, 200);
  assert.deepEqual(
    [...fake.rows.keys()].filter((id) => id.startsWith(`${runId}:`)),
    [],
  );
  assert.deepEqual(deleted.sort(), ["card-1", "kai-1", "player-1"]);
});

for (const stop of ["a storage error", "a restart"]) {
  test(`delete: one that stops part-way (${stop}) has deleted the images it let go of, and the next delete finishes it`, async () => {
    const { call, fake, run, deleted } = await setup();
    const mine = (id: string) => id.startsWith(`${runIdOf(RUN_KEY)}:`);
    // It stops once while removing Kai's unit, after the world and the protagonist are gone. A restart is a remove that
    // never returns: nothing after it in that delete runs.
    const kai = unitId(runIdOf(RUN_KEY), KAI);
    const remove = fake.documents.remove;
    let failed = false;
    let stopped = () => {};
    const reached = new Promise<void>((resolve) => (stopped = resolve));
    fake.documents.remove = async (...args) => {
      if (args[1] === kai && !failed) {
        failed = true;
        stopped();
        if (stop === "a restart") return new Promise<never>(() => {});
        throw new Error("storage is down");
      }
      return remove(...args);
    };
    const confirm = { params: run, body: { confirmTitle: "Moonlit Court" } };
    const first = call("POST", "/runs/:run/delete", confirm);
    if (stop === "a storage error") assert.equal((await first).status, 500);
    else await reached;
    assert.deepEqual(deleted, ["player-1"], "the protagonist's portrait went with her; Kai's stays with his unit");
    assert.ok(fake.rows.has(kai));
    // Still listed, so the picker's delete (the same dialog, or after a restart) can finish it.
    const retry = await call("POST", "/runs/:run/delete", confirm);
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.deepEqual(
      retry.body.index.runs.map((entry: { runKey: string }) => entry.runKey),
      [OTHER_KEY, "r-empty-mnopqr"],
    );
    assert.deepEqual([...fake.rows.keys()].filter(mine), []);
    assert.deepEqual(deleted, ["player-1", "kai-1"]);
  });
}
