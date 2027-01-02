// Otome Hearth's Home: one message of the day per love interest per local day, across midnight in two zones and
// under requests that arrive together; a rupture makes the note curt and the lines cold; P16 and P15 carry the `home`
// wording (SFW whatever the Heat), the knowledge boundary, and P15 the comfort rule word for word;
// the note recalls as his own reader; line packs are background "ensure" jobs that backfill every love interest once,
// catch a new stage, never write a pack twice, and wait out a failure; the cut-out is made once and a failed one is
// never tried again; Home set and the unread count; tap annoyance, line picking and the typing delay (pure). A
// rupture that opens or is repaired later the same day replaces the day's note once; the note's recall is framed as
// what he may know; the small hours are late night and the note's day is the request's own instant; P15 keeps no
// question and its comfort lines are warmth only; a debug request folds into a line-pack job that waits; his face on
// Home follows a tap, then his note, then a rupture, and a tap line is voiced under a ref of its own words. Your
// thoughts… (#2127) are saved trimmed with no model call, cleared by empty text, refused over THOUGHTS_MAX and for a
// run that does not exist, and read back on Home.
// Goodnight (#2587): a reply becomes spoken lines and sound lines by the story's settings (pure); it opens at level 5
// with him and never during a rupture, and changes nothing in the state; one a night per love interest and local day,
// on the story's scene connection, with the earlier nights' gists; a failed call saves nothing, a night of a few words
// among them; its prompt carries each line only under its setting, and the note's stays without any of them; a night
// saved after its run was deleted is removed again, and one that cannot be is never dropped silently.
import assert from "node:assert/strict";
import { lookPng } from "./fixtures/otome-look-png.ts";
import test from "node:test";
import type { CapabilityLanguageModelMessage } from "@marinara-engine/shared";
import { forgeKnowledgeBoundary } from "@forge-kit/story-memory-integration.mjs";
import { forgeTimeZoneRoutes } from "@forge-kit/time-zone-server.mjs";
import type {
  Grievance,
  StageLines,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import { defaultContent } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import { levelFloor } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import {
  GOODNIGHT_LEVEL,
  GOODNIGHT_LINES_MAX,
  GOODNIGHT_WORDS_MIN,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/goodnight.ts";
import {
  LINE_COUNTS,
  THOUGHTS_MAX,
  sentenceCount,
  timeOfDayOf,
  wordCount,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/home.ts";
import { tapLineRef } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/audio.ts";
import {
  homeFace,
  isAnnoyed,
  pickLine,
  recordTap,
  tapFace,
  tapMode,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/tap-mood.ts";
import { typingDelay } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/typing-delay.ts";
import {
  createCutoutClient,
  cutoutsSettled,
  queueCutouts,
  type CutoutClient,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cutout.ts";
import { createBackgroundQueue } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import { galleryRefIds } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/image-client.ts";
import {
  COMFORT_RULE,
  goodnightMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { runForeground } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import {
  normalizeGoodnightReply,
  type GoodnightReading,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/goodnight.ts";
import {
  LINE_RETRY_MS,
  ensureLinePacks,
  normalizeLinePack,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/lines.ts";
import {
  checkNote,
  noteDay,
  serveNote,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/note.ts";
import type {
  OtomeReply,
  RouteHandler,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  RUN_DOC_KINDS,
  chatId,
  goodnightId,
  noteId,
  playerId,
  runDocTarget,
  runIdOf,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { normalizeThread } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/phone/chat.ts";
import {
  registerHomeRoutes,
  type HomeRouteDeps,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/home.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeState } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { KAI, MIR, SOL, json, storyWorld } from "./fixtures/otome-forge-story.ts";

type Messages = CapabilityLanguageModelMessage[];
// #2066: a story prompt opens with the shared story context, then its own instructions: both are system messages.
const system = (messages: Messages) =>
  messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
const isNote = (messages: Messages) => system(messages).includes("message of the day");
const isPack = (messages: Messages) => system(messages).includes("pre-written Home lines");

const noteReply = (text = "The lamp room was warm today. I left the kettle on for you.") => ({
  text,
  face: "tender",
  mood: { word: "restless", reason: "the north light again tonight" },
});

const lines = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix} line ${index + 1}.`);
const times = (zone: string) => ({
  morning: lines(`${zone} morning`, 3),
  day: lines(`${zone} day`, 3),
  night: lines(`${zone} night`, 3),
});
function packReply(name = "Kai") {
  return {
    tap: {
      head: times(`${name} head`),
      cheek: times(`${name} cheek`),
      hand: times(`${name} hand`),
      heart: times(`${name} heart`),
    },
    annoyed: lines(`${name} annoyed`, 4),
    cold: lines(`${name} cold`, 6),
    comfort: lines(`${name} comfort`, 8),
    claw: {
      cheer: lines(`${name} cheer`, 4),
      cheat: lines(`${name} cheat`, 3),
      win: lines(`${name} win`, 3),
      miss: lines(`${name} miss`, 3),
      plush: lines(`${name} plush`, 3),
    },
    kitty: {
      start: lines(`${name} kitty start`, 2),
      good: lines(`${name} kitty good`, 3),
      cheat: lines(`${name} kitty cheat`, 3),
      caught: lines(`${name} kitty caught`, 2),
      win: lines(`${name} kitty win`, 3),
      lose: lines(`${name} kitty lose`, 3),
    },
    pinball: {
      start: lines(`${name} pinball start`, 2),
      turn: lines(`${name} pinball turn`, 2),
      cheer: lines(`${name} pinball cheer`, 2),
      good: lines(`${name} pinball good`, 3),
      proud: lines(`${name} pinball proud`, 2),
      oops: lines(`${name} pinball oops`, 2),
      win: lines(`${name} pinball win`, 3),
      lose: lines(`${name} pinball lose`, 3),
      draw: lines(`${name} pinball draw`, 2),
    },
    cook: {
      start: lines(`${name} cook start`, 2),
      hit: lines(`${name} cook hit`, 3),
      miss: lines(`${name} cook miss`, 3),
      burnt: lines(`${name} cook burnt`, 2),
      fine: lines(`${name} cook fine`, 2),
      delicious: lines(`${name} cook delicious`, 2),
    },
  };
}

/** The love interest a line-pack prompt is for. */
const packName = (messages: Messages) => /Home lines of ([^,]+),/.exec(system(messages))?.[1] ?? "Kai";

/** Answers every call: a note for P16, a pack for P15 (named after whoever it is for). */
const answers = (note: () => Record<string, unknown> = () => noteReply()) =>
  Array.from({ length: 40 }, () => (messages: Messages) => {
    if (isNote(messages)) return json(note());
    if (isPack(messages)) return json(packReply(packName(messages)));
    throw new Error("unexpected prompt");
  });

/** The Home routes on a fake router, wrapped in the kit's time zones as server-entry wraps them. */
function homeRoutes(deps: HomeRouteDeps, runKey: string) {
  const routes = new Map<string, RouteHandler>();
  registerHomeRoutes(
    forgeTimeZoneRoutes({
      get: (path: string, handler: RouteHandler) => routes.set(`GET ${path}`, handler),
      post: (path: string, handler: RouteHandler) => routes.set(`POST ${path}`, handler),
    }),
    deps,
  );
  return async (
    method: "GET" | "POST",
    path: string,
    {
      body = {},
      params = {},
      timeZone = "UTC",
    }: { body?: object; params?: Record<string, string>; timeZone?: string } = {},
  ) => {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is registered`);
    let status = 200;
    let payload: unknown;
    const reply: OtomeReply = {
      status(code) {
        status = code;
        return reply;
      },
      send(value) {
        payload = value;
        return reply;
      },
    };
    const fields = { timeZone, debugMode: true };
    const result = await handler(
      {
        method,
        url: path,
        body: method === "POST" ? { ...fields, ...body } : undefined,
        params: { run: runKey, ...params },
        query: method === "GET" ? fields : {},
      },
      reply,
    );
    return { status, body: (result === reply ? payload : result) as Record<string, any> };
  };
}

/** A forged world with Home's routes, a background lane and (optionally) a cut-out client. */
async function homeWorld(
  runKey: string,
  options: Omit<Parameters<typeof storyWorld>[0], "runKey"> = {},
  extra: Partial<HomeRouteDeps> = {},
) {
  const t = await storyWorld({ runKey, replies: answers(), ...options });
  const background = createBackgroundQueue(t.runtime);
  const deps: HomeRouteDeps = { ...t.deps, background, ...extra };
  const call = homeRoutes(deps, runKey);
  const notes = () => t.calls.filter((entry) => isNote(entry.messages));
  const packs = () => t.calls.filter((entry) => isPack(entry.messages));
  const unit = async (li: string) => (await t.store.readDoc(unitId(t.runId, li), normalizeUnit))!;
  return { ...t, background, deps, call, notes, packs, unit };
}

/** Lets queued foreground and background work run (the queues settle within a few turns). */
async function settle(runId: string, until: () => boolean | Promise<boolean> = () => false) {
  for (let round = 0; round < 200; round += 1) {
    if (await until()) return;
    await new Promise((resolve) => setImmediate(resolve));
    await runForeground(runId, async () => undefined);
  }
}

const note = (li: string, timeZone: string) => ({ body: { li }, timeZone });

// ── The message of the day ──

for (const { zone, before, after, day, next } of [
  // 23:58 and 00:01 local time, on each side of the zone's own midnight.
  {
    zone: "America/Los_Angeles",
    before: "2026-10-29T06:58:00.000Z",
    after: "2026-10-29T07:01:00.000Z",
    day: "2026-10-28",
    next: "2026-10-29",
  },
  {
    zone: "Asia/Tokyo",
    before: "2026-10-28T14:58:00.000Z",
    after: "2026-10-28T15:01:00.000Z",
    day: "2026-10-28",
    next: "2026-10-29",
  },
]) {
  test(`one note per love interest per local day, across midnight in ${zone}`, async (context) => {
    context.mock.timers.enable({ apis: ["Date"], now: Date.parse(before) });
    let count = 0;
    const t = await homeWorld(`r-note${zone === "Asia/Tokyo" ? "t" : "l"}-aaaaaa`, {
      replies: answers(() => noteReply(`Note number ${(count += 1)} for today, written in my own hand.`)),
    });

    const first = await t.call("POST", "/runs/:run/home/note", note(KAI, zone));
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.note.dayKey, day, "the day is the zone's own");
    assert.equal(first.body.note.li, KAI);
    assert.equal(first.body.note.face, "tender");
    assert.equal(first.body.note.mood.reason, "the north light again", "a long reason is cut to four words");
    assert.equal(first.body.note.connectionId, undefined, "the wire carries no connection");
    assert.ok(await t.store.readDoc(noteId(t.runId, day, KAI), (data) => data), "saved under its day");

    context.mock.timers.setTime(Date.parse(before) + 60_000);
    const again = await t.call("POST", "/runs/:run/home/note", note(KAI, zone));
    assert.equal(again.body.note.text, first.body.note.text, "a later visit the same day reads it back");
    const home = await t.call("GET", "/runs/:run/home", { timeZone: zone });
    assert.equal(home.body.note.text, first.body.note.text, "Home shows today's note");
    assert.equal(t.notes().length, 1, "one model call for the day");

    // Two requests at once for another love interest: one call, one note.
    const [a, b] = await Promise.all([
      t.call("POST", "/runs/:run/home/note", note(MIR, zone)),
      t.call("POST", "/runs/:run/home/note", note(MIR, zone)),
    ]);
    assert.equal(a.status, 200);
    assert.equal(a.body.note.text, b.body.note.text);
    assert.equal(t.notes().length, 2, "one call per love interest");

    context.mock.timers.setTime(Date.parse(after));
    const before3 = (await t.call("GET", "/runs/:run/home", { timeZone: zone })).body;
    assert.equal(before3.note, null, "a new local day has no note until it is asked for");
    const tomorrow = await t.call("POST", "/runs/:run/home/note", note(KAI, zone));
    assert.equal(tomorrow.body.note.dayKey, next);
    assert.notEqual(tomorrow.body.note.text, first.body.note.text);
    assert.equal(t.notes().length, 3);
    const prompt = t.notes().at(-1)!.messages.at(-1)!.content;
    assert.match(prompt, /RECENT NOTES[\s\S]*Note number 1 for today/, "yesterday's note is passed in, not repeated");
    assert.ok(!prompt.includes("Note number 2"), "another love interest's note is not his");
  });
}

test("P16 carries the home wording and the boundary; it recalls as his own reader", async () => {
  const recalls: unknown[] = [];
  const longCall = `RECALLED: the night on the pier. ${"They counted the lamps. ".repeat(60)}RECALLED-END`;
  const memory = {
    async recall(options: unknown) {
      recalls.push(options);
      return {
        status: { phase: "ready" as const, retryable: false },
        overview: "",
        details: [],
        // #2066: the newest small memory he holds is the one the note may draw on.
        recalls: [
          { id: "phone-0", title: "An older call", content: "OLDER-RECALL: the first message.", order: 1 },
          { id: "phone-1", title: "A call", content: longCall, order: 2 },
        ],
        text: "",
      };
    },
    maintain: async () => true,
  };
  const t = await homeWorld(
    "r-wrds-aaaaaa",
    { content: { ...defaultContent(), heat: "explicit", darkness: "dark" } },
    { memory: memory as unknown as HomeRouteDeps["memory"] },
  );
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    ledgers: { ...state.ledgers, offscreen: [{ key: "main-1", li: KAI, line: "OFFSCREEN: Kai rewired the bell." }] },
  }));
  assert.equal((await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"))).status, 200);
  const sent = t.notes()[0]!.messages;
  assert.ok(system(sent).includes(forgeKnowledgeBoundary), "the note carries the knowledge boundary");
  assert.match(system(sent), /CONTENT CONTRACT[\s\S]*Heat: SFW\./, "SFW wording whatever the Heat");
  assert.ok(!/Heat: NSFW/.test(system(sent)), "never the NSFW wording");
  assert.match(system(sent), /possessive or sharp about story events only/, "Dark only about story events");
  assert.match(system(sent), /No question that demands an answer/);
  assert.match(
    sent.at(-1)!.content,
    /What Kai may know of the story \(Kai remembers only what Kai was there for or was told; anything else reached Kai only as news, so the note never claims Kai was there\):\nRECALLED: the night on the pier/,
    "shared canon he may have been off-screen for is framed as news, never as his own memory",
  );
  assert.ok(sent.at(-1)!.content.includes(longCall), "the memory whole, its end included (#3146)");
  assert.ok(!sent.at(-1)!.content.includes("Something Kai remembers"));
  assert.match(sent.at(-1)!.content, /OFFSCREEN: Kai rewired the bell/);
  assert.match(sent.at(-1)!.content, /TODAY\n\w+day (morning|afternoon|evening|late night, after midnight)\./);
  assert.ok(!sent.at(-1)!.content.includes("HIDDEN-TRUTH"), "an unrevealed secret shows only as tells");
  assert.equal(recalls.length, 1);
  assert.deepEqual(
    [(recalls[0] as { reader?: string }).reader, (recalls[0] as { job?: string }).job],
    [KAI, "chat"],
    "recall reads as Kai's own reader, so another's private canon never reaches his note",
  );
});

test("a note that asks or runs long gets the repair turn, one that speaks of absence is kept; a decline saves nothing", async () => {
  const replies = [
    noteReply("word ".repeat(31)),
    noteReply("Did you sleep at all last night?"),
    noteReply("Where have you been all this time, I wondered."),
  ];
  const t = await homeWorld("r-chck-aaaaaa", { replies: replies.map((reply) => json(reply)) });
  const first = await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(first.status, 502, "too long then a question: bad-format");
  assert.equal(first.body.code, "bad-format");
  assert.equal(t.calls.length, 2, "one repair turn, never more");
  assert.match(t.calls[1]!.messages.at(-1)!.content, /30 words or fewer/);
  assert.equal((await t.store.listRun("note", t.runId)).length, 0, "nothing saved");
  const second = await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(second.status, 200, "the next visit writes it");
  assert.equal(second.body.note.text, "Where have you been all this time, I wondered.");

  const declined = await homeWorld("r-dcln-aaaaaa", { replies: ["", ""] });
  const refused = await declined.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(refused.status, 422);
  assert.equal(refused.body.code, "declined");
  assert.equal((await declined.store.listRun("note", declined.runId)).length, 0);
});

// ── Rupture ──

test("a rupture makes the note curt and the lines cold", async () => {
  const grievance: Grievance = {
    id: "g-north",
    li: KAI,
    by: "li",
    text: "She told the harbour master about the north light.",
    severity: "rupture",
    opened: "main-1/5",
    status: "open",
  };
  const long = noteReply("I left the lamp lit, and the kettle, and a note on the stair, because I still cannot stop.");
  const t = await homeWorld("r-rupt-aaaaaa", {
    lis: { [KAI]: { grievances: [grievance], rupture: { grievanceId: "g-north", since: "2026-10-28T09:00:00.000Z" } } },
    replies: [json(long), json(noteReply("The lamp is lit."))],
  });
  const written = await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(written.status, 200, JSON.stringify(written.body));
  assert.equal(written.body.note.text, "The lamp is lit.");
  const [firstTry, repair] = t.notes();
  assert.match(system(firstTry!.messages), /curt: one short, distant sentence of at most 14 words/);
  assert.match(firstTry!.messages.at(-1)!.content, /A rupture stands between them \(g-north\)/);
  assert.match(repair!.messages.at(-1)!.content, /14 words or fewer/, "a warm, long note is sent back");
  // A curt note is one sentence; a warm one may be two.
  const curt = checkNote(true, []);
  assert.equal(curt(noteReply("I am busy. Do not wait.")), "text must be one sentence");
  assert.equal((curt(noteReply("I am busy today.")) as { text: string }).text, "I am busy today.");
  assert.equal(
    (checkNote(false, [])(noteReply("I am busy. Do not wait.")) as { text: string }).text,
    "I am busy. Do not wait.",
  );

  const pack: StageLines = {
    stage: 1,
    tap: { head: times("head"), hand: times("hand"), heart: times("heart") },
    annoyed: lines("annoyed", 4),
    cold: lines("cold", 6),
    at: "2026-10-28T10:00:00.000Z",
  };
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    lines: { stages: { "1": pack }, fixed: null },
  }));
  const view = (await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } })).body;
  assert.equal(view.rupture, true);
  assert.equal(view.tap, null, "no warm tap line during a rupture");
  assert.deepEqual(view.annoyed, []);
  assert.deepEqual(view.cold, pack.cold, "only his cold lines");
  const home = (await t.call("GET", "/runs/:run/home")).body;
  assert.equal(home.rupture, true);
  const calm = (await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: MIR } })).body;
  assert.equal(calm.rupture, false, "a rupture is his alone");
});

test("a rupture that opens or is repaired later the same day replaces the day's note once", async () => {
  let count = 0;
  const t = await homeWorld("r-flip-aaaaaa", {
    replies: answers(() => noteReply(`The lamp is lit, note ${(count += 1)}.`)),
  });
  const warm = await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(warm.status, 200, JSON.stringify(warm.body));
  assert.equal(warm.body.note.curt, false);
  const grievance: Grievance = {
    id: "g-bell",
    li: KAI,
    by: "li",
    text: "She rang the bell he asked her not to.",
    severity: "rupture",
    opened: "main-1/4",
    status: "open",
  };
  const setRupture = (open: boolean) =>
    t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
      ...state,
      lis: {
        ...state.lis,
        [KAI]: {
          ...state.lis[KAI]!,
          grievances: [{ ...grievance, status: open ? "open" : "addressed" }],
          rupture: open ? { grievanceId: grievance.id, since: "2026-10-28T12:00:00.000Z" } : null,
        },
      },
    }));

  // A chapter opens a rupture: Home has no note until the curt one is written, and requests together write it once.
  await setRupture(true);
  const stale = (await t.call("GET", "/runs/:run/home")).body;
  assert.deepEqual([stale.rupture, stale.note], [true, null], "the warm note is stale");
  const [a, b] = await Promise.all([
    t.call("POST", "/runs/:run/home/note", note(KAI, "UTC")),
    t.call("POST", "/runs/:run/home/note", note(KAI, "UTC")),
  ]);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([a.body.note.text, a.body.note.curt], [b.body.note.text, true]);
  assert.notEqual(a.body.note.text, warm.body.note.text);
  assert.equal(t.notes().length, 2, "one more call for the rupture");
  assert.match(system(t.notes()[1]!.messages), /curt: one short, distant sentence/);
  assert.equal((await t.call("GET", "/runs/:run/home")).body.note.text, a.body.note.text, "Home shows the curt note");
  assert.equal((await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"))).body.note.text, a.body.note.text);

  // Repaired the same day: a warm note again, once; still one document for the day.
  await setRupture(false);
  assert.equal((await t.call("GET", "/runs/:run/home")).body.note, null);
  const mended = await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"));
  assert.equal(mended.body.note.curt, false);
  assert.equal(t.notes().length, 3);
  assert.equal((await t.store.listRun("note", t.runId)).length, 1);
});

test("the small hours are late night, and the note's day is the instant the request named it", async (context) => {
  // Saturday 2026-10-31, 02:00 UTC: the small hours, not Saturday evening.
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-31T02:00:00.000Z") });
  const t = await homeWorld("r-hour-aaaaaa");
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, MIR)), normalizeUnit, (unit) => ({
    ...unit,
    bible: { ...unit.bible!, birthday: "10-30" },
  }));
  assert.equal((await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"))).status, 200);
  assert.match(t.notes()[0]!.messages.at(-1)!.content, /TODAY\nSaturday late night, after midnight\.\n/);

  // A request that named its day at 23:59 on Friday and ran after midnight: Friday's note, told it is Friday evening
  // and Mireille's birthday (Friday's), never Saturday's.
  const late = await serveNote(t.deps, t.runId, MIR, { debugMode: false, now: Date.parse("2026-10-30T23:59:00.000Z") });
  assert.equal(late.dayKey, "2026-10-30");
  assert.match(t.notes()[1]!.messages.at(-1)!.content, /TODAY\nFriday evening\. Today is Mireille's birthday\./);
  assert.deepEqual(noteDay({ name: "Kai", bible: null }, { createdAt: "" }, Date.parse("2026-10-31T19:00:00.000Z")), {
    weekday: "Saturday",
    hour: 19,
    special: [],
  });
});

// ── Line packs ──

test("P15: the line-pack schema, the comfort rule and the counts", async () => {
  const at = "2026-10-28T10:00:00.000Z";
  const content = defaultContent();
  const ok = normalizeLinePack(packReply(), { stage: 2, withFixed: true, at, content });
  assert.ok(typeof ok !== "string", String(ok));
  assert.equal(ok.stage.stage, 2);
  assert.equal(ok.stage.tap.heart.night.length, LINE_COUNTS.tap);
  assert.equal(ok.stage.cold.length, LINE_COUNTS.cold);
  assert.equal(ok.fixed!.comfort.length, LINE_COUNTS.comfort);
  assert.equal(ok.fixed!.claw.cheat.length, LINE_COUNTS.claw.cheat);
  const stageOnly = normalizeLinePack(
    { ...packReply(), comfort: null, claw: null },
    { stage: 3, withFixed: false, at, content },
  );
  assert.ok(typeof stageOnly !== "string" && stageOnly.fixed === null, "a later stage writes no fixed lines");

  const tooLong = packReply();
  tooLong.cold[0] = "This line keeps going on and on far past the fourteen word limit that every line keeps.";
  assert.match(
    String(normalizeLinePack(tooLong, { stage: 1, withFixed: true, at, content })),
    /cold needs 6 distinct lines/,
  );
  const repeated = packReply();
  repeated.annoyed = ["Enough.", "enough.", "Enough", "Stop."];
  assert.match(String(normalizeLinePack(repeated, { stage: 1, withFixed: true, at, content })), /annoyed needs 4/);
  const away = packReply();
  away.tap.hand.day[1] = "Welcome back, finally.";
  const back = normalizeLinePack(away, { stage: 1, withFixed: true, at, content });
  assert.ok(
    typeof back !== "string" && back.stage.tap.hand.day[1] === "Welcome back, finally.",
    "a line about the protagonist being away is kept",
  );
  assert.match(
    String(normalizeLinePack({ ...packReply(), comfort: [] }, { stage: 1, withFixed: true, at, content })),
    /comfort needs 8/,
  );
  // A stored line is replayed on every tap or Rough day, with no way to answer it: no question, in any script.
  const asks = packReply();
  asks.tap.head.morning[0] = "Have you eaten today?";
  assert.match(
    String(normalizeLinePack(asks, { stage: 1, withFixed: true, at, content })),
    /tap\.head\.morning needs 3 distinct lines .* never ask a question \(got 2\)/,
  );
  const comfortAsks = packReply();
  comfortAsks.comfort[0] = "¿Comiste algo hoy";
  assert.match(String(normalizeLinePack(comfortAsks, { stage: 1, withFixed: true, at, content })), /comfort needs 8/);
  const rhetorical = packReply();
  rhetorical.annoyed[0] = "Again?";
  const kept = normalizeLinePack(rhetorical, { stage: 1, withFixed: true, at, content });
  assert.ok(typeof kept !== "string" && kept.stage.annoyed[0] === "Again?", "an annoyed line may be rhetorical");
});

test("line packs backfill every love interest once in the background, catch a new stage and never write twice", async () => {
  const t = await homeWorld("r-pack-aaaaaa");
  const before = await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } });
  assert.equal(before.body.ready, false, "until his pack exists, Home uses the catalog's lines");
  assert.equal(before.body.tap, null);
  assert.deepEqual(before.body.comfort, []);

  // The first Home visit queues every love interest's pack; another visit while they wait queues nothing more.
  assert.equal((await t.call("GET", "/runs/:run/home")).body.lines.ready, false, "Home never waits for the pack");
  await t.call("GET", "/runs/:run/home");
  await settle(t.runId, async () => (await t.unit(SOL)).lines?.fixed != null && t.packs().length >= 3);
  await settle(t.runId);
  assert.equal(t.packs().length, 3, "one P15 call per love interest");
  assert.ok(
    t.calls.filter((entry) => isPack(entry.messages)).every((entry) => entry.connectionId === "conn-text"),
    "on the structured job's connection (narration here)",
  );
  const sent = t.packs()[0]!.messages;
  assert.ok(system(sent).includes(COMFORT_RULE), "the comfort rule, word for word");
  assert.match(
    system(sent),
    /- comfort: [^\n]*These lines are warmth only, whatever the stage and the rules below: no darkness, possessiveness/,
    "Darkness never reaches the comfort pool (plan §1.7)",
  );
  assert.ok(system(sent).includes(forgeKnowledgeBoundary));
  assert.match(system(sent), /CONTENT CONTRACT[\s\S]*Heat: SFW\./);
  assert.match(sent.at(-1)!.content, /LOVE INTEREST\nKai \(he\/him\) — stage 1/, "his scene card");

  for (const li of [KAI, MIR, SOL]) {
    const view = (await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li } })).body;
    assert.equal(view.ready, true, li);
    assert.equal(view.stage, 1);
    assert.equal(view.tap.head.morning.length, 3);
    assert.equal(view.comfort.length, 8);
    assert.equal(view.claw.plush.length, 3);
  }
  assert.match((await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: MIR } })).body.cold[0], /^Mireille/);
  await t.call("GET", "/runs/:run/home");
  await settle(t.runId);
  assert.equal(t.packs().length, 3, "a later visit writes nothing");

  // Kai reaches stage 2: only his stage-2 pack is written, without the fixed lines, and stage 1's stays.
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, stage: 2 } },
  }));
  const stale = (await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } })).body;
  assert.equal(stale.ready, false);
  assert.equal(stale.tap.head.day[0], "Kai head day line 1.", "meanwhile the nearest stage's lines");
  await settle(t.runId, async () => !!(await t.unit(KAI)).lines?.stages["2"]);
  assert.equal(t.packs().length, 4);
  assert.ok(!system(t.packs()[3]!.messages).includes(COMFORT_RULE), "the fixed lines are written once");
  const kai = await t.unit(KAI);
  assert.ok(kai.lines?.stages["1"] && kai.lines.stages["2"]);
  assert.equal(kai.lines!.fixed!.comfort[0], "Kai comfort line 1.", "the fixed lines are never replaced");
  assert.ok(t.calls.every((entry) => entry.options?.temperature === undefined));
});

test("a failed pack waits before it is tried again", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-28T10:00:00.000Z") });
  const t = await homeWorld("r-fail-aaaaaa", { replies: ["", "", ...answers()] });
  await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } });
  await settle(t.runId, () => t.calls.length >= 2);
  await settle(t.runId);
  assert.equal(t.calls.length, 2, "a declined pack: the call and its repair turn, nothing more");
  await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } });
  await settle(t.runId);
  assert.equal(t.calls.length, 2, "not asked again at once");
  context.mock.timers.setTime(Date.parse("2026-10-28T10:00:00.000Z") + LINE_RETRY_MS + 1);
  await t.call("GET", "/runs/:run/lis/:li/lines", { params: { li: KAI } });
  await settle(t.runId, async () => !!(await t.unit(KAI)).lines);
  assert.equal(t.packs().length, 3, "tried again once the cool-down is over");
});

test("a debug request folds into a line-pack job that is still waiting, so its prompt is logged", async () => {
  const t = await homeWorld("r-dbug-aaaaaa");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  // Something else holds the connection's background slot (memory upkeep, say).
  t.background.ensure({ key: "blocker", connectionId: "conn-text", run: () => gate });
  assert.deepEqual(await ensureLinePacks(t.deps, t.runId, [KAI], { debugMode: false }), [KAI]);
  assert.deepEqual(await ensureLinePacks(t.deps, t.runId, [KAI], { debugMode: true }), [], "already waiting");
  release();
  await settle(t.runId, async () => !!(await t.unit(KAI)).lines);
  const logged = t.logs.filter((entry) => entry.level === "debugOverride" && entry.args[0] === "line-pack");
  assert.ok(logged.length >= 1 && logged.every((entry) => entry.override === true), "logged as the UI asked");
});

// ── Cut-outs ──

test("the worn look is cut out once; a failed cut-out pans and is never tried again", async () => {
  const cuts: string[] = [];
  let fail = false;
  const cutouts: CutoutClient = {
    async cutOut(url) {
      cuts.push(url);
      if (fail) throw new Error("no background remover");
      return { id: `cut${cuts.length}`, url: `/api/global-gallery/file/cut-${cuts.length}.png` };
    },
    deleteGalleryImage: async () => true,
  };
  const t = await homeWorld("r-cuts-aaaaaa", {}, { cutouts });
  const portrait = "/api/global-gallery/file/kai.png";
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait,
  }));
  const [one, two] = await Promise.all([t.call("GET", "/runs/:run/home"), t.call("GET", "/runs/:run/home")]);
  assert.deepEqual(one.body.look, { url: portrait, source: "look", cutoutState: "pending" });
  assert.equal(two.body.look.cutoutState, "pending");
  await cutoutsSettled();
  assert.deepEqual(cuts, [portrait], "made once");
  const ready = (await t.call("GET", "/runs/:run/home")).body.look;
  assert.deepEqual(ready, {
    url: portrait,
    source: "look",
    cutoutState: "ready",
    cutout: "/api/global-gallery/file/cut-1.png",
  });
  assert.equal((await t.unit(KAI)).cutouts[portrait]!.ref, "global-gallery:cut1", "a deleted run takes it along");

  fail = true;
  const repainted = "/api/global-gallery/file/kai-2.png";
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: repainted,
  }));
  await t.call("GET", "/runs/:run/home");
  await cutoutsSettled();
  const uncut = (await t.call("GET", "/runs/:run/home")).body.look;
  assert.equal(uncut.cutoutState, "uncut", "the slow pan over the uncut look");
  await cutoutsSettled();
  assert.equal(cuts.length, 2, "never tried again");

  // A cut-out left pending by a restart is never made again either.
  const orphan = "/api/global-gallery/file/kai-3.png";
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: orphan,
    cutouts: { ...unit.cutouts, [orphan]: { state: "pending", at: "2026-10-28T09:00:00.000Z" } },
  }));
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutoutState, "uncut");
  await cutoutsSettled();
  assert.equal(cuts.length, 2);
});

test("a corrected host replaces an old cut-out from its retained original, once, without deleting either image", async () => {
  const cuts: string[] = [];
  const deleted: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const cutouts: CutoutClient = {
    cleanupRevision: async () => 2,
    async cutOut(url) {
      cuts.push(url);
      await gate;
      return { id: "preserved", url: "/api/global-gallery/file/preserved.png", cleanupRevision: 2 };
    },
    async deleteGalleryImage(id) {
      deleted.push(id);
      return true;
    },
  };
  const t = await homeWorld("r-cutupgrade-aaaaaa", {}, { cutouts });
  const original = "/api/global-gallery/file/feathered-original.png";
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: original,
    portraitRef: "global-gallery:original",
    cutouts: {
      [original]: {
        state: "ready",
        at: "2026-10-28T09:00:00.000Z",
        url: "/old-cut.png",
        ref: "global-gallery:old",
        previousRefs: ["global-gallery:older"],
      },
    },
  }));
  const [one, two] = await Promise.all([t.call("GET", "/runs/:run/home"), t.call("GET", "/runs/:run/home")]);
  assert.equal(one.body.look.cutoutState, "pending", "the client polls for the corrected derivative");
  assert.equal(
    two.body.look.cutout,
    "/old-cut.png",
    "the previous derivative stays visible while its replacement is pending",
  );
  await settle(t.runId, () => cuts.length === 1);
  const pending = await t.unit(KAI);
  assert.equal(pending.portrait, original, "the paid original stays untouched");
  assert.equal(pending.cutouts[original]!.cleanupRevision, undefined, "a revision is not advanced before success");
  release();
  await cutoutsSettled();
  const ready = (await t.call("GET", "/runs/:run/home")).body.look;
  assert.equal(ready.cutout, "/api/global-gallery/file/preserved.png");
  assert.equal((await t.unit(KAI)).cutouts[original]!.cleanupRevision, 2);
  const stored = await t.unit(KAI);
  assert.deepEqual(stored.cutouts[original]!.previousRefs, ["global-gallery:older", "global-gallery:old"]);
  assert.deepEqual(
    new Set(galleryRefIds(stored)),
    new Set(["original", "preserved", "older", "old"]),
    "existing run deletion still finds every retained gallery image",
  );
  await cutoutsSettled();
  assert.deepEqual(cuts, [original], "cleanup reads the retained original once, never the damaged derivative");
  assert.deepEqual(deleted, [], "original and previous derivative bytes are retained");
});

test("an older host keeps a cached cut-out; a failed refresh keeps it visible without persisting a success revision", async () => {
  const host: { revision?: number } = {};
  const cuts: string[] = [];
  const cutouts: CutoutClient = {
    cleanupRevision: async () => host.revision,
    async cutOut(url) {
      cuts.push(url);
      throw new Error("temporary cleanup failure");
    },
    deleteGalleryImage: async () => assert.fail("no image may be deleted"),
  };
  const t = await homeWorld("r-cutfallback-bbbbbb", {}, { cutouts });
  const original = "/api/global-gallery/file/original.png";
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: original,
    cutouts: { [original]: { state: "ready", at: "old", url: "/old-cut.png", ref: "global-gallery:old" } },
  }));
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, "/old-cut.png");
  await cutoutsSettled();
  assert.deepEqual(cuts, [], "absence of the new host revision never invalidates the cache");
  host.revision = 2;
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutoutState, "pending");
  await cutoutsSettled();
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, "/old-cut.png");
  await cutoutsSettled();
  assert.deepEqual(cuts, [original], "a failed refresh is not retried by every Home poll");
  const saved = (await t.unit(KAI)).cutouts[original]!;
  assert.equal(saved.state, "ready");
  assert.equal(
    saved.cleanupRevision,
    undefined,
    "a restart can retry; no failed-attempt revision locks old art forever",
  );
});

test("a successful cleanup response must still contain the figure before it can replace the original (#3081)", async () => {
  let uploads = 0;
  let result = lookPng(true);
  const client = createCutoutClient({
    baseUrl: "http://127.0.0.1:9",
    fetch: async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === "/api/sprites/cleanup/status") return Response.json({ cleanupRevision: 2 });
      if (path === "/look.png") return new Response(lookPng(false), { headers: { "content-type": "image/png" } });
      if (path === "/api/sprites/cleanup")
        return Response.json({ cells: [{ base64: result.toString("base64") }], cleanupRevision: 2 });
      if (path === "/api/global-gallery/upload") {
        uploads++;
        return Response.json({ id: "saved", url: "/saved.png" });
      }
      assert.fail(`unexpected fetch ${path}`);
    },
  });
  for (const bad of ["empty", "specks", "faint", "head", false] as const) {
    result = lookPng(bad);
    await assert.rejects(client.cutOut("/look.png"), /cleanup/, String(bad));
  }
  result = lookPng(true).subarray(0, 40);
  await assert.rejects(client.cutOut("/look.png"), /cleanup/);
  assert.equal(uploads, 0);
  result = lookPng(true);
  assert.equal((await client.cutOut("/look.png")).url, "/saved.png");
  assert.equal(uploads, 1);
});

test("the loopback client requests repaired built-in keying only when the host advertises it", async () => {
  for (const revision of [undefined, 2]) {
    const bodies: Array<Record<string, unknown>> = [];
    let statusReads = 0;
    const client = createCutoutClient({
      baseUrl: "http://127.0.0.1:9",
      fetch: (async (url, init) => {
        const path = String(url).replace("http://127.0.0.1:9", "");
        if (path === "/api/sprites/cleanup/status") {
          statusReads += 1;
          return Response.json({ cleanupRevision: revision });
        }
        if (path === "/original.png")
          return new Response("original bytes", { headers: { "content-type": "image/png" } });
        if (path === "/api/sprites/cleanup") {
          bodies.push(JSON.parse(String(init?.body)));
          return Response.json({
            cells: [{ base64: lookPng(true).toString("base64") }],
            cleanupRevision: revision,
          });
        }
        if (path === "/api/global-gallery/upload") return Response.json({ id: "cut", url: "/cut.png" });
        assert.fail(`unexpected fetch ${path}`);
      }) as typeof globalThis.fetch,
    });
    const image = await client.cutOut("/original.png");
    await client.cleanupRevision?.();
    assert.equal(statusReads, 1, "status is cached per client/process");
    assert.equal(bodies[0]!.engine, revision === 2 ? "builtin" : "auto");
    assert.equal(image.cleanupRevision, revision);
  }
});

test("Me cleans both an existing persona base look and a newly worn outfit, retaining their originals and avatar", async () => {
  const cuts: string[] = [];
  const t = await homeWorld(
    "r-personacut-aaaaaa",
    {},
    {
      cutouts: {
        cleanupRevision: async () => 2,
        async cutOut(url) {
          cuts.push(url);
          return { url: `${url}.cut.png`, id: `persona-cut-${cuts.length}`, cleanupRevision: 2 };
        },
        deleteGalleryImage: async () => assert.fail("originals must remain"),
      },
    },
  );
  const original = "/api/global-gallery/file/persona-grey-base.png";
  const worn = "/api/global-gallery/file/persona-new-outfit.png";
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    portrait: original,
    outfits: [{ id: "my-wardrobe-0-a1", name: "New look", outfitLine: "red scarf", url: worn, at: "now" }],
  }));
  await t.call("POST", "/runs/:run/home/set", { body: { show: "me" } });
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutoutState, "pending");
  await cutoutsSettled();
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, `${original}.cut.png`);
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    wornOutfit: "my-wardrobe-0-a1",
  }));
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutoutState, "pending");
  await cutoutsSettled();
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, `${worn}.cut.png`);
  const player = (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
  assert.equal(player.portrait, original);
  assert.equal(player.outfits[0]!.url, worn);
  assert.equal(player.cutouts?.[original]?.cleanupRevision, 2);
  assert.equal(player.cutouts?.[worn]?.cleanupRevision, 2);
  assert.deepEqual(cuts, [original, worn]);
});

test("a transient cleanup-status failure can recover on the next read, while definitive older-host absence stays cached", async () => {
  for (const failure of ["network", "timeout", "server", "json", "older"] as const) {
    let reads = 0;
    const client = createCutoutClient({
      fetch: (async () => {
        reads += 1;
        if (reads === 1) {
          if (failure === "network") throw new Error("connection reset");
          if (failure === "timeout") throw new DOMException("status timed out", "TimeoutError");
          if (failure === "server") return new Response("busy", { status: 503 });
          if (failure === "json") return new Response("incomplete JSON");
          return new Response("older host", { status: 404 });
        }
        return Response.json({ cleanupRevision: 2 });
      }) as typeof globalThis.fetch,
    });
    assert.equal(await client.cleanupRevision?.(), undefined);
    assert.equal(await client.cleanupRevision?.(), failure === "older" ? undefined : 2);
    assert.equal(reads, failure === "older" ? 1 : 2);
  }
});

test("concurrent status reads share one request and later Home reads recover into real built-in cleanup", async () => {
  let reads = 0;
  let release = (_response: Response) => {};
  const response = new Promise<Response>((resolve) => (release = resolve));
  const coalesced = createCutoutClient({
    fetch: (async () => {
      reads += 1;
      return response;
    }) as typeof globalThis.fetch,
  });
  const first = coalesced.cleanupRevision?.();
  const second = coalesced.cleanupRevision?.();
  assert.equal(reads, 1);
  release(Response.json({ cleanupRevision: 2 }));
  assert.deepEqual(await Promise.all([first, second]), [2, 2]);

  const original = "/api/global-gallery/file/original-after-transient.png";
  let statusReads = 0;
  const cleanup: Array<{ engine: string; cells: Array<{ base64: string }> }> = [];
  const client = createCutoutClient({
    baseUrl: "http://127.0.0.1:9",
    fetch: (async (url, init) => {
      const path = String(url).replace("http://127.0.0.1:9", "");
      if (path === "/api/sprites/cleanup/status") {
        statusReads += 1;
        return statusReads === 1 ? new Response("busy", { status: 503 }) : Response.json({ cleanupRevision: 2 });
      }
      if (path === original) return new Response("raw original", { headers: { "content-type": "image/png" } });
      if (path === "/api/sprites/cleanup") {
        cleanup.push(JSON.parse(String(init?.body)));
        return Response.json({
          cells: [{ base64: lookPng(true).toString("base64") }],
          cleanupRevision: 2,
        });
      }
      if (path === "/api/global-gallery/upload") return Response.json({ id: "new-cut", url: "/new-cut.png" });
      assert.fail(`unexpected fetch ${path}`);
    }) as typeof globalThis.fetch,
  });
  const t = await homeWorld("r-cutretry-cccccc", {}, { cutouts: client });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: original,
    cutouts: { [original]: { state: "ready", at: "old", url: "/previous-cut.png" } },
  }));
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, "/previous-cut.png");
  assert.equal(cleanup.length, 0, "the failed status probe preserves the old cache");
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutoutState, "pending");
  await cutoutsSettled();
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, "/new-cut.png");
  assert.equal(statusReads, 2);
  assert.equal(cleanup.length, 1);
  assert.equal(cleanup[0]!.engine, "builtin");
  assert.equal(Buffer.from(cleanup[0]!.cells[0]!.base64.split(",")[1]!, "base64").toString(), "raw original");
  assert.equal((await t.unit(KAI)).cutouts[original]!.cleanupRevision, 2);
});

test("an auto AI cut-out after two failed status reads remains eligible for repaired built-in cleanup", async () => {
  const original = "/api/global-gallery/file/original-after-two-failures.png";
  let statusReads = 0;
  const cleanup: Array<{ engine: string; cells: Array<{ base64: string }> }> = [];
  const client = createCutoutClient({
    baseUrl: "http://127.0.0.1:9",
    fetch: (async (url, init) => {
      const path = String(url).replace("http://127.0.0.1:9", "");
      if (path === "/api/sprites/cleanup/status") {
        statusReads += 1;
        return statusReads <= 2 ? new Response("busy", { status: 503 }) : Response.json({ cleanupRevision: 2 });
      }
      if (path === original) return new Response("raw original", { headers: { "content-type": "image/png" } });
      if (path === "/api/sprites/cleanup") {
        const body = JSON.parse(String(init?.body));
        cleanup.push(body);
        return Response.json({
          cells: [{ base64: lookPng(true).toString("base64") }],
          engine: body.engine,
          backgroundRemoverProcessed: body.engine === "auto" ? 1 : 0,
          builtinProcessed: body.engine === "builtin" ? 1 : 0,
          cleanupRevision: 2,
        });
      }
      if (path === "/api/global-gallery/upload") {
        const id = cleanup.at(-1)!.engine === "auto" ? "ai-cut" : "builtin-cut";
        return Response.json({ id, url: `/api/global-gallery/file/${id}.png` });
      }
      assert.fail(`unexpected fetch ${path}`);
    }) as typeof globalThis.fetch,
  });
  const t = await storyWorld({ runKey: "r-cutautoretry-aaaaaa" });
  const deps = { ...t.deps, cutouts: client };
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait: original,
    cutouts: {},
  }));
  const read = async () => (await t.store.readDoc(unitId(t.runId, KAI), normalizeUnit))!;
  await queueCutouts(deps, t.runId, await read(), [original]);
  await cutoutsSettled();
  const auto = (await read()).cutouts[original]!;
  assert.equal(statusReads, 2, "both the queue and actual cleanup status probes failed");
  assert.deepEqual(
    cleanup.map((body) => body.engine),
    ["auto"],
  );
  assert.equal(auto.state, "ready");
  assert.equal(auto.url, "/api/global-gallery/file/ai-cut.png");
  assert.equal(auto.cleanupRevision, undefined, "available revision metadata cannot certify an AI derivative");

  const pending = await queueCutouts(deps, t.runId, await read(), [original]);
  assert.equal(pending.cutouts[original]!.state, "pending");
  assert.equal(pending.cutouts[original]!.url, auto.url, "the AI derivative stays visible during the repair");
  await cutoutsSettled();
  const repaired = await read();
  assert.equal(statusReads, 3, "the recovered revision is cached for the explicit built-in request");
  assert.deepEqual(
    cleanup.map((body) => body.engine),
    ["auto", "builtin"],
  );
  assert.ok(
    cleanup.every((body) => Buffer.from(body.cells[0]!.base64.split(",")[1]!, "base64").toString() === "raw original"),
  );
  assert.equal(repaired.portrait, original);
  assert.equal(repaired.cutouts[original]!.url, "/api/global-gallery/file/builtin-cut.png");
  assert.equal(repaired.cutouts[original]!.cleanupRevision, 2);
  assert.deepEqual(repaired.cutouts[original]!.previousRefs, ["global-gallery:ai-cut"]);
  await queueCutouts(deps, t.runId, repaired, [original]);
  await cutoutsSettled();
  assert.equal(cleanup.length, 2, "the successfully repaired derivative stays cached");
  assert.equal(t.calls.length, 0, "free cleanup never invokes a model");
});

test("a refresh left pending by a restart keeps its retained derivative if resumed cleanup fails, for both people", async () => {
  for (const show of ["him", "me"] as const) {
    const t = await homeWorld(
      `r-resumecut-${show === "him" ? "aaaaaa" : "bbbbbb"}`,
      {},
      {
        cutouts: {
          cleanupRevision: async () => 2,
          cutOut: async () => {
            throw new Error("temporary cleanup failure");
          },
          deleteGalleryImage: async () => assert.fail("retained art must remain"),
        },
      },
    );
    const original = `/api/global-gallery/file/${show}-original.png`;
    const previous = {
      state: "pending" as const,
      at: "before-restart",
      url: "/previous-cut.png",
      ref: "global-gallery:previous",
      cleanupRevision: 1,
    };
    if (show === "him") {
      await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
        ...unit,
        portrait: original,
        cutouts: { [original]: previous },
      }));
    } else {
      await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
        ...player,
        portrait: original,
        cutouts: { [original]: previous },
      }));
      await t.call("POST", "/runs/:run/home/set", { body: { show } });
    }
    await t.call("GET", "/runs/:run/home");
    await cutoutsSettled();
    assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, previous.url);
    const person = show === "him" ? await t.unit(KAI) : (await t.store.readDoc(playerId(t.runId), normalizePlayer))!;
    assert.equal(person.cutouts?.[original]?.state, "ready");
    assert.equal(
      person.cutouts?.[original]?.cleanupRevision,
      1,
      "failure never marks the new implementation as successful",
    );
    assert.equal(person.portrait, original);
  }
});

test("Home's faces are the ready set on his worn look, read through the kit, each cut out in turn", async () => {
  const cuts: string[] = [];
  const cutouts: CutoutClient = {
    async cutOut(url) {
      cuts.push(url);
      return { id: `c${cuts.length}`, url: `${url}.cut.png` };
    },
    deleteGalleryImage: async () => true,
  };
  const t = await homeWorld("r-face-aaaaaa", {}, { cutouts });
  const portrait = "/api/global-gallery/file/kai.png";
  const set = (state: string) => ({
    [portrait]: {
      state,
      at: "2026-10-28T10:00:00.000Z",
      images: { tender: { url: "/t.png" }, cold: { url: "/c.png" } },
    },
  });
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    portrait,
    expressions: set("pending"),
  }));
  assert.deepEqual((await t.call("GET", "/runs/:run/home")).body.faces, {}, "a set still painting shows none");
  await cutoutsSettled();
  await t.store.mutateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
    ...unit,
    expressions: set("ready"),
  }));
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    images: { ...world.images, expressions: true },
  }));
  // Each face says its cut-out is on its way, so Home asks again until it lands (the look's alone was not enough: a
  // look cut out on an earlier visit left Home showing his uncut faces for the whole visit).
  const painting = (await t.call("GET", "/runs/:run/home")).body;
  assert.equal(painting.look.cutoutState, "ready", "his look was cut out on the visit before");
  assert.deepEqual(painting.faces, {
    tender: { url: "/t.png", cutoutState: "pending" },
    cold: { url: "/c.png", cutoutState: "pending" },
  });
  await cutoutsSettled();
  assert.deepEqual(cuts, [portrait, "/t.png", "/c.png"], "the look, then each ready face, once");
  assert.deepEqual((await t.call("GET", "/runs/:run/home")).body.faces, {
    tender: { url: "/t.png", cutout: "/t.png.cut.png", cutoutState: "ready" },
    cold: { url: "/c.png", cutout: "/c.png.cut.png", cutoutState: "ready" },
  });
});

test("L0 is his newest unlocked CG, else the newest painted place, never another love interest's CG", async () => {
  const t = await homeWorld("r-back-aaaaaa");
  const backdrop = async () => (await t.call("GET", "/runs/:run/home")).body.backdrop;
  assert.equal(await backdrop(), null, "nothing painted: the gradient alone");

  const place = (name: string, at: string, state = "ready") => ({
    name,
    tags: "harbour, night",
    art: { state, at, ...(state === "ready" ? { url: `/api/global-gallery/file/${name}.png` } : {}) },
  });
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    places: {
      quay: place("quay", "2026-10-28T09:00:00.000Z"),
      tower: place("tower", "2026-10-28T11:00:00.000Z"),
      cellar: place("cellar", "2026-10-28T12:00:00.000Z", "pending"),
    },
  }));
  assert.deepEqual(await backdrop(), { url: "/api/global-gallery/file/tower.png", kind: "place" });

  const cg = (key: string, li: string, at: string) => ({
    key,
    url: `/api/global-gallery/file/${key}.png`,
    ref: key,
    at,
    li,
  });
  await t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    album: {
      cgs: [
        cg("main-1-0", KAI, "2026-10-28T08:00:00.000Z"),
        cg("main-2-1", KAI, "2026-10-28T10:00:00.000Z"),
        cg(`route-${MIR}-2-0`, MIR, "2026-10-28T13:00:00.000Z"),
      ],
    },
  }));
  assert.deepEqual(await backdrop(), { url: "/api/global-gallery/file/main-2-1.png", kind: "cg" }, "his newest CG");
  await t.call("POST", "/runs/:run/home/set", { body: { li: SOL } });
  assert.deepEqual(await backdrop(), { url: "/api/global-gallery/file/tower.png", kind: "place" }, "none of his own");
  await t.call("POST", "/runs/:run/home/set", { body: { li: MIR } });
  assert.equal((await backdrop()).url, `/api/global-gallery/file/route-${MIR}-2-0.png`, "hers behind her");
});

// ── Home set, Him and Me, unread ──

test("a stalled loopback read or cleanup times out, so the cut-out fails instead of holding the queue", async () => {
  // Answers the look itself at once; every other request (the cleanup) waits until its signal aborts.
  const look = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
  const stalled = (answerSource: boolean): typeof fetch =>
    ((input: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal;
      if (!signal) return Promise.reject(new Error("a loopback request without a timeout"));
      if (answerSource && String(input).endsWith("/look.png")) {
        return Promise.resolve(new Response(look, { headers: { "content-type": "image/png" } }));
      }
      return new Promise<Response>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    }) as typeof fetch;
  for (const answerSource of [false, true]) {
    const client = createCutoutClient({ baseUrl: "http://127.0.0.1:9", fetch: stalled(answerSource), timeoutMs: 20 });
    await assert.rejects(client.cutOut("/api/global-gallery/file/look.png"), { name: "TimeoutError" });
  }
});

test("Home shows the chosen love interest or the protagonist, and counts unread replies", async () => {
  const t = await homeWorld(
    "r-show-aaaaaa",
    {},
    { cutouts: { cutOut: async () => ({ url: "/x.png" }), deleteGalleryImage: async () => true } },
  );
  const first = (await t.call("GET", "/runs/:run/home")).body;
  assert.equal(first.li, KAI, "the first love interest in cast order by default");
  assert.equal(first.show, "him");
  assert.equal(first.look, null, "no image: initials on a gradient");
  assert.deepEqual(first.faces, {});
  assert.equal(first.unread, 0);

  const set = await t.call("POST", "/runs/:run/home/set", { body: { li: MIR, show: "me" } });
  assert.deepEqual(set.body.home, { li: MIR, show: "me" });
  assert.equal((await t.call("POST", "/runs/:run/home/set", { body: { li: "li-nobody-zz99" } })).status, 404);
  assert.equal((await t.call("POST", "/runs/:run/home/set", { body: { show: "her" } })).status, 400);
  await t.store.mutateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (player) => ({
    ...player,
    portrait: "/api/global-gallery/file/ines.png",
  }));
  const me = (await t.call("GET", "/runs/:run/home")).body;
  assert.equal(me.li, MIR);
  assert.deepEqual(me.look, { url: "/api/global-gallery/file/ines.png", source: "look", cutoutState: "pending" });
  await cutoutsSettled();
  assert.equal((await t.call("GET", "/runs/:run/home")).body.look.cutout, "/x.png");

  await t.store.mutateDoc(runDocTarget("chat", chatId(t.runId, KAI)), normalizeThread, () => ({
    version: 1,
    li: KAI,
    messages: [
      { id: "m-1-aaaaaaaa", who: "player", text: "Hi", at: "2026-10-28T09:00:00.000Z" },
      { id: "m-2-aaaaaaaa", who: "li", text: "Hm.", at: "2026-10-28T09:01:00.000Z" },
      { id: "m-3-aaaaaaaa", who: "li", text: "Fine.", at: "2026-10-28T09:05:00.000Z" },
    ],
    sessions: [],
    seenAt: "2026-10-28T09:02:00.000Z",
  }));
  assert.equal((await t.call("GET", "/runs/:run/home")).body.unread, 1, "his replies after the thread was seen");
  assert.equal((await t.call("POST", "/runs/:run/home/note", note("li-nobody-zz99", "UTC"))).status, 404);
});

test("Your thoughts… (#2127): saved trimmed with no model call, cleared by empty text, refused over the limit", async () => {
  const t = await homeWorld("r-thought-aaaaaa");
  const path = "/runs/:run/home/thoughts";
  const state = async () => (await t.store.readDoc(stateId(t.runId), normalizeState))!;
  const home = async () => (await t.call("GET", "/runs/:run/home")).body;
  assert.equal((await home()).thoughts, null, "none wait at first");

  const saved = await t.call("POST", path, { body: { text: "  I want to look into the north light.\n\n " } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.thoughts.text, "I want to look into the north light.");
  assert.ok(!Number.isNaN(Date.parse(saved.body.thoughts.at)), "with when they were sent");
  assert.deepEqual((await state()).thoughts, saved.body.thoughts, "kept in the run's state");
  assert.deepEqual((await home()).thoughts, saved.body.thoughts, "and shown on Home");
  const same = await t.call("POST", path, { body: { text: "I want to look into the north light." } });
  assert.deepEqual(same.body.thoughts, saved.body.thoughts, "the same words again keep their time");

  const longest = "x".repeat(THOUGHTS_MAX);
  assert.equal((await t.call("POST", path, { body: { text: longest } })).body.thoughts.text, longest);
  const over = await t.call("POST", path, { body: { text: `${longest}x` } });
  assert.equal(over.status, 400);
  assert.equal(over.body.code, "bad-request");
  assert.equal((await t.call("POST", path, { body: {} })).status, 400, "text is required");
  assert.equal((await state()).thoughts?.text, longest, "a refused request changes nothing");

  const cleared = await t.call("POST", path, { body: { text: " \n " } });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.thoughts, null, "empty text lets them go");
  assert.equal((await state()).thoughts, null);
  assert.equal((await home()).thoughts, null);
  assert.deepEqual(
    t.calls.filter((entry) => !isPack(entry.messages)),
    [],
    "only Home's own line packs ask the model, never the thoughts",
  );

  // A run that does not exist (or a malformed key) is a 404, and creates nothing.
  for (const runKey of ["r-nobody-aaaaaa", "not-a-run"]) {
    const missing = await homeRoutes(t.deps, runKey)("POST", path, { body: { text: "Hello." } });
    assert.equal(missing.status, 404, runKey);
  }
  assert.equal(await t.store.readDoc(stateId(runIdOf("r-nobody-aaaaaa")), normalizeState), null);
});

// ── Goodnight (#2587) ──

const isGoodnight = (messages: Messages) => system(messages).includes("goodnight in an otome visual novel");
/** The affection points of the level that opens a goodnight. */
const GOODNIGHT_POINTS = levelFloor(GOODNIGHT_LEVEL);
const goodnight = (li: string, timeZone = "UTC") => ({ body: { li }, timeZone });
/** A line of GOODNIGHT_WORDS_MIN words: a night that ends with it is long enough to keep. */
const HUSH = Array.from({ length: GOODNIGHT_WORDS_MIN }, () => "Hush.").join(" ");

const goodnightReply = (changes: Record<string, unknown> = {}) => ({
  title: "The Lamp Room",
  gist: "Kai counted the harbour bells until she slept.",
  lines: [
    { text: "Come here. The lamp can mind itself tonight." },
    { text: "Close your eyes. I will count the bells for you." },
    { text: "Sleep now. I am staying right here." },
    { text: HUSH },
  ],
  ...changes,
});

/** A world whose love interests stand at `points`, with the story's audio settings, answering every goodnight call. */
async function goodnightWorld(
  runKey: string,
  {
    points = { [KAI]: GOODNIGHT_POINTS },
    audio = {},
    reply = () => goodnightReply(),
    ...options
  }: Omit<Parameters<typeof storyWorld>[0], "runKey" | "lis"> & {
    points?: Record<string, number>;
    audio?: Record<string, boolean>;
    reply?: (messages: Messages) => Record<string, unknown>;
  } = {},
  extra: Partial<HomeRouteDeps> = {},
) {
  const t = await homeWorld(
    runKey,
    {
      replies: Array.from({ length: 20 }, () => (messages: Messages) => {
        if (isGoodnight(messages)) return json(reply(messages));
        if (isNote(messages)) return json(noteReply());
        throw new Error("unexpected prompt");
      }),
      lis: Object.fromEntries(Object.entries(points).map(([li, value]) => [li, { stage: 2, points: value }])),
      ...options,
    },
    extra,
  );
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    audio: { ...world.audio, ...audio },
  }));
  const nights = () => t.calls.filter((entry) => isGoodnight(entry.messages));
  const stored = () => t.store.listRun("goodnight", t.runId);
  return { ...t, nights, stored };
}

test("a goodnight's reply becomes spoken lines and sound lines by the story's settings (pure)", () => {
  const read = (lines: unknown[], reading: Partial<GoodnightReading> = {}, more: Record<string, unknown> = {}) =>
    normalizeGoodnightReply(
      { title: "Tonight", gist: "Kai stayed.", lines, ...more },
      { name: "Kai", cues: false, sounds: false, haptics: false, ...reading },
    );
  // A night that is kept: HUSH, added last so the words are enough, is taken off again.
  const night = (lines: unknown[], reading: Partial<GoodnightReading> = {}, more: Record<string, unknown> = {}) => {
    const result = read([...lines, { text: HUSH }], reading, more);
    assert.equal(typeof result, "object", String(result));
    const kept = result as Exclude<ReturnType<typeof read>, string>;
    assert.deepEqual(kept.lines.at(-1), { speaker: "Kai", text: HUSH });
    return { ...kept, lines: kept.lines.slice(0, -1) };
  };
  const three = [{ text: "One." }, { text: "Two." }, { text: "Three." }];
  const kai = (text: string) => ({ speaker: "Kai", text });

  // The title and the gist: on one line, bounded; a missing gist is the title, a missing title is sent back.
  const named = night(three, {}, { title: "  The   Lamp\nRoom ", gist: `  ${"gist ".repeat(60)}` });
  assert.equal(named.title, "The Lamp Room");
  assert.ok(named.gist.length <= 200 && named.gist.startsWith("gist gist"), "a long gist is cut");
  assert.ok(night(three, {}, { title: "t".repeat(90) }).title.length <= 60, "a long title is cut");
  assert.equal(night(three, {}, { gist: "  " }).gist, "Tonight", "no gist: the title stands in");
  assert.equal(read(three, {}, { title: " " }), "title is empty");
  assert.equal(read(three, {}, { title: 7 }), "title is empty");

  // Each line's text trimmed; an empty line is dropped; a line may be bare text.
  assert.deepEqual(night([{ text: "  One.  " }, { text: "   " }, {}, null, "Two.", { text: "Three." }]).lines, [
    kai("One."),
    kai("Two."),
    kai("Three."),
  ]);

  // Sound cues on: a line that is nothing but one bracketed cue is a sound line, with either Emotion cues setting.
  const rain = { speaker: "", text: "…", sound: "rain against the window" };
  for (const cues of [false, true]) {
    assert.deepEqual(
      night([...three, { text: " [ rain   against the window ] " }], { sounds: true, cues }).lines[3],
      rain,
    );
  }
  // Sound cues off: the same line plays nothing. With Emotion cues on the voice performs it, and it shows as "…";
  // with them off nothing is left of it, so it is dropped rather than shown as a "…" in his name.
  const alone = { text: "[rain against the window]" };
  assert.deepEqual(night([alone, ...three], { cues: true }).lines[0], { ...kai("…"), voiced: alone.text });
  assert.deepEqual(
    night([alone, ...three]).lines,
    three.map((line) => kai(line.text)),
  );

  // Only he speaks: a line the reply gives to someone else, or marks a thought, is left out, never said as his.
  assert.deepEqual(
    night([
      { speaker: "Mira", text: "Goodnight, Kai." },
      { speaker: "Kai", text: "One." },
      { thought: true, text: "He is so warm." },
      { speaker: " kai ", text: "Two." },
      { speaker: "", text: "Three." },
    ]).lines,
    three.map((line) => kai(line.text)),
  );
  assert.match(read([{ speaker: "Mira", text: "Zero." }, ...three.slice(0, 2)]) as string, /the whole goodnight/);

  // A spoken line: its text without cues, and the line as written only with Emotion cues on, when it has a cue.
  const cued = "[hushed] Close your eyes. [soft laugh]";
  assert.deepEqual(night([{ text: cued }, ...three], { cues: true }).lines.slice(0, 2), [
    { speaker: "Kai", text: "Close your eyes.", voiced: cued },
    kai("One."),
  ]);
  assert.deepEqual(night([{ text: cued }, ...three]).lines[0], kai("Close your eyes."), "no cues: only dropped");

  // Emotion cues off, Sound cues on: a cue inside a spoken line is a sound written inline, and the line is cut there.
  const inline = {
    text: "Come here. [door closes softly] Now sleep.",
    haptic: [{ action: "vibrate", device: "Lush" }],
  };
  assert.deepEqual(night([inline, ...three], { sounds: true }).lines.slice(0, 3), [
    kai("Come here."),
    { speaker: "", text: "…", sound: "door closes softly" },
    kai("Now sleep."),
  ]);
  // Both on: the brackets inside a spoken line are delivery cues, kept for the voice.
  const both = "[whispering] Listen. [rain on the glass] It is raining.";
  assert.deepEqual(night([{ text: both }, ...three], { sounds: true, cues: true }).lines[0], {
    speaker: "Kai",
    text: "Listen. It is raining.",
    voiced: both,
  });
  // #2610: a line's own closing dash or ellipsis stays under every setting. With Emotion cues on, a closing cue that
  // stands for one leaves it; with Sound cues alone the bracket is a sound, and the words stay as they are.
  for (const cues of [false, true]) {
    for (const sounds of [false, true]) {
      for (const end of ["—", "–", "…", "..."]) {
        const line = `Stay until I${end}`;
        assert.equal(night([{ text: line }, ...three], { cues, sounds }).lines[0]!.text, line, `${cues} ${sounds}`);
      }
    }
  }
  const trailing = "Stay until I [trails off]";
  assert.deepEqual(night([{ text: trailing }, ...three], { cues: true }).lines[0], {
    speaker: "Kai",
    text: "Stay until I…",
    voiced: trailing,
  });
  assert.deepEqual(night([{ text: "Stay until I [footsteps fading]" }, ...three], { sounds: true }).lines.slice(0, 2), [
    kai("Stay until I"),
    { speaker: "", text: "…", sound: "footsteps fading" },
  ]);

  // Haptic cues stay only with the story's haptics on: on the line, or on its first part when it was cut.
  const cue = { action: "vibrate", pattern: "steady", intensity: 0.6, device: "Lush" };
  const felt = night([inline, ...three], { sounds: true, haptics: true }).lines;
  assert.deepEqual(felt[0], { ...kai("Come here."), haptic: [cue] });
  assert.ok(
    felt.slice(1).every((line) => line.haptic === undefined),
    "only the first part carries them",
  );
  assert.deepEqual(night([inline, ...three], { haptics: true }).lines[0], {
    ...kai("Come here. Now sleep."),
    haptic: [cue],
  });
  assert.ok(
    night([inline, ...three]).lines.every((line) => line.haptic === undefined),
    "haptics off: never kept",
  );

  // Sent back: nothing spoken, fewer than three spoken lines or GOODNIGHT_WORDS_MIN words, too many lines, or far past
  // the words asked for.
  // A line that was only brackets is no spoken line under any setting, so a night of them is never kept.
  const brackets = [{ text: "[rain]" }, { text: "[wind]" }, { text: "[kiss]" }, { text: "[sigh]" }];
  for (const cues of [false, true]) {
    for (const sounds of [false, true]) {
      assert.match(read(brackets, { cues, sounds }) as string, /what Kai says/, `cues ${cues}, sounds ${sounds}`);
    }
  }
  assert.match(read([...three.slice(0, 2), ...brackets], { cues: true }) as string, /the whole goodnight/);
  assert.match(read(three.slice(0, 2)) as string, /the whole goodnight/);
  // Three lines of a word each are no goodnight, and it is not kept for the day: the repair turn asks for the rest.
  const sleep = Array.from({ length: 3 }, () => ({ text: "Sleep." }));
  assert.match(read(sleep) as string, /the whole goodnight/);
  const least = (count: number) => [...three, { text: "hush ".repeat(count - three.length) }];
  assert.match(read(least(GOODNIGHT_WORDS_MIN - 1)) as string, /the whole goodnight/);
  assert.equal(typeof read(least(GOODNIGHT_WORDS_MIN)), "object", "a night short of 700 words but past its least");
  // Thai, Lao, Khmer and Burmese write no spaces between words: a whole night in them is kept (wordCount counts a phrase
  // of them as one word), and their least is counted in characters, three to a word.
  const unspaced = {
    Thai: "ฉันอยู่ตรงนี้ไม่ไปไหน หายใจเข้าช้าๆ แล้วหายใจออก",
    Lao: "ຂ້ອຍຢູ່ນີ້ບໍ່ໄປໃສ ຫາຍໃຈເຂົ້າຊ້າໆ",
    Khmer: "ខ្ញុំនៅទីនេះមិនទៅណាទេ ដកដង្ហើមចូលយឺតៗ",
    Burmese: "ငါဒီမှာရှိနေတယ် ဘယ်မှမသွားဘူး",
  };
  for (const [language, line] of Object.entries(unspaced)) {
    const nightLines = Array.from({ length: 70 }, () => ({ text: line }));
    assert.equal(typeof read(nightLines), "object", `a ${language} night is kept`);
    assert.match(read(nightLines.slice(0, 3)) as string, /the whole goodnight/, `three ${language} lines`);
  }
  const thai = (chars: number) => [{ text: "ก" }, { text: "ก" }, { text: "ก".repeat(chars - 4) }];
  assert.match(read(thai(GOODNIGHT_WORDS_MIN * 3 - 1)) as string, /the whole goodnight/);
  assert.equal(typeof read(thai(GOODNIGHT_WORDS_MIN * 3)), "object");
  const many = Array.from({ length: GOODNIGHT_LINES_MAX + 1 }, () => ({ text: "Sleep now." }));
  assert.match(read(many) as string, new RegExp(`at most ${GOODNIGHT_LINES_MAX} lines`));
  assert.equal(typeof read(many.slice(1)), "object");
  const words = (count: number) => Array.from({ length: 5 }, () => ({ text: "word ".repeat(count) }));
  assert.equal(read(words(251)), "the lines must be about 700 words in all and never more than 1,000");
  assert.equal(typeof read(words(250)), "object", "a quarter past the most is still kept");
});

test("a goodnight opens at level 5 with him, never during a rupture, and changes nothing in the story", async () => {
  const t = await goodnightWorld("r-gngate-aaaaaa", { points: { [KAI]: GOODNIGHT_POINTS - 1 } });
  const path = "/runs/:run/home/goodnight";
  const early = await t.call("POST", path, goodnight(KAI));
  assert.equal(early.status, 409, "level 4");
  assert.equal(early.body.code, "locked");
  assert.match(early.body.error, /level 5/);

  const before = await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: { ...state.lis, [KAI]: { ...state.lis[KAI]!, points: GOODNIGHT_POINTS } },
  }));
  const written = await t.call("POST", path, goodnight(KAI));
  assert.equal(written.status, 200, JSON.stringify(written.body));
  const view = written.body.goodnight;
  assert.deepEqual(
    { li: view.li, title: view.title, listen: view.listen },
    { li: KAI, title: "The Lamp Room", listen: false },
    "voices are off: a message to read",
  );
  assert.deepEqual(view.lines[0], { speaker: "Kai", text: "Come here. The lamp can mind itself tonight." });
  assert.deepEqual([view.gist, view.connectionId, view.model], [undefined, undefined, undefined], "the wire's shape");
  assert.ok(await t.store.readDoc(goodnightId(t.runId, view.dayKey, KAI), (data) => data), "saved under its day");
  assert.ok((RUN_DOC_KINDS as readonly string[]).includes("goodnight"), "deleting a run sweeps its nights");
  assert.deepEqual(await t.store.readDoc(stateId(t.runId), normalizeState), before, "no state, ledger or affection");

  // Each love interest has their own level, and the run and the love interest must be there.
  assert.equal((await t.call("POST", path, goodnight(MIR))).body.code, "locked", "Mireille is at level 1");
  for (const li of ["li-nobody-zz99", "not-an-id"]) {
    assert.equal((await t.call("POST", path, goodnight(li))).status, 404, li);
  }
  assert.equal((await homeRoutes(t.deps, "r-nobody-aaaaaa")("POST", path, goodnight(KAI))).status, 404);
  assert.equal((await t.call("POST", path, { body: {} })).status, 400, "li is required");

  // A rupture locks it, for the night already written too.
  await t.store.mutateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) => ({
    ...state,
    lis: {
      ...state.lis,
      [KAI]: { ...state.lis[KAI]!, rupture: { grievanceId: "g-north", since: "2026-10-28T09:00:00.000Z" } },
    },
  }));
  const cold = await t.call("POST", path, goodnight(KAI));
  assert.equal(cold.status, 409);
  assert.equal(cold.body.code, "locked");
  assert.match(cold.body.error, /rupture/);
  assert.equal(t.nights().length, 1, "only the one night asked the model");
  assert.equal((await t.stored()).length, 1);
});

test("one goodnight a night per love interest and local day, on the story's scene connection", async (context) => {
  const zone = "Asia/Tokyo";
  // 23:58 and 00:01 in Tokyo.
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-28T14:58:00.000Z") });
  let count = 0;
  const t = await goodnightWorld("r-gnday-aaaaaa", {
    points: { [KAI]: GOODNIGHT_POINTS, [MIR]: GOODNIGHT_POINTS },
    reply: () => {
      count += 1;
      return goodnightReply({ gist: `GIST-${count}: what he did that night.`, title: `Night ${count}` });
    },
  });
  await t.store.mutateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { ...world.connections, chat: "conn-chat" },
  }));
  const path = "/runs/:run/home/goodnight";

  const first = await t.call("POST", path, goodnight(KAI, zone));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.goodnight.dayKey, "2026-10-28", "the day is the zone's own");
  assert.equal(t.nights()[0]!.connectionId, "conn-text", "the scene connection, not Messages'");
  assert.ok(!t.nights()[0]!.messages.at(-1)!.content.includes("EARLIER NIGHTS"), "no earlier night to list");

  context.mock.timers.setTime(Date.parse("2026-10-28T14:59:00.000Z"));
  const again = await t.call("POST", path, goodnight(KAI, zone));
  assert.deepEqual(again.body, first.body, "a later request that day reads the same night back");
  assert.equal(t.nights().length, 1, "and asks the model nothing");

  // Two requests at once for another love interest: one call, one night.
  const [a, b] = await Promise.all([
    t.call("POST", path, goodnight(MIR, zone)),
    t.call("POST", path, goodnight(MIR, zone)),
  ]);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual(a.body, b.body);
  assert.equal(t.nights().length, 2, "one call per love interest");
  assert.equal((await t.stored()).length, 2);

  context.mock.timers.setTime(Date.parse("2026-10-28T15:01:00.000Z"));
  const tomorrow = await t.call("POST", path, goodnight(KAI, zone));
  assert.equal(tomorrow.body.goodnight.dayKey, "2026-10-29");
  assert.equal(tomorrow.body.goodnight.title, "Night 3", "the next night is written anew");
  assert.equal(t.nights().length, 3);
  const prompt = t.nights().at(-1)!.messages.at(-1)!.content;
  assert.match(
    prompt,
    /EARLIER NIGHTS \(newest first; do not repeat\)\n- GIST-1: what he did that night\.\n\nWrite Kai's goodnight for tonight now\.\nKeep to the CONTENT CONTRACT above, silently\.$/,
    "yesterday's gist is listed, so he does not repeat himself",
  );
  assert.ok(!prompt.includes("GIST-2"), "another love interest's night is not his");
});

test("a goodnight that fails saves nothing, and the next request asks again", async () => {
  // A few words are no goodnight: kept, they would be the day's, with no way to ask again.
  const short = goodnightReply({ lines: [{ text: "Sleep." }, { text: "Sleep." }, { text: "Sleep." }] });
  const t = await goodnightWorld("r-gnfail-aaaaaa", {
    replies: [json(short), "not a night at all", json(goodnightReply())],
  });
  const path = "/runs/:run/home/goodnight";
  const failed = await t.call("POST", path, goodnight(KAI));
  assert.equal(failed.status, 502, JSON.stringify(failed.body));
  assert.equal(failed.body.code, "bad-format");
  assert.equal(t.calls.length, 2, "one repair turn, never more");
  assert.match(t.calls[1]!.messages.at(-1)!.content, /lines must hold the whole goodnight/, "the repair names why");
  assert.equal((await t.stored()).length, 0, "nothing saved");

  const retried = await t.call("POST", path, goodnight(KAI));
  assert.equal(retried.status, 200, "Try again asks again");
  assert.equal(retried.body.goodnight.lines.length, 4);
  assert.equal(t.calls.length, 3);
});

test("a goodnight saved after its story was deleted goes, tried twice, and one that stays fails the request", async () => {
  for (const [failures, runKey] of [
    [1, "r-gngone-aaaaaa"],
    [2, "r-gngone-bbbbbb"],
  ] as const) {
    const t: Awaited<ReturnType<typeof goodnightWorld>> = await goodnightWorld(runKey, {
      reply: () => {
        // The player deletes the story while the night is written: the world is gone before the night is saved.
        void t.fake.documents.remove("otome-forge", worldId(t.runId), t.fake.rows.get(worldId(t.runId))!.revision);
        return goodnightReply();
      },
    });
    // The night's removal fails `failures` times (storage busy), then works.
    let refused = 0;
    const store: typeof t.store = {
      ...t.store,
      removeDoc: async (id, options) => {
        if (id.includes(":goodnight:") && refused < failures) {
          refused += 1;
          throw new Error("storage is busy");
        }
        return t.store.removeDoc(id, options);
      },
    };
    const answer = await homeRoutes({ ...t.deps, store }, runKey)("POST", "/runs/:run/home/goodnight", goodnight(KAI));
    if (failures === 1) {
      assert.deepEqual([answer.status, answer.body.code], [404, "not-found"], "the second try removed it");
      assert.equal((await t.stored()).length, 0, "no night is left of a deleted story");
    } else {
      assert.equal(answer.status, 500, "a night that stays is never answered as a plain 404");
      const [stays] = await t.stored();
      assert.ok(stays, "it stays: no later sweep would find it, so it is said");
      assert.ok(
        t.logs.some((entry) => entry.level === "warn" && entry.args.includes(stays.id)),
        "the night that stays is named in the log",
      );
    }
  }
});

test("a goodnight's prompt carries each line only under its setting, and the note's none of them", async () => {
  const LISTENS = "talks them to sleep in a low, close voice. The player listens to it in bed with their eyes closed.";
  const READS = "talks them to sleep. The player reads it in bed.";
  const EMOTION = "- Emotion cues: in every line, write in square brackets how it is said";
  const SOUNDS =
    "- Sounds: where something that happens makes a sound, put that sound between two lines as a line of its own";
  const HAPTIC = "- haptic: the protagonist's connected toys play the night on their body. On a line where";
  const SEXUAL = "- It may be sexual when where they stand allows it: Kai may have sex with the protagonist";
  const TOYS = "THE PROTAGONIST'S TOYS, CONNECTED NOW (name: what it can do)\n- Lush: vibrate";

  const t = await goodnightWorld(
    "r-gnprompt-aaaaaa",
    {
      content: { ...defaultContent(), heat: "explicit" },
      audio: { tts: true, emotionCues: true, soundCues: true, haptics: true },
      reply: () =>
        goodnightReply({
          lines: [
            { text: "[low, warm] Come here.", haptic: [{ action: "vibrate", pattern: "wave", intensity: 0.3 }] },
            { text: "[sheets rustling as he pulls them up]" },
            { text: "Close your eyes." },
            { text: "[whispering] Sleep now. [soft laugh]", haptic: [{ action: "stop" }] },
            { text: HUSH },
          ],
        }),
    },
    { haptics: { devicesText: () => "- Lush: vibrate" } as unknown as HomeRouteDeps["haptics"] },
  );
  const path = "/runs/:run/home/goodnight";

  // Through the route, with everything on: the prompt's lines, the connected toys, and the reply read the same way.
  const heard = await t.call("POST", path, goodnight(KAI));
  assert.equal(heard.status, 200, JSON.stringify(heard.body));
  const sent = t.nights()[0]!.messages;
  for (const line of [LISTENS, EMOTION, SOUNDS, HAPTIC, SEXUAL, "about 700 words in all and NEVER more than 1,000"]) {
    assert.ok(system(sent).includes(line), line);
  }
  assert.ok(system(sent).includes(forgeKnowledgeBoundary), "the knowledge boundary");
  assert.match(
    system(sent),
    /CONTENT CONTRACT[\s\S]*Heat: NSFW, explicit\./,
    "the scene contract, at the story's Heat",
  );
  assert.ok(
    sent.at(-1)!.content.includes(`${TOYS}\n\nWrite Kai's goodnight for tonight now.`),
    "the toys, then the task",
  );
  assert.match(sent.at(-1)!.content, /Affection level 5 of 20/, "where the two of them stand, as a scene is told it");
  assert.equal(heard.body.goodnight.listen, true);
  assert.deepEqual(heard.body.goodnight.lines, [
    {
      speaker: "Kai",
      text: "Come here.",
      voiced: "[low, warm] Come here.",
      haptic: [{ action: "vibrate", pattern: "wave", intensity: 0.3 }],
    },
    { speaker: "", text: "…", sound: "sheets rustling as he pulls them up" },
    { speaker: "Kai", text: "Close your eyes." },
    {
      speaker: "Kai",
      text: "Sleep now.",
      voiced: "[whispering] Sleep now. [soft laugh]",
      haptic: [{ action: "stop" }],
    },
    { speaker: "Kai", text: HUSH },
  ]);

  // The note's prompt in the same story has none of it.
  assert.equal((await t.call("POST", "/runs/:run/home/note", note(KAI, "UTC"))).status, 200);
  const noted = t.calls.find((entry) => isNote(entry.messages))!.messages;
  for (const line of ["TOYS", "haptic", "EARLIER NIGHTS", "goodnight"]) {
    assert.ok(!noted.some((message) => message.content.includes(line)), `the note says nothing of ${line}`);
  }
  assert.match(
    noted.at(-1)!.content,
    /\n\nWrite Kai's note for today now\.\nKeep to the CONTENT CONTRACT above, silently\.$/,
  );

  // Every combination of the settings: each line is there exactly when its setting asks for it.
  const [world, player, unit, state] = await Promise.all([
    t.store.readDoc(worldId(t.runId), normalizeWorld),
    t.store.readDoc(playerId(t.runId), normalizePlayer),
    t.unit(KAI),
    t.store.readDoc(stateId(t.runId), normalizeState),
  ]);
  const flags = [false, true];
  for (const heat of ["sfw", "fade", "explicit"] as const) {
    for (const tts of flags) {
      for (const emotionCues of flags) {
        for (const soundCues of flags) {
          for (const haptics of flags) {
            const [instructions, turn] = goodnightMessages({
              world: {
                ...world!,
                content: { ...world!.content, heat },
                audio: { ...world!.audio, tts, emotionCues, soundCues, haptics },
              },
              player: player!,
              unit,
              liState: state!.lis[KAI]!,
              today: noteDay(unit, world!),
              recalled: "",
              offscreen: "",
              recent: [],
              toys: "- Lush: vibrate",
            }).map((message) => message.content) as [string, string];
            const where = JSON.stringify({ heat, tts, emotionCues, soundCues, haptics });
            const felt = haptics && heat === "explicit";
            for (const [line, wanted, text] of [
              [LISTENS, tts, instructions],
              [READS, !tts, instructions],
              [EMOTION, tts && emotionCues, instructions],
              [SOUNDS, tts && soundCues, instructions],
              [HAPTIC, felt, instructions],
              [SEXUAL, heat !== "sfw", instructions],
              [TOYS, felt, turn],
            ] as const) {
              assert.equal(text.includes(line), wanted, `${where}: ${line}`);
            }
            assert.ok(!instructions.includes("e.g."), `${where}: no example`);
            assert.ok(
              instructions.includes(`Heat: ${heat === "sfw" ? "SFW" : "NSFW"}`),
              `${where}: the scene contract`,
            );
            assert.ok(
              turn.endsWith("Write Kai's goodnight for tonight now.\nKeep to the CONTENT CONTRACT above, silently."),
            );
          }
        }
      }
    }
  }

  // Voices off: written to be read, and a bracket the model wrote anyway is only dropped.
  const quiet = await goodnightWorld("r-gnread-aaaaaa", {
    audio: { tts: false, emotionCues: true, soundCues: true },
    reply: () =>
      goodnightReply({
        lines: [{ text: "[softly] Come here." }, { text: "Rest." }, { text: "Sleep." }, { text: HUSH }],
      }),
  });
  const read = await quiet.call("POST", path, goodnight(KAI));
  assert.equal(read.body.goodnight.listen, false);
  assert.deepEqual(read.body.goodnight.lines[0], { speaker: "Kai", text: "Come here." });
  assert.ok(system(quiet.nights()[0]!.messages).includes(READS));
});

// ── Pure ──

test("tap annoyance, time of day, the word counts, line picks and the typing delay (pure)", () => {
  let taps: number[] = [];
  for (let index = 0; index < 5; index += 1) taps = recordTap(taps, 1_000 + index * 1_000);
  assert.equal(isAnnoyed(taps, 5_000), false, "five taps are fine");
  taps = recordTap(taps, 6_000);
  assert.equal(isAnnoyed(taps, 6_000), true, "the sixth inside 20 s annoys him");
  assert.equal(tapMode(taps, 6_000, false), "annoyed");
  assert.equal(isAnnoyed(taps, 30_000), false, "it passes");
  assert.equal(tapMode([], 0, true), "cold", "a rupture is cold whatever the taps");

  assert.deepEqual([4, 5, 11, 12, 17, 18, 23, 0].map(timeOfDayOf), [
    "night",
    "morning",
    "morning",
    "day",
    "day",
    "night",
    "night",
    "night",
  ]);
  assert.equal(wordCount("You left the lab light on again."), 7);
  assert.equal(wordCount("灯りを消しておいた。"), 5, "CJK: one word per two characters");
  assert.equal(
    wordCount("그는 아침에도 연구실의 불을 끄고 아무런 말도 없이 조용히 돌아왔습니다."),
    10,
    "Korean puts spaces between its words: 10 words of 30 syllables are 10, within a line's 14",
  );
  assert.equal(sentenceCount("You left it on. I turned it off. Don't thank me."), 3);
  assert.equal(sentenceCount("灯りを消した。礼はいらない。"), 2);
  assert.equal(sentenceCount("No full stop at the end"), 1);
  assert.equal(sentenceCount("Rest well. ♡"), 1, "a trailing symbol is not a sentence");
  assert.equal(sentenceCount("Hi! :)"), 1);
  assert.equal(sentenceCount("Rest well.♡"), 1, "a symbol glued to the terminator still closes the sentence");
  assert.equal(sentenceCount("One. Two. Three.♡"), 3);
  assert.equal(sentenceCount("Wait...what"), 1, "an ellipsis glued to a word is one mark, not a closed sentence");

  // A tap never repeats the line just shown while the pool has another; the phone types 40 ms a character, 4 s at most,
  // less what the player already waited.
  assert.equal(
    pickLine(["a", "b"], "a", () => 0),
    "b",
  );
  assert.equal(pickLine(["a"], "a"), "a", "a pool of one repeats");
  assert.equal(pickLine([], null), null);
  assert.equal(typingDelay(""), 0);
  assert.equal(typingDelay("hello"), 200);
  assert.equal(typingDelay("a".repeat(200)), 4000, "capped");
  assert.equal(typingDelay("hello", 100), 100, "less the wait already spent");
  assert.equal(typingDelay("hello", 9_000), 0);
});

test("his face on Home and the ref a tap line is voiced under (pure)", () => {
  // A tap's face while its line shows, else the note's, else cold during a rupture, else his plain look.
  assert.equal(homeFace("hurt", tapFace(null, "head", "fond"), false), "tender");
  assert.equal(homeFace("hurt", tapFace(null, "head", "annoyed"), false), "flustered");
  assert.equal(homeFace("tender", tapFace(null, "head", "cold"), true), "cold");
  assert.equal(homeFace("hurt", null, true), "hurt", "the note's face outlasts the rupture's default");
  assert.equal(homeFace("", null, true), "cold");
  assert.equal(homeFace("", null, false), "");
  // Each line has its own clip (the Engine never keys one by its text), stable from visit to visit.
  const ref = tapLineRef(KAI, "Careful with the hair.");
  assert.match(ref, new RegExp(`^tap:${KAI}:[0-9a-z]+$`));
  assert.equal(tapLineRef(KAI, "Careful with the hair."), ref);
  assert.notEqual(tapLineRef(KAI, "Careful with the hair!"), ref);
  assert.notEqual(tapLineRef(MIR, "Careful with the hair."), ref);
});
