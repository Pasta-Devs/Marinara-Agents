import { relative, sep } from "node:path";
import { z } from "zod";
import {
  ltmEventSchema,
  ltmSafeRelativePathSchema,
  type LtmEvent,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { appendJsonLine, readJsonFile, writeJsonAtomic } from "./atomic-json.js";
import { movePath, readFolder, readLines, readText, removePath, writeText } from "./package-files.js";
import {
  forgetLtmNoteSummary,
  markLtmIndexesDirty,
  rebuildLtmNoteSummary,
  updateLtmNoteSummary,
} from "./index-state.js";
import { nowIso } from "../ltm-utils.js";
import { assertInsideDirectory, getLongTermMemoryDirectories, safeJoin } from "./paths.js";
import { logger } from "../package-runtime.js";
import { LtmServiceError } from "../service-error.js";
import { appendLtmActivityEvents, rebuildLtmActivityIndex } from "./activity-index.js";
import { invalidateLtmVaultSnapshot } from "./vault-snapshot.js";

const changeSchema = z
  .object({ path: ltmSafeRelativePathSchema, before: z.unknown().nullable(), after: z.unknown().nullable() })
  .strict();
export const ltmMutationTransactionSchema = z
  .object({
    version: z.literal(1),
    id: z.string().uuid(),
    createdAt: z.string().datetime(),
    status: z.enum(["prepared", "committing", "committed"]),
    files: z.array(changeSchema).min(1),
    events: z.array(ltmEventSchema),
  })
  .strict();
export type LtmMutationTransaction = z.infer<typeof ltmMutationTransactionSchema>;
type LtmJournalFile = LtmMutationTransaction["files"][number];
export type LtmMutationFileChange = { path: string; before: unknown | null; after: unknown | null };
const journalPath = (root: string, id: string) =>
  safeJoin(getLongTermMemoryDirectories(root).transactions, `${id}.json`);
function create(root: string, files: LtmMutationFileChange[], events: LtmEvent[]) {
  return ltmMutationTransactionSchema.parse({
    version: 1,
    id: globalThis.crypto.randomUUID(),
    createdAt: nowIso(),
    status: "prepared",
    files: files.map((file) => ({
      ...file,
      path: ltmSafeRelativePathSchema.parse(
        relative(assertInsideDirectory(root, root), assertInsideDirectory(root, file.path)).split(sep).join("/"),
      ),
    })),
    events,
  });
}
async function write(path: string, value: unknown) {
  if (value === null) await removePath(path);
  else await writeJsonAtomic(path, value);
}
async function remove(root: string, tx: LtmMutationTransaction) {
  await removePath(journalPath(root, tx.id));
}
/**
 * Undoes a change that was not saved, and answers whether that changed a file. Only a file that still holds what the
 * change wrote, or that cannot be read, goes back: one it never reached needs nothing, and a later change stays. So do
 * the files that `keep` names.
 */
async function rollBack(root: string, tx: LtmMutationTransaction, keep: (file: LtmJournalFile) => boolean) {
  let restored = false;
  for (const file of tx.files) {
    if (keep(file)) continue;
    const path = safeJoin(root, file.path);
    const stored = await readJsonFile<unknown>(path, null).catch((error) => {
      if (error instanceof SyntaxError) return file.after;
      throw error;
    });
    if (JSON.stringify(stored) !== JSON.stringify(file.after)) continue;
    await write(path, file.before);
    restored = true;
  }
  await markLtmIndexesDirty(root);
  // The memories may have been counted while the failed change was still in the files.
  await forgetLtmNoteSummary(root);
  await remove(root, tx);
  return restored;
}
async function publish(root: string, tx: LtmMutationTransaction) {
  for (const event of tx.events) await appendJsonLine(getLongTermMemoryDirectories(root).eventLog, event);
  await appendLtmActivityEvents(root, tx.events);
  await remove(root, tx);
}
/**
 * Writes the history that saved changes still miss, each event where its date puts it: a delete that is already in the
 * log has to stay after the events of the memory that went. An append that stopped halfway left part of an event at the
 * end of the log. That part goes, because the next event would join it, and the whole event is still in its journal.
 */
async function publishDeferred(root: string, committed: LtmMutationTransaction[]) {
  if (!committed.length) return;
  await rebuildLtmNoteSummary(root);
  const { eventLog } = getLongTermMemoryDirectories(root);
  const missing = new Map(committed.flatMap((tx) => tx.events).map((event) => [event.id, event]));
  const lines = (await readLines(eventLog)) ?? [];
  // A line without a date that can be read stays behind the one before it.
  let ts = "";
  const history = lines.flatMap((line, index) => {
    let target: string | undefined;
    try {
      const event = ltmEventSchema.safeParse(JSON.parse(line)).data;
      if (event) missing.delete(event.id);
      ts = event?.ts ?? ts;
      target = event?.target;
    } catch {
      // Historical JSONL may contain a malformed line; it stays. The last one is empty, or the part of an event.
      if (index === lines.length - 1) return [];
    }
    return [{ line, ts, target }];
  });
  for (const event of missing.values()) {
    let at = history.length;
    while (at > 0 && history[at - 1]!.ts > event.ts) at -= 1;
    // The clock can have gone back: a delete never goes before everything the log has about its memory.
    if (event.type.endsWith(".deleted") && !history.slice(0, at).some((item) => item.target === event.target))
      at = history.map((item) => item.target).lastIndexOf(event.target) + 1 || at;
    history.splice(at, 0, { line: JSON.stringify(event), ts: event.ts, target: event.target });
  }
  await writeText(eventLog, history.map(({ line }) => `${line}\n`).join(""));
  await rebuildLtmActivityIndex(root);
  for (const tx of committed) await remove(root, tx);
}
/**
 * Undoes the changes that stopped before they were saved, the newest first, and returns the saved ones, whose history
 * is still to be written. A saved change has all its files, and later changes may have replaced them, so nothing writes
 * them again.
 */
async function settleInterrupted(root: string) {
  const dir = getLongTermMemoryDirectories(root).transactions;
  const entries = await readFolder(dir);
  const transactions: LtmMutationTransaction[] = [];
  for (const entry of entries.filter((x) => x.isFile() && x.name.endsWith(".json"))) {
    const path = safeJoin(dir, entry.name);
    const raw = await readText(path);
    try {
      transactions.push(ltmMutationTransactionSchema.parse(JSON.parse(raw)));
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
      const target = safeJoin(
        root,
        `quarantine/transactions/${Date.now()}-${globalThis.crypto.randomUUID()}/${entry.name}`,
      );
      await movePath(path, target);
      logger.warn(error, `[ltm] Quarantined invalid mutation journal ${entry.name}`);
    }
  }
  transactions.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let restored = false;
  // An older version could leave a failed delete beside the saved retry of it, which undoing the failed one must keep.
  // The retry is the later of the two, or, when the clock went back, it is still the same change of the same file.
  const saved = new Set<string>();
  const sameChange = new Set(
    transactions.flatMap((tx) => (tx.status === "committed" ? tx.files.map((file) => JSON.stringify(file)) : [])),
  );
  const keep = (file: LtmJournalFile) => saved.has(file.path) || sameChange.has(JSON.stringify(file));
  for (const tx of [...transactions].reverse()) {
    if (tx.status === "committed") {
      for (const file of tx.files) saved.add(file.path);
      continue;
    }
    invalidateLtmVaultSnapshot(root);
    if (await rollBack(root, tx, keep)) restored = true;
  }
  return { deferred: transactions.filter((tx) => tx.status === "committed"), restored };
}
/**
 * Undoes what an earlier change left before a new one starts, and returns the saved changes whose history is still to
 * be written. When that changed a file, the new change is refused: its caller made it from the files as they were.
 * A repair calls this before it copies the vault, so that restoring the copy cannot bring the failed change back.
 */
export async function settleLtmMutations(root: string) {
  const { deferred, restored } = await settleInterrupted(root);
  if (restored)
    throw new LtmServiceError(
      "An earlier change that failed has just been undone. Check the memory and try again.",
      503,
      "ltm_earlier_change_undone",
    );
  return deferred;
}
export async function commitLtmMutation(root: string, input: { files: LtmMutationFileChange[]; events?: LtmEvent[] }) {
  const deferred = await settleLtmMutations(root);
  const prepared = create(root, input.files, input.events ?? []);
  // Invalidate after create(): it validated the root-relative paths write watchers receive, and it is
  // synchronous, so no read can run in between.
  invalidateLtmVaultSnapshot(
    root,
    prepared.files.map((file) => file.path),
  );
  await writeJsonAtomic(journalPath(root, prepared.id), prepared);
  let committed = false;
  try {
    await markLtmIndexesDirty(root);
    const committing = ltmMutationTransactionSchema.parse({ ...prepared, status: "committing" });
    await writeJsonAtomic(journalPath(root, prepared.id), committing);
    for (const file of committing.files) await write(safeJoin(root, file.path), file.after);
    const done = ltmMutationTransactionSchema.parse({ ...committing, status: "committed" });
    await writeJsonAtomic(journalPath(root, done.id), done);
    committed = true;
    await updateLtmNoteSummary(root, done.id, done.files);
    // ponytail: while the log refuses writes, every change reads it and counts the memories again. Upgrade: wait
    // between tries.
    await publishDeferred(root, deferred);
    await publish(root, done);
  } catch (error) {
    if (committed) {
      logger.warn(error, "[ltm] Vault mutation committed; deferred recovery will finish its journal");
      return;
    }
    await rollBack(root, prepared, () => false);
    throw error;
  }
}
export async function recoverLtmMutations(root: string) {
  await publishDeferred(root, (await settleInterrupted(root)).deferred);
}
