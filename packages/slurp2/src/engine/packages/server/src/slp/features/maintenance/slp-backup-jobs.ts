import { slurpAccountRowIsCreator } from "../../../../../shared/src/slp/slp-audience-characters.js";
import { claimSlurpBackup } from "../../base/locking/slp-operation-lock.js";
import { pauseNoodleAutoPost } from "../feed/slp-feed-contract.js";
import { pauseSlpRefreshScheduler } from "../feed/slp-feed-contract.js";
import { listCreatorMediaFiles, removeAllCreatorMedia, restoreCreatorMediaFile } from "../../base/media/slp-media.js";
import { loadSlurpWorldClock } from "../../data/settings/slp-world-clock-storage.js";
import { slurpWorldNowMs, slurpWorldOffsetMs } from "../../../../../shared/src/slp/slp-world-clock.js";
import { type StoredZipEntry, jsonEntry, writeStoredZip, readStoredZip } from "../../modules/maintenance/slp-backup.js";
import { slpFiles } from "../../base/host/slp-package-files.js";
import type { FastifyInstance } from "fastify";
import { migrateSlurpSupportThreads } from "../../data/messages/slp-support-migration.js";
import type { SlpRouteDeps } from "../viewer/slp-viewer-contract.js";

/**
 * The backup/restore engine. Jobs, inspections, and the archive sweep timer live here and are
 * created once, when the maintenance routes mount.
 */
export function createSlpBackupJobs(app: FastifyInstance, deps: SlpRouteDeps) {
  const { noodle } = deps;
  // Backup: export and restore
  //
  // Both directions run as jobs rather than one long request: a real install carries thousands of
  // rows and every generated image, which takes far longer than a browser will wait. The client
  // starts a job, polls it, then downloads or reads the result.
  //
  // The archive format is shared with legacy Slurp on purpose. Its data files are named for
  // logical entities ("accounts", "posts"), not for physical tables, so a legacy export restores
  // into this package even though every table was renamed from slurp_* to slurp2_*.

  type BackupJob = {
    id: string;
    kind: "export" | "restore";
    state: string;
    stage: string;
    detail: string;
    creators: number;
    posts: number;
    interactions: number;
    mediaFiles: number;
    mediaCompleted: number;
    mediaBytes: number;
    archiveBytes: number;
    skipped: string[];
    error: string | null;
    filePath: string | null;
    terminalAt: number | null;
  };

  const backupJobs = new Map<string, BackupJob>();
  type RestoreInspection = {
    id: string;
    filePath: string;
    expiresAt: number;
    summary: ReturnType<typeof inspectRestoreArchive>["summary"];
  };
  const restoreInspections = new Map<string, RestoreInspection>();
  const BACKUP_RETENTION_MS = 24 * 60 * 60 * 1000;
  const RESTORE_INSPECTION_RETENTION_MS = 15 * 60 * 1000;
  const BACKUP_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
  // Archives waiting for download and uploads waiting for Apply, in Slurp's own folder.
  const BACKUP_FOLDER = "backups/";
  const BACKUP_FILE_PREFIX = `${BACKUP_FOLDER}slurp2-backup-`;
  const RESTORE_INSPECTION_PREFIX = `${BACKUP_FOLDER}slurp2-restore-inspection-`;
  const removeArchive = (path: string) =>
    slpFiles()
      .remove(path)
      .catch(() => false);
  // Archives still being written. An export names its file on the job only once it is whole, and each piece it
  // appends would recreate a file the sweep removed, so the job would hand out the end of an archive.
  const writingArchives = new Set<string>();

  async function sweepBackupArchives() {
    const now = Date.now();
    for (const [id, job] of backupJobs) {
      if (job.terminalAt === null || now - job.terminalAt < BACKUP_RETENTION_MS) continue;
      if (job.filePath) await removeArchive(job.filePath);
      backupJobs.delete(id);
    }
    for (const [id, inspection] of restoreInspections) {
      if (now < inspection.expiresAt) continue;
      await removeArchive(inspection.filePath);
      restoreInspections.delete(id);
    }
    // Asked for each file after the listing, so an export that started or finished since then is kept.
    const isLive = (path: string) =>
      writingArchives.has(path) ||
      [...backupJobs.values()].some((job) => job.filePath === path) ||
      [...restoreInspections.values()].some((inspection) => inspection.filePath === path);
    for (const { path } of await slpFiles().list(BACKUP_FOLDER)) {
      if (
        (!path.startsWith(BACKUP_FILE_PREFIX) && !path.startsWith(RESTORE_INSPECTION_PREFIX)) ||
        !path.endsWith(".zip")
      )
        continue;
      if (isLive(path)) continue;
      await removeArchive(path);
    }
  }

  // Sweep orphaned archives once at startup and again each hour. The timer is unref'd so a
  // deactivated package never keeps the host process alive, and sweeps are idempotent.
  // A reload (sideload, update) builds a new instance in the same process, and the old timer swept
  // with its own empty job map, deleting the new instance's live archives. One timer per process:
  // the newest instance replaces the previous one, across bundle copies too (hence globalThis).
  void sweepBackupArchives().catch(() => undefined);
  const sweepSlot = globalThis as { __slurp2BackupSweepTimer?: ReturnType<typeof setInterval> };
  clearInterval(sweepSlot.__slurp2BackupSweepTimer);
  const backupSweepTimer = setInterval(
    () => void sweepBackupArchives().catch(() => undefined),
    BACKUP_SWEEP_INTERVAL_MS,
  );
  backupSweepTimer.unref();
  sweepSlot.__slurp2BackupSweepTimer = backupSweepTimer;

  const newBackupJob = (kind: "export" | "restore", detail: string): BackupJob => ({
    id: globalThis.crypto.randomUUID(),
    kind,
    state: "queued",
    stage: "queued",
    detail,
    creators: 0,
    posts: 0,
    interactions: 0,
    mediaFiles: 0,
    mediaCompleted: 0,
    mediaBytes: 0,
    archiveBytes: 0,
    skipped: [],
    error: null,
    filePath: null,
    terminalAt: null,
  });

  const failJob = (job: BackupJob, error: unknown) => {
    job.state = "error";
    job.stage = "error";
    job.error = error instanceof Error ? error.message : String(error);
    job.detail = job.error;
    job.terminalAt = Date.now();
  };

  /** Run a job body while the data is held still, releasing every lock in reverse order. */
  const runExclusive = async (job: BackupJob, body: () => Promise<void>) => {
    const release = claimSlurpBackup();
    if (!release) {
      failJob(job, "Slurp data is busy. Try again shortly.");
      return;
    }
    const releaseScheduler = await pauseNoodleAutoPost();
    const releaseRefreshScheduler = await pauseSlpRefreshScheduler();
    try {
      await body();
    } catch (error) {
      failJob(job, error);
    } finally {
      releaseRefreshScheduler();
      releaseScheduler();
      release();
    }
  };

  /** Write the whole archive for `job` to `filePath` in Slurp's folder. Callers own exclusivity (`runExclusive`). */
  const writeBackupArchive = async (job: BackupJob, filePath: string) => {
    const files = slpFiles();
    job.state = "preparing";
    job.stage = "reading-data";
    job.detail = "Reading Slurp database records.";
    const backup = await noodle.exportSlurpBackup();
    job.creators = backup.tables.accounts.filter(slurpAccountRowIsCreator).length;
    job.posts = backup.tables.posts.length;
    job.interactions = backup.tables.interactions.length;
    const mediaFiles = await listCreatorMediaFiles();
    job.mediaFiles = mediaFiles.length;
    job.stage = "writing-archive";
    job.state = "writing";
    job.detail = `Writing archive. ${mediaFiles.length} media file${mediaFiles.length === 1 ? "" : "s"} found.`;
    const entries: StoredZipEntry[] = [
      {
        name: "manifest.json",
        read: async () =>
          jsonEntry("manifest.json", {
            format: "marinara-slurp-backup",
            formatVersion: 1,
            sourcePackage: "slurp2",
            exportedAt: new Date().toISOString(),
            dataFiles: Object.keys(backup.tables),
            mediaIncluded: true,
            // A checkpoint restore checks both against what the archive holds.
            mediaCount: mediaFiles.length,
            world: { nowMs: slurpWorldNowMs(), offsetMs: slurpWorldOffsetMs() },
          }).data,
      },
      {
        name: "data/app-settings.json",
        read: async () => jsonEntry("data/app-settings.json", backup.settings).data,
      },
      ...Object.entries(backup.tables).map(([name, rows]) => ({
        name: `data/${name}.json`,
        read: async () => jsonEntry(`data/${name}.json`, rows).data,
      })),
      ...mediaFiles.map((media) => ({
        name: media.relativePath,
        read: async () => {
          const bytes = await files.read(media.path);
          if (!bytes) throw new Error(`${media.relativePath} was removed while the backup was being written.`);
          return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        },
      })),
    ];
    // The archive is written in pieces, so start from no file.
    // ponytail: api.files takes no file mode, so an archive (or checkpoint) no longer gets the owner-only 0600 it had
    // in the data folder; the Engine's store sets its permissions. Pass a private flag once api.files offers one.
    writingArchives.add(filePath);
    try {
      await files.remove(filePath);
      await writeStoredZip(
        (chunk) => files.append(filePath, chunk),
        entries,
        ({ index, total, bytes, name }) => {
          job.mediaCompleted = Math.max(0, index - (entries.length - mediaFiles.length));
          if (name.startsWith("media/")) job.mediaBytes += bytes;
          job.detail = `Writing ${index} of ${total} archive entries. Last: ${name}`;
        },
      );
      job.filePath = filePath;
    } finally {
      writingArchives.delete(filePath);
    }
    job.archiveBytes = (await files.stat(filePath))?.size ?? 0;
  };

  const createBackupJob = async () => {
    const job = newBackupJob("export", "Waiting for the backup worker.");
    backupJobs.set(job.id, job);
    void runExclusive(job, async () => {
      await writeBackupArchive(job, `${BACKUP_FILE_PREFIX}${job.id}.zip`);
      job.stage = "completed";
      job.state = "completed";
      job.terminalAt = Date.now();
      job.detail = `Backup ready. ${job.archiveBytes} bytes written.`;
    }).catch((error) => failJob(job, error));
    return job;
  };

  function inspectRestoreArchive(archive: Buffer) {
    const entries = readStoredZip(archive);
    const byName = new Map(entries.map((entry) => [entry.name, entry.data]));
    const manifestRaw = byName.get("manifest.json");
    if (!manifestRaw) throw new Error("This archive has no manifest.json and is not a Slurp backup.");
    const manifest = JSON.parse(manifestRaw.toString("utf8")) as {
      format?: string;
      formatVersion?: number;
      sourcePackage?: string;
      exportedAt?: string;
      mediaCount?: number;
      world?: { nowMs?: number; offsetMs?: number };
    };
    if (manifest.format !== "marinara-slurp-backup") throw new Error("This file is not a Slurp backup.");
    if (manifest.formatVersion !== 1) {
      throw new Error(`This backup uses format version ${manifest.formatVersion}, which this build cannot read.`);
    }
    if (manifest.sourcePackage !== "slurp" && manifest.sourcePackage !== "slurp2") {
      throw new Error(`This backup came from ${manifest.sourcePackage ?? "an unknown package"}.`);
    }
    const readJson = (name: string): unknown => {
      const raw = byName.get(name);
      if (!raw) return null;
      try {
        return JSON.parse(raw.toString("utf8"));
      } catch {
        throw new Error(`Archive entry ${name} is not valid JSON.`);
      }
    };
    const tables: Record<string, unknown[]> = {};
    for (const name of byName.keys()) {
      if (!name.startsWith("data/") || !name.endsWith(".json")) continue;
      const logicalName = name.slice("data/".length, -".json".length);
      if (logicalName === "app-settings") continue;
      const rows = readJson(name);
      if (Array.isArray(rows)) tables[logicalName] = rows;
    }
    const settingsBlob = readJson("data/app-settings.json");
    const settings =
      settingsBlob && typeof settingsBlob === "object" && !Array.isArray(settingsBlob)
        ? (settingsBlob as Record<string, string>)
        : {};
    const mediaEntries = [...byName.entries()].filter(([name]) => name.startsWith("media/"));
    return {
      manifest,
      tables,
      settings,
      mediaEntries,
      summary: {
        sourcePackage: manifest.sourcePackage,
        exportedAt: manifest.exportedAt ?? null,
        creators: (tables.accounts ?? []).filter(slurpAccountRowIsCreator).length,
        posts: tables.posts?.length ?? 0,
        interactions: tables.interactions?.length ?? 0,
        mediaFiles: mediaEntries.length,
        mediaBytes: mediaEntries.reduce((total, [, data]) => total + data.length, 0),
        hasSlurp2Settings: Object.keys(settings).some((key) => key.startsWith("slurp2.")),
      },
    };
  }

  /** Replace all Slurp data with `archive`. Callers own exclusivity (`runExclusive`). */
  const applyRestoreArchive = async (job: BackupJob, archive: Buffer, importSettings: boolean, keepPaused = false) => {
    job.state = "preparing";
    job.stage = "reading-archive";
    job.detail = "Reading the backup archive.";
    const inspection = inspectRestoreArchive(archive);
    const { tables, settings, mediaEntries } = inspection;
    job.creators = (tables.accounts ?? []).filter(slurpAccountRowIsCreator).length;
    job.posts = tables.posts?.length ?? 0;
    job.interactions = tables.interactions?.length ?? 0;
    job.stage = "writing-data";
    job.state = "writing";
    job.detail = `Restoring ${job.creators} creator${job.creators === 1 ? "" : "s"} and ${job.posts} post${job.posts === 1 ? "" : "s"}.`;
    const result = await noodle.importSlurpBackup({ settings, tables, importSettings });
    job.skipped = result.skipped;
    // The archive's world offset is in the database now: load it before anything else reads the clock.
    await loadSlurpWorldClock(app.db);
    // The archive's settings carry their own paused flag; the timeline jobs keep Slurp stopped until they finish.
    if (keepPaused) await noodle.updateSlurpSettings({ paused: true });
    // An older backup keeps Slurp Support's lines inside persona chats; give them Support's own threads.
    await migrateSlurpSupportThreads(app.db);
    job.stage = "writing-media";
    job.detail = "Restoring media files.";
    job.mediaFiles = mediaEntries.length;
    // Media is replaced wholesale alongside the rows it belongs to, so a restore cannot leave
    // images from the previous data set attached to posts that no longer exist.
    await removeAllCreatorMedia();
    for (const [name, data] of mediaEntries) {
      if (await restoreCreatorMediaFile(name, data)) {
        job.mediaCompleted += 1;
        job.mediaBytes += data.length;
      } else {
        job.skipped.push(name);
      }
    }
    // The archive carries its own world offset; bring the process in line with the restored data.
    await loadSlurpWorldClock(app.db);
    return inspection;
  };

  const createRestoreJob = (archive: Buffer, importSettings: boolean) => {
    const job = newBackupJob("restore", "Waiting for the restore worker.");
    backupJobs.set(job.id, job);
    void runExclusive(job, async () => {
      await applyRestoreArchive(job, archive, importSettings);
      job.stage = "completed";
      job.state = "completed";
      job.terminalAt = Date.now();
      job.detail = `Restore complete. ${job.creators} creators, ${job.posts} posts, ${job.mediaCompleted} media files.`;
    }).catch((error) => failJob(job, error));
    return job;
  };

  return {
    backupJobs,
    restoreInspections,
    RESTORE_INSPECTION_RETENTION_MS,
    RESTORE_INSPECTION_PREFIX,
    createBackupJob,
    inspectRestoreArchive,
    createRestoreJob,
    // The timeline jobs (slp-timeline-jobs.ts) compose these inside their own exclusive run.
    newBackupJob,
    failJob,
    runExclusive,
    writeBackupArchive,
    applyRestoreArchive,
  };
}

export type SlpBackupJobs = ReturnType<typeof createSlpBackupJobs>;
