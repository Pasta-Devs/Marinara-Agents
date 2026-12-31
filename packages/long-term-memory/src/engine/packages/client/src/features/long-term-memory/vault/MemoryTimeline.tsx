import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ExternalLink,
  Minus,
  Plus,
  X,
} from "lucide-react";
import type { LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { labelKeys, localizedLabel } from "../display-labels";
import { lastInjectionQueryOptions, scopeTargetsQueryOptions, storyTimelineQueryOptions } from "../api";
import { lastInjectionNoteIds } from "../LastInjectionSummary";
import { chatPlaceLabel } from "../scope-targets";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { Button, Chip, compactInputClass, lockedActionProps } from "../shared-controls";
import {
  buildGraph,
  NODE_FAMILY,
  subjectPeopleLinker,
  type GraphFamily,
  type GraphPoint,
  type GraphView,
} from "./graph-layout";
import { LinkedMemories } from "./LinkedMemories";
import { familyColour, FamilyFilterChips, kindIcon, MemoryNodeDisc, NODE_STYLE } from "./memory-node";
import { StoryDateLine } from "./StoryDateLine";
import { Select } from "../../../components/ui/Select";
import {
  bandAtFraction,
  bandAtScrollFraction,
  bandsByAdded,
  bandsByStory,
  centreOnNode,
  clampView,
  edgeView,
  initialView,
  layoutPhone,
  layoutRiver,
  neighbourId,
  overviewWindow,
  resizeView,
  panView,
  PHONE,
  pinchTimelineView,
  timelineNodes,
  timelineOrder,
  viewForOverviewFraction,
  visibleBands,
  zoomRange,
  zoomView,
  type PhoneLayout,
  type StoryPosition,
} from "./timeline-layout";

/** A press that moves less than this many pixels is a click, not a pan. */
const TAP_SLOP = 8;
/** Bands this many screen pixels outside the canvas are still drawn, so a pan never shows a blank edge. */
const DRAW_MARGIN = 240;
const KEY_PAN = 60;
/** Linked-memory rows the details dock lists before "N more". */
const DETAIL_LINK_ROWS = 6;
const ZOOM_STEP = 1.25;
/** Where a title box puts its disc: a fixed distance from the box's inner edge, the same at every importance. */
const DISC_X = 24;
const TITLE_X = 50;
/** Under 640 px the Timeline is the upright phone layout (the Graph's phone CSS breakpoint is the same width). */
const PHONE_QUERY = "(max-width: 639px)";
/** The scrubber's thumb height, and how far a swipe down on the sheet must go to close it. */
const THUMB = 48;
const SWIPE_CLOSE = 64;

function usePhoneWidth() {
  const has = typeof window !== "undefined" && typeof window.matchMedia === "function";
  const [phone, setPhone] = useState(() => has && window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    if (!has) return;
    const query = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [has]);
  return phone;
}

/**
 * The Timeline's colours are the Graph's `--ltm-graph-*` properties (the shared node disc and family chips read them),
 * defined here too since only one view is mounted at a time. Package classes the Engine does not ship would not apply,
 * so the look lives in a `<style>` block.
 */
const TIMELINE_STYLE = `
[data-ltm-timeline] {
  --ltm-graph-people: #952c46;
  --ltm-graph-story: #c8741d;
  --ltm-graph-threads: #7b69c6;
  --ltm-graph-world: #16a56e;
  --ltm-graph-source: #606078;
  --ltm-graph-check: #16a56e;
  --ltm-graph-canvas: color-mix(in srgb, var(--background) 94%, var(--primary) 2%);
  --ltm-graph-surface: #ffffff;
  --ltm-graph-edge: color-mix(in srgb, var(--foreground) 22%, transparent);
  --ltm-graph-ink: var(--foreground);
  --ltm-graph-ink-on: var(--background);
  --ltm-graph-divider: color-mix(in srgb, var(--primary) 13%, transparent);
  --ltm-graph-overlay-shadow: 0 10px 30px -12px rgb(26 16 37 / 0.35), 0 2px 6px -2px rgb(26 16 37 / 0.18);
}
[data-theme="dark"] [data-ltm-timeline] {
  --ltm-graph-people: #af4d80;
  --ltm-graph-story: #bb6802;
  --ltm-graph-threads: #8c7bda;
  --ltm-graph-source: #8888a0;
  --ltm-graph-canvas: #0a0818;
  --ltm-graph-surface: #121022;
  --ltm-graph-overlay-shadow: 0 12px 32px -10px rgb(0 0 0 / 0.7), 0 2px 8px -2px rgb(0 0 0 / 0.5);
}
[data-ltm-timeline-canvas] {
  position: relative;
  /* The overview strip below takes the rest of the page, so they fit one screen together. */
  height: clamp(20rem, calc(100vh - 26rem), 40rem);
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background-color: var(--ltm-graph-canvas);
}
/* With a memory picked, its details dock needs room under the canvas too. */
[data-ltm-timeline-canvas][data-picked] {
  height: clamp(13rem, calc(100vh - 40rem), 40rem);
}
[data-ltm-timeline-canvas] svg:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
/* The field class is full width; Order keeps to its longest option, on the Engine's dropdown and the native one. */
[data-ltm-timeline-order] > :is(select, button) {
  width: auto;
}
[data-ltm-timeline-divider] {
  align-self: center;
  width: 1px;
  height: 1.25rem;
  background: var(--ltm-graph-divider);
}
[data-ltm-timeline-count] {
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}
[data-ltm-timeline-zoom] {
  position: absolute;
  top: 0.6rem;
  right: 0.6rem;
  z-index: 1;
  display: grid;
  gap: 0.25rem;
}
[data-ltm-timeline-zoom] > * {
  box-shadow: var(--ltm-graph-overlay-shadow);
}
[data-ltm-timeline-matches] {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-left: auto;
  font-size: 0.75rem;
}
/* With no search the region stays mounted, empty and out of the toolbar's flow. */
[data-ltm-timeline-match-region]:not([data-ltm-timeline-matches]) {
  position: absolute;
}
[data-ltm-timeline-match-count] {
  min-width: 5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
[data-ltm-timeline-jump] {
  display: flex;
  align-items: stretch;
  gap: 0.375rem;
}
[data-ltm-timeline-jump] > button {
  min-height: 2.5rem;
}
[data-ltm-timeline-strip] {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 2.5rem;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--ltm-graph-canvas);
  cursor: pointer;
  touch-action: pan-y;
  user-select: none;
}
[data-ltm-timeline-strip]:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
[data-ltm-timeline-strip-track] {
  position: absolute;
  inset: 0 0.5rem;
}
[data-ltm-timeline-strip-band] {
  position: absolute;
  top: 0;
  bottom: 0;
  padding: 0.125rem 0.25rem 0;
  overflow: hidden;
  border-left: 1px solid var(--ltm-graph-edge);
  font-size: 0.625rem;
  font-weight: 600;
  color: var(--muted-foreground);
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-ltm-timeline-strip-band][data-first] {
  border-left: 0;
}
[data-ltm-timeline-strip-band][data-undated] {
  border-left-style: dashed;
}
[data-ltm-timeline-strip-tick] {
  position: absolute;
  bottom: 0.375rem;
  width: 4px;
  height: 0.75rem;
  margin-left: -2px;
  border-radius: 2px;
}
[data-ltm-timeline-strip-tick][data-dim] {
  opacity: 0.25;
}
[data-ltm-timeline-strip-tick][data-on] {
  height: 1.125rem;
  box-shadow: 0 0 0 1.5px var(--primary);
}
[data-ltm-timeline-strip-window] {
  position: absolute;
  top: 2px;
  bottom: 2px;
  min-width: 6px;
  border: 1.5px solid var(--primary);
  border-radius: 0.5rem;
  background: color-mix(in srgb, var(--primary) 12%, transparent);
  pointer-events: none;
}
@media (max-width: 40rem) {
  [data-ltm-timeline-end-label] {
    display: none;
  }
}
[data-ltm-timeline-details] {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 0.875rem 1.25rem;
  max-height: clamp(8rem, 24vh, 14rem);
  padding: 0.75rem 0.875rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--card);
}
[data-ltm-timeline-details] > section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}
[data-ltm-timeline-selected] {
  min-width: 0;
  font-size: 1rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
[data-ltm-timeline-selected]:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
  border-radius: 0.25rem;
}
[data-ltm-timeline-details-text] {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
[data-ltm-timeline-details-meta] {
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
@media (max-width: 52rem) {
  [data-ltm-timeline-details] {
    grid-template-columns: minmax(0, 1fr);
  }
}
[data-ltm-timeline-hint] {
  padding: 0 0.25rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
[data-ltm-timeline-ring-mark] {
  display: inline-block;
  flex: none;
  width: 0.75rem;
  height: 0.75rem;
  border: 2px dashed var(--primary);
  border-radius: 9999px;
}
[data-ltm-timeline-band] {
  fill: color-mix(in srgb, var(--foreground) 4%, transparent);
}
[data-ltm-timeline-band][data-alt] {
  fill: transparent;
}
[data-ltm-timeline-band][data-undated] {
  fill: transparent;
  stroke: var(--ltm-graph-edge);
  stroke-dasharray: 4 4;
}
[data-ltm-timeline-axis] {
  stroke: var(--ltm-graph-edge);
  stroke-width: 2;
}
[data-ltm-timeline-stem] {
  stroke: var(--ltm-graph-edge);
  stroke-width: 1;
}
[data-ltm-timeline-heading],
[data-ltm-timeline-chat] {
  font-size: 11px;
  font-weight: 600;
  fill: var(--foreground);
  paint-order: stroke;
  stroke: var(--ltm-graph-canvas);
  stroke-width: 3px;
  stroke-linejoin: round;
}
[data-ltm-timeline-chat] {
  font-size: 10px;
  font-weight: 400;
  fill: var(--muted-foreground);
}
[data-ltm-timeline-find-dates] {
  cursor: pointer;
}
[data-ltm-timeline-find-dates] rect {
  fill: var(--card);
  stroke: var(--border);
}
[data-ltm-timeline-find-dates] text {
  font-size: 10px;
  font-weight: 600;
  fill: var(--foreground);
}
[data-ltm-timeline-find-dates]:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
[data-ltm-timeline-node] {
  cursor: pointer;
}
[data-ltm-timeline-node] [data-ltm-timeline-box] {
  fill: transparent;
  stroke: transparent;
  stroke-width: 1.5;
}
[data-ltm-timeline-node]:hover [data-ltm-timeline-box] {
  fill: color-mix(in srgb, var(--foreground) 6%, transparent);
}
[data-ltm-timeline-node][aria-pressed="true"] [data-ltm-timeline-box] {
  stroke: var(--primary);
}
[data-ltm-timeline-node]:focus-visible {
  outline: none;
}
[data-ltm-timeline-node]:focus-visible [data-ltm-timeline-box] {
  stroke: var(--primary);
  stroke-width: 3;
}
[data-ltm-timeline-title] {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--foreground);
  overflow-wrap: anywhere;
}
[data-ltm-timeline-edge] {
  fill: none;
  stroke: var(--ltm-graph-ink);
  stroke-width: 2;
  pointer-events: none;
}
[data-ltm-timeline-phone] {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  height: clamp(20rem, calc(100vh - 15rem), 46rem);
  height: clamp(20rem, calc(100dvh - 15rem), 46rem);
}
[data-ltm-timeline-phone-list] {
  position: relative;
  flex: 1;
  min-height: 6rem;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--ltm-graph-canvas);
}
[data-ltm-timeline-rows] {
  position: absolute;
  inset: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}
[data-ltm-timeline-rows]:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
[data-ltm-timeline-phone-heading],
[data-ltm-timeline-phone-chat] {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  box-sizing: border-box;
  height: 40px;
  padding: 0 2.75rem 0 0.75rem;
  font-size: 0.75rem;
  font-weight: 600;
}
[data-ltm-timeline-phone-heading] {
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--ltm-graph-divider);
  background: color-mix(in srgb, var(--foreground) 5%, var(--ltm-graph-canvas));
}
[data-ltm-timeline-phone-band][data-undated] [data-ltm-timeline-phone-heading] {
  border-bottom-style: dashed;
}
[data-ltm-timeline-phone-chat] {
  font-weight: 400;
  color: var(--muted-foreground);
}
[data-ltm-timeline-phone-heading] [data-ltm-timeline-find-dates] {
  position: relative;
  margin-left: auto;
  height: 1.75rem;
  padding: 0 0.625rem;
  border: 1px solid var(--border);
  border-radius: 9999px;
  background: var(--card);
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--foreground);
}
/* A 44 px touch target inside a 40 px heading. */
[data-ltm-timeline-phone-heading] [data-ltm-timeline-find-dates]::after {
  content: "";
  position: absolute;
  inset: -0.5rem -0.25rem;
}
[data-ltm-timeline-phone-row] {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  box-sizing: border-box;
  width: 100%;
  height: 76px;
  padding: 0 2.75rem 0 0.5rem;
  border: 0;
  border-bottom: 1px solid var(--ltm-graph-divider);
  background: transparent;
  text-align: left;
}
[data-ltm-timeline-phone-row][aria-pressed="true"] {
  background: color-mix(in srgb, var(--primary) 12%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary) 22%, transparent);
}
[data-ltm-timeline-phone-row]:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 3px var(--primary);
}
[data-ltm-timeline-phone-row] svg {
  flex: none;
  overflow: visible;
}
[data-ltm-timeline-phone-row] [data-ltm-timeline-title] {
  flex: 1;
  min-width: 0;
  font-size: 0.8125rem;
}
[data-ltm-timeline-scrubber] {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  width: 2.75rem;
  touch-action: none;
  user-select: none;
}
[data-ltm-timeline-scrubber]:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
[data-ltm-timeline-scrub-thumb] {
  position: absolute;
  right: 0.5rem;
  width: 0.375rem;
  height: 48px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--primary) 60%, transparent);
}
[data-ltm-timeline-scrubber][data-active] [data-ltm-timeline-scrub-thumb] {
  width: 0.625rem;
  background: var(--primary);
}
[data-ltm-timeline-scrub-bubble] {
  position: absolute;
  right: 2rem;
  max-width: 12rem;
  height: 2rem;
  padding: 0 0.75rem;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 9999px;
  background: var(--card);
  box-shadow: var(--ltm-graph-overlay-shadow);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 2rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}
[data-ltm-timeline-sheet] {
  flex: none;
  max-height: 60%;
  gap: 0.75rem;
  padding-top: 0;
  border-bottom-width: 0;
  border-radius: 1rem 1rem 0 0;
  box-shadow: var(--ltm-graph-overlay-shadow);
  overscroll-behavior: contain;
}
@media (prefers-reduced-motion: no-preference) {
  [data-ltm-timeline-sheet] {
    animation: ltm-timeline-sheet-in 0.18s ease-out;
  }
}
@keyframes ltm-timeline-sheet-in {
  from {
    transform: translateY(1.5rem);
    opacity: 0.4;
  }
}
[data-ltm-timeline-sheet-head] {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: var(--card);
}
[data-ltm-timeline-sheet-grip] {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: 2.75rem;
  touch-action: none;
}
[data-ltm-timeline-sheet-grip] span {
  width: 2.5rem;
  height: 0.25rem;
  border-radius: 9999px;
  background: var(--ltm-graph-edge);
}
[data-ltm-timeline-sheet] button {
  min-height: 2.75rem;
}
[data-ltm-timeline-sheet] [data-ltm-graph-link-row] {
  min-height: 2.75rem;
}
@media (max-width: 39.9375rem) {
  [data-ltm-timeline-divider] {
    display: none;
  }
}
`;

type FamilyCounts = Map<GraphFamily, number>;

export type MemoryTimelineProps = {
  /** The chat the Vault was opened from; its last reply feeds the "used in the last reply" mark. */
  chatId?: string | null;
  /** The notes the List would show for this place and branch, search not applied (a search dims the rest). */
  notes: readonly LtmNote[];
  /** Every memory the host knows, for resolving a relationship's people. */
  lookupNotes: readonly LtmNote[];
  /** The ids a search matches; null when there is no search. The others are dimmed. */
  matchIds: ReadonlySet<string> | null;
  titleOf: (note: LtmNote | undefined) => string;
  typeLabel: (type: string) => string;
  relationLabel: (relation: string) => string;
  memoryLabel: (note: LtmNote | undefined) => string;
  /** The Vault is saving or loading something, so the story date cannot be changed now. */
  busy: boolean;
  /** Opens the Find story dates dialog. */
  onFindStoryDates: () => void;
  /** A story date was typed or cleared here: the Vault stores the saved memory and refreshes. */
  onStoryDateSaved: (note: LtmNote) => Promise<void> | void;
  /** Opens a memory in the List's editor. */
  onOpenInEditor: (noteId: string) => void;
  /** Opens a memory in the editor at its links. */
  onOpenLinks: (noteId: string) => void;
};

type Order = "added" | "story";

type PhoneScrubberProps = {
  /** The phone list's scroller; the scrubber moves it and follows it. */
  scroller: HTMLDivElement | null;
  layout: PhoneLayout;
  /** The name of the band at an index in `layout.bands`. */
  nameAt: (index: number | null) => string;
  label: string;
};

/**
 * The phone's right-edge scrubber: a thumb that follows the list's scroll and, dragged, scrolls it, with a bubble that
 * names the band the list is at.
 */
function PhoneScrubber({ scroller, layout, nameAt, label }: PhoneScrubberProps) {
  const track = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const [fraction, setFraction] = useState(0);
  const [scrollable, setScrollable] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!scroller) return;
    const follow = () => {
      const room = scroller.scrollHeight - scroller.clientHeight;
      setScrollable(room > 1);
      setFraction(room > 1 ? Math.min(1, Math.max(0, scroller.scrollTop / room)) : 0);
    };
    follow();
    scroller.addEventListener("scroll", follow, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    observer?.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", follow);
      observer?.disconnect();
    };
  }, [scroller, layout]);

  const moveTo = (clientY: number) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || !scroller) return;
    const span = rect.height - THUMB;
    const next = span > 0 ? Math.min(1, Math.max(0, (clientY - rect.top - THUMB / 2) / span)) : 0;
    scroller.scrollTop = next * (scroller.scrollHeight - scroller.clientHeight);
    setFraction(next);
  };
  const release = () => {
    dragging.current = false;
    setActive(false);
  };
  if (!scroller || !scrollable) return null;

  const name = nameAt(bandAtScrollFraction(layout, fraction, scroller.clientHeight));
  const thumbTop = `calc(${fraction} * (100% - ${THUMB}px))`;
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
      aria-valuetext={name}
      data-ltm-timeline-scrubber
      data-active={active ? "" : undefined}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        dragging.current = true;
        setActive(true);
        event.currentTarget.setPointerCapture?.(event.pointerId);
        moveTo(event.clientY);
      }}
      onPointerMove={(event) => {
        if (dragging.current) moveTo(event.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(event) => {
        const page = scroller.clientHeight * 0.8;
        const act: Record<string, () => void> = {
          ArrowUp: () => scroller.scrollBy({ top: -page }),
          ArrowDown: () => scroller.scrollBy({ top: page }),
          Home: () => scroller.scrollTo({ top: 0 }),
          End: () => scroller.scrollTo({ top: scroller.scrollHeight }),
        };
        const run = act[event.key];
        if (run) {
          event.preventDefault();
          run();
        }
      }}
    >
      <span aria-hidden="true" data-ltm-timeline-scrub-thumb style={{ top: thumbTop }} />
      {active ? (
        <span aria-hidden="true" data-ltm-timeline-scrub-bubble style={{ top: thumbTop, marginTop: THUMB / 2 - 16 }}>
          {name}
        </span>
      ) : null}
    </div>
  );
}

export function MemoryTimeline({
  chatId,
  notes: storedNotes,
  lookupNotes: storedLookupNotes,
  matchIds,
  titleOf,
  typeLabel,
  relationLabel,
  memoryLabel,
  busy,
  onFindStoryDates,
  onStoryDateSaved,
  onOpenInEditor,
  onOpenLinks,
}: MemoryTimelineProps) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const [order, setOrder] = useState<Order>("added");
  const [hiddenFamilies, setHiddenFamilies] = useState<ReadonlySet<GraphFamily>>(() => new Set());
  const [showSources, setShowSources] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showRecalled, setShowRecalled] = useState(false);
  const [pickId, setPickId] = useState<string | null>(null);
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 480 });
  const [view, setView] = useState<GraphView>({ k: 1, x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, GraphPoint>());
  const press = useRef({ start: { x: 0, y: 0 }, moved: false });
  const phone = usePhoneWidth();
  const [rowsEl, setRowsEl] = useState<HTMLDivElement | null>(null);
  const [rowsHeight, setRowsHeight] = useState(0);
  // Where a swipe down on the sheet has dragged it, in pixels; null while it is not held.
  const [sheetDrag, setSheetDrag] = useState<number | null>(null);
  const gripStart = useRef<number | null>(null);

  const withPeople = useMemo(() => subjectPeopleLinker(storedLookupNotes), [storedLookupNotes]);
  const notes = useMemo(() => storedNotes.map(withPeople), [storedNotes, withPeople]);
  const lookupNotes = useMemo(() => storedLookupNotes.map(withPeople), [storedLookupNotes, withPeople]);
  const notesById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes]);

  const storyTimeline = useQuery(storyTimelineQueryOptions());
  const scopeTargets = useQuery(scopeTargetsQueryOptions(chatId));
  const lastInjection = useQuery(lastInjectionQueryOptions(chatId));
  const recalledReady = Boolean(lastInjection.data) && !lastInjection.isError;
  const recalledOn = showRecalled && recalledReady;
  const recalledIds = useMemo(
    () => new Set(lastInjectionNoteIds(lastInjection.isError ? undefined : lastInjection.data)),
    [lastInjection.data, lastInjection.isError],
  );

  const positions = useMemo(
    () =>
      new Map<string, StoryPosition>(
        (storyTimeline.data ?? []).map((entry) => [
          entry.id,
          { id: entry.id, text: entry.text, chatId: entry.chatId, order: entry.order },
        ]),
      ),
    [storyTimeline.data],
  );
  const chatNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const chat of scopeTargets.data?.chats ?? []) names.set(chat.id, chatPlaceLabel(chat));
    return names;
  }, [scopeTargets.data?.chats]);

  const options = useMemo(
    () => ({ showSources, showArchived, hiddenFamilies }),
    [showSources, showArchived, hiddenFamilies],
  );
  const nodes = useMemo(() => timelineNodes(notes, options), [notes, options]);
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const counts = useMemo(() => {
    const family: FamilyCounts = new Map();
    for (const node of timelineNodes(notes, { showSources, showArchived })) {
      if (node.family === "source") continue;
      family.set(node.family, (family.get(node.family) ?? 0) + 1);
    }
    return {
      family,
      sources: notes.filter((note) => note.type === "source").length,
      archived: notes.filter((note) => note.status === "archived").length,
    };
  }, [notes, showSources, showArchived]);

  // Story order needs a memory in view that has a story date; without one the choice is off and says why.
  const hasStoryDates = useMemo(() => nodes.some((node) => positions.get(node.id)?.text), [nodes, positions]);
  // The hint waits for the answer, so it neither flashes while the dates load nor blames a failed request.
  const showOrderHint = storyTimeline.isSuccess && !hasStoryDates;
  const effectiveOrder: Order = order === "story" && hasStoryDates ? "story" : "added";
  const bands = useMemo(
    () => (effectiveOrder === "story" ? bandsByStory(nodes, positions) : bandsByAdded(nodes)),
    [effectiveOrder, nodes, positions],
  );
  const river = useMemo(() => layoutRiver(bands), [bands]);
  const phoneLayout = useMemo(() => layoutPhone(bands), [bands]);
  const canvas = useMemo(() => ({ width: size.w, height: size.h }), [size.w, size.h]);
  const bandById = useMemo(() => new Map(bands.map((band) => [band.id, band])), [bands]);

  useLayoutEffect(() => {
    if (!wrap || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = Math.round(wrap.clientWidth);
      const h = Math.round(wrap.clientHeight);
      if (w > 0 && h > 0) setSize((current) => (current.w === w && current.h === h ? current : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [wrap]);

  // Start on the first band whenever the memories shown or their order change, not on every refetch (that would undo a
  // pan).
  const shownKey = `${effectiveOrder}:${bands.map((band) => `${band.id}=${band.nodeIds.join(",")}`).join("|")}`;
  const riverRef = useRef(river);
  riverRef.current = river;
  const pickRef = useRef<string | null>(null);
  pickRef.current = pickId;
  // The zoom to keep when following a link turns a filter on, so that jump zooms no differently from any other.
  const revealZoom = useRef<number | null>(null);
  // The memories and the canvas the view was last fitted to.
  const fitted = useRef<{ shownKey: string; canvas: typeof canvas } | null>(null);
  // Before the frame is drawn: a new canvas can change the zoom, and the new zoom with the old place is a visible jump.
  useLayoutEffect(() => {
    const layout = riverRef.current;
    const start = initialView(layout, canvas);
    const keep = pickRef.current && layout.nodes.has(pickRef.current) ? pickRef.current : null;
    const previous = fitted.current?.shownKey === shownKey ? fitted.current.canvas : null;
    fitted.current = { shownKey, canvas };
    if (previous && previous !== canvas) {
      // Only the canvas changed, as when picking a memory opens its details: the place and the zoom stay, unless the
      // view was never moved. The picked memory stays in sight.
      setView((current) => {
        const untouched = initialView(layout, previous);
        if (!keep && current.k === untouched.k && current.x === untouched.x && current.y === untouched.y) return start;
        const resized = resizeView(current, layout, previous, canvas);
        if (!keep) return resized;
        const centred = centreOnNode(layout, keep, resized, canvas);
        const inSight = canvas.width === previous.width && resized.k <= current.k;
        return inSight ? clampView({ ...centred, x: resized.x }, layout, canvas) : centred;
      });
      return;
    }
    // A selected memory stays in sight when the bands change around it (a typed story date moves it to another band).
    const from = { ...start, k: revealZoom.current ?? start.k };
    revealZoom.current = null;
    setView(keep ? centreOnNode(layout, keep, from, canvas) : start);
  }, [shownKey, canvas]);
  useEffect(() => {
    if (pickId && !nodesById.has(pickId)) setPickId(null);
  }, [pickId, nodesById]);

  // The phone list's height changes when the sheet opens or resizes; the picked row is then kept in the part of the
  // list the sticky heading and the sheet leave free.
  useLayoutEffect(() => {
    if (!rowsEl) return;
    const measure = () => setRowsHeight(rowsEl.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(rowsEl);
    return () => observer.disconnect();
  }, [rowsEl]);
  useLayoutEffect(() => {
    const row = pickId ? phoneLayout.rows.get(pickId) : undefined;
    if (!rowsEl || !row) return;
    const above = row.top - PHONE.headingHeight;
    const below = row.top + row.height - rowsEl.clientHeight;
    if (above < rowsEl.scrollTop) rowsEl.scrollTop = above;
    else if (below > rowsEl.scrollTop) rowsEl.scrollTop = below;
  }, [pickId, rowsEl, rowsHeight, phoneLayout]);
  useEffect(() => {
    if (!pickId) {
      gripStart.current = null;
      setSheetDrag(null);
    }
  }, [pickId]);

  const shown = clampView(view, river, canvas);
  const range = zoomRange(river, canvas);

  const zoomAt = useCallback(
    (factor: number, anchor: GraphPoint = { x: size.w / 2, y: size.h / 2 }) =>
      setView((current) => zoomView(clampView(current, river, canvas), factor, anchor, river, canvas)),
    [river, canvas, size.w, size.h],
  );
  const panBy = useCallback(
    (dx: number, dy: number) => setView((current) => panView(clampView(current, river, canvas), dx, dy, river, canvas)),
    [river, canvas],
  );

  // The ends: the first band's left edge or the last band's right edge at the canvas edge, zoom unchanged. In story
  // order "Latest" stops where the "No story date" band begins, since that band is not a later date.
  const datedEnd = useMemo(() => {
    const last = river.bands[river.bands.length - 1];
    return effectiveOrder === "story" && river.bands.length > 1 && bands[bands.length - 1]?.kind === "undated"
      ? (last?.x ?? null)
      : null;
  }, [effectiveOrder, river, bands]);
  const goEdge = (edge: "start" | "end") =>
    setView((current) => {
      const base = clampView(current, river, canvas);
      return edge === "end" && datedEnd !== null
        ? clampView({ ...base, x: canvas.width - datedEnd * base.k }, river, canvas)
        : edgeView(base, river, canvas, edge);
    });

  // The overview strip: a press or drag on it puts that part of the timeline in the middle of the canvas. A press that
  // starts inside the frame keeps the frame under the pointer instead of jumping it to the middle.
  const stripTrack = useRef<HTMLDivElement | null>(null);
  const strip = useRef<{ offset: number } | null>(null);
  const stripFraction = (clientX: number) => {
    const rect = stripTrack.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
  };
  const stripTo = (fraction: number) => {
    // Read the grab offset now: the updater may run after the pointer is released.
    const target = fraction - (strip.current?.offset ?? 0);
    setView((current) => viewForOverviewFraction(target, clampView(current, river, canvas), river, canvas));
  };

  // React's wheel listener is passive. Ctrl or Cmd with the wheel zooms; a sideways wheel pans along time; a plain
  // up-and-down wheel is left to scroll the page.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const rect = svg.getBoundingClientRect();
        zoomAt(Math.exp(-event.deltaY * 0.0015), { x: event.clientX - rect.left, y: event.clientY - rect.top });
      } else if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        event.preventDefault();
        panBy(-event.deltaX, 0);
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomAt, panBy, wrap]);

  const screenPoint = (event: { clientX: number; clientY: number }): GraphPoint => {
    const rect = svgRef.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };

  const focusNode = (id: string) =>
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement | SVGElement>(`[data-ltm-timeline] [data-ltm-timeline-node="${CSS.escape(id)}"]`)
        ?.focus(),
    );

  const onRootKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as Element;
    // The story date editor answers its own Escape (and ignores it while saving), so it never closes the dock.
    if (event.key === "Escape" && target.closest("[data-ltm-story-date-editor]")) return;
    if (event.key === "Escape" && pickId) {
      event.stopPropagation();
      const was = pickId;
      setPickId(null);
      if (target.closest("[data-ltm-timeline-node], [data-ltm-timeline-details]")) focusNode(was);
      return;
    }
    const nodeEl = target.closest<SVGElement | HTMLElement>("[data-ltm-timeline-node]");
    if (nodeEl) {
      const id = nodeEl.getAttribute("data-ltm-timeline-node") ?? "";
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setPickId(id);
      } else if (!phone && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        const next = neighbourId(bands, id, event.key === "ArrowRight" ? 1 : -1);
        if (next) {
          setView((current) => centreOnNode(river, next, clampView(current, river, canvas), canvas));
          focusNode(next);
        }
      }
      return;
    }
    if (phone || target !== svgRef.current) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => panBy(KEY_PAN, 0),
      ArrowRight: () => panBy(-KEY_PAN, 0),
      ArrowUp: () => panBy(0, KEY_PAN),
      ArrowDown: () => panBy(0, -KEY_PAN),
      "+": () => zoomAt(ZOOM_STEP),
      "=": () => zoomAt(ZOOM_STEP),
      "-": () => zoomAt(1 / ZOOM_STEP),
    };
    const act = keys[event.key];
    if (act) {
      event.preventDefault();
      act();
    }
  };

  // Selects a memory and brings it to the middle of the canvas.
  const selectAndCentre = (id: string) => {
    setPickId(id);
    setView((current) => centreOnNode(river, id, clampView(current, river, canvas), canvas));
  };
  // Picking from the dock replaces what the dock shows (or disables the button just pressed), so focus moves to the
  // new title, where Escape still reaches the timeline.
  const selectFromDock = (id: string) => {
    selectAndCentre(id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("[data-ltm-timeline] [data-ltm-timeline-selected]")?.focus(),
    );
  };
  // With a search active, the matches the timeline shows in timeline order; the stepper selects and centres each.
  const matches = useMemo(
    () => (matchIds ? timelineOrder(bands).filter((id) => matchIds.has(id)) : []),
    [bands, matchIds],
  );
  const matchAt = pickId ? matches.indexOf(pickId) : -1;
  const stepMatch = (direction: 1 | -1) => {
    if (matches.length === 0) return;
    let at = matchAt + direction;
    if (matchAt < 0) {
      // From a memory that is not a match, step from its place in the order; with no pick, from before the first.
      const order = timelineOrder(bands);
      const before = order.slice(0, Math.max(order.indexOf(pickId ?? ""), 0)).filter((id) => matchIds?.has(id)).length;
      at = direction === 1 ? before : before - 1;
    }
    selectAndCentre(matches[(at + matches.length) % matches.length]!);
  };

  const toggleFamily = (family: GraphFamily) =>
    setHiddenFamilies((current) => {
      const next = new Set(current);
      if (!next.delete(family)) next.add(family);
      return next;
    });

  // A linked memory is selected here. When filters hide it, each chip or toggle hiding it is turned on first. One
  // that is not among the view's memories (another branch) opens in the editor.
  const openLinked = (id: string) => {
    if (!river.nodes.has(id)) {
      const note = notesById.get(id);
      if (!note) return onOpenInEditor(id);
      const sourceOff = note.type === "source" && !showSources;
      const familyOff = note.type !== "source" && hiddenFamilies.has(NODE_FAMILY[note.type]) && NODE_FAMILY[note.type];
      const archivedOff = note.status === "archived" && !showArchived;
      if (sourceOff) setShowSources(true);
      if (familyOff) toggleFamily(familyOff);
      if (archivedOff) setShowArchived(true);
      // Only a filter change redraws the bands, which is when the zoom is read.
      if (sourceOff || familyOff || archivedOff) revealZoom.current = shown.k;
    }
    selectFromDock(id);
  };

  // The links of the picked memory only: the Graph's edges, kept to those with the pick on one end.
  const pickedEdges = useMemo(() => {
    if (!pickId) return [];
    return buildGraph(notes, options).edges.filter(
      (edge) =>
        (edge.source === pickId || edge.target === pickId) &&
        river.nodes.has(edge.source) &&
        river.nodes.has(edge.target),
    );
  }, [pickId, notes, options, river]);

  const discAt = (id: string): GraphPoint | null => {
    const node = river.nodes.get(id);
    return node ? { x: node.box.x + DISC_X, y: node.y } : null;
  };

  const plural = (count: number, one: string, other: string) =>
    localizeUi(selectLtmPluralForm(locale, count) === "one" ? one : other, { count });
  const bandName = (band: { kind: string; label: string } | undefined) =>
    !band ? "" : band.kind === "undated" ? localizeUi("ui.longTermMemory.memorygraph.noStoryDate") : band.label;
  const viewWindow = overviewWindow(shown, river, canvas);
  const windowMiddle = (viewWindow.start + viewWindow.end) / 2;
  const middleBand = bandAtFraction(river, windowMiddle);
  // The strip's bands and ticks depend on the memories and the pick, not on the pan, so a pan does not rebuild them.
  const stripMarks = useMemo(() => {
    const width = river.width || 1;
    const percent = (value: number) => `${(value / width) * 100}%`;
    return (
      <>
        {river.bands.map((placed, index) => {
          const band = bandById.get(placed.id);
          return (
            <span
              key={placed.id}
              data-ltm-timeline-strip-band
              data-first={index === 0 ? "" : undefined}
              data-undated={band?.kind === "undated" ? "" : undefined}
              style={{ left: percent(placed.x), width: percent(placed.width) }}
            >
              {band?.kind === "undated" ? localizeUi("ui.longTermMemory.memorygraph.noStoryDate") : band?.label}
            </span>
          );
        })}
        {nodes.map((node) => {
          const placedNode = river.nodes.get(node.id);
          return placedNode ? (
            <span
              key={node.id}
              data-ltm-timeline-strip-tick={node.id}
              data-dim={matchIds && !matchIds.has(node.id) ? "" : undefined}
              data-on={pickId === node.id ? "" : undefined}
              style={{ left: percent(placedNode.x), background: familyColour(node.family) }}
            />
          ) : null;
        })}
      </>
    );
  }, [river, bandById, nodes, matchIds, pickId, localizeUi]);
  const endLabels =
    effectiveOrder === "story"
      ? (["ui.longTermMemory.memorygraph.timelineStart", "ui.longTermMemory.memorygraph.timelineLatest"] as const)
      : (["ui.longTermMemory.memorygraph.timelineOldest", "ui.longTermMemory.memorygraph.timelineNewest"] as const);
  const visible = visibleBands(river, shown, canvas, DRAW_MARGIN);
  const top = -river.height / 2;
  const pickedNote = pickId ? notesById.get(pickId) : undefined;
  const pickedNode = pickId ? nodesById.get(pickId) : undefined;
  const empty = nodes.length === 0;
  const lookupById = useMemo(() => new Map(lookupNotes.map((note) => [note.id, note])), [lookupNotes]);
  const previousId = pickId ? neighbourId(bands, pickId, -1) : null;
  const nextId = pickId ? neighbourId(bands, pickId, 1) : null;
  const pickedExcerpt = pickedNote
    ? (Object.values(pickedNote.sections)
        .map((section) => section.text.trim())
        .find(Boolean) ?? "")
    : "";

  // The memory's details, shown in the dock under the canvas and, on the phone, in the bottom sheet.
  const detailsBody =
    pickedNote && pickedNode ? (
      <>
        <section>
          <h3 tabIndex={-1} data-ltm-timeline-selected aria-live="polite">
            {titleOf(pickedNote)}
          </h3>
          <div className="flex flex-wrap gap-1" data-ltm-timeline-details-chips>
            <Chip tone="neutral" className="inline-flex items-center gap-1 text-xs">
              {kindIcon(pickedNote)}
              {typeLabel(pickedNote.type)}
            </Chip>
            {pickedNote.status !== "active" ? (
              <Chip tone="neutral" className="text-xs">
                {localizedLabel(pickedNote.status, localizeUi, labelKeys.status)}
              </Chip>
            ) : null}
            {pickedNote.type !== "source" ? (
              <Chip tone="neutral" className="text-xs">
                {localizedLabel(pickedNode.importance, localizeUi, labelKeys.importance)}
              </Chip>
            ) : null}
            {recalledOn && recalledIds.has(pickedNote.id) ? (
              <Chip tone="neutral" className="text-xs">
                {localizeUi("ui.longTermMemory.memorygraph.recalled")}
              </Chip>
            ) : null}
          </div>
          {pickedExcerpt ? (
            <p data-ltm-timeline-details-text>
              {pickedExcerpt.length > 600 ? `${pickedExcerpt.slice(0, 600).trimEnd()}…` : pickedExcerpt}
            </p>
          ) : null}
          <p data-ltm-timeline-details-meta data-ltm-timeline-added>
            {localizeUi("ui.longTermMemory.memorygraph.timelineAdded", {
              when: new Date(pickedNote.createdAt).toLocaleString(locale),
            })}
          </p>
          <div className="text-sm" data-ltm-timeline-story-date>
            <StoryDateLine key={pickedNote.id} noteId={pickedNote.id} vaultBusy={busy} onSaved={onStoryDateSaved} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              chip
              disabled={!previousId}
              onClick={() => previousId && selectFromDock(previousId)}
              data-ltm-timeline-previous
            >
              <ChevronLeft aria-hidden="true" size={12} />
              {localizeUi("ui.longTermMemory.memorygraph.timelinePrevious")}
            </Button>
            <Button chip disabled={!nextId} onClick={() => nextId && selectFromDock(nextId)} data-ltm-timeline-next>
              {localizeUi("ui.longTermMemory.memorygraph.timelineNext")}
              <ChevronRight aria-hidden="true" size={12} />
            </Button>
            <Button chip onClick={() => onOpenInEditor(pickedNote.id)} data-ltm-timeline-open-editor>
              <ExternalLink aria-hidden="true" size={12} />
              {localizeUi("ui.longTermMemory.memorygraph.openInEditor")}
            </Button>
          </div>
        </section>
        <section data-ltm-timeline-links>
          <LinkedMemories
            outgoing={pickedNote.links.filter((link) => link.relation !== "extracted_from")}
            extractedFrom={pickedNote.links.filter((link) => link.relation === "extracted_from")}
            incoming={lookupNotes.filter((note) => note.links.some((link) => link.target === pickedNote.id))}
            notesById={lookupById}
            memoryLabel={memoryLabel}
            relationLabel={relationLabel}
            onOpen={openLinked}
            rows={{
              selfId: pickedNote.id,
              limit: DETAIL_LINK_ROWS,
              icon: kindIcon,
              onMore: () => onOpenLinks(pickedNote.id),
            }}
          />
        </section>
      </>
    ) : null;

  return (
    <div className="grid min-w-0 gap-3" data-ltm-timeline onKeyDown={onRootKeyDown}>
      <style>{NODE_STYLE + TIMELINE_STYLE}</style>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineFilters")}
        data-ltm-timeline-filters
      >
        <label className="flex items-center gap-2 text-xs font-medium" data-ltm-timeline-order>
          <span className="text-[var(--muted-foreground)]">{localizeUi("ui.longTermMemory.memorygraph.order")}</span>
          <Select<Order>
            label={localizeUi("ui.longTermMemory.memorygraph.order")}
            className={compactInputClass}
            fitLongestOption
            value={effectiveOrder}
            onChange={setOrder}
            aria-describedby={showOrderHint ? "ltm-timeline-order-hint" : undefined}
            options={[
              { value: "added", label: localizeUi("ui.longTermMemory.memorygraph.orderAdded") },
              {
                value: "story",
                label: localizeUi("ui.longTermMemory.memorygraph.orderStory"),
                // Off until a memory in view has a story date, with the reason as its second line.
                ...(hasStoryDates
                  ? {}
                  : {
                      disabledReason: localizeUi(
                        storyTimeline.isSuccess
                          ? "ui.longTermMemory.memorygraph.orderStoryHint"
                          : storyTimeline.isError
                            ? "ui.longTermMemory.memoryvault.storyDateLoadFailed"
                            : "ui.longTermMemory.memorygraph.orderStoryLoading",
                      ),
                    }),
              },
            ]}
          />
        </label>
        <span aria-hidden="true" data-ltm-timeline-divider />
        <FamilyFilterChips hidden={hiddenFamilies} counts={counts.family} onToggle={toggleFamily} />
        <span aria-hidden="true" data-ltm-timeline-divider />
        <Button
          chip
          className="whitespace-nowrap"
          aria-pressed={showSources}
          onClick={() => setShowSources((value) => !value)}
          data-ltm-graph-sources
        >
          {localizeUi("ui.longTermMemory.memorygraph.sources")}
          <span data-ltm-timeline-count>{counts.sources}</span>
        </Button>
        <Button
          chip
          className="whitespace-nowrap"
          aria-pressed={showArchived}
          onClick={() => setShowArchived((value) => !value)}
          data-ltm-graph-archived
        >
          <Archive aria-hidden="true" size={14} />
          {localizeUi("ui.longTermMemory.memorygraph.archived")}
          <span data-ltm-timeline-count>{counts.archived}</span>
        </Button>
        <Button
          chip
          className="whitespace-nowrap"
          {...lockedActionProps(!recalledReady)}
          aria-pressed={recalledOn}
          title={
            !chatId
              ? localizeUi("ui.longTermMemory.memorygraph.recalledHint")
              : lastInjection.isError
                ? localizeUi("ui.longTermMemory.lastinjectionsummary.lastInjectionUnavailable")
                : undefined
          }
          onClick={() => {
            if (recalledReady) setShowRecalled((value) => !value);
          }}
          data-ltm-graph-recalled
        >
          <span aria-hidden="true" data-ltm-timeline-ring-mark />
          {localizeUi("ui.longTermMemory.memorygraph.recalled")}
        </Button>
        <div
          // The role and name stay: changing them can rebuild the live region below for a screen reader.
          role="group"
          aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineMatches")}
          data-ltm-timeline-match-region
          data-ltm-timeline-matches={matchIds ? "" : undefined}
        >
          {matchIds ? (
            <Button
              chip
              icon
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelinePreviousMatch")}
              title={localizeUi("ui.longTermMemory.memorygraph.timelinePreviousMatch")}
              disabled={matches.length === 0}
              onClick={() => stepMatch(-1)}
              data-ltm-timeline-match-previous
            >
              <ChevronLeft aria-hidden="true" size={14} />
            </Button>
          ) : null}
          {/* Mounted before the first search: a live region added together with its text is not announced. */}
          <span aria-live="polite" data-ltm-timeline-match-count>
            {!matchIds
              ? ""
              : matches.length === 0
                ? localizeUi("ui.longTermMemory.memorygraph.timelineNoMatches")
                : matchAt >= 0
                  ? localizeUi("ui.longTermMemory.memorygraph.timelineMatchAt", {
                      at: matchAt + 1,
                      count: matches.length,
                    })
                  : plural(
                      matches.length,
                      "ui.longTermMemory.memorygraph.timelineMatchesOne",
                      "ui.longTermMemory.memorygraph.timelineMatchesOther",
                    )}
          </span>
          {matchIds ? (
            <Button
              chip
              icon
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineNextMatch")}
              title={localizeUi("ui.longTermMemory.memorygraph.timelineNextMatch")}
              disabled={matches.length === 0}
              onClick={() => stepMatch(1)}
              data-ltm-timeline-match-next
            >
              <ChevronRight aria-hidden="true" size={14} />
            </Button>
          ) : null}
        </div>
      </div>
      {showOrderHint ? (
        <p id="ltm-timeline-order-hint" data-ltm-timeline-hint data-ltm-timeline-order-hint>
          {localizeUi("ui.longTermMemory.memorygraph.orderStoryHint")}
        </p>
      ) : null}
      {storyTimeline.isError && !storyTimeline.data ? (
        <p role="alert" data-ltm-timeline-hint data-ltm-timeline-order-error>
          {localizeUi("ui.longTermMemory.memoryvault.storyDateLoadFailed")}{" "}
          <Button chip onClick={() => void storyTimeline.refetch()}>
            {localizeUi("ui.longTermMemory.activityview.retry")}
          </Button>
        </p>
      ) : null}

      {empty ? (
        <p className="py-8 text-center text-sm text-[var(--muted-foreground)]" data-ltm-timeline-empty>
          {localizeUi("ui.longTermMemory.memorygraph.emptyFiltered")}
        </p>
      ) : phone ? (
        <div data-ltm-timeline-phone>
          <div data-ltm-timeline-phone-list>
            <div
              ref={setRowsEl}
              role="group"
              tabIndex={0}
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineList")}
              data-ltm-timeline-rows
              // Tapping off a memory closes the sheet; a scroll or a swipe is not a click.
              onClick={(event) => {
                if (!(event.target as Element).closest("[data-ltm-timeline-node], [data-ltm-timeline-find-dates]"))
                  setPickId(null);
              }}
            >
              {bands.map((band) => (
                <section
                  key={band.id}
                  data-ltm-timeline-phone-band={band.id}
                  data-undated={band.kind === "undated" ? "" : undefined}
                >
                  {band.chatStart ? (
                    <div data-ltm-timeline-phone-chat>
                      {(band.chatId ? chatNames.get(band.chatId) : undefined) ??
                        localizeUi("ui.longTermMemory.memorygraph.unknownChat")}
                    </div>
                  ) : null}
                  <div data-ltm-timeline-phone-heading>
                    <span>{bandName(band)}</span>
                    <span data-ltm-timeline-count>{band.nodeIds.length}</span>
                    {band.kind === "undated" ? (
                      <button type="button" data-ltm-timeline-find-dates onClick={onFindStoryDates}>
                        {localizeUi("ui.longTermMemory.storyDates.title")}
                      </button>
                    ) : null}
                  </div>
                  {band.nodeIds.map((id) => {
                    const node = nodesById.get(id);
                    if (!node) return null;
                    const note = notesById.get(id);
                    const title = titleOf(note);
                    const recalled = recalledOn && recalledIds.has(id);
                    const picked = pickId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={picked}
                        aria-label={localizeUi(
                          recalled
                            ? "ui.longTermMemory.memorygraph.nodeLabelRecalled"
                            : "ui.longTermMemory.memorygraph.nodeLabel",
                          { title, type: typeLabel(node.type) },
                        )}
                        data-ltm-timeline-node={id}
                        data-ltm-timeline-phone-row
                        data-ltm-graph-used={recalled || undefined}
                        style={{ opacity: matchIds && !matchIds.has(id) ? 0.28 : 1 }}
                        onClick={() => setPickId(id)}
                      >
                        <svg width={52} height={52} viewBox="-26 -26 52 52" aria-hidden="true">
                          <MemoryNodeDisc
                            node={node}
                            conflict={note?.conflicts?.some((conflict) => conflict.resolution === "pending") ?? false}
                            recalled={recalled}
                            ringed={picked}
                            keyed={false}
                          />
                        </svg>
                        <span data-ltm-timeline-title>{title}</span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
            <PhoneScrubber
              scroller={rowsEl}
              layout={phoneLayout}
              nameAt={(index) => (index === null ? "" : bandName(bands[index]))}
              label={localizeUi("ui.longTermMemory.memorygraph.timelineScrubber")}
            />
          </div>
          {pickedNote && pickedNode ? (
            <div
              data-ltm-timeline-details
              data-ltm-timeline-sheet
              role="region"
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineDetails")}
              style={sheetDrag === null ? undefined : { transform: `translateY(${sheetDrag}px)`, transition: "none" }}
            >
              <div data-ltm-timeline-sheet-head>
                <div
                  data-ltm-timeline-sheet-grip
                  onPointerDown={(event) => {
                    if (event.pointerType === "mouse" && event.button !== 0) return;
                    gripStart.current = event.clientY;
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                    setSheetDrag(0);
                  }}
                  onPointerMove={(event) => {
                    if (gripStart.current !== null) setSheetDrag(Math.max(0, event.clientY - gripStart.current));
                  }}
                  onPointerUp={(event) => {
                    const dragged = gripStart.current === null ? 0 : event.clientY - gripStart.current;
                    gripStart.current = null;
                    setSheetDrag(null);
                    if (dragged > SWIPE_CLOSE) setPickId(null);
                  }}
                  onPointerCancel={() => {
                    gripStart.current = null;
                    setSheetDrag(null);
                  }}
                  onLostPointerCapture={() => {
                    gripStart.current = null;
                    setSheetDrag(null);
                  }}
                >
                  <span aria-hidden="true" />
                </div>
                <Button
                  chip
                  onClick={() => {
                    const was = pickId;
                    setPickId(null);
                    if (was) focusNode(was);
                  }}
                  data-ltm-timeline-sheet-close
                >
                  <X aria-hidden="true" size={14} />
                  {localizeUi("ui.longTermMemory.memorygraph.closeCard")}
                </Button>
              </div>
              {detailsBody}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div ref={setWrap} data-ltm-timeline-canvas data-picked={pickedNote ? "" : undefined}>
            <svg
              ref={svgRef}
              width={size.w}
              height={size.h}
              viewBox={`0 0 ${size.w} ${size.h}`}
              role="group"
              tabIndex={0}
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineCanvas")}
              style={{
                display: "block",
                touchAction: "none",
                cursor: press.current.moved && pointers.current.size ? "grabbing" : "grab",
              }}
              onPointerDown={(event) => {
                if (event.pointerType === "mouse" && event.button !== 0) return;
                const point = screenPoint(event);
                pointers.current.set(event.pointerId, point);
                if (pointers.current.size === 1) press.current = { start: point, moved: false };
                else press.current.moved = true;
              }}
              onPointerMove={(event) => {
                const last = pointers.current.get(event.pointerId);
                if (!last) return;
                const point = screenPoint(event);
                if (pointers.current.size === 1) {
                  if (!press.current.moved) {
                    const start = press.current.start;
                    if (Math.hypot(point.x - start.x, point.y - start.y) < TAP_SLOP) return;
                    press.current.moved = true;
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                  }
                  pointers.current.set(event.pointerId, point);
                  panBy(point.x - last.x, point.y - last.y);
                  return;
                }
                const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
                pointers.current.set(event.pointerId, point);
                if (other && pointers.current.size === 2)
                  setView((current) =>
                    pinchTimelineView(clampView(current, river, canvas), [last, other], [point, other], river, canvas),
                  );
              }}
              onPointerUp={(event) => pointers.current.delete(event.pointerId)}
              onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
              // A press that panned or pinched is not a click on what it started on.
              onClickCapture={(event) => {
                if (press.current.moved) event.stopPropagation();
              }}
              onClick={(event) => {
                if ((event.target as Element).closest("[data-ltm-timeline-node], [data-ltm-timeline-find-dates]"))
                  return;
                setPickId(null);
              }}
            >
              <g transform={`translate(${shown.x} ${shown.y}) scale(${shown.k})`}>
                {visible.map((placed) => {
                  const band = bandById.get(placed.id);
                  if (!band) return null;
                  const undated = band.kind === "undated";
                  const label =
                    band.kind === "undated" ? localizeUi("ui.longTermMemory.memorygraph.noStoryDate") : band.label;
                  return (
                    <g key={band.id} data-ltm-timeline-band-group={band.id}>
                      <rect
                        data-ltm-timeline-band
                        data-alt={placed.index % 2 ? "" : undefined}
                        data-undated={undated ? "" : undefined}
                        x={placed.x + 3}
                        y={top}
                        width={placed.width - 6}
                        height={river.height}
                        rx={10}
                      />
                      {band.chatStart ? (
                        <text data-ltm-timeline-chat x={placed.x + 12} y={-24}>
                          {(band.chatId ? chatNames.get(band.chatId) : undefined) ??
                            localizeUi("ui.longTermMemory.memorygraph.unknownChat")}
                        </text>
                      ) : null}
                      <text data-ltm-timeline-heading x={placed.x + 12} y={-11}>
                        {label}
                        <tspan dx={6} fontWeight={400} opacity={0.7}>
                          {band.nodeIds.length}
                        </tspan>
                      </text>
                      {undated ? (
                        <g
                          data-ltm-timeline-find-dates
                          role="button"
                          tabIndex={0}
                          transform={`translate(${placed.x + 12} 8)`}
                          onClick={onFindStoryDates}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              event.stopPropagation();
                              onFindStoryDates();
                            }
                          }}
                        >
                          <rect width={Math.min(placed.width - 24, 112)} height={18} rx={9} />
                          <text x={9} y={12}>
                            {localizeUi("ui.longTermMemory.storyDates.title")}
                          </text>
                        </g>
                      ) : null}
                    </g>
                  );
                })}
                <line data-ltm-timeline-axis x1={0} x2={river.width} y1={0} y2={0} />
                {visible.flatMap((placed) =>
                  (bandById.get(placed.id)?.nodeIds ?? []).map((id) => {
                    const point = discAt(id);
                    return point ? (
                      <line key={id} data-ltm-timeline-stem x1={point.x} x2={point.x} y1={0} y2={point.y} />
                    ) : null;
                  }),
                )}
                {pickedEdges.map((edge) => {
                  const from = discAt(edge.source);
                  const to = discAt(edge.target);
                  if (!from || !to) return null;
                  const lift = Math.min(Math.abs(from.x - to.x) * 0.12, 46);
                  return (
                    <path
                      key={`${edge.source}>${edge.target}`}
                      data-ltm-timeline-edge
                      d={`M${from.x} ${from.y} Q${(from.x + to.x) / 2} ${(from.y + to.y) / 2 - lift} ${to.x} ${to.y}`}
                    />
                  );
                })}
                {visible.flatMap((placed) =>
                  (bandById.get(placed.id)?.nodeIds ?? []).map((id) => {
                    const placedNode = river.nodes.get(id);
                    const node = nodesById.get(id);
                    if (!placedNode || !node) return null;
                    const note = notesById.get(id);
                    const title = titleOf(note);
                    const recalled = recalledOn && recalledIds.has(id);
                    const picked = pickId === id;
                    const { box } = placedNode;
                    return (
                      <g
                        key={id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={picked}
                        aria-label={localizeUi(
                          recalled
                            ? "ui.longTermMemory.memorygraph.nodeLabelRecalled"
                            : "ui.longTermMemory.memorygraph.nodeLabel",
                          { title, type: typeLabel(node.type) },
                        )}
                        data-ltm-timeline-node={id}
                        data-ltm-graph-used={recalled || undefined}
                        transform={`translate(${box.x} ${box.y})`}
                        opacity={matchIds && !matchIds.has(id) ? 0.28 : 1}
                        onClick={() => setPickId(id)}
                        onFocus={(event) => {
                          // A memory reached with Tab is brought into view.
                          if (!event.currentTarget.matches(":focus-visible")) return;
                          const screenX = shown.x + placedNode.x * shown.k;
                          const screenTop = shown.y + box.y * shown.k;
                          const clippedY = screenTop < -1 || screenTop + box.height * shown.k > size.h + 1;
                          if (screenX < 60 || screenX > size.w - 60 || clippedY)
                            setView((current) => centreOnNode(river, id, clampView(current, river, canvas), canvas));
                        }}
                      >
                        <rect data-ltm-timeline-box width={box.width} height={box.height} rx={8} />
                        <g transform={`translate(${DISC_X} ${box.height / 2})`}>
                          <MemoryNodeDisc
                            node={node}
                            conflict={note?.conflicts?.some((conflict) => conflict.resolution === "pending") ?? false}
                            recalled={recalled}
                            ringed={picked}
                            keyed={false}
                          />
                        </g>
                        <foreignObject x={TITLE_X} y={0} width={box.width - TITLE_X - 4} height={box.height}>
                          <div
                            style={{ display: "flex", alignItems: "center", height: "100%" }}
                            // @ts-expect-error `xmlns` is not a typed div attribute, but a foreignObject's HTML needs it.
                            xmlns="http://www.w3.org/1999/xhtml"
                          >
                            <span data-ltm-timeline-title>{title}</span>
                          </div>
                        </foreignObject>
                      </g>
                    );
                  }),
                )}
              </g>
            </svg>
            <div data-ltm-timeline-zoom>
              <Button
                icon
                aria-label={localizeUi("ui.longTermMemory.memorygraph.zoomIn")}
                title={localizeUi("ui.longTermMemory.memorygraph.zoomIn")}
                disabled={shown.k >= range.max - 0.001}
                onClick={() => zoomAt(ZOOM_STEP)}
                data-ltm-timeline-zoom-in
              >
                <Plus aria-hidden="true" size={14} />
              </Button>
              <Button
                icon
                aria-label={localizeUi("ui.longTermMemory.memorygraph.zoomOut")}
                title={localizeUi("ui.longTermMemory.memorygraph.zoomOut")}
                disabled={shown.k <= range.min + 0.001}
                onClick={() => zoomAt(1 / ZOOM_STEP)}
                data-ltm-timeline-zoom-out
              >
                <Minus aria-hidden="true" size={14} />
              </Button>
            </div>
          </div>
          <div data-ltm-timeline-jump>
            <Button chip aria-label={localizeUi(endLabels[0])} onClick={() => goEdge("start")} data-ltm-timeline-first>
              <ChevronsLeft aria-hidden="true" size={14} />
              <span data-ltm-timeline-end-label>{localizeUi(endLabels[0])}</span>
            </Button>
            <div
              data-ltm-timeline-strip
              role="slider"
              tabIndex={0}
              aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineOverview")}
              aria-orientation="horizontal"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(windowMiddle * 100)}
              aria-valuetext={bandName(middleBand ? bandById.get(middleBand.id) : undefined)}
              onPointerDown={(event) => {
                if (event.pointerType === "mouse" && event.button !== 0) return;
                const fraction = stripFraction(event.clientX);
                const inside = fraction >= viewWindow.start && fraction <= viewWindow.end;
                strip.current = { offset: inside ? fraction - windowMiddle : 0 };
                event.currentTarget.setPointerCapture?.(event.pointerId);
                stripTo(fraction);
              }}
              onPointerMove={(event) => {
                if (strip.current) stripTo(stripFraction(event.clientX));
              }}
              onPointerUp={() => {
                strip.current = null;
              }}
              onPointerCancel={() => {
                strip.current = null;
              }}
              onLostPointerCapture={() => {
                strip.current = null;
              }}
              onKeyDown={(event) => {
                const act: Record<string, () => void> = {
                  ArrowLeft: () => panBy(canvas.width / 4, 0),
                  ArrowRight: () => panBy(-canvas.width / 4, 0),
                  ArrowDown: () => panBy(canvas.width / 4, 0),
                  ArrowUp: () => panBy(-canvas.width / 4, 0),
                  PageDown: () => panBy(canvas.width, 0),
                  PageUp: () => panBy(-canvas.width, 0),
                  Home: () => goEdge("start"),
                  End: () => goEdge("end"),
                };
                const run = act[event.key];
                if (run) {
                  event.preventDefault();
                  run();
                }
              }}
            >
              <div ref={stripTrack} data-ltm-timeline-strip-track>
                {stripMarks}
                <span
                  aria-hidden="true"
                  data-ltm-timeline-strip-window
                  style={{ left: `${viewWindow.start * 100}%`, width: `${(viewWindow.end - viewWindow.start) * 100}%` }}
                />
              </div>
            </div>
            <Button chip aria-label={localizeUi(endLabels[1])} onClick={() => goEdge("end")} data-ltm-timeline-last>
              <span data-ltm-timeline-end-label>{localizeUi(endLabels[1])}</span>
              <ChevronsRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </>
      )}
      {pickedNote && pickedNode && !phone ? (
        <div
          data-ltm-timeline-details
          role="region"
          aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineDetails")}
        >
          {detailsBody}
        </div>
      ) : null}
      <p data-ltm-timeline-hint>
        {plural(
          nodes.length,
          "ui.longTermMemory.memorygraph.memoriesCountOne",
          "ui.longTermMemory.memorygraph.memoriesCountOther",
        )}
        {" · "}
        {localizeUi(
          phone ? "ui.longTermMemory.memorygraph.timelinePhoneHint" : "ui.longTermMemory.memorygraph.timelineHint",
        )}
      </p>
    </div>
  );
}
