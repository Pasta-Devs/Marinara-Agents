// Otome Hearth's generation core: a JSON reply is parsed, checked by its schema and `normalize`, and gets exactly one
// repair turn; a refusal is a 422; every prompt is logged through debugOverride with care lines redacted; the per-run
// queue reads the cache again, so a request behind the writer never writes twice; and the background queue requeues a
// job only when admission refused it, so an admitted job never calls the model twice. #2039: a prompt that fits is sent
// as it is; on overflow its story memory gives way as GF's fitForgeMemoryPrompt has it (recalled details first, then
// only at the reply floor the oldest uncovered summaries), and one that still cannot fit, or that the Engine would
// trim, is a 413 `capacity` that sends nothing. A call sends its output size alone: no temperature, no JSON mode,
// nothing else, so the connection's own saved settings are what the Engine sends. #2637: a story's lorebooks go into
// the prompt as the LORE block after its WORLD block: always-on entries, keyword entries whose keys match the prompt's
// story text by the entry's own Engine options (never the fixed rules), in a cached prompt after its cached part; never
// a switched-off book, folder or entry; {{user}} as the protagonist's name; every whole entry the window has room for,
// at least LORE_SHARE of them (#3146), and no block when none applies.
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { forgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import { forgeStoryMemoryText } from "@forge-kit/story-memory.mjs";
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import { levelFloor } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/economy.ts";
import { HEARTH_UNLOCK_LEVEL } from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/shared/hearth.ts";
import {
  BACKGROUND_RETRY_MAX_MS,
  BACKGROUND_RETRY_MIN_MS,
  createBackgroundQueue,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/background-queue.ts";
import {
  OUTPUT_FLOOR,
  REASONING_HEADROOM,
  generateJson,
  outputBudget,
  promptRoom,
  readOrGenerate,
  resolveConnectionId,
  runForeground,
  type GenerateJsonRequest,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/generation.ts";
import {
  OtomeForgeError,
  createHandle,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/http.ts";
import {
  playerId,
  runDocTarget,
  runIdOf,
  unitId,
  worldId,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/ids.ts";
import { REDACTED } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompt-log.ts";
import {
  LORE_SHARE,
  careCard,
  costumeMessages,
  knowsAboutYou,
  loreFor,
  storyContext,
  withLore,
  type LoreEntry,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/prompts.ts";
import { openLetter } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/hearth/letters.ts";
import { serveGoodnight } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/goodnight.ts";
import { serveNote } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/home/note.ts";
import { startReadHim } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/read-him.ts";
import { startReadMe } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/minigames/read-me.ts";
import { normalizePlayer } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/player.ts";
import { normalizeUnit } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/unit.ts";
import { registerRunRoutes } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/routes/runs.ts";
import {
  LOREBOOKS_MAX,
  LorebookIdsSchema,
  normalizeWorld,
} from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/schemas/world.ts";
import { createOtomeStore } from "../packages/otome-forge/src/engine/packages/server/src/services/otome-forge/store.ts";
import { routesOf } from "./fixtures/otome-forge-art.ts";
import {
  createFakeDocuments,
  createFakeRuntime,
  type FakeReply,
  type FakeRuntimeOptions,
} from "./fixtures/otome-forge-fakes.ts";
import { KAI, bible, storyWorld } from "./fixtures/otome-forge-story.ts";
import { keptTexts } from "./fixtures/kept-texts.mjs";

const RUN = runIdOf("r-gen-abcdef");
const Premise = z.object({ premise: z.string().min(1) });
type Premise = z.infer<typeof Premise>;
/** A stored premise; mutateDoc creates from `normalize(undefined)`. */
const normalizePremise = (data: unknown): Premise => {
  const parsed = Premise.safeParse(data);
  return parsed.success ? parsed.data : { premise: "" };
};

// The tests own DEBUG_AGENTS: the prompt logger reads it as well as the runtime's flag.
delete process.env.DEBUG_AGENTS;

async function setup(
  replies: FakeReply[],
  options: {
    debugAgents?: boolean;
    enabledLevels?: string[];
    maxOutputTokens?: number | null;
    maxContext?: number | null;
  } = {},
) {
  const fake = createFakeDocuments();
  const store = createOtomeStore(fake.documents);
  await store.mutateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-narration", structured: "conn-structured" },
  }));
  const host = createFakeRuntime({ documents: fake.documents, replies, ...options });
  return { ...host, fake, store, deps: { runtime: host.runtime, store } };
}

function request(overrides: Partial<GenerateJsonRequest<Premise>> = {}): GenerateJsonRequest<Premise> {
  return {
    runId: RUN,
    job: "structured",
    label: "premise-suggest",
    messages: [
      { role: "system", content: "Reply with {premise}." },
      { role: "user", content: "A premise, please." },
    ],
    schema: Premise,
    maxTokens: 600,
    debugMode: false,
    lane: "foreground",
    ...overrides,
  };
}

const failsWith = (status: number, code: string) => (error: unknown) =>
  error instanceof OtomeForgeError && error.statusCode === status && error.code === code;

test("a cache mark is sent as it is, through the fit and the repair turn, for an hour, and debug mode logs what was cached (#2066)", async () => {
  const usage = { promptTokens: 40, cachedPromptTokens: 9000, cacheWritePromptTokens: 120 };
  const { deps, calls, logs } = await setup([
    { content: "not json", finishReason: "stop", usage },
    { content: '{"premise":"A masked ball."}', finishReason: "stop", usage },
  ]);
  const messages = [
    { role: "system" as const, content: "THE STORY: the shared context.", cacheBreakpoint: true },
    { role: "system" as const, content: "Reply with {premise}.", cacheBreakpoint: true },
    { role: "user" as const, content: "A premise, please." },
  ];
  await generateJson(deps, request({ messages, debugMode: true }));
  for (const call of calls) {
    assert.deepEqual(
      call.messages.slice(0, 3),
      messages,
      "both marks reach the Engine, and the part that changes has none",
    );
    // A marked prompt asks for the five-minute cache. Its reads come within a minute or two, and the hour-long
    // write costs 2x the input against the five-minute one's 1.25x, so the hour doubled every miss for little extra read.
    assert.equal((call.options as { cacheTtl?: string }).cacheTtl, "5m");
  }
  assert.equal(calls[1]!.messages.length, 5, "the repair turn adds its two messages after them");
  const cached = logs.filter((entry) => entry.level === "debugOverride" && /Prompt cache/u.test(entry.message));
  assert.equal(cached.length, 2);
  assert.deepEqual(cached[0]!.args, ["premise-suggest", 9000, 120, 40]);
  assert.equal(cached[0]!.override, true);

  // A prompt without marks is sent as before: no field added.
  const plain = await setup(['{"premise":"A masked ball."}']);
  await generateJson(plain.deps, request());
  assert.ok(plain.calls[0]!.messages.every((message) => !("cacheBreakpoint" in message)));
  assert.ok(!("cacheTtl" in plain.calls[0]!.options!), "nor a cache lifetime");
  assert.ok(!plain.logs.some((entry) => /Prompt cache/u.test(entry.message)), "nothing reported, nothing logged");
});

test("a reply is parsed, checked by its schema and normalize, and gets exactly one repair turn", async () => {
  const { deps, calls } = await setup(['Sure! ```json\n{"premise": 42}\n```', '{"premise":"A masked ball."}']);
  const result = await generateJson(deps, request());
  assert.deepEqual(result, {
    value: { premise: "A masked ball." },
    connectionId: "conn-structured",
    model: "fake-model",
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.connectionId, "conn-structured", "the job's own connection wins over narration");
  // The output size alone (debugMode and signal are the Engine's own): the connection's settings decide the rest.
  assert.deepEqual(Object.keys(calls[0]!.options ?? {}).sort(), ["debugMode", "maxTokens", "signal"]);
  assert.equal(calls[0]!.options?.maxTokens, 4096, "the budget, within the connection's own output cap");
  const repair = calls[1]!.messages;
  assert.deepEqual(repair.slice(0, 2), request().messages, "the repair turn keeps the prompt");
  assert.deepEqual(repair[2], { role: "assistant", content: 'Sure! ```json\n{"premise": 42}\n```' });
  assert.equal(repair[3]!.role, "user");
  assert.match(
    repair[3]!.content,
    /^That reply did not match the required format: premise: .+\. Reply again with ONLY the JSON object\.$/,
  );

  // `normalize` names what the schema cannot check; its words become the repair turn's reason.
  const named = await setup(['{"premise":"A boarding school."}', '{"premise":"A palace."}']);
  const normalized = await generateJson(
    named.deps,
    request({ normalize: (value) => (/school/i.test(value.premise) ? "premise: no school settings" : value) }),
  );
  assert.equal(normalized.value.premise, "A palace.");
  assert.match(named.calls[1]!.messages.at(-1)!.content, /premise: no school settings/);

  // Two bad replies: a 502, and never a third call.
  const bad = await setup(['{"premise":""}', "not json at all"]);
  await assert.rejects(generateJson(bad.deps, request()), failsWith(502, "bad-format"));
  assert.equal(bad.calls.length, 2);
});

test("#3208: a name of digits alone that the model wrote as a bare number is read as the name, and other numbers stay numbers", async () => {
  const Scene = z.object({
    segments: z.array(z.object({ speaker: z.string(), at: z.number(), exits: z.array(z.string()) })),
    cg: z.object({ at: z.number(), cast: z.array(z.string()) }),
    characters: z.array(z.object({ name: z.string() })),
  });
  const { deps, calls } = await setup([
    '{"segments":[{"speaker":45,"at":1,"exits":[35]}],"cg":{"at":2,"cast":[45,"Ines"]},"characters":[{"name":45}]}',
  ]);
  const { value } = await generateJson(deps, { ...request(), schema: Scene, normalize: undefined });
  assert.deepEqual(value, {
    segments: [{ speaker: "45", at: 1, exits: ["35"] }],
    cg: { at: 2, cast: ["45", "Ines"] },
    characters: [{ name: "45" }],
  });
  assert.equal(calls.length, 1, "no repair turn");
});

test("a refusal on both attempts is a 422 `declined`; anything else is a 502", async () => {
  const refused = await setup(["I'm sorry, but I can't write that scene.", ""]);
  await assert.rejects(generateJson(refused.deps, request()), failsWith(422, "declined"));
  assert.equal(refused.calls.length, 2, "exactly one repair turn, even for a refusal");
  assert.equal(refused.calls[1]!.messages.at(-2)!.role, "assistant", "the refusal is shown back to the model");

  const empty = await setup(["", "   "]);
  await assert.rejects(generateJson(empty.deps, request()), failsWith(422, "declined"));
  assert.equal(empty.calls[1]!.messages.length, 3, "an empty reply adds no empty assistant turn");

  const mixed = await setup(["I cannot help with that request.", "{not json"]);
  await assert.rejects(generateJson(mixed.deps, request()), failsWith(502, "bad-format"));

  const recovered = await setup(["I won't continue this story.", '{"premise":"A storm at sea."}']);
  assert.equal((await generateJson(recovered.deps, request())).value.premise, "A storm at sea.");

  const filtered = await setup([
    { content: "", finishReason: "content_filter" },
    { content: '{"premise":"x"} trailing', finishReason: "content_filter" },
  ]);
  await assert.rejects(generateJson(filtered.deps, request({ normalize: () => null })), failsWith(422, "declined"));
});

test("refusal wording inside a JSON object is a character's voice: a reply that fails its checks there is a 502", async () => {
  // A complying reply whose own text says "I can't…": the schema fails (empty premise), then `normalize` refuses it.
  const voiced = JSON.stringify({ premise: "", lie: "I can't let anyone help me, or they'll get hurt." });
  const schema = await setup([voiced, voiced]);
  await assert.rejects(generateJson(schema.deps, request()), failsWith(502, "bad-format"));
  const checked = JSON.stringify({ premise: "Graduate student. I cannot let anyone help me." });
  const normalized = await setup([checked, checked]);
  await assert.rejects(
    generateJson(
      normalized.deps,
      request({ normalize: (value) => (/student/.test(value.premise) ? "no students" : value) }),
    ),
    failsWith(502, "bad-format"),
  );
});

test("a reply cut off at the token limit is never parsed or called a decline, and is not shown back", async () => {
  // The fake parser could read this one: a cut-off reply is refused before parsing, so half a field is never kept.
  const cut = await setup([
    { content: '{"premise":"The tide-city of"}', finishReason: "length" },
    '{"premise":"Whole."}',
  ]);
  assert.equal((await generateJson(cut.deps, request())).value.premise, "Whole.");
  assert.equal(cut.calls[1]!.messages.length, 3, "the repair turn carries no cut-off assistant text");
  assert.match(cut.calls[1]!.messages.at(-1)!.content, /cut off at the token limit/);

  // Two empty replies at the limit (a model that spent its budget thinking) are a format failure, not a refusal.
  const thinking = await setup([
    { content: "", finishReason: "length" },
    { content: "", finishReason: "max_tokens" },
  ]);
  await assert.rejects(generateJson(thinking.deps, request()), failsWith(502, "bad-format"));
});

test("every call asks for GF's output floor plus reasoning headroom, within the connection's own cap", async () => {
  assert.equal(outputBudget(600, null), OUTPUT_FLOOR + REASONING_HEADROOM);
  assert.equal(outputBudget(20_000, null), 20_000 + REASONING_HEADROOM);
  assert.equal(outputBudget(600, 4096), 4096);
  assert.equal(outputBudget(600, 0), OUTPUT_FLOOR + REASONING_HEADROOM, "no cap is no cap");
  const open = await setup(['{"not":"it"}', '{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(open.deps, request());
  assert.deepEqual(
    open.calls.map((call) => call.options?.maxTokens),
    [24_192, 24_192],
    "the repair turn gets the same room",
  );
});

// ── #2039: the story memory gives way as GF's fitForgeMemoryPrompt has it, and a prompt too big is a 413 ──

/** About `tokens` tokens of Latin text after a marker (the kit's estimate: a quarter of a token per character). */
const sized = (mark: string, tokens: number) => `${mark} ${"lamp ".repeat(Math.round((tokens * 4) / 5))}`.trim();

/**
 * A memory context as recallText builds it: the overview, the ranked details (Read Me's pick last), the recent canon
 * around the previous chapter (older summaries optional), and the decisions.
 */
function memoryOf({
  details = [] as Array<{ title: string; content: string; kind?: string }>,
  recent = [] as string[],
  optional = [] as string[],
  previous = "",
}) {
  return forgeMemoryContext(
    {
      overview: sized("OVERVIEW-MARK", 400),
      details: details.map(({ kind = "chapter", ...detail }) => ({ kind, ...detail })),
    },
    {
      prefix: [...recent, `# Previous chapter in full: Night 9\n${previous}`].join("\n\n"),
      optional,
      fate: `${"# Irrevocable player decisions"}\n- FATE-MARK: she kept his secret.`,
      renderMemory: (memory) => forgeStoryMemoryText(memory).trim(),
    },
  );
}

const withMemory = (memory: ReturnType<typeof memoryOf>) =>
  request({
    messages: [
      { role: "system", content: "Reply with {premise}." },
      { role: "user", content: `STORY MEMORY\n${memory.text}\n\nA premise, please.` },
    ],
    memory,
  });

test("a prompt that fits is sent as it is, with the whole reply budget; a long previous chapter goes in whole", async () => {
  const small = await setup(['{"premise":"x"}']);
  const memory = memoryOf({ details: [{ title: "A", content: sized("DETAIL-A", 500) }], previous: "PREVIOUS" });
  const sent = withMemory(memory);
  await generateJson(small.deps, sent);
  assert.deepEqual(small.calls[0]!.messages, sent.messages, "byte for byte");
  assert.equal(small.calls[0]!.options?.maxTokens, 4096, "the reply budget, the connection's own cap");
  // 15k tokens of previous chapter on a 128k model: no fixed cap cuts it any more.
  const wide = await setup(['{"premise":"x"}'], { maxOutputTokens: null, maxContext: 131_072 });
  const long = memoryOf({ previous: sized("PREVIOUS-START", 15_000) + " PREVIOUS-END" });
  await generateJson(wide.deps, withMemory(long));
  const user = wide.calls[0]!.messages.at(-1)!.content;
  assert.ok(user.includes(long.text), "the previous chapter in full");
  assert.equal(wide.calls[0]!.options?.maxTokens, OUTPUT_FLOOR + REASONING_HEADROOM);
});

test("on overflow the recalled details give way first, the lowest-ranked first, and the rest stays", async () => {
  // 32768 tokens, a 4096-token reply and the Engine's margin leave about 27950 for the prompt: 30500 asks two to go.
  const t = await setup(['{"premise":"x"}']);
  const memory = memoryOf({
    details: [
      { title: "A", content: sized("DETAIL-A", 2000) },
      { title: "B", content: sized("DETAIL-B", 2000) },
      { title: "Read Me", content: sized("READ-ME-C", 2000), kind: "chat" },
    ],
    previous: sized("PREVIOUS-MARK", 24_000),
  });
  await generateJson(t.deps, withMemory(memory));
  const user = t.calls[0]!.messages.at(-1)!.content;
  for (const kept of ["OVERVIEW-MARK", "DETAIL-A", "PREVIOUS-MARK", "FATE-MARK", "A premise, please."]) {
    assert.ok(user.includes(kept), `${kept} stays`);
  }
  assert.ok(!user.includes("READ-ME-C") && !user.includes("DETAIL-B"), "the Read Me pick, then the lowest-ranked");
  assert.equal(t.calls[0]!.options?.maxTokens, 4096, "with the whole reply budget");
  assert.ok(!Object.getOwnPropertySymbols(t.calls[0]!.messages[0]!).length, "the provider gets plain messages");
});

test("at the reply floor the oldest uncovered summary gives way, never the newest or the previous chapter", async () => {
  const t = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  const summaries = [1, 2, 3].map((n) => `# Recent canon summary: Night ${n + 5}\n${sized(`SUMMARY-${n}`, 3000)}`);
  const memory = memoryOf({
    recent: summaries,
    optional: summaries.slice(0, -1),
    previous: sized("PREVIOUS-MARK", 15_500),
  });
  await generateJson(t.deps, withMemory(memory));
  const user = t.calls[0]!.messages.at(-1)!.content;
  assert.ok(!user.includes("SUMMARY-1"), "the oldest summary went");
  for (const kept of ["SUMMARY-2", "SUMMARY-3", "PREVIOUS-MARK", "OVERVIEW-MARK", "FATE-MARK"]) {
    assert.ok(user.includes(kept), `${kept} stays`);
  }
  const maxTokens = t.calls[0]!.options!.maxTokens!;
  assert.ok(maxTokens >= OUTPUT_FLOOR && maxTokens < OUTPUT_FLOOR + REASONING_HEADROOM, `the floor kept: ${maxTokens}`);
});

test("a cached prompt's own canon gives way before the cached part's summaries (#2091)", async () => {
  const t = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  const older = `# Recent canon summary: Night 6\n${sized("MAIN-OLD", 3000)}`;
  const main = memoryOf({
    recent: [older, `# Recent canon summary: Night 8\n${sized("MAIN-NEW", 3000)}`],
    optional: [older],
    previous: sized("PREVIOUS-MARK", 15_500),
  });
  // The recalls' context (S/story/canon.ts `cached`): another love interest's own summaries, after the cached part.
  const own = `# Recent canon summary: Mireille's own route chapter\n${sized("OWN-OLD", 3000)}`;
  const recalls = forgeMemoryContext(
    { overview: "", details: [] },
    {
      prefix: [own, "# Recent canon summary: Mireille's next\nOWN-NEW"].join("\n\n"),
      optional: [own],
      renderMemory: (memory) => forgeStoryMemoryText(memory).trim(),
    },
  );
  await generateJson(
    t.deps,
    request({
      messages: [
        { role: "system", content: `STORY MEMORY\n${main.text}`, cacheBreakpoint: true },
        { role: "user", content: `${recalls.text}\n\nA premise, please.` },
      ],
      memory: { ...main, recalls },
    }),
  );
  const [context, task] = t.calls[0]!.messages.map((message) => message.content);
  assert.ok(!task!.includes("OWN-OLD"), "the own canon's older summary went first");
  assert.ok(task!.includes("OWN-NEW"));
  for (const kept of ["MAIN-OLD", "MAIN-NEW", "PREVIOUS-MARK"]) assert.ok(context!.includes(kept), `${kept} stays`);
});

test("a prompt whose required story cannot fit is a 413 `capacity` and is never sent", async () => {
  const t = await setup(['{"premise":"x"}']);
  const memory = memoryOf({ previous: sized("PREVIOUS-MARK", 30_000) });
  await assert.rejects(generateJson(t.deps, withMemory(memory)), failsWith(413, "capacity"));
  // Without any memory to give way the same holds: the Engine would cut the rules or the reply, so nothing goes.
  await assert.rejects(
    generateJson(t.deps, request({ messages: [{ role: "user", content: sized("HUGE", 30_000) }] })),
    failsWith(413, "capacity"),
  );
  // And a prompt the Engine's own fit would still trim is never sent either.
  const trimmed = await setup(['{"premise":"x"}']);
  const models = trimmed.runtime.languageModels as {
    resolveForRequest: typeof trimmed.runtime.languageModels.resolveForRequest;
  };
  const resolve = models.resolveForRequest.bind(models);
  models.resolveForRequest = async (value) => ({
    ...(await resolve(value)),
    fitContext: (messages, options) => ({
      messages,
      maxTokens: options?.maxTokens,
      estimatedTokensBefore: 2,
      estimatedTokensAfter: 1,
      trimmed: true,
    }),
  });
  await assert.rejects(generateJson(trimmed.deps, request()), failsWith(413, "capacity"));
  assert.equal(t.calls.length + trimmed.calls.length, 0, "no request was sent");
});

test("a repair turn that cannot fit reports the malformed reply, not `capacity`", async () => {
  // The first call fits; its long, malformed reply makes the repair turn too big for the window.
  const t = await setup([sized("NOT-JSON", 30_000)]);
  await assert.rejects(generateJson(t.deps, request()), failsWith(502, "bad-format"));
  assert.equal(t.calls.length, 1, "the repair turn that cannot fit is never sent");
});

test("a job without a connection is a 503 `no-connection`, and jobs fall back to narration", async () => {
  assert.equal(resolveConnectionId(null, "chat"), null);
  assert.equal(resolveConnectionId({ connections: { narration: "n" } }, "chat"), "n");
  assert.equal(resolveConnectionId({ connections: { narration: "n", chat: "c" } }, "chat"), "c");
  assert.equal(resolveConnectionId({ connections: { narration: "" } }, "structured"), null);

  const { deps, calls } = await setup(['{"premise":"x"}']);
  await assert.rejects(
    generateJson(deps, request({ runId: runIdOf("r-none-abcdef") })),
    failsWith(503, "no-connection"),
  );
  await assert.rejects(generateJson(deps, request({ runId: null })), failsWith(503, "no-connection"));
  assert.equal(calls.length, 0);
  // A named connection needs no world (premise suggestions run before one exists).
  const named = await generateJson(deps, request({ runId: null, connectionId: "conn-picked" }));
  assert.equal(named.connectionId, "conn-picked");

  const broken = await setup([]);
  broken.runtime.languageModels.resolveForRequest = async () => {
    throw new Error("Connection not found");
  };
  await assert.rejects(generateJson(broken.deps, request()), failsWith(503, "no-connection"));

  // The background lane must say which connection its admission slot is on.
  await assert.rejects(generateJson(deps, request({ lane: "background" })), RangeError);
});

test("a provider's refusal is a 502 `provider` naming the Settings connection that failed, with its reason (#2594)", async () => {
  // What the Engine throws for an HTTP error (an LLMHttpError) when the account has no credit left.
  const said =
    "Anthropic API error 400: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
  const credit = Object.assign(new Error(`${said}\nsecond line`), { name: "LLMHttpError", status: 400 });
  const { deps, calls, runtime, logs } = await setup([credit]);
  const refused = await generateJson(deps, request()).catch((error: unknown) => error);
  assert.ok(refused instanceof OtomeForgeError && refused.statusCode === 502 && refused.code === "provider");
  assert.deepEqual(refused.provider, { job: "structured", connectionId: "conn-structured", reason: said });
  assert.equal(refused.message, `${said}\nsecond line`, "the logs and Debug keep the Engine's whole message");
  // A log copies an error's fields past the Engine's key scrubbing, which reads only its message and stack.
  assert.ok(!JSON.stringify(refused).includes(said), "the reason is no field of the error");
  assert.equal(calls.length, 1, "a refusal gets no repair turn");
  // The route answers with it beside the code, and logs the Engine's error as it did before.
  const sent: unknown[] = [];
  const reply = { status: () => reply, send: (payload: unknown) => (sent.push(payload), reply) };
  await createHandle(runtime.logger)(async () => {
    throw refused;
  })({ method: "POST", url: "/x" }, reply);
  assert.deepEqual(sent, [{ error: refused.message, code: "provider", provider: refused.provider }]);
  const logged = logs.filter((entry) => entry.level === "error");
  assert.equal(logged.length, 1);
  assert.equal(logged[0]?.error, credit);

  // A job without its own connection names the one it fell back to (Messages → Story), as does a background job that
  // names its connection; a broken stream fails the same way, and a long reason is cut short.
  const broken = await setup([
    new Error("The language model stream failed before the reply finished."),
    new Error(`Gateway said ${"x".repeat(400)}`),
  ]);
  await assert.rejects(generateJson(broken.deps, request({ job: "chat" })), (error: unknown) => {
    assert.ok(error instanceof OtomeForgeError && error.code === "provider");
    assert.deepEqual(error.provider, {
      job: "narration",
      connectionId: "conn-narration",
      reason: "The language model stream failed before the reply finished.",
    });
    return true;
  });
  await assert.rejects(
    generateJson(broken.deps, request({ job: "compress", lane: "background", connectionId: "conn-narration" })),
    (error: unknown) => {
      assert.ok(error instanceof OtomeForgeError && error.provider?.job === "narration");
      assert.equal(error.provider.reason.length, 300);
      return true;
    },
  );

  // A Cancel is not the provider's failure: it goes on as it is.
  const controller = new AbortController();
  const cancelled = await setup([
    () => {
      controller.abort(new Error("Cancelled by the player"));
      throw controller.signal.reason;
    },
  ]);
  await assert.rejects(
    generateJson(cancelled.deps, request({ signal: controller.signal })),
    (error: unknown) => !(error instanceof OtomeForgeError) && (error as Error).message === "Cancelled by the player",
  );
});

test("every prompt is logged through debugOverride with redaction, and the provider still gets the text", async () => {
  const secret = "Day 3 of her cycle; cramps.";
  const messages = [
    { role: "system" as const, content: "Reply with {premise}." },
    { role: "user" as const, content: `Tonight she said: ${secret}` },
  ];
  const debug = await setup([`{"premise": 1, "echo": "${secret}"}`, '{"premise":"Tea."}']);
  await generateJson(debug.deps, request({ messages, debugMode: true, redact: [secret], label: "care-note" }));
  const prompts = debug.logs.filter((entry) => entry.level === "debugOverride");
  assert.deepEqual(
    prompts.map((entry) => [entry.override, entry.message, entry.args[0]]),
    [
      [true, "[debug/otome-forge/%s] Messages sent to the provider: %s", "care-note"],
      [true, "[debug/otome-forge/%s] Messages sent to the provider: %s", "care-note/repair"],
    ],
  );
  for (const entry of prompts) {
    assert.ok(!String(entry.args[1]).includes(secret), "the care line never reaches the log");
    assert.ok(String(entry.args[1]).includes(REDACTED));
  }
  assert.ok(debug.calls[0]!.messages[1]!.content.includes(secret), "the provider still receives it");

  // DEBUG_AGENTS turns the override on without the UI's debug mode.
  const agents = await setup(['{"premise":"x"}'], { debugAgents: true });
  await generateJson(agents.deps, request());
  assert.deepEqual(
    agents.logs.map((entry) => entry.override),
    [true],
  );

  // With the debug level on, the prompt is still logged at debug (override off).
  const levelled = await setup(['{"premise":"x"}'], { enabledLevels: ["debug"] });
  await generateJson(levelled.deps, request());
  assert.deepEqual(
    levelled.logs.map((entry) => [entry.level, entry.override]),
    [["debugOverride", false]],
  );

  // Neither debug mode nor the debug level: nothing is built or logged.
  const quiet = await setup(['{"premise":"x"}']);
  await generateJson(quiet.deps, request());
  assert.deepEqual(quiet.logs, []);
});

test("the per-run queue runs tasks in order and reads the cache again, so nothing is written twice", async () => {
  const { deps, calls, store, fake } = await setup(['{"premise":"Only once."}']);
  const id = `${RUN}:premise`;
  const normalize = normalizePremise;
  let generated = 0;
  const once = () =>
    readOrGenerate(
      RUN,
      () => store.readDoc(id, normalize),
      async () => {
        generated += 1;
        const { value } = await generateJson(deps, request());
        return store.mutateDoc({ id, kind: "premise", name: "Premise" }, normalize, () => value);
      },
    );
  const [first, second] = await Promise.all([once(), once()]);
  assert.deepEqual(first, { premise: "Only once." });
  assert.deepEqual(second, first, "the request behind the writer returns what it wrote");
  assert.equal(generated, 1);
  assert.equal(calls.length, 1);
  assert.equal(fake.rows.get(id)?.revision, 1, "one write");
  assert.deepEqual(await once(), first, "a later request reads the stored result");
  assert.equal(calls.length, 1);

  // Serial per run, and a failed task does not hold up the next.
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const a = runForeground(RUN, async () => {
    order.push("a:start");
    await gate;
    order.push("a:end");
    throw new Error("a failed");
  });
  const b = runForeground(RUN, async () => {
    order.push("b");
    return "b";
  });
  const other = runForeground(runIdOf("r-other-abcdef"), async () => {
    order.push("other run");
  });
  await other;
  assert.deepEqual(order, ["a:start", "other run"], "another run is not held up");
  release();
  await assert.rejects(a, /a failed/);
  assert.equal(await b, "b");
  assert.deepEqual(order, ["a:start", "other run", "a:end", "b"]);
});

type Outcome = "refuse" | "admit" | "admit-then-refuse";

/** A background queue over a scripted admission: each run takes the next outcome. */
function backgroundHost(outcomes: Outcome[]) {
  const host = createFakeRuntime();
  const busy = new Error("Connection conn-bg is not available for background generation.");
  const admitted: string[] = [];
  const admission = {
    async run<T>(connectionId: string, mode: { kind: string }, operation: () => Promise<T>): Promise<T> {
      assert.equal(mode.kind, "background");
      const outcome = outcomes.shift() ?? "admit";
      admitted.push(`${connectionId}:${outcome}`);
      if (outcome === "refuse") throw busy;
      const result = await operation();
      if (outcome === "admit-then-refuse") throw busy; // like a failed attempt accounting after the call
      return result;
    },
    isFailure: (error: unknown) => error === busy,
  };
  const runtime = { logger: host.runtime.logger, integrations: { admission } } as unknown as Pick<
    CapabilityRuntimeHost,
    "integrations" | "logger"
  >;
  return { queue: createBackgroundQueue(runtime), admitted, logs: host.logs };
}

/** Lets every queued promise chain settle (the mocked clock leaves setImmediate real). */
async function settle() {
  for (let round = 0; round < 25; round += 1) await new Promise((resolve) => setImmediate(resolve));
}

test("background admission refusals are requeued after at least 30 s, backing off to 5 min", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { deps, calls, store } = await setup(['{"premise":"Written in the background."}']);
  const { queue, admitted } = backgroundHost(["refuse", "refuse", "admit"]);
  const id = `${RUN}:summary`;
  const normalize = normalizePremise;
  const job = {
    key: id,
    connectionId: "conn-bg",
    async run() {
      if (await store.readDoc(id, normalize)) return;
      const { value } = await generateJson(deps, request({ lane: "background", connectionId: "conn-bg" }));
      await store.mutateDoc({ id, kind: "summary", name: "Summary" }, normalize, () => value);
    },
  };

  assert.equal(queue.ensure(job), true);
  assert.equal(queue.ensure(job), false, "a key already queued is not queued again");
  await settle();
  assert.deepEqual(admitted, ["conn-bg:refuse"]);

  t.mock.timers.tick(BACKGROUND_RETRY_MIN_MS - 1);
  await settle();
  assert.equal(admitted.length, 1, "nothing before 30 s");
  assert.equal(queue.ensure(job), false, "still queued while it backs off");
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(admitted, ["conn-bg:refuse", "conn-bg:refuse"]);

  t.mock.timers.tick(2 * BACKGROUND_RETRY_MIN_MS - 1);
  await settle();
  assert.equal(admitted.length, 2, "the second wait doubles");
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(admitted, ["conn-bg:refuse", "conn-bg:refuse", "conn-bg:admit"]);
  assert.equal(calls.length, 1, "refused attempts never reached the model");
  assert.equal(calls[0]!.connectionId, "conn-bg");
  assert.deepEqual(await store.readDoc(id, normalize), { premise: "Written in the background." });

  // Done: the key is free again, and the job sees its result and stops.
  assert.equal(queue.ensure(job), true);
  await settle();
  assert.equal(calls.length, 1);

  // The wait caps at 5 min.
  const capped = backgroundHost(Array.from({ length: 7 }, () => "refuse" as const));
  capped.queue.ensure({ key: "capped", connectionId: "conn-bg", run: async () => {} });
  await settle();
  for (const wait of [1, 2, 4, 8, 10, 10].map((step) =>
    Math.min(BACKGROUND_RETRY_MAX_MS, step * BACKGROUND_RETRY_MIN_MS),
  )) {
    const before = capped.admitted.length;
    t.mock.timers.tick(wait - 1);
    await settle();
    assert.equal(capped.admitted.length, before, `nothing before ${wait} ms`);
    t.mock.timers.tick(1);
    await settle();
    assert.equal(capped.admitted.length, before + 1, `the next attempt at ${wait} ms`);
  }
  capped.queue.dispose();
});

test("an admitted background job never calls the model twice, and one connection runs one job at a time", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { deps, calls } = await setup(['{"premise":"Once."}', '{"premise":""}', "nope"]);
  const { queue, admitted, logs } = backgroundHost(["admit-then-refuse", "admit"]);
  const generate = () => generateJson(deps, request({ lane: "background", connectionId: "conn-bg" }));

  // Admission fails after the job ran (its accounting, say): the queue must not run it again.
  queue.ensure({ key: "a", connectionId: "conn-bg", run: async () => void (await generate()) });
  await settle();
  t.mock.timers.tick(2 * BACKGROUND_RETRY_MAX_MS);
  await settle();
  assert.deepEqual(admitted, ["conn-bg:admit-then-refuse"]);
  assert.equal(calls.length, 1);

  // Any other failure is logged and dropped, never retried: the repair turn was its one second chance.
  queue.ensure({ key: "b", connectionId: "conn-bg", run: async () => void (await generate()) });
  await settle();
  t.mock.timers.tick(2 * BACKGROUND_RETRY_MAX_MS);
  await settle();
  assert.equal(calls.length, 3);
  assert.deepEqual(
    logs.filter((entry) => entry.level === "warn").map((entry) => entry.args[0]),
    ["a", "b"],
  );

  // One job at a time per connection; another connection is not held up.
  const order: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  queue.ensure({ key: "first", connectionId: "conn-bg", run: async () => (order.push("first"), held) });
  queue.ensure({ key: "second", connectionId: "conn-bg", run: async () => void order.push("second") });
  queue.ensure({ key: "elsewhere", connectionId: "conn-other", run: async () => void order.push("elsewhere") });
  await settle();
  assert.deepEqual(order, ["first", "elsewhere"]);
  release();
  await settle();
  assert.deepEqual(order, ["first", "elsewhere", "second"]);
  queue.dispose();
});

test("a foreground job (the memory's Retry) goes ahead of the background jobs waiting on its connection", async () => {
  // Memory shares the queue with line packs, stickers, plush and the phone's daily: a Retry that joined the tail waited
  // for every one of them that admission let through, its banner already gone.
  const host = createFakeRuntime();
  const modes: string[] = [];
  const admission = {
    async run<T>(_connectionId: string, mode: { kind: string }, operation: () => Promise<T>): Promise<T> {
      modes.push(mode.kind);
      return operation();
    },
    isFailure: () => false,
  };
  const runtime = { logger: host.runtime.logger, integrations: { admission } } as unknown as Pick<
    CapabilityRuntimeHost,
    "integrations" | "logger"
  >;
  const queue = createBackgroundQueue(runtime);
  const order: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const job = (key: string, foreground = false) => ({
    key,
    connectionId: "conn-bg",
    foreground,
    run: async () => void order.push(key),
  });
  queue.ensure({ key: "running", connectionId: "conn-bg", run: async () => (order.push("running"), held) });
  for (const key of ["lines", "sticker", "memory"]) queue.ensure(job(key));
  await settle();
  assert.deepEqual(order, ["running"]);
  assert.deepEqual(
    ["running", "lines", "memory"].map((key) => queue.waiting(key)),
    [false, true, true],
    "a job admitted is not waiting; ones in the lane are",
  );

  // A Retry: a new foreground job goes ahead of the waiting ones; one already waiting, asked for, moves ahead too.
  assert.equal(queue.ensure(job("retry", true)), true);
  assert.equal(queue.ensure(job("memory", true)), false, "already queued");
  assert.deepEqual(
    ["retry", "memory"].map((key) => queue.waiting(key)),
    [false, false],
  );
  release();
  await settle();
  assert.deepEqual(order, ["running", "retry", "memory", "lines", "sticker"], "the running job finishes first");
  assert.deepEqual(modes, ["background", "foreground", "foreground", "background", "background"]);
  queue.dispose();
});

// ── #2637: the story's lorebooks ──

const LORE_INTRO =
  "The player's lore for this world. Where it speaks, it is canon: keep to it over anything else you know.";
const LORE_USER = [
  "WORLD",
  "A drowned city of bells.",
  "The central mystery: who rang the bell?",
  "",
  "PROTAGONIST",
  "Mara, who keeps the Lantern Archive.",
  "",
  "A premise, please.",
].join("\n");
const entry = (content: string, changes: Record<string, unknown> = {}) => ({
  id: content.slice(0, 12),
  enabled: true,
  constant: false,
  keys: [],
  content,
  ...changes,
});
const LOREBOOKS = [
  {
    id: "book-city",
    data: { id: "book-city", name: "The drowned city", enabled: true },
    entries: [
      entry("The Glass Navy patrols the canals.", { keys: ["glass navy"] }),
      entry("The Lantern Archive burns no oil.", { keys: ["  LANTERN archive "] }),
      entry("The bells are cast from moon-iron.", { constant: true }),
      entry("SWITCHED-OFF ENTRY", { constant: true, enabled: false }),
    ],
  },
  {
    id: "book-off",
    data: { id: "book-off", name: "Switched off", enabled: false },
    entries: [entry("SWITCHED-OFF BOOK", { constant: true })],
  },
];

async function loreSetup(
  lorebookIds: string[],
  {
    lorebooks = LOREBOOKS,
    name = "",
    ...model
  }: Pick<FakeRuntimeOptions, "lorebooks" | "maxContext" | "maxOutputTokens"> & { name?: string } = {},
) {
  const fake = createFakeDocuments();
  const store = createOtomeStore(fake.documents);
  await store.mutateDoc(runDocTarget("world", worldId(RUN)), normalizeWorld, (world) => ({
    ...world,
    connections: { narration: "conn-narration" },
    lorebookIds,
  }));
  if (name) await store.mutateDoc(runDocTarget("player", playerId(RUN)), normalizePlayer, (p) => ({ ...p, name }));
  const replies = ['{"premise":"A bell rings."}'];
  const host = createFakeRuntime({ documents: fake.documents, replies, lorebooks, ...model });
  const reads: string[][] = [];
  const list = host.runtime.resources.listLorebooks;
  host.runtime.resources.listLorebooks = async (ids) => (reads.push(ids ?? []), list(ids));
  return { ...host, reads, deps: { runtime: host.runtime, store } };
}

test("a story's lorebooks go in after the WORLD block: always-on and matching keyword entries, nothing switched off (#2637)", async () => {
  const { deps, calls } = await loreSetup(["book-off", "book-city", "book-deleted"]);
  await generateJson(deps, request({ messages: [request().messages[0]!, { role: "user", content: LORE_USER }] }));
  assert.equal(
    calls[0]!.messages[1]!.content,
    [
      "WORLD",
      "A drowned city of bells.",
      "The central mystery: who rang the bell?",
      "",
      "LORE",
      LORE_INTRO,
      // Always-on first; the keyword entry matched "Lantern Archive" in the prompt, whatever its case and spaces.
      "The bells are cast from moon-iron.",
      "The Lantern Archive burns no oil.",
      "",
      "PROTAGONIST",
      "Mara, who keeps the Lantern Archive.",
      "",
      "A premise, please.",
    ].join("\n"),
    "the Glass Navy is in no key the prompt has, and a switched-off book or entry never goes in",
  );
  assert.equal(calls[0]!.messages[0]!.content, "Reply with {premise}.", "only the message with WORLD changes");
});

test("no LORE block when no entry applies, when the prompt has no WORLD block, or the story has no lorebooks (#2637)", async () => {
  const keywordOnly = [{ content: "The Glass Navy patrols the canals.", keys: ["glass navy"], constant: false }];
  const messages = [{ role: "user" as const, content: LORE_USER }];
  assert.deepEqual(withLore(messages, keywordOnly), messages, "a keyword entry whose key is not in the prompt");
  const always = [{ content: "The bells are cast from moon-iron.", keys: [], constant: true }];
  const noWorld = [{ role: "user" as const, content: "PROTAGONIST\nMara.\n\nA premise, please." }];
  assert.deepEqual(withLore(noWorld, always), noWorld, "a prompt with no WORLD block");

  const { deps, calls } = await loreSetup([]);
  await generateJson(deps, request({ messages }));
  assert.equal(calls[0]!.messages[0]!.content, LORE_USER, "a story with no lorebooks sends its prompt as it was");
});

test("lore takes every entry that applies, or whole ones up to the room it has, always-on entries first (#2637, #3146)", () => {
  // The kit's estimator counts a Latin letter as a quarter of a token.
  const letters = (tokens: number, mark: string) => mark + "a".repeat(tokens * 4 - mark.length);
  const entries: LoreEntry[] = [
    { content: letters(100, "small keyword:"), keys: ["bell"], constant: false },
    { content: letters(3_000, "big keyword:"), keys: ["bell"], constant: false },
    { content: letters(6_000, "first always-on:"), keys: [], constant: true },
    { content: letters(3_000, "second always-on:"), keys: [], constant: true },
  ];
  const marks = (room?: number) => {
    const { always, keyed } = loreFor(entries, "Who rang the bell?", room);
    return [...always, ...keyed].map((text) => text.split(":")[0]);
  };
  assert.deepEqual(marks(), ["first always-on", "second always-on", "small keyword", "big keyword"]);
  assert.deepEqual(
    marks(8_000),
    ["first always-on", "small keyword"],
    "an entry that does not fit is left out whole, and a smaller one after it still goes in",
  );
});

test("lore fills what the window has left; a small one still gets LORE_SHARE and its whole instructions (#3146)", async () => {
  // Three entries of about 6000 tokens: more than the share together, and each one less.
  const big = ["ONE", "TWO", "THREE"].map((mark) => `${mark}-START ${sized("lore", 6_000)} ${mark}-END`);
  const lorebooks = [
    {
      id: "book-big",
      data: { id: "book-big", name: "Everything", enabled: true },
      entries: big.map((content) => entry(content, { constant: true })),
    },
  ];
  const messages = [request().messages[0]!, { role: "user" as const, content: LORE_USER }];
  const wide = await loreSetup(["book-big"], { lorebooks, maxContext: 131_072, maxOutputTokens: null });
  await generateJson(wide.deps, request({ messages }));
  for (const content of big) assert.ok(wide.calls[0]!.messages[1]!.content.includes(content), content.slice(0, 9));
  // The reply's whole budget (24192) leaves 32768 tokens less than the share: the lore has it, the reply the rest.
  const small = await loreSetup(["book-big"], { lorebooks, maxOutputTokens: null });
  await generateJson(small.deps, request({ messages }));
  const [system, user] = small.calls[0]!.messages;
  assert.deepEqual(
    big.map((content) => user!.content.includes(content)),
    [true, false, false],
  );
  assert.ok(6_000 < LORE_SHARE && !user!.content.includes("TWO-START"), "an entry goes whole or not at all");
  assert.deepEqual(system, messages[0]);
  assert.ok(user!.content.startsWith("WORLD\n") && user!.content.endsWith("\n\nA premise, please."));
  assert.ok(small.calls[0]!.options!.maxTokens! >= OUTPUT_FLOOR);

  // The room is for the whole block, its heading and line breaks included, and in a cached prompt for one message more:
  // whatever the size of the last entry, it goes whole or not at all, and the reply keeps its floor.
  const lines = Array.from({ length: 100 }, (_, index) => `LINE-${index} `.padEnd(39, "a"));
  for (const [name, options, prompt] of [
    ["one block", { constant: true }, messages],
    ["its own message", { keys: ["bell"] }, [{ ...messages[1]!, cacheBreakpoint: true }, messages[0]!]],
  ] as const) {
    const room = promptRoom(32_768, prompt) - OUTPUT_FLOOR - 10 * lines.length;
    const whole = [];
    for (let size = room - 60; size <= room; size += 2) {
      const last = "b".repeat(size * 4 - 1);
      const entries = [...lines, last].map((content) => entry(content, options));
      const tight = await loreSetup(["book-many"], {
        lorebooks: [{ id: "book-many", data: { id: "book-many", name: "Many", enabled: true }, entries }],
        maxOutputTokens: OUTPUT_FLOOR,
      });
      await generateJson(tight.deps, request({ messages: [...prompt] }));
      const sent = promptOf(tight.calls[0]!);
      assert.ok(lines.every((line) => sent.includes(`\n${line}\n`)));
      if (sent.includes(last)) whole.push(size);
      else assert.ok(!sent.includes("bbb"), name);
    }
    assert.ok(whole.length > 5 && whole.length < 25, `${name}: the last entry fits ${whole.length} times`);
  }
});

const promptOf = (call: { messages: readonly { content: string }[] }) =>
  call.messages.map(({ content }) => content).join("\n\n");

test("the texts a prompt carries go whole, and the longest end sooner where the reply would have no room (#3146)", async () => {
  const [longest, second, short] = [sized("SCENES", 20_000), sized("DIALOGUE", 12_000), sized("RECALLED", 500)];
  const messages = [
    { role: "system" as const, content: "Reply with {premise}." },
    { role: "user" as const, content: `SCENES\n${longest}\n\nSPEECH\n${second}\n\nEARLIER\n${short}\n\nA premise.` },
  ];
  for (const maxContext of [131_072, null]) {
    const wide = await setup(['{"premise":"x"}'], { maxOutputTokens: null, maxContext });
    await generateJson(wide.deps, request({ messages, trimmable: [short, second, longest] }));
    assert.deepEqual(wide.calls[0]!.messages, messages, "whole on a large model, and on one whose window is unknown");
  }
  const small = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(small.deps, request({ messages, trimmable: [short, second, longest] }));
  const kept = keptTexts(promptOf({ messages }), promptOf(small.calls[0]!), [longest, second, short]);
  assert.equal(kept[0]!.length, kept[1]!.length, "the longest ones, down to the same length");
  assert.ok(kept[0]!.length > 40_000 && kept[0]!.length < second.length, "as much of each as fits");
  assert.equal(kept[2], short, "a shorter one stays whole");
  assert.ok(small.calls[0]!.options!.maxTokens! >= OUTPUT_FLOOR);

  // A text the scene goes on from keeps its end.
  const ending = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(
    ending.deps,
    request({
      messages: [messages[0]!, { role: "user", content: `BEFORE\n${second}${second} ENDS\n\nA premise.` }],
      trimmable: [{ text: `${second}${second} ENDS`, keep: "end" }],
    }),
  );
  assert.match(ending.calls[0]!.messages[1]!.content, /^BEFORE\n[\s\S]{40000,} ENDS\n\nA premise\.$/u);

  // A text that stands as often as it is named ends sooner everywhere.
  const twice = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(
    twice.deps,
    request({
      messages: [messages[0]!, { role: "user", content: `ONE\n${longest}\nTWO\n${longest}\nEND` }],
      trimmable: [longest, longest],
    }),
  );
  assert.match(twice.calls[0]!.messages[1]!.content, /^ONE\n(SCENES [lamp ]{40000,})\nTWO\n\1\nEND$/u);

  // The story memory gives way first, and nothing inside it is cut like a text of the prompt's own.
  const memory = memoryOf({ details: [{ title: "A", content: sized("DETAIL-A", 3_000) }], previous: "PREVIOUS" });
  const story = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(story.deps, {
    ...withMemory(memory),
    messages: [...withMemory(memory).messages, { role: "user", content: `SCENES\n${longest}\n\nThe end.` }],
    trimmable: [longest, "she kept his secret."],
  });
  const told = promptOf(story.calls[0]!);
  assert.doesNotMatch(told, /DETAIL-A/u);
  assert.match(told, /OVERVIEW-MARK[\s\S]*PREVIOUS[\s\S]*FATE-MARK: she kept his secret\./u);
  assert.match(told, /SCENES\nSCENES (?:lamp ){8000,}[lamp]*\n\nThe end\.$/u);

  // Rules that do not fit are never cut, and neither is a text that also stands among them.
  const refused = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  for (const [content, trimmable] of [
    [`${longest}${second}`, []],
    [`${longest}\n\n${longest}`, [longest]],
    [`${sized("RULE", 26_000)}\n${short}`, [short]],
  ] as const) {
    await assert.rejects(
      generateJson(refused.deps, request({ messages: [{ role: "system", content }], trimmable })),
      failsWith(413, "capacity"),
    );
  }
  assert.equal(refused.calls.length, 0);
});

test("a long recalled line, card or notebook entry ends sooner in a small window, and the rest stays (#3146)", async () => {
  const recalled = sized("RECALLED-START", 20_000);
  // A stored field holds at most 4000 characters.
  const voice = sized("VOICE-START", 950);
  const moral = sized("MORAL-START", 100);
  const lis = { [KAI]: { stage: 5, points: levelFloor(HEARTH_UNLOCK_LEVEL) } };
  const memory = {
    recall: async () => ({ status: { phase: "ready" }, recalls: [{ content: recalled, tag: "[After chapter 2]" }] }),
    maintain: async () => true,
  } as never;
  type World = Awaited<ReturnType<typeof storyWorld>>;
  const now = Date.parse("2026-12-01T09:00:00.000Z");
  const calls: Record<string, (t: World) => Promise<unknown>> = {
    note: (t) => serveNote({ ...t.deps, memory }, t.runId, KAI, { debugMode: false, now }),
    goodnight: (t) => serveGoodnight({ ...t.deps, memory }, t.runId, KAI, { debugMode: false, now }),
    letter: (t) => openLetter({ ...t.deps, memory }, t.runId, { debugMode: false, now }),
    "Read Them": (t) => startReadHim({ ...t.deps, memory }, t.runId, KAI, { debugMode: false }),
    "Read Me": (t) => startReadMe({ ...t.deps, memory }, t.runId, KAI, { debugMode: false }),
  };
  for (const [name, call] of Object.entries(calls)) {
    const sent = async (maxContext: number) => {
      const t = await storyWorld({
        runKey: "r-tight-aaaaaa",
        replies: ["not json", "not json"],
        lis,
        model: { maxContext, maxOutputTokens: null },
      });
      await t.store.updateDoc(runDocTarget("unit", unitId(t.runId, KAI)), normalizeUnit, (unit) => ({
        ...unit,
        bible: bible({ voice: { ...bible().voice, register: voice }, moralCode: moral }),
      }));
      // The reply does not matter here: the prompt was sent.
      await assert.rejects(call(t), failsWith(502, "bad-format"), name);
      assert.ok(t.calls[0]!.options!.maxTokens! >= OUTPUT_FLOOR);
      return promptOf(t.calls[0]!);
    };
    const texts = [recalled, voice, moral];
    const whole = await sent(131_072);
    const rules = estimateTextTokens(texts.reduce((prompt, text) => prompt.replace(text, ""), whole));
    // What the rules, the reply and the margin leave them is about 1000 tokens.
    for (const text of keptTexts(whole, await sent(rules + OUTPUT_FLOOR + 576 + 1_000), texts)) {
      if (text.startsWith("MORAL")) assert.equal(text, moral, `${name}: a short field stays whole`);
      else assert.ok(text.length > 1_000 && text.length < voice.length, `${name}: ${text.length} characters`);
    }
  }

  // The notebook's own line, entry by entry.
  const [guess, words] = [sized("GUESS-START", 14_000), sized("WORDS-START", 14_000)];
  const entry = { category: "likes", verdict: "right", at: "" } as const;
  const known = [
    { ...entry, id: "one", text: guess, words },
    { ...entry, id: "two", text: "Tea, never coffee." },
  ];
  const messages = [{ role: "user" as const, content: `${knowsAboutYou({ name: "Kai" }, { known })}\n\nA premise.` }];
  const small = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(small.deps, request({ messages }));
  const kept = keptTexts(messages[0]!.content, promptOf(small.calls[0]!), [guess, words]);
  assert.ok(
    kept.every((text) => text.length > 40_000 && text.length < guess.length),
    "both end sooner, and the words stay in their quotation marks",
  );

  // Quoted words are JSON: they end sooner as the player typed them, never within an escape.
  const typed = `WORDS-START ${'\\"'.repeat(30_000)}`;
  const quoting = [
    { ...entry, id: "one", text: 'Boots, 5" heels', words: typed },
    { ...entry, id: "two", text: "Tea, never coffee." },
  ];
  const escaped = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  const line = knowsAboutYou({ name: "Kai" }, { known: quoting });
  await generateJson(escaped.deps, request({ messages: [{ role: "user", content: `${line}\n\nA premise.` }] }));
  const [, quoted] = promptOf(escaped.calls[0]!).match(
    /likes: Boots, 5" heels \(in the protagonist's own words: (".*")\); Tea, never coffee\.\n\nA premise\.$/u,
  )!;
  const said = JSON.parse(quoted!) as string;
  assert.ok(typed.startsWith(said) && said.length > 20_000 && said.length < typed.length, `${said.length} characters`);

  // A care card's voice may be written on several lines.
  const lines = "Low and slow.\nNever in a hurry.\n".repeat(3_000);
  const kai = { name: "Kai", pronouns: { subject: "he", object: "him", possessive: "his" } };
  const card = careCard({
    ...kai,
    bible: bible({ voice: { ...bible().voice, register: lines, careLanguage: lines } }),
  });
  const cared = await setup(['{"premise":"x"}'], { maxOutputTokens: null });
  await generateJson(cared.deps, request({ messages: [{ role: "user", content: `${card}\n\nA premise.` }] }));
  assert.match(
    promptOf(cared.calls[0]!),
    /^Kai \(he\/him\)\.\nVoice: Low and slow\. [^\n]{40000,}\. Care: Low and slow\. [^\n]{40000,}\.\n/u,
  );
});

test("the LORE block follows a WORLD: block and a story context's WORLD block (#2637)", () => {
  const always: LoreEntry[] = [{ content: "The bells are cast from moon-iron.", keys: [], constant: true }];
  const world = { ...normalizeWorld(undefined), title: "The Drowned Bell", setting: "A drowned city of bells." };
  const costume = withLore(
    costumeMessages({
      costume: "maid",
      world,
      wearer: {
        name: "Kai",
        pronouns: { subject: "he", object: "him", possessive: "his" },
        presentation: "man",
        outfitLine: "",
      },
    }),
    always,
  );
  assert.match(
    costume[1]!.content,
    /^WORLD: The Drowned Bell\nA drowned city of bells\.\n\nLORE\n.+\nThe bells are cast from moon-iron\.\n\nWHO WEARS IT: /u,
  );
  const context = withLore(
    [{ role: "system", content: storyContext({ world, player: normalizePlayer(undefined), units: [], memory: "" }) }],
    always,
  );
  assert.match(
    context[0]!.content,
    /\nWORLD\nA drowned city of bells\.\n\nLORE\n.+\nThe bells are cast from moon-iron\.\n\nPROTAGONIST\n/u,
  );
});

const always = (content: string): LoreEntry => ({ content, keys: [], constant: true });
const keyed = (content: string, keys: string[], options: Partial<LoreEntry> = {}): LoreEntry => ({
  content,
  keys,
  constant: false,
  ...options,
});
/** The entry texts withLore put into `messages`, in order. */
const sentLore = (messages: readonly { content: string }[], entries: readonly LoreEntry[]) =>
  entries
    .map(({ content }) => content)
    .filter((content) => messages.some((message) => message.content.includes(content)));

test("keys match the prompt's story text only, never Otome's fixed rules (#2637)", () => {
  const world = { ...normalizeWorld(undefined), setting: "A drowned city of bells." };
  const context = storyContext({ world, player: normalizePlayer(undefined), units: [], memory: "" });
  assert.match(context, /visual novel[\s\S]*\nWORLD\n/u, "the rules before WORLD name a visual novel");
  const entries = [
    keyed("LORE-RULES", ["visual novel"]),
    keyed("LORE-INSTRUCTIONS", ["chapter planner"]),
    keyed("LORE-SETTING", ["drowned city"]),
    keyed("LORE-TASK", ["lantern market"]),
    keyed("LORE-MEMORY", ["tide gate"]),
  ];
  const messages = [
    { role: "system" as const, content: context },
    { role: "system" as const, content: "You are the chapter planner." },
    { role: "user" as const, content: "Plan the scene in the lantern market." },
  ];
  assert.deepEqual(
    sentLore(withLore(messages, entries, ["The pool remembers the tide gate."]), entries),
    ["LORE-SETTING", "LORE-TASK", "LORE-MEMORY"],
    "the world after WORLD, the user turn and the memory the caller names match; the rules and instructions never do",
  );
});

test("each keyword entry's own Engine options decide its match (#2637)", () => {
  const text = "Mara walks the bells' tower. The navy sails at dawn. (a+)+ is carved on the gate.";
  const matched = (entry: Partial<LoreEntry> & { keys: string[] }) =>
    loreFor([{ content: "X", constant: false, ...entry }], text).keyed.length === 1;
  assert.ok(matched({ keys: ["bell"] }), "a plain key matches inside a word");
  assert.ok(!matched({ keys: ["bell"], matchWholeWords: true }), "a whole-word key does not");
  assert.ok(matched({ keys: ["bells"], matchWholeWords: true }));
  assert.ok(matched({ keys: ["NAVY"] }), "any case by default");
  assert.ok(!matched({ keys: ["NAVY"], caseSensitive: true }), "a case-sensitive key keeps its case");
  assert.ok(matched({ keys: ["sails\\s+at\\s+dawn"], useRegex: true }), "a regex key");
  assert.ok(!matched({ keys: ["sails\\s+at\\s+dawn"] }), "the same key as plain text");
  assert.ok(matched({ keys: ["(a+)+"], useRegex: true }), "an unsafe regex is matched as plain text");
  assert.ok(!matched({ keys: ["(m+)+"], useRegex: true }), "never as a regex, which would match Mara's M");
  const secondary = (secondaryKeys: string[], selectiveLogic: LoreEntry["selectiveLogic"]) =>
    matched({ keys: ["tower"], secondaryKeys, selectiveLogic });
  assert.ok(secondary(["mara", "kai"], "and") && secondary(["mara", "kai"], "or"), "and/or: any secondary key");
  assert.ok(!secondary(["kai"], "and"), "and: none of them, no match");
  assert.ok(secondary(["mara", "dawn"], "and_all") && !secondary(["mara", "kai"], "and_all"), "and_all: every one");
  assert.ok(secondary(["kai"], "not") && !secondary(["mara", "kai"], "not"), "not: none of them");
  assert.ok(secondary(["mara", "kai"], "not_all") && !secondary(["mara", "dawn"], "not_all"), "not_all: not all");
  assert.ok(
    !matched({ keys: ["kai"], secondaryKeys: ["mara"], selectiveLogic: "or" }),
    "the primary key still decides",
  );
});

test("an entry's {{user}} is the protagonist's name, and its other macros are sent as written (#2637)", async () => {
  const book = {
    id: "book-user",
    data: { id: "book-user", name: "Names", enabled: true },
    entries: [entry("{{user}} keeps the archive; {{USER}}'s lamp is $& bright. {{char}} watches.", { constant: true })],
  };
  const { deps, calls } = await loreSetup(["book-user"], { lorebooks: [book], name: "Mara" });
  await generateJson(deps, request({ messages: [{ role: "user", content: LORE_USER }] }));
  assert.ok(
    calls[0]!.messages[0]!.content.includes("Mara keeps the archive; Mara's lamp is $& bright. {{char}} watches."),
    calls[0]!.messages[0]!.content,
  );
});

test("in a cached prompt always-on entries stay after WORLD and keyword entries follow the cached part (#2637)", () => {
  const world = { ...normalizeWorld(undefined), setting: "A drowned city of bells." };
  const context = storyContext({ world, player: normalizePlayer(undefined), units: [], memory: "" });
  const entries = [always("The bells are cast from moon-iron."), keyed("The Glass Navy patrols.", ["glass navy"])];
  const scene = (last: string) =>
    withLore(
      [
        { role: "system", content: context, cacheBreakpoint: true },
        { role: "system", content: "You are the narrator.", cacheBreakpoint: true },
        { role: "user", content: "The chapter so far.", cacheBreakpoint: true },
        { role: "user", content: last },
      ],
      entries,
    );
  const navy = scene("The Glass Navy sails in. Write the scene.");
  assert.equal(navy.length, 5, "the keyword entries are a message of their own");
  assert.match(
    navy[0]!.content,
    /\nWORLD\nA drowned city of bells\.\n\nLORE\n.+\nThe bells are cast from moon-iron\.\n\n/u,
  );
  assert.ok(!navy[0]!.content.includes("Glass Navy patrols"), "no keyword entry in the cached part");
  assert.deepEqual(navy[4], { role: "user", content: "The Glass Navy sails in. Write the scene." });
  assert.deepEqual(navy[3], { role: "user", content: `LORE\n${LORE_INTRO}\nThe Glass Navy patrols.` });
  const quiet = scene("Nobody sails in. Write the scene.");
  assert.equal(quiet.length, 4, "no keyword entry, no message for them");
  assert.deepEqual(quiet.slice(0, 3), navy.slice(0, 3), "the cached part is the same whatever the keys match");

  // The story context alone is cached (a plan): the keyword block goes after the instructions, before the task.
  const plan = withLore(
    [
      { role: "system", content: context, cacheBreakpoint: true },
      { role: "system", content: "You are the chapter planner." },
      { role: "user", content: "The Glass Navy waits. Plan the chapter." },
    ],
    entries,
  );
  assert.deepEqual(
    plan.map(({ role, content }) => [role, content.slice(0, 22)]),
    [
      ["system", context.slice(0, 22)],
      ["system", "You are the chapter pl"],
      ["user", "LORE\nThe player's lore"],
      ["user", "The Glass Navy waits. "],
    ],
  );
  // Nothing cached: one block after WORLD, always-on first.
  const plain = withLore([{ role: "user", content: `${LORE_USER}\nThe Glass Navy waits.` }], entries);
  assert.match(
    plain[0]!.content,
    /\nLORE\n.+\nThe bells are cast from moon-iron\.\nThe Glass Navy patrols\.\n\nPROTAGONIST\n/u,
  );
});

test("an entry in a folder the Engine lists as switched off is left out; without the list nothing changes (#2637)", async () => {
  const book = (disabled?: unknown) => ({
    id: "book-folders",
    data: { id: "book-folders", name: "Folders", enabled: "true" },
    ...(disabled === undefined ? {} : { disabledFolderIds: disabled }),
    entries: [
      entry("IN AN OFF FOLDER", { constant: true, folderId: "folder-off" }),
      entry("IN AN ON FOLDER", { constant: true, folderId: "folder-on" }),
      entry("IN NO FOLDER", { constant: true, folderId: null }),
      entry("OFF AS A STRING", { constant: true, enabled: "false" }),
      entry("ALWAYS AS A STRING", { constant: "true" }),
    ],
  });
  const sent = async (lorebooks: Array<ReturnType<typeof book>>) => {
    const { deps, calls } = await loreSetup(["book-folders"], { lorebooks });
    await generateJson(deps, request({ messages: [{ role: "user", content: LORE_USER }] }));
    const texts = ["IN AN OFF FOLDER", "IN AN ON FOLDER", "IN NO FOLDER", "OFF AS A STRING", "ALWAYS AS A STRING"];
    return texts.filter((text) => calls[0]!.messages[0]!.content.includes(text));
  };
  const on = ["IN AN ON FOLDER", "IN NO FOLDER", "ALWAYS AS A STRING"];
  assert.deepEqual(await sent([book(["folder-off", 7])]), on, "a flag stored as a string counts too");
  assert.deepEqual(await sent([book()]), ["IN AN OFF FOLDER", ...on], "an older Engine lists no folders");
  assert.deepEqual(await sent([book("folder-off")]), ["IN AN OFF FOLDER", ...on], "a list that is not one is none");
});

test("a line in capitals in a premise or setting stays in its block, before the LORE block (#2637)", () => {
  const lore = [always("The bells are cast from moon-iron.")];
  const premise = withLore(
    [{ role: "user", content: "PREMISE\nTHE GLASS COURT\nA city of mirrors.\n\nPROTAGONIST\nMara." }],
    lore,
  );
  assert.equal(
    premise[0]!.content,
    `PREMISE\nTHE GLASS COURT\nA city of mirrors.\n\nLORE\n${LORE_INTRO}\nThe bells are cast from moon-iron.\n\nPROTAGONIST\nMara.`,
  );
  const world = { ...normalizeWorld(undefined), setting: "A drowned city.\nRULES OF MAGIC:\nBells bind the dead." };
  const context = withLore(
    [{ role: "system", content: storyContext({ world, player: normalizePlayer(undefined), units: [], memory: "" }) }],
    lore,
  );
  assert.match(context[0]!.content, /\nRULES OF MAGIC:\nBells bind the dead\.\n\nLORE\n.+\n.+\n\nPROTAGONIST\n/u);
});

test("a prompt with no WORLD block never reads the story's lorebooks (#2637)", async () => {
  const { deps, reads } = await loreSetup(["book-city"]);
  await generateJson(deps, request());
  assert.deepEqual(reads, [], "a prompt without WORLD, such as Messages, lists none");
  const next = await loreSetup(["book-city"]);
  await generateJson(next.deps, request({ messages: [{ role: "user", content: LORE_USER }] }));
  assert.deepEqual(next.reads, [["book-city"]]);
});

test("more than LOREBOOKS_MAX lorebooks keep the first ones, at setup and in Settings (#2637)", async () => {
  const ids = Array.from({ length: LOREBOOKS_MAX + 1 }, (_, index) => `book-${index}`);
  assert.deepEqual(LorebookIdsSchema.parse(ids), ids.slice(0, LOREBOOKS_MAX), "POST /runs and the Settings save");
  const t = await storyWorld({ runKey: "r-lore0101-aaaaaa" });
  const runs = routesOf(registerRunRoutes, t.deps, "r-lore0101-aaaaaa");
  assert.equal((await runs("POST", "/runs/:run/settings", { lorebookIds: ids })).status, 200);
  assert.deepEqual((await t.store.readDoc(worldId(t.runId), normalizeWorld))!.lorebookIds, ids.slice(0, LOREBOOKS_MAX));
});
