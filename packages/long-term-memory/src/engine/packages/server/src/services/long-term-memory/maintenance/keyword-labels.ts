import { ltmNoteSchema, type LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmKeywordIntent,
  ltmKeywordKey,
  uniqueLtmKeywords,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import { LTM_NOTE_KEYWORD_LIMIT } from "../drafts/draft-projector.js";
import { nowIso, record } from "../ltm-utils.js";
import { logger } from "../package-runtime.js";
import { writeJsonAtomic } from "../persistence/atomic-json.js";
import { commitLtmMutation, settleLtmMutations } from "../persistence/mutation-transaction.js";
import { copyFolder, movePath, readLines, removePath, statPath } from "../persistence/package-files.js";
import { getLongTermMemoryDirectories, LTM_VAULT_DIR, notePathForId, safeJoin } from "../persistence/paths.js";
import { getLtmRepairBackupsRoot, releaseLtmEventLog } from "../persistence/retention.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { parseStoredLtmNote } from "../persistence/stored-note.js";
import { withLtmVaultLock } from "../persistence/vault-lock.js";

const NOTES_PER_CHANGE = 100;
// Review could not change a suggestion's keywords before this day, so nobody typed the ones an accepted one brought.
const SUGGESTED_KEYWORDS_EDITABLE = "2026-12-16";
const MERGE_MS = 60_000;

export const ltmKeywordLabelsPath = (root: string) =>
  safeJoin(getLongTermMemoryDirectories(root).config, "keyword-labels.json");

function readEvent(line: string) {
  try {
    const event = record(JSON.parse(line));
    if (typeof event?.type !== "string" || typeof event.target !== "string" || typeof event.ts !== "string")
      return null;
    return { type: event.type, ts: event.ts, target: event.target, payload: record(event.payload) ?? {} };
  } catch {
    return null;
  }
}

function eventNote(value: unknown) {
  try {
    return parseStoredLtmNote(value);
  } catch {
    // Its text was removed, or an old version wrote it in a shape this one cannot read.
    return null;
  }
}

/**
 * The manual keywords extraction put on each memory, read from the change history. Extraction creates a memory, or
 * updates one, together with a link to the source it read; a person's save carries the `patch` they sent. A keyword
 * without such an event stays out, also after a gap in the history.
 */
export function extractedLtmKeywords(lines: readonly string[], activeIds: ReadonlySet<string> = new Set()) {
  const events = lines.flatMap((line) => readEvent(line) ?? []);
  // Merging copies of a memory is also an update that adds a source, and it can bring a typed keyword along. It
  // archives the copies right after. An update whose text was removed may be that archive, unless its memory is
  // still active and its id was not freed since.
  const freed = new Set<unknown>();
  const archivedAt: number[] = [];
  for (const { type, ts, target, payload } of [...events].reverse()) {
    if (type.endsWith(".deleted")) freed.add(target);
    if (type.endsWith(".renamed")) freed.add(payload.previousNoteId);
    const archived =
      payload.textRemoved === true
        ? freed.has(target) || !activeIds.has(target)
        : record(payload.patch)?.status === "archived";
    if (archived && type.endsWith(".updated")) archivedAt.push(Date.parse(ts));
  }
  const mayBeMerge = (ts: string) => {
    const at = Date.parse(ts);
    return archivedAt.some((archived) => archived >= at && archived - at < MERGE_MS);
  };
  const memories = new Map<string, { sources: Set<string>; manual: Set<string>; extracted: Set<string> }>();
  for (const { type, ts, target, payload } of events) {
    const created = type.endsWith(".created");
    const previousId = type.endsWith(".renamed") ? String(payload.previousNoteId) : target;
    const previous = created ? undefined : memories.get(previousId);
    memories.delete(previousId);
    const note = type.endsWith(".deleted") ? null : eventNote(payload.note);
    if (!note) continue;
    const sources = new Set(note.links.filter((link) => link.relation === "extracted_from").map((link) => link.target));
    // POST /notes stores what was typed as a manual contribution. Extraction stores source contributions.
    const typedOnCreate =
      created &&
      Object.values(note.sections).some((section) => section.contributions?.some((item) => item.owner === "manual"));
    const byExtraction =
      !typedOnCreate &&
      (created || (previous !== undefined && type.endsWith(".updated") && !mayBeMerge(ts))) &&
      payload.patch === undefined &&
      ts < SUGGESTED_KEYWORDS_EDITABLE &&
      [...sources].some((source) => !previous?.sources.has(source));
    const manual = new Set(getLtmKeywordIntent(note).manual.map(ltmKeywordKey));
    const extracted = [...manual].filter((key) =>
      previous?.manual.has(key) ? previous.extracted.has(key) : byExtraction,
    );
    memories.set(target, { sources, manual, extracted: new Set(extracted) });
  }
  return new Map([...memories].map(([id, memory]) => [id, memory.extracted]));
}

/**
 * The memory with its extracted keywords labelled generated; null when nothing changes. Recall reads the same words,
 * less the ones on the user's own ignored list, which applies to generated keywords.
 */
export function withCorrectedLtmKeywordLabels(note: LtmNote, extracted: ReadonlySet<string> | undefined) {
  const { generated, manual, suppressed } = getLtmKeywordIntent(note);
  const moved = manual.filter((keyword) => extracted?.has(ltmKeywordKey(keyword)));
  // Recall uses at most this many, the manual ones first, so moving a keyword on a fuller memory could change them.
  if (!moved.length || manual.length + generated.length > LTM_NOTE_KEYWORD_LIMIT) return null;
  return ltmNoteSchema.parse({
    ...note,
    keywords: uniqueLtmKeywords([...moved, ...generated]),
    manualKeywords: manual.filter((keyword) => !moved.includes(keyword)),
    suppressedKeywords: suppressed,
    // The date stays: the memory says what it said before.
    version: note.version + 1,
  });
}

/**
 * Before 1.6.16 extraction stored its keywords as typed by the user (#2604). Once per vault, this gives the ones the
 * change history proves the right label, after a copy of the memories. It throws nothing: a failure leaves the old
 * labels, and the next start tries again.
 */
export async function correctLtmKeywordLabels(root: string) {
  try {
    await withLtmVaultLock(root, async () => {
      const donePath = ltmKeywordLabelsPath(root);
      if (await statPath(donePath)) return releaseLtmEventLog(root);
      const notes = await new LongTermMemoryStorage(root).listNotes({ skipInvalid: true });
      const dirs = getLongTermMemoryDirectories(root);
      const active = new Set(notes.flatMap((note) => (note.status === "archived" ? [] : [note.id])));
      const extracted = extractedLtmKeywords((await readLines(dirs.eventLog)) ?? [], active);
      const files = notes.flatMap((before) => {
        const after = withCorrectedLtmKeywordLabels(before, extracted.get(before.id));
        return after ? [{ path: notePathForId(before.id, before.type, root), before, after }] : [];
      });
      if (files.length) {
        await settleLtmMutations(root);
        const backupsRoot = getLtmRepairBackupsRoot("keyword-labels", root);
        // One copy, also when a start fails and the next one goes on. Retention removes it.
        const backup = safeJoin(backupsRoot, LTM_VAULT_DIR);
        if (!(await statPath(backup))) {
          const unfinished = safeJoin(backupsRoot, "unfinished");
          await removePath(unfinished);
          await copyFolder(dirs.vault, unfinished);
          await movePath(unfinished, backup);
        }
        // Without events: the text, dates and recall of these memories do not change.
        for (let index = 0; index < files.length; index += NOTES_PER_CHANGE)
          await commitLtmMutation(root, { files: files.slice(index, index + NOTES_PER_CHANGE) });
        logger.info("[ltm] Labelled the extracted keywords of %d memories as generated", files.length);
      }
      await writeJsonAtomic(donePath, { version: 1, checkedAt: nowIso(), memories: files.length });
      releaseLtmEventLog(root);
    });
  } catch (error) {
    logger.warn(error, "[ltm] Could not correct the labels of extracted keywords; the next start tries again");
  }
}
