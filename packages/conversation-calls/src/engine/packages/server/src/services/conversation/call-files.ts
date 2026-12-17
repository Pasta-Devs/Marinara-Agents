// Calls keeps its files in the Engine's package store (api.files, Capability API 1.866): call video clips under
// character-videos/<character or persona id>/ and soundboard uploads under sounds/. Before 1.4.0 they lived in the data
// folder's conversation-call-character-videos and conversation-call-sounds; activation copies those in once.
import { logger } from "../../lib/logger.js";
import type { HostPackageFiles } from "../../lib/host-runtime.js";

/** The folders Calls used before, and where each goes in the store. The manifest lists them in legacyDataFolders. */
export const CALL_LEGACY_FOLDERS = [
  { folder: "conversation-call-character-videos", into: "character-videos" },
  { folder: "conversation-call-sounds", into: "sounds" },
] as const;

let bound: HostPackageFiles | null = null;

/**
 * Copies the old folders into the store, then hands the store to Calls. Runs in activate() before anything reads a
 * file. The Engine copies each folder once, checks every copy and leaves the old folder as it was; when a copy fails
 * its check this throws, so Calls stops instead of starting without its clips and sounds.
 */
export async function startCallFiles(files: HostPackageFiles | null | undefined): Promise<() => void> {
  if (typeof files?.adoptLegacyFolder !== "function") {
    throw new Error("Calls needs a Marinara Engine with capability API 1.866 (package files).");
  }
  for (const { folder, into } of CALL_LEGACY_FOLDERS) {
    let adoption;
    try {
      adoption = await files.adoptLegacyFolder(folder, { into });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Calls did not start: it could not copy its files from ${folder} into its package folder (${reason}). ` +
          "The old folder is unchanged, and the copy runs again the next time this version of Calls starts.",
        { cause: error },
      );
    }
    if (adoption.status === "copied") {
      logger.info(
        "[conversation-call] Copied %d files (%d bytes) from %s into the package folder",
        adoption.files,
        adoption.bytes,
        folder,
      );
    }
    if (adoption.skipped.length) {
      logger.warn("[conversation-call] Left %d links in %s uncopied", adoption.skipped.length, folder);
    }
  }
  bound = files;
  return () => {
    if (bound === files) bound = null;
  };
}

/** The store. Throws before activation, so nothing reads or writes Calls' files while they are being copied. */
export function callFiles(): HostPackageFiles {
  if (!bound) throw new Error("Calls has not started, so its files are not available yet.");
  return bound;
}

/**
 * A soundboard upload's place in the store. Sounds saved before 1.4.0 recorded the absolute path of their file in
 * conversation-call-sounds, a flat folder copied whole into sounds/, so the file name finds the copy.
 */
export function soundStorePath(filePath: string): string | null {
  const name = filePath.split(/[\\/]/u).pop() ?? "";
  return /^[^:\0]+$/u.test(name) && name !== "." && name !== ".." ? `sounds/${name}` : null;
}
