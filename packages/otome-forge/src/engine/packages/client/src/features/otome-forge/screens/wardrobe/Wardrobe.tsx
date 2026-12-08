// ──────────────────────────────────────────────
// Otome Forge: the Wardrobe. Complete looks only, for each love interest and for the player (Me): wear one at home,
// show one of hers to a love interest (their one line about it, voiced; the first show of a look pays affection), and
// the couple sets a look of hers makes with one of theirs, with a pair portrait once both are painted (#2299: and its
// Repaint once it is painted, the old portrait shown until the new one lands). A love
// interest is named or referred to by their own pronouns, never "him" by default.
// ──────────────────────────────────────────────
// Routes (S/routes/wardrobe.ts): GET /runs/:run/wardrobe → WardrobeView; POST .../wardrobe/wear {owner, look} →
// {wardrobe} (her new look is noticed by a love interest: P19, written in the background while `noticing`); POST
// .../wardrobe/show {look, li?} → ShowResult (P24). An unopened look is opened here as anywhere else (hooks/use-items).
// Home (M3) shows the worn looks and HeNoticed (components/HeNoticed.tsx) too; useWearLook is exported for it.
// #2128: My Wardrobe also lists the gifts bought in Wish's Shop, with how many of each (Date Night gives them), and the
// figurines bought, each with Play the scene and (#2138) its paint: Painting…, or Paint / Try again as in the Shop
// (ShopPanel.tsx FigurinePaint); the view's `gifts` and `figurines`, absent from an older server.
// 0.21.0: a look won from Wish and not looked at yet has a dot by its name, and so does the tab of whose it is; a click
// anywhere on its card (its picture, or any of its buttons) lets it go (useMarkSeen).
// #2583: a costume (SH/costumes.ts: bought in the Shop, or Underwear, which is given) is a look like any other. Until
// its look is written it has no name of its own, so it is named by its costume, its Open says the model call that
// writes the look, above what any first open costs, and it cannot be shown to anyone yet (the server shows only a
// written look).
// #2677 (the maintainer's, 2026-12-08): the base look, a love interest's and Me's, has Repaint {look} (1 image) too,
// where Your cast offers it (SH/wardrobe.ts standardRepaint: images on and a portrait painted). It goes through Your
// cast's art routes (S/routes/setup.ts .../art/paint, and .../art/prompt for a reviewed one), so the old portrait stays
// while it paints (Painting…) and after a repaint that did not finish, which the card says, as Your cast does.
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookLock,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Feather,
  Heart,
  House,
  Paintbrush,
  RotateCcw,
  Sparkle,
  Sparkles,
  X,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { CostHint } from "../../components/CostHint";
import { COSTUME_NAME_KEYS } from "../../components/CostumeArt";
import { Dialog } from "../../components/Dialog";
import { FigurineArt, GIFT_NAME_KEYS, GiftArt } from "../../components/GiftArt";
import { HeNoticed } from "../../components/HeNoticed";
import { LookImage } from "../../components/LookImage";
import { ImageDescription } from "../../components/ImageDescription";
import {
  imagesOn,
  invalidateCollection,
  itemPaintTarget,
  paintWaits,
  readyArt,
  useItemActions,
  useMarkSeen,
  useRefocus,
  wardrobeQueryKey,
  type ItemActions,
  type PaintTarget,
} from "../../hooks/use-items";
import { useAudioSnapshot, useOtomeAudio } from "../../hooks/use-otome-audio";
import { runPath } from "../../hooks/use-reader";
import { FaceImage } from "../../components/Avatar";
import { accentOf, initialsOf } from "../../lib/accent";
import type { LiId, RunLiView, RunView } from "../../shared/api-types";
import { FACES } from "../../shared/faces";
import { GIFT_IDS } from "../../shared/shop";
import {
  BASE_LOOK,
  playShowReactions,
  standardLookTarget,
  standardRepaint,
  wardrobeWorking,
  type CoupleSet,
  type LookView,
  type ShowPlaybackRun,
  type ShowReaction,
  type ShowResult,
  type WardrobeOwner,
  type WardrobeView,
  type WearResult,
} from "../../shared/wardrobe";
import type { ItemView } from "../../shared/wish";
import { FigurinePaint } from "../wish/ShopPanel";
import { OpenCost, PaintReviewDialog, RarityStars } from "../wish/TenPullGrid";

/** While something in the wardrobe is still on its way (SH/wardrobe.ts wardrobeWorking), it is read again this often. */
const POLL_MS = 3_000;

export function useWardrobe(runKey: string) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: wardrobeQueryKey(runKey),
    queryFn: () => otome.get<WardrobeView>(`${runPath(runKey)}/wardrobe`),
    refetchInterval: (query) => (wardrobeWorking(query.state.data) ? POLL_MS : false),
  });
}

/**
 * Wears a look at home (his on Home and in the story's faces, hers on Home's Me). Exported for Home (M3), which may
 * offer the same switch. One wear at a time; the wardrobe and everything that shows a worn look are read again.
 */
export function useWearLook(runKey: string) {
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [wearing, setWearing] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ owner: WardrobeOwner; message: string } | null>(null);
  const lock = useRef(false);
  const wear = async (owner: WardrobeOwner, look: string): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setWearing(`${owner}/${look}`);
    setFailure(null);
    try {
      const { wardrobe } = await otome.post<WearResult>(`${runPath(runKey)}/wardrobe/wear`, { owner, look });
      queryClient.setQueryData(wardrobeQueryKey(runKey), wardrobe);
      await invalidateCollection(queryClient, runKey);
      return true;
    } catch (cause) {
      setFailure({ owner, message: otome.errorMessage(cause) });
      return false;
    } finally {
      lock.current = false;
      setWearing(null);
    }
  };
  return { wear, wearing, error: failure?.message ?? null, errorOwner: failure?.owner ?? null };
}

/** #2646: manually reveals a spoilered alternate form in the Wardrobe. */
function useRevealLook(runKey: string) {
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const [revealing, setRevealing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const reveal = async (look: string): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setRevealing(look);
    setError(null);
    try {
      const { wardrobe } = await otome.post<WearResult>(`${runPath(runKey)}/wardrobe/reveal`, { look });
      queryClient.setQueryData(wardrobeQueryKey(runKey), wardrobe);
      return true;
    } catch (cause) {
      setError(otome.errorMessage(cause));
      return false;
    } finally {
      lock.current = false;
      setRevealing(null);
    }
  };
  return { reveal, revealing, error };
}

const ownerName = (t: ReturnType<typeof useTranslation>["t"], owner: WardrobeOwner, lis: RunLiView[]) =>
  owner === "me" ? t("ui.otomeForge.wardrobe.me") : (lis.find((li) => li.id === owner)?.name ?? "");

/** A look's name: its own, a costume's until its look is written (#2583), or the base look's. */
const lookName = (t: ReturnType<typeof useTranslation>["t"], look: LookView) =>
  look.name || t(look.costume ? COSTUME_NAME_KEYS[look.costume] : "ui.otomeForge.wardrobe.baseLook");

/** The pair portrait's routes (S/routes/wardrobe.ts: POST .../wardrobe/pair {hers} and .../pair/prompt {hers}). */
const pairTarget = (runKey: string, couple: CoupleSet): PaintTarget => ({
  id: `pair:${couple.his.id}:${couple.hers.id}`,
  subject: `${couple.his.name} · ${couple.hers.name}`,
  paintPath: `${runPath(runKey)}/wardrobe/pair`,
  promptPath: `${runPath(runKey)}/wardrobe/pair/prompt`,
  body: { hers: couple.hers.id },
});

/** #2677: a base look's Repaint, on Your cast's routes (S/routes/setup.ts POST .../art/paint and .../art/prompt). */
const standardTarget = (runKey: string, owner: WardrobeOwner, subject: string): PaintTarget => ({
  id: `look:${owner}`,
  subject,
  paintPath: `${runPath(runKey)}/art/paint`,
  promptPath: `${runPath(runKey)}/art/prompt`,
  body: { target: standardLookTarget(owner) },
});

interface WardrobeProps {
  runKey: string;
  view: RunView;
  /** Opens a look's first-wear scene in the reader. */
  onOpenStory: (key: string) => void;
  /** Whose looks show first: a love interest, or "me" (the first love interest when it names no one in this story). */
  initialOwner?: WardrobeOwner;
  /** The player picked whose looks to show, so a look's scene read in the reader comes back to them. */
  onOwnerChange?: (owner: WardrobeOwner) => void;
}

export function Wardrobe({ runKey, view, onOpenStory, initialOwner, onOwnerChange }: WardrobeProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const group = useId();
  const wardrobe = useWardrobe(runKey);
  const actions = useItemActions(runKey);
  const wearing = useWearLook(runKey);
  const revealing = useRevealLook(runKey);
  const markSeen = useMarkSeen(runKey);
  const owners: WardrobeOwner[] = [...view.lis.map((li) => li.id), "me"];
  const [owner, setOwner] = useState<WardrobeOwner>(
    initialOwner && owners.includes(initialOwner) ? initialOwner : (owners[0] ?? "me"),
  );
  const [showing, setShowing] = useState<LookView | null>(null);

  const head = (
    <div className="of-page-head of-page-head--tight">
      <h1 className="of-title" tabIndex={-1}>
        {t("ui.otomeForge.common.screenWardrobe")}
      </h1>
      <p className="of-hand">{t("ui.otomeForge.wardrobe.note")}</p>
    </div>
  );

  if (!wardrobe.data) {
    return (
      <div className="of-page of-ward">
        {head}
        {wardrobe.isError ? (
          <div className="of-panel of-panel--center of-card of-glass" role="alert">
            <p className="of-error">{otome.errorMessage(wardrobe.error)}</p>
            <button
              type="button"
              className="of-button of-button--quiet of-glass"
              onClick={() => void wardrobe.refetch()}
            >
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : (
          <div className="of-center" role="status">
            <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t("ui.otomeForge.wardrobe.loading")}</p>
          </div>
        )}
      </div>
    );
  }

  const data = wardrobe.data;
  const looks = owner === "me" ? data.me : (data.him[owner] ?? []);
  const li = owner === "me" ? null : (view.lis.find((item) => item.id === owner) ?? null);
  const couples = data.couples.filter((couple) => owner === "me" || couple.his.li === owner);

  return (
    <div className="of-page of-ward">
      {head}
      <fieldset className="of-ward-owners of-glass">
        <legend className="of-visually-hidden">{t("ui.otomeForge.wardrobe.whose")}</legend>
        {owners.map((value) => {
          const person = view.lis.find((item) => item.id === value) ?? null;
          const checked = owner === value;
          return (
            <label
              key={value}
              className="of-ward-owner"
              data-checked={checked}
              style={person ? ({ "--of-li-accent": accentOf(person) } as CSSProperties) : undefined}
            >
              <input
                type="radio"
                className="of-visually-hidden"
                name={group}
                value={value}
                checked={checked}
                onChange={() => {
                  setOwner(value);
                  onOwnerChange?.(value);
                }}
              />
              <span className="of-ward-owner-dot" aria-hidden="true">
                {person ? initialsOf(person.name) : <Sparkles size={12} strokeWidth={2} />}
              </span>
              <span className="of-ward-owner-name">{ownerName(t, value, view.lis)}</span>
              {(value === "me" ? data.me : (data.him[value] ?? [])).some((look) => look.new) ? (
                <span className="of-tab-dot of-new-dot">
                  <span className="of-visually-hidden">{t("ui.otomeForge.common.hasNew")}</span>
                </span>
              ) : null}
            </label>
          );
        })}
      </fieldset>

      <section className="of-section of-glass" aria-labelledby={`${group}-looks`}>
        <h2 id={`${group}-looks`} className="of-section-title">
          {owner === "me"
            ? t("ui.otomeForge.wardrobe.myLooks")
            : t("ui.otomeForge.wardrobe.theirLooks", { name: li?.name ?? "" })}
        </h2>
        {/* One live region for the hint and the line that replaces it, so the line itself is announced. */}
        {owner === "me" ? (
          <div className="of-live" role="status">
            {data.noticing ? (
              <p className="of-hint">{t("ui.otomeForge.wardrobe.noticing")}</p>
            ) : (
              <HeNoticed view={view} noticed={data.noticed} />
            )}
          </div>
        ) : null}
        {looks.length ? (
          <ul className="of-ward-grid">
            {looks.map((look) => (
              <li key={look.id}>
                <LookCard
                  runKey={runKey}
                  view={view}
                  look={look}
                  person={li}
                  actions={actions}
                  wearing={wearing.wearing === `${owner}/${look.id}`}
                  wearBusy={!!wearing.wearing}
                  revealing={revealing.revealing === look.id}
                  revealBusy={!!revealing.revealing}
                  onWear={() => void wearing.wear(owner, look.id)}
                  onReveal={() => void revealing.reveal(look.id)}
                  onShow={() => setShowing(look)}
                  onOpenStory={onOpenStory}
                  onSeen={() => markSeen(look.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="of-empty">{t("ui.otomeForge.wardrobe.none")}</p>
        )}
        {wearing.error && wearing.errorOwner === owner ? (
          <p className="of-notice of-notice--error" role="alert">
            {wearing.error}
          </p>
        ) : null}
        {revealing.error ? (
          <p className="of-notice of-notice--error" role="alert">
            {revealing.error}
          </p>
        ) : null}
        <p className="of-hint">{t("ui.otomeForge.wardrobe.hint")}</p>
      </section>

      {owner === "me" && (data.gifts || data.figurines) ? (
        <OwnedGifts
          runKey={runKey}
          view={view}
          wardrobe={data}
          labelId={`${group}-gifts`}
          actions={actions}
          onOpenStory={onOpenStory}
        />
      ) : null}

      {couples.length ? (
        <section className="of-section of-glass" aria-labelledby={`${group}-couples`}>
          <h2 id={`${group}-couples`} className="of-section-title">
            {t("ui.otomeForge.wardrobe.couplesTitle")}
          </h2>
          <p className="of-hint">{t("ui.otomeForge.wardrobe.couplesText")}</p>
          <ul className="of-couples">
            {couples.map((couple) => (
              <li key={`${couple.his.id}:${couple.hers.id}`}>
                <CoupleCard runKey={runKey} view={view} couple={couple} actions={actions} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {showing ? <ShowDialog runKey={runKey} view={view} look={showing} onClose={() => setShowing(null)} /> : null}
      <PaintReviewDialog actions={actions} />
    </div>
  );
}

/** #2128: the gifts and figurines bought in the Shop, on the Shop's shelf. */
function OwnedGifts({
  runKey,
  view,
  wardrobe,
  labelId,
  actions,
  onOpenStory,
}: {
  runKey: string;
  view: RunView;
  wardrobe: WardrobeView;
  labelId: string;
  actions: ItemActions;
  onOpenStory: (key: string) => void;
}) {
  const { t } = useTranslation();
  const gifts = GIFT_IDS.flatMap((gift) => {
    const count = wardrobe.gifts?.[gift] ?? 0;
    return count > 0 ? [{ gift, count }] : [];
  });
  const figurines = (wardrobe.figurines ?? []).flatMap((entry) => {
    const li = view.lis.find((candidate) => candidate.id === entry.li);
    return li ? [{ ...entry, li }] : [];
  });
  return (
    <section className="of-section of-glass" aria-labelledby={labelId}>
      <h2 id={labelId} className="of-section-title">
        {t("ui.otomeForge.wardrobe.giftsTitle")}
      </h2>
      {gifts.length || figurines.length ? (
        <ul className="of-shop-shelf of-shop-shelf--tall" aria-labelledby={labelId}>
          {gifts.map(({ gift, count }) => {
            const name = t(GIFT_NAME_KEYS[gift]);
            return (
              <li key={gift} className="of-shop-slot">
                <span className="of-shop-stand">
                  <GiftArt gift={gift} className="of-shop-item" />
                  <span className="of-shelf-count" aria-hidden="true">
                    ×{count}
                  </span>
                </span>
                <span className="of-shop-name" aria-hidden="true">
                  {name}
                </span>
                <span className="of-visually-hidden">{t("ui.otomeForge.shop.ownedCount", { name, count })}</span>
              </li>
            );
          })}
          {figurines.map(({ li, story, ...picture }) => {
            const name = t("ui.otomeForge.shop.figurineOf", { name: li.name });
            return (
              <li key={li.id} className="of-shop-slot" style={{ "--of-li-accent": accentOf(li) } as CSSProperties}>
                <span className="of-shop-stand">
                  <FigurineArt li={li} url={picture.url} className="of-shop-item" />
                </span>
                <span className="of-shop-name">{name}</span>
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass of-button--small of-shop-buy"
                  aria-label={t("ui.otomeForge.shop.playSceneLabel", { name: li.name })}
                  onClick={() => onOpenStory(story.key)}
                >
                  <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
                  {t("ui.otomeForge.shop.playScene")}
                </button>
                <FigurinePaint runKey={runKey} view={view} li={li.id} name={name} picture={picture} actions={actions} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="of-empty">{t("ui.otomeForge.wardrobe.giftsNone")}</p>
      )}
      <p className="of-hint">{t("ui.otomeForge.wardrobe.giftsHint")}</p>
    </section>
  );
}

/** A look as an item, for its first open and its paint (the Wardrobe lists looks, not items). */
const lookItem = (look: LookView): ItemView | null =>
  look.item
    ? {
        id: look.id,
        kind: look.item.kind,
        rarity: look.item.rarity,
        banner: "",
        li: look.owner === "me" ? null : look.owner,
        title: look.item.title,
        look: { name: look.name },
        owned: true,
        art: look.art,
        story: look.story ?? null,
      }
    : null;

interface LookCardProps {
  runKey: string;
  view: RunView;
  look: LookView;
  /** Whose look (null for hers). */
  person: RunLiView | null;
  actions: ItemActions;
  wearing: boolean;
  wearBusy: boolean;
  revealing: boolean;
  revealBusy: boolean;
  onWear: () => void;
  onReveal: () => void;
  onShow: () => void;
  onOpenStory: (key: string) => void;
  /** 0.21.0: the card was clicked, so a new look is new no more. */
  onSeen: () => void;
}

function LookCard({
  runKey,
  view,
  look,
  person,
  actions,
  wearing,
  wearBusy,
  revealing,
  revealBusy,
  onWear,
  onReveal,
  onShow,
  onOpenStory,
  onSeen,
}: LookCardProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const nameRef = useRef<HTMLHeadingElement>(null);
  const wornRef = useRef<HTMLParagraphElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const item = lookItem(look);
  const name = lookName(t, look);
  // #2583: a costume whose look is not written yet: its Open writes it, and it cannot be shown until then.
  const unwritten = !!look.costume && !look.name;
  const url = look.url ?? readyArt(look.art);
  const who = person?.name ?? view.player.name;
  const images = imagesOn(view);
  // #2677: the base look's Repaint, named in its review as Your cast names it; its first paint stays Your cast's.
  const standard = standardRepaint(look, images);
  const target = item
    ? itemPaintTarget(runKey, item)
    : look.id === BASE_LOOK
      ? standardTarget(
          runKey,
          look.owner,
          person
            ? t("ui.otomeForge.setup.forgeStepPaint", { name: person.name })
            : t("ui.otomeForge.setup.forgeStepPaintPlayer"),
        )
      : null;
  const busy = target ? actions.busy.has(target.id) : false;
  // A base look whose repaint did not finish keeps its portrait and says so, with the provider's reason (#2594).
  const unfinished =
    standard === "retry"
      ? `${t("ui.otomeForge.setup.repaintFailed")}${
          look.art?.provider ? ` ${otome.stepErrorMessage("provider", look.art.provider)}` : ""
        }`
      : undefined;
  const error = (target ? actions.errors[target.id] : undefined) ?? unfinished;
  const faces = look.faces ? FACES.filter((face) => look.faces?.[face]) : [];
  // Wearing one of theirs paints its faces in the background when they are not painted yet (S/routes/wardrobe.ts).
  const wearPaintsFaces = look.owner !== "me" && images && view.world.images.expressions && faces.length < FACES.length;
  const held = !!item && (paintWaits(look.art) || (!!look.alternateForm && !look.spoilered && !look.art && images));
  // 0.24.0: a painted look can be painted again, as the base look's Repaint does; its picture stays until a new one lands.
  const repaint = item ? !held && look.art?.state === "ready" && images : !!standard;
  const shownAll = look.owner === "me" && view.lis.length > 0 && view.lis.every((li) => look.shownTo?.includes(li.id));
  const single = view.lis.length === 1 ? view.lis[0]! : null;
  const showLabel = single
    ? t("ui.otomeForge.wardrobe.show", { name: single.name })
    : t("ui.otomeForge.wardrobe.showSomeone");
  // Open, Paint or Wear leaves once it is done: focus goes to "Worn at home", the card's next action, or its name.
  const onFocus = useRefocus(
    `${look.spoilered ? "spoiler" : ""}|${look.unopened}|${held}|${repaint}|${look.worn}`,
    () =>
      (look.worn ? wornRef.current : null) ??
      actionsRef.current?.querySelector<HTMLElement>("button") ??
      nameRef.current,
  );
  if (look.spoilered) {
    const canConsentPaint = !!item && images && (!look.art || paintWaits(look.art));
    return (
      <article
        className="of-ward-look"
        onFocus={onFocus}
        data-spoilered="true"
        style={person ? ({ "--of-li-accent": accentOf(person) } as CSSProperties) : undefined}
      >
        <span
          className="of-ward-frame of-ward-frame--spoiler"
          data-painting={look.art?.state === "pending"}
          aria-hidden="true"
        >
          <BookLock size={28} strokeWidth={1.6} className="of-ward-spoiler-icon" />
        </span>
        <div className="of-ward-look-body">
          <h3 ref={nameRef} className="of-ward-look-name" tabIndex={-1}>
            {t("ui.otomeForge.wardrobe.spoilerFormTitle")}
          </h3>
          <p className="of-hint">{t("ui.otomeForge.wardrobe.spoilerFormHint")}</p>
          {look.art?.state === "pending" ? (
            <p className="of-hint" role="status">
              {t("ui.otomeForge.wish.painting")}
            </p>
          ) : null}
          <div ref={actionsRef} className="of-ward-actions">
            {canConsentPaint ? (
              <>
                <button
                  type="button"
                  className="of-button of-button--primary of-button--small"
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) void actions.paintItem(item, { skipReview: true });
                  }}
                >
                  {look.art && look.art.state !== "waiting-consent" ? (
                    <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
                  )}
                  {!look.art || look.art.state === "waiting-consent"
                    ? t("ui.otomeForge.wish.paint")
                    : t("ui.otomeForge.wish.paintRetry")}
                </button>
                <CostHint images={1} />
              </>
            ) : null}
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              aria-disabled={revealBusy}
              onClick={() => {
                if (!revealBusy) onReveal();
              }}
            >
              <Eye size={14} strokeWidth={2} aria-hidden="true" />
              {revealing ? t("ui.otomeForge.wardrobe.revealingSpoiler") : t("ui.otomeForge.wardrobe.revealSpoiler")}
            </button>
          </div>
          {error ? (
            <p className="of-notice of-notice--error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </article>
    );
  }
  return (
    <article
      className="of-ward-look"
      onFocus={onFocus}
      // A click on its picture or on any of its buttons (Enter and Space on one click too) is looking at it.
      onClick={look.new ? onSeen : undefined}
      data-worn={look.worn}
      style={person ? ({ "--of-li-accent": accentOf(person) } as CSSProperties) : undefined}
    >
      <span className="of-ward-frame" data-painting={look.art?.state === "pending"} aria-hidden="true">
        <LookImage
          src={url}
          cut={!!url && !!look.cut?.includes(url)}
          alt=""
          loading="lazy"
          decoding="async"
          fallback={<span className="of-item-initials">{initialsOf(who)}</span>}
        />
        {look.worn ? (
          <span className="of-ward-worn">
            <House size={11} strokeWidth={2.4} />
          </span>
        ) : null}
      </span>
      <div className="of-ward-look-body">
        <h3 ref={nameRef} className="of-ward-look-name" tabIndex={-1}>
          {name}
          {look.new ? (
            <span className="of-tab-dot of-new-dot of-item-dot">
              <span className="of-visually-hidden">{t("ui.otomeForge.common.newItem")}</span>
            </span>
          ) : null}
        </h3>
        {look.alternateForm ? (
          <p className="of-ward-alt-badge">{t("ui.otomeForge.wardrobe.alternateFormBadge")}</p>
        ) : look.item ? (
          <RarityStars rarity={look.item.rarity} />
        ) : null}
        <ImageDescription text={look.description} />
        {look.worn ? (
          <p ref={wornRef} className="of-ward-look-state" tabIndex={-1}>
            {t("ui.otomeForge.wardrobe.worn")}
          </p>
        ) : null}
        {look.art?.state === "pending" ? (
          <p className="of-hint" role="status">
            {t("ui.otomeForge.wish.painting")}
          </p>
        ) : null}
        {/* A check once all five faces are painted (the server's facesPainted: his Engine sprites are not), not the
            faces themselves: the Wardrobe never downloads them. */}
        {look.facesPainted ? (
          <p className="of-ward-expressions">
            {t("ui.otomeForge.wardrobe.expressions")}
            <Check size={13} strokeWidth={2.6} role="img" aria-label={t("ui.otomeForge.wardrobe.expressionsPainted")} />
          </p>
        ) : null}
        <div ref={actionsRef} className="of-ward-actions">
          {item && look.unopened ? (
            <>
              <button
                type="button"
                className="of-button of-button--primary of-button--small"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) void actions.open(item);
                }}
              >
                <Sparkle size={14} strokeWidth={2} aria-hidden="true" />
                {busy ? t("ui.otomeForge.wish.opening") : t("ui.otomeForge.wardrobe.open")}
              </button>
              {/* #2583: a costume with no look yet: this open writes it (1 call), before what any open costs. */}
              {unwritten ? (
                <p className="of-cost">
                  <Feather size={14} strokeWidth={2} aria-hidden="true" />
                  <span>{t("ui.otomeForge.costumes.cost")}</span>
                </p>
              ) : null}
              <OpenCost item={item} images={images} ask={view.world.images.ask} />
            </>
          ) : null}
          {target && !look.unopened && (held || repaint) ? (
            <>
              <button
                type="button"
                className="of-button of-button--quiet of-glass of-button--small"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) void actions.paint(target);
                }}
              >
                {held && look.art && look.art.state !== "waiting-consent" ? (
                  <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
                )}
                {!held
                  ? t("ui.otomeForge.wardrobe.repaintLook", { look: name })
                  : !look.art || look.art.state === "waiting-consent"
                    ? t("ui.otomeForge.wish.paint")
                    : t("ui.otomeForge.wish.paintRetry")}
              </button>
              <CostHint images={1} />
            </>
          ) : null}
          {look.wearable && !look.worn ? (
            <>
              <button
                type="button"
                className="of-button of-button--quiet of-glass of-button--small"
                aria-disabled={wearBusy}
                aria-label={t("ui.otomeForge.wardrobe.wearNamed", { look: name })}
                onClick={() => {
                  if (!wearBusy) onWear();
                }}
              >
                <House size={14} strokeWidth={2} aria-hidden="true" />
                {wearing ? t("ui.otomeForge.wardrobe.wearing") : t("ui.otomeForge.wardrobe.wear")}
              </button>
              {wearPaintsFaces ? (
                <CostHint images={FACES.length} note={t("ui.otomeForge.setup.costExpressionsNote")} />
              ) : null}
            </>
          ) : null}
          {look.owner === "me" && look.item && !unwritten && view.lis.length ? (
            // Showing is one line of theirs (no picture): it works without images too.
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              aria-label={
                single
                  ? t("ui.otomeForge.wardrobe.showNamed", { name: single.name, look: name })
                  : t("ui.otomeForge.wardrobe.showSomeoneNamed", { look: name })
              }
              onClick={onShow}
            >
              <Heart size={14} strokeWidth={2} aria-hidden="true" />
              {showLabel}
              {shownAll ? <Check size={13} strokeWidth={2.6} aria-hidden="true" /> : null}
            </button>
          ) : null}
          {look.story?.key ? (
            <button
              type="button"
              className="of-button of-button--text of-button--small"
              onClick={() => onOpenStory(look.story!.key)}
            >
              <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.wish.readFirstWear")}
            </button>
          ) : null}
        </div>
        {!look.wearable && !look.unopened && !held && !repaint && look.art?.state !== "pending" ? (
          <p className="of-hint">
            {images ? t("ui.otomeForge.wardrobe.notWearable") : t("ui.otomeForge.wardrobe.notWearableNoImages")}
          </p>
        ) : null}
        {error ? (
          <p className="of-notice of-notice--error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function CoupleCard({
  runKey,
  view,
  couple,
  actions,
}: {
  runKey: string;
  view: RunView;
  couple: CoupleSet;
  actions: ItemActions;
}) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const li = view.lis.find((item) => item.id === couple.his.li) ?? null;
  const target = pairTarget(runKey, couple);
  const busy = actions.busy.has(target.id);
  // #2299: a kept portrait stays on screen while a repaint paints it again and after that failed.
  const pair = readyArt(couple.pair);
  const painting = couple.pair?.state === "pending" || busy;
  const repaint = couple.pair?.state === "ready";
  const retry = couple.pair?.state === "failed" || couple.pair?.state === "stopped";
  // "Paint a pair portrait" leaves while it paints: focus goes to the set's title, then the status under it is read.
  const onFocus = useRefocus(`${painting}|${!!pair}`, () => titleRef.current);
  const half = (side: "his" | "hers") => {
    const look = couple[side];
    const name = side === "his" ? (li?.name ?? "") : view.player.name;
    return (
      <span className="of-couple-half" data-owned={look.owned}>
        <span className="of-ward-frame of-ward-frame--small" aria-hidden="true">
          <LookImage
            src={look.url}
            cut={!!look.cut}
            alt=""
            loading="lazy"
            decoding="async"
            fallback={<span className="of-item-initials">{initialsOf(name)}</span>}
          />
        </span>
        <span className="of-couple-name">{look.name}</span>
        <span className="of-couple-state">
          {look.owned ? (
            <>
              <Check size={12} strokeWidth={3} aria-hidden="true" />
              {t("ui.otomeForge.wardrobe.owned")}
            </>
          ) : (
            t("ui.otomeForge.wardrobe.missing")
          )}
        </span>
      </span>
    );
  };
  return (
    <article
      className="of-couple"
      onFocus={onFocus}
      data-complete={couple.complete}
      style={li ? ({ "--of-li-accent": accentOf(li) } as CSSProperties) : undefined}
    >
      <h3 ref={titleRef} className="of-couple-title" tabIndex={-1}>
        {li ? t("ui.otomeForge.wardrobe.coupleWith", { name: li.name }) : t("ui.otomeForge.wardrobe.couplesTitle")}
        {couple.complete ? <span className="of-badge">{t("ui.otomeForge.wardrobe.complete")}</span> : null}
      </h3>
      <div className="of-couple-pair">
        {half("his")}
        <Heart className="of-couple-heart" size={16} strokeWidth={0} fill="currentColor" aria-hidden="true" />
        {half("hers")}
      </div>
      {pair ? (
        <img
          className="of-couple-portrait"
          src={pair}
          alt={t("ui.otomeForge.wardrobe.pairAlt", { name: li?.name ?? "" })}
        />
      ) : null}
      {painting ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.wardrobe.pairPainting")}
        </p>
      ) : couple.canPaintPair && imagesOn(view) ? (
        <div className="of-inline-actions">
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) void actions.paint(target);
            }}
          >
            <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
            {retry
              ? t("ui.otomeForge.wish.paintRetry")
              : repaint
                ? t("ui.otomeForge.wardrobe.repaintPair")
                : t("ui.otomeForge.wardrobe.paintPair")}
          </button>
          <CostHint images={1} />
        </div>
      ) : pair ? null : !couple.complete ? (
        <p className="of-hint">{t("ui.otomeForge.wardrobe.coupleHint")}</p>
      ) : null}
      {actions.errors[target.id] ? (
        <p className="of-notice of-notice--error" role="alert">
          {actions.errors[target.id]}
        </p>
      ) : null}
    </article>
  );
}

function reactionsOf(result: ShowResult | null, lis: readonly RunLiView[]): ShowReaction[] {
  if (!result) return [];
  if (result.reactions?.length) return result.reactions;
  return lis[0] ? [{ li: lis[0].id, line: result.line, ...(result.face ? { face: result.face } : {}) }] : [];
}

/** Show off one of her looks to every love interest in one call, playing their reactions one after another. */
function ShowDialog({
  runKey,
  view,
  look,
  onClose,
}: {
  runKey: string;
  view: RunView;
  look: LookView;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const audio = useOtomeAudio();
  const { speaking } = useAudioSnapshot();
  const [result, setResult] = useState<ShowResult | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const started = useRef(false);
  const mounted = useRef(true);
  const playRun = useRef<ShowPlaybackRun | null>(null);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const name = lookName(t, look);

  const reactions = reactionsOf(result, view.lis);
  const current = reactions[index] ?? reactions[0] ?? null;
  const person = current
    ? (view.lis.find((item) => item.id === current.li) ?? null)
    : view.lis.length === 1
      ? view.lis[0]!
      : null;
  const voiceRef = current ? `show:${look.id}:${current.li}` : "";

  const stopPlayback = () => {
    playRun.current?.cancel();
    playRun.current = null;
    audio?.stopVoice();
  };

  const dismiss = () => {
    stopPlayback();
    audio?.prepare([]);
    onClose();
  };

  const show = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const shown = await otome.post<ShowResult>(`${runPath(runKey)}/wardrobe/show`, { look: look.id });
      void invalidateCollection(queryClient, runKey);
      if (!mounted.current) return;
      setIndex(0);
      setResult(shown);
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  // Show to every love interest at once as soon as the dialog opens.
  useEffect(() => {
    mounted.current = true;
    if (!started.current) {
      started.current = true;
      void show();
    }
    return () => {
      mounted.current = false;
    };
    // Once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus the first line and play voiced reactions one after another.
  useEffect(() => {
    const list = reactionsOf(result, view.lis);
    if (!list.length) return;
    lineRef.current?.focus({ preventScroll: true });
    if (!audio) return;
    const segmentAt = (i: number) => {
      const entry = list[i];
      const who = entry ? view.lis.find((item) => item.id === entry.li) : undefined;
      return entry && who ? ({ speaker: who.name, text: entry.line, expression: entry.face ?? "" } as const) : null;
    };
    // Saved reactions stay fixed per look and love interest, so clips cache and prepare ahead cleanly.
    const prepared = list.flatMap((entry, i) => {
      const segment = segmentAt(i);
      return segment ? [{ segment, ref: `show:${look.id}:${entry.li}` }] : [];
    });
    audio.prepare(prepared);
    const run = playShowReactions(list.length, 0, {
      onIndex: (i) => {
        if (mounted.current) setIndex(i);
      },
      wouldSpeak: (i) => {
        const segment = segmentAt(i);
        return !!segment && audio.wouldSpeak(segment);
      },
      speak: async (i) => {
        const entry = list[i];
        const segment = segmentAt(i);
        if (!entry || !segment) return "silent";
        return audio.speak(segment, `show:${look.id}:${entry.li}`);
      },
      sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
    });
    playRun.current = run;
    return () => {
      run.cancel();
      if (playRun.current === run) playRun.current = null;
      audio.prepare([]);
      audio.stopVoice();
    };
    // Once per Show result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const select = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= reactions.length) return;
    stopPlayback();
    setIndex(nextIndex);
    const entry = reactions[nextIndex];
    const who = entry ? view.lis.find((item) => item.id === entry.li) : undefined;
    if (entry && who && audio) {
      const segment = { speaker: who.name, text: entry.line, expression: entry.face ?? "" } as const;
      if (audio.wouldSpeak(segment)) {
        void audio.speak(segment, `show:${look.id}:${entry.li}`);
      }
    }
  };

  const face =
    current?.face && person?.expressions?.[current.face]
      ? person.expressions[current.face]
      : (person?.worn?.url ?? person?.portrait);
  const affection =
    person && result
      ? result.grants.filter((grant) => grant.li === person.id).reduce((sum, grant) => sum + grant.affection, 0)
      : 0;
  return (
    <Dialog
      wide
      title={
        person
          ? t("ui.otomeForge.wardrobe.showTitle", { name: person.name, look: name })
          : t("ui.otomeForge.wardrobe.showAllTitle", { look: name })
      }
      onClose={dismiss}
      actions={
        <button type="button" className="of-button of-button--quiet of-glass" onClick={dismiss}>
          <X size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.wardrobe.close")}
        </button>
      }
    >
      {busy ? (
        <div className="of-planning" role="status">
          <Heart className="of-pulse" size={24} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
          <p className="of-body">
            {view.lis.length === 1 && person
              ? t("ui.otomeForge.wardrobe.showing", { name: person.name })
              : t("ui.otomeForge.wardrobe.showingAll")}
          </p>
        </div>
      ) : null}
      {current && person ? (
        <>
          <figure
            className="of-show-line"
            aria-live="polite"
            style={{ "--of-li-accent": accentOf(person) } as CSSProperties}
          >
            <span className="of-avatar of-avatar--hero" aria-hidden="true">
              {face ? <FaceImage src={face} /> : initialsOf(person.name)}
            </span>
            <figcaption className="of-show-who">{person.name}</figcaption>
            <p ref={lineRef} className="of-show-text" tabIndex={-1}>
              “{current.line}”
            </p>
            {audio?.wouldSpeak({ speaker: person.name, text: current.line }) ? (
              <button
                type="button"
                className="of-button of-button--text of-button--small"
                onClick={() => {
                  if (speaking === voiceRef) {
                    stopPlayback();
                  } else {
                    stopPlayback();
                    void audio.speak(
                      { speaker: person.name, text: current.line, expression: current.face ?? "" },
                      voiceRef,
                    );
                  }
                }}
              >
                {speaking === voiceRef
                  ? t("ui.otomeForge.audio.stopVoice")
                  : t("ui.otomeForge.audio.playVoice", { name: person.name })}
              </button>
            ) : null}
            {affection ? (
              <p className="of-grant">
                <Heart size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                {t("ui.otomeForge.wardrobe.affection", { name: person.name, amount: affection })}
              </p>
            ) : null}
          </figure>
          {reactions.length > 1 ? (
            <div className="of-show-controls">
              <ul className="of-show-cast" aria-label={t("ui.otomeForge.wardrobe.showCast")}>
                {reactions.map((entry, entryIndex) => {
                  const who = view.lis.find((item) => item.id === entry.li);
                  if (!who) return null;
                  return (
                    <li key={entry.li}>
                      <button
                        type="button"
                        className="of-show-pill"
                        style={{ "--of-li-accent": accentOf(who) } as CSSProperties}
                        aria-pressed={entryIndex === index}
                        onClick={() => select(entryIndex)}
                      >
                        <span className="of-avatar" aria-hidden="true">
                          {who.portrait ? <FaceImage src={who.portrait} /> : initialsOf(who.name)}
                        </span>
                        <span>{who.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="of-show-nav">
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass of-button--small"
                  aria-label={t("ui.otomeForge.wardrobe.showPrev")}
                  disabled={index === 0}
                  onClick={() => select(index - 1)}
                >
                  <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
                </button>
                <span className="of-show-count">
                  {index + 1} / {reactions.length}
                </span>
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass of-button--small"
                  aria-label={t("ui.otomeForge.wardrobe.showNext")}
                  disabled={index >= reactions.length - 1}
                  onClick={() => select(index + 1)}
                >
                  <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
      {error && !busy ? (
        <>
          <p className="of-notice of-notice--error" role="alert">
            {otome.errorMessage(error)}
          </p>
          <div className="of-show-retry">
            <button
              type="button"
              className="of-button of-button--quiet of-glass of-button--small"
              onClick={() => void show()}
            >
              <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
