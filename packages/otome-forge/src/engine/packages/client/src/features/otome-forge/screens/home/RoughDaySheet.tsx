// Otome Hearth: Rough day. One of his comfort lines, written in advance (warmth, rest, food, company; never advice), so
// nothing asks the model. Play reads it aloud in his voice (the story's voice picking) with no cache key: comfort lines
// stand in for the care note on a tracked day, so their audio never lands in the Engine's audio cache.
// #2587: on a day the period tracker marks, the window also holds the caring message's part: what a press sends, in
// the tracker's agreed words for its mode, and the Caring message button. Nothing about the day is sent before that
// press (the window opens with focus on Close, not on that button); once pressed, the note shows there
// (components/CaringMessage.tsx: its Play, Try again and where it came from). The part goes as the tracker stops
// marking the day (midnight after the last period day, the tracker turned off or Delete all in another tab), and the
// button comes back, rather than the note ask again by itself, when the day, the love interest or today's state
// changes under a note that shows; the press is forgotten then, so a state that comes back asks nothing either.
// The name of the connection in those words is looked up as the window opens on ANY day (GET /api/connections), not
// in the part: a request made only on a day the tracker marks would let the Engine's request log tell those days.
import { useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { HandHeart, Play, Shuffle, Square } from "lucide-react";
import { Avatar } from "../../components/Avatar";
import { CaringMessage, useCareConnection, useFocusRest } from "../../components/CaringMessage";
import { Dialog } from "../../components/Dialog";
import { accentOf } from "../../lib/accent";
import { careStateKey, type CycleMode, type CycleToday } from "../../lib/cycle";
import { isInPhoneApp } from "../../lib/cycle-storage";
import { comfortPool, FALLBACK_COMFORT_KEYS, pickLine } from "../../lib/tap-mood";
import type { LinesView, Player, RunLiView, Segment, WorldView } from "../../shared/api-types";
import { useLineVoice } from "./NoteCard";

/** What the caring message is asked with, on a day the period tracker marks (Home reads the tracker). */
export interface RoughDayCare {
  runKey: string;
  player: Pick<Player, "name" | "pronouns">;
  /** The story's connections, for the name of the one a care note is written on. */
  world: Pick<WorldView, "connections">;
  /** The tracker's mode as this browser holds it: what a press sends. */
  mode: CycleMode;
  /** What the tracker says about today. */
  today: CycleToday;
  /** The local day, "YYYY-MM-DD", in the conversation's time zone. */
  dayKey: string;
}

interface RoughDaySheetProps {
  li: RunLiView;
  lines: LinesView | null;
  /** The caring message's part, on a day the period tracker marks; null on any other day. */
  care: RoughDayCare | null;
  onClose: () => void;
}

/**
 * The caring message's part of the window. Should it go while it holds focus (the tracker stops marking the day),
 * focus waits on `rest`, the window's Close.
 */
function CarePart({
  li,
  lines,
  care,
  connection,
  rest,
}: {
  li: RunLiView;
  lines: LinesView | null;
  care: RoughDayCare;
  /** The name of the connection a care note is written on, which the window looks up (see the header). */
  connection: string;
  rest: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const partRef = useRef<HTMLElement>(null);
  useFocusRest(partRef, rest);
  // What it was pressed for (the day, the love interest and today's state): when any of them changes while the note
  // shows (midnight, a change in another tab), the button comes back rather than the note ask again by itself.
  const from = `${care.dayKey} ${li.id} ${careStateKey(care.today)}`;
  const [askedFor, setAskedFor] = useState<string | null>(null);
  // The press is forgotten as soon as what it was pressed for changes. Kept, it would count again should the same
  // state come back (a first day logged and removed again in another tab), and the note would ask with no press.
  if (askedFor !== null && askedFor !== from) setAskedFor(null);
  return (
    <section ref={partRef} className="of-rough-care" aria-labelledby={titleId} tabIndex={-1}>
      <h3 id={titleId} className="of-eyebrow">
        {t("ui.otomeForge.tracker.careTitle")}
      </h3>
      {askedFor === from ? (
        <CaringMessage
          key={from}
          runKey={care.runKey}
          li={li}
          player={care.player}
          today={care.today}
          dayKey={care.dayKey}
          lines={lines}
          rest={partRef}
        />
      ) : (
        <>
          <p className="of-hint">
            {isInPhoneApp()
              ? t("ui.otomeForge.tracker.keepOffAppText")
              : care.mode === "keep-off-model"
                ? t("ui.otomeForge.tracker.keepOffText")
                : t("ui.otomeForge.tracker.sendTodayText", { connection })}
          </p>
          <button
            type="button"
            className="of-button of-button--quiet of-button--small of-glass"
            onClick={() => {
              // The button gives way to the note: focus waits on the part, which names it.
              partRef.current?.focus({ preventScroll: true });
              setAskedFor(from);
            }}
          >
            <HandHeart size={14} strokeWidth={2.2} aria-hidden="true" />
            {t("ui.otomeForge.tracker.caringMessage")}
          </button>
        </>
      )}
    </section>
  );
}

export function RoughDaySheet({ li, lines, care, onClose }: RoughDaySheetProps) {
  const { t } = useTranslation();
  const voice = useLineVoice();
  const own = comfortPool(lines);
  const pool = own.length ? own : FALLBACK_COMFORT_KEYS.map((key) => t(key));
  const [line, setLine] = useState(() => pickLine(pool, null) ?? "");
  const voiceId = `comfort:${li.id}`;
  const said: Segment = { speaker: li.name, text: line };
  const playing = voice.active === voiceId;
  const accent = accentOf(li);
  // The line describes the dialog, so it is read as the dialog opens; Another changes it in its live region.
  const lineId = useId();
  // #2587: with the caring message's part, the window's first button is the one that sends the line about today. Focus
  // starts on Close then, so a key pressed as the window opens never asks for it.
  const closeRef = useRef<HTMLButtonElement>(null);
  // Looked up on every day, with or without the part (see the header): on a day without it the name is not shown.
  const careConnection = useCareConnection(care?.world ?? null);
  return (
    <Dialog
      title={t("ui.otomeForge.home.roughDayTitle")}
      describedBy={lineId}
      initialFocus={care ? closeRef : undefined}
      onClose={onClose}
      actions={
        <>
          {voice.can(said) ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              aria-pressed={playing}
              aria-label={t("ui.otomeForge.home.comfortPlayLabel", { name: li.name })}
              onClick={() => voice.toggle(voiceId, said, { cache: false })}
            >
              {playing ? (
                <Square size={14} strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Play size={14} strokeWidth={2.4} aria-hidden="true" />
              )}
              {playing ? t("ui.otomeForge.home.stop") : t("ui.otomeForge.home.play")}
            </button>
          ) : null}
          {pool.length > 1 ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              onClick={() => {
                if (playing) voice.stop();
                setLine((current) => pickLine(pool, current) ?? current);
              }}
            >
              <Shuffle size={14} strokeWidth={2.2} aria-hidden="true" />
              {t("ui.otomeForge.home.roughDayAnother")}
            </button>
          ) : null}
          <button
            ref={closeRef}
            type="button"
            className="of-button of-button--primary of-button--small"
            onClick={onClose}
          >
            {t("ui.otomeForge.home.close")}
          </button>
        </>
      }
    >
      <figure className="of-comfort" style={{ "--of-li-accent": accent } as CSSProperties}>
        <Avatar name={li.name} url={li.portrait} accent={accent} size={56} />
        <blockquote id={lineId} className="of-comfort-line" aria-live="polite">
          {t("ui.otomeForge.home.noteText", { text: line })}
        </blockquote>
        <figcaption className="of-comfort-by">{t("ui.otomeForge.home.comfortBy", { name: li.name })}</figcaption>
      </figure>
      {voice.failed === voiceId ? (
        <p className="of-hint" role="status">
          {t("ui.otomeForge.home.voiceFailed")}
        </p>
      ) : null}
      {care ? <CarePart li={li} lines={lines} care={care} connection={careConnection} rest={closeRef} /> : null}
    </Dialog>
  );
}
