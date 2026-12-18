// Before 1.28.0 Gacha Forge kept its banner animations and combat voice lines in this folder of Marinara's data folder,
// read with node:fs. They now live in the package's own folder (api.files, Capability API 1.866). The Engine copies
// the old folder there once, checks every copy and leaves the old folder as it was.
export const FORGE_LEGACY_DATA_FOLDER = "capability-package-data/gacha-forge";

// Runs first in activate(), before anything reads or writes those files. A failed copy stops the start, so Gacha Forge
// never opens on an empty folder while the player's clips sit in the old one.
export async function forgeAdoptPackageFiles(api) {
  if (!api?.files || typeof api.registerRoutes !== "function")
    throw new Error(
      "Gacha Forge did not start: it needs a Marinara Engine with Capability API 1.868 (package files and web routes). Update Marinara Engine.",
    );
  let adopted;
  try {
    adopted = await api.files.adoptLegacyFolder(FORGE_LEGACY_DATA_FOLDER);
  } catch (error) {
    throw new Error(
      `Gacha Forge did not start: copying its banner animations and combat voices from ${FORGE_LEGACY_DATA_FOLDER} failed, and that folder was left as it was. ${error?.message || error}`,
      { cause: error },
    );
  }
  const logger = api.runtime?.logger;
  if (adopted.status === "copied")
    logger?.info(
      "[gacha-forge] Copied %d files (%d bytes) from %s",
      adopted.files,
      adopted.bytes,
      FORGE_LEGACY_DATA_FOLDER,
    );
  if (adopted.skipped.length)
    logger?.warn(
      "[gacha-forge] Did not copy these links and other non-files from %s: %s",
      FORGE_LEGACY_DATA_FOLDER,
      adopted.skipped.join(", "),
    );
  return adopted;
}
