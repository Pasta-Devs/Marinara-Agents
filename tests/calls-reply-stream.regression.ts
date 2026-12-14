import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCallReplyFeed,
  createCallReplyPlayer,
  readCallReplyEvents,
  takeSpeakableSegments,
  type CallReplyEvent,
  type CallReplyTurn,
  type CallSpeechStep,
  type CallTurnStep,
} from "../packages/conversation-calls/src/engine/packages/client/src/lib/call-reply-stream.ts";
import {
  createCallTurnStreamParser,
  type CallTurnStreamEvent,
} from "../packages/conversation-calls/src/engine/packages/server/src/services/conversation/call-turn-stream.ts";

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
