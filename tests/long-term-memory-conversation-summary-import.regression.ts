import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runRegressionToCompletion, runWithSafeCleanup } from "./regression-helpers.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";

const conversationChat = {
  id: "chat-conversation",
  name: "Kirei",
  mode: "conversation",
  characterIds: [],
  groupId: null,
  personaId: null,
  connectionId: null,
  metadata: {
    daySummaries: {
      "27.07.2026": {
        summary: "Discussed nikujaga.",
        keyDetails: ["mild", "no chili"],
      },
      "02.08.2026": "Bare string form is legal and must coerce.",
    },
    weekSummaries: {
      "27.07.2026": {
        summary: "Week of cooking talk.",
        keyDetails: [],
      },
    },
  },
  lastMessageAt: null,
  updatedAt: "2026-08-02T00:00:00.000Z",
};
const roleplayChat = {
  ...conversationChat,
  id: "chat-roleplay",
  mode: "roleplay",
  metadata: {
    summaryEntries: [{ id: "roleplay-summary", content: "A roleplay summary." }],
  },
};
const gameChat = {
  ...conversationChat,
  id: "chat-game",
  mode: "game",
  metadata: {
    gamePreviousSessionSummaries: [{ sessionNumber: 1, summary: "The party reached the Moon Vault." }],
  },
};
const duplicateSourceChat = {
  ...roleplayChat,
  id: "chat-duplicate-source",
  metadata: {
    summaryEntries: [
      { id: "same-id", content: "The same imported summary." },
      { id: "same-id", content: "The same imported summary." },
    ],
  },
};
const conflictingSourceChat = {
  ...roleplayChat,
  id: "chat-conflicting-source",
  metadata: {
    summaryEntries: [
      { id: "same-id", content: "The first imported summary." },
      { id: "same-id", content: "A different imported summary." },
      { id: "same-id", content: "The first imported summary." },
    ],
  },
};
const sharedBranchChat = {
  ...roleplayChat,
  id: "chat-shared-branch",
  groupId: "group-shared-branches",
  metadata: {
    branchName: "Shared branch",
    summaryEntries: [{ id: "shared-summary", content: "The shared branch summary." }],
  },
};
const sharedBranchSiblingChat = {
  ...sharedBranchChat,
  id: "chat-shared-branch-sibling",
  metadata: {
    branchName: "Shared branch sibling",
    summaryEntries: [{ id: "shared-summary", content: "The shared branch summary." }],
  },
};

async function main() {
  const [
    { configurePackageRuntime },
    { previewPackageInterop, previewPackageLorebooks, sourcePackageDetails, importPackageInterop },
    { LongTermMemoryStorage },
    {
      ltmImportSourceNotesResponseSchema,
      ltmInteropPreviewRequestSchema,
      ltmInteropPreviewResponseSchema,
      ltmInteropPreviewSampleSchema,
      ltmLorebookPreviewResponseSchema,
      ltmSourceDetailsRequestSchema,
    },
    { setLtmSourcesHidden },
  ] = await Promise.all([
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/sources/interop.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/storage.ts"),
    import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/hidden-sources.ts"),
  ]);
  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-conversation-summary-"));
  const agents = JSON.parse(
    await readFile(new URL("../packages/long-term-memory/agents.json", import.meta.url), "utf8"),
  ) as Array<{ modeAllowlist?: string[] }>;
  let releaseRuntime: (() => void) | undefined;
  await runWithSafeCleanup(
    "Long-Term Memory Conversation summary import",
    async () => {
      const chats = [
        conversationChat,
        roleplayChat,
        gameChat,
        duplicateSourceChat,
        conflictingSourceChat,
        sharedBranchChat,
        sharedBranchSiblingChat,
      ];
      // Only the #2498 covered-summary chats have messages; any other chat keeps failing as before.
      const messagesByChat = new Map<string, Array<{ id: string; chatId: string; createdAt: string }>>();
      releaseRuntime = configurePackageRuntime({
        ...ltmTestRuntime(dataDir),
        logger: { debug() {}, info() {}, warn() {}, error() {} },
        languageModels: {
          async resolveForRequest() {
            return {
              name: "FixtureModel",
              connectionId: "fixture-connection",
              model: "fixture-model",
              maxContext: 32_000,
              maxOutputTokens: 4_000,
              fitContext(messages: any[], options: { maxTokens?: number }) {
                return {
                  messages,
                  maxTokens: options.maxTokens,
                  estimatedTokensBefore: 20,
                  estimatedTokensAfter: 20,
                  trimmed: false,
                };
              },
              async chatComplete() {
                return { content: JSON.stringify({ summary: "", units: [] }), finishReason: "stop" };
              },
            };
          },
        },
        persistence: {
          async getChat(chatId: string) {
            return chats.find((chat) => chat.id === chatId) ?? null;
          },
          async listChats() {
            return chats;
          },
          async listMessages(chatId: string) {
            const messages = messagesByChat.get(chatId);
            if (!messages) throw new Error(`no fixture messages for ${chatId}`);
            return messages;
          },
        },
        resources: {
          async listCharacters() {
            return [
              {
                id: "character-import",
                data: { name: "Imported Character", description: "A character source for mode policy proof." },
                comment: "",
              },
            ];
          },
          async listPersonas() {
            return [];
          },
          async listLorebooks() {
            return [
              {
                id: "lorebook-import",
                data: { name: "Imported Lorebook", category: "World" },
                entries: [
                  { id: "lore-entry", name: "Moon Vault", content: "The Moon Vault is sealed." },
                  { id: "lore-entry-two", name: "Sun Vault", content: "The Sun Vault is open." },
                ],
              },
              {
                id: "lorebook-large",
                data: { name: "Large Lorebook", category: "World" },
                entries: Array.from({ length: 101 }, (_, index) => ({
                  id: `large-lore-entry-${index}`,
                  name: `Large Entry ${index}`,
                  content: `Shared pagination large lore content ${index}.`,
                })),
              },
              {
                id: "lorebook-later",
                data: { name: "Later Lorebook", category: "World" },
                entries: [{ id: "later-entry", name: "Later Entry", content: "Shared pagination later lore content." }],
              },
              ...Array.from({ length: 101 }, (_, index) => ({
                id: `lorebook-many-${index}`,
                data: { name: `Many Lorebook ${index}`, category: "World" },
                entries: [{ id: "many-entry", name: "Many Entry", content: `Many books lore content ${index}.` }],
              })),
            ];
          },
        },
      });
      const request = {
        source: "chats" as const,
        chatId: conversationChat.id,
        mode: "conversation" as const,
        limit: 100,
      };
      assert.equal(
        ltmInteropPreviewRequestSchema.parse({ source: "chats", query: "  nikujaga  " }).query,
        "nikujaga",
        "preview search must trim bounded input",
      );
      assert.equal(
        ltmInteropPreviewRequestSchema.parse({ source: "chats", query: "   " }).query,
        undefined,
        "blank preview search must behave as omitted",
      );
      assert.throws(
        () => ltmInteropPreviewRequestSchema.parse({ source: "chats", query: "x".repeat(201) }),
        // zod 4 (root dependency 4.6.7) words a string's max as "Too big: expected string to have <=200 characters".
        /(?:String must contain at most 200 character|Too big: expected string to have <=200 characters)/u,
      );
      assert.deepEqual(
        ltmSourceDetailsRequestSchema.parse({
          source: "chats",
          sourceIds: ["chat-conversation:day:27.07.2026"],
          sourceScope: { chatId: conversationChat.id },
          mode: "conversation",
        }),
        {
          source: "chats",
          sourceIds: ["chat-conversation:day:27.07.2026"],
          sourceScope: { chatId: conversationChat.id },
          mode: "conversation",
        },
      );
      const candidates = await previewPackageInterop(request, join(dataDir, "long-term-memory"));
      assert.equal(candidates.scanned, 3, "each day and week entry yields one candidate");
      assert.equal(candidates.draftable, 3);
      assert.deepEqual(candidates.totals, { matches: 3, ready: 3, imported: 0 });
      assert.equal(candidates.truncated, false);
      assert.deepEqual(
        candidates.samples.map((candidate) => candidate.sourceId),
        ["chat-conversation:day:27.07.2026", "chat-conversation:week:27.07.2026", "chat-conversation:day:02.08.2026"],
        "day and week DD.MM.YYYY keys must share one chronological order",
      );
      assert.ok(candidates.samples.length > 0);
      assert.ok(candidates.samples.every((candidate) => candidate.importMode === "conversation"));
      const limitedCandidates = await previewPackageInterop(
        { ...request, limit: 2 },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(limitedCandidates.totals, { matches: 3, ready: 3, imported: 0 });
      assert.equal(limitedCandidates.truncated, true);
      assert.deepEqual(
        limitedCandidates.samples.map((candidate) => candidate.sourceId),
        ["chat-conversation:day:27.07.2026", "chat-conversation:week:27.07.2026"],
        "preview limits must preserve the globally earliest summaries",
      );
      assert.ok(
        candidates.samples.some(
          (candidate) => candidate.snippet.includes("mild") && candidate.snippet.includes("no chili"),
        ),
        "keyDetails must be flattened into sourceText",
      );
      assert.ok(
        candidates.samples.some((candidate) => candidate.snippet.includes("Bare string form")),
        "legacy bare-string day entries must coerce, not vanish",
      );
      const searchedCandidates = await previewPackageInterop(
        { ...request, query: "mild" },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(
        searchedCandidates.samples.map((candidate) => candidate.sourceId),
        ["chat-conversation:day:27.07.2026"],
      );
      assert.deepEqual(searchedCandidates.totals, { matches: 1, ready: 1, imported: 0 });
      const sourceDetails = await sourcePackageDetails(
        {
          source: "chats",
          sourceIds: ["chat-conversation:day:27.07.2026", "missing-summary"],
          sourceScope: { chatId: conversationChat.id },
          mode: "conversation",
        },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(sourceDetails.details[0]?.content, "Discussed nikujaga.\n\nmild\n\nno chili");
      assert.deepEqual(sourceDetails.missingSourceIds, ["missing-summary"]);

      const importedCharacter = await importPackageInterop(
        {
          source: "characters",
          sourceIds: ["character-import"],
          destinationScope: { characterIds: ["character-import"] },
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(importedCharacter.imported[0]?.note.modes[0], "roleplay");
      const unrelatedScope = {
        chatId: "chat-unrelated",
        chatIds: ["chat-unrelated"],
        characterIds: ["character-unrelated"],
      };
      const characterPreview = await previewPackageInterop(
        { source: "characters", limit: 100 },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(characterPreview.samples[0]?.importMode, "roleplay");
      // #1910: a Chat Summaries row keeps its range visible when the chat name is cut; titles stay the source note titles.
      assert.deepEqual(
        searchedCandidates.samples.map(({ title, messageRange, summaryRange }) => ({
          title,
          messageRange,
          summaryRange,
        })),
        [
          {
            title: "Kirei, msgs 27.07.2026",
            messageRange: undefined,
            summaryRange: { chatName: "Kirei", label: "27.07.2026" },
          },
        ],
      );
      assert.ok(
        characterPreview.samples.every((sample) => !("messageRange" in sample) && !("summaryRange" in sample)),
        "character samples carry neither range field",
      );
      const rangeChat = {
        ...roleplayChat,
        id: "chat-summary-ranges",
        name: "Ranges",
        metadata: {
          summaryEntries: [
            { id: "numbered", content: "A numbered summary.", rangeStartIndex: 241, rangeEndIndex: 300 },
            { id: "reversed", content: "A reversed range.", rangeStartIndex: 9, rangeEndIndex: 3 },
            { id: "last", content: "A last-N summary.", messageCount: 40 },
            { id: "negative", content: "A corrupt range.", rangeStartIndex: -5, rangeEndIndex: -1 },
          ],
          gamePreviousSessionSummaries: [{ sessionNumber: 3, summary: "Session three." }],
        },
      };
      chats.push(rangeChat);
      try {
        const rangePreview = await previewPackageInterop(
          { source: "chats", chatId: rangeChat.id, limit: 100 },
          join(dataDir, "long-term-memory"),
        );
        const byTitle = new Map(rangePreview.samples.map((sample) => [sample.title, sample]));
        assert.equal(rangePreview.samples.length, 5);
        assert.deepEqual(byTitle.get("Ranges, msgs 241-300")?.messageRange, {
          chatName: "Ranges",
          first: 241,
          last: 300,
        });
        for (const [title, label] of [
          ["Ranges, msgs last 40", "last 40"],
          ["Ranges, msgs 9-3", "9-3"],
          ["Ranges, msgs -5--1", "-5--1"],
          ["Ranges, msgs game session 3", "game session 3"],
        ] as const)
          assert.deepEqual(byTitle.get(title)?.summaryRange, { chatName: "Ranges", label }, title);
        for (const sample of rangePreview.samples)
          assert.ok(
            Boolean(sample.messageRange) !== Boolean(sample.summaryRange),
            `${sample.title}: a sample sets one range field`,
          );
        for (const sample of rangePreview.samples)
          assert.ok(
            ltmInteropPreviewSampleSchema.safeParse(sample).success,
            `${sample.sourceId}: the sample matches the response schema`,
          );
      } finally {
        chats.pop();
      }
      const scopedCharacterPreview = await previewPackageInterop(
        { source: "characters", sourceScope: unrelatedScope, limit: 100 },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(
        scopedCharacterPreview.samples.map((sample) => sample.sourceId),
        ["character-import"],
      );
      const scopedCharacterDetails = await sourcePackageDetails(
        { source: "characters", sourceIds: ["character-import"], sourceScope: unrelatedScope },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(scopedCharacterDetails.missingSourceIds, []);
      const scopedCharacterImport = await importPackageInterop(
        {
          source: "characters",
          sourceIds: ["character-import"],
          sourceScope: unrelatedScope,
          destinationScope: { characterIds: ["character-import"] },
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.deepEqual(scopedCharacterImport.missingSourceIds, []);
      assert.equal(scopedCharacterImport.imported.length, 1);
      const explicitCharacter = await importPackageInterop(
        {
          source: "characters",
          sourceIds: ["character-import"],
          destinationScope: { characterIds: ["character-import"] },
          mode: "game",
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(explicitCharacter.imported[0]?.note.modes[0], "game");

      const lorebookPreview = await previewPackageLorebooks(
        { query: "Imported", limit: 100 },
        join(dataDir, "long-term-memory"),
      );
      const scopedLorebookPreview = await previewPackageLorebooks(
        { sourceScope: unrelatedScope, limit: 100 },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(
        scopedLorebookPreview.books.some((book) => book.id === "lorebook-import"),
        true,
      );
      const scopedLorebookSourceId = scopedLorebookPreview.books[0]?.entries[0]?.candidates[0]?.sourceId;
      assert.ok(scopedLorebookSourceId, "scoped lorebook preview must expose an importable candidate");
      const scopedLorebookDetails = await sourcePackageDetails(
        { source: "lorebooks", sourceIds: [scopedLorebookSourceId], sourceScope: unrelatedScope },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(scopedLorebookDetails.missingSourceIds, []);
      const scopedLorebookImport = await importPackageInterop(
        {
          source: "lorebooks",
          sourceIds: [scopedLorebookSourceId],
          sourceScope: unrelatedScope,
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.deepEqual(scopedLorebookImport.missingSourceIds, []);
      assert.equal(scopedLorebookImport.imported.length, 1);
      const limitedLorebookPreview = await previewPackageLorebooks(
        { query: "Imported", limit: 1 },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(lorebookPreview.books[0]?.entries[0]?.candidates[0]?.importMode, "roleplay");
      const lorebookGamePreview = await previewPackageLorebooks(
        { query: "Imported", limit: 100, mode: "game" },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(lorebookGamePreview.books[0]?.entries[0]?.candidates[0]?.importMode, "game");
      const lorebookSourceId = lorebookPreview.books[0]?.entries[0]?.candidates[0]?.sourceId;
      assert.ok(lorebookSourceId, "lorebook preview must expose an importable candidate");
      assert.equal(lorebookPreview.books[0]?.counts.candidates, 2);
      assert.equal(lorebookGamePreview.books[0]?.counts.candidates, 2);
      assert.equal(lorebookPreview.totals.books, 1);
      assert.equal(lorebookPreview.totals.candidates, 2);
      assert.equal(lorebookPreview.truncated, false);
      assert.equal(limitedLorebookPreview.counts.candidates, 1);
      assert.equal(limitedLorebookPreview.totals.candidates, 2);
      assert.equal(limitedLorebookPreview.truncated, true);
      const largeLorebookPreview = ltmLorebookPreviewResponseSchema.parse(
        await previewPackageLorebooks({ query: "Large", limit: 100 }, join(dataDir, "long-term-memory")),
      );
      assert.equal(largeLorebookPreview.books[0]?.counts.entries, 100);
      assert.equal(largeLorebookPreview.books[0]?.counts.candidates, 100);
      assert.equal(largeLorebookPreview.books[0]?.counts.pending, 100);
      assert.equal(largeLorebookPreview.totals.entries, 101);
      assert.equal(largeLorebookPreview.totals.candidates, 101);
      assert.equal(largeLorebookPreview.truncated, true);
      const sharedPaginationPreview = ltmLorebookPreviewResponseSchema.parse(
        await previewPackageLorebooks({ query: "pagination", limit: 100 }, join(dataDir, "long-term-memory")),
      );
      assert.equal(sharedPaginationPreview.books.length, 1);
      const continuedLorebooks = await previewPackageLorebooks(
        { query: "pagination", limit: 100, cursor: sharedPaginationPreview.nextCursor! },
        join(dataDir, "long-term-memory"),
      );
      assert.equal(continuedLorebooks.books.length, 2);
      assert.equal(continuedLorebooks.books[1]?.counts.candidates, 1);
      assert.equal(continuedLorebooks.books[1]?.totals.candidates, 1);
      assert.equal(continuedLorebooks.hasMore, false);
      assert.equal(sharedPaginationPreview.totals.candidates, 102);
      assert.equal(sharedPaginationPreview.truncated, true);
      const manyBooksPreview = ltmLorebookPreviewResponseSchema.parse(
        await previewPackageLorebooks({ query: "Many books", limit: 100 }, join(dataDir, "long-term-memory")),
      );
      assert.equal(manyBooksPreview.books.length, 100);
      assert.equal(manyBooksPreview.counts.candidates, 100);
      assert.equal(manyBooksPreview.totals.books, 101);
      assert.equal(manyBooksPreview.totals.candidates, 101);
      assert.equal(manyBooksPreview.truncated, true);
      const importedLorebook = await importPackageInterop(
        { source: "lorebooks", sourceIds: [lorebookSourceId], extract: true, limit: 100 },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(importedLorebook.imported[0]?.note.modes[0], "roleplay");
      assert.equal(importedLorebook.imported[0]?.extractionStatus, "succeeded");
      const explicitLorebook = await importPackageInterop(
        { source: "lorebooks", sourceIds: [lorebookSourceId], mode: "game", extract: true, limit: 100 },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(explicitLorebook.imported[0]?.note.modes[0], "game");
      assert.equal(explicitLorebook.imported[0]?.extractionStatus, "succeeded");

      const multiModeLorebook = await importPackageInterop(
        {
          source: "lorebooks",
          sourceIds: [lorebookSourceId],
          modes: ["conversation"],
          extract: true,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.deepEqual(multiModeLorebook.imported[0]?.note.modes, ["conversation"]);
      assert.equal(multiModeLorebook.imported[0]?.extractionStatus, "succeeded");
      assert.equal(multiModeLorebook.imported[0]?.note.extractionFingerprint?.extractionMode, "roleplay");

      const refreshedLorebook = await importPackageInterop(
        {
          source: "lorebooks",
          sourceIds: [lorebookSourceId],
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.deepEqual(refreshedLorebook.imported[0]?.note.modes, ["conversation"]);

      const { getLtmGlobalSettings, updateLtmGlobalSettings } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/settings.ts");
      const initialSettings = await getLtmGlobalSettings(join(dataDir, "long-term-memory"));
      assert.equal(initialSettings.sourcesAvailabilityModes, undefined);
      const updatedSettings = await updateLtmGlobalSettings(
        { sourcesAvailabilityModes: ["conversation", "roleplay"] },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(updatedSettings.sourcesAvailabilityModes, ["conversation", "roleplay"]);
      const updatedAgain = await updateLtmGlobalSettings(
        { longTermMemoryBudgetTokens: 2048 },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(updatedAgain.sourcesAvailabilityModes, ["conversation", "roleplay"]);
      assert.equal(updatedAgain.longTermMemoryBudgetTokens, 2048);

      for (const [chat, expectedMode] of [
        [roleplayChat, "roleplay"],
        [gameChat, "game"],
      ] as const) {
        const nativePreview = await previewPackageInterop(
          { source: "chats", chatId: chat.id, limit: 100 },
          join(dataDir, "long-term-memory"),
        );
        assert.ok(nativePreview.samples.length > 0);
        assert.ok(nativePreview.samples.every((candidate) => candidate.importMode === expectedMode));
        const nativeImport = await importPackageInterop(
          {
            source: "chats",
            chatId: chat.id,
            sourceIds: nativePreview.samples.map((candidate) => candidate.sourceId),
            extract: false,
            limit: 100,
          },
          join(dataDir, "long-term-memory"),
          new AbortController().signal,
        );
        assert.ok(nativeImport.imported.length > 0);
        assert.ok(nativeImport.imported.every((item) => item.note.modes[0] === expectedMode));
      }

      const fixtureByMode: Record<string, typeof conversationChat> = {
        roleplay: roleplayChat,
        conversation: conversationChat,
        game: gameChat,
      };
      const declaredModes = agents[0]?.modeAllowlist ?? [];
      assert.ok(declaredModes.length > 0, "agents.json must declare a non-empty modeAllowlist for mode coverage");
      for (const mode of declaredModes) {
        const chat = fixtureByMode[mode];
        assert.ok(chat, `missing fixture for declared mode ${mode}`);
        const modeCandidates = await previewPackageInterop(
          { source: "chats", chatId: chat.id, mode: mode as "conversation" | "roleplay" | "game", limit: 100 },
          join(dataDir, "long-term-memory"),
        );
        assert.ok(modeCandidates.scanned > 0, `mode ${mode} declared in modeAllowlist yields no import candidates`);
      }

      const sourceIds = candidates.samples.map((candidate) => candidate.sourceId);
      const imported = await importPackageInterop(
        { ...request, sourceIds, extract: false },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(imported.counts.sourceNotesWritten, 3);
      assert.ok(imported.imported.length > 0);
      assert.ok(imported.imported.every((item) => item.created));
      const storage = new LongTermMemoryStorage(join(dataDir, "long-term-memory"));
      const notes = await storage.listNotes({ type: "source" });
      assert.equal(notes.length, 7);
      const dayNote = notes.find((note) => note.provenance?.entryId === "day:27.07.2026");
      assert.equal(dayNote?.modes[0], "conversation");
      assert.match(dayNote?.sections.source.text ?? "", /Discussed nikujaga\.\n\nmild\n\nno chili/u);

      const importedAgain = await importPackageInterop(
        { ...request, sourceIds, extract: false },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(importedAgain.imported.length, 3);
      assert.equal(importedAgain.counts.sourceNotesWritten, 3);
      assert.ok(importedAgain.imported.every((item) => !item.created));
      assert.equal((await storage.listNotes({ type: "source" })).length, 7);

      const sharedBranchPreview = await previewPackageInterop(
        {
          source: "chats",
          sourceScope: { groupId: "group-shared-branches", groupIds: ["group-shared-branches"] },
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(
        sharedBranchPreview.samples.map((candidate) => candidate.sourceId),
        [`${sharedBranchChat.id}:shared-summary`],
        "identical branch summaries must collapse to one ready-to-import preview row",
      );
      assert.deepEqual(sharedBranchPreview.totals, { matches: 1, ready: 1, imported: 0 });

      const sharedBranchDestinationScope = {
        groupId: "group-shared-branches",
        groupIds: ["group-shared-branches"],
      };
      const importedSibling = await importPackageInterop(
        {
          source: "chats",
          sourceIds: [`${sharedBranchSiblingChat.id}:shared-summary`],
          destinationScope: sharedBranchDestinationScope,
          extract: false,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.equal(importedSibling.imported.length, 1);
      assert.ok(importedSibling.imported.every((item) => item.created));

      const sharedBranchPreviewAfterImport = await previewPackageInterop(
        {
          source: "chats",
          sourceScope: sharedBranchDestinationScope,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
      );
      assert.deepEqual(
        sharedBranchPreviewAfterImport.samples.map((candidate) => candidate.sourceId),
        [`${sharedBranchSiblingChat.id}:shared-summary`],
        "the collapsed row must switch to the imported sibling instead of re-offering the summary",
      );
      assert.equal(sharedBranchPreviewAfterImport.samples[0].status, "imported");
      assert.deepEqual(sharedBranchPreviewAfterImport.totals, { matches: 1, ready: 0, imported: 1 });

      // #2731: hiding the other copy hides the merged row, which still reads as the imported sibling, so importing it
      // from the Hidden tab reuses that note instead of writing a second one.
      const otherBranchCopy = `${sharedBranchChat.id}:shared-summary`;
      const ltmRoot = join(dataDir, "long-term-memory");
      assert.equal(await setLtmSourcesHidden(ltmRoot, "chats", [otherBranchCopy], true), 1);
      const sharedBranchVisible = await previewPackageInterop(
        { source: "chats", sourceScope: sharedBranchDestinationScope, limit: 100 },
        ltmRoot,
      );
      assert.deepEqual(sharedBranchVisible.samples, [], "hiding either copy takes the merged row off the list");
      assert.deepEqual(sharedBranchVisible.totals, { matches: 0, ready: 0, imported: 0, hidden: 1 });
      const sharedBranchHidden = ltmInteropPreviewResponseSchema.parse(
        await previewPackageInterop(
          { source: "chats", sourceScope: sharedBranchDestinationScope, hidden: true, limit: 100 },
          ltmRoot,
        ),
      );
      assert.deepEqual(
        sharedBranchHidden.samples.map((sample) => [sample.sourceId, sample.status, sample.hiddenSourceIds]),
        [[`${sharedBranchSiblingChat.id}:shared-summary`, "imported", [otherBranchCopy]]],
        "the hidden merged row keeps the imported sibling's note",
      );
      // A search that matches only the visible copy still finds the merged row on the Hidden tab, not the list.
      const siblingSearch = { source: "chats" as const, sourceScope: sharedBranchDestinationScope, query: "sibling" };
      assert.deepEqual(
        (await previewPackageInterop({ ...siblingSearch, limit: 100 }, ltmRoot)).samples,
        [],
        "searching the visible copy keeps the hidden row off the list",
      );
      assert.deepEqual(
        ltmInteropPreviewResponseSchema
          .parse(await previewPackageInterop({ ...siblingSearch, hidden: true, limit: 100 }, ltmRoot))
          .samples.map((sample) => [sample.sourceId, sample.hiddenSourceIds]),
        [[`${sharedBranchSiblingChat.id}:shared-summary`, [otherBranchCopy]]],
        "the search finds the merged row on the Hidden tab",
      );
      const sourceNotesBeforeHiddenImport = (await storage.listNotes({ type: "source" })).length;
      const hiddenRowImport = await importPackageInterop(
        {
          source: "chats",
          sourceIds: [sharedBranchHidden.samples[0].sourceId],
          destinationScope: sharedBranchDestinationScope,
          extract: false,
          limit: 100,
        },
        ltmRoot,
        new AbortController().signal,
      );
      assert.equal(hiddenRowImport.imported.length, 1);
      assert.ok(
        hiddenRowImport.imported.every((item) => !item.created),
        "importing the hidden row writes no new note",
      );
      assert.equal((await storage.listNotes({ type: "source" })).length, sourceNotesBeforeHiddenImport);
      assert.equal(
        await setLtmSourcesHidden(ltmRoot, "chats", sharedBranchHidden.samples[0].hiddenSourceIds!, false),
        1,
      );
      assert.deepEqual(
        (
          await previewPackageInterop(
            { source: "chats", sourceScope: sharedBranchDestinationScope, limit: 100 },
            ltmRoot,
          )
        ).totals,
        { matches: 1, ready: 0, imported: 1 },
        "showing the hidden copy brings the merged row back",
      );

      const duplicateImport = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(
          {
            source: "chats",
            chatId: duplicateSourceChat.id,
            sourceIds: [`${duplicateSourceChat.id}:same-id`],
            extract: false,
            limit: 100,
          },
          join(dataDir, "long-term-memory"),
          new AbortController().signal,
        ),
      );
      assert.equal(duplicateImport.batchStatus, "success");
      assert.equal(duplicateImport.imported.length, 1);
      assert.equal(duplicateImport.writeFailures.length, 0);
      assert.deepEqual(duplicateImport.counts, {
        requested: 1,
        sourceNotesWritten: 1,
        succeeded: 0,
        failed: 0,
        cancelled: 0,
        missing: 0,
        sourceWriteFailed: 0,
      });
      assert.equal(
        (await storage.listNotes({ type: "source" })).filter(
          (note) => note.provenance?.sourceId === duplicateSourceChat.id,
        ).length,
        1,
      );

      const conflictingImport = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(
          {
            source: "chats",
            chatId: conflictingSourceChat.id,
            sourceIds: [`${conflictingSourceChat.id}:same-id`],
            extract: false,
            limit: 100,
          },
          join(dataDir, "long-term-memory"),
          new AbortController().signal,
        ),
      );
      assert.equal(conflictingImport.batchStatus, "failed");
      assert.equal(conflictingImport.imported.length, 0);
      assert.equal(conflictingImport.writeFailures[0]?.error.code, "ltm_source_identity_conflict");
      assert.equal(conflictingImport.counts.sourceNotesWritten, 0);
      assert.equal(conflictingImport.writeFailures.length, 1);
      assert.equal(conflictingImport.writeFailures[0]?.retryable, false);
      assert.equal(
        (await storage.listNotes({ type: "source" })).some(
          (note) => note.provenance?.sourceId === conflictingSourceChat.id,
        ),
        false,
      );

      const duplicateRequest = {
        source: "chats" as const,
        chatId: duplicateSourceChat.id,
        sourceIds: [`${duplicateSourceChat.id}:same-id`],
        extract: false,
        limit: 100,
      };
      const refreshedDuplicate = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(duplicateRequest, join(dataDir, "long-term-memory"), new AbortController().signal),
      );
      assert.equal(refreshedDuplicate.imported.length, 1);
      assert.equal(refreshedDuplicate.imported[0]?.created, false);
      const beforeConflict = refreshedDuplicate.imported[0]!.note;
      duplicateSourceChat.metadata.summaryEntries[1]!.content = "Conflicting replacement must not refresh the note.";
      const rejectedRefresh = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(duplicateRequest, join(dataDir, "long-term-memory"), new AbortController().signal),
      );
      assert.equal(rejectedRefresh.counts.sourceNotesWritten, 0);
      assert.equal(rejectedRefresh.writeFailures[0]?.error.code, "ltm_source_identity_conflict");
      assert.deepEqual(await storage.getNote(beforeConflict.id), beforeConflict);

      const multiModeChatImport = await importPackageInterop(
        {
          source: "chats",
          chatId: conversationChat.id,
          sourceIds: ["chat-conversation:day:27.07.2026"],
          modes: ["conversation", "roleplay"],
          extract: true,
          limit: 100,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      assert.deepEqual(multiModeChatImport.imported[0]?.note.modes, ["conversation", "roleplay"]);
      assert.equal(multiModeChatImport.imported[0]?.note.extractionFingerprint?.extractionMode, "conversation");

      // #2498: a branch summary whose messages the parent already saved as extracted pieces previews as covered,
      // linking the parent's piece read only, instead of offering the same messages for import again.
      const coverParent = {
        ...roleplayChat,
        id: "chat-cover-parent",
        name: "Cover parent",
        groupId: "group-cover",
        metadata: {},
      };
      const coverBranch = {
        ...roleplayChat,
        id: "chat-cover-branch",
        name: "Cover branch",
        groupId: "group-cover",
        metadata: {
          branchParentChatId: coverParent.id,
          branchMessageId: "chat-cover-branch-45",
          summaryEntries: [
            { id: "cover-early", content: "Messages 1-28 retold.", rangeStartIndex: 1, rangeEndIndex: 28 },
            { id: "cover-late", content: "Messages 40-48 retold.", rangeStartIndex: 40, rangeEndIndex: 48 },
          ],
        },
      };
      chats.push(coverParent, coverBranch);
      for (const chat of [coverParent, coverBranch])
        messagesByChat.set(
          chat.id,
          Array.from({ length: 50 }, (_, index) => ({
            id: `${chat.id}-${index + 1}`,
            chatId: chat.id,
            createdAt: new Date(Date.UTC(2026, 7, 1, 0, index)).toISOString(),
          })),
        );
      const coverPiece = async (range: string) => {
        const id = `source_cover_parent_${range.replace("-", "_")}`,
          provenance = { kind: "chat_transcript", sourceId: coverParent.id, entryId: `message-${range}` },
          scope = { chatId: coverParent.id, chatIds: [coverParent.id] };
        await storage.createNote({
          id,
          title: `Cover parent messages ${range}`,
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope,
          tags: [],
          keywords: [],
          links: [],
          sections: {
            source: {
              text: `Messages ${range} of the parent.`,
              evidence: [`chat:${coverParent.id}`, `message_entry:message-${range}`, `message_range:${range}`],
              updatedAt: "2026-08-02T00:00:00.000Z",
            },
          },
          provenance,
          createdAt: "2026-08-02T00:00:00.000Z",
          updatedAt: "2026-08-02T00:00:00.000Z",
          version: 1,
        } as never);
        // createNote leaves the fingerprint out; extraction sets it on an existing note.
        await storage.updateNote(id, {
          extractionFingerprint: extractionFingerprintForLtmSourceNote((await storage.getNote(id))!, {
            extractionMode: "roleplay",
          }),
        } as never);
        return id;
      };
      const { extractionFingerprintForLtmSourceNote } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/source-hash.ts");
      const coverEarlyPiece = await coverPiece("1-20"),
        coverLatePiece = await coverPiece("21-41");
      const coverPreview = async () =>
        ltmInteropPreviewResponseSchema.parse(
          await previewPackageInterop(
            { source: "chats", sourceScope: { groupId: "group-cover", groupIds: ["group-cover"] }, limit: 100 },
            join(dataDir, "long-term-memory"),
          ),
        );
      const coverSample = (preview: Awaited<ReturnType<typeof coverPreview>>, entryId: string) =>
        preview.samples.find((sample) => sample.sourceId === `${coverBranch.id}:${entryId}`);
      // pendingSources (auto-import-job.ts) reads a summary that is pending, source_updated or extraction_incomplete.
      const autoImportReads = (sample: ReturnType<typeof coverSample>) =>
        sample?.status === "pending" ||
        sample?.freshness === "source_updated" ||
        sample?.freshness === "extraction_incomplete";

      const covered = await coverPreview();
      const early = coverSample(covered, "cover-early");
      assert.equal(early?.status, "covered", "parent pieces 1-20 and 21-41, shared up to 45, cover summary 1-28");
      assert.deepEqual(early?.status === "covered" ? early.coveredBy : undefined, {
        noteId: coverEarlyPiece,
        title: "Cover parent messages 1-20",
      });
      assert.equal(early?.freshness, "current");
      assert.equal(autoImportReads(early), false, "auto-import must leave a covered summary out");
      assert.equal(coverSample(covered, "cover-late")?.status, "pending", "a summary past the fork is not covered");
      assert.deepEqual(covered.totals, { matches: 2, ready: 1, imported: 1 });
      assert.equal(covered.importedCount, 1);

      // A piece that ends past the fork stays the parent's, so it covers nothing in the branch.
      coverBranch.metadata.branchMessageId = "chat-cover-branch-30";
      assert.equal(coverSample(await coverPreview(), "cover-early")?.status, "pending");
      coverBranch.metadata.branchMessageId = "chat-cover-branch-45";

      // A branch whose messages cannot be read previews its summary as pending instead of failing the preview.
      const coverBranchMessages = messagesByChat.get(coverBranch.id)!;
      messagesByChat.delete(coverBranch.id);
      assert.equal(coverSample(await coverPreview(), "cover-early")?.status, "pending");
      messagesByChat.set(coverBranch.id, coverBranchMessages);

      // A fingerprint from an earlier text or range does not cover: those messages may not have been extracted.
      const coverLateFingerprint = (await storage.getNote(coverLatePiece))!.extractionFingerprint!;
      await storage.updateNote(coverLatePiece, {
        extractionFingerprint: { ...coverLateFingerprint, sourceHash: "a".repeat(64) },
      } as never);
      assert.equal(coverSample(await coverPreview(), "cover-early")?.status, "pending");
      await storage.updateNote(coverLatePiece, { extractionFingerprint: coverLateFingerprint } as never);
      assert.equal(coverSample(await coverPreview(), "cover-early")?.status, "covered");

      // With only 1-20 saved, messages 21-28 are not covered.
      await storage.archiveSourceNoteWithDerived(coverLatePiece);
      const partial = coverSample(await coverPreview(), "cover-early");
      assert.equal(partial?.status, "pending", "a gap in the parent's pieces leaves the summary to import");
      assert.equal(autoImportReads(partial), true);
      chats.splice(chats.indexOf(coverParent), 2);
      messagesByChat.clear();

      // Renamed branch display name and candidate title regression proof
      const renamedBranchChat = {
        ...roleplayChat,
        id: "chat-renamed-branch",
        name: "Initial Chat Name",
        groupId: "group-renamed",
        metadata: {
          branchName: "Final Branch",
          summaryEntries: [{ id: "renamed-summary", content: "Renamed branch summary content.", range: "1-10" }],
        },
      };
      chats.push(renamedBranchChat);
      const renamedPreview = await previewPackageInterop(
        {
          source: "chats",
          sourceScope: { chatId: "chat-renamed-branch", chatIds: ["chat-renamed-branch"] },
        },
        join(dataDir, "long-term-memory"),
      );
      const renamedSample = renamedPreview.samples.find(
        (sample) => sample.sourceId === "chat-renamed-branch:renamed-summary",
      );
      assert.ok(renamedSample, "renamed branch sample should be found in preview");
      assert.ok(
        renamedSample.title.startsWith("Final Branch,"),
        `candidate title should use branch display name 'Final Branch', got: ${renamedSample.title}`,
      );

      const renamedImport = await importPackageInterop(
        {
          source: "chats",
          chatId: "chat-renamed-branch",
          sourceIds: ["chat-renamed-branch:renamed-summary"],
          sourceScope: { chatId: "chat-renamed-branch", chatIds: ["chat-renamed-branch"] },
          destinationScope: { chatId: "chat-renamed-branch", chatIds: ["chat-renamed-branch"] },
          extract: false,
          limit: 10,
        },
        join(dataDir, "long-term-memory"),
        new AbortController().signal,
      );
      const importedRenamedNote = renamedImport.imported[0]?.note;
      assert.ok(
        importedRenamedNote?.sections?.source?.evidence?.includes("chat_name:Final Branch"),
        `imported source evidence should include chat_name:Final Branch, got: ${JSON.stringify(importedRenamedNote?.sections?.source?.evidence)}`,
      );
      chats.pop();

      // Bounded title regression proof: chat titles exceeding 240 chars must be bounded in candidates and writeFailures
      const longName = "Very Long Chat Title ".repeat(20);
      const longTitleConflictingChat = {
        ...roleplayChat,
        id: "chat-long-title-conflict",
        name: longName,
        metadata: {
          summaryEntries: [
            { id: "conflict-entry", content: "Initial summary content." },
            { id: "conflict-entry", content: "Conflicting summary content." },
          ],
        },
      };
      chats.push(longTitleConflictingChat);
      const longTitleConflictImport = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(
          {
            source: "chats",
            chatId: longTitleConflictingChat.id,
            sourceIds: [`${longTitleConflictingChat.id}:conflict-entry`],
            extract: false,
            limit: 10,
          },
          join(dataDir, "long-term-memory"),
          new AbortController().signal,
        ),
      );
      assert.equal(longTitleConflictImport.counts.sourceNotesWritten, 0);
      assert.equal(longTitleConflictImport.writeFailures.length, 1);
      const conflictFailure = longTitleConflictImport.writeFailures[0]!;
      assert.equal(conflictFailure.error.code, "ltm_source_identity_conflict");
      assert.ok(
        conflictFailure.title.length <= 240,
        `failure title must not exceed 240 chars, got length: ${conflictFailure.title.length}`,
      );
      assert.ok(
        conflictFailure.error.message.includes(conflictFailure.title),
        "error message should include the bounded title",
      );
      chats.pop();
    },
    [() => releaseRuntime?.(), () => rm(dataDir, { recursive: true, force: true })],
  );
  process.stdout.write(
    "Long-Term Memory Conversation summary import regression: coercion, ordering, mode coverage, and idempotency ok\n",
  );
}

void runRegressionToCompletion("long-term-memory-conversation-summary-import", main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
