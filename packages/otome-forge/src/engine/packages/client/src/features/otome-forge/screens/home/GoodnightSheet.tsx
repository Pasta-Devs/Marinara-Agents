// ──────────────────────────────────────────────
// Otome Hearth: Goodnight (#2587). The love interest on Home puts the protagonist to sleep: an ASMR in which only he
// speaks (SH/goodnight.ts). The window asks for tonight's as it opens (POST .../home/goodnight {li} → {goodnight}: the
// local day's first request writes it with one model call, every later one that day reads the same one back), says he
// is settling in meanwhile, and offers Try again after a failure. A 409 `locked` (he is below GOODNIGHT_LEVEL, or a
// rupture stands between them) is said with no Try again. One request per run, love interest and local day is in
// flight on this page: a second open, or a second render, joins it.
// ──────────────────────────────────────────────
// Ready, the window always shows the night's text: every spoken line in order, without its cues (a sound line is not
// text). Play appears when there is anything to play: a line the settings voice, a sound that would play, or a line
// with haptic cues while the story's Haptics are on. So a night with voices, sounds and toys all off is a message to
// read, with no Play.
// The playthrough (lib/goodnight.ts playGoodnight) goes through the lines from where it stands, marking the line it is
// on and bringing it into view: a voiced line is waited for (under its own ref, SH/goodnight.ts goodnightLineRef, so a
// replay plays the Engine's kept clip), a line nobody voices is held for a reading pause, and a sound line starts its
// sound and goes on. The toys play the newest cue up to the line, as the reader's do (lib/reader-state.ts hapticAt,
// the same play and release, so Stop the toys and the server's lease work as they do there). The lines still to come
// are made ahead (prepare), as the reader's are. While it plays, Home's music is held silent and the screen is kept
// awake where the browser can. Pause stops the voice and the toys and keeps the place; the end, Close and leaving
// Home stop everything, a sound still being made for a playthrough that has ended too.
// A sound that could not be made is said here, once, in the reader's words: the story's audio raises each sound
// notice once (#2585), and nothing else on Home shows it, so without this the window would use it up unseen.
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Feather, Pause, Play, RotateCcw, SkipBack } from "lucide-react";
import { otomeErrorCode, useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { Dialog } from "../../components/Dialog";
import { useAudioSnapshot, useMusicCue, useOtomeAudio } from "../../hooks/use-otome-audio";
import { useOtomeHaptics } from "../../hooks/use-otome-haptics";
import { runPath, useReducedMotion } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import { isSoundLine, playGoodnight, type GoodnightRun } from "../../lib/goodnight";
import { hapticAt } from "../../lib/reader-state";
import { localDay } from "../../lib/tap-mood";
import { useOtomeProps } from "../../props";
import type { RunLiView, Segment } from "../../shared/api-types";
import { goodnightLineRef, type GoodnightResult, type GoodnightView } from "../../shared/goodnight";
import { AUDIO_NOTICE_KEYS } from "../reader/Reader";

/** One request per run, love interest and local day on this page, while it is in flight (a second open joins it). */
const inFlight = new Map<string, Promise<GoodnightView>>();

type NightState = { kind: "writing" } | { kind: "ready"; night: GoodnightView } | { kind: "failed"; error: unknown };

const NO_LINES: readonly Segment[] = [];

/**
 * Three Z's rising, for Home's Goodnight button, drawn on lucide's 24 × 24 grid as its icons are (lucide has none):
 * each smaller than the one before, from the lower left to the top right.
 */
export function ZzzIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 12.5h7l-7 8.5h7" />
      <path d="M12 7h5l-5 6h5" />
      <path d="M17.5 2h4l-4 4.5h4" />
    </svg>
  );
}

interface GoodnightSheetProps {
  runKey: string;
  li: RunLiView;
  /** The story's Haptics are on (SH/haptics.ts hapticsOn): a line's cues then play the toys. */
  toys: boolean;
  onClose: () => void;
}

export function GoodnightSheet({ runKey, li, toys, onClose }: GoodnightSheetProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const { timeZone } = useOtomeProps();
  const reduced = useReducedMotion();
  const audio = useOtomeAudio();
  // Changes with the voice and sound settings, so what would play is asked again and the lines handed over again.
  const { settings, notice } = useAudioSnapshot();
  const haptics = useOtomeHaptics();
  const accent = accentOf(li);
  const statusId = useId();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  // ── Tonight's goodnight ──
  const [state, setState] = useState<NightState>({ kind: "writing" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const key = `${runKey} ${li.id} ${localDay(timeZone, new Date())}`;
    let request = inFlight.get(key);
    if (!request) {
      request = otome
        .post<GoodnightResult>(`${runPath(runKey)}/home/goodnight`, { li: li.id })
        .then((answer) => answer.goodnight);
      inFlight.set(key, request);
      const landed = () => inFlight.delete(key);
      void request.then(landed, landed);
    }
    request.then(
      (night) => {
        if (live) setState({ kind: "ready", night });
      },
      (error: unknown) => {
        if (live) setState({ kind: "failed", error });
      },
    );
    return () => {
      live = false;
    };
    // Once per open (and per Try again): the window is one love interest's, for the night it opened on. Home keys it
    // by both, so another love interest on Home, or midnight, opens it anew (and the old night stops with the old one).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const night = state.kind === "ready" ? state.night : null;
  const lines = night?.lines ?? NO_LINES;
  const dayKey = night?.dayKey ?? "";

  // ── The playthrough ──
  /** The line it stands at: the one playing, or the one Play goes on from (`lines.length` once it has ended). */
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const run = useRef<GoodnightRun | null>(null);
  /** Lets go of the sounds started whose clips are not ready yet (a sound that plays cannot be stopped). */
  const sounds = useRef<Array<() => void>>([]);

  /**
   * Stops the run where it stands: its voice, and the sounds still on their way. Those are let go with no run too: a
   * run that ended by itself may have left one still being made, which would play after Close. The toys follow
   * `playing`.
   */
  const halt = () => {
    for (const cancel of sounds.current.splice(0)) cancel();
    const current = run.current;
    if (!current) return;
    run.current = null;
    current.cancel();
    audio?.stopVoice();
  };
  const play = (from: number) => {
    halt();
    const mine = playGoodnight(lines, from, {
      wouldSpeak: (line) => !!audio?.wouldSpeak(line),
      speak: async (line, index) => {
        if (!audio) return "silent";
        const outcome = await audio.speak(line, goodnightLineRef(li.id, dayKey, index));
        if (outcome === "failed") setVoiceFailed(true);
        return outcome;
      },
      playSound: (line) => {
        if (audio) sounds.current.push(audio.playSound(line));
      },
      sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
      onLine: setAt,
    });
    run.current = mine;
    setPlaying(true);
    void mine.done.then((stoppedAt) => {
      // Its own end, or its voice stopped from elsewhere (a mute): a run this window halted is no longer `run`. A
      // sound still being made is let go with it, as at a pause: it would play after the night has ended.
      if (run.current !== mine) return;
      run.current = null;
      for (const cancel of sounds.current.splice(0)) cancel();
      setAt(stoppedAt);
      setPlaying(false);
    });
  };
  const pause = () => {
    halt();
    setPlaying(false);
  };
  // Close and leaving Home stop everything.
  const leave = useRef(halt);
  leave.current = halt;
  useEffect(() => () => leave.current(), []);

  // A sound notice raised since the window opened (one the story's audio already held then is not this window's
  // news, as in the reader), kept once seen: a later notice of another kind replaces it in the snapshot.
  const noticeId = notice?.id ?? 0;
  const [noticesFrom] = useState(noticeId);
  const [soundNotice, setSoundNotice] = useState<"soundFailed" | "soundUnavailable" | null>(null);
  useEffect(() => {
    if (noticeId <= noticesFrom) return;
    if (notice?.kind === "soundFailed" || notice?.kind === "soundUnavailable") setSoundNotice(notice.kind);
    // Once per notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeId]);

  const canPlay =
    lines.some((line) => (isSoundLine(line) ? !!audio?.wouldSound(line) : !!audio?.wouldSpeak(line))) ||
    (toys && !!haptics && lines.some((line) => !!line.haptic?.length));

  // Home's music is held silent while it plays, and plays on otherwise.
  useMusicCue(playing ? null : undefined);

  // The screen is kept awake while it plays, where the browser can: asked again when the tab comes back (the browser
  // lets a lock go as the tab is hidden), and let go on pause, at the end and with the window. Every failure is
  // ignored: the night plays on a screen that may sleep.
  useEffect(() => {
    if (!playing) return;
    let live = true;
    let lock: WakeLockSentinel | null = null;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      void navigator.wakeLock?.request("screen").then(
        (sentinel) => {
          if (live) lock = sentinel;
          else void sentinel.release().catch(() => undefined);
        },
        () => undefined,
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release().catch(() => undefined);
    };
  }, [playing]);

  // The line it is on and the ones after it are made ahead, in order, so each voice and sound is ready as its line
  // starts (the controller skips the lines nobody voices, and a line already asked for). Pause, the end and Close let
  // the rest go.
  useEffect(() => {
    if (!audio || !playing) return;
    audio.prepare(
      lines
        .map((segment, index) => ({ segment, ref: goodnightLineRef(li.id, dayKey, index) }))
        .slice(Math.min(at, lines.length)),
    );
    return () => audio.prepare([]);
    // The night's lines and their refs belong to the night.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio, playing, at, night, settings]);

  // The toys play the newest cue up to the line it is on, from the line the cue is on, and loop until a later line's
  // cue replaces it (the reader's rule); pause, the end and Close let them go. In a night that is read too.
  const cued = useMemo(() => ({ lines: lines.map((segment) => ({ segment })) }), [lines]);
  const cue = playing && toys ? hapticAt(cued, at) : null;
  const hapticKey = cue ? goodnightLineRef(li.id, dayKey, cue.index) : "";
  const hapticCues = cue?.cues;
  useEffect(() => {
    if (!haptics || !hapticKey || !hapticCues) return;
    haptics.play(hapticKey, hapticCues);
    return () => haptics.release(hapticKey);
    // Once per cue: the cues belong to the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [haptics, hapticKey]);

  // The line marked, once it has started and until it ends: the spoken line it is on, or on a sound line the spoken
  // line before it.
  let marked = playing || (at > 0 && at < lines.length) ? Math.min(at, lines.length - 1) : -1;
  while (marked >= 0 && isSoundLine(lines[marked]!)) marked -= 1;
  const markedRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (marked >= 0) markedRef.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    // As the mark moves: reduced motion is read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marked]);

  const locked = state.kind === "failed" && otomeErrorCode(state.error) === "locked";

  return (
    <Dialog
      title={t("ui.otomeForge.home.goodnightTitle")}
      wide
      describedBy={statusId}
      onClose={onClose}
      actions={
        <>
          {canPlay ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              aria-pressed={playing}
              aria-label={t("ui.otomeForge.home.goodnightPlayLabel", { name: li.name })}
              onClick={() => (playing ? pause() : play(at >= lines.length ? 0 : at))}
            >
              {playing ? (
                <Pause size={14} strokeWidth={2.4} aria-hidden="true" />
              ) : (
                <Play size={14} strokeWidth={2.4} aria-hidden="true" />
              )}
              {playing ? t("ui.otomeForge.home.goodnightPause") : t("ui.otomeForge.home.play")}
            </button>
          ) : null}
          {canPlay && (playing || at > 0) ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              onClick={() => play(0)}
            >
              <SkipBack size={14} strokeWidth={2.2} aria-hidden="true" />
              {t("ui.otomeForge.home.goodnightRestart")}
            </button>
          ) : null}
          {state.kind === "failed" && !locked ? (
            <button
              type="button"
              className="of-button of-button--quiet of-button--small of-glass"
              onClick={() => {
                // The button leaves with the failure: focus waits on Close.
                closeRef.current?.focus();
                setState({ kind: "writing" });
                setAttempt((value) => value + 1);
              }}
            >
              <RotateCcw size={14} strokeWidth={2.2} aria-hidden="true" />
              {t("ui.otomeForge.common.retry")}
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
      <div className="of-so-far of-goodnight" style={{ "--of-li-accent": accent } as CSSProperties}>
        <div className="of-goodnight-head">
          <Avatar name={li.name} url={li.portrait} accent={accent} size={56} />
          {/* The night's title is said as it arrives; its text is long, and stays out of the live region. */}
          <div id={statusId} className="of-goodnight-status" aria-live="polite">
            {state.kind === "ready" ? (
              <h3 id={titleId} className="of-goodnight-title">
                {state.night.title}
              </h3>
            ) : state.kind === "writing" ? (
              <p className="of-care-writing" role="status">
                <Feather className="of-note-quill" size={16} strokeWidth={1.8} aria-hidden="true" />
                {t("ui.otomeForge.home.goodnightWriting", { name: li.name })}
              </p>
            ) : (
              <div className="of-notice of-notice--error" role="alert">
                <span>{otome.errorMessage(state.error, "ui.otomeForge.home.goodnightFailed")}</span>
              </div>
            )}
          </div>
        </div>
        {night ? (
          <div className="of-so-far-text of-goodnight-text" role="region" aria-labelledby={titleId} tabIndex={0}>
            {lines.map((line, index) =>
              isSoundLine(line) ? null : (
                <p
                  key={index}
                  ref={index === marked ? markedRef : undefined}
                  className={index === marked ? "of-goodnight-now" : undefined}
                  aria-current={index === marked ? "true" : undefined}
                >
                  {line.text}
                </p>
              ),
            )}
          </div>
        ) : null}
      </div>
      {/* Always there, so a voice that could not play, or a sound that could not be made, is announced as it is filled
          in; each said once. */}
      <div className="of-live" role="status" aria-live="polite">
        {voiceFailed ? <p className="of-hint">{t("ui.otomeForge.home.voiceFailed")}</p> : null}
        {soundNotice ? <p className="of-hint">{t(AUDIO_NOTICE_KEYS[soundNotice])}</p> : null}
      </div>
    </Dialog>
  );
}
