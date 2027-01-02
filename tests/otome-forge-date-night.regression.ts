// Otome Hearth's dates (#2303, won from Wish and played with whoever the player takes): a date of three scenes is one
// plan call and three beats (4 model calls); each date beat has one choice scored by option index, the scores never
// reach the client before the date ends, and a date never ends on a big choice; the outcome follows the total of the
// first-play picks; every outcome pays once (a replay pays nothing), its Starlight within the day's cap and its
// affection in full (#2608), never counted toward the games' daily cap; a date is written once
// per love interest: the same company again is refused, and a company with someone new writes a new playthrough whose
// affection is split among its first-timers; a date taken with several has them in every scene, is scored for them
// together and is remembered by each of them; a pulled date goes to its item's place with its item's scenes, and a 5★
// date's scene before its last holds its key image; a Date Night evening saved before #2303 still plays, mends a
// rupture on a good or great outcome when it was Make it right, and pays; a pulled date is never Make it right; a date
// is its love interest's own memory (a `character-story` source, titled private) that another love interest's prompts
// never see beyond the overview; P26 and the date's scenes see the state as its love interest may know it
// (ownView); starting twice plans once; and the keepsake paints only on request, once, through the image client.
// #2128: a gift from the Shop is spent once, by the write that saves a new date (never by a resumed one, a refused one
// or a failed plan), refused before anything is asked of the model when she has none (or for the aphrodisiac under
// SFW Heat), given in the date's first scene as P26 plans it and each scene's own task says, never written on the
// relationship ledger (where Home, Read Him and Read Me would read it), and pays its own affection once, uncapped; a
// date without one keeps every prompt as it was.
// #2933: a date she plans herself takes each love interest once a local week (from Monday), counted by the write that
// saves it (a refused or failed plan takes nobody), pays as a won date does with its affection split among everyone
// on it, goes where she picked (never "they choose"), and reaches P26 with her words in the three approved lines only
// when she wrote some.
// #2939: a won date or his invitation's, cancelled before the write that saves it, spends no gift, keeps no date and
// leaves his invitation waiting; one cancelled while that write lands is returned (and his invitation accepted).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import { forgeDayKey, forgeWeekKey } from "@forge-kit/time-zone-server.mjs";
import type {
  ChapterNode,
  Grievance,
  LiState,
  RunState,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  defaultContent,
  type ContentSettings,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  dateOutcome,
  type DatePlan,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/dates.ts";
import {
  ACTIVITY_STARLIGHT_DAILY_CAP,
  OUTSIDE_AFFECTION_DAILY_CAP,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import {
  onePerRoom,
  placeLocations,
  roomsNear,
  samePlace,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/places.ts";
import type { GiftId } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/shop.ts";
import type { Item } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import type {
  ImageClient,
  PortraitRequest,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  chapterId,
  chatId,
  itemId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  paintPlaceNow,
  placeKey,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/places.ts";
import {
  beatMessages,
  datePlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import {
  DatePlanReplySchema,
  normalizeDatePlanReply,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/date-night.ts";
import { registerClawRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/claw.ts";
import { registerDateRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/dates.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { fakeImages as placeImages, until } from "./fixtures/otome-forge-art.ts";
import { registerStoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/story.ts";
import {
  defaultLiState,
  normalizeState,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeThread } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/chat.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  normalizeWorld,
  PLACES_MAX,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  effectsOf,
  normalizeBeatReply,
  scoresOf,
  type BeatContext,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/beats.ts";
import {
  readStorySources,
  recallText,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";
import type { BeatReply } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/replies.ts";
import {
  CAST,
  HE,
  KAI,
  MIR,
  MIREILLE_ONLY,
  SHE,
  SOL,
  at,
  holdModel,
  bible,
  json,
  storyWorld,
  withMireillesPrivateRows,
} from "./fixtures/otome-forge-story.ts";
import { AGE_WORDS, cgWriterCalls } from "./fixtures/otome-forge-fakes.ts";

// #2066: a story prompt opens with the shared story context, then its own instructions: both are system messages.
const system = (messages: CapabilityLanguageModelMessage[]) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
const isDatePlanner = (messages: CapabilityLanguageModelMessage[]) => /You plan one DATE/.test(system(messages));
const nodeOf = (messages: CapabilityLanguageModelMessage[]) =>
  Number(/Narrate node (\d+) of/.exec(messages.at(-1)!.content)?.[1] ?? 1) - 1;

function datePlan(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Jellyfish Hour",
    place: "The Lantern Aquarium",
    tags: [],
    goesWrong: false,
    beats: [
      { guide: "They slip in after closing; Kai pretends not to know the night guard." },
      { guide: "At the great tank Kai wants to talk about anything but the north light." },
      { guide: "Walking out, Kai decides how much of tonight to keep." },
    ],
    keepsake: { brief: "The two of them in silhouette before the jellyfish tank, blue light, from behind." },
    ...changes,
  };
}

/** A date beat: three lines and one choice whose options score 1, 0 and −1 (option-1, -2, -3). */
function dateBeat(node: number, changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    musicMood: "date",
    places: [{ name: "The Lantern Aquarium", tags: "aquarium, blue light, no humans" }],
    segments: [
      { speaker: "", text: `Scene ${node + 1}: the tanks glow.`, place: "The Lantern Aquarium" },
      { speaker: "Kai", text: `Line ${node + 1} from Kai.`, expression: "tender" },
      { speaker: "Ines", text: "I'm glad we came." },
    ],
    choices: [
      {
        kind: "small",
        at: 1,
        options: [
          {
            text: "Ask about the old harbour maps",
            selection: { kind: "dialogue", text: "Show me where the old harbour was." },
            segments: [{ speaker: "Kai", text: `It never goes out (${node + 1}).` }],
            score: 1,
          },
          {
            text: "Talk about the weather",
            selection: { kind: "dialogue", text: "Cold tonight." },
            segments: [{ speaker: "Kai", text: "Hm." }],
            score: 0,
          },
          {
            text: "Pity him",
            selection: { kind: "dialogue", text: "You must be so lonely." },
            segments: [{ speaker: "Kai", text: "Don't." }],
            score: -1,
          },
        ],
      },
    ],
    ...changes,
  };
}

/** Answers every call: the date plan for P26, `beat(node)` for the narrator. */
function router(
  plan: () => Record<string, unknown> = () => datePlan(),
  beat: (node: number) => Record<string, unknown> = (node) => dateBeat(node),
) {
  return Array.from(
    { length: 60 },
    () => (messages: CapabilityLanguageModelMessage[]) =>
      json(isDatePlanner(messages) ? plan() : beat(nodeOf(messages))),
  );
}

/** An image client that counts paid calls; `hold` makes the next paint wait, `fail` makes it throw. */
function fakeImages() {
  const paid: PortraitRequest[] = [];
  const deleted: string[] = [];
  const control = { fail: false, hold: null as Promise<void> | null };
  const paint = async (request: PortraitRequest) => {
    paid.push(request);
    if (control.hold) await control.hold;
    if (control.fail) throw new Error("the image provider is down");
    return { url: `/api/global-gallery/file/keepsake-${paid.length}.png`, id: `keepsake${paid.length}` };
  };
  const client: ImageClient = {
    generatePortrait: paint,
    // The keepsake is a scene of the two of them, painted as a story CG is.
    generateBannerArt: (request) => paint(request as unknown as PortraitRequest),
    async styleProfile() {
      return { styleText: "", positiveTags: "", negativeTags: "" };
    },
    async deleteGalleryImage(id) {
      deleted.push(id);
      return true;
    },
    async characterCard() {
      return null;
    },
    async personaAvatar() {
      return "";
    },
    // Only an outfit's cut-out (the fake cutter's) loads, so a keepsake sends it.
    async cardAvatarImage(path) {
      return path.endsWith(".cut.png") ? { mime: "image/png", base64: "iVBORw0KGgo=" } : null;
    },
  };
  return { client, paid, deleted, control };
}

/** The story, date and play routes on a fake router; `call` answers like Fastify ({status, body}). */
function routes(deps: RouteDeps, runKey: string) {
  const table = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => void table.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => void table.set(`POST ${path}`, handler),
  };
  registerStoryRoutes(router, deps);
  registerDateRoutes(router, deps);
  registerRunRoutes(router, deps);
  registerClawRoutes(router, deps);
  return async (method: "GET" | "POST", path: string, body: object = {}, params: Record<string, string> = {}) => {
    const handler = table.get(`${method} ${path}`);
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
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: { run: runKey, ...params },
        query: method === "GET" ? { ...fields, ...body } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

async function dateWorld(
  runKey: string,
  {
    lis = {},
    plan,
    beat,
    images = false,
    content,
  }: {
    lis?: Record<string, Partial<LiState>>;
    plan?: () => Record<string, unknown>;
    beat?: (node: number) => Record<string, unknown>;
    images?: boolean;
    content?: ContentSettings;
  } = {},
) {
  const t = await storyWorld({
    runKey,
    lis,
    replies: router(plan, beat),
    cancellation: true,
    ...(content ? { content } : {}),
  });
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    identityLine: "tall man, salt-white hair, grey eyes",
    outfitLine: "dark keeper's coat",
    bible: {
      ...unit.bible!,
      likes: ["old harbour maps", "quiet company"],
      dislikes: ["being pitied"],
      look: { ...unit.bible!.look, presentation: "man" },
    },
  }));
  if (images) {
    await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      images: { ...world.images, connectionId: "conn-image" },
    }));
  }
  const art = fakeImages();
  // A free cut-out as the Engine's sprite cleanup makes it: a keepsake sends each person's outfit cut out.
  const cutouts: CutoutClient = {
    cutOut: async (url) => ({ url: `${url}.cut.png`, id: `cut-${url}` }),
    deleteGalleryImage: async () => true,
  };
  const deps: RouteDeps = { ...t.deps, images: art.client, cutouts };
  // #2303: a date won from Wish, owned: three scenes at the aquarium, as Date Night's evenings were.
  await giveDate(t, DATE_ITEM);
  return { ...t, deps, art, call: routes(deps, runKey) };
}

type DateWorld = Awaited<ReturnType<typeof dateWorld>>;

/** The Dates banner's first 4★, won: three scenes at the aquarium. */
const DATE_ITEM = "dates-0-a3";

/** Writes a date won from Wish and owns it: a 4★ place by default, `changes` for a 5★ scenario or more scenes. */
async function giveDate(
  t: { store: Awaited<ReturnType<typeof storyWorld>>["store"]; runId: string },
  id: string,
  changes: Partial<Item> = {},
) {
  const item: Item = {
    id,
    kind: "date4",
    banner: id.replace(/-(?:f|a[1-3])$/, ""),
    li: null,
    title: "Jellyfish Hour",
    premise: "An evening at the night aquarium after closing, among the jellyfish.",
    place: { name: "The Lantern Aquarium", tags: "night aquarium, blue light, jellyfish, no people" },
    scenes: 3,
    art: null,
    story: null,
    createdAt: at,
    ...changes,
  };
  await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, id)), normalizeItem, () => item);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, items: [...new Set([...state.owned.items, id])] },
  }));
  return item;
}

const START = { item: DATE_ITEM, cast: [KAI], herLook: "base" };
const beatPath = "/runs/:run/chapters/:key/beats/:i";

async function startDate(t: DateWorld, body: Record<string, unknown> = START) {
  const started = await t.call("POST", "/runs/:run/dates/pulled", body);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  return started.body;
}

/** Reads the date's beats in order from `from`, picking `option-<pick>` in each, then lets the lookahead settle. */
async function playDate(t: DateWorld, key: string, picks: number[], from = 0) {
  for (const [index, pick] of picks.entries()) {
    const params = { key, i: String(from + index) };
    const served = await t.call("POST", beatPath, {}, params);
    assert.equal(served.status, 200, JSON.stringify(served.body));
    assert.equal("scores" in served.body.beat, false, "a date beat's scores never reach the client");
    assert.equal(JSON.stringify(served.body).includes('"score"'), false);
    const chosen = await t.call("POST", `${beatPath}/choose`, { choice: "choice-1", option: `option-${pick}` }, params);
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    assert.equal(JSON.stringify(chosen.body).includes('"score"'), false);
    const read = await t.call("POST", `${beatPath}/read`, { segment: 99 }, params);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    // A date's beats pay nothing on their own: the date pays once, when it is finished.
    assert.deepEqual(read.body.grants, []);
  }
  await t.settle();
}

const finish = (t: DateWorld, key: string) => t.call("POST", "/runs/:run/dates/:key/finish", {}, { key });

/**
 * A rupture the protagonist holds (from before #2156): Make it right dates are hers alone now, since one he holds keeps
 * every date with him waiting.
 */
const rupture = (): Partial<LiState> => {
  const grievance: Grievance = {
    id: "g-main-1-4-0",
    li: KAI,
    by: "protagonist",
    text: "She read the letters he burned.",
    severity: "rupture",
    opened: "main-1/4",
    status: "open",
  };
  return { grievances: [grievance], rupture: { grievanceId: grievance.id, since: at } };
};

// ── Scoring ──

const context = (date?: { goesWrong: boolean }, last = false): BeatContext => ({
  node: { i: 0, kind: "beat", guide: "", cast: [KAI] },
  units: [{ id: KAI, name: "Kai" }],
  state: normalizeState({ lis: { [KAI]: {} } }),
  last,
  ...(date ? { date } : {}),
});

test("a routine Date choice cannot hide the planned scene or use a stray quote to skip it", () => {
  const planned = { ...context({ goesWrong: false }, true), explicitSources: ["Not here."] };
  const draft = dateBeat(2) as any;
  const check = () => normalizeBeatReply(draft, planned);
  for (const fragment of ["here", ".", "Not"]) {
    draft.limited = fragment;
    assert.equal(typeof check(), "string", fragment);
  }
  draft.limited = "  not   here. ";
  assert.equal(typeof check(), "object", "the complete boundary still counts with different spacing and case");
  delete draft.limited;

  const evidence = [
    { speaker: "", text: "The rain falls.", intimate: "rain" },
    { speaker: "", text: "A lantern swings.", intimate: "lantern" },
  ];
  draft.segments = evidence;
  assert.equal(typeof check(), "string", "two isolated words do not describe an action");
  evidence[0]!.intimate = "rain falls";
  assert.equal(typeof check(), "object", "a short phrase on one of the two lines suffices");

  draft.segments = dateBeat(2).segments;
  const choice = draft.choices[0];
  choice.options[0].segments = evidence;
  assert.equal(typeof check(), "string", "asking about maps must not decide whether the scene happens");
  choice.options[0].text = "Stay together";
  choice.options[1].text = "Go home";
  choice.options.length = 2;
  choice.consent = true;
  const optIn = check();
  assert.ok(typeof optIn !== "string", String(optIn));
  assert.equal(optIn.choices[0]!.options[1]!.text, "Go home.");
  assert.doesNotMatch(JSON.stringify(optIn), /"consent"|"intimate"/);
  choice.options[1].segments = evidence;
  assert.equal(typeof check(), "string", "a consent choice must leave a way to decline");
});

test("a date beat's scores are read by option index, and its choice follows the date's rules", () => {
  const reply = dateBeat(0) as unknown as BeatReply;
  const beat = normalizeBeatReply(reply, context({ goesWrong: false }));
  assert.ok(typeof beat !== "string", String(beat));
  assert.deepEqual(scoresOf(reply, beat.choices), { "choice-1": { "option-1": 1, "option-2": 0, "option-3": -1 } });
  // A score written as text still reads; one out of range makes the reply go back for its repair turn.
  const texty = dateBeat(0) as any;
  texty.choices[0].options[0].score = "1";
  const read = normalizeBeatReply(texty, context({ goesWrong: false }));
  assert.ok(typeof read !== "string");
  assert.equal(scoresOf(texty, read.choices)["choice-1"]!["option-1"], 1);

  const refused = (changes: (raw: any) => void, last = false) => {
    const raw = dateBeat(0) as any;
    changes(raw);
    return normalizeBeatReply(raw, context({ goesWrong: false }, last));
  };
  assert.match(String(refused((raw) => delete raw.choices)), /exactly ONE small choice/);
  assert.match(
    String(refused((raw) => raw.choices.push({ ...structuredClone(raw.choices[0]), at: 2 }))),
    /exactly ONE small choice/,
  );
  assert.match(String(refused((raw) => delete raw.choices[0].options[1].score)), /needs a "score"/);
  assert.match(String(refused((raw) => (raw.choices[0].options[2].score = 2))), /needs a "score"/);
  assert.match(String(refused((raw) => (raw.choices[0].options[0].score = 0))), /must score 1/);
  // A date's last scene never ends on a big choice (the kit's terminal is off for dates).
  const big = refused((raw) => {
    raw.choices = [
      {
        kind: "big",
        at: 2,
        options: [
          { text: "Stay", selection: { kind: "action", text: "You stay." }, segments: [], score: 1 },
          { text: "Go", selection: { kind: "action", text: "You go." }, segments: [], score: 0 },
        ],
      },
    ];
  }, true);
  assert.equal(typeof big, "string");
  // Outside a date nothing of this applies: no choice at all is fine.
  const plain = dateBeat(0) as any;
  delete plain.choices;
  assert.notEqual(typeof normalizeBeatReply(plain, context()), "string");
});

test("a date opens a grievance only when it was planned to go wrong, and then only a minor one", () => {
  const reply = dateBeat(0) as any;
  reply.choices[0].options[2].effects = [
    { li: KAI, trust: -1, grievance: { by: "li", text: "She pitied him.", severity: "rupture" } },
  ];
  for (const [date, expected] of [
    [{ goesWrong: false }, undefined],
    [{ goesWrong: true }, "minor"],
    [undefined, "rupture"],
  ] as const) {
    const beat = normalizeBeatReply(reply, context(date));
    assert.ok(typeof beat !== "string");
    const effect = effectsOf(reply, beat.choices, context(date))["choice-1"]!["option-3"]![0]!;
    assert.equal(effect.trust, -1);
    assert.equal(effect.grievance?.severity, expected);
  }
});

test("the outcome follows the total of the picks: 2 or more is great, 0 or 1 good, below 0 awkward", () => {
  assert.deepEqual(
    [3, 2, 1, 0, -1, -3].map((total) => dateOutcome(total)),
    ["great", "great", "good", "good", "awkward", "awkward"],
  );
  // #2303: a won date has 1 to 6 scenes; great takes the same share of its best total, so a one-scene date can be great.
  const lowestGreat = [1, 2, 3, 4, 5, 6].map((scenes) => {
    const great = [-1, 0, 1, 2, 3, 4, 5, 6].find((total) => dateOutcome(total, scenes) === "great")!;
    assert.equal(dateOutcome(great - 1, scenes), great - 1 >= 0 ? "good" : "awkward");
    return great;
  });
  assert.deepEqual(lowestGreat, [1, 2, 2, 3, 4, 4]);
  assert.equal(dateOutcome(-1, 1), "awkward");
});

// ── A whole date ──

test("0.38.0: a date's scene is rewritten after its pick, and the pick is taken back", async () => {
  const t = await dateWorld("r-mg5date-rewr01");
  const started = await startDate(t);
  const key = started.date.key;
  const params = { key, i: "0" };
  const state = async () => (await t.store.readDoc(stateId(t.runId), normalizeState))!;
  assert.equal((await t.call("POST", beatPath, {}, params)).status, 200);
  const before = await state();
  const picked = await t.call("POST", `${beatPath}/choose`, { choice: "choice-1", option: "option-1" }, params);
  assert.equal(picked.status, 200, JSON.stringify(picked.body));
  assert.equal(picked.body.beat.rewritable, undefined, "a date's pick leaves its scene rewritable");
  const rewritten = await t.call("POST", beatPath, { rewrite: true }, params);
  assert.equal(rewritten.status, 200, JSON.stringify(rewritten.body));
  assert.equal(rewritten.body.beat.rewrites, 1);
  assert.deepEqual(rewritten.body.beat.choiceCanon, {}, "the new scene has no pick");
  const back = await state();
  assert.deepEqual(back.lis, before.lis);
  assert.deepEqual(back.chapters, before.chapters);
  // Picked again, the date goes on as any.
  const again = await t.call("POST", `${beatPath}/choose`, { choice: "choice-1", option: "option-2" }, params);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.beat.choiceCanon["choice-1"], "option-2");
});

test("a date is 4 model calls, pays once whatever the outcome, and keeps its answers until it ends", async () => {
  const t = await dateWorld("r-mg5date-aa0001");
  const started = await startDate(t);
  const key = started.date.key;
  assert.equal(key, "date-1");
  assert.equal(started.resumed, false);
  assert.equal(started.date.state, "reading");
  // The chapter view carries no plan (no guides, no goesWrong, no keepsake brief) and no scores.
  assert.equal(started.chapter.kind, "date");
  assert.equal("date" in started.chapter, false);
  assert.equal(JSON.stringify(started).includes("goesWrong"), false);
  assert.equal(JSON.stringify(started).includes("silhouette"), false);
  assert.equal(JSON.stringify(started).includes("pretends not to know"), false);
  assert.equal(started.date.placeName, "The Lantern Aquarium");

  // P26 carries the planner contract, the boundary, the full bible and the place's spirit.
  const plan = t.calls[0]!.messages;
  assert.ok(system(plan).includes("CONTENT CONTRACT"));
  assert.ok(system(plan).includes(forgeKnowledgeBoundary));
  assert.ok(plan.at(-1)!.content.includes("night aquarium"));
  assert.ok(plan.at(-1)!.content.includes("old harbour maps"));
  assert.equal(plan.at(-1)!.content.includes("MAKE IT RIGHT"), false);

  // Finishing before the last scene is read is refused, and counts nothing.
  assert.equal((await finish(t, key)).status, 409);

  await playDate(t, key, [1, 1, 2]);
  // One plan and three beats (the lookahead wrote each next beat once).
  assert.equal(t.calls.length, 4);
  const beatPrompt = t.calls[1]!.messages;
  // A date's own choice rules go with the node's task (#2066).
  assert.ok(beatPrompt.at(-1)!.content.includes("DATE CHOICE"));
  assert.ok(beatPrompt.at(-1)!.content.includes("old harbour maps"));
  assert.ok(beatPrompt.at(-1)!.content.includes("being pitied"));
  assert.ok(beatPrompt.at(-1)!.content.includes("This chapter is a DATE"));
  // The last scene is never offered a big choice.
  const lastPrompt = t.calls.find((call) => nodeOf(call.messages) === 2 && !isDatePlanner(call.messages))!;
  assert.equal(
    lastPrompt.messages.some((message) => message.content.includes("This is the LAST story beat")),
    false,
  );
  assert.equal(system(lastPrompt.messages).includes("This is the chapter's last node"), false, "nor #1949's rule");

  // The date is not in the story's chapter list.
  const story = await t.call("GET", "/runs/:run/story");
  assert.equal(
    story.body.chapters.some((entry: { key: string }) => entry.key === key),
    false,
  );

  const before = (await t.state()).wallet.starlight;
  const done = await finish(t, key);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.outcome, "great");
  assert.deepEqual(
    done.body.picks.map((pick: { score: number }) => pick.score),
    [1, 1, 0],
  );
  assert.equal(done.body.picks[0].text, "Ask about the old harbour maps.");
  assert.equal(done.body.line, "Hm.");
  assert.deepEqual(done.body.grants, [
    { source: "date", starlight: 120 },
    { source: "date", li: KAI, affection: 100 },
  ]);
  assert.equal(done.body.counted, true);
  assert.equal(done.body.starlight, before + 120);
  assert.equal(done.body.date.state, "finished");
  assert.equal(done.body.keepsake.offer, false, "no keepsake is offered without an image connection");
  const state = await t.state();
  assert.equal(state.lis[KAI]!.points, 100);
  assert.equal(state.timeline.filter((entry) => entry.kind === "first-date").length, 1);
  assert.ok(state.lis[KAI]!.firsts.date);

  // A replay (a lost response, a second tap) answers the same outcome and pays nothing more.
  const again = await finish(t, key);
  assert.equal(again.status, 200);
  assert.equal(again.body.outcome, "great");
  assert.deepEqual(again.body.grants, []);
  assert.equal(again.body.counted, false);
  assert.equal((await t.state()).wallet.starlight, before + 120);
  assert.equal((await t.state()).lis[KAI]!.points, 100);

  const view = await t.call("GET", "/runs/:run/dates");
  assert.equal(view.body.dates.length, 1);
  assert.equal(view.body.dates[0].outcome, "great");
  assert.deepEqual(view.body.open, []);

  // #2303: Kai has been on this date, so it only replays for him: the same company again is refused before any call.
  const played = await t.call("POST", "/runs/:run/dates/pulled", START);
  assert.deepEqual([played.status, played.body.code], [409, "conflict"]);
  assert.equal(t.calls.length, 4);
  // Another date won is a new chapter; the first date is on the timeline once.
  await giveDate(t, "dates-0-a2", { title: "Lantern Walk" });
  const second = await startDate(t, { ...START, item: "dates-0-a2" });
  assert.equal(second.date.key, "date-2");
  await playDate(t, "date-2", [3, 3, 3]);
  const awkward = await finish(t, "date-2");
  assert.equal(awkward.body.outcome, "awkward");
  // An awkward evening still pays (failure pays; caps limit rewards, never play).
  assert.equal(awkward.body.grants.length, 2);
  assert.equal((await t.state()).timeline.filter((entry) => entry.kind === "first-date").length, 1);
});

test("a date keeps its Explicit narration cue on the server without a hand-off", async () => {
  const t = await dateWorld("r-dateheat-aa0001", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () =>
      datePlan({ beats: [{ guide: "They arrive." }, { guide: "They stay.", sex: true }, { guide: "Dawn." }] }),
  });
  const started = await startDate(t);
  const chapter = (await t.store.readDoc(chapterId(t.runId, started.date.key), normalizeChapter))!;
  assert.deepEqual(
    chapter.nodes.map((node) => node.intimate),
    [undefined, true, undefined],
  );
  assert.ok(chapter.nodes.every((node) => !node.sex));
  assert.ok(!JSON.stringify(started).includes('"intimate"'));
});

test("a promised Wish Date scene gets one repair, even on a one-scene date", async () => {
  let plans = 0;
  const t = await dateWorld("r-dateheat-aa0002", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () => datePlan({ beats: [{ guide: "Their night together.", sex: ++plans === 2 }] }),
  });
  await giveDate(t, DATE_ITEM, { scenes: 1, sex: true });
  const started = await startDate(t);
  assert.equal(plans, 2);
  assert.match(system(t.calls[0]!.messages), /This Date promises/);
  assert.match(t.calls[1]!.messages.at(-1)!.content, /sex: true/);
  const chapter = (await t.store.readDoc(chapterId(t.runId, started.date.key), normalizeChapter))!;
  assert.deepEqual(
    chapter.nodes.map((node) => node.intimate),
    [true],
  );
  assert.ok(!JSON.stringify(started).includes('"intimate"'));
  await startDate(t);
  assert.equal(plans, 2, "resuming a date never replans it");
});

test("a writer declining inside a marked Date reply is not a player decision or a broken format", async () => {
  const limited = "I can’t write this kind of scene.";
  const cases = [
    { refuseAt: 1, reply: dateBeat(0, { limited }) },
    { refuseAt: 2, reply: dateBeat(0, { limited }) },
    { refuseAt: 1, reply: dateBeat(0, { limited: "Context. ".repeat(67) + limited }) },
    { refuseAt: 1, reply: { limited, segments: [] } },
    { refuseAt: 1, reply: { limited } },
  ];
  for (const [index, { refuseAt, reply }] of cases.entries()) {
    let drafts = 0;
    const t = await dateWorld(`r-dateheat-aa004${index}`, {
      content: { ...defaultContent(), heat: "explicit" },
      plan: () => datePlan({ beats: [{ guide: "Their night together.", sex: true }] }),
      beat: (node) => (++drafts === refuseAt ? reply : dateBeat(node)),
    });
    await giveDate(t, DATE_ITEM, { scenes: 1, sex: true });
    const { date } = await startDate(t);
    const result = await t.call("POST", beatPath, {}, { key: date.key, i: "0" });
    assert.equal(result.status, 422);
    assert.equal(result.body.code, "declined");
    assert.equal(result.body.job, "narration");
    assert.equal(drafts, refuseAt, "no paid correction after an explicit decline");
    const detail = await t.call("GET", "/runs/:run/chapters/:key", undefined, { key: date.key });
    assert.equal(detail.body.beats[0].state, "unwritten");
  }
});

test("the narrator can quote a real player limit even if it sounds like a refusal", async () => {
  const limited = "I can't write this kind of scene.";
  const t = await dateWorld("r-dateheat-aa0033", {
    content: { ...defaultContent(), heat: "explicit", custom: [{ text: limited, level: "line" }] },
    plan: () => datePlan({ beats: [{ guide: "Their night together.", sex: true }] }),
    beat: (node) => dateBeat(node, { limited }),
  });
  await giveDate(t, DATE_ITEM, { scenes: 1, sex: true });
  const { date } = await startDate(t);
  const served = await t.call("POST", beatPath, {}, { key: date.key, i: "0" });
  assert.equal(served.status, 200);
  assert.equal(t.calls.length, 2);
  assert.ok(!JSON.stringify(served.body).includes(limited));
});

test("retrying a marked Date does not accept a missing scene, spend an extra call or change its plan", async () => {
  let writes = 0;
  const t = await dateWorld("r-dateheat-aa0021", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () => datePlan({ beats: [{ guide: "Their night together.", sex: true }] }),
    beat: (node) => {
      if (++writes < 3) return dateBeat(node, { limited: "a made-up boundary" });
      if (writes === 3) return dateBeat(node);
      return dateBeat(node, {
        segments: [
          { speaker: "", text: "扉が開く。", intimate: "扉が開く" },
          { speaker: "Kai", text: "Chodź tu.", intimate: "CHODŹ  TU." },
        ],
      });
    },
  });
  await giveDate(t, DATE_ITEM, { scenes: 1, sex: true });
  const { date } = await startDate(t);
  const scene = () => t.call("POST", beatPath, {}, { key: date.key, i: "0" });
  assert.equal((await scene()).status, 502);
  assert.equal(writes, 2);
  const retry = await scene();
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(writes, 4);
  assert.equal(t.calls.length, 5, "one plan and two attempts, each with a single correction");
  assert.match(t.calls[1]!.messages.at(-1)!.content, /shared path/);
  assert.match(t.calls.at(-1)!.messages.at(-1)!.content, /action phrase/);
  assert.equal(retry.body.beat.segments[0].text, "扉が開く。");
  assert.doesNotMatch(JSON.stringify(retry.body), /"limited"|"intimate"/);
  assert.equal((await scene()).status, 200);
  assert.equal(writes, 4, "reading the saved result costs no call");
});

test("an older Wish Date can identify a promise in its premise without a stored marker", async () => {
  const request = "chcą uprawiać seks";
  let calls = 0;
  const t = await dateWorld("r-dateheat-aa0007", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () =>
      datePlan({
        requestedSex: request,
        beats: [{ guide: "Their night.", sex: ++calls === 2 }],
      }),
  });
  await giveDate(t, DATE_ITEM, { scenes: 1, premise: `Po kolacji ${request}.` });
  await startDate(t);
  assert.match(system(t.calls[0]!.messages), /requestedSex: read the Date premise/);
  assert.equal(calls, 2);
});

test("a Wish Date respects current Heat and accepts only a supplied limit in place of its promised scene", async () => {
  for (const heat of ["sfw", "fade", "explicit"] as const) {
    let calls = 0;
    const t = await dateWorld(`r-dateheat-${heat.slice(0, 3)}003`, {
      content: { ...defaultContent(), heat, custom: [{ text: "No intimacy at sea", level: "line" }] },
      plan: () =>
        datePlan({
          beats: Array.from({ length: 4 }, () => ({ guide: "They sail together." })),
          limited: ++calls === 1 ? "invented" : "No intimacy at sea",
        }),
    });
    await giveDate(t, "dates-0-f", { kind: "date5", scenes: 4, sex: true });
    const date = await startDate(t, { ...START, item: "dates-0-f" });
    assert.equal(calls, heat === "explicit" ? 2 : 1);
    assert.equal(system(t.calls[0]!.messages).includes("This Date promises"), heat === "explicit");
    const chapter = (await t.store.readDoc(chapterId(t.runId, date.date.key), normalizeChapter))!;
    assert.ok(chapter.nodes.every((node) => !node.sex && !node.intimate));
    assert.equal(chapter.nodes.filter((node) => node.cg).length, 1);
    assert.ok(!JSON.stringify(chapter).includes("No intimacy at sea"));
  }
});

test("a date respects a stricter custom copy of a built-in tag", () => {
  const content = defaultContent();
  content.limits.gore = "allow";
  content.custom = [{ text: "Gore", level: "line" }];
  const reply = DatePlanReplySchema.parse(datePlan({ tags: ["gore"] }));
  const plan = () => normalizeDatePlanReply(reply, { world: { content }, liState: defaultLiState() });
  assert.match(String(plan()), /the date reaches for a Line \(gore\)/);
  content.custom[0]!.level = "veil";
  assert.equal(typeof plan(), "object");
});

test("#2303: a date taken with several has them all in every scene, scores for them together, and pays its first-timers", async () => {
  // No level gate: whoever she has met may come, from affection level 1.
  const t = await dateWorld("r-dategrp-aaaaaa");
  const started = await startDate(t, { ...START, cast: [KAI, MIR] });
  assert.deepEqual([started.date.li, started.date.cast, started.date.item], [KAI, [KAI, MIR], DATE_ITEM]);
  const stored = (await t.store.readDoc(`${t.runId}:chapter:${started.date.key}`, normalizeChapter))!;
  assert.deepEqual(
    stored.nodes.map((node: ChapterNode) => node.cast),
    [
      [KAI, MIR],
      [KAI, MIR],
      [KAI, MIR],
    ],
  );
  assert.deepEqual([stored.date!.newcomers, stored.title], [[KAI, MIR], "Jellyfish Hour"]);
  const plan = t.calls[0]!.messages;
  assert.ok(system(plan).includes("time the protagonist spends with Kai and Mireille, all of them love interests"));
  const all = plan.map((message) => message.content).join("\n");
  // The Heat is the content contract's alone: no softer rule for a date with several.
  assert.ok(all.includes("it may turn intimate between them, as far as the content contract's Heat allows"));
  assert.equal(all.includes("non-sexual"), false);
  // The stumble's conflict is the lead's, and the keepsake stages the three people it draws.
  assert.ok(all.includes("the conflict the stumble plants for Kai (it becomes Kai's, whoever else it touches)"));
  assert.ok(
    all.includes("what the protagonist, Kai and Mireille are doing), never anyone's looks. It shows only those three."),
  );
  assert.ok(
    plan.at(-1)!.content.includes('THE DATE (won from Wish; plan it as written)\n"Jellyfish Hour": An evening'),
  );
  assert.ok(plan.at(-1)!.content.includes("Plan the date with Kai (id"), "both are named with their ids");
  await playDate(t, started.date.key, [1, 1, 2]);
  const scene = t.calls[1]!.messages.at(-1)!.content;
  assert.ok(scene.includes("time the protagonist spends with Kai and Mireille together"));
  assert.ok(scene.includes("DATE CHOICE (this node is one scene of a date with Kai and Mireille)"));
  assert.ok(scene.includes("1 when the group would love it as a whole"));

  const done = await finish(t, started.date.key);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  // 100 affection split evenly between the first-timers, each paid on its own; the Starlight is the date's, once.
  const affection = (grants: Array<{ li?: string; affection?: number }>) =>
    grants.filter((grant) => grant.affection).map((grant) => [grant.li, grant.affection]);
  assert.deepEqual(affection(done.body.grants), [
    [KAI, 50],
    [MIR, 50],
  ]);
  assert.deepEqual(
    done.body.grants.filter((grant: { starlight?: number }) => grant.starlight),
    [{ source: "date", starlight: 120 }],
  );
  // Both remember it, the first named as its owner and the other as there too.
  const source = (await readStorySources(t.store, t.runId, await t.state(), "Ines")).find(
    (item) => item.id === started.date.key,
  )!;
  assert.deepEqual(source.audience, [KAI, MIR]);
  assert.match(source.title, /Mireille also appears in it/);

  // With someone new (Sol) a new playthrough is written; only Sol is new to it, so the affection is Sol's alone.
  const third = await startDate(t, { ...START, cast: [KAI, SOL] });
  assert.equal(third.resumed, false);
  await playDate(t, third.date.key, [1, 1, 1]);
  assert.deepEqual(affection((await finish(t, third.date.key)).body.grants), [[SOL, 100]]);
  const view = (await t.call("GET", "/runs/:run/dates")).body;
  const won = view.pulled.find((entry: { item: { id: string } }) => entry.item.id === DATE_ITEM);
  assert.deepEqual([[...won.playedBy].sort(), won.plays.length], [[KAI, MIR, SOL].sort(), 2]);
  // Everyone has been on it: any company only replays it.
  const replay = await t.call("POST", "/runs/:run/dates/pulled", { ...START, cast: [SOL, MIR] });
  assert.deepEqual([replay.status, replay.body.code], [409, "conflict"]);
});

test("#2608: past the games' daily cap a date still pays all its affection, split among its first-timers", async () => {
  const t = await dateWorld("r-mg5date-aa0002");
  // The games have used today's affection with all three of them.
  const games = Object.fromEntries([KAI, MIR, SOL].map((li) => [li, OUTSIDE_AFFECTION_DAILY_CAP]));
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    // 50 short of the day's activity Starlight: the date pays only that.
    daily: { dayKey: forgeDayKey(Date.now()), starlight: ACTIVITY_STARLIGHT_DAILY_CAP - 50, affection: games },
  }));
  const { date } = await startDate(t);
  await playDate(t, date.key, [2, 2, 2]);
  const done = await finish(t, date.key);
  assert.equal(done.body.outcome, "good");
  assert.equal(done.body.counted, true);
  assert.deepEqual(done.body.grants, [
    { source: "date", starlight: 50 },
    { source: "date", li: KAI, affection: 100 },
  ]);
  assert.equal(done.body.date.state, "finished");
  // Mireille and Sol, both new to it: half each, and no Starlight left today.
  const group = await startDate(t, { ...START, cast: [MIR, SOL] });
  await playDate(t, group.date.key, [1, 1, 1]);
  assert.deepEqual((await finish(t, group.date.key)).body.grants, [
    { source: "date", li: MIR, affection: 50 },
    { source: "date", li: SOL, affection: 50 },
  ]);
  const state = await t.state();
  assert.deepEqual([state.lis[KAI]!.points, state.lis[MIR]!.points, state.lis[SOL]!.points], [100, 50, 50]);
  assert.deepEqual(state.daily.affection, games, "the dates leave the games' cap as it was");
});

test("a date is planned with the Story connection, even when the story has its own Planning connection", async () => {
  // Dates, banner scenes and Character Stories are written with the Story connection.
  const t = await dateWorld("r-mg5date-story1");
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { ...world.connections, narration: "conn-story", structured: "conn-plan" },
  }));
  await startDate(t);
  const plans = t.calls.filter((call) => isDatePlanner(call.messages));
  assert.equal(plans.length, 1);
  assert.equal(plans[0]!.connectionId, "conn-story");
  assert.equal(
    t.calls.some((call) => call.connectionId === "conn-plan"),
    false,
    "nothing of the date on Planning",
  );
});

test("starting twice plans one date, and an open date is resumed rather than planned again", async () => {
  const t = await dateWorld("r-mg5date-aa0003");
  const [one, two] = await Promise.all([
    t.call("POST", "/runs/:run/dates/pulled", START),
    t.call("POST", "/runs/:run/dates/pulled", START),
  ]);
  assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(two.status, 200, JSON.stringify(two.body));
  assert.equal(one.body.date.key, two.body.date.key);
  assert.deepEqual([one.body.resumed, two.body.resumed].sort(), [false, true]);
  assert.equal(t.calls.length, 1);
  const later = await startDate(t);
  assert.equal(later.resumed, true);
  assert.equal(t.calls.length, 1);
  const view = await t.call("GET", "/runs/:run/dates");
  assert.deepEqual(
    view.body.open.map((entry: { key: string }) => entry.key),
    ["date-1"],
  );

  for (const [body, status] of [
    [{ ...START, item: "dates-0-a1" }, 404],
    [{ ...START, item: "memories-0-f" }, 404],
    [{ ...START, cast: [] }, 400],
    [{ ...START, cast: [KAI, KAI] }, 400],
    [{ ...START, cast: ["li-nobody-zz99"] }, 404],
    [{ ...START, herLook: "gown" }, 404],
  ] as const) {
    assert.equal((await t.call("POST", "/runs/:run/dates/pulled", body)).status, status, JSON.stringify(body));
  }
  assert.equal((await finish(t, "date-9")).status, 404);
  assert.equal((await finish(t, "main-1")).status, 404);
});

test("#2509: a date dresses her in the look picked for it, for the date only; he chooses his own in its first scene", async () => {
  // His first scene puts him in his Harbour Night (named as the reply may write it: case and spacing never count).
  const t = await dateWorld("r-datelook-aaaaaa", {
    images: true,
    beat: (node) => dateBeat(node, node === 0 ? { wear: { kai: "harbour  NIGHT" } } : {}),
  });
  const look = (id: string, kind: Item["kind"], li: string, name: string, outfitLine: string): Item => ({
    id,
    kind,
    banner: id.replace(/-(?:f|a[1-3])$/, ""),
    li,
    title: name,
    look: { name, outfitLine },
    art: { state: "ready", at, url: `/api/global-gallery/file/${id}.png`, ref: id },
    story: null,
    createdAt: at,
  });
  const his = look("his-wardrobe-0-a1", "his-look4", KAI, "Harbour Night", "HIS-LOOK: navy greatcoat, brass buttons");
  const hers = look("my-wardrobe-0-a2", "her-look4", KAI, "Lantern Dress", "HER-LOOK: amber silk dress");
  const unowned = look("his-wardrobe-0-a2", "his-look4", KAI, "Pier Shirt", "linen shirt");
  for (const value of [his, hers, unowned]) {
    await t.store.mutateDoc(runDocTarget("item", itemId(t.runId, value.id)), normalizeItem, () => value);
  }
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, items: [DATE_ITEM, his.id, hers.id] },
  }));
  // A look of someone else's is refused before anything is planned.
  assert.equal((await t.call("POST", "/runs/:run/dates/pulled", { ...START, herLook: his.id })).status, 400);
  assert.equal(t.calls.length, 0, "no plan for a refused look");
  // At home he wears his Harbour Night, and she her everyday look.
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    outfits: [
      { id: his.id, name: his.look!.name, outfitLine: his.look!.outfitLine, url: his.art!.url!, ref: his.id, at },
    ],
    wornOutfit: his.id,
  }));
  await startDate(t, { ...START, herLook: hers.id });
  // Home is as it was: the date's look is hers for the date only (made wearable, never worn).
  const unit = (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  assert.equal(unit.wornOutfit, his.id);
  const player = (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
  assert.equal(player.wornOutfit, undefined, "never worn at home");
  assert.deepEqual(
    player.outfits.map((outfit) => outfit.id),
    [hers.id],
  );
  const contentOf = (call: { messages: CapabilityLanguageModelMessage[] }) =>
    call.messages.map((message) => message.content).join("\n");
  const plan = contentOf(t.calls.find((call) => isDatePlanner(call.messages))!);
  // She is planned in her date look; he in his everyday one, never the look he wears at home.
  assert.match(plan, /looks now [^\n]*: wearing HER-LOOK: amber silk dress\.\n/);
  assert.equal(plan.split("HER-LOOK").length, 2, "HER-LOOK once");
  assert.match(plan, /How Kai looks now [^\n]*; wearing dark keeper's coat\.\n/);
  assert.doesNotMatch(plan, /HIS-LOOK/);
  await playDate(t, "date-1", [1, 2, 1]);
  const scene = (node: number) =>
    contentOf(t.calls.filter((call) => !isDatePlanner(call.messages) && nodeOf(call.messages) === node).at(-1)!);
  // His first scene asks him to choose from his looks, each described; never one he does not own.
  const first = scene(0);
  assert.match(first, /Kai chose what to wear for this date: dress Kai with "wear" in this scene\./);
  assert.match(
    first,
    /- Kai, in "everyday" now; [^\n]*\n  - "everyday": [^\n]+\n  - "Harbour Night": HIS-LOOK[^\n]*\n/,
  );
  assert.match(first, /- Ines, in "Lantern Dress" now; [^\n]*\n  - "everyday"\n  - "Lantern Dress": [^\n]+\n/);
  assert.doesNotMatch(first, /wearing HIS-LOOK|Pier Shirt/);
  // From then on he wears it, and so does every picture of them.
  const second = scene(1);
  assert.match(second, /- Kai, in "Harbour Night" now/);
  assert.match(second, /How Kai looks now [^\n]*; wearing HIS-LOOK: navy greatcoat, brass buttons\./);
  assert.doesNotMatch(second, /chose what to wear/, "only the first scene asks");
  assert.equal((await finish(t, "date-1")).status, 200);
  const keepsake = (await t.call("POST", "/runs/:run/art/keepsake/prompt", { key: "date-1" })).body.prompt as string;
  // #2719: the keepsake's prompt is written like a story CG's, from each look.
  const looks = cgWriterCalls(t.calls).at(-1)!.user;
  assert.match(looks, /^Kai: tall man, salt-white hair, grey eyes; HIS-LOOK: navy greatcoat, brass buttons$/m);
  assert.match(looks, /^Ines: [^\n]*HER-LOOK: amber silk dress$/m);
  assert.doesNotMatch(looks, /dark keeper's coat/, "never his everyday coat over the date look");
  // Each reference is the look they wear, so it dresses them too.
  assert.match(keepsake, /face, hair, build and clothing, never/);
});

/**
 * A Date Night evening saved before #2303 (`date-<n>` with no item), as a story in progress may hold one: not counted
 * yet, its scenes still to read.
 */
async function savedEvening(t: DateWorld, key: string, plan: Partial<DatePlan> = {}) {
  const guides = (datePlan().beats as Array<{ guide: string }>).map((beat) => beat.guide);
  await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, key)), normalizeChapter, () => ({
    key,
    kind: "date",
    li: KAI,
    lead: KAI,
    title: "Jellyfish Hour",
    tags: [],
    summary: "",
    nodes: guides.map((guide, i) => ({
      i,
      kind: "beat" as const,
      guide,
      cast: [KAI],
      ...(i === 0 ? { place: "The Lantern Aquarium" } : {}),
    })),
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "conn-text",
    date: {
      li: KAI,
      place: "aquarium",
      placeName: "The Lantern Aquarium",
      herLook: "base",
      hisLook: "base",
      goesWrong: false,
      makeItRight: null,
      keepsake: { brief: "The two of them in silhouette before the jellyfish tank." },
      ...plan,
    },
  }));
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, [key]: { beatsRead: 0, completed: null, applied: [] } },
  }));
}

test("#2303: a Make it right evening saved before still plays and mends; a pulled date is never Make it right", async () => {
  for (const [picks, mended] of [
    [[1, 2, 2], true],
    [[3, 3, 2], false],
  ] as const) {
    const t = await dateWorld(`r-mg5date-mir${mended ? "001" : "002"}`, { lis: { [KAI]: rupture() } });
    await savedEvening(t, "date-1", { makeItRight: "g-main-1-4-0" });
    // The Album lists it among the earlier evenings, to go on with.
    const listed = (await t.call("GET", "/runs/:run/dates")).body.open;
    assert.deepEqual(
      listed.map((entry: { key: string; makeItRight: boolean; item?: string }) => [
        entry.key,
        entry.makeItRight,
        entry.item,
      ]),
      [["date-1", true, undefined]],
    );
    await playDate(t, "date-1", [...picks]);
    assert.ok(t.calls[0]!.messages.at(-1)!.content.includes("MAKE IT RIGHT date"));
    // The rupture stands until the date is finished: no scene resolves it in passing.
    assert.ok((await t.state()).lis[KAI]!.rupture);
    const done = await finish(t, "date-1");
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual([done.body.repaired, done.body.mends], [mended, mended]);
    assert.equal(done.body.grants.length, 2, "it pays as it would have");
    const kai = (await t.state()).lis[KAI]!;
    assert.equal(kai.rupture === null, mended);
    assert.equal(kai.grievances[0]!.status, mended ? "addressed" : "open");
    const replay = await finish(t, "date-1");
    assert.deepEqual([replay.body.repaired, replay.body.mends], [false, mended]);
  }
  // With the rupture standing, a date won from Wish is an ordinary date: nothing of Make it right in its plan.
  const u = await dateWorld("r-mg5date-mir003", { lis: { [KAI]: rupture() } });
  const pulled = await startDate(u);
  assert.equal(pulled.date.makeItRight, false);
  assert.equal(system(u.calls[0]!.messages).includes("MAKE IT RIGHT"), false);
});

test("#2303: dates won and played later never push Date Night's earlier evenings out of the list", async () => {
  const t = await dateWorld("r-mg5date-cap001");
  // One evening from before the update, then 24 playthroughs of won dates, every one of them finished.
  await savedEvening(t, "date-1");
  for (let n = 2; n <= 25; n += 1) await savedEvening(t, `date-${n}`, { item: DATE_ITEM, cast: [KAI] });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: Object.fromEntries(
      Object.entries(state.chapters).map(([key, read]) => [key, { ...read, applied: ["3/finish"] }]),
    ),
  }));
  const listed = (await t.call("GET", "/runs/:run/dates")).body.dates as Array<{ key: string; item?: string }>;
  assert.equal(listed.filter((entry) => entry.item).length, 24);
  assert.deepEqual(
    listed.filter((entry) => !entry.item).map((entry) => entry.key),
    ["date-1"],
  );
  assert.equal(listed[0]!.key, "date-25", "newest first");
});

test("#2303: an earlier Date Night double date is remembered by both who went on it, and keeps its keepsake of two", async () => {
  const t = await dateWorld("r-mg5date-dbl001", { images: true });
  await savedEvening(t, "date-1", { second: MIR });
  await playDate(t, "date-1", [1, 1, 1]);
  assert.equal((await finish(t, "date-1")).status, 200);
  const source = (await readStorySources(t.store, t.runId, await t.state(), "Ines")).find(
    (item) => item.id === "date-1",
  )!;
  assert.deepEqual(source.audience, [KAI, MIR]);
  // Its keepsake brief was written for two, so the picture still draws its first love interest with her, as before.
  const keepsake = (await t.call("POST", "/runs/:run/art/keepsake/prompt", { key: "date-1" })).body.prompt as string;
  assert.match(keepsake, /two people, romantic date/);
  const people = cgWriterCalls(t.calls).at(-1)!.user;
  assert.match(people, /^Kai: /m);
  assert.doesNotMatch(people, /Mireille/);
});

test("a date is his own memory: a Character Story source for its love interest, in no one else's prompt", async () => {
  const t = await dateWorld("r-mg5date-aa0004");
  const { date } = await startDate(t);
  await playDate(t, date.key, [1, 1, 1]);
  await finish(t, date.key);

  const sources = await readStorySources(t.store, t.runId, await t.state(), "Ines");
  const source = sources.find((item) => item.id === date.key);
  assert.ok(source);
  // GF's bond chapter: summarized and folded into the overview, recalled in detail only by its love interest.
  assert.equal(source.kind, "character-story");
  // Private, as a love interest's own chapter is titled: a scene with others in it knows nobody else was there.
  assert.equal(
    source.title,
    'Kai\'s own date chapter "Jellyfish Hour" (private: only the people in its scenes know what happened in it)',
  );
  assert.deepEqual(source.audience, [KAI]);
  assert.ok(source.content.includes("Line 1 from Kai."));

  const recall = async (cast: string[]) => (await recallText(t.deps, t.runId, { job: "narration", cast })).text;
  assert.ok((await recall([KAI])).includes("Line 2 from Kai."));
  assert.equal((await recall([MIR])).includes("Line 2 from Kai."), false);
  assert.equal((await recall([])).includes("Line 2 from Kai."), false);

  // Mireille's own date never reads Kai's.
  const calls = t.calls.length;
  await startDate(t, { ...START, cast: [MIR] });
  const plan = t.calls[calls]!.messages;
  assert.equal(
    plan.some((message) => message.content.includes("from Kai.")),
    false,
  );
});

test("a date sees the state as its love interest may know it: nothing another love interest's own chapter left", async () => {
  const t = await dateWorld("r-mg5date-aa0008");
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) =>
    // One the protagonist holds (from before #2156): his own grievance would keep his dates waiting.
    withMireillesPrivateRows(state, { rupture: true, holder: "protagonist" }),
  );
  const { date } = await startDate(t);
  assert.equal(date.makeItRight, false, "#2303: a pulled date is never Make it right");
  await playDate(t, date.key, [1, 1, 1]);
  assert.equal(t.calls.length, 4);
  const text = (index: number) => t.calls[index]!.messages.map((message) => message.content).join("\n");
  for (const [index, prompt] of [text(0), text(1), text(2), text(3)].entries()) {
    assert.deepEqual(
      MIREILLE_ONLY.filter((marker) => prompt.includes(marker)),
      [],
      `${index ? "scene" : "plan"} ${index}: nothing of Mireille's own chapters`,
    );
  }
  // P26 and the scenes see what the shared story left between them, and name the rupture without its grievance.
  for (const marker of ["KAI-MAIN-GRIEVANCE", "KAI-MAIN-DISCLOSURE"]) {
    assert.ok(text(0).includes(marker), `the plan sees ${marker}`);
    assert.ok(text(1).includes(marker), `the scene sees ${marker}`);
  }
  assert.equal(text(0).includes("MAKE IT RIGHT"), false);
  assert.equal(text(1).includes("MAKE IT RIGHT"), false);
});

test("#2303: a pulled date goes to its own place, has its scenes, and a 5★ date's scene before its last holds its key image", async () => {
  const t = await dateWorld("r-mg5date-aa0009", {
    plan: () => datePlan({ place: "Somewhere Else", beats: [1, 2, 3, 4, 5].map((n) => ({ guide: `Guide ${n}.` })) }),
  });
  await giveDate(t, "dates-0-f", {
    kind: "date5",
    title: "Lantern Regatta",
    premise: "The harbour races paper lanterns at dusk, and a gust capsizes theirs before the first buoy.",
    place: { name: "The Regatta Pier", tags: "harbour pier, paper lanterns, dusk, no people" },
    scenes: 5,
  });
  const started = await startDate(t, { ...START, item: "dates-0-f" });
  // The plan named it otherwise; the date keeps its item's place, so its scenes open there.
  assert.equal(started.date.placeName, "The Regatta Pier");
  assert.equal(started.date.title, "Lantern Regatta");
  const plan = t.calls[0]!.messages;
  assert.ok(plan.at(-1)!.content.includes('"The Regatta Pier" (harbour pier, paper lanterns, dusk, no people).'));
  assert.ok(system(plan).includes("writes it later as 5 scenes"));
  assert.ok(system(plan).includes("Scene 4's guide holds the date's most memorable moment"));
  assert.ok(
    system(plan).includes(
      '"beats": [{"guide": "..."}, {"guide": "..."}, {"guide": "..."}, {"guide": "..."}, {"guide": "..."}]',
    ),
  );
  const stored = (await t.store.readDoc(`${t.runId}:chapter:${started.date.key}`, normalizeChapter))!;
  assert.deepEqual(
    stored.nodes.map((node) => [node.place ?? null, node.cg ?? null]),
    [
      ["The Regatta Pier", null],
      [null, null],
      [null, null],
      [null, true],
      [null, null],
    ],
  );
  assert.deepEqual([stored.date!.place, stored.date!.grand], ["pulled", true]);
  // Its item's picture (the Dates banner's art, its place with nobody in it) is the story's place once it is planned, so
  // the first scene opens on it and paints nothing; a 4★ date, which has no picture, leaves the place to its scene.
  const places = async (u: DateWorld) => (await u.store.readDoc(worldId(u.runId), normalizeWorld))!.places;
  assert.equal((await places(t))[placeKey("The Regatta Pier")], undefined, "no picture: nothing is kept");
  const art = { state: "ready" as const, at, url: "/api/global-gallery/file/pier.png", ref: "global-gallery:pier" };
  const w = await dateWorld("r-mg5date-place1", {
    plan: () => datePlan({ beats: [1, 2, 3, 4, 5].map((n) => ({ guide: `G${n}.` })) }),
  });
  await giveDate(w, "dates-0-f", {
    kind: "date5",
    place: { name: "The Regatta Pier", tags: "harbour pier, paper lanterns, dusk, no people" },
    scenes: 5,
    art,
  });
  await startDate(w, { ...START, item: "dates-0-f" });
  assert.deepEqual((await places(w))[placeKey("The Regatta Pier")], {
    name: "The Regatta Pier",
    tags: "harbour pier, paper lanterns, dusk, no people",
    art,
  });
  // A place the story painted itself keeps its own picture.
  const own = { ...art, url: "/api/global-gallery/file/own.png", ref: "global-gallery:own" };
  const x = await dateWorld("r-mg5date-place2", {
    plan: () => datePlan({ beats: [1, 2, 3, 4, 5].map((n) => ({ guide: `G${n}.` })) }),
  });
  await x.store.updateDoc(runDocTarget("world", worldId(x.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { [placeKey("Regatta Pier, Bay")]: { name: "Regatta Pier, Bay", tags: "a pier", art: own } },
  }));
  await giveDate(x, "dates-0-f", { kind: "date5", place: { name: "Bay, Regatta Pier", tags: "pier" }, scenes: 5, art });
  await startDate(x, { ...START, item: "dates-0-f" });
  assert.deepEqual((await places(x))[placeKey("Regatta Pier, Bay")]?.art, own);
  assert.equal(Object.keys(await places(x)).length, 1);
  // A reply with the wrong number of scenes is sent back.
  const v = await dateWorld("r-mg5date-aa0010");
  await giveDate(v, "dates-0-f", { kind: "date5", scenes: 5 });
  const short = await v.call("POST", "/runs/:run/dates/pulled", { ...START, item: "dates-0-f" });
  assert.notEqual(short.status, 200);
  assert.match(JSON.stringify(v.calls.at(-1)!.messages), /exactly 5 beats/);
});

for (const [index, scenario] of ["reordered name", "full world", "stopped paint"].entries()) {
  test(`a 5★ date keeps a live place repaint but can replace a stopped one (${scenario})`, async () => {
    const full = scenario === "full world";
    const live = scenario !== "stopped paint";
    const name = "Regatta Pier, Bay";
    const key = placeKey(name);
    const banner = {
      state: "ready" as const,
      at,
      url: "/api/global-gallery/file/pier.png",
      ref: "global-gallery:pier",
    };
    const t = await dateWorld(`r-mg5date-paint${index}`, {
      images: true,
      plan: () => datePlan({ beats: [1, 2, 3, 4, 5].map((n) => ({ guide: `G${n}.` })) }),
    });
    const art = live
      ? { ...banner, url: "/api/global-gallery/file/old.png", ref: "global-gallery:old" }
      : { state: "pending" as const, at };
    const others = full
      ? Object.fromEntries(
          Array.from({ length: PLACES_MAX - 1 }, (_, i) => [`room-${i}`, { name: `Room ${i}`, tags: "empty" }]),
        )
      : {};
    await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      places: { [key]: { name, tags: "a pier", art }, ...others },
    }));
    await giveDate(t, "dates-0-f", {
      kind: "date5",
      place: { name: full ? "Market" : "Bay, Regatta Pier", tags: "pier" },
      scenes: 5,
      art: banner,
    });
    const start = async () => {
      await startDate(t, { ...START, item: "dates-0-f" });
    };
    if (live) {
      // Start the date inside the paid call, after the painter checked its claim.
      const { images, paid, deleted } = placeImages({ before: start });
      await paintPlaceNow({ ...t.deps, images }, t.runId, name, { debugMode: false });
      assert.equal(paid.length, 1);
      assert.deepEqual(deleted, ["old"]);
    } else await start();
    const places = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places;
    assert.equal(Object.keys(places).length, full ? PLACES_MAX : 1);
    if (full) assert.deepEqual(places[placeKey("Market")]?.art, banner);
    assert.equal(places[key]!.art?.state, "ready");
    assert.equal(places[key]!.art?.ref, live ? "global-gallery:img1" : banner.ref);
  });
}

test("the keepsake paints only when asked, once the date is over, and never twice", async () => {
  const t = await dateWorld("r-mg5date-aa0005", { images: true });
  const appearance = `DATE-APPEARANCE-START ${"auburn braid, amber eyes, freckles, ".repeat(50)}DATE-APPEARANCE-END`;
  t.runtime.resources.listPersonas = async () => [{ id: "persona-ines", data: { appearance } }];
  const { date } = await startDate(t);
  const key = date.key;
  const paint = (body: Record<string, unknown> = {}) => t.call("POST", "/runs/:run/art/keepsake", { key, ...body });
  assert.equal((await paint()).status, 409, "no keepsake before the date is over");
  await playDate(t, key, [1, 2, 1]);
  const done = await finish(t, key);
  assert.equal(done.body.keepsake.offer, true);
  // Finishing offers the keepsake; it paints nothing by itself.
  assert.equal(t.art.paid.length, 0);
  assert.equal(done.body.date.keepsake, null);

  const prompt = await t.call("POST", "/runs/:run/art/keepsake/prompt", { key });
  assert.equal(prompt.status, 200);
  // #2719: the keepsake's prompt is written like a story CG's, from the plan's brief and each look.
  const writer = cgWriterCalls(t.calls).at(-1)!.user;
  assert.ok(writer.includes(appearance), "the entire current Appearance reaches a keepsake too");
  assert.match(writer, /^>>> [^\n]*silhouette before the jellyfish tank/m);
  assert.ok(writer.includes("Kai: tall man, salt-white hair"));
  assert.ok(prompt.body.prompt.includes("silhouette before the jellyfish tank"));
  assert.ok(prompt.body.prompt.includes("safe for work"));
  assert.ok(prompt.body.prompt.includes("adult man"));
  assert.ok(prompt.body.prompt.includes("adult person"), "the protagonist is drawn as an adult too");
  assert.ok(prompt.body.negativePrompt.includes("nudity, nsfw, sexual content"));
  assert.doesNotMatch(prompt.body.negativePrompt, AGE_WORDS);
  assert.equal(prompt.body.negativePrompt.includes("extra people"), false);
  assert.equal(t.art.paid.length, 0);

  // A failed paint is saved as failed and waits for another tap.
  const writes = cgWriterCalls(t.calls).length;
  t.art.control.fail = true;
  const failed = await paint();
  assert.equal(failed.body.paint.state, "failed");
  assert.equal(t.art.paid.length, 1);
  assert.equal(t.art.paid[0]!.prompt, prompt.body.prompt, "the paint sends the prompt the review showed");
  assert.equal(cgWriterCalls(t.calls).length, writes, "written once for the review and the paint");
  // Both of them are drawn, from the pictures there are, each named: before, it sent two pictures of him and none of
  // her. This world's Kai has no card or portrait, so only her persona is sent, and only she is named.
  const units = (t.art.paid[0] as unknown as { units: Array<{ personaId?: string }> }).units;
  assert.deepEqual(
    units.map((unit) => unit.personaId),
    ["persona-ines"],
    JSON.stringify(units),
  );
  assert.match(t.art.paid[0]!.prompt, /Reference images, in order: Ines\. Use them only for each person's face/u);
  assert.match(t.art.paid[0]!.prompt, /Draw exactly two people, each appearing once/u);
  t.art.control.fail = false;

  // An edited prompt keeps its safety tags; two taps at once paint once.
  let release!: () => void;
  t.art.control.hold = new Promise<void>((resolve) => (release = resolve));
  const first = paint({ prompt: "two figures by a blue tank" });
  for (let round = 0; round < 50 && t.art.paid.length < 2; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(t.art.paid.length, 2, "the first tap is painting");
  const second = await paint();
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "busy");
  release();
  const ready = await first;
  t.art.control.hold = null;
  assert.equal(ready.body.paint.state, "ready");
  assert.equal(t.art.paid.length, 2);
  const sent = t.art.paid[1]!;
  assert.ok(sent.prompt.startsWith("two figures by a blue tank"));
  assert.ok(sent.prompt.includes("adult man"));
  assert.equal(sent.debugMode, true);
  assert.deepEqual([sent.width, sent.height], [768, 1344]);

  // Ready is final: another tap returns it without painting.
  const repeat = await paint();
  assert.equal(repeat.body.paint.url, ready.body.paint.url);
  assert.equal(t.art.paid.length, 2);
  const view = await t.call("GET", "/runs/:run/dates");
  assert.equal(view.body.dates[0].keepsake.state, "ready");

  // Without an image connection there is nothing to paint with.
  const t2 = await dateWorld("r-mg5date-aa0006");
  const other = await startDate(t2);
  await playDate(t2, other.date.key, [1, 1, 1]);
  await finish(t2, other.date.key);
  const none = await t2.call("POST", "/runs/:run/art/keepsake", { key: other.date.key });
  assert.equal(none.status, 503);
  assert.equal(none.body.code, "no-connection");
  assert.equal(t2.art.paid.length, 0);
});

test("a keepsake still draws a protagonist with no name, from her persona (#2145)", async () => {
  const t = await dateWorld("r-mg5date-aa0011", { images: true });
  const { date } = await startDate(t);
  await playDate(t, date.key, [1, 2, 1]);
  await finish(t, date.key);
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    name: "",
  }));
  const painted = await t.call("POST", "/runs/:run/art/keepsake", { key: date.key });
  assert.equal(painted.body.paint.state, "ready");
  const units = (t.art.paid[0] as unknown as { units: Array<{ personaId?: string; who?: string }> }).units;
  assert.deepEqual(units, [{ kind: "character", personaId: "persona-ines", avatarOnly: true, who: "Protagonist" }]);
  assert.match(t.art.paid[0]!.prompt, /Reference images, in order: Protagonist\./u);
});

test("a run deleted while its date is planned keeps no date", async () => {
  let runId = "";
  const t = await dateWorld("r-mg5date-aa0007", {
    plan: () => {
      // The run's delete removes its state (and world) while the plan is being written.
      t.fake.rows.delete(stateId(runId));
      return datePlan();
    },
  });
  runId = t.runId;
  const started = await t.call("POST", "/runs/:run/dates/pulled", START);
  assert.equal(started.status, 404);
  assert.equal(t.fake.rows.has(`${t.runId}:chapter:date-1`), false);
});

// ── Gifts (#2128) ──

const GIFTED = { ...START, gift: "flowers" };

/** Puts these gifts in her Wardrobe, as the Shop would. */
async function giveGifts(t: DateWorld, gifts: Partial<Record<GiftId, number>>) {
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, gifts },
  }));
}

/** The narrator's call for node `node` (the first one, when two dates were played). */
const beatCall = (t: DateWorld, node: number) =>
  t.calls.find((call) => !isDatePlanner(call.messages) && nodeOf(call.messages) === node)!;

test("a gift is spent once, given in the date's first scene, remembered, and pays its own affection once, uncapped", async () => {
  const t = await dateWorld("r-dategift-aa0001");
  await giveGifts(t, { flowers: 2, wine: 1 });
  const started = await startDate(t, GIFTED);
  assert.equal(started.resumed, false);
  assert.equal(started.date.gift, "flowers");
  assert.equal("date" in started.chapter, false, "the plan stays hidden");
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1, wine: 1 });
  // Asking again while it is open resumes it, and gives nothing.
  const again = await startDate(t, { ...START, gift: "wine" });
  assert.equal(again.resumed, true);
  assert.equal(again.date.gift, "flowers");
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1, wine: 1 });

  // P26 gives the first scene the giving, as the evening's special moment.
  const plan = t.calls[0]!.messages;
  assert.ok(isDatePlanner(plan));
  assert.match(
    system(plan),
    /\n- THE GIFT: the protagonist brings a bouquet of flowers and gives it to Kai during the evening\. Scene 1's guide holds the giving as the evening's special moment: Kai's reaction in their own voice, a real exchange of dialogue between them\. The gift may change how the date goes, as Kai would take it\.\n/,
  );
  assert.ok(
    plan
      .at(-1)!
      .content.includes("\n\nTHE GIFT\nThe protagonist brings Kai a bouquet of flowers, given in scene 1.\n\n"),
  );

  await playDate(t, started.date.key, [1, 1, 2]);
  // Each scene's own task says it, in the uncached last turn: given now in the first, earlier in the others.
  for (const node of [0, 1, 2]) {
    const messages = beatCall(t, node).messages;
    const task = messages.at(-1)!.content;
    if (node === 0) {
      assert.match(
        task,
        /\nTHE GIFT: in this scene the protagonist gives Kai a bouquet of flowers\. Write it as the evening's special moment: Kai's reaction in their own voice and a real exchange of dialogue between them\./,
      );
    } else {
      assert.match(
        task,
        /\nEarlier tonight the protagonist gave Kai a bouquet of flowers; it may still colour the evening\.\n/,
      );
    }
    assert.equal(
      messages.slice(0, -1).some((message) => message.content.includes("bouquet")),
      false,
      `node ${node}: never in the cached story context or instructions`,
    );
  }
  // No ledger line: the date's played text carries the gift into memory, and a ledger line, as Kai's newest, would
  // reach the Home note, Read Him and Read Me.
  assert.deepEqual(
    (await t.state()).ledgers.relationship.filter((row) => row.key === started.date.key),
    [],
  );

  const done = await finish(t, started.date.key);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(done.body.grants, [
    { source: "date", starlight: 120 },
    { source: "date", li: KAI, affection: 100 },
    { source: "gift", li: KAI, affection: 40 },
  ]);
  assert.equal(done.body.date.gift, "flowers");
  assert.equal((await t.state()).lis[KAI]!.points, 140);
  const replay = await finish(t, started.date.key);
  assert.deepEqual(replay.body.grants, []);
  assert.equal((await t.state()).lis[KAI]!.points, 140, "a replay pays nothing more");
  const view = await t.call("GET", "/runs/:run/dates");
  assert.equal(view.body.dates[0].gift, "flowers");

  // At the day's caps the date pays no Starlight, and its affection (#2608) and the gift's in full.
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    daily: { dayKey: forgeDayKey(Date.now()), starlight: 400, affection: { [KAI]: 300 } },
  }));
  // #2303: Kai has been on this date: the next is another won date.
  await giveDate(t, "dates-0-a2", { title: "Lantern Walk" });
  const second = await startDate(t, { ...GIFTED, item: "dates-0-a2" });
  assert.deepEqual((await t.state()).owned.gifts, { wine: 1 }, "the last bouquet is given");
  await playDate(t, second.date.key, [2, 2, 2]);
  const capped = await finish(t, second.date.key);
  assert.equal(capped.body.counted, true);
  assert.deepEqual(capped.body.grants, [
    { source: "date", li: KAI, affection: 100 },
    { source: "gift", li: KAI, affection: 40 },
  ]);
  assert.equal((await t.state()).lis[KAI]!.points, 280);
});

test("a gift she does not have is refused before anything is asked of the model, and a failed plan spends nothing", async () => {
  // A plan that never has the three scenes the date needs fails after its repair turn.
  const t = await dateWorld("r-dategift-aa0002", { plan: () => datePlan({ beats: [{ guide: "Only one scene." }] }) });
  const none = await t.call("POST", "/runs/:run/dates/pulled", GIFTED);
  assert.equal(none.status, 409);
  assert.equal(none.body.code, "conflict");
  assert.equal(t.calls.length, 0, "no model call for a gift she does not have");
  assert.equal(t.fake.rows.has(`${t.runId}:chapter:date-1`), false);
  assert.equal((await t.call("POST", "/runs/:run/dates/pulled", { ...START, gift: "diamonds" })).status, 400);

  await giveGifts(t, { flowers: 1 });
  const failed = await t.call("POST", "/runs/:run/dates/pulled", GIFTED);
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  assert.ok(t.calls.length > 0);
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1 }, "a plan that failed gives nothing");
  assert.equal(t.fake.rows.has(`${t.runId}:chapter:date-1`), false);
});

test("a gift given elsewhere while the date is planned: the date is not kept, and nothing is spent twice", async () => {
  const t: DateWorld = await dateWorld("r-dategift-aa0003", {
    plan: () => {
      // Another request gives the last bouquet while this plan is written.
      ((t.fake.rows.get(stateId(t.runId))!.data as RunState).owned.gifts as Record<string, number>).flowers = 0;
      return datePlan();
    },
  });
  await giveGifts(t, { flowers: 1 });
  const started = await t.call("POST", "/runs/:run/dates/pulled", GIFTED);
  assert.equal(started.status, 409);
  assert.equal(started.body.code, "conflict");
  assert.equal(t.fake.rows.has(`${t.runId}:chapter:date-1`), false);
  const state = await t.state();
  assert.equal("date-1" in state.chapters, false);
  assert.deepEqual(state.owned.gifts, {});
});

test("the aphrodisiac is refused under SFW Heat; under Fade or Explicit desire builds as the content contract allows", async () => {
  const sfw = await dateWorld("r-dategift-aa0004");
  await giveGifts(sfw, { aphrodisiac: 1 });
  const locked = await sfw.call("POST", "/runs/:run/dates/pulled", { ...START, gift: "aphrodisiac" });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.code, "locked");
  assert.equal(sfw.calls.length, 0);
  assert.deepEqual((await sfw.state()).owned.gifts, { aphrodisiac: 1 }, "kept for when Heat is raised");

  for (const heat of ["fade", "explicit"] as const) {
    const t = await dateWorld(`r-dategift-${heat.slice(0, 4)}01`, { content: { ...defaultContent(), heat } });
    await giveGifts(t, { aphrodisiac: 1 });
    const started = await startDate(t, { ...START, gift: "aphrodisiac" });
    const plan = system(t.calls[0]!.messages);
    const rule = plan.split("\n").find((line) => line.startsWith("- THE GIFT:"))!;
    assert.ok(
      rule.endsWith(
        " It is an aphrodisiac, and it works: desire builds between them through the evening, and where it leads follows the CONTENT CONTRACT below.",
      ),
      rule,
    );
    // The gift adds no limit of its own (no consent line, softening or "non-graphic"): the contract's Heat decides.
    assert.doesNotMatch(rule, /consent|graphic|tasteful|fade|tease|imply|implied/i);
    assert.ok(
      plan.indexOf("\nCONTENT CONTRACT", plan.indexOf(rule) + rule.length) > 0,
      `${heat}: the contract's own block follows it`,
    );
    await playDate(t, started.date.key, [1, 1, 1]);
    const first = beatCall(t, 0).messages.at(-1)!.content;
    const later = beatCall(t, 2).messages.at(-1)!.content;
    assert.ok(
      first.includes(
        " It is an aphrodisiac, and it works: desire builds between them from here, as far as the content contract allows.",
      ),
    );
    assert.ok(
      later.includes(
        " It was an aphrodisiac, and its effect is still building: desire between them rises, as far as the content contract allows.",
      ),
    );
    assert.deepEqual((await t.state()).owned.gifts, {});
  }
});

// What a date's prompts sent before #2128 (staging 0.8.10, sha256 of the messages as JSON), for datePrompts() below
// with no gift: a date without one is planned and written exactly as before.
// The canon writing rule now names an existing world's characters, so every date prompt's bytes moved.
// betweenYou's slow burn holds back love, not attraction, and carries the affection level, so these moved.
// A chapter's last scene hands an open decision to the player, and no scene assumes a choice never made.
// The affection line reads "of 20" (the bond ranks), so these moved again.
// The writing rules ask for plain prose and dialogue in each speaker's own register, so these moved.
// The writing rules add lines on narration, spoken dialogue and echoing, so these moved.
// The writing rules no longer ask for what the protagonist feels in their body, so these moved.
// #2384: the writing rules drop the dialogue rule, and scenes ask for spoken lines in its place, so these moved.
// The writing rules ask not to fall into patterns, so every prompt that carries them moved.
// The writing rules, the spoken-line rule and the pacing line are reworded for plainer speech, narration and plot, so
// every prompt that carries them moved.
// The story context names the central mystery, and the affection line asks for tension, then smaller intimate scenes past level 10, so these moved.
// Spoken lines run like real conversation, narration goes in whole sentences in order, the protagonist may be silly or
// wrong, faces contradict words only now and then, and the built-in sentence patterns are banned in narration only, so
// every prompt with them moved.
// #2513: whole sentences are narration's alone, speech is said on the spot, two stiff patterns are banned everywhere
// and flourishes of speech join the tells, so every prompt with the writing rules or the spoken-line rule moved.
// #2521: the writing rules' voice line is a paragraph on distinct, natural voices, and the spoken-line rule loses the
// clause it covers, so every prompt with the writing rules or the spoken-line rule moved.
// The voice line is back to how people's lives make them speak, with a sentence on clever people, and the spoken-line
// rule gets its clause back, so the same prompts moved again.
// The scene writer writes no cg brief (a key image's prompt is written from the scene), so its language line
// asks for "tags in English" only, and every scene moved.
// #2577: a love interest's bible holds no sample lines, so the plan's full bible lost its empty `samples` and the plan
// moved by that alone.
// #2629: the writing rules say an open grievance shows in how its holder treats the other, and the scenes' choice
// effects ask for options that can hurt a love interest, so the plan and every scene moved.
// #2720: the writing rules gain a line on people's motives, so the plan and every scene moved.
// #2726: the affection line says it never caps a scene and the intimacy choice rule is reworded, so the plan and every
// scene moved.
// #2735: story prompts open with the writer's role and the content contract's school-role sentence allows a university
// student, so the plan and every scene moved.
// Chapter prose changes the three narrated scenes. The separate date plan stays byte-identical.
const BEFORE_GIFTS: Record<string, string> = {
  plan: "3c4dffc2d753d1a5",
  scene1: "599a63e2253c62a9",
  scene2: "7b0ec4bd28def1ca",
  scene3: "a40009e8a5a9a0a2",
};

/** P26 and the three scenes of one date, from fixed documents, with or without a gift (#2933: or what she planned). */
function datePrompts(gift?: GiftId, planned?: string) {
  const world = normalizeWorld({
    title: "The Lantern Court",
    setting: "A harbour city lit by lanterns that must never go out.",
    mystery: { question: "Who puts out the lanterns?", truth: "The harbour master.", pieces: {} },
    connections: { narration: "conn-text" },
  });
  const units = CAST.map((li) => ({ ...normalizeUnit({}), id: li.id, name: li.name, pronouns: HE, bible: bible() }));
  const player = { ...normalizePlayer({}), name: "Ines", pronouns: SHE };
  const state = normalizeState({ lis: Object.fromEntries(CAST.map((li) => [li.id, defaultLiState()])) });
  const kai = units.find((unit) => unit.id === KAI)!;
  const date: DatePlan = {
    li: KAI,
    place: "aquarium",
    placeName: "The Lantern Aquarium",
    herLook: "base",
    hisLook: "base",
    goesWrong: false,
    makeItRight: null,
    keepsake: { brief: "The two of them before the jellyfish tank." },
    ...(gift ? { gift } : {}),
  };
  const nodes: ChapterNode[] = [0, 1, 2].map((i) => ({
    i,
    kind: "beat",
    guide: `Scene ${i + 1} of the date.`,
    cast: [KAI],
  }));
  const chapter = { kind: "date" as const, title: "Jellyfish Hour", lead: KAI, li: KAI, nodes, date };
  const scene = (node: ChapterNode) =>
    beatMessages({ world, player, units, state, chapter, node, storySoFar: [], memory: "" });
  return {
    plan: datePlanMessages({
      world,
      player,
      unit: kai,
      state,
      place: "aquarium",
      makeItRight: null,
      memory: "",
      gift,
      ...(planned === undefined ? {} : { planned }),
    }),
    scene1: scene(nodes[0]!),
    scene2: scene(nodes[1]!),
    scene3: scene(nodes[2]!),
  };
}

test("a date without a gift keeps every prompt as it was, and a gift adds only its own lines, to the uncached task", () => {
  const digest = (messages: unknown) =>
    createHash("sha256").update(JSON.stringify(messages)).digest("hex").slice(0, 16);
  const without = datePrompts();
  assert.deepEqual(
    Object.fromEntries(Object.entries(without).map(([kind, messages]) => [kind, digest(messages)])),
    BEFORE_GIFTS,
  );
  const gifted = datePrompts("flowers");
  // P26: one RULES line in its instructions, and THE GIFT after THE PLACE.
  const rule = gifted.plan[0]!.content.split("\n").find((line) => line.startsWith("- THE GIFT:"))!;
  assert.equal(gifted.plan[0]!.content.replace(`${rule}\n`, ""), without.plan[0]!.content);
  assert.equal(
    gifted.plan[1]!.content.replace(
      "\n\nTHE GIFT\nThe protagonist brings Kai a bouquet of flowers, given in scene 1.",
      "",
    ),
    without.plan[1]!.content,
  );
  // Each scene: every message but its own task as before (so a chapter's scenes still share one cached prompt), and
  // the task with one line more, after the date's framing.
  for (const kind of ["scene1", "scene2", "scene3"] as const) {
    assert.deepEqual(gifted[kind].slice(0, -1), without[kind].slice(0, -1), kind);
    const task = gifted[kind].at(-1)!.content;
    const line = task.split("\n").find((entry) => /^(?:THE GIFT: in this scene|Earlier tonight)/.test(entry))!;
    assert.ok(line, kind);
    assert.ok(task.includes(`Keep it to the two of them; anyone else passes at the edges.\n${line}\n`), kind);
    assert.equal(task.replace(`\n${line}`, ""), without[kind].at(-1)!.content, kind);
  }
});

// ── #2424: the date he asks her on in Messages ──

const INVITED = "m-invite-0001abcd";

/** Kai's thread with his date invitation waiting (S/phone/invite.ts writes it). */
async function inviteFromKai(t: DateWorld, message = INVITED) {
  await t.store.mutateDoc(runDocTarget("chat", chatId(t.runId, KAI)), normalizeThread, (thread) => ({
    ...thread,
    li: KAI,
    messages: [
      ...thread.messages,
      {
        id: message,
        who: "li" as const,
        text: "Come out with me tonight. I'll choose where.",
        at: "2026-11-20T09:00:00.000Z",
        invite: { status: "pending" as const, kind: "date" as const },
      },
    ],
  }));
}
const thread = async (t: DateWorld) => t.store.readDoc(chatId(t.runId, KAI), normalizeThread);

test("his date invitation: accepting plans three scenes he chooses, accepts it once, and pays as a date", async () => {
  const t = await dateWorld("r-invdate-aa0001");
  await inviteFromKai(t);
  const body = { li: KAI, message: INVITED, herLook: "base" };
  const started = await t.call("POST", "/runs/:run/dates/invited", body);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const key = started.body.date.key;
  assert.deepEqual([key, started.body.resumed, started.body.date.state], ["date-1", false, "reading"]);
  const chapter = (await t.store.readDoc(chapterId(t.runId, key), normalizeChapter))!;
  assert.deepEqual(
    [chapter.date!.place, chapter.date!.invited, chapter.date!.item, chapter.nodes.length],
    ["partner-choice", INVITED, undefined, 3],
  );
  assert.ok(chapter.nodes.every((node) => node.cast.length === 1 && node.cast[0] === KAI));
  // P26: he asked her out, and the place and what they do are his to choose.
  const plan = t.calls.find((call) => isDatePlanner(call.messages))!.messages;
  assert.ok(
    plan
      .at(-1)!
      .content.includes("Kai asked the protagonist out, and chooses where to take them and what they do there"),
  );
  assert.equal(plan.at(-1)!.content.includes("won from Wish"), false);
  // What he wrote to ask goes with it, so the date keeps to anything he promised.
  assert.ok(
    plan
      .at(-1)!
      .content.includes(
        'Kai asked with these words, and the date keeps to anything they promised: "Come out with me tonight. I\'ll choose where."',
      ),
  );
  assert.deepEqual((await thread(t))!.messages.at(-1)!.invite, { status: "accepted", kind: "date", scene: key });

  // Accepted already: the same date again, planned once.
  const calls = t.calls.length;
  const again = await t.call("POST", "/runs/:run/dates/invited", body);
  assert.deepEqual([again.status, again.body.resumed, again.body.date.key], [200, true, key]);
  assert.equal(t.calls.length, calls);

  // It plays and pays as a date: 120 Starlight and 100 affection, once.
  await playDate(t, key, [1, 1, 1]);
  const before = await t.state();
  const done = await finish(t, key);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(
    done.body.grants.map((grant: { source: string; starlight?: number; affection?: number }) => [
      grant.source,
      grant.starlight ?? grant.affection,
    ]),
    [
      ["date", 120],
      ["date", 100],
    ],
  );
  const after = await t.state();
  assert.equal(after.wallet.starlight - before.wallet.starlight, 120);
  assert.equal(after.lis[KAI]!.points - before.lis[KAI]!.points, 100);
  assert.equal((await finish(t, key)).body.counted, false, "counted once");
});

test("his date invitation: refused for no such invitation, an answered one, or while he holds a grievance", async () => {
  const t = await dateWorld("r-invdate-aa0002");
  await inviteFromKai(t);
  const missing = await t.call("POST", "/runs/:run/dates/invited", {
    li: KAI,
    message: "m-nosuch-00000000",
    herLook: "base",
  });
  assert.deepEqual([missing.status, missing.body.code], [404, "not-found"]);
  // He holds a grievance with her (#2156): his dates wait, before anything is worn or planned.
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: {
      ...state.lis,
      [KAI]: {
        ...state.lis[KAI]!,
        grievances: [
          { id: "g-y", li: KAI, by: "li", text: "She lied.", severity: "rupture", opened: "main-1/1", status: "open" },
        ],
        rupture: { grievanceId: "g-y", since: "2026-11-20T08:00:00.000Z", space: 0 },
      },
    },
  }));
  const held = await t.call("POST", "/runs/:run/dates/invited", { li: KAI, message: INVITED, herLook: "base" });
  assert.deepEqual([held.status, held.body.code], [409, "locked"]);
  assert.equal(t.calls.length, 0, "nothing planned");
  // Declined in his thread: no date from it.
  await t.store.mutateDoc(runDocTarget("chat", chatId(t.runId, KAI)), normalizeThread, (current) => ({
    ...current,
    messages: current.messages.map((message) => ({ ...message, invite: { status: "declined", kind: "date" } })),
  }));
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, rupture: null, grievances: [] } },
  }));
  const answered = await t.call("POST", "/runs/:run/dates/invited", { li: KAI, message: INVITED, herLook: "base" });
  assert.deepEqual([answered.status, answered.body.code], [409, "conflict"]);
});

// ── #2933: a date she plans herself, each love interest once a week ──

const PLANNED = { cast: [KAI], place: "aquarium", herLook: "base" };
const thisWeek = () => forgeWeekKey(Date.now());

async function planOwnDate(t: DateWorld, body: Record<string, unknown> = PLANNED) {
  const planned = await t.call("POST", "/runs/:run/dates/planned", body);
  assert.equal(planned.status, 200, JSON.stringify(planned.body));
  return planned.body;
}

const freeThisWeek = async (t: DateWorld) => (await t.call("GET", "/runs/:run/dates")).body.free as string[];

const beginPlan = (t: DateWorld, fields: object = {}) =>
  t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, background: true, ...fields });
const readDates = async (t: DateWorld) => (await t.call("GET", "/runs/:run/dates")).body;

test("#3034: a player invitation returns before the model, survives leaving, and becomes playable once", async () => {
  const t = await dateWorld("r-dateplan-cc0001");
  const hold = holdModel(t);
  try {
    const accepted = beginPlan(t);
    await until(hold.started, "date planner");
    const first = await Promise.race([accepted, new Promise<null>((done) => setTimeout(() => done(null), 500))]);
    assert.ok(first, "planning must not keep the invitation dialog open");
    assert.deepEqual([first.status, first.body.plan.state, first.body.plan.cast], [200, "planning", [KAI]]);
    const list = await readDates(t);
    assert.deepEqual(list.plan, first.body.plan);
    assert.equal((await t.call("GET", "/runs/:run")).body.view.datePlanning, true);
    assert.deepEqual(list.open, []);
    assert.deepEqual(list.free, [KAI, MIR, SOL]);
    assert.equal((await beginPlan(t)).status, 409);
    // Cancelling a foreground operation must not cancel the invitation. A Wish date may save first.
    await t.call("POST", "/runs/:run/cancel");
    const won = await Promise.race([startDate(t), new Promise<null>((done) => setTimeout(() => done(null), 1000))]);
    assert.equal(won?.date.key, "date-1");
    assert.deepEqual((await readDates(t)).plan, first.body.plan);
  } finally {
    hold.release();
  }
  await until(async () => !(await readDates(t)).plan, "completed plan");
  const list = await readDates(t);
  assert.equal((await t.call("GET", "/runs/:run")).body.view.datePlanning, undefined);
  assert.deepEqual(
    list.open.map(({ key, planned, ready }) => [key, planned, ready]),
    [
      ["date-2", true, true],
      ["date-1", undefined, undefined],
    ],
  );
  assert.deepEqual(list.free, [MIR, SOL]);
  assert.equal(t.calls.length, 2);
});

test("#3034: failed plans are visible on return, and retry never spends the gift or week twice", async () => {
  let bad = true;
  const t = await dateWorld("r-dateplan-cc0002", { plan: () => (bad ? {} : datePlan()) });
  assert.equal((await beginPlan(t, { gift: "flowers" })).status, 409);
  assert.ok(!(await readDates(t)).plan);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    owned: { ...state.owned, gifts: { flowers: 1 } },
  }));
  const first = await beginPlan(t, { gift: "flowers" });
  assert.equal(first.status, 200);
  await until(async () => (await readDates(t)).plan?.state === "failed", "failed plan");
  const failed = (await readDates(t)).plan;
  assert.deepEqual([failed.id, failed.code], [first.body.plan.id, "bad-format"]);
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1 });
  assert.equal((await t.state()).plannedWeekly, undefined);
  bad = false;
  const again = await beginPlan(t, { gift: "flowers" });
  assert.notEqual(again.body.plan.id, failed.id);
  await t.call("POST", "/runs/:run/dates/planned/cancel", { id: failed.id });
  await until(async () => !(await readDates(t)).plan, "retried plan");
  assert.deepEqual((await t.state()).owned.gifts, {});
  assert.deepEqual((await readDates(t)).free, [MIR, SOL]);
});

test("#3034: a provider failure cannot echo the plan in Dates, and deletion forgets the failure", async () => {
  const words = "A private plan the provider quoted";
  const t = await dateWorld("r-dateplan-cc0004", {
    plan: () => {
      throw new Error(words);
    },
  });
  const accepted = await beginPlan(t, { plan: words });
  assert.ok(!JSON.stringify(accepted.body).includes(words));
  await until(async () => (await readDates(t)).plan?.state === "failed", "provider failure");
  const failed = (await readDates(t)).plan;
  assert.equal(failed.code, "provider");
  assert.ok(!JSON.stringify(failed).includes(words), "provider details must not be stored on the invitation");
  const deleted = await t.call("POST", "/runs/:run/delete", { confirmTitle: "The Lantern Court" });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  assert.equal(t.deps.datePlans?.has(t.runId), false);
});

test("#3034: lowering Heat while the background date plans keeps the gift and the week free", async () => {
  const t = await dateWorld("r-dateplan-cc0005", { content: { ...defaultContent(), heat: "explicit" } });
  await giveGifts(t, { aphrodisiac: 1 });
  const hold = holdModel(t);
  try {
    const accepted = await beginPlan(t, { gift: "aphrodisiac" });
    assert.equal(accepted.status, 200);
    await until(hold.started, "date planner");
    const lowered = await t.call("POST", "/runs/:run/settings", { content: { ...defaultContent(), heat: "sfw" } });
    assert.equal(lowered.status, 200, JSON.stringify(lowered.body));
  } finally {
    hold.release();
  }
  await until(async () => (await readDates(t)).plan?.state !== "planning", "rechecking Heat");
  assert.equal((await readDates(t)).plan?.code, "locked");
  assert.deepEqual((await readDates(t)).open, []);
  assert.deepEqual((await t.state()).owned.gifts, { aphrodisiac: 1 });
  assert.equal((await t.state()).plannedWeekly, undefined);
});

test("#3034: lowering Heat cannot commit between a date's final settings check and the write that spends the gift", async () => {
  const t = await dateWorld("r-dateplan-cc0006", { content: { ...defaultContent(), heat: "explicit" } });
  await giveGifts(t, { aphrodisiac: 1 });
  const update = t.fake.documents.update;
  const order: string[] = [];
  let writing = false;
  let release = () => {};
  const hold = new Promise<void>((done) => (release = done));
  t.fake.documents.update = async (input) => {
    const registering = input.id === stateId(t.runId) && !!(input.data as RunState).plannedWeekly;
    if (registering) {
      writing = true;
      await hold;
    }
    const saved = await update(input);
    if (saved && registering) order.push("date");
    if (saved && input.id === worldId(t.runId)) order.push("settings");
    return saved;
  };
  try {
    const plan = (await beginPlan(t, { gift: "aphrodisiac" })).body.plan;
    await until(() => writing, "date state write");
    const settings = t.call("POST", "/runs/:run/settings", { content: { ...defaultContent(), heat: "sfw" } });
    // Cancel once the save has started must wait for its result. Lowering Heat cannot overtake the save.
    await t.call("POST", "/runs/:run/dates/planned/cancel", { id: plan.id });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await readDates(t)).plan?.id, plan.id);
    release();
    assert.equal((await settings).status, 200);
    await until(async () => !(await readDates(t)).plan, "date registered");
    assert.deepEqual(order, ["date", "settings"]);
    assert.deepEqual((await t.state()).owned.gifts, {});
    assert.equal((await readDates(t)).open.length, 1);
  } finally {
    release();
    t.fake.documents.update = update;
  }
});

test("#3034: cancelling a date waiting behind a phone reply frees the invitation before the reply finishes", async () => {
  const t = await dateWorld("r-dateplan-cc0007");
  await giveGifts(t, { flowers: 1 });
  let release = () => {};
  const hold = new Promise<void>((done) => (release = done));
  const reply = runForeground(t.runId, () => hold);
  try {
    const plan = (await beginPlan(t, { gift: "flowers" })).body.plan;
    await until(() => t.calls.length === 1, "plan generated");
    await new Promise((resolve) => setImmediate(resolve));
    await t.call("POST", "/runs/:run/dates/planned/cancel", { id: plan.id });
    await until(async () => !(await readDates(t)).plan, "cancel before the phone reply", 500);
    const second = await beginPlan(t, { cast: [MIR] });
    assert.equal(second.status, 200);
    await until(() => t.calls.length === 2, "second plan before the phone reply");
  } finally {
    release();
    await reply;
  }
  await until(async () => !(await readDates(t)).plan, "second plan registered");
  const dates = await readDates(t);
  assert.deepEqual(
    dates.open.map((entry: { key: string }) => entry.key),
    ["date-1"],
  );
  assert.deepEqual(dates.free, [KAI, SOL]);
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1 });
});

test("#3034: only an explicit cancel of this invitation stops the plan before saving", async () => {
  const t = await dateWorld("r-dateplan-cc0003");
  const hold = holdModel(t);
  try {
    const accepted = beginPlan(t);
    await until(hold.started, "date planner");
    const plan = (await readDates(t)).plan;
    assert.ok(plan);
    await accepted;
    assert.equal((await t.call("POST", "/runs/:run/dates/planned/cancel", { id: plan.id })).status, 200);
  } finally {
    hold.release();
  }
  await until(async () => !(await readDates(t)).plan, "cancelled plan");
  assert.deepEqual((await readDates(t)).open, []);
  assert.equal((await t.state()).plannedWeekly, undefined);
});

/** Her record of this week's planned dates, moved back a week: what a new Monday finds. */
async function nextMonday(t: DateWorld) {
  const lastWeek = forgeWeekKey(Date.now() - 7 * 86_400_000);
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    plannedWeekly: { days: { [lastWeek]: state.plannedWeekly!.days[thisWeek()]! } },
  }));
}

test("a date in the player's words checks the original request and keeps it through repair", async () => {
  const request = "chcemy uprawiać seks";
  let plans = 0;
  const t = await dateWorld("r-dateheat-aa0004", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () => datePlan({ requestedSex: ++plans === 1 ? request : false }),
  });
  await giveGifts(t, { flowers: 1 });
  const failed = await t.call("POST", "/runs/:run/dates/planned", {
    ...PLANNED,
    plan: `Po kolacji ${request}.`,
    gift: "flowers",
  });
  assert.equal(failed.status, 502);
  assert.equal(plans, 2);
  assert.match(system(t.calls[0]!.messages), /requestedSex/);
  assert.match(t.calls[1]!.messages.at(-1)!.content, /sex: true/);
  assert.equal((await t.state()).plannedWeekly, undefined);
  assert.deepEqual((await t.state()).owned.gifts, { flowers: 1 });
  assert.ok(!t.fake.rows.has(chapterId(t.runId, "date-1")));
});

test("a player-planned date sends only its marked beat to the separate writer and keeps the quote private", async () => {
  const request = "chcemy uprawiać seks";
  let calls = 0;
  const t = await dateWorld("r-dateheat-aa0005", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () =>
      datePlan({
        requestedSex: request,
        beats: [{ guide: "They arrive." }, { guide: "Their night.", sex: ++calls === 2 }, { guide: "Dawn." }],
      }),
  });
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    sexScenes: true,
    connections: { ...world.connections, sex: "conn-sex" },
  }));
  const started = await planOwnDate(t, { ...PLANNED, plan: `Po kolacji ${request}.` });
  const chapter = (await t.store.readDoc(chapterId(t.runId, started.date.key), normalizeChapter))!;
  assert.equal(calls, 2);
  assert.deepEqual(
    chapter.nodes.map((node) => node.sex),
    [undefined, true, undefined],
  );
  assert.ok(!JSON.stringify([started, chapter]).includes(request));
});

test("a date plan distinguishes a negative, a blank and an invented request", async () => {
  let calls = 0;
  const t = await dateWorld("r-dateheat-aa0006", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () => datePlan({ requestedSex: ++calls === 1 ? "invented" : false }),
  });
  const date = await planOwnDate(t, { ...PLANNED, plan: "Tylko flirt. Bez seksu." });
  assert.equal(calls, 2, "the first quote was absent from the player's plan");
  const chapter = (await t.store.readDoc(chapterId(t.runId, date.date.key), normalizeChapter))!;
  assert.ok(chapter.nodes.every((node) => !node.sex && !node.intimate));
  await planOwnDate(t, { ...PLANNED, cast: [MIR], plan: "   " });
  assert.equal(calls, 3);
  assert.doesNotMatch(system(t.calls.filter((call) => isDatePlanner(call.messages)).at(-1)!.messages), /requestedSex/);
});

test("a restriction in the player's own plan can displace a request, but the request cannot excuse itself", async () => {
  const request = "We want to have sex";
  const limit = "never on the water";
  let calls = 0;
  const t = await dateWorld("r-dateheat-aa0008", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () => datePlan({ requestedSex: request, limited: ++calls === 1 ? request : limit }),
  });
  const result = await planOwnDate(t, { ...PLANNED, place: "seaside", plan: `${request}, but ${limit}.` });
  assert.equal(calls, 2);
  const chapter = (await t.store.readDoc(chapterId(t.runId, result.date.key), normalizeChapter))!;
  assert.ok(chapter.nodes.every((node) => !node.sex && !node.intimate));
  assert.ok(!JSON.stringify(chapter).includes(limit));
});

test("even without a promised scene a Date cannot mark a scene and claim a limit at once", async () => {
  let calls = 0;
  const t = await dateWorld("r-dateheat-aa0009", {
    content: { ...defaultContent(), heat: "explicit" },
    plan: () =>
      ++calls === 1
        ? datePlan({
            requestedSex: false,
            limited: "Just tea",
            beats: [1, 2, 3].map((n) => ({ guide: "Tea.", sex: n === 2 })),
          })
        : datePlan({ requestedSex: false }),
  });
  await planOwnDate(t, { ...PLANNED, plan: "Just tea" });
  assert.equal(calls, 2);
  assert.match(t.calls[1]!.messages.at(-1)!.content, /cannot also mark/);
});

test("#2933: each love interest comes on one date she plans a week; the others stay free, and Monday frees them all", async () => {
  const t = await dateWorld("r-plandate-aa0001");
  assert.deepEqual(await freeThisWeek(t), [KAI, MIR, SOL]);
  // Two taps at once plan one date: the second is refused inside the run's queue, before its model call.
  const [one, two] = await Promise.all([
    t.call("POST", "/runs/:run/dates/planned", PLANNED),
    t.call("POST", "/runs/:run/dates/planned", PLANNED),
  ]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  assert.equal(t.calls.length, 1);
  const first = (one.status === 200 ? one : two).body;
  assert.deepEqual(
    [first.date.key, first.date.planned, first.date.cast, first.date.state, first.resumed],
    ["date-1", true, [KAI], "reading", false],
  );
  const chapter = (await t.store.readDoc(chapterId(t.runId, "date-1"), normalizeChapter))!;
  assert.deepEqual(
    [chapter.date!.planned, chapter.date!.place, chapter.date!.cast, chapter.date!.item, chapter.date!.newcomers],
    [true, "aquarium", [KAI], undefined, undefined],
  );
  assert.equal(chapter.nodes.length, 3);
  assert.deepEqual((await t.state()).plannedWeekly, { days: { [thisWeek()]: { attempts: 1, wrote: [KAI] } } });
  // Only Kai is taken: Mireille and Sol are still free this week.
  assert.deepEqual(await freeThisWeek(t), [MIR, SOL]);

  // Kai again, alone or with someone free: refused before any model call, and nothing more is recorded.
  for (const cast of [[KAI], [MIR, KAI]]) {
    const again = await t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, cast });
    assert.deepEqual([again.status, again.body.code], [409, "conflict"], JSON.stringify(cast));
  }
  assert.equal(t.calls.length, 1);
  assert.deepEqual((await t.state()).plannedWeekly, { days: { [thisWeek()]: { attempts: 1, wrote: [KAI] } } });

  // Mireille and Sol together: then nobody is free until Monday.
  const second = await planOwnDate(t, { ...PLANNED, cast: [MIR, SOL] });
  assert.deepEqual([second.date.key, second.date.cast], ["date-2", [MIR, SOL]]);
  assert.deepEqual(await freeThisWeek(t), []);
  for (const li of [KAI, MIR, SOL]) {
    const locked = await t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, cast: [li] });
    assert.deepEqual([locked.status, locked.body.code], [409, "conflict"]);
  }
  // A date won from Wish neither counts toward it nor takes the week.
  await startDate(t, { ...START, cast: [KAI] });
  assert.deepEqual((await t.state()).plannedWeekly!.days[thisWeek()], { attempts: 2, wrote: [KAI, MIR, SOL] });

  // On a new Monday everyone is free again, though both dates are still open, and last week's record goes.
  await nextMonday(t);
  assert.deepEqual(await freeThisWeek(t), [KAI, MIR, SOL]);
  await planOwnDate(t, { ...PLANNED, cast: [SOL] });
  assert.deepEqual((await t.state()).plannedWeekly, { days: { [thisWeek()]: { attempts: 1, wrote: [SOL] } } });
  assert.deepEqual(await freeThisWeek(t), [KAI, MIR]);
});

test("#2933: a planned date is refused before anything is planned, and a refused or failed plan takes nobody's week", async () => {
  // A plan that never has the three scenes the date needs fails after its repair turn.
  const t = await dateWorld("r-plandate-aa0002", { plan: () => datePlan({ beats: [{ guide: "Only one scene." }] }) });
  for (const [body, status] of [
    [{ ...PLANNED, cast: [] }, 400],
    [{ ...PLANNED, cast: [KAI, KAI] }, 400],
    [{ ...PLANNED, cast: ["li-nobody-zz99"] }, 404],
    // She always picks the place: never "they choose", nor a won date's.
    [{ ...PLANNED, place: "partner-choice" }, 400],
    [{ ...PLANNED, place: "pulled" }, 400],
    [{ ...PLANNED, place: "story" }, 400],
    [{ ...PLANNED, place: "story", storyPlace: "nowhere" }, 400],
    [{ ...PLANNED, plan: "x".repeat(301) }, 400],
    [{ ...PLANNED, herLook: "gown" }, 404],
    // A gift she has none of.
    [{ ...PLANNED, gift: "flowers" }, 409],
  ] as const) {
    const refused = await t.call("POST", "/runs/:run/dates/planned", body);
    assert.equal(refused.status, status, JSON.stringify([body, refused.body]));
  }
  assert.equal(t.calls.length, 0, "no model call for a refused plan");

  const failed = await t.call("POST", "/runs/:run/dates/planned", PLANNED);
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  assert.ok(t.calls.length > 0);
  assert.equal(t.fake.rows.has(`${t.runId}:chapter:date-1`), false);
  assert.equal((await t.state()).plannedWeekly, undefined, "a failed plan takes nobody's week");
  assert.deepEqual(await freeThisWeek(t), [KAI, MIR, SOL]);

  // He holds a grievance with her (#2156): his dates wait, refused as locked before anything is planned.
  const calls = t.calls.length;
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: {
      ...state.lis,
      [KAI]: {
        ...state.lis[KAI]!,
        grievances: [
          { id: "g-y", li: KAI, by: "li", text: "She lied.", severity: "rupture", opened: "main-1/1", status: "open" },
        ],
        rupture: { grievanceId: "g-y", since: "2026-11-20T08:00:00.000Z", space: 0 },
      },
    },
  }));
  const held = await t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, cast: [MIR, KAI] });
  assert.deepEqual([held.status, held.body.code], [409, "locked"]);
  assert.equal(t.calls.length, calls);
  assert.equal((await t.state()).plannedWeekly, undefined);
});

test("#2933: a planned date pays as a won date: Starlight within the day's cap, uncapped affection for everyone on it, once", async () => {
  const t = await dateWorld("r-plandate-aa0003");
  await giveGifts(t, { flowers: 1 });
  // The games have used today's affection with Kai and Mireille, and today's Starlight but 50.
  const games = Object.fromEntries([KAI, MIR].map((li) => [li, OUTSIDE_AFFECTION_DAILY_CAP]));
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    daily: { dayKey: forgeDayKey(Date.now()), starlight: ACTIVITY_STARLIGHT_DAILY_CAP - 50, affection: games },
  }));
  const planned = await planOwnDate(t, { ...PLANNED, cast: [KAI, MIR], gift: "flowers" });
  // The gift is spent by the same write that saves the date and takes the week.
  assert.deepEqual((await t.state()).owned.gifts, {});
  assert.equal((await finish(t, planned.date.key)).status, 409, "not before its last scene is read");
  await playDate(t, planned.date.key, [1, 1, 1]);
  const done = await finish(t, planned.date.key);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(done.body.grants, [
    { source: "date", starlight: 50 },
    { source: "date", li: KAI, affection: 50 },
    { source: "date", li: MIR, affection: 50 },
    { source: "gift", li: KAI, affection: 20 },
    { source: "gift", li: MIR, affection: 20 },
  ]);
  let state = await t.state();
  assert.deepEqual([state.lis[KAI]!.points, state.lis[MIR]!.points], [70, 70]);
  assert.deepEqual(state.daily.affection, games, "the date leaves the games' cap as it was");
  assert.deepEqual(
    state.timeline.filter((entry) => entry.kind === "first-date").map((entry) => entry.li),
    [KAI, MIR],
  );
  // A replay answers the same outcome and pays nothing more.
  const replay = await finish(t, planned.date.key);
  assert.deepEqual([replay.body.counted, replay.body.grants, replay.body.outcome], [false, [], done.body.outcome]);
  assert.deepEqual([(await t.state()).lis[KAI]!.points, (await t.state()).wallet], [70, state.wallet]);
  const view = (await t.call("GET", "/runs/:run/dates")).body;
  assert.deepEqual(
    [view.dates[0].key, view.dates[0].planned, view.dates[0].cast, view.open],
    [planned.date.key, true, [KAI, MIR], []],
  );

  // Next week, with Kai again: he is paid his share though he has been on a date before; only Sol's is a first date.
  await nextMonday(t);
  const next = await planOwnDate(t, { ...PLANNED, cast: [KAI, SOL] });
  await playDate(t, next.date.key, [2, 2, 2]);
  const second = await finish(t, next.date.key);
  assert.deepEqual(second.body.grants, [
    { source: "date", li: KAI, affection: 50 },
    { source: "date", li: SOL, affection: 50 },
  ]);
  state = await t.state();
  assert.deepEqual([state.lis[KAI]!.points, state.lis[SOL]!.points], [120, 50]);
  assert.deepEqual(
    state.timeline.filter((entry) => entry.kind === "first-date").map((entry) => entry.li),
    [KAI, MIR, SOL],
  );
});

test("#2933: what she plans reaches P26 in the three approved lines; with none the prompt is as before, and she picks the place", async () => {
  const without = datePrompts();
  // Nothing written (or only spaces): byte for byte the prompt of a date at that place with that cast and gift.
  assert.deepEqual(datePrompts(undefined, "").plan, without.plan);
  assert.deepEqual(datePrompts(undefined, "  ").plan, without.plan);
  assert.deepEqual(datePrompts("flowers", "").plan, datePrompts("flowers").plan);
  const words = "Take him to the lantern festival and teach him to fold a paper boat.";
  const planned = datePrompts(undefined, `  ${words}  `).plan;
  const lines = [
    "WHAT THE PROTAGONIST PLANNED (the player's own words)",
    JSON.stringify(words),
    "Ines planned this date for Kai and chose what they do; the date keeps to it.",
  ].join("\n");
  assert.equal(planned[0]!.content, without.plan[0]!.content, "the instructions are unchanged");
  assert.ok(planned[1]!.content.includes(`\n\n${lines}\n\nPlan the date with Kai`));
  assert.equal(planned[1]!.content.replace(`\n\n${lines}`, ""), without.plan[1]!.content, "nothing else changes");

  // Through the route: with several, the line names them all; the place is hers, never his choice.
  const t = await dateWorld("r-plandate-aa0004");
  const lighthouse = { name: "The Old Lighthouse", tags: "lighthouse, night sea, lamp room" };
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { ...world.places, [placeKey(lighthouse.name)]: lighthouse },
  }));
  const group = await planOwnDate(t, {
    ...PLANNED,
    cast: [KAI, MIR],
    place: "story",
    storyPlace: placeKey(lighthouse.name),
    plan: `  ${words}  `,
  });
  const plan = t.calls.find((call) => isDatePlanner(call.messages))!.messages;
  const task = plan.at(-1)!.content;
  assert.ok(
    task.includes(
      `\n\nWHAT THE PROTAGONIST PLANNED (the player's own words)\n${JSON.stringify(words)}\nInes planned this date for Kai and Mireille and chose what they do; the date keeps to it.\n\n`,
    ),
  );
  assert.ok(
    task.includes(
      '"The Old Lighthouse", a place in this world (lighthouse, night sea, lamp room). The date goes there: keep that name for it.',
    ),
  );
  assert.equal(
    /chooses where to take them|won from Wish/.test(plan.map((message) => message.content).join("\n")),
    false,
  );
  // The date keeps the painted place's own name, whatever the plan called it.
  assert.equal(group.date.placeName, "The Old Lighthouse");

  // With the box left empty, P26 has no such lines, and a Date Night place goes in as its spirit.
  const calls = t.calls.length;
  await planOwnDate(t, { ...PLANNED, cast: [SOL] });
  const alone = t.calls
    .slice(calls)
    .find((call) => isDatePlanner(call.messages))!
    .messages.at(-1)!.content;
  assert.equal(alone.includes("WHAT THE PROTAGONIST PLANNED"), false);
  assert.ok(alone.includes("a night aquarium after closing: blue light through the tanks"));
  assert.equal(alone.includes("chooses where to take them"), false);
});

test("#2933: a plan begun last week and saved this week takes them for this week, and is refused for someone taken in it", async () => {
  // P26 answers in the week after the plan began, as a plan begun late on a Sunday is saved after midnight.
  const now = Date.now;
  const aWeekAgo = () => now() - 7 * 86_400_000;
  const t = await dateWorld("r-plandate-aa0005", {
    plan: () => {
      Date.now = now;
      return datePlan();
    },
  });
  try {
    Date.now = aWeekAgo;
    await planOwnDate(t);
    assert.deepEqual((await t.state()).plannedWeekly, { days: { [thisWeek()]: { attempts: 1, wrote: [KAI] } } });
    assert.deepEqual(await freeThisWeek(t), [MIR, SOL]);
    // Begun last week again, when Kai was free: the week it is saved in already has him, so its save refuses him.
    Date.now = aWeekAgo;
    const again = await t.call("POST", "/runs/:run/dates/planned", PLANNED);
    assert.deepEqual([again.status, again.body.code], [409, "conflict"], JSON.stringify(again.body));
    assert.equal(t.fake.rows.has(chapterId(t.runId, "date-2")), false);
    assert.deepEqual((await t.state()).plannedWeekly, { days: { [thisWeek()]: { attempts: 1, wrote: [KAI] } } });
  } finally {
    Date.now = now;
  }
});

test("#2933: a planned date closed before its save takes nobody's week nor its gift; one closed as it saves is kept", async () => {
  const t = await dateWorld("r-plandate-aa0006");
  await giveGifts(t, { flowers: 1 });
  const { create, update } = t.fake.documents;
  try {
    // She closes the plan while its chapter is written, before the write that takes the week and the gift.
    t.fake.documents.create = async (input) => {
      if (input.id === chapterId(t.runId, "date-1")) t.deps.cancellation!.cancel(t.runId);
      return create(input);
    };
    const closed = await t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, gift: "flowers" });
    await t.settle();
    assert.deepEqual([closed.status, closed.body.code], [409, "conflict"], JSON.stringify(closed.body));
    assert.equal(t.fake.rows.has(chapterId(t.runId, "date-1")), false);
    let state = await t.state();
    assert.deepEqual(
      [state.plannedWeekly, state.owned.gifts, state.chapters["date-1"]],
      [undefined, { flowers: 1 }, undefined],
    );
    assert.deepEqual(await freeThisWeek(t), [KAI, MIR, SOL]);
    t.fake.documents.create = create;

    // She closes it while the write that saves it is landing: the date is kept, so she gets it, not a refusal.
    t.fake.documents.update = async (input) => {
      if (input.id === stateId(t.runId) && (input.data as RunState).plannedWeekly) {
        t.deps.cancellation!.cancel(t.runId);
      }
      return update(input);
    };
    const kept = await t.call("POST", "/runs/:run/dates/planned", { ...PLANNED, gift: "flowers" });
    await t.settle();
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.deepEqual([kept.body.date.key, kept.body.date.planned], ["date-1", true]);
    state = await t.state();
    assert.deepEqual(
      [state.plannedWeekly, state.owned.gifts, !!state.chapters["date-1"]],
      [{ days: { [thisWeek()]: { attempts: 1, wrote: [KAI] } } }, {}, true],
    );
    assert.deepEqual(await freeThisWeek(t), [MIR, SOL]);
  } finally {
    Object.assign(t.fake.documents, { create, update });
  }
});

// ── #2939: a won date or his invitation closed while it is planned ──

/**
 * Runs `plan` with Cancel pressed while date-1's chapter is written (`chapter`: before the write that saves the date)
 * or while that write lands (`save`), then lets the plan stop.
 */
async function cancelledWhile<T>(t: DateWorld, when: "chapter" | "save", plan: () => Promise<T>): Promise<T> {
  const { create, update } = t.fake.documents;
  const cancel = () => t.deps.cancellation!.cancel(t.runId);
  if (when === "chapter") {
    t.fake.documents.create = async (input) => {
      if (input.id === chapterId(t.runId, "date-1")) cancel();
      return create(input);
    };
  } else {
    t.fake.documents.update = async (input) => {
      if (input.id === stateId(t.runId) && (input.data as RunState).chapters["date-1"]) cancel();
      return update(input);
    };
  }
  try {
    const answer = await plan();
    await t.settle();
    return answer;
  } finally {
    Object.assign(t.fake.documents, { create, update });
  }
}

test("#2939: a won date cancelled before its save spends no gift and keeps nothing; one cancelled as it saves is returned", async () => {
  const t = await dateWorld("r-wondate-aa0001");
  await giveGifts(t, { flowers: 1 });
  const cancelled = await cancelledWhile(t, "chapter", () => t.call("POST", "/runs/:run/dates/pulled", GIFTED));
  assert.deepEqual([cancelled.status, cancelled.body.code], [409, "conflict"], JSON.stringify(cancelled.body));
  assert.equal(t.fake.rows.has(chapterId(t.runId, "date-1")), false);
  let state = await t.state();
  assert.deepEqual([state.owned.gifts, state.chapters["date-1"]], [{ flowers: 1 }, undefined]);

  // The write that saves it was landing: the date is kept, so she gets it, not a refusal.
  const kept = await cancelledWhile(t, "save", () => t.call("POST", "/runs/:run/dates/pulled", GIFTED));
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.deepEqual([kept.body.date.key, kept.body.resumed], ["date-1", false]);
  state = await t.state();
  assert.deepEqual([state.owned.gifts, !!state.chapters["date-1"]], [{}, true]);
});

test("#2939: his invitation cancelled before its date is saved still waits and spends no gift; one cancelled as it saves is accepted", async () => {
  const t = await dateWorld("r-invdate-aa0003");
  await inviteFromKai(t);
  await giveGifts(t, { flowers: 1 });
  const body = { li: KAI, message: INVITED, herLook: "base", gift: "flowers" };
  const cancelled = await cancelledWhile(t, "chapter", () => t.call("POST", "/runs/:run/dates/invited", body));
  assert.deepEqual([cancelled.status, cancelled.body.code], [409, "conflict"], JSON.stringify(cancelled.body));
  assert.equal(t.fake.rows.has(chapterId(t.runId, "date-1")), false);
  let state = await t.state();
  assert.deepEqual([state.owned.gifts, state.chapters["date-1"]], [{ flowers: 1 }, undefined]);
  assert.deepEqual((await thread(t))!.messages.at(-1)!.invite, { status: "pending", kind: "date" });

  const kept = await cancelledWhile(t, "save", () => t.call("POST", "/runs/:run/dates/invited", body));
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.deepEqual([kept.body.date.key, kept.body.resumed], ["date-1", false]);
  state = await t.state();
  assert.deepEqual([state.owned.gifts, !!state.chapters["date-1"]], [{}, true]);
  assert.deepEqual((await thread(t))!.messages.at(-1)!.invite, { status: "accepted", kind: "date", scene: "date-1" });
});

// ── #3107: a won date, or one a love interest invites her on, is planned while the player goes on ──

/** A won date and Kai's invitation, as the date screen asks for each in the background. */
const WAITING_DATES = [
  { name: "a won date", path: "/runs/:run/dates/pulled", body: START, open: { item: START.item } },
  {
    name: "his invitation",
    path: "/runs/:run/dates/invited",
    body: { li: KAI, message: INVITED, herLook: "base" },
    open: { invite: { li: KAI, message: INVITED } },
  },
];

for (const [index, { name, path, body, open }] of WAITING_DATES.entries()) {
  test(`#3107: ${name} is planned while she writes messages, and Dates says which one, then its chapter`, async () => {
    const t = await dateWorld(`r-datewait-aa000${index}`);
    await inviteFromKai(t);
    await giveGifts(t, { flowers: 1 });
    const send = () => t.call("POST", path, { ...body, gift: "flowers", background: true, ask: `planned-${index}` });
    const hold = holdModel(t);
    try {
      const accepted = send();
      await until(hold.started, "date planner");
      const first = await Promise.race([accepted, new Promise<null>((done) => setTimeout(() => done(null), 500))]);
      assert.ok(first, "planning must not keep the date screen waiting");
      assert.deepEqual([first.status, first.body.plan.state, first.body.plan.cast], [200, "planning", [KAI]]);
      assert.deepEqual(first.body.plan.open, open);
      assert.deepEqual((await readDates(t)).plan, first.body.plan);
      const replied = await Promise.race([
        runForeground(t.runId, async () => "replied"),
        new Promise((done) => setTimeout(() => done("still waiting"), 500)),
      ]);
      assert.equal(replied, "replied");
      assert.equal((await t.call("POST", path, { ...body, background: true })).status, 409, "one plan at a time");
    } finally {
      hold.release();
    }
    await until(async () => (await readDates(t)).plan?.state === "ready", "the planned date");
    const { plan } = await readDates(t);
    assert.equal(plan.key, "date-1");
    assert.ok(await t.store.readDoc(chapterId(t.runId, "date-1"), normalizeChapter));
    // Sent again after its answer was lost: the same date, though its gift is given now.
    assert.deepEqual((await send()).body, { plan });
    assert.equal(t.calls.length, 1);
    assert.equal((await thread(t))!.messages.at(-1)!.invite!.status, "item" in open ? "pending" : "accepted");
  });

  test(`#3107: ${name} is not kept once he holds a grievance, or once it is cancelled, and spends no gift`, async () => {
    const t = await dateWorld(`r-datewait-bb000${index}`);
    await inviteFromKai(t);
    await giveGifts(t, { flowers: 1 });
    const before = (await t.state()).lis[KAI]!;
    const planDuring = async (meanwhile: (id: string) => Promise<unknown>) => {
      const hold = holdModel(t);
      try {
        const { plan } = (
          await t.call("POST", path, { ...body, gift: "flowers", background: true, ask: `mine-${index}` })
        ).body;
        await until(hold.started, "date planner");
        await meanwhile(plan.id);
      } finally {
        hold.release();
      }
      await until(async () => (await readDates(t)).plan?.state !== "planning", "the plan's end");
      return (await readDates(t)).plan;
    };
    const setKai = (changes: Partial<LiState>) =>
      t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
        ...state,
        lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, ...changes } },
      }));
    const refused = await planDuring(() =>
      setKai({
        grievances: [
          { id: "g-y", li: KAI, by: "li", text: "She lied.", severity: "rupture", opened: "main-1/1", status: "open" },
        ],
        rupture: { grievanceId: "g-y", since: "2026-11-20T08:00:00.000Z", space: 0 },
      }),
    );
    assert.deepEqual([refused.state, refused.status, refused.body.code], ["failed", 409, "locked"]);
    await setKai({ grievances: before.grievances, rupture: before.rupture });
    const cancel = (ask: string) => t.call("POST", "/runs/:run/dates/planned/cancel", { ask });
    // Its Cancel names the request, as the date screen knows no plan before the answer.
    const cancelled = await planDuring(async () => {
      await cancel("another");
      assert.equal((await readDates(t)).plan.ask, `mine-${index}`);
      await cancel(`mine-${index}`);
    });
    assert.equal(cancelled, null);
    // One that overtakes its request: no date is planned.
    await cancel("late");
    assert.equal((await t.call("POST", path, { ...body, background: true, ask: "late" })).status, 409);
    assert.equal((await readDates(t)).plan, null);
    assert.equal(await t.store.readDoc(chapterId(t.runId, "date-1"), normalizeChapter), null);
    assert.deepEqual((await t.state()).owned.gifts, { flowers: 1 });
    assert.equal((await thread(t))!.messages.at(-1)!.invite!.status, "pending");
  });
}

test("#3107: a won date planned while someone on it went on it with another counts only who is still new to it", async () => {
  const t = await dateWorld("r-datewait-cc0001");
  const hold = holdModel(t);
  try {
    await t.call("POST", "/runs/:run/dates/pulled", { ...START, cast: [KAI, MIR], background: true });
    await until(hold.started, "date planner");
    // A tab from before the update asks without `background`, in the run's own queue.
    assert.equal((await startDate(t, { ...START, cast: [KAI, SOL] })).date.key, "date-1");
  } finally {
    hold.release();
  }
  await until(async () => (await readDates(t)).plan?.state !== "planning", "the plan's end");
  assert.equal((await readDates(t)).plan.key, "date-2");
  const saved = (await t.store.readDoc(chapterId(t.runId, "date-2"), normalizeChapter))!;
  assert.deepEqual([saved.date!.cast, saved.date!.newcomers], [[KAI, MIR], [MIR]]);
});

test("#3107: an invitation whose date was saved, but which was not accepted yet, goes on with that date", async () => {
  const t = await dateWorld("r-datewait-cc0002");
  await inviteFromKai(t);
  const body = { li: KAI, message: INVITED, herLook: "base" };
  assert.equal((await t.call("POST", "/runs/:run/dates/invited", body)).body.date.key, "date-1");
  const setInvite = (invite: { status: "pending" | "declined"; kind: "date" }) =>
    t.store.updateDoc(runDocTarget("chat", chatId(t.runId, KAI)), normalizeThread, (current) => ({
      ...current,
      messages: current.messages.map((message) => (message.id === INVITED ? { ...message, invite } : message)),
    }));
  // The server stopped between the two writes.
  await setInvite({ status: "pending", kind: "date" });
  const again = await t.call("POST", "/runs/:run/dates/invited", body);
  assert.deepEqual([again.status, again.body.resumed, again.body.date.key], [200, true, "date-1"]);
  assert.equal(t.calls.length, 1, "no second date is planned");
  assert.deepEqual((await thread(t))!.messages.at(-1)!.invite, { status: "accepted", kind: "date", scene: "date-1" });
  // One still being saved is not registered yet, and its save can fail: it is not gone on with.
  await setInvite({ status: "pending", kind: "date" });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: {},
  }));
  assert.deepEqual((await readDates(t)).open, [], "nor offered in the Album");
  const fresh = await t.call("POST", "/runs/:run/dates/invited", body);
  assert.deepEqual([fresh.status, fresh.body.resumed, fresh.body.date.key], [200, false, "date-2"]);
  // Her Decline stands, whatever was saved.
  await setInvite({ status: "declined", kind: "date" });
  assert.equal((await t.call("POST", "/runs/:run/dates/invited", body)).status, 409);
});

test("#3107: a won date whose save was cut short before it was registered is neither offered nor gone on with", async () => {
  const t = await dateWorld("r-datewait-cc0004");
  assert.equal((await startDate(t, START)).date.key, "date-1");
  assert.equal((await readDates(t)).open.length, 1);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: {},
  }));
  const { open, pulled } = await readDates(t);
  assert.deepEqual([open, pulled[0].plays, pulled[0].playedBy], [[], [], []]);
  const fresh = await startDate(t, START);
  assert.deepEqual([fresh.resumed, fresh.date.key], [false, "date-2"]);
});

test("#3107: a date saved while Dates is read is still named as planned, so Dates is read once more", async () => {
  const t = await dateWorld("r-datewait-cc0003");
  const plan = { id: "p-1", cast: [KAI], state: "planning" as const };
  t.deps.datePlans!.set(t.runId, plan);
  const list = t.store.listRun.bind(t.store);
  t.store.listRun = async (...args: Parameters<typeof list>) => {
    t.deps.datePlans!.delete(t.runId);
    return list(...args);
  };
  assert.deepEqual((await readDates(t)).plan, plan);
});

// #3117: the picker groups a story's places by the names the writer gave them, whatever order or signs it keeps to.
test("#3123: 'the' and a missing comma make no other room, and a scene hears of the rooms where it opens", () => {
  const same = [
    "Opera House, Balcony",
    "The Opera House, the Balcony",
    "the balcony, Opera House",
    "Opera House Balcony",
  ];
  for (const a of same) for (const b of same) assert.ok(samePlace(a, b), `${a} = ${b}`);
  assert.ok(samePlace("Museum, East Wing, Atrium", "The Atrium, East Wing Museum"));
  assert.ok(samePlace("Museum, East Wing, Atrium", "Atrium Museum East Wing"));
  assert.ok(samePlace("Pier, Bay, Town, Coast", "The Coast, Town, the Bay, Pier"));
  for (const [a, b] of [
    ["Opera House, Balcony", "Opera House"],
    ["Opera House, Balcony", "Opera House, Balcony Bar"],
    ["Gallery, South Manor", "Gallery, North Manor"],
    ["Manor North, Gallery", "North Manor, Gallery"],
    ["Room A", "Room"],
    ["Theatre Bar", "Bar"],
    ["The", "—"],
  ] as const)
    assert.ok(!samePlace(a, b), `${a} is not ${b}`);

  const art = { state: "ready" as const, at: "2026-12-29T10:00:00.000Z", url: "/a.png" };
  const list = [...same, "Harbour", "Opera House, Stage"].map((name) => ({ name }));
  assert.deepEqual(
    onePerRoom(list).map(({ name }) => name),
    [same[0], "Harbour", "Opera House, Stage"],
  );
  assert.deepEqual(
    onePerRoom(list, ({ name }) => name === same[2]).map(({ name }) => name),
    [same[2], "Harbour", "Opera House, Stage"],
    "the spelling asked for stands in its room's place",
  );
  const joined = ["Opera House Balcony", "Harbour", "Balcony Opera House", "The Opera House, Balcony"];
  assert.deepEqual(
    onePerRoom(joined.map((name) => ({ name }))).map(({ name }) => name),
    [joined[0], "Harbour"],
    "a later name can show that two earlier ones are the same room",
  );
  const places = Object.fromEntries(
    [
      { name: "The Opera House, Balcony", tags: "", art },
      { name: "Opera House, Balcony", tags: "", art },
      { name: "Opera House, Stage", tags: "" },
      { name: "Harbour", tags: "" },
      { name: "The Balcony, Opera House", tags: "" },
      { name: "Opera House Foyer", tags: "" },
    ].map((place) => [place.name, place]),
  );
  assert.deepEqual(
    roomsNear(places, "The Opera House, the stage"),
    ["Opera House Foyer", "Opera House, Balcony"],
    "the newest first, a repeated room once under its newest name with a picture, and not the one it opens in",
  );
  assert.deepEqual(roomsNear(places, "Balcony Opera House"), ["Opera House Foyer", "Opera House, Stage"]);
  assert.deepEqual(roomsNear(places, "Glass Bridge"), []);
  const many = Object.fromEntries(
    Array.from({ length: 90 }, (_, i) => [`${i}`, { name: `Opera House, Box ${i}`, tags: "" }]),
  );
  const near = roomsNear(many, "Opera House");
  assert.equal(near.length, 60, "a story in one building never fills the prompt");
  assert.equal(near[0], "Opera House, Box 89");
});

test("#3117: places of one location share a card, and a name that shares nothing keeps its own", () => {
  const cards = (names: string[]) =>
    placeLocations(names.map((name, i) => ({ key: `place-${i}`, name }))).map(({ name, places }) =>
      places.length > 1 ? { [name]: places.map((place) => place.name) } : name,
    );
  assert.deepEqual(
    cards([
      "The Opera House, Stage",
      "Harbour",
      "Balcony, Opera House",
      "Opera House Foyer",
      "Old Mill, Kitchen",
      "The Harbour's Fish Stall",
      "Café Lune",
      "Old Mill, the Loft",
      "Cafe Lune, Terrace",
      "Glass Bridge",
      "Opera House, Kitchen",
    ]),
    [
      {
        "Opera House": ["The Opera House, Stage", "Balcony, Opera House", "Opera House Foyer", "Opera House, Kitchen"],
      },
      { Harbour: ["Harbour", "The Harbour's Fish Stall"] },
      { "Old Mill": ["Old Mill, Kitchen", "Old Mill, the Loft"] },
      { "Café Lune": ["Café Lune", "Cafe Lune, Terrace"] },
      "Glass Bridge",
    ],
  );
  // A writer that names the room first: the houses are still the locations, not the kitchens.
  assert.deepEqual(
    cards(["Kitchen, Hotel Lys", "Kitchen, Old Mill", "Hall, Hotel Lys", "Hall, Old Mill", "Attic, Old Mill"]),
    [
      { "Hotel Lys": ["Kitchen, Hotel Lys", "Hall, Hotel Lys"] },
      { "Old Mill": ["Kitchen, Old Mill", "Hall, Old Mill", "Attic, Old Mill"] },
    ],
  );
  // Other signs between the parts, and a hyphen that belongs to a word.
  assert.deepEqual(
    cards(["Mill (Loft)", "Mill: Yard", "Inn - Cellar", "Inn – Attic", "Night-Market", "Night Garden"]),
    [{ Mill: ["Mill (Loft)", "Mill: Yard"] }, { Inn: ["Inn - Cellar", "Inn – Attic"] }, "Night-Market", "Night Garden"],
  );
  assert.deepEqual(
    cards(["王立劇場、舞台", "屋上庭園", "王立劇場、楽屋", "Старый театр, сцена", "Гримёрка, Старый театр"]),
    [
      { 王立劇場: ["王立劇場、舞台", "王立劇場、楽屋"] },
      "屋上庭園",
      { "Старый театр": ["Старый театр, сцена", "Гримёрка, Старый театр"] },
    ],
  );
  assert.deepEqual(cards(["The Glass Conservatory", "The Frozen Canal", "—"]), [
    "The Glass Conservatory",
    "The Frozen Canal",
    "—",
  ]);
});
