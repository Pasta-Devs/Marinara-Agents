import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { runRegressionToCompletion, runWithSafeCleanup } from "./regression-helpers.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";

// The package's folder keeps no empty folders: each appears with its first file. A fixture written straight to disk
// makes the folder it goes in.
async function writeFixture(path: string, data: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}
async function moveFixture(from: string, to: string) {
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
}

async function main() {
  const source = "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory";
  const { configurePackageRuntime } = await import(`${source}/package-runtime.ts`);
  const { readLtmDebugLog, recordLtmDebugEvent } = await import(`${source}/maintenance/debug-log.ts`);
  const { getLongTermMemoryDirectories, getLongTermMemoryRoot, ltmRejectedSuggestionsPath, notePathForId } =
    await import(`${source}/persistence/paths.ts`);
  const { LongTermMemoryStorage } = await import(`${source}/persistence/storage.ts`);
  const { invalidateLtmVaultSnapshot, readLtmVaultSnapshot, watchLtmVaultWrites } = await import(
    `${source}/persistence/vault-snapshot.ts`
  );
  const { LongTermMemoryDraftStore } = await import(`${source}/drafts/draft-store.ts`);
  const { applyLongTermMemoryDraft, preflightLongTermMemoryDraft, LtmDraftApplyError } = await import(
    `${source}/drafts/reconciliation.ts`
  );
  const { compileEvidenceUnitExtraction, sourceMetadataForEvidenceUnitDraft } = await import(
    `${source}/extraction/evidence-unit-extraction.ts`
  );
  const { buildTrustedLtmSubjectCatalog } = await import(`${source}/identity/subject-catalog.ts`);
  const { resolveLtmSubjectIdentities } = await import(`${source}/identity/subject-identity.ts`);
  const { extractionFingerprintForLtmSourceNote, isLtmSourceExtractionFingerprintCurrent, sourceHashForLtmSourceNote } =
    await import(`${source}/extraction/source-hash.ts`);
  const { projectLongTermMemoryDraftReview } = await import(`${source}/drafts/draft-review.ts`);
  const { activateLongTermMemoryStorage } = await import(`${source}/runtime.ts`);
  const { registerSettingsRoutes } = await import(`${source}/routes/settings.ts`);
  const engineRoot =
    process.env.MARINARA_ENGINE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../../Marinara-Engine");
  const Fastify = (
    await import(pathToFileURL(join(engineRoot, "packages/server/node_modules/fastify/fastify.js")).href)
  ).default;
  const {
    getLtmGlobalSettings,
    ltmSettingsPath,
    readLtmSettingsFile,
    splitUnknownLtmSettings,
    migrateLtmPackageAccess,
    updateLtmGlobalSettings,
    withNewerLtmSettings,
  } = await import(`${source}/settings.ts`);
  const { DEFAULT_LTM_EXTRACTION_CONFIG, getLtmExtractionConfig, ltmExtractionConfigPath, updateLtmExtractionConfig } =
    await import(`${source}/extraction/extraction-config.ts`);
  const { commitLtmMutation, ltmMutationTransactionSchema, recoverLtmMutations } = await import(
    `${source}/persistence/mutation-transaction.ts`
  );
  const { readLtmNoteSummary, writeLtmNoteSummary, rebuildLtmNoteSummary } = await import(
    `${source}/persistence/index-state.ts`
  );
  const { rebuildLongTermMemoryIndexes, loadOrRebuildLongTermMemoryIndexes } = await import(
    `${source}/recall/rebuild.ts`
  );
  const { repairLongTermMemory } = await import(`${source}/maintenance/maintenance.ts`);
  const { holdLtmEventLog, longTermMemoryRetentionConfigPath, pruneLtmRepairBackups, runLongTermMemoryRetention } =
    await import(`${source}/persistence/retention.ts`);
  const { correctLtmKeywordLabels, extractedLtmKeywords, ltmKeywordLabelsPath, withCorrectedLtmKeywordLabels } =
    await import(`${source}/maintenance/keyword-labels.ts`);
  const { previewLtmNoteForkRepair, applyLtmNoteForkRepair } = await import(`${source}/identity/note-fork-repair.ts`);
  const { createLtmIdentityRepairBackup } = await import(`${source}/identity/identity-repair.ts`);
  const { readLongTermMemoryUsage } = await import(`${source}/recall/usage.ts`);
  const { rebuildLtmActivityIndex, readLtmActivityEvents } = await import(`${source}/persistence/activity-index.ts`);
  const { renderSectionContributions } = await import(`${source}/persistence/section-contributions.ts`);
  const { buildStopWordSet, extractNoteKeywords } = await import(`${source}/recall/keyword-extract.ts`);
  const { mergeKeywords } = await import(`${source}/recall/keyword-extract.ts`);
  const { getLtmActiveKeywords, ltmKeywordKey, normalizeLtmKeywordIntent } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/keywords.ts");
  const { ltmScopesOverlap, validateLtmExplicitAvailability } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/scope.ts");
  const { normalizeDetailName } =
    await import("../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/vault/detail-name.ts");
  const { applyWeight, extractionForm, globalPayload, movedWeights, presetWeights, settingsForm } =
    await import("../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/settings/settings-form.ts");
  const { resetRows, settingEntries } =
    await import("../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/settings/settings-entries.ts");
  const {
    exportLongTermMemoryData,
    replaceLongTermMemoryData,
    deleteAllLongTermMemoryData,
    resetLongTermMemorySettings,
    parseLongTermMemoryBackup,
    previewLongTermMemoryBackup,
  } = await import(`${source}/persistence/backup-restore.ts`);
  const {
    addRejectedSuggestions,
    deleteRejectedSuggestion,
    deleteRejectedSuggestionsForSource,
    listRejectedSuggestions,
  } = await import(`${source}/drafts/rejected-suggestions.ts`);
  const { DEFAULT_LTM_GLOBAL_SETTINGS, ltmAgentSettingsSchema, ltmGlobalSettingsSchema, ltmNoteSchema, packageAccess } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts");

  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-storage-"));
  const warnings: unknown[][] = [];
  const logger = {
    debug() {},
    info() {},
    warn(...args: unknown[]) {
      warnings.push(args);
    },
    error() {},
  };
  const testRuntime = ltmTestRuntime(dataDir);
  const releaseHost = configurePackageRuntime({ ...testRuntime, logger });
  const root = join(dataDir, "long-term-memory");
  const freshRoot = join(dataDir, "fresh-long-term-memory");
  const timestamp = "2026-07-17T00:00:00.000Z";
  const noteInput = {
    id: "world_restart_proof",
    title: "Restart proof",
    type: "world",
    modes: ["roleplay"],
    scope: { chatId: "chat-a", chatIds: ["chat-a"] },
    tags: [],
    keywords: ["restart"],
    links: [],
    sections: {
      facts: {
        text: "This note survives runtime restart.",
        updatedAt: timestamp,
      },
    },
  };

  let first: Awaited<ReturnType<typeof activateLongTermMemoryStorage>> | null = null;
  let restarted: Awaited<ReturnType<typeof activateLongTermMemoryStorage>> | null = null;
  await runWithSafeCleanup(
    "LTM storage",
    async () => {
      const freshStorage = new LongTermMemoryStorage(freshRoot);
      await freshStorage.initializeLtmStore();
      for (const name of ["policies.json", "retrieval.json"]) {
        await assert.rejects(
          stat(join(freshRoot, "config", name)),
          { code: "ENOENT" },
          `fresh stores must omit inert ${name}`,
        );
      }

      assert.equal(getLongTermMemoryRoot(), root, "default root must remain join(dataDir, 'long-term-memory')");
      const sourceDirectory = join(root, "vault", "sources");
      await mkdir(sourceDirectory, { recursive: true });
      await writeFixture(
        join(sourceDirectory, "source_turn_legacy.json"),
        `${JSON.stringify({
          id: "source_turn_legacy",
          title: "Captured turn",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: ["captured_turn"],
          keywords: [],
          links: [],
          sections: {
            source: { text: "Legacy raw turn.", updatedAt: timestamp },
          },
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        })}\n`,
      );
      await writeFixture(
        join(sourceDirectory, "source_valid_import.json"),
        `${JSON.stringify({
          id: "source_valid_import",
          title: "Valid imported summary",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: ["imported_chat"],
          keywords: [],
          links: [],
          provenance: {
            kind: "chat_summary",
            sourceId: "chat-a",
            entryId: "summary-a",
          },
          sections: { source: { text: "Valid summary.", updatedAt: timestamp } },
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        })}\n`,
      );
      first = await activateLongTermMemoryStorage(root);
      assert.equal(await first.storage.getNote("source_turn_legacy"), null);
      assert.equal((await first.storage.getNote("source_valid_import"))?.id, "source_valid_import");
      const quarantineEntries = await readdir(join(root, "quarantine"));
      const capturedTurnQuarantine = quarantineEntries.find((entry) => entry.startsWith("legacy-captured-turns-"));
      assert.ok(capturedTurnQuarantine);
      assert.deepEqual(await readdir(join(root, "quarantine", capturedTurnQuarantine)), ["source_turn_legacy.json"]);
      await first.storage.createNote(noteInput);
      const transcriptProvenance = { kind: "chat_transcript" as const, sourceId: "chat-a", entryId: "message-1" };
      await first.storage.createNote({
        ...noteInput,
        id: "source_transcript_import",
        title: "Imported chat messages",
        type: "source",
        tags: ["imported_chat_messages"],
        provenance: transcriptProvenance,
        sections: { source: { text: "User: Hello.", updatedAt: timestamp } },
      });
      {
        // Story dates: a chat piece stores its date and scan; a memory stores only a date the user typed.
        const { textHashForLtmSourceMaterial } = await import(`${source}/extraction/source-hash.ts`);
        const pieceHash = textHashForLtmSourceMaterial({ sourceText: "User: Hello." });
        const pieceTime = {
          start: { date: "Thursday", time: "morning" },
          origin: "stated" as const,
          evidence: "Thursday morning",
          sourceHash: pieceHash,
        };
        const pieceScan = {
          sourceHash: pieceHash,
          jumps: [{ quote: "The next morning", amount: 1, unit: "day" as const, implied: true as const }],
        };
        const before = await first.storage.getNote("source_transcript_import");
        const datedPiece = await first.storage.updateNote("source_transcript_import", {
          storyTime: pieceTime,
          storyTimeScan: pieceScan,
        });
        assert.deepEqual(datedPiece.storyTime, pieceTime);
        assert.deepEqual(datedPiece.storyTimeScan, pieceScan);
        assert.deepEqual(datedPiece.sections, before?.sections, "dating a piece leaves its text alone");
        assert.equal(
          sourceHashForLtmSourceNote(datedPiece),
          sourceHashForLtmSourceNote(before),
          "dating a piece keeps its source hash",
        );
        const manualTime = { start: { date: "First of Frostmonth" }, end: { time: "dusk" }, origin: "manual" as const };
        const datedMemory = await first.storage.updateNote(noteInput.id, { storyTime: manualTime });
        assert.deepEqual(datedMemory.storyTime, manualTime);
        assert.equal(datedMemory.sections.facts?.text, "This note survives runtime restart.");
        assert.deepEqual((await first.storage.getNote(noteInput.id))?.storyTime, manualTime, "a typed date is stored");
        await assert.rejects(
          first.storage.updateNote(noteInput.id, { title: "Stale", expectedVersion: datedMemory.version - 1 }),
          (error: any) => error.statusCode === 409 && error.code === "ltm_note_version_conflict",
          "an update based on an older copy is refused",
        );
        await assert.rejects(
          first.storage.updateNote(noteInput.id, {
            title: "Stale",
            expectedVersion: datedMemory.version,
            expectedUpdatedAt: "2020-01-01T00:00:00.000Z",
          }),
          (error: any) => error.statusCode === 409 && error.code === "ltm_note_version_conflict",
          "another copy with the same version, as after a restore, is refused",
        );
        assert.equal((await first.storage.getNote(noteInput.id))?.title, datedMemory.title, "the newer copy stays");
        const undated = await first.storage.updateNote(noteInput.id, {
          storyTime: undefined,
          expectedVersion: datedMemory.version,
          expectedUpdatedAt: datedMemory.updatedAt,
        });
        assert.equal(Object.hasOwn(undated, "expectedVersion"), false, "the expected version is not stored");
        assert.equal(Object.hasOwn(undated, "expectedUpdatedAt"), false, "nor is the expected time");
        assert.equal(undated.storyTime, undefined);
        assert.equal(
          Object.hasOwn((await first.storage.getNote(noteInput.id)) ?? {}, "storyTime"),
          false,
          "clearing a date removes it",
        );
        await assert.rejects(
          first.storage.updateNote(noteInput.id, { storyTime: { ...pieceTime } }),
          /A memory can store only a story date the user typed/,
        );
        await assert.rejects(
          first.storage.updateNote(noteInput.id, { storyTimeScan: pieceScan }),
          /Only source notes can store a story date scan/,
        );
        const stored = { ...datedPiece };
        const rejects = (patch: object, message: RegExp, label: string) =>
          assert.throws(() => ltmNoteSchema.parse({ ...stored, ...patch }), message, label);
        assert.equal(ltmNoteSchema.parse(stored).storyTime?.origin, "stated");
        rejects(
          { storyTime: { ...pieceTime, evidence: undefined } },
          /must keep its quote/,
          "stated date without its quote",
        );
        rejects(
          { storyTime: { ...pieceTime, sourceHash: undefined } },
          /must keep its quote/,
          "stated date without its hash",
        );
        rejects({ storyTime: { start: {}, origin: "manual" } }, /needs a date or a time/, "empty point");
        rejects(
          { storyTime: { start: { date: " Thursday" }, origin: "manual" } },
          /cannot start or end with spaces/,
          "padded date",
        );
        rejects(
          { storyTime: { start: { date: "Thursday\nFriday" }, origin: "manual" } },
          /cannot start or end with spaces/,
          "multi-line date",
        );
        rejects({ storyTime: { start: { date: "Thursday" }, origin: "guessed" } }, /origin/, "unknown origin");
        rejects(
          { storyTime: { start: { date: "Thursday" }, origin: "manual", note: "x" } },
          /Unrecognized key/,
          "extra key",
        );
        const jump = (patch: object) => ({
          storyTimeScan: { ...pieceScan, jumps: [{ ...pieceScan.jumps[0], ...patch }] },
        });
        rejects(jump({ amount: 2 }), /implied jump is always one day/, "implied jump of two days");
        rejects(jump({ implied: undefined, amount: 3, unit: null }), /./, "amount without a unit");
        rejects(jump({ amount: 0 }), /./, "zero jump");
        rejects({ storyTimeScan: { ...pieceScan, sourceHash: "abc" } }, /./, "short scan hash");
        assert.equal(
          ltmNoteSchema.parse({ ...stored, ...jump({ implied: undefined, amount: null, unit: null }) }).storyTimeScan
            ?.jumps[0]?.unit,
          null,
          "a jump with no length is kept",
        );
      }
      await first.cleanup();
      first = null;
      restarted = await activateLongTermMemoryStorage(root);
      assert.deepEqual(
        (await restarted.storage.getNote("source_transcript_import"))?.provenance,
        transcriptProvenance,
        "chat_transcript provenance survives a restart",
      );
      assert.equal(
        (await restarted.storage.getNote(noteInput.id))?.sections.facts?.text,
        "This note survives runtime restart.",
      );

      const interruptedNotes = ["world_interrupted_a", "world_interrupted_b"].map((id, index) => ({
        ...noteInput,
        id,
        title: `Interrupted ${index + 1}`,
        status: "active" as const,
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      const interruptedIds = interruptedNotes.map(() => randomUUID());
      for (const [index, interruptedNote] of interruptedNotes.entries()) {
        const transaction = ltmMutationTransactionSchema.parse({
          version: 1,
          id: interruptedIds[index],
          createdAt: new Date(Date.parse(timestamp) + index).toISOString(),
          status: "committed",
          files: [
            {
              path: `vault/world/${interruptedNote.id}.json`,
              before: null,
              after: interruptedNote,
            },
          ],
          events: [],
        });
        await writeFixture(notePathForId(interruptedNote.id, "world", root), `${JSON.stringify(interruptedNote)}\n`);
        await writeFixture(
          join(getLongTermMemoryDirectories(root).transactions, `${transaction.id}.json`),
          `${JSON.stringify(transaction)}\n`,
        );
      }
      const malformedJournal = join(getLongTermMemoryDirectories(root).transactions, "malformed.json");
      await writeFixture(malformedJournal, "{not-json\n");
      const notesBeforeRecovery = await restarted.storage.listNotes();
      await writeLtmNoteSummary(root, notesBeforeRecovery);
      await recoverLtmMutations(root);
      assert.equal((await readLtmNoteSummary(root)).total, notesBeforeRecovery.length);
      for (const [index, interruptedNote] of interruptedNotes.entries()) {
        assert.equal(
          JSON.parse(await readFile(notePathForId(interruptedNote.id, "world", root), "utf8")).id,
          interruptedNote.id,
        );
        await assert.rejects(
          stat(join(getLongTermMemoryDirectories(root).transactions, `${interruptedIds[index]}.json`)),
        );
      }
      await assert.rejects(stat(malformedJournal));
      const transactionQuarantine = join(root, "quarantine", "transactions");
      const quarantinedTransactions = await readdir(transactionQuarantine);
      assert.equal(quarantinedTransactions.length, 1);
      assert.equal(
        await readFile(join(transactionQuarantine, quarantinedTransactions[0]!, "malformed.json"), "utf8"),
        "{not-json\n",
      );

      // #1415: a settings field written by a newer version (for example before an update
      // rolled back) is ignored and logged by name, and saving keeps it in the file.
      await writeFixture(
        ltmSettingsPath(root),
        '{"version":1,"someNewSetting":"newer-value","extractionMode":"auto"}\n',
      );
      await writeFixture(ltmExtractionConfigPath(root), '{"version":1,"someNewExtractionSetting":true}\n');
      await writeFixture(
        join(getLongTermMemoryDirectories(root).config, "agent-settings.json"),
        '{"someNewAgentSetting":1}\n',
      );
      await writeFixture(longTermMemoryRetentionConfigPath(root), '{"version":1,"someNewRetentionSetting":true}\n');
      await restarted.cleanup();
      const warningsBeforeUnknownSettings = warnings.length;
      restarted = await activateLongTermMemoryStorage(root);
      const unknownSettingWarnings = warnings.slice(warningsBeforeUnknownSettings).map((args) => args.join(" "));
      for (const key of [
        "someNewSetting",
        "someNewExtractionSetting",
        "someNewAgentSetting",
        "someNewRetentionSetting",
      ]) {
        assert.ok(
          unknownSettingWarnings.some((line) => line.includes(key)),
          `activation must log ${key} by name`,
        );
      }
      assert.ok(
        unknownSettingWarnings.every((line) => !line.includes("newer-value") && !line.includes("extractionMode")),
        "the warning names unknown fields without values and does not report removed legacy fields",
      );
      await restarted.cleanup();
      restarted = null;
      assert.deepEqual(
        JSON.parse(await readFile(ltmSettingsPath(root), "utf8")),
        { version: 1, someNewSetting: "newer-value" },
        "startup keeps a newer settings field and still drops removed legacy fields",
      );
      assert.equal(
        JSON.parse(await readFile(longTermMemoryRetentionConfigPath(root), "utf8")).someNewRetentionSetting,
        true,
        "startup keeps a newer retention field",
      );
      assert.equal("someNewSetting" in (await getLtmGlobalSettings(root)), false);
      assert.equal("someNewExtractionSetting" in (await getLtmExtractionConfig(root)), false);
      assert.throws(() => ltmGlobalSettingsSchema.parse({ someNewSetting: true }), /unrecognized/i);
      await assert.rejects(
        updateLtmGlobalSettings({ someNewSetting: true }, root),
        /unrecognized/i,
        "a settings request with a field this version does not know must still be rejected",
      );
      assert.equal(
        JSON.stringify((await exportLongTermMemoryData(root)).settings).includes("someNew"),
        false,
        "backup export must succeed and leave out fields this version does not know",
      );
      assert.equal((await getLtmExtractionConfig(root)).finishCutOffAnswers, false, "finishCutOffAnswers defaults off");
      assert.equal(
        (await getLtmExtractionConfig(root)).chatImportDetail,
        "standard",
        "chatImportDetail defaults to standard",
      );
      assert.equal(
        (await getLtmExtractionConfig(root)).autoAcceptSafeChanges,
        false,
        "autoAcceptSafeChanges defaults off so imports stay review-first",
      );
      assert.equal(
        (await getLtmExtractionConfig(root)).autoImportChatSources,
        false,
        "autoImportChatSources defaults off so nothing imports without asking",
      );
      await updateLtmExtractionConfig(
        {
          aiKeywordExtraction: true,
          finishCutOffAnswers: true,
          chatImportDetail: "detailed",
          autoAcceptSafeChanges: true,
          autoImportChatSources: true,
        },
        root,
      );
      assert.equal(
        JSON.parse(await readFile(ltmExtractionConfigPath(root), "utf8")).someNewExtractionSetting,
        true,
        "saving extraction settings must keep a newer field",
      );
      assert.equal((await getLtmExtractionConfig(root)).finishCutOffAnswers, true, "finishCutOffAnswers saves");
      assert.equal((await getLtmExtractionConfig(root)).chatImportDetail, "detailed", "chatImportDetail saves");
      assert.equal((await getLtmExtractionConfig(root)).autoAcceptSafeChanges, true, "autoAcceptSafeChanges saves");
      assert.equal((await getLtmExtractionConfig(root)).autoImportChatSources, true, "autoImportChatSources saves");
      await writeFixture(
        ltmSettingsPath(root),
        '{"version":1,"someNewSetting":true,"longTermMemoryBudgetTokens":"x"}\n',
      );
      await assert.rejects(getLtmGlobalSettings(root), /expected number/i, "an invalid known field must still fail");

      // A newer version can also write keys inside nested objects, enum values this
      // version does not have, and values outside its range. Those load their defaults (a
      // list keeps its other entries), are logged by path without values, and stay in the
      // file until the user changes them. Retention cleanup pauses while its settings hold
      // one. Wrong types, a different version, request bodies and newer backups stay strict.
      let rollbackRoots = 0;
      const rollbackRoot = async (
        files: Partial<Record<"settings" | "extraction" | "agent" | "retention", unknown>>,
      ) => {
        const target = join(dataDir, `rollback-${++rollbackRoots}`);
        const config = getLongTermMemoryDirectories(target).config;
        const paths = {
          settings: ltmSettingsPath(target),
          extraction: ltmExtractionConfigPath(target),
          agent: join(config, "agent-settings.json"),
          retention: longTermMemoryRetentionConfigPath(target),
        };
        await mkdir(config, { recursive: true });
        for (const [name, value] of Object.entries(files)) {
          await writeFixture(paths[name as keyof typeof paths], `${JSON.stringify(value)}\n`);
        }
        return { root: target, paths };
      };
      const readConfigFile = async (path: string) => JSON.parse(await readFile(path, "utf8"));
      const newerFiles = {
        settings: {
          version: 1,
          longTermMemoryRecallContextMessages: 5,
          sourcesAvailabilityModes: ["roleplay", "conversation", "game", "adventure"],
          longTermMemoryBudgetTokens: 99_999,
          longTermMemoryMaxChunks: 0,
          longTermMemorySemanticWeight: 5,
          longTermMemoryStopWords: ["Kept", "w".repeat(100)],
        },
        extraction: {
          version: 1,
          verbosity: "low",
          temperature: 0.3,
          reasoningEffort: "xhigh",
          maxOutputTokens: 100_000,
          promptTemplates: [
            { id: "mine", name: "Mine", prompt: "Extract carefully.", description: "newer-description" },
            { id: "adv", name: "Adventure", prompt: "Adventure prompt." },
          ],
          activePromptTemplateIdsByMode: { roleplay: "mine", adventure: "adv" },
        },
        agent: { autoApplyLowRisk: true, importSource: "worldbooks" },
        retention: { version: 1, auditWindowDays: 20, receiptRetentionDays: 100_000 },
      };
      const newerValues = ["xhigh", "worldbooks", "newer-description", "99999", "100000", "www"];
      const newer = await rollbackRoot(newerFiles);
      const oldReceipt = join(getLongTermMemoryDirectories(newer.root).receipts, "receipt_rollback_old.json");
      await mkdir(dirname(oldReceipt), { recursive: true });
      await writeFixture(oldReceipt, `${JSON.stringify({ dispatchedAt: new Date(Date.now() - 365 * 86_400_000) })}\n`);
      const warningsBeforeNewer = warnings.length;
      await (await activateLongTermMemoryStorage(newer.root)).cleanup();
      await stat(oldReceipt).catch(() =>
        assert.fail("retention must not delete by a default that replaced a newer retention value"),
      );
      const newerWarnings = warnings.slice(warningsBeforeNewer).map((args) => args.join(" "));
      for (const path of [
        "sourcesAvailabilityModes.3",
        "longTermMemoryBudgetTokens",
        "longTermMemoryMaxChunks",
        "longTermMemoryStopWords.1",
        "reasoningEffort",
        "maxOutputTokens",
        "promptTemplates.0.description",
        "activePromptTemplateIdsByMode.adventure",
        "importSource",
        "receiptRetentionDays",
      ]) {
        assert.ok(
          newerWarnings.some((line) => line.includes(path)),
          `activation must load a newer file and log ${path}`,
        );
      }
      assert.ok(
        newerWarnings.every((line) => newerValues.every((value) => !line.includes(value))),
        "the warning names newer fields by path, never their values",
      );
      for (const name of ["settings", "extraction"] as const) {
        assert.deepEqual(
          await readConfigFile(newer.paths[name]),
          newerFiles[name],
          `activation must leave the newer ${name} values on disk`,
        );
      }
      assert.equal(
        (await readConfigFile(newer.paths.retention)).receiptRetentionDays,
        100_000,
        "activation must leave the newer retention value on disk",
      );
      const rolledBackGlobal = await getLtmGlobalSettings(newer.root);
      assert.equal(rolledBackGlobal.longTermMemoryRecallContextMessages, 5);
      assert.deepEqual(rolledBackGlobal.sourcesAvailabilityModes, ["roleplay", "conversation", "game"]);
      assert.deepEqual(rolledBackGlobal.longTermMemoryStopWords, ["Kept"]);
      for (const key of [
        "longTermMemoryBudgetTokens",
        "longTermMemoryMaxChunks",
        "longTermMemorySemanticWeight",
      ] as const) {
        assert.equal(rolledBackGlobal[key], DEFAULT_LTM_GLOBAL_SETTINGS[key], `${key} out of range loads its default`);
      }
      const rolledBackExtraction = await getLtmExtractionConfig(newer.root, "roleplay");
      assert.equal(rolledBackExtraction.verbosity, "low");
      assert.equal(rolledBackExtraction.temperature, 0.3);
      assert.equal(rolledBackExtraction.reasoningEffort, DEFAULT_LTM_EXTRACTION_CONFIG.reasoningEffort);
      assert.equal(rolledBackExtraction.maxOutputTokens, DEFAULT_LTM_EXTRACTION_CONFIG.maxOutputTokens);
      assert.equal(rolledBackExtraction.systemPrompt, "Extract carefully.");
      assert.deepEqual(rolledBackExtraction.promptTemplates, [
        { id: "mine", name: "Mine", prompt: "Extract carefully." },
        { id: "adv", name: "Adventure", prompt: "Adventure prompt." },
      ]);
      assert.deepEqual(rolledBackExtraction.activePromptTemplateIdsByMode, { roleplay: "mine" });
      assert.deepEqual(
        (await readLtmSettingsFile(newer.paths.agent, ltmAgentSettingsSchema, {})).settings,
        { autoApplyLowRisk: true },
        "a newer agent setting must not reach runtime settings",
      );

      // The Settings page sends its whole form: every field as the GET showed it, plus the change.
      // It saves stop words lowercased and without repeats.
      const settingsApp = Fastify();
      registerSettingsRoutes(settingsApp, {
        root: newer.root,
        storage: undefined as never,
        draftStore: undefined as never,
      });
      const saveForm = async (url: "/settings" | "/extraction-settings", change: Record<string, unknown>) => {
        const {
          enableLongTermMemory: _enabled,
          systemPrompt: _systemPrompt,
          activePromptTemplateId: _activePromptTemplateId,
          hideImportedMessagesAvailable: _hideImportedMessagesAvailable,
          ...form
        } = (await settingsApp.inject({ method: "GET", url })).json();
        if (form.longTermMemoryStopWords)
          form.longTermMemoryStopWords = [
            ...new Set(form.longTermMemoryStopWords.map((word: string) => word.toLowerCase())),
          ];
        const response = await settingsApp.inject({ method: "PUT", url, payload: { ...form, ...change } });
        assert.equal(response.statusCode, 200, response.body);
      };
      await saveForm("/extraction-settings", { temperature: 0.5 });
      await saveForm("/extraction-settings", { activePromptTemplateIdsByMode: { roleplay: null } });
      const savedExtraction = await readConfigFile(newer.paths.extraction);
      assert.equal(savedExtraction.temperature, 0.5);
      assert.deepEqual(
        [savedExtraction.reasoningEffort, savedExtraction.maxOutputTokens, savedExtraction.promptTemplates],
        [newerFiles.extraction.reasoningEffort, 100_000, newerFiles.extraction.promptTemplates],
        "saving the extraction form must keep every newer value it showed as a default",
      );
      assert.deepEqual(savedExtraction.activePromptTemplateIdsByMode, { roleplay: null, adventure: "adv" });
      await saveForm("/settings", { longTermMemoryDebug: true });
      const savedSettings = await readConfigFile(newer.paths.settings);
      assert.equal(savedSettings.longTermMemoryDebug, true);
      for (const [key, value] of Object.entries(newerFiles.settings)) {
        assert.deepEqual(savedSettings[key], value, `saving the settings form must keep the newer ${key}`);
      }
      await saveForm("/extraction-settings", { reasoningEffort: "high" });
      assert.equal((await readConfigFile(newer.paths.extraction)).reasoningEffort, "high");
      await saveForm("/extraction-settings", {
        promptTemplates: [{ id: "mine", name: "Mine", prompt: "Extract carefully." }],
      });
      assert.deepEqual(
        (await readConfigFile(newer.paths.extraction)).activePromptTemplateIdsByMode,
        { roleplay: null },
        "deleting a template must drop a newer mode's choice of it, or the newer version cannot load the file",
      );
      await saveForm("/settings", { sourcesAvailabilityModes: ["conversation"], longTermMemoryBudgetTokens: 4000 });
      const changedSettings = await readConfigFile(newer.paths.settings);
      assert.deepEqual(changedSettings.sourcesAvailabilityModes, ["conversation"], "a list the user sets replaces it");
      assert.equal(changedSettings.longTermMemoryBudgetTokens, 4000, "a value the user sets replaces it");
      assert.equal(changedSettings.longTermMemoryMaxChunks, 0, "a newer value the user did not change stays");
      await settingsApp.close();
      // A legacy prompt request replaces the templates; the saved active choices must name them.
      const legacyPrompt = await rollbackRoot({
        extraction: {
          version: 1,
          promptTemplates: [{ id: "mine", name: "Mine", prompt: "Mine.", description: "newer-description" }],
          activePromptTemplateIdsByMode: { roleplay: "mine" },
        },
      });
      await updateLtmExtractionConfig({ systemPrompt: "Custom" }, legacyPrompt.root);
      await assert.doesNotReject(
        getLtmExtractionConfig(legacyPrompt.root),
        "a legacy prompt request must save a loadable file",
      );

      // zod 4 names an enum or literal miss `invalid_value`; zod 3 names them `invalid_enum_value` and `invalid_literal`.
      const enumMiss = ["invalid_enum_value", "invalid_value"] as const;
      const zodIssue =
        (code: string | readonly string[], at: string) => (error: { issues?: { code: string; path: unknown[] }[] }) =>
          Boolean(error.issues?.some((issue) => [code].flat().includes(issue.code) && issue.path.join(".") === at));
      for (const [request, update, code, at] of [
        [{ reasoningEffort: "xhigh" }, updateLtmExtractionConfig, enumMiss, "reasoningEffort"],
        [{ maxOutputTokens: 100_000 }, updateLtmExtractionConfig, "too_big", "maxOutputTokens"],
        [
          { promptTemplates: [{ id: "x", name: "X", prompt: "p", description: "d" }] },
          updateLtmExtractionConfig,
          "unrecognized_keys",
          "promptTemplates.0",
        ],
        [{ sourcesAvailabilityModes: ["adventure"] }, updateLtmGlobalSettings, enumMiss, "sourcesAvailabilityModes.0"],
        [{ longTermMemoryBudgetTokens: 99_999 }, updateLtmGlobalSettings, "too_big", "longTermMemoryBudgetTokens"],
      ] as const) {
        await assert.rejects(update(request, newer.root), zodIssue(code, at), `a request with ${at} must stay strict`);
      }
      for (const [files, code, at] of [
        [
          { settings: { version: 1, sourcesAvailabilityModes: "roleplay" } },
          "invalid_type",
          "sourcesAvailabilityModes",
        ],
        [{ settings: { version: 1, longTermMemoryMaxChunks: 2.5 } }, "invalid_type", "longTermMemoryMaxChunks"],
        [{ settings: { version: 2 } }, ["invalid_literal", "invalid_value"], "version"],
      ] as const) {
        await assert.rejects(
          getLtmGlobalSettings((await rollbackRoot(files)).root),
          zodIssue(code, at),
          `${at} must still fail`,
        );
      }
      // The Engine may ship zod 4, which names an enum miss `invalid_value` and checks a list's length before its
      // entries; a newer entry in an oversized list must still be found and dropped alone.
      const z4 = await import(pathToFileURL(join(engineRoot, "packages/server/node_modules/zod/v4/index.js")).href);
      const z4Schema = z4
        .object({
          version: z4.literal(1).default(1),
          mode: z4.enum(["a", "b"]).optional(),
          modes: z4
            .array(z4.enum(["a", "b"]))
            .min(1)
            .max(3)
            .optional(),
          count: z4.number().max(10).optional(),
          nested: z4.object({ ok: z4.string().optional() }).strict().optional(),
        })
        .strict();
      const z4Split = splitUnknownLtmSettings(
        z4Schema,
        { version: 1, mode: "c", modes: ["a", "b", "a", "c"], count: 11, nested: { ok: "x", extra: 1 }, top: 1 },
        join(tmpdir(), `ltm-zod4-${randomUUID()}.json`),
      );
      assert.deepEqual(z4Split.known, { version: 1, modes: ["a", "b", "a"], nested: { ok: "x" } });
      assert.deepEqual(z4Split.unknown, { top: 1 });
      assert.deepEqual(z4Split.newer.map((entry: (string | number)[]) => entry.join(".")).sort(), [
        "count",
        "mode",
        "modes.3",
        "nested.extra",
      ]);
      const z4Version = splitUnknownLtmSettings(
        z4Schema,
        { version: 2 },
        join(tmpdir(), `ltm-zod4-${randomUUID()}.json`),
      );
      assert.deepEqual(z4Version.known, { version: 2 }, "a different version is kept so the parse still fails");
      assert.deepEqual(z4Version.newer, [], "a different version never counts as newer");
      assert.equal(z4Schema.safeParse(z4Version.known).success, false);
      const z4Oversized = splitUnknownLtmSettings(
        z4Schema,
        { version: 1, modes: ["a", "b", "a", "a", "c"] },
        join(tmpdir(), `ltm-zod4-${randomUUID()}.json`),
      );
      assert.deepEqual(z4Oversized.known, { version: 1 }, "a list still over its maximum after the drop falls back");
      assert.deepEqual(z4Oversized.newer.map((entry: (string | number)[]) => entry.join(".")).sort(), [
        "modes",
        "modes.4",
      ]);
      // zod 4 also reports `too_big` for a string given where a list belongs; the wrong type must not read as newer.
      const z4WrongType = splitUnknownLtmSettings(
        z4Schema,
        { version: 1, modes: "abcd" },
        join(tmpdir(), `ltm-zod4-${randomUUID()}.json`),
      );
      assert.deepEqual(
        z4WrongType.known,
        { version: 1, modes: "abcd" },
        "a wrong-typed list is kept so the parse fails",
      );
      assert.deepEqual(z4WrongType.newer, []);
      // zod 4 reports any enum non-member as `invalid_value`; only a string is a newer option, the rest a wrong type.
      for (const stored of [{ mode: null }, { modes: ["a", 5] }]) {
        const wrong = splitUnknownLtmSettings(
          z4Schema,
          { version: 1, ...stored },
          join(tmpdir(), `ltm-zod4-${randomUUID()}.json`),
        );
        assert.deepEqual(
          wrong.known,
          { version: 1, ...stored },
          `${JSON.stringify(stored)} is kept so the parse fails`,
        );
        assert.deepEqual(wrong.newer, []);
        assert.equal(z4Schema.safeParse(wrong.known).success, false);
      }
      const tooLongPrompt = await rollbackRoot({
        extraction: { version: 1, promptTemplates: [{ id: "t", name: "T", prompt: "x".repeat(20_001) }] },
      });
      await assert.rejects(
        getLtmExtractionConfig(tooLongPrompt.root),
        zodIssue("too_big", "promptTemplates.0.prompt"),
        "a range fallback that would leave a required field missing must fail naming the range",
      );
      const tooManyTemplates = await rollbackRoot({
        extraction: {
          version: 1,
          promptTemplates: Array.from({ length: 51 }, (_, index) => ({ id: `t${index}`, name: "T", prompt: "p" })),
          activePromptTemplateIdsByMode: { roleplay: "t0" },
        },
      });
      await assert.rejects(
        getLtmExtractionConfig(tooManyTemplates.root),
        zodIssue("too_big", "promptTemplates"),
        "a range fallback that would break the active-template rule must fail naming the range",
      );
      const onlyNewerModes = await rollbackRoot({ settings: { version: 1, sourcesAvailabilityModes: ["adventure"] } });
      await (await activateLongTermMemoryStorage(onlyNewerModes.root)).cleanup();
      assert.equal((await getLtmGlobalSettings(onlyNewerModes.root)).sourcesAvailabilityModes, undefined);
      assert.deepEqual((await readConfigFile(onlyNewerModes.paths.settings)).sourcesAvailabilityModes, ["adventure"]);

      const newerExport = await exportLongTermMemoryData((await rollbackRoot(newerFiles)).root);
      const exportedSettings = JSON.stringify(newerExport.settings);
      for (const value of [...newerValues, "description"]) {
        assert.ok(!exportedSettings.includes(value), `backup export must leave out the newer ${value}`);
      }
      assert.deepEqual(newerExport.settings.global.sourcesAvailabilityModes, ["roleplay", "conversation", "game"]);
      await replaceLongTermMemoryData(newerExport, (await rollbackRoot({})).root);
      // A newer version's settings do not cost the memories: a restore skips the ones this version does not know.
      const newerVault = await rollbackRoot({});
      const newerNote = await new LongTermMemoryStorage(newerVault.root).createNote(noteInput);
      const newerBackup = {
        ...newerExport,
        notes: [newerNote],
        settings: {
          global: { ...newerFiles.settings, someNewSetting: "newer-value" },
          extraction: newerFiles.extraction,
          retention: newerFiles.retention,
          agent: newerFiles.agent,
          someNewPart: { version: 1 },
        },
      };
      const restored = await rollbackRoot({});
      assert.equal((await previewLongTermMemoryBackup(newerBackup, restored.root)).incoming.notes, 1);
      await replaceLongTermMemoryData(newerBackup, restored.root);
      assert.deepEqual(await new LongTermMemoryStorage(restored.root).listNotes(), [newerNote]);
      const restoredSettings = await getLtmGlobalSettings(restored.root);
      assert.equal("someNewSetting" in restoredSettings, false);
      assert.equal(restoredSettings.longTermMemoryRecallContextMessages, 5, "a setting both versions know is restored");
      assert.equal((await getLtmExtractionConfig(restored.root)).verbosity, "low");
      for (const [name, part] of [
        ["settings", "global"],
        ["extraction", "extraction"],
        ["retention", "retention"],
        ["agent", "agent"],
      ] as const) {
        const file = await readConfigFile(restored.paths[name]);
        for (const [key, value] of Object.entries(newerBackup.settings[part]))
          assert.deepEqual(file[key], value, `the restored ${name} file keeps ${key} for a version that knows it`);
      }
      assert.equal(
        (await runLongTermMemoryRetention({ root: restored.root, force: true })).skippedNewerSettings,
        true,
        "retention must wait after a restore too, not delete by a limit nobody chose",
      );
      for (const [damaged, refused] of [
        [{ notes: [{ ...newerNote, someNewField: true }] }, zodIssue("unrecognized_keys", "notes.0")],
        [{ version: 2 }, zodIssue(["invalid_literal", "invalid_value"], "version")],
        [{ someNewList: [] }, zodIssue("unrecognized_keys", "")],
        [{ settings: null }, zodIssue("invalid_type", "settings")],
        [
          { settings: { ...newerBackup.settings, extraction: { version: 2 } } },
          zodIssue(["invalid_literal", "invalid_value"], "settings.extraction.version"),
        ],
        [
          { settings: { ...newerBackup.settings, global: { version: 1, longTermMemoryBudgetTokens: "many" } } },
          zodIssue("invalid_type", "settings.global.longTermMemoryBudgetTokens"),
        ],
      ] as const)
        await assert.rejects(
          replaceLongTermMemoryData({ ...newerBackup, ...damaged }, (await rollbackRoot({})).root),
          refused,
          `a backup with ${JSON.stringify(Object.keys(damaged))} it cannot read whole must still be refused`,
        );
      // A restore that stops halfway keeps the memories, whichever file step it stops at: one step fails and the
      // restore rolls back, or the Engine closes there and the next start finishes the job.
      const { recoverInterruptedLtmBackupRestore } = await import(`${source}/persistence/restore-recovery.ts`);
      const hostFiles = testRuntime.files as Record<string, any>;
      const steps = ["write", "append", "move", "remove"].map((name) => [name, hostFiles[name]] as const);
      const stopRestoreAt = async (stop: number, closes: boolean) => {
        const vault = await rollbackRoot({});
        const oldNote = await new LongTermMemoryStorage(vault.root).createNote({ ...noteInput, title: "Old memory" });
        const hiddenFiles = async () =>
          (await readdir(dirname(vault.root))).filter((name) => name.startsWith(`.${basename(vault.root)}-`));
        let step = 0;
        for (const [name, run] of steps)
          hostFiles[name] = async (...args: unknown[]) => {
            // Counted from the first journal write: until then nothing of the vault has been touched.
            if (step || (name === "write" && String(args[0]).endsWith("-restore.json"))) step += 1;
            if (step === stop || (closes && step > stop)) throw new Error("The restore stopped here");
            return run(...args);
          };
        let finished = false;
        try {
          await replaceLongTermMemoryData(newerBackup, vault.root);
          finished = true;
        } catch {
          // Which memories are there is what counts.
        } finally {
          for (const [name, run] of steps) hostFiles[name] = run;
        }
        const label = `${closes ? "closed" : "failed"} at step ${stop}`;
        if (closes) await recoverInterruptedLtmBackupRestore(vault.root);
        const notes = await new LongTermMemoryStorage(vault.root).listNotes();
        assert.equal(notes.length, 1, `${label}: the vault holds the old memories or the restored ones`);
        assert.deepEqual(await hiddenFiles(), [], `${label}: no hidden copy stays behind`);
        const kept = notes[0].title === oldNote.title ? "old" : "restored";
        return { kept, done: finished && step < stop };
      };
      for (const closes of [false, true]) {
        const kept: string[] = [];
        for (let stop = 1; ; stop += 1) {
          const outcome = await stopRestoreAt(stop, closes);
          if (outcome.done) break;
          kept.push(outcome.kept);
        }
        assert.ok(kept.includes("old"), "stopping early keeps the old memories");
        assert.deepEqual(kept, [...kept].sort(), "once the restored memories are in place, they stay");
      }
      // Delete all restores an export, which holds this version's fallbacks; the settings files stay as stored.
      const deleted = await rollbackRoot(newerFiles);
      await deleteAllLongTermMemoryData(deleted.root);
      assert.equal(
        (await readConfigFile(deleted.paths.retention)).receiptRetentionDays,
        100_000,
        "Delete all must leave the newer retention value on disk",
      );
      assert.equal(
        (await runLongTermMemoryRetention({ root: deleted.root, force: true })).skippedNewerSettings,
        true,
        "retention must stay paused after Delete all",
      );
      for (const name of ["settings", "extraction", "agent"] as const) {
        assert.deepEqual(
          await readConfigFile(deleted.paths[name]),
          newerFiles[name],
          `Delete all must leave the newer ${name} values on disk`,
        );
      }
      // Package sharing moves from the two global switches to one row per Agent, once, and never widens access.
      for (const share of [false, true]) {
        for (const accept of [false, true]) {
          const legacy = {
            version: 1,
            longTermMemoryShareWithPackages: share,
            longTermMemoryAcceptFromPackages: accept,
          };
          await writeFixture(
            ltmSettingsPath(root),
            `${JSON.stringify({ ...legacy, someNewSetting: "newer-value" })}\n`,
          );
          const before = await getLtmGlobalSettings(root);
          const label = `share ${share}, accept ${accept}`;
          for (const agent of ["slurp2", "noodle", "tally", "", null]) {
            assert.deepEqual(
              packageAccess(before, agent),
              { read: share && agent !== "tally" && !!agent, add: accept && agent === "slurp2" },
              `${label}: before the migration a listed Agent gets what the switches say (${agent})`,
            );
          }
          assert.equal(await migrateLtmPackageAccess(root), true, `${label}: the migration runs once`);
          const saved = JSON.parse(await readFile(ltmSettingsPath(root), "utf8"));
          assert.deepEqual(
            saved,
            {
              ...legacy,
              someNewSetting: "newer-value",
              longTermMemoryPackageAccess: {
                slurp2: { read: share, add: accept },
                noodle: { read: share, add: false },
              },
            },
            `${label}: each known Agent keeps exactly what the switches gave it, and older versions read the same switches`,
          );
          const after = await getLtmGlobalSettings(root);
          for (const agent of ["slurp2", "noodle", "tally", "", null]) {
            assert.deepEqual(packageAccess(after, agent), packageAccess(before, agent), `${label}: ${agent} unchanged`);
          }
          await updateLtmGlobalSettings({ longTermMemoryPackageAccess: { noodle: null } }, root);
          assert.equal(await migrateLtmPackageAccess(root), false, `${label}: the migration does not run again`);
          assert.deepEqual(
            (await getLtmGlobalSettings(root)).longTermMemoryPackageAccess,
            { slurp2: { read: share, add: accept } },
            `${label}: a later start keeps the user's per-Agent choices`,
          );
          assert.equal(packageAccess(await getLtmGlobalSettings(root), "noodle").read, false, `${label}: removed`);
          assert.deepEqual(
            [
              JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).longTermMemoryShareWithPackages,
              JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).longTermMemoryAcceptFromPackages,
            ],
            [false, accept],
            `${label}: with Noodle removed an older version, which can't tell Agents apart, must not let anyone read`,
          );
        }
      }
      // A start after the migration ran rewrites nothing: the next start's settings rewrite keeps the same bytes.
      const startRoot = join(dataDir, "long-term-memory-second-start");
      await (await activateLongTermMemoryStorage(startRoot)).cleanup();
      assert.equal(await migrateLtmPackageAccess(startRoot), true);
      const migratedBytes = await readFile(ltmSettingsPath(startRoot), "utf8");
      await (await activateLongTermMemoryStorage(startRoot)).cleanup();
      assert.equal(await migrateLtmPackageAccess(startRoot), false);
      assert.equal(
        await readFile(ltmSettingsPath(startRoot), "utf8"),
        migratedBytes,
        "a start after the migration leaves settings.json byte-identical",
      );
      const mapAllOn = {
        slurp2: { read: true, add: true },
        noodle: { read: true, add: false },
      };
      await writeFixture(
        ltmSettingsPath(root),
        `${JSON.stringify({ version: 1, longTermMemoryShareWithPackages: false, longTermMemoryAcceptFromPackages: true, longTermMemoryPackageAccess: mapAllOn })}\n`,
      );
      assert.deepEqual(
        (await getLtmGlobalSettings(root)).longTermMemoryPackageAccess,
        { slurp2: { read: false, add: true }, noodle: { read: false, add: false } },
        "reading turned off in an older version stays off for every Agent after upgrading",
      );
      assert.equal(
        packageAccess(
          await updateLtmGlobalSettings(
            { longTermMemoryShareWithPackages: false, longTermMemoryPackageAccess: { slurp2: { read: true } } },
            root,
          ),
          "slurp2",
        ).read,
        true,
        "a whole-form save with the summary switch still off can turn one Agent's reading on",
      );
      await writeFixture(
        ltmSettingsPath(root),
        `${JSON.stringify({ version: 1, longTermMemoryPackageAccess: { ...mapAllOn, slurp2: { read: true, add: true, someNewAccess: 1 } } })}\n`,
      );
      await updateLtmGlobalSettings({ longTermMemoryShareWithPackages: false }, root);
      assert.deepEqual(
        JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).longTermMemoryPackageAccess.slurp2,
        { read: false, add: true, someNewAccess: 1 },
        "a switch turned off is saved even when an Agent's row holds a newer field, which is kept",
      );
      await writeFixture(
        ltmSettingsPath(root),
        `${JSON.stringify({ version: 1, longTermMemoryBudgetTokens: "x", longTermMemoryPackageAccess: mapAllOn })}\n`,
      );
      await updateLtmGlobalSettings({ longTermMemoryBudgetTokens: 1_000 }, root);
      assert.deepEqual(
        (await getLtmGlobalSettings(root)).longTermMemoryPackageAccess,
        mapAllOn,
        "a save that repairs another field keeps the stored per-Agent choices",
      );
      await resetLongTermMemorySettings(root);
      assert.deepEqual(
        JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).longTermMemoryPackageAccess,
        { slurp2: { read: true, add: false }, noodle: { read: true, add: false } },
        "Reset settings writes the default per-Agent map, so the migration stays done",
      );
      assert.equal(await migrateLtmPackageAccess(root), false);
      // The user's own prompt templates are their writing, so a reset keeps them word for word, used by no chat type.
      const ownTemplates = [
        { id: "mine", name: "Mine", prompt: "Extract carefully.\n  Keep the names." },
        { id: "terse", name: "Terse", prompt: "One line each." },
      ];
      await updateLtmExtractionConfig(
        { promptTemplates: ownTemplates, activePromptTemplateIdsByMode: { roleplay: "terse" }, temperature: 1 },
        root,
      );
      const storedExtraction = JSON.parse(await readFile(ltmExtractionConfigPath(root), "utf8"));
      const newerTemplate = { id: "next", name: "Next", prompt: "p", description: "from a newer version" };
      await writeFixture(
        ltmExtractionConfigPath(root),
        `${JSON.stringify({ ...storedExtraction, promptTemplates: [...ownTemplates, newerTemplate] })}\n`,
      );
      await resetLongTermMemorySettings(root);
      const resetExtraction = await getLtmExtractionConfig(root);
      assert.deepEqual(
        resetExtraction,
        { ...DEFAULT_LTM_EXTRACTION_CONFIG, promptTemplates: resetExtraction.promptTemplates },
        "every extraction setting but the templates is back to its default, and no chat type uses a template",
      );
      assert.deepEqual(
        JSON.parse(await readFile(ltmExtractionConfigPath(root), "utf8")).promptTemplates,
        [...ownTemplates, newerTemplate],
        "a reset keeps the prompt templates, one with a newer version's field included",
      );
      await writeFixture(
        ltmExtractionConfigPath(root),
        `${JSON.stringify({ version: 1, temperature: "warm", promptTemplates: ownTemplates })}\n`,
      );
      await resetLongTermMemorySettings(root);
      assert.deepEqual(
        await getLtmExtractionConfig(root),
        { ...DEFAULT_LTM_EXTRACTION_CONFIG, promptTemplates: ownTemplates },
        "a setting that cannot be read does not cost the templates",
      );
      // Each damaged file stays on disk under its own name, and the log says which one it is.
      const configFolder = dirname(ltmExtractionConfigPath(root));
      const damagedCopies = async () => {
        const copies = (await readdir(configFolder)).filter((name) => /^extraction-damaged-\d+\.json$/u.test(name));
        const texts = await Promise.all(copies.map((name) => readFile(join(configFolder, name), "utf8")));
        await Promise.all(copies.map((name) => rm(join(configFolder, name))));
        return texts;
      };
      assert.equal((await damagedCopies()).length, 1, "and the file it could not read is kept");
      // One damaged template costs only itself.
      const longTemplate = { id: "long", name: "Long", prompt: "x".repeat(20_001) };
      const damaged = `${JSON.stringify({
        version: 1,
        systemPrompt: "y".repeat(20_001),
        promptTemplates: [
          ownTemplates[0],
          longTemplate,
          null,
          "text",
          { id: "bad id", prompt: "No name" },
          newerTemplate,
          ownTemplates[1],
        ],
      })}\n`;
      await writeFixture(ltmExtractionConfigPath(root), damaged);
      const warnedBefore = warnings.length;
      await resetLongTermMemorySettings(root);
      assert.deepEqual(
        JSON.parse(await readFile(ltmExtractionConfigPath(root), "utf8")).promptTemplates,
        [ownTemplates[0], newerTemplate, ownTemplates[1]],
        "every template that is valid by itself is kept",
      );
      assert.deepEqual(await damagedCopies(), [damaged], "the original file is still on disk, word for word");
      const [, keptCount, copyName] = warnings
        .slice(warnedBefore)
        .find(([message]) => /extraction settings are damaged/u.test(String(message))) as [string, number, string];
      assert.equal(keptCount, 3);
      assert.match(copyName, /^extraction-damaged-\d+\.json$/u);
      // Two templates with one id, and more than this version allows, are still all the user's own.
      const many = Array.from({ length: 51 }, (_, index) => ({ id: `own-${index}`, name: "Own", prompt: `P${index}` }));
      await writeFixture(
        ltmExtractionConfigPath(root),
        `${JSON.stringify({ version: 1, temperature: "warm", promptTemplates: [...many, many[0]] })}\n`,
      );
      await resetLongTermMemorySettings(root);
      const manyKept = JSON.parse(await readFile(ltmExtractionConfigPath(root), "utf8")).promptTemplates;
      assert.deepEqual(
        manyKept.map(({ prompt }: { prompt: string }) => prompt),
        [...many, many[0]!].map(({ prompt }) => prompt),
      );
      assert.equal(new Set(manyKept.map(({ id }: { id: string }) => id)).size, 52);
      await damagedCopies();
      // Prompts from before templates are recovered one by one.
      await writeFixture(
        ltmExtractionConfigPath(root),
        `${JSON.stringify({ version: 1, systemPromptsByMode: { conversation: "Keep conversation.", game: "z".repeat(20_001) } })}\n`,
      );
      await resetLongTermMemorySettings(root);
      assert.deepEqual(
        (await getLtmExtractionConfig(root)).promptTemplates?.map(({ prompt }: { prompt: string }) => prompt),
        ["Keep conversation."],
        "an oversized prompt does not cost the other mode's",
      );
      await damagedCopies();
      // No page shows retention, so a reset keeps it, and replaces only a file it cannot read.
      const retentionPath = longTermMemoryRetentionConfigPath(root);
      const retentionDays = async () => JSON.parse(await readFile(retentionPath, "utf8")).eventRetentionDays;
      await writeFixture(retentionPath, '{"version":1,"eventRetentionDays":365}\n');
      await resetLongTermMemorySettings(root);
      assert.equal(await retentionDays(), 365);
      await writeFixture(retentionPath, "not json");
      await resetLongTermMemorySettings(root);
      assert.equal(await retentionDays(), 180);
      // A file that cannot be opened may hold templates nobody can see, so the reset stops before it writes anything.
      await updateLtmGlobalSettings({ longTermMemoryBudgetTokens: 3_000 }, root);
      await writeFixture(
        ltmExtractionConfigPath(root),
        `${JSON.stringify({ version: 1, temperature: 1, promptTemplates: ownTemplates })}\n`,
      );
      const configTexts = async () =>
        Object.fromEntries(
          await Promise.all(
            (await readdir(configFolder))
              .sort()
              .map(async (name) => [name, await readFile(join(configFolder, name), "utf8")]),
          ),
        );
      const untouched = await configTexts();
      const resetApp = Fastify();
      registerSettingsRoutes(resetApp, { root, storage: undefined as never, draftStore: undefined as never });
      await chmod(ltmExtractionConfigPath(root), 0o000);
      try {
        await assert.rejects(resetLongTermMemorySettings(root), { code: "EACCES" });
        assert.equal(
          (await resetApp.inject({ method: "POST", url: "/settings/reset" })).statusCode,
          500,
          "the page gets an error, so it does not report a reset",
        );
      } finally {
        await chmod(ltmExtractionConfigPath(root), 0o600);
      }
      assert.deepEqual(await configTexts(), untouched, "a reset that cannot read the templates changes no file");
      // A file that is not JSON is what a reset repairs too; its templates are lost, but not their text.
      await writeFixture(ltmExtractionConfigPath(root), '{"version":1,"promptTemplates":');
      await writeFixture(ltmSettingsPath(root), "not json");
      // After a restart this file stops the vault from opening, as ARCHITECTURE.md says; a damaged extraction.json does not.
      const damagedRoot = join(dataDir, "restarted-with-damage");
      await writeFixture(ltmExtractionConfigPath(damagedRoot), "not json");
      await new LongTermMemoryStorage(damagedRoot).initializeLtmStore();
      await assert.rejects(getLtmExtractionConfig(damagedRoot));
      await writeFixture(ltmSettingsPath(`${damagedRoot}-too`), "not json");
      await assert.rejects(new LongTermMemoryStorage(`${damagedRoot}-too`).initializeLtmStore());
      const resetReply = await resetApp.inject({ method: "POST", url: "/settings/reset" });
      assert.equal(resetReply.statusCode, 200, resetReply.body);
      assert.deepEqual(await getLtmExtractionConfig(root), DEFAULT_LTM_EXTRACTION_CONFIG);
      assert.deepEqual(await getLtmGlobalSettings(root), await getLtmGlobalSettings(freshRoot));
      assert.deepEqual(await damagedCopies(), ['{"version":1,"promptTemplates":']);

      // The list in the reset dialog is what the reset really changes: no setting missing, none that stays as it is.
      const changedGlobal: Record<string, unknown> = {
        longTermMemoryBudgetTokens: 2_000,
        longTermMemoryScoreThreshold: 0.5,
        longTermMemoryRecallContextMessages: 9,
        longTermMemoryStopWords: ["said"],
        longTermMemoryStopWordsFilterGenerated: false,
        longTermMemoryIncludeResolved: true,
        longTermMemoryRecallPreamble: "Mine.",
        longTermMemoryDebug: true,
        longTermMemoryPackageAccess: { slurp2: { read: false, add: true }, noodle: { read: true, add: false } },
        longTermMemoryHideImportedMessages: true,
        longTermMemoryHideTailMessages: 3,
        sourcesAvailabilityModes: ["roleplay", "game"],
      };
      const changedExtraction: Record<string, unknown> = {
        connectionId: "mine",
        reasoningEffort: "high",
        verbosity: "high",
        maxOutputTokens: 5_000,
        temperature: 1.5,
        maxSourceTokens: 9_000,
        activePromptTemplateIdsByMode: { game: "mine" },
        aiKeywordExtraction: true,
        finishCutOffAnswers: true,
        autoAcceptSafeChanges: true,
        autoImportChatSources: true,
        autoImportReadFrom: "summaries",
        autoImportLeaveMessages: 7,
        chatImportDetail: "detailed",
        useExtractionAgentOnGameMode: true,
      };
      const recallStyleKeys = [
        "longTermMemoryRecallStyle",
        "longTermMemorySemanticWeight",
        "longTermMemoryLexicalWeight",
        "longTermMemoryGraphWeight",
        "longTermMemoryKeywordWeight",
      ];
      const exempt = new Set([
        "version",
        // No page offers these: the first is unused, the next two sum up the Agents for older versions, the rest
        // follow from the templates or are fixed in code.
        "enableLongTermMemory",
        "longTermMemoryShareWithPackages",
        "longTermMemoryAcceptFromPackages",
        "systemPrompt",
        "activePromptTemplateId",
        "existingNoteMaxChunks",
        "existingNoteMaxTokens",
        "promptTemplates",
      ]);
      const everySetting = Object.keys({ ...DEFAULT_LTM_GLOBAL_SETTINGS, ...DEFAULT_LTM_EXTRACTION_CONFIG })
        .concat("sourcesAvailabilityModes")
        .filter((key) => !exempt.has(key))
        .sort();
      assert.deepEqual(
        [...Object.keys(changedGlobal), ...Object.keys(changedExtraction), ...recallStyleKeys].sort(),
        everySetting,
        "a new setting belongs in this check, and in the reset dialog",
      );
      /** Which settings the server's reset changes, and the rows the dialog lists for them before it. */
      const resetWith = async (global: Record<string, unknown>, extraction: Record<string, unknown>) => {
        await updateLtmGlobalSettings(global, root);
        await updateLtmExtractionConfig({ promptTemplates: ownTemplates, ...extraction }, root);
        const read = async () => ({
          global: await getLtmGlobalSettings(root),
          extraction: await getLtmExtractionConfig(root),
        });
        const before = await read();
        const saved = { global: settingsForm(before.global), extraction: extractionForm(before.extraction) };
        const t = (key: string) => key.split(".").at(-1)!;
        const rows: Array<{ key: string; now: string; next: string }> = resetRows({
          t: t as never,
          entries: settingEntries({
            t: t as never,
            locale: "en",
            agentIds: ["noodle", "slurp2"],
            agentName: (id: string) => id,
            connectionName: (id: string | null) => id ?? "none",
          }),
          saved,
          global: before.global,
          extraction: before.extraction,
        });
        assert.equal((await resetApp.inject({ method: "POST", url: "/settings/reset" })).statusCode, 200);
        const after = await read();
        const flat = ({ global: g, extraction: e }: typeof before) => ({ ...g, ...e }) as Record<string, unknown>;
        return {
          rows: rows.map(({ key }) => key),
          changed: everySetting.filter((key) => JSON.stringify(flat(before)[key]) !== JSON.stringify(flat(after)[key])),
        };
      };
      const rowsOf: Record<string, string[]> = {
        longTermMemoryBudgetTokens: ["budget"],
        longTermMemoryScoreThreshold: ["strictness"],
        longTermMemoryRecallContextMessages: ["recent"],
        longTermMemoryStopWords: ["stopWords"],
        longTermMemoryStopWordsFilterGenerated: ["stopKeywords"],
        longTermMemoryIncludeResolved: ["resolved"],
        longTermMemoryRecallPreamble: ["intro"],
        longTermMemoryDebug: ["debug"],
        longTermMemoryPackageAccess: ["agent-slurp2"],
        longTermMemoryHideImportedMessages: ["hide"],
        longTermMemoryHideTailMessages: ["tail"],
        sourcesAvailabilityModes: ["availability"],
        connectionId: ["connection"],
        reasoningEffort: ["effort"],
        verbosity: ["verbosity"],
        maxOutputTokens: ["maxOutput"],
        temperature: ["temperature"],
        maxSourceTokens: ["maxSource"],
        activePromptTemplateIdsByMode: ["prompt-game"],
        aiKeywordExtraction: ["keywords"],
        finishCutOffAnswers: ["cutOff"],
        autoAcceptSafeChanges: ["chatMemories"],
        autoImportChatSources: ["chatMemories"],
        autoImportReadFrom: ["readFrom"],
        autoImportLeaveMessages: ["leave"],
        chatImportDetail: ["importDetail"],
        useExtractionAgentOnGameMode: ["game"],
      };
      assert.deepEqual(await resetWith({}, {}), { rows: [], changed: [] }, "defaults: nothing listed, nothing changed");
      for (const [key, value] of Object.entries(changedGlobal))
        assert.deepEqual(await resetWith({ [key]: value }, {}), { rows: rowsOf[key], changed: [key] }, key);
      for (const [key, value] of Object.entries(changedExtraction))
        assert.deepEqual(await resetWith({}, { [key]: value }), { rows: rowsOf[key], changed: [key] }, key);
      const styled = await resetWith({ longTermMemoryRecallStyle: "story" }, {});
      assert.deepEqual(styled.rows, ["style"]);
      assert.ok(styled.changed.includes("longTermMemoryRecallStyle"));
      const slid = await resetWith(
        {
          longTermMemoryRecallStyle: "custom",
          longTermMemoryRecallStyleBase: "balanced",
          longTermMemoryGraphWeight: 0.7,
        },
        {},
      );
      assert.deepEqual(slid, {
        rows: ["longTermMemoryGraphWeight"],
        changed: ["longTermMemoryGraphWeight", "longTermMemoryRecallStyle"],
      });
      const all = await resetWith({ ...changedGlobal, longTermMemoryRecallStyle: "exact" }, changedExtraction);
      assert.deepEqual(all.rows.slice().sort(), [...new Set([...Object.values(rowsOf).flat(), "style"])].sort());
      assert.equal(new Set(all.rows).size, all.rows.length);

      // Sliders moved from a style are saved as "custom" with the style they started from.
      const adjusted = await updateLtmGlobalSettings(
        { longTermMemoryRecallStyle: "custom", longTermMemoryRecallStyleBase: "story", longTermMemoryGraphWeight: 0.5 },
        root,
      );
      assert.deepEqual(
        [
          adjusted.longTermMemoryRecallStyle,
          adjusted.longTermMemoryRecallStyleBase,
          adjusted.longTermMemoryGraphWeight,
        ],
        ["custom", "story", 0.5],
      );
      const styleBase = "longTermMemoryRecallStyleBase";
      // An older version, whose schema has no such field, still reads the file, and its own save keeps the field.
      const olderSchema = ltmGlobalSettingsSchema.out.omit({ longTermMemoryRecallStyleBase: true });
      const readByOlder = await readLtmSettingsFile(ltmSettingsPath(root), olderSchema, {});
      assert.equal(readByOlder.settings.longTermMemoryRecallStyle, "custom");
      assert.equal(readByOlder.settings.longTermMemoryGraphWeight, 0.5);
      assert.equal(styleBase in readByOlder.settings, false);
      const savedByOlder = { ...readByOlder.settings, longTermMemoryBudgetTokens: 2_048 };
      await writeFixture(ltmSettingsPath(root), `${JSON.stringify(withNewerLtmSettings(savedByOlder, readByOlder))}\n`);
      assert.equal((await getLtmGlobalSettings(root)).longTermMemoryRecallStyleBase, "story");
      // A backup has to restore in that older version too, which refuses the whole file over a field it doesn't know.
      const backedUp = (await exportLongTermMemoryData(root)).settings.global;
      assert.equal(olderSchema.safeParse(backedUp).success, true, "an older version accepts the backed-up settings");
      assert.deepEqual([backedUp.longTermMemoryRecallStyle, backedUp.longTermMemoryGraphWeight], ["custom", 0.5]);
      await updateLtmGlobalSettings({ longTermMemoryRecallStyle: "exact" }, root);
      assert.equal(
        styleBase in JSON.parse(await readFile(ltmSettingsPath(root), "utf8")),
        false,
        "picking a style forgets the one the sliders were moved from",
      );
      // An older version left other weights beside a named style. Recall ignores them, and so does Memory Settings:
      // no slider reads as moved, and moving one saves that one on top of the style's own weights.
      const storyWeights = presetWeights("story");
      await writeFixture(
        ltmSettingsPath(root),
        `${JSON.stringify({
          version: 1,
          longTermMemoryRecallStyle: "story",
          longTermMemorySemanticWeight: 0.9,
          longTermMemoryLexicalWeight: 0.9,
          longTermMemoryGraphWeight: 0.9,
          longTermMemoryKeywordWeight: 0.9,
        })}\n`,
      );
      const namedStyle = settingsForm(await getLtmGlobalSettings(root));
      assert.deepEqual(movedWeights(namedStyle), []);
      assert.deepEqual(namedStyle, { ...namedStyle, longTermMemoryRecallStyle: "story", ...storyWeights });
      const oneMoved = applyWeight(namedStyle, "longTermMemoryGraphWeight", 0.6);
      assert.deepEqual(movedWeights(oneMoved), ["longTermMemoryGraphWeight"]);
      await updateLtmGlobalSettings(globalPayload(oneMoved, namedStyle), root);
      const storedMoved = JSON.parse(await readFile(ltmSettingsPath(root), "utf8"));
      assert.deepEqual(storedMoved, {
        ...storedMoved,
        ...storyWeights,
        longTermMemoryGraphWeight: 0.6,
        longTermMemoryRecallStyle: "custom",
        longTermMemoryRecallStyleBase: "story",
      });
      // Recall is limited by its token budget alone: a stored legacy memory count only caps the budget it came with.
      const storedLegacySettings = async (stored: Record<string, unknown>) => {
        await writeFixture(ltmSettingsPath(root), `${JSON.stringify({ version: 1, ...stored })}\n`);
        return getLtmGlobalSettings(root);
      };
      for (const [stored, budget, label] of [
        [{}, 1024, "a fresh install resolves the new default budget"],
        [{ longTermMemoryMaxChunks: 12 }, 1024, "a count of 12 with no budget caps the old 4096 default at 1024"],
        [{ longTermMemoryMaxChunks: 100, longTermMemoryBudgetTokens: 4096 }, 4096, "a roomy count keeps the budget"],
        [{ longTermMemoryMaxChunks: 1, longTermMemoryBudgetTokens: 512 }, 256, "a count of 1 caps the budget at 256"],
      ] as const) {
        const resolved = await storedLegacySettings(stored);
        assert.equal(resolved.longTermMemoryBudgetTokens, budget, label);
        assert.equal("longTermMemoryMaxChunks" in resolved, false, `${label}: no count is resolved`);
      }
      await storedLegacySettings({ longTermMemoryMaxChunks: 12 });
      await updateLtmGlobalSettings({ longTermMemoryStopWordsFilterGenerated: true }, root);
      assert.equal(
        JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).longTermMemoryMaxChunks,
        12,
        "a save that does not name the budget keeps the stored count",
      );
      assert.equal((await getLtmGlobalSettings(root)).longTermMemoryBudgetTokens, 1024, "and its cap");
      const budgetSaved = await updateLtmGlobalSettings({ longTermMemoryBudgetTokens: 2048 }, root);
      assert.equal(budgetSaved.longTermMemoryBudgetTokens, 2048);
      assert.equal(
        "longTermMemoryMaxChunks" in JSON.parse(await readFile(ltmSettingsPath(root), "utf8")),
        false,
        "saving a budget removes the stored count",
      );
      assert.equal((await getLtmGlobalSettings(root)).longTermMemoryBudgetTokens, 2048);
      await writeFixture(ltmSettingsPath(root), '{"version":1,"someNewSetting":"newer-value"}\n');
      const stopWordSettings = await updateLtmGlobalSettings({ longTermMemoryStopWords: ["Cobalt-Moon"] }, root);
      assert.deepEqual(
        stopWordSettings.longTermMemoryStopWords,
        ["Cobalt-Moon"],
        "global settings must persist a custom stop-word list",
      );
      assert.equal(
        JSON.parse(await readFile(ltmSettingsPath(root), "utf8")).someNewSetting,
        "newer-value",
        "saving settings must keep a newer field so upgrading again restores it",
      );
      assert.deepEqual(
        (await getLtmGlobalSettings(root)).longTermMemoryStopWords,
        ["Cobalt-Moon"],
        "a persisted custom stop-word list must be readable",
      );
      assert.deepEqual(
        (await updateLtmGlobalSettings({ longTermMemoryStopWords: [] }, root)).longTermMemoryStopWords,
        [],
        "a custom stop-word list must be clearable",
      );
      assert.equal(
        (await getLtmGlobalSettings(root)).longTermMemoryStopWordsFilterGenerated,
        true,
        "filtering custom stop words from generated keywords must default on",
      );
      assert.equal(
        (await updateLtmGlobalSettings({ longTermMemoryStopWordsFilterGenerated: false }, root))
          .longTermMemoryStopWordsFilterGenerated,
        false,
        "the generated-keyword filter toggle must persist",
      );
      await updateLtmGlobalSettings({ longTermMemoryStopWordsFilterGenerated: true }, root);

      // #1246: an invalid persisted setting must load its default instead of
      // making every settings read (and recall) throw.
      await writeFixture(ltmSettingsPath(root), '{"version":1,"longTermMemorySemanticWeight":null}\n');
      assert.equal(
        (await getLtmGlobalSettings(root)).longTermMemorySemanticWeight,
        DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemorySemanticWeight,
        "a null persisted weight must load its default instead of throwing",
      );
      await writeFixture(ltmSettingsPath(root), '{"version":1,"longTermMemoryRecallStyle":"legacy-unknown"}\n');
      assert.equal(
        (await getLtmGlobalSettings(root)).longTermMemoryRecallStyle,
        DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemoryRecallStyle,
        "an unknown persisted recall style must load the default instead of throwing",
      );
      const recoveredWeight = await updateLtmGlobalSettings({ longTermMemorySemanticWeight: null }, root);
      assert.equal(
        recoveredWeight.longTermMemorySemanticWeight,
        DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemorySemanticWeight,
        "saving a null weight must recover to the default",
      );
      assert.equal(
        "longTermMemorySemanticWeight" in JSON.parse(await readFile(ltmSettingsPath(root), "utf8")),
        false,
        "an invalid null weight must not be persisted",
      );
      assert.equal(
        (await updateLtmGlobalSettings({ longTermMemorySemanticWeight: 0.42 }, root)).longTermMemorySemanticWeight,
        0.42,
        "a valid weight must still persist",
      );

      const quarantine = join(root, "quarantine", "expired");
      await mkdir(quarantine, { recursive: true });
      await writeFixture(join(quarantine, "artifact.json"), "{}\n");
      await utimes(quarantine, new Date(0), new Date(0));
      // retention.json still holds the newer field from the #1415 block above, so this run
      // also proves retention reads it leniently.
      const cleanup = await runLongTermMemoryRetention({
        root,
        now: new Date("2026-07-17T00:00:00Z"),
        force: true,
      });
      assert.equal(cleanup.quarantineArtifacts, 1);
      await assert.rejects(stat(quarantine));
      assert.equal(
        (await new LongTermMemoryStorage(root).getNote(noteInput.id))?.id,
        noteInput.id,
        "cleanup must preserve canonical notes",
      );
      const dirs = getLongTermMemoryDirectories(root);
      await writeFixture(join(dirs.receipts, "malformed.json"), "{bad\n");
      await writeFixture(
        join(dirs.receipts, "expired.json"),
        JSON.stringify({ dispatchedAt: "2020-01-01T00:00:00.000Z" }),
      );
      await writeFixture(
        dirs.eventLog,
        [
          JSON.stringify({ ts: "2020-01-01T00:00:00.000Z", type: "old.event" }),
          "malformed event",
          JSON.stringify({ ts: "2026-07-17T00:00:00.000Z", type: "new.event" }),
          "",
        ].join("\n"),
      );
      const retained = await runLongTermMemoryRetention({
        root,
        now: new Date("2026-07-18T00:00:00Z"),
        force: true,
      });
      assert.equal(retained.receiptsRemoved, 1);
      assert.equal(retained.eventsRemoved, 1);
      assert.equal(await readFile(join(dirs.receipts, "malformed.json"), "utf8"), "{bad\n");
      await assert.rejects(stat(join(dirs.receipts, "expired.json")));
      assert.equal(
        await readFile(dirs.eventLog, "utf8"),
        `malformed event\n${JSON.stringify({ ts: "2026-07-17T00:00:00.000Z", type: "new.event" })}\n`,
      );

      // #1404: finished drafts older than the audit window are removed. Pending drafts stay.
      // #1443: invalidated drafts follow the same window, counted from the invalidation.
      const retentionDrafts = {
        "retention-old-accepted": ["accepted", "2026-06-01T00:00:00.000Z"],
        "retention-old-auto-applied": ["auto_applied", "2026-06-01T00:00:00.000Z"],
        "retention-old-superseded": ["superseded", "2026-06-01T00:00:00.000Z"],
        "retention-recent-accepted": ["accepted", "2026-07-01T00:00:00.000Z"],
        "retention-old-pending": ["pending", "2026-06-01T00:00:00.000Z"],
        "retention-old-invalidated": ["invalidated", "2026-06-01T00:00:00.000Z"],
        "retention-recent-invalidated": ["invalidated", "2026-07-01T00:00:00.000Z"],
        "retention-null-updated-accepted": ["accepted", null],
      };
      for (const [id, [status, updatedAt]] of Object.entries(retentionDrafts))
        await writeFixture(join(dirs.drafts, `${id}.json`), JSON.stringify({ id, status, updatedAt }));
      const draftRetention = await runLongTermMemoryRetention({
        root,
        now: new Date("2026-07-18T00:00:00Z"),
        force: true,
      });
      assert.equal(draftRetention.draftsRemoved, 4);
      assert.deepEqual(
        (await readdir(dirs.drafts)).filter((name) => name.startsWith("retention-")).sort(),
        [
          "retention-null-updated-accepted.json",
          "retention-old-pending.json",
          "retention-recent-accepted.json",
          "retention-recent-invalidated.json",
        ],
        "retention must remove only finished or invalidated drafts with a valid updatedAt older than the audit window",
      );
      for (const id of Object.keys(retentionDrafts)) await rm(join(dirs.drafts, `${id}.json`), { force: true });

      // #1443: retention clears leftover per-memory counters, however recent, and keeps accepted
      // receipt ids for one day.
      const usagePath = join(dirs.indexes, "usage.json");
      const usageCounter = (noteId: string, at: string) => ({
        chunkId: `${noteId}:facts`,
        noteId,
        sectionKey: "facts",
        lastRetrievedAt: at,
        lastInjectedAt: at,
        retrievalCount: 1,
        injectionCount: 1,
        totalInjectedTokens: 3,
      });
      await writeFixture(
        usagePath,
        JSON.stringify({
          version: 2,
          chats: {
            "chat-a": { chunks: { [`${noteInput.id}:facts`]: usageCounter(noteInput.id, "2026-07-17T12:00:00.000Z") } },
          },
          acceptedReceipts: {
            "receipt-yesterday": "2026-07-16T23:59:59.000Z",
            "receipt-today": "2026-07-17T12:00:00.000Z",
            "receipt-legacy": true,
          },
        }),
      );
      await runLongTermMemoryRetention({ root, now: new Date("2026-07-18T00:00:00Z"), force: true });
      assert.deepEqual(
        await readLongTermMemoryUsage(root),
        { version: 2, chats: {}, acceptedReceipts: { "receipt-today": "2026-07-17T12:00:00.000Z" } },
        "retention must clear usage counters and keep only accepted receipt ids from the last day",
      );
      await rm(usagePath, { force: true });

      // The activity index cannot be listed, as when its folder cannot be read.
      const listFiles = testRuntime.files.list;
      testRuntime.files.list = async (prefix?: string) => {
        if (prefix?.includes("/indexes/activity/")) throw new Error("unavailable derived index");
        return listFiles(prefix);
      };
      try {
        const previousWarnings = warnings.length;
        const recoverable = await runLongTermMemoryRetention({
          root,
          now: new Date("2026-07-18T00:00:00Z"),
          force: true,
        });
        assert.equal(recoverable.eventsRemoved, 0);
        assert.ok(
          warnings
            .slice(previousWarnings)
            .some((args) => String(args[0]).startsWith("[ltm] Deferred activity index pruning during retention: ")),
          "a failed derived-index prune logs a recoverable warning rather than a missing-logger exception",
        );
        assert.equal((await new LongTermMemoryStorage(root).getNote(noteInput.id))?.id, noteInput.id);
      } finally {
        testRuntime.files.list = listFiles;
      }

      const exported = await exportLongTermMemoryData(root);
      assert.equal(exported.format, "marinara-long-term-memory");
      assert.equal(
        exported.notes.some((note) => note.id === noteInput.id),
        true,
      );
      assert.equal("indexes" in exported, false);
      assert.equal("policies" in exported.settings, false);
      assert.equal("retrieval" in exported.settings, false);
      const rejectionDraft = {
        id: randomUUID(),
        status: "pending",
        applyState: "not_started",
        indexRebuildStatus: "not_requested",
        createdAt: timestamp,
        updatedAt: timestamp,
        source: { sourceNoteId: "source_valid_import", chatId: "chat-a" },
        scope: { chatId: "chat-a" },
        modes: ["roleplay"],
        summary: "",
        mutations: [],
        extractionOutcome: {
          state: "no_suggestions_created",
          totalCandidates: 1,
          keptUnits: 0,
          droppedUnits: 1,
          droppedCandidates: [
            { index: 0, reason: "invalid_format", message: "Rejected candidate.", snippet: "candidate" },
          ],
          droppedCandidateDetailsTruncated: false,
        },
      } as any;
      const secondRejectionDraft = {
        ...rejectionDraft,
        source: { sourceNoteId: "source_second_import", chatId: "chat-a" },
      };
      const [firstRejections, secondRejections] = await Promise.all([
        addRejectedSuggestions(rejectionDraft, root),
        addRejectedSuggestions(secondRejectionDraft, root),
      ]);
      assert.equal(firstRejections.length, 1);
      assert.equal(secondRejections.length, 1);
      assert.equal((await listRejectedSuggestions({ chatId: "chat-a" }, root)).length, 2);
      assert.equal((await exportLongTermMemoryData(root)).rejectedSuggestions.length, 2);

      const completeSource = {
        id: "source_valid_import",
        title: "Valid imported summary",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: {},
        tags: ["imported_chat"],
        keywords: [],
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "summary-a" },
        sections: {
          source: { text: "Valid summary.", updatedAt: timestamp, evidence: ["chat:chat-a"] },
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      } as any;
      const completeRecoveryCandidate = {
        id: randomUUID(),
        bucket: "timeline_event",
        subjectId: "O’Malley Smith",
        sectionKey: "facts",
        text: "A complete recovered candidate whose original text is longer than the display preview. ".repeat(5),
        claimKind: "static",
        importance: "major",
        keywords: ["recovery", "complete"],
        evidence: [`source_note:${completeSource.id}`, "summary_entry:summary-a"],
        confidence: 0.91,
        salience: 0.84,
        status: "active",
        links: [{ target: completeSource.id, relation: "extracted_from" }],
        sourceHash: sourceHashForLtmSourceNote(completeSource),
      };
      const completeRecoverySource = sourceMetadataForEvidenceUnitDraft(completeSource, {
        scope: completeSource.scope,
        modes: completeSource.modes,
        extractionMode: "roleplay",
      });
      const completeRecovery = await addRejectedSuggestions(
        {
          ...rejectionDraft,
          source: completeRecoverySource,
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: [
              {
                index: 7,
                reason: "invalid_format",
                message: "Rejected candidate.",
                snippet: "candidate",
                recoveryCandidate: completeRecoveryCandidate,
              },
            ],
          },
        } as any,
        root,
      );
      assert.equal(completeRecovery[0]?.candidate.recoveryCandidate?.subjectId, "o_malley_smith");
      assert.equal(completeRecovery[0]?.candidate.recoveryCandidate?.text, completeRecoveryCandidate.text);
      const normalizedRepeat = await addRejectedSuggestions(
        {
          ...rejectionDraft,
          source: completeRecoverySource,
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: [
              {
                index: 7,
                reason: "invalid_format",
                message: "Rejected candidate.",
                snippet: "candidate",
                recoveryCandidate: { ...completeRecoveryCandidate, subjectId: "o_malley_smith" },
              },
            ],
          },
        } as any,
        root,
      );
      assert.equal(normalizedRepeat[0]?.id, completeRecovery[0]?.id);
      assert.equal(completeRecovery[0]?.candidate.recoveryCandidate?.confidence, 0.91);
      assert.deepEqual(completeRecovery[0]?.candidate.recoveryCandidate?.evidence, completeRecoveryCandidate.evidence);
      const completeRecoveryBackup = await exportLongTermMemoryData(root);
      const completeRecoveryBackupRoot = join(dataDir, "complete-recovery-backup");
      await replaceLongTermMemoryData(completeRecoveryBackup, completeRecoveryBackupRoot);
      const restoredCompleteRecovery = (
        await exportLongTermMemoryData(completeRecoveryBackupRoot)
      ).rejectedSuggestions.find((suggestion) => suggestion.id === completeRecovery[0]?.id);
      assert.equal(restoredCompleteRecovery?.candidate.recoveryCandidate?.text, completeRecoveryCandidate.text);
      assert.equal(
        restoredCompleteRecovery?.candidate.recoveryCandidate?.text.length,
        completeRecoveryCandidate.text.length,
      );
      assert.equal(restoredCompleteRecovery?.source.sourceHash, completeRecoverySource.sourceHash);
      assert.deepEqual(
        restoredCompleteRecovery?.source.extractionFingerprint,
        completeRecoverySource.extractionFingerprint,
      );
      const previewOnlyRepeat = await addRejectedSuggestions(
        {
          ...rejectionDraft,
          source: completeRecoverySource,
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: [
              {
                index: 0,
                reason: "invalid_format",
                message: "Rejected candidate.",
                snippet: "candidate",
              },
            ],
          },
        } as any,
        root,
      );
      assert.equal(previewOnlyRepeat[0]?.id, completeRecovery[0]?.id);
      assert.equal(previewOnlyRepeat[0]?.candidate.recoveryCandidate?.text, completeRecoveryCandidate.text);
      assert.equal((await listRejectedSuggestions({ chatId: "chat-a" }, root)).length, 2);
      const legacyFingerprintRejection = await addRejectedSuggestions(
        {
          ...rejectionDraft,
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: [
              {
                index: 0,
                reason: "invalid_format",
                message: "Rejected candidate.",
                snippet: "candidate",
                validatorCode: "invalid_evidence_unit_format",
              },
            ],
          },
        } as any,
        root,
      );
      assert.equal(legacyFingerprintRejection[0]?.id, firstRejections[0]?.id);
      assert.equal(legacyFingerprintRejection[0]?.candidate.validatorCode, "invalid_evidence_unit_format");
      assert.equal(legacyFingerprintRejection[0]?.candidate.recoveryCandidate?.text, completeRecoveryCandidate.text);
      const exportedWithValidatorCode = await exportLongTermMemoryData(root);
      assert.equal(
        exportedWithValidatorCode.rejectedSuggestions.find((suggestion) => suggestion.id === firstRejections[0]?.id)
          ?.candidate.validatorCode,
        "invalid_evidence_unit_format",
      );
      const validatorBackupRoot = join(dataDir, "validator-code-backup");
      await replaceLongTermMemoryData(exportedWithValidatorCode, validatorBackupRoot);
      assert.equal(
        (await exportLongTermMemoryData(validatorBackupRoot)).rejectedSuggestions.find(
          (suggestion) => suggestion.id === firstRejections[0]?.id,
        )?.candidate.validatorCode,
        "invalid_evidence_unit_format",
      );
      assert.deepEqual(await deleteRejectedSuggestionsForSource("source_second_import", root), {
        deletedCount: 1,
        sourceNoteId: "source_second_import",
      });
      assert.deepEqual(await deleteRejectedSuggestionsForSource("source_second_import", root), {
        deletedCount: 0,
        sourceNoteId: "source_second_import",
      });
      assert.equal((await listRejectedSuggestions({ chatId: "chat-a" }, root)).length, 1);
      const rejectedPath = ltmRejectedSuggestionsPath(root);
      const rejectedDirectory = dirname(rejectedPath);
      await chmod(rejectedDirectory, 0o500);
      try {
        await assert.rejects(
          () => deleteRejectedSuggestionsForSource("source_valid_import", root),
          /EACCES|permission|read-only/i,
        );
      } finally {
        await chmod(rejectedDirectory, 0o700);
      }
      assert.equal((await listRejectedSuggestions({ chatId: "chat-a" }, root)).length, 1);
      const rejectionId = firstRejections[0]!.id;
      assert.deepEqual(await deleteRejectedSuggestion(rejectionId, root), { deleted: true, id: rejectionId });
      assert.deepEqual(await deleteRejectedSuggestion(rejectionId, root), { deleted: false, id: rejectionId });
      await writeFixture(ltmRejectedSuggestionsPath(root), JSON.stringify([{ malformed: true }]));
      await assert.rejects(() => listRejectedSuggestions({}, root), /invalid|expected|required|malformed/i);
      await rm(ltmRejectedSuggestionsPath(root), { force: true });

      // A re-read of the same text replaces the last read's unresolved rejections (a repeat keeps its record), a
      // resolved identity rejection survives, and a draft superseded by changed text takes its rejections with it.
      const rereadRoot = join(dataDir, "rejected-reread");
      await new LongTermMemoryStorage(rereadRoot).initializeLtmStore();
      const rereadStore = new LongTermMemoryDraftStore(rereadRoot);
      const reread = (sourceHash: string, messages: string[]) =>
        rereadStore.createDraft({
          scope: { chatId: "chat-reread" },
          modes: ["roleplay"],
          source: { sourceNoteId: "source_reread", chatId: "chat-reread", sourceHash },
          response: { summary: "", mutations: [] },
          outcome: {
            state: "no_suggestions_created",
            incomplete: false,
            totalCandidates: messages.length,
            keptUnits: 0,
            droppedUnits: messages.length,
            droppedCandidates: messages.map((message, index) => ({
              index,
              reason: "invalid_format",
              message,
              snippet: message,
            })),
            droppedCandidateDetailsTruncated: false,
          },
          afterWrite: (draft: any, superseded: any) => addRejectedSuggestions(draft, rereadRoot, superseded),
        } as any);
      const rereadMessages = async (includeResolved = false) =>
        (await listRejectedSuggestions({ chatId: "chat-reread", includeResolved }, rereadRoot))
          .map((suggestion) => suggestion.candidate.message)
          .sort();
      await reread("a".repeat(64), ["Ilsa guards the gate.", "The lantern is lit.", "Ovid owns the boat."]);
      const firstReread = await listRejectedSuggestions({ chatId: "chat-reread" }, rereadRoot);
      const resolvedLedger = JSON.parse(await readFile(ltmRejectedSuggestionsPath(rereadRoot), "utf8"));
      for (const item of resolvedLedger)
        if (item.candidate.message === "Ovid owns the boat.")
          item.identityResolution = { choices: [{ name: "Ovid", action: "skip" }], resolvedAt: timestamp };
      await writeFixture(ltmRejectedSuggestionsPath(rereadRoot), JSON.stringify(resolvedLedger));
      await reread("a".repeat(64), ["Ilsa keeps watch at the gate.", "The lantern is lit."]);
      assert.deepEqual(
        await rereadMessages(),
        ["Ilsa keeps watch at the gate.", "The lantern is lit."],
        "a re-read of the same text must replace the last read's rejections, not add to them",
      );
      const lantern = (suggestions: Array<{ id: string; candidate: { message: string } }>) =>
        suggestions.find((suggestion) => suggestion.candidate.message === "The lantern is lit.")?.id;
      assert.equal(
        lantern(await listRejectedSuggestions({ chatId: "chat-reread" }, rereadRoot)),
        lantern(firstReread),
        "a repeated rejection keeps its record",
      );
      assert.ok((await rereadMessages(true)).includes("Ovid owns the boat."), "a resolved rejection must survive");
      await reread("b".repeat(64), []);
      assert.deepEqual(
        await rereadMessages(true),
        ["Ovid owns the boat."],
        "a superseded draft's unresolved rejections must go with it",
      );

      const legacyBackup = parseLongTermMemoryBackup({
        ...exported,
        settings: {
          ...exported.settings,
          global: {
            ...exported.settings.global,
            longTermMemorySemanticWeight: null,
            longTermMemoryRecallStyle: "legacy-unknown",
          },
          policies: { version: 1, policies: [] },
          retrieval: {
            version: 1,
            maxChunks: 12,
            maxTokens: 2048,
            semanticWeight: 0.6,
            lexicalWeight: 0.3,
            graphWeight: 0.1,
            keywordWeight: 0.2,
            maxMetadataCandidates: 256,
            maxDirectCandidates: 128,
            maxLexicalCandidates: 128,
            maxKeywordCandidates: 128,
            maxVectorCandidates: 256,
            maxGraphCandidates: 128,
            maxMandatoryCandidates: 128,
          },
        },
      });
      assert.throws(
        () =>
          parseLongTermMemoryBackup({
            ...exported,
            notes: [
              {
                ...exported.notes[0]!,
                scope: { chatId: "chat-a", chatIds: ["chat-b"] },
              },
            ],
          }),
        /same scope/u,
        "backups must reject contradictory scalar and array scope aliases",
      );
      await replaceLongTermMemoryData(legacyBackup, freshRoot);
      const restoredGlobal = await getLtmGlobalSettings(freshRoot);
      assert.equal(
        restoredGlobal.longTermMemorySemanticWeight,
        DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemorySemanticWeight,
        "a restored null weight must fall back to its default",
      );
      assert.equal(
        restoredGlobal.longTermMemoryRecallStyle,
        DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemoryRecallStyle,
        "a restored unknown recall style must fall back to the default",
      );
      const reexportedLegacy = await exportLongTermMemoryData(freshRoot);
      assert.equal("policies" in reexportedLegacy.settings, false);
      assert.equal("retrieval" in reexportedLegacy.settings, false);
      for (const [key, value] of [
        ["policies", { version: 1, policies: [{ type: "world", bad: true }] }],
        ["retrieval", { version: 1, maxChunks: 0 }],
      ] as const) {
        assert.throws(
          () =>
            parseLongTermMemoryBackup({
              ...exported,
              settings: { ...exported.settings, [key]: value },
            }),
          /unrecognized|unknown|greater than or equal|too small/i,
          `malformed legacy ${key} fields must remain rejected`,
        );
      }
      const importedNote = exported.notes.find((note) => note.id === noteInput.id)!;
      await replaceLongTermMemoryData(
        {
          ...exported,
          notes: [
            {
              ...importedNote,
              id: "world_imported_backup",
              title: "Imported backup",
            },
          ],
          drafts: [],
        },
        root,
      );
      assert.equal(await new LongTermMemoryStorage(root).getNote(noteInput.id), null);
      assert.equal((await new LongTermMemoryStorage(root).getNote("world_imported_backup"))?.title, "Imported backup");
      await resetLongTermMemorySettings(root);
      assert.equal((await exportLongTermMemoryData(root)).notes.length, 1);
      await deleteAllLongTermMemoryData(root);
      assert.equal((await new LongTermMemoryStorage(root).listNotes()).length, 0);
      assert.equal((await exportLongTermMemoryData(root)).settings.global.version, 1);

      const storage = new LongTermMemoryStorage(root);
      assert.deepEqual(
        normalizeLtmKeywordIntent({ keywords: ["Legacy keyword"] }),
        {
          keywords: [],
          manualKeywords: ["Legacy keyword"],
          suppressedKeywords: [],
        },
        "legacy keywords must remain editable after lazy migration",
      );
      assert.equal(
        validateLtmExplicitAvailability({}, ["roleplay"]),
        "Choose at least one place where this memory is available.",
      );
      assert.equal(validateLtmExplicitAvailability({ chatId: "chat-a" }, []), "Choose at least one chat mode.");
      assert.equal(validateLtmExplicitAvailability({ chatId: "chat-a" }, ["roleplay"]), null);
      assert.equal(normalizeDetailName("Current state"), "current_state");
      assert.equal(normalizeDetailName(" Important facts! "), "important_facts");
      assert.equal(ltmKeywordKey(" I "), "i");
      assert.deepEqual(mergeKeywords(["Cobalt-Moon"], ["cobalt moon"], 30), ["cobalt moon"]);
      assert.equal(
        ltmScopesOverlap(
          { characterIds: ["character-a"] },
          {},
          { characterIds: ["character-b"], includeGlobal: false },
        ),
        false,
      );
      assert.equal(
        ltmScopesOverlap({ personaIds: ["persona-a"] }, {}, { personaIds: ["persona-b"], includeGlobal: false }),
        false,
      );
      await assert.rejects(
        storage.createNote({ ...noteInput, id: "world_storage_global_rejected", scope: {} }),
        (error: any) => error.code === "ltm_explicit_availability_required",
        "storage must reject new non-source global memories even when callers bypass routes",
      );
      for (const scope of [
        { chatId: "chat-a", chatIds: ["chat-b"] },
        { groupId: "group-a", groupIds: ["group-b"] },
        { personaId: "persona-a", personaIds: ["persona-b"] },
      ]) {
        await assert.rejects(
          storage.createNote({
            ...noteInput,
            id: `world_scope_conflict_${Object.keys(scope)[0]}`,
            scope,
          }),
          /same scope/u,
        );
      }
      const projectScopeTarget = await storage.createNote({
        ...noteInput,
        id: "world_scope_update_target",
      });
      await assert.rejects(
        storage.updateNote(projectScopeTarget.id, {
          scope: { chatId: "chat-a", chatIds: ["chat-b"] },
        }),
        (error: any) => error.code === "ltm_scope_alias_conflict",
      );
      await assert.rejects(
        storage.bulkMutateNotes({
          noteIds: [projectScopeTarget.id],
          addScope: { groupId: "group-a", groupIds: ["group-b"] },
        }),
        /same scope/u,
      );
      for (const createEmpty of [
        () => storage.createNote({ ...noteInput, id: "world_empty_storage", sections: {} }),
        () =>
          storage.projectNote("world_empty_project", "world", () => ({
            ...noteInput,
            id: "world_empty_project",
            sections: {},
          })),
      ]) {
        await assert.rejects(createEmpty, (error: any) => error.code === "ltm_empty_sections");
      }
      assert.equal(await storage.getNote("world_empty_project"), null);
      const keywordIntent = await storage.createNote({
        ...noteInput,
        id: "world_keyword_intent",
        keywords: ["Cobalt", "cobalt"],
        sections: {
          facts: { text: "Cobalt appears in this memory.", updatedAt: timestamp },
        },
      });
      assert.deepEqual(keywordIntent.keywords, ["Cobalt"]);
      assert.deepEqual(keywordIntent.manualKeywords, []);
      const suppressedKeyword = await storage.updateNote(keywordIntent.id, {
        manualKeywords: ["Manual", "manual"],
        suppressedKeywords: ["cobalt"],
      });
      assert.deepEqual(getLtmActiveKeywords(suppressedKeyword), ["Manual"]);
      assert.equal(
        extractNoteKeywords(suppressedKeyword).some((keyword) => keyword.toLowerCase() === "cobalt"),
        false,
        "suppressed generated and text-derived keywords must stay out of recall indexing",
      );
      const stopWordNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_stop_words",
        title: "Stop word proof",
        keywords: [],
        sections: {
          facts: {
            text: "I’m sure they really went above and below, against the wall. Cobalt archive holds Harrowmark.",
            updatedAt: timestamp,
          },
        },
      });
      const stopWordKeywords = extractNoteKeywords(stopWordNote);
      for (const word of ["i'm", "really", "above", "below", "against", "sure"]) {
        assert.equal(
          stopWordKeywords.includes(word),
          false,
          `built-in stop word ${word} must not become a standalone keyword`,
        );
      }
      assert.ok(
        stopWordKeywords.some((keyword) => keyword.includes("cobalt")),
        "meaningful words must survive built-in stop-word filtering",
      );
      assert.ok(stopWordKeywords.some((keyword) => keyword.includes("harrowmark")));
      const customGenerated = extractNoteKeywords(stopWordNote, buildStopWordSet(["cobalt"]));
      assert.equal(
        customGenerated.some((keyword) => keyword.includes("cobalt")),
        false,
        "the custom stop list must filter generated keywords when filtering is enabled",
      );
      assert.ok(
        customGenerated.some((keyword) => keyword.includes("harrowmark")),
        "the custom stop list must not filter unrelated generated keywords",
      );
      const manualStopWordNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_manual_stop_word",
        title: "Manual stop word proof",
        keywords: [],
        manualKeywords: ["Cobalt"],
        sections: {
          facts: { text: "Harrowmark holds.", updatedAt: timestamp },
        },
      });
      const manualStopWordKeywords = extractNoteKeywords(manualStopWordNote, buildStopWordSet(["cobalt"]));
      assert.ok(
        manualStopWordKeywords.some((keyword) => keyword.toLowerCase() === "cobalt"),
        "a manual keyword must survive the custom stop list even while it blocks generated keywords",
      );
      const hyphenStopWords = buildStopWordSet(["Cobalt-Moon"]);
      assert.equal(
        hyphenStopWords.has("cobalt moon"),
        true,
        "a hyphenated custom stop word must be stored as its normalized whole phrase",
      );
      const hyphenStopWordNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_hyphen_stop_word",
        title: "Hyphen stop word proof",
        keywords: [],
        sections: {
          facts: { text: "Indeed, namely Cobalt-Moon holds Harrowmark.", updatedAt: timestamp },
        },
      });
      const hyphenStopWordKeywords = extractNoteKeywords(hyphenStopWordNote, hyphenStopWords);
      assert.equal(
        hyphenStopWordKeywords.some((keyword) => keyword.includes("cobalt") || keyword.includes("moon")),
        false,
        "a hyphenated custom stop word must be filtered from generated keywords as a whole",
      );
      assert.ok(
        hyphenStopWordKeywords.some((keyword) => keyword.includes("harrowmark")),
        "a hyphenated custom stop word must not filter unrelated generated keywords",
      );
      const defaultHyphenKeywords = extractNoteKeywords(hyphenStopWordNote);
      for (const word of ["indeed", "namely"]) {
        assert.ok(
          defaultHyphenKeywords.some((keyword) => keyword.split(" ").includes(word)),
          `discourse word ${word} must not be on the built-in stop list`,
        );
      }
      const singlePartStopWords = buildStopWordSet(["cobalt"]);
      assert.equal(
        extractNoteKeywords(hyphenStopWordNote, singlePartStopWords).some((keyword) => keyword.includes("cobalt")),
        false,
        "a single-token custom stop word must reject a hyphenated token that contains it",
      );
      const punctuatedStopWords = buildStopWordSet(["cobalt/harbor"]);
      assert.ok(
        punctuatedStopWords.has("cobalt") && punctuatedStopWords.has("harbor"),
        "a punctuated custom stop-word entry must contribute each token boundary",
      );
      const proofText = Array.from({ length: 31 }, (_, index) => `proofword${index + 1}`).join(" ");
      const storedKeywordNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_stored_only",
        title: "Stored keyword proof",
        keywords: ["amber gate", "tidewatch", "lantern oath"],
        manualKeywords: ["manualkeep"],
        sections: { facts: { text: proofText, updatedAt: timestamp } },
      });
      assert.deepEqual(
        extractNoteKeywords(storedKeywordNote),
        ["manualkeep", "amber gate", "tidewatch", "lantern oath"],
        "a note with stored keywords must be indexed with those keywords only, not padded from its text",
      );
      const textOnlyNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_text_only",
        title: "Text keyword proof",
        keywords: [],
        manualKeywords: [],
        sections: { facts: { text: proofText, updatedAt: timestamp } },
      });
      const textOnlyKeywords = extractNoteKeywords(textOnlyNote);
      assert.ok(
        textOnlyKeywords.length > 0 && textOnlyKeywords.length <= 5,
        "a note with no stored keywords must get at most 5 keywords from its text",
      );
      const manyGeneratedNote = await storage.createNote({
        ...noteInput,
        id: "world_keyword_manual_retained",
        title: "Manual retention proof",
        keywords: Array.from({ length: 30 }, (_, index) => `proofword${index + 1}`),
        manualKeywords: ["manualkeep"],
        sections: { facts: { text: proofText, updatedAt: timestamp } },
      });
      const manyGeneratedKeywords = extractNoteKeywords(manyGeneratedNote);
      assert.ok(
        manyGeneratedKeywords.includes("manualkeep"),
        "a manual keyword must survive the note keyword cap even when generated keywords fill it",
      );
      assert.equal(manyGeneratedKeywords.length, 30, "the note keyword cap must still bound the merged keyword list");
      const restoredKeyword = await storage.updateNote(keywordIntent.id, {
        manualKeywords: ["Manual", "Cobalt"],
        suppressedKeywords: [],
      });
      assert.deepEqual(getLtmActiveKeywords(restoredKeyword), ["Cobalt", "Manual"]);
      const legacySource = await storage.createNote({
        id: "source_import_chat_legacy_draft",
        title: "Legacy draft source",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: ["source_summary", "imported_chat"],
        keywords: [],
        links: [],
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "legacy-draft",
        },
        sections: { source: { text: "Legacy evidence.", updatedAt: timestamp } },
      });
      const scopedFingerprintSource = {
        ...legacySource,
        scope: {
          chatId: "chat-a",
          chatIds: ["chat-a"],
          groupId: "group-a",
          groupIds: ["group-a"],
          personaId: "persona-a",
          personaIds: ["persona-a"],
        },
      };
      const currentFingerprint = extractionFingerprintForLtmSourceNote(scopedFingerprintSource);
      assert.equal(currentFingerprint.version, 3);
      assert.equal(
        isLtmSourceExtractionFingerprintCurrent(scopedFingerprintSource, {
          ...currentFingerprint,
          version: 2,
          scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        }),
        false,
        "legacy scoped fingerprints must require re-extraction",
      );
      await storage.createNote({
        ...noteInput,
        id: "world_legacy_target",
        title: "Legacy target",
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        links: [],
        sections: {
          facts: noteInput.sections.facts,
          links: { text: "Existing links detail.", updatedAt: timestamp },
        },
      });
      const draftStore = new LongTermMemoryDraftStore(root);
      const rejectedSubjectId = "!!!";
      const rejectedCandidateText = "Private recovery candidate text must not be logged.";
      const rejectedSubjectOperationId = randomUUID();
      await assert.rejects(
        draftStore.createDraft({
          source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
          scope: legacySource.scope,
          modes: ["roleplay"],
          response: { summary: "", mutations: [] },
          operationId: rejectedSubjectOperationId,
          outcome: {
            state: "partial_success",
            totalCandidates: 1,
            keptUnits: 0,
            droppedUnits: 1,
            droppedCandidates: [
              {
                index: 7,
                reason: "invalid_format",
                message: "Rejected candidate.",
                recoveryCandidate: {
                  id: randomUUID(),
                  bucket: "timeline_event",
                  subjectId: rejectedSubjectId,
                  sectionKey: "event",
                  text: rejectedCandidateText,
                  evidence: [`source_note:${legacySource.id}`],
                  confidence: 0.9,
                  salience: 0.8,
                  status: "active",
                  sourceHash: "a".repeat(64),
                },
              },
            ],
          },
        }),
        (error: any) =>
          error.name === "ZodError" &&
          error.issues.some((issue: any) => issue.path.join(".").endsWith("recoveryCandidate.subjectId")),
      );
      const subjectIdFailure = (await readLtmDebugLog({ operationId: rejectedSubjectOperationId }, root)).at(-1);
      assert.equal(subjectIdFailure?.action, "recovery_subject_id_validation_failed");
      assert.deepEqual(subjectIdFailure?.details?.rejectedSubjectIds, [
        { candidateIndex: 7, subjectId: rejectedSubjectId },
      ]);
      const debugContents = await readFile(getLongTermMemoryDirectories(root).debugLog, "utf8");
      assert.equal(debugContents.includes(rejectedCandidateText), false);
      const oversizedSubjectOperationId = randomUUID();
      const escapedSubjectId = "\u0000".repeat(240);
      await assert.rejects(
        draftStore.createDraft({
          source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
          scope: legacySource.scope,
          modes: ["roleplay"],
          response: { summary: "", mutations: [] },
          operationId: oversizedSubjectOperationId,
          outcome: {
            state: "partial_success",
            totalCandidates: 80,
            keptUnits: 0,
            droppedUnits: 80,
            droppedCandidates: Array.from({ length: 80 }, (_, index) => ({
              index,
              reason: "invalid_format" as const,
              message: "Rejected candidate.",
              recoveryCandidate: {
                id: randomUUID(),
                bucket: "timeline_event" as const,
                subjectId: escapedSubjectId,
                sectionKey: "event",
                text: rejectedCandidateText,
                evidence: [`source_note:${legacySource.id}`],
                confidence: 0.9,
                salience: 0.8,
                status: "active" as const,
                sourceHash: "a".repeat(64),
              },
            })),
          },
        }),
        (error: any) =>
          error.name === "ZodError" &&
          error.issues.some((issue: any) => issue.path.join(".").endsWith("recoveryCandidate.subjectId")),
      );
      const oversizedSubjectFailure = (await readLtmDebugLog({ operationId: oversizedSubjectOperationId }, root)).at(
        -1,
      );
      const loggedSubjectIds = oversizedSubjectFailure?.details?.rejectedSubjectIds;
      assert.ok(Array.isArray(loggedSubjectIds) && loggedSubjectIds.length > 1 && loggedSubjectIds.length < 80);
      assert.deepEqual(
        loggedSubjectIds,
        Array.from({ length: loggedSubjectIds.length }, (_, index) => ({
          candidateIndex: index,
          subjectId: escapedSubjectId,
        })),
      );
      const oversizedLine = (await readFile(getLongTermMemoryDirectories(root).debugLog, "utf8"))
        .split("\n")
        .find((line) => line.includes(oversizedSubjectOperationId));
      assert.ok(oversizedLine && Buffer.byteLength(`${oversizedLine}\n`) <= 64 * 1024);
      assert.equal(oversizedLine.includes(rejectedCandidateText), false);

      // A dropped unit matched to a note whose id has a digit after the prefix (an older
      // `rel_96dfe1cd8f75` note, or a new character named "2B", `char_2_b`) keeps the full note id
      // in its recovery copy. Removing the prefix left an id that fails the identifier rule, so the
      // draft was never written.
      const digitCatalog = buildTrustedLtmSubjectCatalog({
        roster: [
          { kind: "character", id: "alice", name: "Alice" },
          { kind: "character", id: "rowan", name: "Rowan" },
          { kind: "character", id: "two-b", name: "2B" },
        ],
        notes: [],
      });
      const digitRelationshipNote = {
        id: "rel_96dfe1cd8f75",
        title: "Alice and Rowan",
        type: "relationship",
        status: "active",
        modes: ["roleplay"],
        scope: legacySource.scope,
        tags: [],
        keywords: [],
        links: [],
        subjects: ["Alice", "Rowan"].map(
          (name) => digitCatalog.entries.find((entry: any) => entry.name === name)!.subject,
        ),
        sections: { state: { text: "Alice and Rowan are wary allies.", updatedAt: timestamp } },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      } as any;
      digitCatalog.notes.push(digitRelationshipNote);
      // The compile step normalizes structured summaries again, so a structured source is
      // checked as well as the unstructured legacy one.
      const structuredDigitSource = {
        ...legacySource,
        id: "source_import_chat_structured_digit",
        sections: {
          source: {
            text: [
              "## relationship_state",
              "- Alice and Rowan | text: Alice trusts Rowan less after the argument.",
              "## character_fact",
              "- 2B | section: developments | text: 2B started guarding the gate.",
            ].join("\n"),
            updatedAt: timestamp,
          },
        },
      };
      const digitUnit = (
        source: typeof legacySource,
        input: {
          bucket: "relationship_state" | "character_fact" | "timeline_event";
          subjectId: string;
          sectionKey: string;
          text: string;
          claimKind: "static" | "change";
          subjectNames?: string[];
        },
      ) => ({
        id: randomUUID(),
        ...input,
        importance: "major" as const,
        keywords: [],
        evidence: [`source_note:${source.id}`],
        confidence: 0.9,
        salience: 0.8,
        status: "active" as const,
        links: [],
        sourceHash: sourceHashForLtmSourceNote(source),
      });
      const digitRelationshipUnit = (claimKind: "static" | "change", source = legacySource) =>
        digitUnit(source, {
          bucket: "relationship_state",
          subjectId: "alice_rowan",
          sectionKey: "state",
          text: "Alice trusts Rowan less after the argument.",
          claimKind,
          subjectNames: ["Alice", "Rowan"],
        });
      const digitCharacterUnit = (source: typeof legacySource) =>
        digitUnit(source, {
          bucket: "character_fact",
          subjectId: "two_b",
          sectionKey: "developments",
          text: "2B started guarding the gate.",
          claimKind: "change",
          subjectNames: ["2B"],
        });
      const compileDigit = (unit: ReturnType<typeof digitUnit>, noteId: string, source = legacySource) => {
        const identity = resolveLtmSubjectIdentities({
          units: [unit],
          catalog: digitCatalog,
          existingNotes: [digitRelationshipNote],
          scope: source.scope,
          mode: "roleplay",
        });
        return compileEvidenceUnitExtraction({
          unitResponse: { summary: "Digit-led note id", units: identity.units },
          providerCandidates: 1,
          sourceText: source.sections.source.text,
          sourceNote: source,
          existingNotes: [digitRelationshipNote],
          scope: source.scope,
          modes: ["roleplay"],
          mode: "roleplay",
          sourceHash: sourceHashForLtmSourceNote(source),
          skipStructuredBackfill: true,
        });
      };
      // A relationship change without its cause is now kept as a static state, so the relationship rows
      // drop as a static claim that still carries a dimension change.
      const droppedRelationshipUnit = (source = legacySource) => ({
        ...digitRelationshipUnit("static", source),
        dimensionChanges: { trust: -10 },
      });
      for (const [source, unit, noteId] of [
        [legacySource, droppedRelationshipUnit(), "rel_96dfe1cd8f75"],
        [structuredDigitSource, droppedRelationshipUnit(structuredDigitSource), "rel_96dfe1cd8f75"],
        [legacySource, digitCharacterUnit(legacySource), "char_2_b"],
        [structuredDigitSource, digitCharacterUnit(structuredDigitSource), "char_2_b"],
      ] as const) {
        const droppedDigit = compileDigit(unit, noteId, source);
        assert.equal(droppedDigit.accounting.keptUnits, 0);
        assert.equal(droppedDigit.outcome.droppedCandidates[0]?.recoveryCandidate?.subjectId, noteId);
        const droppedDigitOperationId = randomUUID();
        const droppedDigitDraft = await draftStore.createDraft({
          source: { sourceNoteId: source.id, chatId: "chat-a" },
          scope: source.scope,
          modes: ["roleplay"],
          response: droppedDigit.compiledResponse,
          operationId: droppedDigitOperationId,
          outcome: droppedDigit.outcome,
        });
        assert.equal(
          (await draftStore.getDraft(droppedDigitDraft.id))?.extractionOutcome?.droppedCandidates[0]?.recoveryCandidate
            ?.subjectId,
          noteId,
          "a draft whose dropped unit matched a digit-led note id must be written",
        );
        assert.equal(
          (await readLtmDebugLog({ operationId: droppedDigitOperationId }, root)).some(
            (entry: any) => entry.action === "recovery_subject_id_validation_failed",
          ),
          false,
        );
        await draftStore.deleteDraft(droppedDigitDraft.id);
      }
      // Identity drops a unit whose subject it cannot resolve, with the unit as its recovery copy.
      const unknownDigit = resolveLtmSubjectIdentities({
        units: [{ ...digitCharacterUnit(legacySource), subjectId: "3_c", subjectNames: [] }],
        catalog: digitCatalog,
        existingNotes: [digitRelationshipNote],
        scope: legacySource.scope,
        mode: "roleplay",
      });
      assert.equal(unknownDigit.units.length, 0);
      assert.equal(unknownDigit.droppedCandidates[0]?.recoveryCandidate?.subjectId, "char_3_c");
      const keptDigit = compileDigit(digitRelationshipUnit("static"), "rel_96dfe1cd8f75");
      assert.equal(keptDigit.accounting.keptUnits, 1);
      assert.deepEqual(
        keptDigit.compiledResponse.mutations.map((mutation: any) => mutation.noteId ?? mutation.note?.id),
        keptDigit.compiledResponse.mutations.map(() => "rel_96dfe1cd8f75"),
        "a kept unit still updates the digit-led note and creates no rel_rel_ note",
      );
      let afterWriteRan = false;
      let afterWriteDraftId = "";
      await assert.rejects(
        draftStore.createDraft({
          source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
          scope: legacySource.scope,
          modes: ["roleplay"],
          response: { summary: "After-write failure proof.", mutations: [] },
          afterWrite: async (draft) => {
            afterWriteRan = true;
            afterWriteDraftId = draft.id;
            throw new Error("after-write fixture failure");
          },
        }),
        /after-write fixture failure/u,
      );
      assert.equal(afterWriteRan, true);
      assert.ok(afterWriteDraftId);
      assert.ok(await draftStore.getDraft(afterWriteDraftId), "afterWrite failure must not roll back the draft");
      await draftStore.deleteDraft(afterWriteDraftId);
      const suggestionDraft = await draftStore.createDraft({
        source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "A pending suggestion.",
          mutations: [
            {
              id: randomUUID(),
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create superseded memory",
              evidence: [`source_note:${legacySource.id}`],
              note: {
                id: "world_superseded_suggestion",
                title: "Superseded suggestion",
                type: "world",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: [],
                keywords: [],
                links: [{ target: legacySource.id, relation: "extracted_from" }],
                sections: {
                  facts: {
                    text: "An obsolete suggestion.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
          ],
        },
      });
      const zeroSuggestionDraft = await draftStore.createDraft({
        source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: { summary: "No durable suggestions found.", mutations: [] },
        outcome: {
          state: "no_suggestions_created",
          totalCandidates: 0,
          keptUnits: 0,
          droppedUnits: 0,
          droppedCandidates: [],
        },
        accounting: {
          providerCandidates: 0,
          normalizedAdditions: 0,
          parserRejections: 0,
          validationRejections: 0,
          deduplications: 0,
          keptUnits: 0,
        },
      });
      assert.equal((await draftStore.getDraft(suggestionDraft.id))?.status, "superseded");
      assert.equal((await draftStore.getDraft(suggestionDraft.id))?.supersededByDraftId, zeroSuggestionDraft.id);
      assert.deepEqual(
        (await draftStore.listDrafts({ status: "pending" })).map((draft) => draft.id),
        [zeroSuggestionDraft.id],
      );
      const mutationId = randomUUID();
      const eventMutationId = randomUUID();
      const pending = await draftStore.createDraft({
        source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Link the target to imported evidence.",
          mutations: [
            {
              id: eventMutationId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create source event",
              evidence: [`source_note:${legacySource.id}`],
              note: {
                id: "timeline_legacy_evidence",
                title: "Legacy evidence",
                type: "timeline_event",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: legacySource.id, relation: "extracted_from" }],
                sections: {
                  event: {
                    text: "Legacy evidence was recorded.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
            {
              id: mutationId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link evidence",
              evidence: [`source_note:${legacySource.id}`],
              noteId: "world_legacy_target",
              link: {
                target: "timeline_legacy_evidence",
                relation: "evidenced_by",
              },
            },
            {
              id: randomUUID(),
              kind: "update_section",
              risk: "low",
              confidence: 0.9,
              summary: "Keep the renamed section target current.",
              evidence: [`source_note:${legacySource.id}`],
              noteId: "world_legacy_target",
              sectionKey: "facts",
              section: {
                text: "A pending section update.",
                updatedAt: timestamp,
              },
            },
          ],
        },
      });
      const beforeRename = await storage.getNote("world_legacy_target");
      await assert.rejects(
        storage.renameNoteSection("world_legacy_target", "facts", "links"),
        (error: any) => error.code === "ltm_section_already_exists",
      );
      await addRejectedSuggestions(
        {
          ...rejectionDraft,
          source: { sourceNoteId: legacySource.id, chatId: "chat-a" },
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: [
              {
                index: 0,
                reason: "invalid_format",
                message: "Renamed recovery.",
                recovery: { noteId: "world_legacy_target", sectionKey: "facts" },
              },
            ],
          },
        },
        root,
      );
      assert.deepEqual(
        Object.keys((await storage.getNote("world_legacy_target"))!.sections),
        Object.keys(beforeRename!.sections),
      );
      const renamePreview = await storage.previewNoteSectionRename("world_legacy_target", "facts", "details");
      assert.deepEqual(renamePreview, {
        fromSectionKey: "facts",
        toSectionKey: "details",
        rewrittenDraftCount: 1,
        rewrittenDraftIds: [pending.id],
      });
      const renamedSection = await storage.renameNoteSection("world_legacy_target", "facts", "details");
      assert.deepEqual(Object.keys(renamedSection.note.sections), ["details", "links"]);
      assert.equal(renamedSection.note.sections.details?.text, beforeRename?.sections.facts?.text);
      assert.equal(renamedSection.rewrittenDraftCount, 1);
      assert.equal(
        (await listRejectedSuggestions({}, root)).some(
          (suggestion) =>
            suggestion.candidate.recovery?.noteId === "world_legacy_target" &&
            suggestion.candidate.recovery?.sectionKey === "details",
        ),
        true,
        "section rename must atomically preserve rejected-suggestion recovery targets",
      );
      const sectionRenamedDraft = await draftStore.getDraft(pending.id);
      assert.equal(
        (
          sectionRenamedDraft?.mutations.find(
            (mutation) => mutation.kind === "update_section" && mutation.noteId === "world_legacy_target",
          ) as any
        ).sectionKey,
        "details",
      );
      const sectionRenameEvents = (await readFile(getLongTermMemoryDirectories(root).eventLog, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const sectionRenameEvent = sectionRenameEvents.find(
        (event) => event.type === "world.section_renamed" && event.target === "world_legacy_target",
      );
      assert.deepEqual(sectionRenameEvent?.payload, {
        note: renamedSection.note,
        fromSectionKey: "facts",
        toSectionKey: "details",
      });
      const canonicalSourceId = "source_chat_summary_1234567890abcdef";
      await recordLtmDebugEvent({
        root,
        phase: "llm",
        action: "before-rename",
        status: "ok",
        sourceNoteId: legacySource.id,
      });
      await storage.renameNoteId(legacySource.id, canonicalSourceId);
      // Deleting the renamed source later has to find what was logged under its earlier id.
      assert.deepEqual(
        (await readFile(getLongTermMemoryDirectories(root).debugLog, "utf8"))
          .split("\n")
          .filter((line) => line.includes('"before-rename"'))
          .map((line) => JSON.parse(line).sourceNoteId),
        [canonicalSourceId],
      );
      const rewrittenDraft = await draftStore.getDraft(pending.id);
      assert.equal(rewrittenDraft?.source.sourceNoteId, canonicalSourceId);
      assert.equal(rewrittenDraft?.source.extractionFingerprint?.sourceHash, rewrittenDraft?.source.sourceHash);
      assert.equal((rewrittenDraft?.mutations[0] as any).note.links[0].target, canonicalSourceId);
      const originalGetNotesByIds = LongTermMemoryStorage.prototype.getNotesByIds;
      const reviewLookupIds: string[][] = [];
      LongTermMemoryStorage.prototype.getNotesByIds = async function (ids) {
        reviewLookupIds.push([...ids]);
        return originalGetNotesByIds.call(this, ids);
      };
      try {
        const review = await projectLongTermMemoryDraftReview({
          root,
          sourceNoteId: canonicalSourceId,
        });
        assert.equal(review.counts.drafts, 1);
      } finally {
        LongTermMemoryStorage.prototype.getNotesByIds = originalGetNotesByIds;
      }
      assert.deepEqual(reviewLookupIds, [[canonicalSourceId, "timeline_legacy_evidence", "world_legacy_target"]]);
      const rewrittenEventMutation = rewrittenDraft?.mutations.find((mutation) => mutation.id === eventMutationId);
      assert.equal(rewrittenEventMutation?.kind, "create_note");
      assert.equal(rewrittenEventMutation?.claimKind, "change");
      const editedEventMutation = {
        ...rewrittenEventMutation!,
        note: {
          ...(rewrittenEventMutation as Extract<(typeof pending.mutations)[number], { kind: "create_note" }>).note,
          title: "Edited dependency",
        },
      };
      const applied = await applyLongTermMemoryDraft(pending.id, {
        root,
        mutationIds: [mutationId],
        editedMutations: [editedEventMutation],
      });
      assert.deepEqual(new Set(applied.appliedMutationIds), new Set([eventMutationId, mutationId]));
      assert.equal((await storage.getNote("timeline_legacy_evidence"))?.title, "Edited dependency");
      assert.deepEqual((await storage.getNote("timeline_legacy_evidence"))?.sections.event.evidence, [
        `source_note:${canonicalSourceId}`,
      ]);
      assert.equal((await storage.getNote("world_legacy_target"))?.links[0]?.target, "timeline_legacy_evidence");

      await storage.createNote({
        ...noteInput,
        id: "timeline_existing_evidence",
        title: "Existing evidence",
        type: "timeline_event",
        scope: legacySource.scope,
        links: [{ target: canonicalSourceId, relation: "extracted_from" }],
        sections: {
          event: {
            text: "Existing evidence was recorded.",
            updatedAt: timestamp,
          },
        },
      });
      const obsoleteEventMutationId = randomUUID();
      const editableNoteMutationId = randomUUID();
      const editedDependencyDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Replace a generated dependency with existing evidence.",
          mutations: [
            {
              id: obsoleteEventMutationId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create obsolete evidence",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "timeline_obsolete_evidence",
                title: "Obsolete evidence",
                type: "timeline_event",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: canonicalSourceId, relation: "extracted_from" }],
                sections: {
                  event: { text: "Obsolete evidence.", updatedAt: timestamp },
                },
              },
            },
            {
              id: editableNoteMutationId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create linked memory",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                ...noteInput,
                id: "world_edited_dependency",
                title: "Edited dependency target",
                scope: legacySource.scope,
                links: [
                  {
                    target: "timeline_obsolete_evidence",
                    relation: "evidenced_by",
                  },
                ],
              },
            },
          ],
        },
      });
      const editableNoteMutation = editedDependencyDraft.mutations.find(
        (mutation) => mutation.id === editableNoteMutationId,
      ) as Extract<(typeof editedDependencyDraft.mutations)[number], { kind: "create_note" }>;
      const editedDependencyResult = await applyLongTermMemoryDraft(editedDependencyDraft.id, {
        root,
        mutationIds: [editableNoteMutationId],
        editedMutations: [
          {
            ...editableNoteMutation,
            note: {
              ...editableNoteMutation.note,
              links: [
                {
                  target: "timeline_existing_evidence",
                  relation: "evidenced_by",
                },
              ],
            },
          },
        ],
      });
      assert.deepEqual(editedDependencyResult.appliedMutationIds, [editableNoteMutationId]);
      assert.deepEqual(editedDependencyResult.autoIncludedMutationIds, []);
      assert.equal(await storage.getNote("timeline_obsolete_evidence"), null);
      assert.equal((await storage.getNote("world_edited_dependency"))?.links[0]?.target, "timeline_existing_evidence");

      await storage.createNote({
        id: "timeline_existing_unbound",
        title: "Existing unbound event",
        type: "timeline_event",
        status: "active",
        modes: ["roleplay"],
        scope: legacySource.scope,
        tags: ["typed_memory", "timeline_event"],
        keywords: [],
        links: [],
        sections: {
          event: {
            text: "An event awaiting source grounding.",
            updatedAt: timestamp,
          },
        },
      });
      await storage.createNote({
        id: "rel_existing_unbound",
        title: "Existing unbound relationship",
        type: "relationship",
        status: "active",
        modes: ["roleplay"],
        scope: legacySource.scope,
        tags: ["typed_memory", "relationship"],
        keywords: [],
        links: [{ target: "timeline_existing_unbound", relation: "caused_by" }],
        sections: {
          state: { text: "Their trust is changing.", updatedAt: timestamp },
        },
      });
      const groundEventMutationId = randomUUID();
      const updateRelationshipMutationId = randomUUID();
      const existingEventDependencyDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Ground an existing event before applying a relationship change.",
          mutations: [
            {
              id: groundEventMutationId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Ground existing event",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: "timeline_existing_unbound",
              link: { target: canonicalSourceId, relation: "extracted_from" },
            },
            {
              id: updateRelationshipMutationId,
              claimKind: "change",
              kind: "update_section",
              risk: "low",
              confidence: 0.9,
              summary: "Update existing relationship",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: "rel_existing_unbound",
              sectionKey: "state",
              section: {
                text: "Their trust became strained.",
                updatedAt: timestamp,
              },
            },
          ],
        },
      });
      const groundingResult = await applyLongTermMemoryDraft(existingEventDependencyDraft.id, {
        root,
        mutationIds: [groundEventMutationId],
        rebuildIndexes: false,
      });
      assert.deepEqual(groundingResult.appliedMutationIds, [groundEventMutationId]);
      const existingEventDependencyResult = await applyLongTermMemoryDraft(existingEventDependencyDraft.id, {
        root,
        mutationIds: [updateRelationshipMutationId],
        rebuildIndexes: false,
      });
      assert.deepEqual(existingEventDependencyResult.appliedMutationIds, [updateRelationshipMutationId]);

      const staticMutationId = randomUUID();
      const staticDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Create a directly grounded static fact.",
          mutations: [
            {
              id: staticMutationId,
              claimKind: "static",
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create static fact",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                ...noteInput,
                id: "world_static_evidence",
                title: "Static evidence",
                scope: legacySource.scope,
                links: [],
              },
            },
          ],
        },
      });
      const staticApplied = await applyLongTermMemoryDraft(staticDraft.id, {
        root,
        rebuildIndexes: false,
      });
      assert.deepEqual(staticApplied.appliedMutationIds, [staticMutationId]);

      const choiceSubject = { key: "character:link-choice", ref: { kind: "character" as const, id: "link-choice" } };
      const choiceTarget = await storage.createNote({
        ...noteInput,
        id: "char_link_choice",
        type: "character",
        scope: legacySource.scope,
        subjects: [choiceSubject],
        links: [],
      });
      const choiceOwner = await storage.createNote({
        ...noteInput,
        id: "world_link_choice",
        scope: legacySource.scope,
        links: [],
      });
      const choiceMutation = {
        id: randomUUID(),
        kind: "add_link" as const,
        claimKind: "static" as const,
        risk: "low" as const,
        confidence: 0.9,
        summary: "Choose a character link",
        evidence: [`source_note:${canonicalSourceId}`],
        noteId: choiceOwner.id,
        link: { target: choiceTarget.id, relation: "affects_character" as const },
      };
      const choiceDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: { summary: "Ambiguous link", mutations: [choiceMutation] },
        diagnostics: [
          {
            severity: "warning",
            code: "ambiguous_subject_link_target",
            noteId: choiceOwner.id,
            message: "Choose a target",
            details: {
              linkTarget: choiceTarget.id,
              linkRelation: "affects_character",
              candidateTargetNoteIds: [choiceTarget.id, "char_other_choice"],
              candidateSubjectKeys: {
                [choiceTarget.id]: [choiceSubject.key],
                char_other_choice: ["character:other-choice"],
              },
            },
          },
        ],
      });
      const choiceOptions = {
        root,
        mutationIds: [choiceMutation.id],
        editedMutations: [choiceMutation],
        linkChoices: [
          {
            mutationId: choiceMutation.id,
            linkTarget: choiceTarget.id,
            linkRelation: "affects_character" as const,
            selectedTarget: choiceTarget.id,
          },
        ],
        rebuildIndexes: false,
      };
      assert.equal((await preflightLongTermMemoryDraft(choiceDraft.id, choiceOptions)).readyMutationIds.length, 1);
      await storage.updateNote(choiceTarget.id, { status: "archived" });
      await assert.rejects(
        applyLongTermMemoryDraft(choiceDraft.id, choiceOptions),
        (error: unknown) => error instanceof LtmDraftApplyError && error.code === "ltm_draft_ambiguous_link_stale",
      );
      assert.equal((await new LongTermMemoryDraftStore(root).getDraft(choiceDraft.id))?.status, "pending");
      assert.deepEqual((await storage.getNote(choiceOwner.id))?.links, []);
      await storage.updateNote(choiceTarget.id, { status: "active" });
      assert.deepEqual((await applyLongTermMemoryDraft(choiceDraft.id, choiceOptions)).appliedMutationIds, [
        choiceMutation.id,
      ]);
      await storage.updateNote(choiceTarget.id, { status: "archived" });
      const archivedSibling = await storage.createNote({
        ...noteInput,
        id: "char_archived_sibling",
        type: "character",
        scope: legacySource.scope,
        links: [],
      });
      await storage.updateNote(archivedSibling.id, { status: "archived" });
      const archivedSiblingOwner = await storage.createNote({
        ...noteInput,
        id: "world_archived_sibling_owner",
        scope: legacySource.scope,
        links: [],
      });
      const originalSiblingChoice = { ...choiceMutation, id: randomUUID(), noteId: archivedSiblingOwner.id };
      const archivedSiblingLink = {
        ...choiceMutation,
        id: randomUUID(),
        noteId: archivedSiblingOwner.id,
        link: { ...choiceMutation.link, target: archivedSibling.id },
      };
      const archivedSiblingDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Sibling link with its own target",
          mutations: [originalSiblingChoice, archivedSiblingLink],
        },
        diagnostics: [
          {
            severity: "warning",
            code: "ambiguous_subject_link_target",
            noteId: archivedSiblingOwner.id,
            message: "Choose a target for the original mutation",
            details: {
              linkTarget: choiceTarget.id,
              linkRelation: "affects_character",
              candidateTargetNoteIds: [choiceTarget.id, archivedSibling.id],
            },
          },
        ],
      });
      const archivedSiblingResult = await applyLongTermMemoryDraft(archivedSiblingDraft.id, {
        root,
        mutationIds: [archivedSiblingLink.id],
        rebuildIndexes: false,
      });
      assert.deepEqual(archivedSiblingResult.appliedMutationIds, [archivedSiblingLink.id]);
      assert.deepEqual(archivedSiblingResult.skippedMutationIds, [originalSiblingChoice.id]);
      assert.ok(
        (await storage.getNote(archivedSiblingOwner.id))?.links.some((link) => link.target === archivedSibling.id),
      );
      await storage.updateNote(choiceTarget.id, { status: "active" });

      const wideChoice = await storage.createNote({
        ...noteInput,
        id: "char_link_choice_wide",
        type: "character",
        scope: { chatId: "chat-a", chatIds: ["chat-a", "chat-b"] },
        links: [],
      });
      const wideMutation = {
        ...choiceMutation,
        id: randomUUID(),
        link: { ...choiceMutation.link, target: wideChoice.id },
      };
      const wideDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: { summary: "Select an overlapping target", mutations: [wideMutation] },
        diagnostics: [
          {
            severity: "warning",
            code: "ambiguous_subject_link_target",
            noteId: choiceOwner.id,
            message: "Choose a target",
            details: {
              linkTarget: wideChoice.id,
              linkRelation: "affects_character",
              candidateTargetNoteIds: [wideChoice.id, choiceTarget.id],
            },
          },
        ],
      });
      const wideOptions = {
        root,
        mutationIds: [wideMutation.id],
        linkChoices: [
          {
            mutationId: wideMutation.id,
            linkTarget: wideChoice.id,
            linkRelation: "affects_character" as const,
            selectedTarget: wideChoice.id,
          },
        ],
        rebuildIndexes: false,
      };
      assert.deepEqual((await preflightLongTermMemoryDraft(wideDraft.id, wideOptions)).readyMutationIds, [
        wideMutation.id,
      ]);
      await storage.updateNote(wideChoice.id, { scope: { chatId: "chat-z", chatIds: ["chat-z"] } });
      await assert.rejects(
        applyLongTermMemoryDraft(wideDraft.id, wideOptions),
        (error: unknown) => error instanceof LtmDraftApplyError && error.code === "ltm_draft_ambiguous_link_scope",
      );
      await storage.updateNote(wideChoice.id, { scope: { chatId: "chat-a", chatIds: ["chat-a", "chat-b"] } });
      assert.deepEqual((await applyLongTermMemoryDraft(wideDraft.id, wideOptions)).appliedMutationIds, [
        wideMutation.id,
      ]);

      const siblingId = "char_sibling_choice";
      const siblingCreate = {
        ...choiceMutation,
        id: randomUUID(),
        kind: "create_note" as const,
        summary: "Create sibling link candidate",
        note: { ...noteInput, id: siblingId, type: "character", scope: legacySource.scope, links: [] },
      };
      const siblingLink = { ...choiceMutation, link: { ...choiceMutation.link, target: siblingId } };
      const siblingDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: { summary: "Select a sibling candidate", mutations: [siblingCreate, choiceMutation] },
        diagnostics: [
          {
            severity: "warning",
            code: "ambiguous_subject_link_target",
            noteId: choiceOwner.id,
            message: "Choose a target",
            details: {
              linkTarget: choiceTarget.id,
              linkRelation: "affects_character",
              candidateTargetNoteIds: [choiceTarget.id, siblingId],
            },
          },
        ],
      });
      const siblingOptions = {
        root,
        mutationIds: [siblingCreate.id, choiceMutation.id],
        editedMutations: [siblingLink],
        linkChoices: [
          {
            mutationId: choiceMutation.id,
            linkTarget: choiceTarget.id,
            linkRelation: "affects_character" as const,
            selectedTarget: siblingId,
          },
        ],
        rebuildIndexes: false,
      };
      assert.deepEqual((await applyLongTermMemoryDraft(siblingDraft.id, siblingOptions)).appliedMutationIds, [
        siblingCreate.id,
        choiceMutation.id,
      ]);
      assert.ok((await storage.getNote(choiceOwner.id))?.links.some((link) => link.target === siblingId));

      for (const archiveByMutation of [false, true]) {
        const candidateId = archiveByMutation ? "char_archived_by_status" : "char_archived_at_create";
        const archivedCreate = {
          ...siblingCreate,
          id: randomUUID(),
          note: {
            ...siblingCreate.note,
            id: candidateId,
            status: archiveByMutation ? ("active" as const) : ("archived" as const),
          },
        };
        const archiveStatus = {
          ...choiceMutation,
          id: randomUUID(),
          kind: "set_status" as const,
          noteId: candidateId,
          status: "archived" as const,
        };
        const originalLink = { ...choiceMutation, id: randomUUID() };
        const archivedMutations = [archivedCreate, ...(archiveByMutation ? [archiveStatus] : []), originalLink];
        const archivedDraft = await draftStore.createDraft({
          source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
          scope: legacySource.scope,
          modes: legacySource.modes,
          response: { summary: "Archive selected candidate in draft", mutations: archivedMutations },
          diagnostics: [
            {
              severity: "warning",
              code: "ambiguous_subject_link_target",
              noteId: choiceOwner.id,
              message: "Choose a target",
              details: {
                linkTarget: choiceTarget.id,
                linkRelation: "affects_character",
                candidateTargetNoteIds: [choiceTarget.id, candidateId],
              },
            },
          ],
        });
        await assert.rejects(
          applyLongTermMemoryDraft(archivedDraft.id, {
            root,
            mutationIds: archivedMutations.map((mutation) => mutation.id),
            editedMutations: [{ ...originalLink, link: { ...originalLink.link, target: candidateId } }],
            linkChoices: [
              {
                mutationId: originalLink.id,
                linkTarget: choiceTarget.id,
                linkRelation: "affects_character",
                selectedTarget: candidateId,
              },
            ],
            rebuildIndexes: false,
          }),
          (error: unknown) => error instanceof LtmDraftApplyError && error.code === "ltm_draft_ambiguous_link_stale",
        );
        assert.equal(await storage.getNote(candidateId), null);
      }

      const pendingCreate = {
        ...siblingCreate,
        id: randomUUID(),
        note: {
          ...siblingCreate.note,
          id: "char_pending_choice",
          links: [{ target: choiceTarget.id, relation: "affects_character" as const }],
        },
      };
      const dependentLink = {
        ...choiceMutation,
        id: randomUUID(),
        link: { ...choiceMutation.link, target: pendingCreate.note.id },
      };
      const sameNoteLink = {
        ...choiceMutation,
        id: randomUUID(),
        noteId: pendingCreate.note.id,
        link: { ...choiceMutation.link, target: siblingId },
      };
      const independentCreate = {
        ...siblingCreate,
        id: randomUUID(),
        note: { ...noteInput, id: "world_independent_choice", scope: legacySource.scope, links: [] },
      };
      const autoChoiceDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Auto-apply safe work",
          mutations: [pendingCreate, dependentLink, sameNoteLink, independentCreate],
        },
        diagnostics: [
          {
            severity: "warning",
            code: "ambiguous_subject_link_target",
            noteId: pendingCreate.note.id,
            message: "Choose a target",
            details: {
              linkTarget: choiceTarget.id,
              linkRelation: "affects_character",
              candidateTargetNoteIds: [choiceTarget.id, siblingId, wideChoice.id],
            },
          },
        ],
      });
      await assert.rejects(
        applyLongTermMemoryDraft(autoChoiceDraft.id, { root, rebuildIndexes: false }),
        (error: unknown) => error instanceof LtmDraftApplyError && error.code === "ltm_draft_ambiguous_link",
      );
      const autoChoiceResult = await applyLongTermMemoryDraft(autoChoiceDraft.id, {
        root,
        autoApplyLowRiskOnly: true,
        editedMutations: [{ ...pendingCreate, summary: "Reviewed ambiguous target" }],
        rebuildIndexes: false,
      });
      assert.deepEqual(autoChoiceResult.appliedMutationIds, [independentCreate.id]);
      assert.deepEqual(autoChoiceResult.skippedMutationIds, [pendingCreate.id, dependentLink.id, sameNoteLink.id]);
      assert.equal(autoChoiceResult.draft.status, "pending");
      assert.equal(autoChoiceResult.draft.mutations[0]?.summary, "Reviewed ambiguous target");
      assert.deepEqual(
        autoChoiceResult.draft.mutations.map((mutation) => mutation.id),
        [pendingCreate.id, dependentLink.id, sameNoteLink.id],
      );
      assert.equal(await storage.getNote(pendingCreate.note.id), null);
      const pendingChoice = {
        mutationId: pendingCreate.id,
        linkTarget: choiceTarget.id,
        linkRelation: "affects_character" as const,
        selectedTarget: siblingId,
      };
      for (const extraTarget of [choiceTarget.id, wideChoice.id]) {
        await assert.rejects(
          applyLongTermMemoryDraft(autoChoiceDraft.id, {
            root,
            mutationIds: [pendingCreate.id],
            editedMutations: [
              {
                ...pendingCreate,
                note: {
                  ...pendingCreate.note,
                  links: [
                    { target: siblingId, relation: "affects_character" },
                    { target: extraTarget, relation: "affects_character" },
                  ],
                },
              },
            ],
            linkChoices: [pendingChoice],
            rebuildIndexes: false,
          }),
          (error: unknown) => error instanceof LtmDraftApplyError && error.code === "ltm_draft_ambiguous_link",
        );
      }
      assert.equal((await draftStore.getDraft(autoChoiceDraft.id))?.status, "pending");
      assert.equal(await storage.getNote(pendingCreate.note.id), null);
      const unrelatedLinkPreflight = await preflightLongTermMemoryDraft(autoChoiceDraft.id, {
        root,
        mutationIds: [pendingCreate.id],
        editedMutations: [
          {
            ...pendingCreate,
            note: {
              ...pendingCreate.note,
              links: [
                { target: siblingId, relation: "affects_character" },
                { target: choiceTarget.id, relation: "involves" },
              ],
            },
          },
        ],
        linkChoices: [pendingChoice],
      });
      assert.deepEqual(unrelatedLinkPreflight.readyMutationIds, [pendingCreate.id]);

      const ghostTarget = await storage.getNote("world_static_evidence");
      assert.equal(
        ghostTarget?.sections.facts?.contributions?.[0]?.owner,
        "source",
        "ghost regression fixture must start source-backed",
      );
      assert.deepEqual(ghostTarget?.sections.facts?.evidence, [`source_note:${canonicalSourceId}`]);
      const ghostEdit = await storage.updateNote("world_static_evidence", {
        sections: {
          facts: {
            text: "Rewritten fact without the original line.",
            updatedAt: timestamp,
            evidence: ghostTarget?.sections.facts?.evidence,
          },
        },
      });
      assert.equal(
        ghostEdit.sections.facts?.text,
        "Rewritten fact without the original line.",
        "a manual section edit must supersede accumulated source contributions, not stack them",
      );
      assert.deepEqual(
        ghostEdit.sections.facts?.contributions?.map((contribution) => contribution.owner),
        ["manual"],
      );
      assert.deepEqual(ghostEdit.sections.facts?.contributions?.[0]?.evidence, []);
      const ghostReload = await new LongTermMemoryStorage(root).getNote("world_static_evidence");
      assert.equal(ghostReload?.sections.facts?.text, "Rewritten fact without the original line.");
      assert.deepEqual(
        ghostReload?.sections.facts?.contributions?.map((contribution) => contribution.owner),
        ["manual"],
      );
      assert.deepEqual(ghostReload?.sections.facts?.contributions?.[0]?.evidence, []);

      const destructiveTarget = await storage.createNote({
        ...noteInput,
        id: "thread_destructive_gate",
        title: "Destructive gate target",
        type: "thread",
        scope: legacySource.scope,
        links: [],
        sections: { status: { text: "The gate remains unresolved.", updatedAt: timestamp } },
      });
      // createNote makes sections manual, which win over a later source update; a thread opened by an earlier
      // piece carries a source contribution.
      for (const [id, tags] of [
        ["thread_section_update", []],
        ["thread_section_anchor", ["anchor"]],
      ] as const) {
        await storage.createNote({
          ...noteInput,
          id,
          title: id,
          type: "thread",
          scope: legacySource.scope,
          tags: [...tags],
          links: [],
          sections: { status: { text: "The thread is open.", updatedAt: timestamp } },
        });
        await storage.projectNote(id, "thread", (current) => ({
          ...current!,
          sections: {
            status: renderSectionContributions(
              [
                {
                  owner: "source",
                  sourceNoteId: "earlier_piece",
                  sourceHash: "e".repeat(64),
                  text: "The thread is open.",
                  updatedAt: timestamp,
                },
              ],
              false,
            )!,
          },
        }));
      }
      const destructiveEventId = randomUUID();
      const destructiveLinkId = randomUUID();
      const destructiveMutationId = randomUUID();
      const destructiveDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: destructiveTarget.scope,
        modes: destructiveTarget.modes,
        response: {
          summary: "Resolve the gate thread with its source event.",
          mutations: [
            {
              id: destructiveEventId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create gate resolution event",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "timeline_destructive_gate",
                title: "Gate resolution",
                type: "timeline_event",
                status: "active",
                modes: destructiveTarget.modes,
                scope: destructiveTarget.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: canonicalSourceId, relation: "extracted_from" }],
                sections: { event: { text: "The gate was resolved.", updatedAt: timestamp } },
              },
            },
            {
              id: destructiveLinkId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link the thread to its resolution",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: destructiveTarget.id,
              link: { target: "timeline_destructive_gate", relation: "evidenced_by" },
            },
            {
              id: destructiveMutationId,
              claimKind: "change",
              kind: "set_status",
              risk: "medium",
              confidence: 0.9,
              summary: "Resolve the gate thread",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: destructiveTarget.id,
              status: "resolved",
            },
          ],
        },
      });
      const destructivePreflight = await preflightLongTermMemoryDraft(destructiveDraft.id, {
        root,
        mutationIds: [destructiveMutationId],
        bulk: true,
      });
      assert.equal(destructivePreflight.blockedMutationIds.length, 0);
      assert.deepEqual(
        new Set(destructivePreflight.autoIncludedMutationIds),
        new Set([destructiveEventId, destructiveLinkId]),
      );
      // Resolving a thread keeps its text and can be undone, so a bulk accept adds it with the rest.
      const combinedDestructivePreflight = await preflightLongTermMemoryDraft(destructiveDraft.id, {
        root,
        mutationIds: [destructiveMutationId, destructiveLinkId],
        bulk: true,
      });
      assert.deepEqual(combinedDestructivePreflight.blockedMutationIds, []);
      const destructiveApplied = await applyLongTermMemoryDraft(destructiveDraft.id, {
        root,
        mutationIds: [destructiveMutationId, destructiveLinkId],
        rebuildIndexes: false,
      });
      assert.deepEqual(
        new Set(destructiveApplied.appliedMutationIds),
        new Set([destructiveEventId, destructiveLinkId, destructiveMutationId]),
      );
      assert.equal((await storage.getNote(destructiveTarget.id))?.status, "resolved");

      // Archiving still goes one at a time.
      const archiveId = randomUUID();
      const archiveLinkId = randomUUID();
      const archiveDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: destructiveTarget.scope,
        modes: destructiveTarget.modes,
        response: {
          summary: "Archive the gate thread.",
          mutations: [
            {
              id: archiveId,
              claimKind: "change",
              kind: "set_status",
              risk: "medium",
              confidence: 0.9,
              summary: "Archive the gate thread",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: destructiveTarget.id,
              status: "archived",
            },
            {
              id: archiveLinkId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link the thread to its source",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: destructiveTarget.id,
              link: { target: canonicalSourceId, relation: "extracted_from" },
            },
          ],
        },
      });
      const archiveBlocker = (
        await preflightLongTermMemoryDraft(archiveDraft.id, {
          root,
          mutationIds: [archiveId, archiveLinkId],
          bulk: true,
        })
      ).rows
        .find((row) => row.mutationId === archiveId)
        ?.blockers.find((blocker) => blocker.code === "destructive_disposition_requires_explicit_review");
      assert.equal(
        archiveBlocker?.message,
        "Rewrite and other destructive changes must be reviewed and applied one at a time.",
      );
      await assert.rejects(
        applyLongTermMemoryDraft(archiveDraft.id, {
          root,
          mutationIds: [archiveId, archiveLinkId],
          rebuildIndexes: false,
        }),
        (error: unknown) =>
          error instanceof Error &&
          error.message === "Rewrite and other destructive changes must be reviewed and applied one at a time.",
      );
      // The rest of a bulk Add can be in other drafts, which only the caller knows.
      const archiveAlone = async (bulk: boolean) =>
        (await preflightLongTermMemoryDraft(archiveDraft.id, { root, mutationIds: [archiveId], bulk }))
          .blockedMutationIds;
      assert.deepEqual(await archiveAlone(true), [archiveId], "one of several across drafts is still one of several");
      assert.deepEqual(await archiveAlone(false), []);
      await assert.rejects(
        applyLongTermMemoryDraft(archiveDraft.id, {
          root,
          mutationIds: [archiveId],
          bulk: true,
          rebuildIndexes: false,
        }),
        { code: "destructive_disposition_requires_explicit_review" },
      );
      assert.equal((await storage.getNote(destructiveTarget.id))?.status, "resolved");
      await draftStore.deleteDraft(archiveDraft.id);

      // A section the compiler replaces on purpose (a thread's status) applies beside other rows; an anchor's does not.
      const sectionUpdateDraft = async (noteId: string) => {
        const updateId = randomUUID();
        const linkId = randomUUID();
        const draft = await draftStore.createDraft({
          source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
          scope: destructiveTarget.scope,
          modes: destructiveTarget.modes,
          response: {
            summary: "Continue a thread beside a link.",
            mutations: [
              {
                id: updateId,
                claimKind: "change",
                kind: "update_section",
                risk: "low",
                confidence: 0.9,
                summary: "Continue the thread",
                evidence: [`source_note:${canonicalSourceId}`],
                noteId,
                sectionKey: "status",
                section: { text: "The thread moved on.", updatedAt: timestamp },
              },
              {
                id: linkId,
                kind: "add_link",
                risk: "low",
                confidence: 0.9,
                summary: "Link the thread",
                evidence: [`source_note:${canonicalSourceId}`],
                noteId,
                link: { target: "timeline_destructive_gate", relation: "evidenced_by" },
              },
            ],
          },
        });
        return { draft, mutationIds: [updateId, linkId] };
      };
      const threadUpdate = await sectionUpdateDraft("thread_section_update");
      const threadUpdatePreflight = await preflightLongTermMemoryDraft(threadUpdate.draft.id, {
        root,
        mutationIds: threadUpdate.mutationIds,
      });
      assert.equal(threadUpdatePreflight.blockedMutationIds.length, 0);
      assert.equal(
        threadUpdatePreflight.rows.find((row) => row.mutationId === threadUpdate.mutationIds[0])?.disposition,
        "rewrite",
      );
      const threadUpdateApplied = await applyLongTermMemoryDraft(threadUpdate.draft.id, {
        root,
        mutationIds: threadUpdate.mutationIds,
        rebuildIndexes: false,
      });
      assert.deepEqual(new Set(threadUpdateApplied.appliedMutationIds), new Set(threadUpdate.mutationIds));
      assert.equal((await storage.getNote("thread_section_update"))?.sections.status?.text, "The thread moved on.");

      const anchorUpdate = await sectionUpdateDraft("thread_section_anchor");
      const anchorUpdatePreflight = await preflightLongTermMemoryDraft(anchorUpdate.draft.id, {
        root,
        mutationIds: anchorUpdate.mutationIds,
      });
      assert.ok(
        anchorUpdatePreflight.rows
          .find((row) => row.mutationId === anchorUpdate.mutationIds[0])
          ?.blockers.some((blocker) => blocker.code === "destructive_disposition_requires_explicit_review"),
      );
      await assert.rejects(
        applyLongTermMemoryDraft(anchorUpdate.draft.id, {
          root,
          mutationIds: anchorUpdate.mutationIds,
          rebuildIndexes: false,
        }),
        (error: unknown) =>
          error instanceof Error &&
          error.message === "Rewrite and other destructive changes must be reviewed and applied one at a time.",
      );

      // OT-3: auto-accepting the safe part of a draft must not fail because a rewrite sits beside it.
      const safePartApplied = await applyLongTermMemoryDraft(anchorUpdate.draft.id, {
        root,
        autoApplyLowRiskOnly: true,
        rebuildIndexes: false,
      });
      assert.deepEqual(
        safePartApplied.appliedMutationIds,
        [anchorUpdate.mutationIds[1]],
        "auto-apply keeps the safe link and leaves the rewrite out",
      );
      assert.ok(
        safePartApplied.skippedMutationIds.includes(anchorUpdate.mutationIds[0]),
        "the anchor rewrite is skipped, not applied",
      );
      assert.equal(safePartApplied.draft.status, "pending", "the rewrite stays pending for review");
      assert.deepEqual(
        safePartApplied.draft.mutations.map((mutation) => mutation.id),
        [anchorUpdate.mutationIds[0]],
        "only the rewrite remains in the draft",
      );

      const unlinkedChangeMutationId = randomUUID();
      const unlinkedChangeDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Reject an unlinked change.",
          mutations: [
            {
              id: unlinkedChangeMutationId,
              claimKind: "change",
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create unlinked change",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                ...noteInput,
                id: "world_unlinked_change",
                title: "Unlinked change",
                scope: legacySource.scope,
                links: [],
              },
            },
          ],
        },
      });
      await assert.rejects(
        applyLongTermMemoryDraft(unlinkedChangeDraft.id, {
          root,
          editedMutations: [{ id: unlinkedChangeMutationId, claimKind: "static" }],
        }),
        /cannot change claimKind/,
      );
      await assert.rejects(
        applyLongTermMemoryDraft(unlinkedChangeDraft.id, {
          root,
          rebuildIndexes: false,
        }),
        /must link to a timeline event/,
      );

      const secondTargetId = "world_legacy_target_second";
      await storage.createNote({
        ...noteInput,
        id: secondTargetId,
        title: "Second legacy target",
        scope: legacySource.scope,
        links: [],
      });
      const firstLinkId = randomUUID();
      const secondLinkId = randomUUID();
      const partialEventId = randomUUID();
      const partial = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Link two targets through one source event.",
          mutations: [
            {
              id: partialEventId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create shared event",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "timeline_partial_evidence",
                title: "Partial evidence",
                type: "timeline_event",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: canonicalSourceId, relation: "extracted_from" }],
                sections: {
                  event: {
                    text: "Partial evidence was recorded.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
            {
              id: firstLinkId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link first target",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: "world_legacy_target",
              link: {
                target: "timeline_partial_evidence",
                relation: "evidenced_by",
              },
            },
            {
              id: secondLinkId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link second target",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: secondTargetId,
              link: {
                target: "timeline_partial_evidence",
                relation: "evidenced_by",
              },
            },
          ],
        },
      });
      const firstPartial = await applyLongTermMemoryDraft(partial.id, {
        root,
        mutationIds: [firstLinkId],
      });
      assert.equal(firstPartial.draft.status, "pending");
      assert.deepEqual(new Set(firstPartial.appliedMutationIds), new Set([partialEventId, firstLinkId]));
      const secondPartial = await applyLongTermMemoryDraft(partial.id, {
        root,
        mutationIds: [secondLinkId],
      });
      assert.equal(secondPartial.draft.status, "accepted");
      assert.equal((await storage.getNote(secondTargetId))?.links[0]?.target, "timeline_partial_evidence");

      const skipEventId = randomUUID();
      const skipDependentId = randomUUID();
      const skipSiblingId = randomUUID();
      const keepEventId = randomUUID();
      const keepDependentId = randomUUID();
      const skippedDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: legacySource.scope,
        modes: legacySource.modes,
        response: {
          summary: "Skip one event group.",
          mutations: [
            {
              id: skipEventId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create skipped event",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "timeline_skip_evidence",
                title: "Skip evidence",
                type: "timeline_event",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: canonicalSourceId, relation: "extracted_from" }],
                sections: {
                  event: {
                    text: "Skipped evidence was recorded.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
            {
              id: skipDependentId,
              kind: "add_link",
              risk: "low",
              confidence: 0.9,
              summary: "Link skipped dependent",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: secondTargetId,
              link: {
                target: "timeline_skip_evidence",
                relation: "evidenced_by",
              },
            },
            {
              id: skipSiblingId,
              claimKind: "static",
              kind: "update_section",
              risk: "low",
              confidence: 0.9,
              summary: "Update skipped dependent",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: secondTargetId,
              sectionKey: "facts",
              section: {
                text: "Skipped evidence remains available.",
                updatedAt: timestamp,
              },
            },
            {
              id: keepEventId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create kept event",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "timeline_keep_evidence",
                title: "Keep evidence",
                type: "timeline_event",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: ["typed_memory", "timeline_event"],
                keywords: [],
                links: [{ target: canonicalSourceId, relation: "extracted_from" }],
                sections: {
                  event: {
                    text: "Kept evidence was recorded.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
            {
              id: keepDependentId,
              kind: "create_note",
              risk: "low",
              confidence: 0.9,
              summary: "Create kept dependent",
              evidence: [`source_note:${canonicalSourceId}`],
              note: {
                id: "world_keep_evidence",
                title: "Kept dependent",
                type: "world",
                status: "active",
                modes: ["roleplay"],
                scope: legacySource.scope,
                tags: [],
                keywords: [],
                links: [{ target: "timeline_keep_evidence", relation: "evidenced_by" }],
                sections: {
                  facts: {
                    text: "Kept evidence remains available.",
                    updatedAt: timestamp,
                  },
                },
              },
            },
          ],
        },
      });
      const skipped = await draftStore.deleteDraftMutations(skippedDraft.id, [skipEventId]);
      assert.deepEqual(new Set(skipped.mutationIds), new Set([skipEventId, skipDependentId]));
      assert.equal(skipped.mutationIds.length, 2, "cascade response must include every removed mutation id");
      assert.deepEqual(
        new Set(skipped.draft?.mutations.map((mutation) => mutation.id)),
        new Set([skipSiblingId, keepEventId, keepDependentId]),
      );

      const loreSource = await storage.createNote({
        id: "source_lorebook_accounting",
        title: "Lore accounting",
        type: "source",
        status: "active",
        modes: ["roleplay"],
        scope: {},
        tags: ["source_summary", "imported_lorebook"],
        keywords: [],
        links: [],
        provenance: {
          kind: "lorebook",
          sourceId: "lorebook-a",
          entryId: "entry-a",
        },
        sections: {
          source: {
            text: "The cobalt gate was forged and later sealed.",
            updatedAt: timestamp,
          },
        },
      });
      const loreHash = sourceHashForLtmSourceNote(loreSource);
      const unit = (id: string, subjectId: string, text: string) => ({
        id,
        bucket: "timeline_event" as const,
        subjectId,
        sectionKey: "event",
        text,
        importance: "major" as const,
        keywords: [],
        evidence: [`source_note:${loreSource.id}`],
        confidence: 0.9,
        salience: 0.8,
        status: "active" as const,
        links: [],
        sourceHash: loreHash,
      });
      const compiledLore = compileEvidenceUnitExtraction({
        unitResponse: {
          summary: "Gate lore",
          units: [
            unit(randomUUID(), "gate_forged", "The cobalt gate was forged."),
            unit(randomUUID(), "gate_sealed", "The cobalt gate was sealed."),
            {
              ...unit(randomUUID(), "gate", "The cobalt gate is sealed."),
              bucket: "world_fact" as const,
              sectionKey: "facts",
              links: [
                {
                  target: "timeline_gate_forged",
                  relation: "evidenced_by" as const,
                },
              ],
            },
          ],
        },
        providerCandidates: 3,
        sourceText: loreSource.sections.source.text,
        sourceNote: loreSource,
        existingNotes: [],
        scope: {},
        modes: ["roleplay"],
        mode: "roleplay",
        sourceHash: loreHash,
        skipStructuredBackfill: true,
      });
      assert.equal(compiledLore.accounting.deduplications, 0);
      assert.equal(compiledLore.accounting.keptUnits, 3);
      const loreMutations = compiledLore.compiledResponse.mutations.filter(
        (mutation) => mutation.kind === "create_note",
      );
      assert.equal(loreMutations.filter((mutation) => mutation.note.type === "timeline_event").length, 2);
      assert.equal(
        loreMutations.find((mutation) => mutation.note.type === "world")?.note.links[0]?.target,
        "timeline_gate_forged",
      );
      assert.equal(
        loreMutations
          .filter((mutation) => mutation.note.type === "timeline_event")
          .every((mutation) =>
            mutation.note.links.some((link) => link.relation === "extracted_from" && link.target === loreSource.id),
          ),
        true,
      );

      const bulkSource = await storage.createNote({
        ...noteInput,
        id: "source_bulk_fixture",
        title: "Bulk source",
        type: "source",
        status: "active",
        links: [],
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "bulk" },
        sections: {
          source: { text: "Bulk source evidence.", updatedAt: timestamp },
        },
      });
      await storage.createNote({
        ...noteInput,
        id: "world_bulk_derived",
        title: "Bulk derived",
        links: [{ target: bulkSource.id, relation: "extracted_from" }],
      });
      const batch = await storage.bulkMutateNotes({
        noteIds: [bulkSource.id, "world_bulk_missing"],
        archive: "with_derived",
        addTags: ["bulk_archived"],
      });
      assert.equal(batch.status, "partial");
      assert.deepEqual(batch.updatedNoteIds, [bulkSource.id]);
      assert.deepEqual(batch.affectedNoteIds, [bulkSource.id, "world_bulk_derived"]);
      assert.deepEqual(batch.failedNoteIds, ["world_bulk_missing"]);
      assert.equal((await storage.getNote(bulkSource.id))?.status, "archived");
      assert.equal((await storage.getNote(bulkSource.id))?.tags.includes("bulk_archived"), true);
      assert.equal((await storage.getNote("world_bulk_derived"))?.status, "archived");
      const bulkEvents = (await readFile(getLongTermMemoryDirectories(root).eventLog, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .filter((event) => event.type.endsWith(".bulk_updated"));
      assert.deepEqual(
        bulkEvents.map((event) => event.target),
        [bulkSource.id, "world_bulk_derived"],
      );
      const noChanges = await storage.bulkMutateNotes({
        noteIds: [bulkSource.id],
        archive: "with_derived",
      });
      assert.equal(noChanges.status, "no_changes");
      assert.deepEqual(noChanges.skippedNoteIds, [bulkSource.id]);
      const bulkDamaged = notePathForId("world_bulk_damaged", "world", root);
      await writeFixture(bulkDamaged, '{"id":"world_bulk_damaged","type":"world","status":"bogus"}');
      invalidateLtmVaultSnapshot(root);
      await assert.rejects(storage.bulkMutateNotes({ noteIds: [bulkSource.id], archive: "with_derived" }));
      await rm(bulkDamaged);
      invalidateLtmVaultSnapshot(root);

      const availabilityNote = await storage.createNote({
        ...noteInput,
        id: "world_availability_fixture",
        title: "Availability fixture",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
      });
      const legacyGlobal = (
        await storage.projectNote("world_availability_global", "world", () => ({
          ...noteInput,
          id: "world_availability_global",
          title: "Legacy global availability",
          modes: ["conversation"],
          scope: {},
          status: "active",
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        }))
      ).note!;
      const availabilityAdded = await storage.bulkMutateNotes({
        noteIds: [availabilityNote.id, legacyGlobal.id],
        addScope: { characterIds: ["character-a"] },
        enableModes: ["game"],
      });
      assert.equal(availabilityAdded.status, "complete");
      await assert.rejects(
        storage.bulkMutateNotes({
          noteIds: [availabilityNote.id],
          addScope: { chatIds: ["chat-a"] },
          removeScope: { chatId: "chat-a" },
        }),
        /cannot be added and removed/u,
      );
      assert.deepEqual((await storage.getNote(availabilityNote.id))?.scope, {
        chatId: "chat-a",
        chatIds: ["chat-a"],
        characterIds: ["character-a"],
      });
      assert.deepEqual((await storage.getNote(availabilityNote.id))?.modes, ["roleplay", "game"]);
      assert.deepEqual((await storage.getNote(legacyGlobal.id))?.scope, { characterIds: ["character-a"] });
      const availabilityRemoved = await storage.bulkMutateNotes({
        noteIds: [availabilityNote.id],
        removeScope: { characterIds: ["character-a"] },
        disableModes: ["game"],
      });
      assert.equal(availabilityRemoved.status, "complete");
      assert.deepEqual((await storage.getNote(availabilityNote.id))?.modes, ["roleplay"]);
      const multipleAvailabilityAdded = await storage.bulkMutateNotes({
        noteIds: [availabilityNote.id],
        addScope: {
          chatIds: ["chat-b"],
          groupIds: ["group-a"],
          characterIds: ["character-b"],
          personaIds: ["persona-a"],
        },
      });
      assert.equal(multipleAvailabilityAdded.status, "complete");
      assert.deepEqual((await storage.getNote(availabilityNote.id))?.scope, {
        chatId: "chat-a",
        chatIds: ["chat-a", "chat-b"],
        groupId: "group-a",
        groupIds: ["group-a"],
        characterIds: ["character-b"],
        personaId: "persona-a",
        personaIds: ["persona-a"],
      });
      const multipleAvailabilityRemoved = await storage.bulkMutateNotes({
        noteIds: [availabilityNote.id],
        removeScope: {
          chatIds: ["chat-b"],
          groupIds: ["group-a"],
          characterIds: ["character-b"],
          personaIds: ["persona-a"],
        },
      });
      assert.equal(multipleAvailabilityRemoved.status, "complete");
      assert.deepEqual((await storage.getNote(availabilityNote.id))?.scope, {
        chatId: "chat-a",
        chatIds: ["chat-a"],
      });
      const finalAvailability = await storage.bulkMutateNotes({
        noteIds: [availabilityNote.id],
        removeScope: { chatIds: ["chat-a"] },
        disableModes: ["roleplay"],
      });
      assert.equal(finalAvailability.status, "no_changes");
      assert.deepEqual(finalAvailability.skippedNoteIds, [availabilityNote.id]);
      await assert.rejects(
        storage.bulkMutateNotes({
          noteIds: [availabilityNote.id],
          modes: ["roleplay"],
          enableModes: ["game"],
        }),
        /Modes cannot be combined/u,
      );

      // Deleting a memory for good takes its text out of the activity log; anything less leaves the log alone.
      const activityLog = getLongTermMemoryDirectories(root).debugLog;
      const activityLines = async () => (await readFile(activityLog, "utf8")).split("\n");
      const loggedNotes = [];
      for (const id of ["world_logged_kept", "world_logged_deleted", "world_logged_unclean"])
        loggedNotes.push(await storage.createNote({ ...noteInput, id }));
      const [loggedKept, loggedDeleted, loggedUnclean] = loggedNotes;
      const recordRecall = (noteIds: string[], sentText: string) =>
        recordLtmDebugEvent({
          root,
          phase: "retrieval",
          action: "recall_explanation",
          status: "ok",
          sentText,
          details: { selected: noteIds.map((noteId, index) => ({ noteId, score: index + 1 })) },
        });
      await writeFixture(activityLog, "");
      await recordRecall([loggedKept.id, loggedDeleted.id], "The kept text and the deleted text.");
      await recordRecall([loggedKept.id, loggedUnclean.id], "The kept text.");
      const beforeArchive = await activityLines();
      await storage.updateNote(loggedDeleted.id, { status: "archived" });
      const unscoped = await storage.updateNote(loggedKept.id, {
        scope: { chatId: "chat-a", chatIds: ["chat-a", "b"] },
      });
      assert.ok(unscoped);
      assert.equal((await storage.removeNoteFromScope(loggedKept.id, { chatIds: ["b"] }))?.deleted, false);
      assert.deepEqual(await activityLines(), beforeArchive, "archiving or leaving one chat keeps the log");
      assert.equal((await storage.deleteNotesPermanently([loggedDeleted.id])).activityLogCleaned, true);
      const afterDelete = await activityLines();
      assert.deepEqual(JSON.parse(afterDelete[0]!).details, {
        selected: [
          { noteId: loggedKept.id, score: 1 },
          { noteId: loggedDeleted.id, score: 2 },
        ],
        sentTextRemoved: true,
      });
      assert.deepEqual(afterDelete.slice(1), beforeArchive.slice(1), "a reply without the memory keeps its line");

      // The delete stands when the log cannot be rewritten, and says so.
      const { write } = testRuntime.files;
      testRuntime.files.write = async (path, data) => {
        if (path === activityLog) throw new Error("read-only log");
        return write(path, data);
      };
      const warningCount = warnings.length;
      const unclean = await storage.deleteNotesPermanently([loggedUnclean.id]);
      testRuntime.files.write = write;
      assert.deepEqual([unclean.deletedIds, unclean.activityLogCleaned], [[loggedUnclean.id], false]);
      assert.equal(await storage.getNote(loggedUnclean.id), null);
      assert.deepEqual(await activityLines(), afterDelete);
      assert.equal(warnings.length, warningCount + 1);
      await runLongTermMemoryRetention({ root, force: true });
      const retried = await activityLines();
      assert.equal(JSON.parse(retried[1]!).details.sentTextRemoved, true, "the daily clean-up finishes the job");
      await storage.deleteNotesPermanently([loggedKept.id]);

      const retractSourceA = await storage.createNote({
        ...noteInput,
        id: "source_retract_a",
        title: "Retraction source A",
        type: "source",
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "a" },
        sections: { source: { text: "Evidence A.", updatedAt: timestamp } },
      });
      const retractSourceB = await storage.createNote({
        ...noteInput,
        id: "source_retract_b",
        title: "Retraction source B",
        type: "source",
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "b" },
        sections: { source: { text: "Evidence B.", updatedAt: timestamp } },
      });
      const hashA = sourceHashForLtmSourceNote(retractSourceA);
      const hashB = sourceHashForLtmSourceNote(retractSourceB);
      const sourceContribution = (sourceNoteId: string, sourceHash: string, text: string) => ({
        owner: "source" as const,
        sourceNoteId,
        sourceHash,
        text,
        updatedAt: timestamp,
        evidence: [`source_note:${sourceNoteId}`],
      });
      const nonSourceRoot = await storage.createNote({
        ...noteInput,
        id: "world_retract_non_source_root",
        title: "Non-source retraction root",
        sections: { facts: { text: "Root fact.", updatedAt: timestamp } },
      });
      const nonSourceChild = await storage.projectNote("world_retract_non_source_child", "world", () => ({
        ...noteInput,
        id: "world_retract_non_source_child",
        title: "Non-source child",
        status: "active",
        links: [{ target: nonSourceRoot.id, relation: "extracted_from" }],
        sections: {
          facts: renderSectionContributions(
            [sourceContribution(nonSourceRoot.id, "0".repeat(64), "Child fact.")],
            true,
          )!,
        },
      }));
      const nonSourceDelete = await storage.deleteNotesPermanently([nonSourceRoot.id], { retractExtracted: true });
      assert.deepEqual(nonSourceDelete.deletedIds, [nonSourceRoot.id]);
      assert.equal(
        (await storage.getNote(nonSourceChild.note!.id))?.sections.facts.text,
        "Child fact.",
        "non-source deletion must not retract descendant content",
      );
      assert.deepEqual(
        (await storage.getNote(nonSourceChild.note!.id))?.links,
        [],
        "deletion may detach the missing parent link without retracting content",
      );
      const sharedFacts = renderSectionContributions(
        [
          sourceContribution(retractSourceA.id, hashA, "Shared durable fact."),
          sourceContribution(retractSourceB.id, hashB, "Shared durable fact."),
          sourceContribution(retractSourceB.id, hashB, "B-only durable fact."),
        ],
        true,
      );
      await storage.projectNote("world_retract_shared", "world", () => ({
        ...noteInput,
        id: "world_retract_shared",
        title: "Shared extracted memory",
        status: "active",
        links: [
          { target: retractSourceA.id, relation: "extracted_from" },
          { target: retractSourceB.id, relation: "extracted_from" },
        ],
        sections: { facts: sharedFacts! },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      await storage.projectNote("world_retract_empty", "world", () => ({
        ...noteInput,
        id: "world_retract_empty",
        title: "A-only extracted memory",
        status: "active",
        links: [{ target: retractSourceA.id, relation: "extracted_from" }],
        sections: {
          facts: renderSectionContributions([sourceContribution(retractSourceA.id, hashA, "A-only fact.")], true)!,
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      await storage.projectNote("world_retract_manual", "world", () => ({
        ...noteInput,
        id: "world_retract_manual",
        title: "Manually edited memory",
        status: "active",
        links: [{ target: retractSourceA.id, relation: "extracted_from" }],
        sections: {
          facts: renderSectionContributions([sourceContribution(retractSourceA.id, hashA, "Extracted fact.")], true)!,
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      const manual = await storage.updateNote("world_retract_manual", {
        sections: {
          facts: { text: "Manually preserved fact.", updatedAt: timestamp },
        },
      });
      assert.deepEqual(
        manual.sections.facts.contributions?.map((item) => item.owner),
        ["manual"],
        "a manual edit must supersede accumulated source contributions, not stack them",
      );
      assert.equal(manual.sections.facts.text, "Manually preserved fact.");
      assert.equal(manual.sections.facts.evidence, undefined);

      await storage.projectNote("rel_retract_fallback", "relationship", () => ({
        ...noteInput,
        id: "rel_retract_fallback",
        title: "Superseding fallback",
        type: "relationship",
        status: "active",
        links: [
          { target: retractSourceA.id, relation: "extracted_from" },
          { target: retractSourceB.id, relation: "extracted_from" },
        ],
        sections: {
          state: renderSectionContributions(
            [
              sourceContribution(retractSourceB.id, hashB, "Earlier B state."),
              sourceContribution(retractSourceA.id, hashA, "Latest A state."),
            ],
            false,
          )!,
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));

      const uncheckedSource = await storage.createNote({
        ...noteInput,
        id: "source_retract_unchecked",
        title: "Unchecked source",
        type: "source",
        provenance: {
          kind: "chat_summary",
          sourceId: "chat-a",
          entryId: "unchecked",
        },
        sections: {
          source: { text: "Unchecked evidence.", updatedAt: timestamp },
        },
      });
      await storage.projectNote("world_retract_unchecked", "world", () => ({
        ...noteInput,
        id: "world_retract_unchecked",
        title: "Unchecked extracted memory",
        status: "active",
        links: [{ target: uncheckedSource.id, relation: "extracted_from" }],
        sections: {
          facts: renderSectionContributions(
            [sourceContribution(uncheckedSource.id, sourceHashForLtmSourceNote(uncheckedSource), "Unchecked fact.")],
            true,
          )!,
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      await assert.rejects(
        storage.deleteNotesPermanently([uncheckedSource.id]),
        (error: any) => error.code === "ltm_source_lineage_preview_required",
      );
      const uncheckedMemory = await storage.getNote("world_retract_unchecked");
      assert.equal(uncheckedMemory?.sections.facts.text, "Unchecked fact.");
      assert.deepEqual(uncheckedMemory?.links, [{ target: uncheckedSource.id, relation: "extracted_from" }]);

      // The model's words from the source's import go with it; ids, codes and counts stay, and so do other sources.
      const importEvents = async (sourceNoteId: string, operationId: string, reply: string) => {
        const base = { root, operationId, status: "error" as const, sourceNoteId };
        const error = Object.assign(new Error(`Unexpected token, "${reply}" is not valid JSON`), {
          code: "ltm_model_output_unusable",
        });
        await recordLtmDebugEvent({
          ...base,
          phase: "llm",
          action: "evidence_unit_json_parse",
          error,
          details: { responseSnippet: reply },
        });
        await recordLtmDebugEvent({
          ...base,
          phase: "draft",
          action: "draft_deferred",
          counts: { droppedUnits: 1 },
          diagnostics: [{ severity: "warning", code: "dropped_unit", message: reply, candidateIndex: 0 }],
          details: {
            reason: "deferred_for_commit",
            extractionOutcome: {
              droppedCandidates: [{ index: 0, reason: "malformed", message: reply, snippet: reply }],
            },
          },
        });
        // The later steps of the import name no source, and the background import's own event names only the error.
        await recordLtmDebugEvent({
          ...base,
          sourceNoteId: undefined,
          phase: "compiler",
          action: "evidence_units_compiled",
          details: { summary: reply, mutationKinds: { create_note: 1 } },
        });
        await recordLtmDebugEvent({ root, phase: "import", action: "auto_import", status: "error", error });
      };
      await writeFixture(activityLog, "");
      await importEvents(retractSourceB.id, randomUUID(), "Words from source B");
      await importEvents(retractSourceA.id, randomUUID(), "Words from source A");
      // A reply long enough to be cut loses its closing quote.
      await recordLtmDebugEvent({
        root,
        operationId: randomUUID(),
        phase: "llm",
        action: "evidence_unit_json_parse",
        status: "error",
        sourceNoteId: retractSourceA.id,
        error: Object.assign(new Error(`Unexpected token, "{"text":"Words from source A ${"x".repeat(3_000)}"`), {
          code: "ltm_model_output_unusable",
        }),
      });
      const importLines = await activityLines();
      const retracted = await storage.deleteNotesPermanently([retractSourceA.id, "world_retract_empty"], {
        retractExtracted: true,
        excludedNoteIds: ["world_retract_shared", "world_retract_manual", "rel_retract_fallback"],
        lineageSourceNoteId: retractSourceA.id,
        expectedLineageNoteIds: [
          retractSourceA.id,
          "world_retract_shared",
          "world_retract_empty",
          "world_retract_manual",
          "rel_retract_fallback",
        ],
      });
      assert.deepEqual(retracted.deletedIds.sort(), [retractSourceA.id, "world_retract_empty"]);
      assert.equal(retracted.activityLogCleaned, true);
      // Source B shares a memory with A that lives on, so only A's own import is cleaned.
      const cleanedImports = await activityLines();
      assert.deepEqual(cleanedImports.slice(0, 4), importLines.slice(0, 4));
      assert.equal(cleanedImports.join("\n").includes("Words from source A"), false);
      const [parseStep, draftStep, compileStep, backgroundStep] = cleanedImports
        .slice(4, 8)
        .map((line) => JSON.parse(line));
      assert.deepEqual(parseStep.details, { textRemoved: true });
      assert.equal(parseStep.error.message, "Unexpected token, … is not valid JSON");
      assert.deepEqual(draftStep.diagnostics, [{ severity: "warning", code: "dropped_unit", candidateIndex: 0 }]);
      assert.deepEqual(draftStep.counts, { droppedUnits: 1 });
      assert.deepEqual(draftStep.details, {
        reason: "deferred_for_commit",
        extractionOutcome: { droppedCandidates: [{ index: 0, reason: "malformed" }] },
        textRemoved: true,
      });
      assert.deepEqual(compileStep.details, { mutationKinds: { create_note: 1 }, textRemoved: true });
      assert.equal(backgroundStep.error.code, "ltm_model_output_unusable");
      const retainedShared = await storage.getNote("world_retract_shared");
      assert.equal(retainedShared?.sections.facts.text, "Shared durable fact.\n\nB-only durable fact.");
      assert.deepEqual(retainedShared?.sections.facts.evidence, [`source_note:${retractSourceB.id}`]);
      assert.deepEqual(retainedShared?.links, [{ target: retractSourceB.id, relation: "extracted_from" }]);
      assert.equal((await storage.getNote("rel_retract_fallback"))?.sections.state.text, "Latest A state.");
      assert.equal((await storage.getNote("world_retract_manual"))?.sections.facts.text, "Manually preserved fact.");
      assert.equal((await storage.getNote("world_retract_manual"))?.sections.facts.evidence, undefined);
      assert.deepEqual((await storage.getNote("world_retract_manual"))?.links, []);

      const excludedSource = await storage.createNote({
        ...noteInput,
        id: "source_retract_excluded",
        title: "Excluded source",
        type: "source",
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "excluded" },
        sections: { source: { text: "Excluded source evidence.", updatedAt: timestamp } },
      });
      const excludedChild = await storage.projectNote("world_retract_excluded", "world", () => ({
        ...noteInput,
        id: "world_retract_excluded",
        title: "Excluded child",
        status: "active",
        links: [{ target: excludedSource.id, relation: "extracted_from" }],
        sections: {
          facts: renderSectionContributions(
            [
              {
                owner: "source" as const,
                sourceNoteId: excludedSource.id,
                sourceHash: sourceHashForLtmSourceNote(excludedSource),
                text: "Excluded content survives source deletion.",
                updatedAt: timestamp,
                evidence: [`source_note:${excludedSource.id}`],
              },
            ],
            true,
          )!,
        },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 1,
      }));
      const excludedDelete = await storage.deleteNotesPermanently([excludedSource.id], {
        retractExtracted: true,
        excludedNoteIds: [excludedChild.note!.id],
        lineageSourceNoteId: excludedSource.id,
        expectedLineageNoteIds: [excludedSource.id, excludedChild.note!.id],
      });
      assert.deepEqual(excludedDelete.deletedIds, [excludedSource.id]);
      assert.equal(await storage.getNote(excludedSource.id), null);
      const detachedChild = await storage.getNote(excludedChild.note!.id);
      assert.equal(detachedChild?.sections.facts.text, "Excluded content survives source deletion.");
      assert.deepEqual(detachedChild?.sections.facts.contributions, [
        {
          owner: "manual",
          text: "Excluded content survives source deletion.",
          updatedAt: timestamp,
          evidence: [],
        },
      ]);
      assert.equal(detachedChild?.sections.facts.evidence, undefined);
      assert.deepEqual(detachedChild?.links, []);
      const deletionEvents = (await readFile(getLongTermMemoryDirectories(root).eventLog, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .filter((event) => event.target === excludedChild.note!.id);
      assert.deepEqual(deletionEvents.at(-1)?.payload.detachedFrom, [excludedSource.id]);
      assert.equal(
        deletionEvents.at(-1)?.payload.note.sections.facts.text,
        "Excluded content survives source deletion.",
        "the memory as it is after the delete stays in its history",
      );
      assert.deepEqual(
        deletionEvents.slice(0, -1).map((event) => event.payload),
        [{ textRemoved: true }],
        "what the memory had from the deleted source does not",
      );

      const deletionTarget = await storage.createNote({
        ...noteInput,
        id: "world_detail_deletion",
        title: "Detail deletion target",
        sections: {
          facts: { text: "A removable fact.", updatedAt: timestamp },
          history: { text: "A retained history.", updatedAt: timestamp },
        },
      });
      const deletionDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: deletionTarget.scope,
        modes: deletionTarget.modes,
        response: {
          summary: "Update the removable fact.",
          mutations: [
            {
              id: randomUUID(),
              kind: "update_section",
              risk: "low",
              confidence: 0.9,
              summary: "Update the removable fact.",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: deletionTarget.id,
              sectionKey: "facts",
              section: { text: "A pending fact update.", updatedAt: timestamp },
            },
          ],
        },
      });
      const deletedDetail = await storage.updateNote(deletionTarget.id, {
        sections: deletionTarget.sections,
        removedSectionKeys: ["facts"],
      });
      assert.deepEqual(Object.keys(deletedDetail.sections), ["history"]);

      const partialSectionUpdate = await storage.createNote({
        ...noteInput,
        id: "world_partial_section_update",
        title: "Partial section update target",
        sections: {
          facts: { text: "An old fact.", updatedAt: timestamp },
          history: { text: "A retained history.", updatedAt: timestamp },
        },
      });
      const updatedPartialSection = await storage.updateNote(partialSectionUpdate.id, {
        sections: { facts: { text: "A new fact.", updatedAt: timestamp } },
      });
      assert.deepEqual(Object.keys(updatedPartialSection.sections), ["facts", "history"]);
      assert.equal(updatedPartialSection.sections.history.text, "A retained history.");

      const partialSourceUpdate = await storage.createNote({
        ...noteInput,
        id: "source_partial_section_update",
        type: "source",
        title: "Partial source update target",
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "partial" },
        sections: {
          source: { text: "Source text.", updatedAt: timestamp },
          metadata: { text: "Retained metadata.", updatedAt: timestamp },
        },
      });
      const updatedPartialSource = await storage.updateNote(partialSourceUpdate.id, {
        sections: { source: { text: "Refreshed source text.", updatedAt: timestamp } },
      });
      assert.deepEqual(Object.keys(updatedPartialSource.sections), ["source", "metadata"]);
      assert.equal(updatedPartialSource.sections.metadata.text, "Retained metadata.");
      const invalidatedDraft = await draftStore.getDraft(deletionDraft.id);
      assert.equal(invalidatedDraft?.status, "invalidated");
      assert.match(invalidatedDraft?.invalidationReason ?? "", /targeted detail was removed/);
      const invalidatedReview = await projectLongTermMemoryDraftReview({
        root,
        includeInvalidated: true,
      });
      assert.equal(
        invalidatedReview.sources.some((source) =>
          source.drafts.some(
            (draft) =>
              draft.draft.id === deletionDraft.id &&
              draft.freshness === "invalidated" &&
              draft.blockReasons.some((reason) => reason.code === "draft_invalidated"),
          ),
        ),
        true,
        "invalidated proposals must remain visible with their explicit blocking reason",
      );
      assert.equal(invalidatedReview.counts.mutations, 0, "invalidated drafts must not contribute pending mutations");
      for (const [patch, expectedCode] of [
        [{ removedSectionKeys: ["history"] }, "ltm_last_section"],
        [{ sections: {} }, "ltm_empty_sections"],
      ] as const) {
        await assert.rejects(storage.updateNote(deletionTarget.id, patch), (error: any) => error.code === expectedCode);
      }
      assert.deepEqual(Object.keys((await storage.getNote(deletionTarget.id))!.sections), ["history"]);

      const permanentlyDeletedTarget = await storage.createNote({
        ...noteInput,
        id: "world_permanent_delete_draft_target",
        title: "Permanently deleted draft target",
        sections: { facts: { text: "This target will be deleted.", updatedAt: timestamp } },
      });
      const permanentlyDeletedDraft = await draftStore.createDraft({
        source: { sourceNoteId: canonicalSourceId, chatId: "chat-a" },
        scope: permanentlyDeletedTarget.scope,
        modes: permanentlyDeletedTarget.modes,
        response: {
          summary: "Update a target that is deleted.",
          mutations: [
            {
              id: randomUUID(),
              kind: "update_section",
              risk: "low",
              confidence: 0.9,
              summary: "Update the deleted target.",
              evidence: [`source_note:${canonicalSourceId}`],
              noteId: permanentlyDeletedTarget.id,
              sectionKey: "facts",
              section: { text: "This update must be blocked.", updatedAt: timestamp },
            },
          ],
        },
      });
      // #1443: nothing reads usage counters, so a permanent delete leaves usage.json alone. The delete's
      // own retention run is throttled by the earlier real-clock runs, so it can't clear the counter.
      const deleteUsage = JSON.stringify({
        version: 2,
        chats: {
          "chat-a": {
            chunks: {
              [`${permanentlyDeletedTarget.id}:facts`]: usageCounter(permanentlyDeletedTarget.id, timestamp),
            },
          },
        },
      });
      await writeFixture(usagePath, deleteUsage);
      await storage.deleteNotesPermanently([permanentlyDeletedTarget.id]);
      assert.equal(await storage.getNote(permanentlyDeletedTarget.id), null);
      assert.equal(await readFile(usagePath, "utf8"), deleteUsage, "permanent delete must not rewrite usage.json");
      await rm(usagePath, { force: true });
      const permanentlyDeletedReview = await projectLongTermMemoryDraftReview({
        root,
        includeInvalidated: true,
      });
      const permanentlyDeletedReviewDraft = permanentlyDeletedReview.sources
        .flatMap((source) => source.drafts)
        .find((item) => item.draft.id === permanentlyDeletedDraft.id);
      assert.equal(permanentlyDeletedReviewDraft?.draft.status, "invalidated");
      assert.equal(permanentlyDeletedReviewDraft?.freshness, "invalidated");
      assert.equal(
        permanentlyDeletedReviewDraft?.blockReasons.some((reason) => reason.code === "draft_invalidated"),
        true,
        "permanently deleted targets must retain an explicit blocking reason",
      );

      const snapshotRoot = join(dataDir, "vault-snapshot");
      const snapshotStorage = new LongTermMemoryStorage(snapshotRoot);
      await snapshotStorage.createNote({ ...noteInput, id: "world_snapshot_b", title: "Snapshot B" });
      await snapshotStorage.createNote({ ...noteInput, id: "world_snapshot_a", title: "Snapshot A" });
      const firstRead = await snapshotStorage.listNotes();
      assert.deepEqual(
        firstRead.map((note) => note.id),
        ["world_snapshot_a", "world_snapshot_b"],
        "vault reads must keep id ordering",
      );
      const secondRead = await new LongTermMemoryStorage(snapshotRoot).listNotes();
      assert.deepEqual(
        secondRead.map((note) => note.id),
        firstRead.map((note) => note.id),
        "opening the vault again must reuse one parsed snapshot",
      );
      firstRead[0]!.sections.facts!.text = "Caller mutation must not alter the cached scan.";
      assert.equal(
        (await snapshotStorage.listNotes())[0]!.sections.facts!.text,
        noteInput.sections.facts.text,
        "listNotes must isolate cached notes from caller mutations",
      );
      const paged = await new LongTermMemoryStorage(snapshotRoot).listNotes({ offset: 1, limit: 1 });
      assert.deepEqual(
        paged.map((note) => note.id),
        ["world_snapshot_b"],
        "offset and limit must keep matching the full vault snapshot",
      );
      assert.equal(paged[0]?.id, firstRead[1]?.id);
      assert.equal(
        (await snapshotStorage.listNotes({ type: "source" })).length,
        0,
        "type filters must keep narrowing the shared snapshot",
      );
      assert.equal((await snapshotStorage.listNotes())[0]?.id, firstRead[0]?.id);
      await snapshotStorage.updateNote("world_snapshot_b", { title: "Snapshot B updated" });
      const afterUpdate = await new LongTermMemoryStorage(snapshotRoot).listNotes();
      assert.equal(afterUpdate.find((note) => note.id === "world_snapshot_b")?.title, "Snapshot B updated");
      await snapshotStorage.cleanup();
      await new LongTermMemoryStorage(snapshotRoot).cleanup();

      const countRoot = join(dataDir, "vault-snapshot-count");
      let snapshotLoads = 0;
      const loadSnapshot = () => {
        snapshotLoads++;
        return Promise.resolve({ notes: [], errors: [] });
      };
      await readLtmVaultSnapshot(countRoot, loadSnapshot);
      await readLtmVaultSnapshot(countRoot, loadSnapshot);
      assert.equal(snapshotLoads, 1, "concurrent snapshot consumers must share one scan");
      invalidateLtmVaultSnapshot(countRoot);
      await readLtmVaultSnapshot(countRoot, loadSnapshot);
      assert.equal(snapshotLoads, 2, "snapshot invalidation must permit a fresh scan");

      // A source batch keeps one committed-note listing and re-reads only the notes later writes
      // touched, so every vault write must report the root-relative paths it wrote, or undefined when it
      // names none, and nothing once the watcher stops.
      const watchRoot = join(dataDir, "vault-write-watch");
      const watchStorage = new LongTermMemoryStorage(watchRoot);
      await watchStorage.initializeLtmStore();
      const reportedWrites: (readonly string[] | undefined)[] = [];
      const stopWatching = watchLtmVaultWrites(watchRoot, (paths: readonly string[] | undefined) =>
        reportedWrites.push(paths),
      );
      const reportedBy = async (operation: () => Promise<unknown>) => {
        const start = reportedWrites.length;
        await operation();
        return reportedWrites.slice(start);
      };
      const watchedPath = "vault/world/world_watch_a.json";
      for (const [name, operation] of [
        ["create", () => watchStorage.createNote({ ...noteInput, id: "world_watch_a", title: "Watch A" })],
        ["update", () => watchStorage.updateNote("world_watch_a", { title: "Watch A updated" })],
        ["delete", () => watchStorage.deleteNotesPermanently(["world_watch_a"])],
      ] as const) {
        const reports = await reportedBy(operation);
        assert.ok(
          reports.some((paths) => paths?.includes(watchedPath)),
          `${name} must report the note's root-relative path: ${JSON.stringify(reports)}`,
        );
        assert.ok(
          reports.every((paths) => paths?.every((path) => !path.startsWith("/") && !path.includes(".."))),
          `${name} must report only root-relative paths: ${JSON.stringify(reports)}`,
        );
      }
      assert.ok(
        (await reportedBy(() => watchStorage.cleanup())).includes(undefined),
        "a vault write that names no files must report undefined",
      );
      stopWatching();
      assert.deepEqual(
        await reportedBy(() => watchStorage.createNote({ ...noteInput, id: "world_watch_b", title: "Watch B" })),
        [],
        "a stopped watcher must not hear later writes",
      );
      const laterWrites: (readonly string[] | undefined)[] = [];
      const stopLaterWatcher = watchLtmVaultWrites(watchRoot, (paths: readonly string[] | undefined) =>
        laterWrites.push(paths),
      );
      stopWatching();
      await watchStorage.updateNote("world_watch_b", { title: "Watch B updated" });
      assert.ok(laterWrites.length > 0, "stopping a watcher again must not remove another watcher on the same root");
      stopLaterWatcher();
      await watchStorage.cleanup();

      const isolationRoot = join(dataDir, "vault-error-isolation");
      const isolationStorage = new LongTermMemoryStorage(isolationRoot);
      await isolationStorage.createNote({ ...noteInput, id: "world_isolation_ok", title: "Healthy world" });
      const isolationDirs = getLongTermMemoryDirectories(isolationRoot);
      await writeFixture(
        join(isolationDirs.vault, "sources", "source_isolation_ok.json"),
        `${JSON.stringify({
          id: "source_isolation_ok",
          title: "Healthy source",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: [],
          keywords: [],
          links: [],
          provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "summary-isolation" },
          sections: { source: { text: "Healthy source.", updatedAt: timestamp } },
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        })}\n`,
      );
      await writeFixture(join(isolationDirs.vault, "world", "world_isolation_malformed.json"), "{not-json\n");
      assert.deepEqual(
        (await isolationStorage.listNotes({ type: "source" })).map((note) => note.id),
        ["source_isolation_ok"],
        "a typed read must not fail on malformed notes in unrelated vault folders",
      );
      await assert.rejects(isolationStorage.listNotes(), /JSON/u, "a full read must still surface malformed notes");
      const besideMalformed = await isolationStorage.bulkMutateNotes({
        noteIds: ["world_isolation_ok"],
        status: "resolved",
      });
      assert.deepEqual(
        [besideMalformed.status, besideMalformed.updatedNoteIds],
        ["complete", ["world_isolation_ok"]],
        "a damaged note does not block a change to the others",
      );
      await rm(join(isolationDirs.vault, "world", "world_isolation_malformed.json"));
      assert.deepEqual(
        (await isolationStorage.listNotes()).map((note) => note.id),
        ["source_isolation_ok", "world_isolation_ok"],
        "a tolerated vault failure must not be memoized past its cause",
      );
      // A folder with no notes is simply missing from the package's folder; a folder that cannot be listed fails.
      const listIsolationFiles = testRuntime.files.list;
      testRuntime.files.list = async (prefix?: string) => {
        if (prefix?.endsWith("/vault/world/")) throw new Error("world folder unreadable");
        return listIsolationFiles(prefix);
      };
      try {
        invalidateLtmVaultSnapshot(isolationRoot);
        assert.deepEqual(
          (await isolationStorage.listNotes({ type: "source" })).map((note) => note.id),
          ["source_isolation_ok"],
          "typed reads must tolerate unrelated folder enumeration failures",
        );
        await assert.rejects(
          isolationStorage.listNotes(),
          /world folder unreadable/u,
          "full reads must report folder enumeration failures",
        );
      } finally {
        testRuntime.files.list = listIsolationFiles;
      }
      invalidateLtmVaultSnapshot(isolationRoot);
      await isolationStorage.cleanup();

      const misplacedRoot = join(dataDir, "vault-misplaced-isolation");
      const misplacedStorage = new LongTermMemoryStorage(misplacedRoot);
      await misplacedStorage.createNote({ ...noteInput, id: "world_misplaced", title: "Misplaced world" });
      await moveFixture(
        notePathForId("world_misplaced", "world", misplacedRoot),
        join(getLongTermMemoryDirectories(misplacedRoot).vault, "threads", "world_misplaced.json"),
      );
      assert.equal(
        (await misplacedStorage.listNotes({ type: "world" })).length,
        0,
        "a typed read must not fail on misplaced notes in other vault folders",
      );
      await assert.rejects(
        misplacedStorage.listNotes({ type: "thread" }),
        /is stored in threads/u,
        "a typed read must still fail on a misplaced note in its own folder",
      );
      await assert.rejects(
        misplacedStorage.listNotes(),
        /is stored in threads/u,
        "a full read must still fail on misplaced notes",
      );
      await misplacedStorage.cleanup();

      const summaryRoot = join(dataDir, "vault-summary-tolerance");
      const summaryDirs = getLongTermMemoryDirectories(summaryRoot);
      await mkdir(join(summaryDirs.vault, "sources"), { recursive: true });
      await writeFixture(
        join(summaryDirs.vault, "sources", "source_summary_ok.json"),
        `${JSON.stringify({
          id: "source_summary_ok",
          title: "Healthy source",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: [],
          keywords: [],
          links: [],
          provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "summary-tolerance" },
          sections: { source: { text: "Healthy source.", updatedAt: timestamp } },
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        })}\n`,
      );
      await writeFixture(
        join(summaryDirs.vault, "sources", "source_summary_legacy.json"),
        `${JSON.stringify({
          id: "source_summary_legacy",
          title: "Legacy source without provenance",
          type: "source",
          status: "active",
          modes: ["roleplay"],
          scope: {},
          tags: [],
          keywords: [],
          links: [],
          sections: { source: { text: "Legacy source.", updatedAt: timestamp } },
          createdAt: timestamp,
          updatedAt: timestamp,
          version: 1,
        })}\n`,
      );
      const summaryRuntime = await activateLongTermMemoryStorage(summaryRoot);
      assert.equal(
        (await readLtmNoteSummary(summaryRoot)).total,
        1,
        "a malformed vault note must be skipped instead of aborting the note-summary rebuild and activation",
      );
      await assert.rejects(
        summaryRuntime.storage.listNotes({ type: "source" }),
        /Source notes must store import provenance/u,
        "typed reads must still surface the malformed note the summary skipped",
      );
      const summaryPath = join(summaryDirs.indexes, "note-summary.json");
      const unreadableSource = join(summaryDirs.vault, "sources", "source_summary_ok.json");
      await rm(summaryPath, { force: true });
      await chmod(unreadableSource, 0o000);
      try {
        await assert.rejects(
          () => rebuildLtmNoteSummary(summaryRoot),
          /EACCES|permission/i,
          "an unreadable vault note must reject the summary rebuild instead of caching an undercount",
        );
      } finally {
        await chmod(unreadableSource, 0o600);
      }
      await assert.rejects(stat(summaryPath), { code: "ENOENT" }, "a failed rebuild must not cache a partial summary");
      await summaryRuntime.cleanup();

      const raceRoot = join(dataDir, "vault-snapshot-race");
      {
        let rejectStale!: (error: Error) => void;
        const staleLoad = new Promise<never>((_, reject) => {
          rejectStale = reject;
        });
        const stalePending = readLtmVaultSnapshot(raceRoot, () => staleLoad);
        invalidateLtmVaultSnapshot(raceRoot);
        let resolveFresh!: (scan: any) => void;
        const freshLoad = new Promise<any>((resolve) => {
          resolveFresh = resolve;
        });
        const freshPending = readLtmVaultSnapshot(raceRoot, () => freshLoad);
        assert.notEqual(freshPending, stalePending, "invalidation must start a new scan");
        rejectStale(new Error("stale vault scan failed"));
        await assert.rejects(stalePending, /stale vault scan failed/u);
        let reloads = 0;
        const joined = readLtmVaultSnapshot(raceRoot, () => {
          reloads += 1;
          return Promise.resolve({ notes: [], errors: [] });
        });
        assert.equal(joined, freshPending, "a stale rejection must not evict the newer snapshot entry");
        assert.equal(reloads, 0, "the newer pending scan must stay shared");
        resolveFresh({ notes: [], errors: [] });
        assert.deepEqual(await joined, { notes: [], errors: [] });
      }

      const activityRoot = join(dataDir, "activity-index");
      const activityDirectories = getLongTermMemoryDirectories(activityRoot);
      await mkdir(activityDirectories.events, { recursive: true });
      const activityEvents = Array.from({ length: 150 }, (_, index) => ({
        id: randomUUID(),
        ts: new Date(Date.parse(timestamp) + index).toISOString(),
        type: "world.updated",
        target: "world_activity_target",
        payload: { index },
      }));
      await writeFixture(
        activityDirectories.eventLog,
        activityEvents.map((event) => JSON.stringify(event)).join("\n") + "\n",
      );
      await rebuildLtmActivityIndex(activityRoot);
      const recentActivity = await readLtmActivityEvents(activityRoot, "world_activity_target", 101);
      assert.deepEqual(
        recentActivity.map((event) => event.payload.index),
        Array.from({ length: 100 }, (_, index) => 149 - index),
        "activity index must retain the newest events in newest-first order",
      );
      await rm(activityDirectories.eventLog, { force: true });
      assert.equal(
        (await readLtmActivityEvents(activityRoot, "world_activity_target", 1))[0]?.payload.index,
        149,
        "activity reads must not depend on rescanning the full event log",
      );

      // Deleting a memory for good takes its text out of its history, and nothing else.
      const historyRoot = join(dataDir, "deleted-history");
      const historyStorage = new LongTermMemoryStorage(historyRoot);
      const historyLog = getLongTermMemoryDirectories(historyRoot).eventLog;
      const historyNote = (id: string, text: string) => ({
        ...noteInput,
        id,
        title: text,
        sections: { facts: { text, updatedAt: timestamp } },
      });
      const historyLines = async (path = historyLog) => (await readFile(path, "utf8")).split("\n");
      await historyStorage.createNote(historyNote("world_history_kept", "Kept words"));
      // Two memories that go: one was renamed and its old id used again, one took the old id of a memory that stays.
      await historyStorage.createNote(historyNote("world_history_first", "Gone words before the rename"));
      await historyStorage.updateNote("world_history_first", { title: "Gone words in an edit" });
      await historyStorage.renameNoteId("world_history_first", "world_history_gone");
      await historyStorage.createNote(historyNote("world_history_first", "Kept words under a used id"));
      await historyStorage.createNote(historyNote("world_history_moved", "Kept words before a move"));
      await historyStorage.renameNoteId("world_history_moved", "world_history_moved_on");
      await historyStorage.createNote(historyNote("world_history_moved", "Gone words under a used id"));
      // One took the id of a memory that stays, which had moved to another id before.
      await historyStorage.createNote(historyNote("world_history_taken", "Kept words before the id was taken"));
      await historyStorage.renameNoteId("world_history_taken", "world_history_taken_on");
      await historyStorage.createNote(historyNote("world_history_taker", "Gone words of the taker"));
      await historyStorage.renameNoteId("world_history_taker", "world_history_taken");
      const historyBefore = await historyLines();
      const historyGone = ["world_history_gone", "world_history_moved", "world_history_taken"];
      const { write: writeHistory, append: appendHistory } = testRuntime.files;
      const refuseHistoryWrites = (refused: string) => {
        testRuntime.files.write = async (path, data) => {
          if (path.startsWith(refused)) throw new Error("read-only file");
          return writeHistory(path, data);
        };
        return () => (testRuntime.files.write = writeHistory);
      };
      // The delete stands when the history cannot be rewritten, and the next clean-up finishes it.
      const allowHistoryWrites = refuseHistoryWrites(historyLog);
      const historyWarnings = warnings.length;
      assert.deepEqual((await historyStorage.deleteNotesPermanently(historyGone)).deletedIds.sort(), historyGone);
      allowHistoryWrites();
      assert.equal(warnings.length, historyWarnings + 1);
      assert.deepEqual((await historyLines()).slice(0, historyBefore.length - 1), historyBefore.slice(0, -1));
      await runLongTermMemoryRetention({ root: historyRoot, force: true });
      const historyAfter = await historyLines();
      const changedHistory = historyBefore.flatMap((line, index) =>
        line && line !== historyAfter[index]
          ? [[JSON.parse(line), JSON.parse(historyAfter[index]!)].map(({ payload, ...event }) => ({ event, payload }))]
          : [],
      );
      assert.deepEqual(
        changedHistory.map(([, after]) => [after!.event.type, after!.event.target, after!.payload]),
        [
          ["world.created", "world_history_first", { textRemoved: true }],
          ["world.updated", "world_history_first", { textRemoved: true }],
          ["world.renamed", "world_history_gone", { previousNoteId: "world_history_first", textRemoved: true }],
          ["world.created", "world_history_moved", { textRemoved: true }],
          ["world.created", "world_history_taker", { textRemoved: true }],
          ["world.renamed", "world_history_taken", { previousNoteId: "world_history_taker", textRemoved: true }],
        ],
      );
      for (const [before, after] of changedHistory) assert.deepEqual(after!.event, before!.event);
      assert.deepEqual(
        historyAfter.slice(historyBefore.length - 1, -1).map((line) => JSON.parse(line).payload),
        historyGone.map(() => ({ detachedNoteIds: [] })),
        "the delete itself records no text",
      );
      const historyIndex = getLongTermMemoryDirectories(historyRoot).activityIndex;
      for (const [id, types] of [
        ["world_history_gone", ["world.deleted", "world.renamed"]],
        ["world_history_first", ["world.created", "world.updated", "world.created"]],
        ["world_history_moved", ["world.deleted", "world.created", "world.created"]],
      ] as const) {
        assert.deepEqual(
          (await readLtmActivityEvents(historyRoot, id, 100)).map((event) => event.type),
          types,
          "Memories still lists what happened and when",
        );
        assert.equal((await readFile(join(historyIndex, `${id}.json`), "utf8")).includes("Gone words"), false);
      }

      // A run that stops between the log and the index leaves no text in the index either.
      await historyStorage.createNote(historyNote("world_history_index", "Gone words in the index"));
      const historyIndexFile = join(historyIndex, "world_history_index.json");
      testRuntime.files.write = async (path, data) => {
        await writeHistory(path, data);
        if (path === historyLog) refuseHistoryWrites(historyIndexFile);
      };
      await historyStorage.deleteNotesPermanently(["world_history_index"]);
      testRuntime.files.write = writeHistory;
      assert.equal((await readFile(historyLog, "utf8")).includes("Gone words"), false);
      assert.equal((await readFile(historyIndexFile, "utf8")).includes("Gone words"), true);
      await runLongTermMemoryRetention({ root: historyRoot, force: true });
      assert.equal((await readFile(historyIndexFile, "utf8")).includes("Gone words"), false);

      // An append that stops halfway does not hide a delete from the clean-up, in this run or after a restart.
      const tearHistoryAppend = async (run: () => Promise<unknown>) => {
        testRuntime.files.append = async (path, data) => {
          if (path !== historyLog) return appendHistory(path, data);
          await appendHistory(path, String(data).slice(0, -20));
          throw new Error("disk full");
        };
        await run();
        testRuntime.files.append = appendHistory;
      };
      await tearHistoryAppend(() =>
        historyStorage.createNote(historyNote("world_history_torn", "Gone words in a torn line")),
      );
      await historyStorage.updateNote("world_history_torn", { title: "Gone words after a torn line" });
      // The next change writes the whole event again, before its own.
      assert.deepEqual(
        (await historyLines())
          .slice(0, -1)
          .map((line) => JSON.parse(line))
          .filter((event) => event.target === "world_history_torn")
          .map((event) => [event.type, event.payload.note.title]),
        [
          ["world.created", "Gone words in a torn line"],
          ["world.updated", "Gone words after a torn line"],
        ],
      );
      await tearHistoryAppend(() => historyStorage.deleteNotesPermanently(["world_history_torn"]));
      await recoverLtmMutations(historyRoot);
      await runLongTermMemoryRetention({ root: historyRoot, force: true });
      for (const line of (await historyLines()).slice(0, -1)) JSON.parse(line);
      assert.equal((await readFile(historyLog, "utf8")).includes("Gone words"), false);
      assert.equal(await historyStorage.getNote("world_history_torn"), null);

      // Finishing a change that stopped halfway never undoes the changes after it, and the history keeps their order.
      const orderRoot = join(dataDir, "unfinished-changes");
      const orderStorage = new LongTermMemoryStorage(orderRoot);
      const orderDirs = getLongTermMemoryDirectories(orderRoot);
      const refuseOrderHistory = async (run: () => Promise<unknown>) => {
        const allow = refuseHistoryWrites(orderDirs.eventLog);
        testRuntime.files.append = async (path, data) => {
          if (path === orderDirs.eventLog) throw new Error("disk full");
          return appendHistory(path, data);
        };
        await run();
        testRuntime.files.append = appendHistory;
        allow();
      };
      const orderHistory = async (id: string) =>
        (await historyLines(orderDirs.eventLog)).flatMap((line) => {
          const event = line ? JSON.parse(line) : null;
          return event?.target === id ? [event.payload.note?.title ?? event.type] : [];
        });
      // The history of these saves could not be written. Later one is deleted, one edited, and one edited while the
      // history still refuses.
      const orderIds = ["world_order_deleted", "world_order_edited", "world_order_refused"];
      await refuseOrderHistory(async () => {
        for (const id of orderIds) await orderStorage.createNote(historyNote(id, `Gone words of ${id}`));
        await orderStorage.updateNote("world_order_refused", { title: "Second title" });
      });
      assert.equal((await readdir(orderDirs.transactions)).length, 4);
      await orderStorage.deleteNotesPermanently(["world_order_deleted"]);
      await orderStorage.updateNote("world_order_edited", { title: "Second title" });
      await refuseOrderHistory(() => orderStorage.updateNote("world_order_refused", { title: "Third title" }));
      // A suggestion in Review is saved with a memory, and dismissed on its own.
      const orderDraftPath = join(orderDirs.drafts, "order-draft.json");
      await refuseOrderHistory(() =>
        commitLtmMutation(orderRoot, {
          files: [{ path: orderDraftPath, before: null, after: { kept: true } }],
          events: [
            { id: randomUUID(), ts: timestamp, type: "world.updated", target: "world_order_edited", payload: {} },
          ],
        }),
      );
      await rm(orderDraftPath);
      await orderStorage.cleanup();
      assert.equal(await orderStorage.getNote("world_order_deleted"), null, "a deleted memory stays deleted");
      assert.equal((await orderStorage.getNote("world_order_edited"))?.title, "Second title");
      assert.equal((await orderStorage.getNote("world_order_refused"))?.title, "Third title");
      await assert.rejects(stat(orderDraftPath), { code: "ENOENT" });
      assert.equal((await readLtmNoteSummary(orderRoot)).total, 2);
      assert.deepEqual(await readdir(orderDirs.transactions).catch(() => []), []);
      assert.deepEqual(await orderHistory("world_order_deleted"), ["world.created", "world.deleted"]);
      assert.deepEqual(await orderHistory("world_order_refused"), [
        "Gone words of world_order_refused",
        "Second title",
        "Third title",
      ]);
      const orderRecent = await readLtmActivityEvents(orderRoot, "world_order_refused", 100);
      assert.deepEqual(
        orderRecent.map((event) => (event.payload.note as { title: string }).title),
        ["Third title", "Second title", "Gone words of world_order_refused"],
      );
      assert.equal((await readFile(orderDirs.eventLog, "utf8")).includes("Gone words of world_order_deleted"), false);

      // A change that never reached its file has nothing to undo, so one locked file does not stop other changes.
      const orderPath = (id: string) => notePathForId(id, "world", orderRoot);
      const allowOrderWrites = refuseHistoryWrites(orderPath("world_order_edited"));
      await assert.rejects(orderStorage.updateNote("world_order_edited", { title: "Failed title" }), /read-only file/);
      await orderStorage.createNote(historyNote("world_order_next", "Gone words of the next memory"));
      allowOrderWrites();
      assert.deepEqual(await readdir(orderDirs.transactions).catch(() => []), []);

      // The disk fills up right after `path` is written, so the change fails and cannot be undone yet.
      const fillDiskAfter = async (path: string, run: () => Promise<unknown>) => {
        let full = false;
        testRuntime.files.write = async (target, data) => {
          if (full) throw new Error("disk full");
          await writeHistory(target, data);
          // The background index rebuild may be halfway through a write: when that ends, the disk stays full.
          if (target === path) full = true;
        };
        await assert.rejects(run(), /disk full/);
        await assert.rejects(orderStorage.createNote(historyNote("world_order_full", "Full")), /disk full/);
        testRuntime.files.write = writeHistory;
      };
      // It is undone before the next change, which says so, because that one was made from what the failed one left.
      await fillDiskAfter(orderPath("world_order_renamed"), () =>
        orderStorage.renameNoteId("world_order_next", "world_order_renamed"),
      );
      assert.equal(await orderStorage.getNote("world_order_next"), null);
      await assert.rejects(orderStorage.deleteNotesPermanently(["world_order_renamed"]), /has just been undone/);
      assert.equal(await orderStorage.getNote("world_order_renamed"), null);
      await orderStorage.deleteNotesPermanently(["world_order_next"]);
      await fillDiskAfter(orderPath("world_order_edited"), () =>
        orderStorage.updateNote("world_order_edited", { title: "Failed title" }),
      );
      await assert.rejects(orderStorage.updateNote("world_order_edited", { tags: ["later"] }), /has just been undone/);
      await orderStorage.updateNote("world_order_edited", { tags: ["later"] });
      // What was saved on its own since then stays.
      await fillDiskAfter(orderDraftPath, () =>
        commitLtmMutation(orderRoot, { files: [{ path: orderDraftPath, before: { step: 1 }, after: { step: 2 } }] }),
      );
      await writeFixture(orderDraftPath, JSON.stringify({ step: 3 }));
      await orderStorage.updateNote("world_order_edited", { title: "Later title" });
      assert.deepEqual(JSON.parse(await readFile(orderDraftPath, "utf8")), { step: 3 });
      await rm(orderDraftPath);
      await orderStorage.cleanup();
      assert.equal(await orderStorage.getNote("world_order_next"), null, "a deleted memory stays deleted");
      const orderEdited = await orderStorage.getNote("world_order_edited");
      assert.deepEqual([orderEdited?.title, orderEdited?.tags], ["Later title", ["later"]]);
      assert.equal((await readFile(orderDirs.eventLog, "utf8")).includes("Gone words of the next memory"), false);

      // Versions before this one left journals behind while later changes went on: a failed edit and a saved one under
      // the text that is there now, and the first save of a memory whose delete is already in the history.
      const orderJournal = (createdAt: string, status: string, before: unknown, after: unknown, events: unknown[]) => {
        const id = randomUUID();
        return writeFixture(
          join(orderDirs.transactions, `${id}.json`),
          JSON.stringify({
            version: 1,
            id,
            createdAt,
            status,
            files: [{ path: `vault/world/${((after ?? before) as { id: string }).id}.json`, before, after }],
            events,
          }),
        );
      };
      const orderMinute = (minute: number) => new Date(Date.parse(timestamp) + minute * 60_000).toISOString();
      const orderFailed = { ...orderEdited!, title: "Failed title" };
      const orderLogged = orderRecent.slice(0, 1);
      await orderJournal(timestamp, "committing", { ...orderEdited!, title: "Oldest title" }, orderFailed, []);
      await orderJournal(orderMinute(1), "committed", orderFailed, orderEdited, orderLogged);
      const orderGone = { ...orderEdited!, id: "world_order_next", title: "Gone words of an older version" };
      const orderCreated = (await historyLines(orderDirs.eventLog))
        .flatMap((line) => (line ? [JSON.parse(line)] : []))
        .find((event) => event.type === "world.created" && event.target === "world_order_next");
      await orderJournal(orderCreated.ts, "committed", null, orderGone, [
        { ...orderCreated, id: randomUUID(), payload: { note: orderGone } },
      ]);
      await orderStorage.cleanup();
      assert.equal((await orderStorage.getNote("world_order_edited"))?.title, "Later title");
      assert.equal(await orderStorage.getNote("world_order_next"), null);
      await runLongTermMemoryRetention({ root: orderRoot, force: true });
      const orderNextTypes = ["world.created", "world.created", "world.deleted"];
      assert.deepEqual(await orderHistory("world_order_next"), orderNextTypes);
      assert.deepEqual(
        (await readLtmActivityEvents(orderRoot, "world_order_next", 100)).map((event) => event.type).reverse(),
        orderNextTypes,
      );
      assert.equal((await readFile(orderDirs.eventLog, "utf8")).includes("Gone words of an older version"), false);
      assert.equal((await orderHistory("world_order_refused")).length, 3, "an event is in the history once");

      // Two failed changes on top of each other, and one that left a file nobody can read.
      const orderTwice = { ...orderFailed, title: "Failed twice" };
      await orderJournal(orderMinute(1), "committing", orderEdited, orderFailed, []);
      await orderJournal(orderMinute(2), "committing", orderFailed, orderTwice, []);
      await writeFixture(orderPath("world_order_edited"), JSON.stringify(orderTwice));
      await orderStorage.cleanup();
      assert.equal((await orderStorage.getNote("world_order_edited"))?.title, "Later title");
      await orderJournal(orderMinute(3), "committing", orderEdited, orderFailed, []);
      await writeFixture(orderPath("world_order_edited"), JSON.stringify(orderFailed).slice(0, -20));
      await orderStorage.cleanup();
      assert.equal((await orderStorage.getNote("world_order_edited"))?.title, "Later title");

      // A repair copies the vault first and puts the copy back when it fails, so the failed change is undone before that.
      const orderFork = ["world_order_fork_one", "world_order_fork_two"];
      for (const id of orderFork) await orderStorage.createNote(historyNote(id, "Shared durable words"));
      const failOrderArchive = () =>
        fillDiskAfter(orderPath("world_order_edited"), () =>
          orderStorage.updateNote("world_order_edited", { status: "archived" }),
        );
      const repairOrderFork = async () => {
        const { candidates } = await previewLtmNoteForkRepair({ noteIds: orderFork }, { root: orderRoot });
        const { noteIds, canonicalNoteId, contentHash } = candidates[0];
        return applyLtmNoteForkRepair({ noteIds, canonicalNoteId, contentHash }, { root: orderRoot });
      };
      for (const repair of [repairOrderFork, () => createLtmIdentityRepairBackup(orderRoot)]) {
        await failOrderArchive();
        await assert.rejects(repair(), /has just been undone/);
        assert.equal((await orderStorage.getNote("world_order_edited"))?.status, "active");
        await repair();
      }

      // The memories are counted again when they were counted before the failed change was undone.
      const { total: orderTotal, byStatus: orderStatuses } = await readLtmNoteSummary(orderRoot);
      await failOrderArchive();
      assert.notDeepEqual((await rebuildLtmNoteSummary(orderRoot)).byStatus, orderStatuses);
      await recoverLtmMutations(orderRoot);
      assert.deepEqual((await readLtmNoteSummary(orderRoot)).byStatus, orderStatuses);

      // The text of a deleted memory goes although its first event has a later date than the delete, because the clock
      // was put back, or although the last event about it is one that this version cannot read.
      const orderClock = historyNote("world_order_clock", "Gone words from a fast clock");
      await orderStorage.createNote(orderClock);
      const orderLog = (await historyLines(orderDirs.eventLog)).slice(0, -1);
      const orderLast = JSON.parse(orderLog.pop()!);
      orderLog.push(JSON.stringify({ ...orderLast, ts: new Date(Date.now() + 3_600_000).toISOString() }), "");
      await writeFixture(orderDirs.eventLog, orderLog.join("\n"));
      await refuseOrderHistory(() => orderStorage.updateNote("world_order_edited", { title: "Last title" }));
      await orderStorage.deleteNotesPermanently(["world_order_clock"]);
      await orderStorage.createNote(historyNote("world_order_newer", "Gone words of a newer version"));
      const orderNewer = JSON.parse((await historyLines(orderDirs.eventLog)).at(-2)!);
      await appendHistory(
        orderDirs.eventLog,
        `${JSON.stringify({ ...orderNewer, id: randomUUID(), type: "world.updated", newer: true })}\n`,
      );
      await refuseOrderHistory(() => orderStorage.deleteNotesPermanently(["world_order_newer"]));
      await recoverLtmMutations(orderRoot);
      await runLongTermMemoryRetention({ root: orderRoot, force: true });
      // The same when the log refused the delete and it is written later, and an older version's failed delete beside
      // the saved retry of it does not bring the memory back.
      await orderStorage.createNote(historyNote("world_order_clock_late", "Gone words from a late fast clock"));
      const lateLog = (await historyLines(orderDirs.eventLog)).slice(0, -1);
      const lateLast = JSON.parse(lateLog.pop()!);
      lateLog.push(JSON.stringify({ ...lateLast, ts: new Date(Date.now() + 3_600_000).toISOString() }), "");
      await writeFixture(orderDirs.eventLog, lateLog.join("\n"));
      await refuseOrderHistory(() => orderStorage.deleteNotesPermanently(["world_order_clock_late"]));
      const orderRetried = { ...orderEdited!, id: "world_order_retried" };
      await orderJournal(orderMinute(4), "committing", orderRetried, null, []);
      await orderJournal(orderMinute(5), "committed", orderRetried, null, []);
      await recoverLtmMutations(orderRoot);
      assert.equal(await orderStorage.getNote("world_order_retried"), null);
      // The retry can have the earlier date, because the clock went back between the two.
      await orderJournal(orderMinute(7), "committing", orderRetried, null, []);
      await orderJournal(orderMinute(6), "committed", orderRetried, null, []);
      await recoverLtmMutations(orderRoot);
      assert.equal(await orderStorage.getNote("world_order_retried"), null);
      // A failed change made after a saved one is still undone.
      const orderSecond = { ...orderRetried, title: "Saved second" };
      await orderJournal(orderMinute(8), "committed", orderRetried, orderSecond, []);
      await orderJournal(orderMinute(9), "committing", orderSecond, null, []);
      await recoverLtmMutations(orderRoot);
      assert.equal((await orderStorage.getNote("world_order_retried"))?.title, "Saved second");
      await orderStorage.deleteNotesPermanently(["world_order_retried"]);
      await runLongTermMemoryRetention({ root: orderRoot, force: true });
      assert.deepEqual(await orderHistory("world_order_clock_late"), ["world.created", "world.deleted"]);
      assert.equal((await readFile(orderDirs.eventLog, "utf8")).includes("Gone words from a late fast clock"), false);
      for (const words of ["Gone words from a fast clock", "Gone words of a newer version"])
        assert.equal((await readFile(orderDirs.eventLog, "utf8")).includes(words), false, words);

      // The number of memories is counted again when a save could not write it.
      const allowOrderSummary = refuseHistoryWrites(join(orderDirs.indexes, "note-summary.json"));
      await orderStorage.createNote(historyNote("world_order_uncounted", "Uncounted"));
      allowOrderSummary();
      assert.equal((await readLtmNoteSummary(orderRoot)).total, orderTotal);
      await orderStorage.updateNote("world_order_uncounted", { title: "Counted" });
      assert.equal((await readLtmNoteSummary(orderRoot)).total, orderTotal + 1);

      // Text that versions before this one left goes too, with what other memories had from a deleted source.
      const olderRoot = join(dataDir, "older-deleted-history");
      const olderLog = getLongTermMemoryDirectories(olderRoot).eventLog;
      const olderEvent = (type: string, target: string, payload: Record<string, unknown>) =>
        JSON.stringify({ id: randomUUID(), ts: new Date().toISOString(), type, target, payload });
      const words = (text: string, extra = {}) => ({ sections: { facts: { text, ...extra } } });
      const fromSource = { links: [{ target: "source_older", relation: "extracted_from" }] };
      const olderLines = [
        "not an event",
        olderEvent("world.updated", "world_older", { note: { ...words("Gone"), ...fromSource }, patch: words("Gone") }),
        olderEvent("world.bulk_updated", "world_older", {
          before: words("Gone", { contributions: [{ owner: "source", sourceNoteId: "source_older", text: "Gone" }] }),
          note: words("Gone"),
          request: { addTags: ["Gone"] },
        }),
        olderEvent("world.updated", "world_other", {
          note: {
            ...words("Kept", { contributions: [{ owner: "manual", text: "Kept" }] }),
            links: [{ target: "source_older", relation: "related_to" }],
          },
        }),
        olderEvent("source.created", "source_older", { note: words("Gone") }),
        olderEvent("source.deleted", "source_older", { note: words("Gone"), detachedNoteIds: ["world_older"] }),
        olderEvent("world.detached", "world_older", {
          note: words("Kept"),
          previousNote: words("Gone"),
          detachedFrom: ["source_older"],
        }),
        olderEvent("source.created", "source_older", { note: words("Kept") }),
        "",
      ];
      await mkdir(getLongTermMemoryDirectories(olderRoot).events, { recursive: true });
      await writeFixture(olderLog, olderLines.join("\n"));
      await rebuildLtmActivityIndex(olderRoot);
      // It follows no limit, so it does not wait with the rest while a newer version's limit is in the settings.
      await writeFixture(
        longTermMemoryRetentionConfigPath(olderRoot),
        JSON.stringify({ version: 1, eventRetentionDays: 99_999 }),
      );
      const allowOlderWrites = refuseHistoryWrites(olderLog);
      await runLongTermMemoryRetention({ root: olderRoot, force: true });
      allowOlderWrites();
      assert.deepEqual(await historyLines(olderLog), olderLines, "a failed run changes nothing");
      assert.equal((await runLongTermMemoryRetention({ root: olderRoot, force: true })).skippedNewerSettings, true);
      const olderAfter = await historyLines(olderLog);
      assert.deepEqual(
        [1, 2, 4, 5, 6].map((index) => JSON.parse(olderAfter[index]!).payload),
        [
          { textRemoved: true },
          { textRemoved: true },
          { textRemoved: true },
          { detachedNoteIds: ["world_older"], textRemoved: true },
          { note: words("Kept"), detachedFrom: ["source_older"], textRemoved: true },
        ],
      );
      for (const index of [0, 3, 7, 8])
        assert.equal(olderAfter[index], olderLines[index], "a line without such text stays byte for byte");
      assert.deepEqual(
        (await readLtmActivityEvents(olderRoot, "world_older", 100)).reverse(),
        [1, 2, 6].map((index) => JSON.parse(olderAfter[index]!)),
      );
      const cleanHistory = refuseHistoryWrites(olderLog);
      const cleanWarnings = warnings.length;
      await runLongTermMemoryRetention({ root: olderRoot, force: true });
      cleanHistory();
      assert.equal(
        warnings.slice(cleanWarnings).some((args) => String(args).includes("change history")),
        false,
        "a clean log is not written again",
      );

      const quarantineRoot = join(dataDir, "maintenance-quarantine-invalidation");
      const quarantineStorage = new LongTermMemoryStorage(quarantineRoot);
      await quarantineStorage.createNote({
        ...noteInput,
        id: "world_quarantine_healthy",
        title: "Healthy world",
      });
      await quarantineStorage.createNote({
        ...noteInput,
        id: "world_quarantine_bad",
        title: "Malformed world",
        sections: { facts: { text: "Quarantined note text.", updatedAt: timestamp } },
      });
      await rebuildLongTermMemoryIndexes({ root: quarantineRoot, embeddingAdapter: null, stopWords: [] });
      await quarantineStorage.listNotes();
      await writeFixture(notePathForId("world_quarantine_bad", "world", quarantineRoot), "{");
      const quarantineRepair = await repairLongTermMemory(["quarantine_malformed_notes"], quarantineRoot);
      assert.equal(quarantineRepair.actions[0]?.count, 1, "official maintenance must quarantine the malformed note");
      await assert.rejects(stat(notePathForId("world_quarantine_bad", "world", quarantineRoot)), { code: "ENOENT" });
      assert.deepEqual(
        (await quarantineStorage.listNotes()).map((note) => note.id),
        ["world_quarantine_healthy"],
        "official quarantine must invalidate the warm snapshot before the next read",
      );
      const quarantineIndex = await loadOrRebuildLongTermMemoryIndexes(quarantineRoot, null, []);
      assert.equal(
        Object.hasOwn(quarantineIndex.metadata.byNoteId, "world_quarantine_bad"),
        false,
        "the recall index must not retain the quarantined note id",
      );
      assert.equal(
        Object.values(quarantineIndex.metadata.chunks).some((chunk) => chunk.text.includes("Quarantined note text.")),
        false,
        "the recall index must not retain the quarantined note text",
      );
      await quarantineStorage.cleanup();

      // Issue #1328: at the rejected-suggestion cap the least recently seen unresolved
      // suggestion makes room; a saved identity decision is never evicted.
      const capRoot = join(dataDir, "rejected-suggestion-cap");
      await new LongTermMemoryStorage(capRoot).initializeLtmStore();
      const capFingerprint = (index: number) => createHash("sha256").update(`cap-${index}`).digest("hex");
      const capSuggestions = (resolved: (index: number) => boolean) =>
        Array.from({ length: 10_000 }, (_, index) => ({
          id: randomUUID(),
          fingerprint: capFingerprint(index),
          source: { sourceNoteId: `source_cap_${index}`, chatId: "chat-a" },
          scope: { chatId: "chat-a" },
          modes: ["roleplay"],
          candidate: { index: 0, reason: "invalid_format", message: "Rejected candidate.", snippet: "candidate" },
          createdAt: timestamp,
          lastSeenAt: new Date(Date.parse(timestamp) + index * 1000).toISOString(),
          ...(resolved(index)
            ? { identityResolution: { choices: [{ name: "Sam", action: "skip" }], resolvedAt: timestamp } }
            : {}),
        }));
      const capDraft = { ...rejectionDraft, source: { sourceNoteId: "source_cap_new", chatId: "chat-a" } } as any;
      await writeFixture(ltmRejectedSuggestionsPath(capRoot), JSON.stringify(capSuggestions((index) => index === 0)));
      assert.equal((await addRejectedSuggestions(capDraft, capRoot)).length, 1);
      const capped = JSON.parse(await readFile(ltmRejectedSuggestionsPath(capRoot), "utf8")) as Array<{
        fingerprint: string;
        source: { sourceNoteId: string };
      }>;
      assert.equal(capped.length, 10_000, "the cap must hold after eviction");
      assert.equal(
        capped.some((item) => item.source.sourceNoteId === "source_cap_new"),
        true,
        "the new suggestion must be stored at the cap",
      );
      assert.equal(
        capped.some((item) => item.fingerprint === capFingerprint(0)),
        true,
        "a saved identity decision must survive eviction even when it is the oldest",
      );
      assert.equal(
        capped.some((item) => item.fingerprint === capFingerprint(1)),
        false,
        "the least recently seen unresolved suggestion must make room",
      );
      await writeFixture(ltmRejectedSuggestionsPath(capRoot), JSON.stringify(capSuggestions(() => true)));
      await assert.rejects(addRejectedSuggestions(capDraft, capRoot), /rejected-suggestion limit reached/u);
      // A full ledger re-reading the same text, with a new rejection listed before a repeat, stays within the cap.
      const rereadCapDraft = (messages: string[]) =>
        ({
          ...rejectionDraft,
          source: { sourceNoteId: "source_cap_reread", chatId: "chat-a", sourceHash: "c".repeat(64) },
          extractionOutcome: {
            ...rejectionDraft.extractionOutcome,
            droppedCandidates: messages.map((message, index) => ({
              index,
              reason: "invalid_format",
              message,
              snippet: message,
            })),
          },
        }) as any;
      await writeFixture(
        ltmRejectedSuggestionsPath(capRoot),
        JSON.stringify(capSuggestions(() => false).slice(0, 9_999)),
      );
      await addRejectedSuggestions(rereadCapDraft(["The bell rang twice."]), capRoot);
      await addRejectedSuggestions(rereadCapDraft(["The ferry left early.", "The bell rang twice."]), capRoot);
      const rereadCapped = await listRejectedSuggestions({ includeResolved: true }, capRoot);
      assert.equal(rereadCapped.length, 10_000, "a re-read at the cap must not overflow the ledger");
      assert.deepEqual(
        rereadCapped
          .filter((item) => item.source.sourceNoteId === "source_cap_reread")
          .map((item) => item.candidate.message)
          .sort(),
        ["The bell rang twice.", "The ferry left early."],
      );

      // Issue #1328: a malformed usage file or injection receipt must not stop activation, and
      // the malformed usage file is set aside so statistics restart instead of failing every read.
      const lenientRoot = join(dataDir, "malformed-usage-activation");
      await new LongTermMemoryStorage(lenientRoot).initializeLtmStore();
      const lenientDirs = getLongTermMemoryDirectories(lenientRoot);
      await mkdir(lenientDirs.receipts, { recursive: true });
      await writeFixture(join(lenientDirs.indexes, "usage.json"), "not json\n");
      await writeFixture(join(lenientDirs.receipts, "broken-receipt.json"), "{bad\n");
      const lenientRuntime = await activateLongTermMemoryStorage(lenientRoot);
      await lenientRuntime.cleanup();
      assert.deepEqual(
        await readLongTermMemoryUsage(lenientRoot),
        { version: 2, chats: {} },
        "a malformed usage file must restart from empty statistics",
      );
      await assert.rejects(stat(join(lenientDirs.indexes, "usage.json")), { code: "ENOENT" });
      assert.equal((await readdir(join(lenientRoot, "quarantine", "indexes"))).length, 1);
      // Valid JSON of the wrong shape takes the same path as unparseable content.
      await writeFixture(
        join(lenientDirs.indexes, "usage.json"),
        JSON.stringify({ version: 2, chats: "not-a-record" }),
      );
      assert.deepEqual(
        await readLongTermMemoryUsage(lenientRoot),
        { version: 2, chats: {} },
        "a schema-invalid usage file must restart from empty statistics",
      );
      await assert.rejects(stat(join(lenientDirs.indexes, "usage.json")), { code: "ENOENT" });
      assert.equal((await readdir(join(lenientRoot, "quarantine", "indexes"))).length, 2);

      // A malformed usage file that cannot be set aside must not be replaced by empty statistics:
      // the original stays on disk and the read fails instead of letting the next write overwrite it.
      const stuckRoot = join(dataDir, "usage-quarantine-failure");
      await new LongTermMemoryStorage(stuckRoot).initializeLtmStore();
      const stuckUsagePath = join(getLongTermMemoryDirectories(stuckRoot).indexes, "usage.json");
      await writeFixture(stuckUsagePath, "not json\n");
      await rm(join(stuckRoot, "quarantine"), { recursive: true, force: true });
      await writeFixture(join(stuckRoot, "quarantine"), "not a folder");
      await assert.rejects(readLongTermMemoryUsage(stuckRoot), undefined, "a failed quarantine must surface");
      assert.equal(
        await readFile(stuckUsagePath, "utf8"),
        "not json\n",
        "the malformed usage file must stay in place when it cannot be set aside",
      );

      // Issue #1328: recall skips a note it read but cannot validate; an unreadable vault folder is
      // not a content problem and still fails the read, so recall never silently loses a note type.
      const skipRoot = join(dataDir, "skip-invalid");
      const skipStorage = new LongTermMemoryStorage(skipRoot);
      await skipStorage.initializeLtmStore();
      await skipStorage.createNote({ ...noteInput, id: "world_skip_valid", title: "Valid" });
      const skipWorldFolder = join(getLongTermMemoryDirectories(skipRoot).vault, "world");
      await writeFixture(join(skipWorldFolder, "world_skip_broken.json"), "{");
      invalidateLtmVaultSnapshot(skipRoot);
      assert.deepEqual(
        (await skipStorage.listNotes({ skipInvalid: true })).map((item: { id: string }) => item.id),
        ["world_skip_valid"],
        "skipInvalid must serve the valid notes around an unparseable file",
      );
      await assert.rejects(skipStorage.listNotes(), undefined, "a full read must still surface the invalid file");
      await rm(join(skipWorldFolder, "world_skip_broken.json"));
      const listSkipFiles = testRuntime.files.list;
      testRuntime.files.list = async (prefix?: string) => {
        if (prefix?.startsWith(`${skipWorldFolder}/`)) throw new Error("world folder unreadable");
        return listSkipFiles(prefix);
      };
      try {
        invalidateLtmVaultSnapshot(skipRoot);
        await assert.rejects(
          skipStorage.listNotes({ skipInvalid: true }),
          /world folder unreadable/u,
          "skipInvalid must not hide a vault folder that cannot be listed",
        );
      } finally {
        testRuntime.files.list = listSkipFiles;
      }

      // Issue #1328: a repair backup only serves its own rollback, so a fourth fork repair keeps the
      // newest three, and Delete all data removes every repair backup the package wrote.
      const pruneDataDir = join(dataDir, "repair-backups");
      const pruneRoot = join(pruneDataDir, "long-term-memory");
      const pruneStorage = new LongTermMemoryStorage(pruneRoot);
      await pruneStorage.initializeLtmStore();
      const forkBackupIds: string[] = [];
      for (const pair of ["a", "b", "c", "d"]) {
        const ids = [`world_prune_${pair}_one`, `world_prune_${pair}_two`];
        for (const [position, id] of ids.entries()) {
          const createdAt = `2026-01-0${position + 1}T00:00:00.000Z`;
          await pruneStorage.createNote({
            id,
            title: id,
            type: "world",
            status: "active",
            modes: ["roleplay"],
            scope: { chatId: "chat-a" },
            tags: [],
            keywords: ["shared"],
            links: [],
            sections: { facts: { text: "Shared durable fact", updatedAt: createdAt } },
            createdAt,
            updatedAt: createdAt,
            version: 1,
          });
        }
        const candidate = (await previewLtmNoteForkRepair({ noteIds: ids }, { root: pruneRoot })).candidates[0];
        const applied = await applyLtmNoteForkRepair(
          {
            noteIds: candidate.noteIds,
            canonicalNoteId: candidate.canonicalNoteId,
            contentHash: candidate.contentHash,
          },
          { root: pruneRoot },
        );
        forkBackupIds.push(applied.backupId);
      }
      const forkBackupsRoot = join(pruneDataDir, "backups", "long-term-memory-forks");
      assert.deepEqual(
        (await readdir(forkBackupsRoot)).sort(),
        forkBackupIds.slice(1).sort(),
        "a fourth repair must keep exactly the newest three backups, including its own",
      );
      // Equal modification times must not let a prune remove the backup the repair just made.
      const tiedBackups = join(pruneDataDir, "tied-backups");
      const tiedStamp = new Date("2026-01-01T00:00:00.000Z");
      const tiedNames = ["t0", "t1", "t2", "t3", "t4"];
      for (const current of tiedNames) {
        for (const name of tiedNames) {
          await writeFixture(join(tiedBackups, name, "manifest.json"), "{}");
          await utimes(join(tiedBackups, name), tiedStamp, tiedStamp);
        }
        await pruneLtmRepairBackups(tiedBackups, { keepPath: join(tiedBackups, current) });
        const survivors = await readdir(tiedBackups);
        assert.equal(survivors.length, 3, "a prune over tied backups must still keep three");
        assert.equal(survivors.includes(current), true, `the current backup ${current} must survive a timestamp tie`);
        await rm(tiedBackups, { recursive: true, force: true });
      }
      const identityBackupsRoot = join(pruneDataDir, "backups", "long-term-memory-identity-repairs");
      await mkdir(join(identityBackupsRoot, randomUUID()), { recursive: true });
      await deleteAllLongTermMemoryData(pruneRoot);
      for (const directory of [forkBackupsRoot, identityBackupsRoot])
        await assert.rejects(stat(directory), { code: "ENOENT" }, "Delete all data must remove repair backups");

      // Extraction stored its keywords as typed by the user before 1.6.16. The change history says which those are.
      const labelDataDir = join(dataDir, "keyword-labels");
      const labelRoot = join(labelDataDir, "long-term-memory");
      const labelBackups = join(labelDataDir, "backups", "long-term-memory-keyword-labels");
      const sourceLink = (id: string) => ({ target: `source_${id}`, relation: "extracted_from" });
      const labelNote = (id: string, manualKeywords: string[] | undefined, over: Record<string, unknown> = {}) => ({
        id: `world_${id}`,
        title: id,
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { chatId: "chat-a", chatIds: ["chat-a"] },
        tags: [],
        keywords: [],
        ...(manualKeywords ? { manualKeywords } : {}),
        links: [sourceLink("one")],
        sections: { facts: { text: `Facts about ${id}.`, updatedAt: timestamp } },
        createdAt: timestamp,
        updatedAt: timestamp,
        version: 3,
        ...over,
      });
      const labelEvent = (kind: string, note: any, payload: Record<string, unknown> = {}, ts = timestamp) =>
        JSON.stringify({
          id: randomUUID(),
          ts,
          type: `world.${kind}`,
          target: note.id,
          payload: payload.textRemoved ? payload : { note, ...payload },
        });
      const secondLater = "2026-07-17T00:00:01.000Z";
      const two = [sourceLink("one"), sourceLink("two")];
      const extractedFrom = (...lines: string[]) =>
        Object.fromEntries([...extractedLtmKeywords(lines)].map(([id, keys]: any) => [id, [...keys]]));
      for (const [message, lines, expected] of [
        ["a memory extraction created", [labelEvent("created", labelNote("a", ["Oak Gate"]))], ["oak gate"]],
        [
          "an update that added a source",
          [
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", ["oak", "elm"], { links: two })),
          ],
          ["oak", "elm"],
        ],
        ["a memory made by hand", [labelEvent("created", labelNote("a", ["oak"], { links: [] }))], []],
        ...(["manual", "source"] as const).map(
          (owner) =>
            [
              `a memory created with ${owner} text`,
              [
                labelEvent(
                  "created",
                  labelNote("a", ["oak"], {
                    sections: {
                      facts: {
                        text: "Facts.",
                        updatedAt: timestamp,
                        contributions: [
                          {
                            owner,
                            text: "Facts.",
                            updatedAt: timestamp,
                            ...(owner === "source" ? { sourceNoteId: "source_one", sourceHash: "a".repeat(64) } : {}),
                          },
                        ],
                      },
                    },
                  }),
                ),
              ],
              owner === "manual" ? [] : ["oak"],
            ] as [string, string[], string[]],
        ),
        [
          "a keyword typed into an extracted memory",
          [
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", ["oak", "elm"]), { patch: { manualKeywords: ["oak", "elm"] } }),
          ],
          ["oak"],
        ],
        [
          "an extracted keyword that was removed and typed again",
          [
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", []), { patch: { manualKeywords: [] } }),
            labelEvent("updated", labelNote("a", ["oak"]), { patch: { manualKeywords: ["oak"] } }),
          ],
          [],
        ],
        [
          "a typed keyword that an update with a new source kept",
          [
            labelEvent("created", labelNote("a", [])),
            labelEvent("updated", labelNote("a", ["elm"]), { patch: { manualKeywords: ["elm"] } }),
            labelEvent("updated", labelNote("a", ["elm"], { links: two })),
          ],
          [],
        ],
        [
          "a typed keyword that merging two copies brought along",
          [
            labelEvent("created", labelNote("b", ["elm"], { links: [] })),
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", ["oak", "elm"], { links: two })),
            labelEvent("updated", labelNote("b", ["elm"]), { patch: { status: "archived" } }, secondLater),
          ],
          ["oak"],
        ],
        [
          "a typed keyword from a merged copy that was deleted since",
          [
            labelEvent("created", labelNote("b", []), { textRemoved: true }),
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", ["oak", "elm"], { links: two })),
            labelEvent("updated", labelNote("b", []), { textRemoved: true }, secondLater),
            labelEvent("deleted", labelNote("b", []), { textRemoved: true }, "2026-07-18T00:00:00.000Z"),
          ],
          ["oak"],
        ],
        [
          "an update that added a source, long before another memory was archived",
          [
            labelEvent("created", labelNote("a", ["oak"])),
            labelEvent("updated", labelNote("a", ["oak", "elm"], { links: two })),
            labelEvent("updated", labelNote("b", []), { patch: { status: "archived" } }, "2026-07-18T00:00:00.000Z"),
          ],
          ["oak", "elm"],
        ],
        [
          "an update without a new source",
          [labelEvent("created", labelNote("a", [])), labelEvent("updated", labelNote("a", ["oak"]))],
          [],
        ],
        ["a memory whose start is missing", [labelEvent("updated", labelNote("a", ["oak"]))], []],
        [
          "a memory after an event whose text was removed",
          [
            labelEvent("created", labelNote("a", []), { textRemoved: true }),
            labelEvent("updated", labelNote("a", ["oak"], { links: two })),
          ],
          [],
        ],
        [
          "a suggestion accepted once its keywords could be edited",
          [labelEvent("created", labelNote("a", ["oak"]), {}, "2026-12-16T09:00:00.000Z")],
          [],
        ],
        ["a history line that cannot be read", ["{", "", labelEvent("created", labelNote("a", ["oak"]))], ["oak"]],
      ] as Array<[string, string[], string[]]>)
        assert.deepEqual(extractedFrom(...lines).world_a ?? [], expected, message);
      // A deleted source also takes the text of an update to a memory that stays. That update archived nothing.
      const stripped = [
        labelEvent("created", labelNote("a", ["oak"])),
        labelEvent("updated", labelNote("a", ["oak", "elm"], { links: two })),
        labelEvent("updated", labelNote("b", []), { textRemoved: true }, secondLater),
      ];
      const activeB = new Set(["world_b"]);
      assert.deepEqual([...extractedLtmKeywords(stripped, activeB).get("world_a")!], ["oak", "elm"]);
      stripped.push(labelEvent("deleted", labelNote("b", []), { textRemoved: true }, "2026-07-18T00:00:00.000Z"));
      assert.deepEqual(
        [...extractedLtmKeywords(stripped, activeB).get("world_a")!],
        ["oak"],
        "a new memory under a freed id says nothing about the one that was archived",
      );
      assert.deepEqual(
        extractedFrom(
          labelEvent("created", labelNote("old", ["oak"])),
          labelEvent("renamed", labelNote("a", ["oak"]), { previousNoteId: "world_old" }),
        ),
        { world_a: ["oak"] },
        "a renamed memory keeps what its history says",
      );
      assert.deepEqual(
        extractedFrom(labelEvent("created", labelNote("a", ["oak"])), labelEvent("deleted", labelNote("a", ["oak"]))),
        {},
      );

      const mixed = ltmNoteSchema.parse(
        labelNote("mixed", ["Oak Gate", "Typed"], { keywords: ["Harbor"], suppressedKeywords: ["fog"] }),
      );
      const corrected = withCorrectedLtmKeywordLabels(mixed, new Set(["oak gate"]));
      assert.deepEqual(
        [corrected.keywords, corrected.manualKeywords, corrected.suppressedKeywords],
        [["Oak Gate", "Harbor"], ["Typed"], ["fog"]],
      );
      assert.equal(corrected.updatedAt, mixed.updatedAt, "a new label is not a change to the memory");
      assert.equal(withCorrectedLtmKeywordLabels(mixed, new Set(["elm"])), null);
      assert.equal(withCorrectedLtmKeywordLabels(mixed, undefined), null);
      const keywordRun = (prefix: string, count: number) =>
        Array.from({ length: count }, (_, index) => `${prefix}${index}`);
      const full = ltmNoteSchema.parse(
        labelNote("full", keywordRun("typed", 20), { keywords: keywordRun("made", 11) }),
      );
      assert.equal(
        withCorrectedLtmKeywordLabels(full, new Set(["typed0"])),
        null,
        "a memory with more keywords than recall reads must keep its labels",
      );

      const labelPath = (id: string) => notePathForId(`world_${id}`, "world", labelRoot);
      const readLabelled = async (id: string) => JSON.parse(await readFile(labelPath(id), "utf8"));
      const labelLines: string[] = [];
      for (let index = 0; index < 120; index += 1) {
        // Without a manual list, as the first versions stored them, every keyword counts as typed.
        const note =
          index % 2
            ? labelNote(`many_${index}`, [`Word ${index}`, "Shared"])
            : labelNote(`many_${index}`, undefined, { keywords: [`Word ${index}`, "Shared"] });
        await writeFixture(labelPath(`many_${index}`), JSON.stringify(note));
        labelLines.push(labelEvent("created", note));
      }
      const byHand = labelNote("by_hand", ["Typed"], { links: [] });
      await writeFixture(labelPath("by_hand"), JSON.stringify(byHand));
      await writeFixture(labelPath("broken"), "{");
      labelLines.push(labelEvent("created", byHand));
      const labelLog = getLongTermMemoryDirectories(labelRoot).eventLog;
      await writeFixture(labelLog, `${labelLines.join("\n")}\n`);
      const recallWords = extractNoteKeywords(ltmNoteSchema.parse(await readLabelled("many_1")));

      // Cleanup at the first use of the store must not drop old events before the labels are corrected.
      const eventCount = async () => (await readFile(labelLog, "utf8")).trim().split("\n").length;
      const yearsLater = () =>
        runLongTermMemoryRetention({ root: labelRoot, now: new Date("2030-01-01T00:00:00.000Z"), force: true });
      holdLtmEventLog(labelRoot);
      await yearsLater();
      assert.equal(await eventCount(), labelLines.length);

      // A failure leaves the labels, and start-up goes on.
      await writeFixture(join(labelDataDir, "backups"), "in the way");
      await correctLtmKeywordLabels(labelRoot);
      assert.match(String(warnings.at(-1)?.[0]), /Could not correct the labels/u);
      assert.deepEqual((await readLabelled("many_1")).manualKeywords, ["Word 1", "Shared"]);
      await assert.rejects(stat(ltmKeywordLabelsPath(labelRoot)), { code: "ENOENT" }, "a failed run must run again");
      await rm(join(labelDataDir, "backups"));

      // Failing after the copy, start after start, must not leave a copy of the memories each time.
      const labelFolder = dirname(labelPath("many_1"));
      await chmod(labelFolder, 0o555);
      try {
        for (let start = 0; start < 2; start += 1) {
          const warned = warnings.length;
          await correctLtmKeywordLabels(labelRoot);
          assert.ok(warnings.length > warned, "a run that cannot save must say so");
          assert.deepEqual(await readdir(labelBackups), ["vault"]);
        }
      } finally {
        await chmod(labelFolder, 0o755);
      }

      await correctLtmKeywordLabels(labelRoot);
      for (const index of [0, 1, 118, 119]) {
        const note = await readLabelled(`many_${index}`);
        assert.deepEqual([note.keywords, note.manualKeywords], [[`Word ${index}`, "Shared"], []]);
        assert.deepEqual([note.version, note.updatedAt], [4, timestamp]);
      }
      assert.deepEqual(extractNoteKeywords(ltmNoteSchema.parse(await readLabelled("many_1"))), recallWords);
      assert.deepEqual(await readLabelled("by_hand"), byHand);
      assert.equal(await readFile(labelPath("broken"), "utf8"), "{");
      assert.equal((await readFile(labelLog, "utf8")).trim().split("\n").length, labelLines.length);
      assert.equal(JSON.parse(await readFile(ltmKeywordLabelsPath(labelRoot), "utf8")).memories, 120);
      assert.deepEqual(await readdir(labelBackups), ["vault"]);
      assert.deepEqual(
        JSON.parse(await readFile(join(labelBackups, "vault", basename(labelFolder), "world_many_1.json"), "utf8"))
          .manualKeywords,
        ["Word 1", "Shared"],
        "the backup must hold the labels from before",
      );

      await yearsLater();
      assert.equal((await readFile(labelLog, "utf8")).trim(), "", "old events go once the labels are correct");

      // It runs once: a keyword typed later stays the user's own, whatever the history says.
      const typedLater = labelNote("many_1", ["Word 1"]);
      await writeFixture(labelPath("many_1"), JSON.stringify(typedLater));
      await correctLtmKeywordLabels(labelRoot);
      assert.deepEqual(await readLabelled("many_1"), typedLater);
      await deleteAllLongTermMemoryData(labelRoot);
      await assert.rejects(stat(labelBackups), { code: "ENOENT" }, "Delete all data must remove the label backup");

      // The copy goes 90 days after it was made, whatever the other set-aside files are kept for.
      await writeFixture(join(labelBackups, "vault", "world", "world_old.json"), "{}");
      await writeFixture(
        longTermMemoryRetentionConfigPath(labelRoot),
        JSON.stringify({ quarantineRetentionDays: 3650, receiptRetentionDays: 100_000 }),
      );
      for (const [days, kept] of [
        [89, 1],
        [91, 0],
      ] as const) {
        await runLongTermMemoryRetention({
          root: labelRoot,
          now: new Date(Date.now() + days * 86_400_000),
          force: true,
        });
        assert.equal((await readdir(labelBackups).catch(() => [])).length, kept, `after ${days} days`);
      }

      process.stdout.write(
        "Long-Term Memory storage regression: restart, recovery, self-check, cleanup, stable root ok\n",
      );
    },
    [
      () => restarted?.cleanup(),
      () => first?.cleanup(),
      () => releaseHost(),
      () => rm(dataDir, { recursive: true, force: true }),
    ],
  );
}

void runRegressionToCompletion("long-term-memory-storage", main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
