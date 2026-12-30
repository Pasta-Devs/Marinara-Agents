import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { partsThatFit } from "@helper-kit/fit-prompt";
import { parseStringArray } from "@helper-kit/readers";
import * as noodlePrompt from "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-prompt.js";
import {
  NOODLE_TIMELINE_MIN_OUTPUT_TOKENS,
  noodleTimelineMaxTokensForPrompt,
  noodleTimelinePostTargetInstruction,
  noodleTimelineRefreshMaxTokens,
} from "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-post-target.js";
import { wrapContent } from "../sources/engine/packages/server/src/services/prompt/format-engine.js";
import { fittingModel } from "./fixtures/fitting-model.ts";
import { fitMessagesToContext as fit, type FitMessage } from "./fixtures/vendored-fitter.ts";

// The shape buildRefreshPrompt sends: rules, the context body, then the JSON format.
const timelineMessages = (contextChars: number): FitMessage[] => [
  { role: "system", content: "s".repeat(4_489) },
  { role: "user", content: "c".repeat(contextChars) },
  { role: "user", content: "f".repeat(1_417) },
];

// The reported failure: a 16k local context with four accounts. The bundled fitter drops the
// whole context body and keeps the full answer budget, so the model never sees the cast.
const requested = noodleTimelineRefreshMaxTokens(4);
const messages = timelineMessages(40_000);
const unguarded = fit(messages, { maxContext: 16_384, maxTokens: requested });
assert.deepEqual(
  unguarded.messages.map((message) => message.content[0]),
  ["s", "f"],
  "precondition: the bundled fitter still deletes a single-shot prompt body; if this changed, revisit the guard",
);
assert.equal(unguarded.maxTokens, requested);

const guarded = noodleTimelineMaxTokensForPrompt(unguarded, requested);
assert.ok(guarded !== null && guarded < requested, "the guard lowers the answer budget instead");
const kept = fit(messages, { maxContext: 16_384, maxTokens: guarded });
assert.equal(kept.trimmed, false);
assert.deepEqual(kept.messages, messages, "the whole prompt reaches the model");
assert.equal(kept.maxTokens, guarded);
assert.ok(
  Math.ceil(kept.estimatedTokensBefore * 1.15) + guarded <= 16_384 - kept.reservedTokens!,
  "15% of the prompt estimate stays free, since the backend can count more tokens than characters / 4",
);

// A prompt that leaves less than the minimum answer fails visibly instead of being cut.
assert.equal(
  noodleTimelineMaxTokensForPrompt(
    fit(timelineMessages(60_000), { maxContext: 16_384, maxTokens: requested }),
    requested,
  ),
  null,
);

// Nothing changes when the prompt already fits, or when the connection has no context limit.
assert.equal(
  noodleTimelineMaxTokensForPrompt(fit(messages, { maxContext: 128_000, maxTokens: requested }), requested),
  requested,
);
assert.equal(noodleTimelineMaxTokensForPrompt(fit(messages, { maxTokens: requested }), requested), requested);

// A smaller answer budget saved on the connection is respected, and is its own minimum.
assert.equal(noodleTimelineMaxTokensForPrompt(fit(messages, { maxContext: 128_000, maxTokens: 600 }), 600), 600);

// Across context sizes, prompt sizes and account counts, a returned budget always keeps the prompt whole.
for (const maxContext of [8_192, 16_384, 32_768, 49_152, 128_000]) {
  for (const accounts of [1, 3, 6]) {
    const budget = noodleTimelineRefreshMaxTokens(accounts);
    for (let contextChars = 0; contextChars <= 200_000; contextChars += 997) {
      const prompt = timelineMessages(contextChars);
      const result = noodleTimelineMaxTokensForPrompt(fit(prompt, { maxContext, maxTokens: budget }), budget);
      if (result === null) continue;
      const label = `maxContext ${maxContext}, ${accounts} accounts, ${contextChars} context chars`;
      assert.ok(result <= budget && result >= Math.min(budget, NOODLE_TIMELINE_MIN_OUTPUT_TOKENS), label);
      const refit = fit(prompt, { maxContext, maxTokens: result });
      assert.equal(refit.trimmed, false, label);
      assert.equal(refit.messages.length, prompt.length, label);
      assert.equal(refit.maxTokens, result, label);
    }
  }
}

// Every timeline call (first try, text-only retry and correction) goes through the wrapper. It wraps the
// Engine's fallback chain, because the Engine builds a fallback only around a provider it created itself
// (Pasta-Devs/Marinara-Agents#1487): the budget is sized for the primary connection.
const service = readFileSync(
  new URL(
    "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-public-generation.service.ts",
    import.meta.url,
  ),
  "utf8",
);
assert.deepEqual(service.match(/[\w.]*provider\.chatComplete\([^)]*\)/gi), [
  "this.provider.chatComplete(messages, sized)",
  "timelineProvider.chatComplete(requestMessages, completionOptions)",
  "timelineProvider.chatComplete(prompt.textOnlyMessages, completionOptions)",
  "timelineProvider.chatComplete(correctionMessages, completionOptions)",
]);
assert.match(
  service,
  /const timelineProvider = new NoodleTimelineBudgetProvider\(\s*withConnectionFallbackProvider\(\{ primary: primaryProvider, \.\.\.fallbackArgs \}\),\s*\);/,
);
assert.doesNotMatch(service, /primary: new NoodleTimelineBudgetProvider/, "the Engine refuses a package-made primary");

// The real refresh prompt, with storage, lorebooks and pictures stubbed.
const promptService = readFileSync(
  new URL(
    "../packages/noodle/src/engine/packages/server/src/services/noodle/noodle-public-prompt.service.ts",
    import.meta.url,
  ),
  "utf8",
);
const message = (chat: number, index: number) =>
  `Chat ${chat} message ${index} starts. ${"She kept walking. ".repeat(100)}Chat ${chat} message ${index} ends.`;
const lore = Array.from(
  { length: 40 },
  (_, index) => `Entry ${index + 1}. ${"The harbour is old. ".repeat(60)}Entry ${index + 1} ends.`,
);
const alice = { id: "alice", data: { name: "Alice", description: "A sailor. She never lies." } };

async function refreshPrompt(maxContext?: number, images = 0) {
  const attachments = Array.from({ length: images }, (_, index) => ({ key: `image-${index}`, dataUrl: "data:" }));
  const scope = {
    ...noodlePrompt,
    AbortSignal,
    fitMessagesToContext: fit,
    noodleTimelineMaxTokensForPrompt,
    noodleTimelinePostTargetInstruction,
    parseStringArray,
    partsThatFit,
    parseNestedRecord: (value: unknown) => value ?? {},
    characterNameFromRow: (row: typeof alice) => row.data.name,
    characterContextFromRow: (row: typeof alice) => `${row.data.name}: ${row.data.description}`,
    escapePromptAttribute: (value: string) => value,
    sinceHoursIso: () => at(0),
    normalizePromptTimeZone: () => "UTC",
    loadPrompt: async (_store: unknown, name: string) => name,
    NOODLE_TIMELINE_BASE: "Base rules.",
    NOODLE_TIMELINE_VOICE: "Voice rules.",
    NOODLE_JSON_OUTPUT_HEADING: "# JSON Output Format",
    buildPromptMacroContext: async () => ({}),
    resolveMacros: (value: string) => value,
    recallNoodleMemories: async () => ({ lines: [] }),
    noodleMemoryQueryText: () => "",
    formatNoodleVisionManifest: (list: unknown[]) => (list.length > 0 ? "# Attached Noodle Images" : ""),
    prepareNoodleVisionAttachments: async () => attachments,
    // As the lorebook system does: a budget of 0 is no budget.
    processLorebooks: async (_db: unknown, _scan: unknown, _state: unknown, options: { tokenBudget: number }) => ({
      worldInfoBefore: lore.join("\n").slice(0, options.tokenBudget ? options.tokenBudget * 4 : undefined),
      worldInfoAfter: "",
      activatedEntryIds: [],
    }),
    input: {
      activeAccounts: [
        { id: "a", kind: "character", entityId: "alice", displayName: "Alice", handle: "alice", settings: {} },
      ],
      personaAccount: null,
      settings: { enableLorebookContext: true, maxGeneratedPostsPerRefresh: 4 },
      imageCaptioning: { enabled: false },
      noodle: { listPosts: async () => [], listPostsBefore: async () => [], listInteractions: async () => [] },
      characters: { getById: async () => alice },
      chats: {
        list: async () =>
          [1, 2, 3].map((chat) => ({
            id: `chat-${chat}`,
            name: `Chat ${chat}`,
            mode: "roleplay",
            characterIds: ["alice"],
            metadata: { noodleTimelineContextEnabled: true },
          })),
        // Chat 1 is the newest: every message in it is later than the ones in chat 2, and those than chat 3's.
        listMessagesPaginated: async (id: string, limit: number) => {
          const chat = Number(id.slice(-1));
          return Array.from({ length: limit }, (_, index) => ({
            role: "assistant",
            characterId: "alice",
            content: message(chat, index),
            createdAt: at((3 - chat) * 100 + index),
          }));
        },
      },
      maxContext,
      maxTokens: requested,
    },
  };
  const source = stripTypeScriptTypes(promptService)
    .replace(/^import [\s\S]*?;$/gm, "")
    .replace(/^export /gm, "");
  return (await runInNewContext(`${source}\nbuildRefreshPrompt(input);`, scope)) as {
    messages: FitMessage[];
    textOnlyMessages: FitMessage[];
  };
}
function at(minutes: number) {
  return new Date(Date.UTC(2026, 11, 30, 0, minutes)).toISOString();
}

async function wholeTexts() {
  const whole = await refreshPrompt();
  const body = whole.messages[1]!.content;
  for (const chat of [1, 2, 3])
    for (let index = 0; index < 8; index += 1) assert.ok(body.includes(message(chat, index)), `${chat}/${index}`);
  for (const entry of lore) assert.ok(body.includes(entry), entry.slice(0, 9));

  // On a small window the oldest chat messages give way first, then lore; everything else stays, with or without
  // pictures, and the answer keeps its room.
  for (const [maxContext, images] of [
    [32_768, 0],
    [32_768, 2],
    [16_384, 0],
  ] as const) {
    const label = `${maxContext} tokens, ${images} images`;
    const small = await refreshPrompt(maxContext, images);
    assert.equal(small.messages === small.textOnlyMessages, images === 0, label);
    for (const messages of [small.messages, small.textOnlyMessages]) {
      const [system, context, format] = messages;
      assert.deepEqual([system!.content, format!.content], [whole.messages[0]!.content, whole.messages[2]!.content]);
      const room = noodleTimelineMaxTokensForPrompt(fit(messages, { maxContext, maxTokens: requested }), requested);
      assert.ok(room !== null && room >= Math.min(requested, maxContext / 2), `${label}: ${room}`);
      assert.match(context!.content, /A sailor\. She never lies\.[\s\S]*# Quotas/, label);
      assert.ok(context!.content.includes("Entry 40 ends."), label);
      if (maxContext > 20_000) {
        assert.ok(context!.content.includes(message(1, 7)), `${label}: the newest message stays`);
        assert.ok(!context!.content.includes("Chat 3 message 0"), `${label}: the oldest one goes`);
        assert.ok(context!.content.includes(lore[0]!), `${label}: lore stays while messages can go`);
      } else {
        assert.match(context!.content, /No opted-in chats with recent messages/, label);
        assert.ok(!context!.content.includes(lore[0]!), label);
      }
    }
  }
}

// The activity that chats read: each entry is stored whole and the block takes as many as its setting asks for.
async function chatActivityBlock() {
  const services = "../packages/noodle/src/engine/packages/server/src/services";
  const read = (path: string) => readFileSync(new URL(`${services}/${path}`, import.meta.url), "utf8");
  const storage = read("storage/noodle.storage.ts");
  const start = storage.indexOf("    async createDigest(");
  const methods = storage.slice(start, storage.indexOf("    async listDigests("));
  assert.ok(start > 0 && methods.includes("async updateDigest("), "the digest storage moved; update this regression");
  type Digest = { content: string };
  const rows: Digest[] = [];
  const table = { where: () => table, from: () => table, then: (done: (value: Digest[]) => void) => done(rows) };
  const digests = runInNewContext(`${stripTypeScriptTypes(`const digests = {${methods}};`)}\ndigests;`, {
    strings: () => [],
    publicIds: async () => [],
    newId: () => "digest",
    now: () => at(0),
    eq: () => true,
    mapDigest: (row: Digest) => row,
    noodleActivityDigests: {},
    db: {
      insert: () => ({ values: async (row: Digest) => rows.push({ ...row }) }),
      select: () => table,
      update: () => ({
        set: (patch: Digest) => ({ where: async () => rows.forEach((row) => Object.assign(row, patch)) }),
      }),
    },
  }) as {
    createDigest(input: Digest): Promise<Digest>;
    updateDigest(id: string, input: Digest): Promise<Digest>;
  };
  const activity = (name: string) => `${name} posted: ${"The sea is loud tonight. ".repeat(150)}${name} is done.`;
  assert.equal((await digests.createDigest({ content: activity("Alice") })).content, activity("Alice"));
  assert.equal((await digests.updateDigest("digest", { content: activity("Bob") })).content, activity("Bob"));

  const { buildNoodleCarryoverBlock } = runInNewContext(
    `${stripTypeScriptTypes(read("noodle/noodle-context.ts"))
      .replace(/^import [\s\S]*?;$/gm, "")
      .replace(/^export /gm, "")}\n({ buildNoodleCarryoverBlock });`,
    { wrapContent },
  ) as { buildNoodleCarryoverBlock(digests: Digest[], maxItems: number, format: string): string | null };
  const newestFirst = Array.from({ length: 30 }, (_, index) => ({ content: activity(`Guest ${30 - index}`) }));
  const block = buildNoodleCarryoverBlock(newestFirst, 20, "none")!;
  const expected = newestFirst.slice(0, 20).reverse();
  assert.ok(block.includes(expected.map(({ content }) => `- ${content}`).join("\n")));
  assert.ok(!block.includes("Guest 10 is done."), "the setting decides how many");
  assert.equal(buildNoodleCarryoverBlock([{ content: " " }], 5, "xml"), null);
}

// Where the rules leave less than half of the window, the answer and the texts share the rest, whatever their length.
const tight = fittingModel(2_000, () => "");
const besideRules = ([text]: readonly string[]) => [
  { role: "system", content: "r".repeat(6_000) },
  { role: "user", content: text! },
];
const shared = besideRules(partsThatFit(tight, 600, ["t".repeat(10_000)], besideRules));
assert.equal(shared[1]!.content.length, 1_000);
assert.deepEqual(tight.fitContext(shared, { maxTokens: 600 }), { messages: shared, maxTokens: 250, trimmed: false });

void wholeTexts()
  .then(chatActivityBlock)
  .then(() => console.log("noodle timeline context budget regression passed"));
