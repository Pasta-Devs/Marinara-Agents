import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, Minus, Plus } from "lucide-react";
import type { LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { lastInjectionQueryOptions, scopeTargetsQueryOptions, storyTimelineQueryOptions } from "../api";
import { lastInjectionNoteIds } from "../LastInjectionSummary";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { Button, compactInputClass, lockedActionProps } from "../shared-controls";
import { buildGraph, subjectPeopleLinker, type GraphFamily, type GraphPoint, type GraphView } from "./graph-layout";
import { FamilyFilterChips, MemoryNodeDisc } from "./memory-node";
import {
  bandsByAdded,
  bandsByStory,
  centreOnNode,
  clampView,
  initialView,
  layoutRiver,
  neighbourId,
  panView,
  pinchTimelineView,
  timelineNodes,
  visibleBands,
  zoomRange,
  zoomView,
  type StoryPosition,
} from "./timeline-layout";

/** A press that moves less than this many pixels is a click, not a pan. */
const TAP_SLOP = 8;
/** Bands this many screen pixels outside the canvas are still drawn, so a pan never shows a blank edge. */
const DRAW_MARGIN = 240;
const KEY_PAN = 60;
const ZOOM_STEP = 1.25;
/** Where a title box puts its disc: a fixed distance from the box's inner edge, the same at every importance. */
const DISC_X = 24;
const TITLE_X = 50;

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
  height: clamp(26rem, 62vh, 40rem);
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background-color: var(--ltm-graph-canvas);
}
[data-ltm-timeline-canvas] svg:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
[data-ltm-timeline-order] {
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
[data-ltm-timeline-selected] {
  position: absolute;
  bottom: 0.6rem;
  left: 50%;
  z-index: 1;
  max-width: calc(100% - 1.2rem);
  padding: 0.375rem 0.875rem;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--card);
  box-shadow: var(--ltm-graph-overlay-shadow);
  font-size: 0.8125rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
  transform: translateX(-50%);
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
  /** Opens the Find story dates dialog. */
  onFindStoryDates: () => void;
};

type Order = "added" | "story";

export function MemoryTimeline({
  chatId,
  notes: storedNotes,
  lookupNotes,
  matchIds,
  titleOf,
  typeLabel,
  onFindStoryDates,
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

  const withPeople = useMemo(() => subjectPeopleLinker(lookupNotes), [lookupNotes]);
  const notes = useMemo(() => storedNotes.map(withPeople), [storedNotes, withPeople]);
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
    for (const chat of scopeTargets.data?.chats ?? []) {
      const name = chat.chatName?.trim();
      names.set(chat.id, chat.groupId && name ? `${name} - ${chat.label}` : chat.label);
    }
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

  // Start zoomed out on the first band whenever the memories shown, their order or the canvas change, not on every
  // refetch (that would undo a pan).
  const shownKey = `${effectiveOrder}:${bands.map((band) => `${band.id}=${band.nodeIds.join(",")}`).join("|")}`;
  const riverRef = useRef(river);
  riverRef.current = river;
  useEffect(() => setView(initialView(riverRef.current, canvas)), [shownKey, canvas]);
  useEffect(() => {
    if (pickId && !nodesById.has(pickId)) setPickId(null);
  }, [pickId, nodesById]);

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
      svgRef.current?.querySelector<SVGElement>(`[data-ltm-timeline-node="${CSS.escape(id)}"]`)?.focus(),
    );

  const onRootKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as Element;
    if (event.key === "Escape" && pickId) {
      event.stopPropagation();
      const was = pickId;
      setPickId(null);
      if (target.closest("[data-ltm-timeline-node]")) focusNode(was);
      return;
    }
    const nodeEl = target.closest<SVGElement>("[data-ltm-timeline-node]");
    if (nodeEl) {
      const id = nodeEl.getAttribute("data-ltm-timeline-node") ?? "";
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setPickId(id);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = neighbourId(bands, id, event.key === "ArrowRight" ? 1 : -1);
        if (next) {
          setView((current) => centreOnNode(river, next, clampView(current, river, canvas), canvas));
          focusNode(next);
        }
      }
      return;
    }
    if (target !== svgRef.current) return;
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

  const toggleFamily = (family: GraphFamily) =>
    setHiddenFamilies((current) => {
      const next = new Set(current);
      if (!next.delete(family)) next.add(family);
      return next;
    });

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
  const visible = visibleBands(river, shown, canvas, DRAW_MARGIN);
  const top = -river.height / 2;
  const pickedNote = pickId ? notesById.get(pickId) : undefined;
  const empty = nodes.length === 0;

  return (
    <div className="grid min-w-0 gap-3" data-ltm-timeline onKeyDown={onRootKeyDown}>
      <style>{TIMELINE_STYLE}</style>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={localizeUi("ui.longTermMemory.memorygraph.timelineFilters")}
        data-ltm-timeline-filters
      >
        <label className="flex items-center gap-2 text-xs font-medium">
          <span className="text-[var(--muted-foreground)]">{localizeUi("ui.longTermMemory.memorygraph.order")}</span>
          <select
            className={compactInputClass}
            value={effectiveOrder}
            onChange={(event) => setOrder(event.target.value as Order)}
            aria-describedby={showOrderHint ? "ltm-timeline-order-hint" : undefined}
            data-ltm-timeline-order
          >
            <option value="added">{localizeUi("ui.longTermMemory.memorygraph.orderAdded")}</option>
            <option value="story" disabled={!hasStoryDates}>
              {localizeUi("ui.longTermMemory.memorygraph.orderStory")}
            </option>
          </select>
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
      </div>
      {showOrderHint ? (
        <p id="ltm-timeline-order-hint" data-ltm-timeline-hint data-ltm-timeline-order-hint>
          {localizeUi("ui.longTermMemory.memorygraph.orderStoryHint")}
        </p>
      ) : null}

      {empty ? (
        <p className="py-8 text-center text-sm text-[var(--muted-foreground)]" data-ltm-timeline-empty>
          {localizeUi("ui.longTermMemory.memorygraph.emptyFiltered")}
        </p>
      ) : (
        <div ref={setWrap} data-ltm-timeline-canvas>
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
              if ((event.target as Element).closest("[data-ltm-timeline-node], [data-ltm-timeline-find-dates]")) return;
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
                        if (screenX < 60 || screenX > size.w - 60)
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
          {pickId ? (
            <div data-ltm-timeline-selected aria-live="polite">
              {titleOf(pickedNote)}
            </div>
          ) : null}
        </div>
      )}
      <p data-ltm-timeline-hint>
        {plural(
          nodes.length,
          "ui.longTermMemory.memorygraph.memoriesCountOne",
          "ui.longTermMemory.memorygraph.memoriesCountOther",
        )}
        {" · "}
        {localizeUi("ui.longTermMemory.memorygraph.timelineHint")}
      </p>
    </div>
  );
}
