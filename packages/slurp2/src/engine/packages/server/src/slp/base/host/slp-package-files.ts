import type { HostMedia, HostPackageFiles } from "../../../lib/host-runtime.js";
import { logger } from "../../../lib/logger.js";

/**
 * Slurp's own folder (api.files, Capability API 1.866): data-folder/package-data/slurp2. Its pictures and timeline
 * checkpoints live there under the folder names they had in the data folder before 0.6.0, so the paths stored rows
 * name stay valid after the copy.
 */
let files: HostPackageFiles | null = null;

export function setSlpPackageFiles(next: HostPackageFiles | undefined): void {
  files = next ?? null;
}

export function slpFiles(): HostPackageFiles {
  if (!files) throw new Error("[slurp2] Slurp's files are not ready: the package has not been activated.");
  return files;
}

/**
 * The Engine's own pictures (api.media, Capability API 1.867): its avatars, the gallery pictures a post links to and
 * Professor Mari's bundled sprites, read by the URL the Engine serves them at.
 */
let media: HostMedia | null = null;

export function setSlpEngineMedia(next: HostMedia | undefined): void {
  media = next ?? null;
}

export function slpEngineMedia(): HostMedia {
  if (!media) throw new Error("[slurp2] The Engine's pictures are not ready: the package has not been activated.");
  return media;
}

/**
 * The folders Slurp kept in the data folder before 0.6.0, each with the folder of its own it moves to. The manifest
 * lists the same folders in `legacyDataFolders`. Checkpoints go first, pictures last: once a folder is copied the
 * Engine never copies it again, so the folder that changes most is the one a failed start leaves uncopied.
 */
export const SLURP_LEGACY_FOLDERS = [
  { folder: "slurp2-checkpoints", into: "slurp2-checkpoints" },
  { folder: "gallery/slurp2-media", into: "slurp2-media" },
] as const;

/**
 * Copy the old folders into Slurp's own folder once, before anything reads them. The Engine checks every copy and
 * leaves the old folders as they were. A copy that fails throws, so Slurp does not start without its files.
 */
export async function adoptSlurpLegacyFolders(store: HostPackageFiles): Promise<void> {
  for (const { folder, into } of SLURP_LEGACY_FOLDERS) {
    let adoption: Awaited<ReturnType<HostPackageFiles["adoptLegacyFolder"]>>;
    try {
      adoption = await store.adoptLegacyFolder(folder, { into });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `[slurp2] Slurp could not copy its files from data/${folder} into its own folder, so it did not start. ` +
          `Nothing was removed: the files are still in data/${folder}. ${reason}`,
        { cause: error },
      );
    }
    if (adoption.status === "copied") {
      logger.info(
        "[slurp2] Copied %d files (%d bytes) from data/%s into Slurp's own folder; the old folder stays as it was",
        adoption.files,
        adoption.bytes,
        folder,
      );
    }
    if (adoption.skipped.length > 0) {
      logger.warn("[slurp2] Left %d links in data/%s uncopied: %s", adoption.skipped.length, folder, adoption.skipped);
    }
  }
}
