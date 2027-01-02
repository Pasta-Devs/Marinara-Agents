// Otome Hearth's animated scenes (#3169): the arc's plan, the chapter's node and the scene writer's key image, then the
// film: its prompt, its record's states, its file and the route that serves it. The Engine's video service is a fake
// that counts paid calls; the package's folder is a real one (fixtures/package-files.mjs). #3218: the pictures of people
// and the painted last frame that go along with the clip where the video model takes them.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type {
  Chapter,
  VideoSettings,
  World,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/api-types.ts";
import {
  defaultContent,
  defaultVideos,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/content.ts";
import {
  cgView,
  lateKeyImage,
  queueScenePaints,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/cg.ts";
import { createOtomeArt } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/expressions.ts";
import { filmRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/film.ts";
import {
  paintSettled,
  paintSlot,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/art/paint.ts";
import {
  INDEX_TARGET,
  arcId,
  beatId,
  chapterId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import {
  arcPlanMessages,
  beatMessages,
  chapterPlanMessages,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { registerArtRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/art.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import { normalizeIndex } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/index.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import {
  normalizeState,
  readRun,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/state.ts";
import {
  ArcPlanSchema,
  animatedScene,
  normalizeArc,
  normalizeArcPlan,
  type StoryArc,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story-arc.ts";
import {
  normalizeBeat,
  normalizeChapter,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/story.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { normalizeWorld } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { normalizeChapterPlan } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/chapters.ts";
import { ChapterPlanSchema } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/story/replies.ts";
import {
  KEY,
  PNG,
  artWorld,
  beat,
  readStoredBeat,
  routesOf,
  saveBeat,
  seedChapter,
  setImages,
  until,
  type PaidCall,
} from "./fixtures/otome-forge-art.ts";
import {
  CAST,
  HE,
  KAI,
  beatReply,
  bible,
  friendBible,
  json,
  planReply,
  seedFriend,
  storyRoutes,
} from "./fixtures/otome-forge-story.ts";
import { fakeArcReply, type FakeReply } from "./fixtures/otome-forge-fakes.ts";
import { createPackageFiles } from "./fixtures/package-files.mjs";

const WHAT = "On the lamp room's gallery Kai catches Ines by the sleeve and kisses her for the first time.";
const CG = { at: 1, brief: "Rain on the lamp room glass; she catches his sleeve.", cast: ["Kai", "Ines"] };
const VIDEOS: VideoSettings = { ...defaultVideos(), enabled: true, connectionId: "conn-video" };

const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
/** The smallest file the package takes for an MP4, another one for each `n`. */
const mp4 = (n: number) => Buffer.from(`\0\0\0\x18ftypmp42 clip ${n}`);
const filmReply = (seconds = 20, prompt = "He leans in; the rain slides down the glass.") => json({ seconds, prompt });
const isFilmWriter = (messages: ReadonlyArray<{ content: string }>) =>
  !!messages[0]?.content.startsWith("You write the prompt a video model makes");
/** The film prompt writer's reply for its calls, and a plain scene without a key image for the beat writer's. */
const anyReply: FakeReply = (messages) => (isFilmWriter(messages) ? filmReply() : json(beatReply()));

interface ClipRequest {
  connectionId: string;
  galleryImageId: string;
  prompt: string;
  durationSeconds: number;
  aspectRatio: string;
  characterImages?: Array<{ name: string; image: string }>;
  lastFrameImage?: string;
  signal: AbortSignal;
}

/**
 * The art fixture's world with animated scenes on, node 1 of its chapter carrying one (`arc` names what it shows), a
 * package folder of its own and a video service: `animate(request, n)` runs before the n-th clip is returned (1-based).
 */
async function filmWorld(
  context: TestContext,
  runKey: string,
  {
    videos = {},
    images = {},
    content = {},
    replies = Array.from({ length: 8 }, () => anyReply),
    animate,
    before,
    describe,
  }: {
    videos?: Partial<VideoSettings>;
    images?: Parameters<typeof setImages>[2];
    content?: Partial<World["content"]>;
    replies?: FakeReply[];
    animate?: (request: ClipRequest, n: number) => unknown;
    before?: (call: PaidCall, n: number) => void | Promise<void>;
    describe?: (connectionId: string) => Promise<unknown>;
  } = {},
) {
  const t = await artWorld({ runKey, images, replies, engineDeletes: true, ...(before ? { before } : {}) });
  await seedChapter(t.store, t.runId);
  const animated = (chapter: Chapter): Chapter => ({
    ...chapter,
    nodes: chapter.nodes.map((node) => (node.i === 1 ? { ...node, animated: true } : node)),
  });
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, KEY)), normalizeChapter, animated);
  await t.store.mutateDoc(runDocTarget("arc", arcId(t.runId, 1)), normalizeArc, () =>
    arc({ animated: [{ chapter: 1, what: WHAT }] })!,
  );
  const change = (settings: Partial<VideoSettings>, contents: Partial<World["content"]> = {}) =>
    t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
      ...world,
      videos: { ...VIDEOS, ...world.videos, ...settings },
      content: { ...world.content, ...contents },
    }));
  await change(videos, content);

  const folder = await mkdtemp(join(tmpdir(), "otome-films-"));
  context.after(() => rm(folder, { recursive: true, force: true }));
  const files = createPackageFiles(folder, { packageId: "otome-forge" });
  const clips: ClipRequest[] = [];
  const service = {
    async animateGalleryImage(request: ClipRequest) {
      clips.push(request);
      const n = clips.length;
      await animate?.(request, n);
      return { base64: mp4(n).toString("base64"), mimeType: "video/mp4" };
    },
    ...(describe ? { describe } : {}),
  };
  const runtime = {
    ...t.runtime,
    integrations: { ...t.runtime.integrations, videos: service },
  } as unknown as typeof t.runtime;
  const deps = { ...t.deps, runtime, files };
  const art = createOtomeArt(deps);
  context.after(() => art.dispose());
  const call = routesOf(registerArtRoutes, { ...deps, art }, runKey);
  /** Writes beat 1, the animated one, and paints it as the beat writer does; resolves when picture and film have ended. */
  const write = async (changes: Parameters<typeof beat>[1] = {}, review = false) => {
    const written = await saveBeat(t.store, t.runId, beat(1, { places: [], cg: CG, ...changes }));
    await queueScenePaints(deps, t.runId, written, { debugMode: true, review });
    return written;
  };
  const cg = async () => cgView(t.runId, (await readStoredBeat(t.store, t.runId, 1))!)!;
  const filmState = (state: string) => until(async () => (await cg()).film?.state === state, `the film ${state}`);
  return {
    ...t,
    deps,
    art,
    call,
    write,
    cg,
    filmState,
    change,
    clips,
    files,
    /** The film prompt writer's calls: its system and user messages. */
    writers: () =>
      t.calls
        .filter((made) => isFilmWriter(made.messages))
        .map((made) => ({
          connectionId: made.connectionId,
          system: made.messages[0]!.content,
          user: made.messages.at(-1)!.content,
        })),
    /** The key image prompts painted so far. */
    painted: () => t.paid.filter((paid) => paid.method === "generateBannerArt").map((paid) => paid.request),
    stored: async () => (await files.list("films/")).map((file: { path: string }) => file.path),
    /** Waits until the file of the film at `url` is gone. */
    gone: (url: string) =>
      until(async () => !(await files.stat(url.replace("/api/otome-forge/", ""))), "the film's file removed"),
    album: async () => (await t.store.readDoc(stateId(t.runId), normalizeState))!.album.cgs,
    scene: () => call("GET", "/runs/:run/art/scene", { key: KEY, i: "1" }),
    read: () =>
      t.store.updateDoc(runDocTarget("beat", beatId(t.runId, KEY, 1)), normalizeBeat, (stored) => ({
        ...stored,
        readThrough: 2,
      })),
    progress: (beatsRead: number, completed = false) =>
      t.store.updateDoc(runDocTarget("state", stateId(t.runId)), normalizeState, (state) =>
        normalizeState({ ...state, chapters: { [KEY]: { beatsRead, ...(completed ? { completed: true } : {}) } } }),
      ),
  };
}

function arc(changes: Record<string, unknown> = {}, from = 1): StoryArc {
  const parsed = ArcPlanSchema.safeParse({ ...JSON.parse(fakeArcReply()), ...changes });
  assert.ok(parsed.success, "the arc reply matches the schema");
  const planned = normalizeArcPlan(parsed.data, {
    number: 1,
    from,
    resolveLi: (value) => CAST.find((li) => li.id === value || li.name === value)?.id ?? null,
    revealed: new Set<string>(),
    truthTold: false,
  });
  assert.equal(typeof planned, "object", String(planned));
  return planned as StoryArc;
}

const units = CAST.map((li) => ({ ...normalizeUnit({}), id: li.id, name: li.name, pronouns: HE, bible: bible() }));
const planWorld = (videos?: Partial<VideoSettings>, changes: Record<string, unknown> = {}) =>
  normalizeWorld({
    connections: { narration: "conn-text" },
    images: { connectionId: "conn-image" },
    ...(videos ? { videos: { ...VIDEOS, ...videos } } : {}),
    ...changes,
  });

// The plan

test("an arc keeps at most two animated scenes in chapters of its own; a broken entry never asks for the plan again", () => {
  const shown = (animated: unknown, from = 1) => arc({ animated }, from).animated;
  assert.deepEqual(
    shown(
      [
        { chapter: 7, what: WHAT },
        { chapter: 3, what: "The bell rises from the harbour." },
      ],
      11,
    ),
    [
      { n: 13, what: "The bell rises from the harbour." },
      { n: 17, what: WHAT },
    ],
  );
  assert.deepEqual(
    shown([
      { chapter: 2, what: WHAT },
      { chapter: 2, what: "A second one in the same chapter." },
      { chapter: 99, what: "Past the arc's end." },
      { chapter: 4, what: "  " },
      "nonsense",
      { chapter: 5, what: "The lamp goes out." },
      { chapter: 6, what: "A third one." },
    ]),
    [
      { n: 2, what: WHAT },
      { n: 5, what: "The lamp goes out." },
    ],
  );
  for (const none of [undefined, null, "one", []]) assert.equal(shown(none), undefined);
  // Read back from the store the same; an arc of an earlier version has none.
  const kept = arc({ animated: [{ chapter: 2, what: WHAT }] });
  assert.deepEqual(normalizeArc(JSON.parse(json(kept)))!.animated, [{ n: 2, what: WHAT }]);
  assert.equal(normalizeArc(JSON.parse(json(arc())))!.animated, undefined);
});

test("every arc holds an animated scene: an arc that names none has it in its last chapter, with its ending", () => {
  const named = arc({ animated: [{ chapter: 2, what: WHAT }] });
  assert.deepEqual(
    [1, 2, 10].map((n) => animatedScene(named, n)),
    [null, WHAT, null],
  );
  const story = arc();
  assert.equal(animatedScene(story, 10), "The bell is raised and the one who rang it is named.");
  assert.equal(animatedScene(story, 9), null);
  // A breathing arc has no ending, so its last chapter's purpose says it.
  const breathing = arc(JSON.parse(fakeArcReply("BREATHING arc")));
  assert.equal(breathing.kind, "breathing");
  assert.equal(animatedScene(breathing, breathing.endsAt), breathing.plan.at(-1)!.purpose);
  assert.equal(animatedScene(null, 1), null);
  assert.equal(animatedScene(story, 11), null);
});

test("the arc and chapter planners are told of animated scenes only while they are on; off, their prompts stay the same", () => {
  const input = {
    player: normalizePlayer({}),
    units,
    state: normalizeState({}),
    memory: "",
    previous: [],
    chapters: [],
    number: 1,
    from: 1,
  };
  const plan = (world: World) => arcPlanMessages({ ...input, world }).map((message) => message.content);
  const before = plan(planWorld());
  const line =
    "- animated: 1 or 2 moments of this arc that the player sees as a short film, each in a different chapter. Pick the strongest turns between the protagonist and a love interest, or the arc's big event. what: who is there, where, and what happens, all of it visible. It happens whatever the player chooses. Everyone in it is an adult.";
  const on = plan(planWorld({}))[0]!;
  assert.ok(on.includes(`\n${line}\n`));
  assert.ok(on.includes('"animated": [{"chapter": 0, "what": "..."}]'));
  // Switched off, or without a video or an image connection, they count as off.
  for (const off of [
    planWorld({ enabled: false }),
    planWorld({ connectionId: null }),
    planWorld({}, { images: { connectionId: null } }),
  ])
    assert.deepEqual(plan(off), before);

  const chapter = (animated?: string | null) =>
    chapterPlanMessages({
      world: planWorld({}),
      player: normalizePlayer({}),
      units,
      state: normalizeState({}),
      number: 2,
      lead: KAI,
      memory: "",
      arc: arc(),
      ...(animated === undefined ? {} : { animated }),
    })
      .map((message) => message.content)
      .join("\n");
  assert.ok(
    chapter(WHAT).includes(
      `THIS CHAPTER HOLDS AN ANIMATED SCENE: ${WHAT} Set "animated": true on the one node that carries it, and write its guide toward that moment.`,
    ),
  );
  assert.equal(chapter(null), chapter());
  assert.doesNotMatch(chapter(), /ANIMATED/u);
});

test("one node carries the chapter's animated scene, with a key image on top of the usual two", () => {
  const nodesOf = (marks: Record<number, object>, animated = true, children: string[] = []) => {
    const reply = planReply();
    reply.nodes = reply.nodes.map((node: object, i: number) => ({ ...node, ...marks[i] }));
    const plan = normalizeChapterPlan(ChapterPlanSchema.parse(reply), {
      units: CAST,
      state: normalizeState({}),
      world: { content: defaultContent() },
      number: 1,
      lead: KAI,
      ...(animated ? { animated } : {}),
      children,
    });
    assert.ok(typeof plan !== "string", String(plan));
    return plan.nodes;
  };
  const carriers = (nodes: Chapter["nodes"]) => nodes.filter((node) => node.animated).map((node) => node.i);
  // The planner's one mark stays, and its two other key images with it.
  const marked = nodesOf({ 1: { animated: true }, 3: { cg: true }, 4: { cg: false } });
  assert.deepEqual(carriers(marked), [1]);
  assert.deepEqual(
    marked.filter((node) => node.cg).map((node) => node.i),
    [1, 3, 5],
  );
  // None marked: the last ordinary scene with a key image, else the last ordinary one, before a climax.
  assert.deepEqual(carriers(nodesOf({ 3: { cg: true } })), [3]);
  assert.deepEqual(carriers(nodesOf({})), [6]);
  // Several marked: one of those.
  assert.deepEqual(carriers(nodesOf({ 1: { animated: true }, 5: { animated: true } })), [1]);
  // A marked one with a child friend gets no film, so another one carries it.
  const withKaveh = { 1: { animated: true, guide: "Kaveh shows Kai the ledger." } };
  assert.deepEqual(carriers(nodesOf(withKaveh, true, ["Kaveh"])), [6]);
  // A chapter that holds none drops a mark of its own accord.
  assert.deepEqual(carriers(nodesOf({ 1: { animated: true } }, false)), []);
  // The mark is stored with the chapter.
  assert.deepEqual(carriers(normalizeChapter({ key: KEY, lead: KAI, nodes: marked })!.nodes), [1]);
});

test("the scene writer of the animated node always gives a key image, explicit when either rating allows it", () => {
  const chapter = normalizeChapter({
    key: KEY,
    kind: "main",
    number: 1,
    lead: KAI,
    nodes: [
      { i: 0, kind: "beat", guide: "Kai waits at the lamp.", cast: [KAI], cg: true },
      { i: 1, kind: "beat", guide: WHAT, cast: [KAI], cg: true, animated: true },
    ],
  })!;
  const messages = (world: World, i: number) =>
    beatMessages({
      world,
      player: normalizePlayer({}),
      units,
      state: normalizeState({}),
      chapter,
      node: chapter.nodes[i]!,
      storySoFar: [],
      memory: "",
    })
      .map((message) => message.content)
      .join("\n");
  const line = (text: string) => text.split("\n").find((entry) => entry.startsWith("- cg: "))!;
  const on = line(messages(planWorld({}), 1));
  assert.match(on, /^- cg: this node carries the key image its animated scene starts from: add "cg": /u);
  assert.ok(
    on.endsWith(
      "at: the index of the segment the film plays at. cast: the exact names of at most 3 people in the frame. The lines before it lead up to the moment; the lines after it pick up from what the film showed.",
    ),
  );
  // Another node, or animated scenes turned off since, get the usual line.
  for (const usual of [line(messages(planWorld({}), 0)), line(messages(planWorld({ enabled: false }), 1))])
    assert.match(usual, /MAY carry one key image/u);
  const heat = { content: { ...defaultContent(), heat: "explicit" } };
  const mark = (videos: Partial<VideoSettings>, i: number) =>
    line(messages(planWorld(videos, heat), i)).includes('"explicit"');
  assert.equal(mark({ rating: "explicit" }, 1), true, "the videos' rating allows it");
  assert.equal(mark({ rating: "explicit" }, 0), false, "only on the node that is animated");
  assert.equal(mark({ rating: "suggestive" }, 1), false);
});

test("an animated scene written without its key image gets one in its last third, with whoever is there", async (context) => {
  const t = await filmWorld(context, "r-filmlate-aaaaaa");
  const run = (await readRun(t.store, t.runId))!;
  const chapter = (await t.store.readDoc(chapterId(t.runId, KEY), normalizeChapter))!;
  const line = (speaker: string, text: string) => ({ speaker, text });
  const segments = [
    { ...line("", "The lamp hisses."), place: "The Lamp Room" },
    line("Mireille", "I'll leave you two."),
    { ...line("Mireille", "Goodnight."), exits: [CAST.find((li) => li.name === "Mireille")!.id] },
    line("Kai", "You came back."),
    line("Ines", "Someone had to."),
    line("Kai", "Stay."),
  ];
  const late = lateKeyImage(run, chapter, beat(1, { segments }));
  assert.equal(late.at, 4);
  assert.deepEqual([...late.cast].sort(), ["Ines", "Kai"]);
  assert.equal(late.explicit, undefined);

  // The beat writer gives it one when the reply holds no cg, and its picture and film follow; an ordinary scene stays bare.
  await saveBeat(t.store, t.runId, beat(0));
  await t.progress(1);
  const story = storyRoutes({ ...t.deps, art: t.art }, "r-filmlate-aaaaaa");
  const served = await story("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: KEY, i: "1" });
  assert.equal(served.status, 200, json(served.body));
  assert.equal(served.body.beat.cg.at, 2);
  assert.ok(served.body.beat.cg.film, "the scene answers with its film's record");
  await t.filmState("ready");
  await t.settle();
  assert.equal((await readStoredBeat(t.store, t.runId, 2))!.cg, undefined);
});

test("an animated scene that a limit changed from its plan gets a film of the scene as written, not of that plan", async (context) => {
  const runKey = "r-filmlimited-aaaaaa";
  const t = await filmWorld(context, runKey, {
    content: { heat: "explicit" },
    replies: Array.from(
      { length: 8 },
      (): FakeReply => (messages) =>
        isFilmWriter(messages) ? filmReply() : json(beatReply({ limited: "pregnancy", cg: { at: 1, cast: ["Kai"] } })),
    ),
  });
  await t.store.updateDoc(runDocTarget("chapter", chapterId(t.runId, KEY)), normalizeChapter, (chapter) => ({
    ...chapter,
    nodes: chapter.nodes.map((node) => (node.i === 1 ? { ...node, sex: true } : node)),
  }));
  await saveBeat(t.store, t.runId, beat(0));
  await t.progress(1);
  const story = storyRoutes({ ...t.deps, art: t.art }, runKey);
  const served = await story("POST", "/runs/:run/chapters/:key/beats/:i", {}, { key: KEY, i: "1" });
  assert.equal(served.status, 200, json(served.body));
  assert.ok(served.body.beat.cg.film, "the scene answers with its film's record");
  await t.filmState("ready");
  const [writer] = t.writers();
  assert.equal(t.clips.length, 1);
  assert.doesNotMatch(writer!.user, /WHAT THE FILM SHOWS/u);
  assert.ok(!writer!.user.includes(WHAT));
  assert.match(writer!.user, /\n>>> /u);
});

// The film

test("an animated scene's film is made once from its painted key image, saved as a file and kept in the Album", async (context) => {
  const t = await filmWorld(context, "r-filmmake-aaaaaa", {
    replies: [filmReply(40, "He leans in. ".repeat(400).trim())],
    describe: async (connectionId) => {
      assert.equal(connectionId, "conn-video");
      return {
        minSeconds: 4,
        maxSeconds: 12,
        promptMaxLength: 9000,
        startsFromPicture: true,
        instructions: "One slow shot.",
      };
    },
  });
  await t.write();
  const film = (await t.cg()).film!;
  assert.deepEqual(
    [film.state, film.seconds, film.error],
    ["ready", 12, undefined],
    "moved into what the service makes",
  );
  assert.equal(t.clips.length, 1);
  const { signal, ...clip } = t.clips[0]!;
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(clip, {
    connectionId: "conn-video",
    galleryImageId: (await t.cg()).art!.ref!.slice("global-gallery:".length),
    prompt: "He leans in. ".repeat(400).trim(),
    durationSeconds: 12,
    aspectRatio: "9:16",
    debugMode: true,
  });
  const file = `${digest(t.runId)}/${digest(mp4(1))}.mp4`;
  assert.equal(film.url, `/api/otome-forge/films/${file}`);
  assert.deepEqual(await t.stored(), [`films/${file}`]);

  const [writer, ...more] = t.writers();
  assert.equal(more.length, 0);
  assert.equal(writer!.connectionId, "conn-text", "Video prompts, else Image prompts, else Messages, else Story");
  assert.equal(
    writer!.system,
    [
      "You write the prompt a video model makes one animated scene of an otome visual novel from.",
      'Reply with ONLY a JSON object: {"seconds": 0, "prompt": "..."}',
      "- The film starts from the key image and plays the moment at the marked line, up to where the next line picks up.",
      "- seconds: how long the moment needs, from 4 to 12.",
      "- Write plain English in the order things happen: what each person does, how their face and body change, what the camera does, the light and the sounds. One continuous place and time, with only as much action as fits the length.",
      "- Keep the picture's art style and everyone's looks and clothes. Nobody else appears. Nobody speaks, and there is no written text.",
      "- The prompt has at most 9000 characters.",
      "- Lines (never written, not even implied): a love interest's violence toward the protagonist; dubious consent; non-consent; pregnancy.",
      "- Veils (may happen only off the page; cut away and show at most the aftermath): gore; captivity; stalking; torture; self-harm.",
      "",
      "<video_prompting_instructions>",
      "Apply these video-backend instructions when writing the provider-ready prompt. They are instructions, not text to copy into the prompt:",
      "One slow shot.",
      "</video_prompting_instructions>",
    ].join("\n"),
  );
  assert.match(writer!.user, /^THE PEOPLE IN THE FRAME\nKai/u);
  assert.ok(writer!.user.includes(`WHAT THE FILM SHOWS\n${WHAT}\n`));
  assert.ok(writer!.user.includes("THE KEY IMAGE'S PROMPT\nThe moment: Kai: You came back."));
  assert.ok(writer!.user.includes("\n>>> Kai: You came back.\n"));

  // The reader's poll has the film, never its prompt; served or painted again, nothing more is paid for.
  const scene = await t.scene();
  assert.deepEqual(scene.body.cg.film, film);
  assert.equal("filmPrompt" in scene.body.cg, false);
  await queueScenePaints(t.deps, t.runId, (await readStoredBeat(t.store, t.runId, 1))!, { debugMode: false });
  assert.deepEqual((await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 })).body.film, film);
  assert.equal(t.clips.length, 1);
  await t.progress(1);
  await t.read();
  const seen = await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  assert.deepEqual(seen.body.album[0].film, { url: film.url, seconds: 12 });
});

test("a video model that takes no first frame is told so, since it sees the prompt alone", async (context) => {
  const line =
    "- The video model does not see the key image: describe the place, the art style, and everyone's looks and clothes.";
  const limits = { minSeconds: 4, maxSeconds: 12, promptMaxLength: 9000, instructions: "" };
  for (const startsFromPicture of [false, true]) {
    const t = await filmWorld(context, `r-filmframe-${startsFromPicture ? "bbbbbb" : "aaaaaa"}`, {
      images: { style: "oil paint" },
      describe: async () => ({ ...limits, startsFromPicture }),
    });
    t.images.styleProfile = async () => ({
      styleText: "",
      positiveTags: "",
      negativeTags: "",
      tagged: true,
      lead: "score_9, score_8_up, soft watercolour",
    });
    await t.write();
    const { system } = t.writers()[0]!;
    assert.equal(system.split("\n").includes(line), !startsFromPicture);
    // Without a video style it is told how the pictures look, since it has none to keep the style of.
    assert.equal(
      system.includes("- The style: oil paint, soft watercolour. Keep everyone's looks and clothes."),
      !startsFromPicture,
    );
    // The videos' own style takes the place of the style words among a Pony profile's leading tags too.
    await t.change({ style: "1990s anime" });
    await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
    await t.filmState("ready");
    assert.match(t.painted()[1]!.prompt, /^score_9, score_8_up, 1990s anime/u);
    assert.doesNotMatch(t.painted()[1]!.prompt, /watercolour|oil paint/u);
    assert.match(t.writers()[1]!.system, /^- The style: 1990s anime\. Keep/mu);
  }
});

test("an ordinary key image, and one of a chapter already read, makes no film", async (context) => {
  const t = await filmWorld(context, "r-filmnone-aaaaaa");
  const plain = await saveBeat(t.store, t.runId, beat(0, { places: [], cg: CG }));
  await queueScenePaints(t.deps, t.runId, plain, { debugMode: false });
  assert.equal(t.painted().length, 1);
  assert.equal((await readStoredBeat(t.store, t.runId, 0))!.cg!.film, undefined);
  assert.equal((await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 0 })).status, 404);
  // A replay paints the picture its first read never had, and that is all.
  await t.progress(3, true);
  await t.write();
  assert.equal(t.painted().length, 2);
  assert.equal((await t.cg()).film, undefined);
  assert.equal(t.clips.length + t.writers().length, 0);
});

test("the video style is the film's and its key image's look; without one both keep the picture's", async (context) => {
  const t = await filmWorld(context, "r-filmstyle-aaaaaa", { images: { style: "oil paint" } });
  t.images.styleProfile = async () => ({ styleText: "soft watercolour", positiveTags: "", negativeTags: "sketchy" });
  await t.write();
  assert.match(t.painted()[0]!.prompt, /oil paint, soft watercolour/u);
  assert.match(
    t.writers()[0]!.system,
    /^- Keep the picture's art style and everyone's looks and clothes\. Nobody else/mu,
  );
  await t.change({ style: "1990s anime" });
  assert.equal((await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 })).body.art.state, "ready");
  await t.filmState("ready");
  assert.match(t.painted()[1]!.prompt, /1990s anime/u);
  assert.doesNotMatch(t.painted()[1]!.prompt, /oil paint|watercolour/u);
  assert.doesNotMatch(t.painted()[1]!.negativePrompt ?? "", /sketchy/u);
  assert.match(
    t.writers()[1]!.system,
    /^- The style: 1990s anime\. Keep everyone's looks and clothes\. Nobody else appears\. Nobody speaks, and there is no written text\.$/mu,
  );
  // Another scene's picture keeps the story's own style.
  const plain = await saveBeat(t.store, t.runId, beat(0, { places: [], cg: CG }));
  await queueScenePaints(t.deps, t.runId, plain, { debugMode: false });
  assert.match(t.painted()[2]!.prompt, /oil paint, soft watercolour/u);
});

test("an animated scene's picture is explicit only while its film may be; the explicit films' connection makes that film", async (context) => {
  const t = await filmWorld(context, "r-filmrating-aaaaaa", {
    images: { rating: "explicit" },
    videos: { rating: "suggestive", explicitConnectionId: "conn-video-x" },
    content: { heat: "explicit" },
  });
  const explicit = /nsfw, explicit, uncensored|explicit adult scene/u;
  await t.write({ cg: { ...CG, explicit: true } });
  assert.doesNotMatch(t.painted()[0]!.prompt, explicit);
  assert.match(
    t.writers()[0]!.system,
    /^- The film at this rating: (?!.*explicit).*Never show a Line; a Veil only as its before or after\. Everyone in it is an adult\.$/mu,
  );
  assert.equal(t.clips[0]!.connectionId, "conn-video");

  await t.change({ rating: "explicit" });
  await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await t.filmState("ready");
  assert.match(t.painted()[1]!.prompt, explicit);
  assert.match(t.writers()[1]!.system, /^- The film at this rating: .*explicit/mu);
  assert.equal(t.clips[1]!.connectionId, "conn-video-x");

  // The film alone may be explicit: the picture stays within its own rating.
  await setImages(t.store, t.runId, { rating: "suggestive" });
  await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await t.filmState("ready");
  assert.doesNotMatch(t.painted()[2]!.prompt, explicit);
  assert.equal(t.clips[2]!.connectionId, "conn-video-x");
});

test("no film starts from a picture painted explicit once the videos' rating no longer allows that", async (context) => {
  let refuse = true;
  const t = await filmWorld(context, "r-filmlowered-aaaaaa", {
    images: { rating: "explicit" },
    videos: { rating: "explicit" },
    content: { heat: "explicit" },
    animate: () => {
      if (refuse) throw new Error("busy");
    },
  });
  await t.write({ cg: { ...CG, explicit: true } });
  assert.equal((await t.cg()).film!.state, "failed");
  refuse = false;
  await t.change({ rating: "sfw" });
  const again = await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 });
  assert.equal(again.status, 409);
  assert.match(json(again.body), /Set them back to Explicit, or repaint the picture/u);
  assert.equal(t.clips.length, 1, "nothing is paid for");
  // Repainted, the picture follows the rating, and so may its film.
  await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await t.filmState("ready");
  assert.equal(t.clips.length, 2);
});

test("a refused film names its connection and the reason; Try again pays the prompt writer only when something changed", async (context) => {
  let refuse = true;
  const t = await filmWorld(context, "r-filmrefuse-aaaaaa", {
    animate: () => {
      if (refuse) throw new Error("Seedance video returned 400: the prompt was refused\nrequest id 7");
    },
  });
  await t.write();
  const film = (await t.cg()).film!;
  assert.equal((await t.cg()).art!.state, "ready", "the picture is there all the same");
  assert.deepEqual([film.state, film.connection, film.url], ["failed", "video", undefined]);
  assert.deepEqual(film.provider, {
    job: "video",
    connectionId: "conn-video",
    reason: "Seedance video returned 400: the prompt was refused",
  });
  assert.deepEqual(await t.stored(), []);
  // Serving the scene again pays for nothing; only a tap does, and it answers once the film is on its way.
  await queueScenePaints(t.deps, t.runId, (await readStoredBeat(t.store, t.runId, 1))!, { debugMode: false });
  assert.equal(t.clips.length, 1);
  const again = () => t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 });
  assert.equal((await again()).body.film.state, "pending");
  await t.filmState("failed");
  assert.deepEqual([t.clips.length, t.writers().length], [2, 1]);
  await t.change({ maxSeconds: 10 });
  refuse = false;
  await again();
  await t.filmState("ready");
  assert.deepEqual([t.clips.length, t.writers().length], [3, 2], "another length writes the prompt again");
  assert.equal((await t.cg()).film!.seconds, 10);
  // Turned off, the film stays; one that failed asks for the connection instead of a payment.
  await t.change({ enabled: false });
  assert.equal((await t.scene()).body.cg.film.state, "ready");
});

test("a film whose prompt writer fails, or whose answer is no MP4, is failed and saves nothing", async (context) => {
  const t = await filmWorld(context, "r-filmwriter-aaaaaa", { replies: [new Error("Fake API error 503: busy")] });
  await t.store.updateDoc(runDocTarget("world", worldId(t.runId)), normalizeWorld, (world) => ({
    ...world,
    connections: { ...world.connections, imagePrompts: "conn-prompts", videoPrompts: "conn-films" },
  }));
  await t.write();
  const film = (await t.cg()).film!;
  assert.deepEqual([film.state, film.connection, film.provider?.job], ["failed", undefined, "videoPrompts"]);
  assert.equal(film.provider!.connectionId, "conn-films", "Video prompts' own connection");
  assert.equal(t.clips.length, 0, "no clip without a prompt");

  const other = await filmWorld(context, "r-filmbytes-aaaaaa");
  other.deps.runtime.integrations!.videos.animateGalleryImage = async () =>
    ({ base64: Buffer.from("<html>not a video</html>").toString("base64"), mimeType: "video/mp4" }) as never;
  await other.write();
  assert.equal((await other.cg()).film!.state, "failed");
  assert.deepEqual(await other.stored(), []);
});

test("Ask before painting holds the picture and its film for one tap, and that tap makes both", async (context) => {
  const t = await filmWorld(context, "r-filmask-aaaaaa", { images: { ask: true } });
  await t.write();
  const waiting = await t.cg();
  assert.deepEqual([waiting.art!.state, waiting.film!.state], ["waiting-consent", "waiting-consent"]);
  assert.equal((await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 })).status, 409, "no picture yet");
  assert.equal(t.paid.length + t.clips.length, 0);
  const tapped = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(tapped.body.art.state, "ready", "the tap answers with the picture");
  await t.filmState("ready");
  assert.deepEqual([t.painted().length, t.clips.length], [1, 1]);
});

test("a film a restart left pending reads as stopped until a tap; a picture that fails leaves its film stopped", async (context) => {
  let refuse = false;
  const t = await filmWorld(context, "r-filmrestart-aaaaaa", {
    before: (call) => {
      if (refuse && call.method === "generateBannerArt") throw new Error("the image service refused it");
    },
  });
  const pending = { state: "pending" as const, at: "2026-10-28T09:00:00.000Z" };
  const art = {
    state: "ready" as const,
    at: pending.at,
    url: "/api/global-gallery/file/old.png",
    ref: "global-gallery:old",
  };
  await saveBeat(t.store, t.runId, beat(1, { places: [], cg: { ...CG, art, film: pending } }));
  assert.equal((await t.scene()).body.cg.film.state, "stopped");
  await queueScenePaints(t.deps, t.runId, (await readStoredBeat(t.store, t.runId, 1))!, { debugMode: false });
  assert.equal(t.clips.length, 0);
  assert.equal((await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 })).body.film.state, "pending");
  await t.filmState("ready");
  assert.equal(t.clips[0]!.galleryImageId, "old");

  // A Repaint that fails keeps its picture and its film, and pays for no new one.
  refuse = true;
  const { url } = (await t.cg()).film!;
  assert.equal((await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 })).body.art.state, "failed");
  await t.filmState("stopped");
  assert.equal((await t.cg()).film!.url, url);
  assert.equal(t.clips.length, 1);
  await t.write({ written: { at: "2026-10-28T11:00:00.000Z", connectionId: "conn-text", model: "fake-model" } });
  const failed = await t.cg();
  assert.deepEqual([failed.art!.state, failed.film!.state], ["failed", "stopped"]);
  assert.equal(t.clips.length, 1);
});

test("a Repaint makes a new film; the old one plays until then, after a refusal too, and the Album follows", async (context) => {
  const gates: Array<() => void> = [];
  let hold = false;
  let refuse = false;
  const t = await filmWorld(context, "r-filmrepaint-aaaaaa", {
    animate: async () => {
      if (hold) await new Promise<void>((resolve) => gates.push(resolve));
      if (refuse) throw new Error("refused");
    },
  });
  await t.write();
  await t.progress(1);
  await t.read();
  await t.call("POST", "/runs/:run/art/cg/seen", { key: KEY, i: 1 });
  const first = (await t.cg()).film!;
  hold = true;
  const repaint = () => t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal((await repaint()).body.art.state, "ready");
  await until(() => gates.length === 1, "the new film being made");
  const meanwhile = await t.cg();
  assert.deepEqual([meanwhile.film!.state, meanwhile.film!.url], ["pending", first.url]);
  assert.deepEqual((await t.album())[0], {
    ...(await t.album())[0]!,
    ref: meanwhile.art!.ref,
    film: { url: first.url, seconds: 20 },
  });
  gates[0]!();
  await t.filmState("ready");
  const second = (await t.cg()).film!;
  assert.notEqual(second.url, first.url);
  await t.gone(first.url!);
  assert.equal((await t.stored()).length, 1);
  assert.equal((await t.album())[0]!.film!.url, second.url);

  // One still being made when the picture is painted over again is stopped, and only the newest is kept.
  await repaint();
  await until(() => gates.length === 2, "the third film being made");
  await repaint();
  await until(() => gates.length === 3, "the fourth film being made");
  assert.equal(t.clips[2]!.signal.aborted, true);
  assert.equal(t.clips[3]!.signal.aborted, false);
  refuse = true;
  gates[1]!();
  gates[2]!();
  await t.filmState("failed");
  assert.equal((await t.cg()).film!.url, second.url, "the film it had is still there");
  assert.deepEqual(await t.stored(), [second.url!.replace("/api/otome-forge/", "")]);
});

test("a film that waits behind another clip stops at once, so its repaint never waits for that clip", async (context) => {
  const t = await filmWorld(context, "r-filmqueue-aaaaaa");
  let free!: () => void;
  const other = paintSlot("conn-video", () => new Promise<void>((resolve) => (free = resolve)));
  const written = t.write();
  const painted = async () => (await readStoredBeat(t.store, t.runId, 1))?.cg?.art?.state === "ready";
  await until(painted, "the picture painted");
  const repainted = await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  assert.equal(repainted.body.art.state, "ready", "painted while the other clip is still being made");
  assert.equal(t.clips.length, 0);
  free();
  await Promise.all([other, written]);
  await t.filmState("ready");
  assert.equal(t.clips.length, 1, "only the repaint's film is made");
});

test("a rewrite, an ease-off before its line and a deleted story stop a film being made and remove its file", async (context) => {
  const runKey = "r-filmgone-aaaaaa";
  const t = await filmWorld(context, runKey, {
    animate: (_request, n) => (n === 1 || n === 3 ? undefined : new Promise(() => {})),
  });
  const rewritten = await t.write();
  assert.equal((await t.stored()).length, 1);
  // A rewrite lets go of the film the old scene had, and one still being made ends at once and saves nothing.
  const at = (n: number) => ({ at: `2026-10-28T1${n}:00:00.000Z`, connectionId: "conn-text", model: "fake-model" });
  const old = (await readStoredBeat(t.store, t.runId, 1))!;
  const making = t.write({ written: at(1) });
  await until(() => t.clips.length === 2, "the rewrite's film being made");
  await t.art.releaseBeatArt(t.runId, old);
  assert.deepEqual(await t.stored(), []);
  assert.equal(old.written.at, rewritten.written.at);
  const second = (await readStoredBeat(t.store, t.runId, 1))!;
  await saveBeat(t.store, t.runId, beat(1, { places: [], written: at(2) }));
  await t.art.releaseBeatArt(t.runId, second);
  assert.equal(t.clips[1]!.signal.aborted, true);
  await making;
  assert.equal((await readStoredBeat(t.store, t.runId, 1))!.cg, undefined);

  // Eased off before its line, a film already made goes with its record.
  await t.write({ written: at(3), cg: { ...CG, at: 2 } });
  const { url } = (await t.cg()).film!;
  assert.equal((await t.stored()).length, 1);
  await t.progress(1);
  const story = storyRoutes({ ...t.deps, art: t.art }, runKey);
  const eased = await story("POST", "/runs/:run/chapters/:key/beats/:i/ease-off", { segment: 0 }, { key: KEY, i: "1" });
  assert.equal(eased.status, 200, json(eased.body));
  await t.gone(url!);
  assert.equal((await t.cg()).film, undefined);

  // Deleting the story aborts what is being made and removes its folder.
  await t.progress(0);
  await t.files.write(`films/${digest(t.runId)}/${"a".repeat(64)}.mp4`, mp4(9));
  await t.files.write(`films/${digest("another story")}/${"b".repeat(64)}.mp4`, mp4(9));
  const last = t.write({ written: at(4) });
  await until(() => t.clips.length === 4, "one more film being made");
  const title = (await t.store.readDoc(INDEX_TARGET.id, normalizeIndex))!.runs[0]!.title;
  const remove = (files = t.deps.files) =>
    routesOf(registerRunRoutes, { ...t.deps, files, art: t.art }, runKey)("POST", "/runs/:run/delete", {
      confirmTitle: title,
    });
  // Films that cannot be removed leave the story listed, and the next delete finishes it.
  const locked = { ...t.deps.files, remove: () => Promise.reject(new Error("the file is in use")) };
  assert.equal((await remove(locked)).status, 500);
  assert.equal((await t.store.readDoc(INDEX_TARGET.id, normalizeIndex))!.runs.length, 1);
  const removed = await remove();
  assert.equal(removed.status, 200, json(removed.body));
  await last;
  assert.equal(t.clips[3]!.signal.aborted, true);
  assert.deepEqual(await t.stored(), [`films/${digest("another story")}/${"b".repeat(64)}.mp4`]);
});

test("a picture with a child friend in it is not animated, and nothing says so", async (context) => {
  const t = await filmWorld(context, "r-filmchild-aaaaaa");
  await seedFriend(t, { friend: friendBible({ age: 9 }) });
  await t.write({ cg: { ...CG, cast: ["Kaveh", "Ines"] } });
  assert.deepEqual([(await t.cg()).art!.state, (await t.cg()).film], ["ready", undefined]);
  assert.equal(t.clips.length + t.writers().length, 0);
});

// The pictures that go along with the first frame (#3218)

const KAI_LOOK = "/api/global-gallery/file/kai.png";
const INES_LOOK = "/api/global-gallery/file/ines.png";
const END = "Kai holds her wrist, his forehead against hers, eyes closed; both are soaked.";
/** What `describe` says of a connection that takes both kinds of picture. */
const TAKES_BOTH = {
  minSeconds: 4,
  maxSeconds: 15,
  promptMaxLength: 9000,
  startsFromPicture: true,
  instructions: "",
  endsOnPicture: true,
  characterPictures: 3,
  maxSecondsWithPictures: 10,
};
const endReply: FakeReply = (messages) =>
  isFilmWriter(messages)
    ? json({ seconds: 20, prompt: "He leans in; the rain slides down the glass.", end: END })
    : json(beatReply());
/** A picture as the fake Engine serves it: its bytes are its address, so a test sees whose it is. */
const pictureOf = (path: string) => `data:image/png;base64,${Buffer.from(path).toString("base64")}`;

/** filmWorld where Kai and Ines each have a painted look, every picture is its own, and the connection takes `facts`. */
async function picturedWorld(
  context: TestContext,
  runKey: string,
  {
    facts = {},
    ...options
  }: NonNullable<Parameters<typeof filmWorld>[2]> & { facts?: Record<string, unknown> | null } = {},
) {
  const t = await filmWorld(context, runKey, {
    replies: Array.from({ length: 8 }, () => endReply),
    ...(facts ? { describe: async () => ({ ...TAKES_BOTH, ...facts }) } : {}),
    ...options,
  });
  await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (kai) => ({
    ...kai,
    portrait: KAI_LOOK,
  }));
  await t.store.updateDoc(runDocTarget("player", playerId(t.runId)), normalizePlayer, (ines) => ({
    ...ines,
    portrait: INES_LOOK,
  }));
  t.images.cardAvatarImage = async (path) => ({ mime: "image/png", base64: Buffer.from(path).toString("base64") });
  return {
    ...t,
    /** The end pictures painted so far: the one paint here that the gallery does not get. */
    ends: () => t.paid.filter((paid) => paid.method === "generateImage").map((paid) => paid.request),
    filmEnd: async () => (await readStoredBeat(t.store, t.runId, 1))?.cg?.filmEnd,
  };
}

test("each person's picture and a painted last frame go along with the clip, where the connection takes them", async (context) => {
  const t = await picturedWorld(context, "r-filmpictures-aaaaaa");
  await t.write();
  const art = (await t.cg()).art!;
  const { signal: _signal, ...clip } = t.clips[0]!;
  assert.deepEqual(clip, {
    connectionId: "conn-video",
    galleryImageId: art.ref!.slice("global-gallery:".length),
    prompt: "He leans in; the rain slides down the glass.",
    durationSeconds: 10,
    aspectRatio: "9:16",
    characterImages: [
      { name: "Kai", image: pictureOf(`${KAI_LOOK}.cut.png`) },
      { name: "Ines", image: pictureOf(`${INES_LOOK}.cut.png`) },
    ],
    lastFrameImage: `data:image/png;base64,${PNG}`,
    debugMode: true,
  });

  const [writer, ...more] = t.writers();
  assert.equal(more.length, 0);
  assert.deepEqual(writer!.system.split("\n").slice(1, 7), [
    'Reply with ONLY a JSON object: {"seconds": 0, "prompt": "...", "end": "..."}',
    "- The film starts from the key image and plays the moment at the marked line, up to where the next line picks up.",
    "- seconds: how long the moment needs, from 4 to 10.",
    "- end: the film's last frame as a still picture: where everyone is, their pose, their faces and their clothes by then. The film's last action leads into it.",
    "- Write plain English in the order things happen: what each person does, how their face and body change, what the camera does, the light and the sounds. One continuous place and time, with only as much action as fits the length.",
    "- Call each person by the name given below: the video model also gets a picture of each of them.",
  ]);

  // The end picture: the key image's own way, from the scene up to the moment and then what the writer said it shows.
  const [, endWriter] = t.calls.filter((made) => made.messages[0]!.content.includes("paints one key image"));
  assert.ok(
    endWriter!.messages
      .at(-1)!
      .content.includes(`THE SCENE (the moment is marked >>>)\nThe lamp hisses.\nKai: You came back.\n>>> ${END}\n`),
  );
  const [end, ...others] = t.ends();
  assert.equal(others.length, 0);
  const key = t.painted()[0]!;
  assert.deepEqual(
    [end!.connectionId, end!.width, end!.height, end!.characters],
    [key.connectionId, key.width, key.height, 2],
  );
  assert.deepEqual(end!.referenceImages, [
    pictureOf(`${KAI_LOOK}.cut.png`),
    pictureOf(`${INES_LOOK}.cut.png`),
    pictureOf(art.url!),
  ]);
  const inKey =
    "Reference images, in order: Kai; Ines. Use them only for each person's face, hair, build and clothing, never for the pose, framing or background. Draw exactly two people, each appearing once.";
  const inEnd =
    "Reference images, in order: Kai; Ines; the same scene a moment earlier. Use the pictures of people only for each person's face, hair, build and clothing, never for the pose, framing or background. Keep the place, the light and the art style of that scene. Draw exactly two people, each appearing once.";
  assert.ok(key.prompt.includes(` ${inKey} `), key.prompt);
  assert.equal(end!.prompt, key.prompt.replace("Kai: You came back.", END).replace(inKey, inEnd));
  assert.equal(end!.negativePrompt, key.negativePrompt);

  // No picture of the story: the gallery has the key image alone, and its file is gone with the film made.
  assert.equal(t.uploads.length, 1);
  assert.equal((await t.stored()).length, 1);
  assert.match((await t.stored())[0]!, /\.mp4$/u);
  assert.equal(await t.filmEnd(), undefined);
});

test("an older Engine, a model that takes no such pictures, and End picture off leave everything as it was", async (context) => {
  const made = async (runKey: string, facts: Record<string, unknown> | null, videos: Partial<VideoSettings> = {}) => {
    const t = await picturedWorld(context, runKey, { facts, videos });
    await t.write();
    const { characterImages, lastFrameImage, durationSeconds } = t.clips[0]!;
    assert.equal((await t.cg()).film!.state, "ready");
    return {
      clip: t.clips[0]!,
      people: characterImages?.map(({ name }) => name),
      end: !!lastFrameImage,
      durationSeconds,
      painted: t.ends().length,
      system: t.writers()[0]!.system,
    };
  };
  const unknown = { endsOnPicture: undefined, characterPictures: undefined, maxSecondsWithPictures: undefined };
  const before = await made("r-filmolder-aaaaaa", unknown);
  assert.equal("characterImages" in before.clip || "lastFrameImage" in before.clip, false);
  assert.deepEqual([before.durationSeconds, before.painted], [15, 0]);
  assert.match(before.system, /\{"seconds": 0, "prompt": "\.\.\."\}\n/u);
  assert.doesNotMatch(before.system, /^- end:|Call each person/mu);
  const oldest = await made("r-filmoldest-aaaaaa", null);
  assert.deepEqual([oldest.people, oldest.end, oldest.durationSeconds], [undefined, false, 20]);

  const neither = await made("r-filmneither-aaaaaa", { endsOnPicture: false, characterPictures: 0 });
  assert.deepEqual([neither.people, neither.end, neither.durationSeconds], [undefined, false, 15]);
  assert.equal(neither.system, before.system);
  // A model that takes no first frame is never given a last one to pay for.
  const blind = await made("r-filmblind-aaaaaa", { startsFromPicture: false, characterPictures: 0 });
  assert.deepEqual([blind.end, blind.painted], [false, 0]);

  const off = await made("r-filmendoff-aaaaaa", { characterPictures: 1 }, { endPicture: false });
  assert.deepEqual([off.people, off.end, off.painted, off.durationSeconds], [["Kai"], false, 0, 10]);
  assert.doesNotMatch(off.system, /"end"|^- end:/mu);
  assert.match(off.system, /^- Call each person by the name given below/mu);
  const alone = await made("r-filmendonly-aaaaaa", { characterPictures: 0 });
  assert.deepEqual([alone.people, alone.end, alone.durationSeconds], [undefined, true, 10]);
  assert.doesNotMatch(alone.system, /Call each person/u);
});

test("a person whose picture can't be loaded and an end picture that fails are left out, and the film is made", async (context) => {
  const t = await picturedWorld(context, "r-filmleftout-aaaaaa", {
    before: (call) => {
      if (call.method === "generateImage") throw new Error("the image service refused it");
    },
  });
  const { cardAvatarImage } = t.images;
  await t.write({ cg: { ...CG, cast: ["Kai", "Ines"] } });
  assert.deepEqual([(await t.cg()).film!.state, t.ends().length, t.clips.length], ["ready", 1, 1]);
  assert.equal("lastFrameImage" in t.clips[0]!, false);
  const warned = () => t.logs.filter((entry) => entry.level === "warn").map((entry) => JSON.stringify(entry));
  assert.ok(warned().some((entry) => entry.includes("the end picture of film") && entry.includes("refused it")));

  // Ines' picture is gone by the time the film is made again.
  t.images.cardAvatarImage = async (path) => (path.startsWith(INES_LOOK) ? null : cardAvatarImage(path));
  const beat1 = (await readStoredBeat(t.store, t.runId, 1))!;
  await saveBeat(t.store, t.runId, { ...beat1, cg: { ...beat1.cg!, film: { state: "stopped", at: "" } } });
  await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 });
  await t.filmState("ready");
  assert.deepEqual(
    t.clips[1]!.characterImages!.map(({ name }) => name),
    ["Kai"],
  );
  assert.ok(warned().some((entry) => entry.includes("no picture of %s") && entry.includes("Ines")));
});

test("Try again after a refused clip takes the end picture already paid for; another image style paints it anew", async (context) => {
  let refuse = true;
  const t = await picturedWorld(context, "r-filmendagain-aaaaaa", {
    animate: () => {
      if (refuse) throw new Error("busy");
    },
  });
  await t.write();
  assert.equal((await t.cg()).film!.state, "failed");
  const kept = (await t.filmEnd())!;
  assert.deepEqual(await t.stored(), [kept.file]);
  assert.match(kept.file, new RegExp(`^films/${digest(t.runId)}/[a-f0-9]{64}\\.png$`, "u"));
  assert.equal(JSON.stringify((await t.scene()).body).includes("filmEnd"), false, "the reader never hears of it");
  const again = async (state: string) => {
    await t.call("POST", "/runs/:run/art/film", { key: KEY, i: 1 });
    await t.filmState(state);
  };
  await again("failed");
  assert.deepEqual([t.clips.length, t.ends().length, t.writers().length], [2, 1, 1]);
  assert.equal(t.clips[1]!.lastFrameImage, t.clips[0]!.lastFrameImage);
  // Another image style paints it anew; the film's prompt knows nothing of it and stays.
  await setImages(t.store, t.runId, { style: "oil paint" });
  refuse = false;
  await again("ready");
  assert.deepEqual([t.clips.length, t.ends().length, t.writers().length], [3, 2, 1]);
  assert.match(t.ends()[1]!.prompt, /oil paint/u);
  // Its file goes right after the film is saved.
  await paintSettled(t.runId, `film:${KEY}/1@${beat(1).written.at}`);
  assert.deepEqual([(await t.stored()).length, await t.filmEnd()], [1, undefined]);
});

test("the end picture goes wherever its film does: a repaint, a rewrite and an ease-off remove its file", async (context) => {
  const runKey = "r-filmendgone-aaaaaa";
  const t = await picturedWorld(context, runKey, {
    animate: () => {
      throw new Error("busy");
    },
  });
  const at = (n: number) => ({ at: `2026-10-28T1${n}:00:00.000Z`, connectionId: "conn-text", model: "fake-model" });
  const ends = async () => (await t.stored()).filter((path: string) => path.endsWith(".png"));
  await t.write();
  assert.equal((await ends()).length, 1);
  // The repaint's film needs none, so nothing replaces the old one: the new picture lets go of it.
  await t.change({ endPicture: false });
  await t.call("POST", "/runs/:run/art/cg", { key: KEY, i: 1 });
  await t.filmState("failed");
  assert.deepEqual([await ends(), await t.filmEnd()], [[], undefined]);

  await t.change({ endPicture: true });
  await t.write({ written: at(1) });
  const old = (await readStoredBeat(t.store, t.runId, 1))!;
  assert.equal((await ends()).length, 1);
  await saveBeat(t.store, t.runId, beat(1, { places: [], written: at(2) }));
  await t.art.releaseBeatArt(t.runId, old);
  assert.deepEqual(await ends(), []);

  await t.write({ written: at(3), cg: { ...CG, at: 2 } });
  const { file } = (await t.filmEnd())!;
  await t.progress(1);
  const story = storyRoutes({ ...t.deps, art: t.art }, runKey);
  const eased = await story("POST", "/runs/:run/chapters/:key/beats/:i/ease-off", { segment: 0 }, { key: KEY, i: "1" });
  assert.equal(eased.status, 200, json(eased.body));
  await t.gone(`/api/otome-forge/${file}`);
  assert.equal(await t.filmEnd(), undefined);
});

test("an end picture takes its turn on the image connection, and a film stopped meanwhile pays for neither it nor the clip", async (context) => {
  let release!: () => void;
  let hold = false;
  const t = await picturedWorld(context, "r-filmendstop-aaaaaa", {
    before: async (call) => {
      if (hold && call.method === "generateImage") await new Promise<void>((resolve) => (release = resolve));
    },
  });
  // The film's prompt is written, and another picture has the image connection.
  let free!: () => void;
  const describe = t.deps.runtime.integrations!.videos as { describe?: (id: string) => Promise<unknown> };
  const facts = describe.describe!;
  let other: Promise<void> | undefined;
  describe.describe = async (id) => {
    other ??= paintSlot("conn-image", () => new Promise<void>((resolve) => (free = resolve)));
    return facts(id);
  };
  const written = t.write();
  const beat1 = async () => (await readStoredBeat(t.store, t.runId, 1))!;
  await until(async () => !!(await beat1())?.cg?.filmPrompt, "the film's prompt written");
  await t.art.releaseBeatArt(t.runId, await beat1());
  await written;
  assert.deepEqual([t.ends().length, t.clips.length], [0, 0]);
  assert.equal((await t.cg()).film!.state, "stopped");
  free();
  await other;

  // One being painted keeps its turn until the image is back, but nobody waits for it, and nothing keeps it.
  hold = true;
  const second = t.write({
    written: { at: "2026-10-28T12:00:00.000Z", connectionId: "conn-text", model: "fake-model" },
  });
  await until(() => t.ends().length === 1, "the end picture being painted");
  await t.art.releaseBeatArt(t.runId, await beat1());
  await second;
  assert.equal((await t.cg()).film!.state, "stopped");
  let next = false;
  const after = paintSlot("conn-image", async () => void (next = true));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(next, false, "one image at a time");
  release();
  await after;
  assert.deepEqual([await t.stored(), await t.filmEnd(), t.clips.length], [[], undefined, 0]);
});

test("a tag model's end picture sends the people alone, and an explicit one paints on the explicit pictures' connection", async (context) => {
  const t = await picturedWorld(context, "r-filmendtags-aaaaaa", {
    images: { rating: "explicit", explicitConnectionId: "conn-image-x" },
    videos: { rating: "explicit" },
    content: { heat: "explicit" },
  });
  t.images.styleProfile = async () => ({ styleText: "", positiveTags: "", negativeTags: "", tagged: true });
  await t.write({ cg: { ...CG, explicit: true } });
  const [end] = t.ends();
  assert.equal(end!.connectionId, "conn-image-x");
  assert.deepEqual(end!.referenceImages, [pictureOf(`${KAI_LOOK}.cut.png`), pictureOf(`${INES_LOOK}.cut.png`)]);
  assert.doesNotMatch(end!.prompt, /Reference images|a moment earlier/u);
  assert.equal(end!.prompt, t.painted()[0]!.prompt.replace("Kai: You came back", END.replace(/\.$/u, "")));
  assert.ok(t.clips[0]!.lastFrameImage);
});

test("no end picture is painted once what it shows names a child friend", async (context) => {
  const t = await picturedWorld(context, "r-filmendchild-aaaaaa", {
    replies: [json({ seconds: 8, prompt: "He leans in.", end: "Kai and Ines look down at Kaveh on the stairs." })],
  });
  await seedFriend(t, { friend: friendBible({ age: 9 }) });
  await t.write();
  assert.deepEqual([(await t.cg()).film!.state, t.ends().length, t.clips.length], ["ready", 0, 1]);
  assert.equal("lastFrameImage" in t.clips[0]!, false);
});

// The file

test("a film is served as an immutable MP4 by a media route of its own, and any other address is a 404", async (context) => {
  const t = await filmWorld(context, "r-filmroute-aaaaaa");
  await t.write();
  const [route, ...others] = filmRoutes(t.files);
  assert.equal(others.length, 0);
  assert.deepEqual([route!.method, route!.path, route!.media], ["GET", "/:run/:file", true]);
  const [run, file] = (await t.cg()).film!.url!.split("/").slice(-2) as [string, string];
  const get = (params: Record<string, string>, headers: Record<string, string> = {}) =>
    route!.handler(new Request("http://127.0.0.1/", { headers }), { params });
  const served = await get({ run, file });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "video/mp4");
  assert.equal(served.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), mp4(1));
  // The Engine's files.serve answers byte ranges; the route hands it the browser's own request.
  let asked: Request | undefined;
  const [ranged] = filmRoutes({
    ...t.files,
    serve: async (_path: string, request: Request) => ((asked = request), new Response()),
  });
  await ranged!.handler(new Request("http://127.0.0.1/", { headers: { range: "bytes=0-1" } }), {
    params: { run, file },
  });
  assert.equal(asked!.headers.get("range"), "bytes=0-1");
  for (const params of [
    { run, file: `${"0".repeat(64)}.mp4` },
    { run: "..", file },
    { run, file: "../../secret.mp4" },
    { run, file: file.replace(".mp4", ".json") },
  ])
    assert.equal((await get(params)).status, 404, json(params));
});

// Settings

test("Settings saves the animated scenes' fields one by one; the 18+ gate holds their rating as the pictures'", async (context) => {
  const runKey = "r-filmsettings-aaaaaa";
  const t = await filmWorld(context, runKey);
  await t.store.updateDoc(
    runDocTarget("world", worldId(t.runId)),
    normalizeWorld,
    ({ videos: _videos, ...world }) => world,
  );
  const settings = routesOf(registerRunRoutes, t.deps, runKey);
  const save = (videos: Record<string, unknown>) => settings("POST", "/runs/:run/settings", { videos });
  const stored = async () => (await t.store.readDoc(worldId(t.runId), normalizeWorld))!.videos;
  assert.equal(await stored(), undefined, "a story from before has none");
  const first = await save({ enabled: true, connectionId: "conn-video" });
  assert.deepEqual(first.body.world.videos, VIDEOS);
  await save({ style: "1990s anime", maxSeconds: 12, explicitConnectionId: "conn-video-x" });
  assert.deepEqual(await stored(), {
    ...VIDEOS,
    style: "1990s anime",
    maxSeconds: 12,
    explicitConnectionId: "conn-video-x",
  });
  assert.equal((await save({ endPicture: false })).body.world.videos.endPicture, false);
  await save({ explicitConnectionId: "", endPicture: true });
  assert.equal("explicitConnectionId" in (await stored())!, false);
  for (const maxSeconds of [4, 46, 7.5]) assert.equal((await save({ maxSeconds })).status, 400);
  const raised = await save({ rating: "suggestive" });
  assert.deepEqual([raised.status, raised.body.code], [403, "age-gate"]);
  await t.store.mutateDoc(INDEX_TARGET, normalizeIndex, (index) => ({
    ...index,
    ageGate: { confirmedAt: "2026-10-28T09:00:00.000Z" },
  }));
  assert.equal((await save({ rating: "suggestive" })).body.world.videos.rating, "suggestive");
  assert.equal((await settings("POST", "/age-gate/revoke")).status, 200);
  assert.equal((await stored())!.rating, "sfw");
});
