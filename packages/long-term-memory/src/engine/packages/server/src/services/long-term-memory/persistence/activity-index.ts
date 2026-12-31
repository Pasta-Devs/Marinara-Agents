import { z } from "zod";
import {
  ltmEventSchema,
  ltmNoteIdSchema,
  type LtmEvent,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { readJsonFile, writeJsonAtomic } from "./atomic-json.js";
import { readFolder, readLines, readText, removePath, writeText } from "./package-files.js";
import { isEnoent, record, records, type LooseRecord } from "../ltm-utils.js";
import { getLongTermMemoryDirectories, safeJoin } from "./paths.js";
import { logger } from "../package-runtime.js";

const MAX_ACTIVITY_EVENTS = 100;
const activityIndexStateSchema = z.object({ version: z.literal(1) }).strict();

function activityIndexStatePath(root: string) {
  return safeJoin(getLongTermMemoryDirectories(root).indexes, "activity-state.json");
}

function activityPath(root: string, noteId: string) {
  return safeJoin(getLongTermMemoryDirectories(root).indexes, `activity/${ltmNoteIdSchema.parse(noteId)}.json`);
}

async function readActivityFile(root: string, noteId: string) {
  try {
    const value = JSON.parse(await readText(activityPath(root, noteId)));
    return Array.isArray(value)
      ? value.flatMap((event) => {
          const parsed = ltmEventSchema.safeParse(event);
          return parsed.success ? [parsed.data] : [];
        })
      : [];
  } catch (error) {
    if (isEnoent(error)) return [];
    logger.error(error, `[ltm] Activity index could not be read for ${noteId}`);
    return [];
  }
}

export async function readLtmActivityEvents(root: string, noteId: string, limit: number) {
  const events = await readActivityFile(root, noteId);
  return events.slice(-limit).reverse();
}

export async function appendLtmActivityEvents(root: string, events: readonly LtmEvent[]) {
  const grouped = new Map<string, LtmEvent[]>();
  for (const event of events) {
    if (!event.target) continue;
    const current = grouped.get(event.target) ?? [];
    current.push(event);
    grouped.set(event.target, current);
  }
  for (const [noteId, incoming] of grouped) {
    const existing = await readActivityFile(root, noteId);
    const seen = new Set(existing.map((event) => event.id));
    const next = [...existing, ...incoming.filter((event) => !seen.has(event.id))].slice(-MAX_ACTIVITY_EVENTS);
    await writeJsonAtomic(activityPath(root, noteId), next);
  }
}

function groupActivityEvents(lines: readonly string[]) {
  const grouped = new Map<string, LtmEvent[]>();
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const parsed = ltmEventSchema.safeParse(JSON.parse(line));
      if (!parsed.success || !parsed.data.target) continue;
      const events = grouped.get(parsed.data.target) ?? [];
      events.push(parsed.data);
      grouped.set(parsed.data.target, events.slice(-MAX_ACTIVITY_EVENTS));
    } catch {
      // Historical JSONL may contain malformed lines.
    }
  }
  return grouped;
}

export async function rebuildLtmActivityIndex(root: string) {
  const dirs = getLongTermMemoryDirectories(root);
  const grouped = groupActivityEvents((await readLines(dirs.eventLog)) ?? []);
  await removePath(dirs.activityIndex);
  for (const [noteId, events] of grouped) await writeJsonAtomic(activityPath(root, noteId), events);
  await writeJsonAtomic(activityIndexStatePath(root), { version: 1 });
}

export async function ensureLtmActivityIndex(root: string) {
  let state: unknown = null;
  try {
    state = await readJsonFile<unknown>(activityIndexStatePath(root), null);
  } catch {
    // Rebuild a malformed derived index from the durable event log.
  }
  if (!activityIndexStateSchema.safeParse(state).success) await rebuildLtmActivityIndex(root);
}

// What an event may still say about a memory that is gone. Every other payload field holds text.
const TEXT_FREE_PAYLOAD_KEYS = new Set(["previousNoteId", "detachedNoteIds", "detachedFrom", "textRemoved"]);

/** Whether a note in a payload was written from one of `sources`. */
function drawsOn(note: unknown, sources: ReadonlySet<unknown>) {
  const { links, sections } = record(note) ?? {};
  return (
    records(links).some((link) => link.relation === "extracted_from" && sources.has(link.target)) ||
    Object.values(record(sections) ?? {}).some((section) =>
      records(record(section)?.contributions).some((item) => sources.has(item.sourceNoteId)),
    )
  );
}

/**
 * Takes the text of permanently deleted notes out of the event log and the activity index, and what other notes had
 * from a deleted source. The log itself names what was deleted, so a run also finishes one that failed and covers
 * deletes made by versions that kept the text. Ids, types and dates stay, and so does every line without such text.
 * Runs in the vault lock.
 */
export async function removeDeletedLtmNotesFromHistory(root: string) {
  await ensureLtmActivityIndex(root);
  const dirs = getLongTermMemoryDirectories(root);
  const lines = (await readLines(dirs.eventLog)) ?? [];
  const deleted = new Set<unknown>();
  const changed = new Set<unknown>();
  // Newest first: an id can be used again, and only the events before a delete are about the note that went.
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    let event: LooseRecord | undefined;
    try {
      event = record(JSON.parse(lines[index]!));
    } catch {
      // Not an event: kept as it is.
    }
    if (typeof event?.type !== "string" || typeof event.target !== "string") continue;
    const payload = record(event.payload) ?? {};
    if (event.type.endsWith(".deleted")) deleted.add(event.target);
    const gone = deleted.has(event.target);
    if (event.type.endsWith(".renamed")) {
      // Before a rename, the note's events are under its previous id.
      if (!gone) deleted.delete(payload.previousNoteId);
      else if (typeof payload.previousNoteId === "string") deleted.add(payload.previousNoteId);
    }
    const textFree = gone || Object.values(payload).some((value) => drawsOn(value, deleted));
    const kept = Object.entries(payload).filter(([key]) =>
      textFree ? TEXT_FREE_PAYLOAD_KEYS.has(key) : key !== "previousNote",
    );
    if (kept.length === Object.keys(payload).length) continue;
    lines[index] = JSON.stringify({ ...event, payload: { ...Object.fromEntries(kept), textRemoved: true } });
    changed.add(event.target);
  }
  if (!changed.size) return;
  // Without its state file the index is rebuilt from the log, so a run that stops halfway leaves no text behind in it.
  await removePath(activityIndexStatePath(root));
  await writeText(dirs.eventLog, lines.join("\n"));
  for (const [noteId, events] of groupActivityEvents(lines))
    if (changed.has(noteId)) await writeJsonAtomic(activityPath(root, noteId), events);
  await writeJsonAtomic(activityIndexStatePath(root), { version: 1 });
}

export async function pruneLtmActivityIndex(root: string, cutoff: number) {
  const dirs = getLongTermMemoryDirectories(root);
  for (const entry of await readFolder(dirs.activityIndex)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const noteId = entry.name.slice(0, -5);
    const events = await readActivityFile(root, noteId);
    const retained = events.filter((event) => Date.parse(event.ts) >= cutoff);
    if (retained.length) await writeJsonAtomic(activityPath(root, noteId), retained);
    else await removePath(activityPath(root, noteId));
  }
}
