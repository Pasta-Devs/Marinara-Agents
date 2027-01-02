// Otome Hearth: the films of animated scenes (#3169): the prompt, the clip, its file and its address
// A film is made from the key image of the one node that carries its chapter's animated scene (ChapterNode.animated), as
// soon as that picture is painted. S/art/cg.ts decides when and keeps the record (beat.cg.film), by a paint's rules;
// here is how one is made: the video prompt writer's call (`videoPrompts`, S/prompts.ts filmWriterMessages), whose
// prompt is kept on the beat, so a retry on the same picture does not pay for it again; then the paid clip, through the
// Engine's animateGalleryImage (Capability API 1.384), which holds the key and the provider's queue. What a connection
// makes (its lengths, its prompt limit, its own instructions) comes from the Engine where it can tell (`describe`).
// The clip is a file of the package's own (api.files, Capability API 1.866), films/<digest of the run>/<digest of the
// clip>.mp4, and never changes: a new film is a new file. GET /api/otome-forge/films/<run>/<clip>.mp4 serves it as a
// `media` route (Capability API 1.869), beside the package's admin routes, because a <video> sends no admin secret.
// #3218: where the connection takes them (`describe`, Capability API 1.884), the clip gets more pictures than the key
// image: one of each person in it, in this scene's clothes, and its last frame, painted as the key image was
// (S/art/cg.ts endPicture) and kept here as films/<digest of the run>/<digest of the picture>.<type> until the film is made.
import { z } from "zod";
import type {
  CgFilm,
  FilmWrittenPrompt,
  VideoSettings,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  defaultVideos,
  explicitFilmAllowed,
  FILM_SECONDS_MAX,
  FILM_SECONDS_MIN,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import type { CapabilityGalleryImageAnimationInput } from "@marinara-engine/shared";
import { generateJson, resolveConnectionId } from "../generation.js";
import { noJobConnection } from "../http.js";
import { filmWriterMessages, type FilmWriterInput } from "../prompts.js";
import { GALLERY_REF_PREFIX, engineImage, type GeneratedImage, styleWords } from "./image-client.js";
import { imagesOf, paintSettled, startPaint, type ArtDeps, type PaintOwner } from "./paint.js";

/** The slice of the package's own folder (api.files) that films use. */
export interface FilmFiles {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, data: Uint8Array): Promise<unknown>;
  remove(path: string): Promise<unknown>;
  stat(path: string): Promise<{ kind: string; size: number } | null>;
  serve(
    path: string,
    request: Request,
    options: { contentType: string; cacheControl: string },
  ): Response | Promise<Response>;
}

// The files

const FILMS_URL = "/api/otome-forge/films";
const CLIP_MAX_BYTES = 128 * 1024 * 1024;
/** SHA-256 in hex, from the web's own crypto: the phone apps run this file without Node. */
export async function digest(value: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The file a film's address names, or null for an address that is not one. */
function filmPath(url: string | undefined): string | null {
  const name = url?.startsWith(`${FILMS_URL}/`) ? url.slice(FILMS_URL.length + 1) : "";
  return /^[a-f0-9]{64}\/[a-f0-9]{64}\.mp4$/u.test(name) ? `films/${name}` : null;
}

/** Removes a film nothing shows any more, or (#3218) the end picture of one. Never throws. */
export async function removeFilm(
  { files, runtime }: Pick<ArtDeps, "files" | "runtime">,
  url: string | undefined,
): Promise<void> {
  const path = filmPath(url) ?? endPicturePath(url);
  if (!path) return;
  try {
    await files?.remove(path);
  } catch (error) {
    runtime.logger.warn(
      "[otome-forge] could not remove a film: %s",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** #3218: `file` when it names an end picture, as the beat keeps it (CgFilmEnd.file); no route serves one. */
const endPicturePath = (file: string | undefined): string | null =>
  file && /^films\/[a-f0-9]{64}\/[a-f0-9]{64}\.(?:png|jpg|gif|webp|avif)$/u.test(file) ? file : null;

/** Keeps a painted end picture beside the run's films; resolves its file. */
export async function saveEndPicture(
  { files }: Pick<ArtDeps, "files">,
  runId: string,
  { base64, ext }: Pick<GeneratedImage, "base64" | "ext">,
): Promise<string> {
  const bytes = Buffer.from(base64, "base64");
  const file = `films/${await digest(runId)}/${await digest(bytes)}${ext}`;
  await files!.write(file, bytes);
  return file;
}

/** A kept end picture as a data URL, or undefined when its file is gone. */
export async function readEndPicture(
  { files }: Pick<ArtDeps, "files">,
  file: string | undefined,
): Promise<string | undefined> {
  const path = endPicturePath(file);
  const bytes = path ? await files?.read(path) : null;
  const image = bytes && engineImage(`data:image/png;base64,${Buffer.from(bytes).toString("base64")}`);
  return image ? `data:${image.mime};base64,${image.base64}` : undefined;
}

/** Removes every film of a deleted story. Throws when a file cannot be removed, so the delete can be tried again. */
export async function removeRunFilms({ files }: Pick<ArtDeps, "files">, runId: string): Promise<void> {
  await files?.remove(`films/${await digest(runId)}`);
}

/** The route that sends a film, for api.registerRoutes; api.files.serve answers byte ranges, HEAD and 304. */
export function filmRoutes(files: FilmFiles) {
  return [
    {
      method: "GET" as const,
      path: "/:run/:file",
      media: true,
      async handler(request: Request, { params }: { params: Record<string, string> }): Promise<Response> {
        const path = filmPath(`${FILMS_URL}/${params.run}/${params.file}`);
        const file = path ? await files.stat(path).catch(() => null) : null;
        if (!path || file?.kind !== "file") return new Response(null, { status: 404 });
        return files.serve(path, request, {
          contentType: "video/mp4",
          cacheControl: "private, max-age=31536000, immutable",
        });
      },
    },
  ];
}
export const FILM_ROUTES_PREFIX = FILMS_URL;

// The films being made in this process

const making = new Map<string, AbortController>();

/** Marks a film as being made here, as startPaint does; null while another one of its scene is. */
export function startFilm(runId: string, owner: PaintOwner): { signal: AbortSignal; release: () => void } | null {
  const release = startPaint(runId, owner);
  if (!release) return null;
  const key = `${runId}|${owner}`;
  const controller = new AbortController();
  making.set(key, controller);
  return {
    signal: controller.signal,
    release: () => {
      if (making.get(key) === controller) making.delete(key);
      release();
    },
  };
}

/** Stops the film being made of a scene, if there is one, and resolves once its record is settled. */
export function stopFilm(runId: string, owner: PaintOwner): Promise<void> {
  making.get(`${runId}|${owner}`)?.abort();
  return paintSettled(runId, owner);
}

/** Stops every film being made in a story that is being deleted. */
export function stopFilms(runId: string): void {
  for (const [key, controller] of making) if (key.startsWith(`${runId}|`)) controller.abort();
}

// What a connection makes

/** Which connection makes a scene's film, and whose it is: the explicit videos' one where the film may be explicit. */
export function filmConnection(
  world: World,
  explicit: boolean | undefined,
): { connectionId: string | null; connection: NonNullable<CgFilm["connection"]> } {
  const { connectionId, explicitConnectionId }: VideoSettings = world.videos ?? defaultVideos();
  return explicit && explicitConnectionId && explicitFilmAllowed(world)
    ? { connectionId: explicitConnectionId, connection: "explicit" }
    : { connectionId, connection: "video" };
}

/**
 * What a video connection makes (the Engine's CapabilityVideoConnectionInfo, Capability API 1.881). #3218: 1.884 adds
 * whether the clip can end on a picture, how many pictures of people go along with the first frame, and the longest clip
 * with either; an older Engine tells none of them.
 */
interface VideoConnectionInfo {
  minSeconds: number;
  maxSeconds: number;
  promptMaxLength: number | null;
  startsFromPicture: boolean;
  instructions: string;
  endsOnPicture?: boolean;
  characterPictures?: number;
  maxSecondsWithPictures?: number;
}

/** What the connection makes; null from an Engine that cannot tell. */
export async function describeVideos(
  deps: Pick<ArtDeps, "runtime">,
  connectionId: string,
): Promise<VideoConnectionInfo | null> {
  const videos = deps.runtime.integrations?.videos as
    { describe?: (connectionId: string) => Promise<VideoConnectionInfo> } | undefined;
  return typeof videos?.describe === "function" ? await videos.describe(connectionId) : null;
}

/** What the film's writer is told about the connection. */
type FilmLimits = Pick<FilmWriterInput, "min" | "max" | "promptMaxLength" | "startsFromPicture" | "instructions">;

/** The lengths a film may have, the prompt limit, whether it starts from a picture, and the connection's instructions. */
function filmLimits(info: VideoConnectionInfo | null, longest: number, withPictures: boolean): FilmLimits {
  const min = info?.minSeconds ?? FILM_SECONDS_MIN;
  const max = (withPictures ? info?.maxSecondsWithPictures : undefined) ?? info?.maxSeconds ?? FILM_SECONDS_MAX;
  return {
    min,
    max: Math.max(min, Math.min(longest, max)),
    promptMaxLength: info?.promptMaxLength ?? null,
    startsFromPicture: info?.startsFromPicture ?? true,
    instructions: info?.instructions ?? "",
  };
}

// The prompt

const FilmReplySchema = z.object({
  seconds: z.number(),
  prompt: z.string().trim().min(1),
  // Asked for with an end picture only; a reply without it is a film without one.
  end: z.string().trim().nullish(),
});

/**
 * The film's prompt and length for `frame`: `kept` while everything it was written from stays the same (`basis`), else
 * a new call on the Video prompts connection.
 */
export async function writeFilmPrompt(
  deps: ArtDeps,
  runId: string,
  frame: Omit<FilmWriterInput, "world" | "pictureStyle" | keyof FilmLimits> & { world: World },
  /** The picture it starts from, the connection that makes it, and what that one makes. */
  { ref, connectionId, info }: { ref: string; connectionId: string; info: VideoConnectionInfo | null },
  kept: FilmWrittenPrompt | undefined,
  { debugMode, signal }: { debugMode: boolean; signal: AbortSignal },
): Promise<FilmWrittenPrompt> {
  const { world } = frame;
  const writer = resolveConnectionId(world, "videoPrompts");
  if (!writer) throw noJobConnection("videoPrompts");
  const withPictures = !!frame.pictured || !!frame.ending;
  const limits = filmLimits(info, (world.videos ?? defaultVideos()).maxSeconds, withPictures);
  const messages = filmWriterMessages({
    ...frame,
    ...limits,
    // It is sent no picture whose style it could keep.
    ...(limits.startsFromPicture === false ? { pictureStyle: await styleWords(imagesOf(deps), world.images) } : {}),
  });
  // The messages hold all it is written from: the scene, the looks, the rating, the style, the lengths, the instructions.
  const basis = (await digest(JSON.stringify([writer, connectionId, ref, messages]))).slice(0, 16);
  if (kept?.basis === basis) return kept;
  const { value } = await generateJson(deps, {
    runId,
    job: "videoPrompts",
    label: "film-prompt",
    messages,
    schema: FilmReplySchema,
    maxTokens: 3000,
    debugMode,
    lane: "background",
    connectionId: writer,
    signal,
  });
  const seconds = Math.min(limits.max, Math.max(limits.min, Math.round(value.seconds)));
  return { text: value.prompt, seconds, basis, ...(frame.ending && value.end ? { end: value.end } : {}) };
}

// The clip

/** The longest one clip may take before it counts as failed; the Engine ends a provider's own silence before that. */
const FILM_DEADLINE_MS = 60 * 60_000;
export const FILM_SERVICE = { name: "The video service", deadlineMs: FILM_DEADLINE_MS };

/** #3218: the pictures that go along with the first frame (animateGalleryImage's inputs since Capability API 1.884). */
export interface ClipPictures {
  /** Each a data URL, with the name the film's prompt calls that person. */
  characterImages?: Array<{ name: string; image: string }>;
  /** The film's last frame, a data URL. */
  lastFrameImage?: string;
}

/** The paid call: the clip that starts from gallery picture `ref`, saved as a file; resolves its address. */
export async function makeClip(
  deps: ArtDeps,
  runId: string,
  {
    ref,
    connectionId,
    written,
    pictures,
  }: { ref: string; connectionId: string; written: FilmWrittenPrompt; pictures: ClipPictures },
  { debugMode, signal }: { debugMode: boolean; signal: AbortSignal },
): Promise<{ url: string }> {
  const animate = deps.runtime.integrations?.videos.animateGalleryImage as
    | ((input: CapabilityGalleryImageAnimationInput & ClipPictures) => Promise<{ base64: string; mimeType: string }>)
    | undefined;
  if (!deps.files || !animate) throw new Error("This Marinara Engine makes no videos for packages.");
  // A stop ends the wait at once, whether or not the provider listens to its signal.
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  signal.throwIfAborted();
  const video = await Promise.race([
    animate({
      connectionId,
      galleryImageId: ref.slice(GALLERY_REF_PREFIX.length),
      prompt: written.text,
      durationSeconds: written.seconds,
      aspectRatio: "9:16",
      ...pictures,
      debugMode,
      signal,
    }),
    stopped,
  ]);
  const bytes = Buffer.from(video.base64, "base64");
  if (
    video.mimeType !== "video/mp4" ||
    bytes.length < 12 ||
    bytes.length > CLIP_MAX_BYTES ||
    bytes.toString("ascii", 4, 8) !== "ftyp"
  ) {
    throw new Error("The video service did not return an MP4 video.");
  }
  const name = `${await digest(runId)}/${await digest(bytes)}.mp4`;
  await deps.files.write(`films/${name}`, bytes);
  return { url: `${FILMS_URL}/${name}` };
}
