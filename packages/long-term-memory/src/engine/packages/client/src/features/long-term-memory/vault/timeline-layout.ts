import type {
  LtmScope,
  LtmStoryTimelineEntry,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { getLtmScopeChatIds } from "../../../../../shared/src/features/agents/long-term-memory/scope.js";
import {
  buildGraph,
  pinchView,
  type GraphNode,
  type GraphNoteInput,
  type GraphOptions,
  type GraphPoint,
  type GraphView,
} from "./graph-layout.js";

/**
 * Pure model and layout for the Memory Vault's Timeline view (the River). No DOM and no React, so the regression runs
 * without a browser. The Vault hands in the notes its Graph already shows; this module groups them into bands (a day in
 * added order, a story date in story order), lays the River out and does the pan and zoom maths. Node family and
 * importance come from the Graph's own rules (`buildGraph`), so the two views never disagree about a memory.
 */

/** A graph note plus the time it was added to the vault and the chat scope it was written for. */
export type TimelineNoteInput = GraphNoteInput & {
  createdAt: string;
  scope?: Pick<LtmScope, "chatId" | "chatIds">;
};

/** `chatId` is the one chat the memory is scoped to, when it has exactly one. */
export type TimelineNode = GraphNode & { createdAt: string; chatId?: string };

/** The part of the story-timeline route's entry that placement reads. */
export type StoryPosition = Pick<LtmStoryTimelineEntry, "id" | "text" | "chatId" | "order">;

export type TimelineBandKind = "day" | "story" | "undated";

export type TimelineBand = {
  id: string;
  kind: TimelineBandKind;
  /** A day band's local date (`YYYY-MM-DD`) or a story band's date text. Empty for the "No story date" band. */
  label: string;
  /** Story bands only: the chat the band belongs to. */
  chatId?: string;
  /** True on the first band of each chat's run, where the chat name is drawn. */
  chatStart: boolean;
  nodeIds: string[];
};

function timeOf(createdAt: string): number {
  const time = Date.parse(createdAt);
  return Number.isFinite(time) ? time : 0;
}

function byAdded(left: TimelineNode, right: TimelineNode): number {
  return timeOf(left.createdAt) - timeOf(right.createdAt) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

/**
 * The memories the Graph would show for these options, oldest added first (ties by id). The Graph's filters apply
 * as they are: archived and source memories off unless asked for, the importance filter, hidden families.
 */
export function timelineNodes(notes: readonly TimelineNoteInput[], options: GraphOptions = {}): TimelineNode[] {
  const byId = new Map(notes.map((note) => [note.id, note]));
  return buildGraph(notes, options)
    .nodes.map((node): TimelineNode => {
      const note = byId.get(node.id);
      const chatIds = getLtmScopeChatIds(note?.scope);
      const chatId = chatIds.length === 1 ? chatIds[0] : undefined;
      return { ...node, createdAt: note?.createdAt ?? "", ...(chatId ? { chatId } : {}) };
    })
    .sort(byAdded);
}

function localDay(createdAt: string): string {
  const date = new Date(timeOf(createdAt));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** One band per local day of `createdAt`, oldest first, each band's memories oldest first. */
export function bandsByAdded(nodes: readonly TimelineNode[]): TimelineBand[] {
  const bands: TimelineBand[] = [];
  const byDay = new Map<string, TimelineBand>();
  for (const node of [...nodes].sort(byAdded)) {
    const day = localDay(node.createdAt);
    let band = byDay.get(day);
    if (!band) {
      band = { id: `day:${day}`, kind: "day", label: day, chatStart: false, nodeIds: [] };
      byDay.set(day, band);
      bands.push(band);
    }
    band.nodeIds.push(node.id);
  }
  return bands;
}

/**
 * Bands in story order. Each chat counts its own days, so chats are laid one after another and days of different
 * chats are never merged. The client has no chat ages, so a chat is as old as its oldest memory (ties by id). Inside a
 * chat, memories follow the message order of the piece they came from, and consecutive memories with the same story
 * text share a band.
 *
 * A typed date with no message order joins the band with the same text in the chat its memory is scoped to. A memory
 * with no single chat scope joins that band only when exactly one chat has one, because a guess between two chats'
 * "Day 12" would merge days that must stay apart. Otherwise, and for every memory with no known position, it goes to the "No story date" band, which
 * is always last and is left out when empty.
 */
export function bandsByStory(
  nodes: readonly TimelineNode[],
  positions: ReadonlyMap<string, StoryPosition>,
): TimelineBand[] {
  const placed = new Map<string, Array<{ node: TimelineNode; position: StoryPosition & { text: string } }>>();
  const loose: Array<{ node: TimelineNode; position: StoryPosition & { text: string } }> = [];
  const undated: TimelineNode[] = [];
  for (const node of [...nodes].sort(byAdded)) {
    const position = positions.get(node.id);
    const text = position?.text;
    if (!position || !text) undated.push(node);
    else if (!position.order) loose.push({ node, position: { ...position, text } });
    else {
      const chat = position.chatId ?? "";
      const list = placed.get(chat) ?? [];
      list.push({ node, position: { ...position, text } });
      placed.set(chat, list);
    }
  }

  // Members were added in added order, so the first one is the chat's oldest memory. The empty chat id goes last.
  const chats = [...placed.keys()].sort(
    (left, right) =>
      Number(left === "") - Number(right === "") ||
      byAdded(placed.get(left)![0]!.node, placed.get(right)![0]!.node) ||
      (left < right ? -1 : 1),
  );

  const bands: TimelineBand[] = [];
  for (const chat of chats) {
    const members = placed.get(chat)!;
    members.sort(
      (left, right) =>
        left.position.order![0] - right.position.order![0] ||
        left.position.order![1] - right.position.order![1] ||
        byAdded(left.node, right.node),
    );
    let current: TimelineBand | null = null;
    for (const { node, position } of members) {
      if (!current || current.label !== position.text) {
        current = {
          id: `story:${chat}:${bands.length}`,
          kind: "story",
          label: position.text,
          ...(chat ? { chatId: chat } : {}),
          chatStart: current === null,
          nodeIds: [],
        };
        bands.push(current);
      }
      current.nodeIds.push(node.id);
    }
  }

  for (const { node, position } of loose) {
    const chatId = node.chatId;
    const matches = bands.filter(
      (band) => band.label === position.text && (chatId === undefined || band.chatId === chatId),
    );
    const owners = new Set(matches.map((band) => band.chatId ?? ""));
    if (matches.length > 0 && owners.size === 1) matches[0]!.nodeIds.push(node.id);
    else undated.push(node);
  }
  if (undated.length > 0) {
    const nodeIds = undated.sort(byAdded).map((node) => node.id);
    bands.push({ id: "undated", kind: "undated", label: "", chatStart: false, nodeIds });
  }
  return bands;
}

/** Every memory in the order the timeline shows them: band by band, left to right. Previous and Next walk this. */
export function timelineOrder(bands: readonly TimelineBand[]): string[] {
  return bands.flatMap((band) => band.nodeIds);
}

/** The memory before (`-1`) or after (`1`) `id` in the current order; null at either end or for an unknown memory. */
export function neighbourId(bands: readonly TimelineBand[], id: string, direction: -1 | 1): string | null {
  const order = timelineOrder(bands);
  const at = order.indexOf(id);
  return at < 0 ? null : (order[at + direction] ?? null);
}

/** Sizes of the River, in layout units (the canvas scales them by the zoom). */
export const RIVER = {
  /** The width of a title box's column. */
  slotWidth: 136,
  /** The height of a title box's row. */
  rowHeight: 76,
  /** The space between the centre line and the first row on either side. */
  centreGap: 28,
  bandPadding: 16,
  /** Rows stacked outward on one side of a band before it grows another column. */
  maxRows: 3,
  /** The space left between neighbouring title boxes. */
  boxGap: 8,
} as const;

export type RiverBox = { x: number; y: number; width: number; height: number };

export type RiverNode = {
  id: string;
  bandIndex: number;
  side: "above" | "below";
  /** The node's centre. The centre line is `y = 0`; above it is negative. */
  x: number;
  y: number;
  /** The title box round the centre, `RIVER.boxGap` smaller than its cell so neighbours never touch. */
  box: RiverBox;
};

export type RiverBand = { id: string; index: number; x: number; width: number; nodeCount: number };

export type RiverLayout = {
  bands: RiverBand[];
  nodes: Map<string, RiverNode>;
  width: number;
  /** The height of the timeline band, the same for every band: the deepest stack on either side of the line. */
  height: number;
};

/**
 * The River: bands side by side, each as wide as its memories need, memories alternating above and below the centre
 * line in the order they are given, a side's memories filling rows outward from the line and then new columns.
 */
export function layoutRiver(bands: readonly TimelineBand[]): RiverLayout {
  const placedBands: RiverBand[] = [];
  const nodes = new Map<string, RiverNode>();
  let x = 0;
  let deepest = 1;
  bands.forEach((band, bandIndex) => {
    const above = Math.ceil(band.nodeIds.length / 2);
    const rows = Math.max(1, Math.min(RIVER.maxRows, above));
    const columns = Math.max(1, Math.ceil(above / rows));
    deepest = Math.max(deepest, rows);
    const width = columns * RIVER.slotWidth + 2 * RIVER.bandPadding;
    const left = x + (width - columns * RIVER.slotWidth) / 2;
    band.nodeIds.forEach((id, at) => {
      const side = at % 2 === 0 ? "above" : "below";
      const slot = Math.floor(at / 2);
      const centreX = left + Math.floor(slot / rows) * RIVER.slotWidth + RIVER.slotWidth / 2;
      const offset = RIVER.centreGap + (slot % rows) * RIVER.rowHeight + RIVER.rowHeight / 2;
      const centreY = side === "above" ? -offset : offset;
      const boxWidth = RIVER.slotWidth - RIVER.boxGap;
      const boxHeight = RIVER.rowHeight - RIVER.boxGap;
      nodes.set(id, {
        id,
        bandIndex,
        side,
        x: centreX,
        y: centreY,
        box: { x: centreX - boxWidth / 2, y: centreY - boxHeight / 2, width: boxWidth, height: boxHeight },
      });
    });
    placedBands.push({ id: band.id, index: bandIndex, x, width, nodeCount: band.nodeIds.length });
    x += width;
  });
  return { bands: placedBands, nodes, width: x, height: riverHeight(deepest) };
}

/** The timeline band's height when the deepest stack on a side has `rows` rows. */
function riverHeight(rows: number): number {
  return 2 * (RIVER.centreGap + rows * RIVER.rowHeight);
}

export type TimelineCanvas = { width: number; height: number };

export const TIMELINE_MAX_ZOOM = 2.5;

/** How far past the floor of a one-row timeline, the highest floor there is, the ceiling reaches on a tall canvas. */
const ZOOM_HEADROOM = 2;

/**
 * The zoom limits. The floor makes the timeline band exactly as tall as the canvas, so zooming out never shows empty
 * space above and below it. The ceiling depends only on the canvas, so even the shallowest timeline can zoom in.
 */
export function zoomRange(layout: RiverLayout, canvas: TimelineCanvas): { min: number; max: number } {
  const min = layout.height > 0 && canvas.height > 0 ? canvas.height / layout.height : 1;
  return { min, max: Math.max(TIMELINE_MAX_ZOOM, (ZOOM_HEADROOM * canvas.height) / riverHeight(1)) };
}

/**
 * The view kept inside the timeline: zoom within `zoomRange`, panning stopping at the first band's left edge and the
 * last band's right edge, the timeline band never leaving the canvas. A timeline narrower than the canvas is centred.
 * A layout point `p` shows at `p * k + (x, y)`, as in the Graph.
 */
export function clampView(view: GraphView, layout: RiverLayout, canvas: TimelineCanvas): GraphView {
  const { min, max } = zoomRange(layout, canvas);
  const k = Math.min(max, Math.max(min, view.k));
  const contentWidth = layout.width * k;
  const contentHeight = layout.height * k;
  const x =
    contentWidth <= canvas.width
      ? (canvas.width - contentWidth) / 2
      : Math.min(0, Math.max(canvas.width - contentWidth, view.x));
  const y =
    contentHeight <= canvas.height
      ? canvas.height / 2
      : Math.min(contentHeight / 2, Math.max(canvas.height - contentHeight / 2, view.y));
  return { k, x, y };
}

/** The smallest zoom the timeline opens at, so its titles can be read on a short canvas too. */
export const TIMELINE_OPENING_ZOOM = 0.9;

/** Zoomed out as far as the titles stay readable, resting on the first band with the centre line mid-canvas. */
export function initialView(layout: RiverLayout, canvas: TimelineCanvas): GraphView {
  return clampView(
    { k: Math.max(zoomRange(layout, canvas).min, TIMELINE_OPENING_ZOOM), x: 0, y: canvas.height / 2 },
    layout,
    canvas,
  );
}

/**
 * The view when only the canvas's size changed: what was mid-canvas stays there. A shorter canvas can lower the zoom's
 * ceiling, and a taller one raise its floor.
 */
export function resizeView(
  view: GraphView,
  layout: RiverLayout,
  previous: TimelineCanvas,
  canvas: TimelineCanvas,
): GraphView {
  const { k } = clampView(view, layout, canvas);
  const shift = (from: number, to: number, offset: number) => to / 2 - ((from / 2 - offset) * k) / view.k;
  return clampView(
    { k, x: shift(previous.width, canvas.width, view.x), y: shift(previous.height, canvas.height, view.y) },
    layout,
    canvas,
  );
}

/** The view after zooming by `factor` about a screen point, which stays under the pointer. */
export function zoomView(
  view: GraphView,
  factor: number,
  anchor: GraphPoint,
  layout: RiverLayout,
  canvas: TimelineCanvas,
): GraphView {
  const { min, max } = zoomRange(layout, canvas);
  const k = Math.min(max, Math.max(min, view.k * factor));
  return clampView(
    { k, x: anchor.x - ((anchor.x - view.x) / view.k) * k, y: anchor.y - ((anchor.y - view.y) / view.k) * k },
    layout,
    canvas,
  );
}

/** Two fingers moving from `before` to `after`, as the Graph's pinch, then kept inside the timeline. */
export function pinchTimelineView(
  view: GraphView,
  before: readonly [GraphPoint, GraphPoint],
  after: readonly [GraphPoint, GraphPoint],
  layout: RiverLayout,
  canvas: TimelineCanvas,
): GraphView {
  const { min, max } = zoomRange(layout, canvas);
  return clampView(pinchView(view, before, after, min, max), layout, canvas);
}

/** The view panned by a screen distance. */
export function panView(
  view: GraphView,
  dx: number,
  dy: number,
  layout: RiverLayout,
  canvas: TimelineCanvas,
): GraphView {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, layout, canvas);
}

/** The view with `id` in the middle of the canvas at the current zoom (as far as the ends allow). */
export function centreOnNode(layout: RiverLayout, id: string, view: GraphView, canvas: TimelineCanvas): GraphView {
  const node = layout.nodes.get(id);
  if (!node) return clampView(view, layout, canvas);
  return clampView(
    { k: view.k, x: canvas.width / 2 - node.x * view.k, y: canvas.height / 2 - node.y * view.k },
    layout,
    canvas,
  );
}

/** The Oldest / Newest (Start / Latest) buttons: the first or last band's edge at the canvas edge, zoom unchanged. */
export function edgeView(
  view: GraphView,
  layout: RiverLayout,
  canvas: TimelineCanvas,
  edge: "start" | "end",
): GraphView {
  const x = edge === "start" ? 0 : canvas.width - layout.width * view.k;
  return clampView({ ...view, x }, layout, canvas);
}

/** The part of the timeline's width on screen, as fractions `0..1` of it, for the overview strip's window. */
export function overviewWindow(
  view: GraphView,
  layout: RiverLayout,
  canvas: TimelineCanvas,
): { start: number; end: number } {
  if (layout.width <= 0) return { start: 0, end: 1 };
  const fraction = (screenX: number) => Math.min(1, Math.max(0, (screenX - view.x) / view.k / layout.width));
  return { start: fraction(0), end: fraction(canvas.width) };
}

/** The view that puts the overview window's centre at `fraction` of the timeline: a click or drag on the strip. */
export function viewForOverviewFraction(
  fraction: number,
  view: GraphView,
  layout: RiverLayout,
  canvas: TimelineCanvas,
): GraphView {
  const at = Math.min(1, Math.max(0, fraction)) * layout.width;
  return clampView({ ...view, x: canvas.width / 2 - at * view.k }, layout, canvas);
}

/** Where each band starts, as a fraction of the timeline's width, for the overview strip's ticks. */
export function bandTicks(layout: RiverLayout): number[] {
  return layout.width > 0 ? layout.bands.map((band) => band.x / layout.width) : [];
}

/** The band at `fraction` of the timeline's width (the slider's value text); null when there are no bands. */
export function bandAtFraction(layout: RiverLayout, fraction: number): RiverBand | null {
  if (layout.bands.length === 0) return null;
  const at = Math.min(1, Math.max(0, fraction)) * layout.width;
  return layout.bands.find((band) => at < band.x + band.width) ?? layout.bands[layout.bands.length - 1]!;
}

/** The bands in view, plus any within `margin` screen pixels of it, so the canvas draws only those. */
export function visibleBands(layout: RiverLayout, view: GraphView, canvas: TimelineCanvas, margin = 0): RiverBand[] {
  const left = (-margin - view.x) / view.k;
  const right = (canvas.width + margin - view.x) / view.k;
  return layout.bands.filter((band) => band.x + band.width >= left && band.x <= right);
}

/** Sizes of the phone's upright timeline, in pixels. Rows are at least 44 px for touch. */
export const PHONE = { rowHeight: 76, headingHeight: 40 } as const;

export type PhoneLayout = {
  bands: Array<{ id: string; index: number; top: number; height: number }>;
  rows: Map<string, { bandIndex: number; top: number; height: number }>;
  height: number;
};

/**
 * The phone's one upright column: each band a heading, then its memories one per row, in timeline order. The first band
 * of each chat has a second heading above it for the chat's name.
 */
export function layoutPhone(bands: readonly TimelineBand[]): PhoneLayout {
  const placed: PhoneLayout["bands"] = [];
  const rows: PhoneLayout["rows"] = new Map();
  let top = 0;
  bands.forEach((band, index) => {
    const start = top;
    if (band.chatStart) top += PHONE.headingHeight; // the chat's name sits above its first band's heading
    top += PHONE.headingHeight;
    for (const id of band.nodeIds) {
      rows.set(id, { bandIndex: index, top, height: PHONE.rowHeight });
      top += PHONE.rowHeight;
    }
    placed.push({ id: band.id, index, top: start, height: top - start });
  });
  return { bands: placed, rows, height: top };
}

/**
 * The band at the top of a phone viewport when the scrubber sits at `fraction` of its track: the scroll position is
 * that fraction of what can scroll (`height - viewportHeight`). Null when there are no bands.
 */
export function bandAtScrollFraction(layout: PhoneLayout, fraction: number, viewportHeight: number): number | null {
  if (layout.bands.length === 0) return null;
  const scroll = Math.min(1, Math.max(0, fraction)) * Math.max(0, layout.height - viewportHeight);
  const found = layout.bands.find((band) => scroll < band.top + band.height);
  return (found ?? layout.bands[layout.bands.length - 1]!).index;
}
