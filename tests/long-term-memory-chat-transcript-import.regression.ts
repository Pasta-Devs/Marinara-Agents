import assert from "node:assert/strict";
import { mock } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runRegressionToCompletion, runWithSafeCleanup } from "./regression-helpers.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";

type FixtureMessage = {
  id: string;
  chatId: string;
  role: string;
  characterId: string | null;
  content: string;
  activeSwipeIndex: number;
  extra: unknown;
  createdAt: string;
  agentContent?: string;
};

function message(chatId: string, id: string, role: string, content: string, extra: unknown = {}): FixtureMessage {
  return {
    id,
    chatId,
    role,
    characterId: role === "assistant" ? "character-kirei" : null,
    content,
    activeSwipeIndex: 0,
    extra,
    createdAt: "2026-10-27T00:00:00.000Z",
  };
}

const roleplayChat = {
  id: "chat-roleplay",
  name: "Moon Vault",
  mode: "roleplay",
  characterIds: ["character-kirei"],
  groupId: null as string | null,
  personaId: null,
  connectionId: null,
  metadata: {},
  lastMessageAt: null,
  updatedAt: "2026-10-27T00:00:00.000Z",
};
const conversationChat = { ...roleplayChat, id: "chat-conversation", name: "Kitchen", mode: "conversation" };
const mariChat = { ...roleplayChat, id: "chat-mari", name: "Lesson", characterIds: ["__professor_mari__"] };
const branchChat = { ...roleplayChat, id: "chat-branch", name: "Branch", groupId: "group-branches" };
const branchSiblingChat = { ...branchChat, id: "chat-branch-sibling", name: "Branch sibling" };
const divergedChatA = { ...roleplayChat, id: "chat-diverged-a", name: "Draft A", groupId: "group-diverged" };
const divergedChatB = { ...divergedChatA, id: "chat-diverged-b", name: "Draft B" };

async function main() {
  const [
    { configurePackageRuntime },
    {
      previewPackageInterop,
      sourcePackageDetails,
      importPackageInterop,
      transcriptPieces,
      handHiddenRuns,
      loadChatStoryTimeSources,
      stampPieceStoryTime,
    },
    {
      ltmHandHiddenRunsResponseSchema,
      ltmHandHiddenRunFullResponseSchema,
      ltmImportSourceNotesResponseSchema,
      ltmInteropPreviewRequestSchema,
      ltmInteropPreviewResponseSchema,
    },
    { LongTermMemoryStorage },
    { getLtmExtractionConfig, ltmExtractionConfigPath, updateLtmExtractionConfig },
    {
      armLtmAutoImport,
      isFinishedSummary,
      isLtmAutoImportArmed,
      retryLtmAutoImport,
      LTM_AUTO_IMPORT_QUIET_MS,
      LTM_AUTO_IMPORT_RETRY_MS,
    },
    { readLtmDebugLog },
    { LongTermMemoryDraftStore },
    { setLtmSourcesHidden },
    { projectLongTermMemoryDraftReview },
    { applyLongTermMemoryDraft },
    { projectLtmDraftOntoNotes },
  ] = await Promise.all([
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/sources/interop.ts"),
    import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/storage.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/extraction-config.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/sources/auto-import-job.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/maintenance/debug-log.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/draft-store.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/hidden-sources.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/draft-review.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/reconciliation.ts"),
    import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/drafts/draft-projector.ts"),
  ]);

  const speaker = (row: FixtureMessage) => row.role;
  const pieces = transcriptPieces(
    [
      message("c", "m1", "user", "Hello."),
      message("c", "m2", "assistant", "Hidden reply.", { hiddenFromAI: true }),
      { ...message("c", "m3", "assistant", "Shown text."), agentContent: "[Private whisper to Kirei: a secret]" },
      message("c", "m4", "user", "x".repeat(23_990)),
      message("c", "m5", "user", "y".repeat(50_000)),
      message("c", "m6", "user", "   "),
      message("c", "m7", "narrator", "After."),
      message("c", "m8", "assistant", "Only some see this.", { hiddenFromAICharacterIds: ["character-kirei"] }),
      message("c", "m9", "user", "/roll", { commandOnly: true }),
    ],
    speaker,
  );
  assert.deepEqual(
    pieces.map(({ entryId, first, last }) => ({ entryId, first, last })),
    [
      { entryId: "m1", first: 1, last: 3 },
      { entryId: "m4", first: 4, last: 4 },
      { entryId: "m5", first: 5, last: 5 },
      { entryId: "m5:part:2", first: 5, last: 5 },
      { entryId: "m5:part:3", first: 5, last: 5 },
      { entryId: "m7", first: 7, last: 7 },
    ],
    "pieces start at their first message, number every message and split an oversized one",
  );
  assert.equal(
    pieces[0]?.content,
    "user: Hello.\n\nassistant: Hidden reply.\n\nassistant: Shown text.",
    "the public content wins over agentContent's whispers and a message hidden from the AI is read like a visible one",
  );
  assert.ok(
    pieces.every((piece) => piece.content.length <= 24_000),
    "no piece exceeds the 24,000 character cap",
  );
  assert.equal(
    pieces
      .slice(2, 5)
      .map((piece) => piece.content)
      .join(""),
    `user: ${"y".repeat(50_000)}`,
  );
  const short = ["s1", "s2", "s3"].map((id) => message("c", id, "user", id));
  assert.deepEqual(
    transcriptPieces(short, speaker, (id) => id === "s3").map(({ entryId, first, last }) => ({ entryId, first, last })),
    [
      { entryId: "s1", first: 1, last: 2 },
      { entryId: "s3", first: 3, last: 3 },
    ],
    "an imported piece's first message starts its piece again",
  );
  short[1] = message("c", "s2", "user", "s2", { hiddenFromAICharacterIds: ["character-kirei"] });
  assert.deepEqual(
    transcriptPieces(short, speaker, (id) => id === "s2").map(({ entryId, first, last }) => ({ entryId, first, last })),
    [
      { entryId: "s1", first: 1, last: 1 },
      { entryId: "s2", first: 3, last: 3 },
    ],
    "a skipped first message still names the piece its next readable message starts",
  );
  const detailedPieces = transcriptPieces(
    [
      message("c", "h1", "user", "Hello."),
      message("c", "h2", "user", "x".repeat(11_990)),
      message("c", "h3", "user", "y".repeat(30_000)),
    ],
    speaker,
    () => false,
    12_000,
  );
  assert.deepEqual(
    detailedPieces.map(({ entryId }) => entryId),
    ["h1", "h2", "h3", "h3:part:2", "h3:part:3"],
    "a 12,000 cap starts pieces sooner and splits an oversized message into parts",
  );
  assert.ok(
    detailedPieces.every((piece) => piece.content.length <= 12_000),
    "no piece exceeds the 12,000 character cap",
  );

  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-chat-transcript-"));
  const root = join(dataDir, "long-term-memory");
  const chats = [roleplayChat, conversationChat, mariChat, branchChat, branchSiblingChat, divergedChatA, divergedChatB];
  // A first message this long closes its piece, so each ending below is a piece of its own.
  const sharedOpening = "x".repeat(23_990);
  const messages = new Map<string, FixtureMessage[]>([
    [
      roleplayChat.id,
      [
        message(roleplayChat.id, "r1", "user", "I open the Moon Vault.", { personaSnapshot: { name: "Aster" } }),
        message(roleplayChat.id, "r2", "assistant", "The Moon Vault hums."),
        message(roleplayChat.id, "r3", "narrator", "Dust settles."),
        message(roleplayChat.id, "r4", "system", "Scene note."),
      ],
    ],
    [conversationChat.id, [message(conversationChat.id, "k1", "user", "I like nikujaga.")]],
    [mariChat.id, [message(mariChat.id, "p1", "user", "Teach me.")]],
    [branchChat.id, [message(branchChat.id, "b1", "user", "The shared beginning.")]],
    [branchSiblingChat.id, [message(branchSiblingChat.id, "b1-copy", "user", "The shared beginning.")]],
    [
      divergedChatA.id,
      [
        message(divergedChatA.id, "d1", "user", sharedOpening),
        message(divergedChatA.id, "d2", "assistant", "Ending A."),
      ],
    ],
    [
      divergedChatB.id,
      [
        message(divergedChatB.id, "d1-copy", "user", sharedOpening),
        message(divergedChatB.id, "d2-b", "assistant", "Ending B."),
      ],
    ],
  ]);
  // An Engine that lists Advanced Memory scene recaps: this package no longer reads them, so a chat using Advanced
  // Memory still imports its own rolling summaries and messages.
  const advancedMemoryHost = {
    async listChatSummaries() {
      return {
        advancedMemory: [
          {
            id: "scene-1",
            kind: "scene",
            title: "Scene 1",
            content: "Recap prose.",
            startMessageId: "u1",
            endMessageId: "u2",
            audienceCharacterIds: [],
            sourceFingerprint: "fp-1",
            updatedAt: "2026-10-31T00:00:00.000Z",
            memory: "## world_fact\nFact: The Moon Vault hums at night.",
          },
        ],
      };
    },
  };
  // World State snapshots per chat, in message order, on swipe 0 unless set. An Engine without listGameStates offers
  // only the newest.
  const gameStates = new Map<
    string,
    Array<{ messageId: string; swipeIndex?: number; date: string | null; time: string | null }>
  >();
  const onSwipe = (chatId: string) => (gameStates.get(chatId) ?? []).map((row) => ({ swipeIndex: 0, ...row }));
  let hostListsGameStates = true;
  let gameStatesFail = false;
  // A chat whose messages cannot be read.
  let messagesFailFor: string | undefined;
  // Runs while an import reads World State, after it listed the vault's notes and before it writes them.
  let duringImport: (() => Promise<void>) | undefined;
  let releaseRuntime: (() => void) | undefined;
  let messageReads = 0;
  // Each extraction prompt, and the units the fixture model answers it with.
  const prompts: any[] = [];
  let respond: (prompt: any) => unknown[] = () => [];
  // "length" answers as a model that hit its output limit.
  let finishReason = "stop";
  await runWithSafeCleanup(
    "Long-Term Memory chat transcript import",
    async () => {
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
              fitContext(fitMessages: any[], options: { maxTokens?: number }) {
                return {
                  messages: fitMessages,
                  maxTokens: options.maxTokens,
                  estimatedTokensBefore: 20,
                  estimatedTokensAfter: 20,
                  trimmed: false,
                };
              },
              async chatComplete(promptMessages: Array<{ content: string }>) {
                const prompt = JSON.parse(promptMessages.at(-1)!.content);
                prompts.push(prompt);
                return { content: JSON.stringify({ summary: "", units: respond(prompt) }), finishReason };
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
            if (chatId === messagesFailFor) throw new Error("Message table is locked");
            messageReads += 1;
            return messages.get(chatId) ?? [];
          },
          async getGameState(chatId: string) {
            if (gameStatesFail) throw new Error("World State table is locked");
            await duringImport?.();
            return onSwipe(chatId).at(-1) ?? null;
          },
          get listGameStates() {
            return hostListsGameStates
              ? async (chatId: string) => {
                  if (gameStatesFail) throw new Error("World State table is locked");
                  await duringImport?.();
                  return onSwipe(chatId);
                }
              : undefined;
          },
          ...advancedMemoryHost,
        },
        resources: {
          async listCharacters() {
            return [{ id: "character-kirei", data: { name: "Kirei" }, comment: "" }];
          },
          async listPersonas() {
            return [];
          },
          async listLorebooks() {
            return [];
          },
        },
      });

      const preview = ltmInteropPreviewResponseSchema.parse(
        await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root),
      );
      assert.deepEqual(
        preview.samples.map(({ sourceId, title, importMode, status, messageRange }) => ({
          sourceId,
          title,
          importMode,
          status,
          messageRange,
        })),
        [
          {
            sourceId: "chat-roleplay:messages:r1",
            title: "Moon Vault, messages 1-4",
            importMode: "roleplay",
            status: "pending",
            messageRange: { chatName: "Moon Vault", first: 1, last: 4 },
          },
        ],
        "a chat's messages preview in that chat's mode, with its range as data for the row",
      );
      const details = await sourcePackageDetails(
        { source: "messages", sourceIds: ["chat-roleplay:messages:r1"], sourceScope: { chatId: roleplayChat.id } },
        root,
      );
      assert.equal(
        details.details[0]?.content,
        "Aster: I open the Moon Vault.\n\nKirei: The Moon Vault hums.\n\nNarrator: Dust settles.\n\nSystem: Scene note.",
        "speakers use the persona snapshot, character names and fixed labels",
      );

      const allChats = await previewPackageInterop({ source: "messages", includeOutOfScope: true, limit: 100 }, root);
      assert.ok(
        allChats.samples.every((sample) => !sample.sourceId.startsWith("chat-mari:")),
        "Professor Mari chats are never a source",
      );
      assert.equal(
        allChats.samples.find((sample) => sample.sourceId.startsWith("chat-conversation:"))?.importMode,
        "conversation",
      );
      messageReads = 0;
      const scoped = await previewPackageInterop(
        { source: "messages", sourceScope: { chatId: conversationChat.id }, limit: 100 },
        root,
      );
      assert.deepEqual(
        scoped.samples.map((sample) => sample.sourceId),
        ["chat-conversation:messages:k1"],
        "a source scope limits messages to its chats",
      );
      assert.deepEqual(
        scoped.samples[0]?.messageRange,
        { chatName: "Kitchen", first: 1, last: 1 },
        "a single-message piece has first equal to last",
      );
      assert.equal(messageReads, 1, "a scoped preview reads only its chat's messages");

      const branchPreview = await previewPackageInterop(
        { source: "messages", sourceScope: { groupIds: ["group-branches"] }, limit: 100 },
        root,
      );
      assert.equal(branchPreview.samples.length, 1, "identical branch messages preview once per chat group");
      // #2731: hiding the copy the list did not pick still hides the group's row, under the hidden copy's id.
      const branchIds = async (hidden?: boolean) =>
        (
          await previewPackageInterop(
            { source: "messages", sourceScope: { groupIds: ["group-branches"] }, limit: 100, hidden },
            root,
          )
        ).samples.map((sample) => sample.sourceId);
      const otherCopy = [`${branchChat.id}:messages:b1`, `${branchSiblingChat.id}:messages:b1-copy`].find(
        (id) => id !== branchPreview.samples[0]!.sourceId,
      )!;
      assert.equal(await setLtmSourcesHidden(root, "messages", [otherCopy], true), 1);
      assert.deepEqual(
        [await branchIds(), await branchIds(true)],
        [[], [otherCopy]],
        "a hidden copy of an identical piece keeps the row on the Hidden tab",
      );
      assert.equal(await setLtmSourcesHidden(root, "messages", [otherCopy], false), 1);

      const diverged = (branchChatId?: string, extra: { cursor?: string; limit?: number } = {}) =>
        previewPackageInterop(
          ltmInteropPreviewRequestSchema.parse({
            source: "messages",
            sourceScope: { groupIds: ["group-diverged"] },
            branchChatId,
            ...extra,
          }),
          root,
        );
      const sharedRow = "chat-diverged-a:messages:d1";
      assert.deepEqual(
        (await diverged()).samples.map((sample) => sample.sourceId),
        [sharedRow, "chat-diverged-a:messages:d2", "chat-diverged-b:messages:d2-b"],
        "without a branch the group lists the shared piece once and both endings",
      );
      const branchA = await diverged(divergedChatA.id);
      assert.deepEqual(
        branchA.samples.map((sample) => sample.sourceId),
        [sharedRow, "chat-diverged-a:messages:d2"],
        "a branch lists the shared piece and its own ending only",
      );
      assert.deepEqual(branchA.totals, { matches: 2, ready: 2, imported: 0 }, "totals follow the branch filter");
      assert.deepEqual(
        (await diverged(divergedChatB.id)).samples.map((sample) => sample.sourceId),
        [sharedRow, "chat-diverged-b:messages:d2-b"],
        "the shared piece also lists under the other branch, next to that branch's own ending",
      );
      assert.equal((await diverged(conversationChat.id)).totals.matches, 0, "a chat outside the group has no rows");
      const firstPage = await diverged(divergedChatA.id, { limit: 1 });
      assert.deepEqual(
        firstPage.samples.map((sample) => sample.sourceId),
        [sharedRow],
      );
      assert.ok(firstPage.nextCursor, "a branch page that has more returns a cursor");
      await assert.rejects(
        diverged(divergedChatB.id, { limit: 1, cursor: firstPage.nextCursor! }),
        /cursor is invalid/,
        "a cursor belongs to the branch it was issued for",
      );
      assert.deepEqual(
        (await diverged(divergedChatA.id, { limit: 1, cursor: firstPage.nextCursor! })).samples.map(
          (sample) => sample.sourceId,
        ),
        ["chat-diverged-a:messages:d2"],
        "the same branch continues from its cursor",
      );

      const imported = ltmImportSourceNotesResponseSchema.parse(
        await importPackageInterop(
          {
            source: "messages",
            chatId: roleplayChat.id,
            sourceIds: ["chat-roleplay:messages:r1"],
            destinationScope: { characterIds: ["character-kirei"] },
            extract: true,
            limit: 100,
          },
          root,
          new AbortController().signal,
        ),
      );
      const note = imported.imported[0]?.note;
      assert.ok(note, "the message piece becomes a source note");
      assert.deepEqual(note.provenance, { kind: "chat_transcript", sourceId: roleplayChat.id, entryId: "r1" });
      assert.deepEqual(note.modes, ["roleplay"], "a chat source keeps its chat's mode");
      assert.ok(note.scope.chatIds?.includes(roleplayChat.id), "the source note stays attached to its chat");
      assert.ok(note.scope.characterIds?.includes("character-kirei"), "the destination scope is linked");
      assert.ok(note.tags.includes("imported_chat_messages"));
      assert.ok(
        !note.sections.source?.evidence?.some((item) => item.startsWith("piece_size:")),
        "a Standard piece records no size, so its evidence and fingerprint stay as before",
      );

      const roleplayMessages = messages.get(roleplayChat.id)!;
      roleplayMessages.push(message(roleplayChat.id, "r5", "user", "z".repeat(23_960)));
      roleplayMessages.push(message(roleplayChat.id, "r6", "assistant", "The vault closes."));
      const grown = await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root);
      assert.deepEqual(
        grown.samples.map(({ sourceId, status, freshness }) => ({ sourceId, status, freshness })),
        [
          { sourceId: "chat-roleplay:messages:r1", status: "imported", freshness: "current" },
          { sourceId: "chat-roleplay:messages:r5", status: "pending", freshness: "new" },
        ],
        "new messages that overflow the last piece start a new one and keep the earlier piece current",
      );
      roleplayMessages.splice(4);
      roleplayMessages.push(message(roleplayChat.id, "r5", "assistant", "The vault closes."));
      const appended = await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root);
      assert.deepEqual(
        appended.samples.map(({ sourceId, status, freshness }) => ({ sourceId, status, freshness })),
        [{ sourceId: "chat-roleplay:messages:r1", status: "imported", freshness: "source_updated" }],
        "a message that fits the last piece marks only that piece updated",
      );

      roleplayMessages.splice(4);
      roleplayMessages.push(message(roleplayChat.id, "r5", "user", "z".repeat(23_900)));
      roleplayMessages.push(message(roleplayChat.id, "r6", "assistant", "The vault closes."));
      await importPackageInterop(
        {
          source: "messages",
          chatId: roleplayChat.id,
          sourceIds: ["chat-roleplay:messages:r5"],
          destinationScope: { characterIds: ["character-kirei"] },
          extract: true,
          limit: 100,
        },
        root,
        new AbortController().signal,
      );
      roleplayMessages.splice(1, 1);
      const deleted = await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root);
      assert.deepEqual(
        deleted.samples.map(({ sourceId, status, freshness }) => ({ sourceId, status, freshness })),
        [
          { sourceId: "chat-roleplay:messages:r1", status: "imported", freshness: "source_updated" },
          { sourceId: "chat-roleplay:messages:r5", status: "imported", freshness: "current" },
        ],
        "deleting an earlier message keeps a later imported piece's cut, renumbered, instead of pulling it into the earlier one; its text did not change, so it is not read again",
      );
      roleplayMessages[3] = message(roleplayChat.id, "r5", "user", "z".repeat(23_900), { hiddenFromAI: true });
      const hidden = await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root);
      assert.deepEqual(
        hidden.samples.map(({ sourceId, status, freshness }) => ({ sourceId, status, freshness })),
        [
          { sourceId: "chat-roleplay:messages:r1", status: "imported", freshness: "source_updated" },
          { sourceId: "chat-roleplay:messages:r5", status: "imported", freshness: "current" },
        ],
        "hiding an imported piece's first message from the AI changes nothing: hidden messages are read",
      );
      roleplayMessages[3] = message(roleplayChat.id, "r5", "user", "z".repeat(23_900), {
        hiddenFromAI: true,
        visibilityManual: true,
      });
      assert.deepEqual(
        (await previewPackageInterop({ source: "messages", chatId: roleplayChat.id, limit: 100 }, root)).samples.map(
          ({ sourceId, status }) => ({ sourceId, status }),
        ),
        [
          { sourceId: "chat-roleplay:messages:r1", status: "imported" },
          { sourceId: "chat-roleplay:messages:r5", status: "imported" },
        ],
        "hiding an imported piece's first message by hand keeps the piece's id and leaves the hidden message out of the list, without a collision",
      );

      // A chat's second piece starts from the first piece's tail, events and open thread.
      const sealChat = { ...roleplayChat, id: "chat-pieces", name: "Seal" };
      chats.push(sealChat);
      messages.set(sealChat.id, [
        message(sealChat.id, "s1", "user", `${"x".repeat(23_950)} The seal cracks at dawn.`),
        message(sealChat.id, "s2", "assistant", "The seal holds."),
      ]);
      const unit = (fields: Record<string, unknown>) => ({
        claimKind: "static",
        importance: "major",
        confidence: 0.9,
        salience: 0.8,
        status: "active",
        links: [],
        subjectNames: [],
        ...fields,
      });
      let scenario: "seal" | "leak" | "carry" = "seal";
      respond = (prompt) => {
        const from = { target: prompt.sourceNote.id, relation: "extracted_from" };
        return prompt.sourceText.includes("The seal cracks")
          ? [
              unit({
                bucket: "timeline_event",
                subjectId: "seal_cracks",
                sectionKey: "event",
                title: "The seal cracks",
                text: "The seal cracks at dawn.",
                claimKind: "change",
                links: [from],
              }),
              unit({
                bucket: "thread",
                subjectId: `${scenario}_mystery`,
                sectionKey: "status",
                title: `The ${scenario} mystery`,
                text:
                  scenario === "carry"
                    ? `Nobody knows why the carry began. ${"The elders argue over it. ".repeat(30)}`.trim()
                    : `Nobody knows why the ${scenario} began.`,
              }),
            ]
          : [
              unit({
                bucket: "timeline_event",
                subjectId: "seal_holds",
                sectionKey: "event",
                title: "The seal holds",
                text: "The seal holds despite the crack.",
                claimKind: "change",
                links: [from, { target: prompt.previousPiece.events[0].id, relation: "caused_by" }],
              }),
              ...(scenario === "leak"
                ? [
                    unit({
                      bucket: "timeline_event",
                      subjectId: "seal_leaks",
                      sectionKey: "event",
                      title: "The seal leaks",
                      text: "Light leaks through the seal.",
                      claimKind: "change",
                      links: [from, { target: "timeline_unlisted", relation: "caused_by" }],
                    }),
                  ]
                : []),
              ...(scenario === "carry"
                ? [
                    unit({
                      bucket: "thread",
                      subjectId: prompt.previousPiece.threads[0].subjectId,
                      sectionKey: "status",
                      title: `The ${scenario} mystery`,
                      text: "The crack was made from the inside.",
                    }),
                  ]
                : []),
            ];
      };
      prompts.length = 0;
      await importPackageInterop(
        {
          source: "messages",
          chatId: sealChat.id,
          sourceIds: ["chat-pieces:messages:s1", "chat-pieces:messages:s2"],
          destinationScope: { characterIds: ["character-kirei"] },
          extract: true,
          applyLowRisk: true,
          limit: 100,
        },
        root,
        new AbortController().signal,
      );
      assert.equal(prompts.length, 2, "each piece is extracted once");
      assert.ok(prompts[0].sourceText.includes("The seal cracks"), "the first piece is prepared first");
      assert.equal("previousPiece" in prompts[0], false, "a chat's first piece keeps its prompt");
      const previous = prompts[1].previousPiece;
      assert.ok(previous.tail.endsWith("The seal cracks at dawn."), "the second piece sees the end of the first");
      assert.ok(previous.tail.length <= 3_000, "the tail is bounded");
      assert.deepEqual(
        previous.events.map((event: { id: string; title: string }) => [
          event.id.startsWith("timeline_seal_cracks"),
          event.title,
        ]),
        [[true, "The seal cracks"]],
        "the first piece's events are listed with their ids",
      );
      assert.deepEqual(
        previous.threads.map((thread: { id: string; subjectId: string }) => thread.id.endsWith(thread.subjectId)),
        [true],
        "the first piece's open thread is listed with the subjectId to reuse",
      );
      const sealNotes = await new LongTermMemoryStorage(root).listNotes();
      const linksOf = (id: string) => sealNotes.find((note) => note.id === id)?.links ?? [];
      assert.ok(
        linksOf(sealNotes.find((note) => note.id.startsWith("timeline_seal_holds"))!.id).some(
          (link) => link.target === previous.events[0].id && link.relation === "caused_by",
        ),
        "a cause listed from the previous piece is linked and committed",
      );

      // Each of these runs on its own chat, so one scenario's committed memories cannot change another's prompt.
      const importPieces = (
        chatId: string,
        first: string,
        second: string,
        applyLowRisk: boolean | "unset" = true,
        importRoot = root,
        metadata: Record<string, unknown> = {},
      ): Promise<any> => {
        chats.push({ ...sealChat, id: chatId, metadata });
        messages.set(chatId, [
          message(chatId, first, "user", `${"x".repeat(23_950)} The seal cracks at dawn.`),
          message(chatId, second, "assistant", "The seal holds."),
        ]);
        return importPackageInterop(
          {
            source: "messages",
            chatId,
            sourceIds: [`${chatId}:messages:${first}`, `${chatId}:messages:${second}`],
            destinationScope: { characterIds: ["character-kirei"] },
            extract: true,
            applyLowRisk: applyLowRisk === "unset" ? undefined : applyLowRisk,
            limit: 100,
          },
          importRoot,
          new AbortController().signal,
        );
      };
      scenario = "leak";
      const leaked = await importPieces("chat-leak", "l1", "l2");
      assert.equal(
        leaked.imported[1].diagnostics.some(
          (item: { details?: { linkTarget?: string } }) => item.details?.linkTarget === "timeline_unlisted",
        ),
        true,
        "a link to an id the prompt did not list is still rejected",
      );
      // Continuing a listed thread rewrites it in place, which apply will not do beside other changes: the piece
      // keeps its draft for review instead of failing.
      scenario = "carry";
      const continued = await importPieces("chat-thread", "t1", "t2");
      assert.equal(continued.imported[1].extractionStatus, "succeeded", "a continued thread does not fail its piece");
      const listedThread = prompts.at(-1).previousPiece.threads[0].id;
      const listedText = prompts.at(-1).previousPiece.threads[0].text;
      assert.ok(listedText.length > 600 && listedText.endsWith("argue over it."), "a listed thread is shown whole");
      assert.deepEqual(
        continued.imported[1].draft.mutations
          .filter((mutation: any) => (mutation.noteId ?? mutation.note?.id)?.startsWith("thread_"))
          .map((mutation: any) => [mutation.kind, mutation.noteId ?? mutation.note.id]),
        [["update_section", listedThread]],
        "reusing the listed subjectId updates that thread instead of adding another",
      );

      const noteIdOf = (mutation: any): string => mutation.noteId ?? mutation.note?.id;
      // Threads: piece 1 opens two, piece 2 resolves one and piece 3 adds nothing. Piece 4 still sees the open one,
      // though piece 3 did not touch it, and closes it; the resolved one is listed to no later piece.
      respond = (prompt) => {
        const thread = (subjectId: string, title: string, text: string, status = "active") =>
          unit({ bucket: "thread", subjectId, sectionKey: "status", title, text, status });
        const listed = (title: string) =>
          prompt.previousPiece?.threads.find((item: { title: string }) => item.title === title)?.subjectId;
        if (prompt.sourceText.includes("The bell rings twice")) {
          return [
            thread("bell_mystery", "Who rings the bell", "Nobody knows who rings the bell at night."),
            thread("ferry_mystery", "Where the ferry went", "The ferry left without its pilot."),
          ];
        }
        if (prompt.sourceText.includes("The ferry returns") && listed("Where the ferry went")) {
          return [
            thread(
              listed("Where the ferry went"),
              "Where the ferry went",
              "The ferry came back on the tide.",
              "resolved",
            ),
          ];
        }
        if (prompt.sourceText.includes("The ringer confesses") && listed("Who rings the bell")) {
          return [
            thread(listed("Who rings the bell"), "Who rings the bell", "The old keeper rang the bell.", "resolved"),
          ];
        }
        return [];
      };
      const threadChat = "chat-thread-chain";
      chats.push({ ...sealChat, id: threadChat });
      messages.set(threadChat, [
        message(threadChat, "b1", "user", `${"x".repeat(23_950)} The bell rings twice.`),
        message(threadChat, "b2", "assistant", `${"y".repeat(23_950)} The ferry returns.`),
        message(threadChat, "b3", "user", `${"z".repeat(23_950)} The fog lifts.`),
        message(threadChat, "b4", "assistant", "The ringer confesses."),
      ]);
      prompts.length = 0;
      const chained = (await importPackageInterop(
        {
          source: "messages",
          chatId: threadChat,
          sourceIds: ["b1", "b2", "b3", "b4"].map((id) => `${threadChat}:messages:${id}`),
          destinationScope: { characterIds: ["character-kirei"] },
          extract: true,
          applyLowRisk: false,
          limit: 100,
        },
        root,
        new AbortController().signal,
      )) as any;
      assert.equal(chained.imported.length, 4, "the chat imports as four pieces");
      const listedTitles = (index: number) =>
        prompts[index].previousPiece.threads.map(({ title }: { title: string }) => title).sort();
      assert.deepEqual(listedTitles(1), ["Where the ferry went", "Who rings the bell"], "piece 2 lists both threads");
      assert.deepEqual(listedTitles(2), ["Who rings the bell"], "a thread piece 2 resolved is not listed to piece 3");
      assert.deepEqual(
        listedTitles(3),
        ["Who rings the bell"],
        "piece 4 lists the thread piece 1 opened, though piece 3 did not touch it",
      );
      const bellId = prompts[3].previousPiece.threads[0].id;
      const fourthThreads = (chained.imported[3].draft?.mutations ?? []).filter((mutation: any) =>
        noteIdOf(mutation)?.startsWith("thread_"),
      );
      assert.ok(
        fourthThreads.length && fourthThreads.every((mutation: any) => noteIdOf(mutation) === bellId && !mutation.note),
        `piece 4 closes the listed thread instead of opening another: ${JSON.stringify(fourthThreads)}`,
      );
      assert.ok(
        fourthThreads.some((mutation: any) => mutation.status === "resolved" || mutation.patch?.status === "resolved"),
        `piece 4 resolves the thread: ${JSON.stringify(fourthThreads)}`,
      );

      // Characters and relationships: piece 1 saves full names and piece 2 nothing. Piece 3 calls them by first
      // name, and its units update piece 1's memories, still waiting in Review, instead of creating others. A first
      // name two listed characters share binds to neither.
      let secondMira = false;
      respond = (prompt) => {
        const from = { target: prompt.sourceNote.id, relation: "extracted_from" };
        const character = (name: string, text: string) =>
          unit({
            bucket: "character_fact",
            subjectId: name.toLowerCase().replace(/ /g, "_"),
            sectionKey: "traits",
            title: `${name} traits`,
            text,
            subjectNames: [name],
            links: [from],
          });
        if (prompt.sourceText.includes("meets Tom Reed")) {
          return [
            character("Mira Vance", "Mira Vance is a lamplighter."),
            character("Tom Reed", "Tom Reed guards the gate."),
            ...(secondMira ? [character("Mira Holt", "Mira Holt is a ferrywoman.")] : []),
            unit({
              bucket: "relationship_state",
              subjectId: "mira_vance_tom_reed",
              sectionKey: "status",
              title: "Mira Vance and Tom Reed",
              text: "Mira Vance and Tom Reed trust each other.",
              subjectNames: ["Mira Vance", "Tom Reed"],
              links: [from],
            }),
          ];
        }
        if (!prompt.sourceText.includes("Mira lights")) return [];
        return [
          character("Mira", "Mira keeps one lamp lit all night."),
          unit({
            bucket: "relationship_state",
            subjectId: "mira_tom",
            sectionKey: "status",
            title: "Mira and Tom",
            text: "Mira and Tom share the night watch.",
            subjectNames: ["Mira", "Tom"],
            links: [from],
          }),
        ];
      };
      const importNamedPieces = (chatId: string) => {
        chats.push({ ...sealChat, id: chatId });
        messages.set(chatId, [
          message(
            chatId,
            "m1",
            "user",
            `${secondMira ? "Mira Holt rows past. " : ""}${"x".repeat(23_900)} Mira Vance meets Tom Reed at the gate.`,
          ),
          message(chatId, "m2", "assistant", `${"y".repeat(23_950)} The night passes quietly.`),
          message(chatId, "m3", "assistant", "Mira lights a lamp for Tom."),
        ]);
        prompts.length = 0;
        return importPackageInterop(
          {
            source: "messages",
            chatId,
            sourceIds: ["m1", "m2", "m3"].map((id) => `${chatId}:messages:${id}`),
            destinationScope: { chatId },
            extract: true,
            applyLowRisk: false,
            limit: 100,
          },
          root,
          new AbortController().signal,
        ) as Promise<any>;
      };
      const named = await importNamedPieces("chat-names");
      assert.equal(named.imported.length, 3, "the chat imports as three pieces");
      const createdByFirst = named.imported[0].draft.mutations.filter((mutation: any) => mutation.note);
      const idOf = (type: string, title: string) =>
        createdByFirst.find((mutation: any) => mutation.note.type === type && mutation.note.title.startsWith(title))
          ?.note.id;
      const miraVance = idOf("character", "Mira Vance");
      const relationship = createdByFirst.find((mutation: any) => mutation.note.type === "relationship")?.note.id;
      assert.ok(miraVance && relationship, "piece 1 saves Mira Vance and her relationship with Tom Reed");
      assert.deepEqual(
        prompts[2].previousPiece.characters.map(({ id }: { id: string }) => id).sort(),
        [miraVance, idOf("character", "Tom Reed")].sort(),
        "piece 3 lists the characters piece 1 saved, though piece 2 saved none",
      );
      assert.deepEqual(
        prompts[2].previousPiece.relationships.map(({ id }: { id: string }) => id),
        [relationship],
      );
      // Issue #2733: piece 3 names Mira, so it sees what her memory already says; piece 2 names nobody and sees none.
      assert.equal(
        prompts[2].previousPiece.characters.find(({ id }: { id: string }) => id === miraVance)?.savedSections?.traits,
        "- Mira Vance is a lamplighter.",
        `piece 3 shows Mira Vance's saved traits: ${JSON.stringify(prompts[2].previousPiece.characters)}`,
      );
      assert.match(prompts[2].previousPiece.savedSectionsRule, /Add only facts that are new or changed/);
      assert.ok(
        prompts[1].previousPiece.characters.every((item: { savedSections?: unknown }) => !item.savedSections),
        "a piece that names no listed character shows no saved sections",
      );
      const thirdMutations = named.imported[2].draft?.mutations ?? [];
      assert.deepEqual(
        thirdMutations
          .filter((mutation: any) => mutation.note?.type === "character" || mutation.note?.type === "relationship")
          .map(noteIdOf),
        [],
        `a first name creates no second character or relationship: ${JSON.stringify(thirdMutations)}`,
      );
      assert.deepEqual(
        [...new Set(thirdMutations.map(noteIdOf))].filter((id) => id === miraVance || id === relationship).sort(),
        [miraVance, relationship].sort(),
        "the first name updates the full-name character and its relationship",
      );

      secondMira = true;
      const shared = await importNamedPieces("chat-names-shared");
      const sharedFirst = shared.imported[0].draft.mutations.filter(
        (mutation: any) => mutation.note?.type === "character",
      );
      assert.equal(sharedFirst.length, 3, "piece 1 saves Mira Vance, Mira Holt and Tom Reed");
      const miras = sharedFirst.filter((mutation: any) => mutation.note.title.startsWith("Mira")).map(noteIdOf);
      assert.deepEqual(
        prompts[2].previousPiece.characters
          .map(({ id }: { id: string }) => id)
          .filter((id: string) => miras.includes(id))
          .sort(),
        [...miras].sort(),
        "piece 3 lists both Miras",
      );
      const sharedThird = shared.imported[2].draft?.mutations ?? [];
      assert.deepEqual(
        sharedThird.filter(
          (mutation: any) =>
            miras.includes(noteIdOf(mutation)) ||
            mutation.note?.type === "character" ||
            mutation.note?.type === "relationship",
        ),
        [],
        `a first name two listed characters share binds to neither and creates nothing: ${JSON.stringify(sharedThird)}`,
      );
      assert.ok(
        shared.imported[2].diagnostics.some(
          (diagnostic: any) =>
            diagnostic.code === "ambiguous_subject_identity" && diagnostic.details?.subjectNames?.includes("Mira"),
        ),
        `the shared first name goes to an identity choice: ${JSON.stringify(shared.imported[2].diagnostics)}`,
      );

      // World and tone memories: a later piece lists the chat's existing ones, and reusing a listed subjectId grows
      // that note instead of saving the same rule again. A different subjectId still creates a note. With the first
      // piece's draft still waiting in Review, the second piece lists and grows its memories all the same. A doubled
      // full stop in unit text is made single; an ellipsis stays.
      let worldMode: "reuse" | "new" | "pending" = "reuse";
      respond = (prompt) => {
        const from = { target: prompt.sourceNote.id, relation: "extracted_from" };
        if (prompt.sourceText.includes("The seal cracks")) {
          return [
            unit({
              bucket: "world_fact",
              subjectId: "front_rule",
              sectionKey: "facts",
              title: "Rule of the Front",
              text: "Nobody crosses the Front . . . after dark.",
              links: [from],
            }),
            unit({
              bucket: "tone",
              subjectId: "dread",
              sectionKey: "observations",
              title: "Creeping Dread",
              text: "The story keeps a creeping dread...",
              links: [from],
            }),
          ];
        }
        const listed = prompt.existingWorld?.[0];
        return [
          unit({
            bucket: "world_fact",
            subjectId: worldMode === "new" ? "salt_roads" : listed.subjectId,
            sectionKey: "facts",
            title: worldMode === "new" ? "The Salt Roads" : "Rule of the Front",
            text: worldMode === "new" ? "The salt roads belong to the guild." : "Patrols enforce the Front's curfew. .",
            links: [from],
          }),
          unit({
            bucket: "tone",
            subjectId: prompt.existingTone[0].subjectId,
            sectionKey: "observations",
            title: "Creeping Dread",
            text: "The dread deepens near the Front..",
            links: [from],
          }),
        ];
      };
      for (const mode of ["reuse", "new", "pending"] as const) {
        worldMode = mode;
        const chatId = `chat-world-${mode}`;
        prompts.length = 0;
        // Its own store, so no other scenario's world or tone memories sit in the scope.
        const worldRoot = join(dataDir, `world-${mode}`, "long-term-memory");
        const worldImport = await importPieces(chatId, `${mode}-1`, `${mode}-2`, mode !== "pending", worldRoot);
        assert.equal("existingWorld" in prompts[0], false, "a scope with no world memories omits the list");
        assert.equal("existingTone" in prompts[0], false, "a scope with no tone memories omits the list");
        assert.deepEqual(
          (prompts[1].existingWorld ?? []).map((item: { title: string }) => item.title),
          ["Rule of the Front"],
          "the second piece lists the world memory the first saved",
        );
        assert.deepEqual(
          (prompts[1].existingTone ?? []).map((item: { title: string }) => item.title),
          ["Creeping Dread"],
          "the second piece lists the tone memory the first saved",
        );
        if (mode === "pending") {
          const typed = (index: number) =>
            (worldImport.imported[index].draft?.mutations ?? []).filter((mutation: any) =>
              /^(world|tone)_/.test(noteIdOf(mutation) ?? ""),
            );
          const firstIds = typed(0)
            .filter((mutation: any) => mutation.note)
            .map(noteIdOf)
            .sort();
          assert.equal(firstIds.length, 2, "the first piece's draft creates one world and one tone memory");
          const firstTone = typed(0).find((mutation: any) => mutation.note?.type === "tone");
          assert.equal(
            firstTone?.note.sections.profile?.text,
            "Tone profile: The story keeps a creeping dread...",
            "a tone profile ending in an ellipsis gets no extra full stop",
          );
          assert.equal(
            (await new LongTermMemoryStorage(worldRoot).listNotes()).some((note) => /^(world|tone)_/.test(note.id)),
            false,
            "the first piece's memories are still waiting in Review",
          );
          const second = typed(1);
          assert.deepEqual(
            second.filter((mutation: any) => mutation.note),
            [],
            `the second piece creates no second world or tone memory: ${JSON.stringify(second)}`,
          );
          assert.deepEqual(
            [...new Set(second.map(noteIdOf))].sort(),
            firstIds,
            "the second piece grows the first piece's pending world and tone memories",
          );
          assert.ok(
            JSON.stringify(second).includes("near the Front.") && !JSON.stringify(second).includes("Front.."),
            `a doubled full stop is made single: ${JSON.stringify(second)}`,
          );
          continue;
        }
        const added = await new LongTermMemoryStorage(worldRoot).listNotes();
        const worlds = added.filter((note) => note.type === "world");
        const tones = added.filter((note) => note.type === "tone");
        assert.equal(tones.length, 1, "the tone memory is updated, not repeated");
        assert.equal(
          worlds.length,
          mode === "reuse" ? 1 : 2,
          mode === "reuse"
            ? "reusing the listed world subjectId adds no world note"
            : "a different rule still creates one",
        );
        if (mode === "reuse") {
          assert.ok(
            JSON.stringify(worlds[0]!.sections).includes("curfew"),
            "the reused world note carries the second piece's claim",
          );
          const worldText = JSON.stringify(worlds[0]!.sections);
          assert.ok(worldText.includes("Front . . . after dark"), `a spaced ellipsis is unchanged: ${worldText}`);
          assert.ok(
            worldText.includes("curfew.") && !worldText.includes("curfew. ."),
            `"word. ." compiles to "word.": ${worldText}`,
          );
          const toneText = JSON.stringify(tones[0]!.sections);
          assert.ok(
            toneText.includes("near the Front.") && !toneText.includes("Front.."),
            `"word.." compiles to "word.": ${toneText}`,
          );
          assert.ok(
            toneText.includes("creeping dread...") && !toneText.includes("dread...."),
            `an ellipsis is unchanged: ${toneText}`,
          );
        }
      }

      // A model with nothing to add must not leave a placeholder memory. Each answer runs on its own store, and a
      // real sentence that merely contains "ignore" is kept.
      const respondBeforePlaceholders = respond;
      for (const [index, placeholder] of ["- ignore", "None."].entries()) {
        respond = (prompt) => {
          const from = { target: prompt.sourceNote.id, relation: "extracted_from" };
          if (prompt.sourceText.includes("The seal cracks")) return [];
          return [
            unit({
              bucket: "timeline_event",
              subjectId: "seal_nothing",
              sectionKey: "event",
              title: "Nothing new",
              text: placeholder,
              claimKind: "change",
              links: [from],
            }),
            unit({
              bucket: "timeline_event",
              subjectId: "guards_ignore",
              sectionKey: "event",
              title: "The guards ignore the warning",
              text: "The guards ignore the warning at the gate.",
              claimKind: "change",
              links: [from],
            }),
          ];
        };
        const placeholderRoot = join(dataDir, `placeholder-${index}`, "long-term-memory");
        const placeholderRun = await importPieces(
          `chat-placeholder-${index}`,
          `p${index}a`,
          `p${index}b`,
          true,
          placeholderRoot,
        );
        const placeholderPiece = placeholderRun.imported[1];
        assert.equal(placeholderPiece.extractionStatus, "succeeded", "a placeholder unit does not fail its piece");
        assert.ok(
          placeholderPiece.diagnostics.some(
            (item: { code: string }) => item.code === "candidate_dropped_placeholder_output",
          ),
          `"${placeholder}" is reported as dropped placeholder output`,
        );
        assert.equal(
          JSON.stringify(placeholderPiece.outcome.droppedCandidates).includes("placeholder_output"),
          true,
          "the unit is dropped as placeholder output",
        );
        const derived = JSON.stringify(
          (await new LongTermMemoryStorage(placeholderRoot).listNotes()).filter((note) => note.type !== "source"),
        );
        assert.equal(derived.includes(placeholder), false, `"${placeholder}" is saved in no memory`);
        assert.equal(derived.includes("The guards ignore the warning at the gate."), true, "a real sentence is kept");
      }

      // A model that answers with nothing but a placeholder says the same as an empty list: the source is read.
      respond = () => [
        unit({
          bucket: "timeline_event",
          subjectId: "nothing_new",
          sectionKey: "event",
          title: "Nothing new",
          text: "- ignore",
          claimKind: "change",
          links: [{ target: "unused", relation: "extracted_from" }],
        }),
      ];
      const onlyPlaceholderRun = await importPieces(
        "chat-only-placeholder",
        "o1",
        "o2",
        true,
        join(dataDir, "only-placeholder", "long-term-memory"),
      );
      assert.deepEqual(
        onlyPlaceholderRun.imported.map((item: any) => [item.extractionStatus, item.markedCurrent]),
        [
          ["succeeded", true],
          ["succeeded", true],
        ],
        "an answer of only placeholders marks the source read instead of failing it every pass",
      );

      // An empty units list is a valid answer: the piece succeeds and its source is marked read with the new
      // fingerprint, which now carries a text-only hash.
      respond = () => [];
      const emptyRoot = join(dataDir, "empty-units", "long-term-memory");
      const emptyRun = await importPieces("chat-empty", "e1", "e2", true, emptyRoot);
      assert.deepEqual(
        emptyRun.imported.map((item: any) => [item.extractionStatus, item.markedCurrent, item.outcome.state]),
        [
          ["succeeded", true, "no_suggestions_created"],
          ["succeeded", true, "no_suggestions_created"],
        ],
        "an empty answer is a successful reading",
      );
      const emptyStorage = new LongTermMemoryStorage(emptyRoot);
      const savedFingerprint = async () =>
        (await emptyStorage.listNotes()).find((note) => note.id === emptyRun.imported[0].note.id)!
          .extractionFingerprint!;
      assert.match(
        (await savedFingerprint()).textHash ?? "",
        /^[a-f0-9]{64}$/,
        "the saved fingerprint keeps a text hash",
      );

      // A source cut again with the same text but another title or message range is not read again, and its
      // fingerprint is refreshed. Changed text is, and so is a fingerprint saved before the text hash existed.
      const { extractionFingerprintForLtmSourceNote } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/extraction/source-hash.ts");
      const staleFingerprint = async (options: { text?: string; keepTextHash?: boolean }) => {
        const note = (await emptyStorage.listNotes()).find((item) => item.id === emptyRun.imported[0].note.id)!;
        const source = note.sections.source!;
        const read = {
          ...note,
          title: "An older cut",
          sections: {
            ...note.sections,
            source: {
              ...source,
              text: options.text ?? source.text,
              evidence: [...(source.evidence ?? []), "message_range:99-100"],
            },
          },
        };
        const { textHash, ...withoutTextHash } = extractionFingerprintForLtmSourceNote(read, {
          extractionMode: note.extractionFingerprint!.extractionMode,
        });
        await emptyStorage.updateNote(note.id, {
          extractionFingerprint: options.keepTextHash === false ? withoutTextHash : { ...withoutTextHash, textHash },
        });
      };
      const freshnessOfFirst = async () =>
        (await previewPackageInterop({ source: "messages", chatId: "chat-empty", limit: 100 }, emptyRoot)).samples.find(
          (sample: any) => sample.sourceId === "chat-empty:messages:e1",
        )!.freshness;
      const readFirstPiece = (options: { keepPendingDrafts?: boolean } = { keepPendingDrafts: true }) => {
        prompts.length = 0;
        return importPackageInterop(
          {
            source: "messages",
            chatId: "chat-empty",
            sourceIds: ["chat-empty:messages:e1"],
            destinationScope: { characterIds: ["character-kirei"] },
            extract: true,
            applyLowRisk: true,
            limit: 100,
          },
          emptyRoot,
          new AbortController().signal,
          options,
        );
      };
      await staleFingerprint({});
      assert.equal(await freshnessOfFirst(), "current", "a re-cut piece with the same text is not listed as updated");
      const recut = await readFirstPiece();
      assert.equal(prompts.length, 0, "a re-cut piece with the same text makes no model call");
      assert.equal(recut.imported[0].extractionStatus, "not_started");
      assert.equal(recut.batchStatus, "success");
      const refreshed = await savedFingerprint();
      assert.equal(
        refreshed.sourceHash,
        extractionFingerprintForLtmSourceNote(
          (await emptyStorage.listNotes()).find((note) => note.id === emptyRun.imported[0].note.id)!,
          { extractionMode: refreshed.extractionMode },
        ).sourceHash,
        "the fingerprint is refreshed to the piece's current labels",
      );
      // A manual import is an explicit read: it extracts even when only the labels moved.
      await staleFingerprint({});
      const manualRecut = await readFirstPiece({});
      assert.equal(prompts.length, 1, "a manual import reads a re-cut piece");
      assert.equal(manualRecut.imported[0].extractionStatus, "succeeded");
      await staleFingerprint({});
      await staleFingerprint({ text: "The seal held, an older telling." });
      assert.equal(await freshnessOfFirst(), "source_updated", "changed text is still listed as updated");
      await readFirstPiece();
      assert.equal(prompts.length, 1, "changed text is read again");
      await staleFingerprint({ keepTextHash: false });
      assert.equal(await freshnessOfFirst(), "source_updated", "a fingerprint without a text hash behaves as before");
      await readFirstPiece();
      assert.equal(prompts.length, 1, "a fingerprint without a text hash is read again");
      const { textHash: _unused, ...legacyFingerprint } = await savedFingerprint();
      await emptyStorage.updateNote(emptyRun.imported[0].note.id, { extractionFingerprint: legacyFingerprint });
      assert.equal(await freshnessOfFirst(), "current", "an unchanged piece with an old fingerprint stays current");
      respond = respondBeforePlaceholders;

      // Hands-off: with no explicit request, "Accept safe changes automatically" decides whether safe work applies.
      // Each run uses its own store, so earlier fixtures cannot make its proposals ambiguous.
      const appliedBy = (result: any) => result.imported.flatMap((item: any) => item.appliedMutationIds);
      const handsOff = async (
        name: string,
        applyLowRisk: boolean | "unset",
        setting: boolean,
        metadata: Record<string, unknown> = {},
      ) => {
        const importRoot = join(dataDir, name, "long-term-memory");
        await updateLtmExtractionConfig({ autoImportChatSources: true, autoAcceptSafeChanges: setting }, importRoot);
        return appliedBy(
          await importPieces(`chat-${name}`, `${name}-1`, `${name}-2`, applyLowRisk, importRoot, metadata),
        );
      };
      assert.deepEqual(await handsOff("review-first", "unset", false), [], "by default an import waits for review");
      assert.ok(
        (await handsOff("hands-off", "unset", true)).length > 0,
        "with the setting on, an import accepts its safe proposals",
      );
      assert.deepEqual(
        await handsOff("chat-review", "unset", true, { longTermMemoryChatMemories: "review" }),
        [],
        "an import of a chat set to review waits for review with the global setting on",
      );
      assert.deepEqual(
        await handsOff("explicit-off", false, true),
        [],
        "an explicit applyLowRisk: false still wins over the setting",
      );

      // Chat import detail: each chat keeps the piece size of its first import.
      respond = () => [];
      const half = (id: string, chatId: string, letter: string) => message(chatId, id, "user", letter.repeat(11_000));
      const importChat = (chatId: string, sourceIds: string[]) =>
        importPackageInterop(
          { source: "messages", chatId, sourceIds, extract: true, limit: 100 },
          root,
          new AbortController().signal,
        );
      const rows = async (request: Record<string, unknown>) =>
        (await previewPackageInterop({ source: "messages", limit: 100, ...request } as any, root)).samples.map(
          ({ sourceId, status, freshness }) => ({ sourceId, status, freshness }),
        );
      const standardChat = { ...roleplayChat, id: "chat-standard", name: "Standard", groupId: "group-standard" };
      const detailedChat = { ...roleplayChat, id: "chat-detailed", name: "Detailed", groupId: "group-detailed" };
      chats.push(standardChat, detailedChat);
      messages.set(standardChat.id, [half("a1", standardChat.id, "a"), half("a2", standardChat.id, "b")]);
      messages.set(detailedChat.id, [half("d1", detailedChat.id, "a"), half("d2", detailedChat.id, "b")]);
      await importChat(standardChat.id, ["chat-standard:messages:a1"]);

      await updateLtmExtractionConfig({ chatImportDetail: "detailed" }, root);
      assert.deepEqual(
        await rows({ chatId: detailedChat.id }),
        [
          { sourceId: "chat-detailed:messages:d1", status: "pending", freshness: "new" },
          { sourceId: "chat-detailed:messages:d2", status: "pending", freshness: "new" },
        ],
        "Detailed cuts a new chat at 12,000 characters",
      );
      const detailedImport = ltmImportSourceNotesResponseSchema.parse(
        await importChat(detailedChat.id, ["chat-detailed:messages:d1", "chat-detailed:messages:d2"]),
      );
      assert.ok(
        detailedImport.imported.every((row) => row.note?.sections.source?.evidence?.includes("piece_size:12000")),
        "a Detailed piece records its size",
      );

      messages.get(standardChat.id)!.push(half("a3", standardChat.id, "c"), half("a4", standardChat.id, "d"));
      assert.deepEqual(
        await rows({ chatId: standardChat.id }),
        [
          { sourceId: "chat-standard:messages:a1", status: "imported", freshness: "current" },
          { sourceId: "chat-standard:messages:a3", status: "pending", freshness: "new" },
        ],
        "a chat imported at Standard keeps its pieces current after the setting changes, and new messages extend at 24,000",
      );
      const standardBranch = { ...standardChat, id: "chat-standard-branch", name: "Standard branch" };
      chats.push(standardBranch);
      messages.set(
        standardBranch.id,
        ["a", "b", "c", "d"].map((letter, index) => half(`a${index + 1}-copy`, standardBranch.id, letter)),
      );
      assert.deepEqual(
        await rows({ sourceScope: { groupIds: ["group-standard"] }, branchChatId: standardBranch.id }),
        [
          { sourceId: "chat-standard:messages:a1", status: "imported", freshness: "current" },
          { sourceId: "chat-standard:messages:a3", status: "pending", freshness: "new" },
        ],
        "a never-imported branch of a Standard chat cuts at 24,000 under Detailed, so its pieces merge with the parent's",
      );

      await updateLtmExtractionConfig({ chatImportDetail: "standard" }, root);
      messages.get(detailedChat.id)!.push(half("d3", detailedChat.id, "e"));
      assert.deepEqual(
        await rows({ chatId: detailedChat.id }),
        [
          { sourceId: "chat-detailed:messages:d1", status: "imported", freshness: "current" },
          { sourceId: "chat-detailed:messages:d2", status: "imported", freshness: "current" },
          { sourceId: "chat-detailed:messages:d3", status: "pending", freshness: "new" },
        ],
        "a chat imported at Detailed stays at 12,000 after the setting changes back",
      );

      const detailedBranch = { ...detailedChat, id: "chat-detailed-branch", name: "Detailed branch" };
      chats.push(detailedBranch);
      messages.set(detailedBranch.id, [
        half("d1-copy", detailedBranch.id, "a"),
        half("d2-copy", detailedBranch.id, "b"),
        half("f1", detailedBranch.id, "f"),
      ]);
      assert.deepEqual(
        await rows({ sourceScope: { groupIds: ["group-detailed"] }, branchChatId: detailedBranch.id }),
        [
          { sourceId: "chat-detailed:messages:d1", status: "imported", freshness: "current" },
          { sourceId: "chat-detailed:messages:d2", status: "imported", freshness: "current" },
          { sourceId: "chat-detailed-branch:messages:f1", status: "pending", freshness: "new" },
        ],
        "a never-imported branch cuts at its chat's 12,000, so its shared pieces merge with the parent's",
      );

      // A settings file saved while the Advanced Memory import existed still loads, and its switch is dropped.
      const legacyRoot = join(dataDir, "legacy", "long-term-memory");
      await mkdir(dirname(ltmExtractionConfigPath(legacyRoot)), { recursive: true });
      await writeFile(
        ltmExtractionConfigPath(legacyRoot),
        JSON.stringify({ version: 1, useAdvancedMemory: true, autoImportChatSources: true }),
      );
      const legacyConfig = await getLtmExtractionConfig(legacyRoot);
      assert.equal(legacyConfig.autoImportChatSources, true, "the rest of an old settings file is kept");
      assert.equal("useAdvancedMemory" in legacyConfig, false, "the retired switch is not part of the settings");
      const resaved = await updateLtmExtractionConfig({ useAdvancedMemory: true }, legacyRoot);
      assert.equal("useAdvancedMemory" in resaved, false);
      assert.equal(
        "useAdvancedMemory" in JSON.parse(await readFile(ltmExtractionConfigPath(legacyRoot), "utf8")),
        false,
        "and the next save removes it from the file",
      );

      // Hands-off import: a reply arms a quiet-period run that imports the chat's closed message pieces. Its summary is a
      // manual import from Sources, because it describes the same beats and would save each event twice.
      const autoRoot = join(dataDir, "auto", "long-term-memory");
      await updateLtmExtractionConfig({ autoImportChatSources: true, useAdvancedMemory: true }, autoRoot);
      const autoChat = {
        ...roleplayChat,
        id: "chat-auto",
        name: "Auto",
        metadata: {
          summaryEntries: [{ id: "sum-1", content: "The vault opened.", rangeStartIndex: 1, rangeEndIndex: 2 }],
        },
      };
      chats.push(autoChat);
      messages.set(autoChat.id, [
        message(autoChat.id, "u1", "user", "x".repeat(23_990)),
        message(autoChat.id, "u2", "assistant", "y".repeat(23_990)),
        message(autoChat.id, "u3", "user", "The tail is still being written."),
      ]);
      // The package hands out no promise for a background run, so this polls the job. A run syncs each file it writes
      // to disk, and with ten regressions in parallel one took 8.7 seconds, so the limit is clock time with room to
      // spare, not a count of polls; a run that never ends still fails here.
      const waitForAutoImport = async (chatId: string) => {
        const deadline = Date.now() + 30_000;
        while (isLtmAutoImportArmed(autoRoot, chatId) && Date.now() < deadline)
          await new Promise((resolveWait) => setTimeout(resolveWait, 10));
        assert.equal(isLtmAutoImportArmed(autoRoot, chatId), false, "the background run finishes within 30 seconds");
      };
      const autoImport = async (chatId: string) => {
        mock.timers.enable({ apis: ["setTimeout"] });
        try {
          armLtmAutoImport(autoRoot, chatId, "roleplay");
          mock.timers.tick(LTM_AUTO_IMPORT_QUIET_MS);
        } finally {
          mock.timers.reset();
        }
        await waitForAutoImport(chatId);
      };
      // Which summaries count as finished: a fixed range, a Game session, and a Conversation day or week once it has ended.
      const day = (offset: number) => {
        const now = new Date();
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const two = (value: number) => String(value).padStart(2, "0");
        return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
      };
      const finished = (sourceId: string, messageRange?: { first: number; last: number }) =>
        isFinishedSummary({ sourceId, messageRange } as Parameters<typeof isFinishedSummary>[0]);
      assert.deepEqual(
        [
          finished("c:sum-1", { first: 1, last: 2 }),
          finished("c:game-session-2"),
          finished("c:summary"),
          finished(`c:day:${day(-1)}`),
          finished(`c:day:${day(0)}`),
          finished(`c:week:${day(-8)}`),
          finished(`c:week:${day(-3)}`),
        ],
        [true, true, false, true, false, true, false],
        "a changing summary and a day or week still running stay manual",
      );
      prompts.length = 0;
      await autoImport(autoChat.id);
      assert.deepEqual(
        (await readLtmDebugLog({}, autoRoot))
          .filter((event) => event.action === "auto_import")
          .map(({ source, status, counts }) => ({ source, status, imported: counts?.imported })),
        [{ source: "messages", status: "ok", imported: 2 }],
        "both closed pieces import and are logged in Activity; the chat's summary is not read in the background",
      );
      assert.equal(prompts.length, 2, "each closed piece is extracted once, and the summary is not");
      assert.deepEqual(
        (await new LongTermMemoryStorage(autoRoot).listNotes({ type: "source" }))
          .filter((note) => note.provenance?.sourceId === autoChat.id)
          .map((note) => note.provenance?.kind)
          .sort(),
        ["chat_transcript", "chat_transcript"],
        "a chat with both a summary and messages auto-imports only message pieces: no `chats` source note",
      );
      assert.equal(
        (await previewPackageInterop({ source: "chats", chatId: autoChat.id, limit: 100 }, autoRoot)).samples.find(
          (sample) => sample.sourceId.startsWith(`${autoChat.id}:`),
        )?.status,
        "pending",
        "and the summary still waits for a manual import from Sources",
      );
      assert.deepEqual(
        (await previewPackageInterop({ source: "messages", chatId: autoChat.id, limit: 100 }, autoRoot)).samples.map(
          ({ sourceId, status }) => ({ sourceId, status }),
        ),
        [
          { sourceId: "chat-auto:messages:u1", status: "imported" },
          { sourceId: "chat-auto:messages:u2", status: "imported" },
          { sourceId: "chat-auto:messages:u3", status: "pending" },
        ],
        "the open tail waits until it closes",
      );
      await autoImport(autoChat.id);
      assert.equal(prompts.length, 2, "a reply with nothing new makes no model call");

      // #2731: a piece hidden from the Sources list is not imported in the background until it is shown again.
      const hideChat = { ...roleplayChat, id: "chat-auto-hide", name: "Hide" };
      chats.push(hideChat);
      messages.set(hideChat.id, [
        message(hideChat.id, "h1", "user", "x".repeat(23_990)),
        message(hideChat.id, "h2", "assistant", "y".repeat(23_990)),
        message(hideChat.id, "h3", "user", "The tail is still being written."),
      ]);
      const hideStatuses = async (hidden?: boolean) =>
        (
          await previewPackageInterop(
            { source: "messages", chatId: hideChat.id, limit: 100, ...(hidden ? { hidden } : {}) },
            autoRoot,
          )
        ).samples.map(({ sourceId, status }) => `${sourceId.replace(`${hideChat.id}:messages:`, "")} ${status}`);
      assert.equal(await setLtmSourcesHidden(autoRoot, "messages", [`${hideChat.id}:messages:h1`], true), 1);
      prompts.length = 0;
      await autoImport(hideChat.id);
      assert.deepEqual(
        [prompts.length, await hideStatuses(), await hideStatuses(true)],
        [1, ["h2 imported", "h3 pending"], ["h1 pending"]],
        "background import reads the visible closed piece and leaves the hidden one alone",
      );
      assert.equal(await setLtmSourcesHidden(autoRoot, "messages", [`${hideChat.id}:messages:h1`], false), 1);
      await autoImport(hideChat.id);
      assert.deepEqual(
        [prompts.length, await hideStatuses()],
        [2, ["h1 imported", "h2 imported", "h3 pending"]],
        "and imports it on the next reply once it is shown again",
      );

      // "Newest messages to leave for later": a finished piece waits until that many newer messages follow it.
      await updateLtmExtractionConfig({ autoImportLeaveMessages: 2 }, autoRoot);
      const leaveChat = { ...roleplayChat, id: "chat-auto-leave", name: "Leave" };
      chats.push(leaveChat);
      messages.set(leaveChat.id, [
        message(leaveChat.id, "l1", "user", "x".repeat(23_990)),
        message(leaveChat.id, "l2", "assistant", "y".repeat(23_990)),
        message(leaveChat.id, "l3", "user", "The tail is still being written."),
      ]);
      const leaveStatuses = async () =>
        (await previewPackageInterop({ source: "messages", chatId: leaveChat.id, limit: 100 }, autoRoot)).samples.map(
          ({ status }) => status,
        );
      prompts.length = 0;
      await autoImport(leaveChat.id);
      assert.deepEqual(
        [prompts.length, await leaveStatuses()],
        [1, ["imported", "pending", "pending"]],
        "with 2 left, the piece ending at message 2 of 3 waits and the one ending at message 1 imports",
      );
      messages.get(leaveChat.id)!.push(message(leaveChat.id, "l4", "assistant", "One more reply."));
      await autoImport(leaveChat.id);
      assert.deepEqual(
        [prompts.length, await leaveStatuses()],
        [2, ["imported", "imported", "pending"]],
        "and imports once two newer messages follow it",
      );
      await updateLtmExtractionConfig({ autoImportLeaveMessages: 0 }, autoRoot);

      // #2531: messages a chat hid itself (a summary, a branch copy) are read like visible ones, so the first piece starts
      // at message 1.
      const summarisedChat = { ...roleplayChat, id: "chat-summarised", name: "Summarised" };
      chats.push(summarisedChat);
      messages.set(summarisedChat.id, [
        ...Array.from({ length: 10 }, (_, index) =>
          message(
            summarisedChat.id,
            `ss${index + 1}`,
            index % 2 ? "assistant" : "user",
            `Summarised line ${index + 1}.`,
            {
              hiddenFromAI: true,
            },
          ),
        ),
        message(summarisedChat.id, "ss11", "user", "Visible line 11."),
      ]);
      assert.deepEqual(
        (
          await previewPackageInterop({ source: "messages", chatId: summarisedChat.id, limit: 100 }, autoRoot)
        ).samples.map(({ sourceId, messageRange }) => ({
          sourceId,
          first: messageRange?.first,
          last: messageRange?.last,
        })),
        [{ sourceId: "chat-summarised:messages:ss1", first: 1, last: 11 }],
        "messages 1-10 hidden without visibilityManual start the first piece at message 1",
      );

      // Messages the user hid by hand are left out of the preview: only the Hidden messages dialog lists them.
      const handChat = { ...roleplayChat, id: "chat-hand-hidden", name: "Hand hidden" };
      chats.push(handChat);
      const handHidden = { hiddenFromAI: true, visibilityManual: true };
      messages.set(handChat.id, [
        message(handChat.id, "hh1", "user", "x".repeat(23_990)),
        message(handChat.id, "hh2", "assistant", "Hand-hidden two.", handHidden),
        message(handChat.id, "hh3", "user", "Hand-hidden three.", handHidden),
        message(handChat.id, "hh4", "assistant", "Hand-hidden four.", handHidden),
        message(handChat.id, "hh5", "user", "The tail is still being written."),
      ]);
      const handRows = async () =>
        (await previewPackageInterop({ source: "messages", chatId: handChat.id, limit: 100 }, autoRoot)).samples;
      assert.deepEqual(
        (await handRows()).map(({ sourceId, messageRange }) => ({
          sourceId,
          first: messageRange?.first,
          last: messageRange?.last,
        })),
        [
          { sourceId: "chat-hand-hidden:messages:hh1", first: 1, last: 1 },
          { sourceId: "chat-hand-hidden:messages:hh5", first: 5, last: 5 },
        ],
        "messages 2-4 hidden by hand are in no row",
      );
      assert.deepEqual(
        (await previewPackageInterop({ source: "messages", chatId: handChat.id, limit: 100 }, autoRoot)).totals,
        { matches: 2, ready: 2, imported: 0 },
        "the totals do not count them",
      );
      prompts.length = 0;
      await autoImport(handChat.id);
      assert.deepEqual(
        [prompts.length, (await handRows()).map(({ status }) => status)],
        [1, ["imported", "pending"]],
        "background import reads the closed piece 1 and leaves the hand-hidden messages unread",
      );

      // A hand-hidden piece imported earlier (by id, as the API still allows) stays out of the list and its notes
      // are not reported as outdated: the source is still there, only the dialog shows it.
      await importPackageInterop(
        {
          source: "messages",
          chatId: handChat.id,
          sourceIds: [`${handChat.id}:messages:hidden:hh2`],
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      const afterHiddenImport = await previewPackageInterop(
        { source: "messages", chatId: handChat.id, limit: 100 },
        autoRoot,
      );
      assert.deepEqual(
        [
          afterHiddenImport.samples.map(({ sourceId }) => sourceId),
          afterHiddenImport.totals,
          (afterHiddenImport.outdated ?? []).filter((note) => note.provenance?.sourceId === handChat.id),
        ],
        [["chat-hand-hidden:messages:hh1", "chat-hand-hidden:messages:hh5"], { matches: 2, ready: 1, imported: 1 }, []],
        "an already imported hand-hidden piece is in no row, is not counted, and is not reported as outdated",
      );

      // Unhiding the run by hand brings its messages back as an ordinary piece.
      const unhideChat = { ...roleplayChat, id: "chat-unhidden", name: "Unhidden" };
      chats.push(unhideChat);
      const unhideMessages = (extra: Record<string, unknown>) => [
        message(unhideChat.id, "uh1", "user", "x".repeat(23_990)),
        message(unhideChat.id, "uh2", "assistant", "Two.", extra),
        message(unhideChat.id, "uh3", "user", "Three.", extra),
        message(unhideChat.id, "uh4", "assistant", "The tail is still being written."),
      ];
      const unhideRows = async () =>
        (await previewPackageInterop({ source: "messages", chatId: unhideChat.id, limit: 100 }, autoRoot)).samples.map(
          ({ sourceId, status, messageRange }) => [sourceId, status, messageRange?.first, messageRange?.last],
        );
      messages.set(unhideChat.id, unhideMessages(handHidden));
      assert.deepEqual(
        await unhideRows(),
        [
          ["chat-unhidden:messages:uh1", "pending", 1, 1],
          ["chat-unhidden:messages:uh4", "pending", 4, 4],
        ],
        "hand-hidden 2-3 are in no row",
      );
      messages.set(unhideChat.id, unhideMessages({}));
      assert.deepEqual(
        await unhideRows(),
        [
          ["chat-unhidden:messages:uh1", "pending", 1, 1],
          ["chat-unhidden:messages:uh2", "pending", 2, 4],
        ],
        "once unhidden, messages 2-3 are an ordinary piece with the tail",
      );

      // A hidden piece holds one unbroken run: a readable message between two hand-hidden ones ends it, so 3-5 and 8-9
      // around visible 6-7 are two pieces, never one "3-5, 8-9". Messages no piece reads (command-only) do not break a run.
      const runChat = { ...roleplayChat, id: "chat-hidden-runs", name: "Hidden runs" };
      chats.push(runChat);
      messages.set(
        runChat.id,
        Array.from({ length: 11 }, (_, index) => {
          const number = index + 1;
          return message(
            runChat.id,
            `hr${number}`,
            "user",
            `Line ${number}.`,
            number === 10
              ? { commandOnly: true }
              : number >= 3 && number <= 9 && number !== 6 && number !== 7
                ? handHidden
                : {},
          );
        }),
      );
      assert.deepEqual(
        (await previewPackageInterop({ source: "messages", chatId: runChat.id, limit: 100 }, autoRoot)).samples.map(
          ({ sourceId, messageRange }) => [sourceId, messageRange?.first, messageRange?.last],
        ),
        [["chat-hidden-runs:messages:hr1", 1, 11]],
        "hand-hidden 3-5 and 8-9 around visible 6-7 are in no row, and the normal piece keeps its holes",
      );

      // The dialog's list of runs (GET /hand-hidden-messages/:chatId) holds the runs the preview leaves out, each whole, with the ids to unhide.
      // The runs below are compared without their preview lines, which a case further down covers.
      const bareRuns = async (chat: { id: string; characterIds: unknown }) =>
        (await handHiddenRuns(autoRoot, chat)).map(({ messages: _lines, ...run }) => run);
      assert.deepEqual(
        ltmHandHiddenRunsResponseSchema
          .parse({ runs: await handHiddenRuns(autoRoot, runChat) })
          .runs.map(({ messages: _lines, ...run }) => run),
        [
          { first: 3, last: 5, messageIds: ["hr3", "hr4", "hr5"] },
          { first: 8, last: 9, messageIds: ["hr8", "hr9"] },
        ],
        "the list shows the two runs the preview leaves out",
      );
      assert.deepEqual(await bareRuns(handChat), [{ first: 2, last: 4, messageIds: ["hh2", "hh3", "hh4"] }]);
      const mixedChat = { ...roleplayChat, id: "chat-hidden-mixed", name: "Hidden mixed" };
      chats.push(mixedChat);
      const hiddenFromOne = { hiddenFromAICharacterIds: ["character-kirei"] };
      messages.set(mixedChat.id, [
        message(mixedChat.id, "hm1", "user", "Visible."),
        message(mixedChat.id, "hm2", "user", "Hidden two.", handHidden),
        message(mixedChat.id, "hm3", "user", "Command.", { commandOnly: true }),
        message(mixedChat.id, "hm4", "user", "Hidden four.", handHidden),
        message(mixedChat.id, "hm5", "user", "Hidden from one character.", hiddenFromOne),
        message(mixedChat.id, "hm6", "user", "Hidden six.", handHidden),
        message(mixedChat.id, "hm7", "user", "Hidden by hand and from one character.", {
          ...handHidden,
          ...hiddenFromOne,
        }),
        message(mixedChat.id, "hm8", "user", "Visible again."),
        message(mixedChat.id, "hm9", "user", "Hidden nine.", handHidden),
        message(mixedChat.id, "hm10", "user", "", handHidden),
        message(mixedChat.id, "hm11", "user", ""),
        message(mixedChat.id, "hm12", "user", "Hidden twelve.", handHidden),
        message(mixedChat.id, "hm13", "user", "Visible once more."),
        message(mixedChat.id, "hm14", "user", "", handHidden),
      ]);
      assert.deepEqual(
        await bareRuns(mixedChat),
        [
          { first: 2, last: 7, messageIds: ["hm2", "hm4", "hm6", "hm7"] },
          { first: 9, last: 12, messageIds: ["hm9", "hm10", "hm12"] },
          { first: 14, last: 14, messageIds: ["hm14"] },
        ],
        "command-only, blank and partly hidden messages do not break a run, every hand-hidden message is listed (also a blank one, or one hidden from a character too), and a run of one blank message is listed",
      );
      const plainChat = { ...roleplayChat, id: "chat-no-hidden", name: "No hidden" };
      chats.push(plainChat);
      messages.set(plainChat.id, [message(plainChat.id, "pl1", "user", "Visible.")]);
      assert.deepEqual(await bareRuns(plainChat), [], "a chat with no hand-hidden messages has none");

      // Each run carries a preview line per message: its number, who sent it and its public text, cut at 280 characters
      // with the whitespace collapsed. ?full=<first message id> returns that run alone and whole.
      const previewChat = { ...roleplayChat, id: "chat-hidden-preview", name: "Hidden preview" };
      chats.push(previewChat);
      const hiddenLongText = `Start of it.\n\n${"word ".repeat(80)}End.`;
      messages.set(previewChat.id, [
        message(previewChat.id, "hp1", "user", "Visible."),
        message(previewChat.id, "hp2", "user", "  Hello\n  there.  ", {
          ...handHidden,
          personaSnapshot: { name: "Aster" },
        }),
        message(previewChat.id, "hp3", "assistant", hiddenLongText, { ...handHidden }),
        { ...message(previewChat.id, "hp4", "assistant", "", handHidden), agentContent: "Never shown." },
        message(previewChat.id, "hp5", "user", "Visible again."),
        message(previewChat.id, "hp6", "user", "Second run.", handHidden),
      ]);
      const collapsed = hiddenLongText.replace(/\s+/g, " ");
      const previewRuns = ltmHandHiddenRunsResponseSchema.parse({
        runs: await handHiddenRuns(autoRoot, previewChat),
      }).runs;
      assert.deepEqual(
        previewRuns.map((run) => run.messages),
        [
          [
            { number: 2, name: "Aster", text: "Hello there.", cut: false },
            { number: 3, name: "Kirei", text: `${collapsed.slice(0, 280)}…`, cut: true },
            { number: 4, name: "Kirei", text: "", cut: false },
          ],
          [{ number: 6, name: "User", text: "Second run.", cut: false }],
        ],
        "a user message shows its persona name, a character message the character's, a long one is cut, a blank one is empty",
      );
      const fullRuns = ltmHandHiddenRunFullResponseSchema.parse({
        runs: await handHiddenRuns(autoRoot, previewChat, "hp2"),
      }).runs;
      assert.deepEqual(
        fullRuns.map((run) => [run.messageIds, run.messages.map(({ text, cut }) => [text, cut])]),
        [
          [
            ["hp2", "hp3", "hp4"],
            [
              ["Hello\n  there.", false],
              [hiddenLongText, false],
              ["", false],
            ],
          ],
        ],
        "?full= returns that run alone with each message whole and its line breaks kept, and never agentContent",
      );
      assert.deepEqual(await handHiddenRuns(autoRoot, previewChat, "no-such-message"), []);

      // #2531: a branch's message piece is covered (#2498) when another chat of its group holds extracted pieces for every
      // message of it inside the messages the two share. The branch shares 30 messages; the parent holds 1-20 and 21-41.
      const coverParent = { ...roleplayChat, id: "chat-cover-parent", name: "Cover parent", groupId: "group-cover" };
      const coverBranch = {
        ...coverParent,
        id: "chat-cover-branch",
        name: "Cover branch",
        metadata: { branchParentChatId: coverParent.id, branchMessageId: "cv30" },
      };
      chats.push(coverParent, coverBranch);
      messages.set(coverBranch.id, [
        message(coverBranch.id, "cv1", "user", "x".repeat(23_990)),
        ...Array.from({ length: 39 }, (_, index) =>
          message(
            coverBranch.id,
            `cv${index + 2}`,
            index % 2 ? "user" : "assistant",
            `Branch line ${index + 2}.`,
            index === 3 ? handHidden : {},
          ),
        ),
      ]);
      const coverStorage = new LongTermMemoryStorage(autoRoot);
      for (const range of ["1-20", "21-41"]) {
        const id = `source_cover_parent_${range.replace("-", "_")}`;
        await coverStorage.createNote({
          id,
          title: `Cover parent messages ${range}`,
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: { chatId: coverParent.id, chatIds: [coverParent.id] },
          tags: [],
          keywords: [],
          links: [],
          sections: {
            source: {
              text: `Messages ${range} of the parent.`,
              evidence: [`chat:${coverParent.id}`, `message_entry:message-${range}`, `message_range:${range}`],
              updatedAt: "2026-10-27T00:00:00.000Z",
            },
          },
          provenance: { kind: "chat_transcript", sourceId: coverParent.id, entryId: `message-${range}` },
          createdAt: "2026-10-27T00:00:00.000Z",
          updatedAt: "2026-10-27T00:00:00.000Z",
          version: 1,
        } as never);
        // createNote leaves the fingerprint out; extraction sets it on an existing note.
        await coverStorage.updateNote(id, {
          extractionFingerprint: extractionFingerprintForLtmSourceNote((await coverStorage.getNote(id))!, {
            extractionMode: "roleplay",
          }),
        } as never);
      }
      const coverRows = (
        await previewPackageInterop(
          { source: "messages", sourceScope: { groupIds: ["group-cover"] }, branchChatId: coverBranch.id, limit: 100 },
          autoRoot,
        )
      ).samples.map(({ sourceId, status, messageRange }) => ({
        sourceId,
        status,
        first: messageRange?.first,
        last: messageRange?.last,
      }));
      assert.deepEqual(
        coverRows,
        [
          { sourceId: "chat-cover-branch:messages:cv1", status: "covered", first: 1, last: 1 },
          { sourceId: "chat-cover-branch:messages:cv2", status: "pending", first: 2, last: 40 },
        ],
        "a branch piece inside the parent's 1-20 is covered though its text differs; one reaching past message 30 is not; a hand-hidden message inside the covered range is in no row",
      );

      // The parent's piece 1-3 skipped its hand-hidden message 2, which the branch shows: that message was never read.
      const skipParent = { ...coverParent, id: "chat-skip-parent", name: "Skip parent", groupId: "group-skip" };
      const skipBranch = {
        ...skipParent,
        id: "chat-skip-branch",
        name: "Skip branch",
        metadata: { branchParentChatId: skipParent.id, branchMessageId: "sb3" },
      };
      chats.push(skipParent, skipBranch);
      const skipRows = (chatId: string, prefix: string, second: Record<string, unknown>) =>
        [1, 2, 3].map((number) =>
          message(chatId, `${prefix}${number}`, "user", `Skip line ${number}.`, number === 2 ? second : {}),
        );
      messages.set(skipParent.id, skipRows(skipParent.id, "sp", handHidden));
      messages.set(skipBranch.id, skipRows(skipBranch.id, "sb", {}));
      await importPackageInterop(
        {
          source: "messages",
          chatId: skipParent.id,
          sourceIds: [`${skipParent.id}:messages:sp1`],
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      assert.deepEqual(
        (
          await previewPackageInterop(
            { source: "messages", sourceScope: { groupIds: ["group-skip"] }, branchChatId: skipBranch.id, limit: 100 },
            autoRoot,
          )
        ).samples
          .filter(({ sourceId }) => sourceId.startsWith(`${skipBranch.id}:`))
          .map(({ sourceId, status, messageRange }) => [sourceId, status, messageRange?.first, messageRange?.last]),
        [[`${skipBranch.id}:messages:sb1`, "pending", 1, 3]],
        "a chat with a hand-hidden message inside the row does not cover it",
      );

      // A message longer than a piece is cut into parts that share its number, so a number cannot say which part was
      // read: no part is covered, and a covering chat's cut message does not count. The parent imports its first piece.
      const longText = (tail: string) => `${"a".repeat(23_000)} ${tail.repeat(23_000)}`;
      for (const [name, parentText, branchText, parts] of [
        ["both", longText("b"), longText("c"), 2],
        ["row", "Short.", longText("c"), 2],
        ["covering", longText("b"), "Short.", 1],
      ] as const) {
        const parent = { ...coverParent, id: `chat-long-${name}`, name: `Long ${name}`, groupId: `group-long-${name}` };
        const branch = {
          ...parent,
          id: `${parent.id}-branch`,
          name: `Long ${name} branch`,
          metadata: { branchParentChatId: parent.id, branchMessageId: `${name}-b1` },
        };
        chats.push(parent, branch);
        messages.set(parent.id, [message(parent.id, `${name}-p1`, "user", parentText)]);
        messages.set(branch.id, [message(branch.id, `${name}-b1`, "user", branchText)]);
        await importPackageInterop(
          {
            source: "messages",
            chatId: parent.id,
            sourceIds: [`${parent.id}:messages:${name}-p1`],
            extract: true,
            limit: 100,
          },
          autoRoot,
          new AbortController().signal,
        );
        const unread = (
          await previewPackageInterop(
            { source: "messages", sourceScope: { groupIds: [parent.groupId] }, branchChatId: branch.id, limit: 100 },
            autoRoot,
          )
        ).samples.filter(({ sourceId }) => sourceId.startsWith(`${branch.id}:`));
        // In "both", the branch's first part reads like the parent's, so it merges with the imported row and is not here.
        assert.deepEqual(
          unread.map(({ status }) => status),
          Array.from({ length: name === "both" ? parts - 1 : parts }, () => "pending"),
          `a split message is never covered by its number (${name})`,
        );
      }

      // A failing selection is not retried on every reply.
      const failingChat = { ...roleplayChat, id: "chat-auto-failing", name: "Failing" };
      chats.push(failingChat);
      messages.set(failingChat.id, [
        message(failingChat.id, "f1", "user", "x".repeat(23_990)),
        message(failingChat.id, "f2", "user", "The tail."),
      ]);
      respond = () => {
        throw new Error("fixture model is down");
      };
      prompts.length = 0;
      await autoImport(failingChat.id);
      const attempts = prompts.length;
      assert.ok(attempts > 0, "the closed piece is attempted");
      assert.equal(
        (await readLtmDebugLog({}, autoRoot)).filter((event) => event.chatId === failingChat.id).at(-1)?.status,
        "error",
        "a failed background import is logged as an error",
      );
      await autoImport(failingChat.id);
      assert.equal(prompts.length, attempts, "the same failed selection is not retried");
      assert.ok(
        (await readLtmDebugLog({}, autoRoot)).filter((event) => event.chatId === failingChat.id).at(-1)?.error?.code,
        "the event keeps the failed piece's reason (a model's own text stays in the server log)",
      );
      // Retry in Chat Settings forgets the failed selection and runs it again.
      const retryOnce = async (chatId = failingChat.id) => {
        mock.timers.enable({ apis: ["setTimeout"] });
        try {
          retryLtmAutoImport(autoRoot, chatId, "roleplay");
          mock.timers.tick(LTM_AUTO_IMPORT_QUIET_MS);
        } finally {
          mock.timers.reset();
        }
        await waitForAutoImport(chatId);
      };
      await retryOnce();
      assert.equal(prompts.length, 2 * attempts, "Retry runs the failed selection again");
      // A passing provider error heals on its own: a reply after the retry window tries the selection once more.
      const realNow = Date.now;
      Date.now = () => realNow() + LTM_AUTO_IMPORT_RETRY_MS;
      try {
        await autoImport(failingChat.id);
      } finally {
        Date.now = realNow;
      }
      assert.equal(prompts.length, 3 * attempts, "the failed selection is retried after the window");
      // A piece that keeps failing is not read again alongside a newly closed piece; only Retry reads it again.
      // The next piece's prompt quotes the failed piece as context, so a read is told apart by its source note.
      const failedNoteId = prompts[0].sourceNote.id;
      const readsFailedPiece = (prompt: any) => prompt.sourceNote.id === failedNoteId;
      respond = (prompt) => {
        if (readsFailedPiece(prompt)) throw new Error("fixture model is down");
        return [];
      };
      messages
        .get(failingChat.id)!
        .push(
          message(failingChat.id, "f5", "assistant", "z".repeat(23_990)),
          message(failingChat.id, "f6", "user", "A new tail."),
        );
      prompts.length = 0;
      await autoImport(failingChat.id);
      assert.ok(prompts.length > 0, "the newly closed piece is read");
      assert.ok(!prompts.some(readsFailedPiece), "and the piece that failed is not read again with it");
      await retryOnce();
      assert.ok(prompts.some(readsFailedPiece), "Retry reads the failed piece again");
      // Choosing another connection, or the retry window passing, also reads the held piece again.
      prompts.length = 0;
      await updateLtmExtractionConfig({ connectionId: "fixture-connection-2" }, autoRoot);
      await autoImport(failingChat.id);
      assert.ok(prompts.some(readsFailedPiece), "another connection reads the failed piece again");
      prompts.length = 0;
      Date.now = () => realNow() + LTM_AUTO_IMPORT_RETRY_MS;
      try {
        await autoImport(failingChat.id);
      } finally {
        Date.now = realNow;
      }
      assert.ok(prompts.some(readsFailedPiece), "and so does the retry window");
      await updateLtmExtractionConfig({ connectionId: null }, autoRoot);
      respond = () => [];

      // A permanent failure stops the batch (#2497). The piece it never started is not held back with the failed one.
      const stoppedChat = { ...roleplayChat, id: "chat-auto-stopped", name: "Stopped" };
      chats.push(stoppedChat);
      messages.set(stoppedChat.id, [
        message(stoppedChat.id, "s1", "user", "x".repeat(23_990)),
        message(stoppedChat.id, "s2", "assistant", "y".repeat(23_990)),
        message(stoppedChat.id, "s3", "user", "The tail."),
      ]);
      respond = () => {
        throw Object.assign(new Error("fixture model is not served"), { code: "model_not_found" });
      };
      prompts.length = 0;
      await autoImport(stoppedChat.id);
      assert.equal(prompts.length, 1, "no further piece starts after the model is unavailable");
      const stoppedNoteId = prompts[0].sourceNote.id;
      respond = () => [];
      prompts.length = 0;
      await autoImport(stoppedChat.id);
      assert.deepEqual(
        [prompts.length, prompts.some((prompt) => prompt.sourceNote.id === stoppedNoteId)],
        [1, false],
        "the next reply reads the piece that never started, and the failed piece still rests",
      );

      // Activity settles a failure by these ids, so a run names only the pieces it failed on and the ones it read.
      const autoEvents = async (chatId: string) =>
        (await readLtmDebugLog({}, autoRoot)).filter(
          (event) => event.action === "auto_import" && event.chatId === chatId,
        );
      const outcomes = async () => (await autoEvents(stoppedChat.id)).map(({ status, details }) => [status, details]);
      const stoppedPiece = (id: string) => `${stoppedChat.id}:messages:${id}`;
      assert.deepEqual(await outcomes(), [
        ["error", { failedSourceIds: [stoppedPiece("s1")] }],
        ["ok", { readSourceIds: [stoppedPiece("s2")] }],
      ]);
      await retryOnce(stoppedChat.id);
      assert.deepEqual((await outcomes()).at(-1), ["ok", { readSourceIds: [stoppedPiece("s1")] }]);

      // A branch imports its own message pieces, not the ones its siblings wrote after the split, and no summaries.
      const autoBranch = { ...roleplayChat, id: "chat-auto-branch", name: "Branch", groupId: "group-auto" };
      const autoSibling = {
        ...autoBranch,
        id: "chat-auto-sibling",
        name: "Sibling",
      };
      chats.push(autoBranch, autoSibling);
      messages.set(autoBranch.id, [message(autoBranch.id, "g1", "user", "The tail.")]);
      messages.set(autoSibling.id, [
        message(autoSibling.id, "g1-other", "user", "x".repeat(23_990)),
        message(autoSibling.id, "g2-other", "user", "Another tail."),
      ]);
      prompts.length = 0;
      await autoImport(autoBranch.id);
      assert.deepEqual(await autoEvents(autoBranch.id), [], "a sibling's pieces are not imported into the branch");
      assert.equal(prompts.length, 0);

      // An extraction that drops a unit but keeps others is finished: the kept memory is saved by the chat's choice, the
      // dropped one waits in Review, and the next reply does not read the piece again.
      const droppingChat = {
        ...roleplayChat,
        id: "chat-auto-dropping",
        name: "Dropping",
        metadata: { longTermMemoryChatMemories: "save" },
      };
      chats.push(droppingChat);
      messages.set(droppingChat.id, [
        message(droppingChat.id, "p1", "user", "x".repeat(23_990)),
        message(droppingChat.id, "p2", "user", "The tail."),
      ]);
      respond = (prompt) => [
        unit({
          bucket: "timeline_event",
          subjectId: "vault_opens",
          sectionKey: "event",
          title: "The vault opens",
          text: "The vault opens.",
          claimKind: "change",
          links: [{ target: prompt.sourceNote.id, relation: "extracted_from" }],
        }),
        { bucket: "not_a_bucket" },
      ];
      prompts.length = 0;
      await autoImport(droppingChat.id);
      assert.equal(prompts.length, 1, "the closed piece is extracted");
      const droppingEvent = (await autoEvents(droppingChat.id)).at(-1);
      assert.equal(droppingEvent?.status, "ok", "a dropped unit no longer leaves the piece unfinished");
      assert.equal(droppingEvent?.counts?.applied, 1, "the kept memory is saved");
      assert.equal(
        (await previewPackageInterop({ source: "messages", chatId: droppingChat.id, limit: 100 }, autoRoot)).samples[0]
          ?.freshness,
        "current",
      );
      await autoImport(droppingChat.id);
      assert.equal(prompts.length, 1, "the finished piece is not extracted again");

      // The same for an edited source: its note takes the fingerprint of the new text.
      const dropping = respond;
      respond = () => [];
      const editedChat = {
        ...roleplayChat,
        id: "chat-auto-edited",
        name: "Edited",
      };
      chats.push(editedChat);
      const editedMessages = [
        message(editedChat.id, "e1", "user", "a".repeat(23_990)),
        message(editedChat.id, "e2", "user", "The tail."),
      ];
      messages.set(editedChat.id, editedMessages);
      const editedFreshness = async () =>
        (await previewPackageInterop({ source: "messages", chatId: editedChat.id, limit: 100 }, autoRoot)).samples.find(
          (sample) => sample.sourceId === `${editedChat.id}:messages:e1`,
        )?.freshness;
      prompts.length = 0;
      await autoImport(editedChat.id);
      assert.equal(prompts.length, 1, "the closed piece is imported");
      assert.equal(await editedFreshness(), "current");
      editedMessages[0]!.content = "b".repeat(23_990);
      assert.equal(await editedFreshness(), "source_updated");
      respond = dropping;
      await autoImport(editedChat.id);
      assert.equal(prompts.length, 2, "the edited piece is extracted again");
      assert.equal((await autoEvents(editedChat.id)).at(-1)?.status, "ok", "a dropped unit is not a failure");
      assert.equal(await editedFreshness(), "current", "the source is up to date");
      await autoImport(editedChat.id);
      assert.equal(prompts.length, 2, "the finished edit is not extracted again");
      respond = () => [];
      prompts.length = 0;

      // "Read from: Summaries": the chat reads its finished summaries instead of its message pieces, never both. A
      // summary with no fixed range is rewritten as the chat grows, so it stays a manual import from Sources.
      // A sibling branch of the same group has a ranged summary of its own, which this branch must not read.
      const summariesSibling = {
        ...roleplayChat,
        id: "chat-auto-summaries-sibling",
        name: "Summaries sibling",
        groupId: "group-summaries",
        metadata: {
          summaryEntries: [{ id: "sum-x", content: "The sibling's story.", rangeStartIndex: 1, rangeEndIndex: 1 }],
        },
      };
      const summariesChat = {
        ...roleplayChat,
        id: "chat-auto-summaries",
        name: "Summaries",
        groupId: "group-summaries",
        metadata: {
          longTermMemoryChatReadFrom: "summaries",
          summaryEntries: [
            { id: "sum-a", content: "The vault opened.", rangeStartIndex: 1, rangeEndIndex: 1 },
            { id: "sum-b", content: "The guard fled.", rangeStartIndex: 2, rangeEndIndex: 2 },
            { id: "sum-c", content: "A rolling recap that keeps changing." },
          ],
        },
      };
      chats.push(summariesChat, summariesSibling);
      messages.set(summariesSibling.id, []);
      messages.set(summariesChat.id, [
        message(summariesChat.id, "s1", "user", "x".repeat(23_990)),
        message(summariesChat.id, "s2", "assistant", "y".repeat(23_990)),
        message(summariesChat.id, "s3", "user", "The tail is still being written."),
      ]);
      const summaryStatuses = async () =>
        (await previewPackageInterop({ source: "chats", chatId: summariesChat.id, limit: 100 }, autoRoot)).samples.map(
          ({ sourceId, status }) => ({ sourceId, status }),
        );
      prompts.length = 0;
      await autoImport(summariesChat.id);
      assert.equal(prompts.length, 2, "each finished summary is extracted once, and no message piece is");
      assert.deepEqual(
        (await autoEvents(summariesChat.id)).map(({ source, status, counts }) => ({
          source,
          status,
          imported: counts?.imported,
        })),
        [{ source: "chats", status: "ok", imported: 2 }],
        "the run reads the chats source and is logged in Activity",
      );
      assert.deepEqual(
        await summaryStatuses(),
        [
          { sourceId: "chat-auto-summaries:sum-a", status: "imported" },
          { sourceId: "chat-auto-summaries:sum-b", status: "imported" },
          { sourceId: "chat-auto-summaries:sum-c", status: "pending" },
        ],
        "the unranged summary waits for a manual import",
      );
      assert.deepEqual(
        (await previewPackageInterop({ source: "chats", chatId: summariesSibling.id, limit: 100 }, autoRoot)).samples
          .filter(({ sourceId }) => sourceId.startsWith(`${summariesSibling.id}:`))
          .map(({ sourceId, status }) => ({ sourceId, status })),
        [{ sourceId: "chat-auto-summaries-sibling:sum-x", status: "pending" }],
        "a sibling branch's summary is left to its own chat",
      );
      assert.deepEqual(
        (
          await previewPackageInterop({ source: "messages", chatId: summariesChat.id, limit: 100 }, autoRoot)
        ).samples.map(({ status }) => status),
        ["pending", "pending", "pending"],
        "the chat's message pieces stay unread while it reads summaries",
      );
      await autoImport(summariesChat.id);
      assert.equal(prompts.length, 2, "a reply with nothing new makes no model call");
      chats[chats.indexOf(summariesChat)] = {
        ...summariesChat,
        metadata: { ...summariesChat.metadata, longTermMemoryChatReadFrom: "messages" },
      };
      await autoImport(summariesChat.id);
      assert.equal(prompts.length, 4, "switched back to Messages, the chat reads its two closed pieces as before");

      // The global "Read from" applies to a chat with no choice of its own; a stored choice still wins.
      const globalReadChat = (id: string, choice?: string) => {
        const chat = {
          ...roleplayChat,
          id,
          name: id,
          metadata: {
            ...(choice ? { longTermMemoryChatReadFrom: choice } : {}),
            summaryEntries: [{ id: "sum-g", content: "The vault opened.", rangeStartIndex: 1, rangeEndIndex: 1 }],
          },
        };
        chats.push(chat);
        messages.set(id, [message(id, `${id}-1`, "user", "x".repeat(23_990)), message(id, `${id}-2`, "user", "Tail.")]);
        return chat;
      };
      const readStatuses = async (chatId: string, source: "chats" | "messages") =>
        (await previewPackageInterop({ source, chatId, limit: 100 }, autoRoot)).samples
          .filter(({ sourceId }) => sourceId.startsWith(`${chatId}:`))
          .map(({ status }) => status);
      await updateLtmExtractionConfig({ autoImportReadFrom: "summaries" }, autoRoot);
      const followsGlobal = globalReadChat("chat-read-global");
      const ownMessages = globalReadChat("chat-read-own-messages", "messages");
      prompts.length = 0;
      await autoImport(followsGlobal.id);
      assert.equal(prompts.length, 1, "no chat choice: the global Summaries reads the finished summary");
      assert.deepEqual(await readStatuses(followsGlobal.id, "chats"), ["imported"]);
      assert.deepEqual(
        await readStatuses(followsGlobal.id, "messages"),
        ["pending", "pending"],
        "its messages stay unread",
      );
      await autoImport(ownMessages.id);
      assert.equal(prompts.length, 2, "a chat set to Messages reads its closed piece under the global Summaries");
      assert.deepEqual(await readStatuses(ownMessages.id, "chats"), ["pending"], "and leaves its summary unread");
      await updateLtmExtractionConfig({ autoImportReadFrom: "messages" }, autoRoot);
      prompts.length = 0;

      // "Memories from this chat": the chat's choice beats the global one for the run's re-check and its accept step.
      const memoriesChat = (id: string, choice?: string) => {
        const chat = { ...roleplayChat, id, name: id, metadata: choice ? { longTermMemoryChatMemories: choice } : {} };
        chats.push(chat);
        messages.set(id, [message(id, `${id}-1`, "user", "x".repeat(23_990)), message(id, `${id}-2`, "user", "Tail.")]);
        return chat;
      };
      respond = (prompt) => [
        unit({
          bucket: "timeline_event",
          subjectId: `gate_${prompt.sourceNote.id.replace(/[^a-z0-9]/gi, "_").toLowerCase()}`,
          sectionKey: "event",
          title: "The gate opens",
          text: "The gate opens.",
          claimKind: "change",
          links: [{ target: prompt.sourceNote.id, relation: "extracted_from" }],
        }),
      ];
      const draftStore = new LongTermMemoryDraftStore(autoRoot);
      const applied = async (chatId: string) => (await autoEvents(chatId)).at(-1)?.counts?.applied;
      const pendingFor = async (chatId: string) =>
        (await draftStore.listDrafts({ status: "pending", chatId })).filter((draft) => draft.mutations.length).length;
      // Global: import on, accept off.
      const inherits = memoriesChat("chat-memories-global");
      const saves = memoriesChat("chat-memories-save", "save");
      const manual = memoriesChat("chat-memories-manual", "manual");
      prompts.length = 0;
      await autoImport(inherits.id);
      assert.equal(await applied(inherits.id), 0, "no chat choice: the global accept-off leaves changes for review");
      assert.equal(await pendingFor(inherits.id), 1, "and they wait in review");
      await autoImport(saves.id);
      assert.ok(((await applied(saves.id)) ?? 0) > 0, "a chat set to save accepts safe changes with the global off");
      assert.equal(await pendingFor(saves.id), 0, "and nothing waits for it");
      const promptsBeforeManual = prompts.length;
      await autoImport(manual.id);
      assert.equal(prompts.length, promptsBeforeManual, "a chat set to manual imports nothing with the global on");
      assert.deepEqual(await autoEvents(manual.id), [], "and logs nothing");
      // Global: import off, accept on.
      await updateLtmExtractionConfig({ autoImportChatSources: false, autoAcceptSafeChanges: true }, autoRoot);
      const reviews = memoriesChat("chat-memories-review", "review");
      const inheritsOff = memoriesChat("chat-memories-global-off");
      await autoImport(reviews.id);
      assert.equal(
        await applied(reviews.id),
        0,
        "a chat set to review leaves changes for review with global accept on",
      );
      assert.equal(await pendingFor(reviews.id), 1);
      const promptsBeforeOff = prompts.length;
      await autoImport(inheritsOff.id);
      assert.equal(prompts.length, promptsBeforeOff, "no chat choice falls back to the global import off");
      await updateLtmExtractionConfig({ autoImportChatSources: true, autoAcceptSafeChanges: false }, autoRoot);
      respond = () => [];
      prompts.length = 0;

      // "Save new memories to": chats that store the same destination write one shared memory, a chat with none keeps
      // its own copy, and a piece imported before the destination changed keeps the destination its note stores.
      const sharedDestination = { personaId: "persona-shared", personaIds: ["persona-shared"] };
      const sharedOther = { personaId: "persona-other", personaIds: ["persona-other"] };
      const destinationChat = (id: string, metadata: Record<string, unknown>) => {
        const chat = { ...roleplayChat, id, name: id, metadata: { longTermMemoryChatMemories: "save", ...metadata } };
        chats.push(chat);
        messages.set(id, [
          message(id, `${id}-1`, "user", `${"x".repeat(23_950)} Corwin Vale keeps the shared gate.`),
          message(id, `${id}-2`, "user", "Tail."),
        ]);
        return chat;
      };
      respond = (prompt) => [
        unit({
          bucket: "world_fact",
          subjectId: "shared_gate",
          sectionKey: "facts",
          title: "The shared gate",
          text: "The shared gate opens at dawn and closes at dusk.",
          links: [{ target: prompt.sourceNote.id, relation: "extracted_from" }],
        }),
        // A person with no character card: only a single chat or branch group can give them an identity.
        ...(prompt.sourceText.includes("Corwin Vale")
          ? [
              unit({
                bucket: "character_fact",
                subjectId: "corwin_vale",
                sectionKey: "role",
                title: "Corwin Vale",
                text: "Corwin Vale keeps the shared gate.",
                subjectNames: ["Corwin Vale"],
                links: [{ target: prompt.sourceNote.id, relation: "extracted_from" }],
              }),
            ]
          : []),
      ];
      const sharedA = destinationChat("chat-destination-a", { longTermMemoryChatDestination: sharedDestination });
      const sharedB = destinationChat("chat-destination-b", { longTermMemoryChatDestination: sharedDestination });
      const ownCopy = destinationChat("chat-destination-none", {});
      const invalid = destinationChat("chat-destination-invalid", { longTermMemoryChatDestination: {} });
      const gateNotes = async () =>
        (await new LongTermMemoryStorage(autoRoot).listNotes()).filter(
          (note) => note.type !== "source" && note.title === "The shared gate",
        );
      await autoImport(sharedA.id);
      await autoImport(sharedB.id);
      assert.deepEqual(
        (await gateNotes()).map((note) => note.destinationScope ?? note.scope),
        [sharedDestination],
        "two chats with the same destination write one memory scoped to it, and neither holds a private copy",
      );
      // The identity rule a Sources import to a character or persona follows: a destination wider than one chat or
      // group cannot mint a person without a card, so that fact is dropped, not saved under a borrowed identity.
      const corwinNotes = async () =>
        (await new LongTermMemoryStorage(autoRoot).listNotes()).filter(
          (note) => note.type !== "source" && note.subjects?.some((subject) => subject.key.includes("corwin_vale")),
        );
      assert.deepEqual(await corwinNotes(), [], "a shared destination mints no local character");
      await autoImport(ownCopy.id);
      await autoImport(invalid.id);
      assert.deepEqual(
        (await gateNotes()).map((note) => (note.destinationScope ?? note.scope).chatId ?? "shared").sort(),
        ["shared", ownCopy.id, invalid.id].sort(),
        "a chat with no stored destination, or an invalid one, still writes to the chat only",
      );
      assert.deepEqual(
        (await corwinNotes())
          .flatMap((note) => note.subjects.map((subject) => subject.key.replace(/_[0-9a-f]{12}(?=:|$)/gu, "")))
          .sort(),
        [
          "local_character:chat_chat_destination_invalid:corwin_vale",
          "local_character:chat_chat_destination_none:corwin_vale",
        ],
        "a chat-only import still gives that person an identity in its own chat",
      );
      const sourceDestinations = async (chatId: string) =>
        (await new LongTermMemoryStorage(autoRoot).listNotes({ type: "source" }))
          .filter((note) => note.provenance?.sourceId === chatId)
          .map((note) => note.destinationScope);
      assert.deepEqual(await sourceDestinations(sharedA.id), [sharedDestination]);
      // The destination changes, then an imported piece is edited: it is read again where its note stores it.
      chats[chats.indexOf(sharedA)] = {
        ...sharedA,
        metadata: { ...sharedA.metadata, longTermMemoryChatDestination: sharedOther },
      };
      messages.get(sharedA.id)![0]!.content = "z".repeat(23_990);
      const eventsBefore = (await autoEvents(sharedA.id)).length;
      await autoImport(sharedA.id);
      const editedEvents = await autoEvents(sharedA.id);
      assert.equal(editedEvents.length, eventsBefore + 1);
      assert.equal(editedEvents.at(-1)?.status, "ok", "an imported piece does not conflict");
      assert.equal(editedEvents.at(-1)?.counts?.imported, 1, "the edited piece is read again");
      assert.deepEqual(
        await sourceDestinations(sharedA.id),
        [sharedDestination],
        "it keeps the destination its source note stores",
      );
      respond = () => [];
      prompts.length = 0;

      // A reading cut off by the model's output limit is unfinished, and its memories wait in Review. A later pass must
      // not read the same text again: that would replace the waiting draft with a second attempt.
      const cutChat = {
        ...roleplayChat,
        id: "chat-auto-cut",
        name: "Cut",
      };
      chats.push(cutChat);
      const cutMessages = [
        message(cutChat.id, "c1", "user", "a".repeat(23_990)),
        message(cutChat.id, "c2", "user", "The tail."),
      ];
      messages.set(cutChat.id, cutMessages);
      respond = (prompt) => [
        unit({
          bucket: "timeline_event",
          subjectId: "bridge_falls",
          sectionKey: "event",
          title: "The bridge falls",
          // Each reading words it differently, so no attempt deduplicates against another.
          text: `The bridge falls, reading ${prompts.length}.`,
          claimKind: "change",
          links: [{ target: prompt.sourceNote.id, relation: "extracted_from" }],
        }),
      ];
      const cutPending = async () => draftStore.listDrafts({ status: "pending", chatId: cutChat.id });
      finishReason = "length";
      try {
        await autoImport(cutChat.id);
      } finally {
        finishReason = "stop";
      }
      assert.equal(prompts.length, 1, "the closed piece is read");
      assert.equal((await autoEvents(cutChat.id)).at(-1)?.status, "error", "a cut-off reading is logged as unfinished");
      const [cutDraft] = await cutPending();
      assert.ok(cutDraft?.mutations.length, "its memories wait in Review");
      const cutEvents = (await autoEvents(cutChat.id)).length;
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        retryLtmAutoImport(autoRoot, cutChat.id, "roleplay");
        mock.timers.tick(LTM_AUTO_IMPORT_QUIET_MS);
      } finally {
        mock.timers.reset();
      }
      await waitForAutoImport(cutChat.id);
      assert.equal(prompts.length, 1, "a later pass does not read the same text while its draft waits");
      assert.deepEqual(
        (await cutPending()).map((draft) => draft.id),
        [cutDraft!.id],
        "and the waiting draft is kept",
      );
      const restEvents = (await autoEvents(cutChat.id)).slice(cutEvents);
      assert.deepEqual(
        restEvents.map((event) => [event.status, event.counts?.waiting]),
        [["ok", 1]],
        "Retry logs once that the memories wait in Review, which clears the unfinished reading",
      );
      // Changed text is read again and replaces the draft, as before.
      cutMessages[0]!.content = "b".repeat(23_990);
      await autoImport(cutChat.id);
      assert.equal(prompts.length, 2, "changed text is read again");
      assert.equal((await draftStore.getDraft(cutDraft!.id))?.status, "superseded", "and replaces the waiting draft");
      // A manual import still reads the same text again and replaces its draft.
      const [readAgain] = await cutPending();
      const cutSourceId = (
        await previewPackageInterop({ source: "messages", chatId: cutChat.id, limit: 100 }, autoRoot)
      ).samples.find((sample) => sample.sourceId === `${cutChat.id}:messages:c1`)!.sourceId;
      await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      assert.equal(prompts.length, 3, "a manual import reads the same text again");
      assert.equal((await draftStore.getDraft(readAgain!.id))?.status, "superseded", "and replaces its draft");
      // A changed reading context makes the waiting draft stale, so a background pass reads the same text again.
      const [staleDraft] = await cutPending();
      await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          modes: ["roleplay", "game"],
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
        { keepPendingDrafts: true },
      );
      assert.equal(prompts.length, 4, "a background pass reads text whose waiting draft went stale");
      assert.equal((await draftStore.getDraft(staleDraft!.id))?.status, "superseded", "and replaces the stale draft");
      // A background read of the same text that keeps far fewer memories than the last read waits in Review, and the
      // last read's waiting draft stays.
      const bridgeFacts = [
        "The ferry runs only at dawn.",
        "Toll keepers wear copper masks.",
        "The river smells of iron after rain.",
        "Lanterns on the east bank are green.",
        "Fishermen avoid the third pier.",
        "The old mill grinds salt, not grain.",
        "Bells ring twice when the tide turns.",
        "Every bridge stone carries a carved number.",
      ];
      const bridgeFact = (text: string, index: number) =>
        unit({ bucket: "world_fact", subjectId: `bridge_fact_${index}`, sectionKey: "facts", text });
      respond = () => bridgeFacts.map(bridgeFact);
      await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      const [fullRead] = await cutPending();
      assert.equal(fullRead?.extractionOutcome?.keptUnits, 8, "the full read keeps every memory");
      respond = () => [bridgeFact(bridgeFacts[0]!, 0)];
      const shortImport = await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          modes: ["roleplay", "game"],
          extract: true,
          applyLowRisk: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
        { keepPendingDrafts: true },
      );
      assert.equal(prompts.length, 6, "a background pass reads the text again once the full read went stale");
      const [shortResult] = shortImport.imported;
      assert.equal(shortResult?.outcome?.keptUnits, 1);
      assert.deepEqual(shortResult?.appliedMutationIds, [], "the short read is not saved automatically");
      assert.equal(shortResult?.draft?.reviewRequired, true, "it waits in Review");
      assert.equal(shortResult?.draft?.status, "pending");
      assert.equal((await draftStore.getDraft(fullRead!.id))?.status, "pending", "the full read's draft stays");
      // A manual read keeps today's behaviour: it replaces both and needs no review.
      await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          extract: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      const [manualShort] = await cutPending();
      assert.equal(manualShort?.reviewRequired, false, "a manual short read needs no extra review");
      for (const id of [fullRead!.id, shortResult!.draft!.id])
        assert.equal((await draftStore.getDraft(id))?.status, "superseded", "a manual read replaces both drafts");
      // Once a full read is saved, reading the same answer again finds the saved memories: that is not a short read.
      respond = () => bridgeFacts.map(bridgeFact);
      const savedRead = await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          extract: true,
          applyLowRisk: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
      );
      assert.equal(savedRead.imported[0]?.appliedMutationIds.length, 8, "the full read is saved");
      const reread = await importPackageInterop(
        {
          source: "messages",
          sourceIds: [cutSourceId],
          chatId: cutChat.id,
          mode: "roleplay",
          modes: ["roleplay", "game"],
          extract: true,
          applyLowRisk: true,
          limit: 100,
        },
        autoRoot,
        new AbortController().signal,
        { keepPendingDrafts: true },
      );
      assert.equal(reread.imported[0]?.extractionStatus, "succeeded", "a changed context reads the saved text again");
      assert.ok((reread.imported[0]?.outcome?.keptUnits ?? 0) < 3, "the saved memories are not kept twice");
      assert.equal(reread.imported[0]?.draft?.reviewRequired, false, "so the re-read does not wait in Review");
      respond = () => [];
      prompts.length = 0;

      // Turning the setting off cancels a run that is already waiting.
      messages.get(failingChat.id)!.push(message(failingChat.id, "f3", "user", "y".repeat(23_990)));
      const failingEvents = (await autoEvents(failingChat.id)).length;
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        armLtmAutoImport(autoRoot, failingChat.id, "roleplay");
        await updateLtmExtractionConfig({ autoImportChatSources: false }, autoRoot);
        mock.timers.tick(LTM_AUTO_IMPORT_QUIET_MS);
      } finally {
        mock.timers.reset();
      }
      await waitForAutoImport(failingChat.id);
      assert.equal(prompts.length, 0, "a run armed before the setting was turned off makes no model call");
      assert.equal((await autoEvents(failingChat.id)).length, failingEvents, "and logs nothing");

      // Story dates from what the Engine saved for each piece's own messages, with no model call.
      const storyRoot = join(dataDir, "story-dates", "long-term-memory");
      const storyStore = new LongTermMemoryStorage(storyRoot);
      const storyChat = (
        chatId: string,
        mode: string,
        ids: string[],
        metadata: Record<string, unknown> | string = {},
      ) => {
        chats.push({ ...roleplayChat, id: chatId, name: chatId, mode, metadata });
        // The long first message closes its piece, so each chat has a one-message piece and then the rest.
        messages.set(
          chatId,
          ids.map((id, index) =>
            message(chatId, id, index % 2 ? "assistant" : "user", index ? `Line ${index}.` : "x".repeat(23_990)),
          ),
        );
        return importPackageInterop(
          {
            source: "messages",
            chatId,
            sourceIds: [`${chatId}:messages:${ids[0]}`, `${chatId}:messages:${ids[1]}`],
            extract: false,
            limit: 100,
          },
          storyRoot,
          new AbortController().signal,
        );
      };
      const datesOf = async (chatId: string) =>
        (await storyStore.listNotes({ type: "source" }))
          .filter((note) => note.provenance?.sourceId === chatId)
          .sort((left, right) => left.title.localeCompare(right.title))
          .map((note) => {
            if (!note.storyTime || note.storyTime.origin === "manual") return note.storyTime;
            const { sourceHash, ...date } = note.storyTime;
            assert.match(sourceHash ?? "", /^[a-f0-9]{64}$/, "an Engine date records the piece text it was read for");
            return date;
          });
      // Roleplay: the first and last World State date or time on the piece's messages; a snapshot of a message that
      // is not in any piece (another swipe or branch) dates nothing.
      gameStates.set("chat-story-rp", [
        { messageId: "sr1", date: " 14 Frostmonth ", time: "dusk\nfalling" },
        { messageId: "sr2", date: "14 Frostmonth", time: "midnight" },
        { messageId: "sr3", date: null, time: null },
        // A malformed row from the host is skipped.
        { messageId: "sr3", date: 42 as never, time: "dawn" },
        { messageId: "sr4", date: "15 Frostmonth", time: "morning" },
        { messageId: "sr-swiped-away", date: "1 Thawmonth", time: null },
      ]);
      await storyChat("chat-story-rp", "roleplay", ["sr1", "sr2", "sr3", "sr4"]);
      const rpDates = [
        { start: { date: "14 Frostmonth", time: "dusk falling" }, origin: "world_state" },
        {
          start: { date: "14 Frostmonth", time: "midnight" },
          end: { date: "15 Frostmonth", time: "morning" },
          origin: "world_state",
        },
      ];
      assert.deepEqual(await datesOf("chat-story-rp"), rpDates, "Roleplay pieces carry the tracker's dates");
      // A re-import never replaces a date the user typed.
      const [rpFirst] = (await storyStore.listNotes({ type: "source" })).filter(
        (note) => note.provenance?.sourceId === "chat-story-rp" && note.title.endsWith("message 1"),
      );
      const typed = { start: { date: "Midsummer" }, origin: "manual" as const };
      await storyStore.updateNote(rpFirst!.id, { storyTime: typed });
      gameStates.get("chat-story-rp")![0]!.date = "20 Frostmonth";
      await importPackageInterop(
        {
          source: "messages",
          chatId: "chat-story-rp",
          sourceIds: ["chat-story-rp:messages:sr1"],
          extract: false,
          limit: 100,
        },
        storyRoot,
        new AbortController().signal,
      );
      assert.deepEqual(await datesOf("chat-story-rp"), [typed, rpDates[1]], "a re-import keeps the typed date");
      // A date typed while an import waits on the vault lock is read under it, so the import does not replace it.
      await storyStore.updateNote(rpFirst!.id, { storyTime: rpFirst!.storyTime });
      const { withLtmVaultLock } =
        await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/vault-lock.ts");
      duringImport = async () => {
        duringImport = undefined;
        void withLtmVaultLock(storyRoot, async () => {
          await new Promise((resolve) => setTimeout(resolve, 150));
          await storyStore.updateNote(rpFirst!.id, { storyTime: typed });
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
      };
      await importPackageInterop(
        {
          source: "messages",
          chatId: "chat-story-rp",
          sourceIds: ["chat-story-rp:messages:sr1"],
          extract: false,
          limit: 100,
        },
        storyRoot,
        new AbortController().signal,
      );
      assert.deepEqual(
        await datesOf("chat-story-rp"),
        [typed, rpDates[1]],
        "a re-import keeps a date typed while it waited for the lock",
      );
      // Without listGameStates, the newest snapshot dates only the piece that holds its message.
      hostListsGameStates = false;
      gameStates.set("chat-story-fallback", [
        { messageId: "sf1", date: "2 Thawmonth", time: null },
        { messageId: "sf2", date: "3 Thawmonth", time: "noon" },
      ]);
      await storyChat("chat-story-fallback", "roleplay", ["sf1", "sf2"]);
      assert.deepEqual(
        await datesOf("chat-story-fallback"),
        [undefined, { start: { date: "3 Thawmonth", time: "noon" }, origin: "world_state" }],
        "the newest snapshot dates its own piece and no other",
      );
      // The newest snapshot can belong to a swipe the user moved away from; it dates nothing.
      gameStates.set("chat-story-swipe", [{ messageId: "sw2", swipeIndex: 1, date: "5 Thawmonth", time: null }]);
      await storyChat("chat-story-swipe", "roleplay", ["sw1", "sw2"]);
      assert.deepEqual(
        await datesOf("chat-story-swipe"),
        [undefined, undefined],
        "a snapshot of a swiped-away reply dates nothing",
      );
      // A newest snapshot outside every piece dates nothing, and a Roleplay chat ignores a game clock.
      gameStates.set("chat-story-outside", [{ messageId: "so-swiped-away", date: "9 Thawmonth", time: null }]);
      await storyChat("chat-story-outside", "roleplay", ["so1", "so2"], { gameTime: { day: 4, hour: 9, minute: 0 } });
      assert.deepEqual(
        await datesOf("chat-story-outside"),
        [undefined, undefined],
        "a piece with no Engine date stays undated",
      );
      hostListsGameStates = true;
      // A World State the host fails to read leaves the pieces undated but imported; a later read dates an undated one.
      gameStatesFail = true;
      const failedRead = await storyChat("chat-story-later", "roleplay", ["sl1", "sl2"]);
      gameStatesFail = false;
      assert.deepEqual(
        [failedRead.writeFailures.length, await datesOf("chat-story-later")],
        [0, [undefined, undefined]],
        "a failed World State read still imports the pieces",
      );
      gameStates.set("chat-story-later", [{ messageId: "sl2", date: "6 Thawmonth", time: null }]);
      await storyChat("chat-story-later", "roleplay", ["sl1", "sl2"]);
      assert.deepEqual(
        await datesOf("chat-story-later"),
        [undefined, { start: { date: "6 Thawmonth" }, origin: "world_state" }],
        "a re-import dates a piece imported undated",
      );
      // Game: the clock dates only the piece holding the chat's newest message.
      await storyChat(
        "chat-story-game",
        "game",
        ["sg1", "sg2"],
        JSON.stringify({ gameTime: { day: 3, hour: 14, minute: 5 } }),
      );
      assert.deepEqual(
        await datesOf("chat-story-game"),
        [undefined, { start: { date: "Day 3", time: "14:05" }, origin: "game_clock" }],
        "the game clock dates the newest piece only",
      );
      const gameSources = await loadChatStoryTimeSources(
        chats.find((chat) => chat.id === "chat-story-game")!,
        messages.get("chat-story-game")!,
      );
      assert.equal(
        stampPieceStoryTime(
          { messageIds: ["sg2"], sourceText: "Line 1." },
          { ...gameSources, gameStates: [{ messageId: "sg2", date: "Harvest Eve", time: null }] },
        )?.origin,
        "world_state",
        "a World State date wins over the game clock",
      );
      // Conversation: the real date of the first message, and of the last when the day differs, in the server's zone.
      const zone = process.env.TZ;
      process.env.TZ = "Pacific/Auckland";
      try {
        const talkId = "chat-story-talk";
        chats.push({ ...roleplayChat, id: talkId, name: talkId, mode: "conversation" });
        messages.set(talkId, [
          { ...message(talkId, "st1", "user", "x".repeat(23_990)), createdAt: "2026-10-27T20:30:00.000Z" },
          { ...message(talkId, "st2", "assistant", "Line 1."), createdAt: "2026-10-28T01:00:00.000Z" },
          { ...message(talkId, "st3", "user", "Line 2."), createdAt: "2026-10-28T12:15:00.000Z" },
        ]);
        await importPackageInterop(
          {
            source: "messages",
            chatId: talkId,
            sourceIds: [`${talkId}:messages:st1`, `${talkId}:messages:st2`],
            extract: false,
            limit: 100,
          },
          storyRoot,
          new AbortController().signal,
        );
      } finally {
        if (zone === undefined) delete process.env.TZ;
        else process.env.TZ = zone;
      }
      assert.deepEqual(
        await datesOf("chat-story-talk"),
        [
          { start: { date: "2026-10-28", time: "09:30" }, origin: "message_time" },
          {
            start: { date: "2026-10-28", time: "14:00" },
            end: { date: "2026-10-29", time: "01:15" },
            origin: "message_time",
          },
        ],
        "Conversation pieces carry the real date",
      );

      // A chat summary takes the date its messages carry, by the rules of a message piece, when it says which messages
      // it covers; a summary with no range, or a range the chat no longer has, imports undated.
      const summaryChat = async (
        chatId: string,
        mode: string,
        metadata: Record<string, unknown>,
        entries: string[],
      ) => {
        chats.push({ ...roleplayChat, id: chatId, name: chatId, mode, metadata });
        return importPackageInterop(
          {
            source: "chats",
            chatId,
            sourceIds: entries.map((entry) => `${chatId}:${entry}`),
            extract: false,
            limit: 100,
          },
          storyRoot,
          new AbortController().signal,
        );
      };
      const summaryEntries = [
        { id: "sum-a", content: "The vault opened.", rangeStartIndex: 1, rangeEndIndex: 2 },
        { id: "sum-b", content: "The tide turned.", rangeStartIndex: 3, rangeEndIndex: 4 },
        { id: "sum-gone", content: "A range the chat lost.", rangeStartIndex: 5, rangeEndIndex: 9 },
        { id: "sum-last", content: "A last-N summary.", messageCount: 20 },
      ];
      messages.set(
        "chat-story-sum",
        ["ss1", "ss2", "ss3", "ss4"].map((id, index) => message("chat-story-sum", id, "user", `Line ${index}.`)),
      );
      gameStates.set("chat-story-sum", [
        { messageId: "ss1", date: "14 Frostmonth", time: null },
        { messageId: "ss2", date: "15 Frostmonth", time: null },
        { messageId: "ss4", date: "20 Frostmonth", time: null },
      ]);
      const summaryResult = await summaryChat(
        "chat-story-sum",
        "roleplay",
        { summaryEntries },
        summaryEntries.map((entry) => entry.id),
      );
      assert.equal(summaryResult.writeFailures.length, 0);
      assert.deepEqual(
        await datesOf("chat-story-sum"),
        [
          { start: { date: "14 Frostmonth" }, end: { date: "15 Frostmonth" }, origin: "world_state" },
          { start: { date: "20 Frostmonth" }, origin: "world_state" },
          undefined,
          undefined,
        ],
        "a numbered summary takes the World State dates of its messages; one without a usable range stays undated",
      );
      // A World State that cannot be read leaves a summary undated but imported, and a later import dates it.
      gameStatesFail = true;
      messages.set("chat-story-sum-late", messages.get("chat-story-sum")!);
      gameStates.set("chat-story-sum-late", gameStates.get("chat-story-sum")!);
      const lateResult = await summaryChat(
        "chat-story-sum-late",
        "roleplay",
        { summaryEntries: summaryEntries.slice(0, 1) },
        ["sum-a"],
      );
      gameStatesFail = false;
      assert.deepEqual(
        [lateResult.writeFailures.length, await datesOf("chat-story-sum-late")],
        [0, [undefined]],
        "a failed read still imports the summary",
      );
      await importPackageInterop(
        {
          source: "chats",
          chatId: "chat-story-sum-late",
          sourceIds: ["chat-story-sum-late:sum-a"],
          extract: false,
          limit: 100,
        },
        storyRoot,
        new AbortController().signal,
      );
      assert.deepEqual(
        await datesOf("chat-story-sum-late"),
        [{ start: { date: "14 Frostmonth" }, end: { date: "15 Frostmonth" }, origin: "world_state" }],
        "a re-import dates a summary imported undated",
      );
      // A chat whose messages cannot be read imports its summary undated, without a write failure.
      messages.set("chat-story-sum-nomsg", messages.get("chat-story-sum")!);
      messagesFailFor = "chat-story-sum-nomsg";
      const noMessagesResult = await summaryChat(
        "chat-story-sum-nomsg",
        "roleplay",
        { summaryEntries: summaryEntries.slice(0, 1) },
        ["sum-a"],
      );
      messagesFailFor = undefined;
      assert.deepEqual(
        [noMessagesResult.writeFailures.length, await datesOf("chat-story-sum-nomsg")],
        [0, [undefined]],
        "an unreadable chat still imports its summary",
      );
      // Conversation: a day summary takes its day, a week summary the seven days from the Monday in its key.
      await summaryChat(
        "chat-story-days",
        "conversation",
        {
          daySummaries: { "28.10.2026": { summary: "Tea in the kitchen." } },
          weekSummaries: { "26.10.2026": "A week of tea." },
        },
        ["day:28.10.2026", "week:26.10.2026"],
      );
      assert.deepEqual(
        await datesOf("chat-story-days"),
        [
          { start: { date: "2026-10-26" }, end: { date: "2026-11-01" }, origin: "message_time" },
          { start: { date: "2026-10-28" }, origin: "message_time" },
        ],
        "Conversation day and week summaries carry their own days",
      );

      // Issue #3212: a memory with no room left holds back only the change that does not fit. The rest of the piece is
      // saved, the change waits in Review with its reason, and the piece is not read again.
      const fullRoot = join(dataDir, "full", "long-term-memory");
      const fullStorage = new LongTermMemoryStorage(fullRoot);
      const fullChat = { ...sealChat, id: "chat-full", name: "Full" };
      chats.push(fullChat);
      messages.set(fullChat.id, [
        message(fullChat.id, "f1", "user", `${"x".repeat(23_950)} Mira Vance arrives.`),
        message(fullChat.id, "f2", "assistant", `${"y".repeat(23_950)} The bell falls.`),
        message(fullChat.id, "f3", "user", `${"z".repeat(23_950)} The gate burns.`),
      ]);
      respond = (prompt) => {
        const from = { target: prompt.sourceNote.id, relation: "extracted_from" };
        const mira = (text: string, fields: Record<string, unknown> = {}) =>
          unit({
            bucket: "character_fact",
            subjectId: "mira_vance",
            sectionKey: "traits",
            title: "Mira Vance traits",
            text,
            subjectNames: ["Mira Vance"],
            links: [from],
            ...fields,
          });
        const event = (subjectId: string, title: string) =>
          unit({
            bucket: "timeline_event",
            subjectId,
            sectionKey: "event",
            title,
            text: `${title}.`,
            claimKind: "change",
            links: [from],
          });
        if (prompt.sourceText.includes("Mira Vance arrives")) return [mira("Mira Vance is a lamplighter.")];
        if (prompt.sourceText.includes("The bell falls"))
          return [mira("Mira Vance carries a brass key."), event("bell_falls", "The bell falls")];
        return [
          mira("Mira Vance now guards the gate.", {
            claimKind: "change",
            links: [from, { target: "timeline_gate_burns", relation: "caused_by" }],
          }),
          event("gate_burns", "The gate burns"),
        ];
      };
      const importFullPiece = async (entryId: string) => {
        const result = (await importPackageInterop(
          {
            source: "messages",
            chatId: fullChat.id,
            sourceIds: [`${fullChat.id}:messages:${entryId}`],
            destinationScope: { chatId: fullChat.id },
            extract: true,
            applyLowRisk: true,
            limit: 100,
          },
          fullRoot,
          new AbortController().signal,
        )) as any;
        return result.imported[0];
      };
      const miraNote = async () => (await fullStorage.listNotes({ type: "character" }))[0]!;
      const eventTitles = async () =>
        (await fullStorage.listNotes({ type: "timeline_event" })).map((item) => item.title).sort();
      const reviewOf = async (draftId: string) => {
        const review = await projectLongTermMemoryDraftReview({ root: fullRoot });
        const drafts = review.sources.flatMap((source) => source.drafts);
        return {
          blocked: drafts.find((item) => item.draft.id === draftId)!.blockReasons,
          rows: review.sources
            .flatMap((source) => source.targets.flatMap((target) => target.rows))
            .filter((row) => row.draftId === draftId),
        };
      };
      await importFullPiece("f1");
      const roomy = await miraNote();
      const { contributions: _contributions, ...roomyTraits } = roomy.sections.traits!;
      const withTraits = (text: string) => ({ sections: { ...roomy.sections, traits: { ...roomyTraits, text } } });
      await fullStorage.updateNote(roomy.id, withTraits("a".repeat(19_990)));

      const second = await importFullPiece("f2");
      assert.equal(second.extractionStatus, "succeeded", `a full memory does not fail the piece: ${second.error}`);
      assert.deepEqual(await eventTitles(), ["The bell falls"], "the piece's unrelated event is saved");
      const secondReview = await reviewOf(second.draft.id);
      assert.deepEqual(secondReview.blocked, [], "the piece's other suggestions stay listed in Review");
      assert.deepEqual(
        secondReview.rows.map((row) => [noteIdOf(row.mutation), row.diagnostics.map((item) => item.code)]),
        [[roomy.id, ["projection_limit_exceeded"]]],
        "only the change that does not fit waits, with its reason",
      );
      assert.equal((await miraNote()).sections.traits!.text, "a".repeat(19_990), "the full memory is unchanged");
      assert.deepEqual(
        (await previewPackageInterop({ source: "messages", chatId: fullChat.id, limit: 100 }, fullRoot)).samples
          .filter(({ sourceId }) => sourceId.endsWith(":f2"))
          .map(({ status, freshness }) => ({ status, freshness })),
        [{ status: "imported", freshness: "current" }],
        "the piece counts as read, so the next import skips it",
      );
      const acceptHeld = () =>
        applyLongTermMemoryDraft(second.draft.id, {
          root: fullRoot,
          mutationIds: secondReview.rows.map((row) => row.mutation.id),
          rebuildIndexes: false,
        });
      await assert.rejects(acceptHeld, { code: "projection_limit_exceeded" }, "adding it by hand still needs room");
      await fullStorage.updateNote(roomy.id, withTraits("Mira Vance is a lamplighter."));
      await acceptHeld();
      assert.match((await miraNote()).sections.traits!.text, /brass key/, "once shortened, the change can be added");

      // A memory also runs out of links. Here the piece's own link takes the last place, so the change fits but the
      // link to its event does not, and the change waits with it.
      const linked = await miraNote();
      await fullStorage.updateNote(roomy.id, {
        links: [
          ...linked.links,
          ...Array.from({ length: 249 - linked.links.length }, (_, index) => ({
            target: linked.links[0]!.target,
            relation: "involves" as const,
            aspect: `aspect ${index}`,
          })),
        ],
      });
      const third = await importFullPiece("f3");
      assert.equal(third.extractionStatus, "succeeded", `a memory full of links does not fail it: ${third.error}`);
      assert.deepEqual(await eventTitles(), ["The bell falls", "The gate burns"], "its event is saved");
      const thirdReview = await reviewOf(third.draft.id);
      assert.deepEqual(thirdReview.blocked, []);
      const gateBurns = (await fullStorage.listNotes({ type: "timeline_event" })).find(
        (item) => item.title === "The gate burns",
      )!;
      // Each waiting change as "what it changes: why it waits".
      const reasonsOf = (rows: typeof thirdReview.rows) =>
        rows
          .map(({ mutation, diagnostics }) => {
            const what = mutation.kind === "add_link" ? `link ${mutation.link.target}` : mutation.kind;
            return `${noteIdOf(mutation)} ${what}: ${diagnostics.map((item) => item.code).join()}`;
          })
          .sort();
      assert.deepEqual(
        reasonsOf(thirdReview.rows),
        [
          `${roomy.id} append_section: waits_for_full_memory`,
          `${roomy.id} link ${third.draft.source.sourceNoteId}: waits_for_full_memory`,
          `${roomy.id} link ${gateBurns.id}: projection_limit_exceeded`,
        ].sort(),
        "the link that does not fit waits, and so does the change that needs it, each with its reason",
      );

      // A piece that is read again updates its event, which can itself be full. What rests on the event's new text waits
      // with it, and so does what rests on that: a new memory, an event that names it, and a change that event caused.
      await fullStorage.updateNote(roomy.id, { links: linked.links });
      const { contributions: _eventContributions, ...eventSection } = gateBurns.sections.event!;
      const withEventText = (text: string) => ({ sections: { event: { ...eventSection, text } } });
      await fullStorage.updateNote(gateBurns.id, withEventText("b".repeat(19_990)));
      const gateSource = third.draft.source.sourceNoteId as string;
      const evidence = [`source_note:${gateSource}`];
      const fromGate = { target: gateSource, relation: "extracted_from" };
      const change = (id: number, fields: Record<string, unknown>) => ({
        id: `10000000-0000-4000-8000-00000000000${id}`,
        claimKind: "change",
        risk: "low",
        confidence: 0.9,
        summary: "Read the gate piece again",
        evidence,
        ...fields,
      });
      const newNote = (id: string, type: string, sectionKey: string, text: string, links: unknown[]) => ({
        kind: "create_note",
        note: {
          id,
          title: text,
          type,
          status: "active",
          modes: ["roleplay"],
          scope: third.draft.scope,
          tags: [],
          keywords: [],
          links: [fromGate, ...links],
          sections: { [sectionKey]: { text, updatedAt: new Date().toISOString(), evidence } },
        },
      });
      const again = await new LongTermMemoryDraftStore(fullRoot).createDraft({
        source: third.draft.source,
        scope: third.draft.scope,
        modes: third.draft.modes,
        response: {
          summary: "Read the gate piece again",
          mutations: [
            change(1, { kind: "append_section", noteId: gateBurns.id, sectionKey: "event", text: "It smoulders on." }),
            change(2, { kind: "set_keywords", noteId: gateBurns.id, keywords: ["smoulder"] }),
            change(
              3,
              newNote("world_gate_post", "world", "facts", "The gate post is ash.", [
                { target: gateBurns.id, relation: "caused_by" },
              ]),
            ),
            change(
              4,
              newNote("timeline_dawn_watch", "timeline_event", "event", "The dawn watch begins.", [
                { target: "world_gate_post", relation: "involves" },
              ]),
            ),
            change(5, {
              kind: "append_section",
              noteId: roomy.id,
              sectionKey: "traits",
              text: "Keeps the dawn watch.",
            }),
            change(6, {
              kind: "add_link",
              noteId: roomy.id,
              link: { target: "timeline_dawn_watch", relation: "caused_by" },
            }),
            change(7, newNote("timeline_rain_stops", "timeline_event", "event", "The rain stops.", [])),
          ],
        },
      } as never);
      const againApplied = await applyLongTermMemoryDraft(again.id, {
        root: fullRoot,
        autoApplyLowRiskOnly: true,
        rebuildIndexes: false,
      });
      const numberOf = (id: string) => Number(id.slice(-1));
      assert.deepEqual(
        againApplied.appliedMutationIds.map(numberOf).sort(),
        [2, 7],
        "what does not rest on it is saved",
      );
      const againReview = await reviewOf(again.id);
      assert.deepEqual(againReview.blocked, []);
      assert.deepEqual(
        againReview.rows
          .map((row) => [numberOf(row.mutation.id), ...row.diagnostics.map((item) => item.code)].join(" "))
          .sort(),
        [
          "1 projection_limit_exceeded",
          "3 waits_for_full_memory",
          "4 waits_for_full_memory",
          "5 waits_for_full_memory",
          "6 waits_for_full_memory",
        ],
        "every waiting change says why",
      );
      await fullStorage.updateNote(gateBurns.id, withEventText("The gate burns."));
      await applyLongTermMemoryDraft(again.id, {
        root: fullRoot,
        mutationIds: againReview.rows.map((row) => row.mutation.id),
        rebuildIndexes: false,
      });
      assert.match((await miraNote()).sections.traits!.text, /dawn watch/, "with room, they can be added together");

      // A new memory can itself have too many links once its source link is added. Its own changes and the ones that link
      // to it wait with it.
      const { note: crowded } = newNote("timeline_long_march", "timeline_event", "event", "The long march.", []);
      const march = await new LongTermMemoryDraftStore(fullRoot).createDraft({
        source: third.draft.source,
        scope: third.draft.scope,
        modes: third.draft.modes,
        response: {
          summary: "Read the march piece",
          mutations: [
            change(1, {
              kind: "create_note",
              note: {
                ...crowded,
                links: Array.from({ length: 250 }, (_, index) => ({
                  target: gateBurns.id,
                  relation: "involves",
                  aspect: `part_${index}`,
                })),
              },
            }),
            change(2, { kind: "set_keywords", noteId: crowded.id, keywords: ["march"] }),
            change(3, {
              kind: "add_link",
              noteId: roomy.id,
              link: { target: crowded.id, relation: "caused_by" },
            }),
            change(4, newNote("timeline_camp_rests", "timeline_event", "event", "The camp rests.", [])),
          ],
        },
      } as never);
      const marchApplied = await applyLongTermMemoryDraft(march.id, {
        root: fullRoot,
        autoApplyLowRiskOnly: true,
        rebuildIndexes: false,
      });
      assert.deepEqual(marchApplied.appliedMutationIds.map(numberOf), [4], "only the unrelated event is saved");
      const marchReview = await reviewOf(march.id);
      assert.deepEqual(marchReview.blocked, []);
      assert.deepEqual(
        marchReview.rows
          .map((row) => [numberOf(row.mutation.id), ...row.diagnostics.map((item) => item.code)].join(" "))
          .sort(),
        ["1 projection_limit_exceeded", "2 waits_for_full_memory", "3 waits_for_full_memory"],
        "a new memory that does not fit keeps every change that needs it waiting",
      );

      // Only a lack of room makes a change wait. One that could never be saved still fails.
      const { subjects: _subjects, ...unbound } = await miraNote();
      assert.throws(
        () =>
          projectLtmDraftOntoNotes({
            notes: new Map([[unbound.id, unbound]]),
            mutations: [
              {
                id: "10000000-0000-4000-8000-000000003212",
                claimKind: "static",
                kind: "set_subjects",
                risk: "low",
                confidence: 0.8,
                summary: "Two subjects on one character",
                evidence,
                noteId: unbound.id,
                subjects: [
                  { kind: "character", id: "a" },
                  { kind: "character", id: "b" },
                ],
              },
            ],
            context: { source: third.draft.source, scope: unbound.scope, modes: unbound.modes },
            timestamp: new Date().toISOString(),
            holdOverLimit: true,
          }),
        { code: "projection_invalid" },
      );
    },
    [() => releaseRuntime?.(), () => rm(dataDir, { recursive: true, force: true })],
  );
  process.stdout.write(
    "Long-Term Memory chat transcript import regression: pieces, speakers, scope, mode, branches, append freshness, kept piece cuts, previous-piece context, chat import detail, Engine story dates, and full memories ok\n",
  );
}

void runRegressionToCompletion("long-term-memory-chat-transcript-import", main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
