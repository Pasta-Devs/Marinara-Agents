import { LtmServiceError } from "../service-error.js";
import { readJsonFile, writeJsonAtomic } from "./atomic-json.js";
import { getLongTermMemoryDirectories, getLongTermMemoryRoot, safeJoin } from "./paths.js";
import { withLtmVaultLock } from "./vault-lock.js";

// The Sources rows the user took off the list with "Hide from list", by source and row id. Hiding only changes the
// list: memories and imports stay as they are. It lives in config/ beside the settings.
export type LtmHiddenSourceKind = "messages" | "chats" | "characters";
export type LtmHiddenSources = Record<LtmHiddenSourceKind, string[]>;

const kinds: readonly LtmHiddenSourceKind[] = ["messages", "chats", "characters"];
// ponytail: at most this many hidden ids per source; hiding past it is refused, and the user shows rows again first.
// Upgrade path: prune ids whose source no longer exists.
export const LTM_HIDDEN_SOURCES_LIMIT = 10_000;

const hiddenSourcesPath = (root: string) => safeJoin(getLongTermMemoryDirectories(root).config, "hidden-sources.json");

export async function readLtmHiddenSources(root = getLongTermMemoryRoot()): Promise<LtmHiddenSources> {
  // A broken file only forgets which rows were hidden; it must not break the Sources lists or the next hide.
  const file = await readJsonFile<unknown>(hiddenSourcesPath(root), {}).catch((error: unknown) => {
    if (error instanceof SyntaxError) return {};
    throw error;
  });
  const fileSources = file && typeof file === "object" ? (file as { sources?: unknown }).sources : undefined;
  const stored = fileSources && typeof fileSources === "object" ? (fileSources as Record<string, unknown>) : {};
  const sources = { messages: [], chats: [], characters: [] } as LtmHiddenSources;
  for (const kind of kinds) {
    const ids = stored[kind];
    if (Array.isArray(ids))
      sources[kind] = [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
  }
  return sources;
}

/** Hides or shows these rows of one source and gives how many changed. Hiding past the limit changes nothing. */
export async function setLtmSourcesHidden(
  root: string,
  source: LtmHiddenSourceKind,
  ids: readonly string[],
  hidden: boolean,
) {
  return withLtmVaultLock(root, async () => {
    const sources = await readLtmHiddenSources(root),
      wanted = new Set(ids),
      before = new Set(sources[source]),
      kept = sources[source].filter((id) => !wanted.has(id));
    const next = hidden ? [...kept, ...wanted] : kept;
    if (hidden && next.length > Math.max(LTM_HIDDEN_SOURCES_LIMIT, before.size))
      throw new LtmServiceError(
        `At most ${LTM_HIDDEN_SOURCES_LIMIT} rows can be hidden here. Show some in the list again first.`,
        400,
        "ltm_hidden_sources_full",
      );
    sources[source] = next;
    await writeJsonAtomic(hiddenSourcesPath(root), { version: 1, sources });
    return [...wanted].filter((id) => before.has(id) !== hidden).length;
  });
}
