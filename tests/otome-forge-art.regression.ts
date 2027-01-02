// Otome Hearth: painted places and story CGs (S/art/{places,cg}.ts, S/routes/art.ts). Paints run against a fake
// image client that counts paid calls; the CG's loopback request is checked against the real client.
import assert from "node:assert/strict";
import { lookPng } from "./fixtures/otome-look-png.ts";
import { FACES } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/faces.ts";
import {
  BASE_LOOK,
  standardLookTarget,
  standardRepaint,
  type LookView,
  type WardrobeOwner,
  type WardrobeView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wardrobe.ts";
import test from "node:test";
import { inflateSync } from "node:zlib";
import {
  paintCgNow,
  queueScenePaints,
  writeTapPrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cg.ts";
import { createCutoutClient } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cutout.ts";
import { createOtomeArt } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/expressions.ts";
import {
  NOVELAI_NEGATIVE,
  NOVELAI_QUALITY,
  NOVELAI_SEE_THROUGH,
  createImageClient,
  drawsAlphaFromTags,
  paintsWithNovelAi,
  worldStyle,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import {
  cgPrompt,
  expressionPrompt,
  figurinePrompt,
  kittenPrompt,
  lookMatteHex,
  lookPrompt,
  placePrompt,
  stickerPrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import {
  paintSettled,
  paintSlot,
  startPaint,
  withDeadline,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import {
  paintBeatPlaces,
  placeKey,
  readPlace,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/places.ts";
import {
  beatId,
  chapterId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { registerArtRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/art.ts";
import { registerSetupRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/setup.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { registerWardrobeRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/wardrobe.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import {
  PLACES_MAX,
  normalizeWorld,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import {
  KEY,
  PNG,
  artWorld,
  beat,
  readStoredBeat,
  routesOf,
  saveBeat,
  seedChapter,
  setImages,
  until,
  type PaidCall,
} from "./fixtures/otome-forge-art.ts";
import {
  normalizeBeatBody,
  serveBeat,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/beats.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import {
  KAI,
  KAVEH,
  MIR,
  SOL,
  at,
  beatReply,
  bible,
  json,
  seedFriend,
  storyRoutes,
} from "./fixtures/otome-forge-story.ts";
import { AGE_WORDS, cgWriterCalls } from "./fixtures/otome-forge-fakes.ts";
import { paintKeepsake } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/date-night.ts";
import { takePhoto } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/photo-shoot.ts";
import { paintMemento } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/hangout-memento.ts";

const CG_AT = "2026-10-28T10:00:00.000Z";
const CG = { at: 1, brief: "Rain on the lamp room glass; she catches his sleeve.", cast: ["Kai", "Ines"] };

async function sceneWorld(runKey: string, options: Parameters<typeof artWorld>[0] = { runKey }) {
  const t = await artWorld({ ...options, runKey });
  await seedChapter(t.store, t.runId);
  const call = routesOf(registerArtRoutes, t.deps, runKey);
  const world = async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  const state = async () => (await t.store.readDoc(stateId(t.runId), normalizeState))!;
  /** Writes beat `i` and queues its scene paints, as the beat writer does; resolves when they have ended. */
  const write = async (i: number, changes: Parameters<typeof beat>[1] = {}, review = false) => {
    const written = await saveBeat(t.store, t.runId, beat(i, changes));
    await queueScenePaints(t.deps, t.runId, written, { debugMode: true, review });
    return written;
  };
  return { ...t, call, world, state, write };
}

test("a place is painted once, from its English tags with no people, and a known place costs nothing", async () => {
  const t = await sceneWorld("r-m2bart01-aaaaaa");
  await t.write(0);
  const place = (await t.world()).places[placeKey("The Lamp Room")]!;
  assert.equal(place.art?.state, "ready");
  assert.equal(place.art?.ref, "global-gallery:img1");
  assert.equal(t.paid.length, 1);
  const [{ request }] = t.paid;
  assert.equal(request.connectionId, "conn-image");
  assert.deepEqual([request.width, request.height], [768, 1344]);
  assert.match(request.prompt, /lighthouse interior, great lens, no humans/);
  assert.match(request.prompt, /scenery/);
  assert.match(request.prompt, /safe for work/);
  // #2739: an SFW place draws nobody, so it is not told "fully clothed" or "adults only", and no negative names an age.
  assert.doesNotMatch(request.prompt, /fully clothed|adults only/);
  assert.match(request.negativePrompt, /people, person, humans/);
  assert.match(request.negativePrompt, /nudity, nsfw, sexual content, lingerie/);
  assert.doesNotMatch(request.negativePrompt, AGE_WORDS);
  assert.equal(request.referenceImages, undefined, "a place has no references");
  assert.equal(request.debugMode, true);

  // The same place in the next beat, under another spelling of the same name: nothing more is paid.
  await t.write(1, { places: [{ name: "the lamp  room", tags: "lighthouse" }], cg: undefined });
  assert.equal(t.paid.length, 1);
  assert.equal(Object.keys((await t.world()).places).length, 1);
  // A place name in another script keeps its own key.
  assert.equal(placeKey("灯台の部屋"), "灯台の部屋");
  assert.notEqual(placeKey("灯台の部屋"), placeKey("港の灯"));
});

test("reordered room and building names reuse the saved painting without losing the exact match", async () => {
  const t = await sceneWorld("r-placeorder-aaaaaa");
  const gallery = { name: "North Manor, Gallery", tags: "glass roof" };
  const again = { name: "Gallery, North Manor", tags: "marble floor" };
  await t.write(0, { places: [gallery] });
  const saved = (await t.world()).places;
  await t.write(1, { places: [again] });
  assert.equal(t.paid.length, 1, "the second visit does not order an image");
  assert.deepEqual((await t.world()).places, saved);
  const scene = await t.call("GET", "/runs/:run/art/scene", { key: KEY, i: "1" });
  assert.deepEqual(scene.body.places[0], saved[placeKey(gallery.name)]);
  await paintBeatPlaces(t.deps, t.runId, [{ ...gallery, name: "North Manor - Gallery" }, again], { debugMode: false });
  assert.equal(t.paid.length, 1, "a punctuation variant cannot hide the saved comma-separated name");
  await t.write(2, {
    places: ["Gallery, South Manor", "Library, North Manor", "Manor North, Gallery"].map((name) => ({
      ...gallery,
      name,
    })),
  });
  assert.equal(t.paid.length, 4, "keep rooms, buildings and word order within each part distinct");

  const other = { ...again, art: { state: "ready" as const, at: CG_AT, url: "/other.png" } };
  const both = { ...saved, [placeKey(again.name)]: other };
  assert.deepEqual(readPlace({ places: both }, t.runId, again.name), other);
  assert.deepEqual(readPlace({ places: both }, t.runId, gallery.name), saved[placeKey(gallery.name)]);
});

test("#3123: 'the' in a room's name or a missing comma pays for no other picture", async () => {
  const t = await sceneWorld("r-roomnames-aaaaaa");
  const balcony = { name: "Opera House, Balcony", tags: "red velvet seats" };
  await t.write(0, { places: [balcony] });
  const saved = (await t.world()).places;
  const names = ["The Opera House, the Balcony", "Opera House Balcony", "The Balcony, Opera House"];
  for (const [i, name] of names.entries()) await t.write(i + 1, { places: [{ ...balcony, name }] });
  assert.equal(t.paid.length, 1);
  assert.deepEqual((await t.world()).places, saved);
  const scene = await t.call("GET", "/runs/:run/art/scene", { key: KEY, i: "1" });
  assert.deepEqual(scene.body.places[0], saved[placeKey(balcony.name)], "the scene shows the first picture");
  await t.write(4, { places: [{ ...balcony, name: "Opera House, Balcony Bar" }] });
  assert.equal(t.paid.length, 2, "another room of the same building is painted");
  // Two pictures an older story already paid for: each name keeps its own.
  const other = { ...balcony, name: names[0]!, art: { state: "ready" as const, at: CG_AT, url: "/other.png" } };
  const both = { ...saved, [placeKey(other.name)]: other };
  assert.deepEqual(readPlace({ places: both }, t.runId, other.name), other);
  assert.deepEqual(readPlace({ places: both }, t.runId, balcony.name), saved[placeKey(balcony.name)]);
});

test("a reordered room prefers a painted saved place over a blank alternative", async () => {
  const t = await sceneWorld("r-threeplaces-aaaaaa");
  const blank = { name: "Atrium, East Wing, Museum", tags: "glass ceiling" };
  const ready = {
    ...blank,
    name: "Museum, East Wing, Atrium",
    art: { state: "ready" as const, at: CG_AT, url: "/atrium.png" },
  };
  const places = { [placeKey(blank.name)]: blank, [placeKey(ready.name)]: ready };
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({ ...world, places }));
  const name = "East Wing, Museum, Atrium";
  await t.write(0, { places: [{ ...blank, name }] });
  assert.equal(t.paid.length, 0);
  assert.deepEqual(readPlace(await t.world(), t.runId, name), ready);
  assert.deepEqual((await t.world()).places, places);
  // The earlier entry gets its own picture while the player is reviewing a repaint of the second.
  const first = { ...blank, art: { ...ready.art, url: "/first.png" } };
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { ...places, [placeKey(first.name)]: first },
  }));
  const target = { place: name, savedPlace: ready.name };
  const repainted = await t.call("POST", "/runs/:run/art/place", target);
  assert.equal(repainted.body.place.name, ready.name);
  assert.deepEqual((await t.world()).places[placeKey(first.name)], first);
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { [placeKey(first.name)]: first },
  }));
  for (const route of ["place/prompt", "place"]) {
    assert.equal((await t.call("POST", "/runs/:run/art/" + route, target)).status, 404);
  }
  assert.equal(t.paid.length, 1, "a missing saved target cannot charge for a different picture");
});

test("reordered places share one registration, consent and paint owner", async () => {
  const t = await sceneWorld("r-sharedplace-aaaaaa");
  const a = { name: "Library, East Wing, Manor", tags: "bookshelves" };
  const b = { name: "Manor，library,  EAST WING", tags: "desk" };
  await setImages(t.store, t.runId, { ask: true });
  await t.write(0, { places: [a, b] });
  assert.deepEqual(Object.keys((await t.world()).places), [placeKey(a.name)]);
  const [first, second] = await Promise.all(
    [a, b].map(({ name }) => t.call("POST", "/runs/:run/art/place", { place: name })),
  );
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(t.paid.length, 1);
  assert.deepEqual(first.body.place, second.body.place);
});

test("two scenes can register a reordered place concurrently without ordering a second painting", async () => {
  const t = await sceneWorld("r-racingplace-aaaaaa");
  await Promise.all(
    ["Pier, Old Town", "Old Town, Pier"].map((name) =>
      paintBeatPlaces(t.deps, t.runId, [{ name, tags: "boats" }], { debugMode: false }),
    ),
  );
  assert.equal(t.paid.length, 1);
  assert.equal(Object.keys((await t.world()).places).length, 1);
});

test(
  "a fresh beat waits for background registration, not its paid image, before answering",
  { timeout: 5000 },
  async (context) => {
    let allowRegistration = () => {};
    const registration = new Promise<void>((resolve) => (allowRegistration = resolve));
    let allowImage = () => {};
    const image = new Promise<void>((resolve) => (allowImage = resolve));
    const t = await artWorld({
      runKey: "r-bgregister-aaaaaa",
      replies: [json(beatReply())],
      images: { expressions: false },
      before: async (call) => {
        if (call.method === "generateImage") await image;
      },
    });
    await seedChapter(t.store, t.runId, 1);
    let registering = false;
    const store = {
      ...t.store,
      async updateDoc(...args: Parameters<typeof t.store.updateDoc>) {
        if (args[0].id === worldId(t.runId) && !registering) {
          registering = true;
          await registration;
        }
        return t.store.updateDoc(...args);
      },
    } as typeof t.store;
    const deps = { ...t.deps, store, art: createOtomeArt({ ...t.deps, store }) };
    let answered = false;
    const serving = storyRoutes(deps, "r-bgregister-aaaaaa")(
      "POST",
      "/runs/:run/chapters/:key/beats/:i",
      {},
      { key: KEY, i: "0" },
    ).then((result) => {
      answered = true;
      return result;
    });
    context.after(async () => {
      allowRegistration();
      allowImage();
      deps.art.dispose();
      await serving;
    });
    await until(() => registering, "background registration started");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(answered, false, "the beat cannot answer before its background record exists");
    allowRegistration();
    assert.equal((await serving).status, 200);
    const scene = await routesOf(registerArtRoutes, deps, "r-bgregister-aaaaaa")("GET", "/runs/:run/art/scene", {
      key: KEY,
      i: "0",
    });
    assert.equal(scene.body.places[0].art.state, "pending", "the first art response has settled registration");
    assert.equal(t.uploads.length, 0, "answering never waits for the paid image");
    allowImage();
    await until(
      async () =>
        (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places[placeKey("The Lamp Room")]?.art?.state ===
        "ready",
      "background ready",
    );
    assert.equal(t.paid.length, 1);
  },
);

test(
  "stored registered places bypass a held foreground task, while missing, consent and retag writes still wait",
  { timeout: 10000 },
  async (context) => {
    for (const mode of ["ready", "pending", "missing", "consent", "retag"] as const) {
      const t = await artWorld({ runKey: `r-bgf${mode}-aaaaaa`, images: { expressions: false } });
      await seedChapter(t.store, t.runId, 1);
      await saveBeat(t.store, t.runId, beat(0));
      const key = placeKey("The Lamp Room");
      if (mode !== "missing")
        await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
          ...world,
          places: {
            [key]: {
              ...beat(0).places[0]!,
              ...(mode === "retag" ? { tags: "" } : {}),
              ...(mode === "ready"
                ? { art: { state: "ready" as const, at: "old", url: "/saved-background.png" } }
                : {}),
              ...(mode === "pending" ? { art: { state: "pending" as const, at: "old" } } : {}),
              ...(mode === "consent" ? { art: { state: "waiting-consent" as const, at: "old" } } : {}),
            },
          },
        }));
      const releasePending = mode === "pending" ? startPaint(t.runId, `place:${key}`) : null;
      let free = () => {};
      const held = new Promise<void>((resolve) => (free = resolve));
      let entered = false;
      let ended = false;
      const foreground = runForeground(t.runId, async () => {
        entered = true;
        await held;
        ended = true;
      });
      await until(() => entered, "foreground task held");
      const art = createOtomeArt(t.deps);
      let answered = false;
      const serving = storyRoutes({ ...t.deps, art }, `r-bgf${mode}-aaaaaa`)(
        "POST",
        "/runs/:run/chapters/:key/beats/:i",
        {},
        { key: KEY, i: "0" },
      ).then((response) => {
        answered = true;
        return response;
      });
      context.after(async () => {
        free();
        releasePending?.();
        art.dispose();
        await foreground;
        await serving;
      });
      if (mode === "ready" || mode === "pending") {
        await until(() => answered, `registered ${mode} scene answers before foreground finishes`, 1000);
        assert.equal(ended, false);
        assert.equal(t.paid.length, 0);
      } else {
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(answered, false, `${mode} still needs queued registration`);
      }
      free();
      assert.equal((await serving).status, 200);
      const place = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places[key]!;
      assert.ok(place, "even a stored beat acknowledges its missing place before responding");
      assert.ok(place.tags.trim(), "the first description is saved before responding");
      if (mode !== "ready" && mode !== "pending") {
        await until(
          async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places[key]?.art?.state === "ready",
          "new background ready",
        );
        assert.equal(t.paid.length, 1);
      }
      assert.equal(t.calls.length, 0, "a stored scene never rewrites its text");
      releasePending?.();
      art.dispose();
      await foreground;
    }
  },
);

test("a scene written ahead paints its CG as soon as it is written, so it is ready when the reader gets there", async (context) => {
  // The key image should be waiting when its moment comes, as it used to be. An Ease off that drops the scene written
  // ahead lets its CG go, and the scene written again paints its own.
  for (const easeOff of [false, true]) {
    const runKey = easeOff ? "r-cgahead-bbbbbb" : "r-cgahead-aaaaaa";
    const t = await artWorld({
      runKey,
      images: { expressions: false },
      // Its CG opens on the first segment, so a readThrough of 0 alone would count as shown.
      replies: Array.from({ length: 4 }, () => json(beatReply({ cg: { ...CG, at: 0 } }))),
    });
    await seedChapter(t.store, t.runId);
    const art = createOtomeArt(t.deps);
    context.after(() => art.dispose());
    const call = storyRoutes({ ...t.deps, art }, runKey);
    const beatPath = "/runs/:run/chapters/:key/beats/:i";
    const cgs = () => t.paid.filter((paid) => paid.method === "generateBannerArt").length;
    assert.equal((await call("POST", beatPath, {}, { key: KEY, i: "0" })).status, 200);
    await t.settle();
    assert.ok(await readStoredBeat(t.store, t.runId, 1), "the lookahead wrote the scene with the CG");
    await until(
      async () => (await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state === "ready",
      "the CG painted as its scene was written, before it is served",
    );
    assert.equal(cgs(), 1);
    // Ready on its first segment, it is still not the scene being read: it cannot reach the album yet.
    const early = await routesOf(registerArtRoutes, t.deps, runKey)("POST", "/runs/:run/art/cg/seen", {
      key: KEY,
      i: 1,
    });
    assert.equal(early.status, 409, "a CG written ahead is not seen before its scene is read");
    if (easeOff) {
      const eased = await call("POST", `${beatPath}/ease-off`, { segment: 1 }, { key: KEY, i: "0" });
      assert.equal(eased.status, 200, JSON.stringify(eased.body));
      await until(() => t.deleted.length === 1, "the dropped scene's CG let go");
    }
    const served = await call("POST", beatPath, {}, { key: KEY, i: "1" });
    assert.equal(served.status, 200);
    // The reader reads the scene's art once as it opens and polls again only while something is pending, so the CG's
    // record is there before the scene answers: without it the reader offers Paint while the paint runs unseen.
    const scene = await routesOf(registerArtRoutes, t.deps, runKey)("GET", "/runs/:run/art/scene", {
      key: KEY,
      i: "1",
    });
    assert.ok(scene.body.cg?.art, "the reader's first art read already finds the CG's record");
    assert.ok(served.body.beat.cg?.art, "and so does the scene served");
    if (!easeOff) assert.equal(served.body.beat.cg.art.state, "ready", "ready when the reader gets there");
    await until(
      async () => (await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state === "ready",
      "the scene's CG painted",
    );
    // Served, it is not painted again; the scene an Ease off wrote again paints its own, once.
    assert.equal(cgs(), easeOff ? 2 : 1);
    assert.equal(t.deleted.length, easeOff ? 1 : 0);
  }
});

test("genuinely different numbered rooms keep separate backgrounds even with identical tags", async () => {
  const t = await sceneWorld("r-bgrooms-aaaaaa");
  for (const [i, name] of ["Room 4", "Room 5"].entries()) {
    await t.write(i, { places: [{ name, tags: "laboratory, green glass, no humans" }], cg: undefined });
  }
  assert.equal(t.paid.length, 2);
  assert.deepEqual(Object.keys((await t.world()).places), ["room-4", "room-5"]);
});

test("a place first named when the world is full makes room for itself, so Paint never answers 404", async () => {
  const t = await sceneWorld("r-bglimit-aaaaaa");
  // A long story that has been to as many places as the world may hold: the oldest (recorded first) are unpainted.
  const many = Object.fromEntries(
    Array.from({ length: PLACES_MAX }, (_, i) => [
      placeKey(`Old ${i}`),
      { name: `Old ${i}`, tags: "somewhere, no humans" },
    ]),
  );
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: many,
  }));
  const written = await t.write(0, { places: [{ name: "New Pier", tags: "harbour, no humans" }], cg: undefined });
  const places = (await t.world()).places;
  assert.equal(Object.keys(places).length, PLACES_MAX, "the world stays bounded");
  assert.ok(Object.hasOwn(places, placeKey("New Pier")), "the place this scene names is recorded");
  assert.ok(!Object.hasOwn(places, placeKey("Old 0")), "the oldest place it does not name made room");
  assert.ok(Object.hasOwn(places, placeKey("Old 1")));
  assert.equal(places[placeKey("New Pier")]?.art?.state, "ready", "and it paints as any new place");
  assert.equal(t.paid.length, 1);
  const tap = await t.call("POST", "/runs/:run/art/place", { place: "New Pier" });
  assert.equal(tap.status, 200, JSON.stringify(tap.body));
  assert.equal(tap.body.place.name, "New Pier");
  assert.equal(written.places[0]?.name, "New Pier");
});

test("a served scene records a place the story no longer holds, so Paint works again", async () => {
  const t = await sceneWorld("r-bgrepair-aaaaaa", {
    runKey: "r-bgrepair-aaaaaa",
    images: { expressions: false, ask: true },
  });
  await saveBeat(t.store, t.runId, beat(0, { cg: undefined }));
  // The chapter is finished: reading it again used to prepare nothing, so a lost place stayed lost.
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: { ...state.chapters, [KEY]: { beatsRead: 3, completed: "2026-10-28T10:00:00.000Z", applied: [] } },
  }));
  assert.equal(Object.keys((await t.world()).places).length, 0);
  const art = createOtomeArt(t.deps);
  try {
    await serveBeat({ ...t.deps, art }, t.runId, KEY, 0, { debugMode: false });
  } finally {
    art.dispose();
  }
  const place = (await t.world()).places[placeKey("The Lamp Room")];
  assert.equal(place?.art?.state, "waiting-consent", "recorded by the served scene, waiting for its tap");
  assert.equal(t.paid.length, 0, "serving a scene already read pays for nothing");
  const tap = await t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  assert.equal(tap.status, 200, JSON.stringify(tap.body));
  assert.equal(tap.body.place.art.state, "ready");
  assert.equal(t.paid.length, 1);
});

test("an ended story records a lost place without painting it, and its Paint still works", async () => {
  const t = await sceneWorld("r-bgendrepair-aaaaaa", {
    runKey: "r-bgendrepair-aaaaaa",
    images: { expressions: false },
  });
  await saveBeat(t.store, t.runId, beat(0, { cg: undefined }));
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    ended: { at: "2026-10-28T10:00:00.000Z" },
  }));
  const art = createOtomeArt(t.deps);
  try {
    await serveBeat({ ...t.deps, art }, t.runId, KEY, 0, { debugMode: false });
  } finally {
    art.dispose();
  }
  const place = (await t.world()).places[placeKey("The Lamp Room")];
  assert.ok(place, "recorded by the served scene");
  assert.equal(place.art, undefined, "an ended story paints nothing new by itself");
  assert.equal(t.paid.length, 0);
  const tap = await t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  assert.equal(tap.status, 200, JSON.stringify(tap.body));
  assert.equal(tap.body.place.art.state, "ready");
});

test("registration-only preparation preserves consent and failed records; disposal stops queued payment", async () => {
  for (const mode of ["ask", "review", "failed"] as const) {
    const t = await artWorld({ runKey: `r-bg${mode}-aaaaaa`, images: { ask: mode === "ask", expressions: false } });
    const failed = { state: "failed" as const, at: "old", error: "provider declined" };
    if (mode === "failed")
      await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
        ...world,
        places: { [placeKey("The Lamp Room")]: { ...beat(0).places[0]!, art: failed } },
      }));
    const art = createOtomeArt(t.deps);
    try {
      await art.prepareScenePlaces!(t.runId, beat(0), { debugMode: false, review: mode === "review" });
      const place = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places[placeKey("The Lamp Room")]!;
      assert.equal(place.art?.state, mode === "failed" ? "failed" : "waiting-consent");
      if (mode === "failed") assert.deepEqual(place.art, failed);
      assert.equal(t.paid.length, 0);
    } finally {
      art.dispose();
    }
  }
  const t = await artWorld({ runKey: "r-bgdispose-aaaaaa" });
  let free = () => {};
  const lane = paintSlot("conn-image", () => new Promise<void>((resolve) => (free = resolve)));
  const art = createOtomeArt(t.deps);
  try {
    await art.prepareScenePlaces!(t.runId, beat(0), { debugMode: false });
    art.dispose();
  } finally {
    free();
  }
  await lane;
  await until(
    async () =>
      (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.places[placeKey("The Lamp Room")]?.art?.state ===
      "stopped",
    "queued paint stops on teardown",
  );
  assert.equal(t.paid.length, 0);
});

test("Ask before painting holds every scene paint until its tap, and a tap never pays twice", async () => {
  const t = await sceneWorld("r-m2bart02-bbbbbb");
  await setImages(t.store, t.runId, { ask: true });
  await t.write(1, { cg: CG });
  assert.equal(t.paid.length, 0, "nothing is painted by itself");
  assert.equal((await t.world()).places[placeKey("The Lamp Room")]?.art?.state, "waiting-consent");
  assert.equal((await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state, "waiting-consent");

  const scene = await t.call("GET", "/runs/:run/art/scene", { key: KEY, i: "1" });
  assert.equal(scene.status, 200);
  assert.equal(scene.body.places[0].art.state, "waiting-consent");
  assert.equal(scene.body.cg.art.state, "waiting-consent");

  // Two taps at once: one paid image, and both answer with it.
  const [first, second] = await Promise.all([
    t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 }),
    t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 }),
  ]);
  assert.equal(first.body.art.state, "ready");
  assert.deepEqual(second.body.art, first.body.art);
  assert.equal(t.paid.length, 1);
  assert.equal(t.paid[0]!.method, "generateBannerArt");
  // Tapping a ready CG again repaints it (one more image), and the picture it painted over is deleted.
  const repainted = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(repainted.body.art.state, "ready");
  assert.notEqual(repainted.body.art.ref, first.body.art.ref);
  assert.equal(t.paid.length, 2);
  assert.deepEqual(t.deleted, ["img1"]);

  const placed = await t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  assert.equal(placed.body.place.art.state, "ready");
  assert.equal(placed.body.world.places[placeKey("The Lamp Room")].art.state, "ready");
  assert.equal(t.paid.length, 3);

  // A painted place is repainted by its tap too; the picture it painted over leaves the gallery.
  const placeAgain = await t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  assert.notEqual(placeAgain.body.place.art.ref, placed.body.place.art.ref);
  assert.equal(t.paid.length, 4);
  assert.deepEqual(t.deleted, ["img1", "img3"]);

  // The review of a painted key image (a Repaint's) writes its new prompt from the scene, and the reviewed
  // Repaint paints that one without writing it again.
  const writes = cgWriterCalls(t.calls).length;
  const prompt = await t.call("POST", "/runs/:run/art/cg/prompt", { key: KEY, i: 1 });
  assert.match(prompt.body.prompt, /^The moment: /);
  assert.equal(cgWriterCalls(t.calls).length, writes + 1, "a Repaint's review writes the prompt again");
  const reviewed = await t.call("POST", "/runs/:run/art/cg", {
    key: KEY,
    i: 1,
    prompt: prompt.body.prompt,
    negativePrompt: prompt.body.negativePrompt,
  });
  assert.equal(reviewed.body.art.state, "ready");
  assert.equal(t.paid.length, 5);
  assert.equal(cgWriterCalls(t.calls).length, writes + 1, "the reviewed Repaint keeps the reviewed prompt");
  await t
    .call("POST", "/runs/:run/art/place", { place: "Unknown Pier" })
    .then(({ status }) => assert.equal(status, 404));
});

test("#2509: a scene's key image dresses each of them in the look the scene puts them in, never their Home look", async () => {
  const t = await sceneWorld("r-cglooks-aaaaaa");
  const home = {
    id: "coat",
    name: "Coat",
    outfitLine: "HOME-COAT: grey wool coat",
    url: "/api/global-gallery/file/kai-coat.png",
    at: CG_AT,
  };
  const scene = {
    id: "suit",
    name: "Suit",
    outfitLine: "SCENE-SUIT: black three-piece suit",
    url: "/api/global-gallery/file/kai-suit.png",
    at: CG_AT,
  };
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    outfits: [home, scene],
    wornOutfit: home.id,
  }));
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, KEY)), normalizeChapter, (chapter) =>
    chapter
      ? {
          ...chapter,
          wardrobe: {
            offered: { me: ["base"], [KAI]: ["base", home.id, scene.id] },
            start: { me: "base", [KAI]: "base" },
          },
        }
      : chapter,
  );
  await saveBeat(t.store, t.runId, beat(0, { wear: { [KAI]: scene.id } }));
  await t.write(1, { cg: CG }, true);
  const prompt = (await t.call("POST", "/runs/:run/art/cg/prompt", { key: KEY, i: 1 })).body.prompt as string;
  assert.doesNotMatch(prompt, /HOME-COAT/, "never the look he wears on Home");
  const painted = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(painted.body.art.state, "ready");
  const request = t.paid.find((call) => call.method === "generateBannerArt")!.request as {
    prompt: string;
    units?: Array<{ avatarPath?: string; who?: string }>;
  };
  // His reference is the scene's look, cut out, and the prompt's writer dresses him in it.
  assert.equal(request.units?.find((unit) => unit.who === "Kai")?.avatarPath, `${scene.url}.cut.png`);
  const writer = cgWriterCalls(t.calls).at(-1)!;
  assert.match(writer.user, /^Kai: [^\n]*SCENE-SUIT: black three-piece suit$/m);
  assert.doesNotMatch(writer.user, /HOME-COAT/);
  assert.doesNotMatch(request.prompt, /HOME-COAT/);
});

test("reviewing image prompts holds automatic paints too; without an image connection nothing is painted", async () => {
  const t = await sceneWorld("r-m2bart03-cccccc");
  await t.write(1, { cg: CG }, true);
  assert.equal(t.paid.length, 0);
  assert.equal((await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state, "waiting-consent");

  const u = await sceneWorld("r-m2bart04-dddddd", { runKey: "r-m2bart04-dddddd", images: { connectionId: null } });
  await u.write(1, { cg: CG });
  assert.equal(u.paid.length, 0);
  const place = (await u.world()).places[placeKey("The Lamp Room")];
  assert.deepEqual(place, { name: "The Lamp Room", tags: "lighthouse interior, great lens, no humans" });
  assert.equal((await readStoredBeat(u.store, u.runId, 1))?.cg?.art, undefined, "the reader shows its quiet card");
  const tap = await u.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.deepEqual([tap.status, tap.body.code], [503, "no-connection"]);
});

test("a CG unlocks only once it is ready and shown, exactly once", async () => {
  const t = await sceneWorld("r-m2bart05-eeeeee");
  await t.write(1, { cg: CG });
  assert.equal((await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state, "ready");
  const notShown = await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.deepEqual([notShown.status, notShown.body.code], [409, "conflict"], "read through its segment first");
  assert.equal((await t.state()).album.cgs.length, 0);

  const stored = (await readStoredBeat(t.store, t.runId, 1))!;
  await saveBeat(t.store, t.runId, { ...stored, readThrough: CG.at });
  // Read through its segment, but not the scene being read yet (written ahead, #2095): still not seen.
  assert.equal((await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 })).status, 409);
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (current) => ({
    ...current,
    chapters: { ...current.chapters, [KEY]: { ...current.chapters[KEY], beatsRead: 1 } },
  }));
  const seen = await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.unlocked, true);
  assert.deepEqual(
    seen.body.album.map(({ key, li, ref }: { key: string; li: string; ref: string }) => ({ key, li, ref })),
    [{ key: `${KEY}/1`, li: KAI, ref: stored.cg!.art!.ref }],
  );
  const again = await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.equal(again.body.unlocked, false);
  assert.equal((await t.state()).album.cgs.length, 1);

  // A CG that is not painted yet never unlocks.
  const u = await sceneWorld("r-m2bart06-ffffff");
  await setImages(u.store, u.runId, { ask: true });
  const waiting = await u.write(1, { cg: CG });
  await saveBeat(u.store, u.runId, { ...(await readStoredBeat(u.store, u.runId, 1))!, readThrough: 2 });
  assert.equal((await u.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 })).status, 409);
  assert.equal(waiting.cg?.art, undefined);
  assert.equal((await u.state()).album.cgs.length, 0);
});

test("a picture kept through a failed repaint is the one unlocked: the Album takes what was on screen", async () => {
  // #2255: a repaint keeps the old picture on screen while it paints, and keeps it if it fails, so the picture the
  // reader saw is the one that enters the Album — not a 409 because the record's state moved on.
  const t = await sceneWorld("r-m2bart09-iiiiii");
  await t.write(1, { cg: CG });
  const stored = (await readStoredBeat(t.store, t.runId, 1))!;
  const kept = stored.cg!.art!;
  await saveBeat(t.store, t.runId, {
    ...stored,
    readThrough: CG.at,
    cg: { ...stored.cg!, art: { ...kept, state: "failed", error: "provider down" } },
  });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (current) => ({
    ...current,
    chapters: { ...current.chapters, [KEY]: { ...current.chapters[KEY], beatsRead: 1 } },
  }));
  const seen = await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.equal(seen.status, 200, "the picture was seen, whatever its repaint did");
  assert.equal(seen.body.unlocked, true);
  assert.equal(seen.body.album[0].ref, kept.ref, "the Album takes the picture that stayed on screen");

  // A record with no picture at all still refuses: nothing was shown, so nothing is unlocked.
  const bare = await sceneWorld("r-m2bart10-jjjjjj");
  await setImages(bare.store, bare.runId, { ask: true });
  await bare.write(1, { cg: CG });
  await saveBeat(bare.store, bare.runId, { ...(await readStoredBeat(bare.store, bare.runId, 1))!, readThrough: 2 });
  await bare.store.updateDoc(runDocTarget("state", stateId(bare.runId)), normalizeState, (current) => ({
    ...current,
    chapters: { ...current.chapters, [KEY]: { ...current.chapters[KEY], beatsRead: 1 } },
  }));
  assert.equal((await bare.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 })).status, 409);
});

test("a repaint that saves while its key image unlocks leaves the Album on the picture the record shows", async () => {
  // #2255: the unlock reads the beat, then writes the Album some awaits later. A repaint saving in that gap moves an
  // entry that does not exist yet and releases the picture the unlock is about to file, so the entry is read back and
  // followed to the record's picture.
  const t = await sceneWorld("r-m2bart11-kkkkkk");
  await t.write(1, { cg: CG });
  const stored = (await readStoredBeat(t.store, t.runId, 1))!;
  const kept = stored.cg!.art!;
  await saveBeat(t.store, t.runId, { ...stored, readThrough: CG.at });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (current) => ({
    ...current,
    chapters: { ...current.chapters, [KEY]: { ...current.chapters[KEY], beatsRead: 1 } },
  }));
  const repainted = {
    state: "ready" as const,
    at: "2026-10-28T12:00:00.000Z",
    url: "/api/global-gallery/file/img9.png",
    ref: "global-gallery:img9",
  };
  let saved = false;
  const store = {
    ...t.store,
    async updateDoc(...args: Parameters<typeof t.store.updateDoc>) {
      // The repaint's save lands just before the unlock's own Album write.
      if (!saved && args[0].id === stateId(t.runId)) {
        saved = true;
        await saveBeat(t.store, t.runId, {
          ...(await readStoredBeat(t.store, t.runId, 1))!,
          cg: { ...stored.cg!, art: repainted },
        });
      }
      return t.store.updateDoc(...args);
    },
  } as typeof t.store;
  const call = routesOf(
    registerArtRoutes,
    { ...t.deps, store, art: createOtomeArt({ ...t.deps, store }) },
    "r-m2bart11-kkkkkk",
  );
  const seen = await call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.unlocked, true);
  assert.equal(saved, true, "the repaint saved in the gap");
  const entry = (await t.state()).album.cgs.find((cg) => cg.key === `${KEY}/1`)!;
  assert.equal(entry.ref, repainted.ref, "the Album ends on the picture the record shows");
  assert.equal(entry.url, repainted.url);
  assert.equal(seen.body.album.find((cg: { key: string }) => cg.key === `${KEY}/1`).ref, repainted.ref);
  assert.notEqual(entry.ref, kept.ref, "never the picture the repaint replaced");
});

test("a failed paint waits for a tap; a rewrite while a CG paints gets nothing, and its image is deleted", async () => {
  const t = await sceneWorld("r-m2bart07-gggggg", {
    runKey: "r-m2bart07-gggggg",
    before: (call) => {
      if (call.method === "generateImage") throw new Error("provider down");
    },
  });
  await t.write(0);
  const failed = (await t.world()).places[placeKey("The Lamp Room")]!.art!;
  assert.equal(failed.state, "failed");
  assert.match(failed.error ?? "", /provider down/);
  await t.write(1, { cg: undefined });
  assert.equal(t.paid.length, 1, "never retried by itself");

  let rewrite: Promise<unknown> | null = null;
  const u = await sceneWorld("r-m2bart08-hhhhhh", {
    runKey: "r-m2bart08-hhhhhh",
    before: (call: PaidCall) => {
      // The beat is rewritten while its CG is painted.
      if (call.method === "generateBannerArt") {
        rewrite = saveBeat(
          u.store,
          u.runId,
          beat(1, { cg: CG, written: { at: "2026-10-28T11:00:00.000Z", connectionId: "c", model: "m" }, rewrites: 1 }),
        );
        return rewrite.then(() => undefined);
      }
    },
  });
  await u.write(1, { cg: CG, places: [] });
  assert.equal(u.paid.length, 1);
  const current = (await readStoredBeat(u.store, u.runId, 1))!;
  assert.equal(current.rewrites, 1);
  assert.equal(current.cg?.art, undefined, "the rewritten beat never receives the old beat's image");
  assert.deepEqual(u.deleted, ["img1"]);
});

test("a run deleted while a place paints keeps nothing: the image leaves the gallery", async () => {
  const t = await sceneWorld("r-m2bart09-iiiiii", {
    runKey: "r-m2bart09-iiiiii",
    before: async () => {
      await t.store.removeDoc(worldId(t.runId));
    },
  });
  await t.write(0, { cg: undefined });
  assert.equal(t.paid.length, 1);
  assert.deepEqual(t.deleted, ["img1"]);
  assert.equal(await t.store.readDoc(worldId(t.runId), normalizeWorld), null, "the world is not brought back");
});

test("a paint a restart left pending reads as stopped and waits for a tap", async () => {
  const t = await sceneWorld("r-m2bart10-jjjjjj");
  await saveBeat(
    t.store,
    t.runId,
    beat(1, { cg: { ...CG, art: { state: "pending", at: "2026-10-28T09:00:00.000Z" } } }),
  );
  const scene = await t.call("GET", "/runs/:run/art/scene", { key: KEY, i: "1" });
  assert.equal(scene.body.cg.art.state, "stopped");
  await queueScenePaints(t.deps, t.runId, (await readStoredBeat(t.store, t.runId, 1))!, { debugMode: false });
  assert.equal(t.paid.filter((call) => call.method === "generateBannerArt").length, 0);
  const tap = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(tap.body.art.state, "ready");
});

test("a CG's loopback request carries the override and at most four references, without the Engine's extra-people ban", async () => {
  const t = await sceneWorld("r-m2bart11-kkkkkk");
  // Kai and Mireille have cards with avatars, Sol a painted look, and the protagonist her persona's avatar.
  for (const [li, changes] of [
    [KAI, { cardId: "card-kai", identityLine: "tall man, grey eyes", outfitLine: "keeper's coat" }],
    [MIR, { cardId: "card-mireille" }],
    [SOL, { portrait: "/api/global-gallery/file/sol.png" }],
  ] as const) {
    await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, li)), normalizeUnit, (unit) => ({
      ...unit,
      ...changes,
      bible: bible({ look: { identityLine: "", outfitLine: "", presentation: li === MIR ? "woman" : "man" } }),
    }));
  }
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    look: { identityLine: "short dark hair", outfitLine: "oilskin" },
  }));
  const requests: Array<{ path: string; body: unknown }> = [];
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  const png = (name: string) => new Response(Buffer.from(name), { headers: { "content-type": "image/png" } });
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    requests.push({ path, body: init?.body });
    if (path === "/api/characters/card-kai") return json({ avatarPath: "/api/avatars/file/kai.png" });
    if (path === "/api/characters/card-mireille") return json({ avatarPath: "/api/avatars/file/mireille.png" });
    if (path === "/api/characters/personas/persona-ines") return json({ avatarPath: "/api/avatars/file/ines.png" });
    if (path.startsWith("/api/avatars/file/") || path.startsWith("/api/global-gallery/file/")) return png(path);
    if (path === "/api/app-settings/ui") return json({ value: {} });
    if (path === "/api/characters/avatar-generation") {
      return json({
        image: `data:image/png;base64,${PNG}`,
        prompt: JSON.parse(String(init?.body)).promptOverrides[0].prompt,
      });
    }
    if (path === "/api/global-gallery/upload") return json({ id: "cg1", url: "/api/global-gallery/file/cg1.png" });
    return new Response(JSON.stringify({ error: "no" }), { status: 404 });
  }) as typeof globalThis.fetch;
  const deps = { ...t.deps, images: createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch }) };
  const crowd = {
    at: 0,
    brief: "All of them at the lamp.",
    cast: ["Kai", "Mireille", "Sol", "Ines", "The Harbour Master"],
  };
  const written = await saveBeat(t.store, t.runId, beat(1, { cg: crowd, places: [] }));
  await queueScenePaints(deps, t.runId, written, { debugMode: true });
  assert.equal((await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state, "ready");
  const generation = requests.find((request) => request.path === "/api/characters/avatar-generation");
  const body = JSON.parse(String(generation?.body));
  assert.equal(body.referenceImages.length, 3, "one reference per person, three people at most");
  assert.equal(body.promptOverrides.length, 1);
  assert.equal(body.promptOverrides[0].id, "avatar:kai", "the override is matched by the first person's first name");
  assert.equal(body.name, "Kai");
  assert.equal(body.debugMode, true);
  assert.deepEqual([body.width, body.height], [768, 1344]);
  const { prompt, negativePrompt } = body.promptOverrides[0];
  // The prompt opens with what the writer wrote from the scene, which drew each person from their look.
  assert.match(prompt, /^The moment: /);
  const writer = cgWriterCalls(t.calls).at(-1)!;
  assert.match(writer.user, /^Kai: tall man, grey eyes; keeper's coat$/m);
  assert.doesNotMatch(writer.user.split("THE SCENE")[0]!, /Ines|Harbour Master/, "three people at most");
  assert.doesNotMatch(prompt, /Ines|Harbour Master/, "three people at most");
  // Which picture is whose, and how many people to draw, so nobody is drawn twice or merged. Kai and Mireille have no
  // outfit picture, so their card avatars give their faces; Sol's painted look dresses him.
  assert.match(
    prompt,
    /Reference images, in order: Kai; Mireille; Sol\. Use them only for each person's face, hair and build, and for the clothing of Sol, never for the pose, framing or background\./,
  );
  // The count, with no limbs or fingers counted (they pulled legs into waist-up shots); the negative names them.
  assert.match(prompt, /Draw exactly three people, each appearing once\./);
  assert.doesNotMatch(prompt, /two arms|five fingers/);
  assert.match(negativePrompt, /bad anatomy, deformed body, merged bodies, fused limbs, extra limbs/);
  assert.doesNotMatch(negativePrompt, /extra people/);
  assert.doesNotMatch(negativePrompt, AGE_WORDS);
});

test("a paint waiting in the lane is built when its turn comes: a rating changed meanwhile is the one it uses", async () => {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  const t = await sceneWorld("r-m2bart12-llllll", {
    runKey: "r-m2bart12-llllll",
    // The CG (asked for first) holds the connection's one paid slot until the gate opens.
    before: (call) => (call.method === "generateBannerArt" ? gate : undefined),
  });
  await setImages(t.store, t.runId, { ask: true });
  const written = await saveBeat(t.store, t.runId, beat(1, { cg: CG }));
  await queueScenePaints(t.deps, t.runId, written, { debugMode: false });
  const cgTap = t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const placeTap = t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(t.paid.length, 1, "the place waits for the CG's paid call");
  await setImages(t.store, t.runId, { rating: "suggestive" });
  open();
  await Promise.all([cgTap, placeTap]);
  const place = t.paid.find((call) => call.method === "generateImage")!;
  // The place was built at its turn, under Suggestive: above SFW a place is scenery only, with no rating or person
  // tags, and keeps the people, nudity and explicit-act exclusions. (The CG was built at SFW, before the change.)
  assert.match(place.request.prompt, /no humans/);
  assert.doesNotMatch(place.request.prompt, /safe for work|suggestive|adults only/);
  assert.match(place.request.negativePrompt, /people, person, humans.*nudity, explicit sexual activity/);
  assert.doesNotMatch(place.request.negativePrompt, AGE_WORDS);
});

test("a tap that lands while another pass holds the place but paints nothing still paints it, once", async () => {
  const t = await sceneWorld("r-m2bart13-mmmmmm");
  await setImages(t.store, t.runId, { ask: true });
  await t.write(0);
  // Another pass (the next beat's) is looking at the same place right now.
  const release = startPaint(t.runId, `place:${placeKey("The Lamp Room")}`)!;
  const tap = t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(t.paid.length, 0, "the tap waits for the claim");
  release();
  const { body } = await tap;
  assert.equal(body.place.art.state, "ready");
  assert.equal(t.paid.length, 1);
});

test("a place named with no description is never painted until a beat describes it; the planned place counts only once used", async () => {
  const t = await sceneWorld("r-m2bart14-nnnnnn");
  const key = placeKey("The Rooftop");
  await t.write(0, { places: [{ name: "The Rooftop", tags: "" }], cg: undefined });
  assert.equal(t.paid.length, 0, "nothing is paid for an image of nothing in particular");
  assert.equal((await t.world()).places[key]!.art, undefined);
  // Nor on a tap: the route holds to the same rule, and the place still takes a later beat's description.
  const tapped = await t.call("POST", "/runs/:run/art/place", { place: "The Rooftop" });
  assert.equal(tapped.status, 409, JSON.stringify(tapped.body));
  assert.equal(tapped.body.code, "conflict");
  assert.equal(t.paid.length, 0);
  assert.equal((await t.world()).places[key]!.art, undefined);
  await t.write(1, { places: [{ name: "The Rooftop", tags: "rooftop garden, lanterns, no humans" }], cg: undefined });
  const place = (await t.world()).places[key]!;
  assert.equal(place.tags, "rooftop garden, lanterns, no humans", "the first description is kept");
  assert.equal(place.art?.state, "ready");
  assert.equal(t.paid.length, 1);
  assert.match(t.paid[0]!.request.prompt, /rooftop garden, lanterns/);

  // The node opens "here", but the narrator names the place its own way: only the place the lines use is listed.
  const context = {
    node: { i: 0, kind: "beat", guide: "", cast: [], place: "The Rooftop Garden" },
    units: [],
    state: { lis: {} },
    last: false,
  } as never;
  const body = normalizeBeatBody(
    {
      places: [{ name: "Rooftop garden of the Academy", tags: "rooftop garden, night, no humans" }],
      segments: [
        { speaker: "", text: "Wind.", place: "Rooftop garden of the Academy" },
        { speaker: "", text: "Lanterns." },
      ],
    },
    { start: "The Rooftop Garden", context },
  )!;
  assert.deepEqual(body.places, [{ name: "Rooftop garden of the Academy", tags: "rooftop garden, night, no humans" }]);
  assert.deepEqual(
    body.segments.map((segment) => segment.place),
    ["Rooftop garden of the Academy", "Rooftop garden of the Academy"],
  );
});

test("a Retry on a failed place paints at once while a beat's automatic pass looks at that place", async () => {
  const t = await sceneWorld("r-m2bart15-oooooo", {
    runKey: "r-m2bart15-oooooo",
    before: (_call, n) => {
      if (n === 1) throw new Error("provider down");
    },
  });
  await t.write(0, { cg: undefined });
  assert.equal((await t.world()).places[placeKey("The Lamp Room")]!.art?.state, "failed");
  // The next beat's pass reads the world slowly; the player taps Retry meanwhile.
  let open = () => {};
  const held = new Promise<void>((resolve) => (open = resolve));
  let first = true;
  const store = {
    ...t.store,
    readDoc: async (...args: Parameters<typeof t.store.readDoc>) => {
      if (first && args[0] === worldId(t.runId)) {
        first = false;
        await held;
      }
      return t.store.readDoc(...args);
    },
  } as typeof t.store;
  const pass = queueScenePaints({ ...t.deps, store }, t.runId, beat(1, { cg: undefined }), { debugMode: false });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const tap = t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  open();
  await pass;
  assert.equal((await tap).body.place.art.state, "ready", "the tap is not swallowed");
  assert.equal(t.paid.length, 2);
});

test("a CG eased off before its line is never paid for, even one already waiting for the lane", async () => {
  const t = await sceneWorld("r-m2bart16-pppppp");
  let free = () => {};
  const lane = paintSlot("conn-image", () => new Promise<void>((resolve) => (free = resolve)));
  const written = await saveBeat(t.store, t.runId, beat(1, { places: [], cg: { ...CG, at: 2 } }));
  const painting = queueScenePaints(t.deps, t.runId, written, { debugMode: false });
  await new Promise((resolve) => setTimeout(resolve, 10));
  await t.store.updateDoc(runDocTarget("beat", beatId(t.runId, KEY, 1)), normalizeBeat, (current) => ({
    ...current,
    easedOff: { at: 0 },
  }));
  free();
  await lane;
  await painting;
  assert.equal(t.paid.length, 0);
  assert.equal((await readStoredBeat(t.store, t.runId, 1))!.cg?.art?.state, "stopped");
});

test("a paint a restart left pending reads as stopped in the run view and the beat as well", async () => {
  const t = await sceneWorld("r-m2bart17-qqqqqq");
  const pending = { state: "pending" as const, at: "2026-10-28T09:00:00.000Z" };
  const key = placeKey("The Lamp Room");
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    places: { [key]: { name: "The Lamp Room", tags: "lighthouse interior, no humans", art: pending } },
  }));
  await saveBeat(t.store, t.runId, beat(2, { cg: { ...CG, art: pending } }));
  const run = await routesOf(registerRunRoutes, t.deps, "r-m2bart17-qqqqqq")("GET", "/runs/:run");
  assert.equal(run.body.view.world.places[key].art.state, "stopped");
  const served = await storyRoutes(t.deps, "r-m2bart17-qqqqqq")(
    "POST",
    "/runs/:run/chapters/:key/beats/:i",
    {},
    {
      key: KEY,
      i: "2",
    },
  );
  assert.equal(served.body.beat.cg.art.state, "stopped");
  assert.equal((await readStoredBeat(t.store, t.runId, 2))!.cg?.art?.state, "pending", "only the view changes");
});

test("Settings → Images & videos lists the Engine's image style profiles, and the one picked is the one pictures follow (2026-11-03)", async () => {
  const profiles = {
    defaultProfileId: "anime",
    profiles: [
      {
        id: "anime",
        name: "Anime",
        baseStyle: "anime",
        promptMode: "tagged",
        styleText: "anime art",
        positiveTags: "anime",
        negativeTags: "",
      },
      {
        id: "auto",
        name: "Auto",
        baseStyle: "auto",
        promptMode: "natural",
        styleText: "",
        positiveTags: "",
        negativeTags: "",
      },
    ],
  };
  const fetch = (async (url: string | URL) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    if (path === "/api/app-settings/ui")
      return Response.json({ value: JSON.stringify({ imageStyleProfiles: profiles }) });
    return new Response("{}", { status: 404 });
  }) as typeof globalThis.fetch;
  const images = createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch });
  const t = await sceneWorld("r-profiles-aaaaaa");
  const listed = await routesOf(
    registerSetupRoutes,
    { ...t.deps, images },
    "r-profiles-aaaaaa",
  )("GET", "/image-style-profiles");
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body, {
    defaultProfileId: "anime",
    profiles: [
      { id: "anime", name: "Anime", promptMode: "tagged" },
      { id: "auto", name: "Auto", promptMode: "natural" },
      // #2938: Otome's own Pony styles, last when the Engine has no Danbooru profile.
      { id: "pony", name: "Pony", promptMode: "danbooru" },
      { id: "pony-autismmix", name: "Pony (AutismMix)", promptMode: "danbooru" },
    ],
  });
  // Unpicked, the Engine's default writes tags; picking Auto makes the story's prompts sentences.
  assert.equal((await images.styleProfile(undefined)).tagged, true);
  assert.equal((await images.styleProfile("auto")).tagged, false);
  // #2467: a tag profile's style text describes it, so only its tags reach the prompts; a sentence profile keeps it.
  assert.equal((await images.styleProfile("anime")).styleText, "");
  assert.equal((await images.styleProfile("anime")).positiveTags, "anime");
  const prose = createImageClient({
    baseUrl: "http://127.0.0.1:7860",
    fetch: (async () =>
      Response.json({
        value: JSON.stringify({
          imageStyleProfiles: {
            defaultProfileId: "paint",
            profiles: [{ id: "paint", baseStyle: "painterly", promptMode: "hybrid", styleText: "Soft brushwork." }],
          },
        }),
      })) as typeof globalThis.fetch,
  });
  assert.equal((await prose.styleProfile("paint")).styleText, "Soft brushwork.");
  // A list the Engine cannot give reads as empty, never as an error.
  const broken = createImageClient({
    baseUrl: "http://127.0.0.1:7860",
    fetch: (async () => new Response("{}", { status: 500 })) as typeof globalThis.fetch,
  });
  assert.deepEqual(await broken.styleProfiles!(), { defaultProfileId: "", profiles: [] });
});

test("#2938: Pony and Pony (AutismMix) follow the Engine's Danbooru profile, and their score tags open every picture's prompt", async () => {
  const engine = (profiles: unknown[]) =>
    createImageClient({
      baseUrl: "http://127.0.0.1:7860",
      fetch: (async (url: string | URL) => {
        const path = String(url).replace("http://127.0.0.1:7860", "");
        if (path === "/api/app-settings/ui")
          return Response.json({ value: JSON.stringify({ imageStyleProfiles: { defaultProfileId: "", profiles } }) });
        if (path === "/api/connections")
          return Response.json([{ id: "nai", model: "nai-diffusion-5-full", imageService: "novelai" }]);
        return new Response("{}", { status: 404 });
      }) as typeof globalThis.fetch,
    });
  const danbooru = {
    id: "danbooru",
    name: "Danbooru / Illustrious",
    promptMode: "danbooru",
    positiveTags: "masterpiece",
  };
  const images = engine([{ id: "natural", name: "Natural", promptMode: "natural" }, danbooru, { id: "anime" }]);
  const listed = await images.styleProfiles!();
  assert.deepEqual(
    listed.profiles.map((profile) => profile.id),
    ["natural", "danbooru", "pony", "pony-autismmix", "anime"],
  );
  assert.equal(listed.defaultProfileId, "natural", "never a Pony style");
  // A profile the player already has under the same id wins, and with no Engine profiles nothing is added.
  const mine = { id: "pony", name: "My Pony", promptMode: "danbooru", positiveTags: "score_9, anime" };
  assert.deepEqual(
    (await engine([danbooru, mine]).styleProfiles!()).profiles.map((profile) => profile.name),
    ["Danbooru / Illustrious", "Pony (AutismMix)", "My Pony"],
  );
  assert.deepEqual((await engine([]).styleProfiles!()).profiles, []);
  assert.deepEqual(await engine([]).styleProfile("pony"), { styleText: "", positiveTags: "", negativeTags: "" });

  const pony = await images.styleProfile("pony");
  assert.deepEqual(pony, {
    styleText: "",
    positiveTags: "",
    negativeTags:
      "score_5, score_4, score_3, score_2, score_1, worst quality, low quality, lowres, bad composition, bad anatomy, bad hands, extra digits, fewer digits, text, watermark, logo, signature",
    tagged: true,
    lead: "score_9, score_8_up, score_7_up, masterpiece, best quality, absurdres",
  });
  const autismMix = await images.styleProfile("pony-autismmix");
  assert.equal(autismMix.lead, "score_9, score_8_up, score_7_up");
  assert.equal(autismMix.negativeTags, "text, watermark, logo, signature");
  assert.equal((await images.styleProfile("danbooru")).lead, undefined, "another tag profile's tags still end it");

  // The score tags lead every kind of picture, ahead of the player's own Image style, once each.
  const world = normalizeWorld({ images: { connectionId: "c1", rating: "sfw" } });
  const kai = {
    name: "Kai",
    identityLine: "tall man, green eyes",
    outfitLine: "navy coat",
    presentation: "man" as const,
  };
  const unit = {
    ...normalizeUnit({}),
    ...kai,
    bible: bible({ look: { identityLine: "tall man", outfitLine: "navy coat", presentation: "man" } }),
  };
  for (const [id, profile] of [
    ["pony", pony],
    ["pony-autismmix", autismMix],
  ] as const) {
    const style = await worldStyle(images, { styleProfileId: id, style: "watercolor", connectionId: "c1" });
    const cg = cgPrompt({ brief: "They share an umbrella.", people: [kai], world, style, use: "cg" });
    const pictures = {
      look: lookPrompt({ ...kai, world, style, matte: true }).prompt,
      cg: cg.prompt,
      place: placePrompt({ name: "Pier", tags: "harbour pier, night", world, style }).prompt,
      sticker: stickerPrompt({ ...kai, world, style, look: "smiling" }).prompt,
      kitten: kittenPrompt({ ...kai, world, style }).prompt,
      figurine: figurinePrompt({ ...kai, world, style }).prompt,
      face: expressionPrompt({ unit, base: "/kai.png", face: "tender", world, style }).prompt,
    };
    for (const [what, prompt] of Object.entries(pictures)) {
      assert.ok(prompt.startsWith(`${profile.lead}, watercolor, `), `${id} ${what}: ${prompt}`);
      assert.equal(prompt.split("score_9").length, 2, `${id} ${what}: ${prompt}`);
    }
    if (id === "pony") assert.ok(cg.negativePrompt.includes("score_5, score_4, score_3, score_2, score_1"));
    else assert.doesNotMatch(cg.negativePrompt, /quality|lowres|score_/u, cg.negativePrompt);
  }
  // On NovelAI its people counts lead, and the score tags go with the profile's other tags.
  const nai = await worldStyle(images, { styleProfileId: "pony", connectionId: "nai" }, "scene");
  assert.equal(nai.lead, "");
  assert.equal(nai.positiveTags, `${pony.lead}, ${NOVELAI_QUALITY}`);
});

test("on an Android app install every loopback request to the Engine carries its local secret (#2357)", async () => {
  // The Engine there refuses the device's own requests without it, so style profiles and portraits failed with 401.
  const secret = "c3".repeat(32);
  const saved = process.env.MARINARA_ANDROID_SECRET;
  process.env.MARINARA_ANDROID_SECRET = secret;
  try {
    const seen: Array<{ path: string; headers: Record<string, string>; body: unknown }> = [];
    const fetch = (async (url: string | URL, init?: RequestInit) => {
      const path = String(url).replace("http://127.0.0.1:7860", "");
      seen.push({ path, headers: { ...(init?.headers as Record<string, string>) }, body: init?.body });
      if (path === "/api/app-settings/ui") return Response.json({ value: {} });
      if (path === "/api/characters/avatar-generation")
        return Response.json({ image: `data:image/png;base64,${PNG}`, prompt: "portrait" });
      if (path === "/api/global-gallery/upload") return Response.json({ id: "g1", url: "/api/global-gallery/file/g1" });
      if (path === "/api/sprites/cleanup/status") return Response.json({ cleanupRevision: 2 });
      if (path === "/original.png")
        return new Response(Buffer.from(PNG, "base64"), { headers: { "content-type": "image/png" } });
      if (path === "/api/sprites/cleanup")
        return Response.json({ cells: [{ base64: lookPng(true).toString("base64") }] });
      return Response.json({}, { status: path.startsWith("/api/global-gallery/") ? 200 : 404 });
    }) as typeof globalThis.fetch;
    const images = createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch });
    await images.styleProfiles!();
    await images.generatePortrait({ connectionId: "c1", name: "Kai", prompt: "portrait", width: 832, height: 1216 });
    await images.deleteGalleryImage("g1");
    const cutouts = createCutoutClient({ baseUrl: "http://127.0.0.1:7860", fetch });
    await cutouts.cutOut("/original.png");
    await cutouts.deleteGalleryImage("g2");
    assert.deepEqual(
      seen.map(({ path }) => path),
      [
        "/api/app-settings/ui",
        "/api/characters/avatar-generation",
        "/api/global-gallery/upload",
        "/api/global-gallery/g1",
        "/api/sprites/cleanup/status",
        "/original.png",
        "/api/sprites/cleanup",
        "/api/global-gallery/upload",
        "/api/global-gallery/g2",
      ],
    );
    for (const { path, headers } of seen) assert.equal(headers["x-marinara-android-secret"], secret, path);
    // The caller's own headers stay, and an upload sets no content type, so fetch still writes the multipart boundary.
    assert.equal(seen[1]!.headers["Content-Type"], "application/json");
    for (const upload of seen.filter(({ path }) => path === "/api/global-gallery/upload")) {
      assert.ok(upload.body instanceof FormData);
      assert.deepEqual(Object.keys(upload.headers), ["x-marinara-android-secret"]);
    }
    // Another address never gets it.
    const elsewhere: unknown[] = [];
    await createImageClient({
      baseUrl: "http://192.168.1.20:7860",
      fetch: (async (_url: string | URL, init?: RequestInit) => {
        elsewhere.push(init?.headers);
        return Response.json({ value: {} });
      }) as typeof globalThis.fetch,
    }).styleProfiles!();
    assert.deepEqual(elsewhere, [undefined]);
  } finally {
    if (saved === undefined) delete process.env.MARINARA_ANDROID_SECRET;
    else process.env.MARINARA_ANDROID_SECRET = saved;
  }
});

test("a paid image that never answers ends at its deadline, frees its connection's queue, and its late image is deleted", async () => {
  // A key image said "Painting this moment" for 30 minutes. One call that never answers held the connection's queue,
  // so every paint behind it waited too.
  let answer: (value: { id: string }) => void = () => undefined;
  const hung = new Promise<{ id: string }>((resolve) => (answer = resolve));
  const late: string[] = [];
  const first = paintSlot("conn-deadline", () =>
    withDeadline(
      () => hung,
      30,
      "The image service",
      (image) => late.push(image.id),
    ),
  );
  const second = paintSlot("conn-deadline", async () => "painted");
  await assert.rejects(first, /The image service took longer than/);
  assert.equal(await second, "painted", "the next paint on the connection runs");
  answer({ id: "g-late" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(late, ["g-late"], "the image that came after the deadline goes to onLate, to be deleted");
  // An answer in time is returned as is, and nothing is called late.
  assert.equal(
    await withDeadline(
      async () => "ok",
      1_000,
      "x",
      () => assert.fail("not late"),
    ),
    "ok",
  );
});

test("a repaint keeps the picture it paints over on screen, keeps it again if it fails, and moves the Album with it", async () => {
  let fail = false;
  let held: Promise<void> = Promise.resolve();
  const t = await sceneWorld("r-m2bart10-jjjjjj", {
    runKey: "r-m2bart10-jjjjjj",
    before: async (call) => {
      if (fail && call.method === "generateBannerArt") throw new Error("provider down");
      if (call.method === "generateBannerArt") await held;
    },
    // Deleting answers as the Engine does: a picture a stored document still holds is refused (409), as on a real run.
    engineDeletes: true,
  });
  await t.write(1, { cg: CG });
  const painted = (await readStoredBeat(t.store, t.runId, 1))!;
  const first = painted.cg!.art!;
  assert.equal(first.state, "ready");
  // Shown and read through, so the Album keeps it: a repaint must move the entry, not orphan it.
  await saveBeat(t.store, t.runId, { ...painted, readThrough: CG.at });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (current) => ({
    ...current,
    chapters: { ...current.chapters, [KEY]: { ...current.chapters[KEY], beatsRead: 1 } },
  }));
  assert.equal((await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 })).status, 200);
  assert.deepEqual(
    (await t.state()).album.cgs.map(({ url, ref }) => ({ url, ref })),
    [{ url: first.url, ref: first.ref }],
  );

  // While the repaint runs, the record still shows the picture it painted over, so nothing goes blank.
  let release: () => void = () => undefined;
  held = new Promise<void>((resolve) => (release = resolve));
  const repaint = t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await until(
    async () => (await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state === "pending",
    "the repaint marks its record pending",
  );
  const during = (await readStoredBeat(t.store, t.runId, 1))!.cg!.art!;
  assert.deepEqual([during.state, during.url, during.ref], ["pending", first.url, first.ref], "the old picture stays");
  release();
  const done = await repaint;
  held = Promise.resolve();
  assert.equal(done.body.art.state, "ready");
  assert.notEqual(done.body.art.ref, first.ref);
  assert.deepEqual(t.deleted, [first.ref!.slice("global-gallery:".length)], "the replaced image leaves the gallery");
  // The Album follows the beat to the new picture rather than holding the one it replaced.
  assert.deepEqual(
    (await t.state()).album.cgs.map(({ url, ref }) => ({ url, ref })),
    [{ url: done.body.art.url, ref: done.body.art.ref }],
  );

  // A repaint that fails keeps the picture it painted over, beside its error; the record reads failed, never blank.
  fail = true;
  const failed = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(failed.body.art.state, "failed");
  assert.match(failed.body.art.error ?? "", /provider down/);
  assert.deepEqual([failed.body.art.url, failed.body.art.ref], [done.body.art.url, done.body.art.ref]);
  assert.equal(t.paid.length, 4, "the failed repaint was paid for once and is not retried by itself");
});

test("backgrounds and scene art paint on their own connections when chosen; Settings sets and clears them", async () => {
  const runKey = "r-imgkinds-aaaaaa";
  const t = await sceneWorld(runKey, {
    runKey,
    images: { backgroundConnectionId: "conn-bg", sceneConnectionId: "conn-scene" },
  });
  await t.write(1, { cg: CG });
  await until(() => t.paid.length === 2, "the place and the CG painted");
  const cg = t.paid.find((paid) => paid.method === "generateBannerArt");
  const place = t.paid.find((paid) => paid.method !== "generateBannerArt");
  assert.equal(place?.request.connectionId, "conn-bg");
  assert.equal(cg?.request.connectionId, "conn-scene");

  // A repaint tap follows the choice made now; "" goes back to the image connection.
  const settings = routesOf(registerRunRoutes, t.deps, runKey);
  const saved = await settings("POST", "/runs/:run/settings", { images: { sceneConnectionId: "" } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const images = (await t.world()).images;
  assert.equal(images.sceneConnectionId, undefined);
  assert.equal(images.backgroundConnectionId, "conn-bg", "the other choice stays");
  const repaint = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(repaint.status, 200, JSON.stringify(repaint.body));
  assert.equal(t.paid.at(-1)?.request.connectionId, "conn-image");
  // Without the image connection nothing is painted, whatever the other two say.
  await setImages(t.store, t.runId, { connectionId: null });
  const none = await t.call("POST", "/runs/:run/art/place", { place: "The Lamp Room" });
  assert.equal(none.status, 503, JSON.stringify(none.body));
});

test("#2923: a key image painted explicit paints on the Explicit pictures connection; every other one on Scene art", async () => {
  const runKey = "r-explicitart-aaaaaa";
  const t = await sceneWorld(runKey, {
    runKey,
    images: { sceneConnectionId: "conn-scene", explicitConnectionId: "conn-explicit", rating: "explicit" },
  });
  const heat = (value: "explicit" | "fade") =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      content: { ...world.content, heat: value },
    }));
  await heat("explicit");
  await t.write(1, { cg: { ...CG, explicit: true } });
  await until(() => t.paid.length === 2, "the place and the CG painted");
  const cgs = () =>
    t.paid.filter((paid) => paid.method === "generateBannerArt").map((paid) => paid.request.connectionId);
  assert.deepEqual(cgs(), ["conn-explicit"]);
  assert.match(t.paid.at(-1)!.request.prompt, /nsfw, explicit, uncensored|explicit adult scene/u);

  const repaint = async () => {
    const result = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.art.state, "ready");
  };
  // Below Explicit Heat or the Explicit rating it is not painted explicit, so Scene art paints it.
  await heat("fade");
  await repaint();
  await heat("explicit");
  await setImages(t.store, t.runId, { rating: "suggestive" });
  await repaint();
  // Painted explicit again, but with no Explicit pictures connection chosen: Scene art too.
  await setImages(t.store, t.runId, { rating: "explicit", explicitConnectionId: undefined });
  await repaint();
  await setImages(t.store, t.runId, { explicitConnectionId: "conn-explicit" });
  await repaint();
  // A key image its writer did not mark explicit stays on Scene art.
  const stored = (await readStoredBeat(t.store, t.runId, 1))!;
  const { explicit: _explicit, ...plain } = stored.cg!;
  await saveBeat(t.store, t.runId, { ...stored, cg: plain });
  await repaint();
  assert.deepEqual(cgs(), ["conn-explicit", "conn-scene", "conn-scene", "conn-scene", "conn-explicit", "conn-scene"]);

  // Settings → Images & videos sets it, and "" goes back to Scene art's, keeping the others.
  const settings = routesOf(registerRunRoutes, t.deps, runKey);
  for (const [sent, kept] of [
    ["conn-other", "conn-other"],
    ["", undefined],
  ] as const) {
    const saved = await settings("POST", "/runs/:run/settings", { images: { explicitConnectionId: sent } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const images = (await t.world()).images;
    assert.deepEqual([images.explicitConnectionId, images.sceneConnectionId], [kept, "conn-scene"]);
  }
});

/** An explicit-Heat world with Explicit pictures on conn-explicit and Scene art on conn-scene (#2923). */
async function explicitWorld(runKey: string, options: Partial<Parameters<typeof artWorld>[0]> = {}) {
  const t = await sceneWorld(runKey, {
    ...options,
    runKey,
    images: {
      sceneConnectionId: "conn-scene",
      explicitConnectionId: "conn-explicit",
      rating: "explicit",
      ...options.images,
    },
  });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: { ...world.content, heat: "explicit" },
  }));
  return t;
}

test("#2923: a failed key image names the connection its paid call went to, whatever the settings say later", async () => {
  let refuse = true;
  const t = await explicitWorld("r-explicitfail-aaaaaa", {
    before: (call) => {
      if (refuse && call.method === "generateBannerArt") throw new Error("the image service refused it");
    },
  });
  await t.write(1, { cg: { ...CG, explicit: true } });
  const stored = async () => (await readStoredBeat(t.store, t.runId, 1))!.cg!.art!;
  await until(async () => (await stored()).state === "failed", "the CG failed");
  assert.equal((await stored()).connection, "explicit");
  // The player goes back to Scene art: the failure still names the connection that was tried.
  await setImages(t.store, t.runId, { explicitConnectionId: undefined });
  assert.equal((await stored()).connection, "explicit");
  const retry = () => t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  const failed = await retry();
  assert.deepEqual([failed.body.art.state, failed.body.art.connection], ["failed", "scene"]);
  // Retry still paints it, and the painted record names no connection.
  refuse = false;
  const painted = await retry();
  assert.deepEqual([painted.body.art.state, painted.body.art.connection], ["ready", undefined]);
  assert.deepEqual(
    t.paid.filter((paid) => paid.method === "generateBannerArt").map((paid) => paid.request.connectionId),
    ["conn-explicit", "conn-scene", "conn-scene"],
  );
});

test("#2923: a key image whose connection changes after its last check pays for nothing and reads stopped", async () => {
  const t = await explicitWorld("r-explicitrace-aaaaaa", { images: { ask: true } });
  await t.write(1, { cg: { ...CG, explicit: true } });
  assert.equal(t.paid.length, 0, "Ask before painting holds it");
  // The tap's paint is checked twice (before and after its prompt is written). Right after the second check reads the
  // run, the player picks another Explicit pictures connection, before the paid call builds its prompt.
  let checks = 0;
  let worldReads = 0;
  const store = {
    ...t.store,
    readDoc: async (...args: Parameters<typeof t.store.readDoc>) => {
      if (checks === 2 && args[0] === worldId(t.runId) && ++worldReads === 2) {
        await setImages(t.store, t.runId, { explicitConnectionId: "conn-other" });
      }
      return t.store.readDoc(...args);
    },
  } as typeof t.store;
  const art = await paintCgNow({ ...t.deps, store }, t.runId, KEY, 1, {
    debugMode: false,
    active: () => (checks++, true),
  });
  assert.ok(worldReads >= 2, "the setting changed after the last check");
  assert.equal(art?.state, "stopped");
  assert.equal(t.paid.length, 0, "a prompt built for one connection is never sent to another");
  // Retry paints it on the connection chosen now.
  const retried = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(retried.body.art.state, "ready");
  assert.deepEqual(
    t.paid.map((paid) => paid.request.connectionId),
    ["conn-other"],
  );
});

test("a NovelAI connection paints in NovelAI's style, with one reference that the prompt dresses (#2465)", async () => {
  // The Engine's rule: a named service decides, else a NovelAI model or address.
  assert.equal(paintsWithNovelAi({ imageService: "novelai", model: "nai-diffusion-5-full" }), true);
  assert.equal(paintsWithNovelAi({ model: "nai-diffusion-5", baseUrl: "" }), true);
  assert.equal(paintsWithNovelAi({ model: "custom", baseUrl: "https://image.novelai.net" }), true);
  assert.equal(paintsWithNovelAi({ imageService: "openai", model: "nai-diffusion-5" }), false);
  assert.equal(paintsWithNovelAi({ model: "gpt-image-1", baseUrl: "https://api.openai.com/v1" }), false);

  const connections = [
    { id: "conn-gpt", provider: "image_generation", model: "gpt-image-1", baseUrl: "https://api.openai.com/v1" },
    { id: "conn-nai", provider: "image_generation", model: "nai-diffusion-5-full", imageService: "novelai" },
  ];
  const bodies: Array<Record<string, unknown>> = [];
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    if (path === "/api/connections") return Response.json(connections);
    if (path === "/api/app-settings/ui") return Response.json({ value: {} });
    if (path === "/api/characters/avatar-generation") {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ image: "data:image/png;base64,iVBORw0KGgo=", prompt: "p" });
    }
    return new Response("{}", { status: 404 });
  }) as typeof globalThis.fetch;
  const images = createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch });
  const settings = { connectionId: "conn-gpt", sceneConnectionId: "conn-nai" };

  const background = await worldStyle(images, settings, "background");
  assert.equal(background.novelai, undefined, "GPT paints the places as the profile says");
  const scene = await worldStyle(images, settings, "scene");
  assert.equal(scene.tagged, true);
  assert.equal(scene.novelai, true);
  assert.match(scene.positiveTags, new RegExp(`${NOVELAI_QUALITY}$`, "u"));
  assert.ok(scene.negativeTags.startsWith(NOVELAI_NEGATIVE) && scene.negativeTags.includes("mismatched pupils"));

  const world = normalizeWorld({ images: { connectionId: "conn-gpt", rating: "sfw" } });
  const people = [
    { name: "Kai", identityLine: "tall", outfitLine: "coat", presentation: "man" as const },
    { name: "Ines", identityLine: "short", outfitLine: "oilskin", presentation: "woman" as const },
  ];
  const cg = cgPrompt({ brief: "They share an umbrella.", people, world, style: scene, use: "cg" });
  assert.ok(cg.prompt.startsWith("1girl, 1boy, "), cg.prompt);
  assert.ok(cg.prompt.endsWith(NOVELAI_QUALITY), cg.prompt);
  // An explicit key image is drawn uncensored.
  const adult = normalizeWorld({
    content: { heat: "explicit" },
    images: { connectionId: "conn-gpt", rating: "explicit" },
  });
  const sex = cgPrompt({
    brief: "Naked in the lamp room.",
    people,
    world: adult,
    style: scene,
    use: "cg",
    explicit: true,
  });
  assert.match(sex.prompt, /nsfw, explicit, uncensored/u, sex.prompt);
  assert.match(sex.negativePrompt, /mosaic censoring, bar censor/u);
  const place = placePrompt({ name: "Pier", tags: "harbour pier, night", world, style: scene });
  // #2467: no "background dataset", which would replace the player's Image style with NovelAI's scenery style.
  assert.ok(!place.prompt.includes("background dataset"), place.prompt);

  const request = { name: "Kai", prompt: "p", negativePrompt: "n", width: 1216, height: 832, debugMode: false };
  const refs = ["/a.png", "/b.png", "/c.png"];
  await images.generateImage({ ...request, connectionId: "conn-nai", referenceImages: refs });
  await images.generateImage({ ...request, connectionId: "conn-gpt", referenceImages: refs });
  assert.deepEqual(bodies[0]!.referenceImages, ["/a.png"], "NovelAI gets the focus alone");
  assert.equal(bodies[0]!.preferReferenceOutfit, false, "and the prompt dresses them");
  assert.deepEqual(bodies[1]!.referenceImages, refs);
  assert.equal("preferReferenceOutfit" in bodies[1]!, false);
});

test("#2654: NovelAI V5 with Transparent backgrounds paints cut-out pictures see-through instead of on a chroma matte", async () => {
  // The Engine's rule for its own sprites: NovelAI V5 on NovelAI's host, unless the Model says Not supported.
  const native = { imageService: "novelai", model: "nai-diffusion-5-full", baseUrl: "https://image.novelai.net" };
  assert.equal(drawsAlphaFromTags(native), true, "Automatic");
  assert.equal(drawsAlphaFromTags({ ...native, imageTransparency: "supported" }), true);
  assert.equal(drawsAlphaFromTags({ ...native, model: "nai-diffusion-5-curated" }), true);
  assert.equal(drawsAlphaFromTags({ ...native, imageTransparency: "unsupported" }), false, "the player said no");
  assert.equal(drawsAlphaFromTags({ ...native, model: "nai-diffusion-4-5-full" }), false, "V4.5 has no alpha tags");
  assert.equal(drawsAlphaFromTags({ ...native, baseUrl: "https://nai-proxy.example.com" }), false, "a proxy");
  // GPT Image draws alpha only when asked through the API, which the avatar route never does.
  const gpt = { model: "gpt-image-1", baseUrl: "https://api.openai.com/v1", imageTransparency: "supported" };
  assert.equal(drawsAlphaFromTags(gpt), false);

  const connections = [
    { id: "conn-nai", provider: "image_generation", ...native },
    { id: "conn-off", provider: "image_generation", ...native, imageTransparency: "unsupported" },
    { id: "conn-gpt", provider: "image_generation", ...gpt },
  ];
  const fetch = (async (url: string | URL) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    if (path === "/api/connections") return Response.json(connections);
    if (path === "/api/app-settings/ui") return Response.json({ value: {} });
    return new Response("{}", { status: 404 });
  }) as typeof globalThis.fetch;
  const images = createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch });
  const art = await worldStyle(images, { connectionId: "conn-nai" });
  assert.equal(art.transparent, true);
  // Places and scene art are never cut out, so they stay as they were.
  assert.equal((await worldStyle(images, { connectionId: "conn-nai" }, "scene")).transparent, undefined);
  assert.equal((await worldStyle(images, { connectionId: "conn-nai" }, "background")).transparent, undefined);
  assert.equal((await worldStyle(images, { connectionId: "conn-off" })).transparent, undefined);
  assert.equal((await worldStyle(images, { connectionId: "conn-gpt" })).transparent, undefined);

  const world = normalizeWorld({ images: { connectionId: "conn-nai", rating: "sfw" } });
  const kai = {
    name: "Kai",
    identityLine: "tall man, green eyes",
    outfitLine: "navy coat",
    presentation: "man" as const,
  };
  const unit = {
    ...normalizeUnit({}),
    ...kai,
    bible: bible({ look: { identityLine: "tall man", outfitLine: "navy coat", presentation: "man" } }),
  };
  const opaque = { ...art, transparent: undefined };
  const pictures = (style: typeof art) => ({
    look: lookPrompt({ ...kai, world, style, matte: true }).prompt,
    sticker: stickerPrompt({ ...kai, world, style, look: "smiling" }).prompt,
    kitten: kittenPrompt({ ...kai, world, style }).prompt,
    figurine: figurinePrompt({ ...kai, world, style }).prompt,
    face: expressionPrompt({ unit, base: "/kai.png", face: "tender", world, style }).prompt,
  });
  for (const [what, prompt] of Object.entries(pictures(art))) {
    assert.ok(prompt.includes(NOVELAI_SEE_THROUGH), `${what}: ${prompt}`);
    assert.doesNotMatch(prompt, /chroma|same background/u, what);
  }
  // A connection that draws no alpha keeps the matte the cut-out keys out, and a face keeps its look's backdrop.
  const { face, ...cutOut } = pictures(opaque);
  for (const [what, prompt] of Object.entries(cutOut)) {
    assert.match(prompt, /plain flat solid chroma magenta #FF00FF background/u, what);
    assert.ok(!prompt.includes(NOVELAI_SEE_THROUGH), what);
  }
  assert.match(face, /same background/u);
  // A reviewed face prompt kept for a retry loses its old backdrop too, and keeps the rest of its words.
  const retried = expressionPrompt({
    unit,
    base: "/kai.png",
    face: "tender",
    world,
    style: art,
    edited: { prompt: "kai, gentle smile, same background, soft light" },
  }).prompt;
  assert.ok(retried.startsWith("kai, gentle smile, soft light, "), retried);
  assert.ok(retried.includes(NOVELAI_SEE_THROUGH), retried);
  assert.doesNotMatch(retried, /same background/u);
});

test("0.47.2: on NovelAI a key image of two people sends both their references, and a clothed one names nudity as tags", async () => {
  const t = await sceneWorld("r-naitwins-aaaaaa");
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    cardId: "card-kai",
    identityLine: "tall man, grey hair",
    outfitLine: "keeper's coat",
    bible: bible({ look: { identityLine: "", outfitLine: "", presentation: "man" } }),
  }));
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    look: { identityLine: "short dark hair", outfitLine: "oilskin", presentation: "woman" },
  }));
  // Explicit Heat and the Explicit rating: a key image may be explicit, but this supper's brief is not.
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: { ...world.content, heat: "explicit" },
    images: { ...world.images, rating: "explicit" },
  }));
  const bodies: Array<Record<string, any>> = [];
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("http://127.0.0.1:7860", "");
    if (path === "/api/connections") {
      return json([{ id: "conn-image", provider: "image_generation", model: "nai-diffusion-5-full" }]);
    }
    if (path === "/api/characters/card-kai") return json({ avatarPath: "/api/avatars/file/kai.png" });
    if (path === "/api/characters/personas/persona-ines") return json({ avatarPath: "/api/avatars/file/ines.png" });
    if (path.startsWith("/api/avatars/file/") || path.startsWith("/api/global-gallery/file/")) {
      return new Response(Buffer.from(path), { headers: { "content-type": "image/png" } });
    }
    if (path === "/api/app-settings/ui") return json({ value: {} });
    if (path === "/api/characters/avatar-generation") {
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      return json({ image: `data:image/png;base64,${PNG}`, prompt: body.promptOverrides[0].prompt });
    }
    if (path === "/api/global-gallery/upload") return json({ id: "cg1", url: "/api/global-gallery/file/cg1.png" });
    return new Response(JSON.stringify({ error: "no" }), { status: 404 });
  }) as typeof globalThis.fetch;
  const deps = { ...t.deps, images: createImageClient({ baseUrl: "http://127.0.0.1:7860", fetch }) };
  const paint = async (i: number, cast: string[]) => {
    const written = await saveBeat(
      t.store,
      t.runId,
      beat(i, { cg: { at: 0, brief: "Supper at his table.", cast }, places: [] }),
    );
    await queueScenePaints(deps, t.runId, written, { debugMode: false });
    assert.equal((await readStoredBeat(t.store, t.runId, i))?.cg?.art?.state, "ready");
    return bodies.at(-1)!;
  };

  // With his reference alone, NovelAI drew both with his face and hair; V5 tells several apart.
  const both = await paint(1, ["Kai", "Ines"]);
  assert.equal(both.referenceImages.length, 2, "two people: a reference each");
  assert.deepEqual(
    both.referenceImages.map((image: string) => Buffer.from(image.split(",")[1]!, "base64").toString()),
    ["/api/avatars/file/kai.png", "/api/avatars/file/ines.png"],
  );
  assert.equal(both.preferReferenceOutfit, false, "the prompt dresses them");
  const { prompt, negativePrompt } = both.promptOverrides[0];
  assert.ok(prompt.startsWith("1girl, 1boy, The moment: "), prompt);
  // The prompt's writer draws each of them from their look, which it is given whole.
  const writer = cgWriterCalls(t.calls).at(-1)!;
  assert.match(writer.user, /^Kai: tall man, grey hair; keeper's coat$/m);
  assert.match(writer.user, /^Ines: short dark hair; oilskin$/m);
  assert.doesNotMatch(prompt, /nsfw|explicit|uncensored/u, "a clothed brief asks for nothing explicit");
  // Tag models skip "nudity"; the tags reach them (a NovelAI supper came out topless).
  assert.match(negativePrompt, /nudity, explicit sexual activity, nude, topless, nipples, sex/u);

  // One person: their reference alone, which the prompt dresses.
  const alone = await paint(2, ["Kai"]);
  assert.equal(alone.referenceImages.length, 1);
  assert.equal(alone.preferReferenceOutfit, false);

  // Only the people's pictures go: a worn outfit or a place after them would be read as someone else.
  const request = { name: "Kai", prompt: "p", negativePrompt: "n", width: 1216, height: 832, debugMode: false };
  await deps.images.generateImage({
    ...request,
    connectionId: "conn-image",
    referenceImages: ["/kai.png", "/ines.png", "/place.png"],
    characters: 2,
  });
  assert.deepEqual(bodies.at(-1)!.referenceImages, ["/kai.png", "/ines.png"]);
  // Nobody pictured (a photo of two with no picture of either): the place is never sent as a person.
  await deps.images.generateImage({
    ...request,
    connectionId: "conn-image",
    referenceImages: ["/place.png"],
    characters: 0,
  });
  assert.equal(bodies.at(-1)!.referenceImages, undefined);
  assert.equal("preferReferenceOutfit" in bodies.at(-1)!, false);

  // Someone with no picture at all counts as nobody, so the worn outfit added after Kai's face never takes their slot.
  await deps.images.generateBannerArt({
    ...request,
    connectionId: "conn-image",
    units: [
      {
        kind: "character",
        cardId: "card-kai",
        outfits: [{ id: "coat", url: "/api/global-gallery/file/kai-coat.png" }],
        wornOutfit: "coat",
        who: "Kai",
      },
      { kind: "character", personaId: "persona-nobody", who: "Ines" },
    ] as never,
  });
  const sent = bodies
    .at(-1)!
    .referenceImages.map((image: string) => Buffer.from(image.split(",")[1]!, "base64").toString());
  assert.deepEqual(sent, ["/api/avatars/file/kai.png"]);
});

test("#2719: on NovelAI V4+ a keepsake, a memento and a photo send each person in their own caption, as a key image does", async () => {
  // The writer gives each person in the frame their own part, negative and place, as it does for a story key image.
  const t = await artWorld({
    runKey: "r-naicaps-aaaaaa",
    cgPromptReply: (marked, messages) => {
      const user = messages.at(-1)!.content;
      const names = user
        .slice(0, user.indexOf("\n\n"))
        .split("\n")
        .slice(1)
        .map((line) => line.split(":")[0]!);
      return JSON.stringify({
        prompt: `The moment: ${marked}`,
        characters: names.map((name, index) => ({
          name,
          prompt: `${name.toUpperCase()}-POSE`,
          negativePrompt: `NOT-${name.toUpperCase()}`,
          position: { x: index ? 0.7 : 0.3, y: 0.5 },
        })),
      });
    },
  });
  // A NovelAI V5 connection that takes a caption per person, as the Engine's prompt-writer route reports it.
  t.images.novelAi = async () => true;
  t.images.promptWriter = async () => ({ illustration: null, captions: 6, instructions: "" });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    identityLine: "KAI-HAIR",
    outfitLine: "KAI-COAT",
    portrait: "/api/global-gallery/file/kai.png",
    bible: { ...unit.bible!, look: { ...unit.bible!.look, presentation: "man" } },
  }));
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    look: { identityLine: "INES-HAIR", outfitLine: "INES-DRESS", presentation: "woman" },
    portrait: "/api/global-gallery/file/ines.png",
  }));
  await seedFriend(t, { identityLine: "KAVEH-HAIR", outfitLine: "KAVEH-COAT" });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: { "the-quay": { name: "The Quay", tags: "harbour quay", art: { state: "ready", at, url: "/api/q.png" } } },
  }));
  // A finished date and a hangout read to its end, each with its picture's brief.
  const chapter = (key: string, changes: object) =>
    t.store.mutateDoc(runDocTarget("chapter", chapterId(t.runId, key)), normalizeChapter, () => ({
      key,
      title: key,
      tags: [],
      summary: "",
      nodes: [{ i: 0, kind: "beat" as const, guide: "Node 0.", cast: [KAI] }],
      ledger: { relationship: [], conflict: [], offscreen: [] },
      plannedAt: at,
      connectionId: "conn-text",
      ...changes,
    }));
  await chapter("date-1", {
    kind: "date",
    li: KAI,
    lead: KAI,
    date: {
      li: KAI,
      place: "aquarium",
      placeName: "The Aquarium",
      herLook: "base",
      hisLook: "base",
      goesWrong: false,
      makeItRight: null,
      keepsake: { brief: "KEEPSAKE-BRIEF" },
    },
  });
  await chapter("story-hangout-1", {
    kind: "story",
    lead: KAVEH,
    friendStory: { kind: "hangout", friends: [KAVEH], memento: { brief: "MEMENTO-BRIEF" } },
  });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    chapters: {
      ...state.chapters,
      "date-1": { beatsRead: 1, completed: at, applied: ["1/finish"] },
      "story-hangout-1": { beatsRead: 1, completed: at, applied: [] },
    },
  }));
  const deps = { ...t.deps, art: { active: () => true } } as never;

  assert.equal((await paintKeepsake(deps, t.runId, "date-1", { debugMode: false })).state, "ready");
  assert.equal((await paintMemento(deps, t.runId, "story-hangout-1", { debugMode: false })).state, "ready");
  const pick = { expression: "smile", pose: "peace" } as const;
  const setup = { li: KAI, place: "the-quay", hisLook: BASE_LOOK, herLook: BASE_LOOK, his: pick, her: pick };
  const photo = await takePhoto(deps, t.runId, { id: "ph-0000000000001-aaaaaaaa", ...setup }, { debugMode: false });
  assert.equal(photo.art.state, "ready");

  const sent = t.paid.map((call) => call.request);
  assert.deepEqual(
    sent.map((request) => request.characterPrompts?.map((caption) => caption.name)),
    [
      ["Kai", "Ines"],
      ["Kaveh", "Ines"],
      ["Kai", "Ines"],
    ],
    "the keepsake, the memento, then the photo",
  );
  for (const request of sent) {
    const [him, her] = request.characterPrompts!;
    const first = him!.name.toUpperCase();
    // Each look in its own caption only, never in the shared prompt, where NovelAI gave one person the other's hair.
    assert.match(him!.prompt, new RegExp(`^boy, ${first}-HAIR, ${first}-COAT, ${first}-POSE`, "u"));
    assert.match(her!.prompt, /^girl, INES-HAIR, INES-DRESS, INES-POSE/u);
    assert.doesNotMatch(her!.prompt, new RegExp(first, "u"));
    assert.doesNotMatch(request.prompt, /-HAIR|-COAT|-DRESS/u);
    assert.deepEqual(
      [him!.negativePrompt, her!.negativePrompt, him!.position, her!.position],
      [`NOT-${first}`, "NOT-INES", { x: 0.3, y: 0.5 }, { x: 0.7, y: 0.5 }],
    );
  }
  // Each written as a story key image's is, with the brief (or the picks) as its moment.
  const moments = cgWriterCalls(t.calls).map((call) => call.user.split("\n").find((line) => line.startsWith(">>> ")));
  assert.deepEqual(moments.slice(0, 2), [">>> KEEPSAKE-BRIEF", ">>> MEMENTO-BRIEF"]);
  assert.match(moments[2]!, /^>>> A photo of Kai and Ines taking a picture together/u);
  assert.equal(moments.length, 3);

  // A Memory, a pair portrait or a Tarot card has no writer: on such a connection each look is still its own caption.
  const style = await worldStyle(t.images, { connectionId: "conn-image" }, "scene");
  const people = [
    { name: "Kai", identityLine: "KAI-HAIR", outfitLine: "KAI-COAT", presentation: "man" as const },
    { name: "Ines", identityLine: "INES-HAIR", outfitLine: "INES-DRESS", presentation: "woman" as const },
  ];
  const world = normalizeWorld({ images: { connectionId: "conn-image", rating: "sfw" } });
  const memory = cgPrompt({ brief: "MEMORY-BRIEF", people, world, style, use: "clothed" });
  assert.deepEqual(
    memory.characterPrompts?.map((caption) => caption.prompt),
    ["boy, KAI-HAIR, KAI-COAT", "girl, INES-HAIR, INES-DRESS"],
  );
  assert.doesNotMatch(memory.prompt, /-HAIR|-COAT|-DRESS/u);
});

test("#2719: a tap prompt is written once while nothing changes, and again on another writer connection or guide", async () => {
  const t = await artWorld({ runKey: "r-tapkey-aaaaaa" });
  let instructions = "FIRST-GUIDE";
  t.images.promptWriter = async () => ({ illustration: null, captions: 0, instructions });
  const world = (await t.store.readDoc(worldId(t.runId), normalizeWorld))!;
  const style = await worldStyle(t.images, world.images, "scene");
  const people = [{ name: "Kai", identityLine: "KAI-HAIR", outfitLine: "KAI-COAT", presentation: "man" as const }];
  const write = (at: typeof world) => writeTapPrompt(t.deps as never, t.runId, at, ["TAP-BRIEF"], people, style, false);
  const writers = () => cgWriterCalls(t.calls);

  const first = await write(world);
  assert.equal(await write(world), first, "the same picture with nothing changed takes the prompt written first");
  assert.equal(writers().length, 1);

  // Another Image prompts connection, with the same looks, lines and image connection, writes it again on that one.
  const moved = { ...world, connections: { ...world.connections, imagePrompts: "conn-prompts" } };
  await write(moved);
  assert.equal(writers().length, 2);
  assert.equal(t.calls.at(-1)!.connectionId, "conn-prompts");

  // So do other Image prompting instructions on the image connection.
  instructions = "SECOND-GUIDE";
  await write(moved);
  assert.equal(writers().length, 3);
  assert.match(writers().at(-1)!.system, /SECOND-GUIDE/u);
  await write(moved);
  assert.equal(writers().length, 3, "and then once again");
});

// ── Your cast's paints go on in the background ──

/** A cast whose looks wait for the tap, with Kai painted on a gallery look and Expressions on; `n` gates paid call n. */
async function castWorld(runKey: string, gated: number) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let failNext = false;
  const t = await artWorld({
    runKey,
    // Ask before painting: a read of the run paints nothing by itself.
    images: { ask: true, expressions: true },
    before: async (_call, n) => {
      if (n === gated) await gate;
      if (failNext) throw new Error("the image service refused it");
    },
  });
  const art = createOtomeArt(t.deps);
  const deps = { ...t.deps, art };
  const look = "/api/global-gallery/file/kai-look.png";
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: look,
    portraitRef: "global-gallery:kai-look",
    art: { state: "ready", at: "2026-10-28T09:00:00.000Z", url: look, ref: "global-gallery:kai-look" },
  }));
  const kai = async () => (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  const viewOf = async () =>
    (await routesOf(registerRunRoutes, deps, runKey)("GET", "/runs/:run")).body.view.lis.find(
      (li: { id: string }) => li.id === KAI,
    );
  return {
    ...t,
    art,
    deps,
    look,
    kai,
    viewOf,
    setup: routesOf(registerSetupRoutes, deps, runKey),
    release: () => release(),
    failNext: () => (failNext = true),
  };
}

test("Repaint answers with its pending record and paints on without the request; a second tap never pays twice", async (context) => {
  const t = await castWorld("r-bgpaint1-aaaaaa", 1);
  context.after(() => (t.release(), t.art.dispose()));
  const target = { kind: "look", owner: `li:${KAI}` };
  const started = await t.setup("POST", "/runs/:run/art/paint", { target });
  assert.deepEqual([started.status, started.body.paint.state], [200, "pending"], JSON.stringify(started.body));
  await until(() => t.paid.length === 1, "the paid portrait");
  // The request has answered; the run view shows the paint going on, and his old look stays meanwhile (#3210: as the
  // cut-out the paint sends as his likeness).
  const painting = await t.viewOf();
  assert.deepEqual([painting.art.state, painting.portrait], ["pending", `${t.look}.cut.png`]);
  const again = await t.setup("POST", "/runs/:run/art/paint", { target });
  assert.deepEqual([again.status, again.body.code], [409, "busy"]);
  assert.equal(t.paid.length, 1, "a second tap while it paints never pays");
  t.release();
  await paintSettled(t.runId, `li:${KAI}`);
  const unit = await t.kai();
  assert.equal(unit.art?.state, "ready");
  assert.equal(unit.portrait, unit.art?.url, "the new picture is in");
  const landed = await t.viewOf();
  assert.deepEqual([landed.art.state, landed.portrait], ["ready", unit.portrait]);
  assert.equal(t.paid.length, 1);
});

test("#2677: the Wardrobe offers a base look's Repaint once painted, on Your cast's routes, and keeps the old portrait", async (context) => {
  const t = await castWorld("r-wardbase-aaaaaa", 1);
  context.after(() => (t.release(), t.art.dispose()));
  const wardrobe = routesOf(registerWardrobeRoutes, t.deps, "r-wardbase-aaaaaa");
  const base = async (owner: WardrobeOwner): Promise<LookView> => {
    const view = (await wardrobe("GET", "/runs/:run/wardrobe")).body as WardrobeView;
    return (owner === "me" ? view.me : view.him[owner]!)[0]!;
  };
  const kai = await base(KAI);
  assert.deepEqual([kai.id, standardRepaint(kai, true), standardRepaint(kai, false)], [BASE_LOOK, "repaint", null]);
  assert.equal(standardRepaint(await base("me"), true), null, "no portrait yet: her first paint is Your cast's");

  // Reviewed: the prompt from Your cast's prompt route, sent back edited to its paint route.
  const prompt = await t.setup("POST", "/runs/:run/art/prompt", { target: standardLookTarget(KAI) });
  assert.equal(prompt.status, 200, JSON.stringify(prompt.body));
  const started = await t.setup("POST", "/runs/:run/art/paint", { target: standardLookTarget(KAI), ...prompt.body });
  assert.deepEqual([started.status, started.body.paint.state], [200, "pending"], JSON.stringify(started.body));
  await until(() => t.paid.length === 1, "the paid look");
  const painting = await base(KAI);
  assert.equal(painting.art?.state, "pending");
  assert.ok(painting.url?.startsWith(t.look), "his old portrait stays while it paints");
  assert.equal(standardRepaint(painting, true), null, "Painting…, with no second Repaint meanwhile");
  assert.equal((await t.viewOf()).art.state, "pending", "Your cast says it paints too");
  t.release();
  await paintSettled(t.runId, `li:${KAI}`);
  const portrait = (await t.kai()).portrait!;
  const landed = await base(KAI);
  assert.ok(portrait !== t.look && landed.url?.startsWith(portrait), "the new portrait is his base look");
  assert.equal(standardRepaint(landed, true), "repaint");

  // Me: once her portrait is there, the same Repaint paints the protagonist's look, unreviewed.
  const mine = "/api/global-gallery/file/ines-look.png";
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    portrait: mine,
    art: { state: "ready", at: "2026-10-28T09:00:00.000Z", url: mine },
  }));
  assert.equal(standardRepaint(await base("me"), true), "repaint");
  const hers = await t.setup("POST", "/runs/:run/art/paint", { target: standardLookTarget("me") });
  assert.deepEqual([hers.status, hers.body.paint.state], [200, "pending"], JSON.stringify(hers.body));
  await paintSettled(t.runId, "player");
  const me = await base("me");
  assert.ok(me.art?.state === "ready" && !me.url?.startsWith(mine), "her new portrait is her base look");

  // A repaint that does not finish keeps the portrait it had, and the card offers Repaint again with the reason.
  t.failNext();
  assert.equal((await t.setup("POST", "/runs/:run/art/paint", { target: standardLookTarget(KAI) })).status, 200);
  await paintSettled(t.runId, `li:${KAI}`);
  const failed = await base(KAI);
  assert.deepEqual([failed.art?.state, standardRepaint(failed, true)], ["failed", "retry"]);
  assert.ok(failed.url?.startsWith(portrait), "the portrait it had stays");
});

test("Repaint expressions answers pending and its faces paint on; the run view says painting, then failed or nothing", async (context) => {
  const t = await castWorld("r-bgpaint2-aaaaaa", 1);
  context.after(() => (t.release(), t.art.dispose()));
  const started = await t.setup("POST", "/runs/:run/art/expressions", { li: KAI });
  assert.deepEqual([started.status, started.body.paint.state], [200, "pending"], JSON.stringify(started.body));
  assert.deepEqual((await t.viewOf()).facesPaint?.state, "pending", "painting, from before the first face");
  await until(() => t.paid.length === 1, "the first paid face");
  // The same set asked for again joins the one painting: nothing more is paid for.
  const again = await t.setup("POST", "/runs/:run/art/expressions", { li: KAI, base: t.look });
  assert.deepEqual([again.status, again.body.paint.state], [200, "pending"]);
  t.release();
  await paintSettled(t.runId, `faces:${KAI}`);
  assert.equal(t.paid.length, FACES.length, "five faces, once");
  const landed = await t.viewOf();
  assert.equal(landed.facesPaint, undefined, "landed: nothing more to say");
  assert.deepEqual(Object.keys(landed.expressions ?? {}).sort(), [...FACES].sort());

  // A set that fails says so with its reason, and Repaint expressions paints it again.
  t.failNext();
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await paintSettled(t.runId, `faces:${KAI}`);
  const failed = await t.viewOf();
  assert.equal(failed.facesPaint?.state, "failed");
  assert.match(failed.facesPaint?.error ?? "", /refused/);
  assert.deepEqual(Object.keys(failed.expressions ?? {}).sort(), [...FACES].sort(), "the old faces stay");

  // A set a restart left pending reads as stopped.
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => {
    const record = unit.expressions[t.look] as Record<string, unknown>;
    const replacement = { state: "pending", at: "2026-10-28T09:00:00.000Z", images: {} };
    return { ...unit, expressions: { ...unit.expressions, [t.look]: { ...record, replacement } } };
  });
  assert.equal((await t.viewOf()).facesPaint?.state, "stopped");
});

test("a Repaint expressions that lands while the run is read reads pending beside the faces from before it, never stopped", async (context) => {
  const t = await castWorld("r-bgpaint4-aaaaaa", 1);
  context.after(() => (t.release(), t.art.dispose()));
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await until(() => t.paid.length === 1, "the first paid face");
  // The read's cut-out check (after its documents were read) waits until the set has landed.
  const cutouts = t.deps.cutouts!;
  let landDuringRead = true;
  cutouts.cleanupRevision = async () => {
    if (landDuringRead) {
      landDuringRead = false;
      t.release();
      await paintSettled(t.runId, `faces:${KAI}`);
    }
    return undefined;
  };
  const read = await t.viewOf();
  assert.equal(landDuringRead, false, "the set landed during the read");
  assert.deepEqual([read.facesPaint?.state, read.expressions ?? {}], ["pending", {}], "so the client reads again");
  const next = await t.viewOf();
  assert.equal(next.facesPaint, undefined);
  assert.deepEqual(Object.keys(next.expressions ?? {}).sort(), [...FACES].sort());
});

test("a Repaint expressions that lands while the run's units are read reads pending, never stopped", async (context) => {
  const t = await castWorld("r-bgpaint5-aaaaaa", 1);
  const readDoc = t.store.readDoc;
  context.after(() => ((t.store.readDoc = readDoc), t.release(), t.art.dispose()));
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await until(() => t.paid.length === 1, "the first paid face");
  // Kai's unit is read with his replacement still pending; the set lands before Mireille's read (beside it) returns.
  let kaiRead: Promise<unknown> | null = null;
  let landDuringRead = true;
  t.store.readDoc = (async (id: string, normalize: Parameters<typeof readDoc>[1]) => {
    const read = readDoc(id, normalize);
    if (id === unitId(t.runId, KAI)) kaiRead ??= read;
    if (id === unitId(t.runId, MIR) && kaiRead && landDuringRead) {
      landDuringRead = false;
      await kaiRead;
      t.release();
      await paintSettled(t.runId, `faces:${KAI}`);
    }
    return read;
  }) as typeof readDoc;
  const read = await t.viewOf();
  t.store.readDoc = readDoc;
  assert.equal(landDuringRead, false, "the set landed during the read");
  assert.deepEqual([read.facesPaint?.state, read.expressions ?? {}], ["pending", {}], "so the client reads again");
  const next = await t.viewOf();
  assert.equal(next.facesPaint, undefined);
  assert.deepEqual(Object.keys(next.expressions ?? {}).sort(), [...FACES].sort());
});

test("Repaint expressions the kit ends before it starts (the look cannot be read) reads stopped, and the next one paints", async (context) => {
  const t = await castWorld("r-bgpaint3-aaaaaa", 0);
  context.after(() => t.art.dispose());
  const read = t.images.cardAvatarImage;
  t.images.cardAvatarImage = async () => null;
  const started = await t.setup("POST", "/runs/:run/art/expressions", { li: KAI });
  assert.deepEqual([started.status, started.body.paint.state], [200, "pending"], JSON.stringify(started.body));
  await paintSettled(t.runId, `faces:${KAI}`);
  const ended = await t.viewOf();
  assert.equal(ended.facesPaint?.state, "stopped", "Your cast says it did not finish, with Repaint expressions");
  assert.deepEqual([t.paid.length, ended.expressions ?? {}], [0, {}], "nothing was paid for or filed");

  // Repaint expressions again paints the set, and the run view has nothing more to say once it lands.
  t.images.cardAvatarImage = read;
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await paintSettled(t.runId, `faces:${KAI}`);
  const landed = await t.viewOf();
  assert.deepEqual([landed.facesPaint, t.paid.length], [undefined, FACES.length]);
});

/**
 * A 7×6 RGBA PNG whose rows use all five PNG filters, with see-through, half-see-through and opaque pixels: pixel (x, y)
 * is ((40x + 7) % 256, (30y + 11) % 256, (13xy + 5) % 256) at the alpha SEE_THROUGH_ALPHA gives.
 */
const SEE_THROUGH_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAcAAAAGCAYAAAAPDoR2AAAAj0lEQVR4nGNg52b9rw/E4dysDPXcrA3LgfR5IP87N6sCI7smK4MGAy8IO0CxBxCbg8SYGOQY/jPI8QKx1AEGOXUGBjkTCwY5RyDtp8jM4sTcKMIvBcSKDiL86goi/HodIvwmMiL81gUsYJ1AIxgYpBgZGNQdGBiAOhlMgGImiiBjGYHGArGUA9TYE1Bj7wMA8Jsa+y/tqpIAAAAASUVORK5CYII=";
const SEE_THROUGH_ALPHA = (x: number, y: number) =>
  y % 2 ? [0, 0, 64, 128, 200, 255, 255][x]! : [255, 255, 0, 128, 0, 255, 32][x]!;

/** The pixels of an 8-bit RGB PNG whose rows are unfiltered, as on-matte.ts writes them; null for any other PNG. */
function rgbPixels(dataUrl: string) {
  const png = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
  if (png[24] !== 8 || png[25] !== 2) return null;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const idat = png.indexOf("IDAT");
  const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  const at = (x: number, y: number) => [...raw.subarray(y * (width * 3 + 1) + 1 + x * 3).subarray(0, 3)];
  return { width, height, at, filters: Array.from({ length: height }, (_, y) => raw[y * (width * 3 + 1)]) };
}

test("#2669: a see-through look's faces are painted from it laid on its matte, so their cut-outs clear a flat backdrop", async (context) => {
  // GPT Image 2.5 returned a Wardrobe look already cut out, the dark backdrop it painted kept under its clear pixels.
  // Sent as it was, the edit painted each face on that backdrop and the cut-out took black for the matte.
  const t = await castWorld("r-seethru1-aaaaaa", 0);
  context.after(() => (t.release(), t.art.dispose()));
  t.images.cardAvatarImage = async () => ({ mime: "image/png", base64: SEE_THROUGH_PNG });
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await paintSettled(t.runId, `faces:${KAI}`);
  assert.equal(t.paid.length, FACES.length, "five faces");
  const kai = await t.kai();
  const matte = [0, 2, 4].map((at) => parseInt(lookMatteHex(kai.outfitLine, kai.identityLine).slice(at, at + 2), 16));
  for (const call of t.paid) {
    const sent = rgbPixels(String((call.request as { referenceImages?: string[] }).referenceImages?.[0]));
    assert.ok(sent, "an opaque RGB reference");
    assert.deepEqual([sent.width, sent.height], [7, 6]);
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 7; x++) {
        const alpha = SEE_THROUGH_ALPHA(x, y) / 255;
        const colour = [(40 * x + 7) % 256, (30 * y + 11) % 256, (13 * x * y + 5) % 256];
        const expected = colour.map((value, c) => Math.round(value * alpha + matte[c]! * (1 - alpha)));
        assert.deepEqual(sent.at(x, y), expected, `pixel ${x},${y}: the look over its matte`);
      }
    }
  }

  // NovelAI V5 drawing real alpha (#2654) asks for a see-through face, and keeps its reference see-through.
  t.paid.length = 0;
  Object.assign(t.images, { novelAi: async () => true, transparencyTags: async () => true });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    expressions: {},
  }));
  assert.equal((await t.setup("POST", "/runs/:run/art/expressions", { li: KAI })).status, 200);
  await paintSettled(t.runId, `faces:${KAI}`);
  assert.ok(t.paid.length > 0, "faces painted on NovelAI too");
  for (const call of t.paid) {
    assert.equal(
      (call.request as { referenceImages?: string[] }).referenceImages?.[0],
      `data:image/png;base64,${SEE_THROUGH_PNG}`,
      "the see-through look as it is",
    );
  }
});

// #3154: Paint this scene

const ASK = "/runs/:run/art/cg";
const FOUR = [
  { speaker: "", text: "The lamp hisses.", place: "The Lamp Room" },
  { speaker: "Kai", text: "You came back." },
  { speaker: "", text: "He takes her coat.", place: "The Quay House" },
  { speaker: "Ines", text: "Someone had to." },
];

test("#3154: a scene with no key image gets the one the player asks for, on their line, and only one", async () => {
  const t = await sceneWorld("r-askcg-aaaaaa");
  await t.write(0, { places: [], segments: FOUR });
  assert.equal(t.paid.length, 0);
  const asked = await t.call("POST", ASK, { key: KEY, i: 0, line: { at: 2 } });
  assert.equal(asked.body.art.state, "ready", JSON.stringify(asked.body));
  assert.equal(t.paid.length, 1);
  const cg = (await readStoredBeat(t.store, t.runId, 0))!.cg!;
  assert.deepEqual([cg.at, cg.cast, cg.asked, cg.explicit], [2, ["Kai", "Ines"], true, undefined]);
  // Its prompt is written from what the player has read, with their line as the moment.
  const [writer] = cgWriterCalls(t.calls);
  assert.match(writer!.user, /Kai: You came back\.\n>>> He takes her coat\./);
  assert.doesNotMatch(writer!.user, /Someone had to/);
  // In the Album at once: they may have left the scene while it painted.
  assert.deepEqual(
    (await t.state()).album.cgs.map((entry) => [entry.key, entry.ref, entry.li]),
    [[`${KEY}/0`, asked.body.art.ref, KAI]],
  );
  const again = await t.call("POST", ASK, { key: KEY, i: 0, line: { at: 3 } });
  assert.equal(again.status, 409);
  assert.equal(t.paid.length, 1, "a second ask pays for nothing");
  // Repaint works on it as on any key image.
  assert.equal((await t.call("POST", ASK, { key: KEY, i: 0 })).body.art.state, "ready");
  assert.equal(t.paid.length, 2);

  // One the scene writer marked keeps its place, painted or not.
  await setImages(t.store, t.runId, { ask: true });
  await t.write(1, { cg: CG });
  assert.equal((await t.call("POST", ASK, { key: KEY, i: 1, line: { at: 0 } })).status, 409);
  assert.equal((await readStoredBeat(t.store, t.runId, 1))!.cg!.asked, undefined);
  // A line the scene doesn't have, and a story with no image connection, mark nothing.
  await t.write(2, { places: [], segments: FOUR });
  assert.equal((await t.call("POST", ASK, { key: KEY, i: 2, line: { at: 9 } })).status, 409);
  await setImages(t.store, t.runId, { connectionId: null });
  assert.notEqual((await t.call("POST", ASK, { key: KEY, i: 2, line: { at: 1 } })).status, 200);
  assert.equal((await readStoredBeat(t.store, t.runId, 2))!.cg, undefined);
  assert.equal(t.paid.length, 2);
});

test("#3208: a love interest whose name is only digits is in the picture asked for on their line, and back on Repaint", async () => {
  const t = await sceneWorld("r-askcg-dddddd");
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    name: "45",
    portrait: "/api/global-gallery/file/his-look.png",
  }));
  await t.write(0, {
    places: [],
    segments: FOUR.map((line) => (line.speaker === "Kai" ? { ...line, speaker: "45" } : line)),
  });
  await t.call("POST", ASK, { key: KEY, i: 0, line: { at: 2 } });
  const references = () => (t.paid.at(-1)!.request as { units?: { who?: string }[] }).units;
  const stored = (await readStoredBeat(t.store, t.runId, 0))!;
  assert.deepEqual(stored.cg!.cast, ["45", "Ines"]);
  const asked = references();
  assert.deepEqual(
    asked?.map((reference) => reference.who),
    ["45", "Ines"],
  );

  // One saved without them, from before.
  await saveBeat(t.store, t.runId, { ...stored, cg: { ...stored.cg!, cast: ["Ines"] } });
  assert.equal((await t.call("POST", ASK, { key: KEY, i: 0 })).body.art.state, "ready");
  assert.equal(t.paid.length, 2);
  assert.deepEqual(references(), asked);
});

test("#3154: a review nobody sent and a failed paint leave the scene open to another line", async () => {
  let fail = false;
  const t = await sceneWorld("r-askcg-bbbbbb", {
    runKey: "r-askcg-bbbbbb",
    before: () => {
      if (fail) throw new Error("The image service is down.");
    },
  });
  await t.write(0, { places: [], segments: FOUR });
  const review = await t.call("POST", `${ASK}/prompt`, { key: KEY, i: 0, line: { at: 1 } });
  assert.match(review.body.prompt, /^The moment: Kai: You came back/);
  assert.equal(t.paid.length, 0);
  // Opening the scene again paints nothing by itself.
  await queueScenePaints(t.deps, t.runId, (await readStoredBeat(t.store, t.runId, 0))!, { debugMode: false });
  assert.equal(t.paid.length, 0);
  fail = true;
  const failed = await t.call("POST", ASK, { key: KEY, i: 0, line: { at: 1 }, prompt: review.body.prompt });
  assert.equal(failed.body.art.state, "failed");
  assert.equal(cgWriterCalls(t.calls).length, 1, "the paint uses the prompt its review wrote");
  assert.deepEqual((await t.state()).album.cgs, []);
  fail = false;
  const other = await t.call("POST", ASK, { key: KEY, i: 0, line: { at: 3 } });
  assert.equal(other.body.art.state, "ready");
  assert.equal((await readStoredBeat(t.store, t.runId, 0))!.cg!.at, 3);
  // So does one the server stopped in the middle of.
  const cut = { at: 1, cast: [], asked: true as const, art: { state: "pending" as const, at: CG_AT } };
  await saveBeat(t.store, t.runId, beat(2, { places: [], segments: FOUR, cg: cut }));
  assert.equal((await t.call("POST", ASK, { key: KEY, i: 2, line: { at: 1 } })).body.art?.state, "ready");
});

test("#3154: the prompt of a line asked for first is never kept for the line asked for after it", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let started = () => {};
  const writing = new Promise<void>((resolve) => (started = resolve));
  const t = await sceneWorld("r-askcg-dddddd", {
    runKey: "r-askcg-dddddd",
    cgPromptReply: async (marked) => {
      const first = marked.includes("You came back.");
      if (first) {
        started();
        await held;
      }
      return JSON.stringify({ prompt: first ? "the first line" : "the second line" });
    },
  });
  await t.write(0, { places: [], segments: FOUR });
  const first = t.call("POST", `${ASK}/prompt`, { key: KEY, i: 0, line: { at: 1 } });
  await writing;
  await t.call("POST", `${ASK}/prompt`, { key: KEY, i: 0, line: { at: 3 } });
  release();
  assert.match((await first).body.prompt, /the first line/);
  const cg = (await readStoredBeat(t.store, t.runId, 0))!.cg!;
  assert.deepEqual([cg.at, cg.prompt?.text], [3, "the second line"]);
});

test("#3154: a picture asked for is explicit only once the planned sex is on the page, on the path that has it", async () => {
  const t = await sceneWorld("r-askcg-cccccc");
  await setImages(t.store, t.runId, { rating: "explicit", ask: true });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (current) => ({
    ...current,
    content: { ...current.content, heat: "explicit" as const },
  }));
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, KEY)), normalizeChapter, (current) => ({
    ...current!,
    nodes: current!.nodes.map((node) => ({ ...node, sex: true as const })),
  }));
  const option = (id: string) => ({
    id,
    text: id,
    selection: { kind: "action" as const, text: `You ${id}.` },
    segments: [{ speaker: "", text: `They ${id}.` }],
  });
  const scene = {
    places: [],
    segments: [
      FOUR[0]!,
      FOUR[1]!,
      { speaker: "", text: "The lamp burns low." },
      { speaker: "", text: "Morning, on the quay.", place: "The Quay" },
    ],
    choices: [{ id: "choice-1", kind: "small" as const, at: 1, options: [option("stay"), option("leave")] }],
    choiceCanon: { "choice-1": "stay" },
    sexAt: [{ at: 1, branch: { choice: "choice-1", option: "stay", step: 1 } }],
  };
  const explicitAt = async (line: object) => {
    await t.write(0, scene);
    await t.call("POST", `${ASK}/prompt`, { key: KEY, i: 0, line });
    return (await readStoredBeat(t.store, t.runId, 0))!.cg?.explicit;
  };
  const branch = (name: string) => ({ choice: "choice-1", option: name, step: 1 });
  assert.equal(await explicitAt({ at: 1, branch: branch("stay") }), true);
  assert.equal(await explicitAt({ at: 0 }), undefined, "not before it");
  assert.equal(await explicitAt({ at: 1, branch: branch("leave") }), undefined, "nor when the player declined");
  assert.equal(await explicitAt({ at: 3 }), undefined, "nor the next morning, somewhere else");
  // A replay that picked otherwise is painted from its own path, not the first read's.
  assert.equal(await explicitAt({ at: 2 }), true);
  assert.equal(await explicitAt({ at: 2, picks: { "choice-1": "leave" } }), undefined);
  assert.match(cgWriterCalls(t.calls).at(-1)!.user, /They leave\.\n>>> The lamp burns low\./);

  // A Closer's plan reaches it only in the ending that opened.
  const closing = async (ending: "opened" | "almost" | "shut", at = 4) => {
    const line = { speaker: "Kai", text: "Stay." };
    const answer = {
      label: "Stay close.",
      selection: { kind: "action" as const, text: "You stay." },
      segments: [line],
      composure: 0 as const,
    };
    const round = { his: [line], options: { reassure: answer, tease: answer, mirror: answer, ask: answer } };
    const confrontation = {
      kind: "closer" as const,
      li: KAI,
      rounds: [round, round, round],
      endings: { opened: [line], almost: [line], shut: [line] },
      grievance: { text: "", severity: "minor" as const },
      disclosure: "",
      picks: ["ask" as const, "ask" as const, "ask" as const],
      ending,
    };
    await saveBeat(t.store, t.runId, beat(1, { kind: "closer", segments: [FOUR[0]!], confrontation }));
    const review = await t.call("POST", `${ASK}/prompt`, { key: KEY, i: 1, line: { at } });
    assert.equal(review.status, 200, JSON.stringify(review.body));
    return (await readStoredBeat(t.store, t.runId, 1))!.cg?.explicit;
  };
  assert.equal(await closing("opened"), true);
  assert.equal(await closing("opened", 3), undefined, "not in its rounds");
  assert.deepEqual([await closing("almost"), await closing("shut")], [undefined, undefined]);
});
