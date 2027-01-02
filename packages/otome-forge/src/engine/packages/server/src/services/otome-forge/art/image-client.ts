// Otome Hearth: painting over loopback
// A port of Gacha Forge's forgeLegacyImageClient (server.mjs, around offset 185975), reduced to what setup paints. The
// Engine has no server image API that takes a connection id, so the server calls its own HTTP routes on 127.0.0.1:
// POST /api/characters/avatar-generation paints (with debugMode, so the Engine logs the prompt in debug mode), and
// /api/global-gallery keeps the result. A loopback call is ordinary trusted server code and needs no permission.
// The methods are named generatePortrait, generateOutfit (a look won on Wish) and generateBannerArt so the kit's
// forgeWrapImageReferenceClient adds each subject's card or persona avatar (or saved portrait) as a reference; that
// wrapper also needs characterCard, personaAvatar and cardAvatarImage. generateImage is one paid image with exactly the
// references it is given (a place has none; an expression edit has its base) and saves nothing: uploadToGallery keeps
// it, in the shape the kit's expressions module calls.
import { forgeEngineLocalHeaders } from "@forge-kit/engine-local-auth.mjs";
import {
  forgeLocalAvatarPath,
  forgeSubjectReference,
  forgeWrapImageReferenceClient,
} from "@forge-kit/image-avatar-references.mjs";
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import { parseJson } from "@helper-kit/readers";
import type { CharacterCaption } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { paintsOnExplicitConnection } from "../../../../../client/src/features/otome-forge/shared/content.js";

/** Whose likeness a look keeps: the fields forgeWrapImageReferenceClient reads to find a reference image. */
export interface ImageSubject {
  kind: "character";
  cardId?: string;
  personaId?: string;
  portrait?: string;
  /** The last likeness the kit tries, after the card or persona avatar and `portrait` (cgSubjects: their outfit). */
  avatarPath?: string;
  /**
   * Only the card or persona avatar, never the card's full-body sprite: scene art's stand-in while someone's outfit has
   * no picture yet (art/cg.ts cgSubjects), so no picture shows clothes the prompt does not name.
   */
  avatarOnly?: true;
  /**
   * #2982: one likeness even for a portrait: the card's neutral full body, else its avatar (a side character's sprite,
   * S/art/side-sprites.ts). A card whose two pictures show different forms was painted as two figures side by side.
   */
  oneLikeness?: true;
  outfits?: unknown[];
  /** The look worn now: the kit sends its image after the faces for scene and banner art. */
  wornOutfit?: string;
  /**
   * The person this paint must show as themselves (their name, for the error). When they have a picture to send but
   * none of it loads, the paint stops before the paid call (MissingLikenessError) instead of painting a stranger.
   */
  who?: string;
}

/** A person's pictures exist but none could be loaded: thrown before the paid call, so the paint fails with Retry. */
export class MissingLikenessError extends Error {
  constructor(who: string) {
    super(`No picture of ${who} could be loaded to send as a reference, so nothing was painted or paid for.`);
    this.name = "MissingLikenessError";
  }
}

/**
 * #2594: the Engine's image route answered a paid call with a 5xx: the image provider's refusal (no credit, a bad key,
 * a rate limit). `reason` is what the Engine said, the provider's own message; the message keeps the route and status
 * for the logs. The route's own 4xx (no such connection, a size it refuses) stays a plain error.
 */
export class ImageProviderError extends Error {
  readonly reason: string;
  constructor(
    answer: Error,
    readonly status: number,
    reason?: string,
  ) {
    super(answer.message, { cause: answer });
    this.name = "ImageProviderError";
    this.reason = reason || answer.message;
  }
}

/** The look the subject wears, as the kit finds it (sent only with scene art). */
function wornLookPath(subject: Pick<ImageSubject, "wornOutfit" | "outfits">): string {
  const id = str(subject.wornOutfit);
  const outfits = (Array.isArray(subject.outfits) ? subject.outfits : []) as Array<{
    id?: unknown;
    url?: unknown;
  } | null>;
  return id ? forgeLocalAvatarPath(outfits.find((item) => str(item?.id) === id)?.url) : "";
}

/**
 * Whether the subject has a picture the kit could send: a portrait, avatarPath or (for scene art) worn look the Engine
 * serves, or a card or persona whose avatar it serves. Reads the card or persona only; no image is fetched.
 */
export async function hasLikenessSource(
  client: Pick<ImageClient, "characterCard" | "personaAvatar">,
  subject: Omit<ImageSubject, "kind">,
  scene = false,
): Promise<boolean> {
  if ([subject.portrait, subject.avatarPath].some((path) => forgeLocalAvatarPath(path))) return true;
  if (scene && wornLookPath(subject)) return true;
  try {
    const avatar = str(subject.cardId)
      ? (await client.characterCard(str(subject.cardId)))?.avatarPath
      : str(subject.personaId)
        ? await client.personaAvatar(str(subject.personaId))
        : "";
    return !!forgeLocalAvatarPath(avatar);
  } catch {
    return false;
  }
}

export interface PortraitRequest {
  connectionId: string;
  /** Names the prompt override: the Engine matches `avatar:<slug of name>`. */
  name: string;
  /** `unit`, as forgeWrapImageReferenceClient reads it for generatePortrait. */
  unit: ImageSubject;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  debugMode: boolean;
  /** Added by forgeWrapImageReferenceClient; at most 4 reach the provider. */
  referenceImages?: string[];
}

/** A painted image, already in the Global Gallery. `id` names it for `global-gallery:<id>` references. */
export interface PaintedImage {
  url: string;
  id?: string;
}

/** One paid image: the prompt goes to the Engine as the override for `name`, with these references (at most 4). */
export interface ImageRequest {
  connectionId: string;
  /** Names the prompt override (`avatar:<slug of name>`) and the gallery file. */
  name: string;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  debugMode: boolean;
  referenceImages?: string[];
  /**
   * How many of `referenceImages`, first in order, picture someone in it, one each (absent: one). NovelAI is sent those
   * alone, never the outfit or place pictures after them, which it would read as more people.
   */
  characters?: number;
  /** NovelAI V4+ captions, one per person (only where promptWriter reported the connection takes them). */
  characterPrompts?: CharacterCaption[];
}

/**
 * What a key image's prompt writer gets from the Engine for an image connection (S/prompts.ts
 * cgWriterMessages): the Illustrator's Illustration mode whole (null while it is not installed, or on an Engine before
 * GET /api/characters/avatar-generation/prompt-writer), how many NovelAI captions the connection takes (0: none), and
 * the connection's Image prompting instructions whole.
 */
export interface PromptWriterGuide {
  illustration: { name: string; text: string } | null;
  captions: number;
  instructions: string;
}

/** An image the Engine painted, not saved yet. `overrideTook` is false when the Engine compiled its own prompt. */
export interface GeneratedImage {
  mime: string;
  ext: string;
  base64: string;
  width: number;
  height: number;
  /** The prompt the Engine sent the provider. */
  prompt: string;
  /** The prompt Otome asked for. */
  sentPrompt: string;
  overrideTook: boolean;
}

/** A story CG or banner art: `units` are the people in it, whose references the wrapper adds. */
export interface SceneRequest extends ImageRequest {
  units: ImageSubject[];
}

/** The parts of an Engine image style profile a prompt override has to carry itself (the Engine skips the profile). */
export interface StyleProfile {
  styleText: string;
  positiveTags: string;
  negativeTags: string;
  /** The profile writes tag prompts (its promptMode is "tagged" or "danbooru"), not sentences. */
  tagged?: boolean;
  /** #2465: NovelAI paints it, so the prompt leads with its people counts (S/prompts.ts novelAiCounts). */
  novelai?: boolean;
  /**
   * #2654: the connection draws real alpha from NovelAI's transparency tags (drawsAlphaFromTags), so a picture that is
   * cut out asks for those tags instead of a chroma matte (S/prompts.ts cutoutBackground).
   */
  transparent?: boolean;
  /**
   * #2719: the connection takes NovelAI V4+ captions (PromptWriterGuide.captions), so a picture of two or more people
   * gives each one's look a caption of their own (S/prompts.ts cgPrompt).
   */
  captions?: boolean;
  /**
   * #2938: a tag profile whose tags open with Pony's score tags: those tags, which open every prompt (Pony models read
   * them at the very front), in place of positiveTags, which is then empty.
   */
  lead?: string;
}

/** An Engine image style profile as Settings → Images & videos lists it (GET /image-style-profiles). */
export interface StyleProfileOption {
  id: string;
  name: string;
  /** The Engine's promptMode: "natural", "tagged", "danbooru" or "hybrid". */
  promptMode: string;
}

export interface ImageClient {
  /** Paints one image and uploads it to the Global Gallery. Throws on any failure; it never retries. */
  generatePortrait(request: PortraitRequest): Promise<PaintedImage>;
  /** A new look for the same person (S/art/outfits.ts): as generatePortrait, with the subject's likeness kept. */
  generateOutfit(request: PortraitRequest): Promise<PaintedImage>;
  /** Paints a scene with its people (each one's reference added by the wrapper) and uploads it. Never retries. */
  generateBannerArt(request: SceneRequest): Promise<PaintedImage>;
  /** One paid image, not saved. Throws on any failure; it never retries. */
  generateImage(request: ImageRequest): Promise<GeneratedImage>;
  /** Keeps a painted image in the Global Gallery (the kit's expressions call it with their own fields). */
  uploadToGallery(request: {
    image: Pick<GeneratedImage, "mime" | "ext" | "base64"> & { width?: number; height?: number };
    name: string;
    prompt: string;
    provider?: string;
    model?: string;
  }): Promise<{ id: string; url: string }>;
  /** The chosen image style profile, else the Engine's default, else the first; empty when there is none. */
  styleProfile(profileId?: string): Promise<StyleProfile>;
  /** #2465: the connection paints with NovelAI (paintsWithNovelAi); false when it cannot be read. */
  novelAi?(connectionId: string): Promise<boolean>;
  /** #2654: the connection draws real alpha from NovelAI's transparency tags (drawsAlphaFromTags); false when unread. */
  transparencyTags?(connectionId: string): Promise<boolean>;
  /** The Engine's guidance for a key image's prompt writer (PromptWriterGuide); never throws. */
  promptWriter?(connectionId: string): Promise<PromptWriterGuide>;
  /** The Engine's image style profiles and its default, for the picker (empty when they cannot be read). */
  styleProfiles?(): Promise<{ defaultProfileId: string; profiles: StyleProfileOption[] }>;
  /** #2147: the card's or persona's Engine sprites, as file paths built here (S/art/engine-art.ts). Throws. */
  sprites?(ownerId: string): Promise<Array<{ expression: string; url: string }>>;
  /** #2147: the Engine's background library, the player's and Game Assets' (art/places.ts chooseBackground). Throws. */
  backgrounds?(): Promise<Array<{ url: string; filename: string; tags: string[] }>>;
  deleteGalleryImage(id: string): Promise<boolean>;
  characterCard(cardId: string): Promise<{ avatarPath: string } | null>;
  personaAvatar(personaId: string): Promise<string>;
  cardAvatarImage(path: string): Promise<{ mime: string; base64: string } | null>;
}

type Fetch = typeof fetch;
type Logger = Pick<CapabilityRuntimeHost["logger"], "debug" | "warn">;

const IMAGE_TYPES: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
};

const splitTags = (text: string) => text.split(",").map(str).filter(Boolean);
/** #2938: what a Pony model reads at the very front of a prompt; not a style. */
const isScoreTag = (tag: string) => /^score_\d/u.test(tag);

/** #3169: the words for how a world's pictures look, for a film whose model never sees one. */
export async function styleWords(
  images: Parameters<typeof worldStyle>[0],
  { styleProfileId, style }: { styleProfileId?: string; style?: string },
): Promise<string> {
  const { styleText, lead = "", positiveTags } = await worldStyle(images, { styleProfileId, style });
  return [...splitTags(styleText), ...splitTags(`${lead},${positiveTags}`).filter((tag) => !isScoreTag(tag))].join(
    ", ",
  );
}

/**
 * The style every picture of a world is painted in: the Engine's style profile, with the player's own image style
 * (Settings → Images & videos) before the profile's style words when they have written one. #3169: `look` (the video style, for
 * the picture a film starts from) replaces both, so only the profile's form stays: tags or sentences, Pony score tags.
 */
export async function worldStyle(
  images: Pick<ImageClient, "styleProfile" | "novelAi" | "transparencyTags" | "promptWriter">,
  settings: { styleProfileId?: string; style?: string } & Partial<ImageConnections>,
  kind: ImageKind = "art",
  look = "",
): Promise<StyleProfile> {
  const profile = await images.styleProfile(settings.styleProfileId);
  const own = str(settings.style);
  // The player's own words lead, and the profile's style words follow: they add to it, never replace it.
  const styled = look
    ? {
        ...profile,
        styleText: look,
        positiveTags: "",
        negativeTags: "",
        ...(profile.lead ? { lead: splitTags(profile.lead).filter(isScoreTag).join(", ") } : {}),
      }
    : own
      ? { ...profile, styleText: [own, profile.styleText].filter(Boolean).join(", ") }
      : profile;
  // #2465: NovelAI paints this kind of picture, so its prompt is in NovelAI's style whatever the profile says: tags,
  // its quality tags and its negative preset's words (the API adds neither), and for people its people counts.
  const connectionId = imageConnectionFor({ connectionId: null, ...settings }, kind);
  if (!connectionId || !(await images.novelAi?.(connectionId))) return styled;
  const tags = (...parts: string[]) => parts.map(str).filter(Boolean).join(", ");
  // #2654: only "art" is ever cut out (looks, stickers, kittens, figurines); places and scenes are never transparent.
  const transparent = kind === "art" && !!(await images.transparencyTags?.(connectionId));
  // #2719: whether it takes one caption per person, as the Engine tells a prompt writer; a place has nobody in it.
  // ponytail: asked on every NovelAI style read (two loopback requests); the upgrade path is keeping the guide per
  // connection for a while.
  const captions = kind !== "background" && ((await images.promptWriter?.(connectionId))?.captions ?? 0) > 0;
  return {
    ...styled,
    tagged: true,
    novelai: true,
    ...(transparent ? { transparent } : {}),
    ...(captions ? { captions } : {}),
    // NovelAI's people counts lead, so a Pony style's score tags (#2938) go with the profile's other tags.
    lead: "",
    positiveTags: tags(styled.lead ?? "", styled.positiveTags, NOVELAI_QUALITY),
    negativeTags: tags(styled.negativeTags, NOVELAI_NEGATIVE, kind === "background" ? "" : NOVELAI_PEOPLE_NEGATIVE),
  };
}

/** #2465: NovelAI's quality tags (its app adds them; the API does not), which end the prompt. */
export const NOVELAI_QUALITY = "very aesthetic, masterpiece, no text";
/**
 * #2654: what makes NovelAI V5 draw a see-through picture, as the Engine asks for its own sprites
 * (sprite-background.service.ts: @marinara-engine/shared NOVELAI_TRANSPARENCY_TAGS, then "no background").
 */
export const NOVELAI_SEE_THROUGH = "transparent background, alpha transparency, no background";
/** #2465: V5's Heavy negative preset, in words (the API takes only its number), and its human focus for people. */
export const NOVELAI_NEGATIVE =
  "lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page";
export const NOVELAI_PEOPLE_NEGATIVE = "@_@, mismatched pupils, glowing eyes, bad anatomy";

type RawStyleProfile = Record<string, unknown> | null;

const PONY_SCORE_TAGS = "score_9, score_8_up, score_7_up";

/**
 * #2938: Otome's own image styles for Pony-family SDXL models, in the Engine's style profile shape (the fields Otome
 * reads). AutismMix's author says generic quality negatives make its pictures worse, so its negative prompt names only
 * what to leave out. No style text: a tag profile's never reaches the prompt (styleProfile).
 * ponytail: a copy of Slurp's twin (#2927), slp-image-style-profiles.ts in Slurp's server slp/base/media; move both
 * into the Engine's built-in profiles if more image features need them.
 */
const OTOME_STYLE_PROFILES: readonly Record<string, unknown>[] = [
  {
    id: "pony",
    name: "Pony",
    baseStyle: "danbooru",
    promptMode: "danbooru",
    styleText: "",
    positiveTags: `${PONY_SCORE_TAGS}, masterpiece, best quality, absurdres`,
    negativeTags:
      "score_5, score_4, score_3, score_2, score_1, worst quality, low quality, lowres, bad composition, bad anatomy, bad hands, extra digits, fewer digits, text, watermark, logo, signature",
  },
  {
    id: "pony-autismmix",
    name: "Pony (AutismMix)",
    baseStyle: "danbooru",
    promptMode: "danbooru",
    styleText: "",
    positiveTags: PONY_SCORE_TAGS,
    negativeTags: "text, watermark, logo, signature",
  },
];

/**
 * The Engine's profiles with Otome's own after its Danbooru profile, else last. A profile the Engine or the player
 * already has under the same id wins. With no Engine profiles nothing is added: the first profile stands in for the
 * default, and a Pony style must never become it.
 */
function withOtomeStyleProfiles(list: readonly RawStyleProfile[]): RawStyleProfile[] {
  const missing = OTOME_STYLE_PROFILES.filter((own) => !list.some((profile) => str(profile?.id) === own.id));
  if (!list.length || !missing.length) return [...list];
  const at = list.findIndex((profile) => str(profile?.id) === "danbooru") + 1 || list.length;
  return [...list.slice(0, at), ...missing, ...list.slice(at)];
}

/** The Engine sends at most this many references to the provider (characters.routes.ts avatar-generation). */
export const REFERENCES_MAX = 4;

export const GALLERY_REF_PREFIX = "global-gallery:";
/** The reference a document keeps for a gallery image, as the Engine's document checks expect. */
export const galleryRef = (id: string) => `${GALLERY_REF_PREFIX}${id}`;

/** Every gallery image id a document refers to (GF's collector), for deleting a run's images with it. */
export function galleryRefIds(value: unknown): string[] {
  let text = "";
  try {
    text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  } catch {
    return [];
  }
  return [...new Set([...text.matchAll(/global-gallery:([A-Za-z0-9_-]+)/g)].map((match) => match[1]))];
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const DATA_URL = /^data:([^;,]+);base64,([\s\S]+)$/;

/** The type the image's own first bytes say it is, or "" when they match none of IMAGE_TYPES. */
function sniffImageType(bytes: Uint8Array): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /^avi[fs]$/.test(ascii(8, 12))) return "image/avif";
  return "";
}

/**
 * The image in the Engine's data URL, typed by its bytes. A provider can answer with a data URL where the Engine
 * expects bare base64: xAI's generations endpoint (a paint with no reference, such as an archetype's look) returns
 * `data:image/jpeg;base64,…` as `b64_json`, which the Engine wraps again as image/png. Decoding that as it stands
 * gives broken bytes, so an inner data URL is unwrapped and the bytes, not the label, give the type.
 * ponytail: a shim for the Engine's xAI generation; once the Engine unwraps and types xAI's b64_json itself, only one
 * data URL ever arrives here and the loop runs once.
 */
export function engineImage(value: string): { mime: string; base64: string } | null {
  let mime = "";
  let payload = value.trim();
  for (let match = DATA_URL.exec(payload); match; match = DATA_URL.exec(payload)) {
    mime = match[1]!.toLowerCase();
    payload = match[2]!.trim();
  }
  const base64 = payload.replace(/\s+/g, "");
  if (!mime || !base64) return null;
  const sniffed = sniffImageType(Buffer.from(base64.slice(0, 32), "base64"));
  return { mime: sniffed || mime, base64 };
}

/** The picture types a player may upload (#2570). */
const UPLOAD_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * #2570: a picture the player uploaded as a data URL, in the shape uploadToGallery keeps: a PNG, JPEG or WebP by its
 * own first bytes (the label is never trusted), of at most `maxBytes` once decoded. Null for anything else.
 */
export function uploadedImage(dataUrl: string, maxBytes: number): { mime: string; ext: string; base64: string } | null {
  const match = DATA_URL.exec(dataUrl.trim());
  const base64 = match?.[2]?.replace(/\s+/g, "") ?? "";
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  const mime = sniffImageType(Buffer.from(base64.slice(0, 32), "base64"));
  return bytes <= maxBytes && UPLOAD_TYPES.has(mime) ? { mime, ext: IMAGE_TYPES[mime]!, base64 } : null;
}

/** The Engine's own address: http(s)://127.0.0.1:$PORT (7860 by default; https when SSL_CERT and SSL_KEY are set). */
export function loopbackBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const port = Number.parseInt(env.PORT ?? "", 10);
  const scheme = str(env.SSL_CERT) && str(env.SSL_KEY) ? "https" : "http";
  return `${scheme}://127.0.0.1:${Number.isFinite(port) ? port : 7860}`;
}

/**
 * `fetchImpl` with the Android local secret added to each request for this device's Engine (#2357): an Android app
 * install refuses the device's own requests without it. The caller's headers are plain objects and are kept; a
 * request that gets no secret is passed on as it was.
 */
export function withEngineLocalAuth(fetchImpl: Fetch): Fetch {
  return (url, init) => {
    const headers = forgeEngineLocalHeaders(String(url), init?.headers as Record<string, string> | undefined);
    return fetchImpl(url, headers === init?.headers ? init : { ...init, headers });
  };
}

/** The avatar-generation override id the Engine matches for `name` (characters.routes.ts avatarGenerationPromptId). */
export function avatarOverrideId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 120);
  return `avatar:${slug || "character"}`;
}

function fileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 60) || "portrait"
  );
}

/** The loopback client, wrapped so portraits and scenes carry their subjects' avatars as references. */
export function createImageClient({
  baseUrl = loopbackBaseUrl(),
  fetch: injectedFetch = globalThis.fetch,
  logger,
}: { baseUrl?: string; fetch?: Fetch; logger?: Logger } = {}): ImageClient {
  const fetchImpl = withEngineLocalAuth(injectedFetch);
  /** Whether the wrapper found a picture of each subject it was handed (subjectReference), for generateBannerArt. */
  const pictured = new WeakMap<object, boolean>();
  async function request(path: string, init?: RequestInit): Promise<unknown> {
    const response = await fetchImpl(`${baseUrl}${path}`, init);
    if (!response.ok) {
      let reason = "";
      try {
        reason = str(((await response.json()) as { error?: unknown } | null)?.error);
      } catch {
        reason = "";
      }
      // #2147: with its status, so a card that is gone (404) is told from a failed read (S/art/engine-art.ts); #2594:
      // and what the Engine said, which a paid call's refusal carries to the player (ImageProviderError).
      throw Object.assign(new Error(`engine ${path} -> ${response.status}${reason ? `: ${reason}` : ""}`), {
        status: response.status,
        reason,
      });
    }
    return response.json();
  }

  /** The Engine's image style profiles as its UI settings keep them (either key the Engine has used). */
  const readStyleProfiles = async () => {
    const raw = (await request("/api/app-settings/ui")) as { value?: unknown } | null;
    const value = raw && typeof raw === "object" && "value" in raw ? raw.value : raw;
    type Profiles = { profiles?: unknown; defaultProfileId?: unknown };
    const settings = (typeof value === "string" ? parseJson(value) : value) as {
      imageStyleProfiles?: Profiles;
      styleProfiles?: Profiles;
    } | null;
    const profiles = settings?.imageStyleProfiles ?? settings?.styleProfiles;
    const list = (Array.isArray(profiles?.profiles) ? profiles.profiles : []) as RawStyleProfile[];
    return { list: withOtomeStyleProfiles(list), defaultProfileId: str(profiles?.defaultProfileId) };
  };

  /** The Engine's row for an image connection; undefined when it is gone or cannot be read. */
  const connectionRow = async (connectionId: string) => {
    try {
      const rows: unknown = await request("/api/connections");
      return (Array.isArray(rows) ? rows : []).find(
        (entry): entry is Record<string, unknown> =>
          !!entry && typeof entry === "object" && str((entry as Record<string, unknown>).id) === connectionId,
      );
    } catch (error) {
      logger?.warn("[otome-forge] could not read the image connection %s: %s", connectionId, String(error));
      return undefined;
    }
  };

  const client: ImageClient = {
    async generateImage({
      connectionId,
      name,
      prompt,
      negativePrompt,
      width,
      height,
      debugMode,
      referenceImages,
      characters = 1,
      characterPrompts,
    }) {
      // #2465: every prompt here names what people wear, so on NovelAI the prompt dresses them rather than the
      // reference (the Engine's preferReferenceOutfit, which an Engine before it ignores). NovelAI got only the
      // picture's focus, and drew everyone in a picture of two with that one face, so it gets one per person in the
      // picture, as NovelAI's own client sends them. NovelAI still blends several references together (#3225); the
      // people's captions and negatives are what tell them apart.
      const novelai = !!referenceImages?.length && !!(await client.novelAi?.(connectionId));
      if (novelai) referenceImages = referenceImages!.slice(0, characters);
      const result = (await request("/api/characters/avatar-generation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionId,
          name,
          appearance: prompt,
          purpose: "avatar",
          width,
          height,
          debugMode,
          referenceImages: referenceImages?.length ? referenceImages.slice(0, REFERENCES_MAX) : undefined,
          ...(novelai && referenceImages?.length ? { preferReferenceOutfit: false } : {}),
          promptOverrides: [{ id: avatarOverrideId(name), prompt, negativePrompt }],
          ...(characterPrompts?.length ? { characterPrompts } : {}),
        }),
      }).catch((error: unknown) => {
        // #2594: the route answers 500 with the provider's message when the image call fails, and 400 for its own
        // checks; only the first is the connection's refusal. A request that got no answer stays as it is.
        const answer = error as Error & { status?: unknown; reason?: string };
        throw typeof answer?.status === "number" && answer.status >= 500
          ? new ImageProviderError(answer, answer.status, answer.reason)
          : error;
      })) as { image?: unknown; prompt?: unknown } | null;
      const { mime, base64 } = engineImage(str(result?.image)) ?? { mime: "", base64: "" };
      if (!IMAGE_TYPES[mime] || !base64) throw new Error("engine returned no usable image");
      const sent = str(result?.prompt);
      return {
        mime,
        ext: IMAGE_TYPES[mime],
        base64,
        width,
        height,
        prompt: sent,
        sentPrompt: prompt,
        overrideTook: sent === prompt,
      };
    },

    async uploadToGallery({ image, name, prompt, provider, model }) {
      // The Engine reads only the fields sent before the file.
      const form = new FormData();
      form.append("prompt", prompt);
      form.append("provider", str(provider) || "image_generation");
      form.append("model", str(model) || "unknown");
      if (image.width && image.height) {
        form.append("width", String(Math.round(image.width)));
        form.append("height", String(Math.round(image.height)));
      }
      form.append(
        "file",
        new Blob([Buffer.from(image.base64, "base64")], { type: image.mime }),
        `${fileSlug(name)}${image.ext}`,
      );
      const saved = (await request("/api/global-gallery/upload", { method: "POST", body: form })) as {
        id?: unknown;
        url?: unknown;
      } | null;
      const id = str(saved?.id);
      const url = str(saved?.url);
      if (!id || !url) throw new Error("gallery upload returned no image");
      return { id, url };
    },

    async generatePortrait({ connectionId, name, prompt, negativePrompt, width, height, debugMode, referenceImages }) {
      const image = await client.generateImage({
        connectionId,
        name,
        prompt,
        negativePrompt,
        width,
        height,
        debugMode,
        referenceImages,
      });
      return client.uploadToGallery({ image, name, prompt });
    },

    async generateOutfit({ unit: _unit, ...request }) {
      // `unit` only tells the wrapper whose likeness to keep; its reference is in `referenceImages` by now.
      const image = await client.generateImage(request);
      return client.uploadToGallery({ image, name: request.name, prompt: request.prompt });
    },

    async generateBannerArt({ units, ...request }) {
      // `units` told the wrapper whose references to add: the pictures found for them come first in `referenceImages`,
      // one each, before any worn outfit's, so only those count as people.
      const characters = units.filter((unit) => pictured.get(unit) === true).length;
      const image = await client.generateImage({ ...request, characters });
      return client.uploadToGallery({ image, name: request.name, prompt: request.prompt });
    },

    async styleProfile(profileId) {
      const empty: StyleProfile = { styleText: "", positiveTags: "", negativeTags: "" };
      try {
        const { list, defaultProfileId } = await readStyleProfiles();
        const find = (id: string) => (id ? list.find((profile) => str(profile?.id) === id) : undefined);
        const profile = find(str(profileId)) ?? find(defaultProfileId) ?? list[0];
        if (!profile) return empty;
        const mode = str(profile.promptMode);
        const tagged = mode === "tagged" || mode === "danbooru";
        const positiveTags = str(profile.positiveTags);
        // #2938: Pony models read their score tags at the very front, so a tag profile that opens with them leads.
        const lead = tagged && isScoreTag(positiveTags);
        return {
          // #2467: a tag profile's style text describes the profile ("Danbooru-tagged anime generation for SDXL…"), and
          // its tags carry the style: the Engine leaves it out of tag prompts, and so does Otome. Auto's is an instruction.
          styleText: str(profile.baseStyle) === "auto" || tagged ? "" : str(profile.styleText),
          positiveTags: lead ? "" : positiveTags,
          negativeTags: str(profile.negativeTags),
          tagged,
          ...(lead ? { lead: positiveTags } : {}),
        };
      } catch (error) {
        logger?.warn("[otome-forge] could not read the image style profiles: %s", String(error));
        return empty;
      }
    },

    async novelAi(connectionId) {
      const row = await connectionRow(connectionId);
      return !!row && paintsWithNovelAi(row);
    },

    async transparencyTags(connectionId) {
      const row = await connectionRow(connectionId);
      return !!row && drawsAlphaFromTags(row);
    },

    async promptWriter(connectionId) {
      const [guide, rows] = await Promise.all([
        request(
          `/api/characters/avatar-generation/prompt-writer?connectionId=${encodeURIComponent(connectionId)}&promptModeId=default`,
        ).catch((error: unknown) => {
          // An Engine before the route: no Illustrator mode and no captions; the instructions still come.
          logger?.debug("[otome-forge] no prompt writer guidance from the Engine: %s", String(error));
          return null;
        }),
        request("/api/connections").catch((error: unknown) => {
          logger?.warn("[otome-forge] could not read the image connection %s: %s", connectionId, String(error));
          return [];
        }),
      ]);
      const read = (guide ?? {}) as {
        illustratorPromptMode?: { name?: unknown; promptTemplate?: unknown } | null;
        characterPrompts?: { limit?: unknown } | null;
      };
      const row = (Array.isArray(rows) ? rows : []).find(
        (entry): entry is Record<string, unknown> =>
          !!entry && typeof entry === "object" && str((entry as Record<string, unknown>).id) === connectionId,
      );
      const text = str(read.illustratorPromptMode?.promptTemplate);
      const limit = Number(read.characterPrompts?.limit);
      return {
        illustration: text ? { name: str(read.illustratorPromptMode?.name) || "Illustration", text } : null,
        captions: Number.isInteger(limit) && limit > 0 ? limit : 0,
        instructions: str(row?.imagePromptInstructions),
      };
    },

    async styleProfiles() {
      try {
        const { list, defaultProfileId } = await readStyleProfiles();
        const profiles = list.flatMap((profile): StyleProfileOption[] =>
          str(profile?.id)
            ? [
                {
                  id: str(profile?.id),
                  name: str(profile?.name) || str(profile?.id),
                  promptMode: str(profile?.promptMode),
                },
              ]
            : [],
        );
        return { defaultProfileId: defaultProfileId || profiles[0]?.id || "", profiles };
      } catch (error) {
        logger?.warn("[otome-forge] could not read the image style profiles: %s", String(error));
        return { defaultProfileId: "", profiles: [] };
      }
    },

    async sprites(ownerId) {
      const id = str(ownerId);
      if (!id || id.includes("..") || /[\\/]/u.test(id)) return [];
      const rows: unknown = await request(`/api/sprites/${encodeURIComponent(id)}`);
      // Never a URL from the metadata: the file path is built from the id and a filename of a plain stem, never SVG.
      return (Array.isArray(rows) ? rows : []).flatMap((row) => {
        const filename = str(row?.filename);
        const stem = /^([a-z0-9_-]+)\.(?:png|jpe?g|webp|gif|avif)$/iu.exec(filename)?.[1];
        return stem && str(row?.expression) === stem
          ? [
              {
                expression: stem.toLowerCase(),
                url: `/api/sprites/${encodeURIComponent(id)}/file/${encodeURIComponent(filename)}`,
              },
            ]
          : [];
      });
    },

    async backgrounds() {
      const rows: unknown = await request("/api/backgrounds");
      return (Array.isArray(rows) ? rows : []).flatMap((row) => {
        const url = str(row?.url);
        const file = /^\/api\/(?:backgrounds|game-assets)\/file\/[^?#\\]+\.(?:png|jpe?g|webp|gif|avif)$/iu.test(url);
        if (!file || url.split("/").some((part) => part === "." || part === "..")) return [];
        return [
          {
            url,
            filename: str(row?.filename),
            tags: Array.isArray(row?.tags) ? row.tags.map(str).filter(Boolean) : [],
          },
        ];
      });
    },

    async deleteGalleryImage(id) {
      if (!str(id)) return false;
      try {
        return (await fetchImpl(`${baseUrl}/api/global-gallery/${encodeURIComponent(str(id))}`, { method: "DELETE" }))
          .ok;
      } catch {
        return false;
      }
    },

    async characterCard(cardId) {
      const card = (await request(`/api/characters/${encodeURIComponent(cardId)}`)) as { avatarPath?: unknown } | null;
      return card && typeof card === "object" ? { avatarPath: str(card.avatarPath) } : null;
    },

    async personaAvatar(personaId) {
      try {
        const persona = (await request(`/api/characters/personas/${encodeURIComponent(personaId)}`)) as {
          avatarPath?: unknown;
        } | null;
        return str(persona?.avatarPath);
      } catch (error) {
        logger?.warn("[otome-forge] could not read persona %s for its avatar: %s", personaId, String(error));
        return "";
      }
    },

    async cardAvatarImage(path) {
      if (!path.startsWith("/")) return null;
      try {
        const response = await fetchImpl(`${baseUrl}${path}`);
        if (!response.ok) return null;
        const mime = str(response.headers.get("content-type")).split(";")[0].toLowerCase();
        if (!IMAGE_TYPES[mime]) return null;
        const bytes = Buffer.from(await response.arrayBuffer());
        return bytes.length ? { mime, base64: bytes.toString("base64") } : null;
      } catch {
        return null;
      }
    },
  };
  /**
   * Who he is. A card's neutral full body is the best likeness there is, but the avatar is only replaced by it when one
   * of the two is all we have: a portrait gets BOTH (the full body first, then the avatar), so the paint has his build
   * and his face. Scenes keep one per subject, because the four-reference budget is shared across the whole cast, and
   * so does a subject marked `oneLikeness` (#2982).
   * Never a URL from sprite metadata: the file route is derived from the selected id and a verified filename.
   */
  async function likeness(client: ImageClient, subject: Omit<ImageSubject, "kind">, method?: string) {
    const cardId = str(subject.cardId);
    const both = (method === "generatePortrait" || method === "generateOutfit") && !subject.oneLikeness;
    if (cardId && !subject.avatarOnly && !cardId.includes("..") && !/[\\/]/u.test(cardId)) {
      try {
        const sprites: unknown = await request(`/api/sprites/${encodeURIComponent(cardId)}`);
        const neutral = Array.isArray(sprites)
          ? sprites.find(
              (sprite) =>
                str(sprite?.expression).toLowerCase() === "full_neutral" &&
                /^full_neutral\.(?:png|jpe?g|gif|webp|avif)$/iu.test(str(sprite?.filename)),
            )
          : undefined;
        if (neutral) {
          const image = await client.cardAvatarImage(
            `/api/sprites/${encodeURIComponent(cardId)}/file/${encodeURIComponent(str(neutral.filename))}`,
          );
          if (image) {
            const full = `data:${image.mime};base64,${image.base64}`;
            if (!both) return full;
            const avatar = await forgeSubjectReference(client, subject);
            return avatar && avatar !== full ? [full, avatar] : full;
          }
        }
      } catch (error) {
        // A missing card or sprite does not prevent a paint with this love interest's other retained likenesses.
        logger?.debug?.("[otome-forge] no neutral full body for %s: %s", cardId, String(error));
      }
    }
    return forgeSubjectReference(client, subject);
  }

  return forgeWrapImageReferenceClient(client, logger, {
    logPrefix: "[otome-forge]",
    /**
     * Their likeness. A subject with `who` whose pictures exist but none loads stops the paint before the paid call;
     * with no picture at all it is painted from the description, as before.
     */
    async subjectReference(client, subject, options = {}) {
      const found = await subjectPicture(client, subject, options.method);
      pictured.set(subject, !!found);
      return found;
    },
  });

  async function subjectPicture(client: ImageClient, subject: Omit<ImageSubject, "kind">, method?: string) {
    const found = await likeness(client, subject, method);
    const { who, ...rest } = subject as Omit<ImageSubject, "kind">;
    if (found || !who) return found;
    // Alone in a scene, the look they wear may still show them (the kit adds it too; one picture is sent once).
    const scene = method === "generateBannerArt";
    const worn = scene ? wornLookPath(rest) : "";
    const image = worn ? await client.cardAvatarImage(worn) : null;
    if (image?.base64 && /^image\//u.test(image.mime)) return `data:${image.mime};base64,${image.base64}`;
    // A picture that did not load (a deleted file): a stranger would be painted and paid for instead.
    if (await hasLikenessSource(client, rest, scene)) throw new MissingLikenessError(who);
    logger?.warn("[otome-forge] %s: %s has no picture to send; painted from the description", method, who);
    return null;
  }
}

const clients = new WeakMap<object, ImageClient>();

/** One loopback client per Engine runtime (the forge job and the routes share it). */
export function imageClientFor(runtime: Pick<CapabilityRuntimeHost, "logger">): ImageClient {
  let client = clients.get(runtime);
  if (!client) {
    client = createImageClient({ logger: runtime.logger });
    clients.set(runtime, client);
  }
  return client;
}

/**
 * #2465: an Engine image connection that paints with NovelAI, as the Engine resolves its backend (@marinara-engine/shared
 * resolveImageBackend): its named service when it has one, else a NovelAI model or address.
 * ponytail: a copy of that rule's NovelAI branch, since a package cannot import the Engine's code; a proxy the Engine
 * reaches NovelAI through reads as not NovelAI. Upgrade path: the Engine telling packages a connection's backend.
 */
export function paintsWithNovelAi(row: Record<string, unknown>): boolean {
  const model = str(row.model).toLowerCase();
  const service = (str(row.imageService) || str(row.imageGenerationSource)).toLowerCase();
  if (service && service !== model) return service === "novelai";
  let host = "";
  try {
    host = new URL(str(row.baseUrl)).hostname.toLowerCase();
  } catch {
    // No address: the model decides.
  }
  return model.includes("nai-diffusion") || host === "novelai.net" || host.endsWith(".novelai.net");
}

/**
 * #2654: an Engine image connection that draws real alpha when its prompt carries NovelAI's transparency tags, as the
 * Engine decides for its own sprites (@marinara-engine/shared imageConnectionMakesTransparentPicture and
 * imageConnectionUsesTransparencyTags): NovelAI V5 (Full or Curated) on NovelAI's own host, unless the Model's
 * Transparent backgrounds setting says Not supported. ponytail: a copy of that rule, as paintsWithNovelAi is. Other
 * see-through models (GPT Image) keep the chroma matte, because POST /api/characters/avatar-generation asks them for
 * an opaque picture. Upgrade path: that route taking a see-through request, and the Engine telling packages the answer.
 */
export function drawsAlphaFromTags(row: Record<string, unknown>): boolean {
  if (str(row.imageTransparency) === "unsupported" || !paintsWithNovelAi(row)) return false;
  if (!/^nai-diffusion-5(?:-(?:curated|full))?$/iu.test(str(row.model))) return false;
  try {
    const host = new URL(str(row.baseUrl)).hostname.toLowerCase().replace(/\.$/u, "");
    return host === "novelai.net" || host.endsWith(".novelai.net");
  } catch {
    return false;
  }
}

/**
 * What a picture is, for the connection that paints it (Settings → Images & videos). #2923: `explicit` is scene art painted
 * explicit on the Explicit pictures connection (SH/content.ts paintsOnExplicitConnection, sceneKind).
 */
export type ImageKind = "background" | "scene" | "explicit" | "art";

/**
 * The connection that paints a `kind` of picture: a background (a place) or scene art (a story CG, a date's keepsake, a
 * hangout's memento, a photo) by its own choice when one is made, an explicit picture by its own and then scene art's,
 * anything else and an unchosen kind by the image connection. Null for a world played without images: the image
 * connection turns pictures on, never the others.
 */
export interface ImageConnections {
  connectionId: string | null;
  backgroundConnectionId?: string;
  sceneConnectionId?: string;
  explicitConnectionId?: string;
}

export function imageConnectionFor(images: ImageConnections, kind: ImageKind): string | null {
  if (!images.connectionId) return null;
  const own =
    kind === "background"
      ? images.backgroundConnectionId
      : kind === "scene"
        ? images.sceneConnectionId
        : kind === "explicit"
          ? images.explicitConnectionId || images.sceneConnectionId
          : undefined;
  return own || images.connectionId;
}

/** #2923: scene art's kind for a picture its writer marked `explicit` or not (SH/content.ts paintsOnExplicitConnection). */
export const sceneKind = (world: Parameters<typeof paintsOnExplicitConnection>[0], explicit: boolean | undefined) =>
  paintsOnExplicitConnection(world, explicit) ? ("explicit" as const) : ("scene" as const);
