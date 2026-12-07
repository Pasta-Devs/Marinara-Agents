// ──────────────────────────────────────────────
// Otome Hearth: the Shop in Wish (#2128): gifts for dates, each love interest's figurine and (#2583) costumes, paid for
// with Starlight
// ──────────────────────────────────────────────
// GET  /runs/:run/shop                            → ShopView: Starlight, the gifts offered under the story's Heat
//                                                   (price, how many she owns) and each love interest's figurine
//                                                   (its paint and picture, bought, its scene). It queues the free
//                                                   cut-out of a painted figurine that has none, and paints nothing.
//                                                   #2542: once the Hearth is unlocked, `home`: every banner's piece
//                                                   for her home (its price, whether it is sold). #2583: `costumes`:
//                                                   the costumes offered under the story's Heat, each with the people
//                                                   it can be bought for (the protagonist, then the cast: who has it,
//                                                   and for the kink suit who has no tastes written), sold out once
//                                                   everyone has it
// POST /runs/:run/shop/gifts {gift, requestId?}   → ShopBuyResult {starlight, shop}: one more of that gift
// POST /runs/:run/shop/home {piece, requestId?}   → ShopBuyResult {starlight, shop}: #2542, that piece for her home,
//                                                   once: hers to place from then on (S/hearth/hearth.ts)
// POST /runs/:run/shop/figurines/:li {requestId?, reviewImagePrompts?} → ShopBuyResult {starlight, shop, story}: their
//                                                   figurine, once, the scene it unlocks (S/items/character-story.ts
//                                                   figurineStoryChapter) and, with an image connection, its one
//                                                   paid image (#2138, S/art/figurine.ts), claimed and then painted
//                                                   in the background
// POST /runs/:run/shop/figurines/:li/art {prompt?, negativePrompt?, repaint?} → {art}; the tap: Ask's consent, a
//                                                   reviewed prompt, Retry, or (with `repaint`) repainting a ready
//                                                   figurine. Waits for the paint; never pays twice
// POST /runs/:run/shop/figurines/:li/art/prompt   → {prompt, negativePrompt}; for the prompt review
// POST /runs/:run/shop/costumes {costume, owner, seenBy?, requestId?, reviewImagePrompts?} → ShopBuyResult {starlight,
//                                                   shop, item, story?, lookWaits?}: #2583, that costume for `owner`
//                                                   ("me", or a love interest's id), once each (SH/costumes.ts,
//                                                   S/items/costume.ts): a 5★ look in their wardrobe, `item` its id.
//                                                   One model call writes its look (the kink suit's from the wearer's
//                                                   own tastes); then its paint is claimed as a look's first open
//                                                   claims it, and its first-wear scene saved (`story`; the
//                                                   protagonist's own is with `seenBy`, the love interest who sees
//                                                   them in it first). `lookWaits`: bought, but the look's call
//                                                   failed or was cancelled; opening it in the Wardrobe writes it
// A purchase is one revision-checked write of the state (applyPurchase): 409 `insufficient` changes nothing, 409
// `locked` refuses the aphrodisiac under SFW Heat (the client hides it too, but is never trusted), 409 `conflict` a
// second figurine of the same love interest, and 404 an unknown gift or love interest. #2542, a home piece: 409
// `locked` before the Hearth is unlocked, 409 `conflict` for one already hers, 404 for a piece no banner wrote. A
// request id seen before answers as that purchase did and charges nothing, so a double tap or a lost answer pays once
// (and a figurine is claimed once). Buying a gift, a figurine or a home piece never calls a model, and no purchase
// waits for a paint: until a figurine is painted, the shelf shows their portrait frame. The art routes answer 404 for
// no such love interest, 409 `locked` before the figurine is bought and 503 `no-connection` (the tap) without an image
// connection.
// #2583, a costume: 404 an unknown costume, or an owner (or `seenBy`) who is not a love interest of the cast with a
// bible; 400 `bad-request` the protagonist's own without `seenBy`; 409 `locked` the kink suit under SFW Heat, or for
// someone whose tastes are not written (refused before anything is charged); 409 `conflict` one they already have, or
// a world still being forged. Its item is saved before the write that buys it, as every grant saves its item first: a
// purchase stopped between the two charged nothing and leaves an item nobody owns, which no view lists and the next
// purchase of it replaces (so who sees the protagonist's own first is the buyer's pick). Everything after the write
// only adds to it, each part once, and the same request sent again does whatever is missing: a look that could not be
// written is answered with `lookWaits`, never as an error, and nothing is charged twice. One stopped after the write
// is in their wardrobe all the same, and its first open there writes its look, paint and scene.
// ponytail: a figurine's scene is saved just after the write that bought it; a process stopped between the two leaves a
// bought figurine with no scene until the same request is sent again (the client keeps its id until answered). The
// upgrade path is GET /shop saving any missing scene of a bought figurine.
import { z } from "zod";
import type { LiId, RunState } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import type { ContentSettings } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  COSTUME_COST,
  COSTUME_ME,
  costumeItemId,
  costumesFor,
  isShopCostumeId,
  type CostumeOwner,
  type ShopCostumeId,
} from "../../../../../client/src/features/otome-forge/shared/costumes.js";
import {
  HEARTH_PRICES,
  isStarterPiece,
  type HomePiece,
} from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  FIGURINE_COST,
  GIFT_PRICES,
  figurineSceneKey,
  giftsFor,
  isGiftId,
  type GiftId,
  type ShopBuyResult,
  type ShopView,
} from "../../../../../client/src/features/otome-forge/shared/shop.js";
import {
  figurineArtPrompt,
  figurinePicture,
  paintFigurineNow,
  queueFigurineArt,
  queueFigurineCutouts,
} from "../art/figurine.js";
import { queueItemArt } from "../art/outfits.js";
import { updateIfChanged } from "../art/paint.js";
import { assertUnlocked, bannerPieces, hearthOf, hearthUnlocked } from "../hearth/hearth.js";
import {
  OtomeForgeError,
  debugModeOf,
  liParam,
  parseBody,
  reviewModeOf,
  runParam,
  type OtomeRequest,
  type RegisterRoutes,
  type RouteDeps,
} from "../http.js";
import { runDocTarget, stateId } from "../ids.js";
import { ensureFigurineStory, ensureItemStory } from "../items/character-story.js";
import { costumeItem, ensureCostumeLook, saveCostume, tastesOf } from "../items/costume.js";
import { STATE_LIMITS, keepNewest, normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { cancellable } from "../story/beats.js";
import { ArtBody } from "./items.js";

const RequestId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,80}$/)
  .optional();
const GiftBody = z.object({ gift: z.string().min(1).max(40), requestId: RequestId });
const FigurineBody = z.object({ requestId: RequestId });
const FigurineArtBody = ArtBody.extend({ repaint: z.boolean().optional() });
const HomeBody = z.object({ piece: z.string().min(1).max(80), requestId: RequestId });
const CostumeBody = z.object({
  costume: z.string().min(1).max(40),
  owner: z.string().min(1).max(80),
  seenBy: z.string().min(1).max(80).optional(),
  requestId: RequestId,
});

/** #2583: a costume for one person; `seenBy`, for the protagonist's own, is the love interest who sees it first. */
type CostumePurchase = { costume: ShopCostumeId; owner: CostumeOwner; seenBy?: LiId };

/**
 * What one purchase buys: one gift, a love interest's figurine, (#2542) a piece for her home, or (#2583) a costume for
 * one person.
 */
export type Purchase =
  { gift: GiftId } | { figurine: LiId } | { home: Pick<HomePiece, "id" | "kind"> } | CostumePurchase;

export interface PurchaseRequest {
  purchase: Purchase;
  /** The world's content settings: the aphrodisiac and the kink suit are sold only under NSFW Heat. */
  content: Pick<ContentSettings, "heat">;
  /** The client's id for this purchase; a second request with it answers with the first and changes nothing. */
  requestId?: string;
  at: string;
}

const runNotFound = () => new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
const liNotFound = () => new OtomeForgeError(404, "No such love interest.", "not-found");
const insufficient = () => new OtomeForgeError(409, "Not enough Starlight for this purchase.", "insufficient");
const noSeenBy = () =>
  new OtomeForgeError(400, "A costume of your own needs the love interest who sees it first.", "bad-request");

/**
 * How the state's purchase records name what was bought. The protagonist's own costume names who sees it first too: a
 * request id sent again with someone else is refused, not answered with the first one's scene.
 */
const whatOf = (purchase: Purchase) =>
  "gift" in purchase
    ? purchase.gift
    : "home" in purchase
      ? `home:${purchase.home.id}`
      : "costume" in purchase
        ? `costume:${purchase.costume}:${purchase.owner}${purchase.seenBy ? `:${purchase.seenBy}` : ""}`
        : `figurine:${purchase.figurine}`;

/**
 * The state after one purchase (pure): Starlight charged, the gift counted, the figurine dated, the home piece hers or
 * the costume's item owned (and new, as a pull's), the purchase kept by its request id. Every refusal throws before
 * anything changes (see the header). A request id seen before returns the state unchanged with `replayed`.
 */
export function applyPurchase(
  state: RunState,
  { purchase, content, requestId, at }: PurchaseRequest,
): { state: RunState; replayed: boolean } {
  const what = whatOf(purchase);
  const earlier = requestId ? state.purchases.find((entry) => entry.id === requestId) : undefined;
  if (earlier) {
    if (earlier.what !== what) {
      throw new OtomeForgeError(400, "That request id belongs to another purchase.", "bad-request");
    }
    return { state, replayed: true };
  }
  let cost: number;
  let owned = state.owned;
  let hearth = state.hearth;
  if ("home" in purchase) {
    const { id, kind } = purchase.home;
    assertUnlocked(state);
    const mine = hearthOf(state);
    if (isStarterPiece(id) || mine.owned.includes(id)) {
      throw new OtomeForgeError(409, "That piece is already yours.", "conflict");
    }
    cost = HEARTH_PRICES[kind];
    hearth = { ...mine, owned: [...mine.owned, id] };
  } else if ("gift" in purchase) {
    const { gift } = purchase;
    if (!giftsFor(content).includes(gift)) {
      throw new OtomeForgeError(409, "That gift is sold only under NSFW Heat.", "locked");
    }
    cost = GIFT_PRICES[gift];
    owned = { ...state.owned, gifts: { ...state.owned.gifts, [gift]: (state.owned.gifts[gift] ?? 0) + 1 } };
  } else if ("costume" in purchase) {
    const { costume, owner, seenBy } = purchase;
    if (!costumesFor(content).includes(costume)) {
      throw new OtomeForgeError(409, "That costume is sold only under NSFW Heat.", "locked");
    }
    // Who must be one of the story's love interests: its wearer, or (the protagonist's own) who sees it first.
    if (owner === COSTUME_ME && !seenBy) throw noSeenBy();
    const li = owner === COSTUME_ME ? seenBy : owner;
    if (!li || !Object.hasOwn(state.lis, li)) throw liNotFound();
    const id = costumeItemId(costume, owner);
    if (state.owned.items.includes(id)) throw new OtomeForgeError(409, "They already have that costume.", "conflict");
    cost = COSTUME_COST;
    owned = {
      ...state.owned,
      items: [...state.owned.items, id],
      at: { ...state.owned.at, [id]: at },
      unseen: [...state.owned.unseen, id],
    };
  } else {
    const li = purchase.figurine;
    if (!state.lis[li]) throw liNotFound();
    if (state.owned.figurines[li]) throw new OtomeForgeError(409, "Their figurine is already yours.", "conflict");
    cost = FIGURINE_COST;
    owned = { ...state.owned, figurines: { ...state.owned.figurines, [li]: at } };
  }
  if (state.wallet.starlight < cost) throw insufficient();
  return {
    state: {
      ...state,
      wallet: { ...state.wallet, starlight: state.wallet.starlight - cost },
      owned,
      ...(hearth ? { hearth } : {}),
      purchases: requestId
        ? keepNewest([...state.purchases, { id: requestId, what, at }], STATE_LIMITS.purchases)
        : state.purchases,
    },
    replayed: false,
  };
}

/**
 * The Shop as the client shows it. `pieces` are every banner's piece for her home (S/hearth/hearth.ts bannerPieces),
 * listed once the Hearth is unlocked. #2583: a costume's people are the protagonist, then the cast, and it is sold out
 * once each of them has it, so one more love interest puts it on sale again.
 */
export function shopView(
  runId: string,
  run: Pick<RunDocuments, "world" | "units" | "player">,
  state: RunState,
  pieces: readonly HomePiece[] = [],
): ShopView {
  const mine = hearthOf(state).owned;
  // The cast's love interests with a bible, in cast order (readRun reads them so).
  const cast = run.units.filter((unit) => !!unit.bible);
  const people: Array<{ owner: CostumeOwner; name: string; accent?: string }> = [
    { owner: COSTUME_ME, name: "" },
    ...cast.map((unit) => ({ owner: unit.id, name: unit.name, accent: unit.accent })),
  ];
  return {
    starlight: state.wallet.starlight,
    gifts: giftsFor(run.world.content).map((id) => ({ id, price: GIFT_PRICES[id], owned: state.owned.gifts[id] ?? 0 })),
    figurines: cast.map((unit) => {
      const owned = !!state.owned.figurines[unit.id];
      return {
        li: unit.id,
        name: unit.name,
        accent: unit.accent,
        ...figurinePicture(runId, unit),
        owned,
        ...(owned ? { story: { key: figurineSceneKey(unit.id) } } : {}),
      };
    }),
    figurineCost: FIGURINE_COST,
    costumes: costumesFor(run.world.content).map((id) => {
      const shelf = people.map((person) => ({
        ...person,
        owned: state.owned.items.includes(costumeItemId(id, person.owner)),
        // The kink suit is made from its wearer's own tastes: none written, none to buy.
        ...(id === "kink" && !tastesOf(run, person.owner) ? { locked: true as const } : {}),
      }));
      return { id, price: COSTUME_COST, people: shelf, soldOut: shelf.every((person) => person.owned) };
    }),
    ...(hearthUnlocked(state)
      ? {
          home: pieces.map((piece) => ({ ...piece, price: HEARTH_PRICES[piece.kind], owned: mine.includes(piece.id) })),
        }
      : {}),
  };
}

/** Every banner's piece for her home, read only once the Hearth is unlocked: before, the Shop lists none. */
const shelfPieces = (store: RouteDeps["store"], runId: string, state: RunState) =>
  hearthUnlocked(state) ? bannerPieces(store, runId) : Promise.resolve<HomePiece[]>([]);

/**
 * #2583: what follows the write that bought a costume, each part once however often the request is sent: its look (one
 * model call, in the run's Cancel scope), the claim of its paint and its first-wear scene. A look that could not be
 * written is answered as `lookWaits`: the costume is theirs, and its first open in the Wardrobe writes it.
 */
async function deliverCostume(
  deps: RouteDeps,
  request: OtomeRequest,
  runId: string,
  { costume, owner }: CostumePurchase,
): Promise<Pick<ShopBuyResult, "item" | "story" | "lookWaits">> {
  const id = costumeItemId(costume, owner);
  const debugMode = debugModeOf(request);
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const item = await cancellable(deps, runId, (signal) =>
    ensureCostumeLook(deps, runId, id, { debugMode, signal }),
  ).catch((error: unknown) => {
    deps.runtime.logger.warn("[otome-forge] The look of %s was not written: %s", id, reason(error));
    return null;
  });
  if (!item) return { item: id, lookWaits: true };
  try {
    await queueItemArt(deps, runId, item, { debugMode, review: reviewModeOf(request) });
  } catch (error) {
    // Bought all the same: its first open in the Wardrobe, or a tap on Paint there, paints it.
    deps.runtime.logger.warn("[otome-forge] The costume %s was not set to paint: %s", id, reason(error));
  }
  const chapter = await ensureItemStory(deps, runId, item, { debugMode });
  return { item: id, ...(chapter ? { story: { key: chapter.key } } : {}) };
}

/**
 * One purchase in one write of the state, then (a figurine) its scene and the claim of its paint, which then paints in
 * the background, or (a costume, whose item is saved before the write) deliverCostume; the run is read first for its
 * world and cast.
 */
async function buy(
  deps: RouteDeps,
  request: OtomeRequest,
  purchase: (run: RunDocuments, pieces: readonly HomePiece[]) => Purchase,
  requestId: string | undefined,
): Promise<ShopBuyResult> {
  const { runId } = runParam(request);
  const run = await readRun(deps.store, runId);
  if (!run) throw runNotFound();
  const pieces = await shelfPieces(deps.store, runId, run.state);
  const bought = purchase(run, pieces);
  const at = new Date().toISOString();
  const order = { purchase: bought, content: run.world.content, requestId, at };
  // #2583: a costume's item is saved before the write that buys it (see the header). The write's own refusals come
  // first, so a purchase that will be refused saves nothing; a replay's item is the one its purchase saved.
  if ("costume" in bought && !applyPurchase(run.state, order).replayed) {
    await saveCostume(deps, runId, costumeItem(bought.costume, bought.owner, bought.seenBy, at), { unowned: true });
  }
  const saved = await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (current) => {
    const outcome = applyPurchase(current, order);
    return outcome.replayed ? undefined : outcome.state;
  });
  if (!saved) throw runNotFound();
  // A figurine's scene is saved now, and its paint claimed (a replay does both if the first answer was lost first).
  const unit = "figurine" in bought ? run.units.find((entry) => entry.id === bought.figurine) : undefined;
  const story = unit ? { key: await ensureFigurineStory(deps, runId, unit) } : undefined;
  let units = run.units;
  if (unit) {
    try {
      const claimed = await queueFigurineArt(deps, runId, unit.id, {
        debugMode: debugModeOf(request),
        review: reviewModeOf(request),
      });
      if (claimed) units = units.map((entry) => (entry.id === claimed.id ? claimed : entry));
    } catch (error) {
      // Bought all the same: a tap on Paint in the Shop or the Wardrobe paints it.
      deps.runtime.logger.warn(
        "[otome-forge] The figurine of %s was not set to paint: %s",
        unit.id,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  // A costume's look, paint claim and scene follow its write too (a replay does whatever is still missing).
  const costume = "costume" in bought ? await deliverCostume(deps, request, runId, bought) : {};
  return {
    starlight: saved.value.wallet.starlight,
    shop: shopView(runId, { ...run, units }, saved.value, pieces),
    ...(story ? { story } : {}),
    ...costume,
  };
}

export const registerShopRoutes: RegisterRoutes = (router, deps) => {
  const { store, handle } = deps;

  router.get(
    "/runs/:run/shop",
    handle(async (request) => {
      const { runId } = runParam(request);
      const run = await readRun(store, runId);
      if (!run) throw runNotFound();
      const units = await queueFigurineCutouts(deps, runId, run.units);
      return shopView(runId, { ...run, units }, run.state, await shelfPieces(store, runId, run.state));
    }),
  );

  router.post(
    "/runs/:run/shop/home",
    handle(async (request) => {
      const { piece, requestId } = parseBody(HomeBody, request.body);
      return buy(
        deps,
        request,
        (run, pieces) => {
          assertUnlocked(run.state);
          const home = pieces.find((entry) => entry.id === piece);
          if (!home) throw new OtomeForgeError(404, "No such piece for your Hearth.", "not-found");
          return { home };
        },
        requestId,
      );
    }),
  );

  router.post(
    "/runs/:run/shop/gifts",
    handle(async (request) => {
      const { gift, requestId } = parseBody(GiftBody, request.body);
      if (!isGiftId(gift)) throw new OtomeForgeError(404, "No such gift.", "not-found");
      return buy(deps, request, () => ({ gift }), requestId);
    }),
  );

  router.post(
    "/runs/:run/shop/figurines/:li",
    handle(async (request) => {
      const { requestId } = parseBody(FigurineBody, request.body);
      const li = liParam(request);
      return buy(
        deps,
        request,
        (run) => {
          if (!run.units.some((unit) => unit.id === li && unit.bible)) throw liNotFound();
          return { figurine: li };
        },
        requestId,
      );
    }),
  );

  router.post(
    "/runs/:run/shop/costumes",
    handle(async (request) => {
      const { costume, owner, seenBy, requestId } = parseBody(CostumeBody, request.body);
      if (!isShopCostumeId(costume)) throw new OtomeForgeError(404, "No such costume.", "not-found");
      return buy(
        deps,
        request,
        (run) => {
          const mine = owner === COSTUME_ME;
          // A love interest of the cast with a bible: its wearer, or (the protagonist's own) who sees it first.
          if (mine && !seenBy) throw noSeenBy();
          const li = mine ? seenBy : owner;
          if (!run.units.some((unit) => unit.id === li && unit.bible)) throw liNotFound();
          // Refused before anything is charged: a kink suit is written from its wearer's own tastes.
          if (costume === "kink" && !tastesOf(run, owner)) {
            throw new OtomeForgeError(409, "Their tastes are not written yet.", "locked");
          }
          if (run.world.forge.phase !== "ready") {
            throw new OtomeForgeError(409, "The world is still being forged.", "conflict");
          }
          return { costume, owner, ...(mine ? { seenBy: li } : {}) };
        },
        requestId,
      );
    }),
  );

  router.post(
    "/runs/:run/shop/figurines/:li/art",
    handle(async (request) => {
      const { prompt, negativePrompt, repaint } = parseBody(FigurineArtBody, request.body);
      const { runId } = runParam(request);
      const art = await paintFigurineNow(deps, runId, liParam(request), {
        debugMode: debugModeOf(request),
        edited: { prompt, negativePrompt },
        repaint: repaint === true,
      });
      return { art };
    }),
  );

  router.post(
    "/runs/:run/shop/figurines/:li/art/prompt",
    handle(async (request) => {
      parseBody(z.object({}), request.body);
      const { runId } = runParam(request);
      return figurineArtPrompt(deps, runId, liParam(request));
    }),
  );
};
