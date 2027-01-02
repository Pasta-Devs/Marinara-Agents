// Otome Hearth: the reader's title, scene count, place and content tags. Desktop shows its tools inline; mobile keeps
// mute, fullscreen and the disclosure visible, with the secondary tools stacked below. Rewrite names its call cost.
// #2924: Edit (a pencil) sits beside Rewrite and Ease off and opens the scene's lines read so far.
// A place waiting for "Ask before painting" (or failed) offers its paint beside its name, with its cost, and every place
// offers a background from the Engine's library (#2147), which paints nothing.
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft,
  EyeOff,
  FastForward,
  Feather,
  Image as ImageIcon,
  MapPin,
  MoreHorizontal,
  Paintbrush,
  Pencil,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  ScrollText,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import type { ChapterKind, ChapterView, MomentKind, NodeKind, RunLiView } from "../../shared/api-types";
import { hisSideLiOf } from "../../shared/arcs";
import { friendAirOfKey } from "../../shared/friends";
import { birthdayOfKey, playerBirthdayYear } from "../../shared/birthdays";
import { clearAirOfKey } from "../../shared/dates";
import { homeSceneOf } from "../../shared/hearth";
import { figurineLiOf } from "../../shared/shop";
import { FullscreenButton } from "../../components/Stage";
import { ImageDescription } from "../../components/ImageDescription";
import { useAudioSnapshot, useOtomeAudio } from "../../hooks/use-otome-audio";
import { tagLabelKey } from "./ContentTagsCard";

const KIND_KEYS: Record<Exclude<ChapterKind, "main">, string> = {
  prologue: "ui.otomeForge.prologue.title",
  route: "ui.otomeForge.story.kindRoute",
  repair: "ui.otomeForge.story.kindRepair",
  story: "ui.otomeForge.story.kindStory",
  date: "ui.otomeForge.story.kindDate",
};

/**
 * A chapter's title as the player reads it. A figurine scene (#2128) or a birthday scene (#2153) has no banner item to
 * name it, so it is titled in the player's language from its love interest's name (and the birthday's year); its saved
 * English title is the story's own, for prompts and memory (S/items/character-story.ts), and so does a scene that clears
 * the air with him (#2303), and a home scene (#2542, time spent with him at her Hearth). His side (#2155) keeps the
 * title of the chapter it tells again, and is named as his side of it.
 */
export function chapterTitle(
  t: ReturnType<typeof useTranslation>["t"],
  chapter: Pick<ChapterView, "key" | "title">,
  lis: ReadonlyArray<Pick<RunLiView, "id" | "name">>,
): string {
  const year = playerBirthdayYear(chapter.key);
  if (year !== null) return t("ui.otomeForge.birthday.playerTitle", { year });
  const birthday = birthdayOfKey(chapter.key);
  // #2458: a friend's scene to clear the air is named as a love interest's is.
  const clearAir =
    clearAirOfKey(chapter.key) ??
    (() => {
      const friend = friendAirOfKey(chapter.key);
      return friend ? { li: friend.id } : null;
    })();
  const home = homeSceneOf(chapter.key);
  const li = birthday?.li ?? clearAir?.li ?? home?.li ?? figurineLiOf(chapter.key);
  const name = li ? lis.find((entry) => entry.id === li)?.name : undefined;
  if (name && birthday) return t("ui.otomeForge.birthday.sceneTitle", { name, year: birthday.year });
  if (name && clearAir) return t("ui.otomeForge.phone.clearAirTitle", { name });
  if (name && home) return t("ui.otomeForge.hearth.sceneTitle", { name });
  if (name) return t("ui.otomeForge.shop.sceneTitle", { name });
  const side = hisSideLiOf(chapter.key);
  const his = side ? lis.find((entry) => entry.id === side)?.name : undefined;
  const title = chapter.title || t("ui.otomeForge.story.untitled");
  return his ? t("ui.otomeForge.arcs.sideChapterTitle", { name: his, title }) : title;
}

/** #2458: a friend's own story's eyebrow, by its kind. */
const FRIEND_KIND_KEYS = {
  rank: "ui.otomeForge.friends.eyebrowRank",
  mend: "ui.otomeForge.friends.eyebrowMend",
  "clear-air": "ui.otomeForge.friends.eyebrowAir",
  hangout: "ui.otomeForge.friends.eyebrowHangout",
} as const;

/** A chapter's eyebrow: "Chapter 3", or its kind; #2458 a friend's story by its kind; #2459 the finale or epilogue. */
export function chapterEyebrowKey(
  chapter: Pick<ChapterView, "kind" | "number"> & {
    arc?: number;
    friendStory?: { kind: keyof typeof FRIEND_KIND_KEYS; friends: readonly string[]; level?: number };
    ending?: "finale" | "epilogue";
  },
  people: ReadonlyArray<Pick<RunLiView, "id" | "name">> = [],
): [string, { number?: number; arc?: number; name?: string; level?: number }] {
  if (chapter.ending === "finale") return ["ui.otomeForge.ending.eyebrowFinale", {}];
  if (chapter.ending === "epilogue") return ["ui.otomeForge.ending.eyebrowEpilogue", {}];
  if (chapter.friendStory) {
    const name = people.find((person) => person.id === chapter.friendStory!.friends[0])?.name ?? "";
    return [FRIEND_KIND_KEYS[chapter.friendStory.kind], { name, level: chapter.friendStory.level ?? 1 }];
  }
  if (chapter.kind !== "main") return [KIND_KEYS[chapter.kind], {}];
  // #1983: a main chapter in an arc names it beside its number.
  return chapter.arc
    ? ["ui.otomeForge.story.arcChapter", { arc: chapter.arc, number: chapter.number ?? 1 }]
    : ["ui.otomeForge.story.chapterNumber", { number: chapter.number ?? 1 }];
}

const MOMENT_KEYS: Record<MomentKind, string> = {
  call: "ui.otomeForge.reader.momentCall",
  "read-him": "ui.otomeForge.reader.momentReadHim",
  date: "ui.otomeForge.reader.momentDate",
};

/** The small frame label a node's kind earns (moments, the Confrontation, the Closer), or null for a plain beat. */
export function frameLabelKey(node: { kind: NodeKind; moment?: MomentKind } | null | undefined): string | null {
  if (!node) return null;
  if (node.kind === "confrontation") return "ui.otomeForge.reader.frameConfrontation";
  if (node.kind === "closer") return "ui.otomeForge.reader.frameCloser";
  if (node.kind === "moment") return node.moment ? MOMENT_KEYS[node.moment] : "ui.otomeForge.reader.frameMoment";
  return null;
}

interface ToolProps {
  label: string;
  Icon: LucideIcon;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
}

function Tool({ label, Icon, onClick, pressed, disabled, className = "" }: ToolProps) {
  return (
    <button
      type="button"
      className={`of-icon-button of-glass of-reader-tool ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (!disabled) onClick();
      }}
    >
      <Icon size={17} strokeWidth={2} aria-hidden="true" fill={pressed ? "currentColor" : "none"} />
    </button>
  );
}

/** Whether the player can ask for the scene's picture (Reader.tsx cgAsk). */
export type CgAskState = "open" | "busy" | "taken" | "later";

/** Paint this scene: the icon's label, with its cost or, greyed, why. */
const CG_ASK_KEYS: Record<CgAskState, string> = {
  open: "ui.otomeForge.reader.cgAskLabel",
  busy: "ui.otomeForge.wish.painting",
  taken: "ui.otomeForge.reader.cgAskTakenLabel",
  later: "ui.otomeForge.reader.cgAskLaterLabel",
};

interface ReaderControlsProps {
  chapter: ChapterView | null;
  /** The cast, to name a figurine scene (chapterTitle). */
  lis: ReadonlyArray<Pick<RunLiView, "id" | "name">>;
  node: number | null;
  nodeCount: number;
  replay: boolean;
  /** Where the current line takes place. */
  place?: string;
  /** Text for a picture that isn't painted (the place's, or a key image's); absent once it is. */
  imageDescription?: string;
  /** The place's picture waits for a tap (consent, a retry after a failure), or a painted one can be repainted. */
  placePaint?: { retry: boolean; repaint: boolean; busy: boolean; onPaint: () => void };
  /** The speaking side character's sprite waits for a tap (Ask before painting) or a Retry, or a painted one
   * can be repainted. */
  sidePaint?: { name: string; retry: boolean; repaint: boolean; busy: boolean; onPaint: () => void };
  /**
   * The key image on screen is painted, so it can be painted again (or, if that failed, tried again). #2923:
   * `explicitFailed`, its repaint failed on the Explicit pictures connection, which the kept picture names. #3169:
   * `film`, the tap makes the scene's film again too, and (#3218) `endPicture` paints that film's last frame.
   */
  cgPaint?: {
    retry: boolean;
    explicitFailed?: boolean;
    film?: boolean;
    endPicture?: boolean;
    busy: boolean;
    onPaint: () => void;
  };
  /** #3154: Paint this scene. Absent without an image connection. */
  cgAsk?: { state: CgAskState; onPaint: () => void };
  /** #2147: opens the Engine's backgrounds for the place, with or without an image connection. */
  onPlaceBackground?: () => void;
  tags: string[];
  /** The scene is showing (not loading, not the tags card or the end card). */
  reading: boolean;
  auto: boolean;
  onAuto: () => void;
  canSkip: boolean;
  onSkip: () => void;
  onLog: () => void;
  onHide: () => void;
  canRewrite: boolean;
  /** Why the server cannot take this scene back, so Rewrite shows greyed with the reason. */
  rewriteBlocked?: "stance" | "moved" | "unrecorded" | null;
  /** A rewrite paints the scene's key moment again by itself (its old image is let go). */
  rewritePaints?: boolean;
  /** #3169: and makes its film again, with (#3218) its end picture. */
  rewriteFilms?: boolean;
  endPicture?: boolean;
  onRewrite: () => void;
  /** #2924: the scene's lines read so far can be edited (Edit lines). */
  canEdit: boolean;
  onEdit: () => void;
  canEaseOff: boolean;
  onEaseOff: () => void;
  onExit: () => void;
  /** Faded under a story CG's pan: nothing in it can be focused or pressed. */
  inert?: boolean;
}

/** What painting the key image on screen again costs, on its chip and in its label: the picture, or its film too. */
const CG_PAINT_KEYS = {
  repaint: {
    picture: ["ui.otomeForge.reader.cgRepaint", "ui.otomeForge.reader.cgRepaintLabel"],
    film: ["ui.otomeForge.reader.cgRepaintFilm", "ui.otomeForge.reader.cgRepaintFilmLabel"],
    filmEnd: ["ui.otomeForge.reader.cgRepaintFilmEnd", "ui.otomeForge.reader.cgRepaintFilmEndLabel"],
  },
  retry: {
    picture: ["ui.otomeForge.reader.cgRetryChip", "ui.otomeForge.reader.cgRetryLabel"],
    film: ["ui.otomeForge.reader.cgRetryFilmChip", "ui.otomeForge.reader.cgRetryFilmLabel"],
    filmEnd: ["ui.otomeForge.reader.cgRetryFilmEndChip", "ui.otomeForge.reader.cgRetryFilmEndLabel"],
  },
} as const;

/** Why Rewrite is greyed (use-reader rewriteBlocked). */
const REWRITE_BLOCKED_KEYS = {
  stance: "ui.otomeForge.reader.rewriteBlockedStance",
  moved: "ui.otomeForge.reader.rewriteBlockedMoved",
  unrecorded: "ui.otomeForge.reader.rewriteBlockedUnrecorded",
} as const;

export function ReaderControls(props: ReaderControlsProps) {
  const { t } = useTranslation();
  const audio = useOtomeAudio();
  useAudioSnapshot();
  const [expanded, setExpanded] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const secondaryId = useId();
  // The first tap outside the disclosure only dismisses it, including a tap on the story beneath it.
  useEffect(() => {
    if (!expanded) return;
    const disclosureVisible = () => !!moreRef.current?.getClientRects().length;
    const dismiss = (event: MouseEvent) => {
      if (!disclosureVisible()) {
        setExpanded(false);
        return;
      }
      const target = event.target as Element | null;
      if (target?.closest(".of-reader-primary, [role='dialog']")) return;
      if (target?.closest(".of-reader-stage, .of-reader-bottom")) {
        event.preventDefault();
        event.stopPropagation();
      }
      setExpanded(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        !disclosureVisible() ||
        (event.target as Element | null)?.closest("[role='dialog']")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      moreRef.current?.focus();
    };
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [expanded]);
  const { chapter, node, nodeCount, replay, place, tags, reading } = props;
  const [eyebrowKey, eyebrowValues] = chapter
    ? chapterEyebrowKey(chapter, props.lis)
    : ["ui.otomeForge.common.screenStory", {}];
  const frameKey = frameLabelKey(chapter && node !== null ? chapter.nodes[node] : null);
  const tagKeys = tags.flatMap((tag) => tagLabelKey(tag) ?? []);
  const exitLabel = t("ui.otomeForge.reader.exit");
  const rewriteBlocked = props.rewriteBlocked ? REWRITE_BLOCKED_KEYS[props.rewriteBlocked] : null;
  const rewriteLabel = rewriteBlocked
    ? t(rewriteBlocked)
    : props.rewritePaints
      ? t(
          !props.rewriteFilms
            ? "ui.otomeForge.reader.rewritePaintsLabel"
            : props.endPicture
              ? "ui.otomeForge.reader.rewriteFilmsEndLabel"
              : "ui.otomeForge.reader.rewriteFilmsLabel",
        )
      : t("ui.otomeForge.reader.rewriteLabel");
  const cgPaint = props.cgPaint;
  const [cgChipKey, cgLabelKey] =
    CG_PAINT_KEYS[cgPaint?.retry ? "retry" : "repaint"][
      !cgPaint?.film ? "picture" : cgPaint.endPicture ? "filmEnd" : "film"
    ];
  const auto = (
    <Tool
      label={t("ui.otomeForge.reader.auto")}
      Icon={props.auto ? Pause : Play}
      pressed={props.auto}
      disabled={!reading}
      onClick={props.onAuto}
    />
  );
  const skip = (
    <Tool
      label={t("ui.otomeForge.reader.skip")}
      Icon={FastForward}
      disabled={!reading || !props.canSkip}
      onClick={props.onSkip}
    />
  );
  const log = <Tool label={t("ui.otomeForge.reader.backlog")} Icon={ScrollText} onClick={props.onLog} />;
  const hide = <Tool label={t("ui.otomeForge.reader.hide")} Icon={EyeOff} disabled={!reading} onClick={props.onHide} />;
  // Greyed with aria-disabled rather than disabled, so its reason still shows on hover and reaches a screen reader.
  const rewrite = props.canRewrite ? (
    <button
      type="button"
      className="of-reader-pill of-glass"
      aria-label={rewriteLabel}
      title={rewriteLabel}
      aria-disabled={rewriteBlocked ? true : undefined}
      onClick={rewriteBlocked ? undefined : props.onRewrite}
    >
      <RefreshCw size={14} strokeWidth={2.1} aria-hidden="true" />
      <span>{t("ui.otomeForge.reader.rewrite")}</span>
    </button>
  ) : null;
  const edit = props.canEdit ? (
    <button
      type="button"
      className="of-reader-pill of-glass"
      aria-label={t("ui.otomeForge.reader.editLabel")}
      title={t("ui.otomeForge.reader.editLabel")}
      onClick={props.onEdit}
    >
      <Pencil size={14} strokeWidth={2.1} aria-hidden="true" />
      <span>{t("ui.otomeForge.reader.edit")}</span>
    </button>
  ) : null;
  const { cgAsk } = props;
  const askCg = cgAsk ? (
    <Tool
      label={t(CG_ASK_KEYS[cgAsk.state])}
      Icon={Paintbrush}
      disabled={cgAsk.state !== "open"}
      onClick={cgAsk.onPaint}
    />
  ) : null;
  const ease = props.canEaseOff ? (
    <button
      type="button"
      className="of-reader-pill of-reader-pill--ease of-glass"
      aria-label={t("ui.otomeForge.reader.easeOff")}
      title={t("ui.otomeForge.reader.easeOff")}
      onClick={props.onEaseOff}
    >
      <Feather size={14} strokeWidth={2.1} aria-hidden="true" />
      <span>{t("ui.otomeForge.reader.easeOff")}</span>
    </button>
  ) : null;
  return (
    <header className="of-reader-head" inert={props.inert} onClick={(event) => event.stopPropagation()}>
      <div className="of-reader-row">
        <button
          type="button"
          className="of-icon-button of-glass"
          aria-label={exitLabel}
          title={exitLabel}
          onClick={props.onExit}
        >
          <ChevronLeft className="of-back-icon" size={20} strokeWidth={2.1} aria-hidden="true" />
        </button>
        <h1 className="of-reader-title" tabIndex={-1}>
          <span className="of-reader-eyebrow">
            {t(eyebrowKey, eyebrowValues)}
            {node !== null && nodeCount ? (
              <span className="of-reader-scene-count">
                {" · "}
                {t("ui.otomeForge.reader.sceneOf", { number: node + 1, total: nodeCount })}
              </span>
            ) : null}
          </span>
          <span className="of-reader-name">
            {chapter ? chapterTitle(t, chapter, props.lis) : t("ui.otomeForge.common.loading")}
          </span>
        </h1>
        <div className="of-reader-tools of-reader-primary">
          <Tool
            className="of-reader-mobile"
            label={t(audio?.audioSettings.muted ? "ui.otomeForge.reader.unmute" : "ui.otomeForge.reader.mute")}
            Icon={audio?.audioSettings.muted ? VolumeX : Volume2}
            disabled={!audio}
            onClick={() => audio?.setMuted(!audio.audioSettings.muted)}
          />
          {/* Shared definitions keep the CSS-switched desktop and mobile copies in sync. */}
          <div className="of-reader-tools of-reader-desktop">
            {auto}
            {skip}
            {log}
            {askCg}
          </div>
          <FullscreenButton className="of-reader-tool" />
          <button
            ref={moreRef}
            type="button"
            className="of-icon-button of-glass of-reader-tool of-reader-mobile"
            aria-label={t("ui.otomeForge.reader.moreControls")}
            title={t("ui.otomeForge.reader.moreControls")}
            aria-expanded={expanded}
            aria-controls={secondaryId}
            onClick={(event) => {
              event.currentTarget.focus();
              setExpanded(!expanded);
            }}
          >
            <MoreHorizontal size={17} strokeWidth={2} aria-hidden="true" />
          </button>
          <div id={secondaryId} className="of-reader-secondary" data-expanded={expanded}>
            {auto}
            {skip}
            {hide}
            {log}
            {askCg}
            {rewrite}
            {edit}
            {ease}
          </div>
        </div>
      </div>
      <div className="of-reader-row of-reader-row--sub">
        <ul className="of-reader-chips" aria-label={t("ui.otomeForge.reader.aboutScene")}>
          {replay ? (
            <li className="of-reader-chip of-reader-chip--replay">
              <Repeat size={12} strokeWidth={2.2} aria-hidden="true" />
              {t("ui.otomeForge.reader.replay")}
            </li>
          ) : null}
          {place ? (
            <li key={place} className="of-reader-chip of-reader-chip--place">
              <MapPin size={12} strokeWidth={2.2} aria-hidden="true" />
              {place}
            </li>
          ) : null}
          {place && props.placePaint ? (
            <li className="of-reader-chip-slot">
              <button
                type="button"
                className="of-reader-chip of-reader-chip--paint"
                aria-disabled={props.placePaint.busy}
                aria-label={t(
                  props.placePaint.repaint
                    ? "ui.otomeForge.reader.placeRepaintLabel"
                    : props.placePaint.retry
                      ? "ui.otomeForge.reader.placeRetryLabel"
                      : "ui.otomeForge.reader.placePaintLabel",
                  { place },
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!props.placePaint?.busy) props.placePaint?.onPaint();
                }}
              >
                <Paintbrush size={12} strokeWidth={2.2} aria-hidden="true" />
                {t(
                  props.placePaint.repaint
                    ? "ui.otomeForge.reader.placeRepaint"
                    : props.placePaint.retry
                      ? "ui.otomeForge.reader.placeRetry"
                      : "ui.otomeForge.reader.placePaint",
                )}
              </button>
            </li>
          ) : null}
          {props.cgPaint ? (
            <li className="of-reader-chip-slot">
              <button
                type="button"
                className="of-reader-chip of-reader-chip--paint"
                aria-disabled={props.cgPaint.busy}
                aria-label={t(cgLabelKey)}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!props.cgPaint?.busy) props.cgPaint?.onPaint();
                }}
              >
                {props.cgPaint.retry ? (
                  <RotateCcw size={12} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Paintbrush size={12} strokeWidth={2.2} aria-hidden="true" />
                )}
                {t(props.cgPaint.busy ? "ui.otomeForge.wish.painting" : cgChipKey)}
              </button>
            </li>
          ) : null}
          {props.sidePaint ? (
            <li className="of-reader-chip-slot">
              <button
                type="button"
                className="of-reader-chip of-reader-chip--paint"
                aria-disabled={props.sidePaint.busy}
                aria-label={t(
                  props.sidePaint.repaint
                    ? "ui.otomeForge.reader.sideRepaintLabel"
                    : props.sidePaint.retry
                      ? "ui.otomeForge.reader.sideRetryLabel"
                      : "ui.otomeForge.reader.sidePaintLabel",
                  { name: props.sidePaint.name },
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!props.sidePaint?.busy) props.sidePaint?.onPaint();
                }}
              >
                <Paintbrush size={12} strokeWidth={2.2} aria-hidden="true" />
                {t(
                  props.sidePaint.repaint
                    ? "ui.otomeForge.reader.sideRepaint"
                    : props.sidePaint.retry
                      ? "ui.otomeForge.reader.sideRetry"
                      : "ui.otomeForge.reader.sidePaint",
                  { name: props.sidePaint.name },
                )}
              </button>
            </li>
          ) : null}
          {place && props.onPlaceBackground ? (
            <li className="of-reader-chip-slot">
              <button
                type="button"
                className="of-reader-chip of-reader-chip--background"
                aria-label={t("ui.otomeForge.reader.placeBackgroundLabel", { place })}
                onClick={(event) => {
                  event.stopPropagation();
                  event.currentTarget.focus({ preventScroll: true });
                  props.onPlaceBackground?.();
                }}
              >
                <ImageIcon size={12} strokeWidth={2.2} aria-hidden="true" />
                {t("ui.otomeForge.reader.placeBackground")}
              </button>
            </li>
          ) : null}
          {frameKey ? <li className="of-reader-chip of-reader-chip--frame">{t(frameKey)}</li> : null}
          {tagKeys.map((key) => (
            <li key={key} className="of-reader-chip of-reader-chip--tag">
              {t(key)}
            </li>
          ))}
        </ul>
        <div className="of-reader-tools of-reader-desktop">
          {hide}
          {rewrite}
          {edit}
          {ease}
        </div>
      </div>
      {props.cgPaint?.explicitFailed ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.reader.cgFailedExplicit")}
        </p>
      ) : null}
      <ImageDescription text={props.imageDescription} />
    </header>
  );
}
