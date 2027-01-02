// Otome Hearth: #3169, what the reader says over a key image about its film while it cannot simply play: that it is
// being made (Wait keeps the reader on this line until it is ready, Continue goes on after all), that it is loading (it
// plays as soon as it is here; Continue), that it is ready (Play), or why there is none (Try again, 1 video).
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Clapperboard, Hourglass, Play, RotateCcw, type LucideIcon } from "lucide-react";
import { useOtomeApi } from "../../api";
import { CostHint } from "../../components/CostHint";
import type { CgFilm } from "../../shared/api-types";

interface FilmNoticeProps {
  film: CgFilm;
  /** What the reader offers (lib/reader-state.ts filmStep). */
  offer: "making" | "loading" | "play" | "again";
  waiting: boolean;
  onWait: () => void;
  onContinue: () => void;
  onPlay: () => void;
  onAgain: () => void;
}

export function FilmNotice({ film, offer, waiting, onWait, onContinue, onPlay, onAgain }: FilmNoticeProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const button = (label: string, Icon: LucideIcon, onClick: () => void): ReactNode => (
    <button type="button" className="of-button of-button--primary of-button--small" onClick={onClick}>
      <Icon size={15} strokeWidth={2} aria-hidden="true" />
      {label}
    </button>
  );
  const failure = () => {
    if (film.state === "stopped") return t("ui.otomeForge.reader.filmStopped");
    if (film.connection === "explicit") {
      return [t("ui.otomeForge.reader.filmFailedExplicit"), film.provider?.reason].filter(Boolean).join(" ");
    }
    return [
      t("ui.otomeForge.reader.filmFailed"),
      film.provider ? otome.stepErrorMessage("provider", film.provider) : "",
    ]
      .filter(Boolean)
      .join(" ");
  };
  return (
    <div className="of-film-notice of-glass of-glass--strong" data-offer={offer}>
      <Clapperboard className="of-film-notice-icon" size={18} strokeWidth={1.8} aria-hidden="true" />
      <p className="of-film-notice-text" role="status">
        {offer === "again"
          ? failure()
          : offer === "play"
            ? t("ui.otomeForge.reader.filmReady")
            : offer === "loading"
              ? t("ui.otomeForge.reader.filmLoading")
              : waiting
                ? t("ui.otomeForge.reader.filmWaiting")
                : t("ui.otomeForge.reader.filmMaking")}
      </p>
      {offer === "again"
        ? button(t("ui.otomeForge.common.retry"), RotateCcw, onAgain)
        : offer === "play"
          ? button(t("ui.otomeForge.reader.filmPlay"), Play, onPlay)
          : waiting
            ? button(t("ui.otomeForge.reader.filmContinue"), ChevronRight, onContinue)
            : button(t("ui.otomeForge.reader.filmWait"), Hourglass, onWait)}
      {offer === "again" ? <CostHint images={0} video /> : null}
    </div>
  );
}
