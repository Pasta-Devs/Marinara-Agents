// ──────────────────────────────────────────────
// Otome Hearth: the letters guests leave at her home (#2542). Today's letter while it waits, sealed, with what
// opening it costs; the letter being read, on paper, with the drawing that came with it; and every earlier letter to
// read again.
// ──────────────────────────────────────────────
// Routes (S/routes/hearth.ts). POST /runs/:run/hearth/letters/open → {letter}: ONE model call writes the waiting
// letter the first time (never before she asks), and the same letter is read back after. One request at a time from
// this page; a failure stores nothing, the letter still waits, and it is asked for again only on a tap. Reading a kept
// letter asks nothing. A letter's drawing (images on only) is ONE image, painted on her tap alone through
// usePaintOnTap: POST .../hearth/letters/:id/drawing, with Ask before painting's confirmation and, under the Engine's
// prompt review, POST .../drawing/prompt first. An ended story opens no letter and paints no drawing; its kept letters
// still read.
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Feather, Mail, MailOpen, RotateCcw } from "lucide-react";
import { useOtomeApi } from "../../api";
import { CostHint } from "../../components/CostHint";
import { PaintButton, usePaintOnTap } from "../../components/PaintOnTap";
import { hearthQueryKey, scrollPageTo } from "../../hooks/use-hearth";
import { focusLost, imagesOn } from "../../hooks/use-items";
import { runPath } from "../../hooks/use-reader";
import { accentOf, initialsOf } from "../../lib/accent";
import { useOtomeProps } from "../../props";
import type { RunView } from "../../shared/api-types";
import type { HearthLetterView, HearthView } from "../../shared/hearth";
import { PALETTE } from "../../theme/tokens";

/** The earlier letters listed before Show all. */
const LISTED = 6;

// One open request per run and local day on this page: coming back to the Hearth while a letter is being written
// never asks for it twice (the server writes it once either way).
const opening = new Map<string, Promise<HearthLetterView>>();

interface DrawingProps {
  runKey: string;
  view: RunView;
  letter: HearthLetterView;
  /** Who left it. */
  name: string;
  /** The story has ended: nothing new is painted. */
  ended: boolean;
}

/**
 * A drawing not painted yet: the tap that paints it (1 image), under the letter rather than on its paper, so its
 * controls keep the look's own colours. Once painted, the drawing lies in the letter and this leaves.
 */
function LetterDrawing({ runKey, view, letter, name, ended }: DrawingProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const art = letter.drawing?.art ?? undefined;
  const { painting, error, tap, dialogs } = usePaintOnTap({
    path: `${runPath(runKey)}/hearth/letters/${encodeURIComponent(letter.id)}/drawing`,
    art,
    ask: view.world.images.ask,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) }),
    askTitle: t("ui.otomeForge.hearth.drawingAskTitle"),
    askText: t("ui.otomeForge.hearth.drawingAskText", { name }),
    subject: t("ui.otomeForge.hearth.drawingSubject", { name }),
  });
  const offered = imagesOn(view) && !ended;
  return (
    <div className="of-hearth-letter-drawn">
      <p className="of-hint">{t("ui.otomeForge.hearth.drawingLeft", { name })}</p>
      {offered ? (
        <div className="of-inline-actions">
          <PaintButton
            art={art}
            painting={painting}
            onTap={tap}
            labels={{
              paint: t("ui.otomeForge.hearth.drawingPaint"),
              retry: t("ui.otomeForge.hearth.drawingRetry"),
              painting: t("ui.otomeForge.hearth.drawingPainting"),
            }}
          />
          <CostHint images={1} />
        </div>
      ) : ended ? null : (
        <p className="of-hint">{t("ui.otomeForge.hearth.drawingNoImages")}</p>
      )}
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {otome.errorMessage(error)}
        </p>
      ) : null}
      {art?.state === "failed" && art.error ? <p className="of-hint">{art.error}</p> : null}
      {dialogs}
    </div>
  );
}

interface LettersProps {
  runKey: string;
  view: RunView;
  hearth: HearthView;
}

export function Letters({ runKey, view, hearth }: LettersProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const queryClient = useQueryClient();
  const { locale } = useOtomeProps().localization;
  const titleId = useId();
  const paperId = useId();
  const { waiting, kept } = hearth.letters;
  const [reading, setReading] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [all, setAll] = useState(false);
  const paperRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Set by a tap that opens or picks a letter, so its heading takes focus once it shows. */
  const focusPaper = useRef(false);

  const nameOf = (li: string) => view.lis.find((entry) => entry.id === li)?.name ?? "";
  const accentFor = (li: string) => {
    const found = view.lis.find((entry) => entry.id === li);
    return found ? accentOf(found) : PALETTE.rose;
  };
  const dayOf = (day: string) => {
    const date = new Date(`${day}T00:00:00Z`);
    return Number.isNaN(date.getTime())
      ? day
      : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
  };

  const shown = kept.find((letter) => letter.id === reading) ?? null;
  const drawn = shown?.drawing?.art?.state === "ready" ? (shown.drawing.art.url ?? null) : null;
  useEffect(() => {
    if (!shown || !focusPaper.current) return;
    focusPaper.current = false;
    paperRef.current?.focus({ preventScroll: true });
    scrollPageTo(paperRef.current, 24);
  }, [shown]);

  // A drawing's Paint leaves once it is painted: when it took the focus with it, the letter's heading takes it.
  useEffect(() => {
    if (drawn && focusLost()) paperRef.current?.focus({ preventScroll: true });
  }, [drawn]);

  // Show all left with its tap: focus goes to the first letter it brought.
  useEffect(() => {
    if (all) listRef.current?.querySelectorAll<HTMLElement>("button")[LISTED]?.focus({ preventScroll: true });
  }, [all]);

  const open = async (letter: HearthLetterView) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const key = `${runKey} ${letter.id}`;
    let request = opening.get(key);
    if (!request) {
      request = otome
        .post<{ letter: HearthLetterView }>(`${runPath(runKey)}/hearth/letters/open`)
        .then((answer) => answer.letter);
      opening.set(key, request);
      void request.then(
        () => opening.delete(key),
        () => opening.delete(key),
      );
    }
    try {
      const opened = await request;
      queryClient.setQueryData<HearthView>(hearthQueryKey(runKey), (current) =>
        current
          ? {
              ...current,
              letters: { waiting: null, kept: [opened, ...current.letters.kept.filter((old) => old.id !== opened.id)] },
            }
          : current,
      );
      focusPaper.current = true;
      setReading(opened.id);
    } catch (failure) {
      setError(failure);
      // Whatever was kept meanwhile (another tab opened it) shows on the next read.
      void queryClient.invalidateQueries({ queryKey: hearthQueryKey(runKey) });
    } finally {
      setBusy(false);
    }
  };

  const listed = all ? kept : kept.slice(0, LISTED);
  const waitingName = waiting ? nameOf(waiting.li) : "";
  return (
    <section className="of-section of-glass of-hearth-letters" aria-labelledby={titleId}>
      <h2 id={titleId} className="of-section-title">
        {t("ui.otomeForge.hearth.lettersTitle")}
      </h2>
      {waiting ? (
        <div className="of-hearth-letter-sealed" style={{ "--of-li-accent": accentFor(waiting.li) } as CSSProperties}>
          <Mail className="of-hearth-letter-seal" size={26} strokeWidth={1.7} aria-hidden="true" />
          <div className="of-hearth-letter-sealed-body">
            <p className="of-hearth-letter-sealed-text" role="status">
              {busy
                ? t("ui.otomeForge.hearth.letterOpening", { name: waitingName })
                : t("ui.otomeForge.hearth.letterWaiting", { name: waitingName })}
            </p>
            <p className="of-cost">
              <Feather size={13} strokeWidth={2} aria-hidden="true" />
              <span>
                {t(imagesOn(view) ? "ui.otomeForge.hearth.letterCostDrawing" : "ui.otomeForge.hearth.letterCost")}
              </span>
            </p>
          </div>
          {/* aria-disabled, not disabled: a disabled button would drop the focus the player just gave it. */}
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            aria-label={t("ui.otomeForge.hearth.letterOpenLabel", { name: waitingName })}
            aria-disabled={busy}
            onClick={() => void open(waiting)}
          >
            {error ? <RotateCcw size={14} strokeWidth={2} aria-hidden="true" /> : null}
            {error ? t("ui.otomeForge.common.retry") : t("ui.otomeForge.hearth.letterOpen")}
          </button>
        </div>
      ) : (
        <p className="of-hint">
          {t(hearth.ended ? "ui.otomeForge.hearth.lettersEnded" : "ui.otomeForge.hearth.letterNone")}
        </p>
      )}
      {error ? (
        <p className="of-notice of-notice--error" role="alert">
          {otome.errorMessage(error, "ui.otomeForge.hearth.letterFailed")}
        </p>
      ) : null}

      {shown ? (
        <article
          id={paperId}
          className="of-hearth-letter-paper"
          aria-labelledby={`${paperId}-from`}
          style={{ "--of-li-accent": accentFor(shown.li) } as CSSProperties}
        >
          <h3 id={`${paperId}-from`} ref={paperRef} className="of-note-from" tabIndex={-1}>
            <MailOpen size={14} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.hearth.letterFrom", { name: nameOf(shown.li), day: dayOf(shown.day) })}
          </h3>
          <p className="of-hearth-letter-text">{shown.text}</p>
          <p className="of-note-sign" aria-hidden="true">
            ~ {initialsOf(nameOf(shown.li)).slice(0, 1)}.
          </p>
          {drawn ? (
            <img
              className="of-hearth-letter-drawing"
              src={drawn}
              alt={t("ui.otomeForge.hearth.drawingAlt", { name: nameOf(shown.li) })}
            />
          ) : null}
          <button
            type="button"
            className="of-note-button"
            onClick={() => {
              // The paper leaves with Fold: focus goes back to the letter's row.
              listRef.current
                ?.querySelector<HTMLElement>(`[data-letter="${CSS.escape(shown.id)}"]`)
                ?.focus({ preventScroll: true });
              setReading(null);
            }}
          >
            {t("ui.otomeForge.hearth.letterFold")}
          </button>
        </article>
      ) : null}
      {shown?.drawing && !drawn ? (
        <LetterDrawing
          key={shown.id}
          runKey={runKey}
          view={view}
          letter={shown}
          name={nameOf(shown.li)}
          ended={hearth.ended}
        />
      ) : null}

      {kept.length ? (
        <>
          <h3 className="of-eyebrow">{t("ui.otomeForge.hearth.lettersKept")}</h3>
          <ul ref={listRef} className="of-hearth-letter-list">
            {listed.map((letter) => {
              const current = letter.id === reading;
              return (
                <li key={letter.id}>
                  <button
                    type="button"
                    className="of-hearth-letter-row of-glass"
                    data-letter={letter.id}
                    aria-expanded={current}
                    aria-controls={current ? paperId : undefined}
                    style={{ "--of-li-accent": accentFor(letter.li) } as CSSProperties}
                    onClick={() => {
                      focusPaper.current = !current;
                      setReading(current ? null : letter.id);
                    }}
                  >
                    {current ? (
                      <MailOpen size={15} strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <Mail size={15} strokeWidth={1.9} aria-hidden="true" />
                    )}
                    <span className="of-hearth-letter-row-name">{nameOf(letter.li)}</span>
                    <span className="of-hearth-letter-row-day">{dayOf(letter.day)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {kept.length > LISTED && !all ? (
            <button type="button" className="of-button of-button--text" onClick={() => setAll(true)}>
              {t("ui.otomeForge.hearth.lettersShowAll", { total: kept.length })}
            </button>
          ) : null}
        </>
      ) : (
        <p className="of-empty">{t("ui.otomeForge.hearth.lettersEmpty")}</p>
      )}
    </section>
  );
}
