// Otome Hearth: #3169, an animated scene. The film of a key image plays over it in place of the pan (CgTakeover.tsx):
// the picture shows at once and the film fades in as soon as it can play, laid out as the picture is. At its end, or on
// Skip, it fades out and the story goes on with the picture behind it. A tap elsewhere does nothing, so nobody ends a
// film by accident. The browser may refuse to start it with sound (no tap yet on this page): then it offers Play, never
// a silent film. It holds still while the page is hidden, and nothing of it is left once it ended.
import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, SkipForward } from "lucide-react";

/** The film's fade out (theme/styles.ts .of-film-video). */
const FILM_FADE_MS = 500;

interface CgFilmProps {
  /** What the player plays: the film's file in memory (hooks/use-film-file.ts), or its address. */
  src: string;
  /** Who is in it, for its accessible name. */
  names: string[];
  /** Its sound's volume, 0 to 1. An iPhone ignores it: there the phone's own volume and `muted` decide. */
  volume: number;
  muted: boolean;
  /** It ended, or was skipped. */
  onEnd: () => void;
  /** It could not be shown. */
  onFail: () => void;
}

export const CgFilm = forwardRef<HTMLDivElement, CgFilmProps>(function CgFilm(
  { src, names, volume, muted, onEnd, onFail },
  ref,
) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(false);
  const [refused, setRefused] = useState(false);
  const [over, setOver] = useState(false);
  const ended = useRef(onEnd);
  ended.current = onEnd;

  const start = useCallback(() => {
    video.current?.play().catch((error: unknown) => {
      // Any other refusal is a pause that came first (the page was hidden), or the error event's own news.
      if (error instanceof DOMException && error.name === "NotAllowedError") setRefused(true);
    });
  }, []);

  useEffect(() => {
    if (over) {
      video.current?.pause();
      const timer = window.setTimeout(() => ended.current(), FILM_FADE_MS);
      return () => window.clearTimeout(timer);
    }
    const element = video.current;
    const onVisibility = () => (document.hidden ? element?.pause() : start());
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      element?.pause();
    };
  }, [over, start]);

  useEffect(() => {
    if (video.current) video.current.volume = volume;
  }, [volume]);

  return (
    <div
      ref={ref}
      className="of-film"
      role="group"
      aria-label={
        names.length
          ? t("ui.otomeForge.reader.filmLabel", { names: names.join(", ") })
          : t("ui.otomeForge.reader.filmLabelPlain")
      }
      tabIndex={-1}
    >
      <video
        ref={video}
        className="of-film-video"
        src={src}
        muted={muted}
        playsInline
        preload="auto"
        data-on={shown && !over}
        onPlaying={() => {
          setShown(true);
          setRefused(false);
        }}
        onEnded={() => setOver(true)}
        onError={onFail}
      />
      <div className="of-film-actions">
        {refused && !over ? (
          <button type="button" className="of-button of-button--quiet of-glass of-glass--strong" onClick={start}>
            <Play size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.reader.filmPlay")}
          </button>
        ) : null}
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-glass--strong"
          aria-disabled={over}
          onClick={() => setOver(true)}
        >
          <SkipForward size={16} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.reader.filmSkip")}
        </button>
      </div>
    </div>
  );
});
