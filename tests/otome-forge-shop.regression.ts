// Otome Hearth (#2128): the Shop in Wish, gifts for dates and each love interest's figurine.
// - The catalogue's numbers are pinned, and the aphrodisiac is offered only under NSFW Heat.
// - applyPurchase charges once (a request id seen before replays), refuses before changing anything (not enough
//   Starlight, the aphrodisiac under SFW, a second figurine, a love interest who is not in the story), and the state's
//   gifts, figurines and purchases read back from older, partial and damaged documents.
// - The routes answer with the Shop, the Wardrobe lists what was bought, Home stands the painted figurines in L0, and
//   buying a figurine writes its scene: a one-node Character Story that plays with no planning call and pays its beat.
// - #2138: a figurine is one paid image, painted once in the background right after it is bought, never on a Shop or
//   Home read, with the debug prompt sent in debug mode; Ask before painting and prompt review hold it for the tap; a
//   failure is kept and Retry repaints it once; the image is saved only onto the record that asked, and the record is
//   checked again before the paid call; the cut-out follows and every view shows it; with no image connection nothing
//   is painted; the art routes answer 404, 409 and 503 as the header of S/routes/shop.ts says. The prompt is a clothed
//   collectible figure on the look's chroma matte, and an old 0.9.0 SVG is dropped on read.
// - #2583, costumes: the price and the shelf are pinned (the kink suit only under NSFW Heat), a costume's id is an
//   item's (it survives normalizeState and is kept in the Wardrobe), applyPurchase sells one once per person, the Shop
//   lists who has it and sells out until someone joins, a purchase writes its look in one call and saves its first-wear
//   scene (with the love interest picked to see it first for the protagonist's own), a look that could not be written
//   waits for its first open, its item is saved before the write that buys it (a purchase stopped at either write
//   charges nothing, and the next one's pick of who sees it first stands), the kink suit is written from its wearer's
//   tastes, Underwear is given at once and at affection level 5, and the two prompts carry the approved wording.
import assert from "node:assert/strict";
import test from "node:test";
import type {
  ImageSettings,
  RunState,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  COSTUME_BANNER,
  COSTUME_COST,
  COSTUME_ME,
  UNDERWEAR_LEVEL,
  costumeItemId,
  costumesFor,
  parseCostumeItemId,
  type ShopCostumePerson,
  type ShopCostumeView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/costumes.ts";
import { levelFloor } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import {
  FIGURINE_COST,
  GIFT_AFFECTION,
  GIFT_IDS,
  GIFT_PRICES,
  GIFT_PROMPT_NAMES,
  figurineLiOf,
  figurineSceneKey,
  giftsFor,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/shop.ts";
import {
  wardrobeWorking,
  type LookView,
  type WardrobeView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wardrobe.ts";
import {
  collectionOf,
  isItemId,
  parseBannerKey,
  unseenCounts,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/wish.ts";
import {
  cutoutsSettled,
  type CutoutClient,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cutout.ts";
import type { PortraitRequest } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import { paintSlot } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import type {
  OtomeReply,
  RouteDeps,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  chapterId,
  isChapterKey,
  itemId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { ensureUnderwear } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/costume.ts";
import { openItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/items/open.ts";
import { readMemorySources } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/memory/sources.ts";
import {
  FIGURINE_FRAMING,
  costumeMessages,
  figurinePrompt,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerHomeRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/home.ts";
import {
  applyPurchase,
  registerShopRoutes,
  shopView,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/shop.ts";
import { registerStoryRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/story.ts";
import { registerWardrobeRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/wardrobe.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeChapter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeItem } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/wish.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { fakeImages, setImages, until, type PaidCall } from "./fixtures/otome-forge-art.ts";
import { AGE_WORDS, fakePlayerBible } from "./fixtures/otome-forge-fakes.ts";
import { HE, KAI, MIR, SOL, beatReply, json, storyWorld } from "./fixtures/otome-forge-story.ts";

const NSFW = { ...defaultContent(), heat: "fade" as const };
const PAINTED = "/api/global-gallery/file/img1.png";
const STYLE = { styleText: "", positiveTags: "", negativeTags: "" };

function code(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

test("the Shop's numbers are pinned, and the aphrodisiac is offered only under NSFW Heat", () => {
  assert.deepEqual(GIFT_IDS, ["flowers", "chocolates", "wine", "aphrodisiac"]);
  assert.deepEqual(GIFT_PRICES, { flowers: 200, chocolates: 300, wine: 600, aphrodisiac: 1000 });
  for (const gift of GIFT_IDS) {
    assert.equal(GIFT_AFFECTION[gift], GIFT_PRICES[gift] / 5, `${gift}: a fifth of its price`);
    assert.ok(GIFT_PRICES[gift] >= 100 && GIFT_PRICES[gift] <= 1000);
  }
  assert.equal(GIFT_PROMPT_NAMES.aphrodisiac, "an aphrodisiac");
  assert.equal(FIGURINE_COST, 5000);
  assert.deepEqual(giftsFor({ heat: "sfw" }), ["flowers", "chocolates", "wine"]);
  assert.deepEqual(giftsFor({ heat: "fade" }), GIFT_IDS);
  assert.deepEqual(giftsFor({ heat: "explicit" }), GIFT_IDS);
  // A figurine's scene is a Character Story key, with room for the longest love interest id.
  assert.ok(isChapterKey(figurineSceneKey("li-abcdefghijklmnop-ab12")));
});

test("applyPurchase charges once, replays a seen request id, and refuses before changing anything", () => {
  const at = "2026-11-06T10:00:00.000Z";
  const state = { ...normalizeState({ lis: { [KAI]: {}, [MIR]: {} } }), wallet: { starlight: 5600 } } as RunState;
  const sfw = { heat: "sfw" as const };

  const flowers = applyPurchase(state, { purchase: { gift: "flowers" }, content: sfw, requestId: "s-req-0001", at });
  assert.equal(flowers.replayed, false);
  assert.equal(flowers.state.wallet.starlight, 5400);
  assert.deepEqual(flowers.state.owned.gifts, { flowers: 1 });
  assert.deepEqual(flowers.state.purchases, [{ id: "s-req-0001", what: "flowers", at }]);
  assert.deepEqual(state.owned.gifts, {}, "the state it was given is never changed");

  const again = applyPurchase(flowers.state, {
    purchase: { gift: "flowers" },
    content: sfw,
    requestId: "s-req-0001",
    at,
  });
  assert.equal(again.replayed, true);
  assert.equal(again.state, flowers.state, "a request id seen before changes nothing");
  assert.throws(
    () => applyPurchase(flowers.state, { purchase: { gift: "wine" }, content: sfw, requestId: "s-req-0001", at }),
    (error) => code(error) === "bad-request",
  );
  const second = applyPurchase(flowers.state, { purchase: { gift: "flowers" }, content: sfw, at });
  assert.deepEqual(second.state.owned.gifts, { flowers: 2 }, "gifts are unlimited");
  assert.deepEqual(second.state.purchases, flowers.state.purchases, "no request id, no record");

  assert.throws(
    () => applyPurchase(state, { purchase: { gift: "aphrodisiac" }, content: sfw, at }),
    (error) => code(error) === "locked",
    "the aphrodisiac is refused under SFW Heat",
  );
  const potion = applyPurchase(state, { purchase: { gift: "aphrodisiac" }, content: { heat: "explicit" }, at });
  assert.deepEqual(potion.state.owned.gifts, { aphrodisiac: 1 });

  const kai = applyPurchase(flowers.state, { purchase: { figurine: KAI }, content: sfw, requestId: "s-req-0002", at });
  assert.equal(kai.state.wallet.starlight, 400);
  assert.deepEqual(kai.state.owned.figurines, { [KAI]: at });
  assert.throws(
    () =>
      applyPurchase({ ...kai.state, wallet: { starlight: 9000 } }, { purchase: { figurine: KAI }, content: sfw, at }),
    (error) => code(error) === "conflict",
    "one figurine per love interest",
  );
  assert.throws(
    () => applyPurchase(kai.state, { purchase: { figurine: MIR }, content: sfw, at }),
    (error) => code(error) === "insufficient",
  );
  assert.throws(
    () => applyPurchase(kai.state, { purchase: { gift: "wine" }, content: sfw, at }),
    (error) => code(error) === "insufficient",
  );
  assert.throws(
    () => applyPurchase(state, { purchase: { figurine: SOL }, content: sfw, at }),
    (error) => code(error) === "not-found",
    "a love interest who is not in the story",
  );
});

test("the state reads gifts, figurines and purchases from older, partial and damaged documents", () => {
  // Older documents (and several fixtures) write `owned` with items alone.
  const old = normalizeState({ owned: { items: ["memories-0-f"] } });
  assert.deepEqual(old.owned.gifts, {});
  assert.deepEqual(old.owned.figurines, {});
  assert.deepEqual(old.purchases, []);
  assert.deepEqual(normalizeState(undefined).owned, {
    items: [],
    at: {},
    unseen: [],
    plush: {},
    gifts: {},
    figurines: {},
  });

  const purchases = Array.from({ length: 25 }, (_, n) => ({
    id: `s-req-${String(n).padStart(4, "0")}`,
    what: "wine",
    at: "t",
  }));
  const read = normalizeState({
    owned: {
      items: [],
      gifts: { flowers: 2, wine: 0, aphrodisiac: 1.5, perfume: 3, chocolates: 4 },
      figurines: { [KAI]: "2026-11-06T10:00:00.000Z", "not-an-li": "t", [MIR]: 7 },
    },
    purchases: [...purchases, { id: "s-bad", what: 1 }],
  });
  assert.deepEqual(read.owned.gifts, { flowers: 2, chocolates: 4 }, "unknown gifts and bad counts are dropped");
  assert.deepEqual(read.owned.figurines, { [KAI]: "2026-11-06T10:00:00.000Z" });
  assert.equal(read.purchases.length, 20, "the newest 20 are kept");
  assert.equal(read.purchases[0]!.id, "s-req-0005");
  assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(read))), read, "what is kept reads back the same");
});

/** Every route a Shop test calls, on a fake router; `call` answers like Fastify ({status, body}). */
function shopRoutes(deps: RouteDeps, runKey: string) {
  const routes = new Map<string, RouteHandler>();
  const router = {
    get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
    post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
  };
  registerShopRoutes(router, deps);
  registerWardrobeRoutes(router, deps);
  registerHomeRoutes(router, deps);
  registerStoryRoutes(router, deps);
  return async (method: "GET" | "POST", path: string, body: object = {}, params: Record<string, string> = {}) => {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is registered`);
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(value) {
        status = value;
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
        query: method === "GET" ? fields : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

interface ShopWorldOptions extends Partial<Parameters<typeof storyWorld>[0]> {
  /** An image connection (`conn-image`) with these settings; none without. */
  images?: Partial<ImageSettings>;
  /** Runs before the n-th paid image answers (1-based): throw to fail it, or wait to hold it. */
  before?: (call: PaidCall, n: number) => void | Promise<void>;
}

async function shopWorld(runKey: string, { images: settings, before, ...options }: ShopWorldOptions = {}) {
  const t = await storyWorld({ runKey, ...options });
  if (settings) await setImages(t.store, t.runId, { connectionId: "conn-image", ...settings });
  const fake = fakeImages({ before });
  // A figurine is painted as a look is (generateOutfit); the fake counts it as a paid portrait.
  const outfitCalls: PortraitRequest[] = [];
  const cuts: string[] = [];
  const cutouts: CutoutClient = {
    async cutOut(url) {
      cuts.push(url);
      return { id: `cut${cuts.length}`, url: `/api/global-gallery/file/cut-${cuts.length}.png` };
    },
    deleteGalleryImage: async () => true,
  };
  const deps: RouteDeps = {
    ...t.deps,
    cutouts,
    images: {
      ...fake.images,
      async generateOutfit(request) {
        outfitCalls.push(request);
        return fake.images.generatePortrait(request);
      },
    },
  };
  const call = shopRoutes(deps, runKey);
  const setStarlight = (starlight: number) =>
    t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      wallet: { starlight },
    }));
  const unit = async (li: string) => (await t.store.readDoc(unitId(t.runId, li), normalizeUnit))!;
  const setUnit = (li: string, change: (unit: ReturnType<typeof normalizeUnit>) => ReturnType<typeof normalizeUnit>) =>
    t.store.updateDoc(runDocTarget("unit", unitId(t.runId, li)), normalizeUnit, change);
  const settle = async () => {
    for (let round = 0; round < 50; round += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      await runForeground(t.runId, async () => undefined);
    }
  };
  const buy = (li: string, body: object = {}) => call("POST", "/runs/:run/shop/figurines/:li", body, { li });
  const tap = (li: string, body: object = {}) => call("POST", "/runs/:run/shop/figurines/:li/art", body, { li });
  const shown = async (li: string) =>
    (await call("GET", "/runs/:run/shop")).body.figurines.find((entry: { li: string }) => entry.li === li);
  const painted = (li: string, state = "ready") =>
    until(async () => (await unit(li)).figurine?.state === state, `${li}'s figurine ${state}`);
  return {
    ...t,
    ...fake,
    deps,
    call,
    setStarlight,
    unit,
    setUnit,
    settle,
    buy,
    tap,
    shown,
    painted,
    outfitCalls,
    cuts,
  };
}

test("the Shop routes sell gifts and a figurine once, and the Wardrobe and Home show what was bought", async () => {
  // No image connection: buying a figurine paints nothing, and the shelf keeps their portrait frame.
  const t = await shopWorld("r-shop01-aaaaaa");
  await t.setStarlight(5500);
  const shop = await t.call("GET", "/runs/:run/shop");
  assert.equal(shop.status, 200, JSON.stringify(shop.body));
  assert.equal(shop.body.starlight, 5500);
  assert.deepEqual(
    shop.body.gifts.map((gift: { id: string }) => gift.id),
    ["flowers", "chocolates", "wine"],
    "no aphrodisiac under SFW Heat",
  );
  assert.deepEqual(
    shop.body.figurines.map((entry: Record<string, unknown>) => [
      entry.li,
      entry.owned,
      entry.art,
      entry.cutting,
      "url" in entry,
    ]),
    [
      [KAI, false, null, false, false],
      [MIR, false, null, false, false],
      [SOL, false, null, false, false],
    ],
  );
  assert.equal(shop.body.figurineCost, 5000);

  const bought = await t.call("POST", "/runs/:run/shop/gifts", { gift: "chocolates", requestId: "s-gift-0001" });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.starlight, 5200);
  assert.equal(bought.body.shop.gifts.find((gift: { id: string }) => gift.id === "chocolates").owned, 1);
  const replay = await t.call("POST", "/runs/:run/shop/gifts", { gift: "chocolates", requestId: "s-gift-0001" });
  assert.equal(replay.body.starlight, 5200, "a request sent again charges nothing");
  for (const [body, status, errorCode] of [
    [{ gift: "perfume" }, 404, "not-found"],
    [{ gift: "aphrodisiac" }, 409, "locked"],
    [{}, 400, "bad-request"],
  ] as const) {
    const refused = await t.call("POST", "/runs/:run/shop/gifts", body);
    assert.equal(refused.status, status, JSON.stringify(refused.body));
    assert.equal(refused.body.code, errorCode);
  }
  for (const li of ["not-an-li", "li-nobody-zz99"]) {
    const refused = await t.buy(li);
    assert.equal(refused.status, 404, li);
  }

  const figurine = await t.buy(KAI, { requestId: "s-fig-00001" });
  assert.equal(figurine.status, 200, JSON.stringify(figurine.body));
  assert.equal(figurine.body.starlight, 200);
  const key = figurineSceneKey(KAI);
  assert.deepEqual(figurine.body.story, { key });
  assert.deepEqual(figurine.body.shop.figurines[0].story, { key });
  assert.equal(figurine.body.shop.figurines[0].owned, true);
  assert.equal(figurine.body.shop.figurines[0].art, null, "no image connection: nothing is set to paint");
  assert.equal((await t.unit(KAI)).figurine, undefined);
  const chapter = (await t.store.readDoc(chapterId(t.runId, key), normalizeChapter))!;
  assert.equal(chapter.kind, "story");
  assert.equal(chapter.li, KAI);
  assert.equal(chapter.lead, KAI);
  assert.equal(chapter.connectionId, "", "no planning call wrote it");
  assert.equal(chapter.nodes.length, 1);
  assert.deepEqual(chapter.nodes[0]!.cast, [KAI]);
  assert.match(chapter.nodes[0]!.guide, /FIGURINE SCENE between Kai and the protagonist/);
  assert.match(chapter.nodes[0]!.guide, /funny and cute/);
  assert.equal(t.calls.length, 0, "buying calls no model");
  assert.equal(t.paid.length, 0, "and paints nothing without an image connection");
  const noImages = await t.tap(KAI);
  assert.equal(noImages.status, 503, JSON.stringify(noImages.body));
  assert.equal(noImages.body.code, "no-connection");

  const lost = await t.buy(KAI, { requestId: "s-fig-00001" });
  assert.equal(lost.status, 200, "the same request again is answered as before");
  assert.deepEqual(lost.body.story, { key });
  assert.equal(lost.body.starlight, 200);
  await t.setStarlight(9000);
  const twice = await t.buy(KAI);
  assert.equal(twice.status, 409);
  assert.equal(twice.body.code, "conflict");
  const mireille = await t.buy(MIR);
  assert.equal(mireille.status, 200);
  await t.setStarlight(100);
  const poor = await t.buy(SOL);
  assert.equal(poor.status, 409);
  assert.equal(poor.body.code, "insufficient");
  assert.equal((await t.state()).owned.figurines[SOL], undefined);

  const wardrobe = await t.call("GET", "/runs/:run/wardrobe");
  assert.equal(wardrobe.status, 200, JSON.stringify(wardrobe.body));
  assert.deepEqual(wardrobe.body.gifts, { chocolates: 1 });
  assert.deepEqual(wardrobe.body.figurines, [
    { li: KAI, art: null, cutting: false, story: { key } },
    { li: MIR, art: null, cutting: false, story: { key: figurineSceneKey(MIR) } },
  ]);
  const home = await t.call("GET", "/runs/:run/home");
  assert.equal(home.status, 200, JSON.stringify(home.body));
  assert.deepEqual(home.body.figurines, [], "a figurine not painted does not stand on Home");

  // Painted ones (a story that had an image connection): only a bought one stands on Home, cut out once it is.
  const ready = { state: "ready" as const, at: "2026-11-06T10:00:00.000Z", url: PAINTED };
  await t.setUnit(MIR, (unit) => ({ ...unit, figurine: ready }));
  await t.setUnit(SOL, (unit) => ({ ...unit, figurine: { ...ready, url: "/api/global-gallery/file/sol.png" } }));
  const after = await t.call("GET", "/runs/:run/home");
  assert.deepEqual(after.body.figurines, [{ li: MIR, art: ready, url: PAINTED, cutting: true }], "uncut meanwhile");
  await cutoutsSettled();
  assert.deepEqual(t.cuts, [PAINTED], "Home cuts out only the bought one, for free");
  const cut = "/api/global-gallery/file/cut-1.png";
  assert.deepEqual((await t.call("GET", "/runs/:run/home")).body.figurines, [
    { li: MIR, art: ready, url: cut, cutting: false },
  ]);
  assert.equal((await t.call("GET", "/runs/:run/wardrobe")).body.figurines[1].url, cut);
  assert.equal(t.paid.length, 0, "Home and the Shop never paint");

  // A painted figurine whose cut-out was never queued (a restart between paint and cut-out): the Wardrobe queues it
  // itself, for free, so it never reads as being cut out with nothing on the way (its poll waits on `cutting`).
  const kaiPainted = "/api/global-gallery/file/kai.png";
  await t.setUnit(KAI, (unit) => ({ ...unit, figurine: { ...ready, url: kaiPainted } }));
  const first = await t.call("GET", "/runs/:run/wardrobe");
  assert.equal(first.body.figurines[0].cutting, true, "being cut out");
  await cutoutsSettled();
  assert.deepEqual(t.cuts.slice(-1), [kaiPainted], "queued by the Wardrobe read, with no Shop or Home visit");
  const kai = (await t.call("GET", "/runs/:run/wardrobe")).body.figurines[0];
  assert.equal(kai.cutting, false, "cut out, so the Wardrobe stops polling");
  assert.notEqual(kai.url, kaiPainted);
  assert.equal(t.paid.length, 0, "the Wardrobe never paints");
});

test("under NSFW Heat the Shop sells the aphrodisiac; Heat lowered keeps it owned, unlisted and unsold", async () => {
  const t = await shopWorld("r-shop02-bbbbbb", { content: NSFW });
  const shop = await t.call("GET", "/runs/:run/shop");
  assert.deepEqual(
    shop.body.gifts.map((gift: { id: string; price: number }) => [gift.id, gift.price]),
    [
      ["flowers", 200],
      ["chocolates", 300],
      ["wine", 600],
      ["aphrodisiac", 1000],
    ],
  );
  const bought = await t.call("POST", "/runs/:run/shop/gifts", { gift: "aphrodisiac" });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.starlight, 1000);
  assert.deepEqual((await t.state()).owned.gifts, { aphrodisiac: 1 });
  assert.deepEqual((await t.call("GET", "/runs/:run/wardrobe")).body.gifts, { aphrodisiac: 1 });

  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: defaultContent(),
  }));
  assert.deepEqual((await t.call("GET", "/runs/:run/wardrobe")).body.gifts, {}, "not listed under SFW Heat");
  assert.ok(
    !(await t.call("GET", "/runs/:run/shop")).body.gifts.some((gift: { id: string }) => gift.id === "aphrodisiac"),
  );
  const refused = await t.call("POST", "/runs/:run/shop/gifts", { gift: "aphrodisiac" });
  assert.equal(refused.body.code, "locked", "the server refuses it, whatever the client shows");
  assert.deepEqual((await t.state()).owned.gifts, { aphrodisiac: 1 }, "and it stays owned");
});

test("a figurine's scene is a private Character Story that plays without a planning call and pays its beat", async () => {
  const t = await shopWorld("r-shop03-cccccc", { replies: [json(beatReply())] });
  await t.setStarlight(5000);
  const bought = await t.call("POST", "/runs/:run/shop/figurines/:li", {}, { li: MIR });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  const key = bought.body.story.key as string;
  assert.equal(key, figurineSceneKey(MIR));

  const story = await t.call("GET", "/runs/:run/story");
  const entry = story.body.chapters.find((chapter: { key: string }) => chapter.key === key);
  assert.deepEqual(
    { kind: entry.kind, li: entry.li, nodes: entry.nodes, state: entry.state },
    { kind: "story", li: MIR, nodes: 1, state: "in-progress" },
    "it is listed on the Story screen as hers",
  );

  const written = await t.call("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key, i: "0" });
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(t.calls.length, 1, "one call: the scene itself");
  const user = t.calls[0]!.messages.at(-1)!.content!;
  assert.ok(user.includes("Mireille's Character Story"));
  assert.ok(user.includes("ONE-SCENE side story of Mireille's"));
  assert.ok(user.includes("FIGURINE SCENE between Mireille and the protagonist"));

  const read = await t.call("POST", "/runs/:run/chapters/:key/beats/:i/read", { segment: 2 }, { key, i: "0" });
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.chapterDone, true);
  assert.deepEqual(read.body.grants, [{ source: "beat", starlight: 30 }]);
  const source = (await readMemorySources(t.store, t.runId)).find((entry) => entry.id === key);
  assert.ok(source, "the scene is canon");
  assert.equal(source.kind, "character-story");
  assert.equal(source.audience?.[0], MIR, "private to her (and anyone who speaks in it)");
});

test("buying a figurine paints it once in the background, never on a read, and its cut-out reaches every view", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const t = await shopWorld("r-shop04-dddddd", { images: {}, before: () => gate });
  await t.setStarlight(6000);
  const portrait = "/api/global-gallery/file/kai.png";
  await t.setUnit(KAI, (unit) => ({
    ...unit,
    portrait,
    identityLine: "tall man, cyan hair, red eyes",
    outfitLine: "black greatcoat",
    outfits: [
      {
        id: "his-look-0001",
        name: "Dress uniform",
        outfitLine: "white dress uniform with gold braid",
        url: "/api/global-gallery/file/kai-uniform.png",
        at: "2026-11-01T10:00:00.000Z",
      },
    ],
    wornOutfit: "his-look-0001",
  }));
  for (const path of ["/runs/:run/shop", "/runs/:run/home", "/runs/:run/shop"]) {
    assert.equal((await t.call("GET", path)).status, 200);
  }
  await t.settle();
  assert.equal(t.paid.length, 0, "opening the Shop or Home paints nothing");

  const bought = await t.buy(KAI, { requestId: "s-fig-00004" });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.shop.figurines[0].art.state, "pending", "claimed before the paid call");
  await until(() => t.paid.length === 1, "the paid call");
  // The purchase answered while its one paid image is still being painted.
  assert.equal((await t.shown(KAI)).art.state, "pending");
  assert.equal((await t.buy(KAI, { requestId: "s-fig-00004" })).status, 200, "the same purchase again");
  await t.call("GET", "/runs/:run/home");
  await t.settle();
  assert.equal(t.paid.length, 1, "a replay, the Shop and Home never paint it again");

  release();
  await t.painted(KAI);
  assert.equal(t.paid.length, 1);
  const [request] = t.outfitCalls;
  assert.equal(request!.connectionId, "conn-image");
  assert.deepEqual([request!.width, request!.height], [832, 1216], "a look's portrait size");
  assert.equal(request!.debugMode, true, "the Engine logs the prompt in debug mode");
  assert.deepEqual(
    request!.unit,
    { kind: "character", portrait: (await t.unit(KAI)).cutouts[portrait]!.url!, outfits: [], who: "Kai" },
    "their likeness, as a look gets it (#3210: cut out of its backdrop), never painted as a stranger",
  );
  assert.ok(
    request!.prompt.startsWith("tall man, cyan hair, red eyes, black greatcoat"),
    "figurines always paint in their standard outfit",
  );
  assert.ok(request!.prompt.includes(FIGURINE_FRAMING));
  assert.ok(!request!.prompt.includes("white dress uniform with gold braid"), "never a temporary worn outfit");
  assert.match(request!.prompt, /plain flat solid chroma (green|magenta) #[0-9A-F]{6} background/);
  assert.match(request!.prompt, /safe for work, fully clothed, adult person/);
  assert.match(request!.negativePrompt, /nudity, nsfw, sexual content/);
  assert.doesNotMatch(request!.negativePrompt, AGE_WORDS);
  assert.match(request!.negativePrompt, /cast shadow, floor shadow/);

  // The cut-out follows the paint (free), and the Shop, the Wardrobe and Home show it.
  // (Home's read before cut out the look Kai wears; the figurine's is its own.)
  await until(() => t.cuts.includes(PAINTED), "the cut-out");
  await cutoutsSettled();
  const cut = (await t.unit(KAI)).cutouts[PAINTED]!.url!;
  assert.match(cut, /^\/api\/global-gallery\/file\/cut-\d\.png$/u);
  const shelf = await t.shown(KAI);
  assert.equal(shelf.art.state, "ready");
  assert.equal(shelf.art.url, PAINTED);
  assert.equal(shelf.url, cut);
  assert.equal(shelf.cutting, false);
  assert.equal((await t.call("GET", "/runs/:run/wardrobe")).body.figurines[0].url, cut);
  assert.deepEqual(
    (await t.call("GET", "/runs/:run/home")).body.figurines.map((entry: { li: string; url: string }) => [
      entry.li,
      entry.url,
    ]),
    [[KAI, cut]],
  );
  await t.call("GET", "/runs/:run/shop");
  await t.settle();
  assert.equal(t.paid.length, 1, "a painted figurine is never painted again");
  assert.equal(t.cuts.filter((url) => url === PAINTED).length, 1, "nor cut out again");
});

test("Ask before painting and prompt review hold a bought figurine for the tap, which paints it once", async () => {
  const t = await shopWorld("r-shop05-eeeeee", { images: { ask: true } });
  await t.setStarlight(20000);
  const kai = await t.buy(KAI);
  assert.equal(kai.status, 200, JSON.stringify(kai.body));
  assert.equal(kai.body.shop.figurines[0].art.state, "waiting-consent");
  await setImages(t.store, t.runId, { ask: false });
  const mir = await t.buy(MIR, { reviewImagePrompts: true });
  assert.equal(mir.body.shop.figurines[1].art.state, "waiting-consent", "the Engine's prompt review holds it too");
  await t.settle();
  assert.equal(t.paid.length, 0, "nothing is painted before the tap");

  for (const [li, status, code] of [
    [SOL, 409, "locked"],
    ["li-nobody-zz99", 404, "not-found"],
    ["not-an-li", 404, "not-found"],
  ] as const) {
    const refused = await t.tap(li);
    assert.equal(refused.status, status, `${li}: ${JSON.stringify(refused.body)}`);
    assert.equal(refused.body.code, code);
    const prompt = await t.call("POST", "/runs/:run/shop/figurines/:li/art/prompt", {}, { li });
    assert.equal(prompt.status, status, li);
  }
  const review = await t.call("POST", "/runs/:run/shop/figurines/:li/art/prompt", {}, { li: KAI });
  assert.equal(review.status, 200, JSON.stringify(review.body));
  assert.ok(review.body.prompt.includes(FIGURINE_FRAMING));
  assert.match(review.body.negativePrompt, /nudity/);
  assert.doesNotMatch(review.body.negativePrompt, AGE_WORDS);
  assert.equal(t.paid.length, 0, "the prompt to review costs nothing");

  const tapped = await t.tap(KAI, { prompt: "a tiny Kai figure", negativePrompt: "" });
  assert.equal(tapped.status, 200, JSON.stringify(tapped.body));
  assert.equal(tapped.body.art.state, "ready", "the tap waits for its paint");
  assert.equal(t.paid.length, 1);
  assert.ok(t.outfitCalls[0]!.prompt.startsWith("a tiny Kai figure, "), "the reviewed prompt, as edited");
  assert.match(t.outfitCalls[0]!.prompt, /safe for work, fully clothed/, "with its rating tags put back");
  assert.equal((await t.tap(KAI)).body.art.state, "ready");
  assert.equal(t.paid.length, 1, "a painted figurine answers a tap as it is");

  const [one, two] = await Promise.all([t.tap(MIR), t.tap(MIR)]);
  assert.deepEqual([one.body.art.state, two.body.art.state], ["ready", "ready"]);
  assert.equal(t.paid.length, 2, "two taps at once pay once");
  await cutoutsSettled();
});

test("a failed figurine paint is kept, never painted again by itself, and Retry paints it once", async () => {
  const t = await shopWorld("r-shop06-ffffff", {
    images: {},
    before: (_call, n) => {
      if (n === 1) throw new Error("the provider refused");
    },
  });
  await t.setStarlight(5000);
  await t.buy(SOL);
  await t.painted(SOL, "failed");
  const failed = await t.shown(SOL);
  assert.equal(failed.art.state, "failed");
  assert.equal(failed.art.error, "the provider refused");
  assert.equal("url" in failed, false, "the portrait frame stands in");
  assert.deepEqual((await t.call("GET", "/runs/:run/home")).body.figurines, [], "a failed one is not on Home");
  await t.call("GET", "/runs/:run/wardrobe");
  await t.settle();
  assert.equal(t.paid.length, 1, "a failure is never painted again without a tap");

  const retried = await t.tap(SOL);
  assert.equal(retried.status, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.art.state, "ready");
  assert.equal(t.paid.length, 2, "Retry paints it once");
  await cutoutsSettled();
});

test("a figurine's image is saved only onto the record that asked, which is checked again before the paid call", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const t = await shopWorld("r-shop07-gggggg", { images: {}, before: (_call, n) => (n === 1 ? gate : undefined) });
  await t.setStarlight(20000);
  await t.buy(KAI);
  await until(() => t.paid.length === 1, "the paid call");
  // Another claim replaced the record while this one painted (a restart's, say): the image is not kept.
  const other = { state: "pending" as const, at: "2026-11-06T09:00:00.000Z" };
  await t.setUnit(KAI, (unit) => ({ ...unit, figurine: other }));
  release();
  await until(() => t.deleted.length === 1, "the image nothing keeps");
  assert.deepEqual(t.deleted, ["img1"], "deleted from the gallery again");
  assert.deepEqual((await t.unit(KAI)).figurine, other);
  assert.equal((await t.shown(KAI)).art.state, "stopped", "a pending record nothing paints reads as stopped");
  assert.equal((await t.tap(KAI)).body.art.state, "ready", "and its tap paints it");
  assert.equal(t.paid.length, 2);

  // The image connection changes while the figurine waits for its turn: it is stopped, and nothing is paid for.
  let free!: () => void;
  const busy = paintSlot("conn-image", () => new Promise<void>((resolve) => (free = resolve)));
  await until(() => !!free, "the slot held");
  await t.buy(MIR);
  assert.equal((await t.shown(MIR)).art.state, "pending");
  await setImages(t.store, t.runId, { connectionId: "conn-other" });
  free();
  await busy;
  await t.painted(MIR, "stopped");
  assert.equal(t.paid.length, 2);
  await cutoutsSettled();
});

test("the figurine prompt is a clothed collectible figure on a chroma matte, whatever the image rating", () => {
  const input = {
    name: "Kai",
    identityLine: "tall man, cyan hair, red eyes",
    outfitLine: "black greatcoat",
    presentation: "man" as const,
    style: STYLE,
  };
  const images = normalizeWorld(undefined).images;
  const sfw = figurinePrompt({ ...input, world: { content: defaultContent(), images } });
  assert.equal(
    sfw.prompt,
    `tall man, cyan hair, red eyes, black greatcoat, ${FIGURINE_FRAMING}, plain flat solid chroma green #00FF00 background, safe for work, fully clothed, adult man`,
  );
  assert.match(sfw.negativePrompt, /nudity, nsfw, sexual content/);
  const explicit = figurinePrompt({
    ...input,
    world: { content: { ...defaultContent(), heat: "explicit" }, images: { ...images, rating: "explicit" } },
  });
  assert.match(explicit.prompt, /, clothed, adult man$/u, "a look's own tags: never explicit");
  assert.doesNotMatch(explicit.prompt, /explicit|nsfw/u);
  assert.match(explicit.negativePrompt, /nudity, explicit sexual activity/);
  const edited = figurinePrompt({ ...input, world: { content: defaultContent(), images } }, { prompt: "a small Kai" });
  assert.equal(edited.prompt, "a small Kai, safe for work, fully clothed, adult man", "an edit keeps its tags");
});

test("a unit keeps its figurine's paint record and drops a 0.9.0 SVG figurine", () => {
  const ready = { state: "ready", at: "t", url: PAINTED, ref: "global-gallery:img1" };
  assert.deepEqual(normalizeUnit({ id: KAI, figurine: ready }).figurine, ready);
  assert.equal("figurine" in normalizeUnit({ id: KAI }), false, "none yet: no key at all");
  assert.equal("figurine" in normalizeUnit({ id: KAI, figurine: { state: "drawn" } }), false, "a damaged one goes");
  const old = normalizeUnit({ id: KAI, figurineArt: { svg: "<svg/>", at: "t" } });
  assert.equal("figurineArt" in old, false, "an old drawing is simply dropped");
  assert.equal("figurine" in old, false);
});

test("a figurine scene's key names its love interest; no other chapter key does", () => {
  assert.equal(figurineLiOf(figurineSceneKey(KAI)), KAI);
  for (const key of ["story-memories-1-f", "main-3", "story-figurine-", "prestige-li-kai-0001-1"]) {
    assert.equal(figurineLiOf(key), null, key);
  }
});

test("the Wardrobe keeps reading while a figurine paints or is cut out, and stops once it is shown cut out", () => {
  const base = { him: {}, me: [], couples: [], noticed: null, noticing: false } as unknown as WardrobeView;
  const figurine = (art: unknown, cutting: boolean) =>
    ({ ...base, figurines: [{ li: KAI, story: { key: figurineSceneKey(KAI) }, art, cutting }] }) as WardrobeView;
  assert.equal(wardrobeWorking(base), false, "nothing on its way");
  assert.equal(wardrobeWorking(figurine({ state: "pending" }, false)), true, "painting");
  assert.equal(wardrobeWorking(figurine({ state: "ready" }, true)), true, "painted, its cut-out still being made");
  assert.equal(wardrobeWorking(figurine({ state: "ready" }, false)), false, "cut out");
  assert.equal(wardrobeWorking({ ...base, figurines: undefined } as WardrobeView), false, "an older server's view");
});

// ── #2583: costumes ──

const REMINDER = "Keep to the CONTENT CONTRACT above, silently.";
const OUTFIT_RULE =
  "- An outfit line is English, visual-only, comma-separated tags for one complete look: clothes, shoes and accessories. Never the body, face, hair, pose, background or other people.";

/** A costume's stored item. */
const costumeOf = async (t: Awaited<ReturnType<typeof shopWorld>>, id: string) =>
  (await t.store.readDoc(itemId(t.runId, id), normalizeItem))!;

/** `owner`'s look `id` as the Wardrobe lists it. */
async function wardrobeLook(t: Awaited<ReturnType<typeof shopWorld>>, owner: string, id: string): Promise<LookView> {
  const { body } = await t.call("GET", "/runs/:run/wardrobe");
  const looks: LookView[] = owner === COSTUME_ME ? body.me : body.him[owner];
  const look = looks.find((entry) => entry.id === id);
  assert.ok(look, `${id} is in ${owner}'s wardrobe`);
  return look;
}

test("costumes: the price and the shelf are pinned, and a costume's id is an item's, kept in the Wardrobe", () => {
  assert.equal(COSTUME_COST, 1000);
  assert.equal(UNDERWEAR_LEVEL, 5);
  assert.deepEqual(costumesFor({ heat: "sfw" }), ["maid", "bunny", "swimsuit"]);
  assert.deepEqual(costumesFor({ heat: "fade" }), ["maid", "bunny", "swimsuit", "kink"]);
  assert.deepEqual(costumesFor({ heat: "explicit" }), ["maid", "bunny", "swimsuit", "kink"]);

  const ids = [
    costumeItemId("maid", COSTUME_ME),
    costumeItemId("kink", KAI),
    costumeItemId("underwear", "li-abcdefghijklmnop-ab12"),
  ];
  for (const id of ids) {
    assert.ok(isItemId(id), id);
    assert.equal(collectionOf(id), "wardrobe", id);
    assert.ok(isChapterKey(`story-${id}`), `${id}: its first-wear scene's key, with room for the longest id`);
  }
  assert.deepEqual(parseCostumeItemId(ids[1]), { costume: "kink", owner: KAI });
  for (const id of [
    "costume-hat-me",
    "costume-maid-you",
    "costume-maid-",
    `costume-maid-${KAI}-x`,
    "costume-maid-li-kai",
  ]) {
    assert.equal(isItemId(id), false, id);
    assert.equal(parseCostumeItemId(id), null, id);
  }
  assert.equal(parseBannerKey(COSTUME_BANNER), null, "no banner's key: a costume is never read as a banner's item");
  assert.deepEqual(unseenCounts([...ids, "memories-0-f"]), { wardrobe: 3, album: 1 });

  // An owned costume stays owned on every read of the state, with its date and its dot.
  const read = normalizeState({
    owned: {
      items: ["memories-0-f", ...ids, "costume-hat-me"],
      at: { [ids[0]!]: "2026-12-02T10:00:00.000Z" },
      unseen: [ids[1], "costume-hat-me"],
    },
  });
  assert.deepEqual(read.owned.items, ["memories-0-f", ...ids]);
  assert.deepEqual(read.owned.at, { [ids[0]!]: "2026-12-02T10:00:00.000Z" });
  assert.deepEqual(read.owned.unseen, [ids[1]]);
});

test("applyPurchase sells a costume once per person, for 1,000 Starlight, and refuses before changing anything", () => {
  const at = "2026-12-02T10:00:00.000Z";
  const state = { ...normalizeState({ lis: { [KAI]: {}, [MIR]: {} } }), wallet: { starlight: 2500 } } as RunState;
  const sfw = { heat: "sfw" as const };
  const maid = costumeItemId("maid", KAI);
  const forKai = { purchase: { costume: "maid" as const, owner: KAI }, content: sfw, at };

  const his = applyPurchase(state, { ...forKai, requestId: "s-cos-0001" });
  assert.equal(his.replayed, false);
  assert.equal(his.state.wallet.starlight, 1500);
  assert.deepEqual(his.state.owned.items, [maid]);
  assert.deepEqual(his.state.owned.at, { [maid]: at });
  assert.deepEqual(his.state.owned.unseen, [maid], "new in the Wardrobe, as a pull's");
  assert.deepEqual(his.state.purchases, [{ id: "s-cos-0001", what: `costume:maid:${KAI}`, at }]);
  assert.deepEqual(state.owned.items, [], "the state it was given is never changed");

  const again = applyPurchase(his.state, { ...forKai, requestId: "s-cos-0001" });
  assert.equal(again.replayed, true);
  assert.equal(again.state, his.state, "a request id seen before charges nothing");
  assert.throws(
    () => applyPurchase(his.state, forKai),
    (error) => code(error) === "conflict",
    "one of each costume per person",
  );

  // Someone else can still have theirs, and so can the protagonist, with the love interest who sees it first.
  const mine = applyPurchase(his.state, {
    purchase: { costume: "maid", owner: COSTUME_ME, seenBy: MIR },
    content: sfw,
    at,
  });
  assert.deepEqual(mine.state.owned.items, [maid, "costume-maid-me"]);
  assert.equal(mine.state.wallet.starlight, 500);
  // Who sees the protagonist's own first is part of the purchase: its request id sent again with someone else is
  // refused, not answered with the first one's scene (review of #2588).
  const seen = { costume: "bunny" as const, owner: COSTUME_ME, seenBy: MIR };
  const first = applyPurchase(state, { purchase: seen, content: sfw, requestId: "s-cos-0002", at });
  assert.deepEqual(first.state.purchases, [{ id: "s-cos-0002", what: `costume:bunny:me:${MIR}`, at }]);
  assert.equal(
    applyPurchase(first.state, { purchase: seen, content: sfw, requestId: "s-cos-0002", at }).replayed,
    true,
  );
  assert.throws(
    () => applyPurchase(first.state, { purchase: { ...seen, seenBy: KAI }, content: sfw, requestId: "s-cos-0002", at }),
    (error) => code(error) === "bad-request",
    "the same request id with another viewer",
  );
  for (const [purchase, errorCode] of [
    [{ costume: "bunny", owner: COSTUME_ME }, "bad-request"],
    [{ costume: "bunny", owner: COSTUME_ME, seenBy: SOL }, "not-found"],
    [{ costume: "bunny", owner: SOL }, "not-found"],
    [{ costume: "bunny", owner: "constructor" }, "not-found"],
    [{ costume: "kink", owner: KAI }, "locked"],
  ] as const) {
    assert.throws(
      () => applyPurchase(state, { purchase, content: sfw, at }),
      (error) => code(error) === errorCode,
      JSON.stringify(purchase),
    );
  }
  const suit = applyPurchase(state, { purchase: { costume: "kink", owner: KAI }, content: { heat: "fade" }, at });
  assert.deepEqual(suit.state.owned.items, [costumeItemId("kink", KAI)], "the kink suit is sold under NSFW Heat");
  assert.throws(
    () => applyPurchase(mine.state, { purchase: { costume: "bunny", owner: KAI }, content: sfw, at }),
    (error) => code(error) === "insufficient",
  );
});

test("the Shop lists who each costume is for, locks the kink suit without tastes, and sells out until someone joins", async () => {
  const t = await shopWorld("r-shop08-hhhhhh", { content: NSFW });
  await t.setUnit(KAI, (unit) => ({
    ...unit,
    accent: "#112233",
    bible: { ...unit.bible!, intimacy: { preferences: ["rope"], attractions: [] } },
  }));
  const run = (await readRun(t.store, t.runId))!;
  const shelf = (costumes: ShopCostumeView[]) =>
    costumes.map((costume) => [costume.id, costume.price, costume.soldOut]);
  const people = (costume: ShopCostumeView) =>
    costume.people.map((person: ShopCostumePerson) => [
      person.owner,
      person.name,
      person.owned,
      person.locked ?? false,
    ]);

  const view = shopView(t.runId, run, run.state);
  assert.deepEqual(shelf(view.costumes), [
    ["maid", 1000, false],
    ["bunny", 1000, false],
    ["swimsuit", 1000, false],
    ["kink", 1000, false],
  ]);
  assert.deepEqual(
    people(view.costumes[0]!),
    [
      [COSTUME_ME, "", false, false],
      [KAI, "Kai", false, false],
      [MIR, "Mireille", false, false],
      [SOL, "Sol", false, false],
    ],
    "the protagonist first, then the cast in its order",
  );
  assert.equal(view.costumes[0]!.people[1]!.accent, "#112233");
  assert.equal("accent" in view.costumes[0]!.people[0]!, false);
  assert.deepEqual(
    people(view.costumes[3]!).map(([owner, , , locked]) => [owner, locked]),
    [
      [COSTUME_ME, true],
      [KAI, false],
      [MIR, true],
      [SOL, true],
    ],
    "only someone whose tastes are written can have a kink suit",
  );

  // Everyone has the maid costume: sold out, until a new love interest joins.
  const everyone = [COSTUME_ME, KAI, MIR, SOL].map((owner) => costumeItemId("maid", owner));
  const state = { ...run.state, owned: { ...run.state.owned, items: everyone } };
  const sold = shopView(t.runId, run, state).costumes;
  assert.deepEqual(
    sold.map((costume) => costume.soldOut),
    [true, false, false, false],
  );
  assert.ok(sold[0]!.people.every((person) => person.owned));
  const newcomer = { ...run.units[0]!, id: "li-noor-gh78", name: "Noor" };
  const joined = shopView(t.runId, { ...run, units: [...run.units, newcomer] }, state).costumes[0]!;
  assert.equal(joined.soldOut, false, "on sale again");
  assert.deepEqual(people(joined).at(-1), ["li-noor-gh78", "Noor", false, false]);

  // The route answers with the same shelf, and without the kink suit once Heat is lowered.
  const ids = async () =>
    (await t.call("GET", "/runs/:run/shop")).body.costumes.map((costume: ShopCostumeView) => costume.id);
  assert.deepEqual(await ids(), ["maid", "bunny", "swimsuit", "kink"]);
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: defaultContent(),
  }));
  assert.deepEqual(await ids(), ["maid", "bunny", "swimsuit"]);
});

test("buying a costume writes its look in one call, adds it to their wardrobe and saves its first-wear scene", async () => {
  const t = await shopWorld("r-shop09-iiiiii", {
    replies: [
      json({ name: " Harbour Parlour Maid ", outfitLine: "black maid dress,  white apron, lace headband" }),
      json({ name: "Tide Maid", outfitLine: "navy maid dress, sailor collar" }),
    ],
  });
  await t.setStarlight(2500);
  const buy = (body: object) => t.call("POST", "/runs/:run/shop/costumes", body);

  for (const [body, status, errorCode] of [
    [{ costume: "tuxedo", owner: KAI }, 404, "not-found"],
    [{ costume: "maid", owner: "li-nobody-zz99" }, 404, "not-found"],
    [{ costume: "maid", owner: "me" }, 400, "bad-request"],
    [{ costume: "maid", owner: "me", seenBy: "li-nobody-zz99" }, 404, "not-found"],
    [{ costume: "kink", owner: KAI }, 409, "locked"],
    [{ owner: KAI }, 400, "bad-request"],
  ] as const) {
    const refused = await buy(body);
    assert.equal(refused.status, status, JSON.stringify([body, refused.body]));
    assert.equal(refused.body.code, errorCode, JSON.stringify(body));
  }
  assert.equal((await t.state()).wallet.starlight, 2500, "a refusal charges nothing");
  assert.equal(t.calls.length, 0, "and calls no model");

  // For a love interest: a 5★ look of theirs, with its first-wear scene.
  const id = costumeItemId("maid", KAI);
  const key = `story-${id}`;
  const bought = await buy({ costume: "maid", owner: KAI, requestId: "s-cos-00001" });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.starlight, 1500);
  assert.equal(bought.body.item, id);
  assert.deepEqual(bought.body.story, { key });
  assert.equal("lookWaits" in bought.body, false);
  assert.deepEqual(
    bought.body.shop.costumes[0].people.map((person: ShopCostumePerson) => [person.owner, person.owned]),
    [
      [COSTUME_ME, false],
      [KAI, true],
      [MIR, false],
      [SOL, false],
    ],
  );
  assert.equal(t.calls.length, 1, "one call: the costume's look");
  const [system, user] = t.calls[0]!.messages.map((message) => message.content);
  assert.ok(
    system!.startsWith(
      "You design one costume for a character in an otome story: a maid costume, made for this one person.\n",
    ),
  );
  assert.ok(user!.includes("WHO WEARS IT: Kai (he/him/his), "));
  assert.ok(user!.endsWith(`Design Kai's maid costume now. ${REMINDER}`));
  const look = { name: "Harbour Parlour Maid", outfitLine: "black maid dress, white apron, lace headband" };
  const item = await costumeOf(t, id);
  assert.deepEqual(
    { kind: item.kind, banner: item.banner, li: item.li, title: item.title, look: item.look, story: item.story },
    { kind: "his-look5", banner: COSTUME_BANNER, li: KAI, title: look.name, look, story: { key } },
    "the look as written, tidied, and its name as the item's title",
  );
  assert.equal(item.art, null, "no image connection: nothing is set to paint");
  const state = await t.state();
  assert.deepEqual(state.owned.items, [id]);
  assert.deepEqual(state.owned.unseen, [id]);
  const chapter = (await t.store.readDoc(chapterId(t.runId, key), normalizeChapter))!;
  assert.equal(chapter.li, KAI);
  assert.equal(chapter.connectionId, "", "no planning call wrote the scene");
  assert.ok(
    chapter.nodes[0]!.guide.startsWith(
      `Kai wears a new look for the first time: "${look.name}" (${look.outfitLine}). The protagonist sees Kai in it`,
    ),
    chapter.nodes[0]!.guide,
  );
  const his = await wardrobeLook(t, KAI, id);
  assert.deepEqual(
    {
      name: his.name,
      description: his.description,
      costume: his.costume,
      new: his.new,
      unopened: his.unopened,
      item: his.item,
      story: his.story,
    },
    {
      name: look.name,
      description: look.outfitLine,
      costume: "maid",
      new: true,
      unopened: false,
      item: { kind: "his-look5", rarity: 5, title: look.name },
      story: { key },
    },
  );

  // The same request again answers as before: nothing charged, nothing written twice.
  const replay = await buy({ costume: "maid", owner: KAI, requestId: "s-cos-00001" });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.equal(replay.body.starlight, 1500);
  assert.deepEqual([replay.body.item, replay.body.story], [id, { key }]);
  assert.equal(t.calls.length, 1, "a look already written is never written again");
  const twice = await buy({ costume: "maid", owner: KAI });
  assert.equal(twice.status, 409);
  assert.equal(twice.body.code, "conflict");

  // For the protagonist: a 5★ look of their own, first seen by the love interest picked for it.
  const mineId = costumeItemId("maid", COSTUME_ME);
  const mine = await buy({ costume: "maid", owner: "me", seenBy: MIR });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.starlight, 500);
  assert.deepEqual([mine.body.item, mine.body.story], [mineId, { key: `story-${mineId}` }]);
  assert.ok(t.calls[1]!.messages[1]!.content.includes("WHO WEARS IT: Ines (she/her/her), "));
  const hers = await costumeOf(t, mineId);
  assert.deepEqual([hers.kind, hers.li, hers.coupleWith], ["her-look5", MIR, undefined]);
  const scene = (await t.store.readDoc(chapterId(t.runId, `story-${mineId}`), normalizeChapter))!;
  assert.equal(scene.li, MIR);
  assert.deepEqual(scene.nodes[0]!.cast, [MIR]);
  assert.ok(
    scene.nodes[0]!.guide.startsWith(
      'The protagonist wears a new look for the first time, in place of what they wear now: "Tide Maid" (navy maid dress, sailor collar). Mireille sees the protagonist in it',
    ),
    scene.nodes[0]!.guide,
  );
  assert.equal((await wardrobeLook(t, COSTUME_ME, mineId)).costume, "maid");

  const poor = await buy({ costume: "bunny", owner: SOL });
  assert.equal(poor.status, 409);
  assert.equal(poor.body.code, "insufficient");
  assert.equal(t.calls.length, 2);
  assert.equal(t.paid.length, 0);
});

test("a costume whose look could not be written is still theirs, and its first open writes it", async () => {
  const look = { name: "Lantern Swimsuit", outfitLine: "striped swim trunks, open linen shirt, sandals" };
  const t = await shopWorld("r-shop10-jjjjjj", { replies: [new Error("the provider is down"), json(look)] });
  await t.setStarlight(1000);
  const id = costumeItemId("swimsuit", SOL);
  const bought = await t.call("POST", "/runs/:run/shop/costumes", { costume: "swimsuit", owner: SOL });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.deepEqual(
    [bought.body.starlight, bought.body.item, bought.body.lookWaits, "story" in bought.body],
    [0, id, true, false],
    "the purchase stands",
  );
  assert.ok(
    t.logs.some((entry) => entry.level === "warn" && entry.args.includes("the provider is down")),
    "the failure is logged",
  );
  assert.deepEqual((await t.state()).owned.items, [id]);
  const waiting = await wardrobeLook(t, SOL, id);
  assert.deepEqual(
    [waiting.name, waiting.description, waiting.costume, waiting.unopened, waiting.wearable],
    ["", undefined, "swimsuit", true, false],
    "named by its costume, and unopened, until its look is written",
  );

  const opened = await openItem(t.deps, t.runId, id, { debugMode: true });
  assert.equal(opened.item.look?.name, look.name);
  assert.equal(opened.item.title, look.name);
  assert.deepEqual(opened.story, { key: `story-${id}` }, "and its first-wear scene with it");
  assert.equal(t.calls.length, 2);
  await openItem(t.deps, t.runId, id, { debugMode: true });
  assert.equal(t.calls.length, 2, "a later open writes nothing more");
  const written = await wardrobeLook(t, SOL, id);
  assert.deepEqual([written.name, written.description, written.unopened], [look.name, look.outfitLine, false]);
});

test("a costume's item is saved before the write that buys it, so a purchase stopped at either write charges nothing", async () => {
  const runKey = "r-shop14-nnnnnn";
  const t = await shopWorld(runKey, {
    replies: [json({ name: "Tide Maid", outfitLine: "navy maid dress, sailor collar" })],
  });
  await t.setStarlight(1000);
  const id = costumeItemId("maid", COSTUME_ME);
  // A store whose next write of the document `stop` names fails, as a process stopped there would.
  let stop = "";
  const stopped = (doc: string) => {
    if (doc !== stop) return null;
    stop = "";
    return Promise.reject(new Error("the store is down"));
  };
  const store: typeof t.store = {
    ...t.store,
    mutateDoc: (target, ...rest) => stopped(target.id) ?? t.store.mutateDoc(target, ...rest),
    updateDoc: (target, ...rest) => stopped(target.id) ?? t.store.updateDoc(target, ...rest),
  };
  const call = shopRoutes({ ...t.deps, store }, runKey);
  const buy = (seenBy: string) => call("POST", "/runs/:run/shop/costumes", { costume: "maid", owner: "me", seenBy });
  const untouched = async (message: string) => {
    const state = await t.state();
    assert.deepEqual(
      [state.wallet.starlight, state.owned.items, state.owned.unseen, state.purchases],
      [1000, [], [], []],
      message,
    );
  };

  stop = itemId(t.runId, id);
  assert.equal((await buy(KAI)).status, 500);
  await untouched("no item saved: nothing is charged, owned or new");

  stop = stateId(t.runId);
  assert.equal((await buy(KAI)).status, 500);
  await untouched("the item saved and the write stopped: nothing is charged, owned or new");
  assert.equal((await costumeOf(t, id)).li, KAI, "its item is saved, and nobody owns it");
  const { body: wardrobe } = await t.call("GET", "/runs/:run/wardrobe");
  assert.equal(
    wardrobe.me.some((look: LookView) => look.id === id),
    false,
    "the Wardrobe does not list it",
  );
  assert.equal(t.calls.length, 0, "and no look was written for it");

  const bought = await buy(MIR);
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.deepEqual([bought.body.starlight, bought.body.item, bought.body.story], [0, id, { key: `story-${id}` }]);
  const hers = await costumeOf(t, id);
  assert.deepEqual([hers.li, hers.look?.name], [MIR, "Tide Maid"], "who sees it first is the buyer's pick");
  assert.deepEqual((await t.state()).owned.items, [id]);
});

test("the protagonist's costume is designed over their everyday look: their own, or else their bible's", async () => {
  const t = await shopWorld("r-shop15-oooooo", {
    replies: [
      json({ name: "Tide Maid", outfitLine: "navy maid dress, sailor collar" }),
      json({ name: "Night Hare", outfitLine: "black latex bodysuit, satin ears" }),
    ],
  });
  await t.setStarlight(2000);
  const setPlayer = (change: (player: ReturnType<typeof normalizePlayer>) => ReturnType<typeof normalizePlayer>) =>
    t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, change);
  const fromBible = fakePlayerBible().look.outfitLine;
  assert.ok(fromBible);
  await setPlayer((player) => ({ ...player, look: { ...player.look, outfitLine: "" }, bible: fakePlayerBible() }));
  const buy = (costume: string) => t.call("POST", "/runs/:run/shop/costumes", { costume, owner: "me", seenBy: MIR });
  assert.equal((await buy("maid")).status, 200);
  const everyday = () => /^Everyday look: (.*)$/m.exec(t.calls[0]!.messages[1]!.content)?.[1];
  assert.equal(
    everyday(),
    fromBible,
    "the bible's outfit when the protagonist has none of their own (review of #2588)",
  );

  await setPlayer((player) => ({ ...player, look: { ...player.look, outfitLine: "red scarf, grey coat" } }));
  assert.equal((await buy("bunny")).status, 200);
  const calls = t.calls.filter((call) => call.messages[1]!.content.includes("WHO WEARS IT: "));
  assert.match(calls[1]!.messages[1]!.content, /^Everyday look: red scarf, grey coat$/m, "their own look comes first");
});

test("the kink suit is written from its wearer's own tastes, and sold only to someone whose tastes are written", async () => {
  const t = await shopWorld("r-shop11-kkkkkk", {
    content: NSFW,
    replies: [json({ name: "Night Harness", outfitLine: "black leather harness, long gloves, tall boots" })],
  });
  await t.setStarlight(3000);
  const buy = (body: object) => t.call("POST", "/runs/:run/shop/costumes", body);
  const refused = await buy({ costume: "kink", owner: KAI });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.code, "locked", "no tastes written: refused");
  assert.equal((await t.state()).wallet.starlight, 3000, "before anything is charged");

  await t.setUnit(KAI, (unit) => ({
    ...unit,
    outfitLine: "black greatcoat",
    bible: { ...unit.bible!, intimacy: { preferences: ["rope", "praise"], attractions: ["gloved hands"] } },
  }));
  const bought = await buy({ costume: "kink", owner: KAI });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.item, costumeItemId("kink", KAI));
  assert.equal(t.calls.length, 1);
  const [system, user] = t.calls[0]!.messages.map((message) => message.content);
  assert.ok(
    system!.startsWith(
      "You design one costume for a character in an adult otome story: a kink suit, a fetish outfit made for this one person from their own tastes in sex and intimacy.\n",
    ),
  );
  assert.equal(
    user,
    [
      "WHO WEARS IT: Kai (he/him/his), person.",
      "Everyday look: black greatcoat",
      "KAI'S TASTES: into rope; praise; drawn to gloved hands",
      `Design Kai's kink suit now. ${REMINDER}`,
    ].join("\n"),
    "their tastes, and nothing of the world",
  );

  // The protagonist has no tastes written, so none for them; and none is sold once Heat is lowered.
  const mine = await buy({ costume: "kink", owner: "me", seenBy: KAI });
  assert.equal(mine.body.code, "locked");
  await t.setUnit(MIR, (unit) => ({
    ...unit,
    bible: { ...unit.bible!, intimacy: { preferences: [], attractions: ["a steady voice"] } },
  }));
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    content: defaultContent(),
  }));
  const lowered = await buy({ costume: "kink", owner: MIR });
  assert.equal(lowered.status, 409);
  assert.equal(lowered.body.code, "locked", "the server refuses it under SFW Heat");
  assert.deepEqual((await t.state()).owned.items, [costumeItemId("kink", KAI)], "and the one bought stays owned");
  assert.equal((await t.state()).wallet.starlight, 2000);
});

test("Underwear is given once, the protagonist's at once and a love interest's at level 5, and its first open writes its look", async () => {
  const look = { name: "Plain Cotton Set", outfitLine: "white cotton bralette, matching briefs" };
  const level = levelFloor(UNDERWEAR_LEVEL);
  const t = await shopWorld("r-shop12-llllll", {
    lis: { [KAI]: { stage: 2, points: level }, [MIR]: { stage: 2, points: level - 1 } },
    replies: [json(look)],
  });
  const give = async () => ensureUnderwear(t.deps, t.runId, (await readRun(t.store, t.runId))!);
  const mine = costumeItemId("underwear", COSTUME_ME);
  const his = costumeItemId("underwear", KAI);
  const { starlight } = (await t.state()).wallet;
  await give();
  const state = await t.state();
  assert.deepEqual(state.owned.items, [mine, his], "not Mireille's at level 4, nor Sol's at level 1");
  assert.deepEqual(state.owned.unseen, [mine, his]);
  assert.deepEqual(Object.keys(state.owned.at), [mine, his]);
  assert.equal(state.wallet.starlight, starlight, "given, never sold");
  const [hers, kais] = [await costumeOf(t, mine), await costumeOf(t, his)];
  assert.deepEqual(
    [hers.kind, hers.li, hers.title, hers.banner, hers.look, hers.story],
    ["her-look4", null, "Underwear", COSTUME_BANNER, undefined, null],
  );
  assert.deepEqual([kais.kind, kais.li, kais.look], ["his-look4", KAI, undefined]);
  assert.equal(t.calls.length, 0, "giving it calls no model");

  const revision = () => t.fake.rows.get(stateId(t.runId))!.revision;
  const before = revision();
  await give();
  assert.equal(revision(), before, "given once: a later read writes nothing");
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (current) => ({
    ...current,
    lis: { ...current.lis, [MIR]: { ...current.lis[MIR]!, points: level } },
  }));
  await give();
  assert.deepEqual((await t.state()).owned.items, [mine, his, costumeItemId("underwear", MIR)], "hers at level 5");

  // A plain look: named by its costume until its first open writes its look, in one call however many ask.
  const waiting = await wardrobeLook(t, COSTUME_ME, mine);
  assert.deepEqual(
    [waiting.name, waiting.costume, waiting.unopened, waiting.new, waiting.item?.kind, "story" in waiting],
    ["", "underwear", true, true, "her-look4", false],
  );
  const [first, second] = await Promise.all([
    openItem(t.deps, t.runId, mine, { debugMode: true }),
    openItem(t.deps, t.runId, mine, { debugMode: true }),
  ]);
  assert.equal(t.calls.length, 1, "two opens at once share one call");
  assert.deepEqual([first.item.look, second.item.look], [{ name: look.name }, { name: look.name }]);
  assert.equal(first.story, null, "no scene");
  const [system, user] = t.calls[0]!.messages.map((message) => message.content);
  assert.ok(
    system!.startsWith(
      "You design one costume for a character in an otome story: a set of underwear, made for this one person.\n",
    ),
  );
  assert.ok(user!.endsWith(`Design Ines's underwear now. ${REMINDER}`));
  assert.deepEqual([(await costumeOf(t, mine)).title, (await costumeOf(t, mine)).look], [look.name, look]);
  const written = await wardrobeLook(t, COSTUME_ME, mine);
  assert.deepEqual([written.name, written.description, written.unopened], [look.name, look.outfitLine, false]);
  assert.equal(t.paid.length, 0, "no image connection: nothing is painted");
});

test("a bought costume is painted as any look is: once, in the background, or held for the tap by prompt review", async () => {
  const look = { name: "Midnight Bunny", outfitLine: "black latex bunny suit, satin ears, bow tie cuffs" };
  const t = await shopWorld("r-shop13-mmmmmm", {
    images: {},
    replies: [json(look), json({ name: "Rose Bunny", outfitLine: "pink latex bunny suit" })],
  });
  await t.setStarlight(2000);
  const id = costumeItemId("bunny", KAI);
  const bought = await t.call("POST", "/runs/:run/shop/costumes", { costume: "bunny", owner: KAI });
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  await until(async () => (await costumeOf(t, id)).art?.state === "ready", "the costume's paint");
  assert.equal(t.paid.length, 1, "one paid image");
  assert.ok(t.outfitCalls[0]!.prompt.includes(look.outfitLine), "the look as written");
  assert.match(t.outfitCalls[0]!.prompt, /safe for work, fully clothed, adult person/, "a look's own tags");
  await until(async () => (await t.unit(KAI)).outfits.some((outfit) => outfit.id === id), "it joins his outfits");
  assert.equal((await wardrobeLook(t, KAI, id)).wearable, true);

  const held = await t.call("POST", "/runs/:run/shop/costumes", {
    costume: "bunny",
    owner: MIR,
    reviewImagePrompts: true,
  });
  assert.equal(held.status, 200, JSON.stringify(held.body));
  assert.equal((await costumeOf(t, costumeItemId("bunny", MIR))).art?.state, "waiting-consent");
  await t.settle();
  assert.equal(t.paid.length, 1, "nothing more is painted before the tap");
  await cutoutsSettled();
});

test("the costume prompts carry the approved wording, the wearer and (the kink suit) their tastes", () => {
  const world = {
    ...normalizeWorld(undefined),
    title: "The Lantern Court",
    setting: "A harbour city.",
    language: "Polish",
  };
  const wearer = { name: "Kai", pronouns: HE, presentation: "man" as const, outfitLine: "black greatcoat" };
  const shape = [
    "Reply with ONLY this JSON object:",
    '{"name": "<2–4 words>", "outfitLine": "<English outfit tags>"}',
    "RULES",
  ];
  const shared = [
    "- name is written in Polish. outfitLine is always English.",
    OUTFIT_RULE,
    "- It stays a complete clothed look: it may be revealing, never nude.",
    "",
    "CONTENT CONTRACT",
  ];
  for (const [costume, thing, task] of [
    ["maid", "a maid costume", "maid costume"],
    ["bunny", "a latex bunny suit", "latex bunny suit"],
    ["swimsuit", "a swimsuit", "swimsuit"],
    ["underwear", "a set of underwear", "underwear"],
  ] as const) {
    const [system, user] = costumeMessages({ costume, world, wearer });
    assert.deepEqual([system!.role, user!.role], ["system", "user"]);
    const lines = system!.content.split("\n");
    assert.deepEqual(
      lines.slice(0, 10),
      [
        `You design one costume for a character in an otome story: ${thing}, made for this one person.`,
        ...shape,
        `- It is plainly ${thing}: its style, colours and accessories suit who this person is and the world they live in.`,
        ...shared,
      ],
      costume,
    );
    assert.deepEqual(lines.slice(-2), [
      "",
      "IMAGE TAGS the outfit line must fit: safe for work, fully clothed, adult man.",
    ]);
    assert.equal(
      user!.content,
      [
        "WORLD: The Lantern Court",
        "A harbour city.",
        "WHO WEARS IT: Kai (he/him/his), man.",
        "Everyday look: black greatcoat",
        `Design Kai's ${task} now. ${REMINDER}`,
      ].join("\n"),
      costume,
    );
  }

  // The kink suit: the wearer's tastes in place of the world, and a protagonist with no name or everyday look.
  const adult = { ...world, content: NSFW, language: "" };
  const nameless = { ...wearer, name: "", outfitLine: "" };
  const [system, user] = costumeMessages({
    costume: "kink",
    world: adult,
    wearer: nameless,
    tastes: { preferences: ["rope", "praise"], attractions: [] },
  });
  const lines = system!.content.split("\n");
  assert.deepEqual(lines.slice(0, 7), [
    "You design one costume for a character in an adult otome story: a kink suit, a fetish outfit made for this one person from their own tastes in sex and intimacy.",
    ...shape,
    "- The suit follows the tastes given below: its materials, cut and accessories come from them, and it suits who this person is.",
    "- name is written in English. outfitLine is always English.",
    OUTFIT_RULE,
  ]);
  assert.equal(
    user!.content,
    [
      "WHO WEARS IT: The protagonist (he/him/his), man.",
      "THE PROTAGONIST'S TASTES: into rope; praise",
      `Design the protagonist's kink suit now. ${REMINDER}`,
    ].join("\n"),
  );
  const drawn = costumeMessages({
    costume: "kink",
    world: adult,
    wearer,
    tastes: { preferences: [], attractions: ["gloved hands", "a low voice"] },
  })[1]!.content;
  assert.ok(drawn.includes("\nKAI'S TASTES: drawn to gloved hands; a low voice\n"), drawn);
});

test("a bought figurine can be repainted in the Shop: keeps the old picture while painting/failed, cuts out the new one, and deletes the replaced image", async () => {
  let holdSecond: (() => void) | null = null;
  let failCall = 0;
  const t = await shopWorld("r-shop08-hhhhhh", {
    images: {},
    before: (_call, n) => {
      if (n === 2) return new Promise<void>((resolve) => (holdSecond = resolve));
      if (n === failCall) throw new Error("temporary provider outage");
    },
  });
  await t.setStarlight(10000);

  // Refused before buying.
  const locked = await t.tap(KAI, { repaint: true });
  assert.deepEqual([locked.status, locked.body.code], [409, "locked"]);

  // Buy and let the initial paint + cutout finish.
  await t.buy(KAI);
  await t.painted(KAI);
  await until(() => t.cuts.length === 1, "first cutout");
  await cutoutsSettled();
  const initial = await t.shown(KAI);
  assert.equal(initial.art.state, "ready");
  const initialUrl = initial.art.url as string;
  const initialRef = initial.art.ref as string;
  const initialCut = initial.url as string;
  assert.equal(t.paid.length, 1);

  // A tap without `repaint: true` never repaints a ready figurine.
  const noop = await t.tap(KAI);
  assert.equal(noop.body.art.url, initialUrl);
  assert.equal(t.paid.length, 1);

  // Explicit repaint (`repaint: true`): concurrent taps pay once, and the old picture stays visible while painting.
  const firstRepaint = t.tap(KAI, { repaint: true, prompt: "kai figurine holding a lantern", negativePrompt: "" });
  await until(() => !!holdSecond, "repaint in flight");
  const duplicateRepaint = t.tap(KAI, { repaint: true });

  const duringShop = await t.shown(KAI);
  assert.equal(duringShop.art.state, "pending");
  assert.equal(duringShop.art.url, initialUrl, "the old picture stays on the record while repainting");
  assert.equal(duringShop.url, initialCut, "the Shop keeps showing the old cut-out while repainting");
  const duringHome = (await t.call("GET", "/runs/:run/home")).body.figurines;
  assert.deepEqual(
    duringHome.map((entry: { li: string; url: string }) => [entry.li, entry.url]),
    [[KAI, initialCut]],
    "Home keeps showing the old figurine while repainting",
  );

  holdSecond!();
  const [repainted, deduped] = await Promise.all([firstRepaint, duplicateRepaint]);
  assert.equal(repainted.status, 200, JSON.stringify(repainted.body));
  assert.equal(repainted.body.art.state, "ready");
  assert.notEqual(repainted.body.art.url, initialUrl, "a fresh image replaced the old one");
  assert.deepEqual(deduped.body.art, repainted.body.art, "concurrent repaint taps share one paint");
  assert.equal(t.paid.length, 2, "only one paid call for both concurrent taps");
  assert.match(t.outfitCalls[1]!.prompt, /^kai figurine holding a lantern, /, "edited prompt is respected on repaint");
  assert.deepEqual(
    t.deleted,
    [initialRef.slice("global-gallery:".length)],
    "replaced figurine image leaves the gallery",
  );

  await until(() => t.cuts.includes(repainted.body.art.url), "new figurine cutout");
  await cutoutsSettled();
  const after = await t.shown(KAI);
  assert.equal(after.art.state, "ready");
  assert.notEqual(after.url, initialCut, "the Shop displays the new figurine's cut-out");

  // A failed repaint keeps the current picture on screen and allows Retry to paint a new one.
  failCall = 3;
  const failed = await t.tap(KAI, { repaint: true });
  assert.equal(failed.body.art.state, "failed");
  assert.equal(failed.body.art.url, after.art.url, "failed repaint preserves the existing picture");
  assert.equal((await t.shown(KAI)).url, after.url, "the Shop still displays the kept cut-out after failure");
  assert.equal(t.deleted.length, 1, "the kept image was not deleted");

  const recovered = await t.tap(KAI);
  assert.equal(recovered.body.art.state, "ready");
  assert.notEqual(recovered.body.art.url, after.art.url, "Retry after a failed repaint replaces the picture");
  assert.equal(t.paid.length, 4);
  assert.equal(t.deleted.length, 2, "the previous image is released once recovery succeeds");
  await cutoutsSettled();
});
