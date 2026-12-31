// Otome Hearth: one Album image, large. Previous and Next (and the arrow keys) step through the gallery; Save sends the
// file to the device through the Engine's own image saving (lib/image-download.ts, the iPhone share sheet included).
// #3169: a story CG with a film opens on it, playing, with the browser's own controls; Video and Picture switch between
// the two, and Save saves the one shown.
// A Photo Shoot photo (#2087) can also be deleted: the dialog asks first in place of its own text, so no second
// dialog opens over it.
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Download,
  Image as ImageIcon,
  Trash2,
  X,
} from "lucide-react";
import { Dialog } from "../../components/Dialog";
import { useOtomeAudio } from "../../hooks/use-otome-audio";
import { useReducedMotion } from "../../hooks/use-reader";
import { filmFilename, imageFilename, useImageDownload } from "../../lib/image-download";
import { useOtomeProps } from "../../props";
import type { RunView } from "../../shared/api-types";
import type { AlbumImage } from "../../shared/wardrobe";

const SOURCE_KEYS: Record<AlbumImage["source"], string> = {
  story: "ui.otomeForge.album.sourceStory",
  memory: "ui.otomeForge.album.sourceMemory",
  pair: "ui.otomeForge.album.sourcePair",
  sticker: "ui.otomeForge.album.sourceSticker",
  photo: "ui.otomeForge.album.sourcePhoto",
  card: "ui.otomeForge.album.sourceCard",
  keepsake: "ui.otomeForge.album.sourceKeepsake",
  kitten: "ui.otomeForge.album.sourceKitten",
};

interface CgViewerProps {
  view: RunView;
  images: AlbumImage[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** Offers Delete for the image shown (a photo); resolves once it is deleted, and throws when it was not. */
  onDelete?: (image: AlbumImage) => Promise<void>;
  /** #2276: offers reading the date behind a keepsake again. */
  onReread?: () => void;
}

/** "When" for a timestamp, in the player's language and time zone. */
export function useFormatAt() {
  const { localization, timeZone } = useOtomeProps();
  return (at: string) => {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat(localization.locale, { dateStyle: "medium", timeZone }).format(date);
    } catch {
      return new Intl.DateTimeFormat(localization.locale, { dateStyle: "medium" }).format(date);
    }
  };
}

/**
 * #3169: the film, at the effects volume and mute as it opens; it starts by itself (not under reduced motion, nor where
 * the browser refuses: its controls are there). The story's music gives way while it plays, and it pauses with the page.
 */
function ViewerFilm({ url, picture, title }: { url: string; picture: string; title: string }) {
  const audio = useOtomeAudio();
  const reducedMotion = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const { muted, sfxVolume } = audio?.audioSettings ?? { muted: false, sfxVolume: 1 };
    element.muted = muted || sfxVolume <= 0;
    element.volume = sfxVolume || 1;
    if (!reducedMotion) void element.play().catch(() => undefined);
    const onVisibility = () => {
      if (document.hidden) element.pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      element.pause();
    };
    // As it opens: from then on its own controls decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!audio || !playing) return;
    audio.hushMusic(true);
    return () => audio.hushMusic(false);
  }, [audio, playing]);
  return (
    <video
      ref={video}
      className="of-viewer-img"
      src={url}
      poster={picture}
      controls
      // The dialog's Tab cycle takes only what says it can be reached.
      tabIndex={0}
      playsInline
      preload="metadata"
      aria-label={title}
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
    />
  );
}

export function CgViewer({ view, images, index, onIndex, onClose, onDelete, onReread }: CgViewerProps) {
  const { t } = useTranslation();
  const formatAt = useFormatAt();
  const closeRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const questionId = useId();
  const [saved, setSaved] = useState<string | null>(null);
  // Delete asks first, in this dialog: its text and buttons change, and Keep goes back to the image.
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const asked = useRef(false);
  const image = images[index] ?? null;
  // #3169: the key of the image whose still is shown in place of its film.
  const [stillOf, setStillOf] = useState<string | null>(null);
  const film = image?.film && stillOf !== image.key ? image.film : null;
  const li = image?.li ? view.lis.find((item) => item.id === image.li) : null;
  const title = image?.title || (li ? t("ui.otomeForge.album.cgWith", { name: li.name }) : t("ui.otomeForge.album.cg"));
  // A sticker saves under its own name (mari_laugh.png).
  const extension = /\.(png|jpe?g|webp|gif|avif)$/iu.exec(image?.url ?? "")?.[1]?.toLowerCase() ?? "png";
  const filename = film
    ? filmFilename(`otome-forge-${title}`)
    : image?.name
      ? `${image.name}.${extension}`
      : imageFilename(image?.url ?? "", `otome-forge-${title}`);
  const download = useImageDownload(film?.url ?? image?.url ?? null, filename);

  // Not while a save is in flight (its result would settle under the next image), nor while Delete asks.
  const step = (delta: number) => {
    if (download.state === "saving" || confirming) return;
    onIndex((index + delta + images.length) % images.length);
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => setSaved(null), [index, film?.url]);
  // The button that was pressed is gone once the dialog swaps its actions: focus moves to what stands in for it (and
  // the question is each answer's description, since the dialog that asks it opened before it was asked).
  useEffect(() => {
    if (!asked.current) return;
    (confirming ? keepRef : deleteRef).current?.focus({ preventScroll: true });
  }, [confirming]);
  // The arrow keys step through the gallery from anywhere in this dialog (focus starts on its buttons).
  useEffect(() => {
    if (images.length < 2) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const dialog = viewerRef.current?.closest('[role="dialog"]');
      if (!dialog || !(event.target instanceof Node) || !dialog.contains(event.target)) return;
      // A film's own controls and the choice between film and picture use them too.
      if (event.target instanceof HTMLVideoElement || event.target instanceof HTMLInputElement) return;
      const rtl = dialog.closest("[dir]")?.getAttribute("dir") === "rtl";
      event.preventDefault();
      stepRef.current((event.key === "ArrowRight") !== rtl ? 1 : -1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [images.length]);
  if (!image) return null;

  const saving = download.state === "saving" || download.state === "preparing";
  const ask = (value: boolean) => {
    asked.current = true;
    setDeleteFailed(false);
    setConfirming(value);
  };
  const remove = async () => {
    if (!onDelete || deleting) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await onDelete(image);
    } catch {
      setDeleteFailed(true);
      setDeleting(false);
    }
  };
  if (confirming) {
    return (
      <Dialog
        wide
        title={title}
        onClose={deleting ? undefined : () => ask(false)}
        initialFocus={keepRef}
        actions={
          <>
            <button
              ref={keepRef}
              type="button"
              className="of-button of-button--quiet of-glass"
              aria-disabled={deleting}
              aria-describedby={questionId}
              onClick={() => {
                if (!deleting) ask(false);
              }}
            >
              {t("ui.otomeForge.album.deletePhotoKeep")}
            </button>
            <button
              type="button"
              className="of-button of-button--primary of-button--danger"
              aria-disabled={deleting}
              aria-describedby={questionId}
              onClick={() => void remove()}
            >
              <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.album.deletePhotoYes")}
            </button>
          </>
        }
      >
        <div ref={viewerRef} className="of-viewer" aria-busy={deleting}>
          <p id={questionId} className="of-body">
            {t("ui.otomeForge.album.deletePhotoText")}
          </p>
          {deleteFailed ? (
            <p className="of-notice of-notice--error" role="alert">
              {t("ui.otomeForge.album.deletePhotoFailed")}
            </p>
          ) : null}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      wide
      title={title}
      onClose={onClose}
      initialFocus={closeRef}
      actions={
        <>
          {onDelete ? (
            <button
              ref={deleteRef}
              type="button"
              className="of-button of-button--quiet of-glass of-viewer-delete"
              onClick={() => ask(true)}
            >
              <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.album.deletePhoto")}
            </button>
          ) : null}
          {onReread ? (
            <button
              type="button"
              className="of-button of-button--quiet of-glass"
              onClick={() => {
                onClose();
                onReread();
              }}
            >
              <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
              {t("ui.otomeForge.dateNight.keepsakeReread")}
            </button>
          ) : null}
          {download.state !== "unavailable" ? (
            <button
              type="button"
              className="of-button of-button--primary"
              aria-disabled={saving}
              onClick={() => {
                if (saving) return;
                void download.save().then((ok) => setSaved(ok ? t("ui.otomeForge.album.saved") : null));
              }}
            >
              <Download size={16} strokeWidth={2} aria-hidden="true" />
              {download.state === "preparing"
                ? t("ui.otomeForge.album.preparing")
                : t(film ? "ui.otomeForge.album.saveFilm" : "ui.otomeForge.album.save")}
            </button>
          ) : null}
          <button ref={closeRef} type="button" className="of-button of-button--quiet of-glass" onClick={onClose}>
            <X size={16} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.wardrobe.close")}
          </button>
        </>
      }
    >
      <div ref={viewerRef} className="of-viewer">
        <figure className="of-viewer-figure">
          {film ? (
            <ViewerFilm key={film.url} url={film.url} picture={image.url} title={title} />
          ) : (
            <img className="of-viewer-img" src={image.url} alt={title} decoding="async" />
          )}
          <figcaption className="of-viewer-caption">
            <span>{t(SOURCE_KEYS[image.source])}</span>
            {formatAt(image.at) ? <span> · {formatAt(image.at)}</span> : null}
          </figcaption>
        </figure>
        {image.film ? (
          <div
            className="of-segmented of-glass of-viewer-pick"
            role="radiogroup"
            aria-label={t("ui.otomeForge.album.filmOrPicture")}
          >
            {[
              { still: false, label: t("ui.otomeForge.album.film"), Icon: Clapperboard },
              { still: true, label: t("ui.otomeForge.album.picture"), Icon: ImageIcon },
            ].map(({ still, label, Icon }) => (
              <label key={label} className="of-segment" data-checked={still === !film}>
                <input
                  className="of-visually-hidden"
                  type="radio"
                  name={`${questionId}-show`}
                  checked={still === !film}
                  // Not while a save is in flight: its result would settle under the other one.
                  onChange={() => download.state !== "saving" && setStillOf(still ? image.key : null)}
                />
                <Icon size={15} strokeWidth={2} aria-hidden="true" />
                <span>{label}</span>
              </label>
            ))}
          </div>
        ) : null}
        {images.length > 1 ? (
          <div className="of-viewer-steps">
            <button
              type="button"
              className="of-icon-button of-glass"
              aria-label={t("ui.otomeForge.album.previous")}
              title={t("ui.otomeForge.album.previous")}
              onClick={() => step(-1)}
            >
              <ChevronLeft className="of-back-icon" size={18} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="of-viewer-count">
              {t("ui.otomeForge.album.position", { index: index + 1, total: images.length })}
            </span>
            <button
              type="button"
              className="of-icon-button of-glass"
              aria-label={t("ui.otomeForge.album.next")}
              title={t("ui.otomeForge.album.next")}
              onClick={() => step(1)}
            >
              <ChevronRight className="of-back-icon" size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <p className="of-live of-hint" role="status">
          {download.state === "failed"
            ? t(film ? "ui.otomeForge.album.saveFilmFailed" : "ui.otomeForge.album.saveFailed")
            : (saved ?? "")}
        </p>
      </div>
    </Dialog>
  );
}
