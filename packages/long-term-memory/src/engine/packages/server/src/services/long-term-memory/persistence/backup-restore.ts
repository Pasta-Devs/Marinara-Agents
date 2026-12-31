import type { z } from "zod";
import {
  DEFAULT_LTM_GLOBAL_SETTINGS,
  ltmAgentSettingsSchema,
  ltmBackupSchema,
  ltmBackupSettingsSchema,
  ltmExtractionDraftSchema,
  ltmExtractionSettingsSchema,
  ltmGlobalSettingsSchema,
  ltmRetentionConfigSchema,
  type LtmBackup,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { DEFAULT_LTM_EXTRACTION_CONFIG } from "../extraction/extraction-config.js";
import { DEFAULT_LTM_RETENTION_CONFIG } from "../default-config.js";
import { readJsonFile, writeJsonAtomic } from "./atomic-json.js";
import { movePath, removePath, statPath } from "./package-files.js";
import {
  createLtmBackupRestoreJournal,
  ltmBackupRestoreWorkspacePath,
  removeLtmBackupRestoreJournal,
  recoverInterruptedLtmBackupRestore,
  withActiveLtmBackupRestore,
  writeLtmBackupRestoreJournal,
} from "./restore-recovery.js";
import { getLongTermMemoryDirectories, getLongTermMemoryRoot, notePathForId, safeJoin } from "./paths.js";
import {
  getLtmGlobalSettings,
  ltmSettingsPath,
  readLtmSettingsFile,
  splitUnknownLtmSettings,
  withNewerLtmSettings,
  type LtmSettingsRead,
} from "../settings.js";
import { logger } from "../package-runtime.js";
import { showLtmHiddenMessages } from "./hidden-messages.js";
import { ltmExtractionConfigPath } from "../extraction/extraction-config.js";
import { longTermMemoryRetentionConfigPath, removeLtmRepairBackups } from "./retention.js";
import { LongTermMemoryDraftStore } from "../drafts/draft-store.js";
import { LongTermMemoryStorage } from "./storage.js";
import { rebuildLongTermMemoryIndexes } from "../recall/rebuild.js";
import { checkLongTermMemoryIntegrity } from "../maintenance/maintenance.js";
import { withLtmVaultLock } from "./vault-lock.js";
import { readAllRejectedSuggestions, writeRejectedSuggestions } from "../drafts/rejected-suggestions.js";
import { LtmServiceError } from "../service-error.js";

const backupFormat = "marinara-long-term-memory" as const;

async function readConfig<T>(path: string, schema: z.ZodType<T, any, any>, fallback: unknown) {
  // A field written by a newer version is left out of the backup instead of failing the export.
  return (await readLtmSettingsFile(path, schema, fallback)).settings;
}

export async function exportLongTermMemoryData(root = getLongTermMemoryRoot()): Promise<LtmBackup> {
  return withLtmVaultLock(root, async () => {
    const storage = new LongTermMemoryStorage(root);
    await storage.initializeLtmStore();
    const dirs = getLongTermMemoryDirectories(root);
    const [notes, drafts, rejectedSuggestions, global, extraction, retention, agent] = await Promise.all([
      // One damaged file does not block a backup. The page says how many were left out.
      storage.listNotes({ skipInvalid: true }),
      new LongTermMemoryDraftStore(root).listDrafts(),
      readAllRejectedSuggestions(root),
      getLtmGlobalSettings(root).then((value) => ltmGlobalSettingsSchema.parse(value)),
      readConfig(ltmExtractionConfigPath(root), ltmExtractionSettingsSchema, { version: 1 }),
      readConfig(longTermMemoryRetentionConfigPath(root), ltmRetentionConfigSchema, DEFAULT_LTM_RETENTION_CONFIG),
      readConfig(safeJoin(dirs.config, "agent-settings.json"), ltmAgentSettingsSchema, {}),
    ]);
    return ltmBackupSchema.parse({
      format: backupFormat,
      version: 1,
      exportedAt: new Date().toISOString(),
      notes,
      drafts,
      rejectedSuggestions,
      settings: { global, extraction, retention, agent },
    });
  });
}

type LtmSettingsFiles = Partial<Record<keyof LtmBackup["settings"], unknown>>;

const SETTINGS_FILE_PARTS = ["global", "extraction", "retention", "agent"] as const;

/**
 * Reads a backup's settings the way the settings files are read: what this version does not know is left out, so one
 * setting from a newer version does not cost the memories. `files` is what a restore writes. It keeps the values left
 * out, for a version that knows them, and because retention waits while its file holds a limit this version cannot use.
 * Notes and drafts are never read in part, and a damaged setting or a different `version` still refuses the backup.
 */
function readBackup(value: unknown): { backup: LtmBackup; files: LtmSettingsFiles } {
  const input = value as { settings?: unknown } | null | undefined;
  const settings = input?.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings))
    return { backup: ltmBackupSchema.parse(value), files: {} };
  const known: Record<string, unknown> = {};
  for (const [part, stored] of Object.entries(settings)) {
    if (Object.hasOwn(ltmBackupSettingsSchema.shape, part)) known[part] = stored;
    else logger.warn("[ltm] Ignoring settings this version does not know in a backup: %s", part);
  }
  const reads: Partial<Record<(typeof SETTINGS_FILE_PARTS)[number], LtmSettingsRead>> = {};
  for (const part of SETTINGS_FILE_PARTS) {
    const schema = ltmBackupSettingsSchema.shape[part];
    const { known: readable, ...read } = splitUnknownLtmSettings(schema, known[part], `backup ${part} settings`);
    // One that stays invalid goes on as it came, so that the error names what the backup holds.
    if (!schema.safeParse(readable).success) continue;
    known[part] = readable;
    reads[part] = read;
  }
  const backup = ltmBackupSchema.parse({ ...input, settings: known });
  const files: LtmSettingsFiles = {};
  for (const part of SETTINGS_FILE_PARTS) {
    const read = reads[part];
    if (read) files[part] = withNewerLtmSettings(backup.settings[part], read);
  }
  return { backup, files };
}

export function parseLongTermMemoryBackup(value: unknown): LtmBackup {
  return readBackup(value).backup;
}

export function previewLongTermMemoryBackup(value: unknown, root = getLongTermMemoryRoot()) {
  const backup = parseLongTermMemoryBackup(value);
  // Imported source text is not counted: the Vault calls the rest "memories".
  const memories = (notes: LtmBackup["notes"]) => notes.filter((note) => note.type !== "source").length;
  return exportLongTermMemoryData(root).then((current) => ({
    format: backup.format,
    version: backup.version,
    exportedAt: backup.exportedAt,
    incoming: {
      notes: memories(backup.notes),
      drafts: backup.drafts.length,
      rejectedSuggestions: backup.rejectedSuggestions.length,
    },
    current: {
      notes: memories(current.notes),
      drafts: current.drafts.length,
      rejectedSuggestions: current.rejectedSuggestions.length,
    },
    settings: Object.keys(backup.settings),
  }));
}

async function pathExists(path: string) {
  return statPath(path)
    .then((found) => found !== null)
    .catch(() => false);
}

async function writeBackupRoot(root: string, backup: LtmBackup, settings: LtmSettingsFiles) {
  const storage = new LongTermMemoryStorage(root);
  await storage.initializeLtmStore();
  const dirs = getLongTermMemoryDirectories(root);
  await storage.cleanup();
  await Promise.all([removePath(dirs.vault), removePath(dirs.drafts)]);
  await storage.initializeLtmStore();
  for (const note of backup.notes) await writeJsonAtomic(notePathForId(note.id, note.type, root), note);
  for (const draft of backup.drafts)
    await writeJsonAtomic(safeJoin(dirs.drafts, `${draft.id}.json`), ltmExtractionDraftSchema.parse(draft));
  await writeRejectedSuggestions(backup.rejectedSuggestions, root);
  await Promise.all([
    writeJsonAtomic(ltmSettingsPath(root), settings.global),
    writeJsonAtomic(ltmExtractionConfigPath(root), settings.extraction),
    writeJsonAtomic(longTermMemoryRetentionConfigPath(root), settings.retention),
    writeJsonAtomic(safeJoin(dirs.config, "agent-settings.json"), settings.agent),
  ]);
  await Promise.all([
    removePath(dirs.indexes),
    removePath(dirs.transactions),
    removePath(dirs.events),
    removePath(dirs.debug),
  ]);
  await storage.cleanup();
}

/** `stored` replaces a backup's settings with files the vault already holds; Delete all passes them. */
export async function replaceLongTermMemoryData(
  value: unknown,
  root = getLongTermMemoryRoot(),
  stored: LtmSettingsFiles = {},
) {
  const { backup, files } = readBackup(value);
  for (const part of SETTINGS_FILE_PARTS) files[part] = stored[part] ?? files[part];
  return withLtmVaultLock(root, () =>
    withActiveLtmBackupRestore(root, async () => {
      const journal = createLtmBackupRestoreJournal(await pathExists(root));
      // Named by the journal's id: that is all a rollback or the next start has to find them by.
      const staging = ltmBackupRestoreWorkspacePath(root, "restore-staging", journal.id);
      const previous = ltmBackupRestoreWorkspacePath(root, "restore-previous", journal.id);
      let journalWritten = false;
      try {
        // Written before the copy it names, so that a restore the Engine closed on leaves no copy behind.
        await writeLtmBackupRestoreJournal(root, journal);
        journalWritten = true;
        await writeBackupRoot(staging, backup, files);
        const stagedRebuild = await rebuildLongTermMemoryIndexes({ root: staging });
        const stagedIntegrity = await checkLongTermMemoryIntegrity(staging);
        if (!stagedIntegrity.ok)
          throw new LtmServiceError(
            "Imported Long-Term Memory data failed integrity verification.",
            400,
            "ltm_backup_integrity_failed",
          );
        // The notes "Hide imported messages from the AI" hid messages for are replaced, so it shows them first.
        await showLtmHiddenMessages(root);
        const activeStorage = new LongTermMemoryStorage(root);
        await activeStorage.cleanup();
        if (journal.hadPreviousRoot) await movePath(root, previous);
        await writeLtmBackupRestoreJournal(root, { ...journal, phase: "current_root_moved" });
        await movePath(staging, root);
        await writeLtmBackupRestoreJournal(root, { ...journal, phase: "published" });
        const restoredStorage = new LongTermMemoryStorage(root);
        await restoredStorage.initializeLtmStore();
        const integrity = await checkLongTermMemoryIntegrity(root);
        if (!integrity.ok) throw new Error("Imported Long-Term Memory data failed integrity verification.");
        await writeLtmBackupRestoreJournal(root, { ...journal, phase: "verified" });
        await removePath(previous);
        await removeLtmBackupRestoreJournal(root);
        return {
          notes: backup.notes.length,
          drafts: backup.drafts.length,
          rejectedSuggestions: backup.rejectedSuggestions.length,
          rebuild: stagedRebuild,
          integrity,
        };
      } catch (error) {
        if (journalWritten) {
          try {
            await recoverInterruptedLtmBackupRestore(root, { rollbackPublished: true });
          } catch (recoveryError) {
            throw new AggregateError([error, recoveryError], "Long-Term Memory restore and rollback both failed.");
          }
          await new LongTermMemoryStorage(root).cleanup();
        } else {
          await removeLtmBackupRestoreJournal(root).catch(() => undefined);
        }
        throw error;
      }
    }),
  );
}

export async function deleteAllLongTermMemoryData(root = getLongTermMemoryRoot()) {
  return withLtmVaultLock(root, async () => {
    const backup = await exportLongTermMemoryData(root);
    const dirs = getLongTermMemoryDirectories(root);
    // The settings files go back as stored: the export holds this version's fallback for a
    // newer value, and writing it would replace that value and resume retention by it.
    const [global, extraction, retention, agent] = await Promise.all(
      [
        ltmSettingsPath(root),
        ltmExtractionConfigPath(root),
        longTermMemoryRetentionConfigPath(root),
        safeJoin(dirs.config, "agent-settings.json"),
      ].map((path) => readJsonFile<unknown>(path, undefined)),
    );
    const replaced = await replaceLongTermMemoryData(
      {
        ...backup,
        exportedAt: new Date().toISOString(),
        notes: [],
        drafts: [],
        rejectedSuggestions: [],
      },
      root,
      { global, extraction, retention, agent },
    );
    // Repair backups are copies of the vault; deleting the data must not keep them.
    await removeLtmRepairBackups(root);
    return replaced;
  });
}

export async function resetLongTermMemorySettings(root = getLongTermMemoryRoot()) {
  return withLtmVaultLock(root, async () => {
    const backup = await exportLongTermMemoryData(root);
    const dirs = getLongTermMemoryDirectories(root);
    const extraction = ltmExtractionSettingsSchema.parse(DEFAULT_LTM_EXTRACTION_CONFIG);
    await Promise.all([
      writeJsonAtomic(ltmSettingsPath(root), DEFAULT_LTM_GLOBAL_SETTINGS),
      writeJsonAtomic(ltmExtractionConfigPath(root), extraction),
      writeJsonAtomic(longTermMemoryRetentionConfigPath(root), DEFAULT_LTM_RETENTION_CONFIG),
      writeJsonAtomic(safeJoin(dirs.config, "agent-settings.json"), {}),
    ]);
    return {
      settings: await exportLongTermMemoryData(root).then((current) => current.settings),
      notes: backup.notes.length,
      drafts: backup.drafts.length,
      rejectedSuggestions: backup.rejectedSuggestions.length,
    };
  });
}
