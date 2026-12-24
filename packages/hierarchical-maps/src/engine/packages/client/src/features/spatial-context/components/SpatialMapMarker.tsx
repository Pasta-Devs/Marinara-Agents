import type { ReactNode } from "react";
import { cn } from "../package-utils";
import { SpatialLocationIcon } from "./SpatialLocationIcon";

const MARKER_REM = 2.25;

/** Puts the middle of the round marker, not the name below it, on the place's point. */
export const SPATIAL_MARKER_TRANSFORM = `translate(-50%, -${MARKER_REM / 2}rem)`;

/** One place on a drawn map: its icon in a circle with its name below. Shared by the map editor and the story map. */
export function SpatialMapMarker({
  icon,
  name,
  selected,
  circleClassName,
  badge,
}: {
  icon?: string | null;
  name: string;
  selected: boolean;
  circleClassName?: string;
  badge?: ReactNode;
}) {
  return (
    <>
      <span
        aria-hidden="true"
        data-marinara-map-selected-location={selected ? "true" : undefined}
        className={cn(
          "relative flex items-center justify-center rounded-full border bg-[var(--marinara-chat-chrome-panel-bg)] text-lg shadow-md transition-[border-color,background-color,transform] duration-200",
          selected
            ? "border-[var(--marinara-chat-chrome-button-border-active)] bg-[var(--background)]"
            : "border-[var(--marinara-chat-chrome-panel-border)] hover:border-[var(--marinara-chat-chrome-button-border-hover)]",
          circleClassName,
        )}
        style={{ width: `${MARKER_REM}rem`, height: `${MARKER_REM}rem` }}
      >
        <SpatialLocationIcon icon={icon} className="max-w-9" />
        {badge}
      </span>
      <span
        className="mt-0.5 max-w-full overflow-hidden rounded bg-[var(--marinara-chat-chrome-panel-bg)] px-1.5 py-0.5 text-center font-semibold text-[var(--marinara-chat-chrome-panel-title)]"
        // Inline: the package ships no stylesheet, and the Engine does not generate every arbitrary class.
        style={{
          display: "-webkit-box",
          WebkitBoxOrient: "vertical",
          WebkitLineClamp: 2,
          fontSize: "0.6875rem",
          lineHeight: 1.2,
          overflowWrap: "anywhere",
        }}
      >
        {name}
      </span>
    </>
  );
}
