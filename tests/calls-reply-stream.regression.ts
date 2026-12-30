import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCallCaptions,
  createCallReplyFeed,
  createCallReplyPlayer,
  readCallReplyEvents,
  takeSpeakableSegments,
  type CallCaption,
  type CallReplyEvent,
  type CallReplyTurn,
  type CallSpeechStep,
  type CallTurnStep,
} from "../packages/conversation-calls/src/engine/packages/client/src/lib/call-reply-stream.ts";
import {
  createCallTurnStreamParser,
  type CallTurnStreamEvent,
} from "../packages/conversation-calls/src/engine/packages/server/src/services/conversation/call-turn-stream.ts";
import { conversationCallInterruptionSchema } from "../sources/engine/packages/shared/dist/schemas/conversation-call.schema.js";

// Pasta-Devs/Marinara-Agents#2798: a call reply is heard while the model writes it.

test("sentences are cut where they end, never inside a [cue], with a clause fallback for long runs", () => {
  const text = "Oh. Hello there, how are you doing today? [laughs. really.] I missed you so much! And then";
  assert.deepEqual(takeSpeakableSegments(text, false), {
    segments: ["Oh. Hello there, how are you doing today?", "[laughs. really.] I missed you so much!"],
    rest: " And then",
  });
  // A sentence end the next piece may still continue (3.5, an ellipsis) waits for what follows.
  assert.deepEqual(takeSpeakableSegments("It costs about 3.", false).segments, []);
  assert.deepEqual(takeSpeakableSegments("It costs about 3.5 dollars, I think.", true).segments, [
    "It costs about 3.5 dollars, I think.",
  ]);
  // A cue is never cut, closed or still being written.
  assert.deepEqual(
    takeSpeakableSegments("That was something else. [she sighs very heavily. Long pause.] Fine. ", true).segments,
    ["That was something else.", "[she sighs very heavily. Long pause.] Fine."],
  );
  assert.deepEqual(
    takeSpeakableSegments("That was something else. [she sighs very heavily. Long pause. ", false).rest,
    " [she sighs very heavily. Long pause. ",
  );
  // A long run with no sentence end is cut at its last clause mark, else its last space.
  const clauses = `${"word ".repeat(20)}more words, ${"then ".repeat(40)}`;
  const long = takeSpeakableSegments(clauses, false);
  assert.equal(long.segments[0], `${"word ".repeat(20)}more words,`);
  assert.ok(long.segments.every((segment) => segment.length <= 180));
  assert.equal(takeSpeakableSegments("x".repeat(400), false).segments.length, 0, "no space: wait for one");
  // Chinese and Japanese end a sentence without a space.
  assert.deepEqual(takeSpeakableSegments("今日はとても良い天気ですね、本当に。散歩に行きませんか？はい", false), {
    segments: ["今日はとても良い天気ですね、本当に。散歩に行きませんか？"],
    rest: "はい",
  });
  assert.deepEqual(takeSpeakableSegments("Line one\nLine two", false).segments, ["Line one"]);
  // [cues] alone wait for the speech after them, so the cue's clip plays with it; a turn's last cue still plays.
  assert.deepEqual(takeSpeakableSegments("[laughs]\nThat was a funny joke, honestly. And", false), {
    segments: ["[laughs]\nThat was a funny joke, honestly."],
    rest: " And",
  });
  assert.deepEqual(takeSpeakableSegments("[laughs]\nHa.", true).segments, ["[laughs]\nHa."]);
  assert.deepEqual(takeSpeakableSegments("That was a funny joke, honestly. [laughs]", true).segments, [
    "That was a funny joke, honestly.",
    "[laughs]",
  ]);
  assert.deepEqual(takeSpeakableSegments("  ", true), { segments: [], rest: "" });
});

test("the server reads turns from the streamed JSON, dropping <think> blocks", () => {
  const reply = `<think>{"turns":[{"speakerName":"Nope"}]}</think>\`\`\`json
{"turns":[{"speakerName":"Alice","mode":"voice","tone":"warm","content":"Hi \\"you\\". [laughs] Caf\\u00e9?"},{"content":"before","speakerName":"Bob","mode":"text"},{"speakerName":"Alice","mode":"command","content":"[end_call]"}]}
\`\`\` trailing {"turns":[]}`;
  for (const size of [1, 3, 7, reply.length]) {
    const events: CallTurnStreamEvent[] = [];
    const parser = createCallTurnStreamParser((event) => events.push(event));
    for (let index = 0; index < reply.length; index += size) parser.push(reply.slice(index, index + size));
    const text = (turn: number) =>
      events.flatMap((event) => (event.type === "text" && event.index === turn ? [event.text] : [])).join("");
    assert.deepEqual(
      events.filter((event) => event.type !== "text"),
      [
        { type: "turn", index: 0, speakerName: "Alice", mode: "voice", tone: "warm" },
        { type: "turn_end", index: 0, tone: "warm" },
        { type: "turn", index: 1, speakerName: "Bob", mode: "text", tone: null },
        { type: "turn_end", index: 1, tone: null },
        { type: "turn", index: 2, speakerName: "Alice", mode: "command", tone: null },
        { type: "turn_end", index: 2, tone: null },
      ],
      `chunk size ${size}`,
    );
    assert.equal(text(0), 'Hi "you". [laughs] Café?');
    assert.equal(text(1), "before", "content written before the speaker waits for the turn to start");
    assert.equal(text(2), "[end_call]");
  }
});

test("a voice turn starts once its tone is read, written before or after its content", () => {
  const read = (reply: string) => {
    const events: CallTurnStreamEvent[] = [];
    const parser = createCallTurnStreamParser((event) => events.push(event));
    for (const char of reply) parser.push(char);
    return events;
  };
  // Tone after content: the content waits, then the turn starts in its tone.
  assert.deepEqual(
    read('{"turns":[{"speakerName":"Alice","mode":"voice","content":"Hi there.","tone":"whispering"}]}'),
    [
      { type: "turn", index: 0, speakerName: "Alice", mode: "voice", tone: "whispering" },
      { type: "text", index: 0, text: "Hi there." },
      { type: "turn_end", index: 0, tone: "whispering" },
    ],
  );
  // No tone at all: the turn starts when its object ends.
  assert.deepEqual(read('{"turns":[{"speakerName":"Alice","mode":"voice","content":"Hi there."}]}'), [
    { type: "turn", index: 0, speakerName: "Alice", mode: "voice", tone: null },
    { type: "text", index: 0, text: "Hi there." },
    { type: "turn_end", index: 0, tone: null },
  ]);
  // A tone written first, null included, lets the turn start as soon as its content does.
  for (const tone of ["null", '"warm"']) {
    const events: CallTurnStreamEvent[] = [];
    const parser = createCallTurnStreamParser((event) => events.push(event));
    parser.push(`{"turns":[{"speakerName":"Alice","mode":"voice","tone":${tone},"content":"Hel`);
    assert.deepEqual(events, [
      { type: "turn", index: 0, speakerName: "Alice", mode: "voice", tone: JSON.parse(tone) },
      { type: "text", index: 0, text: "Hel" },
    ]);
  }
});

type Turn = CallReplyTurn;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakePlayer(options: { stopAt?: string } = {}) {
  const log: string[] = [];
  const releases: Array<() => void> = [];
  const controller = new AbortController();
  const player = createCallReplyPlayer<Turn>({
    signal: controller.signal,
    prepare: (step) => log.push(`prepare ${step.text}`),
    speak: (step: CallSpeechStep<Turn>) =>
      new Promise((resolve) => {
        log.push(`speak ${step.text}`);
        releases.push(() => resolve(step.text === options.stopAt ? "stop" : undefined));
      }),
    runTurn: async (step: CallTurnStep<Turn>) => {
      log.push(`run ${step.turn.mode} ${step.turn.content}${step.next ? ` before ${step.next.mode}` : ""}`);
      if (step.turn.content === "[end_call]") return "stop";
    },
  });
  const finish = async () => {
    for (let round = 0; round < 50; round += 1) {
      await tick();
      releases.splice(0).forEach((release) => release());
    }
  };
  return { log, player, controller, finish, releases };
}

test(
  "streamed voice plays in order, one sentence prepared ahead; text and commands keep their place",
  { timeout: 5_000 },
  async () => {
    const { log, player, finish } = fakePlayer();
    const feed = createCallReplyFeed<Turn>(player);
    const events: CallReplyEvent<unknown>[] = [
      { type: "turn", index: 0, speakerName: "Alice", mode: "voice", tone: "warm" },
      { type: "text", index: 0, text: "Hello there, how are you today? I am " },
      { type: "text", index: 0, text: "doing fine myself. Thanks" },
      { type: "turn_end", index: 0 },
      { type: "turn", index: 1, speakerName: "Bob", mode: "text" },
      { type: "text", index: 1, text: "typed line" },
      { type: "turn_end", index: 1 },
      { type: "turn", index: 2, speakerName: "Bob", mode: "voice" },
      { type: "text", index: 2, text: "Bob speaks after the text." },
      { type: "turn_end", index: 2 },
    ];
    feed.event(events[0]!);
    feed.event(events[1]!);
    await tick();
    // The first sentence plays as soon as it is written.
    assert.deepEqual(log, ["speak Hello there, how are you today?"]);
    for (const event of events.slice(2)) feed.event(event);
    await tick();
    // The next sentence is synthesized while the first plays; the turns after the text turn wait for the saved reply.
    assert.deepEqual(log.slice(1), ["prepare I am doing fine myself."]);
    feed.finish([
      {
        speakerName: "Alice",
        mode: "voice",
        content: "Hello there, how are you today? I am doing fine myself. Thanks",
      },
      { speakerName: "Bob", mode: "text", content: "typed line" },
      { speakerName: "Bob", mode: "voice", content: "Bob speaks after the text." },
      { speakerName: "Alice", mode: "command", content: "[end_call]" },
      { speakerName: "Alice", mode: "voice", content: "Never heard." },
    ]);
    await finish();
    await player.done;
    // The command that ends the call prepares nothing after it.
    assert.deepEqual(log, [
      "speak Hello there, how are you today?",
      "prepare I am doing fine myself.",
      "speak I am doing fine myself.",
      "prepare Thanks",
      "speak Thanks",
      "run text typed line before voice",
      "prepare Bob speaks after the text.",
      "speak Bob speaks after the text.",
      "run command [end_call] before voice",
    ]);
  },
);

test(
  "a streamed voice turn the call cannot voice does not hide a saved line with the same words, nor jump the queue",
  { timeout: 5_000 },
  async () => {
    // Only Alice is on the call; the server drops "Nobody" and saves Alice's turns.
    const { log, player, finish } = fakePlayer();
    const feed = createCallReplyFeed<Turn>(player, (turn) => turn.speakerName.trim().toLowerCase() === "alice");
    for (const event of [
      { type: "turn", index: 0, speakerName: "Nobody", mode: "voice" },
      { type: "text", index: 0, text: "I will be right there for you." },
      { type: "turn_end", index: 0 },
      { type: "turn", index: 1, speakerName: "Alice", mode: "voice" },
      { type: "text", index: 1, text: "Alice waits for the saved reply." },
      { type: "turn_end", index: 1 },
    ] satisfies CallReplyEvent<unknown>[])
      feed.event(event);
    await tick();
    assert.deepEqual(log, [], "after a turn it cannot voice, the reply waits for the saved turns");
    feed.finish([
      { speakerName: "Alice", characterId: "alice", mode: "voice", content: "Alice waits for the saved reply." },
      { speakerName: "Alice", characterId: "alice", mode: "voice", content: "I will be right there for you." },
    ]);
    await finish();
    await player.done;
    assert.deepEqual(log, [
      "speak Alice waits for the saved reply.",
      "prepare I will be right there for you.",
      "speak I will be right there for you.",
    ]);

    // A speaker named in another case is the same character: heard while written, not again from the saved reply.
    // A streamed line only matches its own speaker's saved line.
    const named = fakePlayer();
    const namedFeed = createCallReplyFeed<Turn>(named.player, (turn) =>
      ["alice", "bob"].includes(turn.speakerName.trim().toLowerCase()),
    );
    for (const event of [
      { type: "turn", index: 0, speakerName: "alice", mode: "voice" },
      { type: "text", index: 0, text: "Yes, of course I will." },
      { type: "turn_end", index: 0 },
    ] satisfies CallReplyEvent<unknown>[])
      namedFeed.event(event);
    namedFeed.finish([
      { speakerName: "alice", characterId: "alice", mode: "voice", content: "Yes, of course I will." },
      { speakerName: "Bob", characterId: "bob", mode: "voice", content: "Yes, of course I will." },
    ]);
    await named.finish();
    await named.player.done;
    assert.deepEqual(named.log, [
      "speak Yes, of course I will.",
      "prepare Yes, of course I will.",
      "speak Yes, of course I will.",
    ]);
  },
);

test("the player says when it waits for a sentence that is not written yet", { timeout: 5_000 }, async () => {
  const log: string[] = [];
  const player = createCallReplyPlayer<Turn>({
    signal: new AbortController().signal,
    prepare: () => undefined,
    speak: async (step) => {
      log.push(`speak ${step.text}`);
    },
    runTurn: async () => undefined,
    waiting: () => log.push("waiting"),
  });
  const turn: Turn = { speakerName: "Alice", mode: "voice", content: "" };
  player.push({ kind: "speech", turnKey: "s0", turn, segmentIndex: 0, text: "One." });
  player.push({ kind: "speech", turnKey: "s0", turn, segmentIndex: 1, text: "Two." });
  await tick();
  player.push({ kind: "speech", turnKey: "s0", turn, segmentIndex: 2, text: "Three." });
  player.close();
  await player.done;
  // Queued sentences play straight on; the talking clip stops only while the next one is still being written.
  assert.deepEqual(log, ["waiting", "speak One.", "speak Two.", "waiting", "speak Three."]);
});

test("a reply that was not streamed plays from the saved turns the same way", { timeout: 5_000 }, async () => {
  const { log, player, finish } = fakePlayer();
  createCallReplyFeed<Turn>(player).finish([
    { speakerName: "Alice", mode: "voice", content: "First sentence is here. Second sentence follows it." },
    { speakerName: "Alice", mode: "command", content: "[soundboard: sound=airhorn]" },
  ]);
  await finish();
  await player.done;
  assert.deepEqual(log, [
    "speak First sentence is here.",
    "prepare Second sentence follows it.",
    "speak Second sentence follows it.",
    "run command [soundboard: sound=airhorn]",
  ]);
});

test("an interruption is saved with everything the character had said", () => {
  const spokenText = `${"And then I told her all about it. ".repeat(400)}Hello?`;
  assert.equal(conversationCallInterruptionSchema.parse({ spokenText }).spokenText, spokenText);
});

test(
  "an interruption or hang-up stops the reply: nothing more is prepared, spoken or run",
  { timeout: 5_000 },
  async () => {
    const interrupted = fakePlayer({ stopAt: "The first sentence is spoken here." });
    createCallReplyFeed<Turn>(interrupted.player).finish([
      {
        speakerName: "Alice",
        mode: "voice",
        content: "The first sentence is spoken here. The second one is never heard.",
      },
      { speakerName: "Alice", mode: "command", content: "[leave_call]" },
    ]);
    await interrupted.finish();
    await interrupted.player.done;
    assert.deepEqual(interrupted.log, [
      "speak The first sentence is spoken here.",
      "prepare The second one is never heard.",
    ]);

    const hungUp = fakePlayer();
    const feed = createCallReplyFeed<Turn>(hungUp.player);
    feed.event({ type: "turn", index: 0, speakerName: "Alice", mode: "voice" });
    feed.event({ type: "text", index: 0, text: "Before the hang-up there. After it, " });
    await tick();
    hungUp.controller.abort();
    feed.event({ type: "text", index: 0, text: "nothing more plays. At all." });
    feed.event({ type: "turn_end", index: 0 });
    feed.finish([{ speakerName: "Alice", mode: "command", content: "[leave_call]" }]);
    // The playing clip stops on the same signal (speakSequence's), then nothing else runs.
    hungUp.releases.splice(0).forEach((release) => release());
    await hungUp.player.done;
    await hungUp.finish();
    assert.deepEqual(hungUp.log, ["speak Before the hang-up there."]);
  },
);

test("server-sent events are read across chunk boundaries, keepalives skipped", { timeout: 5_000 }, async () => {
  const body = [
    ": keepalive\n\n",
    'data: {"type":"turn","index":0,"speakerName":"Alice","mode":"voice","tone":null}\n\nda',
    'ta: {"type":"text","index":0,"text":"Hi"}\n\n',
    'data: {"type":"done","response":{"turns":[]}}\n\n',
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of body) controller.enqueue(new TextEncoder().encode(piece));
      controller.close();
    },
  });
  const events = [];
  for await (const event of readCallReplyEvents(new Response(stream))) events.push(event.type);
  assert.deepEqual(events, ["turn", "text", "done"]);
});

// Pasta-Devs/Marinara-Agents#2941: your own words show on the call screen, each caption with its own turn.
test("your caption shows the newest turn's words: partial, then the line sent, never an older turn's", () => {
  const shown: (CallCaption | null)[] = [];
  const captions = createCallCaptions((caption) => shown.push(caption));

  // Browser speech recognition: the words so far, then the line the model is sent.
  const first = captions.begin();
  captions.show(first, "I'm going to ", true);
  assert.deepEqual(shown.at(-1), { turn: first, text: "I'm going to", partial: true });
  captions.show(first, "I'm going to bed");
  assert.deepEqual(shown.at(-1), { turn: first, text: "I'm going to bed", partial: false });

  // The next turn has begun when the first one's saved line comes back from the server: it does not cover the next.
  const second = captions.begin();
  captions.show(second, "Good ", true);
  captions.show(first, "I'm going to bed");
  assert.deepEqual(shown.at(-1), { turn: second, text: "Good", partial: true });
  // A turn that sends nothing takes its words away.
  captions.show(second, null);
  assert.equal(shown.at(-1), null);

  // A line typed before a recorded clip clears the caption when its reply starts; the clip's transcript (Whisper)
  // shows when the server sends it, before the reply. The typed line cannot clear it afterwards.
  const typed = captions.begin();
  const clip = captions.begin();
  captions.show(typed, "I'm going to bed");
  captions.show(typed, null);
  assert.equal(shown.at(-1), null);
  captions.show(clip, "I'm going to bet");
  captions.show(typed, null);
  assert.deepEqual(shown.at(-1), { turn: clip, text: "I'm going to bet", partial: false });
});
