import {
  ltmDebugEventSchema,
  type LtmDebugEvent,
  type LtmDebugPhase,
  type LtmDebugStatus,
  type LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { isEnoent, record, records, type LooseRecord } from "../ltm-utils.js";
import {
  getLongTermMemoryDirectories,
  getLongTermMemoryRoot,
  LTM_VAULT_FOLDERS,
  safeJoin,
} from "../persistence/paths.js";
import { logger } from "../package-runtime.js";
import { withLtmVaultLock } from "../persistence/vault-lock.js";
import { readJsonFile, writeJsonAtomic } from "../persistence/atomic-json.js";
import { appendText, readBytes, readText, removePath, statPath, writeText } from "../persistence/package-files.js";

export type LtmDebugEventInput = Omit<LtmDebugEvent, "id" | "ts" | "operationId" | "error"> & {
  operationId?: string;
  error?: unknown;
  root?: string;
  /** The memory text a recall sent. Kept in `details` as pieces, as much of it as fits beside the rest. */
  sentText?: string;
};

export const LTM_DEBUG_MAX_EVENT_BYTES = 64 * 1024;
export const LTM_DEBUG_MAX_LOG_BYTES = 2 * 1024 * 1024;
// A full log is cut back to this size, so the lines after a trim are plain appends instead of rewrites.
export const LTM_DEBUG_TRIM_TARGET_BYTES = (LTM_DEBUG_MAX_LOG_BYTES * 3) / 4;
const MAX_NESTED_STRING_LENGTH = 2_000;
/** A longer array in `details` is cut to this many items. */
export const LTM_DEBUG_MAX_ARRAY_ITEMS = 80;
const MAX_OBJECT_KEYS = 80;
const MAX_OBJECT_DEPTH = 5;
const MAX_SENT_TEXT_BYTES = LTM_DEBUG_MAX_EVENT_BYTES / 2;
const SENT_TEXT_PIECE_LENGTH = 1_000;
const writes = new Map<string, Promise<void>>();

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function boundUnknown(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return truncate(value, MAX_NESTED_STRING_LENGTH);
  if (value == null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint" || typeof value === "symbol" || typeof value === "function")
    return truncate(String(value), MAX_NESTED_STRING_LENGTH);
  if (depth >= MAX_OBJECT_DEPTH) return "[truncated]";
  if (Array.isArray(value))
    return value.slice(0, LTM_DEBUG_MAX_ARRAY_ITEMS).map((item) => boundUnknown(item, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, MAX_OBJECT_KEYS)
        .map(([key, item]) => [truncate(key, 240), boundUnknown(item, depth + 1)]),
    );
  return truncate(String(value), MAX_NESTED_STRING_LENGTH);
}

function serialize(error: unknown) {
  if (!(error instanceof Error)) return { message: truncate(String(error), 2_000) };
  const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
  return {
    name: truncate(error.name, 120),
    message: truncate(error.message, 2_000),
    stack: error.stack ? truncate(error.stack, 6_000) : undefined,
    code: code ? truncate(code, 120) : undefined,
  };
}

function boundedFields(fields: Omit<LtmDebugEventInput, "root" | "operationId" | "error" | "sentText">) {
  return {
    ...fields,
    action: truncate(fields.action, 120),
    message: fields.message === undefined ? undefined : truncate(fields.message, 2_000),
    source: fields.source === undefined ? undefined : truncate(fields.source, 120),
    sourceId: fields.sourceId === undefined ? undefined : truncate(fields.sourceId, 240),
    mutationIds: fields.mutationIds?.slice(0, 100),
    counts: fields.counts
      ? Object.fromEntries(
          Object.entries(fields.counts)
            .slice(0, MAX_OBJECT_KEYS)
            .map(([key, value]) => [truncate(key, 240), value]),
        )
      : undefined,
    diagnostics: fields.diagnostics
      ?.slice(0, LTM_DEBUG_MAX_ARRAY_ITEMS)
      .map((item) => boundUnknown(item) as Record<string, unknown>),
    provider: fields.provider === undefined ? undefined : truncate(fields.provider, 120),
    model: fields.model === undefined ? undefined : truncate(fields.model, 240),
    details: fields.details ? (boundUnknown(fields.details) as Record<string, unknown>) : undefined,
    chatId: fields.chatId === undefined ? undefined : truncate(fields.chatId, 200),
    uiSummary: fields.uiSummary === undefined ? undefined : truncate(fields.uiSummary, 4_000),
  };
}

// An event over the size limit loses all its details, so the text only takes room the rest of the event leaves.
function withSentText(event: LtmDebugEvent, text: string, unlistedNoteIds: string[]): LtmDebugEvent {
  const sentText: string[] = [];
  const add = (cut: boolean) => ({
    ...event,
    details: {
      ...event.details,
      sentText,
      ...(cut ? { sentTextCut: true } : {}),
      // Deleting one of these must find the text too, although the cut `selected` list does not name them.
      ...(unlistedNoteIds.length ? { sentTextNoteIds: unlistedNoteIds } : {}),
    },
  });
  let room = Math.min(
    MAX_SENT_TEXT_BYTES,
    LTM_DEBUG_MAX_EVENT_BYTES - Buffer.byteLength(`${JSON.stringify(add(true))}\n`),
  );
  for (let start = 0; start < text.length;) {
    let end = start + SENT_TEXT_PIECE_LENGTH;
    // A piece never ends inside a character that takes two code units, because the kept text can end there.
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1]!)) end -= 1;
    const piece = text.slice(start, end);
    room -= Buffer.byteLength(JSON.stringify(piece)) + 1;
    // Without room for one piece the added fields alone could push the event over its limit.
    if (room < 0) return sentText.length ? add(true) : event;
    sentText.push(piece);
    start = end;
  }
  return add(false);
}

function compactEvent(event: LtmDebugEvent) {
  let bounded = event;
  let line = `${JSON.stringify(bounded)}\n`;
  if (Buffer.byteLength(line) <= LTM_DEBUG_MAX_EVENT_BYTES) return line;
  bounded = ltmDebugEventSchema.parse({
    ...bounded,
    diagnostics: bounded.diagnostics?.length ? [{ truncated: true }] : undefined,
    details: bounded.details ? { truncated: true } : undefined,
    uiSummary: bounded.uiSummary ? truncate(bounded.uiSummary, 1_000) : undefined,
    error: bounded.error
      ? {
          ...bounded.error,
          stack: bounded.error.stack ? "[truncated]" : undefined,
        }
      : undefined,
  });
  line = `${JSON.stringify(bounded)}\n`;
  if (Buffer.byteLength(line) <= LTM_DEBUG_MAX_EVENT_BYTES) return line;
  bounded = ltmDebugEventSchema.parse({
    id: bounded.id,
    ts: bounded.ts,
    operationId: bounded.operationId,
    phase: bounded.phase,
    action: bounded.action,
    status: bounded.status,
    ...(bounded.durationMs === undefined ? {} : { durationMs: bounded.durationMs }),
    ...(bounded.error
      ? {
          error: {
            name: bounded.error.name,
            message: truncate(bounded.error.message, 1_000),
            code: bounded.error.code,
          },
        }
      : {}),
  });
  line = `${JSON.stringify(bounded)}\n`;
  return line;
}

function newestCompleteLines(content: string, byteBudget: number) {
  const lines = content.split("\n").filter(Boolean);
  const kept: string[] = [];
  let bytes = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = `${lines[index]}\n`;
    const lineBytes = Buffer.byteLength(line);
    if (bytes + lineBytes > byteBudget) break;
    kept.push(line);
    bytes += lineBytes;
  }
  return kept.reverse().join("");
}

async function appendBounded(path: string, line: string) {
  const lineBytes = Buffer.byteLength(line);
  const currentBytes = await statPath(path).then(
    (info) => info?.size ?? 0,
    () => 0,
  );
  if (currentBytes + lineBytes <= LTM_DEBUG_MAX_LOG_BYTES) {
    await appendText(path, line);
    return;
  }
  const content = await readText(path).catch((error) => {
    if (isEnoent(error)) return "";
    throw error;
  });
  await writeText(path, `${newestCompleteLines(content, LTM_DEBUG_TRIM_TARGET_BYTES - lineBytes)}${line}`);
}

async function queueWrite(path: string, operation: () => Promise<void>) {
  const previous = writes.get(path) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(operation);
  writes.set(path, next);
  try {
    await next;
  } finally {
    if (writes.get(path) === next) writes.delete(path);
  }
}

function queueAppend(path: string, line: string) {
  return queueWrite(path, () => appendBounded(path, line));
}

function removeSentText(details: LooseRecord) {
  delete details.sentText;
  delete details.sentTextCut;
  details.sentTextRemoved = true;
}

const DIAGNOSTIC_FACTS = ["severity", "code", "candidateIndex", "mutationId", "noteId", "truncated"];
const DROPPED_CANDIDATE_FACTS = ["index", "reason", "validatorCode", "recovery"];

/** The reason a model reply could not be read quotes the start of that reply. */
const quotesReply = (error: LooseRecord | undefined) =>
  error?.code === "ltm_model_output_unusable" && String(error.message).includes('"');

/** Takes the model's words out of an extraction event and leaves its ids, counts, codes and statuses. */
function removeExtractionText(event: LooseRecord) {
  const before = JSON.stringify(event);
  const keepOnly = (row: LooseRecord, facts: string[]) => {
    for (const key of Object.keys(row)) if (!facts.includes(key)) delete row[key];
  };
  const details = record(event.details);
  if (details) {
    delete details.responseSnippet;
    delete details.summary;
    for (const rejected of records(details.rejectedSubjectIds)) delete rejected.subjectId;
    for (const candidate of records(record(details.extractionOutcome)?.droppedCandidates))
      keepOnly(candidate, DROPPED_CANDIDATE_FACTS);
  }
  for (const diagnostic of records(event.diagnostics)) keepOnly(diagnostic, DIAGNOSTIC_FACTS);
  const error = record(event.error);
  if (error && quotesReply(error)) {
    delete error.stack;
    const message = String(error.message);
    // The log cuts a long message and ends it with "...", which takes the closing quote with it.
    error.message = message.replace(message.endsWith("...") ? /"[^]*$/u : /"[^]*"/u, "…");
  }
  if (JSON.stringify(event) !== before) event.details = { ...details, textRemoved: true };
}

/** Keeps a renamed source's earlier events findable, so that deleting it later still cleans them. */
export async function renameLtmSourceInDebugLog(from: string, to: string, root: string) {
  const path = getLongTermMemoryDirectories(root).debugLog;
  try {
    const unclean = await readUncleanNotes(root);
    if (unclean.sources.has(from)) {
      unclean.sources.add(to);
      await storeUncleanNotes(unclean, root);
    }
    await queueWrite(path, async () => {
      const bytes = await readBytes(path);
      if (!bytes?.length) return;
      const text = Buffer.from(bytes).toString("utf8");
      const next = text.replaceAll(`"sourceNoteId":${JSON.stringify(from)}`, `"sourceNoteId":${JSON.stringify(to)}`);
      if (next !== text) await writeText(path, Buffer.from(next));
    });
  } catch (error) {
    logger.warn(error, "[ltm] Could not rename a source in the activity log");
  }
}

/** Notes deleted for good and the sources they came from, by id only: this is what a clean-up of the log looks for. */
type DeletedNotes = { deleted: Set<unknown>; sources: Set<unknown> };

/**
 * Takes the text of permanently deleted notes out of the log. A reply that used one loses all the text it was sent,
 * because that text can be cut and so cannot be split per memory. An extraction loses the model's words when it wrote
 * or dropped one of the notes, or read a source one of them came from. Every other line stays as it is, byte for byte.
 */
async function removeNotesText({ deleted, sources }: DeletedNotes, root: string) {
  const path = getLongTermMemoryDirectories(root).debugLog;
  const isAbout = (event: LooseRecord) => {
    const details = record(event.details);
    return (
      sources.has(event.sourceNoteId) ||
      deleted.has(event.noteId) ||
      (Array.isArray(details?.targetNoteIds) && details.targetNoteIds.some((id) => deleted.has(id))) ||
      records(event.diagnostics).some((item) => deleted.has(item.noteId)) ||
      records(record(details?.extractionOutcome)?.droppedCandidates).some((item) =>
        deleted.has(record(item.recovery)?.noteId),
      )
    );
  };
  await withLtmVaultLock(root, () =>
    queueWrite(path, async () => {
      const bytes = await readBytes(path);
      if (!bytes?.length) return;
      const lines: { bytes: Uint8Array; event?: LooseRecord }[] = [];
      for (let start = 0; start < bytes.length;) {
        const end = bytes.indexOf(10, start) + 1 || bytes.length;
        const line = bytes.subarray(start, end);
        let event: LooseRecord | undefined;
        try {
          event = record(JSON.parse(Buffer.from(line).toString("utf8")));
        } catch {
          // Not an event: kept as it is.
        }
        lines.push({ bytes: line, event });
        start = end;
      }
      const events = records(lines.map((line) => line.event));
      const operations = new Set(events.filter(isAbout).map((event) => event.operationId));
      // A background import repeats this error, with its quote, in an event of its own that names no note.
      const quotes = new Set(
        events
          .filter((event) => operations.has(event.operationId))
          .map((event) => record(event.error))
          .filter(quotesReply)
          .map((error) => error?.message),
      );
      let changed = false;
      for (const line of lines) {
        const { event } = line;
        if (!event) continue;
        const before = JSON.stringify(event);
        const details = record(event.details);
        if (details) {
          const used = [
            ...records(details.selected).map((row) => row.noteId),
            ...(Array.isArray(details.sentTextNoteIds) ? details.sentTextNoteIds : []),
          ];
          if (details.sentText !== undefined && used.some((id) => deleted.has(id))) removeSentText(details);
          // `reasons` quotes the names and keywords that matched.
          for (const row of [...records(details.selected), ...records(details.rejected)])
            if (deleted.has(row.noteId)) delete row.reasons;
          if (deleted.has(event.sourceNoteId)) delete details.tags;
        }
        if (operations.has(event.operationId) || quotes.has(record(event.error)?.message)) removeExtractionText(event);
        const after = JSON.stringify(event);
        if (after === before) continue;
        changed = true;
        line.bytes = Buffer.from(`${after}${line.bytes.at(-1) === 10 ? "\n" : ""}`);
      }
      if (changed) await writeText(path, Buffer.concat(lines.map((line) => line.bytes)));
    }),
  );
}

// The notes whose text the log can still hold wait in a file beside it, so that a restart does not forget them. This
// copy is for when that file cannot be written either.
const uncleanNotes = new Map<string, DeletedNotes>();
const cleaning = new Map<string, Promise<void>>();

/** `unreadable` when the file names notes nobody can look up, so it has to stay as it is until the log is cleared. */
async function readUncleanNotes(root: string): Promise<DeletedNotes & { unreadable: boolean }> {
  const held = uncleanNotes.get(root);
  const stored = await readJsonFile<unknown>(getLongTermMemoryDirectories(root).debugUnclean, {
    deleted: [],
    sources: [],
  }).catch((error) => logger.warn(error, "[ltm] Could not read which deleted memories are still in the activity log"));
  const list = (key: keyof DeletedNotes) => {
    const ids = record(stored)?.[key];
    return Array.isArray(ids) ? ids : null;
  };
  const deleted = list("deleted");
  const sources = list("sources");
  return {
    deleted: new Set([...(held?.deleted ?? []), ...(deleted ?? [])]),
    sources: new Set([...(held?.sources ?? []), ...(sources ?? [])]),
    unreadable: !deleted || !sources,
  };
}

async function storeUncleanNotes(unclean: DeletedNotes & { unreadable: boolean }, root: string) {
  uncleanNotes.set(root, unclean);
  if (unclean.unreadable) return;
  try {
    await writeJsonAtomic(getLongTermMemoryDirectories(root).debugUnclean, {
      deleted: [...unclean.deleted],
      sources: [...unclean.sources],
    });
    uncleanNotes.delete(root);
  } catch (error) {
    logger.warn(error, "[ltm] Could not store which deleted memories are still in the activity log");
  }
}

/** Cleans the log of deleted notes, along with those an earlier run could not finish. */
export function removeLtmNotesFromDebugLog(notes: readonly LtmNote[], root = getLongTermMemoryRoot()) {
  return withLtmVaultLock(root, async () => {
    const unclean = await readUncleanNotes(root);
    for (const note of notes) {
      unclean.deleted.add(note.id);
      unclean.sources.add(note.id);
      for (const link of note.links) if (link.relation === "extracted_from") unclean.sources.add(link.target);
      for (const section of Object.values(note.sections))
        for (const item of section.contributions ?? [])
          if (item.owner === "source") unclean.sources.add(item.sourceNoteId);
    }
    if (!unclean.deleted.size) return;
    const clean = async () => {
      await storeUncleanNotes(unclean, root);
      await removeNotesText(unclean, root);
      if (!unclean.unreadable) await removePath(getLongTermMemoryDirectories(root).debugUnclean);
      uncleanNotes.delete(root);
    };
    const running = clean();
    cleaning.set(root, running);
    try {
      await running;
    } finally {
      cleaning.delete(root);
    }
  });
}

/** True after a clean-up failed, until one finishes or the log is cleared. */
export async function ltmDebugLogHoldsDeletedText(root = getLongTermMemoryRoot()) {
  // A clean-up under way decides the answer, so wait for how it ends.
  await cleaning.get(root)?.catch(() => undefined);
  if (uncleanNotes.has(root)) return true;
  return Boolean(await statPath(getLongTermMemoryDirectories(root).debugUnclean).catch(() => true));
}

async function noteExists(root: string, id: string, folders: readonly string[] = LTM_VAULT_FOLDERS) {
  const { vault } = getLongTermMemoryDirectories(root);
  const found = await Promise.all(folders.map((folder) => statPath(safeJoin(vault, `${folder}/${id}.json`))));
  return found.some(Boolean);
}

export async function recordLtmDebugEvent(input: LtmDebugEventInput): Promise<LtmDebugEvent | null> {
  try {
    const {
      root = getLongTermMemoryRoot(),
      operationId = globalThis.crypto.randomUUID(),
      error,
      sentText,
      ...fields
    } = input;
    const event = ltmDebugEventSchema.parse({
      id: globalThis.crypto.randomUUID(),
      ts: new Date().toISOString(),
      operationId,
      ...boundedFields(fields),
      error: error ? serialize(error) : undefined,
    });
    const path = getLongTermMemoryDirectories(root).debugLog;
    const used = records(fields.details?.selected).map((row) => String(row.noteId));
    const line = await withLtmVaultLock(root, async () => {
      // A note can be deleted while the reply or extraction that used it still runs, after the log was cleaned.
      if (event.sourceNoteId && !(await noteExists(root, event.sourceNoteId, ["sources"]))) removeExtractionText(event);
      let recorded = event;
      const rows = [...records(event.details?.selected), ...records(event.details?.rejected)];
      for (const row of rows.filter((row) => row.reasons))
        if (!(await noteExists(root, String(row.noteId)))) delete row.reasons;
      if (sentText) {
        const kept = await Promise.all([...new Set(used)].map((id) => noteExists(root, id)));
        if (kept.every(Boolean))
          recorded = withSentText(event, sentText, [...new Set(used.slice(LTM_DEBUG_MAX_ARRAY_ITEMS))]);
        else removeSentText((event.details ??= {}));
      }
      const next = compactEvent(recorded);
      await queueAppend(path, next);
      return next;
    });
    return ltmDebugEventSchema.parse(JSON.parse(line));
  } catch (error) {
    logger.warn(error, "[ltm] Failed to record debug event");
    return null;
  }
}
export async function withLtmDebugOperation<T>(
  base: Omit<LtmDebugEventInput, "status" | "durationMs">,
  operation: (operationId: string) => Promise<T>,
) {
  const operationId = base.operationId ?? globalThis.crypto.randomUUID();
  const started = Date.now();
  await recordLtmDebugEvent({ ...base, operationId, status: "started" });
  try {
    const result = await operation(operationId);
    await recordLtmDebugEvent({
      ...base,
      operationId,
      status: "ok",
      durationMs: Date.now() - started,
    });
    return result;
  } catch (error) {
    await recordLtmDebugEvent({
      ...base,
      operationId,
      status: "error",
      durationMs: Date.now() - started,
      error,
    });
    throw error;
  }
}
export async function readLtmDebugLog(
  filter: {
    limit?: number;
    operationId?: string;
    sourceNoteId?: string;
    draftId?: string;
    status?: LtmDebugStatus;
    phase?: LtmDebugPhase;
  } = {},
  root = getLongTermMemoryRoot(),
) {
  const content = await readText(getLongTermMemoryDirectories(root).debugLog).catch((e) => {
    if (isEnoent(e)) return "";
    throw e;
  });
  const events = content
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const parsed = ltmDebugEventSchema.safeParse(JSON.parse(line));
        return parsed.success ? [parsed.data] : [];
      } catch {
        return [];
      }
    })
    .filter((event) => !filter.operationId || event.operationId === filter.operationId)
    .filter((event) => !filter.sourceNoteId || event.sourceNoteId === filter.sourceNoteId)
    .filter((event) => !filter.draftId || event.draftId === filter.draftId)
    .filter((event) => !filter.status || event.status === filter.status)
    .filter((event) => !filter.phase || event.phase === filter.phase);
  return typeof filter.limit === "number" ? events.slice(-filter.limit) : events;
}
export async function exportLtmDebugLog(root = getLongTermMemoryRoot()) {
  return readText(getLongTermMemoryDirectories(root).debugLog).catch((e) => {
    if (isEnoent(e)) return "";
    throw e;
  });
}
export async function clearLtmDebugLog(root = getLongTermMemoryRoot()) {
  const { debugLog, debugUnclean } = getLongTermMemoryDirectories(root);
  await withLtmVaultLock(root, async () => {
    await queueWrite(debugLog, () => writeText(debugLog, ""));
    await removePath(debugUnclean);
    uncleanNotes.delete(root);
  });
  return { cleared: true };
}
