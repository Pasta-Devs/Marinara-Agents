import { logger } from "../package-runtime.js";
import { dirname, join, resolve } from "node:path";
import {
  ltmIsoTimestampSchema,
  ltmRetentionConfigSchema,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { DEFAULT_LTM_RETENTION_CONFIG } from "../default-config.js";
import { writeJsonAtomic } from "./atomic-json.js";
import { readFolder, readLines, readText, removePath, statPath, writeText } from "./package-files.js";
import { isEnoent } from "../ltm-utils.js";
import { getLongTermMemoryDirectories, getLongTermMemoryRoot, safeJoin } from "./paths.js";
import { readLtmSettingsFile } from "../settings.js";
import { readLongTermMemoryUsage, longTermMemoryUsagePath } from "../recall/usage.js";
import { withLtmVaultLock } from "./vault-lock.js";
import { removeLtmNotesFromDebugLog } from "../maintenance/debug-log.js";
import { pruneLtmActivityIndex, removeDeletedLtmNotesFromHistory } from "./activity-index.js";

const lastRetentionRun = new Map<string, number>();
const lastHistoryCleanup = new Map<string, number>();
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
// An accepted id only stops a repeat of the same dispatch from being recorded twice, which
// arrives within moments. Retention runs at most daily, so an id lives one to two days.
const ACCEPTED_RECEIPT_RETENTION_MS = 24 * 60 * 60 * 1000;
// Review and Activity show only pending and invalidated drafts, so drafts in the first three states
// have no reader. An invalidated draft can't be applied, and invalidation sets its updatedAt, so it
// leaves Review one audit window after it was invalidated. Pending drafts are always kept.
const EXPIRING_DRAFT_STATUSES = new Set(["accepted", "auto_applied", "superseded", "invalidated"]);

async function pruneEventLog(path: string, cutoff: number) {
  const lines = await readLines(path);
  if (!lines) return 0;
  let removed = 0;
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let expired = false;
    try {
      const event = JSON.parse(trimmed);
      expired = Boolean(event.ts && new Date(event.ts).getTime() < cutoff);
    } catch {}
    if (expired) removed++;
    else kept.push(`${line}\n`);
  }
  if (removed) await writeText(path, kept.join(""));
  return removed;
}

export const longTermMemoryRetentionConfigPath = (root = getLongTermMemoryRoot()) =>
  safeJoin(getLongTermMemoryDirectories(root).config, "retention.json");

const LTM_REPAIR_BACKUP_KINDS = ["identity-repairs", "forks", "keyword-labels"] as const;

export function getLtmRepairBackupsRoot(
  kind: (typeof LTM_REPAIR_BACKUP_KINDS)[number],
  root = getLongTermMemoryRoot(),
) {
  return join(dirname(root), "backups", `long-term-memory-${kind}`);
}

// A repair backup only serves the rollback inside the call that made it, so keep the newest few.
// `keepPath` is the backup the repair just made: it survives even when modification times tie.
export async function pruneLtmRepairBackups(directory: string, options: { keepPath?: string; keep?: number } = {}) {
  const { keepPath, keep = 3 } = options;
  try {
    const entries = await readFolder(directory);
    const backups = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const path = join(directory, entry.name);
          return { path, mtimeMs: (await statPath(path))?.lastModified ?? 0 };
        }),
    );
    const newest = (a: (typeof backups)[number], b: (typeof backups)[number]) =>
      Number(b.path === keepPath) - Number(a.path === keepPath) || b.mtimeMs - a.mtimeMs;
    for (const backup of backups.sort(newest).slice(keep)) await removePath(backup.path);
  } catch (error) {
    logger.warn(error, "[ltm] Could not prune repair backups in %s", directory);
  }
}

export async function removeLtmRepairBackups(root = getLongTermMemoryRoot()) {
  for (const kind of LTM_REPAIR_BACKUP_KINDS) await removePath(getLtmRepairBackupsRoot(kind, root));
}

// Roots whose change history a one-time repair still has to read, so old events stay until it has.
const heldEventLogs = new Set<string>();
export const holdLtmEventLog = (root: string) => void heldEventLogs.add(resolve(root));
export const releaseLtmEventLog = (root: string) => void heldEventLogs.delete(resolve(root));

async function runLongTermMemoryRetentionUnsafe({
  root = getLongTermMemoryRoot(),
  now = new Date(),
  force = false,
} = {}) {
  const dirs = getLongTermMemoryDirectories(root);
  const key = resolve(root);
  const lastRun = lastRetentionRun.get(key);
  if (!force && lastRun !== undefined && now.getTime() - lastRun < RETENTION_INTERVAL_MS)
    return { ran: false, skippedThrottled: true, skippedPendingRecovery: false, quarantineArtifacts: 0 };

  const tx = await readFolder(dirs.transactions);
  if (tx.some((x) => x.name.endsWith(".json"))) {
    return { ran: false, skippedPendingRecovery: true, quarantineArtifacts: 0 };
  }

  // Follows no limit from the settings, so it runs even while the rest waits for them. It reads the whole log, so it
  // keeps to the interval too when a later step fails and every use of the store tries again.
  if (force || now.getTime() - (lastHistoryCleanup.get(key) ?? 0) >= RETENTION_INTERVAL_MS) {
    lastHistoryCleanup.set(key, now.getTime());
    await removeDeletedLtmNotesFromHistory(root).catch((error) =>
      logger.warn(error, "[ltm] Could not remove deleted memories from the change history"),
    );
    await removeLtmNotesFromDebugLog([], root).catch((error) =>
      logger.warn(error, "[ltm] Could not remove deleted memories from the activity log"),
    );
  }

  // The copy from before the keyword labels were corrected also holds the text of memories deleted since, so no
  // setting keeps it longer than the 90 days users were told, or makes it wait.
  const labelBackup = getLtmRepairBackupsRoot("keyword-labels", root);
  if (((await statPath(labelBackup))?.lastModified ?? Infinity) < now.getTime() - 90 * 86400000)
    await removePath(labelBackup);

  const { settings: config, newer } = await readLtmSettingsFile(
    longTermMemoryRetentionConfigPath(root),
    ltmRetentionConfigSchema,
    DEFAULT_LTM_RETENTION_CONFIG,
  );
  // A retention value from a newer version loads its default here. Deleting by a limit the
  // user never chose could remove what they keep, so cleanup waits until that value is gone.
  if (newer.length) {
    lastRetentionRun.set(key, now.getTime());
    logger.warn("[ltm] Retention cleanup paused: the retention settings hold values this version cannot use");
    return { ran: false, skippedNewerSettings: true, skippedPendingRecovery: false, quarantineArtifacts: 0 };
  }

  const DAY_MS = 86400000;
  const quarantineCutoff = now.getTime() - config.quarantineRetentionDays * DAY_MS;
  const acceptedReceiptCutoff = now.getTime() - ACCEPTED_RECEIPT_RETENTION_MS;
  const receiptCutoff = now.getTime() - config.receiptRetentionDays * DAY_MS;
  const eventCutoff = now.getTime() - config.eventRetentionDays * DAY_MS;
  const incompleteGenCutoff = now.getTime() - config.incompleteGenerationRetentionDays * DAY_MS;
  const draftCutoff = now.getTime() - config.auditWindowDays * DAY_MS;

  let quarantineArtifacts = 0;
  let receiptsRemoved = 0;
  let eventsRemoved = 0;
  let incompleteReceiptsRemoved = 0;
  let draftsRemoved = 0;

  // 1. Quarantine cleanup
  const quarantine = join(root, "quarantine");
  for (const entry of await readFolder(quarantine)) {
    const path = join(quarantine, entry.name);
    if (((await statPath(path))?.lastModified ?? 0) < quarantineCutoff) {
      await removePath(path);
      quarantineArtifacts++;
    }
  }

  // 2. Usage pruning. Nothing writes per-memory counters any more, so clear any that an older version left.
  try {
    const usage = await readLongTermMemoryUsage(root);
    let usageChanged = false;
    if (Object.keys(usage.chats).length) {
      usage.chats = {};
      usageChanged = true;
    }
    if (usage.acceptedReceipts) {
      for (const [receiptId, acceptedAt] of Object.entries(usage.acceptedReceipts)) {
        if (acceptedAt === true || new Date(acceptedAt).getTime() < acceptedReceiptCutoff) {
          delete usage.acceptedReceipts[receiptId];
          usageChanged = true;
        }
      }
    }
    if (usageChanged) {
      await writeJsonAtomic(longTermMemoryUsagePath(root), usage);
    }
  } catch (e) {
    if (!isEnoent(e)) throw e;
  }

  // 3. Receipt cleanup
  for (const entry of await readFolder(dirs.receipts)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const path = safeJoin(dirs.receipts, entry.name);
    const raw = await readText(path);
    let receipt;
    try {
      receipt = JSON.parse(raw);
    } catch {
      // skip malformed receipt files
      continue;
    }
    if (receipt.dispatchedAt && new Date(receipt.dispatchedAt).getTime() < receiptCutoff) {
      await removePath(path);
      receiptsRemoved++;
    }
  }

  // 4. Event log cleanup
  for (const eventLogPath of heldEventLogs.has(key) ? [dirs.debugLog] : [dirs.eventLog, dirs.debugLog]) {
    eventsRemoved += await pruneEventLog(eventLogPath, eventCutoff);
  }
  try {
    await pruneLtmActivityIndex(root, eventCutoff);
  } catch (error) {
    logger.warn(error, "[ltm] Deferred activity index pruning during retention");
  }

  // 5. Incomplete generation receipt cleanup
  const runtimeReceiptsDir = safeJoin(dirs.events, "runtime-receipts");
  for (const entry of await readFolder(runtimeReceiptsDir)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const path = safeJoin(runtimeReceiptsDir, entry.name);
    if (((await statPath(path))?.lastModified ?? 0) < incompleteGenCutoff) {
      await removePath(path);
      incompleteReceiptsRemoved++;
    }
  }

  // 6. Finished and invalidated draft cleanup. Every draft write holds the vault lock, which retention holds too.
  for (const entry of await readFolder(dirs.drafts)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const path = safeJoin(dirs.drafts, entry.name);
    let draft;
    try {
      draft = JSON.parse(await readText(path));
    } catch {
      // skip malformed draft files
      continue;
    }
    // An invalid updatedAt keeps the draft: new Date(null) would read as 1970 and delete it.
    const updatedAt = ltmIsoTimestampSchema.safeParse(draft?.updatedAt);
    if (EXPIRING_DRAFT_STATUSES.has(draft?.status) && updatedAt.success && Date.parse(updatedAt.data) < draftCutoff) {
      await removePath(path);
      draftsRemoved++;
    }
  }

  lastRetentionRun.set(key, now.getTime());
  return {
    ran: true,
    skippedPendingRecovery: false,
    quarantineArtifacts,
    receiptsRemoved,
    eventsRemoved,
    incompleteReceiptsRemoved,
    draftsRemoved,
  };
}

export function runLongTermMemoryRetention(options: Parameters<typeof runLongTermMemoryRetentionUnsafe>[0] = {}) {
  return withLtmVaultLock(options.root ?? getLongTermMemoryRoot(), () => runLongTermMemoryRetentionUnsafe(options));
}
