// ponytail: this reads the Engine's own avatar folder, not Slurp's data, so it stays on node:fs and DATA_DIR. The
// Engine offers packages no read of its avatars yet; move this onto that once it exists.
import { closeSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { DATA_DIR } from "../../../utils/data-dir.js";
import { assertInsideDir, isAllowedImageBuffer } from "../../../utils/security.js";
import { NOODLER_MEDIA_PREFIX, SLP_CREATOR_MEDIA_WIDTHS, writeSlpMediaVariant } from "./slp-media.js";

const ENGINE_AVATAR_DIR = join(DATA_DIR, "avatars");
const ENGINE_AVATAR_EXTENSION = /\.(?:png|jpe?g|webp|gif|avif)$/iu;

/** The first bytes of a file: enough for every image signature, AVIF brands included. */
function readFileHeader(path: string): Buffer {
  const header = Buffer.alloc(256);
  const fd = openSync(path, "r");
  try {
    return header.subarray(0, readSync(fd, header, 0, header.length, 0));
  } finally {
    closeSync(fd);
  }
}

/**
 * The Engine avatar file behind `/api/avatars/file/<name>`, held to the checks the Engine's own route
 * makes: a plain name, a regular file whose real path stays in the avatar folder (no symlink out), and
 * image bytes. Null otherwise.
 */
function engineAvatarSource(fileName: string): string | null {
  if (
    !fileName ||
    fileName.startsWith(".") ||
    /[\\/\0]/u.test(fileName) ||
    fileName.includes("..") ||
    !ENGINE_AVATAR_EXTENSION.test(fileName)
  )
    return null;
  try {
    const source = assertInsideDir(ENGINE_AVATAR_DIR, join(ENGINE_AVATAR_DIR, fileName));
    assertInsideDir(realpathSync(ENGINE_AVATAR_DIR), realpathSync(source));
    if (!statSync(source).isFile()) return null;
    return isAllowedImageBuffer(readFileHeader(source), extname(fileName)) ? source : null;
  } catch {
    return null;
  }
}

/**
 * A width variant of an Engine avatar (`/api/avatars/file/<name>`). The Engine serves only the original,
 * often a 1-2.5 MB card PNG, and a feed of 44 px avatars pulled 16 MB on open. The variant is
 * cached in Slurp's own media namespace, never in the Engine's avatar folder; the `.w<width>.webp`
 * suffix keeps it out of backups. "original" when no variant can be made (an unlisted width, or no
 * `sharp`): the Engine's own route then serves the file. Null when the name is not an avatar picture
 * the Engine would serve.
 */
export async function resolveEngineAvatarVariant(
  fileName: string,
  width: number | undefined,
): Promise<string | "original" | null> {
  const source = engineAvatarSource(fileName);
  if (!source) return null;
  if (!width || !SLP_CREATOR_MEDIA_WIDTHS.includes(width as (typeof SLP_CREATOR_MEDIA_WIDTHS)[number])) {
    return "original";
  }
  // The Engine may write a new picture under the same name, so the cache key carries its mtime.
  // ponytail: replaced pictures leave their old variants behind (a few kB each); sweep them if that ever adds up.
  const variantPath = `${NOODLER_MEDIA_PREFIX}engine-avatars/${fileName}.${Math.trunc(statSync(source).mtimeMs)}.w${width}.webp`;
  const written = await writeSlpMediaVariant(variantPath, width, async () => readFileSync(source));
  return written ? variantPath : "original";
}
