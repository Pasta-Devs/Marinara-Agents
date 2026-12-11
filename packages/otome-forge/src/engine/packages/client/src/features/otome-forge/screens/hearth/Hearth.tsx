// ──────────────────────────────────────────────
// Otome Hearth: the Hearth (#2542), her own home, opened by the door on Home once a love interest stands at affection
// rank 10. The room as she decorated it, with the guest who is home standing in it as Home stands him up (his look cut
// out, and one of his faces while he reacts); who is home, when more than one guest could be; Decorate; and what the
// two of them do there: Cook together, Spend time, and the letters guests leave.
// The room is painted when the story has an image connection and she asked for it (the painting behind him), and
// drawn from the pieces' built-in shapes otherwise (RoomDrawing.tsx): before the first paint, when the painting fails
// to load, and by default once the room was redecorated, since the painting then shows the room as it was. Painted /
// Drawn switches between the two while both exist. A painting kept from before images were turned off still shows
// while it shows the room as it is; once the room was redecorated it cannot be repainted, so the drawn room shows
// alone. Either way the room is decorative, and what is placed is listed in words for screen readers. Everything
// works without images and without audio.
// A story that has ended opens the Hearth to look at only: the room, who was home and the kept letters.
// The view is read again when the local day changes while the Hearth is open, as Home's is: a new day's letter waits.
// ──────────────────────────────────────────────
// Routes (S/routes/hearth.ts): GET /runs/:run/hearth → HearthView (hooks/use-hearth.ts; no model call, no paint).
// POST .../hearth/design → {hearth}: Decorate's Save ({wallpaper, placed}), and who is home ({guest} alone, so the
// stored design stays as it is). POST .../hearth/art paints the room: ONE image, on a tap only (Paint, Try again,
// Repaint), through usePaintOnTap, so Ask before painting confirms it first and the Engine's prompt review shows POST
// .../hearth/art/prompt for editing (its design fingerprint goes back with the edited prompt, and a room changed
// since is refused unpaid); it never pays twice for one tap. Cook together, the letters and Spend time name their own
// routes (CookTogether.tsx, Letters.tsx, SpendTime.tsx).
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  Armchair,
  BookOpen,
  CookingPot,
  Feather,
  Heart,
  HeartCrack,
  Lock,
  RotateCcw,
  Sofa,
  Sparkles,
  Star,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { CostHint } from "../../components/CostHint";
import { PaintButton, usePaintOnTap } from "../../components/PaintOnTap";
import { hearthQueryKey, scrollPageTo, useHearth } from "../../hooks/use-hearth";
import { imagesOn } from "../../hooks/use-items";
import { runPath } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import { localDay } from "../../lib/tap-mood";
import { useOtomeProps } from "../../props";
import type { LiId, RunLiView, RunView } from "../../shared/api-types";
import { AFFECTION_EARNINGS, STARLIGHT_EARNINGS } from "../../shared/economy";
import type { Face } from "../../shared/faces";
import type { HearthDesignInput, HearthView } from "../../shared/hearth";
import { PALETTE } from "../../theme/tokens";
import { CutoutFigure, type FigureArt } from "../home/CutoutFigure";
import { toFigureArt, useMinute } from "../home/HomeScreen";
import { FACE_LABEL_KEYS, usePreloadedFaces } from "../reader/FacePlate";
import { Pills } from "../setup/parts";
import { CookTogether, type CookReaction } from "./CookTogether";
import { Decorate } from "./Decorate";
import { Letters } from "./Letters";
import { RoomDrawing, SPOT_KEYS, placedPieces, usePieceText } from "./RoomDrawing";
import { MOOD_KEYS, SpendTime } from "./SpendTime";

/**
 * The guest at home as the room shows him: his look, cut out when it can be, or the face he makes on it. A face shows
 * cut out on a cut-out look and uncut on an uncut one (both then stand before the same backdrop), and steps down to
 * his plain look if it fails to load.
 */
function figureOf(view: Pick<HearthView, "look" | "faces">, face: Face | ""): FigureArt | null {
  const plain = toFigureArt(view.look);
  const made = face ? view.faces[face] : undefined;
  if (!made || view.look?.source !== "look") return plain;
  const then = plain ? { fallback: plain } : {};
  if (made.cutout) return { url: made.cutout, cut: true, kind: "look", ...then };
  return view.look.cutout ? plain : { url: made.url, cut: false, kind: "look", ...then };
}

interface HearthProps {
  runKey: string;
  view: RunView;
  /** Opens a home scene in the reader, whose Back returns here. */
  onOpenScene: (key: string) => void;
}

export function Hearth({ runKey, view, onOpenScene }: HearthProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const { timeZone } = useOtomeProps();
  const hearth = useHearth(runKey);
  const data = hearth.data;
  // A new local day while the Hearth is open brings its letter (Home's pattern, C/screens/home/HomeScreen.tsx).
  const day = localDay(timeZone, new Date(useMinute()));
  const shownDay = useRef(day);
  useEffect(() => {
    if (shownDay.current === day) return;
    shownDay.current = day;
    void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) });
  }, [day, queryClient, runKey]);
  const head = (
    <div className="of-page-head of-page-head--tight">
      <h1 className="of-title" tabIndex={-1}>
        {t("ui.otomeForge.hearth.title")}
      </h1>
      <p className="of-hand">{t("ui.otomeForge.hearth.note")}</p>
    </div>
  );
  if (!data) {
    return (
      <div className="of-page of-hearth">
        {head}
        {hearth.isError ? (
          <div className="of-panel of-panel--center of-card of-glass" role="alert">
            <p className="of-error">{otome.errorMessage(hearth.error, "ui.otomeForge.hearth.loadFailed")}</p>
            <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void hearth.refetch()}>
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
            </button>
          </div>
        ) : (
          <div className="of-center" role="status">
            <Heart className="of-pulse" size={26} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            <p className="of-body">{t("ui.otomeForge.hearth.loading")}</p>
          </div>
        )}
      </div>
    );
  }
  // The door on Home stays shut until then; this is for a view older than the story (another tab, a reset).
  if (!data.unlocked) {
    return (
      <div className="of-page of-hearth">
        {head}
        <p className="of-empty">
          <Lock size={20} strokeWidth={1.8} aria-hidden="true" />
          {t("ui.otomeForge.home.hearthLocked")}
        </p>
      </div>
    );
  }
  return (
    <div className="of-page of-hearth">
      {head}
      <HearthHome runKey={runKey} view={view} data={data} onOpenScene={onOpenScene} />
    </div>
  );
}

interface HearthHomeProps extends HearthProps {
  data: HearthView;
}

function HearthHome({ runKey, view, data, onOpenScene }: HearthHomeProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const pieceText = usePieceText();
  const id = useId();
  const [mode, setMode] = useState<"room" | "cook">("room");
  const [sheet, setSheet] = useState<"decorate" | "visit" | null>(null);
  /** How he reacts in Cook together: the face on him and the line beside him. */
  const [reaction, setReaction] = useState<CookReaction | null>(null);
  /** Painted or Drawn, once she chose; else painted while the painting shows the room as it is. */
  const [wanted, setWanted] = useState<"painted" | "drawn" | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [picked, setPicked] = useState<LiId | null>(null);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const roomRef = useRef<HTMLElement>(null);
  const cookButton = useRef<HTMLButtonElement>(null);
  const backFromCook = useRef(false);
  /** Counts the writes of the Hearth's view, a guest change's and Decorate's alike: only the newest answer is kept. */
  const saving = useRef(0);

  const live = !data.ended;
  const guest = view.lis.find((li) => li.id === data.guest) ?? null;
  const accent = guest ? accentOf(guest) : PALETTE.rose;
  const liOf = (li: LiId): RunLiView[] => view.lis.filter((entry) => entry.id === li);
  const free = data.guests.flatMap((entry) => (entry.held ? [] : liOf(entry.li)));
  const held = data.guests.flatMap((entry) => (entry.held ? liOf(entry.li) : []));
  const cooking = mode === "cook" && !!guest && live;

  // ── The room: the painting when there is one to show, else the drawing ──
  const art = data.art;
  const images = imagesOn(view);
  // With images off, a painting of the room as it was cannot be repainted: the drawn room shows alone then.
  const picture = art?.url && art.url !== broken && (images || art.current) ? art.url : null;
  const show = picture ? (wanted ?? (art?.current ? "painted" : "drawn")) : "drawn";
  /** Paint and Repaint are offered; the stale painting's hint names Repaint only then. */
  const canPaint = live && images;
  const paint = usePaintOnTap({
    path: `${runPath(runKey)}/hearth/art`,
    art: art ?? undefined,
    ask: view.world.images.ask,
    onSettled: () => {
      // The new painting shows the room as it is: it shows by itself again.
      setWanted(null);
      void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) });
    },
    askTitle: t("ui.otomeForge.hearth.paintAskTitle"),
    askText: t("ui.otomeForge.hearth.paintAskText"),
    subject: t("ui.otomeForge.hearth.paintSubject"),
  });
  const wallpaper = data.pieces.find((piece) => piece.id === data.design.wallpaper);
  const placed = placedPieces(data.design, data.pieces);

  // ── Him: his look, and the face he makes while he reacts; each face decodes ahead ──
  const face = reaction?.face ?? "";
  usePreloadedFaces(
    Object.fromEntries(Object.entries(data.faces).map(([name, made]) => [name, made?.cutout ?? made?.url])),
  );
  const figureLabel = !guest
    ? ""
    : face
      ? t("ui.otomeForge.reader.faceOf", { name: guest.name, face: t(FACE_LABEL_KEYS[face]) })
      : guest.name;

  // Cook together's Back returns focus to the button that opened it.
  useEffect(() => {
    if (cooking || !backFromCook.current) return;
    backFromCook.current = false;
    cookButton.current?.focus({ preventScroll: true });
  }, [cooking]);

  const changeGuest = async (li: LiId) => {
    const mine = ++saving.current;
    setPicked(li);
    setGuestError(null);
    try {
      // The guest alone: a design sent with it could land after a later Decorate save and put the older room back.
      const body: HearthDesignInput = { guest: li };
      const answer = await otome.post<{ hearth: HearthView }>(`${runPath(runKey)}/hearth/design`, { ...body });
      if (mine === saving.current) queryClient.setQueryData<HearthView>(hearthQueryKey(runKey), answer.hearth);
    } catch (failure) {
      if (mine === saving.current) setGuestError(otome.errorMessage(failure, "ui.otomeForge.hearth.saveFailed"));
    } finally {
      if (mine === saving.current) setPicked(null);
    }
  };

  return (
    <>
      {data.ended ? <p className="of-notice">{t("ui.otomeForge.hearth.ended")}</p> : null}
      <section
        ref={roomRef}
        className="of-section of-glass of-hearth-home"
        aria-labelledby={`${id}-room`}
        style={{ "--of-li-accent": accent } as CSSProperties}
      >
        <h2 id={`${id}-room`} className="of-visually-hidden">
          {t("ui.otomeForge.hearth.roomTitle")}
        </h2>
        <div className="of-hearth-room" data-show={show} data-mode={cooking ? "cook" : "room"}>
          {show === "painted" && picture ? (
            <img
              className="of-hearth-art"
              src={picture}
              alt=""
              decoding="async"
              draggable={false}
              onError={() => setBroken(picture)}
            />
          ) : (
            <RoomDrawing className="of-hearth-art" design={data.design} pieces={data.pieces} />
          )}
          {guest ? (
            <CutoutFigure
              key={guest.id}
              who="him"
              name={guest.name}
              accent={accent}
              art={figureOf(data, face)}
              label={figureLabel}
              face={face}
              mood={face === "cold" ? "cold" : "fond"}
            />
          ) : null}
          {cooking && reaction?.line ? (
            <p key={reaction.line} className="of-hearth-bubble of-glass of-glass--strong" aria-hidden="true">
              {reaction.line}
            </p>
          ) : null}
        </div>
        <ul className="of-visually-hidden" aria-label={t("ui.otomeForge.hearth.roomContents")}>
          {wallpaper ? <li>{t("ui.otomeForge.hearth.roomWallpaper", { name: pieceText(wallpaper).name })}</li> : null}
          {placed.map(({ spot, piece }) => (
            <li key={spot}>
              {t("ui.otomeForge.hearth.roomPiece", { spot: t(SPOT_KEYS[spot]), name: pieceText(piece).name })}
            </li>
          ))}
        </ul>
        {/* His line, said once for a screen reader as it shows beside him. */}
        <p className="of-visually-hidden" aria-live="polite">
          {cooking && guest && reaction?.line
            ? t("ui.otomeForge.home.said", { name: guest.name, line: reaction.line })
            : ""}
        </p>
        {cooking ? null : (
          <>
            <p className="of-hearth-who">
              {guest ? t("ui.otomeForge.hearth.atHome", { name: guest.name }) : t("ui.otomeForge.hearth.atHomeNone")}
            </p>
            {live && free.length > 1 ? (
              <Pills
                small
                hideLegend
                legend={t("ui.otomeForge.hearth.guestLabel")}
                value={picked ?? data.guest}
                options={free.map((li) => ({ value: li.id, label: li.name }))}
                onChange={(li) => void changeGuest(li)}
              />
            ) : null}
            {held.map((li) => (
              <p key={li.id} className="of-notice">
                <HeartCrack size={15} strokeWidth={2} aria-hidden="true" />
                <span>{t("ui.otomeForge.hearth.heldNote", { name: li.name })}</span>
              </p>
            ))}
            {guestError ? (
              <p className="of-notice of-notice--error" role="alert">
                {guestError}
              </p>
            ) : null}
            {live || picture ? (
              <div className="of-inline-actions of-hearth-tools">
                {live ? (
                  <button
                    type="button"
                    className="of-button of-button--quiet of-glass of-button--small"
                    onClick={() => {
                      setSaved(false);
                      setSheet("decorate");
                    }}
                  >
                    <Sofa size={14} strokeWidth={2} aria-hidden="true" />
                    {t("ui.otomeForge.hearth.decorate")}
                  </button>
                ) : null}
                {canPaint ? (
                  <div className="of-hearth-paint">
                    <PaintButton
                      art={art ?? undefined}
                      painting={paint.painting}
                      onTap={paint.tap}
                      labels={{
                        paint: art?.url ? t("ui.otomeForge.hearth.repaint") : t("ui.otomeForge.hearth.paint"),
                        retry: t("ui.otomeForge.hearth.paintRetry"),
                        painting: t("ui.otomeForge.hearth.painting"),
                      }}
                    />
                    <CostHint images={1} />
                  </div>
                ) : null}
                {picture ? (
                  <Pills
                    small
                    hideLegend
                    legend={t("ui.otomeForge.hearth.roomShow")}
                    value={show}
                    options={[
                      { value: "painted", label: t("ui.otomeForge.hearth.roomPainted") },
                      { value: "drawn", label: t("ui.otomeForge.hearth.roomDrawn") },
                    ]}
                    onChange={setWanted}
                  />
                ) : null}
              </div>
            ) : null}
            {picture && art && !art.current ? (
              <p className="of-hint">
                {t(canPaint ? "ui.otomeForge.hearth.roomStale" : "ui.otomeForge.hearth.roomStaleEnded")}
              </p>
            ) : null}
            {paint.error ? (
              <p className="of-notice of-notice--error" role="alert">
                {otome.errorMessage(paint.error)}
              </p>
            ) : null}
            {art?.state === "failed" && art.error ? <p className="of-hint">{art.error}</p> : null}
            <div className="of-live" role="status">
              {saved ? <p className="of-notice">{t("ui.otomeForge.hearth.decorateSaved")}</p> : null}
            </div>
          </>
        )}
      </section>

      {cooking && guest ? (
        <CookTogether
          // A round belongs to the guest it started with: another guest at home starts the game anew.
          key={guest.id}
          runKey={runKey}
          li={guest}
          caps={data.cook}
          rupture={data.rupture}
          cold={data.cold}
          lines={data.cookLines}
          onReact={setReaction}
          // The room's top comes to the page's top, so he shows above the game.
          onShow={() => scrollPageTo(roomRef.current)}
          onExit={() => {
            backFromCook.current = true;
            setReaction(null);
            setMode("room");
          }}
        />
      ) : live && guest ? (
        <ul
          className="of-activities"
          aria-label={t("ui.otomeForge.hearth.activitiesLabel", { name: guest.name })}
          style={{ "--of-li-accent": accent } as CSSProperties}
        >
          <li className="of-activity of-glass" data-activity="cook">
            <span className="of-activity-icon" aria-hidden="true">
              <CookingPot size={22} strokeWidth={1.8} />
            </span>
            <div className="of-activity-body">
              <h2 className="of-activity-title">{t("ui.otomeForge.hearth.cookWith", { name: guest.name })}</h2>
              <p className="of-activity-text">{t("ui.otomeForge.hearth.cookText", { name: guest.name })}</p>
              <p className="of-activity-reward">
                <Star size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                <span>
                  {t("ui.otomeForge.hearth.cookReward", {
                    starlight: STARLIGHT_EARNINGS.cookRound,
                    delicious: STARLIGHT_EARNINGS.cookDelicious,
                    affection: AFFECTION_EARNINGS.cookRound,
                  })}
                </span>
              </p>
              <p className="of-cost">
                <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
                <span>{t("ui.otomeForge.hearth.cookCost")}</span>
              </p>
            </div>
            <button
              ref={cookButton}
              type="button"
              className="of-button of-button--primary of-button--small of-activity-play"
              aria-label={t("ui.otomeForge.hearth.cookWith", { name: guest.name })}
              onClick={() => {
                setSaved(false);
                setMode("cook");
              }}
            >
              {t("ui.otomeForge.hearth.cookPlay")}
            </button>
          </li>
          <li className="of-activity of-glass" data-activity="visit">
            <span className="of-activity-icon" aria-hidden="true">
              <Armchair size={22} strokeWidth={1.8} />
            </span>
            <div className="of-activity-body">
              <h2 className="of-activity-title">{t("ui.otomeForge.hearth.visitTitle")}</h2>
              <p className="of-activity-text">{t("ui.otomeForge.hearth.visitText")}</p>
              <p className="of-cost">
                <Feather size={13} strokeWidth={2} aria-hidden="true" />
                <span>{t("ui.otomeForge.hearth.visitCost")}</span>
              </p>
            </div>
            <div className="of-inline-actions of-activity-play">
              <button
                type="button"
                className="of-button of-button--primary of-button--small"
                onClick={() => {
                  setSaved(false);
                  setSheet("visit");
                }}
              >
                {t("ui.otomeForge.hearth.visitChoose")}
              </button>
              {data.scenes.flatMap((scene) =>
                liOf(scene.li).map((li) => (
                  <button
                    key={scene.key}
                    type="button"
                    className="of-button of-button--quiet of-glass of-button--small"
                    aria-label={t("ui.otomeForge.hearth.visitContinueLabel", {
                      name: li.name,
                      mood: t(MOOD_KEYS[scene.mood].title),
                    })}
                    onClick={() => onOpenScene(scene.key)}
                  >
                    <BookOpen size={14} strokeWidth={2} aria-hidden="true" />
                    {t("ui.otomeForge.hearth.visitContinueWith", { name: li.name })}
                  </button>
                )),
              )}
            </div>
          </li>
        </ul>
      ) : null}

      {cooking ? null : <Letters runKey={runKey} view={view} hearth={data} />}

      {sheet === "decorate" ? (
        <Decorate
          runKey={runKey}
          hearth={data}
          onClose={() => setSheet(null)}
          onSaved={(next) => {
            // A guest change still on its way is older than this save: its answer is dropped, not written over it.
            saving.current += 1;
            setPicked(null);
            queryClient.setQueryData<HearthView>(hearthQueryKey(runKey), next);
            // The room she just decorated shows, whatever the painting shows.
            setWanted(null);
            setSaved(true);
            setSheet(null);
          }}
        />
      ) : sheet === "visit" && guest && free.length ? (
        <SpendTime
          runKey={runKey}
          guests={free}
          initial={guest.id}
          scenes={data.scenes}
          onOpenScene={onOpenScene}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {paint.dialogs}
    </>
  );
}
