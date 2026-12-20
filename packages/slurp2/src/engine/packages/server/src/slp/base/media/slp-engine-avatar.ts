import { slpEngineMedia } from "../host/slp-package-files.js";
import { NOODLER_MEDIA_PREFIX, SLP_CREATOR_MEDIA_WIDTHS, writeSlpMediaVariant } from "./slp-media.js";

const ENGINE_AVATAR_EXTENSION = /\.(?:png|jpe?g|webp|gif|avif)$/iu;

/**
 * The Engine's URL for an avatar file name, or null for a name its avatar route would not serve. api.media reads the
 * file with the checks that route makes: a regular file whose real path stays in the data folder, and picture bytes
 * that match the extension.
 */
function engineAvatarUrl(fileName: string): string | null {
  if (
    !fileName ||
    fileName.startsWith(".") ||
    /[\\/\0]/u.test(fileName) ||
    fileName.includes("..") ||
    !ENGINE_AVATAR_EXTENSION.test(fileName)
  )
    return null;
  return `/api/avatars/file/${encodeURIComponent(fileName)}`;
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
  const url = engineAvatarUrl(fileName);
  const source = url ? await slpEngineMedia().stat(url) : null;
  if (!url || !source) return null;
  if (!width || !SLP_CREATOR_MEDIA_WIDTHS.includes(width as (typeof SLP_CREATOR_MEDIA_WIDTHS)[number])) {
    return "original";
  }
  // The Engine may write a new picture under the same name, so the cache key carries its mtime.
  // ponytail: replaced pictures leave their old variants behind (a few kB each); sweep them if that ever adds up.
  const variantPath = `${NOODLER_MEDIA_PREFIX}engine-avatars/${fileName}.${source.lastModified}.w${width}.webp`;
  const written = await writeSlpMediaVariant(
    variantPath,
    width,
    async () => (await slpEngineMedia().read(url))?.bytes ?? null,
  );
  return written ? variantPath : "original";
}
