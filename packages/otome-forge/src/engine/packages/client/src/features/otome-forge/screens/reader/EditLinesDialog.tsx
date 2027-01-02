// Otome Hearth: Edit lines (#2924). The lines of one scene read so far, in order, each with who says it and its words,
// to put right what the model got wrong. Who is narration, someone saying it, or someone thinking it: the protagonist,
// each love interest and friend, and anyone else who speaks in those lines. Save sends only the lines that changed
// (S/story/beats.ts editLines, no model call) and closes; the reader then shows them, on screen and in the backlog.
// Its lines are the scene's in the backlog (each once: a scene opened twice logs them again under the same keys), as
// they were when it opened. Focus starts on the line it was opened for (the newest from the reader, the one tapped in
// the backlog). Escape, Cancel or the backdrop drop the changes.
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOtomeApi } from "../../api";
import { Dialog } from "../../components/Dialog";
import type { LogEntry } from "../../hooks/use-reader";
import { lineEditOf, lineSpeakers, speakerPick } from "../../lib/reader-state";
import type { LineEdit } from "../../shared/api-types";
import { LINE_TEXT_MAX } from "../../shared/arcs";

interface EditLinesDialogProps {
  /** The backlog: every line read since the reader opened, each with where it is saved (LogEntry.edit). */
  entries: LogEntry[];
  /** The scene (node and version), and the key of the line to start on (the newest otherwise). */
  scene: { node: number; rewrites: number; focus?: string };
  protagonist: string;
  /** The love interests and her friends. */
  cast: ReadonlyArray<{ name: string }>;
  /** #3169: animated scenes are on, so its cost names one, and (#3218) its end picture. */
  videos: boolean;
  endPicture: boolean;
  onSave: (lines: LineEdit[]) => Promise<void>;
  onClose: () => void;
}

export function EditLinesDialog({
  entries,
  scene,
  protagonist,
  cast,
  videos,
  endPicture,
  onSave,
  onClose,
}: EditLinesDialogProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const id = useId();
  const introId = `${id}-intro`;
  const [lines] = useState(() => [
    ...new Map(
      entries
        .filter(({ edit }) => edit?.node === scene.node && edit.rewrites === scene.rewrites)
        .map((entry) => [entry.key, entry]),
    ).values(),
  ]);
  const [speakers] = useState(() =>
    lineSpeakers(
      protagonist,
      cast,
      lines.map((entry) => entry.line.segment),
    ),
  );
  const [drafts, setDrafts] = useState(() =>
    Object.fromEntries(
      lines.map((entry) => [
        entry.key,
        { pick: speakerPick(entry.line.segment, speakers), text: entry.line.segment.text },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const startRef = useRef<HTMLTextAreaElement | null>(null);
  const startKey = lines.some((entry) => entry.key === scene.focus) ? scene.focus : lines.at(-1)?.key;
  // The line it opened for is in view, after the dialog has focused it without scrolling.
  useEffect(() => startRef.current?.scrollIntoView({ block: "center" }), []);

  const blank = lines.some((entry) => !drafts[entry.key]?.text.trim());
  const save = async () => {
    if (busy || blank) return;
    const edits = lines.flatMap((entry) => {
      const draft = drafts[entry.key];
      const edit =
        draft && entry.edit ? lineEditOf(entry.line.segment, entry.edit, draft.pick, draft.text, speakers) : null;
      return edit ? [edit] : [];
    });
    if (!edits.length) {
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await onSave(edits);
      onClose();
    } catch (error) {
      setFailure(error);
      setBusy(false);
    }
  };

  return (
    <Dialog
      wide
      title={t("ui.otomeForge.reader.editTitle")}
      describedBy={introId}
      onClose={busy ? undefined : onClose}
      initialFocus={startRef}
      actions={
        <>
          <button
            type="button"
            className="of-button of-button--quiet of-button--small of-glass"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onClose();
            }}
          >
            {t("ui.otomeForge.reader.editCancel")}
          </button>
          <button
            type="button"
            className="of-button of-button--primary of-button--small"
            aria-disabled={busy || blank}
            onClick={() => void save()}
          >
            {t("ui.otomeForge.reader.editSave")}
          </button>
        </>
      }
    >
      <div id={introId} className="of-line-edit-intro">
        <p className="of-hint">{t("ui.otomeForge.reader.editIntro")}</p>
        <p className="of-hint">
          {t(
            !videos
              ? "ui.otomeForge.reader.editCost"
              : endPicture
                ? "ui.otomeForge.reader.editCostFilmEnd"
                : "ui.otomeForge.reader.editCostFilm",
          )}
        </p>
      </div>
      <ol className="of-line-edits">
        {lines.map((entry, n) => {
          const draft = drafts[entry.key]!;
          const field = `${id}-${n}`;
          const empty = !draft.text.trim();
          const set = (next: Partial<typeof draft>) =>
            setDrafts((current) => ({ ...current, [entry.key]: { ...current[entry.key]!, ...next } }));
          return (
            <li key={entry.key}>
              <fieldset className="of-line-edit">
                <legend className="of-legend of-legend--small">
                  {t("ui.otomeForge.reader.editLineNumber", { number: n + 1 })}
                </legend>
                <label className="of-visually-hidden" htmlFor={`${field}-who`}>
                  {t("ui.otomeForge.reader.editWho")}
                </label>
                <select
                  id={`${field}-who`}
                  className="of-input of-select"
                  value={draft.pick}
                  onChange={(event) => set({ pick: event.target.value })}
                >
                  <option value="narration">{t("ui.otomeForge.reader.editNarration")}</option>
                  {speakers.flatMap((name, k) => [
                    <option key={`say:${k}`} value={`say:${k}`}>
                      {name}
                    </option>,
                    <option key={`think:${k}`} value={`think:${k}`}>
                      {k === 0
                        ? t("ui.otomeForge.reader.yourThought")
                        : t("ui.otomeForge.reader.editThinking", { name })}
                    </option>,
                  ])}
                </select>
                <label className="of-visually-hidden" htmlFor={`${field}-text`}>
                  {t("ui.otomeForge.reader.editWords")}
                </label>
                <textarea
                  ref={entry.key === startKey ? startRef : undefined}
                  id={`${field}-text`}
                  className="of-input of-textarea"
                  rows={3}
                  maxLength={LINE_TEXT_MAX}
                  value={draft.text}
                  aria-invalid={empty || undefined}
                  aria-describedby={empty ? `${field}-empty` : undefined}
                  onChange={(event) => set({ text: event.target.value })}
                />
                {empty ? (
                  <p id={`${field}-empty`} className="of-field-hint">
                    {t("ui.otomeForge.reader.editEmpty")}
                  </p>
                ) : null}
              </fieldset>
            </li>
          );
        })}
      </ol>
      <p className="of-hint" role="status">
        {busy ? t("ui.otomeForge.reader.editSaving") : ""}
      </p>
      {failure && !busy ? (
        <p className="of-notice of-notice--error" role="alert">
          {otome.errorMessage(failure, "ui.otomeForge.reader.editFailed")}
        </p>
      ) : null}
    </Dialog>
  );
}
