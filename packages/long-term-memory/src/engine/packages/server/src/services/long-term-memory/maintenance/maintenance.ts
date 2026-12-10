import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import { createInterface } from "node:readline";
import { basename, dirname, relative } from "node:path";
import { z } from "zod";
import {
  ltmEventSchema,
  ltmIndexStateSchema,
  type LtmIndexHealth,
  type LtmIntegrityIssue,
  type LtmIntegrityResponse,
  type LtmNote,
  type LtmRepairAction,
  type LtmRepairResponse,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { chunkNotes, stableJsonHash } from "../recall/chunking.js";
import { ltmIndexStatePath, markLtmIndexesVerified } from "../persistence/index-state.js";
import { isEnoent, nowIso } from "../ltm-utils.js";
import { logger } from "../package-runtime.js";
import {
  getLongTermMemoryDirectories,
  getLongTermMemoryRoot,
  LTM_VAULT_FOLDERS,
  notePathForId,
  safeJoin,
  vaultFolderForNoteType,
} from "../persistence/paths.js";
import {
  longTermMemoryRecallIndexPath,
  parseLtmRecallIndex,
  rebuildLongTermMemoryIndexes,
  waitForScheduledLtmIndexRebuild,
} from "../recall/rebuild.js";
import { getLtmGlobalSettings, ltmGeneratedStopWords } from "../settings.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { parseStoredLtmNote } from "../persistence/stored-note.js";
import { withLtmVaultLock } from "../persistence/vault-lock.js";
import { invalidateLtmVaultSnapshot } from "../persistence/vault-snapshot.js";
import { equivalentLtmForkAvailability } from "../extraction/scoped-targets.js";

type VaultFile = {
  folder: (typeof LTM_VAULT_FOLDERS)[number];
  path: string;
};

async function listVaultFiles(root: string): Promise<VaultFile[]> {
  const vault = getLongTermMemoryDirectories(root).vault;
  const files: VaultFile[] = [];
  for (const folder of LTM_VAULT_FOLDERS) {
    const folderPath = safeJoin(vault, folder);
    const entries = await readdir(folderPath, { withFileTypes: true }).catch((error) => {
      if (isEnoent(error)) return [];
      throw error;
    });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith(".json")) {
        files.push({ folder, path: safeJoin(folderPath, entry.name) });
      }
    }
  }
  return files;
}

function publicPath(root: string, path: string) {
  return relative(root, path)
    .split(/[\\/]+/)
    .join("/");
}

async function checkEventLog(root: string, issues: LtmIntegrityIssue[]) {
  const path = getLongTermMemoryDirectories(root).eventLog;
  const displayPath = publicPath(root, path);
  let eventCount = 0;
  let index = 0;
  try {
    for await (const line of createInterface({ input: createReadStream(path, "utf8"), crlfDelay: Infinity })) {
      index += 1;
      if (!line.trim()) continue;
      try {
        ltmEventSchema.parse(JSON.parse(line));
        eventCount += 1;
      } catch (error) {
        issues.push({
          severity: "error",
          code: "malformed_event",
          path: displayPath,
          message:
            error instanceof Error ? `Line ${index}: ${error.message}` : `Line ${index}: Event failed validation.`,
        });
      }
    }
  } catch (error) {
    if (isEnoent(error)) return 0;
    logger.error(error, "[ltm] Event log unreadable at %s", displayPath);
    issues.push({
      severity: "error",
      code: "event_log_unreadable",
      path: displayPath,
      // A read failure's message names the absolute path.
      message: "Event log could not be read. Details are in the server log.",
    });
  }
  return eventCount;
}

async function checkRecallIndex(root: string, notes: LtmNote[], issues: LtmIntegrityIssue[]): Promise<LtmIndexHealth> {
  const recallPath = longTermMemoryRecallIndexPath(root);
  const statePath = ltmIndexStatePath(root);
  const displayRecallPath = publicPath(root, recallPath);
  let index: ReturnType<typeof parseLtmRecallIndex>;
  try {
    index = parseLtmRecallIndex(JSON.parse(await readFile(recallPath, "utf8")));
  } catch (error) {
    if (isEnoent(error)) {
      if (notes.length > 0) {
        issues.push({
          severity: "warning",
          code: "indexes_not_built",
          path: displayRecallPath,
          message: "Long-term memory indexes have not been built for the current vault.",
        });
      }
      return "not_built";
    }
    logger.warn(error, "[ltm] Recall index could not be validated");
    issues.push({
      severity: "error",
      code: "recall_index_unreadable",
      path: displayRecallPath,
      message: "The long-term memory recall index cannot be read or validated.",
    });
    return "corrupt";
  }

  let health: LtmIndexHealth = "healthy";
  const stopWords = ltmGeneratedStopWords(await getLtmGlobalSettings(root));
  const sourceHash = stableJsonHash(chunkNotes(notes, { includeSourceNotes: false, stopWords }));
  if (index.sourceHash !== sourceHash) {
    health = "stale";
    issues.push({
      severity: "warning",
      code: "index_source_hash_mismatch",
      path: displayRecallPath,
      message: "Recall index source hash does not match the current vault content.",
    });
  }

  let state;
  try {
    state = ltmIndexStateSchema.parse(JSON.parse(await readFile(statePath, "utf8")));
  } catch (error) {
    if (isEnoent(error)) {
      issues.push({
        severity: "warning",
        code: "index_state_missing",
        path: publicPath(root, statePath),
        message: "Recall index state is missing; rebuild indexes to restore freshness tracking.",
      });
      return health === "healthy" ? "degraded" : health;
    }
    logger.warn(error, "[ltm] Recall index state could not be validated");
    issues.push({
      severity: "error",
      code: "index_state_unreadable",
      path: publicPath(root, statePath),
      message: "Recall index state cannot be read or validated.",
    });
    return "corrupt";
  }

  // A write that left the indexed text alone marks the index dirty all the same: as recall's load does, clear that.
  if (state.dirty && health === "healthy") {
    state = (await markLtmIndexesVerified(root, state.revision).catch(() => null)) ?? state;
  }
  if (state.dirty) {
    health = "stale";
    issues.push({
      severity: "warning",
      code: "indexes_dirty",
      path: publicPath(root, statePath),
      message: "The vault changed after the recall index was built.",
    });
  }
  if (state.rebuildState === "failed") {
    health = "stale";
    issues.push({
      severity: "warning",
      code: "index_rebuild_failed",
      path: publicPath(root, statePath),
      message: state.error ?? "The latest index rebuild failed.",
    });
  } else if (state.rebuildState === "building" && health === "healthy") {
    health = "degraded";
    issues.push({
      severity: "info",
      code: "index_rebuild_in_progress",
      path: publicPath(root, statePath),
      message: "The recall index is being rebuilt.",
    });
  }
  return health;
}

export async function checkLongTermMemoryIntegrity(root = getLongTermMemoryRoot()): Promise<LtmIntegrityResponse> {
  // A rebuild a write scheduled would otherwise show as a stale index until it runs.
  await waitForScheduledLtmIndexRebuild(root);
  return withLtmVaultLock(root, () => checkLongTermMemoryIntegrityUnlocked(root));
}

async function checkLongTermMemoryIntegrityUnlocked(root: string): Promise<LtmIntegrityResponse> {
  const issues: LtmIntegrityIssue[] = [];
  const notesById = new Map<string, LtmNote>();

  for (const file of await listVaultFiles(root)) {
    const displayPath = publicPath(root, file.path);
    try {
      const note = parseStoredLtmNote(JSON.parse(await readFile(file.path, "utf8")));
      if (notesById.has(note.id)) {
        issues.push({
          severity: "error",
          code: "duplicate_note_id",
          path: displayPath,
          noteId: note.id,
          message: `More than one vault file contains note ID ${note.id}.`,
        });
      } else {
        notesById.set(note.id, note);
      }
      if (vaultFolderForNoteType(note.type) !== file.folder) {
        issues.push({
          severity: "error",
          code: "folder_type_mismatch",
          path: displayPath,
          noteId: note.id,
          message: `Note type ${note.type} belongs in ${vaultFolderForNoteType(note.type)}.`,
        });
      }
      const expectedPath = notePathForId(note.id, note.type, root);
      if (expectedPath !== file.path) {
        issues.push({
          severity: "warning",
          code: "path_id_mismatch",
          path: displayPath,
          noteId: note.id,
          message: `Filename should be ${basename(expectedPath)}.`,
        });
      }
    } catch (error) {
      logger.warn(error, "[ltm] Malformed note at %s", displayPath);
      issues.push({
        severity: "error",
        code: "malformed_note",
        path: displayPath,
        // A parse or schema error describes the note; a read failure's message names the absolute path.
        message:
          error instanceof SyntaxError || error instanceof z.ZodError
            ? error.message
            : `Note file ${displayPath} could not be read or validated. Details are in the server log.`,
      });
    }
  }

  for (const note of notesById.values()) {
    for (const link of note.links) {
      if (!notesById.has(link.target)) {
        issues.push({
          severity: "warning",
          code: "missing_link_target",
          noteId: note.id,
          message: `Link target ${link.target} does not exist.`,
        });
      }
    }
  }

  const notes = [...notesById.values()].sort((a, b) => a.id.localeCompare(b.id));
  issues.push(...noteForkIssues(notes));
  const eventCount = await checkEventLog(root, issues);
  const health = await checkRecallIndex(root, notes, issues);
  const boundedIssues = issues.slice(0, 10_000);
  return {
    ok:
      !issues.some((issue) => issue.severity === "error") &&
      (health === "healthy" || (health === "not_built" && notes.length === 0)),
    health,
    checkedAt: nowIso(),
    noteCount: notes.length,
    eventCount,
    issues: boundedIssues,
  };
}

function titleCaseFromIdentifier(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function stripImportPrefix(value: string) {
  return value
    .replace(/^source_import_(character|lorebook|chat)_/, "")
    .replace(/^scene_import_(character|lorebook|chat)_/, "")
    .replace(/_[a-f0-9]{10}$/i, "");
}

function importedSourceTitleFromNote(note: LtmNote) {
  const evidence = note.sections.source?.evidence ?? [];
  const chatName = evidence
    .find((entry) => entry.startsWith("chat_name:"))
    ?.slice("chat_name:".length)
    .trim();
  const messageRange = evidence
    .find((entry) => entry.startsWith("message_range:"))
    ?.slice("message_range:".length)
    .trim();
  if (note.tags.includes("imported_chat") && chatName) {
    return messageRange ? `${chatName}, msgs ${messageRange}` : chatName;
  }
  const name = titleCaseFromIdentifier(stripImportPrefix(note.id));
  if (note.tags.includes("imported_character")) return `Character \u2014 ${name}`;
  if (note.tags.includes("imported_lorebook")) return `Lorebook \u2014 ${name}`;
  return name || "Imported source";
}

function noteText(note: LtmNote) {
  return Object.values(note.sections)
    .map((section) => section.text.trim())
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function forkSimilarity(left: string, right: string) {
  const leftTokens = new Set(left.split(" ").filter((token) => token.length >= 3));
  const rightTokens = new Set(right.split(" ").filter((token) => token.length >= 3));
  if (!leftTokens.size || !rightTokens.size) return 0;
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  return shared / Math.min(leftTokens.size, rightTokens.size);
}

function noteForkIssues(notes: LtmNote[]): LtmIntegrityIssue[] {
  const issues: LtmIntegrityIssue[] = [];
  for (let index = 0; index < notes.length; index += 1) {
    const left = notes[index]!;
    if (left.status === "archived" || (left.type !== "thread" && left.type !== "world")) continue;
    const leftText = noteText(left);
    for (const right of notes.slice(index + 1)) {
      if (right.status === "archived" || right.type !== left.type || left.id === right.id) continue;
      if (!equivalentLtmForkAvailability(left, right)) continue;
      if (forkSimilarity(leftText, noteText(right)) < 0.72) continue;
      issues.push({
        severity: "warning",
        code: "note_fork_review_required",
        noteId: left.id,
        message: `Note ${left.id} closely matches ${right.id}; review with the out-of-band note repair workflow before merging.`,
      });
    }
  }
  return issues;
}

async function quarantineMalformedNotes(root: string) {
  const quarantineRoot = safeJoin(root, `quarantine/malformed-${Date.now()}-${randomUUID()}`);
  let moved = 0;
  for (const file of await listVaultFiles(root)) {
    try {
      parseStoredLtmNote(JSON.parse(await readFile(file.path, "utf8")));
    } catch {
      const target = safeJoin(quarantineRoot, `${file.folder}/${basename(file.path)}`);
      await mkdir(dirname(target), { recursive: true });
      await rename(file.path, target);
      // Drop the parsed snapshot as each note leaves the vault so the next read and the
      // rebuild below see the quarantine even when a healthy snapshot was already warm.
      invalidateLtmVaultSnapshot(root);
      moved += 1;
    }
  }
  return moved;
}

async function rebuildCurrentIndexes(root: string) {
  return rebuildLongTermMemoryIndexes({ root });
}

export async function repairLongTermMemory(
  actions: LtmRepairAction[],
  root = getLongTermMemoryRoot(),
): Promise<LtmRepairResponse> {
  return withLtmVaultLock(root, async () => {
    let quarantined = 0;
    let backfilled = 0;
    if (actions.includes("quarantine_malformed_notes")) {
      quarantined = await quarantineMalformedNotes(root);
    }
    if (actions.includes("backfill_imported_source_titles")) {
      const storage = new LongTermMemoryStorage(root);
      for (const note of await storage.listNotes({ type: "source" })) {
        if (note.title?.trim() || !note.tags.some((tag) => tag.startsWith("imported_"))) continue;
        await storage.updateNote(note.id, { title: importedSourceTitleFromNote(note) });
        backfilled += 1;
      }
    }

    const rebuildNeeded = actions.includes("rebuild_indexes") || quarantined > 0 || backfilled > 0;
    const rebuilt = rebuildNeeded ? await rebuildCurrentIndexes(root) : null;
    const results: LtmRepairResponse["actions"] = actions.map((action) => {
      if (action === "rebuild_indexes") {
        return { action, result: "rebuilt", count: rebuilt?.chunkCount ?? 0 };
      }
      if (action === "quarantine_malformed_notes") {
        return {
          action,
          result: quarantined > 0 ? "quarantined" : "no_malformed_notes",
          count: quarantined,
        };
      }
      return {
        action,
        result: backfilled > 0 ? "backfilled" : "no_titles_to_backfill",
        count: backfilled,
      };
    });
    logger.info("[ltm] Completed maintenance repair with %d action(s)", results.length);
    return {
      repairedAt: nowIso(),
      actions: results,
      integrity: await checkLongTermMemoryIntegrity(root),
    };
  });
}
