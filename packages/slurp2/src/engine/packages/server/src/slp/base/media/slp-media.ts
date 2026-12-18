import type { SlpReply } from "../host/slp-web-routes.js";
import type { SlpCreatorManagedPost } from "../../../../../shared/src/slp/slp-social.types.js";
import { logger } from "../../../lib/logger.js";
import { isAllowedImageBuffer } from "../../../utils/security.js";
import { getSharp } from "../../../utils/sharp.js";
import { newId } from "../../../utils/id-generator.js";
import { slpFiles } from "../host/slp-package-files.js";
import { slpImageSizeOfFile, type SlpImageSize } from "./slp-image-size.js";
import { slurpImageExtension } from "./slp-image-format.js";

/**
 * A generated PNG (or BMP) stored as a WebP at quality 90, same size: about a fifth of the
 * bytes on disk and in the full-screen view, with no visible change in a generated picture. Other
 * formats, and hosts without `sharp`, keep the provider's bytes.
 */
export async function slpCompactGeneratedImage(
  image: { base64: string; ext: string },
  keepOriginal = false,
): Promise<{ base64: string; ext: string }> {
  const ext = slurpImageExtension(image.base64, image.ext);
  if (keepOriginal || (ext !== "png" && ext !== "bmp")) return { base64: image.base64, ext };
  const sharp = await getSharp();
  if (!sharp) return { base64: image.base64, ext };
  try {
    const webp = await sharp(Buffer.from(image.base64, "base64")).webp({ quality: 90 }).toBuffer();
    return { base64: webp.toString("base64"), ext: "webp" };
  } catch (error) {
    logger.warn(error, "[slurp] Could not store a generated picture as WebP; keeping the original");
    return { base64: image.base64, ext };
  }
}

export { isAllowedImageBuffer } from "../../../utils/security.js";

// Slurp's pictures live in its own folder (api.files) under `slurp2-media/`, the folder they had in the data
// folder's gallery before 0.6.0, so the paths stored rows name stay valid after the copy. Only the access-checked
// media routes serve them. Renaming this orphans every stored path; migrate rather than rename.
export const NOODLER_MEDIA_PREFIX = "slurp2-media/";

/** A picture held until its rows are stored: `promote` writes it, `compensate` drops or removes it. */
export type SlpStagedMedia = {
  /** The stored path rows name, `slurp2-media/<namespace>/<id>.<ext>`. */
  filePath: string;
  promote(): Promise<void>;
  /** Never throws: a file left behind is only space. */
  compensate(): Promise<void>;
};

/**
 * Hold a picture for `namespace` (a folder under `slurp2-media/`) until the caller promotes it. Nothing reaches
 * Slurp's folder before `promote`, so a picture whose rows were never stored leaves no file behind. The extension
 * comes from the bytes when they show a picture type, as the Engine's staging did.
 */
export function stageSlurpMedia(namespace: string, base64: string, ext: string): SlpStagedMedia {
  const filePath = `${namespace}/${newId()}.${slurpImageExtension(base64, ext)}`;
  let data: Uint8Array | null = Buffer.from(base64, "base64");
  let stored = false;
  return {
    filePath,
    async promote() {
      if (stored) return;
      if (!data) throw new Error(`[slurp] ${filePath} was dropped before it was stored`);
      await slpFiles().write(filePath, data);
      stored = true;
      data = null;
    },
    async compensate() {
      data = null;
      if (stored) await unlinkCreatorMedia(filePath);
    },
  };
}

export type SlpCreatorPostMediaUpload = {
  buffer: Buffer;
  extension: string;
};

/** Access-checked serving URL for a NoodleR post's generated image. */
export function slpCreatorPostMediaUrl(postId: string): string {
  return `/api/slurp2/noodler/posts/${encodeURIComponent(postId)}/media`;
}

export function slpCreatorPostAttachmentUrl(postId: string, position: number): string {
  return `/api/slurp2/noodler/posts/${encodeURIComponent(postId)}/media/${position}`;
}

export const NOODLER_MEDIA_URL_PREFIX = "/api/slurp2/noodler/posts/";

/** Access-checked serving URL for a generated direct-message image. */
export function slurpMessageMediaUrl(messageId: string): string {
  return `/api/slurp2/messages/${encodeURIComponent(messageId)}/media`;
}

export type SlurpMessageMediaUpload = { buffer: Buffer; extension: string };

/** Stage a validated fan upload. The caller promotes it only after the message row exists. */
export function stageSlurpMessageMedia(upload: SlurpMessageMediaUpload): SlpStagedMedia {
  return stageSlurpMedia(`${NOODLER_MEDIA_PREFIX}messages`, upload.buffer.toString("base64"), upload.extension);
}

/**
 * Bind a stored NoodleR media URL to the persona it is being served to. The media route
 * gates on the persona, so audience-facing projections must carry it; unrelated (uploaded
 * or external) image URLs are returned untouched.
 */
export function slpCreatorPostMediaUrlForPersona(
  imageUrl: string | null,
  personaId: string,
  variant: "locked" | "original",
  version?: string,
): string | null {
  if (!imageUrl?.startsWith(NOODLER_MEDIA_URL_PREFIX)) return imageUrl;
  // `variant` partitions the browser cache only. The media route derives access from the
  // persona on every request and never trusts this caller-provided label for authorization.
  // `version` changes when a picture is redrawn under the same URL, so the browser drops the old one.
  const versionQuery = version ? `&v=${encodeURIComponent(version)}` : "";
  return `${imageUrl}?personaId=${encodeURIComponent(personaId)}&variant=${variant}${versionQuery}`;
}

/**
 * Promote uploaded NoodleR media and persist its stable post-owned references as one
 * compensating operation. A null result means the target disappeared before persistence.
 */
export async function persistCreatorPostWithUploadedMedia<T>(
  accountId: string,
  postId: string,
  upload: SlpCreatorPostMediaUpload,
  persist: (media: { imageUrl: string; noodlerMediaPath: string }) => Promise<T | null>,
): Promise<T | null> {
  const stagedMedia = stageSlurpMedia(
    `${NOODLER_MEDIA_PREFIX}${accountId}`,
    upload.buffer.toString("base64"),
    upload.extension,
  );
  try {
    await stagedMedia.promote();
    const result = await persist({
      imageUrl: slpCreatorPostMediaUrl(postId),
      noodlerMediaPath: stagedMedia.filePath,
    });
    if (result === null) await stagedMedia.compensate();
    return result;
  } catch (error) {
    await stagedMedia.compensate();
    throw error;
  }
}

// A locked post shows a blurred teaser, not a grey frame — that is what the onboarding
// wizard teaches users to recognise. The blur has to happen server-side: shipping the
// original bytes and blurring in CSS discloses the image to anyone who opens devtools.
// Downscaling to a handful of pixels before blurring makes the original unrecoverable
// rather than merely hidden.
const TEASER_WIDTH = 64;
const TEASER_SUFFIX = ".teaser-v4.jpg";
// 160: a thumbnail asked for it and, not listed, got the full original (about 2 MB) instead.
export const SLP_CREATOR_MEDIA_WIDTHS = [96, 160, 320, 480, 640, 960, 1280, 1600] as const;

/**
 * The stored width variant of a picture (`<path>.w<width>.webp`), written from `readSource` when it is missing.
 * False where `sharp` is unavailable (no Android prebuild) or the source cannot be read or decoded.
 */
export async function writeSlpMediaVariant(
  variantPath: string,
  width: number,
  readSource: () => Promise<Uint8Array | null>,
): Promise<boolean> {
  const files = slpFiles();
  try {
    if (await files.stat(variantPath)) return true;
    const sharp = await getSharp();
    if (!sharp) return false;
    const source = await readSource();
    if (!source) return false;
    const variant = await sharp(Buffer.from(source.buffer, source.byteOffset, source.byteLength))
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: width <= 320 ? 78 : 84 })
      .toBuffer();
    await files.write(variantPath, variant);
    return true;
  } catch (error) {
    // Another request may have written the same variant meanwhile; its file is just as valid.
    if (await files.stat(variantPath).catch(() => null)) return true;
    logger.warn(error, "[slurp] Failed to build %spx media variant %s", width, variantPath);
    return false;
  }
}

/** The stored path to serve for `path` at `width`: its width variant when that width is listed and can be built. */
export async function resolveCreatorMediaVariant(path: string, width: number | undefined): Promise<string> {
  if (!width || !SLP_CREATOR_MEDIA_WIDTHS.includes(width as (typeof SLP_CREATOR_MEDIA_WIDTHS)[number])) return path;
  const variantPath = `${path}.w${width}.webp`;
  return (await writeSlpMediaVariant(variantPath, width, () => slpFiles().read(path))) ? variantPath : path;
}

const LOCAL_REQUEST_URL = "http://slurp.invalid/";

/**
 * The first `length` bytes of a stored file, an empty array for an empty file, or null when there is none. Only
 * those bytes are read: `serve` answers a byte range.
 */
export async function readSlpMediaHead(path: string, length: number): Promise<Uint8Array | null> {
  const answer = await slpFiles().serve(
    path,
    new Request(LOCAL_REQUEST_URL, { headers: { Range: `bytes=0-${length - 1}` } }),
  );
  if (answer.status === 416) return new Uint8Array(0);
  if (!answer.ok) return null;
  return new Uint8Array(await answer.arrayBuffer()).subarray(0, length);
}

/**
 * The image type these bytes show. The ".avif" hint only turns on AVIF brand sniffing; every other
 * type is read from its own header. A generated BMP stays a BMP where sharp is missing
 * (`slpCompactGeneratedImage`), so it is recognised here too.
 */
function slpImageTypeOfBytes(bytes: Buffer): { ext: string; mimeType: string } | null {
  const image = isAllowedImageBuffer(bytes, ".avif");
  if (image) return image;
  return bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d ? { ext: "bmp", mimeType: "image/bmp" } : null;
}

/** The headers `serve` reads for ranges and conditional answers, taken from the route's request. */
const SERVE_REQUEST_HEADERS = ["range", "if-range", "if-none-match", "if-modified-since"] as const;

/**
 * Send a stored Slurp picture as the image type its own bytes show, with `nosniff`, never as the type
 * its file name suggests. A file that is not a picture is not sent at all.
 */
export async function sendSlurpImageFile(reply: SlpReply, path: string) {
  let type: { ext: string; mimeType: string } | null = null;
  try {
    const head = await readSlpMediaHead(path, 256);
    type = head ? slpImageTypeOfBytes(Buffer.from(head.buffer, head.byteOffset, head.byteLength)) : null;
  } catch {
    type = null;
  }
  if (!type) {
    // Drop the headers the caller set for the picture, so the 404 is neither cached nor named as one.
    return reply
      .removeHeader("Content-Disposition")
      .header("Cache-Control", "no-store")
      .code(404)
      .send({ error: "Not Found" });
  }
  // A file left by an older restore can carry another type's extension; a saved copy takes the bytes' one.
  const disposition = reply.getHeader("Content-Disposition");
  if (typeof disposition === "string") {
    reply.header("Content-Disposition", disposition.replace(/\.[a-z0-9]+"$/iu, `.${type.ext}"`));
  }
  const headers = new Headers();
  for (const name of SERVE_REQUEST_HEADERS) {
    const value = reply.request.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }
  // ponytail: `serve` writes its own Cache-Control ("private, max-age=0", revalidated by ETag) over the caller's, as
  // sendFile did with "public, max-age=0" on these routes. Pass the callers' value as `cacheControl` once their longer
  // cache lifetimes are wanted.
  const answer = await slpFiles().serve(
    path,
    new Request(LOCAL_REQUEST_URL, { method: reply.request.method, headers }),
    { contentType: type.mimeType },
  );
  return reply.send(answer);
}

/**
 * Blurred, unrecoverable teaser bytes for a locked post's media, cached next to the
 * original. Null where `sharp` is unavailable (no Android prebuild) or the source cannot be
 * decoded — callers must fail closed and serve nothing rather than the original.
 */
export async function readCreatorLockedTeaser(path: string): Promise<Buffer | null> {
  const files = slpFiles();
  const teaserPath = `${path}${TEASER_SUFFIX}`;
  const cached = await files.read(teaserPath);
  if (cached) return Buffer.from(cached.buffer, cached.byteOffset, cached.byteLength);
  const sharp = await getSharp();
  if (!sharp) return null;
  try {
    const source = await files.read(path);
    if (!source) return null;
    const teaser: Buffer = await sharp(Buffer.from(source.buffer, source.byteOffset, source.byteLength))
      .resize({ width: TEASER_WIDTH, withoutEnlargement: true })
      .blur(1.6)
      .jpeg({ quality: 60 })
      .toBuffer();
    // One write that replaces the whole file, so a request racing this one reads a complete teaser or none.
    await files.write(teaserPath, teaser);
    return teaser;
  } catch (error) {
    logger.warn(error, "[slurp] Failed to build locked teaser for %s", path);
    return null;
  }
}

export function readCreatorMediaPath(post: Pick<SlpCreatorManagedPost, "metadata">): string | null {
  const value = (post.metadata as Record<string, unknown> | null | undefined)?.noodlerMediaPath;
  return typeof value === "string" && value.startsWith(NOODLER_MEDIA_PREFIX) ? value : null;
}

/** The pixel size of a stored post picture (the client reserves its frame from it). */
export async function slpStoredMediaSize(mediaPath: unknown): Promise<SlpImageSize | null> {
  const path = typeof mediaPath === "string" ? resolveCreatorMediaStorePath(mediaPath) : null;
  return path ? slpImageSizeOfFile(path, readSlpMediaHead) : null;
}

/**
 * The path in Slurp's folder of a stored media path, or null when it is not one: it must sit under
 * `slurp2-media/` and have no empty, ".", "..", ":" or NUL part. Older rows may use "\" between folders.
 */
export function resolveCreatorMediaStorePath(relativePath: string): string | null {
  if (!relativePath.startsWith(NOODLER_MEDIA_PREFIX)) return null;
  const segments = relativePath.slice(NOODLER_MEDIA_PREFIX.length).split(/[\\/]/u);
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || /[:\0]/u.test(segment))) {
    return null;
  }
  return `${NOODLER_MEDIA_PREFIX}${segments.join("/")}`;
}

/** Whether a stored media path names a file in Slurp's folder. */
export async function creatorMediaExists(path: string | null): Promise<boolean> {
  if (!path) return false;
  return (await slpFiles().stat(path))?.kind === "file";
}

/** The cached teaser and width variants of `path`: derived from its bytes, never backed up. */
function isDerivedMedia(name: string): boolean {
  return name.endsWith(TEASER_SUFFIX) || /\.w\d+\.webp$/u.test(name);
}

/** The files derived from the original at `path`, with their sizes. */
async function listDerivedMedia(path: string) {
  return (await slpFiles().list(`${path}.`)).filter((file) => {
    const suffix = file.path.slice(path.length);
    return suffix === TEASER_SUFFIX || /^\.w\d+\.webp$/u.test(suffix);
  });
}

/** Best-effort removal of an owned NoodleR-media file when its post is deleted. */
export async function unlinkCreatorMedia(relativePath: string | null): Promise<boolean> {
  if (!relativePath) return true;
  const path = resolveCreatorMediaStorePath(relativePath);
  if (!path) return false;
  try {
    const files = slpFiles();
    await files.remove(path);
    // The cached teaser and width variants are derived from the same bytes and must not outlive them.
    for (const derived of await listDerivedMedia(path)) await files.remove(derived.path);
    return true;
  } catch (error) {
    logger.warn(error, "[slurp] Failed to remove Slurp media file %s", relativePath);
    return false;
  }
}

/** Bytes that deleting one original will reclaim, including its cached teaser and width variants. */
export async function estimateCreatorMediaRemovalBytes(relativePath: string): Promise<number> {
  const path = resolveCreatorMediaStorePath(relativePath);
  if (!path) return 0;
  try {
    const original = await slpFiles().stat(path);
    const derived = await listDerivedMedia(path);
    return (original?.kind === "file" ? original.size : 0) + derived.reduce((total, file) => total + file.size, 0);
  } catch {
    // A preview is advisory and files can disappear between reads. Execution still
    // resolves and removes each path through the guarded helper above.
    return 0;
  }
}

/** Current size of the complete Slurp-owned media namespace, derivatives included. */
export async function summarizeCreatorMedia(): Promise<{ files: number; bytes: number }> {
  const files = await slpFiles().list(NOODLER_MEDIA_PREFIX);
  return { files: files.length, bytes: files.reduce((total, file) => total + file.size, 0) };
}

/** Best-effort removal of a creator's whole owned NoodleR media namespace on account deletion. */
export async function removeCreatorAccountMedia(accountId: string): Promise<void> {
  if (!accountId || accountId === "." || accountId === ".." || /[\\/:\0]/u.test(accountId)) return;
  try {
    await slpFiles().remove(`${NOODLER_MEDIA_PREFIX}${accountId}`);
  } catch (error) {
    logger.warn(error, "[slurp] Failed to remove Slurp media dir for account %s", accountId);
  }
}

/** Remove only the Slurp media namespace. Engine and Noodle media stay outside this path. */
export async function removeAllCreatorMedia(): Promise<void> {
  try {
    await slpFiles().remove(NOODLER_MEDIA_PREFIX.slice(0, -1));
  } catch (error) {
    logger.warn(error, "[slurp] Failed to remove all Slurp media");
  }
}

/** Every owned media file, as archive-relative paths with their stored paths, for a backup export. */
export async function listCreatorMediaFiles(): Promise<Array<{ relativePath: string; path: string }>> {
  // Teasers and width variants are derived from the original bytes, so the archive carries
  // only the originals and the derivatives are regenerated on demand after a restore.
  return (await slpFiles().list(NOODLER_MEDIA_PREFIX))
    .filter((file) => !isDerivedMedia(file.path))
    .map((file) => ({ relativePath: `media/${file.path.slice(NOODLER_MEDIA_PREFIX.length)}`, path: file.path }));
}

/** The extensions a restored picture may carry, each with the type its bytes must show. */
const RESTORABLE_IMAGE_TYPES: Readonly<Record<string, string>> = {
  ".png": "png",
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".webp": "webp",
  ".gif": "gif",
  ".avif": "avif",
};

/**
 * Write one media file back from a backup archive.
 *
 * The archive stores media under `media/<accountId>/<file>`, which maps to the owned namespace
 * `<NOODLER_MEDIA_PREFIX><accountId>/<file>`. Anything that escapes that namespace, is not a PNG,
 * JPEG, WebP, GIF or AVIF picture, or whose extension names another type than its bytes show, is
 * refused: a backup archive is untrusted input even when this package wrote it. Slurp itself always
 * names a picture by its bytes, so a refused file is not one it wrote; rows that name it point at no
 * file, as they do for a picture missing from the archive.
 */
export async function restoreCreatorMediaFile(archivePath: string, data: Buffer): Promise<boolean> {
  if (!archivePath.startsWith("media/")) return false;
  const path = resolveCreatorMediaStorePath(`${NOODLER_MEDIA_PREFIX}${archivePath.slice("media/".length)}`);
  if (!path) return false;
  // The extension as `extname` reads it: after the last dot of the name, and a name that starts with its only dot has none.
  const dot = path.lastIndexOf(".");
  const expected = dot > path.lastIndexOf("/") + 1 ? RESTORABLE_IMAGE_TYPES[path.slice(dot).toLowerCase()] : undefined;
  if (!expected || isAllowedImageBuffer(data, ".avif")?.ext !== expected) return false;
  try {
    await slpFiles().write(path, data);
    return true;
  } catch (error) {
    logger.warn(error, "[slurp2] Failed to restore media file %s", archivePath);
    return false;
  }
}
