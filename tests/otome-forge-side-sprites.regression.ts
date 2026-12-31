// Otome Hearth: side characters who come back get a sprite (S/story/side-cast.ts, S/art/side-sprites.ts).
// - A beat read to its end records its named side speakers by their name's core words, never a love interest or the
//   protagonist (however they are named), several people at once, a thought or an option not picked; with no call.
// - Someone qualifies after speaking in two different chapters, or at once when one Engine card matches their name; two
//   cards that match (namesakes) are never guessed. A card's sprite needs no look call and sends the card as likeness.
// - Opening a story records the scenes read before, once per story and one pass at a time, with no call.
// - The look call: once per person, on the Messages connection's background lane, logged in debug mode, with the
//   setting, their scenes and the story's content contract; turning the toggle on in Settings starts it.
// - The sprite: one full-body look on its chroma matte, held for the tap under Ask before painting, a failure kept for
//   Retry, never paid twice for one tap; cut out for free, and GET .../art/scene carries it for the speaker. Repaint
//   paints a ready one again, keeping the old sprite on screen while it paints and if that fails.
// - Toggle off: nothing is called, matched or painted, and the scene carries no sprite.
// - A known character's look carries `canon` (her name with its work); her sprite's prompt names her by it, as
//   written for a sentence model and as a lowercase tag for a tag model, unless Settings → Images & videos turns that off. A
//   look written before 0.50.0 (no `canon`) is written again once, on the Messages connection, on the next paint tap or
//   prompt review; two taps pay for one rewrite, and a rewrite that fails leaves the old look for the paint.
import assert from "node:assert/strict";
import test from "node:test";
import type {
  Chapter,
  ImageSettings,
  Segment,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  cutoutsSettled,
  type CutoutClient,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cutout.ts";
import { galleryRefIds } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { paintSlot } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  beatId,
  chapterId,
  runDocTarget,
  sideCastId,
  stateId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  LOOK_SIZE,
  lookPrompt,
  otomeContentContract,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerArtRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/art.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { registerStoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/story.ts";
import {
  SIDE_PEOPLE_MAX,
  normalizeSideCast,
  qualifies,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/side-cast.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  backfillSideCast,
  matchCard,
  tendSideCast,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/side-cast.ts";
import { beat, fakeImages, setImages, until, type PaidCall } from "./fixtures/otome-forge-art.ts";
import { AGE_WORDS } from "./fixtures/otome-forge-fakes.ts";
import { KAI, MIR, at, json, storyWorld } from "./fixtures/otome-forge-story.ts";

const ARLE_LOOK = {
  identityLine: "tall woman, white hair with black streaks, red crossed pupils",
  outfitLine: "black fur-trimmed greatcoat, long gloves",
  presentation: "female",
};
const CARDS = [
  {
    id: "card-arle",
    data: JSON.stringify({ name: "Arlecchino", extensions: { appearance: "CARD-APPEARANCE: white hair, red eyes" } }),
  },
  { id: "card-col-1", data: JSON.stringify({ name: "Columbina" }) },
  { id: "card-col-2", data: JSON.stringify({ name: "Columbina" }) },
];

const isLookCall = (messages: ReadonlyArray<{ content: string }>) =>
  !!messages[0]?.content.startsWith("You write how one side character");

const line = (speaker: string, text: string, extra: Partial<Segment> = {}): Segment => ({ speaker, text, ...extra });

interface SideWorldOptions {
  /** The image settings over `conn-image` with Side character sprites on; none for a world without images. */
  images?: Partial<ImageSettings>;
  before?: (call: PaidCall, n: number) => void | Promise<void>;
  characters?: Parameters<typeof storyWorld>[0]["characters"];
  replies?: Parameters<typeof storyWorld>[0]["replies"];
}

async function sideWorld(runKey: string, { images, before, characters = [], replies = [] }: SideWorldOptions = {}) {
  const t = await storyWorld({ runKey, characters, replies });
  if (images) await setImages(t.store, t.runId, { connectionId: "conn-image", sideSprites: true, ...images });
  const fake = fakeImages({ before });
  const cuts: string[] = [];
  const cutouts: CutoutClient = {
    async cutOut(url) {
      cuts.push(url);
      return { id: `cut${cuts.length}`, url: `/api/global-gallery/file/cut-${cuts.length}.png` };
    },
    deleteGalleryImage: async () => true,
  };
  const background = createBackgroundQueue(t.runtime);
  const deps: RouteDeps = { ...t.deps, images: fake.images, cutouts, background };
  const routes = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
  };
  for (const register of [registerStoryRoutes, registerRunRoutes, registerArtRoutes]) register(router, deps);
  const call = async (method: "GET" | "POST", path: string, body: object = {}, params: Record<string, string> = {}) => {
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
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: { run: runKey, ...params },
        query: method === "GET" ? { ...fields, ...body } : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
  /**
   * A one-node main chapter `n` whose only scene is `segments` (with `extra` on the beat); with `ahead`, a second node
   * whose scene is written ahead and not read yet.
   */
  const scene = async (n: number, segments: Segment[], extra: Parameters<typeof beat>[1] = {}, ahead?: Segment[]) => {
    const key = `main-${n}`;
    const chapter: Chapter = {
      key,
      kind: "main",
      number: n,
      lead: KAI,
      foil: MIR,
      title: `Chapter ${n}`,
      tags: [],
      summary: "The lanterns fail.",
      nodes: [
        { i: 0, kind: "beat", guide: "Node 0.", cast: [KAI] },
        ...(ahead ? [{ i: 1, kind: "beat" as const, guide: "Node 1.", cast: [KAI] }] : []),
      ],
      ledger: { relationship: [], conflict: [], offscreen: [] },
      plannedAt: at,
      connectionId: "conn-text",
    };
    await t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, key)), normalizeChapter, () => chapter);
    const written = { ...beat(0, { segments, ...extra }), key, written: { ...beat(0).written, at: `${at}#${n}` } };
    await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, key, 0)), normalizeBeat, () => written);
    if (ahead) {
      const next = { ...beat(1, { segments: ahead }), key, written: { ...beat(1).written, at: `${at}#${n}b` } };
      await t.store.mutateDoc(runDocTarget("beat", beatId(t.runId, key, 1)), normalizeBeat, () => next);
    }
    return key;
  };
  /** Reads chapter `key`'s scene to its end through the route, as the reader does. */
  const read = async (key: string, body: object = {}) => {
    const stored = (await t.store.readDoc(beatId(t.runId, key, 0), normalizeBeat))!;
    const done = await call(
      "POST",
      "/runs/:run/chapters/:key/beats/:i/read",
      { segment: stored.segments.length - 1, ...body },
      { key, i: "0" },
    );
    assert.equal(done.status, 200, JSON.stringify(done.body));
    return done.body;
  };
  const sides = async () => (await t.store.readDoc(sideCastId(t.runId), normalizeSideCast))?.people ?? {};
  const lookCalls = () => t.calls.filter((entry) => isLookCall(entry.messages));
  /** Lets background jobs, paints and cut-outs finish. */
  const settle = async () => {
    for (let round = 0; round < 30; round += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      await runForeground(t.runId, async () => undefined);
      await paintSlot("conn-image", async () => undefined);
    }
    await cutoutsSettled();
  };
  const tend = (review = false) => tendSideCast(deps, t.runId, { debugMode: true, review });
  return { ...t, ...fake, deps, call, scene, read, sides, lookCalls, settle, tend, cuts };
}

const ARLE_SAYS = (text: string, name = "Lady Arlecchino") => line(name, text, { gender: "female" });

test("a scene read to its end records its side speakers by their core name, never the cast, with no call", async () => {
  const t = await sideWorld("r-side01-aaaaaa");
  const key = await t.scene(
    1,
    [
      line("", "The lamp hisses."),
      line("Kai", "You came back.", { expression: "cold" }),
      line("Lord Kai", "A love interest under a title is still him."),
      line("Mireille-sama", "And under an honorific."),
      line("Ines", "Someone had to."),
      line("Ines", "Why is she here?", { thought: true }),
      ARLE_SAYS("Children, gather round."),
      line("Arlecchino", "The same woman, without her title."),
      line("Guard & Porter", "Two at once are nobody's sprite."),
      line("???", "No name at all."),
      line("Columbina", "A thought is never a speaker.", { thought: true }),
    ],
    {
      choices: [
        {
          id: "choice-1",
          kind: "small",
          at: 10,
          options: [
            {
              id: "option-1",
              text: "Ask him.",
              selection: { kind: "dialogue", text: "Who is that?" },
              segments: [line("Pantalone", "A banker, my dear.")],
            },
            {
              id: "option-2",
              text: "Leave.",
              selection: { kind: "action", text: "You leave." },
              segments: [line("Sandrone", "Never heard: this option was not picked.")],
            },
          ],
        },
      ],
      choiceCanon: { "choice-1": "option-1" },
    },
  );
  await t.read(key);
  const people = await t.sides();
  assert.deepEqual(Object.keys(people).sort(), ["arlecchino", "pantalone"]);
  assert.deepEqual(
    { name: people.arlecchino!.name, chapters: people.arlecchino!.chapters, voice: people.arlecchino!.voice },
    { name: "Arlecchino", chapters: [key], voice: "female" },
    "both names are one person, by the name's core words",
  );
  assert.deepEqual(people.pantalone!.chapters, [key], "the picked option's branch was read");
  // Reading it again writes nothing new.
  const before = (await t.store.readDoc(sideCastId(t.runId), (data) => data)) as object;
  await t.read(key);
  assert.deepEqual(await t.store.readDoc(sideCastId(t.runId), (data) => data), before);
  await t.settle();
  assert.equal(t.calls.length, 0, "no model call");
  assert.equal(t.paid.length, 0, "nothing painted: the toggle is off");
});

test("someone qualifies in a second chapter: one look call, logged, with the contract; then one sprite, cut out", async () => {
  const t = await sideWorld("r-side02-bbbbbb", { images: {}, replies: [json(ARLE_LOOK)] });
  // The standalone art calls run on the Messages connection, never Planning.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-text", structured: "conn-plan", chat: "conn-chat" },
  }));
  // #3146: every scene she spoke in goes whole, however long.
  const tale = Array.from({ length: 60 }, (_, n) => ARLE_SAYS(`TALE-${n}.${" The Hearth keeps its own.".repeat(12)}`));
  await t.read(
    await t.scene(1, [
      line("", "Snow on the quay."),
      ARLE_SAYS("FIRST-CHAPTER: Children, gather round."),
      ...tale,
      ARLE_SAYS("FIRST-END."),
    ]),
  );
  await t.settle();
  assert.equal(qualifies((await t.sides()).arlecchino!), false, "one chapter is not enough");
  assert.equal(t.lookCalls().length, 0);
  assert.equal(t.paid.length, 0);

  // Her look reads the scene as it was read: the picked option's branch, never the other one or a scene written ahead.
  const picked = (id: string, text: string) => ({
    id,
    text: id,
    selection: { kind: "action" as const, text: id },
    segments: [ARLE_SAYS(text, "Arlecchino")],
  });
  await t.read(
    await t.scene(
      2,
      [line("", "The House of the Hearth."), ARLE_SAYS("SECOND-CHAPTER: Sit.", "Arlecchino")],
      {
        choices: [
          {
            id: "choice-1",
            kind: "small",
            at: 1,
            options: [picked("option-1", "PICKED-BRANCH: Good."), picked("option-2", "UNPICKED-BRANCH: Never.")],
          },
        ],
        choiceCanon: { "choice-1": "option-1" },
      },
      [ARLE_SAYS("WRITTEN-AHEAD: Not yet.", "Arlecchino")],
    ),
  );
  await until(async () => (await t.sides()).arlecchino?.art?.state === "ready", "her sprite painted");
  await t.settle();
  const [look, ...more] = t.lookCalls();
  assert.ok(look, "her look was written");
  assert.equal(more.length, 0, "once");
  assert.equal(look.connectionId, "conn-chat", "on the Messages connection, never Planning");
  const [system, user] = look.messages.map((message) => message.content);
  const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  assert.ok(
    system!.includes(otomeContentContract({ world, lis: [], kind: "planner" })),
    "the story's content contract",
  );
  assert.match(system!, /known character of an existing book, film, game or series/u, "canon may fill the rest");
  assert.match(system!, /identityLine: English only, visual-only/u);
  assert.match(user!, /A harbour city lit by lanterns/u, "the world's setting");
  assert.match(user!, /Lady Arlecchino: FIRST-CHAPTER/u, "her lines in both chapters");
  for (const { text } of tale) assert.ok(user!.includes(`Lady Arlecchino: ${text}\n`), text.slice(0, 8));
  assert.match(user!, /Lady Arlecchino: FIRST-END\./u);
  assert.match(user!, /Arlecchino: SECOND-CHAPTER/u);
  assert.match(user!, /Snow on the quay\./u, "with the narration around them");
  assert.match(user!, /PICKED-BRANCH/u, "the picked option's branch");
  assert.doesNotMatch(user!, /UNPICKED-BRANCH/u, "never the option not picked");
  assert.doesNotMatch(user!, /WRITTEN-AHEAD/u, "never a scene not read yet");
  const logged = t.logs.filter((entry) => entry.level === "debugOverride" && entry.args[0] === "side-look");
  assert.ok(logged.length >= 1, "the prompt is logged in debug mode");

  const person = (await t.sides()).arlecchino!;
  assert.deepEqual(
    { ...person.look, at: "" },
    // A reply with no `canon` stores "" (not a known character), so the look never counts as written before 0.50.0.
    {
      identityLine: ARLE_LOOK.identityLine,
      outfitLine: ARLE_LOOK.outfitLine,
      presentation: "woman",
      canon: "",
      child: false,
      at: "",
    },
  );
  assert.equal(t.paid.length, 1, "one image");
  const [paint] = t.paid;
  assert.equal(paint!.method, "generatePortrait");
  assert.equal(paint!.request.width, LOOK_SIZE.width);
  assert.deepEqual(paint!.request.unit, { kind: "character" }, "nobody's likeness: she has no card");
  assert.match(paint!.request.prompt, /white hair with black streaks/u);
  assert.match(paint!.request.prompt, /full body, standing, neutral pose, plain flat solid chroma/u);
  assert.match(paint!.request.prompt, /adult woman/u);
  assert.deepEqual(t.cuts, [person.art!.url], "cut out for free");

  // Nothing is owed again: more scenes, a tend and a story open call and paint nothing more.
  await t.read(await t.scene(3, [ARLE_SAYS("THIRD-CHAPTER: Again.")]));
  await t.tend();
  await t.call("GET", "/runs/:run");
  await t.settle();
  assert.equal(t.lookCalls().length, 1);
  assert.equal(t.paid.length, 1);

  // The reader view carries her cut-out for the speaker as the beat names her, and nobody who has not qualified.
  const third = await t.scene(4, [ARLE_SAYS("FOURTH: Here."), line("Pantalone", "Once only.")]);
  const art = await t.call("GET", "/runs/:run/art/scene", { key: third, i: "0" });
  assert.equal(art.status, 200, JSON.stringify(art.body));
  assert.deepEqual(art.body.sides, {
    "Lady Arlecchino": { key: "arlecchino", art: person.art, url: "/api/global-gallery/file/cut-1.png", cut: true },
  });
});

test("a unique Engine card match qualifies at once and sends the card; a namesake is never guessed", async () => {
  const t = await sideWorld("r-side03-cccccc", { images: {}, characters: CARDS });
  assert.equal(matchCard("arlecchino", [{ id: "a", name: "Arlecchino" }]), "a");
  assert.equal(matchCard("madam faruzan", [{ id: "f", name: "Faruzan" }]), "f");
  assert.equal(matchCard("faruzan", [{ id: "f", name: "Madam Faruzan" }]), "f");
  assert.equal(
    matchCard("the doctor", [
      { id: "d", name: "Doctor" },
      { id: "s", name: "Doctor Strange" },
    ]),
    "d",
  );
  assert.equal(matchCard("doctor", [{ id: "d", name: "The Doctor" }]), "d");
  assert.equal(
    matchCard(
      "columbina",
      CARDS.slice(1).map((card) => ({ id: card.id, name: "Columbina" })),
    ),
    null,
  );
  await t.read(
    await t.scene(1, [
      ARLE_SAYS("I am a card."),
      line("Columbina", "There are two cards of me.", { gender: "female" }),
    ]),
  );
  await until(async () => (await t.sides()).arlecchino?.art?.state === "ready", "her sprite painted");
  await t.settle();
  const people = await t.sides();
  assert.equal(people.arlecchino!.cardId, "card-arle", "Lady Arlecchino is the card Arlecchino");
  assert.equal(people.columbina!.cardId, undefined, "two Columbina cards: neither is guessed");
  assert.equal(qualifies(people.columbina!), false);
  assert.equal(t.lookCalls().length, 0, "a card's own Appearance stands in for the look call");
  assert.equal(t.paid.length, 1, "her sprite only");
  const request = t.paid[0]!.request;
  // #2982: one likeness (her full body, else her avatar), as one figure: a card whose two pictures show two forms
  // was painted as both, side by side.
  assert.deepEqual(
    request.unit,
    { kind: "character", cardId: "card-arle", who: "Lady Arlecchino", oneLikeness: true },
    "the card's likeness, one picture of it",
  );
  assert.match(request.prompt, /CARD-APPEARANCE: white hair, red eyes/u);
  assert.match(request.prompt, /adult woman/u, "drawn as her voice says");
  assert.match(request.prompt, /solo, single character, /u, "framed as one figure");
  assert.match(request.negativePrompt, /two people, multiple characters, side by side/u);
});

test("a card without an Appearance gets a written look, named and drawn with the card's likeness", async () => {
  const bare = [{ id: "card-collei", data: JSON.stringify({ name: "Collei" }) }];
  const look = json({
    identityLine: "short green hair, amber eyes",
    outfitLine: "green ranger outfit",
    presentation: "woman",
    canon: "Collei (Genshin Impact)",
  });
  const t = await sideWorld("r-side14-nnnnnn", { images: {}, characters: bare, replies: [look, look] });
  await t.read(await t.scene(1, [line("Collei", "I am a bare card.", { gender: "female" })]));
  await until(async () => (await t.sides()).collei?.art?.state === "ready", "her sprite painted");
  await t.settle();
  const collei = (await t.sides()).collei!;
  assert.equal(collei.cardId, "card-collei", "she qualifies at once as a card");
  assert.equal(t.lookCalls().length, 1, "her card has no Appearance, so her look is written");
  assert.equal(collei.look!.canon, "Collei (Genshin Impact)");
  const request = t.paid[0]!.request;
  assert.deepEqual(
    request.unit,
    { kind: "character", cardId: "card-collei", who: "Collei", oneLikeness: true },
    "the card's likeness",
  );
  assert.match(request.prompt, /^Collei \(Genshin Impact\), short green hair, amber eyes/u, "named, from her look");

  // A story painted before 0.59.1 has her card and no look: Repaint writes her look first, then paints from it.
  await t.store.updateDoc(runDocTarget("sides", sideCastId(t.runId)), normalizeSideCast, (sides) => {
    const { look: _look, ...person } = sides.people.collei!;
    return { ...sides, people: { ...sides.people, collei: person } };
  });
  const repaint = await t.call("POST", "/runs/:run/art/side", { key: "collei", repaint: true });
  assert.equal(repaint.body.art.state, "ready", JSON.stringify(repaint.body));
  assert.equal(t.lookCalls().length, 2, "written on the tap");
  assert.match(t.paid.at(-1)!.request.prompt, /^Collei \(Genshin Impact\), short green hair/u);
  assert.equal(t.paid.length, 2);
});

test("opening a story records the scenes read before, once per story, one pass at a time, with no call", async () => {
  const t = await sideWorld("r-side04-dddddd");
  const read = await t.scene(1, [line("Pantalone", "BEFORE: a scene read before 0.20.0.")]);
  await t.scene(2, [line("Sandrone", "NOT YET: a scene written ahead, never read.")]);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, [read]: { beatsRead: 1, completed: at, applied: [] } },
  }));
  let beatLists = 0;
  const list = t.fake.documents.list;
  t.fake.documents.list = async (packageId, kind) => {
    if (kind === "beat") beatLists += 1;
    return list(packageId, kind);
  };
  const first = backfillSideCast(t.deps, t.runId);
  const second = backfillSideCast(t.deps, t.runId);
  assert.equal(first, second, "a second open while it runs gets the same pass");
  await first;
  assert.equal(beatLists, 1, "one pass");
  const people = await t.sides();
  assert.deepEqual(Object.keys(people), ["pantalone"], "only scenes read to their end");
  assert.deepEqual(people.pantalone!.chapters, [read]);
  assert.ok((await t.store.readDoc(sideCastId(t.runId), normalizeSideCast))!.backfilled);

  await backfillSideCast(t.deps, t.runId);
  const opened = await t.call("GET", "/runs/:run");
  assert.equal(opened.status, 200);
  await t.settle();
  assert.equal(beatLists, 1, "once per story: later opens record nothing again");
  assert.deepEqual(Object.keys(await t.sides()), ["pantalone"]);
  assert.equal(t.lookCalls().length, 0);
});

test("Ask before painting holds the sprite for the tap, the review shows its prompt, and no tap pays twice", async () => {
  const t = await sideWorld("r-side05-eeeeee", { images: { ask: true }, replies: [json(ARLE_LOOK)] });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  await t.settle();
  assert.equal(t.paid.length, 0, "Ask before painting: nothing painted untapped");
  const scene = await t.call("GET", "/runs/:run/art/scene", { key: "main-2", i: "0" });
  assert.equal(scene.body.sides["Lady Arlecchino"].art.state, "waiting-consent", "the reader offers Paint");

  const prompt = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.equal(prompt.status, 200);
  assert.match(prompt.body.prompt, /adult woman/u, "the review dialog shows the prompt the paint would send");
  const [first, again] = await Promise.all([
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino" }),
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino" }),
  ]);
  assert.equal(first.body.art.state, "ready");
  assert.equal(again.body.art.state, "ready", "a second tap while it paints waits for the same paint");
  assert.equal(t.paid.length, 1, "one image for both taps");
  await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" });
  assert.equal(t.paid.length, 1, "a ready sprite is never repainted");
});

test("the Engine's prompt review holds the sprite for the tap as Ask before painting does", async () => {
  const t = await sideWorld("r-side08-hhhhhh", { images: {}, replies: [json(ARLE_LOOK)] });
  const review = { reviewImagePrompts: true };
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]), review);
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]), review);
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the review");
  await t.settle();
  assert.equal(t.paid.length, 0, "nothing is sent before the player reviews the prompt");
});

test("a failed sprite is kept and painted again only by Retry", async () => {
  const t = await sideWorld("r-side06-ffffff", {
    images: {},
    replies: [json(ARLE_LOOK)],
    before: (_call, n) => {
      if (n === 1) throw new Error("provider refused");
    },
  });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "failed", "the paint failed");
  await t.tend();
  await t.call("GET", "/runs/:run");
  await t.settle();
  assert.equal(t.paid.length, 1, "never repainted by itself");
  const retry = await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" });
  assert.equal(retry.body.art.state, "ready");
  assert.equal(t.paid.length, 2, "Retry paints once");
});

test("Repaint paints a ready sprite again and keeps its picture on screen while it paints and if it fails", async () => {
  // The second and third paid images are held until the test lets them go: the second then fails, the third succeeds.
  let release: ((fail: boolean) => void) | null = null;
  const t = await sideWorld("r-side09-iiiiii", {
    images: { ask: true },
    replies: [json(ARLE_LOOK)],
    before: (_call, n) =>
      n < 2
        ? undefined
        : new Promise<void>((resolve, reject) => {
            release = (fail) => (fail ? reject(new Error("provider refused")) : resolve());
          }),
  });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  const painted = await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" });
  assert.equal(painted.body.art.state, "ready");
  const first = painted.body.art.url as string;
  await t.settle();
  const sceneSide = async () =>
    (await t.call("GET", "/runs/:run/art/scene", { key: "main-2", i: "0" })).body.sides["Lady Arlecchino"];
  const shown = (await sceneSide()).url as string;
  assert.ok(shown, "the cut-out sprite is on screen");

  // Without `repaint` a tap on a ready sprite still pays nothing (Paint and Retry).
  await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" });
  assert.equal(t.paid.length, 1);

  /** Starts a repaint, checks the old sprite while its image is held, then lets the image fail or succeed. */
  const repaintHeld = async (fail: boolean) => {
    release = null;
    const call = t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true });
    await until(() => release !== null, "the repaint's image is being made");
    const during = await sceneSide();
    assert.equal(during.url, shown, "the old sprite stays on screen while the new one paints");
    assert.equal(during.art.state, "pending");
    assert.equal(during.coming, true, "the reader keeps reading the scene until the new sprite is in");
    release!(fail);
    return call;
  };

  // A repaint that fails keeps the sprite it was replacing, on its record and on screen.
  const failed = await repaintHeld(true);
  assert.equal(t.paid.length, 2, "Repaint pays for one new picture");
  assert.equal(failed.body.art.state, "failed");
  assert.equal(failed.body.art.url, first, "the failed repaint keeps the old picture");
  assert.equal((await sceneSide()).url, shown, "the old sprite stays on screen");

  // Painted again: a new picture, cut out, and the one it replaced is released.
  const again = await repaintHeld(false);
  assert.equal(t.paid.length, 3);
  assert.equal(again.body.art.state, "ready");
  assert.notEqual(again.body.art.url, first, "a new picture");
  await t.settle();
  const after = await sceneSide();
  assert.ok(after.url && after.url !== shown, "the new sprite is cut out and shown");
  assert.ok(
    t.deleted.some((id) => first.includes(id)),
    "the replaced picture is deleted from the gallery",
  );
});

test("a Repaint waiting on another tap's refused paint answers with its own refusal, not the old sprite", async () => {
  const t = await sideWorld("r-side10-jjjjjj", { images: { ask: true }, replies: [json(ARLE_LOOK)] });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  assert.equal((await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" })).body.art.state, "ready");
  await setImages(t.store, t.runId, { connectionId: "conn-image", sideSprites: false, ask: true });
  const taps = await Promise.all([
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true }),
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true }),
  ]);
  assert.deepEqual(
    taps.map((tap) => tap.status),
    [409, 409],
    "both taps are refused; neither reports the untouched sprite as repainted",
  );
  assert.equal(t.paid.length, 1);
});

test("with the toggle off nothing is called, matched or painted; turning it on starts what is due", async () => {
  const t = await sideWorld("r-side07-gggggg", {
    images: { sideSprites: false },
    characters: CARDS,
    replies: [json(ARLE_LOOK)],
  });
  await t.read(await t.scene(1, [ARLE_SAYS("One."), line("Pantalone", "A recurring banker.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two."), line("Pantalone", "Again.")]));
  await t.tend();
  await t.settle();
  const people = await t.sides();
  assert.ok(qualifies(people.pantalone!), "recorded and recurring all the same");
  assert.equal(people.arlecchino!.cardId, undefined, "no card is read while it is off");
  assert.equal(t.lookCalls().length, 0);
  assert.equal(t.paid.length, 0);
  const scene = await t.call("GET", "/runs/:run/art/scene", { key: "main-2", i: "0" });
  assert.equal(scene.body.sides, undefined, "the reader shows no side sprite");
  assert.equal((await t.call("POST", "/runs/:run/art/side", { key: "pantalone" })).body.code, "locked");

  const saved = await t.call("POST", "/runs/:run/settings", { images: { sideSprites: true } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.world.images.sideSprites, true);
  await until(() => t.paid.length === 2, "both sprites painted");
  await t.settle();
  assert.equal(t.lookCalls().length, 1, "Pantalone's look; Arlecchino is a card");
  assert.equal((await t.sides()).arlecchino!.cardId, "card-arle");
});

test("past the cap the oldest speakers neither holding nor painting an image go; the rest are never dropped", () => {
  const person = (n: number, art?: object) => ({
    name: `Clerk ${n}`,
    chapters: ["main-1"],
    at: `2026-11-08T00:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000Z`,
    ...(art ? { art } : {}),
  });
  const ready = (n: number) => ({ state: "ready", url: `/x/s${n}.png`, ref: `global-gallery:s${n}`, at: "x" });
  // The ten oldest have sprites; the next three's wait for consent, failed, and are painting (paid already); 205 in all.
  const states = [
    { state: "waiting-consent", at: "x" },
    { state: "failed", at: "x", error: "no" },
    { state: "pending", at: "x" },
  ];
  const raw = Object.fromEntries(
    Array.from({ length: SIDE_PEOPLE_MAX + 5 }, (_, n) => [
      `clerk ${n}`,
      person(n, n < 10 ? ready(n) : states[n - 10]),
    ]),
  );
  // Every read and write of `${R}:sides` goes through normalizeSideCast, so this is the cap a paint's save meets too.
  const kept = normalizeSideCast({ version: 1, people: raw }).people;
  assert.equal(Object.keys(kept).length, SIDE_PEOPLE_MAX);
  for (let n = 0; n < 10; n += 1) assert.ok(kept[`clerk ${n}`]?.art?.ref, `clerk ${n}'s sprite is kept`);
  assert.equal(kept["clerk 12"]?.art?.state, "pending", "a sprite being painted is kept, so its save finds them");
  for (const n of [10, 11, 13, 14, 15])
    assert.equal(kept[`clerk ${n}`], undefined, `clerk ${n} is among the oldest without one`);
  assert.ok(kept[`clerk ${SIDE_PEOPLE_MAX + 4}`], "the newest speaker is kept");
});

test("a known side character is named in her sprite's prompt: as written, lowercased for tag models, not when off", async () => {
  const known = json({ ...ARLE_LOOK, canon: "Arlecchino (Genshin Impact)" });
  const t = await sideWorld("r-side11-kkkkkk", { images: { ask: true }, replies: [known] });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  assert.equal((await t.sides()).arlecchino!.look!.canon, "Arlecchino (Genshin Impact)");
  const system = t.lookCalls()[0]!.messages[0]!.content;
  assert.match(system, /"canon": "\.\.\."/u, "the look call asks for her canon name");
  assert.match(system, /write their canonical look; the scenes decide only what they wear/u);

  // On by default: this world never stored the setting.
  const sentence = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.match(sentence.body.prompt, /Arlecchino \(Genshin Impact\), tall woman/u, "named as written");
  t.images.styleProfile = async () => ({ styleText: "", positiveTags: "", negativeTags: "", tagged: true });
  const tagged = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.match(tagged.body.prompt, /arlecchino \(genshin impact\), tall woman/u, "a tag model gets the lowercase tag");
  assert.doesNotMatch(tagged.body.prompt, /Arlecchino/u);

  const saved = await t.call("POST", "/runs/:run/settings", { images: { nameKnownCharacters: false } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.world.images.nameKnownCharacters, false, "the setting saves");
  const unnamedTag = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.doesNotMatch(unnamedTag.body.prompt, /arlecchino/iu, "off: her look alone");
  // A sentence model's prompt carries the reference note, which then says "this person", never her name.
  t.images.styleProfile = async () => ({ styleText: "", positiveTags: "", negativeTags: "" });
  const unnamed = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.doesNotMatch(unnamed.body.prompt, /arlecchino/iu, "off: her look alone, on a sentence model too");
  assert.match(unnamed.body.prompt, /reference picture of this person/u);
  assert.equal((await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" })).body.art.state, "ready");
  assert.equal(t.paid.length, 1);
  assert.doesNotMatch(t.paid[0]!.request.prompt, /arlecchino/iu, "the paid prompt too");
  assert.equal(t.lookCalls().length, 1, "her look is written once: it has its canon");
});

test("a look written before 0.50.0 is written again once, on the Messages connection, before the tap paints", async () => {
  const known = json({ ...ARLE_LOOK, canon: "Arlecchino (Genshin Impact)" });
  const t = await sideWorld("r-side12-llllll", {
    images: { ask: true },
    replies: [json(ARLE_LOOK), known, known, new Error("the model is down")],
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-text", structured: "conn-plan", chat: "conn-chat" },
  }));
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  await t.settle();
  assert.equal(t.lookCalls().length, 1);
  // As a look written before 0.50.0 is stored: no `canon` or `child` key.
  const predate = () =>
    t.store.updateDoc(runDocTarget("sides", sideCastId(t.runId)), normalizeSideCast, (sides) => {
      const { canon: _canon, child: _child, ...look } = sides.people.arlecchino!.look!;
      return { ...sides, people: { ...sides.people, arlecchino: { ...sides.people.arlecchino!, look } } };
    });
  await predate();
  assert.equal((await t.sides()).arlecchino!.look!.canon, undefined);

  // The review shows the prompt the paint will send, so it writes her look again first.
  const review = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.equal(t.lookCalls().length, 2, "written again");
  assert.equal(t.lookCalls()[1]!.connectionId, "conn-chat", "on the Messages connection");
  assert.match(review.body.prompt, /Arlecchino \(Genshin Impact\)/u, "the reviewed prompt names her");
  assert.equal((await t.sides()).arlecchino!.look!.canon, "Arlecchino (Genshin Impact)");
  assert.equal((await t.call("POST", "/runs/:run/art/side", { key: "arlecchino" })).body.art.state, "ready");
  assert.equal(t.lookCalls().length, 2, "a look with its canon is not written again");
  assert.equal(t.paid.length, 1);
  assert.match(t.paid[0]!.request.prompt, /Arlecchino \(Genshin Impact\)/u);

  // Two Repaint taps at once: one rewrite, one image.
  await predate();
  await Promise.all([
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true }),
    t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true }),
  ]);
  assert.equal(t.lookCalls().length, 3, "two taps pay for one rewrite");
  assert.equal(t.paid.length, 2, "and one image");

  // A rewrite that fails keeps the old look, and the Repaint still paints.
  await predate();
  const repaint = await t.call("POST", "/runs/:run/art/side", { key: "arlecchino", repaint: true });
  assert.equal(repaint.body.art.state, "ready");
  assert.equal(t.lookCalls().length, 4);
  assert.equal(t.paid.length, 3, "painted with the look it had");
  assert.equal((await t.sides()).arlecchino!.look!.canon, undefined, "the old look stays until a rewrite succeeds");
  assert.ok(
    t.logs.some((entry) => entry.level === "warn" && String(entry.message).includes("was not written again")),
    "the failed rewrite is logged",
  );
});

test("above SFW a known character keeps their work's title, and a name that reads as a minor is never sent", () => {
  const base = normalizeWorld({ title: "Lanterns", premise: "A harbour.", setting: "A harbour city." })!;
  const world = { ...base, images: { ...base.images, rating: "suggestive" as const } };
  const style = { styleText: "", positiveTags: "", negativeTags: "" };
  const look = {
    name: "April",
    identityLine: "red hair",
    outfitLine: "yellow jumpsuit",
    presentation: "woman" as const,
  };
  const april = lookPrompt({ ...look, canon: "April O'Neil (Teenage Mutant Ninja Turtles)", world, style });
  assert.match(april.prompt, /^April O'Neil \(Teenage Mutant Ninja Turtles\), red hair/u, "the title is kept");
  const tagged = lookPrompt({
    ...look,
    canon: "April O'Neil (Teenage Mutant Ninja Turtles)",
    world,
    style: { ...style, tagged: true },
  });
  assert.match(tagged.prompt, /^april o'neil \(teenage mutant ninja turtles\), red hair/u);
  const dated = lookPrompt({ ...look, canon: "April O'Neil (Teenage Mutant Ninja Turtles, 2012)", world, style });
  assert.match(dated.prompt, /^April O'Neil \(Teenage Mutant Ninja Turtles, 2012\), red hair/u, "a comma in it too");
  const kid = lookPrompt({ ...look, name: "Eustass", canon: "Eustass Kid (One Piece)", world, style });
  assert.doesNotMatch(kid.prompt, /Eustass Kid|One Piece/u, "a name that reads as a minor is left out above SFW");
  assert.match(kid.prompt, /^red hair/u, "her look still leads the prompt");
});

test("a child side character is painted safe for work at any rating, as themselves; an older look is written again", async () => {
  const t = await sideWorld("r-side13-mmmmmm", {
    images: { ask: true, rating: "explicit" },
    replies: [json(ARLE_LOOK), json({ ...ARLE_LOOK, canon: "Klee (Genshin Impact)", child: "true" })],
  });
  await t.read(await t.scene(1, [ARLE_SAYS("One.")]));
  await t.read(await t.scene(2, [ARLE_SAYS("Two.")]));
  await until(async () => (await t.sides()).arlecchino?.art?.state === "waiting-consent", "held for the tap");
  await t.settle();
  const system = t.lookCalls()[0]!.messages[0]!.content;
  assert.doesNotMatch(system, /adult features/u, "the look call names no adult features");
  assert.match(system, /"child": true\|false/u, "it asks whether they are a child");
  assert.equal((await t.sides()).arlecchino!.look!.child, false, "a look without the field is not a child");
  const adult = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.match(adult.body.prompt, /adult woman/u, "an adult keeps the adult tags");
  assert.match(adult.body.negativePrompt, /nudity, explicit sexual activity/u);
  assert.doesNotMatch(adult.body.negativePrompt, AGE_WORDS, "#2739: no negative names an age");

  // A look written by 0.50.0 (canon, no `child`) is written again on the review, which marks her a child.
  await t.store.updateDoc(runDocTarget("sides", sideCastId(t.runId)), normalizeSideCast, (sides) => {
    const { child: _child, ...look } = sides.people.arlecchino!.look!;
    return { ...sides, people: { ...sides.people, arlecchino: { ...sides.people.arlecchino!, look } } };
  });
  const review = await t.call("POST", "/runs/:run/art/side/prompt", { key: "arlecchino" });
  assert.equal(t.lookCalls().length, 2, "written again");
  assert.equal((await t.sides()).arlecchino!.look!.child, true);
  assert.match(review.body.prompt, /^Klee \(Genshin Impact\), tall woman/u, "named and drawn as written");
  assert.match(review.body.prompt, /safe for work, fully clothed/u, "safe for work above SFW");
  assert.doesNotMatch(review.body.prompt, /\badult\b|nsfw|explicit/u, "no adult or rating tags");
  assert.match(review.body.negativePrompt, /nudity/u);
  assert.match(review.body.negativePrompt, /nipples/u);
  assert.doesNotMatch(review.body.negativePrompt, /child|minor|underage/u, "no negatives that would age them up");

  // The player's edit keeps the SFW tags and loses whatever sexualises.
  const painted = await t.call("POST", "/runs/:run/art/side", {
    key: "arlecchino",
    prompt: "Klee (Genshin Impact), red hat, nsfw, lingerie, cleavage, smiling",
    negativePrompt: "blurry",
  });
  assert.equal(painted.body.art.state, "ready", JSON.stringify(painted.body));
  const sent = t.paid.at(-1)!.request;
  assert.match(sent.prompt, /^Klee \(Genshin Impact\), red hat, smiling, safe for work, fully clothed$/u);
  assert.match(sent.negativePrompt, /^blurry, nudity/u, "her negatives are put back");
  assert.equal(t.lookCalls().length, 2, "a look with `child` is not written again");
});

test("#2658: legacy titled and article-prefixed side-cast keys migrate and preserve chapters, sprites and gallery refs", async () => {
  const faruzanArt = {
    state: "ready" as const,
    url: "/api/global-gallery/file/faruzan-legacy.png",
    ref: "global-gallery:faruzan-legacy",
    at: "2026-10-01T00:00:00.000Z",
  };
  const faruzanCutout = {
    "/api/global-gallery/file/faruzan-legacy.png": {
      state: "ready" as const,
      url: "/api/global-gallery/file/faruzan-legacy-cut.png",
      ref: "global-gallery:faruzan-cut",
      at: "2026-10-01T00:01:00.000Z",
    },
  };
  const doctorArt = {
    state: "ready" as const,
    url: "/api/global-gallery/file/doctor-legacy.png",
    ref: "global-gallery:doctor-legacy",
    at: "2026-10-01T00:00:00.000Z",
  };

  // Single legacy keys normalize to their canonical key while preserving chapters, look, art and cutouts.
  const migrated = normalizeSideCast({
    version: 1,
    people: {
      "madam faruzan": {
        key: "madam faruzan",
        name: "Madam Faruzan",
        chapters: ["main-1", "main-2"],
        voice: "female",
        look: { identityLine: "teal twin tails", outfitLine: "white academiya dress", presentation: "woman", at },
        art: faruzanArt,
        cutouts: faruzanCutout,
        at: "2026-10-01T00:00:00.000Z",
      },
      "the doctor": {
        key: "the doctor",
        name: "The Doctor",
        chapters: ["main-1", "main-3"],
        voice: "male",
        art: doctorArt,
        at: "2026-10-02T00:00:00.000Z",
      },
    },
  });
  assert.deepEqual(Object.keys(migrated.people).sort(), ["doctor", "faruzan"]);
  assert.equal(migrated.people.faruzan?.key, "faruzan");
  assert.deepEqual(migrated.people.faruzan?.chapters, ["main-1", "main-2"]);
  assert.deepEqual(migrated.people.faruzan?.art, faruzanArt);
  assert.deepEqual(migrated.people.faruzan?.cutouts, faruzanCutout);
  assert.equal(migrated.people.doctor?.key, "doctor");
  assert.deepEqual(migrated.people.doctor?.art, doctorArt);

  // Colliding legacy + canonical records merge chapters, prefer paid art over unpainted art, and retain displaced refs.
  const merged = normalizeSideCast({
    version: 1,
    people: {
      "madam faruzan": {
        key: "madam faruzan",
        name: "Madam Faruzan",
        chapters: ["main-1", "main-2"],
        voice: "female",
        art: faruzanArt,
        cutouts: faruzanCutout,
        at: "2026-10-01T00:00:00.000Z",
      },
      faruzan: {
        key: "faruzan",
        name: "Faruzan",
        chapters: ["main-3"],
        art: { state: "waiting-consent", at: "2026-10-03T00:00:00.000Z" },
        at: "2026-10-03T00:00:00.000Z",
      },
      "the doctor": {
        key: "the doctor",
        name: "The Doctor",
        chapters: ["main-1"],
        art: doctorArt,
        at: "2026-10-01T00:00:00.000Z",
      },
      doctor: {
        key: "doctor",
        name: "Doctor",
        chapters: ["main-2"],
        art: {
          state: "ready",
          url: "/api/global-gallery/file/doctor-new.png",
          ref: "global-gallery:doctor-new",
          at: "2026-10-04T00:00:00.000Z",
        },
        at: "2026-10-04T00:00:00.000Z",
      },
    },
  });
  assert.deepEqual(merged.people.faruzan?.chapters, ["main-1", "main-2", "main-3"]);
  assert.deepEqual(merged.people.faruzan?.art, faruzanArt, "paid ready art wins over unpainted waiting-consent");
  assert.deepEqual(merged.people.doctor?.chapters, ["main-1", "main-2"]);
  assert.equal(merged.people.doctor?.art?.ref, "global-gallery:doctor-new");
  assert.deepEqual(
    galleryRefIds(merged.people.doctor).sort(),
    ["doctor-legacy", "doctor-new"],
    "displaced paid gallery ref stays tracked for run deletion",
  );

  // End-to-end: a 0.63.0 save with people["madam faruzan"] serves its sprite in GET /art/scene and never re-paints.
  const t = await sideWorld("r-side14-nnnnnn", { images: {} });
  await t.store.mutateDoc(
    runDocTarget("sides", sideCastId(t.runId)),
    (data) => data,
    () => ({
      version: 1,
      people: {
        "madam faruzan": {
          key: "madam faruzan",
          name: "Madam Faruzan",
          chapters: ["main-1", "main-2"],
          voice: "female",
          look: {
            identityLine: "teal twin tails",
            outfitLine: "white academiya dress",
            presentation: "woman",
            canon: "Faruzan (Genshin Impact)",
            child: false,
            at,
          },
          art: faruzanArt,
          cutouts: faruzanCutout,
          at: "2026-10-01T00:00:00.000Z",
        },
      },
    }),
  );
  const ch3 = await t.scene(3, [line("Madam Faruzan", "Mind your tone, junior.", { gender: "female" })]);
  const sceneArt = await t.call("GET", "/runs/:run/art/scene", { key: ch3, i: "0" });
  assert.equal(sceneArt.status, 200, JSON.stringify(sceneArt.body));
  assert.equal(
    sceneArt.body.sides?.["Madam Faruzan"]?.url,
    "/api/global-gallery/file/faruzan-legacy-cut.png",
    "legacy sprite is served under the canonical key",
  );
  const legacyPrompt = await t.call("POST", "/runs/:run/art/side/prompt", { key: "madam faruzan" });
  assert.equal(legacyPrompt.status, 200, "a pre-upgrade tab sending the legacy key still resolves the record");
  await t.read(ch3);
  await t.tend();
  await t.settle();
  const people = await t.sides();
  assert.deepEqual(Object.keys(people), ["faruzan"], "no duplicate record is created when she speaks again");
  assert.deepEqual(people.faruzan?.chapters, ["main-1", "main-2", "main-3"], "prior chapters are preserved");
  assert.deepEqual(people.faruzan?.art, faruzanArt, "paid sprite is preserved");
  assert.equal(t.paid.length, 0, "existing paid sprite is not painted again");
  assert.equal(t.lookCalls().length, 0, "existing look is not rewritten");
});
