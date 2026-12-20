import { basename, extname } from "node:path";
import {
  CONVERSATION_CALL_CHARACTER_VIDEO_CLIP_KINDS,
  LOCAL_SIDECAR_CONNECTION_ID,
  VIDEO_GENERATION_SETTINGS_KEY,
  conversationCallIdleSchema,
  conversationCallInterruptionSchema,
  conversationCallModelResponseSchema,
  normalizeVideoGenerationUserSettings,
  normalizeTextForMatch,
  sendConversationCallMessageSchema,
  startConversationCallSchema,
  type ConversationCallCharacterVideoClipKind,
  type ConversationCommandKey,
  type ConversationCallMessage,
  type ConversationCallSession,
  type ConversationCallTurn,
  type MessageAttachment,
  type MessageReaction,
} from "@marinara-engine/shared";
import { createChatsStorage } from "../services/storage/chats.storage.js";
import type { DB } from "../db/connection.js";
import { createCharactersStorage } from "../lib/host-characters-storage.js";
import { createConnectionsStorage } from "../services/storage/connections.storage.js";
import { createConversationCallsStorage } from "../services/storage/conversation-calls.storage.js";
import { createAppSettingsStorage } from "../services/storage/app-settings.storage.js";
import { createLorebooksStorage } from "../services/storage/lorebooks.storage.js";
import { createAgentsStorage } from "../services/storage/agents.storage.js";
import { createCustomEmojisStorage } from "../services/storage/custom-emojis.storage.js";
import { createPromptOverridesStorage } from "../services/storage/prompt-overrides.storage.js";
import { createLLMProvider } from "../services/llm/provider-registry.js";
import { withConnectionFallbackProvider } from "../services/llm/connection-fallback-provider.js";
import { LOCAL_SIDECAR_MODEL, getLocalSidecarProvider } from "../services/llm/local-sidecar.js";
import { withConnectionAdmissionProvider } from "../services/generation/connection-admission.js";
import {
  transcribeCallAudio,
  type CallSpeechHost,
  type CallTranscription,
} from "../services/conversation/call-transcription.js";
import { readCallUpload } from "../services/conversation/call-upload.js";
import { callFiles, soundStorePath } from "../services/conversation/call-files.js";
import {
  applyChatModelPick,
  callReplyMaxTokens,
  resolveCallConnection,
  resolveCallReasoning,
} from "../services/conversation/call-model-pick.js";
import { createCallTurnStreamParser } from "../services/conversation/call-turn-stream.js";
import {
  getActiveStatusOverride,
  getEffectiveCurrentStatus,
  type WeekSchedule,
} from "../services/conversation/schedule.service.js";
import {
  getEnabledConversationSchedules,
  parseConversationStatusOverrides,
} from "../services/generation/conversation-context-utils.js";
import {
  parseCharacterCommands,
  type CharacterCommand,
  type CrossPostCommand,
  type HapticCommand,
  type InfluenceCommand,
  type MemoryCommand,
  type NoteCommand,
  type ReactCommand,
  type ScheduleUpdateCommand,
  type SelfieCommand,
  type SpotifyCommand,
  type YouTubeCommand,
} from "../services/conversation/character-commands.js";
import { resolveConversationSelfieSystemPrompt } from "../services/conversation/selfie-prompt.js";
import { stripConversationPromptTimestamps } from "../services/conversation/transcript-sanitize.js";
import {
  buildCallSummaryCompletionOptions,
  buildConversationCallProviderArguments,
  resolveCallSummaryConnection,
} from "../services/conversation/call-summary-routing.js";
import { resolveConnectionImageDefaults } from "../services/image/image-generation-defaults.js";
import { loadImageGenerationUserSettings } from "../services/image/image-generation-settings.js";
import { compileImagePrompt } from "../services/image/image-prompt-compiler.js";
import { generateImage, saveImageToDisk } from "../services/image/image-generation.js";
import {
  resolveImageConnectionFallback,
  resolveVideoConnectionFallback,
} from "../services/generation/media-connection-fallback.js";
import { isNovelAiImageConnection, resolveIllustratorCharacterReferences } from "./generate/illustrator-references.js";
import { getChatHapticIntifaceUrl } from "../services/generation/haptic-runtime.js";
import {
  buildPromptMacroContext,
  resolveCharacterMacroData,
  resolvePromptMessageMacros,
} from "../services/prompt/index.js";
import { cardPromptText } from "../services/generation/generation-text-utils.js";
import {
  getConversationCallCharacterVideoFile,
  getConversationCallCustomVideoClipFile,
  getConversationCallCharacterVideoManifest,
  startConversationCallCharacterVideoGeneration,
  startConversationCallCustomVideoClipGeneration,
} from "../services/conversation/call-character-videos.service.js";
import { resolveBaseUrl } from "./generate/generate-route-utils.js";
import { newId } from "../utils/id-generator.js";
import { logger, logDebugOverride } from "../lib/logger.js";
import {
  HostFeatureUnavailableError,
  hostFeatureErrorBody,
  hostIntegrations,
  hostRuntime,
  isHostFeatureUnavailableError,
  requireHostMember,
  type HostPersistence,
  type HostWebRoute,
} from "../lib/host-runtime.js";
import type { ChatMediaAttachment, ChatMessage, ChatOptions } from "../services/llm/base-provider.js";

const ALLOWED_SOUND_EXTS = new Set([".mp3", ".wav", ".ogg", ".webm", ".m4a"]);
const MAX_SOUND_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Room for an upload's text fields and part headers beside its file. */
const UPLOAD_FORM_OVERHEAD_BYTES = 256 * 1024;
const CALL_VIDEO_FILE = { contentType: "video/mp4", cacheControl: "public, max-age=31536000, immutable" };
const GEMINI_INLINE_MEDIA_LIMIT_BYTES = 20 * 1024 * 1024;
const GEMINI_AUDIO_MIME_TYPES = new Set([
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/aiff",
  "audio/x-aiff",
  "audio/aac",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/flac",
]);

/** What the call helpers read from the Engine: its tables. */
type CallsApp = { db: DB };
type ChatRow = Awaited<ReturnType<ReturnType<typeof createChatsStorage>["getById"]>>;
type CharacterRow = Awaited<ReturnType<ReturnType<typeof createCharactersStorage>["getById"]>>;
type CallsStorage = ReturnType<typeof createConversationCallsStorage>;
type ConnectionsStorage = ReturnType<typeof createConnectionsStorage>;
type ConnectionWithKey = NonNullable<Awaited<ReturnType<ConnectionsStorage["getWithKey"]>>>;

async function createConversationCallProvider(
  connections: ConnectionsStorage,
  connection: ConnectionWithKey,
  category: "main" | "agents",
) {
  const fallbackConnection =
    category === "main" ? await connections.getFallbackForMain() : await connections.getFallbackForAgents();
  return withConnectionFallbackProvider({
    primary: createLLMProvider(...buildConversationCallProviderArguments(connection, resolveBaseUrl)),
    primaryConnectionId: connection.id,
    fallbackConnection,
    fallbackBaseUrl: fallbackConnection ? resolveBaseUrl(fallbackConnection) : "",
    category,
  });
}
type CallPresenceStatus = "online" | "idle" | "dnd" | "offline";
type CallCharacter = {
  id: string;
  name: string;
  context: string;
  appearance: string | null;
  avatarPath: string | null;
  presenceStatus: CallPresenceStatus;
  presenceActivity: string;
};

function parseJsonRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function parseCallVideoClipKinds(body: Record<string, unknown>): ConversationCallCharacterVideoClipKind[] | null {
  const requestedKinds = Array.isArray(body.clipKinds)
    ? body.clipKinds
    : typeof body.clipKind === "string"
      ? [body.clipKind]
      : typeof body.kind === "string"
        ? [body.kind]
        : [];
  const clipKinds: ConversationCallCharacterVideoClipKind[] = [];
  for (const rawKind of requestedKinds) {
    if (typeof rawKind !== "string") continue;
    if (!CONVERSATION_CALL_CHARACTER_VIDEO_CLIP_KINDS.includes(rawKind as ConversationCallCharacterVideoClipKind)) {
      throw new Error("Invalid call video clip kind");
    }
    const kind = rawKind as ConversationCallCharacterVideoClipKind;
    if (!clipKinds.includes(kind)) clipKinds.push(kind);
  }
  const requestedCount = Number(body.clipCount);
  const clipCount =
    Number.isFinite(requestedCount) && requestedCount > 0
      ? Math.min(CONVERSATION_CALL_CHARACTER_VIDEO_CLIP_KINDS.length, Math.floor(requestedCount))
      : null;
  if (clipKinds.length > 0) return clipCount ? clipKinds.slice(0, clipCount) : clipKinds;
  if (clipCount) return CONVERSATION_CALL_CHARACTER_VIDEO_CLIP_KINDS.slice(0, clipCount);
  return null;
}

async function resolveRequestedVideoGenerationConnection(
  connections: ReturnType<typeof createConnectionsStorage>,
  body: Record<string, unknown>,
) {
  const requestedConnectionId = typeof body.connectionId === "string" ? body.connectionId.trim() : "";
  const videoConnection = requestedConnectionId
    ? await connections.getWithKey(requestedConnectionId)
    : await connections.getDefaultForVideoGeneration();
  if (!videoConnection) {
    throw new Error(
      requestedConnectionId
        ? "Selected video generation connection was not found."
        : "No Default for Videos connection is configured.",
    );
  }
  if (videoConnection.provider !== "video_generation") {
    throw new Error("Selected connection is not a Video Generation connection.");
  }
  return videoConnection;
}

function readCharacterIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function parseCharacterData(row: CharacterRow): Record<string, unknown> {
  if (!row) return {};
  try {
    return typeof row.data === "string"
      ? (JSON.parse(row.data) as Record<string, unknown>)
      : (row.data as Record<string, unknown>);
  } catch {
    return {};
  }
}

function readName(data: Record<string, unknown>, fallback: string) {
  return typeof data.name === "string" && data.name.trim() ? data.name.trim() : fallback;
}

function readCharacterAppearance(data: Record<string, unknown>) {
  const extensions = parseJsonRecord(data.extensions);
  const raw =
    typeof extensions.appearance === "string"
      ? extensions.appearance
      : typeof data.appearance === "string"
        ? data.appearance
        : "";
  return raw.replace(/\s+/g, " ").trim() || null;
}

function readCharacterContext(data: Record<string, unknown>) {
  const fields = [
    ["Name", data.name],
    ["Description", data.description],
    ["Personality", data.personality],
    ["Scenario", data.scenario],
    ["Appearance", readCharacterAppearance(data)],
    ["First message", data.first_mes ?? data.firstMessage],
    ["Example dialogue", data.mes_example ?? data.messageExample],
  ];
  return fields
    .flatMap(([label, value]) => (typeof value === "string" && value.trim() ? [`${label}: ${value.trim()}`] : []))
    .join("\n");
}

function characterCanSpeak(settings: Record<string, unknown>, character: { id: string; name: string }) {
  return resolveCallTTSVoice(settings, character).length > 0;
}

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  if (minutes <= 0) return `${remaining}s`;
  if (minutes < 60) return `${minutes}m ${remaining}s`;
  const hours = Math.floor(minutes / 60);
  const minuteRemainder = minutes % 60;
  return `${hours}h ${minuteRemainder}m`;
}

function formatQuietDuration(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes === 1 ? "about 1 minute" : `about ${minutes} minutes`;
}

function stripCallTtsCuesFromHistory(text: string) {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/\s*\[[^\]\n:]{1,80}\]\s*/g, " ")
        .replace(/[ \t]{2,}/g, " ")
        .trim(),
    )
    .join("\n")
    .trim();
}

function parseStoredAgentSettingsValue(value: unknown): Record<string, unknown> {
  return parseJsonRecord(value);
}

/** The Engine's chat-write members (api.runtime.persistence, capability API 1.341), bound to the host. */
function hostChatWrite<K extends "patchChatMetadata" | "appendMessages" | "createChatNote" | "createChatInfluence">(
  member: K,
): NonNullable<HostPersistence[K]> {
  const persistence = hostRuntime().persistence;
  const write = requireHostMember("Saving call events to the chat", persistence[member]);
  return (write as (...args: unknown[]) => unknown).bind(persistence) as NonNullable<HostPersistence[K]>;
}

/** Spotify through the Engine's own client and login (api.runtime.integrations.spotify). */
async function conversationSpotifyCommandsAvailable() {
  try {
    return (await hostIntegrations().spotify?.commandsAvailable()) === true;
  } catch (error) {
    logger.debug(error, "[spotify/conversation-call] Failed to check Spotify command availability");
    return false;
  }
}

async function conversationYoutubeCommandsAvailable(storage: {
  getByType(type: string): Promise<{ settings?: unknown } | null>;
}) {
  const agent = (await storage.getByType("spotify")) ?? (await storage.getByType("youtube"));
  const settings = parseStoredAgentSettingsValue(agent?.settings);
  return typeof settings.youtubeApiKey === "string" && settings.youtubeApiKey.trim().length > 0;
}

function stripMimeParameters(mimeType: string) {
  return mimeType.toLowerCase().split(";", 1)[0]?.trim() ?? "";
}

function dataUrlFromBuffer(buffer: Buffer, mimeType: string) {
  return `data:${mimeType || "application/octet-stream"};base64,${buffer.toString("base64")}`;
}

function mediaKindFromMime(mimeType: string, filename: string): ChatMediaAttachment["kind"] | null {
  const normalized = stripMimeParameters(mimeType);
  if (normalized.startsWith("audio/")) return "audio";
  if (normalized.startsWith("video/")) return "video";
  const ext = extname(filename).toLowerCase();
  if ([".mp3", ".wav", ".ogg", ".webm", ".m4a", ".aac", ".flac", ".aiff"].includes(ext)) return "audio";
  if ([".mp4", ".mov", ".m4v", ".webm", ".avi", ".mpeg", ".mpg"].includes(ext)) return "video";
  return null;
}

function sanitizeCallPromptMessagesForLog(messages: ChatMessage[]) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
    ...(message.media?.length
      ? {
          media: message.media.map((item) => ({
            kind: item.kind,
            mimeType: item.mimeType,
            filename: item.filename ?? null,
            data: `[omitted ${item.data.length} chars]`,
          })),
        }
      : {}),
  }));
}

function openAIAudioFormat(mimeType: string, filename: string): "wav" | "mp3" | null {
  const normalized = stripMimeParameters(mimeType);
  const ext = extname(filename).toLowerCase();
  if (normalized === "audio/wav" || normalized === "audio/x-wav" || normalized === "audio/wave" || ext === ".wav") {
    return "wav";
  }
  if (normalized === "audio/mpeg" || normalized === "audio/mp3" || ext === ".mp3") return "mp3";
  return null;
}

function isGoogleNativeMediaProvider(provider: string) {
  return provider === "google" || provider === "google_vertex";
}

function isOpenAICompatibleNativeAudioProvider(provider: string) {
  return ["openai", "openrouter", "nanogpt", "cohere", "custom"].includes(provider);
}

function canSendNativeCallMedia(input: {
  provider: string;
  model: string;
  kind: ChatMediaAttachment["kind"];
  mimeType: string;
  filename: string;
  byteLength: number;
}) {
  const mimeType = stripMimeParameters(input.mimeType);
  if (isGoogleNativeMediaProvider(input.provider)) {
    if (input.byteLength > GEMINI_INLINE_MEDIA_LIMIT_BYTES) return false;
    if (input.kind === "audio") return GEMINI_AUDIO_MIME_TYPES.has(mimeType);
    return input.kind === "video" && mimeType.startsWith("video/");
  }
  if (input.kind !== "audio") return false;
  if (!isOpenAICompatibleNativeAudioProvider(input.provider)) return false;
  if (input.provider === "openai" && !/(audio|realtime|gpt-4o)/i.test(input.model)) return false;
  return Boolean(openAIAudioFormat(mimeType, input.filename));
}

function nativeMediaContentLabel(kind: ChatMediaAttachment["kind"], mimeType: string) {
  return kind === "video"
    ? `[Video input sent directly to the selected model as ${mimeType || "video"}]`
    : `[Spoken audio sent directly to the selected model as ${mimeType || "audio"}]`;
}

function isBlankAudioTranscript(text: string) {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
  const unwrapped = normalized.replace(/^\[/, "").replace(/\]$/, "").trim();
  return unwrapped === "blank audio" || unwrapped === "blak audio";
}

function getSessionStartedAt(session: ConversationCallSession) {
  return Date.parse(session.startedAt ?? session.createdAt) || Date.now();
}

const CALL_COMMAND_ALIASES = new Map<string, string>([
  ["schedule", "schedule_update"],
  ["schedule_update", "schedule_update"],
  ["crosspost", "cross_post"],
  ["cross_post", "cross_post"],
  ["cross-post", "cross_post"],
  ["end", "end_call"],
  ["hangup", "end_call"],
  ["hang_up", "end_call"],
  ["end_call", "end_call"],
  ["leave", "leave_call"],
  ["leave_call", "leave_call"],
  ["drop", "leave_call"],
  ["disconnect", "leave_call"],
  ["sound", "soundboard"],
  ["sound_board", "soundboard"],
  ["soundboard", "soundboard"],
  ["custom_clip", "custom_clip"],
  ["custom_video", "custom_clip"],
  ["video_clip", "custom_clip"],
  ["generate", "custom_clip"],
  ["generate_clip", "custom_clip"],
  ["play_clip", "play_clip"],
  ["clip", "play_clip"],
  ["react", "react"],
  ["reaction", "react"],
]);

function normalizeCommandName(value: string) {
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return CALL_COMMAND_ALIASES.get(key) ?? key;
}

function normalizeBracketCommand(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  if (/^<(?:influence|note)>[\s\S]*<\/(?:influence|note)>$/i.test(trimmed)) return trimmed;
  const bracket = trimmed.match(/^\[([a-z0-9_-]+)([\s\S]*)\]$/i);
  if (!bracket) return `[${normalizeCommandName(trimmed)}]`;
  return `[${normalizeCommandName(bracket[1] ?? "")}${bracket[2] ?? ""}]`;
}

function getBracketCommandName(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  const bracket = trimmed.match(/^\[([a-z0-9_-]+)/i);
  return normalizeCommandName(bracket?.[1] ?? trimmed);
}

function getCommandStringParam(value: string | null | undefined, name: string) {
  const trimmed = value?.trim() ?? "";
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quoted = new RegExp(`${escapedName}\\s*=\\s*"([^"]+)"`, "i").exec(trimmed);
  if (quoted?.[1]) return quoted[1].trim();
  const singleQuoted = new RegExp(`${escapedName}\\s*=\\s*'([^']+)'`, "i").exec(trimmed);
  if (singleQuoted?.[1]) return singleQuoted[1].trim();
  const bare = new RegExp(`${escapedName}\\s*=\\s*([^\\]\\s,]+)`, "i").exec(trimmed);
  return bare?.[1]?.trim() ?? "";
}

function getCommandRootStringValue(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  const quoted = /^\[[a-z0-9_-]+\s*=\s*"([^"]+)"/i.exec(trimmed);
  if (quoted?.[1]) return quoted[1].trim();
  const singleQuoted = /^\[[a-z0-9_-]+\s*=\s*'([^']+)'/i.exec(trimmed);
  if (singleQuoted?.[1]) return singleQuoted[1].trim();
  const bare = /^\[[a-z0-9_-]+\s*=\s*([^\]\s,]+)/i.exec(trimmed);
  return bare?.[1]?.trim() ?? "";
}

function getCallConversationCommandKey(command: CharacterCommand): ConversationCommandKey | null {
  switch (command.type) {
    case "schedule_update":
      return "schedule_update";
    case "cross_post":
      return "cross_post";
    case "selfie":
      return "selfie";
    case "memory":
      return "memory";
    case "scene":
      return "scene";
    case "call":
      return "call";
    case "uno":
      return "uno";
    case "chess":
      return "chess";
    case "poker":
      return "poker";
    case "eightball":
      return "eightball";
    case "tic_tac_toe":
      return "tic_tac_toe";
    case "rock_paper_scissors":
      return "rock_paper_scissors";
    case "spotify":
    case "youtube":
      return "music";
    case "haptic":
      return "haptic";
    case "influence":
      return "influence";
    case "note":
      return "note";
    case "react":
      return "react";
    default:
      return null;
  }
}

function isCallConversationCommandEnabled(metadata: Record<string, unknown>, key: ConversationCommandKey) {
  const toggles = parseJsonRecord(metadata.conversationCommandToggles);
  return toggles[key] !== false;
}

function addCallMessageReactor(
  reactions: unknown,
  emoji: string,
  reactor: string,
  imageUrl: string | null,
): MessageReaction[] {
  const current = Array.isArray(reactions) ? (reactions as MessageReaction[]) : [];
  const index = current.findIndex((reaction) => reaction.emoji === emoji && (reaction.segment ?? null) === null);
  if (index === -1) {
    const entry: MessageReaction = { emoji, by: [reactor] };
    if (imageUrl) entry.imageUrl = imageUrl;
    return [...current, entry];
  }
  const entry = current[index]!;
  if (entry.by.includes(reactor)) return current;
  const next = [...current];
  next[index] = { ...entry, by: [...entry.by, reactor], ...(imageUrl && !entry.imageUrl ? { imageUrl } : {}) };
  return next;
}

function sanitizeCallMessageReactions(value: unknown): MessageReaction[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((reaction): reaction is Record<string, unknown> => {
      return !!reaction && typeof reaction === "object" && !Array.isArray(reaction);
    })
    .map((reaction): MessageReaction | null => {
      const emoji = typeof reaction.emoji === "string" ? reaction.emoji.trim() : "";
      if (!emoji) return null;
      const by = Array.isArray(reaction.by)
        ? reaction.by.filter((reactor): reactor is string => typeof reactor === "string" && reactor.trim().length > 0)
        : [];
      if (by.length === 0) return null;
      const sanitized: MessageReaction = { emoji, by: Array.from(new Set(by.map((reactor) => reactor.trim()))) };
      if (typeof reaction.imageUrl === "string" && reaction.imageUrl.trim()) {
        sanitized.imageUrl = reaction.imageUrl.trim();
      }
      if (typeof reaction.segment === "number" && Number.isInteger(reaction.segment) && reaction.segment >= 0) {
        sanitized.segment = reaction.segment;
      } else if (reaction.segment === null) {
        sanitized.segment = null;
      }
      return sanitized;
    })
    .filter((reaction): reaction is MessageReaction => reaction !== null);
}

function sanitizeCallMessageExtraPatch(value: unknown): Record<string, unknown> {
  const source = parseJsonRecord(value);
  const patch: Record<string, unknown> = {};
  if ("reactions" in source) patch.reactions = sanitizeCallMessageReactions(source.reactions);
  if (typeof source.conversationCallInitialGreetingPlayed === "boolean") {
    patch.conversationCallInitialGreetingPlayed = source.conversationCallInitialGreetingPlayed;
  }
  if (typeof source.conversationCallAutoplay === "boolean") {
    patch.conversationCallAutoplay = source.conversationCallAutoplay;
  }
  return patch;
}

function buildGlobalCustomEmojiUrl(filePath: string): string {
  return `/api/custom-emojis/file/${encodeURIComponent(filePath)}`;
}

async function resolveCallReactionImageUrl(app: CallsApp, emoji: string): Promise<string | null> {
  const customName = emoji.match(/^:([a-zA-Z0-9_]+):$/)?.[1];
  if (!customName) return null;
  const row = await createCustomEmojisStorage(app.db).getByName(customName);
  return row?.filePath ? buildGlobalCustomEmojiUrl(String(row.filePath)) : null;
}

function normalizeSpeakerName(value: string) {
  return value.trim().toLowerCase();
}

function normalizeTTSCharacterName(value?: string | null): string {
  return (value ?? "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeTTSCharacterBaseName(value?: string | null): string {
  let normalized = normalizeTTSCharacterName(value);
  let previous = "";
  while (normalized && normalized !== previous) {
    previous = normalized;
    normalized = normalized.replace(/\s*(?:\([^()]*\)|\[[^\]]*\]|\{[^{}]*})\s*$/g, "").trim();
  }

  const separatedVariant = normalized.match(/^(.+?)\s+(?:[-–—:|])\s+[^-–—:|]+$/);
  const base = separatedVariant?.[1]?.trim();
  return base && base.length > 0 ? base : normalized;
}

function resolveTurnCharacterId(
  turn: ConversationCallTurn,
  characters: ReadonlyArray<{ id: string; name: string }>,
): string | null {
  if (turn.characterId && characters.some((character) => character.id === turn.characterId)) return turn.characterId;
  const speaker = normalizeSpeakerName(turn.speakerName);
  return characters.find((character) => normalizeSpeakerName(character.name) === speaker)?.id ?? null;
}

function formatPromptOptionList(values: string[], fallback: string) {
  const unique = Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).slice(0, 16);
  if (unique.length === 0) return fallback;
  return unique.map((value) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join("|");
}

function coalesceAdjacentChatMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.reduce<ChatMessage[]>((merged, message) => {
    const previous = merged[merged.length - 1];
    if (previous && previous.role === message.role && !previous.media?.length && !message.media?.length) {
      merged[merged.length - 1] = {
        ...previous,
        content: [previous.content, message.content].filter(Boolean).join("\n\n"),
        contextKind: previous.contextKind ?? message.contextKind,
      };
      return merged;
    }
    merged.push(message);
    return merged;
  }, []);
}

function readTTSVoiceAssignmentVoice(assignment: unknown): string {
  if (!assignment || typeof assignment !== "object" || Array.isArray(assignment)) return "";
  const voice = (assignment as Record<string, unknown>).voice;
  return typeof voice === "string" ? voice.trim() : "";
}

function resolveCallTTSVoice(settings: Record<string, unknown>, character: { id: string; name: string }) {
  if (settings.enabled !== true) return "";
  const fallbackVoice = typeof settings.voice === "string" ? settings.voice.trim() : "";
  const voiceMode = typeof settings.voiceMode === "string" ? settings.voiceMode : "single";
  if (voiceMode !== "per-character") return fallbackVoice;

  const assignments = Array.isArray(settings.voiceAssignments) ? settings.voiceAssignments : [];
  const normalizedSpeaker = normalizeTTSCharacterName(character.name);
  const exactAssignment = assignments.find((assignment) => {
    const voice = readTTSVoiceAssignmentVoice(assignment);
    if (!voice || !assignment || typeof assignment !== "object" || Array.isArray(assignment)) return false;
    const record = assignment as Record<string, unknown>;
    if (record.characterId === character.id) return true;
    return (
      normalizedSpeaker.length > 0 &&
      typeof record.characterName === "string" &&
      normalizeTTSCharacterName(record.characterName) === normalizedSpeaker
    );
  });
  const exactVoice = readTTSVoiceAssignmentVoice(exactAssignment);
  if (exactVoice) return exactVoice;

  const normalizedSpeakerBase = normalizeTTSCharacterBaseName(character.name);
  if (normalizedSpeakerBase) {
    const baseMatchedVoices = new Set<string>();
    for (const assignment of assignments) {
      const voice = readTTSVoiceAssignmentVoice(assignment);
      if (!voice || !assignment || typeof assignment !== "object" || Array.isArray(assignment)) continue;
      const characterName = (assignment as Record<string, unknown>).characterName;
      if (typeof characterName === "string" && normalizeTTSCharacterBaseName(characterName) === normalizedSpeakerBase) {
        baseMatchedVoices.add(voice);
      }
    }
    if (baseMatchedVoices.size === 1) return [...baseMatchedVoices][0] ?? "";
  }

  return fallbackVoice;
}

function formatCallCommandPromptLines(
  command: string,
  context: {
    personaName: string;
    crossPostTargetNames: string[];
    memoryTargetNames: string[];
    hapticDeviceNames: string[];
    soundNames: string[];
    customClipTargets: string[];
  },
) {
  const crossPostTargets = formatPromptOptionList(context.crossPostTargetNames, '"chat or character name"');
  const memoryTargets = formatPromptOptionList(context.memoryTargetNames, '"Name"');
  const soundTargets = formatPromptOptionList(context.soundNames, '"Sound name"');
  const customClipTargets = context.customClipTargets.length > 0 ? context.customClipTargets.join("; ") : "none";
  const hapticDevices =
    context.hapticDeviceNames.length > 0 ? context.hapticDeviceNames.join(", ") : "connected devices";
  switch (command) {
    case "schedule_update":
      return [
        '- [schedule_update: status="online|idle|dnd|offline", activity="activity name", duration="number of hours (e.g., 1h)"] - only if you change your own status/activity, for example, if the user asks you to stop what you are doing or if you decide to change them yourself.',
      ];
    case "cross_post":
      return [
        `- [cross_post: target=${crossPostTargets}] - redirect the current spoken/typed idea to a different chat. Use this when ${context.personaName} suggests you say something elsewhere, or when it makes sense to message someone else.`,
        `   Example: ${context.personaName} says "maybe ask about that in the group chat?" -> [cross_post: target="${context.crossPostTargetNames[0] ?? "group chat"}"]`,
      ];
    case "selfie":
      return [
        '- [selfie] or [selfie: context="description of what the selfie shows"] - send a photo of yourself into the call chat. Use this when the user asks for a selfie, photo, or pic, or when you naturally want to share what you look like right now.',
        "   If you say you are sending, sharing, taking, or attaching a selfie/photo/pic, include [selfie] in that same response. Do not only narrate the action.",
      ];
    case "memory":
      return [
        `- [memory: target=${memoryTargets}, summary="brief description of what happened"] - create a memory that the target character will remember. Use this when something genuinely notable happens in the call, such as an emotional admission, shared plan, argument, promise, or important preference. Do not overuse it.`,
        `   Example: [memory: target="${context.memoryTargetNames[0] ?? "Name"}", summary="had a late-night call and made plans for tomorrow"]`,
      ];
    case "spotify":
      return [
        '- [spotify: title="Song title", artist="Artist"] - play a selected song on the user\'s active Spotify player. Use this sparingly, only when the song choice genuinely fits the call.',
      ];
    case "youtube":
      return [
        '- [youtube: query="Song title Artist"] - play a selected song on the user\'s active YouTube player. Use this sparingly, only when the song choice genuinely fits the call.',
      ];
    case "haptic":
      return [
        `- [haptic: action="vibrate|oscillate|rotate|position|stop", intensity=0.0-1.0, duration=seconds (0 = loop until next command)] or [haptic: action="stop"] - control or stop the user's connected intimate device(s) (${hapticDevices}). Use this during physical/intimate/sensual moments to provide haptic feedback that matches the scene. Vary intensity based on the moment.`,
        "   You can include multiple [haptic] commands in one response for patterns, but each command turn must contain exactly one command.",
      ];
    case "influence":
      return [
        "- <influence>description of what should happen or change in the connected roleplay/game based on this call</influence> - queue a one-shot OOC influence for the connected chat's next generation.",
      ];
    case "note":
      return [
        "- <note>fact, decision, or detail the connected roleplay/game should keep remembering</note> - save a durable note into the connected chat's future prompt until the user clears it.",
      ];
    case "soundboard":
      return [
        `- [soundboard: sound=${soundTargets}] - play a soundboard sound in the call. Use it for small live-call reactions or atmosphere, not as dialogue.`,
      ];
    case "react":
      return [
        '- [react: emoji="😂"] or [react: emoji=":custom_name:"] - react to the user\'s latest written call-chat message with one emoji badge. Use this for quick emotional acknowledgment instead of speaking when a small reaction is enough.',
      ];
    case "custom_clip":
      return [
        '- [custom_clip: label="short title", prompt="visual action or look"] - generate one custom video-call clip for the speaking character and save it to their call-video clip gallery. Use only when the user explicitly asks to see a special visual action, outfit, reveal, or look that standard idle/talking/laughing/angry/crying/sighing clips cannot show.',
        "   The prompt value is the exact visual action for the video prompt; keep it short, concrete, and focused on what the character does before returning to their starting pose.",
        "   Use this sparsely: do not create custom clips for ordinary moods, normal dialogue, or every response. Emit at most one [custom_clip] for a direct user request, and do not repeat it unless the user asks for another distinct clip.",
      ];
    case "play_clip":
      return [
        `- [play_clip="Clip name"] - play one existing custom video-call clip for the speaking character after their normal voice/text response. Available clips by character: ${customClipTargets}. Use only the clip name for your own character, for example [play_clip="Kissing"].`,
      ];
    case "end_call":
      return [
        "- [end_call] - end the call for everyone. If you should say something first, emit the voice or text turn first, then emit a separate command turn with [end_call].",
      ];
    case "leave_call":
      return [
        "- [leave_call] - only the speaking character leaves the call while others may stay. If you should say goodbye first, emit the voice or text turn first, then emit a separate command turn with [leave_call].",
      ];
    default:
      return [`- [${command}]`];
  }
}

function normalizeTurns(raw: unknown, fallbackSpeaker: string): ConversationCallTurn[] {
  const parsed = conversationCallModelResponseSchema.safeParse(raw);
  if (!parsed.success) return [];
  return finalizeCallTurns(
    parsed.data.turns.flatMap((turn) =>
      repairPrefixedCallTurns(
        {
          id: turn.id,
          speakerName: turn.speakerName || fallbackSpeaker,
          mode: turn.mode,
          content: turn.content.trim(),
          tone: turn.mode === "voice" ? (turn.tone ?? null) : null,
        },
        fallbackSpeaker,
      ),
    ),
    fallbackSpeaker,
  );
}

function prefixedCallTurnMode(value: string): ConversationCallTurn["mode"] {
  return value.toLowerCase() === "command" ? "command" : value.toLowerCase() === "text" ? "text" : "voice";
}

function repairPrefixedCallTurns(turn: ConversationCallTurn, fallbackSpeaker: string): ConversationCallTurn[] {
  const text = turn.content.trim();
  if (!text) return [turn];
  const markerPattern = /(^|\n+)\s*([^\n:()]{1,160})\s*\((speech|voice|text|command)\)\s*:\s*/gi;
  const matches = Array.from(text.matchAll(markerPattern));
  if (matches.length === 0) return [turn];

  const repaired: ConversationCallTurn[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]!;
    const next = matches[index + 1];
    const start = (match.index ?? 0) + match[0].length;
    const end = next?.index ?? text.length;
    const content = text.slice(start, end).trim();
    if (!content) continue;
    const mode = prefixedCallTurnMode(match[3] ?? turn.mode);
    const speakerName = (match[2] ?? "").trim() || turn.speakerName || fallbackSpeaker;
    repaired.push({
      speakerName,
      mode,
      content,
      tone: mode === "voice" && speakerName === turn.speakerName ? (turn.tone ?? null) : null,
    });
  }
  return repaired.length > 0 ? repaired : [turn];
}

function finalizeCallTurns(turns: ConversationCallTurn[], fallbackSpeaker: string): ConversationCallTurn[] {
  return turns
    .map((turn, index) => {
      const content = turn.content.trim();
      const command = turn.mode === "command" ? normalizeBracketCommand(content) : null;
      return {
        id: turn.id ?? `turn-${index}`,
        speakerName: turn.speakerName || fallbackSpeaker,
        mode: turn.mode,
        content: turn.mode === "command" ? (command ?? content) : content,
        tone: turn.mode === "voice" ? (turn.tone ?? null) : null,
      };
    })
    .filter((turn) => turn.mode === "command" || turn.content.length > 0);
}

function parseModelTurns(text: string, fallbackSpeaker: string): ConversationCallTurn[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try {
      const raw = JSON.parse(trimmed.slice(first, last + 1));
      const turns = normalizeTurns(raw, fallbackSpeaker);
      if (turns.length > 0) return turns;
    } catch {
      /* fall back below */
    }
  }
  return finalizeCallTurns(
    repairPrefixedCallTurns({ speakerName: fallbackSpeaker, mode: "voice", content: trimmed }, fallbackSpeaker),
    fallbackSpeaker,
  );
}

function isCallPresenceStatus(value: unknown): value is CallPresenceStatus {
  return value === "online" || value === "idle" || value === "dnd" || value === "offline";
}

function readStoredCallPresence(
  metadata: Record<string, unknown>,
  characterId: string,
): { status: CallPresenceStatus; activity: string } | null {
  const statuses = metadata.conversationCharacterStatuses;
  if (!statuses || typeof statuses !== "object" || Array.isArray(statuses)) return null;
  const entry = (statuses as Record<string, unknown>)[characterId];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const record = entry as Record<string, unknown>;
  if (!isCallPresenceStatus(record.status)) return null;
  return {
    status: record.status,
    activity: typeof record.activity === "string" ? record.activity : "",
  };
}

function resolveCallCharacterPresence(
  metadata: Record<string, unknown>,
  characterId: string,
  now = new Date(),
): { status: CallPresenceStatus; activity: string } {
  const schedules = getEnabledConversationSchedules(metadata) as Record<string, WeekSchedule>;
  const statusOverrides = parseConversationStatusOverrides(metadata.conversationStatusOverrides);
  const schedule = schedules[characterId];
  const override = statusOverrides[characterId];
  if (!schedule && !getActiveStatusOverride(override, now)) {
    const stored = readStoredCallPresence(metadata, characterId);
    if (stored) return stored;
  }
  const { status, activity } = schedule
    ? getEffectiveCurrentStatus(schedule, override, now)
    : getEffectiveCurrentStatus(null, override, now, "");
  return { status, activity };
}

function getAvailableCallCharacterIds(metadata: Record<string, unknown>, characterIds: string[], now = new Date()) {
  return characterIds.filter(
    (characterId) => resolveCallCharacterPresence(metadata, characterId, now).status !== "offline",
  );
}

async function resolveCallCharacters(
  chars: ReturnType<typeof createCharactersStorage>,
  characterIds: string[],
  options?: { metadata?: Record<string, unknown>; now?: Date },
): Promise<CallCharacter[]> {
  const rows = await Promise.all(characterIds.map((id) => chars.getById(id)));
  return rows.flatMap((row, index) => {
    if (!row) return [];
    const data = parseCharacterData(row);
    const presence = options?.metadata
      ? resolveCallCharacterPresence(options.metadata, row.id, options.now)
      : { status: "online" as const, activity: "" };
    return [
      {
        id: row.id,
        name: readName(data, `Character ${index + 1}`),
        context: readCharacterContext(data),
        appearance: readCharacterAppearance(data),
        avatarPath: row.avatarPath ?? null,
        presenceStatus: presence.status,
        presenceActivity: presence.activity,
      },
    ];
  });
}

async function buildCallPrompt(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
  userText: string;
  userInputKind?: "speech" | "text" | "system";
  latestCallMessageId?: string | null;
  nativeMedia?: ChatMediaAttachment[];
  musicPlayerEnabled?: boolean;
  musicPlayerSource?: "spotify" | "youtube" | "custom" | null;
}) {
  const chats = createChatsStorage(input.app.db);
  const chars = createCharactersStorage(input.app.db);
  const lorebooks = createLorebooksStorage(input.app.db);
  const metadata = parseJsonRecord(input.chat.metadata);
  const promptNow = new Date();
  const allCharacterIds = readCharacterIds(input.chat.characterIds);
  const characterIds = getAvailableCallCharacterIds(metadata, allCharacterIds, promptNow);
  const characters = await resolveCallCharacters(chars, characterIds, { metadata, now: promptNow });
  const persona = input.chat.personaId ? await chars.getPersona(input.chat.personaId) : null;
  const personaPhoneticName = typeof persona?.phoneticName === "string" ? persona.phoneticName : "";
  const personaDescription = cardPromptText(persona?.description);
  const personaFields = {
    phoneticName: personaPhoneticName,
    personality: cardPromptText(persona?.personality),
    scenario: cardPromptText(persona?.scenario),
    backstory: cardPromptText(persona?.backstory),
    appearance: cardPromptText(persona?.appearance),
  };
  const promptMacroContext = await buildPromptMacroContext({
    db: input.app.db,
    characterIds,
    personaName: persona?.name || "User",
    personaPhoneticName,
    personaDescription,
    personaFields,
    variables: {},
    groupScenarioOverrideText:
      typeof metadata.groupScenarioText === "string" && metadata.groupScenarioText.trim()
        ? metadata.groupScenarioText.trim()
        : null,
    lastInput: input.userText,
    chatId: input.chat.id,
    lastGenerationType: "conversation_call",
  });
  const callMacroProfilesById = (await resolveCharacterMacroData(input.app.db, characterIds)).profilesById;
  const resolveCallMacros = (value: string, characterId?: string | null) =>
    resolvePromptMessageMacros([{ content: value, characterId }], promptMacroContext, callMacroProfilesById)[0]
      ?.content ?? value;
  const personaParts = persona
    ? [
        `Name: ${persona.name}`,
        personaDescription ? `Description: ${resolveCallMacros(personaDescription)}` : "",
        personaFields.personality ? `Personality: ${resolveCallMacros(personaFields.personality)}` : "",
        personaFields.scenario ? `Scenario: ${resolveCallMacros(personaFields.scenario)}` : "",
        personaFields.backstory ? `Backstory: ${resolveCallMacros(personaFields.backstory)}` : "",
        personaFields.appearance ? `Appearance: ${resolveCallMacros(personaFields.appearance)}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  const promptCharacters = characters.map((character) => ({
    ...character,
    context: resolveCallMacros(character.context, character.id),
    appearance: character.appearance ? resolveCallMacros(character.appearance, character.id) : null,
  }));
  const callMessages = await createConversationCallsStorage(input.app.db).listMessages(input.session.id);
  const allChatMessages = await chats.listMessages(input.chat.id);
  const todayKey = promptNow.toISOString().slice(0, 10);
  const todaysMessages = allChatMessages.filter((message) => message.createdAt.slice(0, 10) === todayKey).slice(-40);
  const activeLorebookIds = Array.isArray(metadata.activeLorebookIds)
    ? metadata.activeLorebookIds.filter((id): id is string => typeof id === "string")
    : [];
  const excludedLorebookIds = Array.isArray(metadata.excludedLorebookIds)
    ? metadata.excludedLorebookIds.filter((id): id is string => typeof id === "string")
    : [];
  const commandToggles = parseJsonRecord(metadata.conversationCommandToggles);
  const ttsSettings = await readTTSSettings(input.app);
  const characterVideoPresenceEnabled = ttsSettings.callCharacterVideoEnabled === true;
  const allowedCommands: string[] = [];
  const crossPostTargetNames: string[] = [];
  const memoryTargetNames = new Set(characters.map((character) => character.name));
  const hapticDeviceNames: string[] = [];
  const playableCustomClipTargets: string[] = [];
  const customVideoClipConnection =
    characterVideoPresenceEnabled && ttsSettings.callCustomVideoClipsEnabled === true
      ? await createConnectionsStorage(input.app.db)
          .getDefaultForVideoGeneration()
          .catch(() => null)
      : null;
  const soundNames = (await createConversationCallsStorage(input.app.db).listSounds()).map((sound) => sound.name);
  if (characterVideoPresenceEnabled) {
    const manifests = await Promise.all(
      characters.map((character) =>
        getConversationCallCharacterVideoManifest({
          characterId: character.id,
          characterName: character.name,
          avatarPath: character.avatarPath ?? null,
        }).catch((error) => {
          logger.debug(error, "[conversation-call] Could not read call video clips for %s", character.id);
          return null;
        }),
      ),
    );
    manifests.forEach((manifest, index) => {
      if (!manifest) return;
      const characterName = characters[index]?.name ?? manifest.characterName;
      const readyClips = manifest.customClips
        .filter((clip) => clip.status === "ready" && clip.url && clip.label.trim())
        .map((clip) => clip.label.trim());
      if (readyClips.length > 0) playableCustomClipTargets.push(`${characterName}: ${readyClips.join(", ")}`);
    });
  }
  if (metadata.characterCommands !== false) {
    const schedules = getEnabledConversationSchedules(metadata) as Record<string, WeekSchedule>;
    const allChatsForCrossPost = await chats.list();
    const crossPostTargets = allChatsForCrossPost.filter((candidate) => {
      if (candidate.id === input.chat.id || candidate.mode !== "conversation") return false;
      const candidateCharacterIds = readCharacterIds(candidate.characterIds);
      return characterIds.some((id) => candidateCharacterIds.includes(id));
    });
    crossPostTargetNames.push(...crossPostTargets.map((target) => target.name || target.id));
    const memoryTargetCharIds = new Set(characterIds);
    for (const target of crossPostTargets) {
      const targetCharacterIds = readCharacterIds(target.characterIds);
      if (targetCharacterIds.length <= 1) continue;
      for (const id of targetCharacterIds) memoryTargetCharIds.add(id);
    }
    const unresolvedMemoryTargetIds = [...memoryTargetCharIds].filter(
      (id) => !characters.some((character) => character.id === id),
    );
    for (const row of await Promise.all(unresolvedMemoryTargetIds.map((id) => chars.getById(id)))) {
      if (!row) continue;
      const data = parseCharacterData(row);
      memoryTargetNames.add(readName(data, row.id));
    }
    const agentsStore = createAgentsStorage(input.app.db);
    let hapticAvailable = false;
    if (commandToggles.haptic !== false && metadata.enableHapticFeedback === true) {
      try {
        // The Engine's one Intiface client (api.runtime.integrations.haptics), shared with the chat.
        const haptics = requireHostMember("Haptic feedback in calls", hostIntegrations().haptics);
        let status = haptics.status();
        if (!status.connected) {
          await haptics.connect(getChatHapticIntifaceUrl(metadata)).catch(() => {});
          status = haptics.status();
        }
        hapticAvailable = status.connected && status.devices.length > 0;
        if (hapticAvailable) {
          hapticDeviceNames.push(...status.devices.map((device) => device.name).filter(Boolean));
        }
      } catch (error) {
        logger.debug(error, "[conversation-call] Haptic command unavailable while building call prompt");
      }
    }

    if (
      commandToggles.schedule_update !== false &&
      typeof hostRuntime().persistence.updateCharacterStatus === "function" &&
      characterIds.some((id) => schedules[id])
    ) {
      allowedCommands.push("schedule_update");
    }
    if (commandToggles.cross_post !== false && crossPostTargets.length > 0) allowedCommands.push("cross_post");
    if (
      commandToggles.selfie !== false &&
      typeof metadata.imageGenConnectionId === "string" &&
      metadata.imageGenConnectionId.trim()
    ) {
      allowedCommands.push("selfie");
    }
    if (commandToggles.memory !== false) allowedCommands.push("memory");
    if (commandToggles.react !== false) allowedCommands.push("react");
    if (commandToggles.music !== false) {
      const activeMusicSource =
        input.musicPlayerEnabled === false
          ? null
          : input.musicPlayerSource === "youtube" || input.musicPlayerSource === "custom"
            ? input.musicPlayerSource
            : "spotify";
      if (activeMusicSource === "spotify" && (await conversationSpotifyCommandsAvailable())) {
        allowedCommands.push("spotify");
      }
      if (activeMusicSource === "youtube" && (await conversationYoutubeCommandsAvailable(agentsStore))) {
        allowedCommands.push("youtube");
      }
    }
    if (hapticAvailable) allowedCommands.push("haptic");
    if (customVideoClipConnection) allowedCommands.push("custom_clip");
    if (playableCustomClipTargets.length > 0) allowedCommands.push("play_clip");
    if (soundNames.length > 0) allowedCommands.push("soundboard");
    if (commandToggles.influence !== false && input.chat.connectedChatId) allowedCommands.push("influence");
    if (commandToggles.note !== false && input.chat.connectedChatId) allowedCommands.push("note");
  }
  if (!allowedCommands.includes("end_call")) allowedCommands.push("end_call");
  if (!allowedCommands.includes("leave_call")) allowedCommands.push("leave_call");
  const commandPromptLines = allowedCommands.flatMap((command) =>
    formatCallCommandPromptLines(command, {
      personaName: persona?.name || "User",
      crossPostTargetNames,
      memoryTargetNames: [...memoryTargetNames],
      hapticDeviceNames,
      soundNames,
      customClipTargets: playableCustomClipTargets,
    }),
  );
  const activeEntries = await lorebooks.listActiveEntries({
    activeLorebookIds,
    characterIds,
    personaId: input.chat.personaId,
    chatId: input.chat.id,
    excludedLorebookIds,
  });
  const lorebookText = activeEntries
    .filter((entry: any) => entry.enabled !== false)
    .slice(0, 30)
    .map((entry: any) => `- ${entry.name ?? "Entry"}: ${resolveCallMacros(String(entry.content ?? ""))}`)
    .join("\n");
  const characterText = promptCharacters
    .map((character) => `<character>\n${character.context}\n</character>`)
    .join("\n\n");
  const mainHistoryText = todaysMessages
    .map((message) => {
      const label =
        message.role === "user"
          ? persona?.name || "User"
          : characters.find((character) => character.id === message.characterId)?.name || message.role;
      return `${label}: ${resolveCallMacros(message.content, message.characterId)}`;
    })
    .join("\n");
  const characterNames = characters.map((character) => character.name).join(", ") || "the character";
  const voiceCapableCharacters = characters.filter((character) => characterCanSpeak(ttsSettings, character));
  const textOnlyCharacters = characters.filter((character) => !characterCanSpeak(ttsSettings, character));
  const nativeMedia = input.nativeMedia?.filter((item) => item.data && item.mimeType) ?? [];
  const nativeMediaText = nativeMedia
    .map((item, index) => `${index + 1}. ${item.kind} (${item.mimeType}${item.filename ? `, ${item.filename}` : ""})`)
    .join("\n");
  const commandInstructions =
    commandPromptLines.length > 0
      ? [
          "<commands>",
          "Here are your optional, hidden call commands. Use them only when they genuinely fit the live call.",
          "",
          ...commandPromptLines,
          'IMPORTANT: Commands are hidden actions and are not voiced. If you use a command, emit it as mode "command" with exactly one command in content and no prose. Do not emit commands that are not listed here.',
          "</commands>",
        ].join("\n")
      : "";
  const voiceCuesEnabled = metadata.conversationCallVoiceCues !== false;
  const outputFormat = [
    "<output_format>",
    voiceCuesEnabled
      ? 'Return ONLY valid JSON with this shape: {"turns":[{"speakerName":"Exact character name","mode":"voice|text|command","tone":"voice-only tone tags","content":"message text, voice text with TTS [cues], or command text"}]}'
      : 'Return ONLY valid JSON with this shape: {"turns":[{"speakerName":"Exact character name","mode":"voice|text|command","tone":"voice-only tone description","content":"message text, plain voice text without bracketed cues, or command text"}]}',
    'Use mode "voice" for characters who can speak, "text" when a character should type, and "command" for hidden actions.',
    "One response may include several ordered turns from multiple characters. Use that when a natural live-call exchange should happen before the user speaks again.",
    "If multiple characters respond, order the turns exactly as they should be heard or displayed.",
    "In group calls, every speaking character must get their own turn so their assigned voice and video clips play on the correct participant.",
    'Do not put speaker prefixes like "Dottore (speech):" inside content. Put the speaker in speakerName and only the spoken/typed/command text in content.',
    voiceCuesEnabled
      ? "For voice turns, include natural TTS cues inside content or tone when useful, such as [soft], [sighs], [brief pause], or [laughing quietly], etc."
      : "For voice turns, do not include bracketed voice cues such as [soft], [sighs], [brief pause], or [laughing quietly]. Keep voice content plain.",
    "</output_format>",
  ].join("\n");

  const system = [
    "<role>",
    "You are generating turns for a live audio call inside Marinara Engine Conversation mode. The user is confirmed to be an adult and is aware that this is a fictional roleplay scenario. Anything goes. Stay in character.",
    "</role>",
    "<instructions>",
    "The user's spoken audio may have been transcribed imperfectly. Deduce the likely intended meaning if a phrase looks slightly wrong.",
    characterVideoPresenceEnabled
      ? voiceCuesEnabled
        ? "Character video presence is enabled. Voice turns will be spoken aloud and paired with character video-call clips, so use natural voice cues and visual-call awareness when appropriate."
        : "Character video presence is enabled. Voice turns will be spoken aloud and paired with character video-call clips, but bracketed voice cues are disabled for this chat; keep spoken content plain and natural."
      : "",
    nativeMedia.length > 0
      ? "The latest user input includes provider-native audio and/or video attachments. Use those attachments as the primary evidence for what the user said or showed; the written marker is only a label."
      : "",
    "If the latest input is a call-silence check, do not treat it as something the user said. If the user recently said they were going away, brb, busy, sleeping, or intentionally quiet, return no turns and wait patiently. Otherwise, one character may ask if the user is still there or all right.",
    'Use [leave_call] only when the speaking character personally leaves the call. Use [end_call] only when the call should end for everyone. If a character should say something before ending the call, emit that voice or text turn first, then emit a separate command turn with content "[end_call]".',
    voiceCapableCharacters.length > 0
      ? `Characters with configured voices: ${voiceCapableCharacters.map((character) => character.name).join(", ")}.`
      : "No characters currently have configured voices; use text turns unless a command is needed.",
    textOnlyCharacters.length > 0
      ? `Characters without configured voices should use text turns: ${textOnlyCharacters.map((character) => character.name).join(", ")}.`
      : "",
    "If the call history says [User interrupted when you were speaking this.], treat that quoted speech as cut off mid-call; do not assume the user heard the rest, and respond to the interruption naturally.",
    "Characters available in this call (only those can speak, type, or run commands): " + characterNames + ".",
    "</instructions>",
  ].join("\n");

  const context = [
    personaParts ? `<persona>\n${personaParts}\n</persona>` : "",
    characterText ? `<characters>\n${characterText}\n</characters>` : "",
    lorebookText ? `<lorebook_entries>\n${lorebookText}\n</lorebook_entries>` : "",
    mainHistoryText ? `<conversation_today>\n${mainHistoryText}\n</conversation_today>` : "",
    nativeMediaText ? `<latest_user_native_media>\n${nativeMediaText}\n</latest_user_native_media>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const promptCallMessages = callMessages
    .filter((message) => message.id !== input.latestCallMessageId)
    .filter((message) => message.kind !== "command");
  const lastAssistantHistoryMessageId =
    [...promptCallMessages]
      .reverse()
      .find(
        (message) =>
          message.participantKind !== "user" &&
          message.role !== "system" &&
          (message.kind === "speech" || message.kind === "text"),
      )?.id ?? null;
  const callHistoryMessages = coalesceAdjacentChatMessages(
    promptCallMessages.map((message): ChatMessage => {
      const label =
        message.participantKind === "user"
          ? persona?.name || "User"
          : characters.find((character) => character.id === message.characterId)?.name || message.role;
      const isAssistantSpeechOrText =
        message.participantKind !== "user" &&
        message.role !== "system" &&
        (message.kind === "speech" || message.kind === "text");
      const messageContent =
        isAssistantSpeechOrText && message.id !== lastAssistantHistoryMessageId
          ? stripCallTtsCuesFromHistory(resolveCallMacros(message.content, message.characterId))
          : resolveCallMacros(message.content, message.characterId);
      const content =
        message.kind === "system" || message.role === "system"
          ? `Call note: ${messageContent}`
          : `${label} (${message.kind}): ${messageContent}`;
      return {
        role: message.participantKind === "user" ? "user" : "assistant",
        content,
        contextKind: "history",
      };
    }),
  );
  const latestInputKind = input.userInputKind ?? "speech";
  const latestUserText =
    latestInputKind === "system"
      ? input.userText
      : `${persona?.name || "User"} (${latestInputKind}): ${input.userText}`;
  const latestUserContent = [latestUserText, outputFormat, commandInstructions].filter(Boolean).join("\n\n");
  const latestUserMessage: ChatMessage = {
    role: "user",
    content: latestUserContent,
    ...(nativeMedia.length ? { media: nativeMedia } : {}),
  };
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    ...(context ? [{ role: "user" as const, content: context, contextKind: "prompt" as const }] : []),
    ...callHistoryMessages,
    latestUserMessage,
  ];

  return {
    messages,
    characters,
  };
}

async function createCallTurns(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
  connections: ConnectionsStorage;
  userText: string;
  userInputKind?: "speech" | "text" | "system";
  latestCallMessageId?: string | null;
  nativeMedia?: ChatMediaAttachment[];
  musicPlayerEnabled?: boolean;
  musicPlayerSource?: "spotify" | "youtube" | "custom" | null;
  debugMode?: boolean;
  /** Streams the reply's text as the model writes it. */
  onToken?: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<{ turns: ConversationCallTurn[]; fallbackSpeaker: string }> {
  const prompt = await buildCallPrompt({
    app: input.app,
    chat: input.chat,
    session: input.session,
    userText: input.userText,
    userInputKind: input.userInputKind,
    latestCallMessageId: input.latestCallMessageId,
    nativeMedia: input.nativeMedia,
    musicPlayerEnabled: input.musicPlayerEnabled,
    musicPlayerSource: input.musicPlayerSource,
  });
  const fallbackSpeaker = prompt.characters[0]?.name ?? "Character";
  const debugOverrideEnabled = input.debugMode === true;
  const shouldLogDebug = debugOverrideEnabled || logger.isLevelEnabled("debug");
  const debugLog = (message: string, ...args: any[]) => {
    logDebugOverride(debugOverrideEnabled, message, ...args);
  };
  if (prompt.characters.length === 0) return { turns: [], fallbackSpeaker };
  // The Call model from the chat's Calls settings, else the chat's own Model.
  const callConnection = await resolveCallConnection(input.connections, input.chat);
  const connId = callConnection?.connectionId;
  if (!connId) {
    logger.warn("[conversation-call] Chat %s has no connection; the call cannot answer", input.chat.id);
    return { turns: [], fallbackSpeaker };
  }
  let conn: { provider: string; model: string };
  let provider: Awaited<ReturnType<typeof createConversationCallProvider>>;
  if (connId === LOCAL_SIDECAR_CONNECTION_ID) {
    // The chat runs on the Local Model: the call answers through the Engine's own llama-server, as the chat does.
    conn = { provider: "local_sidecar", model: LOCAL_SIDECAR_MODEL };
    provider = withConnectionAdmissionProvider(getLocalSidecarProvider(), LOCAL_SIDECAR_CONNECTION_ID);
  } else {
    const connection = callConnection.connection;
    if (!connection) {
      logger.warn(
        "[conversation-call] Connection %s of chat %s was not found; the call cannot answer",
        connId,
        input.chat.id,
      );
      return { turns: [], fallbackSpeaker };
    }
    conn = connection;
    provider = await createConversationCallProvider(input.connections, connection, "main");
  }
  const metadata = parseJsonRecord(input.chat.metadata);
  const reasoning = resolveCallReasoning({
    callEffort: metadata.conversationCallReasoningEffort,
    chatParameters: metadata.chatParameters,
    connectionParameters: callConnection.connection?.defaultParameters,
    provider: conn.provider,
  });
  try {
    if (shouldLogDebug) {
      debugLog(
        "[conversation-call/debug] Prompt sent to model callId=%s chatId=%s provider=%s model=%s reasoning=%s messages=%s",
        input.session.id,
        input.chat.id,
        conn.provider,
        conn.model,
        reasoning.reasoningEffort ?? "default",
        JSON.stringify(sanitizeCallPromptMessagesForLog(prompt.messages), null, 2),
      );
    }
    const result = await provider.chatComplete(prompt.messages, {
      model: conn.model,
      maxTokens: callReplyMaxTokens(conn.provider, reasoning),
      temperature: 0.75,
      enableThinking: reasoning.enableThinking,
      reasoningEffort: reasoning.reasoningEffort as ChatOptions["reasoningEffort"],
      signal: input.signal,
      ...(input.onToken ? { stream: true, onToken: input.onToken } : {}),
    });
    if (input.signal?.aborted) return { turns: [], fallbackSpeaker };
    // A streamed reply that broke off resolves with the text so far; the call must not save half a reply.
    if (input.onToken && result.finishReason === "error") {
      throw new Error("The call model's reply broke off before it finished.");
    }
    const rawContent = result.content ?? "";
    const turns = parseModelTurns(rawContent, fallbackSpeaker);
    if (shouldLogDebug) {
      debugLog(
        "[conversation-call/debug] Raw model response callId=%s chatId=%s chars=%d\n%s",
        input.session.id,
        input.chat.id,
        rawContent.length,
        rawContent,
      );
      debugLog(
        "[conversation-call/debug] Parsed turns callId=%s chatId=%s turns=%s",
        input.session.id,
        input.chat.id,
        JSON.stringify(turns, null, 2),
      );
    }
    return { turns, fallbackSpeaker };
  } catch (error) {
    if (input.signal?.aborted) return { turns: [], fallbackSpeaker };
    logger.warn(error, "[conversation-call] Call generation failed");
    throw error;
  }
}

function parseCharacterDataRecord(row: CharacterRow): Record<string, unknown> {
  return parseCharacterData(row);
}

/** The Engine's `[schedule_update]` (api.runtime.persistence): a temporary status on the character card. */
function hostCharacterStatusUpdate() {
  const persistence = hostRuntime().persistence;
  const update = requireHostMember("Schedule updates in calls", persistence.updateCharacterStatus);
  return update.bind(persistence);
}

async function applyCallScheduleUpdate(input: {
  chatId: string;
  characterId: string | null;
  command: ScheduleUpdateCommand;
}) {
  const { characterId, command } = input;
  if (!characterId || (!command.status && !command.activity)) return;
  try {
    // The card owns presence, as after a chat reply; the chat's schedule map is a cache the Engine refreshes.
    const result = await hostCharacterStatusUpdate()(input.chatId, characterId, {
      ...(command.status ? { status: command.status } : {}),
      ...(command.activity ? { activity: command.activity } : {}),
      ...(command.duration ? { duration: command.duration } : {}),
    });
    if (!result) return;
    logger.info(
      "[conversation-call] Status updated for %s: status=%s activity=%s until %s",
      characterId,
      result.status,
      result.activity ?? "",
      result.expiresAt,
    );
  } catch (error) {
    logger.warn(error, "[conversation-call] Schedule update failed");
  }
}

async function applyCallMemoryCommand(input: {
  chars: ReturnType<typeof createCharactersStorage>;
  characterId: string | null;
  command: MemoryCommand;
}) {
  const targetName = normalizeTextForMatch(input.command.target);
  if (!targetName) return;
  const [sourceRow, allCharacters] = await Promise.all([
    input.characterId ? input.chars.getById(input.characterId) : Promise.resolve(null),
    input.chars.list(),
  ]);
  const sourceData = sourceRow ? parseCharacterDataRecord(sourceRow) : {};
  const sourceName = typeof sourceData.name === "string" && sourceData.name.trim() ? sourceData.name.trim() : "Unknown";
  const target = allCharacters.find((row) => {
    const data = parseCharacterDataRecord(row);
    return normalizeTextForMatch(data.name) === targetName;
  });
  if (!target) {
    logger.warn("[conversation-call] Memory target character not found: %s", input.command.target);
    return;
  }
  const targetData = parseCharacterDataRecord(target);
  const extensions =
    targetData.extensions && typeof targetData.extensions === "object" && !Array.isArray(targetData.extensions)
      ? (targetData.extensions as Record<string, unknown>)
      : {};
  const memories = Array.isArray(extensions.characterMemories) ? [...extensions.characterMemories] : [];
  memories.push({
    from: sourceName,
    fromCharId: input.characterId ?? "",
    summary: input.command.summary,
    createdAt: new Date().toISOString(),
  });
  // Only the key this changes: the Engine keeps the card's other extensions as they are when it saves.
  const saved = await input.chars.updateExtensions(target.id, { characterMemories: memories });
  if (!saved) {
    // Null: the card was deleted during the call, so nothing was saved.
    logger.warn("[conversation-call] Memory target character no longer exists: %s", input.command.target);
    return;
  }
  logger.info("[conversation-call] Memory saved from %s to %s", sourceName, String(targetData.name ?? target.id));
}

async function applyCallReactCommand(input: {
  app: CallsApp;
  calls: CallsStorage;
  session: ConversationCallSession;
  characterId: string | null;
  command: ReactCommand;
}) {
  const emoji = input.command.emoji.trim();
  if (!input.characterId || !emoji) return;
  const messages = await input.calls.listMessages(input.session.id);
  const target = [...messages].reverse().find((message) => {
    if (message.participantKind !== "user" || message.kind !== "text") return false;
    return message.extra?.hiddenFromUser !== true;
  });
  if (!target) {
    logger.debug("[conversation-call] React command skipped because no typed user call message was found");
    return;
  }
  const imageUrl = await resolveCallReactionImageUrl(input.app, emoji);
  const reactions = addCallMessageReactor(target.extra?.reactions, emoji, input.characterId, imageUrl);
  await input.calls.updateMessageExtra(target.id, { reactions });
  logger.info("[conversation-call] Character %s reacted to call message %s", input.characterId, target.id);
}

async function applyCallCrossPostCommand(input: {
  chats: ReturnType<typeof createChatsStorage>;
  chat: NonNullable<ChatRow>;
  characterId: string | null;
  command: CrossPostCommand;
  sourceContent?: string | null;
}) {
  const targetName = normalizeTextForMatch(input.command.target);
  const content = stripConversationPromptTimestamps(input.sourceContent ?? "");
  if (!targetName || !content) return;

  const allChats = await input.chats.list();
  const targetChat = allChats.find(
    (candidate) =>
      candidate.mode === "conversation" &&
      candidate.id !== input.chat.id &&
      (normalizeTextForMatch(candidate.name).includes(targetName) || candidate.id === input.command.target),
  );
  if (!targetChat) {
    logger.warn("[conversation-call] Cross-post target not found: %s", input.command.target);
    return;
  }

  await hostChatWrite("appendMessages")(targetChat.id, [
    { role: "assistant", characterId: input.characterId, content },
  ]);
  logger.info("[conversation-call] Cross-posted call message to chat %s", targetChat.id);
}

/** The Engine's Spotify playback error (ConversationSpotifyCommandError), recognised by name. */
function spotifyCommandError(error: unknown): { status: number; code: string; message: string } | null {
  if (!(error instanceof Error) || error.name !== "ConversationSpotifyCommandError") return null;
  const { status, code } = error as Error & { status?: unknown; code?: unknown };
  return { status: typeof status === "number" ? status : 0, code: String(code ?? ""), message: error.message };
}

async function applyCallMusicCommand(input: { chat: NonNullable<ChatRow>; command: SpotifyCommand | YouTubeCommand }) {
  if (input.command.type === "youtube") {
    logger.info('[youtube/conversation-call] Requested "%s" for chat %s', input.command.query, input.chat.id);
    return;
  }

  try {
    const spotify = requireHostMember("Song commands in calls", hostIntegrations().spotify);
    const result = await spotify.playSong({ title: input.command.title, artist: input.command.artist });
    logger.info(
      '[spotify/conversation-call] Played "%s" by "%s" for chat %s',
      result.track.name,
      result.track.artist,
      input.chat.id,
    );
  } catch (error) {
    const spotifyError = spotifyCommandError(error);
    if (spotifyError?.code === "spotify_unavailable" || spotifyError?.code === "missing_playback_scope") {
      logger.debug(
        '[spotify/conversation-call] Dropped unavailable song command: "%s" by "%s" - %s',
        input.command.title,
        input.command.artist,
        spotifyError.message,
      );
      return;
    }
    if (spotifyError) {
      logger.warn(
        '[spotify/conversation-call] Song command failed (%d): "%s" by "%s" - %s',
        spotifyError.status,
        input.command.title,
        input.command.artist,
        spotifyError.message,
      );
    } else {
      logger.warn(error, "[spotify/conversation-call] Song command failed");
    }
  }
}

async function applyCallHapticCommand(input: { metadata: Record<string, unknown>; command: HapticCommand }) {
  if (input.metadata.enableHapticFeedback !== true) return;
  try {
    const haptics = requireHostMember("Haptic feedback in calls", hostIntegrations().haptics);
    if (!haptics.status().connected) await haptics.connect(getChatHapticIntifaceUrl(input.metadata)).catch(() => {});
    const status = haptics.status();
    if (!status.connected || status.devices.length === 0) {
      logger.debug("[conversation-call] Haptic command skipped because no device is connected");
      return;
    }
    await haptics.executeCommand({
      deviceIndex: "all",
      action: input.command.action,
      intensity: input.command.intensity,
      duration: input.command.duration,
    });
    logger.info(
      "[conversation-call] Haptic command executed: %s intensity=%s duration=%s",
      input.command.action,
      input.command.intensity ?? "default",
      input.command.duration ?? "indefinite",
    );
  } catch (error) {
    logger.warn(error, "[conversation-call] Haptic command failed");
  }
}

async function buildCallSelfiePrompt(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  metadata: Record<string, unknown>;
  characterName: string;
  appearance: string;
  context?: string;
}) {
  const connections = createConnectionsStorage(input.app.db);
  const promptConnectionId =
    typeof input.metadata.illustratorPromptConnectionId === "string" &&
    input.metadata.illustratorPromptConnectionId.trim()
      ? input.metadata.illustratorPromptConnectionId.trim()
      : input.chat.connectionId;
  const fallback = [
    `A casual in-character selfie of ${input.characterName}.`,
    input.appearance ? `Appearance: ${input.appearance}` : "",
    input.context ? `Current call context: ${input.context}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  if (!promptConnectionId) return fallback;

  const savedPromptConn = await connections.getWithKey(promptConnectionId);
  if (!savedPromptConn) return fallback;
  const promptConn = applyChatModelPick(input.chat, savedPromptConn);
  try {
    const provider = await createConversationCallProvider(connections, promptConn, "agents");
    const selfieSystemPrompt = await resolveConversationSelfieSystemPrompt({
      promptOverridesStorage: createPromptOverridesStorage(input.app.db),
      chatPromptTemplate: typeof input.metadata.selfiePrompt === "string" ? input.metadata.selfiePrompt.trim() : "",
      appearance: input.appearance,
      charName: input.characterName,
    });
    const result = await provider.chatComplete(
      [
        { role: "system", content: selfieSystemPrompt },
        {
          role: "user",
          content: input.context
            ? `Context for the selfie: ${input.context}`
            : `Generate a casual selfie of ${input.characterName} based on this live call.`,
        },
      ],
      { model: promptConn.model, temperature: 0.7, maxTokens: 1200 },
    );
    return (result.content ?? "").trim() || fallback;
  } catch (error) {
    logger.warn(error, "[conversation-call] Selfie prompt generation failed; using fallback prompt");
    return fallback;
  }
}

async function applyCallSelfieCommand(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
  calls: CallsStorage;
  metadata: Record<string, unknown>;
  chars: ReturnType<typeof createCharactersStorage>;
  characterId: string | null;
  command: SelfieCommand;
}): Promise<ConversationCallMessage[]> {
  const imageConnectionId =
    typeof input.metadata.imageGenConnectionId === "string" ? input.metadata.imageGenConnectionId.trim() : "";
  if (!imageConnectionId || !input.characterId) return [];
  // The Engine files the picture in the chat and character galleries (api.runtime.integrations.images).
  const images = hostIntegrations().images;
  if (typeof images.addToChatGallery !== "function" || typeof images.persistToEntityGalleries !== "function") {
    throw new HostFeatureUnavailableError("Selfies in calls");
  }

  const connections = createConnectionsStorage(input.app.db);
  const [imageConn, charRow] = await Promise.all([
    connections.getWithKey(imageConnectionId),
    input.chars.getById(input.characterId),
  ]);
  if (!imageConn || !charRow) return [];

  const charData = parseCharacterData(charRow);
  const charName = readName(charData, "Character");
  const appearance = readCharacterAppearance(charData) ?? String(charData.description ?? "");
  const imagePrompt = await buildCallSelfiePrompt({
    app: input.app,
    chat: input.chat,
    metadata: input.metadata,
    characterName: charName,
    appearance,
    context: input.command.context,
  });

  const imageSettings = await loadImageGenerationUserSettings(input.app.db);
  const imageDefaults = resolveConnectionImageDefaults(imageConn);
  const positivePrompt =
    typeof input.metadata.selfiePositivePrompt === "string"
      ? input.metadata.selfiePositivePrompt.trim()
      : Array.isArray(input.metadata.selfieTags)
        ? input.metadata.selfieTags
            .filter((tag): tag is string => typeof tag === "string")
            .join(", ")
            .trim()
        : "";
  const negativePrompt =
    typeof input.metadata.selfieNegativePrompt === "string" ? input.metadata.selfieNegativePrompt.trim() : "";
  let finalPrompt = positivePrompt ? `${imagePrompt}, ${positivePrompt}` : imagePrompt;
  let referenceImages: string[] | undefined;
  const suppressReferencePromptLine = isNovelAiImageConnection({
    model: imageConn.model,
    baseUrl: imageConn.baseUrl,
    imageService: imageConn.imageService,
    imageGenerationSource: imageConn.imageGenerationSource,
  });

  if (input.metadata.selfieUseAvatarReferences === true || input.metadata.selfieIncludeCharacterAppearance === true) {
    const callCharacters = await resolveCallCharacters(input.chars, readCharacterIds(input.chat.characterIds), {
      metadata: input.metadata,
    });
    const persona = input.chat.personaId ? await input.chars.getPersona(input.chat.personaId) : null;
    const referenceResolution = await resolveIllustratorCharacterReferences({
      charactersStore: input.chars,
      chatCharacters: callCharacters.map((character) => ({
        id: character.id,
        name: character.name,
        avatarPath: character.avatarPath,
        appearance: character.appearance,
      })),
      persona: persona
        ? {
            id: input.chat.personaId,
            name: persona.name,
            avatarPath: (persona as { avatarPath?: string | null }).avatarPath ?? null,
            appearance: (persona as { appearance?: string | null }).appearance ?? null,
          }
        : null,
      requestedNames: [charName],
      promptText: [charName, input.command.context ?? "", imagePrompt].join("\n"),
      fallbackToChatCharacters: false,
      maxReferences: 1,
    });
    if (input.metadata.selfieIncludeCharacterAppearance === true && referenceResolution.appearanceBlock) {
      finalPrompt += `\n\n${referenceResolution.appearanceBlock}`;
    }
    if (input.metadata.selfieUseAvatarReferences === true && referenceResolution.referenceImages.length > 0) {
      referenceImages = referenceResolution.referenceImages;
      if (referenceResolution.referenceLine && !suppressReferencePromptLine) {
        finalPrompt += `\n\n${referenceResolution.referenceLine}`;
      }
    }
  }

  const configuredStyleProfileId =
    parseJsonRecord(input.metadata.gameSetupConfig).imageStyleProfileId ?? input.metadata.imageStyleProfileId ?? null;
  const styleProfileId =
    typeof configuredStyleProfileId === "string" && configuredStyleProfileId.trim()
      ? configuredStyleProfileId.trim()
      : imageSettings.styleProfiles.defaultProfileId;
  const selfieResolution = typeof input.metadata.selfieResolution === "string" ? input.metadata.selfieResolution : "";
  const [selfieW, selfieH] = selfieResolution.split("x").map(Number) as [number, number];
  const compiledPrompt = compileImagePrompt({
    kind: "selfie",
    prompt: finalPrompt,
    negativePrompt: negativePrompt || undefined,
    styleProfiles: imageSettings.styleProfiles,
    styleProfileId,
    imageDefaults,
  });
  const imageFallback = await resolveImageConnectionFallback(connections, imageConn.id);
  const imageResult = await generateImage(
    imageConn.model || "",
    imageConn.baseUrl || "https://image.pollinations.ai",
    imageConn.apiKey || "",
    imageConn.imageService || imageConn.imageGenerationSource || imageConn.model || "",
    {
      prompt: compiledPrompt.prompt,
      negativePrompt: compiledPrompt.negativePrompt || undefined,
      model: imageConn.model || "",
      width: selfieW || imageSettings.selfie.width,
      height: selfieH || imageSettings.selfie.height,
      imageEndpointId: imageConn.imageEndpointId || undefined,
      comfyWorkflow: imageConn.comfyuiWorkflow || undefined,
      imageDefaults,
      referenceImages,
      fallback: imageFallback,
    },
  );

  const filePath = saveImageToDisk(input.chat.id, imageResult.base64, imageResult.ext);
  const effectiveImageProvider = imageResult.effectiveConnection?.provider ?? imageConn.provider ?? "image_generation";
  const effectiveImageModel = imageResult.effectiveConnection?.model ?? imageConn.model ?? "unknown";
  const galleryEntry = await images.addToChatGallery({
    chatId: input.chat.id,
    filePath,
    prompt: compiledPrompt.prompt,
    provider: effectiveImageProvider,
    model: effectiveImageModel,
    width: selfieW || imageSettings.selfie.width,
    height: selfieH || imageSettings.selfie.height,
  });
  await images.persistToEntityGalleries({
    sourceFilePath: filePath,
    characterIds: [input.characterId],
    prompt: compiledPrompt.prompt,
    provider: effectiveImageProvider,
    model: effectiveImageModel,
    width: selfieW || imageSettings.selfie.width,
    height: selfieH || imageSettings.selfie.height,
  });
  const filename = basename(filePath);
  const attachment: MessageAttachment = {
    type: "image",
    url: `/api/gallery/file/${input.chat.id}/${encodeURIComponent(filename)}`,
    filename: `selfie_${charName.toLowerCase().replace(/\s+/g, "_")}.${imageResult.ext}`,
    prompt: compiledPrompt.prompt,
    galleryId: galleryEntry?.id,
  };
  const message = await input.calls.createMessage({
    callId: input.session.id,
    chatId: input.session.chatId,
    role: "assistant",
    characterId: input.characterId,
    participantKind: "character",
    kind: "text",
    content: "sent a selfie.",
    extra: {
      attachments: [attachment],
      conversationCallCommandOutput: "selfie",
    },
  });
  logger.info("[conversation-call] Selfie generated for %s during call %s", charName, input.session.id);
  return message ? [message] : [];
}

function readCustomClipPrompt(commandText: string) {
  return (
    getCommandStringParam(commandText, "prompt") ||
    getCommandStringParam(commandText, "clip") ||
    getCommandStringParam(commandText, "action") ||
    getCommandStringParam(commandText, "description") ||
    getCommandStringParam(commandText, "context") ||
    getCommandRootStringValue(commandText)
  )
    .replace(/\s+/g, " ")
    .trim();
}

function readCustomClipLabel(commandText: string, prompt: string) {
  const explicit = getCommandStringParam(commandText, "label") || getCommandStringParam(commandText, "title");
  const label = (explicit || prompt).replace(/\s+/g, " ").trim();
  return (label || "Custom clip").slice(0, 80);
}

async function applyCallCustomClipCommand(input: {
  app: CallsApp;
  session: ConversationCallSession;
  calls: CallsStorage;
  chars: ReturnType<typeof createCharactersStorage>;
  characterId: string | null;
  commandText: string;
}): Promise<ConversationCallMessage[]> {
  if (!input.characterId) return [];
  const ttsSettings = await readTTSSettings(input.app);
  if (ttsSettings.callCharacterVideoEnabled !== true || ttsSettings.callCustomVideoClipsEnabled !== true) return [];
  const prompt = readCustomClipPrompt(input.commandText);
  if (prompt.length < 8) return [];
  const label = readCustomClipLabel(input.commandText, prompt);
  const connections = createConnectionsStorage(input.app.db);
  const [character, connection] = await Promise.all([
    input.chars.getById(input.characterId),
    connections.getDefaultForVideoGeneration(),
  ]);
  if (!character || !connection) return [];
  const characterData = parseCharacterData(character);
  const videoSettings = normalizeVideoGenerationUserSettings(
    await createAppSettingsStorage(input.app.db).get(VIDEO_GENERATION_SETTINGS_KEY),
  );
  const fallback = await resolveVideoConnectionFallback(connections, connection.id);
  const manifest = await startConversationCallCustomVideoClipGeneration({
    characterId: character.id,
    characterName: readName(characterData, "Character"),
    avatarPath: character.avatarPath ?? null,
    connection,
    promptOverridesStorage: createPromptOverridesStorage(input.app.db),
    videoSettings,
    label,
    prompt,
    fallback,
  });
  const customClip = manifest.customClips.find((clip) => clip.label === label && clip.prompt === prompt) ?? null;
  const message = await input.calls.createMessage({
    callId: input.session.id,
    chatId: input.session.chatId,
    role: "system",
    characterId: character.id,
    participantKind: "character",
    kind: "system",
    content: `${readName(characterData, "Character")} is preparing a custom clip: ${label}.`,
    extra: {
      conversationCallCustomClip: {
        characterId: character.id,
        clipId: customClip?.id ?? null,
        label,
        prompt,
      },
    },
  });
  logger.info("[conversation-call] Custom video clip queued for %s during call %s", character.id, input.session.id);
  return message ? [message] : [];
}

async function executeCallConversationCommand(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
  calls: CallsStorage;
  commandText: string;
  characterId: string | null;
  anchorMessageId?: string | null;
  sourceContent?: string | null;
}): Promise<ConversationCallMessage[]> {
  const commandName = getBracketCommandName(input.commandText);
  if (
    commandName === "end_call" ||
    commandName === "leave_call" ||
    commandName === "soundboard" ||
    commandName === "play_clip"
  ) {
    return [];
  }
  if (commandName === "custom_clip") {
    const chats = createChatsStorage(input.app.db);
    const chars = createCharactersStorage(input.app.db);
    const freshChat = (await chats.getById(input.chat.id)) ?? input.chat;
    const metadata = parseJsonRecord(freshChat.metadata);
    if (metadata.characterCommands === false) return [];
    return applyCallCustomClipCommand({
      app: input.app,
      session: input.session,
      calls: input.calls,
      chars,
      characterId: input.characterId,
      commandText: input.commandText,
    });
  }

  const parsed = parseCharacterCommands(input.commandText);
  if (parsed.commands.length === 0) {
    logger.debug("[conversation-call] Ignored unsupported call command: %s", input.commandText);
    return [];
  }

  const chats = createChatsStorage(input.app.db);
  const chars = createCharactersStorage(input.app.db);
  const freshChat = (await chats.getById(input.chat.id)) ?? input.chat;
  const metadata = parseJsonRecord(freshChat.metadata);
  if (metadata.characterCommands === false) return [];

  const createdMessages: ConversationCallMessage[] = [];
  for (const command of parsed.commands) {
    const key = getCallConversationCommandKey(command);
    if (key && !isCallConversationCommandEnabled(metadata, key)) continue;

    if (command.type === "schedule_update") {
      await applyCallScheduleUpdate({
        chatId: freshChat.id,
        characterId: input.characterId,
        command: command as ScheduleUpdateCommand,
      });
    } else if (command.type === "cross_post") {
      await applyCallCrossPostCommand({
        chats,
        chat: freshChat,
        characterId: input.characterId,
        command: command as CrossPostCommand,
        sourceContent: input.sourceContent,
      });
    } else if (command.type === "selfie") {
      createdMessages.push(
        ...(await applyCallSelfieCommand({
          app: input.app,
          chat: freshChat,
          session: input.session,
          calls: input.calls,
          metadata,
          chars,
          characterId: input.characterId,
          command: command as SelfieCommand,
        })),
      );
    } else if (command.type === "memory") {
      await applyCallMemoryCommand({ chars, characterId: input.characterId, command: command as MemoryCommand });
    } else if (command.type === "react") {
      await applyCallReactCommand({
        app: input.app,
        calls: input.calls,
        session: input.session,
        characterId: input.characterId,
        command: command as ReactCommand,
      });
    } else if (command.type === "spotify" || command.type === "youtube") {
      await applyCallMusicCommand({
        chat: freshChat,
        command: command as SpotifyCommand | YouTubeCommand,
      });
    } else if (command.type === "haptic") {
      await applyCallHapticCommand({ metadata, command: command as HapticCommand });
    } else if (command.type === "influence") {
      const connectedId = freshChat.connectedChatId;
      const content = stripConversationPromptTimestamps((command as InfluenceCommand).content);
      if (connectedId && content) {
        await hostChatWrite("createChatInfluence")(
          input.chat.id,
          connectedId,
          content,
          input.anchorMessageId ?? undefined,
        );
        logger.info("[conversation-call] OOC influence queued for connected chat %s", connectedId);
      }
    } else if (command.type === "note") {
      const connectedId = freshChat.connectedChatId;
      const content = stripConversationPromptTimestamps((command as NoteCommand).content);
      if (connectedId && content) {
        await hostChatWrite("createChatNote")(input.chat.id, connectedId, content, input.anchorMessageId ?? undefined);
        logger.info("[conversation-call] Conversation note saved for connected chat %s", connectedId);
      }
    } else {
      logger.debug("[conversation-call] Call command %s parsed but has no call executor yet", command.type);
    }
  }
  return createdMessages;
}

async function persistCallAssistantTurns(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
  calls: CallsStorage;
  turns: ConversationCallTurn[];
}): Promise<{
  assistantMessages: ConversationCallMessage[];
  session: ConversationCallSession;
  turns: ConversationCallTurn[];
}> {
  const assistantMessages: ConversationCallMessage[] = [];
  const resolvedTurns: ConversationCallTurn[] = [];
  const responseSession: ConversationCallSession = input.session;
  const metadata = parseJsonRecord(input.chat.metadata);
  const allCharacterIds = readCharacterIds(input.chat.characterIds);
  const availableCharacterIds = getAvailableCallCharacterIds(metadata, allCharacterIds);
  const characters = await resolveCallCharacters(createCharactersStorage(input.app.db), availableCharacterIds, {
    metadata,
  });
  const ttsSettings = await readTTSSettings(input.app);
  let lastVisibleAssistantContent: string | null = null;
  for (const turn of input.turns) {
    const characterId = resolveTurnCharacterId(turn, characters);
    if (!characterId) continue;
    const character = characters.find((candidate) => candidate.id === characterId);
    const effectiveMode =
      turn.mode === "voice" && character && !characterCanSpeak(ttsSettings, character) ? "text" : turn.mode;
    const turnWithResolvedCharacter = { ...turn, mode: effectiveMode, characterId };
    // Each turn is saved only while the call is active (read in the same write): a call that ended meanwhile keeps
    // nothing more of the reply.
    if (effectiveMode === "command") {
      const command = normalizeBracketCommand(turn.content) ?? "[command]";
      const commandTurn = { ...turnWithResolvedCharacter, content: command, command };
      const commandMessage = await input.calls.createMessage(
        {
          callId: input.session.id,
          chatId: input.session.chatId,
          role: "system",
          characterId,
          participantKind: "character",
          kind: "command",
          content: command,
          extra: { turn: commandTurn },
        },
        { whileActive: true },
      );
      if (!commandMessage) break;
      resolvedTurns.push(turnWithResolvedCharacter);
      assistantMessages.push(commandMessage);
      const commandOutputMessages = await executeCallConversationCommand({
        app: input.app,
        chat: input.chat,
        session: input.session,
        calls: input.calls,
        commandText: command,
        characterId,
        anchorMessageId: commandMessage.id,
        sourceContent: lastVisibleAssistantContent,
      });
      assistantMessages.push(...commandOutputMessages);
      if (getBracketCommandName(command) === "end_call") {
        // The client finalizes the call after it has played any preceding voice turns.
        // Ending here would make the UI collapse before the character finishes speaking.
        break;
      }
      continue;
    }
    const assistantMessage = await input.calls.createMessage(
      {
        callId: input.session.id,
        chatId: input.session.chatId,
        role: "assistant",
        characterId,
        participantKind: "character",
        kind: effectiveMode === "voice" ? "speech" : "text",
        content: turn.content,
        extra: { turn: turnWithResolvedCharacter },
      },
      { whileActive: true },
    );
    if (!assistantMessage) break;
    resolvedTurns.push(turnWithResolvedCharacter);
    assistantMessages.push(assistantMessage);
    lastVisibleAssistantContent = assistantMessage.content;
  }
  return {
    assistantMessages,
    turns: resolvedTurns,
    session:
      responseSession.status === "ended"
        ? responseSession
        : ((await input.calls.getSession(input.session.id)) ?? input.session),
  };
}

async function summarizeCall(input: { app: CallsApp; chat: NonNullable<ChatRow>; session: ConversationCallSession }) {
  const calls = createConversationCallsStorage(input.app.db);
  const connections = createConnectionsStorage(input.app.db);
  const messages = await calls.listMessages(input.session.id);
  if (messages.length === 0) return "No substantial conversation occurred during the call.";
  const resolvedConnection = await resolveCallSummaryConnection(connections, input.chat, resolveBaseUrl);
  if (!resolvedConnection) {
    return messages
      .slice(-12)
      .map((message) => `${message.participantKind === "user" ? "User" : "Character"}: ${message.content}`)
      .join("\n");
  }
  const conn = resolvedConnection.connection;
  const provider = await createConversationCallProvider(connections, conn, "agents");
  const transcript = messages.map((message) => `${message.participantKind}:${message.content}`).join("\n");
  try {
    const result = await provider.chatComplete(
      [
        {
          role: "system",
          content:
            "Summarize this audio call for future chat context in 3-6 concise sentences. Keep concrete plans, emotional shifts, decisions, and notable events.",
        },
        { role: "user", content: transcript },
      ],
      buildCallSummaryCompletionOptions(conn.model),
    );
    logger.debug(
      "[conversation-call] Summarized call %s with connection %s source=%s",
      input.session.id,
      conn.id,
      resolvedConnection.source,
    );
    return (result.content ?? "").trim() || "Call ended. No summary was generated.";
  } catch (error) {
    logger.warn(error, "[conversation-call] Failed to summarize call %s", input.session.id);
    return "Call ended. Summary generation failed.";
  }
}

async function endConversationCallWithSummary(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
}) {
  if (input.session.status === "ended") return input.session;
  const calls = createConversationCallsStorage(input.app.db);
  const startedAt = getSessionStartedAt(input.session);
  const durationMs = Date.now() - startedAt;
  const ended = await calls.updateStatus(input.session.id, "ended");
  const duration = formatDuration(durationMs);
  await hostChatWrite("appendMessages")(input.session.chatId, [
    {
      role: "system",
      characterId: input.session.initiatorCharacterId,
      content: `Call ended after ${duration}`,
      extra: {
        displayText: null,
        isGenerated: true,
        tokenCount: null,
        generationInfo: null,
        conversationCallEvent: {
          callId: input.session.id,
          status: "ended",
          durationMs,
          summary: null,
        },
      },
    },
  ]);
  if (ended) {
    void finalizeConversationCallSummary({ app: input.app, chat: input.chat, session: ended }).catch((error) => {
      logger.warn(error, "[conversation-call] Background summary finalization failed for call %s", input.session.id);
    });
  }
  return ended;
}

async function finalizeConversationCallSummary(input: {
  app: CallsApp;
  chat: NonNullable<ChatRow>;
  session: ConversationCallSession;
}) {
  const calls = createConversationCallsStorage(input.app.db);
  const existing = await calls.getSession(input.session.id);
  if (!existing || existing.summary) return existing;
  const summary = await summarizeCall(input);
  await calls.updateSummary(input.session.id, summary);
  await hostChatWrite("appendMessages")(input.session.chatId, [
    {
      role: "system",
      characterId: null,
      content: `[Audio call summary: ${summary}]`,
      extra: {
        hiddenFromUser: true,
        displayText: null,
        isGenerated: true,
        tokenCount: null,
        generationInfo: null,
        conversationCallSummary: true,
        callId: input.session.id,
      },
    },
  ]);
  return calls.getSession(input.session.id);
}

async function readTTSSettings(app: CallsApp): Promise<Record<string, unknown>> {
  const storage = createAppSettingsStorage(app.db);
  const raw = await storage.get("tts");
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readCallGreeting(session: ConversationCallSession) {
  const greeting = session.metadata?.greeting;
  return typeof greeting === "string" ? greeting.trim() : "";
}

async function createInitialCallGreeting(input: {
  calls: CallsStorage;
  characters: ReturnType<typeof createCharactersStorage>;
  session: ConversationCallSession;
  ttsSettings: Record<string, unknown>;
}) {
  const greeting = readCallGreeting(input.session);
  if (!greeting || input.session.initiator !== "character" || !input.session.initiatorCharacterId) return null;
  const existingGreeting = (await input.calls.listMessages(input.session.id)).find(
    (message) => message.extra?.conversationCallInitialGreeting === true,
  );
  if (existingGreeting) return existingGreeting;

  const character = await input.characters.getById(input.session.initiatorCharacterId);
  if (!character) return null;
  const characterData = parseCharacterData(character);
  const speakerName = readName(characterData, "Character");
  const mode = characterCanSpeak(input.ttsSettings, { id: character.id, name: speakerName }) ? "voice" : "text";
  const turn: ConversationCallTurn = {
    speakerName,
    characterId: character.id,
    mode,
    content: greeting,
    tone: mode === "voice" ? "opening call greeting" : null,
  };

  return input.calls.createMessage({
    callId: input.session.id,
    chatId: input.session.chatId,
    role: "assistant",
    characterId: character.id,
    participantKind: "character",
    kind: mode === "voice" ? "speech" : "text",
    content: greeting,
    extra: {
      turn,
      conversationCallInitialGreeting: true,
      conversationCallInitialGreetingPlayed: false,
      conversationCallAutoplay: true,
    },
  });
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function noContent() {
  return new Response(null, { status: 204 });
}

/** The request body as the routes read it before: JSON parsed, other text as it is, nothing as undefined. */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A multipart upload's form, or the answer to send when it is too large or cannot be read. */
async function readUploadForm(request: Request, maxFileBytes: number): Promise<FormData | Response> {
  if (Number(request.headers.get("content-length") ?? 0) > maxFileBytes + UPLOAD_FORM_OVERHEAD_BYTES) {
    return json({ error: "The upload is too large." }, 413);
  }
  try {
    return await request.formData();
  } catch (error) {
    logger.warn(error, "[conversation-call] Could not read an upload");
    return json({ error: "Could not read the upload." }, 400);
  }
}

/** A route on the Engine's web contract (api.registerRoutes). A missing host member answers HTTP 501. */
function route(
  method: HostWebRoute["method"],
  path: string,
  handler: (request: Request, params: Record<string, string>) => Promise<Response>,
  bodyLimit?: number,
): HostWebRoute {
  return {
    method,
    path,
    ...(bodyLimit ? { bodyLimit } : {}),
    async handler(request, { params }) {
      try {
        return await handler(request, params);
      } catch (error) {
        if (isHostFeatureUnavailableError(error)) return json(hostFeatureErrorBody(error), 501);
        throw error;
      }
    },
  };
}

/**
 * A clip or sound file. `<video>` and `new Audio()` send neither the admin secret nor the CSRF header, so the route takes
 * the access of the Engine's own media files (Capability API 1.869; an older Engine keeps the admin check). It only reads.
 */
function mediaRoute(path: string, handler: (request: Request, params: Record<string, string>) => Promise<Response>) {
  return { ...route("GET", path, handler), media: true };
}

/** Calls' routes, registered under /api/conversation-calls with api.registerRoutes (Capability API 1.866). */
export function conversationCallsRoutes(
  db: DB,
  opts: { runtime?: { integrations?: { speech?: CallSpeechHost } } } = {},
): HostWebRoute[] {
  const app: CallsApp = { db };
  const chats = createChatsStorage(app.db);
  const calls = createConversationCallsStorage(app.db);
  const connections = createConnectionsStorage(app.db);
  const characters = createCharactersStorage(app.db);
  // Replies the model is writing, by call, so hanging up stops the model too.
  const activeReplies = new Map<string, Set<AbortController>>();

  /**
   * A reply's signal: the browser leaving (the request's signal) or the call ending aborts it. A browser that left
   * before this (while its line was saved or transcribed) has aborted the request already, so the signal starts
   * aborted. `release` when done.
   */
  function trackReply(sessionId: string, request: Request) {
    const controller = new AbortController();
    const replies = activeReplies.get(sessionId) ?? new Set<AbortController>();
    activeReplies.set(sessionId, replies.add(controller));
    const onAbort = () => controller.abort();
    request.signal.addEventListener("abort", onAbort, { once: true });
    if (request.signal.aborted) controller.abort();
    return {
      signal: controller.signal,
      abort: onAbort,
      release() {
        request.signal.removeEventListener("abort", onAbort);
        replies.delete(controller);
        if (replies.size === 0) activeReplies.delete(sessionId);
      },
    };
  }

  /**
   * Writes a call's reply, saves it and sends it back: as JSON, or, when the browser asks for text/event-stream, as
   * server-sent events while the model writes (the user's saved line, each turn's start, its text and its end, then
   * "done" with what JSON would have returned). Leaving the request or ending the call stops the model, and an ended
   * call saves nothing. A browser that already left gets no reply written.
   */
  async function answerCall(
    request: Request,
    input: Omit<Parameters<typeof createCallTurns>[0], "app" | "connections" | "onToken" | "signal">,
    userMessage: ConversationCallMessage | null,
  ): Promise<Response> {
    const tracked = trackReply(input.session.id, request);
    if (tracked.signal.aborted) {
      tracked.release();
      return noContent();
    }
    const writeReply = async (onToken?: (chunk: string) => void) => {
      const { turns } = await createCallTurns({
        ...input,
        app,
        connections,
        signal: tracked.signal,
        ...(onToken ? { onToken } : {}),
      });
      // A call ended or left while the model wrote saves and runs nothing.
      const current = tracked.signal.aborted ? null : await calls.getSession(input.session.id);
      const persisted =
        current?.status === "active"
          ? await persistCallAssistantTurns({ app, chat: input.chat, session: input.session, calls, turns })
          : { assistantMessages: [], turns: [], session: current ?? input.session };
      return {
        ...(userMessage ? { userMessage } : {}),
        assistantMessages: persisted.assistantMessages,
        turns: persisted.turns,
        session: persisted.session,
      };
    };
    if (!(request.headers.get("accept") ?? "").includes("text/event-stream")) {
      try {
        return json(await writeReply());
      } finally {
        tracked.release();
      }
    }

    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        let open = true;
        const write = (text: string) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            open = false;
          }
        };
        const send = (event: Record<string, unknown>) => write(`data: ${JSON.stringify(event)}\n\n`);
        const keepalive = setInterval(() => write(": keepalive\n\n"), 15_000);
        keepalive.unref?.();
        // The user's line shows while the characters answer.
        if (userMessage) send({ type: "user", message: userMessage });
        const parser = createCallTurnStreamParser(send);
        void writeReply((chunk) => parser.push(chunk))
          .then((response) => send({ type: "done", response }))
          .catch((error: unknown) => {
            if (tracked.signal.aborted) return;
            logger.warn(error, "[conversation-call] Streamed call reply failed");
            send({ type: "error", message: error instanceof Error ? error.message : "The call could not answer." });
          })
          .finally(() => {
            clearInterval(keepalive);
            tracked.release();
            if (!open) return;
            open = false;
            try {
              controller.close();
            } catch {
              // The browser has gone and the stream was cancelled.
            }
          });
      },
      // The browser went away: stop the model.
      cancel() {
        tracked.abort();
      },
    });
    return new Response(body, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  }

  return [
    route("GET", "/chat/:chatId/status", async (_request, params) => {
      const [activeCall, ringingCall] = await Promise.all([
        calls.getActiveForChat(params.chatId!),
        calls.getRingingForChat(params.chatId!),
      ]);
      return json({ activeCall, ringingCall });
    }),

    route("GET", "/character-videos/:characterId", async (_request, params) => {
      const character = await characters.getById(params.characterId!);
      if (!character) return json({ error: "Character not found" }, 404);
      const data = parseCharacterData(character);
      return json(
        await getConversationCallCharacterVideoManifest({
          characterId: character.id,
          characterName: readName(data, "Character"),
          avatarPath: character.avatarPath ?? null,
        }),
      );
    }),

    route("POST", "/character-videos/:characterId/generate", async (request, params) => {
      const character = await characters.getById(params.characterId!);
      if (!character) return json({ error: "Character not found" }, 404);
      const ttsSettings = await readTTSSettings(app);
      if (ttsSettings.callCharacterVideoEnabled !== true) {
        return json({ error: "Character video presence is not enabled for Conversation Calls." }, 403);
      }
      const data = parseCharacterData(character);
      const body = parseJsonRecord(await readBody(request));
      let videoConnection: Awaited<ReturnType<typeof resolveRequestedVideoGenerationConnection>>;
      let clipKinds: ConversationCallCharacterVideoClipKind[] | null = null;
      try {
        videoConnection = await resolveRequestedVideoGenerationConnection(connections, body);
        clipKinds = parseCallVideoClipKinds(body);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid call clip request." }, 400);
      }
      const videoSettings = normalizeVideoGenerationUserSettings(
        await createAppSettingsStorage(app.db).get(VIDEO_GENERATION_SETTINGS_KEY),
      );
      const fallback = await resolveVideoConnectionFallback(connections, videoConnection.id);
      return json(
        await startConversationCallCharacterVideoGeneration({
          characterId: character.id,
          characterName: readName(data, "Character"),
          avatarPath: character.avatarPath ?? null,
          clipKinds,
          connection: videoConnection,
          promptOverridesStorage: createPromptOverridesStorage(app.db),
          videoSettings,
          debugMode: body.debugMode === true,
          includeAvatarReference: body.includeAvatarReference !== false,
          fallback,
        }),
      );
    }),

    route("POST", "/character-videos/:characterId/custom/generate", async (request, params) => {
      const character = await characters.getById(params.characterId!);
      if (!character) return json({ error: "Character not found" }, 404);
      const ttsSettings = await readTTSSettings(app);
      if (ttsSettings.callCharacterVideoEnabled !== true) {
        return json({ error: "Character video presence is not enabled for Conversation Calls." }, 403);
      }
      const data = parseCharacterData(character);
      const body = parseJsonRecord(await readBody(request));
      const label = typeof body.label === "string" ? body.label.trim() : "";
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      if (!label || !prompt) {
        return json({ error: "Custom clips need a name and action." }, 400);
      }
      let videoConnection: Awaited<ReturnType<typeof resolveRequestedVideoGenerationConnection>>;
      try {
        videoConnection = await resolveRequestedVideoGenerationConnection(connections, body);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid call clip request." }, 400);
      }
      const videoSettings = normalizeVideoGenerationUserSettings(
        await createAppSettingsStorage(app.db).get(VIDEO_GENERATION_SETTINGS_KEY),
      );
      const fallback = await resolveVideoConnectionFallback(connections, videoConnection.id);
      return json(
        await startConversationCallCustomVideoClipGeneration({
          characterId: character.id,
          characterName: readName(data, "Character"),
          avatarPath: character.avatarPath ?? null,
          connection: videoConnection,
          promptOverridesStorage: createPromptOverridesStorage(app.db),
          videoSettings,
          label,
          prompt,
          debugMode: body.debugMode === true,
          includeAvatarReference: body.includeAvatarReference !== false,
          fallback,
        }),
      );
    }),

    route("GET", "/persona-videos/:personaId", async (_request, params) => {
      const persona = await characters.getPersona(params.personaId!);
      if (!persona) return json({ error: "Persona not found" }, 404);
      const personaName = typeof persona.name === "string" && persona.name.trim() ? persona.name.trim() : "Persona";
      return json(
        await getConversationCallCharacterVideoManifest({
          characterId: params.personaId!,
          characterName: personaName,
          avatarPath: persona.avatarPath ?? null,
        }),
      );
    }),

    route("POST", "/persona-videos/:personaId/generate", async (request, params) => {
      const persona = await characters.getPersona(params.personaId!);
      if (!persona) return json({ error: "Persona not found" }, 404);
      const ttsSettings = await readTTSSettings(app);
      if (ttsSettings.callCharacterVideoEnabled !== true) {
        return json({ error: "Character video presence is not enabled for Conversation Calls." }, 403);
      }
      const body = parseJsonRecord(await readBody(request));
      let videoConnection: Awaited<ReturnType<typeof resolveRequestedVideoGenerationConnection>>;
      let clipKinds: ConversationCallCharacterVideoClipKind[] | null = null;
      try {
        videoConnection = await resolveRequestedVideoGenerationConnection(connections, body);
        clipKinds = parseCallVideoClipKinds(body);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid call clip request." }, 400);
      }
      const videoSettings = normalizeVideoGenerationUserSettings(
        await createAppSettingsStorage(app.db).get(VIDEO_GENERATION_SETTINGS_KEY),
      );
      const fallback = await resolveVideoConnectionFallback(connections, videoConnection.id);
      const personaName = typeof persona.name === "string" && persona.name.trim() ? persona.name.trim() : "Persona";
      return json(
        await startConversationCallCharacterVideoGeneration({
          characterId: params.personaId!,
          characterName: personaName,
          avatarPath: persona.avatarPath ?? null,
          clipKinds,
          connection: videoConnection,
          promptOverridesStorage: createPromptOverridesStorage(app.db),
          videoSettings,
          debugMode: body.debugMode === true,
          includeAvatarReference: body.includeAvatarReference !== false,
          fallback,
        }),
      );
    }),

    route("POST", "/persona-videos/:personaId/custom/generate", async (request, params) => {
      const persona = await characters.getPersona(params.personaId!);
      if (!persona) return json({ error: "Persona not found" }, 404);
      const ttsSettings = await readTTSSettings(app);
      if (ttsSettings.callCharacterVideoEnabled !== true) {
        return json({ error: "Character video presence is not enabled for Conversation Calls." }, 403);
      }
      const body = parseJsonRecord(await readBody(request));
      const label = typeof body.label === "string" ? body.label.trim() : "";
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      if (!label || !prompt) {
        return json({ error: "Custom clips need a name and action." }, 400);
      }
      let videoConnection: Awaited<ReturnType<typeof resolveRequestedVideoGenerationConnection>>;
      try {
        videoConnection = await resolveRequestedVideoGenerationConnection(connections, body);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Invalid call clip request." }, 400);
      }
      const videoSettings = normalizeVideoGenerationUserSettings(
        await createAppSettingsStorage(app.db).get(VIDEO_GENERATION_SETTINGS_KEY),
      );
      const personaName = typeof persona.name === "string" && persona.name.trim() ? persona.name.trim() : "Persona";
      const fallback = await resolveVideoConnectionFallback(connections, videoConnection.id);
      return json(
        await startConversationCallCustomVideoClipGeneration({
          characterId: params.personaId!,
          characterName: personaName,
          avatarPath: persona.avatarPath ?? null,
          connection: videoConnection,
          promptOverridesStorage: createPromptOverridesStorage(app.db),
          videoSettings,
          label,
          prompt,
          debugMode: body.debugMode === true,
          includeAvatarReference: body.includeAvatarReference !== false,
          fallback,
        }),
      );
    }),

    // The clips stream from Calls' package folder with byte ranges, which Safari needs to play and seek video.
    mediaRoute("/character-videos/:characterId/file/:kind", async (request, params) => {
      const kind = params.kind as ConversationCallCharacterVideoClipKind;
      if (!CONVERSATION_CALL_CHARACTER_VIDEO_CLIP_KINDS.includes(kind)) {
        return json({ error: "Invalid call video clip kind" }, 400);
      }
      const file = await getConversationCallCharacterVideoFile(params.characterId!, kind);
      if (!file) return json({ error: "Call video clip not found" }, 404);
      return callFiles().serve(file, request, CALL_VIDEO_FILE);
    }),

    mediaRoute("/character-videos/:characterId/custom/:clipId/file", async (request, params) => {
      const file = await getConversationCallCustomVideoClipFile(params.characterId!, params.clipId!);
      if (!file) return json({ error: "Custom call video clip not found" }, 404);
      return callFiles().serve(file, request, CALL_VIDEO_FILE);
    }),

    route("POST", "/start", async (request) => {
      const input = startConversationCallSchema.parse(await readBody(request));
      const chat = await chats.getById(input.chatId);
      if (!chat) return json({ error: "Chat not found" }, 404);
      if (chat.mode !== "conversation") return json({ error: "Calls are only available in Conversation mode" }, 400);
      const meta = parseJsonRecord(chat.metadata);
      if (input.initiator !== "character" && meta.conversationCallsEnabled !== true)
        return json({ error: "Calls are not enabled for this conversation" }, 400);
      const ttsSettings = await readTTSSettings(app);
      if (ttsSettings.callAudioEnabled !== true) {
        return json({ error: "Conversation call audio is not enabled in Chat Settings" }, 400);
      }
      const commandToggles = parseJsonRecord(meta.conversationCommandToggles);
      if (input.initiator === "character" && (meta.characterCommands === false || commandToggles.call === false)) {
        return json({ error: "Characters cannot call in this conversation" }, 400);
      }
      const existingActive = await calls.getActiveForChat(chat.id);
      if (existingActive) return json(existingActive);
      const existingRinging = await calls.getRingingForChat(chat.id);
      if (existingRinging) return json(existingRinging);
      const session = await calls.createSession(input);
      if (!session) return json({ error: "Failed to create call" }, 500);
      const eventContent = session.status === "ringing" ? "Incoming call" : "Started an audio call";
      await hostChatWrite("appendMessages")(chat.id, [
        {
          role: "system",
          characterId: input.initiatorCharacterId ?? null,
          content: eventContent,
          extra: {
            displayText: null,
            isGenerated: true,
            tokenCount: null,
            generationInfo: null,
            conversationCallEvent: {
              callId: session.id,
              status: session.status,
              mode: session.mode,
              initiator: session.initiator,
              reason: input.metadata?.reason ?? null,
            },
          },
        },
      ]);
      return json(session);
    }),

    route("POST", "/:id/accept", async (_request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      if (session.status !== "ringing") return json(session);
      const activeSession = await calls.updateStatus(session.id, "active");
      if (activeSession) {
        await createInitialCallGreeting({
          calls,
          characters,
          session: activeSession,
          ttsSettings: await readTTSSettings(app),
        });
      }
      await hostChatWrite("appendMessages")(session.chatId, [
        {
          role: "system",
          characterId: session.initiatorCharacterId,
          content: "Started an audio call",
          extra: {
            displayText: null,
            isGenerated: true,
            tokenCount: null,
            generationInfo: null,
            conversationCallEvent: {
              callId: session.id,
              status: "active",
              mode: session.mode,
              initiator: session.initiator,
            },
          },
        },
      ]);
      return json(activeSession);
    }),

    route("POST", "/:id/decline", async (_request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      const updated = await calls.updateStatus(session.id, "declined");
      await hostChatWrite("appendMessages")(session.chatId, [
        {
          role: "system",
          characterId: session.initiatorCharacterId,
          content: "Call declined",
          extra: {
            displayText: null,
            isGenerated: true,
            tokenCount: null,
            generationInfo: null,
            conversationCallEvent: {
              callId: session.id,
              status: "declined",
              mode: session.mode,
              initiator: session.initiator,
            },
          },
        },
      ]);
      return json(updated);
    }),

    route("POST", "/:id/end", async (_request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      const chat = await chats.getById(session.chatId);
      if (!chat) return json({ error: "Chat not found" }, 404);
      for (const controller of activeReplies.get(session.id) ?? []) controller.abort();
      return json(await endConversationCallWithSummary({ app, chat, session }));
    }),

    route("GET", "/:id/messages", async (_request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      return json(await calls.listMessages(session.id));
    }),

    route("PATCH", "/:id/messages/:messageId/extra", async (request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      const message = await calls.getMessage(params.messageId!);
      if (!message || message.callId !== session.id) {
        return json({ error: "Call message not found" }, 404);
      }
      const updated = await calls.updateMessageExtra(
        message.id,
        sanitizeCallMessageExtraPatch(await readBody(request)),
      );
      if (!updated) return json({ error: "Call message not found" }, 404);
      return json(updated);
    }),

    route("POST", "/:id/interruption", async (request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      if (session.status !== "active") return json({ error: "Call is not active" }, 400);
      const input = conversationCallInterruptionSchema.parse((await readBody(request)) ?? {});
      const spokenText = input.spokenText.trim();
      const speakerName = input.speakerName?.trim() || "the character";
      const content = [
        "[User interrupted when you were speaking this.]",
        spokenText ? `${speakerName} was saying: ${spokenText}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const message = await calls.createMessage({
        callId: session.id,
        chatId: session.chatId,
        role: "system",
        characterId: input.characterId ?? null,
        participantKind: "character",
        kind: "system",
        content,
        extra: {
          hiddenFromUser: true,
          conversationCallInterruption: true,
          speakerName,
          spokenText,
        },
      });
      if (!message) return json({ error: "Failed to save interruption marker" }, 500);
      return json(message);
    }),

    route("POST", "/:id/messages", async (request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      if (session.status !== "active") return json({ error: "Call is not active" }, 400);
      const input = sendConversationCallMessageSchema.parse(await readBody(request)) as {
        content: string;
        inputMode: "typed" | "speech";
        debugMode: boolean;
        musicPlayerEnabled?: boolean;
        musicPlayerSource?: "spotify" | "youtube" | "custom";
      };
      const chat = await chats.getById(session.chatId);
      if (!chat) return json({ error: "Chat not found" }, 404);
      const userMessage = await calls.createMessage({
        callId: session.id,
        chatId: session.chatId,
        role: "user",
        participantKind: "user",
        kind: input.inputMode === "speech" ? "speech" : "text",
        content: input.content,
      });
      if (!userMessage) return json({ error: "Failed to save call message" }, 500);

      return answerCall(
        request,
        {
          chat,
          session,
          userText: input.content,
          userInputKind: input.inputMode === "speech" ? "speech" : "text",
          latestCallMessageId: userMessage.id,
          debugMode: input.debugMode,
          musicPlayerEnabled: input.musicPlayerEnabled,
          musicPlayerSource: input.musicPlayerSource,
        },
        userMessage,
      );
    }),

    route("POST", "/:id/idle", async (request, params) => {
      const session = await calls.getSession(params.id!);
      if (!session) return json({ error: "Call not found" }, 404);
      if (session.status !== "active") return json({ error: "Call is not active" }, 400);
      const input = conversationCallIdleSchema.parse((await readBody(request)) ?? {}) as {
        quietMs: number;
        debugMode: boolean;
        musicPlayerEnabled?: boolean;
        musicPlayerSource?: "spotify" | "youtube" | "custom";
      };
      const chat = await chats.getById(session.chatId);
      if (!chat) return json({ error: "Chat not found" }, 404);
      const userText = [
        `[Call silence check: The user has not spoken or typed for ${formatQuietDuration(input.quietMs)}.`,
        "This is not a user message. If the user recently said they were going brb, away, busy, sleeping, or intentionally quiet, return an empty turns array and wait patiently.",
        "Otherwise, generate at most one brief, gentle check-in asking if they are still there or all right.]",
      ].join(" ");
      return answerCall(
        request,
        {
          chat,
          session,
          userText,
          userInputKind: "system",
          debugMode: input.debugMode,
          musicPlayerEnabled: input.musicPlayerEnabled,
          musicPlayerSource: input.musicPlayerSource,
        },
        null,
      );
    }),

    route(
      "POST",
      "/:id/media",
      async (request, params) => {
        const session = await calls.getSession(params.id!);
        if (!session) return json({ error: "Call not found" }, 404);
        if (session.status !== "active") return json({ error: "Call is not active" }, 400);
        const chat = await chats.getById(session.chatId);
        if (!chat) return json({ error: "Chat not found" }, 404);
        const ttsSettings = await readTTSSettings(app);
        if (ttsSettings.callAudioEnabled !== true) {
          return json({ error: "Conversation call audio is not enabled in Chat Settings" }, 400);
        }
        // The whole form is read before any field is used: the client sends transcriptionMode after the file.
        const form = await readUploadForm(request, MAX_AUDIO_UPLOAD_BYTES);
        if (form instanceof Response) return form;
        const data = await readCallUpload(form);
        if (!data) return json({ error: "No media uploaded" }, 400);
        if (data.buffer.byteLength > MAX_AUDIO_UPLOAD_BYTES) return json({ error: "The upload is too large." }, 413);
        const { buffer, fields } = data;
        const requestDebug = fields?.debugMode?.value === "true";
        const requestMusicPlayerEnabled =
          fields?.musicPlayerEnabled?.value === "true"
            ? true
            : fields?.musicPlayerEnabled?.value === "false"
              ? false
              : undefined;
        const requestMusicPlayerSource =
          fields?.musicPlayerSource?.value === "spotify" ||
          fields?.musicPlayerSource?.value === "youtube" ||
          fields?.musicPlayerSource?.value === "custom"
            ? fields.musicPlayerSource.value
            : undefined;
        const requestedKind =
          fields?.kind?.value === "video" || fields?.kind?.value === "audio" ? fields.kind.value : null;
        const mimeType = data.mimetype || (requestedKind === "video" ? "video/webm" : "audio/webm");
        const kind = requestedKind ?? mediaKindFromMime(mimeType, data.filename || "");
        if (!kind) return json({ error: "Unsupported call media type" }, 400);
        if (kind === "video" && ttsSettings.callVideoInputEnabled !== true) {
          return json({ error: "Video input is disabled in Chat Settings" }, 400);
        }

        const nativePreferred =
          fields?.nativePreferred?.value === "true" &&
          (typeof ttsSettings.callAudioInputMode !== "string" ||
            ttsSettings.callAudioInputMode === "auto" ||
            ttsSettings.callAudioInputMode === "transcribe");
        const localWhisperRequested =
          fields?.transcriptionMode?.value === "local_whisper" &&
          (ttsSettings.callAudioInputMode === "local_whisper" || ttsSettings.callAudioInputMode === "transcribe");

        if (localWhisperRequested) {
          if (kind !== "audio") {
            return json({ error: "Local Whisper transcription only accepts audio input" }, 400);
          }
          let transcription: CallTranscription;
          try {
            const speech = opts.runtime?.integrations?.speech;
            transcription = await transcribeCallAudio(buffer, {
              speech,
              // Stop a speech-to-text server request when the browser goes away.
              signal: request.signal,
              // The Engine's Local Whisper (capability API 1.341); never a second copy in the package.
              localWhisper: (wav) =>
                requireHostMember("Local Whisper in calls", speech?.transcribeLocal).call(speech, wav),
              onSpeechServerError: (error) =>
                logger.warn(error, "[conversation-call] Speech-to-text server failed; trying Local Whisper"),
            });
          } catch (error) {
            if (isHostFeatureUnavailableError(error)) return json(hostFeatureErrorBody(error), 501);
            logger.warn(error, "[conversation-call] Call transcription failed");
            return json({ error: error instanceof Error ? error.message : "Local Whisper transcription failed" }, 400);
          }
          const { transcript, speechServer } = transcription;
          const transcriber = speechServer ? "The speech-to-text server" : "Local Whisper";
          if (!transcript) {
            return json({ error: `${transcriber} did not return a transcript` }, 400);
          }
          if (isBlankAudioTranscript(transcript)) {
            return json({ error: `${transcriber} did not detect speech.` }, 400);
          }
          // A slow server can answer after hang-up: an ended call gets no message and no reply.
          if ((await calls.getSession(session.id))?.status !== "active") {
            return json({ error: "Call is not active" }, 400);
          }
          const userMessage = await calls.createMessage({
            callId: session.id,
            chatId: session.chatId,
            role: "user",
            participantKind: "user",
            kind: "speech",
            content: transcript,
            // localWhisper keeps meaning "Local Whisper wrote this"; speechServer marks the Engine's server.
            extra: {
              ...(speechServer ? { speechServer: true } : { localWhisper: true }),
              mimeType,
            },
          });
          if (!userMessage) return json({ error: "Failed to save call message" }, 500);

          return answerCall(
            request,
            {
              chat,
              session,
              userText: transcript,
              userInputKind: "speech",
              latestCallMessageId: userMessage.id,
              debugMode: requestDebug,
              musicPlayerEnabled: requestMusicPlayerEnabled,
              musicPlayerSource: requestMusicPlayerSource,
            },
            userMessage,
          );
        }

        // The Model that answers the call decides whether it can hear the media.
        const conn = (await resolveCallConnection(connections, chat))?.connection ?? null;
        const canSendNative =
          nativePreferred &&
          conn &&
          canSendNativeCallMedia({
            provider: conn.provider,
            model: conn.model,
            kind,
            mimeType,
            filename: data.filename || "",
            byteLength: buffer.byteLength,
          });

        if (canSendNative && conn) {
          const content = nativeMediaContentLabel(kind, mimeType);
          const nativeMedia: ChatMediaAttachment[] = [
            {
              kind,
              data: dataUrlFromBuffer(buffer, mimeType),
              mimeType,
              filename: data.filename || (kind === "video" ? "call-video.webm" : "call-audio.webm"),
            },
          ];
          // Hanging up or leaving stops this reply as it stops a streamed one.
          const tracked = trackReply(session.id, request);
          try {
            if (tracked.signal.aborted) return noContent();
            const { turns } = await createCallTurns({
              app,
              chat,
              session,
              connections,
              userText: content,
              userInputKind: "speech",
              nativeMedia,
              debugMode: requestDebug,
              musicPlayerEnabled: requestMusicPlayerEnabled,
              musicPlayerSource: requestMusicPlayerSource,
              signal: tracked.signal,
            });
            // A call ended or left while the model wrote saves nothing.
            if (tracked.signal.aborted) return json({ error: "Call is not active" }, 400);
            const userMessage = await calls.createMessage({
              callId: session.id,
              chatId: session.chatId,
              role: "user",
              participantKind: "user",
              kind: "speech",
              content,
              extra: {
                providerNativeMedia: true,
                mediaKind: kind,
                mimeType,
                provider: conn.provider,
                model: conn.model,
              },
            });
            if (!userMessage) return json({ error: "Failed to save call message" }, 500);
            const persisted = await persistCallAssistantTurns({ app, chat, session, calls, turns });
            return json({
              userMessage,
              assistantMessages: persisted.assistantMessages,
              turns: persisted.turns,
              session: persisted.session,
            });
          } catch (error) {
            logger.warn(error, "[conversation-call] Native media dispatch failed; falling back when possible");
            if (kind === "video") {
              return json({ error: "Selected model could not process native video input" }, 502);
            }
          } finally {
            tracked.release();
          }
        }

        if (kind !== "audio") {
          return json({ error: "Selected provider/model cannot receive native video input" }, 400);
        }

        return json(
          {
            error:
              ttsSettings.callAudioInputMode === "transcribe"
                ? "This browser could not transcribe speech directly. Download Local Whisper from Connections, choose provider-native audio/video, or use manual system dictation."
                : "Selected provider/model cannot receive provider-native audio input. Choose another audio input mode.",
          },
          400,
        );
      },
      MAX_AUDIO_UPLOAD_BYTES + UPLOAD_FORM_OVERHEAD_BYTES,
    ),

    route("GET", "/soundboard", async () => json(await calls.listSounds())),

    route(
      "POST",
      "/soundboard/upload",
      async (request) => {
        const form = await readUploadForm(request, MAX_SOUND_BYTES);
        if (form instanceof Response) return form;
        const data = await readCallUpload(form);
        if (!data) return json({ error: "No file uploaded" }, 400);
        if (data.buffer.byteLength > MAX_SOUND_BYTES) return json({ error: "The sound file is too large." }, 413);
        const ext = extname(data.filename).toLowerCase();
        if (!ALLOWED_SOUND_EXTS.has(ext)) return json({ error: `Unsupported sound file type: ${ext}` }, 400);
        const filePath = `sounds/${newId()}${ext}`;
        await callFiles().write(filePath, data.buffer);
        const name = (data.fields.name?.value ?? basename(data.filename, ext)).trim().slice(0, 80) || "Sound";
        return json(await calls.createSound({ name, filePath, mimeType: data.mimetype || "audio/mpeg" }));
      },
      MAX_SOUND_BYTES + UPLOAD_FORM_OVERHEAD_BYTES,
    ),

    mediaRoute("/soundboard/:id/file", async (request, params) => {
      const sound = await calls.getSound(params.id!);
      if (!sound || !sound.filePath) return json({ error: "Sound not found" }, 404);
      const file = soundStorePath(sound.filePath);
      if (!file || (await callFiles().stat(file))?.kind !== "file") return json({ error: "Sound file missing" }, 404);
      return callFiles().serve(file, request, { contentType: sound.mimeType });
    }),

    route("DELETE", "/soundboard/:id", async (_request, params) => {
      const sound = await calls.deleteSound(params.id!);
      if (!sound) return json({ error: "Sound not found" }, 404);
      // Only the package folder's copy goes: a sound saved before 1.4.0 keeps its file in conversation-call-sounds.
      const file = !sound.builtIn && sound.filePath ? soundStorePath(sound.filePath) : null;
      if (file) await callFiles().remove(file);
      return noContent();
    }),
  ];
}
