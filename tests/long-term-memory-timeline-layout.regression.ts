import assert from "node:assert/strict";

import {
  bandAtFraction,
  bandAtScrollFraction,
  bandsByAdded,
  bandsByStory,
  bandTicks,
  centreOnNode,
  clampView,
  edgeView,
  initialView,
  layoutPhone,
  layoutRiver,
  neighbourId,
  overviewWindow,
  panView,
  PHONE,
  pinchTimelineView,
  RIVER,
  timelineNodes,
  timelineOrder,
  TIMELINE_MAX_ZOOM,
  TIMELINE_OPENING_ZOOM,
  resizeView,
  viewForOverviewFraction,
  visibleBands,
  zoomRange,
  zoomView,
  type StoryPosition,
  type TimelineBand,
  type TimelineNode,
  type TimelineNoteInput,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/vault/timeline-layout.js";

// Local times, so the day grouping is the same in every time zone the test runs in.
const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();
const note = (id: string, createdAt: string, extra: Partial<TimelineNoteInput> = {}): TimelineNoteInput => ({
  id,
  type: "timeline_event",
  status: "active",
  links: [],
  createdAt,
  ...extra,
});
const ids = (band: TimelineBand) => band.nodeIds;

// The Graph's filters apply: its family, importance and archived rules decide who is on the timeline, oldest first.
const vault: TimelineNoteInput[] = [
  note("late", at(11, 5, 9)),
  note("early", at(11, 3, 9)),
  note("old", at(11, 3, 8), { status: "archived" }),
  note("src", at(11, 3, 7), { type: "source" }),
  note("hero", at(11, 4, 9), { type: "character", sections: { facts: { importance: "major" } } }),
];
const nodes = timelineNodes(vault);
assert.deepEqual(
  nodes.map((node) => node.id),
  ["early", "hero", "late"],
  "archived and source memories are off by default, the rest oldest added first",
);
assert.equal(nodes[1]!.family, "people", "a node takes the Graph's family");
assert.equal(nodes[1]!.importance, "major", "a node takes the Graph's importance");
assert.deepEqual(
  timelineNodes(vault, { showArchived: true, showSources: true }).map((node) => node.id),
  ["src", "old", "early", "hero", "late"],
);
assert.deepEqual(
  timelineNodes(vault, { hiddenFamilies: new Set(["people"]) }).map((node) => node.id),
  ["early", "late"],
  "hiding a family removes its memories",
);
assert.deepEqual(
  timelineNodes([note("a", at(11, 3, 9)), note("b", at(11, 3, 9))]).map((node) => node.id),
  ["a", "b"],
  "the same minute falls back to id",
);

// Added order: one band per local day, split at local midnight.
{
  const days = bandsByAdded(
    timelineNodes([
      note("c", at(11, 4, 0, 1)),
      note("a", at(11, 3, 23, 59)),
      note("b", at(11, 3, 0, 5)),
      note("d", at(11, 4, 12)),
    ]),
  );
  assert.deepEqual(
    days.map((band) => [band.label, band.kind, ...ids(band)]),
    [
      ["2026-11-03", "day", "b", "a"],
      ["2026-11-04", "day", "c", "d"],
    ],
    "days follow local midnight and each holds its memories oldest first",
  );
  assert.equal(
    days.some((band) => band.chatStart),
    false,
    "added order has no chat headings",
  );
  assert.deepEqual(bandsByAdded([]), []);
}

assert.deepEqual(
  timelineNodes([
    note("listed", at(11, 1, 1), { scope: { chatIds: ["a"] } }),
    note("both", at(11, 1, 2), { scope: { chatId: "a", chatIds: ["a"] } }),
    note("several", at(11, 1, 3), { scope: { chatId: "a", chatIds: ["a", "b"] } }),
  ]).map((node) => node.chatId),
  ["a", "a", undefined],
  "a memory scoped to several chats has no one chat",
);

// Story order.
const withNodes = (list: Array<[string, string] | [string, string, string]>): TimelineNode[] =>
  timelineNodes(list.map(([id, createdAt, chat]) => note(id, createdAt, chat ? { scope: { chatId: chat } } : {})));
const position = (
  id: string,
  text: string | undefined,
  chatId?: string,
  order?: [number, number],
): [string, StoryPosition] => [
  id,
  { id, ...(text ? { text } : {}), ...(chatId ? { chatId } : {}), ...(order ? { order } : {}) },
];
{
  const story = withNodes([
    ["b1", at(11, 1, 1)],
    ["a2", at(11, 1, 2)],
    ["a1", at(11, 1, 3)],
    ["a3", at(11, 1, 4)],
    ["b2", at(11, 1, 5)],
    ["b3", at(11, 1, 5, 30)],
    ["typed_a", at(11, 1, 6), "chat-a"],
    ["typed_free", at(11, 1, 6, 30)],
    ["typed_nowhere", at(11, 1, 7)],
    ["unknown", at(11, 1, 8)],
    ["a0", at(11, 1, 9)],
  ]);
  const positions = new Map<string, StoryPosition>([
    position("a1", "Day 1", "chat-a", [4, 1]),
    position("a0", "Day 1", "chat-a", [2, 1]),
    position("a2", "Day 2", "chat-a", [9, 1]),
    position("a3", "Day 2", "chat-a", [9, 2]),
    position("b1", "Day 1", "chat-b", [3, 1]),
    position("b2", "Day 5", "chat-b", [8, 1]),
    position("b3", "Day 2", "chat-b", [10, 1]),
    position("typed_a", "Day 2"),
    position("typed_free", "Day 2"),
    position("typed_nowhere", "3rd of Frostfall"),
    position("unknown", undefined),
  ]);

  // chat-b holds the oldest memory, so it comes first even though chat-a sorts first by id.
  const bands = bandsByStory(story, positions);
  assert.deepEqual(
    bands.map((band) => [band.chatId ?? "", band.label, band.kind, band.chatStart, ...ids(band)]),
    [
      ["chat-b", "Day 1", "story", true, "b1"],
      ["chat-b", "Day 5", "story", false, "b2"],
      ["chat-b", "Day 2", "story", false, "b3"],
      ["chat-a", "Day 1", "story", true, "a0", "a1"],
      ["chat-a", "Day 2", "story", false, "a2", "a3", "typed_a"],
      ["", "", "undated", false, "typed_free", "typed_nowhere", "unknown"],
    ],
    "oldest chat first, message order inside a chat, a chat's own Day 1 never merges with another's, a typed date joins its own scope chat's band even when another chat has the same text, an ambiguous typed date, an undated one and unknown go last",
  );

  // Consecutive only: the same text after a different one starts a new band.
  const interleaved = bandsByStory(
    withNodes([
      ["x1", at(11, 1, 1)],
      ["x2", at(11, 1, 2)],
      ["x3", at(11, 1, 3)],
    ]),
    new Map([
      position("x1", "Day 1", "c", [1, 1]),
      position("x2", "Day 2", "c", [2, 1]),
      position("x3", "Day 1", "c", [3, 1]),
    ]),
  );
  assert.deepEqual(
    interleaved.map((band) => band.label),
    ["Day 1", "Day 2", "Day 1"],
  );

  // A typed date with no chat of its own joins a band only when one chat has it; two chats' "Day 1" are ambiguous.
  const ambiguous = bandsByStory(
    withNodes([
      ["p", at(11, 1, 1)],
      ["q", at(11, 1, 2)],
      ["free", at(11, 1, 3)],
    ]),
    new Map([
      position("p", "Day 1", "chat-a", [1, 1]),
      position("q", "Day 1", "chat-b", [1, 1]),
      position("free", "Day 1"),
    ]),
  );
  assert.deepEqual(
    bandsByStory(
      withNodes([
        ["p", at(11, 1, 1)],
        ["free", at(11, 1, 3)],
      ]),
      new Map([position("p", "Day 1", "chat-a", [1, 1]), position("free", "Day 1")]),
    ).map((band) => [band.kind, ...ids(band)]),
    [["story", "p", "free"]],
    "a typed date with no chat joins the band when only one chat has that text",
  );
  assert.deepEqual(
    ambiguous.map((band) => [band.kind, ...ids(band)]),
    [
      ["story", "p"],
      ["story", "q"],
      ["undated", "free"],
    ],
    "an ambiguous typed date does not pick a chat",
  );
  assert.equal(
    bandsByStory(withNodes([["lost", at(11, 1, 1), "chat-z"]]), new Map([position("lost", "Day 9")]))[0]!.kind,
    "undated",
    "a typed date whose scope chat has no such band is undated",
  );
  assert.deepEqual(
    bandsByStory(withNodes([["u", at(11, 1, 1)]]), new Map()).map((band) => band.kind),
    ["undated"],
  );
  assert.deepEqual(bandsByStory([], new Map()), [], "no memories, no bands, not even an empty undated one");
}

// Previous and Next walk the bands in order and stop at the ends.
{
  const bands = bandsByAdded(
    withNodes([
      ["a", at(11, 1, 1)],
      ["b", at(11, 1, 2)],
      ["c", at(11, 2, 1)],
    ]),
  );
  assert.deepEqual(timelineOrder(bands), ["a", "b", "c"]);
  assert.equal(neighbourId(bands, "b", 1), "c", "next crosses into the next band");
  assert.equal(neighbourId(bands, "b", -1), "a");
  assert.equal(neighbourId(bands, "a", -1), null, "nothing before the first");
  assert.equal(neighbourId(bands, "c", 1), null, "nothing after the last");
  assert.equal(neighbourId(bands, "zzz", 1), null, "an unknown memory has no neighbour");
}

// River: bands as wide as their memories need, memories alternating around the line, no title boxes overlapping.
const crowd = (count: number, band: string): TimelineBand => ({
  id: band,
  kind: "day",
  label: band,
  chatStart: false,
  nodeIds: Array.from({ length: count }, (_, i) => `${band}_${i}`),
});
const bandSet = [crowd(1, "one"), crowd(5, "five"), crowd(40, "many"), crowd(2, "two")];
const river = layoutRiver(bandSet);
{
  assert.deepEqual(
    river.bands.map((band) => band.x),
    river.bands.map((_, i) => river.bands.slice(0, i).reduce((sum, band) => sum + band.width, 0)),
    "bands sit side by side from zero",
  );
  assert.equal(
    river.width,
    river.bands.reduce((sum, band) => sum + band.width, 0),
  );
  assert.equal(
    river.bands[0]!.width,
    RIVER.slotWidth + 2 * RIVER.bandPadding,
    "one column of memories sets a small band's width",
  );
  assert.ok(river.bands[2]!.width > river.bands[1]!.width, "more memories, a wider band");
  assert.equal(river.nodes.size, 48);

  const boxes = [...river.nodes.values()];
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i]!.box;
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j]!.box;
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      assert.ok(apart, `title boxes of ${boxes[i]!.id} and ${boxes[j]!.id} overlap`);
    }
  }
  for (const node of boxes) {
    const band = river.bands[node.bandIndex]!;
    assert.ok(
      node.box.x >= band.x && node.box.x + node.box.width <= band.x + band.width,
      `${node.id} stays in its band`,
    );
    assert.ok(
      node.side === "above" ? node.box.y + node.box.height <= -RIVER.centreGap : node.box.y >= RIVER.centreGap,
      `${node.id} stays clear of the centre line`,
    );
    assert.ok(
      node.box.y + node.box.height <= river.height / 2 && node.box.y >= -river.height / 2,
      `${node.id} fits inside the timeline band's height`,
    );
  }
  const five = ["five_0", "five_1", "five_2", "five_3", "five_4"].map((id) => river.nodes.get(id)!);
  assert.deepEqual(
    five.map((node) => node.side),
    ["above", "below", "above", "below", "above"],
    "memories alternate above and below the line",
  );
  assert.ok(five[0]!.y < 0 && five[1]!.y > 0, "above is negative, below positive");
  assert.ok(Math.abs(five[2]!.y) > Math.abs(five[0]!.y), "the next one on a side stacks further out");
  assert.equal(
    river.height,
    2 * (RIVER.centreGap + RIVER.maxRows * RIVER.rowHeight),
    "the deepest stack sets the height",
  );
  assert.equal(
    layoutRiver([crowd(2, "s")]).height,
    2 * (RIVER.centreGap + RIVER.rowHeight),
    "a shallow timeline is shallow",
  );
  assert.deepEqual(layoutRiver([]), {
    bands: [],
    nodes: new Map(),
    width: 0,
    height: 2 * (RIVER.centreGap + RIVER.rowHeight),
  });
}

// View maths.
const canvas = { width: 800, height: 400 };
{
  const { min, max } = zoomRange(river, canvas);
  assert.equal(min, canvas.height / river.height, "the zoom floor makes the band as tall as the canvas");
  // A small vault: no band holds more than two memories, so the floor is high. + must still have somewhere to go.
  const sparse = layoutRiver([crowd(1, "a"), crowd(2, "b"), crowd(1, "c")]);
  for (const height of [200, 400, 600, 5000]) {
    const small = { width: 800, height };
    const range = zoomRange(sparse, small);
    assert.equal(range.min, height / sparse.height, "the floor is the band's height on a small vault too");
    assert.ok(range.max >= 2 * range.min, `a small vault can zoom in on a ${height}px canvas`);
    assert.equal(zoomRange(river, small).max, range.max, "the ceiling ignores how crowded the bands are");
    assert.equal(zoomRange(layoutRiver([crowd(1, "solo")]), small).max, range.max, "one memory can zoom too");
    const start = initialView(sparse, small);
    const middle = { x: small.width / 2, y: small.height / 2 };
    const zoomedIn = zoomView(start, 1.25, middle, sparse, small);
    assert.ok(zoomedIn.k > start.k, "+ zooms in");
    assert.ok(Math.abs(zoomView(zoomedIn, 1 / 1.25, middle, sparse, small).k - start.k) < 1e-9, "- comes back");
  }
  assert.equal(zoomRange(river, { width: 800, height: 100 }).max, TIMELINE_MAX_ZOOM, "a short canvas keeps 2.5");

  const start = initialView(river, canvas);
  // Opening the details shortens the canvas, which can lower the highest zoom. What was mid-canvas stays there.
  const tall = { width: canvas.width, height: 1200 };
  const short = { width: canvas.width, height: 260 };
  const ceiling = zoomRange(river, tall).max;
  assert.ok(ceiling > zoomRange(river, short).max, "the shorter canvas has a lower ceiling");
  const midpoint = river.width / 2;
  const zoomedIn = clampView({ k: ceiling, x: tall.width / 2 - midpoint * ceiling, y: 600 }, river, tall);
  const shortened = resizeView(zoomedIn, river, tall, short);
  assert.equal(shortened.k, zoomRange(river, short).max);
  assert.ok(Math.abs((short.width / 2 - shortened.x) / shortened.k - midpoint) < 0.001, "the middle stays in place");
  assert.deepEqual(resizeView(start, river, canvas, canvas), start, "the same size changes nothing");
  assert.equal(start.k, Math.max(min, TIMELINE_OPENING_ZOOM), "opens large enough to read the titles");
  assert.ok(min < TIMELINE_OPENING_ZOOM, "the crowded fixture would open too small to read");
  assert.equal(start.x, 0, "opens on the first band");
  assert.equal(start.y, canvas.height / 2, "the centre line sits mid-canvas at the floor");

  // Panning stops at the first and last band.
  const zoomed = { ...start, k: 1 };
  assert.deepEqual(clampView({ ...zoomed, x: 500 }, river, canvas).x, 0, "cannot pan past the first band");
  assert.equal(
    clampView({ ...zoomed, x: -1e9 }, river, canvas).x,
    canvas.width - river.width,
    "cannot pan past the last band",
  );
  assert.equal(panView({ ...zoomed, x: -100 }, 40, 0, river, canvas).x, -60, "a pan inside the ends moves freely");
  assert.equal(
    panView(zoomed, 0, 1e9, river, canvas).y,
    (river.height * 1) / 2,
    "vertical pan stops at the band's edge",
  );
  assert.equal(clampView({ k: 0.0001, x: 0, y: 0 }, river, canvas).k, min, "zoom below the floor is raised");
  assert.equal(clampView({ k: 99, x: 0, y: 0 }, river, canvas).k, max, "zoom above the ceiling is lowered");
  const tiny = layoutRiver([crowd(1, "solo")]);
  const centredTiny = clampView({ k: 1, x: -50, y: 0 }, tiny, canvas);
  assert.equal(centredTiny.k, zoomRange(tiny, canvas).min, "a short timeline is raised to its own floor");
  assert.equal(
    centredTiny.x,
    (canvas.width - tiny.width * centredTiny.k) / 2,
    "a timeline narrower than the canvas is centred",
  );

  // Zooming keeps the point under the pointer still while inside the limits.
  const before = { k: 1, x: -300, y: 200 };
  const anchor = { x: 400, y: 200 };
  const after = zoomView(before, 1.5, anchor, river, canvas);
  assert.equal(after.k, 1.5);
  assert.equal(
    (anchor.x - after.x) / after.k,
    (anchor.x - before.x) / before.k,
    "the layout point under the pointer stays",
  );
  assert.equal(zoomView(before, 100, anchor, river, canvas).k, max, "wheel zoom stops at the ceiling");
  assert.equal(zoomView(before, 0.001, anchor, river, canvas).k, min, "wheel zoom stops at the floor");
  const pinched = pinchTimelineView(
    before,
    [
      { x: 300, y: 200 },
      { x: 500, y: 200 },
    ],
    [
      { x: 200, y: 200 },
      { x: 600, y: 200 },
    ],
    river,
    canvas,
  );
  assert.equal(pinched.k, 2, "two fingers twice as far apart zoom in twice");

  // Centre on a memory, then the ends.
  const target = river.nodes.get("many_20")!;
  const centred = centreOnNode(river, "many_20", { k: 1, x: 0, y: 200 }, canvas);
  assert.equal(centred.x + target.x * centred.k, canvas.width / 2, "the memory is mid-canvas");
  assert.deepEqual(
    centreOnNode(river, "gone", { k: 1, x: -10, y: 200 }, canvas).x,
    -10,
    "an unknown memory leaves the view alone",
  );
  const first = centreOnNode(river, "one_0", { k: 1, x: -400, y: 200 }, canvas);
  assert.equal(first.x, 0, "centring the first memory still stops at the first band");
  assert.equal(edgeView({ k: 1, x: -300, y: 200 }, river, canvas, "start").x, 0, "Oldest reaches the first band");
  assert.equal(
    edgeView({ k: 1, x: -300, y: 200 }, river, canvas, "end").x,
    canvas.width - river.width,
    "Newest reaches the last",
  );
  assert.equal(edgeView({ k: 1, x: -300, y: 200 }, river, canvas, "end").k, 1, "the end buttons keep the zoom");

  // Overview strip: the visible window as fractions, ticks at band starts, drag to pan.
  const win = overviewWindow({ k: 1, x: -300, y: 200 }, river, canvas);
  assert.equal(win.start, 300 / river.width);
  assert.equal(win.end, 1100 / river.width);
  assert.deepEqual(overviewWindow({ k: 1, x: 0, y: 200 }, layoutRiver([]), canvas), { start: 0, end: 1 });
  assert.deepEqual(overviewWindow(start, river, canvas).end <= 1, true);
  assert.equal(bandTicks(river)[0], 0);
  assert.equal(bandTicks(river).length, 4);
  const dragged = viewForOverviewFraction(0.5, { k: 1, x: 0, y: 200 }, river, canvas);
  assert.equal(
    (canvas.width / 2 - dragged.x) / dragged.k / river.width,
    0.5,
    "the window's centre lands on the strip position",
  );
  assert.equal(
    viewForOverviewFraction(0, { k: 1, x: -300, y: 200 }, river, canvas).x,
    0,
    "dragging to the start stops at the first band",
  );
  assert.equal(
    viewForOverviewFraction(2, { k: 1, x: 0, y: 200 }, river, canvas).x,
    canvas.width - river.width,
    "and at the last",
  );
  assert.equal(bandAtFraction(river, 0)!.id, "one");
  assert.equal(bandAtFraction(river, 1)!.id, "two");
  assert.equal(bandAtFraction(river, river.bands[1]!.x / river.width)!.id, "five", "a band starts at its own edge");
  assert.equal(bandAtFraction(layoutRiver([]), 0.5), null);

  // Only the bands on screen are drawn.
  const shown = visibleBands(river, { k: 1, x: 0, y: 200 }, canvas);
  assert.ok(shown.length > 0 && shown.length < river.bands.length, "a zoomed view shows part of the timeline");
  assert.equal(shown[0]!.id, "one");
  assert.ok(
    shown.every((band) => band.x <= canvas.width),
    "no band starts past the right edge",
  );
  const farRight = visibleBands(river, { k: 1, x: canvas.width - river.width, y: 200 }, canvas);
  assert.equal(farRight[farRight.length - 1]!.id, "two");
  assert.ok(
    visibleBands(river, { k: 1, x: 0, y: 200 }, canvas, 5000).length === river.bands.length,
    "a margin draws more",
  );
  assert.equal(visibleBands(layoutRiver([]), { k: 1, x: 0, y: 0 }, canvas).length, 0);
}

// Phone layout: one upright column, band headings then rows, and the scrubber's fraction names a band.
{
  const phone = layoutPhone(bandSet);
  assert.equal(phone.rows.size, 48);
  assert.equal(phone.height, bandSet.length * PHONE.headingHeight + 48 * PHONE.rowHeight);
  assert.deepEqual(phone.bands[0], { id: "one", index: 0, top: 0, height: PHONE.headingHeight + PHONE.rowHeight });
  assert.equal(phone.rows.get("one_0")!.top, PHONE.headingHeight, "a row sits under its band's heading");
  assert.equal(phone.rows.get("five_0")!.top, phone.bands[1]!.top + PHONE.headingHeight);
  assert.ok(PHONE.rowHeight >= 44, "rows are touch targets");
  assert.equal(bandAtScrollFraction(phone, 0, 600), 0);
  assert.equal(
    bandAtScrollFraction(phone, 1, 100),
    3,
    "the end of the track is the last band when it fills the viewport",
  );
  assert.equal(bandAtScrollFraction(phone, 1, 600), 2, "the band at the top of the viewport at the end of the scroll");
  const middle = bandAtScrollFraction(phone, 0.5, 600)!;
  const scroll = 0.5 * (phone.height - 600);
  assert.ok(phone.bands[middle]!.top <= scroll && scroll < phone.bands[middle]!.top + phone.bands[middle]!.height);
  assert.equal(bandAtScrollFraction(phone, 0.5, 1e9), 0, "a column shorter than the viewport has no scroll");
  assert.equal(bandAtScrollFraction(layoutPhone([]), 0.5, 600), null);
}

{
  // The chat's name takes a heading of its own above its first band, so the scrubber keeps pace with what is drawn.
  const story: TimelineBand[] = [
    { ...crowd(1, "s0"), kind: "story", chatStart: true },
    { ...crowd(1, "s1"), kind: "story" },
    { ...crowd(1, "s2"), kind: "story", chatStart: true },
  ];
  const phone = layoutPhone(story);
  assert.equal(phone.bands[0]!.height, 2 * PHONE.headingHeight + PHONE.rowHeight);
  assert.equal(phone.bands[1]!.top, 2 * PHONE.headingHeight + PHONE.rowHeight);
  assert.equal(phone.rows.get("s0_0")!.top, 2 * PHONE.headingHeight);
  assert.equal(phone.height, 5 * PHONE.headingHeight + 3 * PHONE.rowHeight);
  assert.equal(bandAtScrollFraction(phone, 0.5, 0), 1, "the scrub position falls in the middle band");
}

console.log("long-term-memory timeline layout OK");
