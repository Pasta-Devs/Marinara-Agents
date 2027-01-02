// Otome Hearth's reader (C/lib/reader-state.ts): a beat's lines with the picked option spliced in, the choice
// waiting at its line, first play kept on a resumed read and offered again on a replay, skip-read stopping at the first
// line not read before (or a choice), Ease off cutting the beat at its aftermath (keeping a pick at the cut, as the
// server's canon does), and who is on stage with which face.
// A Confrontation played as a beat of stances (its mainline indexes what the server counts), each line's ref (the
// favourite and the voice cache key, new for every rewrite), a place's picture found by its name, and a route chapter
// held by a rupture. A key image is on screen from its line until the scene moves to another place, and its film (#3169)
// plays, waits or is offered as the player meets it.
import assert from "node:assert/strict";
import test from "node:test";
import { voiceCacheKey } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/audio.ts";
import {
  buildTimeline,
  cgLineAt,
  cgOnLine,
  confrontationBeat,
  filmStep,
  formatBacklogText,
  initialPicks,
  lineAddress,
  lineAt,
  lineEditOf,
  lineRef,
  lineSpeakers,
  placeEntry,
  readerBeat,
  readyUrl,
  onStageAt,
  ruptureHold,
  openingLine,
  openingNode,
  skipTarget,
  stageLooks,
  speakerPick,
  sumGrants,
  voiceOf,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/reader-state.ts";
import type {
  BeatView,
  CgFilm,
  ConfrontationView,
  RunLiView,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { canonicalSegments } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/canon.ts";

const HE = { subject: "he", object: "him", possessive: "his" };
const ILVAR: RunLiView = {
  id: "li-ilvar-0001",
  name: "Ilvar Thorne",
  pronouns: HE,
  source: "card",
  voiceGender: "male",
  accent: "#9DB8F0",
  level: 1,
  stage: 1,
};
const CASSIAN: RunLiView = { ...ILVAR, id: "li-cassian-0002", name: "Cassian", source: "archetype" };
const LIS = [ILVAR, CASSIAN];

function beat(changes: Partial<BeatView> = {}): BeatView {
  return {
    key: "main-1",
    i: 0,
    kind: "beat",
    places: [],
    segments: [
      { speaker: "", text: "Rain on the dome." },
      { speaker: "Ilvar Thorne", text: "You came back.", expression: "cold" },
      { speaker: "Mira", text: "I shouldn't have.", thought: true },
      { speaker: "Ilvar", text: "Stay.", expression: "tender" },
    ],
    choices: [
      {
        id: "choice-1",
        kind: "small",
        at: 1,
        options: [
          {
            id: "option-1",
            text: "Tell him the truth.",
            selection: { kind: "dialogue", text: "You were alone." },
            segments: [{ speaker: "Ilvar", text: "Unscientific.", expression: "flustered" }],
          },
          {
            id: "option-2",
            text: "Shrug.",
            selection: { kind: "action", text: "You shrug." },
            segments: [{ speaker: "", text: "He looks away." }],
          },
        ],
      },
    ],
    choiceCanon: {},
    musicMood: "tense",
    readThrough: 0,
    written: { at: "2026-10-28T10:00:00.000Z", connectionId: "conn", model: "model" },
    rewrites: 0,
    ...changes,
  };
}

const texts = (timeline: ReturnType<typeof buildTimeline>) => timeline.lines.map((line) => line.segment.text);

test("a pending choice waits at its line; a pick splices in the selection (her words or narration) and the branch", () => {
  const open = buildTimeline(beat(), {}, "Mira");
  assert.deepEqual(texts(open), ["Rain on the dome.", "You came back.", "I shouldn't have.", "Stay."]);
  assert.equal(open.pending.get(1)?.id, "choice-1");

  const picked = buildTimeline(beat(), { "choice-1": "option-1" }, "Mira");
  assert.deepEqual(texts(picked), [
    "Rain on the dome.",
    "You came back.",
    "You were alone.",
    "Unscientific.",
    "I shouldn't have.",
    "Stay.",
  ]);
  assert.equal(picked.pending.size, 0);
  assert.equal(picked.lines[2]!.segment.speaker, "Mira", "a dialogue selection is the protagonist's line");
  assert.deepEqual(
    picked.lines.slice(2, 4).map((line) => [line.kind, line.main]),
    [
      ["selection", 1],
      ["branch", 1],
    ],
  );
  const shrug = buildTimeline(beat(), { "choice-1": "option-2" }, "Mira");
  assert.equal(shrug.lines[2]!.segment.speaker, "", "an action selection is narration");
});

test("first play is canon: a resumed read keeps the pick, a replay offers it again, a big choice never changes", () => {
  const read = beat({ choiceCanon: { "choice-1": "option-2" } });
  assert.deepEqual(initialPicks(read, false), { "choice-1": "option-2" });
  assert.equal(buildTimeline(read, initialPicks(read, false), "Mira").pending.size, 0);
  assert.equal(buildTimeline(read, initialPicks(read, true), "Mira").pending.get(1)?.id, "choice-1");

  const big = beat({
    choices: [
      {
        ...beat().choices[0]!,
        kind: "big",
        at: 3,
        options: beat().choices[0]!.options.map((option) => ({ ...option, segments: [] })),
      },
    ],
    choiceCanon: { "choice-1": "option-1" },
  });
  const replay = buildTimeline(big, initialPicks(big, true), "Mira");
  assert.equal(replay.pending.size, 0, "a made big choice is kept on a replay");
  assert.equal(replay.lines.at(-1)!.segment.text, "You were alone.");
});

test("skip-read lands on the first line not read before, or on a choice, and never skips an unread line", () => {
  const timeline = buildTimeline(beat({ choices: [] }), {}, "Mira");
  assert.equal(skipTarget(timeline, 0, 0), 0, "nothing read before: nothing to skip");
  assert.equal(skipTarget(timeline, 0, 2), 2, "stops on the line at readThrough");
  assert.equal(skipTarget(timeline, 0, 3), 3, "everything read: the last line");
  const waiting = buildTimeline(beat(), {}, "Mira");
  assert.equal(skipTarget(waiting, 0, 3), 1, "stops where a choice waits");
  assert.equal(skipTarget(waiting, 1, 3), 1, "never past a pending choice");
  assert.equal(openingLine(timeline, 2, false), 2, "a resumed first read opens where it stopped");
  assert.equal(openingLine(timeline, 3, true), 0, "a replay opens at the start");
});

test("Ease off cuts the beat at its segment, drops the server's marker, and ends on the aftermath line", () => {
  const segments = [
    ...beat().segments,
    { speaker: "", text: "[The scene was cut short by the player. Continue from its aftermath without depicting it.]" },
  ];
  const cut = buildTimeline(beat({ segments, easedOff: { at: 1 } }), {}, "Mira");
  assert.deepEqual(
    cut.lines.map((line) => line.kind),
    ["segment", "segment", "aftermath"],
  );
  assert.equal(cut.pending.size, 0, "no choice after the cut");
  assert.equal(cut.lines.at(-1)!.main, 1);
  // A declined scene eased off before it was written: only the aftermath, at segment 0.
  const declined = buildTimeline(beat({ segments: [], choices: [], easedOff: { at: 0 } }), {}, "Mira");
  assert.deepEqual(
    declined.lines.map((line) => [line.kind, line.main]),
    [["aftermath", 0]],
  );
});

test("an Ease off on a branch line keeps that pick's selection and branch, as the server's canon does", () => {
  const marker = "[The scene was cut short by the player. Continue from its aftermath without depicting it.]";
  // Eased off while reading the branch of choice-1 (at 1): the cut is segment 1, and the pick was made before it.
  const cut = beat({
    segments: [...beat().segments, { speaker: "", text: marker }],
    choiceCanon: { "choice-1": "option-1" },
    easedOff: { at: 1 },
  });
  const canon = canonicalSegments({ ...cut, effects: {}, applied: {} }, "Mira")!
    .map((segment) => segment.text)
    .filter((text) => !text.startsWith("["));
  assert.deepEqual(canon, ["Rain on the dome.", "You came back.", "You were alone.", "Unscientific."]);
  // The resumed first read, and a replay (where a small choice before the cut is offered again).
  for (const replay of [false, true]) {
    const timeline = buildTimeline(cut, initialPicks(cut, replay), "Mira");
    assert.deepEqual(
      timeline.lines.filter((line) => line.kind !== "aftermath").map((line) => line.segment.text),
      canon,
      `the backlog and the replay show the canon (replay: ${replay})`,
    );
    assert.deepEqual(
      timeline.lines.map((line) => [line.kind, line.main]),
      [
        ["segment", 0],
        ["segment", 1],
        ["selection", 1],
        ["branch", 1],
        ["aftermath", 1],
      ],
    );
    assert.equal(timeline.lines[2]!.segment.speaker, "Mira");
    assert.equal(timeline.pending.size, 0, "nothing is offered at the cut");
  }
  // This read's own pick on a replay is the one it shows.
  assert.equal(buildTimeline(cut, { "choice-1": "option-2" }, "Mira").lines[2]!.segment.text, "You shrug.");
});

test("a `locked` refusal of a route chapter's scene is its love interest's rupture; nothing else is", () => {
  assert.equal(ruptureHold("locked", { kind: "route", li: CASSIAN.id }), CASSIAN.id);
  assert.equal(ruptureHold("locked", { kind: "repair", li: CASSIAN.id }), null);
  assert.equal(ruptureHold("locked", { kind: "main" }), null);
  assert.equal(ruptureHold("conflict", { kind: "route", li: CASSIAN.id }), null);
  assert.equal(ruptureHold(null, null), null);
});

test("the face on stage is his latest line's; narration keeps it; a first name finds him", () => {
  const timeline = buildTimeline(beat({ choices: [] }), {}, "Mira");
  // A future love interest's turn must not reveal him during the opening narration.
  assert.deepEqual(onStageAt(timeline.lines, 0, LIS), { li: null, face: "", speaking: false });
  const alone = buildTimeline(
    beat({
      choices: [],
      segments: [
        { speaker: "", text: "Rain." },
        { speaker: "Mira", text: "Alone again." },
      ],
    }),
    {},
    "Mira",
  );
  assert.deepEqual(onStageAt(alone.lines, 1, LIS), { li: null, face: "", speaking: false }, "nobody in the scene");
  assert.deepEqual(onStageAt(timeline.lines, 1, LIS), { li: ILVAR, face: "cold", speaking: true });
  assert.deepEqual(onStageAt(timeline.lines, 2, LIS), { li: ILVAR, face: "cold", speaking: false });
  assert.deepEqual(onStageAt(timeline.lines, 3, LIS), { li: ILVAR, face: "tender", speaking: true });
  assert.deepEqual(voiceOf({ speaker: "Mira", text: "…", thought: true }, LIS, "Mira Vale"), {
    kind: "protagonist",
    thought: true,
  });
  assert.deepEqual(voiceOf({ speaker: "", text: "…", thought: true }, LIS, "Mira Vale"), {
    kind: "protagonist",
    thought: true,
  });
  assert.deepEqual(voiceOf({ speaker: "Ilvar", text: "…", thought: true }, LIS, "Mira Vale"), {
    kind: "li",
    li: ILVAR,
    thought: true,
  });
  assert.deepEqual(voiceOf({ speaker: "The Warden", text: "…" }, LIS, "Mira Vale"), {
    kind: "other",
    name: "The Warden",
    thought: false,
  });
});

test("a chapter opens at its first node not read to the end; grants sum by love interest", () => {
  assert.equal(
    openingNode([
      { i: 0, state: "read" },
      { i: 1, state: "ready" },
      { i: 2, state: "unwritten" },
    ]),
    1,
  );
  assert.equal(
    openingNode([
      { i: 0, state: "read" },
      { i: 1, state: "read" },
    ]),
    0,
    "a finished chapter replays from the start",
  );
  assert.deepEqual(
    sumGrants([
      { source: "beat", starlight: 30 },
      { source: "chapter", starlight: 160 },
      { source: "lead", li: ILVAR.id, affection: 150 },
      { source: "foil", li: CASSIAN.id, affection: 60 },
    ]),
    {
      starlight: 190,
      affection: [
        { li: ILVAR.id, amount: 150 },
        { li: CASSIAN.id, amount: 60 },
      ],
    },
  );
});

const option = (label: string, text: string, answer?: string) => ({
  label,
  selection: { kind: "dialogue" as const, text },
  ...(answer ? { segments: [{ speaker: "Ilvar", text: answer, expression: "angry" as const }] } : {}),
});
const stances = (answered?: "press") => ({
  press: option("Make him answer.", "Why?", answered === "press" ? "Fine." : undefined),
  hold: option("Wait.", "I'm here."),
  yield: option("Let go.", "Not tonight."),
  reveal: option("Tell him.", "I was scared."),
});

function confrontation(changes: Partial<ConfrontationView> = {}): ConfrontationView {
  const {
    segments: _segments,
    choices: _choices,
    choiceCanon: _canon,
    ...rest
  } = beat({ i: 2, kind: "confrontation" });
  return {
    ...rest,
    li: ILVAR.id,
    opening: [{ speaker: "", text: "The dome again." }],
    rounds: [{ round: 1, his: [{ speaker: "Ilvar", text: "Say it.", expression: "cold" }], options: stances() }],
    ...changes,
  };
}

test("a Confrontation is a beat of stances: its mainline is the opening, each round's lines, then the ending", () => {
  const first = readerBeat({ beat: beat(), confrontation: confrontation() });
  assert.equal(first.confrontation?.li, ILVAR.id);
  const open = buildTimeline(first.beat, initialPicks(first.beat, false), "Mira");
  assert.deepEqual(texts(open), ["The dome again.", "Say it."]);
  // Round 1's four stances wait at its last line, in a fixed order, under their own labels.
  const waiting = open.pending.get(1)!;
  assert.equal(waiting.id, "round-1");
  assert.deepEqual(
    waiting.options.map((item) => `${item.id}:${item.text}`),
    ["press:Make him answer.", "hold:Wait.", "yield:Let go.", "reveal:Tell him."],
  );

  // After the stance: the pick is canon (kept on a replay too), its answer follows, then round 2 and the ending.
  const played = confrontation({
    rounds: [
      { round: 1, his: [{ speaker: "Ilvar", text: "Say it." }], options: stances("press"), picked: "press" },
      { round: 2, his: [{ speaker: "Ilvar", text: "It was never the data.", expression: "hurt" }], options: stances() },
    ],
    ending: { kind: "truth", segments: [{ speaker: "Ilvar", text: "I left first." }] },
  });
  const read = confrontationBeat(played);
  for (const replay of [false, true]) {
    const lines = buildTimeline(read, initialPicks(read, replay), "Mira");
    assert.deepEqual(texts(lines), [
      "The dome again.",
      "Say it.",
      "Why?",
      "Fine.",
      "It was never the data.",
      "I left first.",
    ]);
    // The mainline the server counts read: opening 0, round 1 at 1 (its stance and answer share it), round 2 at 2.
    assert.deepEqual(
      lines.lines.map((line) => line.main),
      [0, 1, 1, 1, 2, 3],
    );
    assert.equal(lines.pending.get(4)?.id, "round-2");
  }
  // A plain beat stays itself.
  assert.equal(readerBeat({ beat: beat() }).confrontation, undefined);
  assert.throws(() => readerBeat({}));
});

test("a Closer is a beat of its own four answers, in their order, with the same mainline (#1938)", () => {
  const answers = {
    // Out of order on the wire: the reader keeps the Closer's own order, and never offers a stance.
    ask: option("Ask why.", "Why here?"),
    mirror: option("Tell your own.", "Me too."),
    tease: option("Tease.", "You're blushing."),
    reassure: option("Stay close.", "I'm here."),
    press: option("A stance.", "Not a Closer's."),
  } as ConfrontationView["rounds"][number]["options"];
  const view = confrontation({
    kind: "closer",
    rounds: [{ round: 1, his: [{ speaker: "Ilvar", text: "I used to come here alone." }], options: answers }],
  });
  const served = readerBeat({ beat: beat(), confrontation: view }).beat;
  const open = buildTimeline(served, initialPicks(served, false), "Mira");
  assert.deepEqual(texts(open), ["The dome again.", "I used to come here alone."]);
  assert.deepEqual(
    open.pending.get(1)!.options.map((item) => item.id),
    ["reassure", "tease", "mirror", "ask"],
  );
});

test("a round with no lines of its own still gets a line for its stances, so no two rounds share one", () => {
  const read = confrontationBeat(
    confrontation({
      opening: [],
      rounds: [
        { round: 1, his: [], options: stances("press"), picked: "press" },
        { round: 2, his: [], options: stances() },
      ],
    }),
  );
  assert.deepEqual(
    read.choices.map((choice) => choice.at),
    [0, 1],
  );
});

test("each line's ref names its version of the beat, so a rewrite never replays the old voice", () => {
  const picked = beat({ choiceCanon: { "choice-1": "option-1" } });
  const timeline = buildTimeline(picked, initialPicks(picked, false), "Mira");
  const refs = timeline.lines.map((_, index) => lineRef(timeline, index, "main-1/0r0"));
  assert.deepEqual(refs, [
    "main-1/0r0/0",
    "main-1/0r0/1",
    "main-1/0r0/1:option-1+0",
    "main-1/0r0/1:option-1+1",
    "main-1/0r0/2",
    "main-1/0r0/3",
  ]);
  assert.equal(voiceCacheKey("r-key", lineRef(timeline, 1, "main-1/0r1")), "otome-forge:r-key:main-1/0r1/1");
});

test("#2924: Edit lines finds each line where it is saved, offers the cast and the scene's speakers, and sends only changes", () => {
  const picked = beat({ choiceCanon: { "choice-1": "option-1" } });
  const timeline = buildTimeline(picked, initialPicks(picked, false), "Mira");
  const addresses = timeline.lines.map((_, index) => lineAddress(timeline, index));
  assert.deepEqual(addresses, [
    { at: 0 },
    { at: 1 },
    null,
    { choice: "choice-1", option: "option-1", at: 0 },
    { at: 2 },
    { at: 3 },
  ]);
  assert.equal(lineAddress(buildTimeline(beat({ easedOff: { at: 1 } }), {}, "Mira"), 2), null, "the aftermath");
  timeline.lines.forEach((line, index) => {
    if (addresses[index]) assert.equal(lineAt(picked, addresses[index]!), line.segment, `line ${index}`);
  });

  const lines = [...picked.segments, { speaker: "Ilvar", text: "A first name." }, { speaker: "Porter", text: "Bags?" }];
  const speakers = lineSpeakers("Mira", [...LIS, { name: "Sage" }, { name: " Mira " }], lines);
  assert.deepEqual(speakers, ["Mira", "Ilvar Thorne", "Cassian", "Sage", "Porter"], "each once; a first name is his");
  assert.deepEqual(
    [...picked.segments, lines[4]!, lines[5]!, { speaker: "", text: "Hm.", thought: true }].map((line) =>
      speakerPick(line, speakers),
    ),
    ["narration", "say:1", "think:0", "say:1", "say:1", "say:4", "think:0"],
  );

  const [rain, ilvar, mira] = picked.segments;
  assert.equal(lineEditOf(ilvar!, { at: 1 }, "say:1", " You came back. ", speakers), null, "nothing changed");
  assert.deepEqual(
    lineEditOf(ilvar!, { at: 1 }, "say:1", "You came home.", speakers),
    { at: 1, speaker: "Ilvar Thorne", text: "You came home.", thought: false },
    "new words keep the speaker as written",
  );
  assert.deepEqual(lineEditOf(picked.segments[3]!, { at: 3 }, "think:1", "Stay.", speakers), {
    at: 3,
    speaker: "Ilvar",
    text: "Stay.",
    thought: true,
  });
  assert.deepEqual(lineEditOf(ilvar!, { at: 1 }, "say:2", "You came back.", speakers), {
    at: 1,
    speaker: "Cassian",
    text: "You came back.",
    thought: false,
  });
  assert.deepEqual(lineEditOf(mira!, { at: 2 }, "narration", "She shouldn't have.", speakers), {
    at: 2,
    speaker: "",
    text: "She shouldn't have.",
    thought: false,
  });
  assert.deepEqual(
    lineEditOf({ speaker: "", text: "Hm.", thought: true }, { at: 4 }, "say:0", "Hm.", speakers),
    { at: 4, speaker: "Mira", text: "Hm.", thought: false },
    "her unnamed thought said aloud is hers by name",
  );
  assert.deepEqual(lineEditOf(rain!, { choice: "choice-1", option: "option-2", at: 0 }, "say:4", "Rain.", speakers), {
    choice: "choice-1",
    option: "option-2",
    at: 0,
    speaker: "Porter",
    text: "Rain.",
    thought: false,
  });
});

test("a place's picture is found by its name, and only a ready paint has one", () => {
  const places = [
    { name: "The Observation Room", tags: "dome", art: { state: "ready" as const, at: "", url: "/gallery/1.png" } },
    { name: "The Lab", tags: "glass", art: { state: "waiting-consent" as const, at: "" } },
  ];
  assert.equal(readyUrl(placeEntry(places, "the observation  room")?.art), "/gallery/1.png");
  assert.equal(readyUrl(placeEntry(places, "THE-observation-room")?.art), "/gallery/1.png");
  assert.equal(placeEntry([{ name: "Dottore’s wing 4", tags: "lab" }], "dottore's wing 4")?.name, "Dottore’s wing 4");
  assert.equal(placeEntry([{ name: "Dottore’s wing 4", tags: "lab" }], "Dottore’s wing 5"), null);
  assert.equal(readyUrl(placeEntry(places, "The Lab")?.art), null);
  assert.equal(placeEntry(places, "Elsewhere"), null);
  assert.equal(placeEntry(null, "The Lab"), null);
});

test("reversing a room and its building finds the same picture unless both names have their own", () => {
  const room = { name: "Dome, East Tower", tags: "glass", art: { state: "ready" as const, at: "", url: "/dome.png" } };
  const tower = { ...room, name: "East Tower, Dome", art: { ...room.art, url: "/tower.png" } };
  const pending = { name: tower.name, tags: tower.tags };
  assert.equal(placeEntry([room], tower.name), room);
  assert.equal(placeEntry([room, tower], tower.name), tower);
  assert.equal(placeEntry([room, pending], tower.name), pending);
  assert.equal(placeEntry([pending, tower], room.name), tower);
  assert.equal(placeEntry([pending, tower], tower.name), tower);
  assert.equal(placeEntry([room], "West Tower, Dome"), null);

  const segments = [room, tower].map(({ name }) => ({ speaker: "", text: "Rain.", place: name }));
  const timeline = buildTimeline(beat({ segments, choices: [] }), {}, "Mira");
  assert.equal(cgOnLine(timeline, { at: 0 }, 1, [room]), true);
  assert.equal(cgOnLine(timeline, { at: 0 }, 1, [room, tower]), false);
});

test("a key image shows from its line until the scene moves to another place, and again on going back (0.21.1)", () => {
  const scene = beat({
    choices: [],
    segments: [
      { speaker: "", text: "Rain on the dome.", place: "The Observation Room, East Tower" },
      { speaker: "Ilvar Thorne", text: "You came back.", expression: "cold" },
      { speaker: "Ilvar", text: "Stay.", expression: "tender" },
      { speaker: "", text: "The lens hums.", place: "East Tower, the observation room" },
      { speaker: "Mira", text: "And then I ran." },
      { speaker: "", text: "The corridor is cold.", place: "The Lower Corridor" },
      { speaker: "Ilvar", text: "Wait." },
    ],
  });
  const timeline = buildTimeline(scene, {}, "Mira");
  const shown = (cg: { at: number } | null) => timeline.lines.map((_, index) => cgOnLine(timeline, cg, index));
  assert.deepEqual(
    shown({ at: 1 }),
    [false, true, true, true, true, false, false],
    "from its line; the same room named again keeps it; another place ends it, for the rest of the scene",
  );
  assert.deepEqual(shown({ at: 5 }), [false, false, false, false, false, true, true], "it may open on the new place");
  assert.deepEqual(shown(null), [false, false, false, false, false, false, false]);
  assert.equal(cgOnLine(timeline, { at: 1 }, 2), true, "going back to its lines shows it again");
  assert.equal(cgOnLine(null, { at: 1 }, 2), false);
  assert.equal(cgOnLine(timeline, { at: 1 }, 99), false);

  // A scene with no place before its key image: the first place named after it is a change of background.
  const unplaced = beat({
    choices: [],
    segments: [
      { speaker: "", text: "Dark." },
      { speaker: "Ilvar", text: "Here." },
      { speaker: "", text: "Lights.", place: "The Lab" },
    ],
  });
  const plain = buildTimeline(unplaced, {}, "Mira");
  assert.deepEqual(
    plain.lines.map((_, index) => cgOnLine(plain, { at: 1 }, index)),
    [false, true, false],
  );

  // A picked option's lines carry the key image's place on: only a line that names another place ends it.
  const branched = beat({
    segments: [
      { speaker: "", text: "Rain on the dome.", place: "The Observation Room" },
      { speaker: "Ilvar Thorne", text: "You came back." },
      { speaker: "", text: "Later, the docks.", place: "The Docks" },
    ],
    choices: [
      {
        id: "choice-1",
        kind: "small",
        at: 1,
        options: [
          {
            id: "option-1",
            text: "Follow him.",
            selection: { kind: "action", text: "You follow him." },
            segments: [{ speaker: "", text: "Down the stairs.", place: "The Stairwell" }],
          },
        ],
      },
    ],
  });
  const picked = buildTimeline(branched, { "choice-1": "option-1" }, "Mira");
  assert.deepEqual(texts(picked), [
    "Rain on the dome.",
    "You came back.",
    "You follow him.",
    "Down the stairs.",
    "Later, the docks.",
  ]);
  assert.deepEqual(
    picked.lines.map((_, index) => cgOnLine(picked, { at: 1 }, index)),
    [false, true, true, false, false],
    "the branch's new place ends it too",
  );
});

test("#2509: the stage keeps the chapter's last scene looks until this scene's art answers, never another chapter's", () => {
  const suit = { worn: { id: "suit", url: "/suit.cut.png" }, expressions: {}, cut: ["/suit.cut.png"] };
  const prefix = "run-a:main-1/";
  const answered = (id: string, looks?: Record<string, typeof suit>) => ({ id, art: looks ? { looks } : {} });
  // This scene's read answered: its looks, or none (everyone in their Home look).
  assert.deepEqual(stageLooks(answered("run-a:main-1/2r0", { kai: suit }), "run-a:main-1/2r0", prefix), { kai: suit });
  assert.equal(stageLooks(answered("run-a:main-1/2r0"), "run-a:main-1/2r0", prefix), undefined);
  // The next scene of the chapter, still loading: he stays in the suit, never back in his Home look.
  assert.deepEqual(stageLooks(answered("run-a:main-1/2r0", { kai: suit }), "run-a:main-1/3r0", prefix), { kai: suit });
  // Another chapter's (main-10 is not main-1), or no read yet: Home looks.
  assert.equal(stageLooks(answered("run-a:main-10/0r0", { kai: suit }), "run-a:main-1/0r0", prefix), undefined);
  assert.equal(stageLooks(null, "run-a:main-1/0r0", prefix), undefined);
});

test("formatBacklogText formats narration, speakers, thoughts and aftermath as plain text", () => {
  const formatted = formatBacklogText(
    [
      { line: { kind: "segment", main: 0, segment: { speaker: "", text: "Rain taps the glass." } } },
      { line: { kind: "segment", main: 1, segment: { speaker: "Ilvar Thorne", text: "You're late." } } },
      {
        line: {
          kind: "segment",
          main: 2,
          segment: { speaker: "Ilvar Thorne", text: "She looks tired.", thought: true },
        },
      },
      { line: { kind: "segment", main: 3, segment: { speaker: "Mira", text: "Only by five minutes." } } },
      { line: { kind: "segment", main: 4, segment: { speaker: "Mira", text: "He noticed.", thought: true } } },
      { line: { kind: "segment", main: 5, segment: { speaker: "Baker", text: "Fresh loaves!" } } },
      { line: { kind: "aftermath", main: 6, segment: { speaker: "", text: "" } } },
    ],
    LIS,
    "Mira",
    { aftermath: "The moment passes.", yourThought: "Your thought", thinking: "thinking" },
  );
  assert.equal(
    formatted,
    [
      "Rain taps the glass.",
      "Ilvar Thorne: You're late.",
      "Ilvar Thorne (thinking): She looks tired.",
      "Mira: Only by five minutes.",
      "Your thought: He noticed.",
      "Baker: Fresh loaves!",
      "The moment passes.",
    ].join("\n\n"),
  );
});

test("#3154: a picture asked for in a picked option shows from that line on, and never when another option is picked", () => {
  const option = (id: string, line: string) => ({
    id,
    text: id,
    selection: { kind: "action" as const, text: `You ${id}.` },
    segments: [
      { speaker: "", text: line },
      { speaker: "Ilvar", text: "Well." },
    ],
  });
  const scene = beat({
    segments: [
      { speaker: "", text: "Rain on the dome.", place: "The Observation Room" },
      { speaker: "Ilvar", text: "Stay?" },
      { speaker: "", text: "The lens hums." },
    ],
    choices: [{ id: "choice-1", kind: "small", at: 1, options: [option("stay", "Warm."), option("go", "Cold.")] }],
  });
  const stayed = buildTimeline(scene, { "choice-1": "stay" }, "Mira");
  assert.deepEqual(cgLineAt(stayed, 1), { at: 1 });
  assert.deepEqual(
    [2, 3, 4].map((index) => cgLineAt(stayed, index)?.branch),
    [0, 1, 2].map((step) => ({ choice: "choice-1", option: "stay", step })),
  );
  assert.deepEqual(cgLineAt(stayed, 5), { at: 2, picks: { "choice-1": "stay" } }, "with the picks that led there");
  const cg = cgLineAt(stayed, 3)!;
  const shown = (timeline: ReturnType<typeof buildTimeline>) =>
    timeline.lines.map((_, index) => cgOnLine(timeline, cg, index));
  assert.deepEqual(shown(stayed), [false, false, false, true, true, true]);
  assert.deepEqual(shown(buildTimeline(scene, { "choice-1": "go" }, "Mira")), Array(6).fill(false));
  assert.deepEqual(shown(buildTimeline(scene, {}, "Mira")), [false, false, false], "nor before the choice is made");
  const eased = buildTimeline({ ...scene, easedOff: { at: 0 } }, {}, "Mira");
  assert.equal(cgLineAt(eased, eased.lines.length - 1), null, "the aftermath has no moment to paint");
});

test("#3169: a film plays in the pan's place once, waits for a player who asked, and is offered otherwise", () => {
  const at = "2026-12-31T12:00:00.000Z";
  const url = "/api/otome-forge/films/a/b.mp4";
  const film = (state: CgFilm["state"], old?: string): CgFilm => ({ state, at, ...(old ? { url: old } : {}) });
  const step = (shown: CgFilm | null, now: Partial<Parameters<typeof filmStep>[0]> = {}) =>
    filmStep({
      film: shown,
      pictureReady: true,
      intro: false,
      reducedMotion: false,
      watched: false,
      asked: false,
      waiting: false,
      speaking: false,
      canMake: true,
      loaded: true,
      ...now,
    });
  const quiet = { playing: false, held: false, offer: null };
  const playing = { ...quiet, playing: true };
  const offered = (offer: "making" | "loading" | "play" | "again", held = false) => ({ ...quiet, offer, held });

  assert.deepEqual(step(null, { intro: true, waiting: true }), quiet, "a picture without a film");
  assert.deepEqual(step(film("waiting-consent"), { waiting: true }), quiet, "the picture asks, not the film");

  // Ready as the picture comes: it plays; watched, skipped or unplayable, the pan or the scene goes on.
  assert.deepEqual(step(film("ready", url), { intro: true }), playing);
  assert.deepEqual(step(film("ready", url), { intro: true, watched: true }), quiet);
  assert.deepEqual(step(film("ready", url), { watched: true }), quiet);
  // Under reduced motion only Play starts it.
  assert.deepEqual(step(film("ready", url), { intro: true, reducedMotion: true }), offered("play"));
  assert.deepEqual(step(film("ready", url), { waiting: true, reducedMotion: true }), offered("play"));
  assert.deepEqual(step(film("ready", url), { asked: true, reducedMotion: true }), playing);

  // Not ready: nothing over the pan, then Wait, which alone holds the line, and plays it once it is ready.
  assert.deepEqual(step(film("pending"), { intro: true }), quiet);
  assert.deepEqual(step(film("pending")), offered("making"));
  assert.deepEqual(step(film("pending"), { waiting: true }), offered("making", true));
  assert.deepEqual(step(film("ready", url), { waiting: true }), playing);
  assert.deepEqual(
    step(film("ready", url), { waiting: true, speaking: true }),
    offered("making", true),
    "his line first",
  );
  assert.deepEqual(step(film("ready", url)), offered("play"), "ready while the picture still shows");

  // Failed or stopped: Try again, and nobody waits; not while the picture's own Retry makes both, or none can be made.
  assert.deepEqual(step(film("failed"), { waiting: true }), offered("again"));
  assert.deepEqual(step(film("stopped")), offered("again"));
  assert.deepEqual(step(film("failed"), { pictureReady: false }), quiet);
  assert.deepEqual(step(film("failed"), { canMake: false }), quiet);

  // After a Repaint the old film still plays as the picture comes, while the new one is made or has failed.
  assert.deepEqual(step(film("pending", url), { intro: true }), playing);
  assert.deepEqual(step(film("failed", url), { intro: true }), playing);
  assert.deepEqual(step(film("pending", url), { waiting: true }), offered("making", true));
  assert.deepEqual(step(film("pending", url), { intro: true, reducedMotion: true }), offered("play"), "until watched");
  assert.deepEqual(step(film("pending", url), { watched: true }), offered("making"));
  assert.deepEqual(step(film("failed", url), { reducedMotion: true }), offered("play"), "the old one is still there");
  assert.deepEqual(step(film("failed", url), { watched: true }), offered("again"));

  // #3214: never before its whole file is here. The pan goes on over the loading, then the reader waits on the line.
  const loading = { loaded: false };
  assert.deepEqual(step(film("ready", url), { ...loading, intro: true }), { ...quiet, late: true });
  assert.deepEqual(step(film("ready", url), { ...loading, waiting: true }), offered("loading", true));
  assert.deepEqual(step(film("ready", url), { ...loading, waiting: true, speaking: true }), offered("loading", true));
  assert.deepEqual(step(film("ready", url), { ...loading, asked: true }), offered("loading", true), "Play was tapped");
  assert.deepEqual(
    step(film("ready", url), { ...loading, asked: true, reducedMotion: true }),
    offered("loading", true),
  );
  // Nobody waits for one that only loads behind: read on after Continue, watched, or while a new one is made.
  assert.deepEqual(step(film("ready", url), loading), offered("play"));
  assert.deepEqual(step(film("ready", url), { ...loading, intro: true, watched: true }), quiet);
  assert.deepEqual(step(film("pending", url), { ...loading, intro: true }), quiet);
});
