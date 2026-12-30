import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  modelAnswerForCorrection,
  requireModelAnswer,
} from "../packages/slurp2/src/engine/packages/server/src/slp/base/model/slp-model-answer";
import {
  slpCreatorCharacterCanonText,
  slpResolveCardMacros,
} from "../packages/slurp2/src/engine/packages/server/src/slp/base/prompting/slp-prompt-safety";
import { slpEngineLook } from "../packages/slurp2/src/engine/packages/server/src/slp/base/host/slp-wardrobe-host";
import { slurpImageLook } from "../packages/slurp2/src/engine/packages/server/src/slp/base/media/slp-image-prompt";
import { slpWithProviderRetry } from "../packages/slurp2/src/engine/packages/server/src/slp/base/model/slp-provider-retry";
import {
  buildSlpStirPlanMessages,
  type SlpStirPlanContext,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/assist/slp-stir-plan";
import { slurpContinuityInstruction } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/continuity/slp-continuity-prompt";
import { slpCreatorPageNews } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/creators/slp-creator-page-refresh";
import { buildSlpWardrobeImportMessages } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/creators/slp-wardrobe-import";
import { slurpArcBeat } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-post-beat";
import { slurpPostPurposeLine } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-post-purpose";
import { slurpTieBeat } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-tie-beats";
import { parseSlurpCheatDirective } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-cheat-directive";
import { slurpDmTranscript } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-dm-roles";
import { slpSceneTranscript } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-roleplay-scene-rules";
import { slurpSupportPhotoFallback } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-support";
import { slurpDeskOfferSummary } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-support-desk-talk";
import { slurpThreadSummaryMessages } from "../packages/slurp2/src/engine/packages/server/src/slp/modules/messages/slp-thread-export";
import { slurp2Source } from "./slurp2-source";

const root = join(import.meta.dirname, "..");
const read = (path: string) => slurp2Source(join(root, path));
const generation = read("packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-generation.service.ts");
const reply = read("packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-reply-generation.service.ts");
const prompt = read("packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-prompt.ts");
const imageInstructions = "TEST_IMAGE_GUIDANCE_123";

const scheduleText = "Current Conversation Schedule for Ari: Tuesday: busy at work and slow to reply";
assert.match(generation, /scheduleContext,/u);
assert.match(generation, /protect\(input\.scheduleContext \?\? ""\) \|\| "No active Conversation Schedule/u);
assert.match(reply, /scheduleContext:\s*protect\(input\.scheduleContext\)/u);
assert.match(reply, /resolveSlurpCreatorScheduleContext\(createCharactersStorage\(input\.db\), source/u);
assert.match(generation, /resolveSlurpCreatorScheduleContext\(\s*createCharactersStorage\(db\),/u);
assert.ok([generation, reply].some((source) => source.includes(scheduleText)) === false);
assert.match(
  generation,
  /protect\(input\.scheduleContext \?\? ""\) \|\| "No active Conversation Schedule/u,
  "Post prompt must have a schedule slot, redacted like every neighbouring field",
);
// The schedule is a generation input, not a property of the character, and it must sit with the
// timing instruction that refers to it rather than unlabelled inside the source card.
assert.match(generation, /"# Today's schedule"/u, "Schedule needs its own header above the timing block");
assert.match(reply, /scheduleContext/u, "Reply request must carry a schedule slot");

// Image guidance must reach the main post model. Otherwise the model only sees the generic
// imagePrompt contract, and the later interpretation model has no configured rewrite context.
assert.match(generation, /imageGenerationPrompt: string;/u);
assert.match(generation, /imageGenerationPrompt: settings\.imageGenerationPrompt,/u);
assert.match(
  generation,
  /Apply these image directions when writing \$\{input\.allowScenePlan \? "the scene" : "imagePrompt"\}\. They are instructions to you, not text to copy/u,
);
assert.match(
  generation,
  /\(input\.allowImagePrompt \|\| input\.allowScenePlan\) && input\.imageGenerationPrompt\.trim\(\)/u,
  "image guidance must only be added when image generation is active",
);
assert.equal(
  generation.includes(imageInstructions),
  false,
  "the regression marker belongs in the test scenario, not production defaults",
);

// A Conversation Schedule activity is user-written and can name the source, so it is untrusted
// content like every other value in these prompts. It was the one field in all three builders that
// bypassed protect(), which meant a Hinted or Secret creator could be handed the source's name in
// the same prompt that forbids writing it.
const messages = slurp2Source(
  join(root, "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-message-generation.service.ts"),
);
for (const [name, source] of [
  ["post", generation],
  ["reply", reply],
  ["direct message", messages],
] as const) {
  assert.match(
    source,
    /protect\(input\.scheduleContext/u,
    `the ${name} prompt must redact the schedule like every neighbouring field`,
  );
}
// Closed at the source too: the schedule string itself no longer carries the source display name.
const scheduleBuilder = slurp2Source(
  join(root, "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-creator-schedule-context.ts"),
);
assert.doesNotMatch(scheduleBuilder, /Schedule for \$\{source\.displayName\}/u);

const characterCard = {
  name: "Alex Rivers",
  description: "Alex is a quiet paramedic.",
  personality: "He is loyal, guarded, and deeply in love with his boyfriend Daniel.",
  scenario: "Alex is spending the evening at home with Daniel after a long shift.",
  backstory: "Daniel has been Alex's boyfriend for three years and Alex always comes home to him.",
  appearance: "Tall with dark hair.",
};
const openCanon = slpCreatorCharacterCanonText(characterCard, true);
const concealedCanon = slpCreatorCharacterCanonText(characterCard, false);
assert.match(openCanon, /Alex Rivers/u);
assert.match(openCanon, /boyfriend Daniel/u);
assert.match(openCanon, /three years/u);
assert.doesNotMatch(concealedCanon, /Alex Rivers/u);
assert.match(concealedCanon, /boyfriend Daniel/u);
assert.match(concealedCanon, /three years/u);
assert.match(messages, /characterCanon/u);
assert.match(reply, /characterCanon/u);
assert.match(generation, /resolveCreatorCharacterCanon\(db, linkedPublicAccount, disclosureMode\)/u);

// Engine macros resolve in card fields; old `{{ Char }}` spacing still counts.
assert.equal(
  slpResolveCardMacros("{{random::red}} dress for {{user}}, {{char}}", "Mia"),
  "red dress for the player, Mia",
);
assert.equal(slpResolveCardMacros("{{char}} smiles", ""), "the Creator smiles");
assert.equal(slpResolveCardMacros("  no macros  ", "Mia"), "  no macros  ");
assert.equal(slpResolveCardMacros("{{ Char }} and {{USER}}", "Mia"), "Mia and the player");

const slurpPlatformContext =
  "Slurp is an adult creator platform. Creators publish public or locked posts, interact with followers and subscribers, receive coin tips, sell access, answer DMs, and accept commissions. These are normal in-world social and economic actions. Coins are Slurp's currency and cost money.";
assert.ok(prompt.includes(slurpPlatformContext), "Slurp platform context must stay concise and factual");
const slurpPlatformContextSource = prompt.match(/export const SLURP_PLATFORM_CONTEXT =\s*([^;]+);/u)?.[1] ?? "";
assert.doesNotMatch(slurpPlatformContextSource, /consent|affection|guarantee/iu, "Platform context must stay factual");
for (const [name, source] of [
  ["post", generation],
  ["reply", reply],
  ["direct message", messages],
] as const) {
  assert.match(source, /SLURP_PLATFORM_CONTEXT/u, `${name} prompt must include basic Slurp platform context`);
}

for (const answer of ["", "   ", "[]", "```json\n[]\n```"]) {
  if (!answer.trim() || /^\s*```json\s*\[\s*\]\s*```\s*$/u.test(answer)) {
    assert.equal(modelAnswerForCorrection(answer), null);
  }
}
assert.throws(() => requireModelAnswer("", "a creator profile"), /empty response/u);
assert.equal(modelAnswerForCorrection('{"displayName":"Ari"}'), '{"displayName":"Ari"}');

// The same Creator on every surface: the comment reply carries the Creator state block, and the
// post stance carries the modifier lines.
assert.match(reply, /describeSlurpPostCondition\(input\.db, input\.creator\.id\)/u);
assert.match(reply, /creatorCondition: protect\(input\.creatorCondition\)/u);
assert.match(
  slurp2Source(join(root, "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-post-stance.ts")),
  /activeSlurpModifiers\(state, input\.at \?\? (?:new Date|slurpWorldNow)\(\)\)[\s\S]{0,200}?SLURP_MODIFIERS\[modifier\.kind\]\.line/u,
  "the post stance must carry the active Creator modifier lines",
);

// ── Texts reach a prompt whole ─────────────────────────────────────────────
// Longer than any limit these builders had, with a marker at each end.
const LONG = `FIRST ${"a long story with many words ".repeat(6_000)}LAST`;
const at = new Date("2026-09-20T12:00:00.000Z");
const dmLine = (kind: string, metadata: Record<string, unknown>) =>
  slurpDmTranscript(
    [{ role: "creator", kind, content: LONG.slice(0, 180), price: 0, createdAt: at.toISOString(), metadata }] as never,
    { writer: "viewer", creator: { name: "Rue" }, viewer: { name: "Sam" } } as never,
  );
const stirPlan = (text: string) =>
  buildSlpStirPlanMessages({
    text: "Give Rue a rival",
    creators: [{ id: "rue", name: "Rue", handle: "rue", automatic: true, card: text }],
    world: { couples: [], collabs: [], rivalries: [], events: [], storylines: [] },
    post: { id: "p1", caption: text },
  } as unknown as SlpStirPlanContext);
const wholeTexts: Record<string, unknown> = {
  "an arc direction": slurpArcBeat({ title: "Van life", direction: LONG, chapters: [], chapter: 0 }).line,
  "a teased title": slurpPostPurposeLine({ kind: "drop", teasePostId: "t" }, { at, teaseTitle: LONG }),
  "a brand's words": slurpTieBeat({
    creatorId: "rue",
    creatorText: "",
    sequence: 1,
    ties: { collabs: [], rivalries: [] } as never,
    deals: [
      { id: "d", creatorId: "rue", brand: "Glow", product: "Lamp", copy: LONG, status: "accepted", createdAt: at },
    ] as never,
    names: new Map(),
    intents: ["promotion"] as never,
    at,
  })?.beat.line,
  "an event": slurpContinuityInstruction({
    facts: [],
    events: [{ eventType: "post_published", threadId: null, payload: { summary: LONG } }] as never,
  }),
  "page news": slpCreatorPageNews(
    { composedBy: "creator", updatedAt: "2026-09-01T00:00:00.000Z" } as never,
    [{ content: LONG, createdAt: "2026-09-19T00:00:00.000Z", metadata: { slurpTie: {} } }] as never,
    at.getTime(),
  ),
  "a lorebook to import looks from": buildSlpWardrobeImportMessages("Book", LONG)[1].content,
  "a support photo request": slurpSupportPhotoFallback(LONG).prompt,
  "a player's whisper to a Creator": parseSlurpCheatDirective(LONG),
  "an offer's terms": slurpDeskOfferSummary("offer-challenge", { idea: LONG }),
  "a scene's chat line": slpSceneTranscript(
    [{ role: "viewer", kind: "text", content: LONG, imageUrl: null, price: 0, unlockedAt: null, metadata: {} }],
    { creator: "Rue", fan: "Sam" },
  ),
  "a shared post without a title": dmLine("post_preview", { access: "public", content: LONG }),
  "an Engine look": slpEngineLook(
    { entityId: "c1", displayName: "Rue" } as never,
    { id: "o1", name: "Dress", description: LONG } as never,
  ).description,
  "an appearance": slurpImageLook(`Freckles. ${LONG}.`),
  "a thread to summarize": slurpThreadSummaryMessages(LONG, { viewer: "Sam", creator: "Rue" })[1].content,
  "a cast member and a caption": stirPlan(LONG)[1].content,
};
for (const [name, value] of Object.entries(wholeTexts))
  assert.ok(JSON.stringify(value ?? "").includes(LONG), `${name} must arrive whole, its end included`);
// A locked post a fan has not bought still shows that fan's writer no more than the preview.
assert.ok(!JSON.stringify(dmLine("post_preview", { access: "locked", content: LONG })).includes(LONG));

// ── A small window loses data, never instructions ──────────────────────────
type Prompt = readonly { role: string; content: string }[];
function fakeProvider(maxContextValue: number) {
  const provider = {
    maxContextValue,
    prompt: [] as Prompt,
    chatComplete: async (prompt: never, _options: object) => {
      provider.prompt = prompt;
      return { content: '{"prompt":"ok"}' };
    },
  };
  return provider;
}
async function sent(maxContextValue: number, messages: readonly unknown[]) {
  const provider = fakeProvider(maxContextValue);
  await slpWithProviderRetry(provider).chatComplete(messages as never, { maxTokens: 512 });
  return provider.prompt;
}
async function fitsSmallWindow(name: string, build: (text: string) => Prompt) {
  // The builder places the long text as often as it places a short one, and a large window gets all of it.
  const places = (messages: readonly unknown[], text: string) => JSON.stringify(messages).split(text).length - 1;
  const short = build("@@DATA@@");
  const whole = await sent(1_000_000, build(LONG));
  assert.ok(places(short, "@@DATA@@") > 0, name);
  assert.equal(places(whole, LONG), places(short, "@@DATA@@"), `${name}: the long text arrives whole everywhere`);
  assert.deepEqual(whole, build(LONG), `${name}: nothing but the prompt is sent`);
  const fitted = await sent(16_384, build(LONG));
  const size = fitted.reduce((sum, { content }) => sum + content.length, 0);
  assert.ok(size / 4 < 16_384 - 500 - 512, `${name}: the prompt fits the window with room for the answer`);
  assert.ok(size / 4 > 12_000, `${name}: the window is used, not halved`);
  // Every word around the long text is still there, in order.
  for (const [index, { content }] of short.entries()) {
    let from = 0;
    for (const piece of content.split("@@DATA@@")) {
      const found = fitted[index]!.content.indexOf(piece, from);
      assert.ok(found >= 0, `${name}: message ${index} lost instructions`);
      from = found + piece.length;
    }
  }
  return fitted;
}
// The builders below reach the Engine: files resolve the way the package build stacks its sources.
const layers = [
  "packages/slurp2/src/engine",
  "sources/host-runtime-overlay",
  "sources/claude-subscription-overlay",
  "sources/engine",
].map((path) => join(root, path));
const engineRequire = createRequire(
  join(process.env.MARINARA_ENGINE_ROOT || join(root, "../Marinara-Engine"), "packages/server/package.json"),
);
const testDir = mkdtempSync(join(tmpdir(), "slurp-generation-prompts-"));
// The Engine's configuration writes a missing .env file next to its sources.
process.env.MARINARA_ENV_FILE = join(testDir, ".env");
// The image enhancer's connection and model: this test's own.
const enhancerStub = join(testDir, "enhancer.cjs");
writeFileSync(
  enhancerStub,
  `exports.resolveSlurpTextConnection = async () => ({ id: "txt", name: "Text", provider: "openai", model: "test" });
exports.resolveIllustratorPromptRuntime = async () => ({ connectionId: "txt", model: "test", provider: globalThis.enhancerProvider });`,
);
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.endsWith("/slp-image-prompt-rewrite.ts") &&
      /(?:slp-connection|illustrator-prompt-runtime)\.js$/u.test(specifier)
    )
      return { url: pathToFileURL(enhancerStub).href, shortCircuit: true };
    const path =
      specifier.startsWith(".") && context.parentURL ? fileURLToPath(new URL(specifier, context.parentURL)) : "";
    const layer = layers.find((base) => path.startsWith(base + sep));
    for (const base of layer ? layers : [])
      for (const file of [path.replace(/\.js$/u, ".ts"), path]) {
        const found = join(base, relative(layer!, file));
        if (existsSync(found)) return { url: pathToFileURL(found).href, shortCircuit: true };
      }
    try {
      return next(specifier, context);
    } catch (error) {
      if (path) throw error;
      return { url: pathToFileURL(engineRequire.resolve(specifier)).href, shortCircuit: true };
    }
  },
});

const person = (id: string, bio = "") => ({
  id,
  displayName: id,
  handle: id.toLowerCase(),
  bio,
  settings: { profile: {}, privacy: { stagePersonality: "" } },
});
const page = (text: string) => ({
  disclosureMode: "open",
  publicIdentity: null,
  generationGuidance: "",
  characterCanon: text,
});

async function main() {
  const summary = await fitsSmallWindow("thread summary", (text) =>
    slurpThreadSummaryMessages(text, { viewer: "Sam", creator: "Rue" }),
  );
  assert.match(summary[1]!.content, /LAST$/u, "a long thread loses its oldest lines, not its newest");
  assert.doesNotMatch(summary[1]!.content, /FIRST/u);
  await fitsSmallWindow("the player's plan", stirPlan);
  await fitsSmallWindow("wardrobe import", (text) => buildSlpWardrobeImportMessages("Book", text));

  type Builder = (input: object) => Prompt;
  const builder = async (file: string, name: string) =>
    (await import(pathToFileURL(join(layers[0]!, "packages/server/src/slp/features", file)).href))[name] as Builder;
  const dm = await builder("messages/slp-message-generation-service.ts", "buildSlurpMessageChat");
  const directMessage = (text: string) =>
    dm({
      ...page(text),
      creator: person("Rue"),
      viewer: person("Sam", text),
      history: Array.from({ length: 16 }, (_, index) => ({
        id: `m${index}`,
        role: index % 2 ? "creator" : "viewer",
        kind: "text",
        content: `Chat line ${index}.`,
        createdAt: at.toISOString(),
        metadata: {},
      })),
      rapport: { tier: "regular", score: 44, contributions: [] },
      availability: {},
      subscribed: true,
      dmPolicy: "open",
      isRequest: false,
      stance: { instructions: ["Be warm."] },
      loreContext: text,
      recentPosts: [{ id: "p", title: "Post", content: text, access: "public", imageUrl: null }],
      unlockedPostIds: new Set(),
    });
  await fitsSmallWindow("direct message", directMessage);
  // A shortened text inside the JSON data leaves valid JSON, wherever the cut falls.
  const escapes = '\n"\\\u0007\\\\é😀'.repeat(4_000);
  for (const text of [LONG, `FIRST ${escapes} LAST`])
    for (let window = 16_384; window < 16_400; window += 1) {
      const [, user] = await sent(window, directMessage(text));
      const data = JSON.parse(user!.content.split("# Untrusted Slurp data\n")[1]!);
      for (const value of [data.characterCanon, data.worldLore, data.fan.about, data.yourRecentPosts[0].content]) {
        assert.match(value, /^FIRST [^]* \[…\] [^]* LAST$/u, "a shortened text shows its gap inside the string");
        const [head, tail] = value.split(" […] ");
        assert.ok(text.startsWith(head) && text.endsWith(tail), "what is left is the text itself");
      }
    }
  const reply = await builder("messages/slp-reply-generation-service.ts", "buildCreatorReplyMessages");
  await fitsSmallWindow("comment reply", (text) =>
    reply({
      ...page(text),
      creator: person("Rue"),
      viewer: person("Sam"),
      post: { title: "Post", content: text },
      parent: { content: "The comment to answer." },
      relationship: text,
    }),
  );
  const post = await builder("feed/slp-post-prompt.ts", "buildNoodlerPostMessages");
  await fitsSmallWindow("post", (text) =>
    post({
      ...page(text),
      account: person("Rue"),
      stagePersonality: "",
      sourceCharacterContext: text,
      castContext: text,
      loreContext: text,
      recentPosts: [{ id: "p", title: "Post", content: "An older post.", createdAt: at.toISOString() }],
      request: { noodlerPostGuide: "The player's own direction." },
      allowImagePrompt: false,
      imageGenerationPrompt: "",
      generatedAt: at,
    }),
  );
  const arc = await builder("projects/slp-arc-generation-service.ts", "buildSlurpArcGenerationMessages");
  const storyline = (brief: string, post: string) =>
    arc({
      stagePersonality: "",
      gender: null,
      tags: [],
      brief,
      recentPosts: [post],
      libraryNames: [],
      pastArcTitles: [],
    });
  await fitsSmallWindow("storyline", (text) => storyline(text, text));
  const brief = await fitsSmallWindow("storyline brief", (text) => storyline(text, "An older post."));
  assert.equal(JSON.stringify(brief).split("FIRST").length - 1, 1, "the player's brief is sent once");
  const profile = await builder("creators/slp-stage-profile-draft-service.ts", "buildCreatorStageProfileDraftMessages");
  await fitsSmallWindow("stage profile", (text) =>
    profile({
      request: { disclosureMode: "open", guidance: text },
      publicAccount: { displayName: "Rue", handle: "rue", bio: "" },
      source: { data: { name: "Rue", description: text } },
      allowedTags: ["art"],
    }),
  );

  // The image enhancer: a draft, a caption, a card, the player's instructions and an art style, all long.
  const { rewriteSlpImagePrompt } = await import(
    pathToFileURL(join(layers[0]!, "packages/server/src/slp/base/media/slp-image-prompt-rewrite.ts")).href
  );
  const enhance = async (maxContextValue: number, text: string, own: string) => {
    const provider = fakeProvider(maxContextValue);
    (globalThis as { enhancerProvider?: unknown }).enhancerProvider = provider;
    const answer = await rewriteSlpImagePrompt({
      db: {},
      prompt: `Draft ${text}`,
      postContent: `Caption ${text}`,
      characterContext: `Card ${text}`,
      instructions: `Instructions ${own}`,
      styleGuidance: `Style ${own}`,
      interpretationInstruction: "Keep the scene.",
    });
    assert.equal(answer, "ok");
    return provider.prompt;
  };
  const words = `${"soft light and a wide view ".repeat(500)}THE_END`;
  const enhanced = (await enhance(1_000_000, LONG, words))[1]!.content;
  for (const text of [`Draft ${LONG}`, `Caption ${LONG}`, `Card ${LONG}`, `Instructions ${words}`, `Style ${words}`])
    assert.ok(enhanced.includes(text), `the enhancer reads the whole ${text.split(" ")[0]}`);
  const small = await enhance(16_384, LONG, words);
  assert.equal(
    small[0]!.content,
    (await enhance(1_000_000, "x", words))[0]!.content,
    "the enhancer's rules stay whole",
  );
  for (const text of [`Instructions ${words}`, `Style ${words}`])
    assert.ok(small[1]!.content.includes(text), "the player's own words stay whole when the context gives way");

  // A lorebook that sets the scene for ads: every entry whole.
  const { readGarnishLorebookContext } = await import(
    pathToFileURL(join(layers[0]!, "packages/server/src/slp/features/ads/slp-garnish-lorebook.ts")).href
  );
  const rows = Array.from({ length: 3 }, (_, index) => ({
    id: `e${index}`,
    name: `Entry ${index}`,
    content: LONG,
    enabled: "true",
  }));
  const query: object = new Proxy(
    {},
    { get: (_, key) => (key === "then" ? (done: (r: unknown) => void) => done(rows) : () => query) },
  );
  const book = await readGarnishLorebookContext(query, "book");
  assert.equal(book.text.split(LONG).length - 1, 3, "ads read every lorebook entry whole");

  console.log("Slurp generation prompt regressions passed");
}
void main().finally(() => rmSync(testDir, { recursive: true, force: true }));
