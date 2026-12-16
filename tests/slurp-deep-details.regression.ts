import assert from "node:assert/strict";
import { buildSlurpDeepDetailsRecord } from "../packages/slurp2/src/engine/packages/server/src/slp/features/feed/slp-deep-details-record";
import { slurpCreatorStrategy } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/creators/slp-creator-strategy";
import { slurpPostVariation } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-post-variation";
import {
  newSlurpImageRun,
  recordSlurpImageRun,
  trackSlurpImageAttempt,
} from "../packages/slurp2/src/engine/packages/server/src/slp/features/media/slp-image-run";
import type {
  SlpDeepDetailsRecord,
  SlpDeepDetailsResponse,
} from "../packages/slurp2/src/engine/packages/shared/src/slp/slp-deep-details";
import { formatFullTime } from "../packages/slurp2/src/engine/packages/client/src/slp/base/ui/slp-date-time";
import {
  buildSlpDeepDetailsFlow,
  type SlpFlowGraph,
} from "../packages/slurp2/src/engine/packages/client/src/slp/modules/post/slp-deep-details-flow";
import {
  buildSlpDeepDetailsStory,
  type SlpDeepRow,
} from "../packages/slurp2/src/engine/packages/client/src/slp/modules/post/slp-deep-details-story";
import {
  slpImageRunAppearance,
  slpImageRunTrigger,
} from "../packages/slurp2/src/engine/packages/client/src/slp/modules/post/slp-image-run-labels";
import { slurp2EnglishT as en } from "./slurp2-english-t";
import { slurp2Source } from "./slurp2-source";

const variation = slurpPostVariation("deep-creator", 3);
const record = buildSlurpDeepDetailsRecord({
  input: {
    generatedAt: new Date("2026-09-21T10:00:00Z"),
    request: { access: "locked", noodlerPostGuide: "  a quiet morning  " },
    connection: { id: "txt-0", name: "Main", provider: "openai", model: "gpt-test" },
  },
  sequence: 3,
  completionOptions: { temperature: 0.9, topP: 0.95, maxTokens: 900 },
  attempts: 2,
  opportunity: { id: "opp-1" },
  axes: { intent: "set", delivery: "multi_image_set" },
  isTeaser: false,
  storyVariation: false,
  format: "caption",
  variation,
  campaignId: "camp-1",
  shootId: "shoot-1",
  reusedSource: null,
  demandTopic: "red dress",
  project: { id: "proj-1", title: "Road trip" },
  projectChapter: "Day two",
  camera: "mirror",
  effort: "high",
  strategy: slurpCreatorStrategy("deep-creator", undefined),
  sentMessages: [
    { role: "system", content: "system text" },
    { role: "user", content: "user text" },
  ],
  content: '{"title":"t","content":"c"}',
  generated: { title: "t", content: "c", imagePrompt: null },
  draftImagePrompt: "brief",
  askModelForImagePrompt: false,
});

// Every input the generator used is kept, as it was.
assert.equal(record.direction, "a quiet morning");
assert.deepEqual(record.model, {
  provider: "openai",
  model: "gpt-test",
  connectionId: "txt-0",
  connectionName: "Main",
  temperature: 0.9,
  topP: 0.95,
  maxTokens: 900,
});
assert.equal(record.attempts, 2);
assert.equal(record.plan.intent, "set");
assert.equal(record.plan.delivery, "multi_image_set");
assert.equal(record.plan.rotatedFormat, variation.format);
assert.deepEqual(record.plan.project, { id: "proj-1", title: "Road trip", chapter: "Day two" });
assert.equal(record.angle?.place, variation.place);
assert.equal(record.messages.length, 2);
assert.equal(record.rawResponse, '{"title":"t","content":"c"}');
assert.equal(record.imageBrief, "brief");
assert.equal(record.providerPrompt, undefined, "the provider prompt is added only after image prompt rewriting");

// The post carries only an id; the record is served by a managed route and deleted with its post.
const generation = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/slp/features/feed/slp-generation-service.ts",
);
assert.match(generation, /\.\.\.\(deepDetailsId \? \{ deepDetailsId \} : \{\}\)/u);
// M: the id and the best-effort write moved into the storage helper (a preview still records nothing).
assert.match(generation, /input\.previewOnly\s*\?\s*null\s*:\s*await saveSlurpNewPostDeepDetails\(/u);
assert.match(
  generation,
  /slurpDeepDetailsImageRunRecorder\(input\.db, input\.deepDetailsId, "generation"\)/u,
  "successful generation records the exact provider prompt privately",
);
const detailsStorage = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/slp/data/feed/slp-post-deep-details-storage.ts",
);
assert.match(detailsStorage, /providerPrompt/u);
const postStorage = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/slp/data/feed/slp-feed-post-storage-2.ts",
);
assert.match(postStorage, /deleteSlurpPostDeepDetails\(tx, existing\.metadata\.deepDetailsId\)/u);
const menu = slurp2Source("packages/slurp2/src/engine/packages/client/src/slp/modules/post/SlpCreatorPostMenu.tsx");
assert.match(menu, /ctx\.postManagement && \(\n\s*<SlpDeepDetailsModal/u);

async function imageRunRegression() {
  // An image run keeps every provider attempt in order, and never a credential.
  const connection = {
    id: "img-1",
    name: "Krea",
    provider: "image_generation",
    model: "krea-2",
    apiKey: "sk-secret",
    baseUrl: "https://user:pass@example.test",
  };
  const settings = {
    imageGenerationIncludeDescriptions: true,
    imageGenerationUseAvatarReferences: false,
    enableImageInterpretation: true,
  };
  const saved: unknown[] = [];
  const recorder = { trigger: "retry" as const, record: async (run: unknown) => void saved.push(run) };
  const run = newSlurpImageRun({ imageConnection: connection, settings, onImageRun: recorder });
  let calls = 0;
  const result = await recordSlurpImageRun(run, recorder, async () => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await trackSlurpImageAttempt(run, attempt, "host", async () => {
          calls += 1;
          if (calls === 1) throw new Error("401 Invalid session");
          return "ok";
        });
        return { preview: null, stagedMedia: { filePath: "/media/p.png" } };
      } catch {
        if (attempt >= 2) throw new Error("gave up");
      }
    }
  });
  assert.equal(result.stagedMedia.filePath, "/media/p.png");
  assert.equal(saved.length, 1, "a finished run is recorded once");
  assert.equal(run.trigger, "retry");
  assert.deepEqual(
    run.attempts.map((attempt) => [attempt.attempt, attempt.ok, attempt.error]),
    [
      [1, false, "401 Invalid session"],
      [2, true, null],
    ],
  );
  assert.deepEqual(run.result, { status: "saved", mediaPath: "/media/p.png", error: null });
  assert.doesNotMatch(JSON.stringify(run), /sk-secret|user:pass|example\.test/u, "no credential reaches the record");

  // The flowchart draws the post and the chosen image run as one ordered graph.
  run.styleProfile = { ...run.styleProfile, id: "digital", name: "Digital Painting", chosenBy: "creator" };
  run.rewrite = {
    status: "rejected",
    input: "draft",
    output: "leaky",
    reason: "copied a private block",
    model: { connectionId: "txt-1", connectionName: "GLM", model: "glm-5" },
  };
  run.attempts[1]!.servedBy = { id: "img-2", name: "Z-Image", model: "z-image-turbo" };
  run.finalPrompt = "a woman at a window, digital painting, concept art";
  const response = {
    post: {
      id: "p1",
      title: "t",
      content: "c",
      access: "locked",
      source: "noodler",
      createdAt: "2026-09-24T00:00:00Z",
      updatedAt: "2026-09-24T00:00:00Z",
      imageUrl: null,
      imagePrompt: null,
      images: [],
      metadata: {},
    },
    creator: { id: "a", displayName: "A", handle: "a" },
    details: { ...record, imageRuns: [run] },
    plan: null,
    links: [],
    stats: { likes: 0, replies: 0, unlocks: 0 },
  };
  const graph = buildSlpDeepDetailsFlow(en, response, run)!;
  assert.deepEqual(
    graph.nodes.filter((node) => node.kind === "step" || node.kind === "model").map((node) => node.id),
    [
      "plan",
      "angle",
      "writing-prompt",
      "write",
      "brief",
      "template",
      "style",
      "rewrite",
      "final",
      "provider",
      "result",
    ],
  );
  const node = (id: string) => graph.nodes.find((entry) => entry.id === id)!;
  assert.equal(node("write").model, "gpt-test · Main");
  assert.equal(node("rewrite").model, "glm-5 · GLM");
  assert.equal(node("rewrite").status, "rejected");
  assert.equal(node("provider").status, "retried", "a fallback or a failed first attempt is a retry");
  assert.ok(
    node("provider").outputs.some((row) => row.label === "Served by fallback" && row.value?.includes("Z-Image")),
  );
  const finalPrompt = node("final").outputs.find((row) => row.label === "Final prompt");
  assert.equal(finalPrompt?.text, run.finalPrompt, "the exact final prompt opens from the node");
  assert.ok(
    node("write")
      .inputs.find((row) => row.label === "Chat")
      ?.text?.includes("system text"),
  );
  assert.ok(graph.edges.some((edge) => edge.from === "style-profile" && edge.to === "style"));
  assert.ok(graph.edges.some((edge) => edge.from === "final" && edge.to === "provider"));
  // The map: every input a step reads names where it came from, and each source links to its users.
  for (const entry of graph.nodes.filter((item) => item.kind === "step" || item.kind === "model")) {
    for (const input of entry.inputs.filter((item) => item.value || item.text)) {
      assert.ok(input.from, `${entry.id} input "${input.label}" has no origin`);
    }
  }
  assert.match(node("style-profile").outputs.find((row) => row.label === "Profile")?.from ?? "", /Creator profile/u);
  assert.ok(graph.edges.some((edge) => edge.from === "source-creator" && edge.to === "strategy"));
  assert.ok(graph.edges.some((edge) => edge.from === "source-prompts" && edge.to === "template"));
  assert.equal(buildSlpDeepDetailsFlow(en, { ...response, details: null }, null), null);

  // Runs are stored JSON read back unchecked: a trigger or appearance source outside the known set shows as
  // recorded in the run list and the flowchart instead of throwing.
  const t = (key: string, options?: Record<string, unknown>) => String(options?.defaultValue ?? key);
  assert.equal(slpImageRunTrigger(t, run), "Automatic redraw");
  assert.equal(slpImageRunAppearance(t, run), "No appearance");
  const odd = {
    ...run,
    trigger: "sketch",
    appearance: { ...run.appearance, source: "wardrobe" },
  } as unknown as typeof run;
  assert.equal(slpImageRunTrigger(t, odd), "sketch");
  assert.equal(slpImageRunAppearance(t, odd), "wardrobe");
  const oddGraph = buildSlpDeepDetailsFlow(en, { ...response, details: { ...record, imageRuns: [odd] } }, odd)!;
  assert.equal(
    oddGraph.nodes.find((entry) => entry.id === "appearance")?.outputs.find((row) => row.label === "Source")?.value,
    "wardrobe",
  );

  // Without a recorded run the picture half still explains itself.
  const reused = buildSlpDeepDetailsFlow(
    en,
    { ...response, details: { ...record, plan: { ...record.plan, reusedFromPostId: "old-post" } } },
    null,
  )!;
  assert.ok(
    reused.nodes.some((entry) => entry.id === "reuse"),
    "a reused picture shows where it came from",
  );
  const legacy = buildSlpDeepDetailsFlow(
    en,
    { ...response, details: { ...record, providerPrompt: "an older exact prompt, long enough" } },
    null,
  )!;
  const legacyFinal = legacy.nodes.find((entry) => entry.id === "final")!;
  assert.equal(
    legacyFinal.outputs.find((entry) => entry.label === "Final prompt")?.text,
    "an older exact prompt, long enough",
  );

  // Every word the Summary, Flowchart and Canvas views show comes from Slurp's catalog. Built with a `t` that
  // returns only its key, nothing English is left but the record's own values: names, prompts, model output.
  const keyOnly = (key: string) => `⟦${key}⟧`;
  const later = "2026-09-28T19:00:00Z";
  type Run = typeof run;
  type Details = NonNullable<typeof response.details> & Partial<SlpDeepDetailsRecord>;
  const accepted: Run = {
    ...run,
    trigger: "generation",
    connection: { ...run.connection, chosenBy: "slurp", hasFallback: true },
    size: { width: 1024, height: 1280 },
    styleProfile: { ...run.styleProfile, chosenBy: "slurp", styleText: "soft film", negativeTags: "blurry" },
    settings: { ...run.settings, avatarReferences: true },
    appearance: { source: "stage", text: "red hair" },
    viewpoint: { source: "selfie", family: "tags", phrase: "selfie" },
    templatePrompt: "a template",
    styledPrompt: "a styled template",
    rewrite: {
      status: "accepted",
      input: "red hair, gym",
      output: "red hair, gym at night",
      reason: null,
      messages: [{ role: "user", content: "rewrite it" }],
    },
    negativePrompt: "holding phone",
    attempts: [
      {
        attempt: 1,
        startedAt: later,
        durationMs: 4000,
        route: "bundled",
        ok: true,
        error: null,
        effectivePrompt: "flat",
      },
    ],
    result: { status: "preview", mediaPath: null, error: null },
  };
  const runs: Run[] = [
    run,
    accepted,
    {
      ...accepted,
      connection: { ...accepted.connection, chosenBy: "creator" },
      appearance: { source: "source-card", text: "red hair" },
      viewpoint: { source: "selfie", family: "e621", phrase: "selfie" },
      rewrite: { ...accepted.rewrite, status: "failed" },
      result: { status: "failed", mediaPath: null, error: "timeout" },
    },
    {
      ...accepted,
      connection: { ...accepted.connection, chosenBy: "engine", hasFallback: false },
      styleProfile: { ...accepted.styleProfile, chosenBy: "none" },
      appearance: { source: "reference", text: "red hair" },
      viewpoint: { source: "selfie", family: "natural", phrase: "selfie" },
      rewrite: { status: "skipped", input: null, output: null, reason: null },
      attempts: [],
      result: { status: "failed", mediaPath: null, error: null },
    },
    {
      ...accepted,
      connection: { ...accepted.connection, chosenBy: undefined, fallback: { id: "f", name: "Backup", model: null } },
      styleProfile: { ...accepted.styleProfile, chosenBy: "creator" },
      viewpoint: { source: "selfie", family: "sketch" as "tags", phrase: "selfie" },
      rewrite: { status: "rejected", input: "red hair", output: "leaky", reason: null },
      result: { status: "saved", mediaPath: "/media/p.png", error: null },
    },
  ];
  const beat = {
    type: "moment",
    anchorKind: "places",
    anchor: "the gym",
    line: "you send the project",
    cast: ["kai"],
    place: "the gym",
    reference: { kind: "post", text: "last week" },
  };
  const full: Details = {
    ...record,
    imageRuns: [run, accepted],
    flavour: {
      details: [
        { kind: "people", text: "jonas" },
        { kind: "sketch", text: "thermos" },
      ],
      voice: "thermos survived",
      opener: { phrase: "champ energy", allowed: false },
      day: "flat",
      relationship: "dating kai",
      steering: { mood: "restless", life: "moved in", focus: "the comp", topic: "night", leftOut: ["her ex"] },
    },
    planner: {
      mode: "beats",
      beat,
      claimCheck: { ok: false, problems: ["wrong sister"], claims: null, revised: true },
      heat: { dial: "explicit", planned: "suggestive" },
    },
    wardrobeSelection: { selectedId: "look-1", requestedId: "look-2", fallback: true },
    visualBrief: {
      subject: "mira",
      action: "climbing",
      setting: "gym",
      company: "alone",
      clothing: null,
      camera: "selfie",
      mood: null,
      sexualLevel: "suggestive",
    },
    modelOutput: {
      ...record.modelOutput,
      scene: { setting: "gym", action: "climbing", expression: "proud", visualDirection: "close" },
    },
  };
  const purposes = [
    { kind: "tease", postId: "p2" },
    { kind: "tease", dropAt: later, held: true },
    { kind: "tease", dropAt: later },
    { kind: "tease" },
    { kind: "drop", teasePostId: "p3" },
    { kind: "drop" },
    { kind: "behind_the_scenes" },
    { kind: "promote", subject: "brand" },
    { kind: "promote", subject: "couple" },
    { kind: "promote" },
    { kind: "storyline" },
    { kind: "answer_fans" },
    { kind: "thanks" },
    { kind: "daily_life" },
    { kind: "poll_answer", pollPostId: "p4", answer: "ridge loop" },
    { kind: "poll_answer" },
    { kind: "new_post", postId: "p2" },
    { kind: "new_post" },
    { kind: "countdown", postId: "p2" },
    { kind: "countdown", dropAt: later },
    { kind: "countdown" },
    { kind: "poll", answeredAt: later },
    { kind: "poll" },
    { kind: "day_in_life", part: 3 },
    { kind: "comment_reaction", comment: { handle: "kai", text: "love it" } },
    { kind: "comment_reaction", comment: { text: "love it" } },
  ];
  const ties = [
    { kind: "collab", partnerId: "k1", announce: true, shoot: true },
    { kind: "collab", partnerId: "k1", echo: true },
    { kind: "collab", partnerId: "k1", hostShare: 60 },
    { kind: "collab" },
    { kind: "sponsor", brand: "PeakFuel", declined: true },
    { kind: "sponsor" },
    { kind: "rival", partnerId: "k1" },
    { kind: "couple", partnerId: "k1", moment: "cameo", pageId: "page-1" },
    { kind: "couple", partnerId: "k1", moment: "sketch", joint: true },
    { kind: "couple" },
  ];
  type Variant = {
    details?: Details | null;
    post?: Partial<SlpDeepDetailsResponse["post"]>;
    plan?: Partial<NonNullable<SlpDeepDetailsResponse["plan"]>>;
    stats?: SlpDeepDetailsResponse["stats"];
    run?: Run;
  };
  const variants: Variant[] = [
    // The picture half without a recorded run: saved, failed, text only, reused, and an older record.
    ...[
      { imageRuns: undefined },
      { imageRuns: [], attempts: 1 },
      { imageRuns: [], plan: { ...record.plan, delivery: "text_only" } },
      ...["existing_media", "cropped_preview", "story", "sketch"].map((delivery) => ({
        imageRuns: [],
        plan: { ...record.plan, delivery, reusedFromPostId: "old-post", teaser: true },
      })),
      { imageRuns: [], providerPrompt: "an older exact prompt" },
    ].map((details) => ({ details: { ...record, ...details } })),
    { details: { ...record, imageRuns: undefined }, post: { imageUrl: "/img.png", metadata: { imageModel: "flux" } } },
    { details: { ...record, imageRuns: undefined }, post: { metadata: { imageGenerationFailed: true } } },
    { details: null },
    // Every image run, and a post with every story row.
    ...runs.map((entry) => ({ details: { ...full, imageRuns: [entry] }, run: entry })),
    {
      details: full,
      post: { access: "public", updatedAt: later, metadata: { slurpSpice: { kind: "lingerie", taste: "feet" } } },
      plan: { topic: "a promise", dueAt: later },
      stats: { likes: 1, replies: 2, unlocks: 1 },
    },
    // Each purpose for a post and a Story, pointing at a post Deep details has and one it has not.
    ...purposes.flatMap((slurpPurpose) =>
      ["post", "story"].flatMap((noodlerPostType) =>
        [slurpPurpose, { ...slurpPurpose, postId: slurpPurpose.postId && "p9" }].map((purpose) => ({
          details: full,
          post: { metadata: { slurpPurpose: purpose, noodlerPostType } },
        })),
      ),
    ),
    ...purposes.map((slurpPurpose) => ({ details: null, post: { metadata: { slurpPurpose } } })),
    // Each tie, couple moment, spice, level, mood, detail kind, intent and beat.
    ...ties.map((slurpTie) => ({ details: full, post: { metadata: { slurpTie } } })),
    ...["flirt", "date", "launch", "anniversary", "jealous", "fight", "makeup", "breakup", "reunion"]
      .concat(["pageOpen", "pageClose", "movingOn"])
      .map((moment) => ({ post: { metadata: { slurpTie: { kind: "couple", moment } } } })),
    ...["lingerie", "tease", "nudes", "shower", "toys", "solo", "partnered", "sketch"].map((kind) => ({
      post: { metadata: { slurpSpice: { kind } } },
    })),
    ...["none", "nudity", "sketch"].map((planned) => ({
      details: { ...full, planner: { ...full.planner!, heat: { dial: planned, planned } } },
      post: { metadata: { slurpSpice: { kind: "toys" } } },
    })),
    ...["bright", "cozy", "low", "flirty", "stressed", "sketch"].map((mood) => ({
      details: { ...full, flavour: { ...full.flavour!, steering: { ...full.flavour!.steering!, mood } } },
    })),
    {
      details: {
        ...full,
        planner: { ...full.planner!, beat: null },
        flavour: {
          ...full.flavour!,
          steering: { mood: null, life: null, focus: null, topic: null, leftOut: [] },
          details: ["places", "work", "objects", "habit", "jokes", "voice", "never", "life", "lately"].map((kind) => ({
            kind,
            text: `a ${kind} detail`,
          })),
        },
      },
    },
    ...["casual", "teaser", "set", "behind_the_scenes", "request", "appreciation", "callback", "business"].map(
      (intent) => ({ details: { ...full, planner: undefined, plan: { ...full.plan, intent } } }),
    ),
    {
      details: {
        ...full,
        askedModelForImagePrompt: true,
        modelOutput: { ...full.modelOutput, imagePrompt: "her own prompt" },
      },
    },
    ...[
      { nudgeId: "n1" },
      { sharedId: "poll:p4", anchorKind: "steer" },
      { sharedId: "occasion:slurpcon:2026-08-14:1", anchorKind: "life" },
      ...["steer", "arc", "life", "collab", "sponsor", "rival", "couple", "people", "places", "work", "objects"]
        .concat(["habits", "runningJokes"])
        .map((anchorKind) => ({ anchorKind })),
      { anchorKind: "sketch", reference: undefined },
    ].map((over) => ({
      details: {
        ...full,
        flavour: { ...full.flavour!, opener: { phrase: "champ", allowed: true }, day: "good" as const, steering: null },
        planner: {
          mode: "beats" as const,
          beat: { ...beat, ...over },
          claimCheck: { ok: true, problems: [], claims: null, revised: true },
          heat: { dial: "nudity", planned: "nudity" },
        },
        plan: { ...record.plan, project: { id: "proj", title: "Road trip", chapter: null } },
      },
    })),
    {
      details: {
        ...full,
        attempts: 1,
        angle: null,
        flavour: { ...full.flavour!, details: [], voice: null, opener: null, day: "small" as const, steering: null },
        planner: { mode: "classic" as const, beat: null, claimCheck: { ok: false, problems: [], claims: null } },
        plan: { ...record.plan, intent: "sketch" },
      },
    },
    { details: { ...record, plan: { ...record.plan, intent: null } } },
    { details: { ...full, attempts: 2, planner: undefined, flavour: { ...full.flavour!, details: [], voice: null } } },
  ];
  const leftovers = new Set<string>();
  for (const variant of variants) {
    const details = variant.details === null ? null : (variant.details ?? full);
    const data = {
      ...response,
      post: {
        ...response.post,
        ...variant.post,
        metadata: { ...response.post.metadata, ...variant.post?.metadata },
      },
      details,
      plan: variant.plan
        ? {
            id: "plan-1",
            workflow: "schedule",
            plannedAt: later,
            completedAt: null,
            sourceEventId: null,
            slotId: null,
            ...variant.plan,
          }
        : null,
      stats: variant.stats ?? response.stats,
      people: { k1: { displayName: "Kai Torres", handle: "kai" } },
      related: { p2: { text: "the drop", createdAt: later, access: "locked" } },
    } as SlpDeepDetailsResponse;
    const runOf = variant.run ?? details?.imageRuns?.at(-1) ?? null;
    const known = dataPieces(data);
    for (const text of shownText(
      buildSlpDeepDetailsStory(keyOnly, data),
      buildSlpDeepDetailsFlow(keyOnly, data, runOf),
    )) {
      if (/[A-Za-z]{2,}/u.test(withoutData(text, known))) leftovers.add(text);
    }
  }
  assert.deepEqual([...leftovers], [], "Deep details text the builders write themselves goes through t");

  // A failed run is still recorded, with its error.
  const failed = newSlurpImageRun({ imageConnection: connection, settings });
  await assert.rejects(
    recordSlurpImageRun(failed, recorder, async () => {
      throw new Error("timeout");
    }),
  );
  assert.equal(saved.length, 2);
  assert.deepEqual(failed.result, { status: "failed", mediaPath: null, error: "timeout" });

  // Every path that owns a Deep details record hands it the run.
  for (const [path, trigger] of [
    ["packages/slurp2/src/engine/packages/server/src/slp/features/feed/slp-generation-service.ts", '"review"'],
    ["packages/slurp2/src/engine/packages/server/src/slp/features/feed/reserve/slp-reserve-operation.ts", '"reserve"'],
    [
      "packages/slurp2/src/engine/packages/server/src/slp/features/media/slp-reviewed-images-service.ts",
      '"retry" : "reviewed"',
    ],
  ] as const) {
    assert.ok(slurp2Source(path).includes(trigger), `${path} records its image run`);
  }
  assert.match(detailsStorage, /\.slice\(-SLP_DEEP_DETAILS_IMAGE_RUN_LIMIT\)/u, "old runs are dropped past the cap");
}

/** Every string the Summary, Flowchart and Canvas views put on screen. */
function shownText(rows: SlpDeepRow[], graph: SlpFlowGraph | null): string[] {
  const texts: (string | null | undefined)[] = [];
  for (const row of rows) {
    texts.push(row.title, row.line, ...(row.sentences ?? []), ...(row.changes?.added ?? []));
    texts.push(...(row.changes?.dropped ?? []));
    for (const step of row.chain ?? []) texts.push(step.label, step.text);
    for (const item of row.items ?? []) texts.push(item.text, item.note);
    if (row.quote) texts.push(row.quote.label, row.quote.text);
    for (const [label, value] of row.facts ?? []) texts.push(label, value);
    for (const block of row.blocks ?? []) texts.push(block.label, block.text);
  }
  for (const node of graph?.nodes ?? []) {
    texts.push(node.title, node.model, node.what, node.why);
    for (const entry of [...node.inputs, ...node.outputs]) {
      texts.push(entry.label, entry.value, entry.text, entry.note, entry.from);
    }
    for (const detail of node.details) texts.push(detail.label, detail.text);
  }
  for (const edge of graph?.edges ?? []) texts.push(edge.label);
  return texts.filter((text): text is string => Boolean(text));
}

/**
 * The record's own values as they can appear on screen: whole, split into prompt parts, lowercased, as times,
 * and the field names of the JSON the chart shows. Longest first, so a value is taken out before its parts.
 */
function dataPieces(data: SlpDeepDetailsResponse): string[] {
  const pieces = new Set<string>(["null"]);
  const add = (text: string) => {
    for (const piece of [text, ...text.split(/[,\n.;]+/u)].map((part) => part.trim())) {
      if (piece.length > 1) pieces.add(piece).add(piece.toLocaleLowerCase());
    }
    const time = formatFullTime(text, "en");
    if (time) pieces.add(time);
  };
  const visit = (value: unknown) => {
    if (typeof value === "string") add(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  visit(data);
  const shownAsJson = [
    data.details?.modelOutput.scene,
    data.details?.visualBrief,
    data.details?.strategy.intentWeights,
  ];
  for (const value of shownAsJson) Object.keys(value ?? {}).forEach(add);
  return [...pieces].sort((a, b) => b.length - a.length);
}

/** The text without its key markers (whole, or cut short by a clip) and without the record's own values. */
function withoutData(text: string, known: string[]): string {
  let rest = text.replace(/⟦[^⟧…]*[⟧…]/gu, " ");
  for (const piece of known) rest = rest.split(piece).join(" ");
  return rest;
}

void imageRunRegression().then(
  () => console.log("slurp deep details regression passed"),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
