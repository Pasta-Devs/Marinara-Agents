// Otome Hearth: the backlog. Every line read since the chapter opened, newest last, each speaker in their colour and
// thoughts in italics. A star keeps a line as a favourite (it goes to the Album's favourite lines). With voices on, a
// spoken line plays its voice again (the Engine keeps the clip, so a replay costs nothing more); pressed again, it stops.
// #2924: a pencil opens Edit lines on that line's scene (its newest version only), never on the protagonist's pick, the
// aftermath or a Confrontation's or a Closer's lines.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Pencil, Square, Star, Volume2 } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import type { SpeakOutcome } from "../../hooks/use-otome-audio";
import type { LogEntry } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import { formatBacklogText, voiceOf } from "../../lib/reader-state";
import type { LiId, RunLiView } from "../../shared/api-types";

interface BacklogProps {
  entries: LogEntry[];
  lis: RunLiView[];
  protagonist: string;
  starred: ReadonlySet<string>;
  onStar: (entry: LogEntry, text: string, li: LiId | null) => Promise<void>;
  /** Voices for the lines: whether one would be voiced, playing it, stopping it, and the line being voiced. */
  voice?: {
    can: (entry: LogEntry) => boolean;
    play: (entry: LogEntry) => Promise<SpeakOutcome>;
    stop: () => void;
    speaking: string | null;
  };
  /** #2924: opens Edit lines on the entry's scene; absent where nothing can be edited (an ended story). */
  onEdit?: (entry: LogEntry) => void;
  onClose: () => void;
}

export function Backlog({ entries, lis, protagonist, starred, onStar, voice: voices, onEdit, onClose }: BacklogProps) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLOListElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  // Opens on the newest line, once the dialog has laid out.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const list = listRef.current;
      if (list) list.scrollTop = list.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const copyLog = async () => {
    const text = formatBacklogText(entries, lis, protagonist, {
      aftermath: t("ui.otomeForge.reader.aftermath"),
      yourThought: t("ui.otomeForge.reader.yourThought"),
      thinking: t("ui.otomeForge.reader.thinking"),
    });
    if (!text) return;
    const copiedText = t("ui.otomeForge.reader.backlogCopied");
    setError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        try {
          area.select();
          const ok = document.execCommand("copy");
          if (!ok) throw new Error("copy failed");
        } finally {
          document.body.removeChild(area);
        }
      }
      setCopied(true);
      setVoiceStatus(copiedText);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        setVoiceStatus((current) => (current === copiedText ? null : current));
      }, 2000);
    } catch {
      setCopied(false);
      setVoiceStatus((current) => (current === copiedText ? null : current));
      setError(t("ui.otomeForge.reader.backlogCopyFailed"));
    }
  };

  const star = async (entry: LogEntry, text: string, li: LiId | null) => {
    if (busy) return;
    setBusy(entry.key);
    setError(null);
    try {
      await onStar(entry, text, li);
    } catch {
      setError(t("ui.otomeForge.reader.favoriteFailed"));
    } finally {
      setBusy(null);
    }
  };

  // A scene rewritten while the reader was open is in the backlog twice: only its newest version can be edited.
  const newest = new Map<number, number>();
  for (const { edit } of entries) {
    if (edit) newest.set(edit.node, Math.max(newest.get(edit.node) ?? 0, edit.rewrites));
  }

  const replay = async (entry: LogEntry, who: string) => {
    if (!voices) return;
    if (voices.speaking === entry.ref) {
      voices.stop();
      return;
    }
    setVoiceStatus(null);
    const outcome = await voices.play(entry);
    if (outcome === "silent") setVoiceStatus(t("ui.otomeForge.audio.noVoiceFor", { name: who }));
    else if (outcome === "failed") setVoiceStatus(t("ui.otomeForge.audio.voiceFailed"));
  };

  return (
    <Dialog
      wide
      title={t("ui.otomeForge.reader.backlog")}
      onClose={onClose}
      initialFocus={closeRef}
      actions={
        <>
          {entries.length ? (
            <button type="button" className="of-button of-button--quiet of-glass" onClick={() => void copyLog()}>
              {copied ? (
                <Check size={15} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Copy size={15} strokeWidth={2} aria-hidden="true" />
              )}
              {copied ? t("ui.otomeForge.reader.backlogCopied") : t("ui.otomeForge.reader.backlogCopy")}
            </button>
          ) : null}
          <button ref={closeRef} type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            {t("ui.otomeForge.reader.backlogClose")}
          </button>
        </>
      }
    >
      {entries.length ? (
        <ol ref={listRef} className="of-log" tabIndex={0} aria-label={t("ui.otomeForge.reader.backlog")}>
          {entries.map((entry) => {
            const { line } = entry;
            const aftermath = line.kind === "aftermath";
            const text = aftermath ? t("ui.otomeForge.reader.aftermath") : line.segment.text;
            const voice = voiceOf(line.segment, lis, protagonist);
            const thought = voice.kind !== "narration" && voice.thought;
            const who =
              voice.kind === "li"
                ? voice.li.name
                : voice.kind === "protagonist"
                  ? thought
                    ? t("ui.otomeForge.reader.yourThought")
                    : protagonist
                  : voice.kind === "other"
                    ? voice.name
                    : "";
            const li = voice.kind === "li" ? voice.li : null;
            const kept = starred.has(entry.ref);
            return (
              <li
                key={entry.key}
                className="of-log-line"
                data-voice={voice.kind}
                data-thought={thought}
                style={li ? ({ "--of-li-accent": accentOf(li) } as CSSProperties) : undefined}
              >
                <div className="of-log-text">
                  {who ? (
                    <span className="of-log-who">
                      {who}
                      {li && thought ? ` · ${t("ui.otomeForge.reader.thinking")}` : ""}
                    </span>
                  ) : null}
                  <span className="of-log-said">{text}</span>
                </div>
                {!aftermath && voices?.can(entry) ? (
                  <button
                    type="button"
                    className="of-icon-button of-log-voice"
                    aria-label={
                      voices.speaking === entry.ref
                        ? t("ui.otomeForge.audio.stopVoice")
                        : t("ui.otomeForge.audio.playVoice", { name: who })
                    }
                    title={
                      voices.speaking === entry.ref
                        ? t("ui.otomeForge.audio.stopVoice")
                        : t("ui.otomeForge.audio.playVoice", { name: who })
                    }
                    onClick={() => void replay(entry, who)}
                  >
                    {voices.speaking === entry.ref ? (
                      <Square size={14} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
                    ) : (
                      <Volume2 size={16} strokeWidth={2} aria-hidden="true" />
                    )}
                  </button>
                ) : null}
                {onEdit && entry.edit && newest.get(entry.edit.node) === entry.edit.rewrites ? (
                  <button
                    type="button"
                    className="of-icon-button of-log-edit"
                    aria-label={t("ui.otomeForge.reader.editLine")}
                    title={t("ui.otomeForge.reader.editLine")}
                    onClick={() => onEdit(entry)}
                  >
                    <Pencil size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                ) : null}
                {aftermath ? null : (
                  <button
                    type="button"
                    className="of-icon-button of-log-star"
                    aria-pressed={kept}
                    aria-disabled={busy !== null}
                    aria-label={t("ui.otomeForge.reader.favorite")}
                    title={kept ? t("ui.otomeForge.reader.favoriteKept") : t("ui.otomeForge.reader.favorite")}
                    onClick={() => void star(entry, text, li?.id ?? null)}
                  >
                    <Star size={16} strokeWidth={2} fill={kept ? "currentColor" : "none"} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="of-hint">{t("ui.otomeForge.reader.backlogEmpty")}</p>
      )}
      <div className="of-live" role="alert">
        {error ? <p className="of-notice of-notice--error">{error}</p> : null}
      </div>
      <div className="of-live" role="status" aria-live="polite">
        {voiceStatus ? <p className="of-hint">{voiceStatus}</p> : null}
      </div>
    </Dialog>
  );
}
