// Otome Hearth: the `${R}:world` document (premise, mystery, web, content, images, videos, connections, forge steps)
// The mystery's truth and pieces and the web's secrets are the hidden story: toWorldView strips them before anything
// reaches the client. `audio` and `places` are read here so every normalized write keeps them; S/art and
// S/audio write them. `phoneDaily` (#2044) is S/phone/daily.ts's quota, and stays on the server too.
import { normalizeOtomeAudio } from "../../../../../client/src/features/otome-forge/shared/audio.js";
import { z, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import type {
  Connections,
  ForgeStatus,
  ForgeStep,
  ImageSettings,
  PhoneDaily,
  PlaceArt,
  SoundtrackTrack,
  VideoSettings,
  WebRow,
  World,
  WorldAudio,
  WorldView,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  CUSTOM_LIMIT_TEXT_MAX,
  CUSTOM_LIMITS_MAX,
  DARKNESSES,
  DEFAULT_IMAGE_RATING,
  FILM_SECONDS_MAX,
  FILM_SECONDS_MIN,
  HEATS,
  IMAGE_STYLE_MAX,
  LIMIT_IDS,
  LIMIT_LEVELS,
  MC_ROLES,
  defaultContent,
  defaultVideos,
  normalizeContent,
  normalizeImageRating,
  type ContentSettings,
  type LimitId,
} from "../../../../../client/src/features/otome-forge/shared/content.js";
import { DAILY_MESSAGES_MAX, DATE_INVITES_MAX } from "../../../../../client/src/features/otome-forge/shared/home.js";
import { isMemoryTokens } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { PaintSchema, ProviderFailureSchema, field, readFields, text, validItems } from "./common.js";

export const DEFAULT_LANGUAGE = "English";
export const LANGUAGE_MAX = 60;
const CONNECTION_ID_MAX = 200;
/** #2637: the most Engine lorebooks one story may use. */
export const LOREBOOKS_MAX = 100;

// Request input (POST /runs, POST /runs/:run/settings): strict, a bad value is a 400

const LimitLevelSchema = z.enum(LIMIT_LEVELS);
const limitsShape = {} as Record<LimitId, typeof LimitLevelSchema>;
for (const id of LIMIT_IDS) limitsShape[id] = LimitLevelSchema;

/** Content settings as the client sends them: every limit named. The routes then apply enforceContent. */
export const ContentSchema: ZodType<ContentSettings> = z.object({
  heat: z.enum(HEATS),
  darkness: z.enum(DARKNESSES),
  limits: z.object(limitsShape),
  chosenLines: z.array(z.enum(LIMIT_IDS)).max(LIMIT_IDS.length).optional(),
  custom: z
    .array(z.object({ text: z.string().max(CUSTOM_LIMIT_TEXT_MAX), level: LimitLevelSchema }))
    .max(CUSTOM_LIMITS_MAX),
  mcRole: z.enum(MC_ROLES).optional(),
});

/**
 * #2637: the Engine lorebooks a story uses, by id, in the order picked. Past LOREBOOKS_MAX the first ones are kept, so
 * ticking more never fails the setup or the Settings save.
 */
export const LorebookIdsSchema = z.array(z.string().min(1).max(200)).transform((ids) => ids.slice(0, LOREBOOKS_MAX));

/**
 * The world's connections: narration is required; an empty job falls back to narration (normalizeConnections). An
 * empty `embeddings` is the built-in embedding model (S/memory/recall-index.ts). #2728: `sex` writes sex scenes only
 * while World.sexScenes is on, under NSFW Heat.
 */
export const ConnectionsSchema: ZodType<Connections> = z.object({
  narration: z.string().min(1).max(CONNECTION_ID_MAX),
  structured: z.string().max(CONNECTION_ID_MAX).optional(),
  chat: z.string().max(CONNECTION_ID_MAX).optional(),
  compress: z.string().max(CONNECTION_ID_MAX).optional(),
  imagePrompts: z.string().max(CONNECTION_ID_MAX).optional(),
  videoPrompts: z.string().max(CONNECTION_ID_MAX).optional(),
  embeddings: z.string().max(CONNECTION_ID_MAX).optional(),
  sex: z.string().max(CONNECTION_ID_MAX).optional(),
});

export const WebRowSchema: ZodType<WebRow> = z.object({
  a: z.string(),
  b: z.string(),
  history: text(),
  stance: z.enum(["allies", "uneasy", "rivals", "enemies"]),
  debt: text(),
  secret: text().optional(),
});

const MysterySchema: ZodType<World["mystery"]> = z.object({
  question: text(),
  truth: text(),
  pieces: z.record(z.string(), z.object({ piece: text(), reasonToHide: text() })),
});

const ForgeStepSchema: ZodType<ForgeStep> = z.object({
  id: z.string().min(1).max(80),
  state: z.enum(["pending", "running", "done", "failed", "waiting-consent"]),
  error: z.string().optional(),
  provider: ProviderFailureSchema.optional(),
  paid: z.boolean().optional(),
});

export function normalizeForge(data: unknown): ForgeStatus {
  return {
    phase: field(data, "phase") === "ready" ? "ready" : "forging",
    steps: validItems(ForgeStepSchema, field(data, "steps")),
  };
}

export function normalizeImages(data: unknown): ImageSettings {
  return readFields<ImageSettings>(
    {
      connectionId: z.string().nullable(),
      backgroundConnectionId: z.string().min(1).optional(),
      sceneConnectionId: z.string().min(1).optional(),
      explicitConnectionId: z.string().min(1).optional(),
      rating: normalizeImageRating,
      ask: z.boolean(),
      expressions: z.boolean(),
      expressionsSince: z.string().optional(),
      styleProfileId: z.string().optional(),
      style: z.string().max(IMAGE_STYLE_MAX).optional(),
      sideSprites: z.boolean().optional(),
      nameKnownCharacters: z.boolean().optional(),
      library: z.boolean().optional(),
    },
    () => ({ connectionId: null, rating: DEFAULT_IMAGE_RATING, ask: false, expressions: true }),
    data,
  );
}

/** #3169: the animated scenes' settings; undefined for a world that has none, which plays without them. */
function normalizeVideos(data: unknown): VideoSettings | undefined {
  if (!isRecord(data)) return undefined;
  return readFields<VideoSettings>(
    {
      enabled: z.boolean(),
      connectionId: z.string().min(1).nullable(),
      explicitConnectionId: z.string().min(1).optional(),
      rating: normalizeImageRating,
      maxSeconds: z.number().int().min(FILM_SECONDS_MIN).max(FILM_SECONDS_MAX),
      style: z.string().max(IMAGE_STYLE_MAX).optional(),
      endPicture: z.boolean().optional(),
    },
    defaultVideos,
    data,
  );
}

export function normalizeConnections(data: unknown): Connections {
  const connections: Connections = { narration: "" };
  const jobs = [
    "narration",
    "structured",
    "chat",
    "compress",
    "imagePrompts",
    "videoPrompts",
    "embeddings",
    "sex",
  ] as const;
  for (const job of jobs) {
    const value = field(data, job);
    if (typeof value === "string" && value) connections[job] = value;
  }
  return connections;
}

const BRIEFS_MAX = 40;
/** The world keeps at most this many generated tracks (the newest) and places (art/places.ts paints no more). */
export const TRACKS_MAX = 120;
export const PLACES_MAX = 400;

const BriefSchema = z.object({ fingerprint: z.string().max(200), prompt: z.string().min(1).max(1000) });
export const TrackSchema: ZodType<SoundtrackTrack> = z.object({
  cue: z.string().max(80),
  connectionId: z.string().max(200),
  tag: z.string().max(1000),
  path: z.string().max(1000),
});
const PlaceSchema: ZodType<PlaceArt> = z.object({
  name: z.string().min(1).max(120),
  tags: z.string().max(600),
  art: PaintSchema.optional(),
  painted: PaintSchema.optional(),
});

/** The kit's audio settings, each cue's brief and the generated tracks; a bad entry is dropped, the rest kept. */
export function normalizeWorldAudio(data: unknown): WorldAudio {
  const briefs: WorldAudio["briefs"] = {};
  const rawBriefs = field(data, "briefs");
  for (const [cue, raw] of Object.entries(isRecord(rawBriefs) ? rawBriefs : {}).slice(0, BRIEFS_MAX)) {
    const parsed = BriefSchema.safeParse(raw);
    if (parsed.success) briefs[cue] = parsed.data;
  }
  return {
    ...normalizeOtomeAudio(data),
    briefs,
    tracks: validItems(TrackSchema, field(data, "tracks"), TRACKS_MAX),
  };
}

/**
 * The daily messages' quota (S/phone/daily.ts keeps four local days), and the date invitations' (S/phone/invite.ts, four
 * local weeks, each keyed by its Monday; #2933: the dates she plans, on the state); one that fails its schema starts over.
 */
export const PhoneDailySchema: ZodType<PhoneDaily> = z.object({
  days: z.record(
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    z.object({
      attempts: z.number().int().min(0),
      nextAt: z.number().optional(),
      wrote: z.array(z.string().min(1).max(80)).max(DAILY_MESSAGES_MAX).optional(),
    }),
  ),
  last: z.object({ li: z.string().min(1).max(80), at: z.string().min(1).max(40) }).optional(),
});

function normalizePlaces(data: unknown): World["places"] {
  const places: World["places"] = {};
  for (const [slug, raw] of Object.entries(isRecord(data) ? data : {}).slice(0, PLACES_MAX)) {
    const parsed = PlaceSchema.safeParse(raw);
    if (parsed.success) places[slug] = parsed.data;
  }
  return places;
}

/**
 * Room in `places`, a copy the caller writes, for one place it is about to add: true when there is room already. At
 * PLACES_MAX the oldest place (recorded first) that `keep` does not name is dropped, an unpainted one before a
 * painted one, so a full world keeps its newest places and the paid pictures it can. False when every place is kept:
 * then nothing may be added. S/art/places.ts and S/minigames/date-night.ts add places through it; a dropped place is
 * recorded again, and painted, the next time a scene is there.
 */
export function makeRoom(places: World["places"], keep: (key: string) => boolean): boolean {
  if (Object.keys(places).length < PLACES_MAX) return true;
  const free = Object.keys(places).filter((key) => !keep(key));
  const oldest = free.find((key) => places[key]?.art?.state !== "ready") ?? free[0];
  if (oldest === undefined) return false;
  delete places[oldest];
  return true;
}

const defaultWorld = (): World => ({
  version: 1,
  title: "",
  premise: "",
  language: DEFAULT_LANGUAGE,
  createdAt: "",
  setting: "",
  mystery: { question: "", truth: "", pieces: {} },
  web: [],
  openingSituation: "",
  content: defaultContent(),
  images: normalizeImages(undefined),
  connections: { narration: "" },
  forge: { phase: "forging", steps: [] },
  audio: normalizeWorldAudio(undefined),
  places: {},
});

/** The world in its full shape; `undefined` gives the defaults (mutateDoc creates from it). */
export function normalizeWorld(data: unknown): World {
  const world = readFields<World>(
    {
      version: () => 1,
      title: z.string(),
      premise: z.string(),
      centralMystery: z.boolean().optional(),
      language: z.string().min(1),
      createdAt: z.string(),
      setting: z.string(),
      mystery: MysterySchema,
      web: (value) => validItems(WebRowSchema, value),
      openingSituation: z.string(),
      writingStyle: z.string().optional(),
      bannedPhrases: z.string().optional(),
      lorebookIds: LorebookIdsSchema.optional(),
      content: normalizeContent,
      images: normalizeImages,
      videos: normalizeVideos,
      connections: normalizeConnections,
      forge: normalizeForge,
      audio: normalizeWorldAudio,
      places: normalizePlaces,
      dailyMessages: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
      phoneDaily: PhoneDailySchema.optional(),
      groupSquabbles: z.number().int().min(0).max(DAILY_MESSAGES_MAX).optional(),
      groupDaily: PhoneDailySchema.optional(),
      dateInvites: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
      inviteWeekly: PhoneDailySchema.optional(),
      friendMessages: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
      friendInvites: z.number().int().min(0).max(DATE_INVITES_MAX).optional(),
      friendWeekly: PhoneDailySchema.optional(),
      friendInviteWeekly: PhoneDailySchema.optional(),
      // #2571: a stored size that is none of the five reads as absent, so the story has the default.
      memoryTokens: z.number().refine(isMemoryTokens).optional(),
      // #2728: absent (a story from before) is off.
      sexScenes: z.boolean().optional(),
    },
    defaultWorld,
    isRecord(data) ? data : undefined,
  );
  if (!world.videos) delete world.videos;
  return world;
}

/**
 * The world without its hidden story (no mystery truth or pieces, no web secrets), and without the music briefs or the
 * daily messages', the group chat's and the date invitations' quotas.
 */
export function toWorldView(world: World): WorldView {
  const {
    mystery,
    web,
    audio,
    phoneDaily: _phoneDaily,
    groupDaily: _groupDaily,
    inviteWeekly: _inviteWeekly,
    friendWeekly: _friendWeekly,
    friendInviteWeekly: _friendInviteWeekly,
    ...rest
  } = world;
  const { briefs: _briefs, ...shownAudio } = audio;
  return {
    ...rest,
    mystery: { question: mystery.question },
    web: web.map(({ secret: _secret, ...row }) => row),
    audio: shownAudio,
  };
}
