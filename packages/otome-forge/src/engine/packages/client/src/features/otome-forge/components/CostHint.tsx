// Otome Hearth: the cost line shown before anything that paints (images are paid, labelled, and never retried by
// themselves)
import { useTranslation } from "react-i18next";
import { Clapperboard, Paintbrush } from "lucide-react";
import { useOtomeProps } from "../props";
import type { ImageSettings } from "../shared/api-types";

interface CostHintProps {
  /** How many images the action paints. */
  images: number;
  /** #3169: it also makes the scene's film (or, with no image, only that). #3218: 2 images, when the film has an end picture. */
  video?: boolean;
  /** An estimate ("about N images"), not an exact count. */
  about?: boolean;
  /** When they are painted, e.g. "later, in the background". */
  note?: string;
}

export function CostHint({ images, video = false, about = false, note }: CostHintProps) {
  const { t } = useTranslation();
  const count = video
    ? t(
        images > 1
          ? "ui.otomeForge.setup.costImagesVideo"
          : images
            ? "ui.otomeForge.setup.costImageVideo"
            : "ui.otomeForge.setup.costVideo",
      )
    : about
      ? t("ui.otomeForge.setup.costImagesAbout", { count: images })
      : t("ui.otomeForge.setup.costImages", { count: images });
  const Icon = video && !images ? Clapperboard : Paintbrush;
  return (
    <p className="of-cost">
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      <span>
        {count}
        {note ? <span className="of-cost-note"> · {note}</span> : null}
      </span>
    </p>
  );
}

/**
 * True when a written scene paints its places and key image by itself: an image connection, with neither Ask before
 * painting nor the Engine's prompt review holding them for a tap (S/art/places.ts, S/art/cg.ts).
 */
export function usePaintsByItself(images: Pick<ImageSettings, "connectionId" | "ask">): boolean {
  const { reviewImagePromptsBeforeSend } = useOtomeProps();
  return !!images.connectionId && !images.ask && !reviewImagePromptsBeforeSend;
}

/**
 * The paints reading a chapter may start (each new place, at most two key moments), shown before it is planned; with
 * Ask before painting or prompt review they wait for a tap instead. Nothing without an image connection. `cost` names
 * a chapter that paints less (#2155: his side paints only a place with no picture yet). #3169: `videos`, a main chapter
 * while animated scenes are on, which may hold one, with (#3218) an end picture of its own.
 */
export function ChapterPaintCost({
  images,
  cost = "ui.otomeForge.story.paintCost",
  videos = false,
  endPicture = false,
}: {
  images: Pick<ImageSettings, "connectionId" | "ask">;
  cost?: string;
  videos?: boolean;
  endPicture?: boolean;
}) {
  const { t } = useTranslation();
  const byItself = usePaintsByItself(images);
  if (!images.connectionId) return null;
  return (
    <p className="of-cost">
      <Paintbrush size={14} strokeWidth={2} aria-hidden="true" />
      <span>
        {t(!videos ? cost : endPicture ? "ui.otomeForge.story.paintFilmEndCost" : "ui.otomeForge.story.paintFilmCost")}
        <span className="of-cost-note">
          {" "}
          ·{" "}
          {byItself
            ? t(videos ? "ui.otomeForge.story.paintFilmCostNote" : "ui.otomeForge.story.paintCostNote")
            : t("ui.otomeForge.story.paintCostHeld")}
        </span>
      </span>
    </p>
  );
}
