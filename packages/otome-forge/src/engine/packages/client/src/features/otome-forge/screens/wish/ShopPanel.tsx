// ──────────────────────────────────────────────
// Otome Hearth: the Shop, a tab of Wish (#2128). A wooden shelf of gifts to give on dates (flowers, chocolates, wine,
// and under NSFW Heat an aphrodisiac), each unlimited, (#2583) a shelf of costumes, each bought once per person, and a
// shelf of each love interest's figurine, one each. Every item stands on a plank with its price tag and a Buy button;
// a figurine bought shows "Yours" and Play the scene.
// ──────────────────────────────────────────────
// Routes (S/routes/shop.ts): GET /runs/:run/shop → ShopView; POST .../shop/gifts {gift, requestId} and POST
// .../shop/figurines/:li {requestId} → ShopBuyResult. A purchase carries a request id kept until it is answered, so
// Try again sends the same one, and one that landed while its answer was lost is not charged twice. One purchase at a
// time. Only a costume's purchase calls a model. A purchase that takes away the control it was made from (a figurine's
// Buy becomes Play the scene; Try again goes with its notice) hands keyboard focus to that item's own button, else the
// heading.
// #2583, Costumes (SH/costumes.ts): the maid costume, the latex bunny suit, the swimsuit and, under NSFW Heat, the kink
// suit, from the view's `costumes` (an older server sends none, and the shelf is not shown). Each slot has its drawing
// (C/components/CostumeArt.tsx), its price, how many of the people have it, and Buy, or "Sold out" once everyone has
// it. Buy opens the chooser (C/components/CostumeDialog.tsx): who it is for and, for the protagonist's own, which love
// interest sees it first. POST .../shop/costumes {costume, owner, seenBy?, requestId} → ShopBuyResult {item, story?,
// lookWaits?} then buys it by the same rules as every purchase here (its id is `costume:<costume>:<owner>`), and one
// model call writes its look while the chooser says so. A purchase that fails says why in the chooser, where Buy sends
// it again (the chooser keeps whoever it was for as a choice until it is answered), and on the page once the chooser
// is closed. Bought, the chooser closes, focus is back on the slot's Buy, and the slot says whose wardrobe it is in,
// with Play the scene (its first-wear scene) and To the Wardrobe, which opens on that person's looks; with `lookWaits`
// (the call failed) it says that opening it in the Wardrobe finishes it. A sold-out costume's Buy is gone, under the
// open chooser too when the Shop was read in between: focus goes to Play the scene, else To the Wardrobe, else the
// shelf's heading. Try again on the page sends a failed costume purchase with no chooser, so the slot says it is being
// designed: in its status line (a sold-out slot has no Buy) and on its Buy, whose label gives way to that.
// #2138: a figurine is painted once it is bought (1 image, labelled on its Buy when the story has an image connection),
// in the background; this panel reads the Shop again while one paints or is cut out of its backdrop. One held by Ask
// before painting or prompt review, one that failed, one a restart stopped and one bought without an image connection
// offer Paint (or Try again) through the item paint taps (hooks/use-items, figurinePaintTarget), here and in the
// Wardrobe (FigurinePaint), with the review dialog Wish shows.
// #2542, For your Hearth: once the Hearth is unlocked (the server then sends `home`), a third shelf of every banner's
// piece for her home, the newest rotation's first: a wallpaper or a furniture piece drawn from its shape in its two
// colours (C/screens/hearth/RoomDrawing.tsx PieceSwatch), its name and what it is, its price and Buy, or Sold once it
// is hers. POST .../shop/home {piece, requestId} → ShopBuyResult buys one, once, by the same rules as every purchase
// here; the Hearth is read again after, so Decorate offers the piece at once. Nothing on this shelf is ever painted.
import { useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, DoorOpen, Heart, Paintbrush, RotateCcw, Shirt, ShoppingBag, Sparkle } from "lucide-react";
import { otomeErrorCode, useOtomeApi, type RequestBody } from "../../api";
import { CostHint, usePaintsByItself } from "../../components/CostHint";
import { COSTUME_NAME_KEYS, CostumeArt } from "../../components/CostumeArt";
import { CostumeDialog } from "../../components/CostumeDialog";
import { FigurineArt, GIFT_NAME_KEYS, GiftArt } from "../../components/GiftArt";
import { hearthQueryKey } from "../../hooks/use-hearth";
import {
  figurinePaintTarget,
  imagesOn,
  invalidateCollection,
  newRequestId,
  paintWaits,
  shopQueryKey,
  useRefocus,
  type ItemActions,
} from "../../hooks/use-items";
import { runPath } from "../../hooks/use-reader";
import { patchRun } from "../../hooks/use-run";
import { accentOf } from "../../lib/accent";
import { useOtomeProps } from "../../props";
import type { RunView } from "../../shared/api-types";
import { COSTUME_ME, type CostumeBuyBody, type CostumeOwner, type ShopCostumeId } from "../../shared/costumes";
import type { FigurinePicture, GiftId, ShopBuyResult, ShopView } from "../../shared/shop";
import { PALETTE } from "../../theme/tokens";
import { PieceSwatch } from "../hearth/RoomDrawing";

/** While a figurine paints or is cut out, the Shop is read again this often. */
const POLL_MS = 3_000;

export function useShop(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: shopQueryKey(runKey),
    queryFn: () => otome.get<ShopView>(`${runPath(runKey)}/shop`),
    refetchInterval: (query) =>
      query.state.data?.figurines.some((entry) => entry.art?.state === "pending" || entry.cutting) ? POLL_MS : false,
  });
}

interface FigurinePaintProps {
  runKey: string;
  view: RunView;
  li: string;
  /** The figurine's name, "{name} figurine". */
  name: string;
  picture: FigurinePicture;
  actions: ItemActions;
}

/**
 * A bought figurine's paint, in the Shop and the Wardrobe: "Painting…" while it paints; Paint (or Try again) with its
 * cost while it waits for a tap, failed, was stopped, or was bought before the story had an image connection, and
 * Repaint once painted, held in place (aria-disabled) while its tap runs, as an item card's. When Paint or Try again
 * leaves after succeeding, focus goes to its slot's Play the scene.
 */
export function FigurinePaint({ runKey, view, li, name, picture, actions }: FigurinePaintProps) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const { art } = picture;
  const repaint = art?.state === "ready";
  const target = figurinePaintTarget(runKey, li, name, repaint);
  const busy = actions.busy.has(target.id);
  const painting = busy || art?.state === "pending";
  const offered = imagesOn(view) && (!art || paintWaits(art) || repaint);
  const retry = art?.state === "failed" || art?.state === "stopped";
  const onFocus = useRefocus(`${offered}:${repaint}`, () =>
    rootRef.current?.closest(".of-shop-slot")?.querySelector<HTMLElement>(".of-shop-buy"),
  );
  const error = actions.errors[target.id];
  return (
    <div ref={rootRef} className="of-shop-paint" onFocus={onFocus}>
      {painting ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.wish.painting")}
        </p>
      ) : null}
      {offered ? (
        <>
          <button
            key={repaint ? "repaint" : "paint"}
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            aria-label={
              repaint
                ? t("ui.otomeForge.shop.repaintFigurineLabel", { name })
                : retry
                  ? t("ui.otomeForge.shop.paintRetryLabel", { name })
                  : t("ui.otomeForge.shop.paintLabel", { name })
            }
            aria-disabled={busy}
            onClick={() => {
              if (!busy) void actions.paint(target);
            }}
          >
            {retry ? (
              <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
            )}
            {repaint
              ? t("ui.otomeForge.shop.repaintFigurineShort")
              : retry
                ? t("ui.otomeForge.wish.paintRetry")
                : t("ui.otomeForge.wish.paint")}
          </button>
          <CostHint images={1} />
        </>
      ) : null}
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The answers that refuse a purchase before anything changes (S/routes/shop.ts applyPurchase). */
const REFUSALS: ReadonlySet<string> = new Set(["insufficient", "locked", "conflict", "not-found", "bad-request"]);

/** #2583: a costume for someone, and for the protagonist's own the love interest who sees it first. */
type CostumePurchase = Omit<CostumeBuyBody, "requestId">;
/**
 * What a purchase buys, as its route names it: a gift, a love interest's figurine, (#2542) a home piece's id, or
 * (#2583) a costume.
 */
type Purchase = { gift: GiftId } | { figurine: string } | { home: string } | CostumePurchase;
const purchaseId = (purchase: Purchase) =>
  "gift" in purchase
    ? purchase.gift
    : "home" in purchase
      ? `home:${purchase.home}`
      : "costume" in purchase
        ? `costume:${purchase.costume}:${purchase.owner}`
        : `figurine:${purchase.figurine}`;
/**
 * What a request id stands for: the purchase and, for the protagonist's own costume, who sees it first. The same
 * costume with someone else is a new request, which the server refuses if the first one went through.
 */
const requestKey = (purchase: Purchase) =>
  "costume" in purchase && purchase.seenBy ? `${purchaseId(purchase)}:${purchase.seenBy}` : purchaseId(purchase);
/** A purchase's route under the run, and its body without the request id (S/routes/shop.ts). */
const purchaseRequest = (purchase: Purchase): [path: string, body: RequestBody] =>
  "gift" in purchase
    ? ["/shop/gifts", { gift: purchase.gift }]
    : "home" in purchase
      ? ["/shop/home", { piece: purchase.home }]
      : "costume" in purchase
        ? ["/shop/costumes", { ...purchase }]
        : [`/shop/figurines/${encodeURIComponent(purchase.figurine)}`, {}];

/** #2583: a costume just bought, for its slot's status line. */
interface Arrived {
  costume: ShopCostumeId;
  /** Whose it is: the Wardrobe opens on their looks. */
  owner: CostumeOwner;
  /** Whose wardrobe it is in: a love interest's name, or null for the protagonist's own. */
  name: string | null;
  /** Its first-wear scene, once its look is written, and the name of the love interest it is with. */
  story?: { key: string; with: string };
  /** Its look could not be written now: opening it in the Wardrobe writes it. */
  waits: boolean;
}

/** The purchase still waiting for an answer, and its request id. */
export type UnansweredPurchase = MutableRefObject<{ id: string; requestId: string } | null>;

interface ShopPanelProps {
  runKey: string;
  view: RunView;
  /** The id the Wish panel's heading takes, for the tab panel's focus. */
  headingId: string;
  /**
   * The purchase still waiting for an answer: the same one again sends it as it was (see the header). Kept by Wish, not
   * this panel, which mounts again on every tab change.
   */
  unanswered: UnansweredPurchase;
  /** Opens a figurine's scene, or a costume's first-wear scene, in the reader. */
  onOpenStory: (key: string) => void;
  /** #2583: opens the Wardrobe on the looks of whoever a costume was just bought for. */
  onOpenWardrobe?: (owner: CostumeOwner) => void;
  /** Wish's paint taps, whose review dialog Wish shows (#2138: a figurine's Paint). */
  actions: ItemActions;
}

export function ShopPanel({
  runKey,
  view,
  headingId,
  unanswered,
  onOpenStory,
  onOpenWardrobe,
  actions,
}: ShopPanelProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const { locale } = useOtomeProps().localization;
  const number = new Intl.NumberFormat(locale);
  const shop = useShop(runKey);
  const paintsByItself = usePaintsByItself(view.world.images);
  const [buying, setBuying] = useState<string | null>(null);
  // `failure` as it was thrown, put into words when shown (#2594: so a provider's names its connection).
  const [error, setError] = useState<{ purchase: Purchase; failure: unknown; retry: boolean } | null>(null);
  const [bought, setBought] = useState<string | null>(null);
  // #2583: the costume whose chooser is open, and the one just bought.
  const [choosing, setChoosing] = useState<ShopCostumeId | null>(null);
  const [arrived, setArrived] = useState<Arrived | null>(null);
  const lock = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const last = useRef<Purchase | null>(null);
  const onFocus = useRefocus(
    [
      shop.data?.figurines.flatMap((entry) => (entry.owned ? [entry.li] : [])).join(",") ?? "",
      shop.data?.home?.flatMap((piece) => (piece.owned ? [piece.id] : [])).join(",") ?? "",
      shop.data?.costumes?.flatMap((costume) => (costume.soldOut ? [costume.id] : [])).join(",") ?? "",
      error ? "error" : "",
      // #2583: a chooser open or a purchase running. A costume can sell out under its open chooser (the Shop read in
      // between), which takes the slot's Buy the chooser would give focus back to: once both are over, and the slot
      // says what was bought, focus that went with the chooser is handed on as below.
      `${!!(choosing || buying)}`,
    ].join("|"),
    () => {
      const done = last.current;
      // A home piece's Buy leaves with the purchase (it is sold once): its shelf's heading takes the focus.
      if (done && "home" in done) return document.getElementById(`${headingId}-home`);
      const slot = !done
        ? ""
        : "gift" in done
          ? `[data-gift="${done.gift}"]`
          : "costume" in done
            ? `[data-costume="${done.costume}"]`
            : `[data-li="${CSS.escape(done.figurine)}"]`;
      return (
        (slot && rootRef.current?.querySelector<HTMLElement>(`${slot} .of-shop-buy`)) ||
        // A sold-out costume with nothing to play or open: its shelf's heading.
        document.getElementById(done && "costume" in done ? `${headingId}-costumes` : headingId)
      );
    },
  );

  if (!shop.data) {
    return shop.isError ? (
      <div className="of-panel of-panel--center of-card of-glass" role="alert">
        <p className="of-error">{otome.errorMessage(shop.error)}</p>
        <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void shop.refetch()}>
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.common.retry")}
        </button>
      </div>
    ) : (
      <div className="of-center" role="status">
        <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
        <p className="of-body">{t("ui.otomeForge.shop.loading")}</p>
      </div>
    );
  }

  const data = shop.data;
  const nameOf = (purchase: Purchase) =>
    "gift" in purchase
      ? t(GIFT_NAME_KEYS[purchase.gift])
      : "home" in purchase
        ? (data.home?.find((piece) => piece.id === purchase.home)?.name ?? "")
        : "costume" in purchase
          ? t(COSTUME_NAME_KEYS[purchase.costume])
          : t("ui.otomeForge.shop.figurineOf", {
              name: data.figurines.find((entry) => entry.li === purchase.figurine)?.name ?? "",
            });
  const choosingCostume = data.costumes?.find((costume) => costume.id === choosing) ?? null;
  /** The running purchase of `costume` is for this owner; null when none runs. */
  const designingFor = (costume: ShopCostumeId) => {
    const prefix = `costume:${costume}:`;
    return buying?.startsWith(prefix) ? buying.slice(prefix.length) : null;
  };
  // Whose purchase of the costume in the chooser is running, or was sent and not answered (CostumeDialog's `held`).
  const held = !choosing
    ? null
    : (designingFor(choosing) ??
      (error?.retry && "costume" in error.purchase && error.purchase.costume === choosing
        ? error.purchase.owner
        : null));

  const buy = async (purchase: Purchase) => {
    if (lock.current) return;
    lock.current = true;
    last.current = purchase;
    const id = purchaseId(purchase);
    setBuying(id);
    setError(null);
    setBought(null);
    setArrived(null);
    const waiting = unanswered.current;
    const key = requestKey(purchase);
    const request = waiting && waiting.id === key ? waiting : { id: key, requestId: newRequestId() };
    unanswered.current = request;
    try {
      const [path, body] = purchaseRequest(purchase);
      const result = await otome.post<ShopBuyResult>(`${runPath(runKey)}${path}`, {
        ...body,
        requestId: request.requestId,
      });
      unanswered.current = null;
      // #2583: the chooser closes before the shelf changes. The shelf is inert while it is open, so its slot's status
      // line would go unread, and focus is back on the slot's Buy before a costume that sold out takes that Buy away.
      if ("costume" in purchase) flushSync(() => setChoosing(null));
      queryClient.setQueryData<ShopView>(shopQueryKey(runKey), result.shop);
      patchRun(queryClient, runKey, (shown) => ({ ...shown, starlight: result.starlight }));
      // The Wardrobe and the dock's dot read a costume, as a new look, again too.
      void invalidateCollection(queryClient, runKey);
      // #2542: a home piece is hers to place: the Hearth reads what she owns again.
      if ("home" in purchase) void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) });
      if ("costume" in purchase) {
        const people = data.costumes?.find((costume) => costume.id === purchase.costume)?.people ?? [];
        const nameOfPerson = (owner?: string) => people.find((person) => person.owner === owner)?.name ?? "";
        const mine = purchase.owner === COSTUME_ME;
        setArrived({
          costume: purchase.costume,
          owner: purchase.owner,
          name: mine ? null : nameOfPerson(purchase.owner),
          ...(result.story
            ? { story: { key: result.story.key, with: nameOfPerson(mine ? purchase.seenBy : purchase.owner) } }
            : {}),
          waits: !!result.lookWaits,
        });
      } else setBought(nameOf(purchase));
    } catch (cause) {
      // Refused (short of Starlight, the aphrodisiac or the kink suit under SFW, a figurine, a home piece or a costume
      // already theirs, tastes not written for the kink suit, gone from the story): nothing was charged and the same
      // request would be refused again, so the next tap is a new purchase.
      const refused = REFUSALS.has(otomeErrorCode(cause) ?? "");
      if (refused) unanswered.current = null;
      setError({ purchase, failure: cause, retry: !refused });
      void shop.refetch();
    } finally {
      lock.current = false;
      setBuying(null);
    }
  };

  /** The price tag on the plank's edge (the Buy button says the price to screen readers). */
  const priceTag = (price: number) => (
    <span className="of-shop-tag" aria-hidden="true">
      <Sparkle size={11} strokeWidth={0} fill="currentColor" />
      {number.format(price)}
    </span>
  );

  /**
   * A slot's Buy; short of Starlight, it stays focusable and says how much is missing. `id` names the slot, `busy` is
   * its own purchase running, and `onBuy` is what a tap does: buys, or (#2583, `chooser`) opens a costume's chooser. A
   * costume's purchase running says it is being designed (its model call), as its chooser does, in place of its label.
   */
  const slotBuy = (
    slot: { id: string; name: string; price: number; busy: boolean; chooser?: true },
    onBuy: () => void,
  ) => {
    const short = Math.max(0, slot.price - data.starlight);
    const shortId = `of-shop-short-${slot.id.replace(/[^a-zA-Z0-9_-]/gu, "")}`;
    return (
      <>
        <button
          type="button"
          className="of-button of-button--primary of-button--small of-shop-buy"
          aria-label={
            slot.busy && slot.chooser
              ? undefined
              : t("ui.otomeForge.shop.buyLabel", { name: slot.name, price: number.format(slot.price) })
          }
          aria-haspopup={slot.chooser ? "dialog" : undefined}
          aria-disabled={!!buying || short > 0}
          aria-describedby={short > 0 ? shortId : undefined}
          onClick={() => {
            if (!buying && short === 0) onBuy();
          }}
        >
          {slot.busy
            ? t(slot.chooser ? "ui.otomeForge.costumes.designing" : "ui.otomeForge.shop.buying")
            : t("ui.otomeForge.shop.buy")}
        </button>
        {short > 0 ? (
          <span id={shortId} className="of-banner-short">
            {t("ui.otomeForge.wish.short", { amount: number.format(short) })}
          </span>
        ) : null}
      </>
    );
  };

  /**
   * A gift's, a figurine's or a home piece's Buy. A figurine's paints 1 image, on a tap of Paint when Ask before
   * painting or prompt review holds it (S/art/figurine.ts).
   */
  const buyButton = (purchase: Exclude<Purchase, CostumePurchase>, price: number) => {
    const id = purchaseId(purchase);
    return (
      <>
        {slotBuy({ id, name: nameOf(purchase), price, busy: buying === id }, () => void buy(purchase))}
        {"figurine" in purchase && imagesOn(view) ? (
          <CostHint images={1} note={paintsByItself ? undefined : t("ui.otomeForge.shop.paintHeldNote")} />
        ) : null}
      </>
    );
  };

  return (
    <div ref={rootRef} className="of-shop" onFocus={onFocus}>
      <section className="of-section of-glass" aria-labelledby={headingId}>
        <h2 id={headingId} className="of-section-title" tabIndex={-1}>
          <ShoppingBag size={18} strokeWidth={1.9} aria-hidden="true" />
          {t("ui.otomeForge.shop.giftsTitle")}
        </h2>
        <p className="of-hint">{t("ui.otomeForge.shop.giftsHint")}</p>
        <ul className="of-shop-shelf" aria-labelledby={headingId}>
          {data.gifts.map((gift) => {
            const name = t(GIFT_NAME_KEYS[gift.id]);
            return (
              <li key={gift.id} className="of-shop-slot" data-gift={gift.id}>
                <span className="of-shop-stand">
                  <GiftArt gift={gift.id} className="of-shop-item" />
                  {gift.owned > 0 ? (
                    <span className="of-shelf-count" aria-hidden="true">
                      ×{gift.owned}
                    </span>
                  ) : null}
                </span>
                {priceTag(gift.price)}
                <span className="of-shop-name">{name}</span>
                {gift.owned > 0 ? (
                  <span className="of-visually-hidden">
                    {t("ui.otomeForge.shop.ownedCount", { name, count: gift.owned })}
                  </span>
                ) : null}
                {buyButton({ gift: gift.id }, gift.price)}
              </li>
            );
          })}
        </ul>
      </section>

      {data.costumes?.length ? (
        <section className="of-section of-glass" aria-labelledby={`${headingId}-costumes`}>
          <h2 id={`${headingId}-costumes`} className="of-section-title" tabIndex={-1}>
            <Shirt size={18} strokeWidth={1.9} aria-hidden="true" />
            {t("ui.otomeForge.costumes.title")}
          </h2>
          <p className="of-hint">{t("ui.otomeForge.costumes.hint")}</p>
          <ul className="of-shop-shelf of-shop-shelf--costumes" aria-labelledby={`${headingId}-costumes`}>
            {data.costumes.map((costume) => {
              const name = t(COSTUME_NAME_KEYS[costume.id]);
              const here = arrived?.costume === costume.id ? arrived : null;
              const designing = designingFor(costume.id) !== null;
              return (
                <li key={costume.id} className="of-shop-slot" data-costume={costume.id}>
                  <span className="of-shop-stand">
                    <CostumeArt costume={costume.id} className="of-shop-item" />
                  </span>
                  {costume.soldOut ? (
                    <span className="of-shop-tag of-shop-tag--yours">
                      <Check size={11} strokeWidth={3} aria-hidden="true" />
                      {t("ui.otomeForge.costumes.soldOut")}
                    </span>
                  ) : (
                    priceTag(costume.price)
                  )}
                  <span className="of-shop-name">{name}</span>
                  <span className="of-shop-line">
                    {t("ui.otomeForge.costumes.have", {
                      count: costume.people.filter((person) => person.owned).length,
                      total: costume.people.length,
                    })}
                  </span>
                  {costume.soldOut
                    ? null
                    : slotBuy(
                        {
                          id: `costume:${costume.id}`,
                          name,
                          price: costume.price,
                          busy: designing,
                          chooser: true,
                        },
                        () => setChoosing(costume.id),
                      )}
                  {/* Always there, so the line a purchase puts in it is read as it appears. */}
                  <span className="of-live of-shop-line" role="status">
                    {designing
                      ? t("ui.otomeForge.costumes.designingText")
                      : !here
                        ? null
                        : here.waits
                          ? here.name
                            ? t("ui.otomeForge.costumes.waitsTheirs", { name: here.name })
                            : t("ui.otomeForge.costumes.waitsYours")
                          : here.name
                            ? t("ui.otomeForge.costumes.inTheirWardrobe", { name: here.name })
                            : t("ui.otomeForge.costumes.inYourWardrobe")}
                  </span>
                  {here?.story ? (
                    <button
                      type="button"
                      className="of-button of-button--quiet of-glass of-button--small of-shop-buy"
                      aria-label={t("ui.otomeForge.shop.playSceneLabel", { name: here.story.with })}
                      onClick={() => onOpenStory(here.story!.key)}
                    >
                      <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
                      {t("ui.otomeForge.shop.playScene")}
                    </button>
                  ) : null}
                  {here && onOpenWardrobe ? (
                    <button
                      type="button"
                      className="of-button of-button--text of-button--small of-shop-buy"
                      onClick={() => onOpenWardrobe(here.owner)}
                    >
                      <Shirt size={14} strokeWidth={2} aria-hidden="true" />
                      {t("ui.otomeForge.wish.toWardrobe")}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="of-section of-glass" aria-labelledby={`${headingId}-figurines`}>
        <h2 id={`${headingId}-figurines`} className="of-section-title">
          {t("ui.otomeForge.shop.figurinesTitle")}
        </h2>
        <p className="of-hint">{t("ui.otomeForge.shop.figurinesHint")}</p>
        {data.figurines.length ? (
          <ul className="of-shop-shelf of-shop-shelf--tall" aria-labelledby={`${headingId}-figurines`}>
            {data.figurines.map((entry) => {
              const li = view.lis.find((candidate) => candidate.id === entry.li);
              const name = t("ui.otomeForge.shop.figurineOf", { name: entry.name });
              return (
                <li
                  key={entry.li}
                  className="of-shop-slot"
                  data-li={entry.li}
                  data-owned={entry.owned}
                  style={{ "--of-li-accent": accentOf(li ?? entry) } as CSSProperties}
                >
                  <span className="of-shop-stand">
                    <FigurineArt
                      li={{ id: entry.li, name: entry.name, accent: entry.accent, portrait: li?.portrait }}
                      url={entry.url}
                      className="of-shop-item"
                    />
                  </span>
                  {entry.owned ? (
                    <span className="of-shop-tag of-shop-tag--yours">
                      <Check size={11} strokeWidth={3} aria-hidden="true" />
                      {t("ui.otomeForge.wardrobe.owned")}
                    </span>
                  ) : (
                    priceTag(data.figurineCost)
                  )}
                  <span className="of-shop-name">{name}</span>
                  {!entry.owned ? (
                    buyButton({ figurine: entry.li }, data.figurineCost)
                  ) : entry.story ? (
                    <button
                      type="button"
                      className="of-button of-button--quiet of-glass of-button--small of-shop-buy"
                      aria-label={t("ui.otomeForge.shop.playSceneLabel", { name: entry.name })}
                      onClick={() => onOpenStory(entry.story!.key)}
                    >
                      <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
                      {t("ui.otomeForge.shop.playScene")}
                    </button>
                  ) : null}
                  {entry.owned ? (
                    <FigurinePaint
                      runKey={runKey}
                      view={view}
                      li={entry.li}
                      name={name}
                      picture={entry}
                      actions={actions}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="of-empty">{t("ui.otomeForge.shop.noFigurines")}</p>
        )}
      </section>

      {data.home ? (
        <section className="of-section of-glass" aria-labelledby={`${headingId}-home`}>
          <h2 id={`${headingId}-home`} className="of-section-title" tabIndex={-1}>
            <DoorOpen size={18} strokeWidth={1.9} aria-hidden="true" />
            {t("ui.otomeForge.shop.homeTitle")}
          </h2>
          <p className="of-hint">{t("ui.otomeForge.shop.homeHint")}</p>
          {data.home.length ? (
            <ul className="of-shop-shelf of-shop-shelf--home" aria-labelledby={`${headingId}-home`}>
              {data.home.map((piece) => (
                <li key={piece.id} className="of-shop-slot" data-piece={piece.id} data-owned={piece.owned}>
                  <span className="of-shop-stand">
                    <PieceSwatch piece={piece} className="of-shop-item" />
                  </span>
                  {piece.owned ? (
                    <span className="of-shop-tag of-shop-tag--yours">
                      <Check size={11} strokeWidth={3} aria-hidden="true" />
                      {t("ui.otomeForge.shop.homeSold")}
                    </span>
                  ) : (
                    priceTag(piece.price)
                  )}
                  <span className="of-shop-name">{piece.name}</span>
                  <span className="of-shop-line">
                    <span className="of-shop-kind">
                      {t(
                        piece.kind === "wallpaper"
                          ? "ui.otomeForge.shop.homeWallpaper"
                          : "ui.otomeForge.shop.homeFurniture",
                      )}
                    </span>
                    {piece.line ? ` · ${piece.line}` : ""}
                  </span>
                  {piece.owned ? (
                    <span className="of-visually-hidden">{t("ui.otomeForge.shop.homeYours")}</span>
                  ) : (
                    buyButton({ home: piece.id }, piece.price)
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="of-empty">{t("ui.otomeForge.shop.homeEmpty")}</p>
          )}
        </section>
      ) : null}

      <div className="of-live" role="status">
        {bought ? <p className="of-notice">{t("ui.otomeForge.shop.bought", { name: bought })}</p> : null}
      </div>
      {error ? (
        <div className="of-notice of-notice--error" role="alert">
          <p>{otome.errorMessage(error.failure)}</p>
          {error.retry ? (
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              aria-disabled={!!buying}
              onClick={() => {
                if (!buying) void buy(error.purchase);
              }}
            >
              <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="of-hint">{t("ui.otomeForge.shop.noModel")}</p>
      {choosingCostume ? (
        <CostumeDialog
          costume={choosingCostume}
          lis={view.lis}
          images={view.world.images}
          busy={!!buying}
          error={
            error && "costume" in error.purchase && error.purchase.costume === choosing
              ? otome.errorMessage(error.failure)
              : null
          }
          held={held}
          onBuy={(owner, seenBy) => void buy({ costume: choosingCostume.id, owner, ...(seenBy ? { seenBy } : {}) })}
          onClose={() => setChoosing(null)}
        />
      ) : null}
    </div>
  );
}

// ── Styles: registered in theme/styles.ts otomeForgeStyles() (with COLLECTION_RULES' wish styles). ──

const R = ".of-root";

/**
 * The Shop's shelf, also the Wardrobe's gifts (C/screens/wardrobe/Wardrobe.tsx): each slot's stand ends on its own
 * plank, and the slots of a row grow to fill it with no gap between them, so its planks meet as one shelf from wall to
 * wall (a short last row too). Under the plank hang the price tag, the name and the button.
 */
export const SHOP_RULES = `
${R} .of-shop { display: flex; flex-direction: column; gap: 12px; }
${R} .of-shop .of-section-title { display: flex; align-items: center; gap: 8px; }
${R} .of-shop-shelf {
  --of-plank: color-mix(in srgb, ${PALETTE.champagne} 62%, #8a5a3c); --of-stand: 84px;
  display: flex; flex-wrap: wrap; gap: 14px 0; margin: 0; padding: 0; list-style: none;
}
${R} .of-shop-shelf--tall { --of-stand: 112px; }
${R} .of-shop-slot {
  position: relative; flex: 1 1 76px; display: flex; flex-direction: column; align-items: center; gap: 5px;
  min-width: 0; text-align: center;
}
${R} .of-shop-stand {
  position: relative; display: grid; place-items: end center; align-self: stretch; height: var(--of-stand);
  padding-bottom: 10px;
  background: linear-gradient(to bottom, transparent calc(100% - 10px), var(--of-plank) calc(100% - 10px) calc(100% - 4px),
    color-mix(in srgb, var(--of-plank) 70%, #2b2236) calc(100% - 4px));
}
${R} .of-shop-item { display: block; width: 62px; height: 62px; filter: drop-shadow(0 4px 3px rgb(43 34 54 / 0.25)); }
/* A painted figurine stands taller (a portrait image); until it is painted, its plush frame is a gift's size. */
${R} img.of-figurine.of-shop-item { width: 64px; height: 96px; object-fit: contain; }
${R} .of-shop-tag {
  display: inline-flex; align-items: center; gap: 3px; margin-top: -3px; padding: 1px 8px 1px 7px; rotate: -3deg;
  border-radius: 3px 8px 8px 3px; font-size: 0.74rem; font-weight: 800; font-variant-numeric: tabular-nums;
  color: ${PALETTE.ink}; background: #f6e7d0; box-shadow: 0 2px 4px rgb(43 34 54 / 0.25);
}
${R} .of-shop-tag--yours { color: ${PALETTE.ink}; background: linear-gradient(135deg, #f3dcaa, ${PALETTE.champagne}); }
${R} .of-shop-name { font-size: 0.8rem; font-weight: 700; line-height: 1.15; overflow-wrap: anywhere; }
/* #2542, For your Hearth: a piece's slot is wider than a gift's, for the sentence that says what it is. */
${R} .of-shop-shelf--home .of-shop-slot { flex-basis: 132px; }
${R} .of-shop-line { font-size: 0.74rem; line-height: 1.25; color: var(--of-text-soft); overflow-wrap: anywhere; }
${R} .of-shop-kind { font-weight: 800; color: var(--of-champagne-text); }
${R} .of-shop-buy { min-height: 34px; padding: 0 12px; max-width: 100%; }
/* #2583, Costumes: a slot is wider than a gift's, for how many have it and what a purchase says; its buttons are a
   thumb's height, and a long label wraps in a narrow slot rather than overflowing it. */
${R} .of-shop-shelf--costumes .of-shop-slot { flex-basis: 112px; }
${R} .of-shop-shelf--costumes .of-shop-buy { min-height: 44px; padding: 4px 12px; white-space: normal; line-height: 1.2; }
/* The chooser (C/components/CostumeDialog.tsx): someone who cannot be chosen is dimmed, their reason is not. */
${R} .of-costume-person[data-off="true"] { cursor: default; }
${R} .of-costume-person[data-off="true"]:hover { border-color: var(--of-border); transform: none; }
${R} .of-costume-person[data-off="true"] .of-choice-head { opacity: 0.6; }
${R} .of-costume-person .of-choice-title { overflow-wrap: anywhere; }
${R} .of-shop-slot .of-banner-short { max-width: 100%; }
${R} .of-shop-slot .of-cost { justify-content: center; max-width: 100%; font-size: 0.72rem; text-align: start; }
/* A figurine's Paint sits in its slot under Play the scene, wrapping in a narrow slot rather than overflowing it. */
${R} .of-shop-paint { display: contents; }
${R} .of-shop-paint .of-button { max-width: 100%; min-height: 34px; padding: 4px 12px; white-space: normal; line-height: 1.2; }
`;
