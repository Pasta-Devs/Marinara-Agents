import { join, normalize, resolve, sep } from "node:path";
import {
  LTM_NOTE_TYPE_TO_VAULT_FOLDER,
  ltmNoteIdSchema,
  ltmNoteTypeSchema,
  ltmSafeRelativePathSchema,
  type LtmNoteType,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { getPackageRoot } from "../package-runtime.js";

export const LTM_DIR_NAME = "long-term-memory";
/** The data folder's folder Long-Term Memory kept its memory in before Capability API 1.866. */
export const LTM_LEGACY_DATA_FOLDER = "long-term-memory";
export const LTM_VAULT_DIR = "vault";
export const LTM_VAULT_FOLDERS = [
  "sources",
  "timeline",
  "characters",
  "relationships",
  "scenes",
  "world",
  "threads",
  "tone",
] as const;

export function getLongTermMemoryRoot() {
  return getPackageRoot();
}
export function getLongTermMemoryDirectories(root = getLongTermMemoryRoot()) {
  return {
    root,
    vault: join(root, LTM_VAULT_DIR),
    events: join(root, "events"),
    debug: join(root, "debug"),
    indexes: join(root, "indexes"),
    activityIndex: join(root, "indexes", "activity"),
    config: join(root, "config"),
    drafts: join(root, "drafts"),
    transactions: join(root, "transactions"),
    receipts: join(root, "events", "receipts"),
    eventLog: join(root, "events", "log.jsonl"),
    debugLog: join(root, "debug", "log.jsonl"),
    debugUnclean: join(root, "debug", "unclean.json"),
  };
}
export function ltmRejectedSuggestionsPath(root = getLongTermMemoryRoot()) {
  return safeJoin(getLongTermMemoryDirectories(root).config, "rejected-suggestions.json");
}
export function vaultFolderForNoteType(type: LtmNoteType) {
  return LTM_NOTE_TYPE_TO_VAULT_FOLDER[type];
}
export function notePathForId(id: string, type: LtmNoteType, root = getLongTermMemoryRoot()) {
  return join(
    root,
    LTM_VAULT_DIR,
    vaultFolderForNoteType(ltmNoteTypeSchema.parse(type)),
    `${ltmNoteIdSchema.parse(id)}.json`,
  );
}
export function assertInsideDirectory(root: string, candidate: string) {
  const base = resolve(root);
  const path = resolve(candidate);
  if (path !== base && !path.startsWith(`${base}${sep}`))
    throw new Error(`Path escapes long-term memory root: ${candidate}`);
  // Not `path`: the store's paths stay relative to the package's folder, which resolve() would make absolute.
  return normalize(candidate);
}
export function safeJoin(root: string, relativePath: string) {
  const safe = ltmSafeRelativePathSchema.parse(relativePath);
  return assertInsideDirectory(root, join(root, ...safe.split(/[\\/]+/)));
}
