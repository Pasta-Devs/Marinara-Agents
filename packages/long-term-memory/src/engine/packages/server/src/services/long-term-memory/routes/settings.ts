import { z } from "zod";
import {
  ltmGlobalSettingsSchema,
  ltmTrySettingsRequestSchema,
  type LtmResolvedGlobalSettings,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { getLtmExtractionConfig, updateLtmExtractionConfig } from "../extraction/extraction-config.js";
import { getLtmGlobalSettings, ltmGeneratedStopWords, updateLtmGlobalSettings } from "../settings.js";
import { buildStopWordSet } from "../recall/keyword-extract.js";
import { tryLtmRecallSettings } from "../recall/try-settings.js";
import { withLtmVaultLock } from "../persistence/vault-lock.js";
import { resetLongTermMemorySettings } from "../persistence/backup-restore.js";
import { listLtmPackageReaders } from "../services/storage-read.js";
import { ltmSetMessagesHiddenFromAI, showLtmHiddenMessages } from "../persistence/hidden-messages.js";
import { hideImportedChatMessages, readLtmMessagesJustHidden } from "../sources/interop.js";
import { getPackagePersistence, logger } from "../package-runtime.js";
import { ltmModeForChatMode, parseLtmChatMetadata } from "../identity/chat-scope.js";
import { isLtmAutoImportReading, retryLtmAutoImport } from "../sources/auto-import-job.js";
import {
  readLtmChatDestination,
  readLtmChatMemoriesMode,
  readLtmChatReadFrom,
  resolveLtmChatMemories,
} from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import type { LtmRouter } from "./router.js";
import {
  MAINTENANCE_BODY_LIMIT_BYTES,
  EXTRACTION_SETTINGS_BODY_LIMIT_BYTES,
  SEARCH_BODY_LIMIT_BYTES,
  rebuildAfterMutation,
  type LtmRouteRuntime,
} from "./shared.js";

export function registerSettingsRoutes(app: LtmRouter, runtime: LtmRouteRuntime) {
  const { root } = runtime;
  // The recall index fingerprints the effective generated stop-word set, so only a
  // change to that normalized set (or the filter flag that gates it) needs a rebuild.
  // Comparing the normalized set keeps equivalent spellings from rebuilding needlessly.
  const effectiveIndexStopWords = (settings: LtmResolvedGlobalSettings) =>
    JSON.stringify([...buildStopWordSet(ltmGeneratedStopWords(settings))].sort());
  // The page disables "Hide imported messages from the AI" on an Engine that cannot hide messages for a package.
  const withHostAvailability = <T extends object>(settings: T) => ({
    ...settings,
    hideImportedMessagesAvailable: ltmSetMessagesHiddenFromAI() !== null,
  });
  // Turning it on, or changing its tail while on, hides imported pieces now. While it is off, a save shows whatever
  // it hid, so a failed show can be retried by saving again. The setting is saved either way, so a failure is logged
  // and the save goes on to its index rebuild; a failed hide leaves the rest visible until each chat's next import.
  const applyHideImportedMessages = async (
    before: LtmResolvedGlobalSettings | null,
    settings: LtmResolvedGlobalSettings,
  ) => {
    const on = settings.longTermMemoryHideImportedMessages;
    if (
      on &&
      before?.longTermMemoryHideImportedMessages &&
      before.longTermMemoryHideTailMessages === settings.longTermMemoryHideTailMessages
    )
      return;
    await (on ? hideImportedChatMessages(root) : showLtmHiddenMessages(root)).catch((error) =>
      logger.warn(
        error,
        on
          ? "[ltm] Could not hide imported chat messages from the AI"
          : "[ltm] Could not show hidden messages to the AI",
      ),
    );
  };
  app.get("/settings", async () => withHostAvailability(await getLtmGlobalSettings(root)));
  app.get("/settings/package-readers", async () => ({ readers: await listLtmPackageReaders(root) }));
  // Settings that change the recall index persist first, then rebuild under the
  // reentrant vault lock so a concurrent recall never sees the new settings beside a
  // stale index. A failed rebuild is reported as deferred without rolling the save back.
  app.post("/settings/reset", async () =>
    withLtmVaultLock(root, async () => {
      // Settings damaged while the vault is open must not stop the reset that repairs them; the index is then rebuilt.
      // After a restart the vault does not open with such a file, and neither does the page that offers the reset.
      const before = await getLtmGlobalSettings(root).then(effectiveIndexStopWords, () => null);
      const result = await resetLongTermMemorySettings(root);
      const reset = await getLtmGlobalSettings(root);
      await applyHideImportedMessages(null, reset);
      const after = effectiveIndexStopWords(reset);
      return { ...result, rebuild: before === after ? null : await rebuildAfterMutation(root) };
    }),
  );
  app.put("/settings", { bodyLimit: MAINTENANCE_BODY_LIMIT_BYTES }, async (request) =>
    withLtmVaultLock(root, async () => {
      const parsed = ltmGlobalSettingsSchema.parse(request.body ?? {});
      const current = await getLtmGlobalSettings(root);
      const before = effectiveIndexStopWords(current);
      const saved = await updateLtmGlobalSettings(parsed, root);
      await applyHideImportedMessages(current, saved);
      const after = effectiveIndexStopWords(saved);
      return { ...saved, rebuild: before === after ? null : await rebuildAfterMutation(root) };
    }),
  );
  // Which memories a message brings up with the page's unsaved recall settings. It saves no setting and records no
  // reply; like any search, it can refresh an index that is out of date.
  app.post("/settings/try", { bodyLimit: SEARCH_BODY_LIMIT_BYTES }, async (request, reply) => {
    const parsed = ltmTrySettingsRequestSchema.parse(request.body);
    const result = await tryLtmRecallSettings({ root, request: parsed, signal: request.signal });
    return result ?? reply.status(404).send({ error: "Chat not found" });
  });
  app.get("/extraction-settings", async () => getLtmExtractionConfig(root));
  // ponytail: the Engine passes only the recall-style, budget and chunk keys to Chat Settings,
  // so the panel reads this chat's "Memories from this chat" choice here. Drop this route once
  // the Engine passes longTermMemoryChatMemories in chatSettings.
  app.get("/chat-memories/:chatId", async (request, reply) => {
    const chat = await getPackagePersistence().getChat(request.params.chatId);
    if (!chat) return reply.status(404).send({ error: "Chat not found" });
    const metadata = parseLtmChatMetadata(chat.metadata);
    const config = await getLtmExtractionConfig(root);
    return {
      chatMemories: readLtmChatMemoriesMode(metadata.longTermMemoryChatMemories) ?? null,
      // What background import reads in this chat: its own choice, else the global one (messages by default).
      readFrom: resolveLtmChatMemories(metadata, config).readFrom,
      readFromOverride: readLtmChatReadFrom(metadata.longTermMemoryChatReadFrom) ?? null,
      // Where background import saves this chat's new memories; null keeps them in this chat.
      destinationScope: readLtmChatDestination(metadata.longTermMemoryChatDestination) ?? null,
      // A background read of this chat's messages is running, and the latest messages an import hid in it.
      reading: isLtmAutoImportReading(root, chat.id),
      hidden: readLtmMessagesJustHidden(root, chat.id),
    };
  });
  // Retry on a failed background read: the chat's next import runs now instead of after a source changes.
  app.post("/chat-memories/:chatId/retry", async (request, reply) => {
    const chat = await getPackagePersistence().getChat(request.params.chatId);
    if (!chat) return reply.status(404).send({ error: "Chat not found" });
    const config = await getLtmExtractionConfig(root);
    if (!resolveLtmChatMemories(parseLtmChatMetadata(chat.metadata), config).autoImport)
      return reply.status(409).send({ error: "This chat does not read its messages on its own." });
    retryLtmAutoImport(root, chat.id, ltmModeForChatMode(chat.mode));
    return reply.status(202).send({ scheduled: true });
  });
  app.put("/extraction-settings", { bodyLimit: EXTRACTION_SETTINGS_BODY_LIMIT_BYTES }, async (request, reply) => {
    try {
      return await updateLtmExtractionConfig(request.body ?? {}, root);
    } catch (error) {
      if (error instanceof z.ZodError) return reply.status(400).send({ error: error.message });
      throw error;
    }
  });
}
