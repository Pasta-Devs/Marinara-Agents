import { ltmAgentSettingsSchema } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { readJsonFile, writeJsonAtomic } from "../persistence/atomic-json.js";
import { getLongTermMemoryDirectories, LTM_DIR_NAME, LTM_LEGACY_DATA_FOLDER, safeJoin } from "../persistence/paths.js";
import { getPackageRuntime, logger } from "../package-runtime.js";
import type { LtmPackageFiles } from "../persistence/package-files.js";

/** api.files with the Engine's copy of a folder the manifest lists in `legacyDataFolders`. */
export type LtmLegacyFolderFiles = LtmPackageFiles & {
  adoptLegacyFolder(
    folder: string,
    options?: { into?: string },
  ): Promise<{
    status: "copied" | "nothing-to-copy" | "already-done";
    files: number;
    bytes: number;
    skipped: string[];
  }>;
};

/**
 * Copies the data folder's long-term-memory folder, where the memory lived before Capability API 1.866, into the
 * package's own folder. The Engine copies it once, checks every copy and leaves the old folder as it was. When a copy
 * fails its check the Engine removes what it copied, and this throws so the package does not start with no memory.
 */
export async function adoptLegacyLongTermMemoryFolder(files: LtmLegacyFolderFiles) {
  let adoption;
  try {
    adoption = await files.adoptLegacyFolder(LTM_LEGACY_DATA_FOLDER, { into: LTM_DIR_NAME });
  } catch (error) {
    throw new Error(
      `Long-Term Memory could not copy your memories from the data folder's ${LTM_LEGACY_DATA_FOLDER} folder into its own folder, so it did not start. That folder stays as it was, and the next start tries the copy again. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (adoption.status === "copied")
    logger.info("[ltm] Copied %d memory files (%d bytes) into the package's folder", adoption.files, adoption.bytes);
  if (adoption.skipped.length)
    logger.warn("[ltm] Did not copy links or other entries that are not files: %s", adoption.skipped.join(", "));
  return adoption;
}

export async function adoptLegacyLongTermMemoryAgentConfig(root: string) {
  const path = safeJoin(getLongTermMemoryDirectories(root).config, "agent-settings.json");
  if ((await readJsonFile<unknown>(path, null)) !== null) return;
  const getAgentConfig = getPackageRuntime().getAgentConfig;
  if (!getAgentConfig) return;
  try {
    const config = await getAgentConfig();
    if (!config) return;
    const settings = ltmAgentSettingsSchema.parse({
      ...config.settings,
      connectionId: config.settings.connectionId ?? config.connectionId ?? undefined,
    });
    await writeJsonAtomic(path, settings);
  } catch (error) {
    logger.warn(error, "[ltm] Could not adopt legacy agent settings");
  }
}
