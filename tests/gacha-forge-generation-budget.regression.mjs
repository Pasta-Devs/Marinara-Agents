// Activated package routes observe the real SDK completion options with local controlled transport.
// Private-dispatch cases import an unchanged temporary payload with an added export only; they
// prove the shared boundary separately from route registration and Engine/provider enforcement.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { estimateTextTokens } from "../sources/forge-kit/shared-token-estimator.mjs";
import { createChatRuntime, chatRunId, chatUnitId, chatConnectionId } from "./fixtures/gacha-forge-chat-runtime.mjs";
import { keptTexts } from "./fixtures/kept-texts.mjs";

const answerFloor = 8192;
const normalBudget = answerFloor + 16000;
const model = "controlled-same-main-model";
const directory = await mkdtemp(join(tmpdir(), "forge-generation-budget-"));
const payload = join(directory, "server.mjs");
const source = await readFile(
  process.env.GACHA_CHAT_SERVER_UNDER_TEST || new URL("../packages/gacha-forge/server.mjs", import.meta.url),
  "utf8",
);
await writeFile(
  payload,
  source +
    "\nexport { dS as budgetDispatcher, $A as sexesMessages, forgeLegacyCharacterSummary as characterSummary, forgeComposeMemoryPrompt, forgeMemoryContext };\n",
);
const { budgetDispatcher, characterSummary, forgeComposeMemoryPrompt, forgeMemoryContext, sexesMessages } =
  await import(pathToFileURL(payload).href);
after(() => rm(directory, { recursive: true, force: true }));

async function routeFixture({ maxContext = 262144, maxOutputTokens = null } = {}) {
  const stored = new Map();
  const seed = (id, kind, data) => stored.set(id, { id, kind, packageId: "gacha-forge", revision: 1, data });
  seed("index", "index", {
    activeRunId: chatRunId,
    runs: [
      {
        runId: chatRunId,
        name: "Budget proof",
        scenario: "A lighthouse garden.",
        connectionId: chatConnectionId,
        protagonist: { name: "Mari" },
        images: { off: true },
        story: { choices: false, preforge: "off", dailyUnitMessages: 1 },
      },
    ],
  });
  seed(`${chatRunId}:session`, "session", {
    roster: { [chatUnitId]: { level: 20, bondFights: 100000, bondCurve: 2 } },
    wallet: { vigor: 100, funds: 10000, aether: 1000 },
    account: { level: 100, xp: 0 },
    progress: {},
    chatChannel: { name: "Lantern Line", blurb: "A saved lighthouse channel." },
  });
  seed(chatUnitId, "unit", { unitId: chatUnitId, kind: "character", name: "Arden", rarity: 5 });
  seed(`${chatRunId}:chat:arden`, "chat", {
    unitId: chatUnitId,
    name: "Arden",
    messages: [{ id: "prior", who: "unit", text: "A saved earlier message." }],
    sessions: [],
  });
  const oldPayload = process.env.GACHA_CHAT_SERVER_UNDER_TEST;
  process.env.GACHA_CHAT_SERVER_UNDER_TEST = payload;
  let f;
  try {
    f = await createChatRuntime({ stored });
  } finally {
    if (oldPayload === undefined) delete process.env.GACHA_CHAT_SERVER_UNDER_TEST;
    else process.env.GACHA_CHAT_SERVER_UNDER_TEST = oldPayload;
  }
  assert.equal(f.calls.length, 0, "Saved channel setup makes no unrelated model request");
  f.transport.maxContext = maxContext;
  f.transport.maxOutputTokens = maxOutputTokens;
  f.transport.completionOptions = [];
  f.transport.reply = () => "Arden: A patient reply from the lighthouse.";
  const fetchBefore = globalThis.fetch;
  const parameters = {
    reasoningEffort: "max",
    verbosity: "high",
    enabledParameters: { reasoningEffort: true, verbosity: true },
  };
  globalThis.fetch = (input, options) =>
    new URL(input).pathname === "/api/connections"
      ? Promise.resolve(
          Response.json([
            { id: chatConnectionId, provider: "custom", model, maxContext, defaultParameters: parameters },
          ]),
        )
      : fetchBefore(input, options);
  let tail = Promise.resolve();
  f.persistence.transaction = (work) => {
    const pending = tail.then(async () => {
      const before = structuredClone(f.docs);
      try {
        return await work({ documents: f.persistence.documents });
      } catch (error) {
        f.docs.clear();
        for (const entry of before) f.docs.set(...entry);
        throw error;
      }
    });
    tail = pending.catch(() => {});
    return pending;
  };
  const due = () => f.post("/chat/proactive/due", { timeZone: "UTC" });
  const makeDue = () => {
    const state = f.session().proactiveMessages;
    state.days[new Date().toISOString().slice(0, 10)].nextAt = Date.now() - 1;
    state.lastSeenAt = Date.now();
  };
  const assertSelected = (requests, effort = parameters.reasoningEffort) => {
    assert.ok(requests.length);
    for (const request of requests) {
      assert.equal(request.maxTokens, normalBudget, "8192 answer tokens plus the existing16000 reasoning reserve");
      assert.equal(request.reasoningEffort, effort);
      assert.equal(request.verbosity, "high");
    }
    assert.ok(f.resolved.every((request) => request.connectionId === chatConnectionId));
    assert.ok(f.calls.every((call) => call.body.model === model));
  };
  return { ...f, parameters, due, makeDue, assertSelected };
}

async function dispatch({
  options = { maxTokens: 16700 },
  omitted = false,
  maxContext = 262144,
  maxOutputTokens = null,
  starved = false,
  refused = "",
  messages = [{ role: "user", content: "A short controlled request." }],
  trimmable = [],
} = {}) {
  const calls = [];
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json([
      {
        id: chatConnectionId,
        provider: "custom",
        model,
        maxContext,
        defaultParameters: { reasoningEffort: "max", verbosity: "high" },
      },
    ]);
  const runtime = {
    logger: { warn() {}, info() {}, debug() {} },
    languageModels: {
      async resolveForRequest(request) {
        assert.equal(request.connectionId, chatConnectionId);
        return {
          connectionId: chatConnectionId,
          model,
          maxContext,
          maxOutputTokens,
          async chatComplete(messages, requestOptions) {
            calls.push({ messages, options: requestOptions });
            if (starved && calls.length === 1)
              return {
                content: "",
                finishReason: "length",
                usage: {
                  completionTokens: requestOptions.maxTokens,
                  completionReasoningTokens: requestOptions.maxTokens,
                },
              };
            return { content: refused && calls.length === 1 ? refused : "Accepted.", finishReason: "stop" };
          },
        };
      },
    },
  };
  try {
    const result = await budgetDispatcher({
      runtime,
      runId: "private-budget-proof",
      connectionId: chatConnectionId,
      messages,
      trimmable,
      ...(omitted ? {} : { options }),
      parse: (value) =>
        value === refused ? { error: "invalid-shape", why: `${"a named problem, ".repeat(40)}WHY-END` } : { value },
      label: "private-budget-boundary",
    });
    return { result, calls };
  } finally {
    globalThis.fetch = fetchBefore;
  }
}

test("actual normal character replies reserve8192 answer tokens and preserve model/reasoning", async () => {
  const f = await routeFixture();
  try {
    const reply = await f.post("/chat/send", { text: "How is the lighthouse?" });
    assert.equal(reply.body.ok, true, JSON.stringify(reply));
    assert.equal(f.transport.completionOptions.length, 1);
    f.assertSelected(f.transport.completionOptions);
    assert.match(JSON.stringify(f.calls.at(-1).body), /KNOWLEDGE BOUNDARY: a character knows only what they saw/u);
  } finally {
    await f.close();
  }
});

test("actual proactive character messages share the full answer budget", async () => {
  const f = await routeFixture();
  try {
    assert.equal((await f.due()).body.status, "scheduled");
    f.makeDue();
    const reply = await f.due();
    assert.equal(reply.body.status, "sent", JSON.stringify(reply));
    assert.equal(f.transport.completionOptions.length, 1);
    f.assertSelected(f.transport.completionOptions);
  } finally {
    await f.close();
  }
});

test("actual automatic and explicit message retries retain the budget and current reasoning setting", async () => {
  const f = await routeFixture();
  try {
    f.transport.reply = () => "";
    assert.equal((await f.post("/chat/send", { text: "Please answer this." })).body.ok, false);
    assert.equal(f.transport.completionOptions.length, 2, "Existing bounded empty-response repair");
    f.assertSelected(f.transport.completionOptions);
    assert.deepEqual(
      f.transport.completionOptions.map((request) => request.temperature),
      [0.95, 0.35],
    );
    f.parameters.reasoningEffort = "high";
    f.transport.reply = () => "Arden: I heard you.";
    assert.equal((await f.post("/chat/send", { retry: true })).body.ok, true);
    assert.equal(f.transport.completionOptions.length, 3);
    f.assertSelected(f.transport.completionOptions.slice(2), "high");
  } finally {
    await f.close();
  }
});

for (const [name, options] of [
  ["omitted", undefined],
  ["empty", {}],
  ["zero", { maxTokens: 0 }],
  ["legacy4096", { maxTokens: 4096 }],
]) {
  test(`private shared dispatcher supplies an explicit safe budget for ${name} options`, async () => {
    const f = await dispatch({ options, omitted: name === "omitted" });
    assert.equal(f.result.ok, true);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].options.maxTokens, normalBudget);
    assert.equal(f.calls[0].options.reasoningEffort, "max");
  });
}

test("private dispatcher keeps the total8192 minimum when context cannot fit all reasoning headroom", async () => {
  const f = await dispatch({ maxContext: 10000 });
  assert.equal(f.result.ok, true);
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0].options.maxTokens >= answerFloor);
  assert.ok(f.calls[0].options.maxTokens <= 10000 - 512);
});

for (const [name, limits, field, expected] of [
  ["context", { maxContext: 8191 }, "availableContextTokens", null],
  ["configured output override", { maxOutputTokens: 4096 }, "configuredMaxOutputTokens", 4096],
]) {
  test(`private dispatcher explains an insufficient ${name} capacity before any SDK completion`, async () => {
    const f = await dispatch(limits);
    assert.equal(f.result.ok, false);
    assert.equal(f.result.error, "generation-output-capacity");
    const detail = JSON.parse(f.result.detail);
    assert.equal(detail.minimumOutputTokens, answerFloor);
    if (expected === null) assert.ok(detail[field] < answerFloor);
    else assert.equal(detail[field], expected);
    assert.equal(f.calls.length, 0);
  });
}

test("private reasoning-starved retry expands rather than lowering the answer budget", async () => {
  const f = await dispatch({ starved: true });
  assert.equal(f.result.ok, true);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].options.maxTokens, normalBudget);
  assert.ok(f.calls[1].options.maxTokens > f.calls[0].options.maxTokens);
  assert.ok(f.calls.every((call) => call.options.reasoningEffort === "max"));
});

for (const proactive of [false, true]) {
  test(`actual ${proactive ? "proactive" : "normal"} message capacity failure never calls the provider`, async () => {
    const f = await routeFixture({ maxContext: 8191 });
    try {
      let reply;
      if (proactive) {
        assert.equal((await f.due()).body.status, "scheduled");
        f.makeDue();
        reply = await f.due();
      } else reply = await f.post("/chat/send", { text: "A short question." });
      assert.equal(reply.body.ok, false);
      assert.equal(reply.body.error, "generation-failed");
      assert.equal(reply.body.detail, "generation-output-capacity");
      assert.equal(reply.body.capacity.minimumOutputTokens, answerFloor);
      assert.equal(f.calls.length, 0);
    } finally {
      await f.close();
    }
  });
}

test("a repair turn shows the whole failed reply and the whole problem (#3146)", async () => {
  const refused = `REPLY-START ${"a line of the reply ".repeat(600)}REPLY-END`;
  const wide = await dispatch({ refused });
  assert.equal(wide.result.value, "Accepted.");
  assert.deepEqual(
    wide.calls[1].messages.map(({ role }) => role),
    ["user", "assistant", "user"],
  );
  assert.equal(wide.calls[1].messages[1].content, refused);
  assert.match(wide.calls[1].messages[2].content, /did not match the required format[\s\S]*WHY-END\. Fix THAT/u);
  // With no room for the reply beside a new one, the correction alone is sent: the retry never fails for its size.
  const small = await dispatch({ refused, maxContext: 10000 });
  assert.equal(small.result.value, "Accepted.");
  assert.deepEqual(
    small.calls[1].messages.map(({ role }) => role),
    ["user", "user"],
  );
  assert.match(small.calls[1].messages[1].content, /WHY-END\. Fix THAT/u);
  assert.ok(small.calls[1].options.maxTokens >= answerFloor);
  // The story memory can know a smaller window than the connection does.
  const remembered = await dispatch({ refused, messages: remembering(10000, "A request.") });
  assert.equal(remembered.result.value, "Accepted.", remembered.result.detail);
  assert.deepEqual(
    remembered.calls[1].messages.map(({ role }) => role),
    ["user", "user"],
  );
});

/** A prompt with a story memory read for a window of `maxContext`. */
function remembering(maxContext, content) {
  const memory = forgeMemoryContext(
    { overview: "The lamp is lit.", maxContext },
    { renderMemory: ({ overview }) => overview },
  );
  return forgeComposeMemoryPrompt((story) => [{ role: "user", content: `${story}\n\n${content}` }], [memory]);
}

test("character texts leave the reply its room in the story memory's smaller window, repeated ones too (#3146)", async () => {
  const [one, two] = ["DESCRIPTION-START ", "PERSONALITY-START "].map((mark) => mark + "keeps the lamp ".repeat(1500));
  for (const [first, second] of [
    [one, two],
    [one, one],
  ]) {
    const { result, calls } = await dispatch({
      maxContext: 20000,
      messages: remembering(15000, `Who: ${first}\nHow: ${second}\nRULES`),
      trimmable: [first, second],
    });
    assert.equal(result.value, "Accepted.", result.detail);
    assert.ok(calls[0].options.maxTokens >= answerFloor);
    const [, who, how] = calls[0].messages[0].content.match(/^The lamp is lit\.\n\nWho: (.+)\nHow: (.+)\nRULES$/u);
    assert.ok(first.startsWith(who) && second.startsWith(how) && who.length === how.length && who.length > 10000);
  }
  // One that also stands where nobody named it may be an instruction there: it stays, and the request does not fit.
  const refused = await dispatch({
    maxContext: 15000,
    messages: [{ role: "user", content: `${one}\n${one}` }],
    trimmable: [one],
  });
  assert.equal(refused.result.error, "generation-output-capacity");
});

// Chapter 1, played up to its third scene: about 9000 characters of story.
const scenes = [0, 1, 2].map(
  (scene) => `SCENE-${scene} ${"The keeper spoke of tides. ".repeat(110)}SCENE-${scene}-END`,
);
function firstChapter(f) {
  const nodes = ["story", "story", "story", "story"].map((type, index) => ({
    index: index + 1,
    type,
    title: `Node ${index + 1}`,
    goal: "Continue.",
  }));
  const seed = (id, kind, data) => f.docs.set(id, { id, kind, packageId: "gacha-forge", name: id, revision: 1, data });
  seed(`${chatRunId}:chapter:1`, "chapter-plan", { chapter: 1, title: "The First Lamp", nodes });
  for (const [storyIndex, text] of scenes.entries())
    seed(`${chatRunId}:beat:1:${storyIndex}`, "beat", {
      chapter: 1,
      storyIndex,
      segments: [{ speaker: "Arden", text }],
    });
  f.session().progress = { 1: { normal: 3 } };
}

for (const proactive of [false, true]) {
  const label = proactive ? "an unprompted message" : "a chat reply";
  const answer = async (f) => {
    if (!proactive) return f.post("/chat/send", { text: "Do you remember the lamp?" });
    assert.equal((await f.due()).body.status, "scheduled");
    f.makeDue();
    return f.due();
  };
  // A connection with no Context size has no story memory: a message carries the story itself.
  test(`${label} without a Context size remembers the whole story, or its newest part in a small window (#3146)`, async () => {
    for (const [maxContext, first] of [
      [0, 0],
      [262144, 0],
      [11500, 1],
    ]) {
      const f = await routeFixture({ maxContext: null });
      f.transport.maxContext = maxContext;
      try {
        firstChapter(f);
        const reply = await answer(f);
        assert.equal(reply.body.ok, true, JSON.stringify(reply));
        const [system] = f.calls.at(-1).body.messages;
        for (const [index, scene] of scenes.entries())
          assert.equal(system.content.includes(scene), index >= first, `${maxContext}: scene ${index}`);
        assert.match(system.content, /^You are Arden\. You are writing to the player/u);
        assert.match(system.content, /HARD RULE: write ONLY your own message/u);
        assert.match(system.content, /HARD RULE: never narrate the story or tell it back/u);
        assert.ok(f.transport.completionOptions.at(-1).maxTokens >= answerFloor);
      } finally {
        await f.close();
      }
    }
  });
}

const longUnit = (name) => ({
  kind: "character",
  rarity: 5,
  name,
  description: `DESCRIPTION-START ${"keeps the lamp ".repeat(60)}DESCRIPTION-END`,
  personality: `PERSONALITY-START ${"patient ".repeat(60)}PERSONALITY-END`,
  appearance: `APPEARANCE-START ${"grey coat ".repeat(80)}APPEARANCE-END`,
  outfitLine: `wearing ${"a long travelling coat ".repeat(20)}OUTFIT-END`,
});

test("character summaries and the sexes call read each character whole (#3146)", () => {
  const unit = longUnit("Arden");
  const summary = characterSummary([unit], true);
  for (const text of [unit.description, unit.personality, unit.outfitLine.slice("wearing ".length)])
    assert.ok(summary.includes(text), text.slice(0, 20));
  const [, asked] = sexesMessages([unit]);
  for (const field of ["description", "personality", "appearance"])
    assert.ok(asked.content.includes(unit[field]), field);
});

test("a window too small for every character asks for the sexes of half of them (#3146)", async () => {
  const f = await routeFixture({ maxContext: 20000 });
  try {
    firstChapter(f);
    const names = Array.from({ length: 24 }, (_, index) => `Keeper ${index}`);
    for (const [index, name] of names.entries()) {
      const id = `${chatRunId}:unit:keeper-${index}`;
      f.docs.set(id, { id, kind: "unit", packageId: "gacha-forge", name: id, revision: 1, data: longUnit(name) });
    }
    f.docs.get(chatUnitId).data.identitySex = "male";
    f.transport.reply = (body) => {
      const count = body.messages[1]?.content.match(/^\d+\. Keeper/gmu)?.length ?? 0;
      return /answer their sex/u.test(body.messages[0].content)
        ? JSON.stringify({ sexes: Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, "female"])) })
        : JSON.stringify({ places: [], segments: [{ speaker: "Arden", text: "A line." }] });
    };
    await f.post("/beat", { chapter: 1, storyIndex: 3 });
    const [asked] = f.calls.filter((call) => /answer their sex/u.test(call.body.messages[0].content));
    assert.ok(asked, "the sexes were asked for");
    const known = [...f.docs.values()].filter((doc) => doc.data?.identitySex === "female").length;
    assert.equal(known, 12);
  } finally {
    await f.close();
  }
});

// Every call whose world or character text goes whole, asked for on a large, an unknown and a tight window.
const worldText = `WORLD-START ${"The sea took the lower town. ".repeat(900)}WORLD-END`;
const about = {
  description: `DESCRIPTION-START ${"keeps the lamp ".repeat(900)}DESCRIPTION-END`,
  personality: `PERSONALITY-START ${"patient ".repeat(1200)}PERSONALITY-END`,
};
const appearance = `APPEARANCE-START ${"grey coat ".repeat(900)}APPEARANCE-END`;
const outfit = `OUTFIT-START ${"a long travelling coat ".repeat(400)}OUTFIT-END`;
const known = { ...about, identitySex: "male" };
const plan = (f, nodes = 4) => {
  const id = `${chatRunId}:chapter:1`;
  const story = { type: "story", title: "The lamp", goal: "Continue.", guide: "Arden lights the lamp." };
  const data = { chapter: 1, title: "The First Lamp", premise: "Arden waits.", nodes: Array(nodes).fill(story) };
  f.docs.set(id, { id, kind: "chapter-plan", packageId: "gacha-forge", name: id, revision: 1, data });
};
for (const [name, { world = {}, unit = {}, seed = () => {}, path, body = {}, prompt, texts }] of Object.entries({
  "a Formation kit": {
    world: { scenario: worldText },
    path: "/combat-mode/switch",
    body: { targetMode: "formation", confirmed: true },
    prompt: /Current authored card canon:/u,
    texts: [worldText],
  },
  "the combat voice lines": {
    world: { scenario: worldText, audio: { combatVoices: true, otherVoices: true } },
    path: "/combat-voices/prepare",
    body: { characterId: chatUnitId, voiceIdentity: "proof" },
    prompt: /^Character: Arden\n[\s\S]*\nWorld: /mu,
    texts: [worldText],
  },
  "the sex of the one character left": {
    unit: { ...about, appearance },
    seed: plan,
    path: "/beat",
    body: { chapter: 1, storyIndex: 0 },
    prompt: /answer their sex/u,
    texts: [about.description, about.personality, appearance],
  },
  "a chapter plan": {
    unit: known,
    path: "/chapter-plan",
    body: { chapter: 1 },
    prompt: /Plan chapter 1 of the scenario/u,
    texts: [about.description, about.personality],
  },
  "a story scene": {
    unit: { ...known, outfitLine: `wearing ${outfit}` },
    seed: plan,
    path: "/beat",
    body: { chapter: 1, storyIndex: 0 },
    prompt: /You are the narrator of a gacha/u,
    texts: [about.description, about.personality, outfit],
  },
  "a Character Story plan": {
    unit: known,
    path: "/bond-chapter/plan",
    body: { part: 1 },
    prompt: /planning a BOND CHAPTER/u,
    texts: [about.description, about.personality],
  },
  "a banner's key art line": {
    world: { images: { connectionId: "no-such-images" } },
    unit: known,
    seed: (f) => {
      const id = `${chatRunId}:banner:char:f1`;
      const data = { title: "Lantern Night", fiveId: chatUnitId };
      f.docs.set(id, { id, kind: "banner", packageId: "gacha-forge", name: id, revision: 1, data });
    },
    path: "/banner-art",
    body: { banner: "char-featured" },
    prompt: /key art shows/u,
    texts: [about.personality],
  },
})) {
  test(`${name}: a window too small for the whole text gets less of it, and every instruction (#3146)`, async (t) => {
    t.mock.method(Math, "random", () => 0.5);
    const sent = async (maxContext) => {
      const f = await routeFixture({ maxContext: maxContext || null });
      f.transport.maxContext = maxContext;
      try {
        Object.assign(f.docs.get("index").data.runs[0], world);
        Object.assign(f.docs.get(chatUnitId).data, unit);
        seed(f);
        const answer = await f.post(path, body);
        const text = ({ body: { messages } }) => messages.map(({ content }) => content).join("\n\n");
        for (let turn = 0; turn < 200 && !f.calls.some((call) => prompt.test(text(call))); turn += 1)
          await new Promise((resolve) => setTimeout(resolve, 5));
        const index = f.calls.findIndex((call) => prompt.test(text(call)));
        assert.ok(index >= 0, `the prompt was sent: ${JSON.stringify(answer.body)}`);
        assert.ok(f.transport.completionOptions[index].maxTokens >= answerFloor);
        return text(f.calls[index]);
      } finally {
        await f.close();
      }
    };
    const whole = await sent(262144);
    assert.equal(await sent(0), whole, "whole too where no window is known");
    const rules = estimateTextTokens(texts.reduce((rest, text) => rest.replace(text, ""), whole));
    // Room for the rules, the reply, the margin and about 1000 tokens of the texts.
    const small = await sent(rules + answerFloor + 512 + 1000);
    for (const kept of keptTexts(whole, small, texts))
      assert.ok(kept.length > 800 && kept.length < 4100, `${kept.slice(0, 12)}: ${kept.length} characters`);
  });
}
