// Otome Hearth's setup: the forge job writes the world plan and one bible per love interest from the cards and
// archetypes; a bible must be an adult's with no school role (one repair turn, then the step fails and waits for
// Retry); paint steps wait for consent, paint once, and are never repainted after a failure; with neither Ask before
// painting nor prompt review a new world paints each look by itself and queues his faces, and someone new
// mid-story gets his paint step on the next read; a step left running by a restart is stored as failed; and every
// document the setup writes keeps the `otome-forge:` prefix. #2570: a new story's forge writes the protagonist's own
// bible first; a failed one holds the world plan and everything after it until its Retry, and a world from before it
// forges as it always did. #2925: a Bibles file is read strictly, and a story started from it writes no bible for its
// people, keeps their portraits as their looks and gives the world plan their bibles; its ties name people by their
// place in the file (a place nobody was taken from is never read as a name), a kept draft asks for the file again and
// keeps its choices when it comes back, a portrait from it is never painted over once images are on, and an
// alternate form from it is painted once his painted portrait is ready; an iPhone saves the file from the tap. Export
// Bibles saves each friend who has a bible too, which setup drops unread, and the largest cast fits in a file.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import type {
  Bible,
  ForgeStatus,
  Paint,
  RunView,
  SetupInput,
  Unit,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { ARCHETYPE_IDS } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/archetypes.ts";
import { OWN_BANNED_PHRASES_MAX } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/banned-phrases.ts";
import { bibleProblem } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bible.ts";
import {
  BIBLE_FILE_BYTES_MAX,
  BIBLE_FILE_FORMAT,
  BIBLE_FILE_VERSION,
  bibleFileKey,
  bibleFileProblem,
  makeBibleFile,
  portableBible,
  type BibleFile,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/bible-file.ts";
import { LIS_MAX } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/cast.ts";
import { PLAYER_AVATAR_MAX_BYTES } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/player-bible.ts";
import { altFormItemId } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/alternate-form.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  forgeIsWorking,
  forgePrerequisite,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/forge.ts";
import {
  SETUP_STEPS,
  dropMissingPicks,
  emptyDraft,
  isBlankDraft,
  loadDraft,
  readBibleQuiz,
  readDraft,
  saveDraft,
  savedConnections,
  setupAudioOf,
  stepProblem,
  toSetupInput,
  withContent,
  withImportedBibles,
  withoutImportedBibles,
  type DraftLi,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/screens/setup/draft.ts";
import type {
  ExpressionBeat,
  OtomeArt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/expressions.ts";
import type {
  ImageClient,
  PortraitRequest,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import {
  createImageClient,
  ImageProviderError,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import {
  paintSettled,
  paintView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import {
  bannedPhrasesRule,
  bibleMessages,
  lookPrompt,
  premiseMessages,
  worldPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  castOf,
  normalizeWorldPlan,
  WorldPlanSchema,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/cast.ts";
import {
  createHandle,
  type OtomeReply,
  type RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  INDEX_ID,
  INDEX_TARGET,
  itemId,
  playerId,
  quizId,
  runDocTarget,
  runIdOf,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { registerSetupRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/setup.ts";
import { normalizeIndex } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/index.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  BibleSchema,
  normalizeBible,
  normalizeUnit,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { checkBible } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/bible.ts";
import { WorldPlanSchema } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/cast.ts";
import {
  forgeSettled,
  initialForge,
  settleForge,
  startForge,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/setup/forge.ts";
import { removeLoveInterest } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/introduce.ts";
import { createOtomeStore } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import { normalizeQuiz } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/quiz.ts";
import {
  AGE_WORDS,
  createFakeDocuments,
  createFakeRuntime,
  fakePlayerBible,
  type FakeReply,
} from "./fixtures/otome-forge-fakes.ts";
import { friendBible } from "./fixtures/otome-forge-story.ts";

const at = "2026-10-28T10:00:00.000Z";
const HE = { subject: "he", object: "him", possessive: "his" };
const SHE = { subject: "she", object: "her", possessive: "her" };
const THEY = { subject: "they", object: "them", possessive: "their" };
const KAI = "li-kai-ab12";
const MIR = "li-mireille-cd34";
const SOL = "li-sol-ef56";

const KAI_CARD = {
  name: "Kai",
  description: "CARD-DESCRIPTION: Kai keeps the harbour's last lighthouse.",
  personality: "CARD-PERSONALITY: patient, proud, hates being thanked.",
  extensions: {
    backstory: "CARD-BACKSTORY: raised by smugglers.",
    appearance: "CARD-APPEARANCE: grey eyes, salt-white hair.",
  },
};

function bible(changes: Partial<Bible> = {}): Bible {
  const base = normalizeBible({})!;
  return {
    ...base,
    age: 29,
    pronouns: HE,
    birthday: "03-14",
    role: "Lighthouse keeper",
    mask: { presents: "Unbothered", tells: ["polishes clean glass", "counts the bells", "won't sit"] },
    secrets: [
      {
        id: "north-light",
        truth: "He let the north light go dark.",
        tells: ["flinches at the bell"],
        revealAt: { stage: 4 },
      },
    ],
    look: {
      identityLine: "grey eyes, salt-white hair, tall, lean",
      outfitLine: "oilskin coat, wool sweater",
      presentation: "man",
    },
    ...changes,
  };
}

const plan = {
  title: "The Lantern Court",
  setting: "A harbour city lit by lanterns that must never go out.",
  mystery: { question: "Who is putting out the lanterns?", truth: "The harbour master drowns the lights." },
  pieces: [
    { li: KAI, piece: "He saw the boat with no lights.", reasonToHide: "It carried his brother." },
    { li: "Mireille", piece: "She forged the harbour ledgers.", reasonToHide: "She owes the master her title." },
    { li: SOL, piece: "They heard the bells ring wrong.", reasonToHide: "Nobody believes a drunk." },
  ],
  web: [
    {
      a: KAI,
      b: MIR,
      history: "Rival heirs.",
      stance: "rivals",
      debt: "She saved his ship.",
      secret: "They were engaged.",
    },
    { a: MIR, b: KAI, history: "A duplicate pair.", stance: "allies", debt: "", secret: null },
    { a: SOL, b: "nobody", history: "Unknown.", stance: "uneasy", debt: "" },
  ],
  openingSituation: "The lanterns along the quay go dark one by one.",
};

type Seeded = Pick<Unit, "id" | "name" | "pronouns" | "source"> & Partial<Unit> & { notes?: string };

const CAST: Seeded[] = [
  { id: KAI, name: "Kai", pronouns: HE, source: "card", cardId: "card-kai" },
  { id: MIR, name: "Mireille", pronouns: SHE, source: "card", cardId: "card-mireille" },
  {
    id: SOL,
    name: "Sol",
    pronouns: THEY,
    source: "archetype",
    archetype: "laughing-stranger",
    notes: "Plays the accordion.",
  },
];

/** A fake image client counting paid paints; the first `failures` paints fail. */
function fakeImages(failures = 0) {
  const paid: PortraitRequest[] = [];
  const deleted: string[] = [];
  let failing = failures;
  const images: ImageClient = {
    async generatePortrait(request) {
      paid.push(request);
      if (failing > 0) {
        failing -= 1;
        throw new Error("engine /api/characters/avatar-generation -> 500: provider down");
      }
      return { url: `/api/global-gallery/file/look-${paid.length}.png`, id: `img${paid.length}` };
    },
    styleProfile: async () => ({ styleText: "", positiveTags: "", negativeTags: "" }),
    deleteGalleryImage: async (id) => (deleted.push(id), true),
    characterCard: async () => null,
    personaAvatar: async () => "",
    cardAvatarImage: async () => null,
  };
  return { images, paid, deleted };
}

/** What POST /runs writes: the index entry, world (with its forge steps), player, units and state. */
async function setup({
  runKey,
  cast = CAST,
  replies = [],
  imageConnection = null,
  auto = false,
  faces,
  failures = 0,
  persona = { name: "Ines", description: "A cartographer.", appearance: "" },
  playerBible = false,
}: {
  runKey: string;
  cast?: Seeded[];
  replies?: FakeReply[];
  imageConnection?: string | null;
  /** The paint steps start pending, as a new world's do with nothing holding them (POST /runs). */
  auto?: boolean;
  /** Each love interest whose faces are queued, by name (the art service's queueExpressions). */
  faces?: string[];
  failures?: number;
  persona?: { name: string; description: string; appearance: string };
  /** #2570: the forge has the `player-bible` step, as a story begun on 0.54.0 or later does (POST /runs). */
  playerBible?: boolean;
}) {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, logs, calls } = createFakeRuntime({
    documents: fake.documents,
    replies,
    characters: [
      { id: "card-kai", data: JSON.stringify(KAI_CARD) },
      { id: "card-mireille", data: JSON.stringify({ data: { name: "Mireille", description: "A duchess." } }) },
    ],
    personas: [{ id: "persona-ines", data: { id: "persona-ines", ...persona, imageAppearanceEnabled: "false" } }],
  });
  const { images, paid, deleted } = fakeImages(failures);
  const runId = runIdOf(runKey);
  await store.mutateDoc(INDEX_TARGET, normalizeIndex, (index) => ({
    ...index,
    runs: [{ runKey, title: "", createdAt: at, lastPlayedAt: null }],
    activeRun: runKey,
  }));
  await store.mutateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (world) => ({
    ...world,
    premise: "Someone is putting out the harbour's lanterns.",
    createdAt: at,
    images: { ...world.images, connectionId: imageConnection },
    connections: { narration: "conn-text" },
    forge: initialForge(
      cast.map((li) => li.id),
      imageConnection !== null,
      auto,
      { playerBible },
    ),
  }));
  await store.mutateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (player) => ({
    ...player,
    personaId: "persona-ines",
    name: "Ines",
    pronouns: SHE,
    traits: ["stubborn"],
    goal: "Find out why the lights die.",
  }));
  for (const li of cast) {
    await store.mutateDoc(runDocTarget("unit", unitId(runId, li.id)), normalizeUnit, (unit) => ({
      ...unit,
      ...li,
      createdAt: at,
    }));
  }
  await store.mutateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => ({
    ...state,
    lis: Object.fromEntries(cast.map((li) => [li.id, { points: 0, stage: 1 }])),
  }));

  // #2448: the forge asks for the high lane, so a love interest's faces paint right after his portrait.
  const art = {
    queueExpressions: (_runId: string, beat: ExpressionBeat, options: { lane?: string }) =>
      void faces?.push(
        ...beat.segments.map((segment) => `${(segment as { speaker: string }).speaker} (${options.lane ?? "low"})`),
      ),
  } as Pick<OtomeArt, "queueExpressions"> as OtomeArt;
  const deps = { runtime, store, handle: createHandle(runtime.logger), images, art };
  const call = routeHarness(deps);
  const post = (path: string, body: unknown) => call("POST", path, body, runKey);
  const get = (path: string, query: object = {}) => call("GET", path, query, runKey);
  const world = async () => (await store.readDoc(worldId(runId), normalizeWorld))!;
  const unit = async (li: string) => (await store.readDoc(unitId(runId, li), normalizeUnit))!;
  const player = async () => (await store.readDoc(playerId(runId), normalizePlayer))!;
  const step = async (id: string) => (await world()).forge.steps.find((candidate) => candidate.id === id);
  return { fake, store, runtime, logs, calls, deps, runId, post, get, world, unit, player, step, paid, deleted };
}

/** The run and setup route sets on one fake router; `call` answers like Fastify ({status, body}). */
function routeHarness(deps: Parameters<typeof registerSetupRoutes>[1]) {
  const routes = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
  };
  registerRunRoutes(router, deps);
  registerSetupRoutes(router, deps);
  return async (method: "GET" | "POST", path: string, body: unknown = {}, runKey?: string) => {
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
    const fields = { timeZone: "UTC", debugMode: true };
    const result = await handler(
      {
        method,
        url: path,
        body: method === "POST" ? { ...fields, ...(body as object) } : undefined,
        params: runKey ? { run: runKey } : {},
        query: method === "GET" ? { ...fields, ...(body as object) } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, unknown> };
  };
}

const text = (messages: CapabilityLanguageModelMessage[]) => messages.map((message) => message.content).join("\n");

test("bible checks: adults only, no school role (a university student is fine), a stage-4 secret; web keys and pronouns follow the cast", () => {
  const others = [{ id: MIR, name: "Mireille" }];
  assert.match(String(checkBible({ ...bible(), age: 17 })), /18 or older/);
  for (const role of [
    "high school teacher",
    "Schoolgirl spy",
    "a teen prodigy",
    "Pupil",
    "High school student",
    // #2735: a student is a school role unless the role says higher education.
    "Student of the tide academy",
    "sixth-form student",
    "Transfer student",
  ]) {
    assert.match(String(checkBible(bible({ role }))), /never a school role/, role);
  }
  // #2735: a university romance may have student love interests.
  for (const role of ["University student", "college student", "Graduate student in astronomy", "PhD student"]) {
    assert.equal(typeof checkBible(bible({ role })), "object", role);
  }
  assert.equal(typeof checkBible(bible({ role: "Harbour master's clerk" })), "object");
  // Mask tells count as the editor saves them: blank ones are not tells.
  assert.match(String(checkBible(bible({ mask: { presents: "", tells: ["", "  ", "\t"] } }))), /mask\.tells/);
  assert.match(String(checkBible(bible({ mask: { presents: "", tells: ["a", "", "b"] } }))), /mask\.tells/);
  assert.deepEqual(
    (checkBible(bible({ mask: { presents: "p", tells: [" a ", "", "b", "c"] } })) as Bible).mask,
    { presents: "p", tells: ["a", "b", "c"] },
    "a bible that passes keeps its tells trimmed and without blanks",
  );
  assert.match(
    String(checkBible(bible({ secrets: [{ id: "a", truth: "t", tells: [], revealAt: { stage: 2 } }] }))),
    /revealAt\.stage 4/,
  );
  const fixed = checkBible(
    bible({
      pronouns: THEY,
      web: {
        mireille: { history: "rivals", stance: "uneasy", debt: "" },
        [SOL]: { history: "not in this run", stance: "", debt: "" },
      },
      secrets: [
        { id: "same", truth: "a", tells: [], revealAt: { stage: 4 } },
        { id: "same", truth: "b", tells: [], revealAt: { stage: 5 } },
      ],
    }),
    { pronouns: HE, others },
  ) as Bible;
  assert.deepEqual(fixed.pronouns, HE);
  assert.deepEqual(Object.keys(fixed.web), [MIR]);
  assert.deepEqual(
    fixed.secrets.map((secret) => secret.id),
    ["same", "same-2"],
  );
});

test("the forge writes the world plan and every bible from the cards and archetypes, then the world is ready", async () => {
  const t = await setup({
    runKey: "r-forge-aaaaaa",
    replies: [
      `Here you go:\n${JSON.stringify(plan)}`,
      JSON.stringify(bible()),
      JSON.stringify(
        bible({ pronouns: SHE, look: { identityLine: "red hair", outfitLine: "gown", presentation: "woman" } }),
      ),
      JSON.stringify(
        bible({
          pronouns: THEY,
          look: { identityLine: "freckles", outfitLine: "patched coat", presentation: "person" },
        }),
      ),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: true });
  await forgeSettled(t.runId);

  const world = await t.world();
  assert.equal(world.forge.phase, "ready");
  assert.deepEqual(
    world.forge.steps.map((step) => `${step.id}:${step.state}`),
    ["world-plan:done", `bible:${KAI}:done`, `bible:${MIR}:done`, `bible:${SOL}:done`],
  );
  assert.equal(world.title, "The Lantern Court");
  assert.deepEqual(Object.keys(world.mystery.pieces).sort(), [KAI, MIR, SOL].sort(), "a piece named by name is kept");
  assert.deepEqual(
    world.web.map((row) => [row.a, row.b, row.secret ?? null]),
    [[KAI, MIR, "They were engaged."]],
    "duplicate pairs and unknown love interests are dropped",
  );
  const index = await t.store.readDoc(INDEX_ID, normalizeIndex);
  assert.equal(index?.runs[0].title, "The Lantern Court", "an untitled run takes the plan's title");

  const kai = await t.unit(KAI);
  assert.equal(kai.bible?.role, "Lighthouse keeper");
  assert.equal(kai.identityLine, "grey eyes, salt-white hair, tall, lean");
  assert.equal(kai.voiceGender, "male");
  assert.equal((await t.unit(MIR)).voiceGender, "female");
  assert.equal((await t.unit(SOL)).voiceGender, "");
  assert.deepEqual((await t.unit(SOL)).bible?.pronouns, THEY, "each bible carries the pronouns the player picked");

  // P2 and P3: the planner contract, the cards' canon (read fresh from the card), the archetype seed; no boundary.
  const [planCall, kaiCall, mirCall, solCall] = t.calls;
  assert.equal(t.calls.length, 4);
  for (const call of t.calls) {
    assert.equal(call.connectionId, "conn-text");
    assert.equal(call.options?.temperature, undefined, "the connection's own temperature, never one of Otome's");
    assert.match(text(call.messages), /CONTENT CONTRACT/);
    assert.ok(!text(call.messages).includes(forgeKnowledgeBoundary), "planners author the hidden truth");
  }
  for (const field of ["CARD-DESCRIPTION", "CARD-PERSONALITY", "CARD-BACKSTORY", "CARD-APPEARANCE"]) {
    assert.match(text(planCall.messages), new RegExp(field));
    assert.match(text(kaiCall.messages), new RegExp(field));
  }
  assert.match(text(planCall.messages), /CANONICAL CHARACTER CARD — current player-authored reference for Kai/);
  assert.match(text(planCall.messages), /A duchess\./, "a V2 card's nested fields are read");
  assert.match(text(planCall.messages), /Archetype: Laughing Stranger\. A charming drifter/);
  assert.match(text(kaiCall.messages), /never contradict it/);
  assert.match(text(kaiCall.messages), /Their piece of the mystery: He saw the boat with no lights\./);
  assert.match(text(mirCall.messages), /pronouns: exactly \{"subject":"she","object":"her","possessive":"her"\}/);
  assert.match(
    text(solCall.messages),
    /never a school role \(no pupil, schoolgirl, schoolboy, high school or teen\); a university student is fine\./,
  );
  assert.match(text(solCall.messages), /WRITING RULES/);
  // The world plan writes prose the player reads: the banned phrases, but not the love interests' writing rules.
  assert.match(text(planCall.messages), /Never use these overused phrases or patterns: .*something shifted/);
  assert.ok(!text(planCall.messages).includes("WRITING RULES"));

  // Prompt logging goes through debugOverride, labelled per step.
  const labels = t.logs.filter((entry) => entry.level === "debugOverride").map((entry) => entry.args[0]);
  assert.deepEqual(labels, ["world-plan", `bible/${KAI}`, `bible/${MIR}`, `bible/${SOL}`]);

  // Every document the setup wrote is Otome's; Gacha Forge's `index` is untouched.
  for (const [id, row] of t.fake.rows) {
    if (row.packageId === "gacha-forge") assert.equal(id, "index");
    else assert.ok(id.startsWith("otome-forge:"), id);
  }
});

test("once every bible is written, the personality quiz's answers are queued as one background call (#2174)", async () => {
  const t = await setup({
    runKey: "r-forgequiz-aaaaaa",
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(
        bible({ pronouns: SHE, look: { identityLine: "red hair", outfitLine: "gown", presentation: "woman" } }),
      ),
      JSON.stringify(
        bible({ pronouns: THEY, look: { identityLine: "freckles", outfitLine: "coat", presentation: "person" } }),
      ),
    ],
  });
  const background = createBackgroundQueue(t.runtime);
  startForge({ ...t.deps, background }, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  assert.equal((await t.world()).forge.phase, "ready", "the story never waits for the quiz");
  for (let round = 0; round < 200 && t.calls.length < 5; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  for (let round = 0; round < 50; round += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(t.calls.length, 5, "the world, three bibles, then the quiz's answers");
  const quizCall = t.calls[4]!;
  assert.match(quizCall.messages[0]!.content, /^You answer a personality quiz/u);
  for (const name of ["Kai", "Mireille", "Sol"])
    assert.match(quizCall.messages[1]!.content, new RegExp(`\n${name} \\(`, "u"));
  const quiz = (await t.store.readDoc(quizId(t.runId), normalizeQuiz)) ?? normalizeQuiz(undefined);
  assert.deepEqual(quiz.scores.p01, { [KAI]: 3, [MIR]: 3, [SOL]: 3 }, "the fake's answers (fakeQuizReply)");
  assert.equal(Object.keys(quiz.scores).length, 68, "every statement an SFW story shows");
});

test("a bible under 18 or in a school role gets one repair turn, then fails its step until Retry", async () => {
  const t = await setup({
    runKey: "r-repair-bbbbbb",
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible({ role: "Schoolgirl at the tide academy" })),
      JSON.stringify(bible()),
      JSON.stringify(bible({ age: 16 })),
      JSON.stringify(bible({ role: "Pupil of the old keeper" })),
      JSON.stringify(bible({ pronouns: THEY })),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: true });
  await forgeSettled(t.runId);

  assert.equal((await t.step(`bible:${KAI}`))?.state, "done", "the repair turn fixed the school role");
  const repair = t.calls[2].messages;
  assert.equal(repair.at(-2)?.role, "assistant");
  assert.match(repair.at(-1)?.content ?? "", /did not match the required format: role must be an adult role/);
  assert.deepEqual(await t.step(`bible:${MIR}`), { id: `bible:${MIR}`, state: "failed", error: "bad-format" });
  assert.equal((await t.unit(MIR)).bible, null);
  assert.equal((await t.step(`bible:${SOL}`))?.state, "done", "one failed bible does not hold the others back");
  assert.equal((await t.world()).forge.phase, "forging");
  assert.equal(t.calls.length, 6, "never retried by itself");

  // A step that has not failed cannot be retried; a failed one runs again from its tap.
  const notFailed = await t.post("/runs/:run/forge/retry", { step: `bible:${KAI}` });
  assert.equal(notFailed.status, 409);
  assert.equal(notFailed.body.code, "conflict");
  assert.equal((await t.post("/runs/:run/forge/retry", { step: "bible:li-nobody-zz99" })).status, 404);
  t.calls.length = 0;
  const retried = await t.post("/runs/:run/forge/retry", { step: `bible:${MIR}` });
  assert.equal((retried.body.forge as ForgeStatus).steps.find((step) => step.id === `bible:${MIR}`)?.state, "pending");
  // The model call for the retry needs one more reply.
  await forgeSettled(t.runId).catch(() => undefined);
  assert.equal((await t.step(`bible:${MIR}`))?.state, "failed", "the fake model had no reply left");
  // #2594: what the model call threw is the provider's failure, kept with its reason for the progress screen, on the
  // Story connection the bibles fall back to.
  assert.deepEqual((await t.step(`bible:${MIR}`))?.provider, {
    job: "narration",
    connectionId: "conn-text",
    reason: "The Otome Forge fake model has no scripted reply left",
  });
  assert.equal((await t.step(`bible:${MIR}`))?.error, "provider");
});

test("a retried bible runs once more and the world becomes ready", async () => {
  const t = await setup({
    runKey: "r-retry-cccccc",
    cast: CAST.slice(0, 2),
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      "not json",
      "still not json",
      JSON.stringify(bible({ pronouns: SHE })),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  assert.equal((await t.step(`bible:${MIR}`))?.error, "bad-format");
  await t.post("/runs/:run/forge/retry", { step: `bible:${MIR}` });
  await forgeSettled(t.runId);
  assert.equal((await t.step(`bible:${MIR}`))?.state, "done");
  assert.equal((await t.world()).forge.phase, "ready");
  assert.equal(t.calls.length, 5);
});

test("paint steps wait for consent, paint once, and a failed paint is repainted only by its Retry", async () => {
  const t = await setup({
    runKey: "r-paint-dddddd",
    cast: CAST.slice(0, 2),
    imageConnection: "conn-image",
    failures: 1,
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(
        bible({ pronouns: SHE, look: { identityLine: "red hair", outfitLine: "gown", presentation: "woman" } }),
      ),
      JSON.stringify({ identityLine: "dark curls, brown skin, ink-stained fingers", outfitLine: "travel coat" }),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  const world = await t.world();
  assert.equal(world.forge.phase, "ready", "painting is not part of the text steps");
  assert.deepEqual(
    world.forge.steps.filter((step) => step.id.startsWith("paint:")).map((step) => [step.id, step.state, step.paid]),
    [
      [`paint:${KAI}`, "waiting-consent", true],
      [`paint:${MIR}`, "waiting-consent", true],
      ["paint:player", "waiting-consent", true],
    ],
  );
  assert.equal(t.paid.length, 0, "nothing is painted without a tap");

  const consent = await t.post("/runs/:run/forge/consent", { steps: [`paint:${KAI}`, "paint:player"] });
  assert.equal(consent.status, 200);
  await forgeSettled(t.runId);
  assert.equal(t.paid.length, 2);
  assert.deepEqual(await t.step(`paint:${KAI}`), { id: `paint:${KAI}`, state: "failed", paid: true, error: "failed" });
  const kaiArt = (await t.unit(KAI)).art as Paint;
  assert.equal(kaiArt.state, "failed");
  assert.match(kaiArt.error ?? "", /provider down/);
  assert.equal((await t.step("paint:player"))?.state, "done");
  const player = await t.player();
  assert.equal(player.look.identityLine, "", "an empty current Appearance invents no description");
  assert.equal(t.calls.length, 3, "painting the persona adds no P4 model call");
  assert.equal(player.portrait, "/api/global-gallery/file/look-2.png");
  assert.equal(player.portraitRef, "global-gallery:img2");
  assert.deepEqual(t.paid[1].unit, { kind: "character", personaId: "persona-ines" });
  assert.match(
    t.paid[1].prompt,
    /full body, standing, neutral pose, plain flat solid chroma green #00FF00 background.*safe for work/,
  );
  assert.doesNotMatch(t.paid[1].prompt, /dark curls|brown skin|ink-stained fingers|travel coat/);
  assert.match(t.paid[1].prompt, /adult person/);

  // The look prompt: identity, outfit, framing, the SFW rating and "adult man"; negatives keep the rating's words.
  const kaiPaint = t.paid[0];
  assert.equal(kaiPaint.connectionId, "conn-image");
  assert.deepEqual([kaiPaint.width, kaiPaint.height], [832, 1216]);
  assert.match(kaiPaint.prompt, /^grey eyes, salt-white hair, tall, lean, oilskin coat, wool sweater, full body/);
  assert.match(kaiPaint.prompt, /safe for work, fully clothed, adult man/);
  assert.doesNotMatch(kaiPaint.prompt, /\bno\b|nudity/, "what the rating forbids is only in the negative prompt");
  assert.doesNotMatch(kaiPaint.negativePrompt, AGE_WORDS, "#2739: no negative names an age");
  assert.match(kaiPaint.negativePrompt, /nudity/);
  assert.deepEqual(kaiPaint.unit, { kind: "character", cardId: "card-kai", outfits: [] });

  // Another tap on consent, or settling, never repaints the failed look.
  await t.post("/runs/:run/forge/consent", { steps: [`paint:${KAI}`] });
  await forgeSettled(t.runId);
  await settleForge(t.deps, t.runId);
  assert.equal(t.paid.length, 2);
  assert.equal((await t.step(`paint:${KAI}`))?.state, "failed");

  // Retry is the tap that paints it again.
  await t.post("/runs/:run/forge/retry", { step: `paint:${KAI}` });
  await forgeSettled(t.runId);
  assert.equal(t.paid.length, 3);
  assert.equal((await t.step(`paint:${KAI}`))?.state, "done");
  assert.equal((await t.unit(KAI)).portraitRef, "global-gallery:img3");

  // The review dialog's route: an edited prompt keeps the rating and adult tags, and its step follows.
  const prompt = await t.post("/runs/:run/art/prompt", { target: { kind: "look", owner: `li:${MIR}` } });
  assert.match(String(prompt.body.prompt), /^red hair, gown, full body/);
  assert.match(String(prompt.body.prompt), /adult woman/);
  const edited = await t.post("/runs/:run/art/paint", {
    target: { kind: "look", owner: `li:${MIR}` },
    prompt: "oil painting, red hair, ball gown",
    negativePrompt: "blurry",
  });
  // Answered once its record is pending; the paint goes on in the background.
  assert.equal((edited.body.paint as Paint).state, "pending");
  await paintSettled(t.runId, `li:${MIR}`);
  assert.equal((await t.unit(MIR)).art?.state, "ready");
  assert.equal(t.paid[3].prompt, "oil painting, red hair, ball gown, safe for work, fully clothed, adult woman");
  assert.equal(t.paid[3].negativePrompt, "blurry, nudity, nsfw, sexual content, lingerie");
  assert.equal((await t.step(`paint:${MIR}`))?.state, "done");

  // A repaint keeps the old look until the new one is saved, then deletes the old gallery image.
  const repaint = await t.post("/runs/:run/art/paint", { target: { kind: "look", owner: `li:${KAI}` } });
  assert.equal((repaint.body.paint as Paint).state, "pending");
  await paintSettled(t.runId, `li:${KAI}`);
  assert.equal((await t.unit(KAI)).art?.ref, "global-gallery:img5");
  assert.deepEqual(t.deleted, ["img3"]);
  assert.equal((await t.post("/runs/:run/art/paint", { target: { kind: "look", owner: "li:bad id" } })).status, 400);
});

test("#2594: a look the image connection refused names it and the provider's reason on its step and paint; a refused repaint keeps the old look", async () => {
  const t = await setup({
    runKey: "r-refuse-aaaaaa",
    cast: CAST.slice(0, 2),
    imageConnection: "conn-image",
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(
        bible({ pronouns: SHE, look: { identityLine: "red hair", outfitLine: "gown", presentation: "woman" } }),
      ),
    ],
  });
  // The Engine's image route answers a provider's refusal with 500 {error: <the provider's message>}.
  const said = "Insufficient credits for this request.\nRequest id: req_123";
  const paint = t.deps.images.generatePortrait;
  let refusing = true;
  t.deps.images.generatePortrait = async (request) => {
    if (!refusing) return paint(request);
    t.paid.push(request);
    throw new ImageProviderError(new Error(`engine /api/characters/avatar-generation -> 500: ${said}`), 500, said);
  };
  const provider = { job: "image", connectionId: "conn-image", reason: "Insufficient credits for this request." };
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  await t.post("/runs/:run/forge/consent", { steps: [`paint:${KAI}`] });
  await forgeSettled(t.runId);
  assert.equal(t.paid.length, 1);
  assert.deepEqual(await t.step(`paint:${KAI}`), {
    id: `paint:${KAI}`,
    state: "failed",
    paid: true,
    error: "provider",
    provider,
  });
  const refused = (await t.unit(KAI)).art as Paint;
  assert.equal(refused.state, "failed");
  assert.deepEqual(refused.provider, provider, "the paint record keeps them too, through its schema");
  assert.match(refused.error ?? "", /avatar-generation -> 500: Insufficient credits/);

  // Retry paints it; the step drops the refusal.
  refusing = false;
  await t.post("/runs/:run/forge/retry", { step: `paint:${KAI}` });
  await forgeSettled(t.runId);
  assert.deepEqual(await t.step(`paint:${KAI}`), { id: `paint:${KAI}`, state: "done", paid: true });
  const painted = await t.unit(KAI);
  assert.equal(painted.art?.provider, undefined);
  assert.equal(painted.portraitRef, "global-gallery:img2");

  // A refused repaint keeps the old look, and says why on both.
  refusing = true;
  const repaint = await t.post("/runs/:run/art/paint", { target: { kind: "look", owner: `li:${KAI}` } });
  assert.equal((repaint.body.paint as Paint).state, "pending");
  await paintSettled(t.runId, `li:${KAI}`);
  const kept = await t.unit(KAI);
  assert.deepEqual([kept.portrait, kept.portraitRef], [painted.portrait, painted.portraitRef]);
  assert.equal(kept.art?.state, "failed");
  assert.deepEqual(kept.art?.provider, provider);
  assert.deepEqual(await t.step(`paint:${KAI}`), {
    id: `paint:${KAI}`,
    state: "failed",
    paid: true,
    error: "provider",
    provider,
  });
  assert.deepEqual(t.deleted, [], "the old look's gallery image stays");
});

test("with neither Ask before painting nor prompt review, each look paints by itself once written, then his faces queue", async () => {
  const faces: string[] = [];
  const t = await setup({
    runKey: "r-autopaint-aaaaaa",
    cast: CAST.slice(0, 2),
    imageConnection: "conn-image",
    auto: true,
    faces,
    failures: 1,
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(
        bible({ pronouns: SHE, look: { identityLine: "red hair", outfitLine: "gown", presentation: "woman" } }),
      ),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  const world = await t.world();
  assert.equal(world.forge.phase, "ready");
  assert.deepEqual(
    world.forge.steps.filter((step) => step.id.startsWith("paint:")).map((step) => [step.id, step.state]),
    [
      [`paint:${KAI}`, "failed"],
      [`paint:${MIR}`, "done"],
      ["paint:player", "done"],
    ],
  );
  assert.equal(t.paid.length, 3, "each look once; his failed one waits for Retry");
  assert.deepEqual(
    faces,
    ["Mireille (high)"],
    "faces for a love interest's painted look only, never the protagonist's, right after it (#2448)",
  );
  await settleForge(t.deps, t.runId);
  assert.equal(t.paid.length, 3);
});

test("someone new mid-story gets his steps on the next read: painting by itself, held for the tap, or none", async () => {
  const newcomer = {
    ...CAST[2]!,
    bible: normalizeBible(
      bible({ look: { identityLine: "sun-dark skin", outfitLine: "patched coat", presentation: "man" } }),
    ),
  };
  for (const [why, runKey, images, review, expected] of [
    ["by itself", "r-newauto-aaaaaa", { connectionId: "conn-image", ask: false }, false, ["done", 1, ["Sol (high)"]]],
    [
      "Ask before painting",
      "r-newask-aaaaaa",
      { connectionId: "conn-image", ask: true },
      false,
      ["waiting-consent", 0, []],
    ],
    [
      "prompt review",
      "r-newreview-aaaaaa",
      { connectionId: "conn-image", ask: false },
      true,
      ["waiting-consent", 0, []],
    ],
    ["no image connection", "r-newnoimg-aaaaaa", { connectionId: null, ask: false }, false, [undefined, 0, []]],
  ] as const) {
    const faces: string[] = [];
    const t = await setup({
      runKey,
      cast: CAST.slice(0, 2),
      imageConnection: images.connectionId,
      faces,
    });
    // The cast was forged long ago; its looks still wait for the tap.
    const cast = [
      { id: "world-plan", state: "done" as const },
      ...[KAI, MIR].map((li) => ({ id: `bible:${li}`, state: "done" as const })),
      ...(images.connectionId
        ? [`paint:${KAI}`, `paint:${MIR}`, "paint:player"].map((id) => ({
            id,
            state: "waiting-consent" as const,
            paid: true,
          }))
        : []),
    ];
    await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      images: { ...world.images, ...images },
      forge: { phase: "ready", steps: cast },
    }));
    await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, SOL)), normalizeUnit, (unit) => ({
      ...unit,
      ...newcomer,
      createdAt: at,
    }));
    await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      lis: { ...state.lis, [SOL]: { points: 0, stage: 1 } },
    }));
    const read = await t.get("/runs/:run", review ? { reviewImagePrompts: true } : {});
    assert.equal(read.status, 200, `${why}: ${JSON.stringify(read.body)}`);
    await forgeSettled(t.runId);
    await t.get("/runs/:run");
    const [paint, paid, queued] = expected;
    const steps = (await t.world()).forge.steps;
    assert.deepEqual(steps.slice(0, cast.length), cast, `${why}: the cast's own steps are left as they were`);
    assert.deepEqual(
      steps.slice(cast.length).map((step) => [step.id, step.state]),
      [[`bible:${SOL}`, "done"], ...(paint ? [[`paint:${SOL}`, paint]] : [])],
      `${why}: his steps, once`,
    );
    assert.equal((await t.world()).forge.phase, "ready", why);
    assert.equal(t.paid.length, paid, why);
    assert.deepEqual(faces, queued, why);
    // An arc plan that fails takes him back out of the cast, and Your cast with him.
    await removeLoveInterest(t.deps, t.runId, SOL);
    assert.deepEqual((await t.world()).forge.steps, cast, why);
  }
});

test("without an image connection there are no paint steps, and consent is refused", async () => {
  const t = await setup({ runKey: "r-noimg-eeeeee", cast: CAST.slice(0, 2), replies: [JSON.stringify(plan)] });
  assert.ok(!(await t.world()).forge.steps.some((step) => step.id.startsWith("paint:")));
  const refused = await t.post("/runs/:run/forge/consent", { steps: ["paint:player"] });
  assert.equal(refused.status, 503);
  assert.equal(refused.body.code, "no-connection");
  assert.equal((await t.post("/runs/:run/forge/consent", { steps: ["world-plan"] })).status, 400);
  assert.equal(t.paid.length, 0);
});

test("after a restart, a step left running (or queued with no job) is stored as failed and offers Retry", async () => {
  const t = await setup({ runKey: "r-stale-ffffff", cast: CAST.slice(0, 2), imageConnection: "conn-image" });
  const runId = t.runId;
  await t.store.mutateDoc(runDocTarget("world", worldId(runId)), normalizeWorld, (world) => ({
    ...world,
    forge: {
      phase: "forging",
      steps: [
        { id: "world-plan", state: "done" },
        { id: `bible:${KAI}`, state: "running" },
        { id: `bible:${MIR}`, state: "pending" },
        { id: `paint:${KAI}`, state: "running", paid: true },
        { id: `paint:${MIR}`, state: "pending", paid: true },
        { id: "paint:player", state: "waiting-consent", paid: true },
      ],
    },
  }));
  await t.store.mutateDoc(runDocTarget("unit", unitId(runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    bible: bible(),
    art: { state: "pending", at },
  }));

  const settled = await settleForge(t.deps, runId);
  assert.deepEqual(
    settled?.forge.steps.map((step) => [step.id, step.state, step.error ?? null]),
    [
      ["world-plan", "done", null],
      [`bible:${KAI}`, "failed", "stopped"],
      [`bible:${MIR}`, "failed", "stopped"],
      [`paint:${KAI}`, "failed", "stopped"],
      [`paint:${MIR}`, "pending", null],
      ["paint:player", "waiting-consent", null],
    ],
    "a consented paint whose bible is not written yet keeps waiting for it",
  );
  assert.deepEqual(
    (await t.world()).forge.steps.map((step) => step.state),
    settled?.forge.steps.map((step) => step.state),
    "stored, not only shown",
  );
  assert.equal(paintView(runId, `li:${KAI}`, (await t.unit(KAI)).art)?.state, "stopped");
  // The run view applies it: the protagonist's paint left pending reads as stopped, and stays pending in storage.
  await t.store.mutateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (player) => ({
    ...player,
    art: { state: "pending", at },
  }));
  const view = (await t.get("/runs/:run")).body.view as RunView;
  assert.equal(view.player.art?.state, "stopped");
  assert.equal((await t.player()).art?.state, "pending");
  assert.equal(t.paid.length, 0);
});

test("premise suggestions use the connection the player picked, in their language", async () => {
  const t = await setup({
    runKey: "r-premis-gggggg",
    replies: [JSON.stringify({ premise: "  Latarnie gasną jedna po drugiej.  " }), new Error("No credit left")],
  });
  const suggested = await t.post("/premise/suggest", { language: "Polski", connectionId: "conn-picked" });
  assert.deepEqual(suggested.body, { premise: "Latarnie gasną jedna po drugiej." });
  assert.equal(t.calls[0].connectionId, "conn-picked");
  assert.equal(t.calls[0].options?.temperature, undefined);
  assert.equal(t.calls[0].options?.maxTokens, 4096, "GF's floor and headroom, within the connection's cap");
  assert.match(text(t.calls[0].messages), /written in Polski/);
  assert.match(text(t.calls[0].messages), /No real people/);
  assert.match(text(t.calls[0].messages), /Never use these overused phrases or patterns: .*something shifted/);
  assert.ok(!text(t.calls[0].messages).includes(forgeKnowledgeBoundary), "a premise writes no story");
  assert.equal((await t.post("/premise/suggest", { language: "Polski" })).status, 400);
  // #2594: a refusal names the Settings slot the wizard took the connection from (Story, with Planning left as Story's).
  const refused = await t.post("/premise/suggest", {
    language: "Polski",
    connectionId: "conn-picked",
    job: "narration",
  });
  assert.deepEqual(refused.body.provider, { job: "narration", connectionId: "conn-picked", reason: "No credit left" });
});

test("the loopback image client sends debugMode, the prompt override and the card's avatar, then keeps the image", async () => {
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    requests.push({ url: path, method: init?.method ?? "GET", body: init?.body });
    const json = (value: unknown) =>
      new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (path === "/api/characters/card-kai") return json({ id: "card-kai", avatarPath: "/api/avatars/file/kai.png" });
    if (path === "/api/avatars/file/kai.png") return new Response(png, { headers: { "content-type": "image/png" } });
    if (path === "/api/characters/avatar-generation") {
      return json({ image: `data:image/webp;base64,${Buffer.from("look").toString("base64")}`, prompt: "sent" });
    }
    if (path === "/api/global-gallery/upload") return json({ id: "g1", url: "/api/global-gallery/file/g1.webp" });
    return new Response(JSON.stringify({ error: "no" }), { status: 404 });
  }) as typeof globalThis.fetch;
  const client = createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch });
  const painted = await client.generatePortrait({
    connectionId: "conn-image",
    name: "Kai",
    unit: { kind: "character", cardId: "card-kai" },
    prompt: "grey eyes, full body",
    negativePrompt: "child",
    width: 832,
    height: 1216,
    debugMode: true,
  });
  assert.deepEqual(painted, { id: "g1", url: "/api/global-gallery/file/g1.webp" });
  const generation = requests.find((request) => request.url === "/api/characters/avatar-generation");
  const body = JSON.parse(String(generation?.body));
  assert.equal(body.debugMode, true, "the Engine logs the avatar prompt in debug mode");
  assert.deepEqual(body.promptOverrides, [
    { id: "avatar:kai", prompt: "grey eyes, full body", negativePrompt: "child" },
  ]);
  assert.deepEqual(body.referenceImages, [`data:image/png;base64,${png.toString("base64")}`]);
  assert.deepEqual([body.width, body.height, body.connectionId], [832, 1216, "conn-image"]);
  const upload = requests.find((request) => request.url === "/api/global-gallery/upload");
  assert.ok(upload?.body instanceof FormData);
  assert.equal((upload.body as FormData).get("prompt"), "grey eyes, full body");
  assert.equal(((upload.body as FormData).get("file") as File).name, "kai.webp");

  const noImage = (async () =>
    new Response(JSON.stringify({ image: "not an image" }), {
      headers: { "content-type": "application/json" },
    })) as typeof globalThis.fetch;
  await assert.rejects(
    createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch: noImage }).generatePortrait({
      connectionId: "conn-image",
      name: "Nobody",
      unit: { kind: "character" },
      prompt: "p",
      negativePrompt: "",
      width: 832,
      height: 1216,
      debugMode: false,
    }),
    /engine returned no usable image/,
  );
});

test("#2594: the loopback client tells the image connection's refusal from a request that got no answer", async () => {
  const said = "Your credit balance is too low.";
  const portrait = (fetch: typeof globalThis.fetch) =>
    createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch }).generatePortrait({
      connectionId: "conn-image",
      name: "Nobody",
      unit: { kind: "character" },
      prompt: "p",
      negativePrompt: "",
      width: 832,
      height: 1216,
      debugMode: false,
    });
  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  const refusing = (async (url: string | URL) =>
    String(url).endsWith("/api/characters/avatar-generation")
      ? json({ error: said }, 500)
      : json({ error: "no" }, 404)) as typeof globalThis.fetch;
  await assert.rejects(portrait(refusing), (error: unknown) => {
    assert.ok(error instanceof ImageProviderError);
    assert.equal(error.status, 500);
    assert.equal(error.reason, said);
    assert.equal(error.message, `engine /api/characters/avatar-generation -> 500: ${said}`);
    return true;
  });
  // No answer at all, the route's own 400 (a connection it can't find), or the gallery refusing the image once it is
  // painted, is not the image connection's refusal.
  const missing = (async () =>
    json({ error: "Image generation connection not found or could not be decrypted" }, 400)) as typeof globalThis.fetch;
  await assert.rejects(portrait(missing), (error: unknown) => !(error instanceof ImageProviderError));
  const unreachable = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof globalThis.fetch;
  await assert.rejects(portrait(unreachable), (error: unknown) => !(error instanceof ImageProviderError));
  const galleryDown = (async (url: string | URL) =>
    String(url).endsWith("/api/characters/avatar-generation")
      ? json({ image: `data:image/webp;base64,${Buffer.from("look").toString("base64")}` })
      : json({ error: "disk full" }, 500)) as typeof globalThis.fetch;
  await assert.rejects(portrait(galleryDown), (error: unknown) => {
    assert.ok(!(error instanceof ImageProviderError));
    assert.match(String((error as Error).message), /global-gallery\/upload -> 500/);
    return true;
  });
});

test("an archetype's look painted with no reference keeps xAI's JPEG, which the Engine wraps again as a PNG", async () => {
  // xAI's generations endpoint answers b64_json as a whole data URL; the Engine passes it on as image/png.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
  const requests: Array<{ url: string; body: unknown }> = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    requests.push({ url: path, body: init?.body });
    const json = (value: unknown) =>
      new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (path === "/api/characters/avatar-generation") {
      return json({ image: `data:image/png;base64,data:image/jpeg;base64,${jpeg.toString("base64")}`, prompt: "p" });
    }
    if (path === "/api/global-gallery/upload") return json({ id: "g2", url: "/api/global-gallery/file/g2.jpg" });
    return new Response(JSON.stringify({ error: "no" }), { status: 404 });
  }) as typeof globalThis.fetch;
  const painted = await createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch }).generatePortrait({
    connectionId: "conn-grok",
    name: "Maukie Escher",
    unit: { kind: "character", outfits: [] },
    prompt: "p",
    negativePrompt: "",
    width: 832,
    height: 1216,
    debugMode: false,
  });
  assert.deepEqual(painted, { id: "g2", url: "/api/global-gallery/file/g2.jpg" });
  const generation = JSON.parse(String(requests.find((request) => request.url.endsWith("avatar-generation"))?.body));
  assert.equal(generation.referenceImages, undefined, "an archetype has no likeness to send");
  const file = (requests.find((request) => request.url === "/api/global-gallery/upload")?.body as FormData).get(
    "file",
  ) as File;
  assert.equal(file.name, "maukie-escher.jpg");
  assert.equal(file.type, "image/jpeg");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), jpeg, "the gallery keeps the real image bytes");
});

test("POST /runs takes 1–5 love interests, enforces the 18+ gate, keeps the player's banned phrases, and its forge reaches ready", async () => {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, calls } = createFakeRuntime({
    documents: fake.documents,
    replies: [
      // #2570: a new story's forge writes the protagonist's bible first.
      JSON.stringify(fakePlayerBible()),
      JSON.stringify({
        ...plan,
        pieces: plan.pieces.map((piece, index) => ({ ...piece, li: ["Kai", "Mireille", "Sol"][index] })),
        web: [],
      }),
      JSON.stringify(bible()),
      JSON.stringify(bible({ pronouns: SHE })),
      JSON.stringify(bible({ pronouns: THEY })),
    ],
    characters: [
      { id: "card-kai", data: JSON.stringify(KAI_CARD) },
      { id: "card-mireille", data: JSON.stringify({ name: "Mireille", description: "A duchess." }) },
    ],
    personas: [{ id: "persona-ines", data: { id: "persona-ines", name: "Ines", appearance: "short black hair" } }],
  });
  const deps = { runtime, store, handle: createHandle(runtime.logger), images: fakeImages().images };
  const call = routeHarness(deps);
  const lis: SetupInput["lis"] = [
    { source: "card", cardId: "card-kai", pronouns: HE },
    { source: "card", cardId: "card-mireille", pronouns: SHE },
    { source: "archetype", archetype: "laughing-stranger", name: "Sol", pronouns: THEY, notes: "Plays the accordion." },
  ];
  const setupInput = (changes: Partial<SetupInput> = {}): { setup: SetupInput } => ({
    setup: {
      premise: "Someone is putting out the harbour's lanterns.",
      language: "English",
      protagonist: { personaId: "persona-ines", pronouns: SHE, traits: ["stubborn"], goal: "Find out why." },
      lis,
      content: defaultContent(),
      images: { connectionId: null, rating: "sfw", ask: false, expressions: true },
      connections: { narration: "conn-text" },
      ...changes,
    },
  });

  for (const count of [0, 6]) {
    const many = Array.from({ length: count }, (_, index) => ({
      source: "archetype" as const,
      archetype: "gentle-liar",
      name: `Liar ${index}`,
      pronouns: HE,
    }));
    const refused = await call("POST", "/runs", setupInput({ lis: many }));
    assert.equal(refused.status, 400, `${count} love interests`);
  }
  for (const changes of [
    { content: { ...defaultContent(), heat: "explicit" as const } },
    { content: { ...defaultContent(), darkness: "dark" as const } },
    { images: { connectionId: null, rating: "suggestive" as const, ask: false, expressions: true } },
  ]) {
    const refused = await call("POST", "/runs", setupInput(changes));
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, "age-gate");
  }
  const tooLong = await call("POST", "/runs", setupInput({ bannedPhrases: "x".repeat(OWN_BANNED_PHRASES_MAX + 1) }));
  assert.equal(tooLong.status, 400, "banned phrases over the Settings limit");
  assert.equal(calls.length, 0, "a refused setup never reaches the model");

  const banned = ' "wet heat", slick folds;\nWet Heat ';
  const created = await call("POST", "/runs", setupInput({ bannedPhrases: `  ${banned}  ` }));
  assert.equal(created.status, 200);
  const runKey = String(created.body.run);
  const view = created.body.view as RunView;
  assert.equal(view.world.bannedPhrases, banned.trim(), "kept as typed, trimmed, for Settings → Content");
  const stored = async (key: string) => (await store.readDoc(worldId(runIdOf(key)), normalizeWorld))!.bannedPhrases;
  assert.equal(await stored(runKey), banned.trim());
  assert.deepEqual(
    view.lis.map((li) => [li.name, li.pronouns.subject]),
    [
      ["Kai", "he"],
      ["Mireille", "she"],
      ["Sol", "they"],
    ],
  );
  await forgeSettled(runIdOf(runKey));
  const ready = (await call("GET", "/runs/:run", {}, runKey)).body.view as RunView;
  assert.equal(ready.forge.phase, "ready");
  assert.equal(ready.world.title, "The Lantern Court");
  assert.ok(!("truth" in ready.world.mystery), "the run view never carries the hidden truth");
  // #2570: the protagonist's bible is written first, from the persona, and the plan and the bibles then read it.
  assert.deepEqual(
    ready.forge.steps.map((step) => step.id.split(":")[0]),
    ["player-bible", "world-plan", "bible", "bible", "bible"],
  );
  assert.match(calls[0].messages[0].content, /^You write the character bible of the protagonist of an otome game/u);
  assert.match(text(calls[0].messages), /THEIR PERSONA\n/u);
  assert.equal(ready.player.bible?.goal, "MC-GOAL: learn who puts the lanterns out.");
  for (const forged of calls.slice(1)) {
    assert.match(
      text(forged.messages),
      /Who they are \(their character bible\):\nAge: 27\nDescription: MC-DESCRIPTION/u,
    );
    assert.doesNotMatch(text(forged.messages), /Who they are \(their persona\)/u);
  }
  assert.match(text(calls[1].messages), /The player's notes: Plays the accordion\./);
  // #2627: a cast of two or more is asked for the web, in the words it always had.
  assert.ok(
    calls[1].messages[0].content.startsWith(
      "You are the story architect of an otome game: a romance mystery in which the protagonist grows close to several love interests, each of whom hides one piece of a central secret. You plan",
    ),
  );
  assert.ok(calls[1].messages[0].content.includes("\n- web: one row for each pair of love interests: their shared"));
  assert.match(text(calls[1].messages), /CARD-DESCRIPTION/);
  // The protagonist's bible, the world plan and every bible avoid them, beside the built-in list.
  assert.equal(calls.length, 5);
  for (const forged of calls) assert.ok(text(forged.messages).includes(bannedPhrasesRule(banned)));
  assert.match(
    bannedPhrasesRule(banned),
    /; "wet heat"; "slick folds"\. In narration, never use these sentence patterns/,
  );

  // With the gate confirmed, the same NSFW setup is accepted.
  assert.equal((await call("POST", "/age-gate", { confirm: true })).status, 200);
  const nsfw = await call(
    "POST",
    "/runs",
    setupInput({ content: { ...defaultContent(), heat: "explicit" }, lis: lis.slice(2).concat(lis.slice(0, 1)) }),
  );
  assert.equal(nsfw.status, 200);
  assert.equal((nsfw.body.view as RunView).world.content.heat, "explicit");
  assert.equal(await stored(String(nsfw.body.run)), undefined, "none given, none stored");
  await forgeSettled(runIdOf(String(nsfw.body.run))).catch(() => undefined);

  // #2448: the voices and music chosen at setup are the story's before its prologue is written.
  const chosen = {
    ...setupAudioOf(undefined),
    tts: true,
    emotionCues: true,
    soundCues: true,
    generate: true,
    audioConnectionId: "conn-music",
  };
  const voiced = await call("POST", "/runs", setupInput({ audio: chosen }));
  assert.equal(voiced.status, 200);
  const audioOf = async (key: string) => (await store.readDoc(worldId(runIdOf(key)), normalizeWorld))!.audio;
  const audio = await audioOf(String(voiced.body.run));
  assert.deepEqual(setupAudioOf(audio), chosen);
  assert.deepEqual(
    [audio.dialogueVolume, audio.haptics, audio.tracks],
    [1, false, []],
    "the rest as Settings → Audio starts it",
  );
  assert.deepEqual(setupAudioOf(await audioOf(runKey)), setupAudioOf(undefined), "none given: all off, as before");
  await forgeSettled(runIdOf(String(voiced.body.run))).catch(() => undefined);
});

test("#2627: one love interest is enough: setup takes them, the forge reaches ready, and the architect asks for no web", async () => {
  const pronouns = { preset: "they" as const, custom: { subject: "", object: "", possessive: "" } };
  const sol: DraftLi = {
    key: "k-sol",
    source: "archetype",
    cardId: "",
    archetype: ARCHETYPE_IDS[0],
    name: "Sol",
    avatarUrl: null,
    notes: "",
    pronouns,
  };
  assert.equal(stepProblem({ ...emptyDraft(), lis: [sol] }, "cast", 1), null, "the cast step lets one through");
  assert.equal(stepProblem(emptyDraft(), "cast", 1), "ui.otomeForge.setup.needCast");

  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, calls } = createFakeRuntime({
    documents: fake.documents,
    replies: [
      JSON.stringify(fakePlayerBible()),
      JSON.stringify({ ...plan, pieces: [{ ...plan.pieces[2], li: "Sol" }], web: [] }),
      JSON.stringify(bible({ pronouns: THEY })),
    ],
    personas: [{ id: "persona-ines", data: { id: "persona-ines", name: "Ines" } }],
  });
  const call = routeHarness({ runtime, store, handle: createHandle(runtime.logger), images: fakeImages().images });
  const setup: SetupInput = {
    premise: "Someone is putting out the harbour's lanterns.",
    language: "English",
    protagonist: { personaId: "persona-ines", pronouns: SHE, traits: [], goal: "" },
    lis: [{ source: "archetype", archetype: "laughing-stranger", name: "Sol", pronouns: THEY }],
    content: defaultContent(),
    images: { connectionId: null, rating: "sfw", ask: false, expressions: true },
    connections: { narration: "conn-text" },
  };
  const created = await call("POST", "/runs", { setup });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const runKey = String(created.body.run);
  await forgeSettled(runIdOf(runKey));
  assert.equal(((await call("GET", "/runs/:run", {}, runKey)).body.view as RunView).forge.phase, "ready");
  const architect = calls[1]!.messages[0]!.content;
  assert.ok(
    architect.startsWith(
      "You are the story architect of an otome game: a romance mystery in which the protagonist grows close to a love interest who hides one piece of a central secret. You plan the hidden truth",
    ),
    architect.slice(0, 300),
  );
  assert.doesNotMatch(architect, /- web:/u, "no pairs, so no web row is asked for");
});

test("the world plan keeps the world document's limits, so an over-long field gets the repair turn", () => {
  const long = "x".repeat(4001);
  assert.equal(WorldPlanSchema.safeParse(plan).success, true);
  for (const changed of [
    { pieces: [{ ...plan.pieces[0], piece: long }] },
    { pieces: [{ ...plan.pieces[0], reasonToHide: long }] },
    { web: [{ ...plan.web[0], history: long }] },
    { web: [{ ...plan.web[0], debt: long }] },
    { web: [{ ...plan.web[0], secret: long }] },
  ]) {
    assert.equal(
      WorldPlanSchema.safeParse({ ...plan, ...changed }).success,
      false,
      JSON.stringify(Object.keys(changed)),
    );
  }
  // What the plan accepts, the world keeps when it is read back.
  const edge = "y".repeat(4000);
  const stored = normalizeWorld({
    mystery: { question: "q", truth: "t", pieces: { [KAI]: { piece: edge, reasonToHide: edge } } },
    web: [{ a: KAI, b: MIR, history: edge, stance: "rivals", debt: edge, secret: edge }],
  });
  assert.equal(stored.mystery.pieces[KAI]?.piece, edge);
  assert.equal(stored.web.length, 1);
});

test("an edited look prompt gets back each safety tag it lacks, compared tag by tag", () => {
  const world = normalizeWorld(undefined);
  const style = { styleText: "", positiveTags: "", negativeTags: "" };
  const input = { name: "Kai", identityLine: "x", outfitLine: "y", presentation: "man" as const, world, style };
  const edited = lookPrompt(input, {
    prompt: "adult manga style, black hair, not fully clothed,",
    negativePrompt: "no nudity, blurry",
  });
  assert.equal(
    edited.prompt,
    "adult manga style, black hair, not fully clothed, safe for work, fully clothed, adult man",
  );
  assert.equal(edited.negativePrompt, "no nudity, blurry, nudity, nsfw, sexual content, lingerie");
  const kept = lookPrompt(input, { prompt: "Adult Man, Safe for work, fully clothed, red coat", negativePrompt: "" });
  assert.equal(kept.prompt, "Adult Man, Safe for work, fully clothed, red coat", "present tags are not repeated");
});

test("a world made without images gets its paint steps, waiting for the tap, once Settings adds an image connection", async () => {
  const t = await setup({
    runKey: "r-later-hhhhhh",
    cast: CAST.slice(0, 2),
    replies: [
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(bible({ pronouns: SHE })),
      JSON.stringify({ identityLine: "dark curls, brown skin", outfitLine: "travel coat" }),
    ],
  });
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  assert.ok(!(await t.world()).forge.steps.some((step) => step.id.startsWith("paint:")));

  const saved = await t.post("/runs/:run/settings", { images: { connectionId: "conn-image" } });
  assert.equal(saved.status, 200);
  const paintSteps = [`paint:${KAI}`, `paint:${MIR}`, "paint:player"];
  const waiting = (forge: ForgeStatus) =>
    forge.steps.filter((step) => step.id.startsWith("paint:")).map((step) => [step.id, step.state, step.paid]);
  assert.deepEqual(
    waiting((saved.body.world as { forge: ForgeStatus }).forge),
    paintSteps.map((id) => [id, "waiting-consent", true]),
  );
  assert.equal((await t.world()).forge.phase, "ready", "paint steps are not text steps");

  // Saving again adds nothing, and a step already painted or failed is kept as it is.
  await t.post("/runs/:run/settings", { images: { connectionId: "conn-image", ask: true } });
  assert.deepEqual(
    waiting((await t.world()).forge),
    paintSteps.map((id) => [id, "waiting-consent", true]),
  );
  assert.equal(t.paid.length, 0, "nothing is painted without a tap");
  const consent = await t.post("/runs/:run/forge/consent", { steps: ["paint:player"] });
  assert.equal(consent.status, 200);
  await forgeSettled(t.runId);
  assert.equal(t.paid.length, 1);
});

test("#2570: the protagonist's bible comes first in a new world's forge; a world from before it waits as it always did", () => {
  const older = initialForge([KAI], true);
  const newer = initialForge([KAI], true, false, { playerBible: true });
  const waits = (forge: ForgeStatus) =>
    Object.fromEntries(forge.steps.map((step) => [step.id, forgePrerequisite(step.id, forge)]));
  assert.deepEqual(waits(older), {
    "world-plan": null,
    [`bible:${KAI}`]: "world-plan",
    [`paint:${KAI}`]: `bible:${KAI}`,
    "paint:player": "world-plan",
  });
  assert.deepEqual(
    Object.entries(waits(newer)),
    [
      ["player-bible", null],
      ["world-plan", "player-bible"],
      [`bible:${KAI}`, "world-plan"],
      [`paint:${KAI}`, `bible:${KAI}`],
      ["paint:player", "player-bible"],
    ],
    "in step order: their bible, the plan, his bible, then the paints",
  );
  assert.equal(forgePrerequisite("paint:player"), "world-plan", "with no forge given, as before");
  assert.equal(forgePrerequisite("world-plan"), null);

  // Polling: a failed protagonist's bible holds everything, so nothing moves until its Retry.
  const withBible = (state: ForgeStatus["steps"][number]["state"]): ForgeStatus => ({
    ...newer,
    steps: newer.steps.map((step) => (step.id === "player-bible" ? { ...step, state } : step)),
  });
  assert.equal(forgeIsWorking(withBible("failed")), false, "held back");
  assert.equal(forgeIsWorking(withBible("running")), true);
  assert.equal(forgeIsWorking(withBible("done")), true, "the world plan is next");

  // An uploaded picture is their look: its paint step starts done, and only theirs.
  const pictured = initialForge([KAI], true, true, { playerBible: true, playerPictured: true });
  assert.deepEqual(
    pictured.steps.filter((step) => step.id.startsWith("paint:")).map((step) => [step.id, step.state]),
    [
      [`paint:${KAI}`, "pending"],
      ["paint:player", "done"],
    ],
  );
});

test("#2570: a failed protagonist's bible holds the plan until its Retry; then the plan, the bibles and the paint read it", async () => {
  const t = await setup({
    runKey: "r-mcforge-aaaaaa",
    cast: CAST.slice(0, 2),
    playerBible: true,
    imageConnection: "conn-image",
    auto: true,
    persona: { name: "Ines", description: "PERSONA-DESCRIPTION", appearance: "PERSONA-HAIR" },
    replies: [
      // A protagonist is an adult: the repair turn is asked for, and the step fails when it is no better.
      JSON.stringify(fakePlayerBible({ age: 17 })),
      JSON.stringify(fakePlayerBible({ age: 16 })),
      JSON.stringify(fakePlayerBible()),
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(bible({ pronouns: SHE })),
    ],
  });
  // What POST /runs stores for the bible call (the kinks only under NSFW Heat, which this story is not).
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    creation: { kinks: "KINKS-TEXT" },
  }));
  const states = async () => (await t.world()).forge.steps.map((step) => `${step.id}:${step.state}`);
  startForge(t.deps, t.runId, { debugMode: true });
  await forgeSettled(t.runId);

  const held = [
    "player-bible:failed",
    "world-plan:pending",
    `bible:${KAI}:pending`,
    `bible:${MIR}:pending`,
    `paint:${KAI}:pending`,
    `paint:${MIR}:pending`,
    "paint:player:pending",
  ];
  assert.deepEqual(await states(), held);
  assert.deepEqual(await t.step("player-bible"), { id: "player-bible", state: "failed", error: "bad-format" });
  assert.equal(t.calls.length, 2, "one repair turn, never retried by itself, and no plan without the protagonist");
  assert.match(t.calls[0].messages[0].content, /^You write the character bible of the protagonist/u);
  assert.match(text(t.calls[0].messages), /THEIR PERSONA\nPERSONA-DESCRIPTION/u);
  assert.doesNotMatch(text(t.calls[0].messages), /KINKS/u, "SFW Heat: the kinks typed are never sent");
  assert.match(t.calls[1].messages.at(-1)?.content ?? "", /did not match the required format: age/u);
  assert.equal(t.paid.length, 0);
  assert.ok(!("bible" in (await t.player())));
  // Reading the run fails nothing that is only held back, and polling stops until the Retry.
  const view = (await t.get("/runs/:run")).body.view as RunView;
  assert.deepEqual(
    view.forge.steps.map((step) => `${step.id}:${step.state}`),
    held,
  );
  assert.equal(view.forge.phase, "forging");
  assert.equal(forgeIsWorking(view.forge), false);
  assert.ok(!("creation" in view.player), "the run view never carries what the player typed");

  const retried = await t.post("/runs/:run/forge/retry", { step: "player-bible" });
  assert.equal(retried.status, 200);
  await forgeSettled(t.runId);
  assert.ok(
    (await states()).every((step) => step.endsWith(":done")),
    (await states()).join(", "),
  );
  assert.equal((await t.world()).forge.phase, "ready");
  assert.equal(t.calls.length, 6, "their bible, the plan and the two bibles, in that order");
  assert.match(t.calls[2].messages[0].content, /^You write the character bible of the protagonist/u);
  assert.match(t.calls[3].messages[0].content, /^You are the story architect/u);
  for (const call of t.calls.slice(3)) {
    assert.match(text(call.messages), /Who they are \(their character bible\):\nAge: 27\nDescription: MC-DESCRIPTION/u);
    assert.doesNotMatch(text(call.messages), /PERSONA-DESCRIPTION|Who they are \(their persona\)/u);
  }
  const player = await t.player();
  assert.equal(player.bible?.goal, "MC-GOAL: learn who puts the lanterns out.");
  assert.equal(player.bibleEdited, false);
  assert.ok(!("creation" in player), "what was typed is let go once the bible is saved");
  assert.deepEqual(player.look, fakePlayerBible().look);
  // Their look is painted from the bible's, never from the persona's appearance.
  const painted = t.paid.find((request) => request.name === "Ines");
  assert.match(painted?.prompt ?? "", /short dark hair, grey eyes/u);
  assert.doesNotMatch(painted?.prompt ?? "", /PERSONA-HAIR/u);
  assert.equal(t.paid.length, 3);
});

test("#2570: the protagonist paints once their bible is written, even when the world plan after it fails", async () => {
  const t = await setup({
    runKey: "r-mcpaint-aaaaaa",
    cast: CAST.slice(0, 2),
    playerBible: true,
    imageConnection: "conn-image",
    auto: true,
    replies: [
      JSON.stringify(fakePlayerBible()),
      "not json",
      "still not json",
      JSON.stringify(plan),
      JSON.stringify(bible()),
      JSON.stringify(bible({ pronouns: SHE })),
    ],
  });
  const states = async () => (await t.world()).forge.steps.map((step) => `${step.id}:${step.state}`);
  startForge(t.deps, t.runId, { debugMode: false });
  await forgeSettled(t.runId);
  assert.equal((await t.step("world-plan"))?.error, "bad-format");
  // Reading the run never takes their paint, ready to run, for one whose job stopped.
  const view = (await t.get("/runs/:run")).body.view as RunView;
  assert.equal(
    view.forge.steps.find((step) => step.id === "paint:player")?.state,
    "done",
    view.forge.steps.map((step) => `${step.id}:${step.state}`).join(", "),
  );
  assert.deepEqual(
    t.paid.map((request) => request.name),
    ["Ines"],
  );

  await t.post("/runs/:run/forge/retry", { step: "world-plan" });
  await forgeSettled(t.runId);
  assert.ok(
    (await states()).every((step) => step.endsWith(":done")),
    (await states()).join(", "),
  );
  assert.deepEqual(t.paid.map((request) => request.name).sort(), ["Ines", "Kai", "Mireille"], "each look once");
});

test("polling runs while a step can still move by itself, and stops while the world waits on a Retry", () => {
  const forge = (...steps: Array<[string, ForgeStatus["steps"][number]["state"]]>): ForgeStatus => ({
    phase: "forging",
    steps: steps.map(([id, state]) => ({ id, state })),
  });
  assert.equal(forgeIsWorking(forge(["world-plan", "running"], [`bible:${KAI}`, "pending"])), true);
  assert.equal(forgeIsWorking(forge(["world-plan", "done"], [`bible:${KAI}`, "pending"])), true);
  assert.equal(forgeIsWorking(forge(["world-plan", "failed"], [`bible:${KAI}`, "pending"])), false, "held back");
  assert.equal(
    forgeIsWorking(forge(["world-plan", "done"], [`bible:${KAI}`, "failed"], [`bible:${MIR}`, "done"])),
    false,
    "a failed bible with nothing else to do",
  );
  assert.equal(
    forgeIsWorking(forge(["world-plan", "done"], [`bible:${KAI}`, "failed"], [`paint:${KAI}`, "pending"])),
    false,
    "a consented paint whose bible failed waits for that Retry",
  );
  assert.equal(
    forgeIsWorking(forge(["world-plan", "done"], [`bible:${KAI}`, "done"], [`paint:${KAI}`, "pending"])),
    true,
  );
  assert.equal(forgeIsWorking(forge(["world-plan", "done"], ["paint:player", "waiting-consent"])), false);
});

test("the bible editor checks the server's rules before it saves, and each one it names the server refuses too", () => {
  assert.equal(bibleProblem(bible()), null);
  // #2735: the editor lets a university student through, as the server does.
  assert.equal(bibleProblem(bible({ role: "university student council president" })), null);
  const wound = bible().secrets[0]!;
  const cases: Array<[Partial<Bible>, string]> = [
    [{ age: 17 }, "age"],
    [{ age: 18.5 }, "age"],
    [{ pronouns: { ...HE, subject: "" } }, "pronouns"],
    [{ birthday: "March 3" }, "birthday"],
    [{ role: "former high school student council president" }, "role"],
    [{ mask: { presents: "", tells: ["a", "b"] } }, "maskTells"],
    [{ mask: { presents: "", tells: ["a", "b", "c", "d", "e", "f"] } }, "maskTells"],
    [{ secrets: [] }, "secrets"],
    [{ secrets: Array.from({ length: 9 }, (_, index) => ({ ...wound, id: `s${index}` })) }, "secrets"],
    [{ secrets: [{ ...wound, tells: ["1", "2", "3", "4", "5", "6", "7"] }] }, "secretTells"],
    [{ secrets: [{ ...wound, revealAt: { stage: 3 } }] }, "woundSecret"],
  ];
  for (const [changes, problem] of cases) {
    const candidate = bible(changes);
    assert.equal(bibleProblem(candidate), problem, JSON.stringify(changes));
    const parsed = BibleSchema.safeParse(candidate);
    assert.ok(!parsed.success || typeof checkBible(parsed.data) === "string", `the server refuses ${problem} too`);
  }
});

test("a kept draft drops a persona or card the Engine no longer has, and keeps everything while a list is unknown", () => {
  const pronouns = { preset: "he" as const, custom: { subject: "", object: "", possessive: "" } };
  const li = (source: DraftLi["source"], id: string): DraftLi => ({
    key: `k-${id}`,
    source,
    cardId: source === "card" ? id : "",
    archetype: source === "archetype" ? ARCHETYPE_IDS[0] : "",
    name: id,
    avatarUrl: null,
    notes: "",
    pronouns,
  });
  const draft = {
    ...emptyDraft(),
    protagonist: { ...emptyDraft().protagonist, personaId: "persona-gone", name: "Ava" },
    lis: [li("card", "card-kai"), li("card", "card-gone"), li("archetype", "Sol")],
  };
  const repaired = dropMissingPicks(draft, [{ id: "persona-ava" }], [{ id: "card-kai" }]);
  assert.equal(repaired.protagonist.personaId, "", "the protagonist step asks for a persona again");
  assert.equal(repaired.protagonist.name, "");
  assert.deepEqual(
    repaired.lis.map((item) => item.key),
    ["k-card-kai", "k-Sol"],
    "only the deleted card goes; archetypes stay",
  );
  assert.equal(dropMissingPicks(draft, null, null), draft, "lists still loading, failed or cut off change nothing");
  const kept = dropMissingPicks(draft, [{ id: "persona-gone" }], [{ id: "card-kai" }, { id: "card-gone" }]);
  assert.equal(kept, draft, "nothing missing returns the same draft, so the wizard does not re-render");
});

test("#2570: setup asks Content before You, and sends a persona or someone new, with kinks only under NSFW Heat", () => {
  assert.deepEqual(SETUP_STEPS, ["premise", "content", "protagonist", "cast", "connections", "review"]);
  const she = { preset: "she" as const, custom: { subject: "", object: "", possessive: "" } };
  const base = emptyDraft();
  const persona = {
    ...base,
    protagonist: { ...base.protagonist, personaId: "persona-mira", name: "Mira", pronouns: she, kinks: " Praise " },
  };
  // A persona: the kinks field goes only with NSFW Heat.
  assert.deepEqual(toSetupInput(persona).protagonist, {
    source: "persona",
    personaId: "persona-mira",
    pronouns: { subject: "she", object: "her", possessive: "her" },
    traits: [],
    goal: "",
  });
  const nsfw = { ...persona, content: { ...persona.content, heat: "explicit" as const } };
  assert.equal(toSetupInput(nsfw).protagonist.kinks, "Praise");
  // Someone new: a name and pronouns are all the step needs; an age, when typed, is an adult's.
  const quiz = { ...persona, protagonist: { ...persona.protagonist, mode: "quiz" as const, personaId: "" } };
  assert.equal(stepProblem(quiz, "protagonist", 1), "ui.otomeForge.setup.needName");
  const named = { ...quiz, protagonist: { ...quiz.protagonist, newName: "  Wren  " } };
  assert.equal(stepProblem(named, "protagonist", 1), null);
  assert.equal(
    stepProblem(
      { ...named, protagonist: { ...named.protagonist, pronouns: base.protagonist.pronouns } },
      "protagonist",
      1,
    ),
    "ui.otomeForge.setup.needPronouns",
  );
  for (const age of ["17", "18.5", "1000", "x"]) {
    assert.equal(
      stepProblem({ ...named, protagonist: { ...named.protagonist, age } }, "protagonist", 1),
      "ui.otomeForge.setup.needAdultAge",
      age,
    );
  }
  const made = {
    ...named,
    content: nsfw.content,
    protagonist: {
      ...named.protagonist,
      age: "29",
      quiz: { picks: { hurt: "quiet", nope: "x" }, statements: { social1: 5 as const } },
      sheet: { backstory: "  A ferry pilot.  ", fears: "   " },
      avatar: "data:image/webp;base64,AAAA",
    },
  };
  assert.equal(stepProblem(made, "protagonist", 1), null);
  assert.deepEqual(toSetupInput(made).protagonist, {
    source: "quiz",
    name: "Wren",
    age: 29,
    quiz: { picks: { hurt: "quiet" }, statements: { social1: 5 } },
    sheet: { backstory: "A ferry pilot." },
    avatar: "data:image/webp;base64,AAAA",
    pronouns: { subject: "she", object: "her", possessive: "her" },
    traits: [],
    goal: "",
    kinks: "Praise",
  });
  // Blank, the story picks an adult age; the persona is not sent for someone new.
  assert.ok(!("age" in toSetupInput({ ...made, protagonist: { ...made.protagonist, age: "" } }).protagonist));
  // A draft keeps both modes as typed (a pick that names no question is dropped), and one saved before #2570 chose a
  // persona.
  assert.deepEqual(readDraft(JSON.parse(JSON.stringify(made))).protagonist, {
    ...made.protagonist,
    quiz: { picks: { hurt: "quiet" }, statements: { social1: 5 } },
  });
  const { mode: _mode, ...older } = persona.protagonist;
  assert.equal(readDraft({ ...persona, protagonist: older }).protagonist.mode, "persona");
  // Saved on You or Cast before #2570, it never opened Content (then after them): it reopens there, answers kept.
  const opensOn = (stored: object) => {
    const read = readDraft(stored);
    return [read.step, read.reached, read.protagonist.personaId];
  };
  const leftOn = (step: string, protagonist: object) => ({ version: 1, step, reached: step, protagonist });
  assert.deepEqual(opensOn(leftOn("cast", { personaId: "p" })), ["content", "content", "p"]);
  assert.deepEqual(opensOn(leftOn("protagonist", { personaId: "p" })), ["content", "content", "p"]);
  assert.deepEqual(opensOn({ ...leftOn("premise", { personaId: "p" }), reached: "cast" }), ["content", "content", "p"]);
  assert.deepEqual(
    opensOn(leftOn("connections", { personaId: "p" })),
    ["connections", "connections", "p"],
    "it saw Content",
  );
  assert.deepEqual(
    opensOn(leftOn("cast", { personaId: "p", mode: "persona" })),
    ["cast", "cast", "p"],
    "a draft of now",
  );
  assert.equal(
    readDraft({ ...made, protagonist: { ...made.protagonist, avatar: "https://x/y.png" } }).protagonist.avatar,
    "",
  );
  // A valid age is kept as its number, so it reads back as typed ("00018" is 18, never "000"); one to fix stays one.
  for (const [typed, kept] of [
    ["00018", "18"],
    // Parsed whole before any cut (review of #2575): 13 characters, past the kept text's 12, still reads as 180.
    ["0000000000180", "180"],
    // Invalid and too long to keep: dropped, never cut into a valid age (review of #2575).
    ["18.0000000001", ""],
    ["abc", "abc"],
    ["29", "29"],
    ["", ""],
    ["1000", "1000"],
    ["17", "17"],
  ] as const) {
    const read = readDraft(JSON.parse(JSON.stringify({ ...made, protagonist: { ...made.protagonist, age: typed } })));
    assert.equal(read.protagonist.age, kept, typed);
  }
  // The kinks are NSFW Heat's alone: Heat lowered to SFW clears them (raising it again brings none back), another NSFW
  // change keeps them, and a kept SFW draft reads none.
  const lowered = withContent(made, defaultContent());
  assert.deepEqual([lowered.content, lowered.protagonist.kinks], [defaultContent(), ""]);
  assert.equal(withContent(lowered, made.content).protagonist.kinks, "");
  assert.equal(withContent(made, { ...made.content, darkness: "dark" }).protagonist.kinks, " Praise ");
  assert.equal(readDraft(JSON.parse(JSON.stringify({ ...made, content: defaultContent() }))).protagonist.kinks, "");
});

test("#2576: Create your bible's kept quiz reads back as typed, field by field, with kinks only under NSFW Heat", () => {
  const kept = {
    answers: {
      quiz: { picks: { hurt: "quiet", nope: "x" }, statements: { social1: 5 } },
      sheet: { backstory: "  A ferry pilot.  ", fears: 7 },
      age: "00029",
      kinks: " Praise ",
    },
    name: "",
    page: 3,
  };
  const stored = JSON.parse(JSON.stringify(kept));
  assert.deepEqual(readBibleQuiz(stored, true, "Mira"), {
    answers: {
      quiz: { picks: { hurt: "quiet" }, statements: { social1: 5 } },
      sheet: { backstory: "  A ferry pilot.  " },
      age: "29",
      kinks: " Praise ",
    },
    name: "",
    page: 3,
  });
  assert.equal(readBibleQuiz(stored, false, "Mira").answers.kinks, "", "an SFW story keeps no kinks");
  // A damaged entry keeps what it can: the story's name, the first part, and nothing answered.
  assert.deepEqual(readBibleQuiz({ answers: "x", name: 4, page: 1.5 }, true, "Mira"), {
    answers: { quiz: { picks: {}, statements: {} }, sheet: {}, age: "", kinks: "" },
    name: "Mira",
    page: 0,
  });
  assert.equal(readBibleQuiz(null, true, "Mira").name, "Mira");
});

test("#2448: a job keeps the connection picked for it, even the story's own, when the story connection changes", () => {
  const form = { narration: "conn-a", structured: "conn-b", chat: "conn-b", compress: "" };
  const shown = (saved: ReturnType<typeof savedConnections>) => ({
    narration: saved.narration,
    structured: saved.structured ?? "",
    chat: saved.chat ?? "",
    compress: saved.compress ?? "",
  });
  // The story moves to the connection Planning and Messages use, then on to a third: they keep theirs throughout.
  const moved = savedConnections({ ...form, narration: "conn-b" });
  assert.deepEqual(moved, { narration: "conn-b", structured: "conn-b", chat: "conn-b" });
  assert.deepEqual(savedConnections({ ...shown(moved), narration: "conn-c" }), {
    narration: "conn-c",
    structured: "conn-b",
    chat: "conn-b",
  });
  assert.equal(savedConnections(form, "conn-embed").embeddings, "conn-embed");
  const draft = { ...emptyDraft(), connections: { ...form, narration: "conn-b" } };
  assert.deepEqual(toSetupInput(draft).connections, moved, "setup saves them the same way");
});

test("#2448: setup asks for the voices and music, all off by default, and sends them with the story", () => {
  const draft = emptyDraft();
  assert.deepEqual(draft.audio, {
    tts: false,
    otherVoices: false,
    emotionCues: false,
    soundCues: false,
    generate: false,
    chapterThemes: false,
    musicFolder: "",
    audioConnectionId: "",
  });
  const chosen = { ...draft, audio: { ...draft.audio, tts: true, emotionCues: true } };
  assert.deepEqual(toSetupInput(chosen).audio, chosen.audio);
  // #2585: Sound cues are chosen here too, with or without voices, and are the player's work as a voice choice is.
  const sounds = { ...draft, audio: { ...draft.audio, soundCues: true } };
  assert.deepEqual(toSetupInput(sounds).audio, { ...draft.audio, soundCues: true });
  assert.equal(isBlankDraft(sounds), false);
  assert.equal(readDraft(JSON.parse(JSON.stringify(sounds))).audio.soundCues, true);
  assert.equal(isBlankDraft(chosen), false, "a voice choice is the player's work, so the draft is kept");
  assert.deepEqual(readDraft(JSON.parse(JSON.stringify(chosen))).audio, chosen.audio);
  const { audio: _audio, ...older } = chosen;
  assert.deepEqual(readDraft(older).audio, draft.audio, "a draft saved before #2448 starts with everything off");
});

test("a draft keeps the player's banned phrases on this device and sends them trimmed; none sends nothing", () => {
  const draft = { ...emptyDraft(), bannedPhrases: "  wet heat, slick folds  " };
  assert.equal(isBlankDraft(draft), false, "typed phrases are the player's work, so the draft is kept");
  assert.equal(readDraft(JSON.parse(JSON.stringify(draft))).bannedPhrases, draft.bannedPhrases);
  assert.equal(readDraft({ ...draft, bannedPhrases: undefined }).bannedPhrases, "", "a draft from before has none");
  assert.equal(readDraft({ ...draft, bannedPhrases: "x".repeat(3000) }).bannedPhrases.length, OWN_BANNED_PHRASES_MAX);
  assert.equal(toSetupInput(draft).bannedPhrases, "wet heat, slick folds");
  assert.ok(!("bannedPhrases" in toSetupInput({ ...draft, bannedPhrases: "   " })));
});

test("a draft asks how often they write: three numbers, 0 by default, checked on the connections step (#2424)", () => {
  const draft = { ...emptyDraft(), connections: { ...emptyDraft().connections, narration: "conn-a" } };
  assert.deepEqual(draft.messages, { daily: "0", squabbles: "0", invites: "0" });
  assert.deepEqual(
    [toSetupInput(draft).dailyMessages, toSetupInput(draft).groupSquabbles, toSetupInput(draft).dateInvites],
    [0, 0, 0],
  );
  const typed = { ...draft, messages: { daily: "3", squabbles: "24", invites: "7" } };
  assert.equal(stepProblem(typed, "connections", 1), null);
  assert.deepEqual(
    [toSetupInput(typed).dailyMessages, toSetupInput(typed).groupSquabbles, toSetupInput(typed).dateInvites],
    [3, 24, 7],
  );
  for (const messages of [
    { daily: "", squabbles: "0", invites: "0" },
    { daily: "25", squabbles: "0", invites: "0" },
    { daily: "0", squabbles: "1.5", invites: "0" },
    { daily: "0", squabbles: "0", invites: "8" },
  ]) {
    assert.equal(stepProblem({ ...draft, messages }, "connections", 1), "ui.otomeForge.setup.needMessageNumbers");
  }
  // A draft saved before #2424 starts at 0, as a story then did.
  const { messages: _messages, ...older } = typed;
  assert.deepEqual(readDraft(older).messages, { daily: "0", squabbles: "0", invites: "0" });
  assert.deepEqual(readDraft(JSON.parse(JSON.stringify(typed))).messages, typed.messages);
});

test("centralMystery defaults to true, softens mystery scale, and turning it off skips mystery in setup/world/bible prompts", async () => {
  // Draft round-trip: defaults to true (omitted on wire), false is preserved and sent.
  const blank = emptyDraft();
  assert.equal(blank.centralMystery, true);
  assert.equal("centralMystery" in toSetupInput(blank), false);
  const cozy = { ...blank, centralMystery: false };
  assert.equal(readDraft(JSON.parse(JSON.stringify(cozy))).centralMystery, false);
  assert.equal(readDraft({ ...blank, centralMystery: undefined }).centralMystery, true);
  assert.equal(toSetupInput(cozy).centralMystery, false);

  // Premise suggestion adapts when centralMystery is false.
  const mysteryPremise = premiseMessages("English", true)[0]!.content;
  const cozyPremise = premiseMessages("English", false)[0]!.content;
  assert.match(mysteryPremise, /romance mystery/i);
  assert.doesNotMatch(cozyPremise, /romance mystery|central secret/i);
  assert.match(cozyPremise, /character-driven romance/i);

  // World plan prompt + normalizer: default softens mystery scale; centralMystery: false omits mystery and pieces.
  const kai = normalizeUnit({ id: KAI, name: "Kai", pronouns: HE });
  const player = normalizePlayer({ name: "Ines", pronouns: SHE });
  const mysteryWorld = normalizeWorld({ premise: "A quiet bakery on a coastal street." });
  const mysteryPlanPrompt = worldPlanMessages({ world: mysteryWorld, player, cast: [{ unit: kai }] })[0]!.content;
  assert.match(mysteryPlanPrompt, /Fit the mystery's scale to the premise/u);

  const cozyWorld = normalizeWorld({ premise: "A quiet bakery on a coastal street.", centralMystery: false });
  const cozyPlanPrompt = worldPlanMessages({ world: cozyWorld, player, cast: [{ unit: kai }] })[0]!.content;
  assert.doesNotMatch(cozyPlanPrompt, /"mystery":|"pieces":|central secret/u);
  assert.match(cozyPlanPrompt, /character-driven romance/u);
  const noMysteryReply = WorldPlanSchema.parse({
    title: "Salt and Butter",
    setting: "A sunlit coastal town with a corner bakery.",
    web: [],
    openingSituation: "You unlock the bakery shutters at dawn.",
  });
  const parsedNoMystery = normalizeWorldPlan(noMysteryReply, [{ unit: kai }], { centralMystery: false });
  assert.equal(typeof parsedNoMystery, "object");
  if (typeof parsedNoMystery === "object") {
    assert.deepEqual(parsedNoMystery.mystery, { question: "", truth: "", pieces: {} });
  }
  const missingMystery = normalizeWorldPlan(noMysteryReply, [{ unit: kai }], { centralMystery: true });
  assert.equal(typeof missingMystery, "string");
  // web remains required in WorldPlanSchema and normalizeWorldPlan (even with centralMystery: false); web: [] is valid for a solo cast.
  const withoutWeb = {
    title: "Salt and Butter",
    setting: "A sunlit coastal town with a corner bakery.",
    openingSituation: "You unlock the bakery shutters at dawn.",
  };
  assert.equal(WorldPlanSchema.safeParse(withoutWeb).success, false);
  assert.equal(
    typeof normalizeWorldPlan(withoutWeb as unknown as Parameters<typeof normalizeWorldPlan>[0], [{ unit: kai }], {
      centralMystery: false,
    }),
    "string",
  );
  assert.equal(
    typeof normalizeWorldPlan(withoutWeb as unknown as Parameters<typeof normalizeWorldPlan>[0], [{ unit: kai }], {
      centralMystery: true,
    }),
    "string",
  );

  // Bible prompt softens wound stakes and drops mystery-piece requirement when centralMystery is false.
  const cozyBible = bibleMessages({ world: cozyWorld, player, member: { unit: kai }, others: [] })[0]!.content;
  assert.match(cozyBible, /wound: the old hurt \(scaled to the premise's tone\)/u);
  assert.doesNotMatch(cozyBible, /piece of the mystery they hold/u);
  assert.match(cozyBible, /fit their scale to the premise/u);
});

test("card example dialogue (mes_example) is included only during bible generation (P3) for voice guidance", async () => {
  // #3146: the whole of it, however long.
  const example = [
    "<START>",
    "{{char}}: Keep your boots dry, or don't come crying to me.",
    ...Array.from({ length: 100 }, (_, n) => `{{char}}: Tea's on the stove, cup ${n}.`),
    "{{char}}: EXAMPLE-END.",
  ].join("\n");
  const cardData = JSON.stringify({
    name: "Kai",
    description: "Harbour keeper.",
    personality: "Dry, laconic.",
    mes_example: example,
  });
  const runtime = {
    resources: {
      listCharacters: async () => [{ id: "card-kai", data: cardData }],
      listPersonas: async () => [],
    },
    logger: { warn: () => undefined, info: () => undefined, error: () => undefined, debug: () => undefined },
  } as unknown as Parameters<typeof castOf>[0];
  const kai = normalizeUnit({ id: KAI, name: "Kai", cardId: "card-kai", pronouns: HE });

  // Default castOf (used by world plan / scenes) does not attach example dialogue.
  const [plain] = await castOf(runtime, [kai]);
  assert.equal(plain!.exampleDialogue, undefined);

  // Bible generation passes includeExamples: true and includes mes_example in P3's user prompt.
  const [forBible] = await castOf(runtime, [kai], { includeExamples: true });
  assert.match(forBible!.exampleDialogue ?? "", /Keep your boots dry/);
  const messages = bibleMessages({
    world: normalizeWorld({ premise: "Harbour town." }),
    player: normalizePlayer({ name: "Ines", pronouns: SHE }),
    member: forBible!,
    others: [],
  });
  assert.match(messages[1]!.content, /Example dialogue from the card .*voice only; not story events/u);
  assert.ok(messages[1]!.content.includes(forBible!.exampleDialogue!));
  assert.match(messages[1]!.content, /Keep your boots dry[\s\S]*cup 99[\s\S]*EXAMPLE-END/u);
});

/** A data URL whose bytes start as `kind`'s do (the server sniffs them), `size` bytes long. */
function pictureUrl(kind: "png" | "jpeg" | "gif", size = 64): string {
  const head = {
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpeg: [0xff, 0xd8, 0xff, 0xe0],
    gif: [0x47, 0x49, 0x46, 0x38],
  }[kind];
  const bytes = Buffer.alloc(size);
  Buffer.from(head).copy(bytes);
  return `data:image/${kind};base64,${bytes.toString("base64")}`;
}

/** A Bibles file as Export Bibles writes one: Kai and Rook (who names Kai in his web), and Ines, the protagonist. */
function biblesFile(): BibleFile {
  const kai = bible({
    role: "Lighthouse keeper of the north quay",
    web: { Rook: { history: "Rook pulled him from the water.", stance: "owes him", debt: "his life" } },
    intimacy: { preferences: ["slow"], attractions: ["hands"] },
  } as Partial<Bible>);
  return {
    format: BIBLE_FILE_FORMAT,
    version: BIBLE_FILE_VERSION,
    title: "The Lantern Court",
    player: { name: "Ines", pronouns: SHE, bible: fakePlayerBible(), portrait: pictureUrl("jpeg") },
    lis: [
      { name: "Kai", pronouns: HE, bible: kai, portrait: pictureUrl("png") },
      { name: "Rook", pronouns: HE, bible: bible({ role: "Harbour pilot" }) },
    ],
  };
}

test("#2925: a bibles file is refused whole for a wrong format or version, an invalid bible or an upload no avatar could be", async () => {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, calls } = createFakeRuntime({ documents: fake.documents });
  const call = routeHarness({ runtime, store, handle: createHandle(runtime.logger), images: fakeImages().images });
  const file = biblesFile();
  const read = await call("POST", "/bibles/read", { file });
  assert.equal(read.status, 200, JSON.stringify(read.body));
  const kept = read.body.bibles as BibleFile;
  assert.deepEqual(
    kept.lis.map((li) => [li.name, li.bible.role, !!li.portrait]),
    [
      ["Kai", "Lighthouse keeper of the north quay", true],
      ["Rook", "Harbour pilot", false],
    ],
  );
  assert.equal(kept.player?.bible.goal, fakePlayerBible().goal);

  const oneLi = (change: Partial<BibleFile["lis"][number]>) => ({ ...file, lis: [{ ...file.lis[0]!, ...change }] });
  const refused: Array<[string, unknown]> = [
    ["not a bibles file", { ...file, format: "otome-hearth-backup" }],
    ["a newer version", { ...file, version: BIBLE_FILE_VERSION + 1 }],
    ["no love interest", { ...file, lis: [] }],
    ["six love interests", { ...file, lis: Array.from({ length: 6 }, () => file.lis[1]!) }],
    ["a minor", oneLi({ bible: bible({ age: 17 }) })],
    ["a school role", oneLi({ bible: bible({ role: "High school student" }) })],
    ["a bible missing its mask", oneLi({ bible: { ...bible(), mask: undefined } as unknown as Bible })],
    ["a name over its cap", oneLi({ name: "K".repeat(201) })],
    ["a GIF portrait", oneLi({ portrait: pictureUrl("gif") })],
    ["a portrait over 2 MB", oneLi({ portrait: pictureUrl("png", 2 * 1024 * 1024 + 1) })],
    [
      "a text pretending to be a picture",
      oneLi({ portrait: `data:image/png;base64,${Buffer.from("hello there").toString("base64")}` }),
    ],
    ["a protagonist under 18", { ...file, player: { ...file.player!, bible: fakePlayerBible({ age: 16 }) } }],
  ];
  for (const [why, value] of refused) {
    const answer = await call("POST", "/bibles/read", { file: value });
    assert.equal(answer.status, 400, why);
    assert.equal(answer.body.code, "bad-request", why);
  }
  assert.equal(calls.length, 0, "reading a file never reaches the model");

  // Setup says what is wrong before it sends a file: not one, or one from a newer Otome Hearth.
  assert.equal(bibleFileProblem(file), null);
  assert.equal(bibleFileProblem({ format: "something-else", version: 1 }), "notBibles");
  assert.equal(bibleFileProblem([]), "notBibles");
  assert.equal(bibleFileProblem({ ...file, version: BIBLE_FILE_VERSION + 1 }), "newer");
});

test("#2925: a story started from a bibles file writes no bible for them, keeps their portraits and plans the world with their bibles", async () => {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime, calls } = createFakeRuntime({
    documents: fake.documents,
    replies: [
      JSON.stringify({
        ...plan,
        pieces: [
          { ...plan.pieces[0], li: "Kai" },
          { ...plan.pieces[1], li: "Rook" },
          { ...plan.pieces[2], li: "Sol" },
        ],
        web: [],
      }),
      JSON.stringify(bible({ pronouns: THEY })),
    ],
  });
  const uploaded: string[] = [];
  const images: ImageClient = {
    ...fakeImages().images,
    uploadToGallery: async ({ image, name }) => {
      uploaded.push(`${name}:${image.mime}`);
      return { id: `up${uploaded.length}`, url: `/api/global-gallery/file/up${uploaded.length}${image.ext}` };
    },
  };
  const call = routeHarness({ runtime, store, handle: createHandle(runtime.logger), images });
  const file = biblesFile();
  const setup: SetupInput = {
    premise: "Someone is putting out the harbour's lanterns.",
    language: "English",
    protagonist: { source: "bible", pronouns: THEY, traits: [], goal: "" },
    lis: [
      { source: "bible", index: 1, pronouns: THEY },
      { source: "bible", index: 0, pronouns: HE },
      { source: "archetype", archetype: "laughing-stranger", name: "Sol", pronouns: THEY },
    ],
    content: defaultContent(),
    images: { connectionId: "conn-img", rating: "sfw", ask: true, expressions: true },
    connections: { narration: "conn-text" },
    bibles: file,
  };

  const withoutFile = await call("POST", "/runs", { setup: { ...setup, bibles: undefined } });
  assert.equal(withoutFile.status, 400, "bible picks need the file");
  const twice = await call("POST", "/runs", { setup: { ...setup, lis: [setup.lis[0]!, setup.lis[0]!] } });
  assert.equal(twice.status, 400, "one of the file's love interests is one love interest at most");
  const missing = await call("POST", "/runs", {
    setup: { ...setup, lis: [{ source: "bible", index: 3, pronouns: HE }] },
  });
  assert.equal(missing.status, 400, "no such love interest in the file");
  assert.equal(calls.length, 0);

  const created = await call("POST", "/runs", { setup });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const runKey = String(created.body.run);
  const runId = runIdOf(runKey);
  await forgeSettled(runId);
  const view = (await call("GET", "/runs/:run", {}, runKey)).body.view as RunView;
  assert.equal(view.forge.phase, "ready");

  // Only the world plan and the archetype's bible are written: the file's people bring theirs.
  assert.equal(calls.length, 2);
  assert.match(calls[0]!.messages[0]!.content, /^You are the story architect/u);
  const planned = text(calls[0]!.messages);
  assert.match(planned, /BIBLE: \{[^\n]*"role":"Lighthouse keeper of the north quay"/u, "the plan reads Kai's bible");
  assert.doesNotMatch(planned, /"identityLine"/u, "never his look");
  assert.match(text(calls[1]!.messages), /Sol/u);

  const [rook, kai, sol] = view.lis;
  assert.deepEqual([rook!.name, kai!.name, sol!.name], ["Rook", "Kai", "Sol"]);
  const unit = async (li: string) => (await store.readDoc(unitId(runId, li), normalizeUnit))!;
  const kaiUnit = await unit(kai!.id);
  const rookUnit = await unit(rook!.id);
  assert.equal(kaiUnit.bible?.role, "Lighthouse keeper of the north quay");
  assert.deepEqual(Object.keys(kaiUnit.bible?.web ?? {}), [rook!.id], "a tie keyed by name still finds Rook's new id");
  assert.equal(kaiUnit.bible?.intimacy, undefined, "no intimacy block outside NSFW Heat");
  assert.deepEqual(rookUnit.pronouns, THEY);
  assert.deepEqual(rookUnit.bible?.pronouns, THEY, "the pronouns picked at setup, not the file's");
  assert.equal(kaiUnit.identityLine, bible().look.identityLine);
  assert.equal(kaiUnit.portrait, "/api/global-gallery/file/up1.png", "his portrait is his look");
  assert.equal(kaiUnit.art?.state, "ready");
  assert.equal(rookUnit.portrait, undefined, "no portrait in the file: painted as anyone's");

  const step = (id: string) => view.forge.steps.find((candidate) => candidate.id === id)?.state;
  assert.equal(step(`bible:${kai!.id}`), "done");
  assert.equal(step(`paint:${kai!.id}`), "done", "nothing pays to paint over his portrait");
  assert.equal(step(`paint:${rook!.id}`), "waiting-consent");
  assert.equal(step("paint:player"), "done");

  const player = (await store.readDoc(playerId(runId), normalizePlayer))!;
  assert.equal(player.name, "Ines");
  assert.equal(player.personaId, "");
  assert.equal(player.bible?.goal, fakePlayerBible().goal, "their bible came with them, so no call wrote it");
  assert.deepEqual(player.pronouns, THEY);
  assert.equal(player.portrait, "/api/global-gallery/file/up2.jpg");
  assert.deepEqual(uploaded, ["" + kai!.id + ":image/png", "protagonist:image/jpeg"]);
});

test("#2925: Export bibles keys each tie by place in the file, and setup takes the file's cast and protagonist but never keeps the file", () => {
  const row = { history: "Old rivals.", stance: "rivals", debt: "" };
  const stored = bible({
    web: { [MIR]: row, "li-gone-0000": row },
    intimacy: { preferences: ["slow"], attractions: ["hands"] },
  } as Partial<Bible>);
  assert.deepEqual(
    portableBible(stored, [KAI, MIR], false).web,
    { "#2": row },
    "by Mireille's place in the file; someone not in the story is left out",
  );
  assert.equal(portableBible(stored, [KAI, MIR], false).intimacy, undefined, "no intimacy block outside NSFW Heat");
  assert.deepEqual(portableBible(stored, [KAI, MIR], true).intimacy, stored.intimacy);

  const file = biblesFile();
  const draft = withImportedBibles({ ...emptyDraft(), premise: "Lanterns.", language: "English" }, file);
  assert.deepEqual(
    draft.lis.map((li) => [li.source, li.index, li.name, li.pronouns.preset]),
    [
      ["bible", 0, "Kai", "he"],
      ["bible", 1, "Rook", "he"],
    ],
  );
  assert.equal(draft.protagonist.mode, "bible");
  assert.equal(stepProblem(draft, "protagonist", 1), null);
  assert.equal(stepProblem(draft, "cast", 1), null);
  const input = toSetupInput(draft);
  assert.deepEqual(input.lis, [
    { source: "bible", index: 0, pronouns: HE },
    { source: "bible", index: 1, pronouns: HE },
  ]);
  assert.equal(input.protagonist.source, "bible");
  assert.equal(input.bibles, file, "the file goes along, and the server reads it again");
  assert.equal(toSetupInput(withoutImportedBibles(draft)).bibles, undefined);
  assert.deepEqual(withoutImportedBibles(draft).lis, []);
});

test("0.83.0: Export bibles saves each friend who has a bible after the love interests, and setup reads such a file without them", async () => {
  const ODILE = "li-odile-1234";
  const BRAM = "li-bram-5678";
  const odile = friendBible({
    role: "Harbour archivist",
    onLis: { [MIR]: { stance: "ships", why: "MIR-WHY" }, "li-gone-0000": { stance: "against", why: "gone" } },
  });
  const view = {
    world: { title: " The Lantern Court ", content: defaultContent() },
    player: { name: "Ines", pronouns: SHE, bible: fakePlayerBible(), portrait: "/p/ines.jpg" },
    lis: [
      { id: KAI, name: "Kai", pronouns: HE, portrait: "/p/kai.png" },
      { id: MIR, name: "Mireille", pronouns: SHE, portrait: "/p/mireille.png" },
    ],
    friends: [
      {
        id: ODILE,
        name: "Odile",
        pronouns: SHE,
        portrait: "/p/odile-cut.png",
        art: { state: "ready", url: "/p/odile.png" },
      },
      { id: BRAM, name: "Bram", pronouns: HE, portrait: "/p/bram.png" },
    ],
  } as unknown as RunView;
  const read: string[] = [];
  const picture = pictureUrl("png");
  const { file, missing } = await makeBibleFile(view, {
    liBible: async () => bible(),
    // Bram's bible is not written yet.
    friendBible: async (id) => (id === ODILE ? odile : null),
    dataUrl: async (url) => {
      read.push(url);
      return url === "/p/mireille.png" ? null : picture;
    },
  });
  assert.equal(file.title, "The Lantern Court");
  assert.deepEqual(
    file.lis.map((li) => [li.name, !!li.portrait]),
    [
      ["Kai", true],
      ["Mireille", false],
    ],
  );
  assert.equal(file.player?.name, "Ines");
  assert.deepEqual(
    file.friends,
    [{ name: "Odile", pronouns: SHE, bible: { ...odile, onLis: { "#2": odile.onLis[MIR]! } }, portrait: picture }],
    "her stance on Mireille keyed by Mireille's place in the file, nobody outside it, and Bram left out",
  );
  assert.equal(missing, 1, "Mireille's portrait could not be read");
  assert.ok(read.includes("/p/odile.png"), "a friend's base look, as a love interest's");
  assert.ok(!read.includes("/p/bram.png"), "nothing is read for a friend left out");
  const none = await makeBibleFile(
    { ...view, friends: [] },
    {
      liBible: async () => bible(),
      friendBible: async () => odile,
      dataUrl: async () => picture,
    },
  );
  assert.equal("friends" in none.file, false, "a story with no friends makes the file it always did");

  // Setup reads the file and drops its friends unread: the file's love interests and protagonist come in as before.
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime } = createFakeRuntime({ documents: fake.documents });
  const call = routeHarness({ runtime, store, handle: createHandle(runtime.logger), images: fakeImages().images });
  const unchecked = { ...file, friends: [...file.friends!, { name: "", bible: { age: 12 } }] };
  const answer = await call("POST", "/bibles/read", { file: unchecked });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const kept = answer.body.bibles as BibleFile;
  assert.equal("friends" in kept, false);
  assert.deepEqual(
    kept.lis.map((li) => li.name),
    ["Kai", "Mireille"],
  );
  assert.equal(kept.player?.name, "Ines");
  assert.equal(bibleFileProblem(file), null);

  // The largest cast, every portrait at the upload cap, still fits in a file setup reads.
  const full = await makeBibleFile(
    {
      ...view,
      lis: Array.from({ length: LIS_MAX }, (_, index) => ({
        id: `li-${index}`,
        name: "Li",
        pronouns: HE,
        portrait: "/p",
      })),
      friends: Array.from({ length: LIS_MAX }, (_, index) => ({
        id: `fr-${index}`,
        name: "Fr",
        pronouns: HE,
        portrait: "/p",
      })),
    } as unknown as RunView,
    {
      liBible: async () => bible(),
      friendBible: async () => odile,
      dataUrl: async () => pictureUrl("png", PLAYER_AVATAR_MAX_BYTES),
    },
  );
  assert.equal(full.missing, 0);
  assert.equal(full.file.friends?.length, LIS_MAX);
  assert.ok(full.file.player?.portrait && full.file.lis.every((li) => li.portrait));
  assert.ok(Buffer.byteLength(JSON.stringify(full.file)) <= BIBLE_FILE_BYTES_MAX, "eleven portraits at the cap");
});

test("#2925: a kept draft keeps whoever came from the bibles file, and You and Cast ask for the file again", () => {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  const browser = globalThis as { window?: unknown };
  const before = browser.window;
  browser.window = { localStorage: storage };
  try {
    const base = { ...emptyDraft(), premise: "Lanterns.", language: "English" };
    const persona = { ...base, protagonist: { ...base.protagonist, personaId: "persona-ines", name: "Ines" } };
    const quiz = { ...base, protagonist: { ...base.protagonist, mode: "quiz" as const, newName: "Wren" } };
    const file = biblesFile();
    for (const [who, start] of [
      ["a persona", persona],
      ["someone new", quiz],
    ] as const) {
      saveDraft(withImportedBibles(start, file));
      assert.doesNotMatch([...items.values()].join("\n"), /otome-hearth-bibles/u, `${who}: the file is not kept`);
      const kept = loadDraft()!;
      assert.equal(kept.imported, null, who);
      assert.equal(kept.protagonist.mode, "bible", `${who}: still the file's protagonist`);
      assert.equal(stepProblem(kept, "protagonist", 1), "ui.otomeForge.setup.needBiblesFile", who);
      assert.equal(kept.protagonist.personaId, start.protagonist.personaId, `${who}: the persona pick is kept`);
      assert.equal(kept.protagonist.newName, start.protagonist.newName, `${who}: the new name is kept`);
      assert.deepEqual(
        kept.lis.map((li) => [li.source, li.index, li.name]),
        [
          ["bible", 0, "Kai"],
          ["bible", 1, "Rook"],
        ],
        `${who}: the file's love interests stay in the cast`,
      );
      assert.equal(stepProblem(kept, "cast", 1), "ui.otomeForge.setup.needBiblesFile", who);
      const again = withImportedBibles(kept, file);
      assert.equal(stepProblem(again, "protagonist", 1), null, `${who}: importing again settles You`);
      assert.equal(stepProblem(again, "cast", 1), null, `${who}: importing again settles Cast`);
    }

    // The same file imported again keeps what the player chose since: Kai taken out, an archetype added, their own
    // pronouns for the file's protagonist.
    const chosen = withImportedBibles(persona, file);
    const sol: DraftLi = {
      key: "sol",
      source: "archetype",
      cardId: "",
      archetype: "laughing-stranger",
      name: "Sol",
      avatarUrl: null,
      notes: "",
      pronouns: { preset: "they", custom: { subject: "", object: "", possessive: "" } },
    };
    const they = { preset: "they" as const, custom: { subject: "", object: "", possessive: "" } };
    saveDraft({ ...chosen, lis: [chosen.lis[1]!, sol], protagonist: { ...chosen.protagonist, pronouns: they } });
    const back = withImportedBibles(loadDraft()!, file);
    assert.equal(back.imported, file);
    assert.deepEqual(
      back.lis.map((li) => [li.source, li.index, li.name]),
      [
        ["bible", 1, "Rook"],
        ["archetype", undefined, "Sol"],
      ],
      "the cast as the player left it",
    );
    assert.equal(back.protagonist.mode, "bible");
    assert.deepEqual(back.protagonist.pronouns, they);
    assert.equal(stepProblem(back, "cast", 1), null);
    // A persona picked in You instead of the file's protagonist stays picked.
    saveDraft({ ...chosen, protagonist: { ...chosen.protagonist, mode: "persona" } });
    assert.equal(withImportedBibles(loadDraft()!, file).protagonist.mode, "persona");
    // Another file, whose places hold other people, is imported afresh.
    saveDraft({ ...chosen, lis: [chosen.lis[1]!, sol] });
    const other = { ...file, lis: [file.lis[1]!, file.lis[0]!] };
    assert.deepEqual(
      withImportedBibles(loadDraft()!, other).lis.map((li) => [li.index, li.name]),
      [
        [0, "Rook"],
        [1, "Kai"],
      ],
    );
  } finally {
    browser.window = before;
  }
  // A damaged pick from the file is dropped: no place, a place past the cast's size, or one that isn't whole.
  const kept = (index: unknown) => readDraft({ version: 1, lis: [{ source: "bible", index, name: "Kai" }] }).lis;
  assert.deepEqual(kept(undefined), []);
  assert.deepEqual(kept(5), []);
  assert.deepEqual(kept(1.5), []);
  assert.deepEqual(
    kept(4).map((li) => li.index),
    [4],
  );
});

test("#2925: two love interests of one name keep their own ties through a bibles file", async () => {
  const [firstKai, secondKai, rookId] = ["li-kai-aa11", "li-kai-bb22", "li-rook-cc33"];
  const toFirst = { history: "Pulled him from the water.", stance: "owes him", debt: "his life" };
  const toSecond = { history: "Sank his boat.", stance: "wary", debt: "" };
  const cast = [firstKai, secondKai, rookId];
  const rookBible = bible({ role: "Harbour pilot", web: { [firstKai]: toFirst, [secondKai]: toSecond } });
  const file: BibleFile = {
    format: BIBLE_FILE_FORMAT,
    version: BIBLE_FILE_VERSION,
    player: { name: "Ines", pronouns: SHE, bible: fakePlayerBible() },
    lis: [
      { name: "Kai", pronouns: HE, bible: portableBible(bible(), cast, false) },
      { name: "Kai", pronouns: HE, bible: portableBible(bible(), cast, false) },
      { name: "Rook", pronouns: HE, bible: portableBible(rookBible, cast, false) },
    ],
  };
  assert.deepEqual(file.lis[2]!.bible.web, { [bibleFileKey(0)]: toFirst, [bibleFileKey(1)]: toSecond });

  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime } = createFakeRuntime({ documents: fake.documents, replies: [JSON.stringify(plan)] });
  const call = routeHarness({ runtime, store, handle: createHandle(runtime.logger), images: fakeImages().images });
  const created = await call("POST", "/runs", {
    setup: {
      premise: "Someone is putting out the harbour's lanterns.",
      language: "English",
      protagonist: { source: "bible", pronouns: SHE, traits: [], goal: "" },
      // Picked in another order than the file's, so a place in the file is never a place in the new cast.
      lis: [
        { source: "bible", index: 2, pronouns: HE },
        { source: "bible", index: 1, pronouns: HE },
        { source: "bible", index: 0, pronouns: HE },
      ],
      content: defaultContent(),
      images: { connectionId: "conn-img", rating: "sfw", ask: true, expressions: true },
      connections: { narration: "conn-text" },
      bibles: file,
    } satisfies SetupInput,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const runId = runIdOf(String(created.body.run));
  const [rook, second, first] = (created.body.view as RunView).lis;
  assert.deepEqual([rook!.name, second!.name, first!.name], ["Rook", "Kai", "Kai"]);
  assert.notEqual(first!.id, second!.id);
  const rookUnit = (await store.readDoc(unitId(runId, rook!.id), normalizeUnit))!;
  assert.deepEqual(
    rookUnit.bible?.web,
    { [first!.id]: toFirst, [second!.id]: toSecond },
    "each tie reaches the Kai it was about",
  );
  await forgeSettled(runId);

  // A tie to a place nobody was taken from is dropped, never read as a name: here someone taken from #3 is called "#2".
  const named = checkBible(bible({ web: { "#2": toSecond, "#3": toFirst } }), {
    others: [{ id: "li-x-dd44", name: "#2", key: bibleFileKey(2) }],
  });
  assert.ok(typeof named !== "string");
  assert.deepEqual(named.web, { "li-x-dd44": toFirst });
});

test("#2925: a portrait from a bibles file is never painted over when Settings adds an image connection later", async () => {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  const store = createOtomeStore(fake.documents);
  const { runtime } = createFakeRuntime({ documents: fake.documents, replies: [JSON.stringify(plan)] });
  const { images, paid } = fakeImages();
  const call = routeHarness({
    runtime,
    store,
    handle: createHandle(runtime.logger),
    images: {
      ...images,
      uploadToGallery: async ({ name }) => ({ id: name, url: `/api/global-gallery/file/${name}.png` }),
    },
  });
  const created = await call("POST", "/runs", {
    setup: {
      premise: "Someone is putting out the harbour's lanterns.",
      language: "English",
      protagonist: { source: "bible", pronouns: SHE, traits: [], goal: "" },
      lis: [
        { source: "bible", index: 0, pronouns: HE },
        { source: "bible", index: 1, pronouns: HE },
      ],
      content: defaultContent(),
      images: { connectionId: null, rating: "sfw", ask: true, expressions: false },
      connections: { narration: "conn-text" },
      bibles: biblesFile(),
    } satisfies SetupInput,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const runKey = String(created.body.run);
  const runId = runIdOf(runKey);
  await forgeSettled(runId);
  const [kai, rook] = (created.body.view as RunView).lis;

  const saved = await call("POST", "/runs/:run/settings", { images: { connectionId: "conn-img" } }, runKey);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const steps = Object.fromEntries(
    (await store.readDoc(worldId(runId), normalizeWorld))!.forge.steps.map((step) => [step.id, step.state]),
  );
  assert.equal(steps[`paint:${kai!.id}`], "done", "his portrait came with him");
  assert.equal(steps[`paint:${rook!.id}`], "waiting-consent", "no portrait in the file: painted as anyone's");
  assert.equal(steps["paint:player"], "done");
  assert.equal(paid.length, 0);
});

test("#2925: an imported love interest's alternate form exists before the forge starts, so his painted portrait queues its paint", async () => {
  const fake = createFakeDocuments();
  fake.seedGachaForgeIndex();
  // The form's item is written slowly: had the forge started first, his portrait would be painted before it existed.
  const documents: typeof fake.documents = {
    ...fake.documents,
    create: async (input) => {
      const run = /^(.+):item:alt-form-/u.exec(input.id)?.[1];
      if (run) {
        await forgeSettled(run);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return fake.documents.create(input);
    },
  };
  const store = createOtomeStore(documents);
  const { runtime } = createFakeRuntime({ documents, replies: [JSON.stringify(plan)] });
  const outfits: string[] = [];
  const call = routeHarness({
    runtime,
    store,
    handle: createHandle(runtime.logger),
    images: {
      ...fakeImages().images,
      generateOutfit: async (request) => {
        outfits.push(request.name);
        return { id: "alt-1", url: "/api/global-gallery/file/alt-1.png" };
      },
    },
  });
  const file = biblesFile();
  const form = { name: "Storm Warden", visualDescription: "a cloak of sea spray, lantern eyes", keepLikeness: true };
  file.lis[0] = { ...file.lis[0]!, bible: { ...file.lis[0]!.bible, alternateForm: form } };
  delete file.lis[0]!.portrait;
  const created = await call("POST", "/runs", {
    setup: {
      premise: "Someone is putting out the harbour's lanterns.",
      language: "English",
      protagonist: { source: "bible", pronouns: SHE, traits: [], goal: "" },
      lis: [
        { source: "bible", index: 0, pronouns: HE },
        { source: "bible", index: 1, pronouns: HE },
      ],
      content: defaultContent(),
      images: { connectionId: "conn-img", rating: "sfw", ask: false, expressions: false },
      connections: { narration: "conn-text" },
      bibles: file,
    } satisfies SetupInput,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const runId = runIdOf(String(created.body.run));
  const kai = (created.body.view as RunView).lis[0]!;
  await forgeSettled(runId);
  const item = () => store.readDoc(itemId(runId, altFormItemId(kai.id)), normalizeItem);
  for (let waited = 0; (await item())?.art?.state !== "ready" && waited < 3000; waited += 5) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal((await item())?.art?.state, "ready", "his alternate form is painted after his portrait");
  assert.equal((await item())?.spoilered, true, "and stays hidden in the Wardrobe");
  assert.equal(outfits.length, 1);
});

test("#2925: a made file is saved from the tap: the iPhone's share sheet, else the Engine's download, else the browser's", async () => {
  type Saved = { blob: Blob; file: File; filename: string; url: string };
  const calls: Array<[string, ...unknown[]]> = [];
  const host: { services?: unknown } = {};
  const scope = globalThis as { otomeSaveHost?: unknown; document?: unknown };
  scope.otomeSaveHost = host;
  registerHooks({
    resolve: (specifier, context, next) =>
      specifier === "marinara:host" || specifier === "react"
        ? { url: `stub:${specifier}`, shortCircuit: true }
        : next(specifier, context),
    load: (url, context, next) =>
      url === "stub:marinara:host"
        ? { format: "module", source: "export const host = globalThis.otomeSaveHost;", shortCircuit: true }
        : url === "stub:react"
          ? { format: "module", source: "export const useEffect = () => {}, useState = () => [];", shortCircuit: true }
          : next(url, context),
  });
  const { saveFileToDevice } =
    await import("../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/image-download.ts");
  const service = (ios: boolean) => ({
    downloadUrlToDevice: async () => {
      throw new TypeError("connect-src refuses fetch of a blob URL");
    },
    prepareImageSave: async () => {
      throw new Error("a made file is never fetched");
    },
    savePreparedImageToDevice: async (prepared: Saved) => void calls.push([ios ? "share" : "save", prepared]),
    shouldUseIosImageShare: () => ios,
  });
  const file = new File(["{}"], "otome-hearth-bibles-lanterns.json", { type: "application/json" });

  host.services = { imageDownloads: service(true) };
  const sharing = saveFileToDevice(file);
  // Nothing was awaited yet: the share sheet is asked for inside the tap that called it.
  assert.equal(calls.length, 1, "the iPhone's share starts before the first await");
  const [kind, prepared] = calls[0] as [string, Saved];
  assert.equal(kind, "share");
  assert.equal(prepared.file, file);
  assert.equal(prepared.blob, file);
  assert.equal(prepared.filename, "otome-hearth-bibles-lanterns.json");
  assert.match(prepared.url, /^blob:/u);
  await sharing;

  calls.length = 0;
  host.services = { imageDownloads: service(false) };
  // #3017: the Engine saves the file's bytes directly on desktop and Android, with no fetch of its blob URL.
  await saveFileToDevice(file);
  assert.equal(calls.length, 1);
  const [action, saved] = calls[0] as [string, Saved];
  assert.equal(action, "save");
  assert.equal(saved.file, file);
  assert.equal(saved.blob, file);
  assert.equal(saved.filename, file.name);

  calls.length = 0;
  host.services = {};
  const link = { href: "", download: "", rel: "", click: () => calls.push(["click", link.download]), remove() {} };
  scope.document = { createElement: () => link, body: { append() {} } };
  try {
    await saveFileToDevice(file);
  } finally {
    delete scope.document;
  }
  assert.deepEqual(calls, [["click", "otome-hearth-bibles-lanterns.json"]], "an Engine without the service downloads");
});
