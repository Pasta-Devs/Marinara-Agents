import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type LtmImportSourceNotesRequest,
  type LtmImportSourceNotesResponse,
  type LtmSourceDetailsRequest,
  type LtmSourceDetailsResponse,
  type LtmInteropPreviewRequest,
  type LtmInteropPreviewFreshness,
  type LtmInteropPreviewOutdated,
  type LtmInteropPreviewResponse,
  type LtmLorebookPreviewRequest,
  type LtmLorebookPreviewResponse,
  type LtmMode,
  type LtmNote,
  type LtmScope,
  type LtmSourceProvenance,
  type LtmStoryTime,
  type LtmStoryTimePoint,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmScopeChatIds,
  getLtmScopeGroupIds,
  getLtmScopePersonaIds,
  isGlobalLtmScope,
  normalizeLtmScope,
  withMergedLtmScopeLinks,
} from "../../../../../shared/src/features/agents/long-term-memory/scope.js";
import {
  ltmModeForChatMode,
  normalizeLtmChatCharacterIds,
  resolveChatLtmScope,
  resolveChatLtmWriteScope,
  getLtmChatDisplayName,
  isLtmSourceSharedWithChat,
  ltmSourceLastMessageNumber,
  ltmSourceMessageRange,
  parseLtmChatMetadata,
  sharedLtmMessageCounts,
} from "../identity/chat-scope.js";
import { DEFAULT_LTM_IMPORTED_SOURCE_MODE } from "../../../../../shared/src/features/agents/long-term-memory/constants.js";
import { resolveLtmChatMemories } from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import { nowIso } from "../ltm-utils.js";
import {
  getPackagePersistence,
  getPackageResources,
  logger,
  resolvePackageLanguageModel,
  type PackageGameState,
} from "../package-runtime.js";
import { processLongTermMemorySourceBatch, type ImportedSourceItem } from "../extraction/source-processing.js";
import { getLtmExtractionConfig } from "../extraction/extraction-config.js";
import {
  extractionFingerprintForLtmSourceMaterial,
  extractionFingerprintForLtmSourceNote,
  extractionFingerprintsMatchSourceText,
  isLtmSourceExtractionFingerprintCurrent,
  textHashForLtmSourceMaterial,
} from "../extraction/source-hash.js";
import { inferSourceProvenance, sourceNoteIdForProvenance } from "./source-identity.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { mergeStoryTime } from "../persistence/story-time.js";
import { LongTermMemoryDraftStore } from "../drafts/draft-store.js";
import {
  ltmSetMessagesHiddenFromAI,
  readLtmHiddenMessages,
  writeLtmHiddenMessages,
  type LtmHiddenMessages,
} from "../persistence/hidden-messages.js";
import { readLtmHiddenSources } from "../persistence/hidden-sources.js";
import { outsideLtmVaultLock, withLtmVaultLock } from "../persistence/vault-lock.js";
import { getLtmGlobalSettings } from "../settings.js";
import { LtmServiceError } from "../service-error.js";

// How much of the previous chat piece the next one sees as context.
const CHAT_PIECE_TAIL_CHARS = 3_000;
// Chat Messages piece size per Chat import detail choice. A chat keeps the size its pieces were first imported with.
const CHAT_PIECE_CHARS = { standard: 24_000, detailed: 12_000 } as const;
const CHAT_PIECE_SIZE_EVIDENCE = "piece_size:";

type Candidate = {
  sourceId: string;
  previewOrder?: string;
  // Chats whose history holds this chat_transcript piece, set when identical branch pieces merge.
  branchChatIds?: string[];
  // The ids of a merged row's copies that "Hide from list" took off the list; Show in list shows them all again.
  hiddenSourceIds?: string[];
  title: string;
  // Chat Messages pieces and numbered chat summaries; the title string stays the source note title.
  messageRange?: { chatName: string; first: number; last: number };
  // Chat Messages pieces only: the ids of the messages the piece reads, and the runs of message numbers they hold.
  messageIds?: string[];
  ranges?: Array<[number, number]>;
  splitMessage?: true;
  // A Chat Messages piece of messages the user hid from the AI by hand: the preview leaves it out, and the Hidden
  // messages dialog lists those messages instead.
  hiddenFromAI?: true;
  // Chat Messages pieces and numbered chat summaries: the chat and its messages, for the story date at import. A
  // summary reads the messages only if it is imported, so it carries a loader.
  storyTimeChat?: { chat: StoryTimeChat; messages: TranscriptMessage[] | (() => Promise<TranscriptMessage[]>) };
  // Chat summaries: the entry the story date comes from.
  summaryEntry?: ReturnType<typeof summaries>[number];
  // Chat Summaries without a numbered range: the label is the range text from the title.
  summaryRange?: { chatName: string; label: string };
  sourceText: string;
  sourceNoteId: string;
  legacySourceNoteIds: string[];
  sourceTag: string;
  importTags: string[];
  evidence: string[];
  provenance: LtmSourceProvenance;
  scope: LtmScope;
  modes: LtmMode[];
  extractionMode: LtmMode;
  mutationCount: number;
  summary: string;
  deterministicSourceText?: string;
  // The chat piece before this one, so its extraction can start from where that one ended.
  previousPiece?: { sourceNoteId: string; tail: string };
  lorebookEntryId?: string;
  lorebookEntryName?: string;
};
type Lorebook = {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  scope: LtmScope;
  candidates: Candidate[];
};

export const PROFESSOR_MARI_CHARACTER_ID = "__professor_mari__";
function object(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string")
    try {
      return object(JSON.parse(value));
    } catch {}
  return {};
}
function throwIfAborted(signal: AbortSignal) {
  if (!signal.aborted) return;
  const error = new Error("Long-term memory import was cancelled.");
  error.name = "AbortError";
  throw error;
}
function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function hash(value: string, length = 10) {
  return createHash("sha256").update(value).digest("hex").slice(0, length);
}
function identifier(value: string, fallback: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/_+/g, "_")
      .slice(0, 72) || fallback
  );
}
function stringArray(value: unknown) {
  if (Array.isArray(value))
    return value.filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
  if (typeof value === "string")
    try {
      return stringArray(JSON.parse(value));
    } catch {
      return value.trim() ? [value.trim()] : [];
    }
  return [];
}
function compact(data: Record<string, unknown>, comment = "") {
  const extensions = object(data.extensions),
    greetings = stringArray(data.alternate_greetings).join("\n\n");
  return [
    ["Description", data.description],
    ["Personality", data.personality],
    ["Scenario", data.scenario],
    ["First message", data.first_mes],
    ["Example messages", data.mes_example],
    ["Creator notes", data.creator_notes],
    ["System prompt", data.system_prompt],
    ["Post-history instructions", data.post_history_instructions],
    ["Alternate greetings", greetings],
    ["Backstory", extensions.backstory ?? data.backstory],
    ["Appearance", extensions.appearance ?? data.appearance],
    ["Library note", comment],
  ]
    .flatMap(([label, value]) => (text(value) ? [`${label}:\n${text(value)}`] : []))
    .join("\n\n");
}
function chunks(value: string, cap = 24_000) {
  const result: string[] = [];
  let remaining = value.trim();
  while (remaining.length > cap) {
    const window = remaining.slice(0, cap + 1),
      boundary = Math.max(
        window.lastIndexOf("\n\n"),
        window.lastIndexOf("\n"),
        window.lastIndexOf(". "),
        window.lastIndexOf(" "),
      ),
      end = boundary > cap / 2 ? boundary : cap;
    result.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trim();
  }
  if (remaining) result.push(remaining);
  return result;
}
type TranscriptMessage = Awaited<ReturnType<ReturnType<typeof getPackagePersistence>["listMessages"]>>[number];
// The user hid it from the AI themselves, not a summary, a branch or this package.
function hiddenByHand(extra: unknown) {
  const value = object(extra);
  return value.hiddenFromAI === true && value.visibilityManual === true;
}
// Each message's name in a piece, from the characters of these chats.
async function transcriptSpeaker(chats: Array<{ characterIds: unknown }>) {
  const ids = [...new Set(chats.flatMap((chat) => normalizeLtmChatCharacterIds(chat.characterIds)))],
    names = new Map(
      (ids.length ? await getPackageResources().listCharacters(ids) : []).map((row) => [
        row.id,
        text(object(row.data).name),
      ]),
    );
  return (message: TranscriptMessage) =>
    message.role === "user"
      ? text(object(object(message.extra).personaSnapshot).name) || "User"
      : message.role === "assistant"
        ? names.get(message.characterId ?? "") || "Assistant"
        : message.role === "narrator"
          ? "Narrator"
          : "System";
}
// A message's text as a piece holds it. One longer than the piece size is cut into parts.
function transcriptLine(message: TranscriptMessage, speaker: (message: TranscriptMessage) => string) {
  return `${speaker(message)}: ${text(message.content)}`;
}
type TranscriptPiece = {
  entryId: string;
  first: number;
  last: number;
  /** The runs of message numbers the piece holds, first to last. */
  ranges: Array<[number, number]>;
  content: string;
  messageIds: string[];
  /** One part of a message too long for a piece. The parts share its number. */
  split?: true;
};
// Names only the message numbers the piece holds. A list too long for a title ends at a whole range, never inside a number.
export function pieceTitle(
  chatName: string,
  { first, last, ranges }: Pick<TranscriptPiece, "first" | "last" | "ranges">,
) {
  const held = ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(", "),
    title = `${chatName}, ${first === last ? "message" : "messages"} ${held}`;
  // One range keeps the plain cut it always had, so a saved title does not change.
  if (title.length <= 240 || ranges.length === 1) return title.slice(0, 240);
  const cut = title.slice(0, 238),
    end = cut.lastIndexOf(", ");
  if (end > chatName.length) return `${cut.slice(0, end)}, …`;
  const space = title.lastIndexOf(" ", 240);
  return title.slice(0, space > chatName.length ? space : 240);
}
// A piece is named by its first message, so new messages only grow or follow the last piece and earlier pieces keep
// their ids and text. Numbers count every message, hidden ones too, so they match the chat's message numbers. Memories
// reach every character, so like the Engine's own memory this reads the public content, never agentContent with its
// whispers. A message hidden from the AI is read like a visible one, whoever hid it, so the summarised start of a chat
// and a branch's copies of it are offered. One the user hid by hand (visibilityManual) stays out of those pieces and
// goes into its own, named "hidden:" plus its first message and marked hidden, so the preview leaves it out and only the
// Hidden messages dialog lists it. A hidden piece holds one unbroken run: a readable message between two hand-hidden ones ends it, and runs
// are never merged. Messages hidden from only some characters, and command-only ones, are skipped, and so are the hidden
// messages in `foreign`: a branch's copies that its parent's imported piece hid, which stay that piece's. isStart names
// the first messages of pieces already imported: each starts its piece again, so an edit or deletion before it can't
// re-cut and orphan it. One now skipped still names the piece its next readable message starts.
export function transcriptPieces(
  messages: TranscriptMessage[],
  speaker: (message: TranscriptMessage) => string,
  isStart: (messageId: string) => boolean = () => false,
  cap: number = CHAT_PIECE_CHARS.standard,
  foreign: ReadonlySet<string> = new Set(),
) {
  const pieces: Array<TranscriptPiece & { hidden?: true }> = [];
  for (const hidden of [false, true]) {
    const prefix = hidden ? "hidden:" : "";
    let current: TranscriptPiece | undefined, start: string | undefined;
    const push = (piece: TranscriptPiece) => pieces.push(hidden ? { ...piece, hidden } : piece);
    for (const [index, message] of messages.entries()) {
      if (isStart(`${prefix}${message.id}`)) {
        if (current) push(current);
        current = undefined;
        start = message.id;
      }
      const extra = object(message.extra);
      if (extra.commandOnly === true || (extra.hiddenFromAI === true && foreign.has(message.id))) continue;
      if (Array.isArray(extra.hiddenFromAICharacterIds) && extra.hiddenFromAICharacterIds.length) continue;
      const body = text(message.content);
      if ((extra.hiddenFromAI === true && extra.visibilityManual === true) !== hidden) {
        // A readable message between two hand-hidden ones ends the hidden run, so a hidden piece never jumps over it.
        if (hidden && body && current) {
          push(current);
          current = undefined;
        }
        continue;
      }
      if (!body) continue;
      const number = index + 1,
        line = transcriptLine(message, speaker);
      if (!start && current && current.content.length + 2 + line.length <= cap) {
        current.content += `\n\n${line}`;
        const run = current.ranges.at(-1)!;
        if (run[1] === number - 1) run[1] = number;
        else current.ranges.push([number, number]);
        current.last = number;
        current.messageIds.push(message.id);
        continue;
      }
      if (current) push(current);
      current = undefined;
      const entryId = `${prefix}${start ?? message.id}`;
      start = undefined;
      if (line.length <= cap)
        current = {
          entryId,
          first: number,
          last: number,
          ranges: [[number, number]],
          content: line,
          messageIds: [message.id],
        };
      else
        for (const [part, content] of chunks(line, cap).entries())
          push({
            entryId: part ? `${entryId}:part:${part + 1}` : entryId,
            first: number,
            last: number,
            ranges: [[number, number]],
            content,
            messageIds: [message.id],
            split: true,
          });
    }
    if (current) push(current);
  }
  return pieces;
}

type StoryTimeChat = { id: string; mode: string; metadata: unknown };
/** What the Engine saved about time in one chat, read once per chat for stampPieceStoryTime. */
export type LtmChatStoryTimeSources = {
  mode: LtmMode;
  // The chat's messages in order, the newest last.
  messages: readonly TranscriptMessage[];
  // World State snapshots in message order; without listGameStates, only the newest one.
  gameStates: readonly PackageGameState[];
  // The Game mode clock, which stands at the chat's newest message.
  gameTime?: { day: number; hour: number; minute: number };
};

export async function loadChatStoryTimeSources(
  chat: StoryTimeChat,
  messages: readonly TranscriptMessage[],
): Promise<LtmChatStoryTimeSources> {
  const mode = ltmModeForChatMode(chat.mode);
  if (mode === "conversation") return { mode, messages, gameStates: [] };
  let rows: unknown = [];
  try {
    const persistence = getPackagePersistence();
    rows = persistence.listGameStates
      ? await persistence.listGameStates(chat.id)
      : [await persistence.getGameState?.(chat.id)];
  } catch (error) {
    // A story date is extra: the piece still imports, undated.
    logger.warn("[ltm] Could not read the World State of chat %s: %s", chat.id, String(error));
  }
  // A snapshot counts only for the swipe its message shows now (the newest one can belong to a swiped-away reply),
  // and a malformed row is skipped rather than failing the piece's write.
  const activeSwipes = new Map(messages.map((message) => [message.id, message.activeSwipeIndex])),
    gameStates = (Array.isArray(rows) ? rows : []).filter((row): row is PackageGameState => {
      const { messageId, swipeIndex, date, time } = object(row);
      return (
        typeof messageId === "string" &&
        activeSwipes.get(messageId) === swipeIndex &&
        [date, time].every((value) => value === null || typeof value === "string")
      );
    });
  const clock = object(parseLtmChatMetadata(chat.metadata).gameTime),
    { day, hour, minute } = clock,
    whole = (value: unknown, min: number, max: number): value is number =>
      Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
  return {
    mode,
    messages,
    gameStates,
    ...(mode === "game" && whole(day, 0, 1_000_000) && whole(hour, 0, 23) && whole(minute, 0, 59)
      ? { gameTime: { day, hour, minute } }
      : {}),
  };
}

const pad2 = (value: number) => String(value).padStart(2, "0");
function storyTimeText(value: string | null | undefined, max: number) {
  const clean = value?.replace(/\s+/gu, " ").trim().slice(0, max).trimEnd();
  return clean || undefined;
}
function storyTimePoint(
  date: string | null | undefined,
  time: string | null | undefined,
): LtmStoryTimePoint | undefined {
  const point = { date: storyTimeText(date, 120), time: storyTimeText(time, 80) };
  return point.date || point.time
    ? { ...(point.date ? { date: point.date } : {}), ...(point.time ? { time: point.time } : {}) }
    : undefined;
}
// ponytail: real dates use the server's clock zone, which is the user's own on a local install. Upgrade path: the
// user's zone from the client.
function realTimePoint(createdAt: string) {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return undefined;
  return {
    date: `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`,
    time: `${pad2(at.getHours())}:${pad2(at.getMinutes())}`,
  };
}

/**
 * A chat piece's story date from what the Engine saved for the piece's own messages, with no model call. Conversation:
 * the real date of its first message (and of its last when the day differs). Roleplay and Game: the first and last
 * World State date or time saved on its messages. Game without those: the game clock, only for the piece holding the
 * chat's newest message, since the clock stands there. Otherwise undefined: a piece is never dated from another one.
 */
export function stampPieceStoryTime(
  piece: { messageIds: readonly string[]; sourceText: string },
  sources: LtmChatStoryTimeSources,
): LtmStoryTime | undefined {
  const ids = new Set(piece.messageIds),
    sourceHash = textHashForLtmSourceMaterial({ sourceText: piece.sourceText }),
    dated = (
      points: LtmStoryTimePoint[],
      origin: LtmStoryTime["origin"],
      sameEnd: (end: LtmStoryTimePoint) => boolean,
    ) => {
      const start = points[0],
        end = points.at(-1);
      return start && end ? { start, ...(sameEnd(end) ? {} : { end }), origin, sourceHash } : undefined;
    };
  if (sources.mode === "conversation") {
    const points = sources.messages.flatMap((message) =>
      ids.has(message.id) ? (realTimePoint(message.createdAt) ?? []) : [],
    );
    return dated(points, "message_time", (end) => end.date === points[0]?.date);
  }
  const points = sources.gameStates.flatMap((row) =>
    ids.has(row.messageId) ? (storyTimePoint(row.date, row.time) ?? []) : [],
  );
  if (points.length) return dated(points, "world_state", (end) => isDeepStrictEqual(end, points[0]));
  const newest = sources.messages.at(-1),
    clock = sources.gameTime;
  if (!clock || !newest || !ids.has(newest.id)) return undefined;
  return {
    start: { date: `Day ${clock.day}`, time: `${pad2(clock.hour)}:${pad2(clock.minute)}` },
    origin: "game_clock",
    sourceHash,
  };
}
function boundedId(value: string, prefix: string) {
  return value.length <= 120 ? value : `${prefix}_${hash(value, 32)}`;
}
function isoDay(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function conversationDate(value: string) {
  const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/u);
  if (!match) return null;
  const [, day, month, year] = match,
    date = new Date(Number(year), Number(month) - 1, Number(day));
  return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)
    ? date
    : null;
}
/** A Conversation day summary's own day; a week summary's seven days, from the Monday its key names. */
function conversationSummaryStoryTime(
  entry: { id: string; range: string },
  sourceText: string,
): LtmStoryTime | undefined {
  const first = conversationDate(entry.range);
  if (!first) return undefined;
  const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 6);
  return {
    start: { date: isoDay(first) },
    ...(entry.id.startsWith("week:") ? { end: { date: isoDay(last) } } : {}),
    origin: "message_time",
    sourceHash: textHashForLtmSourceMaterial({ sourceText }),
  };
}
function conversationSummaryEntries(raw: unknown, kind: "day" | "week") {
  return Object.entries(object(raw))
    .flatMap(([key, value]) => {
      const entry = object(value),
        summary = typeof value === "string" ? text(value) : text(entry.summary),
        keyDetails = Array.isArray(entry.keyDetails)
          ? entry.keyDetails.filter((detail): detail is string => typeof detail === "string" && Boolean(detail.trim()))
          : [],
        date = conversationDate(key),
        content = [summary, ...keyDetails].filter(Boolean).join("\n\n");
      return date && content
        ? [
            {
              id: `${kind}:${key}`,
              content,
              range: key,
              origin: "conversation_summary",
              date,
            },
          ]
        : [];
    })
    .sort((left, right) => left.date.getTime() - right.date.getTime())
    .map(({ date: _date, ...entry }) => entry);
}
function conversationSummaries(metadata: Record<string, unknown>) {
  return [
    ...conversationSummaryEntries(metadata.daySummaries, "day"),
    ...conversationSummaryEntries(metadata.weekSummaries, "week"),
  ].sort((left, right) => conversationDate(left.range)!.getTime() - conversationDate(right.range)!.getTime());
}
export function summaries(
  metadata: Record<string, unknown>,
  chatMode: LtmMode,
): Array<{
  id: string;
  content: string;
  range: string;
  first?: number;
  last?: number;
  origin: string;
  deterministicSourceText?: string;
}> {
  if (chatMode === "conversation") return conversationSummaries(metadata);
  const raw = Array.isArray(metadata.summaryEntries) ? metadata.summaryEntries.map(object) : [],
    entries = raw.flatMap((entry, index) => {
      const content = text(entry.content);
      if (!content || entry.enabled === false) return [];
      const start = typeof entry.rangeStartIndex === "number" ? entry.rangeStartIndex : null,
        end = typeof entry.rangeEndIndex === "number" ? entry.rangeEndIndex : null;
      return [
        {
          id: text(entry.id) || `summary-${hash(`${index}:${content}`)}`,
          content,
          range:
            start && end
              ? `${start}-${end}`
              : typeof entry.messageCount === "number"
                ? `last ${entry.messageCount}`
                : text(entry.sourceMode) === "agent"
                  ? "agent summary"
                  : "last messages",
          ...(start && end && Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start
            ? { first: start, last: end }
            : {}),
          origin: text(entry.origin),
        },
      ];
    }),
    legacy = text(metadata.summary),
    ordinary = entries.length
      ? entries
      : legacy
        ? [
            {
              id: `summary-legacy-${hash(legacy)}`,
              content: legacy,
              range: "last messages",
              origin: "legacy",
            },
          ]
        : [],
    sessions = Array.isArray(metadata.gamePreviousSessionSummaries)
      ? metadata.gamePreviousSessionSummaries.map(object).flatMap((session, index) => {
          const sessionNumber = Number(session.sessionNumber),
            id = Number.isFinite(sessionNumber)
              ? `game-session-${sessionNumber}`
              : `game-session-${hash(JSON.stringify(session))}`,
            fields: Array<[string, unknown]> = [
              ["Summary", session.summary],
              ["Resume point", session.resumePoint],
              ["Party dynamics", session.partyDynamics],
              ["Party state", session.partyState],
              ["Key discoveries", stringArray(session.keyDiscoveries).join("\n")],
              ["Character moments", stringArray(session.characterMoments).join("\n")],
              ["Little details", stringArray(session.littleDetails).join("\n")],
              ["NPC updates", stringArray(session.npcUpdates).join("\n")],
              ["Next session request", session.nextSessionRequest],
            ],
            content = fields
              .flatMap(([label, value]) => (text(value) ? [`${label}:\n${text(value)}`] : []))
              .join("\n\n"),
            deterministicSourceText = [
              text(session.summary) ? `## timeline_event\nSummary: ${text(session.summary)}` : "",
              text(session.resumePoint) ? `## world_fact\nResume point: ${text(session.resumePoint)}` : "",
              text(session.nextSessionRequest)
                ? `## thread\nNext session request: ${text(session.nextSessionRequest)}`
                : "",
              text(session.partyDynamics) ? `## world_fact\nParty dynamics: ${text(session.partyDynamics)}` : "",
              text(session.partyState) ? `## world_fact\nParty state: ${text(session.partyState)}` : "",
              ...stringArray(session.keyDiscoveries).map((value) => `## world_fact\nKey discovery: ${value}`),
              ...stringArray(session.characterMoments).map((value) => `## timeline_event\nCharacter moment: ${value}`),
              ...stringArray(session.littleDetails).map((value) => `## world_fact\nLittle detail: ${value}`),
              ...stringArray(session.npcUpdates).map((value) => `## world_fact\nNPC update: ${value}`),
            ]
              .filter(Boolean)
              .join("\n\n");
          return content
            ? [
                {
                  id,
                  content,
                  deterministicSourceText,
                  range: `game session ${Number.isFinite(sessionNumber) ? sessionNumber : index + 1}`,
                  origin: "game_session",
                },
              ]
            : [];
        })
      : [];
  return [...ordinary, ...sessions];
}
/**
 * The Engine's story date for a chat summary entry, or undefined: a Conversation day or week summary takes its own days,
 * a numbered summary takes the date of the messages it covers, and a summary with no range stays undated.
 */
export function stampSummaryStoryTime(
  entry: ReturnType<typeof summaries>[number],
  sourceText: string,
  sources: LtmChatStoryTimeSources | undefined,
): LtmStoryTime | undefined {
  if (entry.origin === "conversation_summary") return conversationSummaryStoryTime(entry, sourceText);
  if (!sources || entry.first === undefined || entry.last === undefined) return undefined;
  const messages = sources.messages.slice(entry.first - 1, entry.last);
  return messages.length === entry.last - entry.first + 1
    ? stampPieceStoryTime({ messageIds: messages.map((message) => message.id), sourceText }, sources)
    : undefined;
}
function mode(candidate: Candidate, value?: LtmMode, availabilityModes?: LtmMode[]) {
  const modes =
    availabilityModes && availabilityModes.length > 0 ? availabilityModes : value ? [value] : candidate.modes;
  const extractionMode = value ?? candidate.extractionMode ?? candidate.modes[0] ?? "roleplay";
  return { ...candidate, modes, extractionMode };
}
function isChatSource(kind: LtmSourceProvenance["kind"]) {
  return kind === "chat_summary" || kind === "chat_transcript";
}
function importedSourceMode(source: Candidate["provenance"]["kind"], requested?: LtmMode) {
  return requested ?? (isChatSource(source) ? undefined : DEFAULT_LTM_IMPORTED_SOURCE_MODE);
}
function candidateFingerprintForNote(candidate: Candidate, note: LtmNote) {
  return extractionFingerprintForLtmSourceMaterial({
    noteId: candidate.sourceNoteId,
    sourceTitle: candidate.title,
    sourceText: candidate.sourceText,
    evidence: candidate.evidence,
    provenance: candidate.provenance,
    scope: note.destinationScope ?? note.scope,
    modes: note.modes,
    extractionMode: note.extractionFingerprint?.extractionMode ?? candidate.extractionMode,
  });
}

function requestedSourceScope(request: { sourceScope?: LtmScope; scope?: LtmScope }) {
  return request.sourceScope ?? request.scope;
}

function scopeKey(scope: LtmScope | undefined) {
  const normalized = normalizeLtmScope(scope);
  const chatIds = normalized.chatIds ? [...normalized.chatIds].sort() : undefined;
  const groupIds = normalized.groupIds ? [...normalized.groupIds].sort() : undefined;
  const personaIds = normalized.personaIds ? [...normalized.personaIds].sort() : undefined;
  return JSON.stringify({
    ...normalized,
    ...(chatIds ? { chatId: chatIds[0], chatIds } : {}),
    ...(groupIds ? { groupId: groupIds[0], groupIds } : {}),
    ...(normalized.characterIds ? { characterIds: [...normalized.characterIds].sort() } : {}),
    ...(personaIds ? { personaId: personaIds[0], personaIds } : {}),
  });
}

function matchesScope(candidate: Candidate, scope?: LtmScope) {
  return !scope || !isChatSource(candidate.provenance.kind) || matchesChatSummaryScope(candidate.scope, scope);
}

function candidateVisibleInScope(candidate: Candidate, scope: LtmScope | undefined) {
  return matchesScope(candidate, scope);
}

function resolvePreviewCandidates(
  rows: Candidate[],
  matchExisting: (row: Candidate) => LtmNote | undefined,
  inherited: ReadonlySet<string>,
  hiddenIds: ReadonlySet<string> = new Set(),
  matches: (row: Candidate) => boolean = () => true,
) {
  // Imported state ranks first, so the row keeps the note an identical copy holds; among equals a hidden copy wins.
  const rank = (row: Candidate) => {
    const note = matchExisting(row);
    return (note ? (inherited.has(note.id) ? 2 : 1) : 0) * 2 + (hiddenIds.has(row.sourceId) ? 1 : 0);
  };
  const resolved = new Map<string, Candidate>();
  const branchChatIds = new Map<string, Set<string>>();
  const hiddenCopies = new Map<string, Set<string>>();
  // Search runs after the merge, so a hidden copy keeps its row hidden and a match on any copy lists the row.
  const matched = new Set<string>();
  for (const row of rows) {
    // ponytail: branch chat records share summary entry identity but keep
    // distinct chat ids; keep the first identical chat-summary candidate so
    // shared branch summaries do not repeat in the Sources preview, preferring
    // an already-imported sibling so the row reflects imported state instead of
    // offering a duplicate import, and over that the sibling whose note the
    // picked branch records. A branch copies messages under new ids, so
    // identical message pieces match by the chat group instead.
    const key =
      row.provenance.kind === "chat_summary"
        ? `chat_summary\0${row.provenance.entryId ?? ""}\0${row.sourceText}`
        : row.provenance.kind === "chat_transcript"
          ? `chat_transcript\0${getLtmScopeGroupIds(row.scope)[0] ?? row.provenance.sourceId}\0${row.sourceText}`
          : row.sourceId;
    const previous = resolved.get(key);
    if (!previous || rank(row) > rank(previous)) resolved.set(key, row);
    if (row.provenance.kind === "chat_transcript")
      branchChatIds.set(key, (branchChatIds.get(key) ?? new Set()).add(row.provenance.sourceId));
    // Hiding any copy hides the merged row, whichever copy represents it.
    if (hiddenIds.has(row.sourceId)) hiddenCopies.set(key, (hiddenCopies.get(key) ?? new Set()).add(row.sourceId));
    if (matches(row)) matched.add(key);
  }
  return [...resolved]
    .filter(([key]) => matched.has(key))
    .map(([key, row]) => {
      const chatIds = branchChatIds.get(key),
        hidden = hiddenCopies.get(key);
      return chatIds || hidden
        ? {
            ...row,
            ...(chatIds ? { branchChatIds: [...chatIds] } : {}),
            ...(hidden ? { hiddenSourceIds: [...hidden] } : {}),
          }
        : row;
    });
}

function resolveImportCandidates(rows: Candidate[]) {
  const resolved = new Map<string, Candidate>();
  const conflicts = new Map<string, Candidate>();
  for (const row of rows) {
    if (conflicts.has(row.sourceId)) continue;
    const previous = resolved.get(row.sourceId);
    if (!previous) {
      resolved.set(row.sourceId, row);
    } else if (!isDeepStrictEqual(previous, row)) {
      conflicts.set(row.sourceId, previous);
      resolved.delete(row.sourceId);
    }
  }
  return { rows: [...resolved.values()], conflicts: [...conflicts.values()] };
}

function matchesChatSummaryScope(candidateScope: LtmScope, scope?: LtmScope) {
  if (!scope) return true;
  const scopeGroupIds = new Set(getLtmScopeGroupIds(scope));
  if (scopeGroupIds.size) {
    const candidateGroupIds = new Set(getLtmScopeGroupIds(candidateScope));
    if (![...candidateGroupIds].some((id) => scopeGroupIds.has(id))) return false;
  } else {
    const scopeChatIds = new Set(getLtmScopeChatIds(scope));
    if (scopeChatIds.size) {
      const candidateChatIds = new Set(getLtmScopeChatIds(candidateScope));
      if (![...candidateChatIds].some((id) => scopeChatIds.has(id))) return false;
    }
  }
  const scopeCharacterIds = new Set(scope.characterIds ?? []);
  if (scopeCharacterIds.size) {
    const candidateCharacterIds = new Set(candidateScope.characterIds ?? []);
    if (![...candidateCharacterIds].some((id) => scopeCharacterIds.has(id))) return false;
  }
  const scopePersonaIds = new Set(getLtmScopePersonaIds(scope));
  if (scopePersonaIds.size) {
    const candidatePersonaIds = new Set(getLtmScopePersonaIds(candidateScope));
    if (![...candidatePersonaIds].some((id) => scopePersonaIds.has(id))) return false;
  }
  return true;
}

function lorebookScope(data: Record<string, unknown>) {
  return withMergedLtmScopeLinks(
    {
      ...(text(data.chatId) ? { chatId: text(data.chatId) } : {}),
      ...(stringArray(data.characterIds).length ? { characterIds: stringArray(data.characterIds) } : {}),
    },
    { chatIds: text(data.chatId) ? [text(data.chatId)] : [] },
  );
}

function normalizeLorebooks(books: Array<{ id: string; data: unknown; entries: unknown[] }>) {
  return books.map((book): Lorebook => {
    const data = object(book.data),
      name = text(data.name) || "Lorebook",
      description = text(data.description),
      category = text(data.category) || "Lore",
      normalizedCategory = identifier(category, "lore"),
      tags = stringArray(data.tags)
        .map((tag) => tag.trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 100),
      importTags = tags.map((tag) => identifier(tag, "tag")).slice(0, 12),
      scope = lorebookScope(data),
      entries = [
        ...(description ? [{ id: "description", name: "Description", content: description }] : []),
        ...book.entries.map(object),
      ],
      normalized: Candidate[] = [],
      usedEntryIds = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      const content = text(entry.content);
      if (!content) continue;
      const rawBase = text(entry.id) || text(entry.uid) || text(entry.key) || `position_${index + 1}`,
        initialBase = rawBase.length <= 120 ? rawBase : `entry_${hash(`${rawBase}\0${index}`, 16)}`,
        base = usedEntryIds.has(initialBase) ? `entry_${hash(`${rawBase}\0${index}`, 16)}` : initialBase,
        entryName = text(entry.name) || "Entry";
      usedEntryIds.add(base);
      for (const [part, sourceText] of chunks(content).entries()) {
        const rawEntryId = part ? `${base}:part:${part + 1}` : base,
          entryId = rawEntryId.length <= 120 ? rawEntryId : `entry_${hash(`${base}\0${part}`, 16)}`,
          sourceId = `lorebook_entry_${hash(`${book.id}\0${entryId}`)}`,
          title = `Lorebook - ${name}: ${entryName}${part ? ` (${part + 1})` : ""}`.slice(0, 240),
          provenance = {
            kind: "lorebook" as const,
            sourceId: book.id,
            entryId,
          };
        normalized.push({
          sourceId,
          title,
          sourceText: `Category: ${normalizedCategory}\n\n${sourceText}`,
          sourceNoteId: sourceNoteIdForProvenance(provenance),
          legacySourceNoteIds: [],
          sourceTag: "imported_lorebook",
          importTags: [...importTags, `lorebook_${normalizedCategory}`],
          evidence: [`lorebook:${book.id}`, `lorebook_entry:${entryId}`],
          provenance,
          scope,
          modes: ["roleplay", "conversation", "game"],
          extractionMode: DEFAULT_LTM_IMPORTED_SOURCE_MODE,
          mutationCount: 1,
          summary: `Import ${title}`,
          lorebookEntryId: base,
          lorebookEntryName: entryName,
        });
      }
    }
    return {
      id: book.id,
      name,
      description,
      category,
      tags,
      scope,
      candidates: normalized,
    };
  });
}

async function requestedChats(request: { sourceScope?: LtmScope; chatId?: string; includeOutOfScope?: boolean }) {
  const scopeIds = new Set(getLtmScopeChatIds(request.sourceScope));
  const scopeGroupIds = new Set<string | null>(getLtmScopeGroupIds(request.sourceScope));
  const broaderScope = scopeGroupIds.size > 0 || scopeIds.size > 1;
  return (await getPackagePersistence().listChats()).filter((chat) => {
    if (normalizeLtmChatCharacterIds(chat.characterIds).includes(PROFESSOR_MARI_CHARACTER_ID)) return false;
    if (request.includeOutOfScope) return true;
    if (!request.sourceScope && request.chatId && !broaderScope && chat.id !== request.chatId) return false;
    return !(scopeGroupIds.size ? !scopeGroupIds.has(chat.groupId) : scopeIds.size && !scopeIds.has(chat.id));
  });
}

async function chatScopesById() {
  return new Map((await getPackagePersistence().listChats()).map((chat) => [chat.id, resolveChatLtmScope(chat)]));
}

async function candidates(
  request: {
    source: "characters" | "lorebooks" | "chats" | "messages";
    sourceScope?: LtmScope;
    mode?: LtmMode;
    modes?: LtmMode[];
    chatId?: string;
    query?: string;
    includeOutOfScope?: boolean;
  },
  selected?: Set<string>,
  pieces?: Awaited<ReturnType<typeof chatPieces>>,
) {
  const result: Candidate[] = [];
  if (request.source === "characters")
    for (const row of await getPackageResources().listCharacters()) {
      if (row.id === PROFESSOR_MARI_CHARACTER_ID) continue;
      const data = object(row.data),
        name = text(data.name) || "Character",
        sourceText = compact(data, row.comment);
      if (!sourceText) continue;
      const provenance = { kind: "character" as const, sourceId: row.id },
        suffix = `${identifier(name, "character")}_${hash(row.id)}`;
      result.push({
        sourceId: row.id,
        title: name.slice(0, 240),
        sourceText,
        sourceNoteId: sourceNoteIdForProvenance(provenance),
        legacySourceNoteIds: [`source_import_character_${suffix}`, `scene_import_character_${suffix}`],
        sourceTag: "imported_character",
        importTags: [],
        evidence: [`character:${row.id}`],
        provenance,
        scope: { characterIds: [row.id] },
        modes: ["roleplay", "conversation", "game"],
        extractionMode: DEFAULT_LTM_IMPORTED_SOURCE_MODE,
        mutationCount: 1,
        summary: `Import ${name}`,
      });
    }
  if (request.source === "lorebooks")
    for (const book of normalizeLorebooks(await getPackageResources().listLorebooks())) result.push(...book.candidates);
  if (request.source === "chats") {
    for (const chat of await requestedChats(request)) {
      const metadata = parseLtmChatMetadata(chat.metadata),
        chatMode = ltmModeForChatMode(chat.mode),
        chatDisplayName = getLtmChatDisplayName(chat) || "Chat";
      for (const entry of summaries(metadata, chatMode)) {
        const sourceId = `${chat.id}:${entry.id}`,
          provenance = {
            kind: "chat_summary" as const,
            sourceId: chat.id,
            entryId: entry.id,
          },
          title = `${chatDisplayName}, msgs ${entry.range}`.slice(0, 240),
          seed = `${chat.id}:${entry.id}`,
          legacy =
            entry.origin === "legacy"
              ? [
                  `source_import_chat_${identifier(chat.name, "chat")}_${hash(seed)}`,
                  `scene_import_chat_${identifier(chat.name, "chat")}_${hash(chat.id)}`,
                ]
              : [`source_import_chat_${identifier(chat.name, "chat")}_${hash(seed)}`];
        result.push({
          sourceId,
          ...(chatMode === "conversation"
            ? { previewOrder: `${chat.id}\0${entry.range.split(".").reverse().join("-")}\0${entry.id}` }
            : {}),
          title,
          ...(entry.first !== undefined && entry.last !== undefined
            ? { messageRange: { chatName: chatDisplayName.slice(0, 240), first: entry.first, last: entry.last } }
            : { summaryRange: { chatName: chatDisplayName.slice(0, 240), label: entry.range.slice(0, 80) } }),
          summaryEntry: entry,
          // A numbered summary is dated from the Engine's data for its messages, read once per chat if imported.
          ...(entry.first !== undefined
            ? {
                storyTimeChat: {
                  chat,
                  messages: () => getPackagePersistence().listMessages(chat.id),
                },
              }
            : {}),
          sourceText: entry.content,
          sourceNoteId: sourceNoteIdForProvenance(provenance),
          legacySourceNoteIds: legacy,
          sourceTag: "imported_chat",
          importTags: [],
          evidence: [
            `chat:${chat.id}`,
            `chat_name:${chatDisplayName}`,
            `summary_entry:${entry.id}`,
            `message_range:${entry.range}`,
          ],
          provenance,
          scope: resolveChatLtmScope(chat),
          modes: [chatMode],
          extractionMode: chatMode,
          mutationCount: 1,
          summary: `Import ${title}`,
          ...(entry.deterministicSourceText ? { deterministicSourceText: entry.deterministicSourceText } : {}),
        });
      }
    }
  }
  if (request.source === "messages") {
    const chats = await requestedChats(request),
      speaker = await transcriptSpeaker(chats);
    for (const chat of chats) {
      const scope = resolveChatLtmScope(chat);
      // Callers drop out-of-scope chat rows anyway; skipping them here avoids reading every chat's messages.
      if (request.sourceScope && !matchesChatSummaryScope(scope, request.sourceScope)) continue;
      const chatMode = ltmModeForChatMode(chat.mode),
        chatDisplayName = getLtmChatDisplayName(chat) || "Chat";
      const starts = pieces?.starts.get(chat.id),
        cap = pieces?.sizes.get(chat.id) ?? pieces?.size ?? CHAT_PIECE_CHARS.standard;
      // Hand-hidden pieces follow the normal ones and chain among themselves, so neither borrows the other's tail.
      let previousPiece: Candidate["previousPiece"], previousHidden: Candidate["previousPiece"];
      const storyTimeChat = { chat, messages: await getPackagePersistence().listMessages(chat.id) };
      for (const piece of transcriptPieces(
        storyTimeChat.messages,
        speaker,
        (messageId) => starts?.has(boundedId(messageId, "message")) === true,
        cap,
        pieces?.foreign.get(chat.id),
      )) {
        const before = piece.hidden ? previousHidden : previousPiece,
          entryId = boundedId(piece.entryId, "message"),
          provenance = { kind: "chat_transcript" as const, sourceId: chat.id, entryId },
          range = piece.first === piece.last ? `${piece.first}` : `${piece.first}-${piece.last}`,
          title = pieceTitle(chatDisplayName, piece);
        result.push({
          sourceId: boundedId(`${chat.id}:messages:${entryId}`, `${chat.id.slice(0, 60)}:messages`),
          previewOrder: `${chat.id}\0${String(piece.first).padStart(8, "0")}\0${entryId}`,
          title,
          messageRange: { chatName: chatDisplayName.slice(0, 240), first: piece.first, last: piece.last },
          messageIds: piece.messageIds,
          ranges: piece.ranges,
          ...(piece.split ? { splitMessage: true as const } : {}),
          ...(piece.hidden ? { hiddenFromAI: true as const } : {}),
          storyTimeChat,
          sourceText: piece.content,
          sourceNoteId: sourceNoteIdForProvenance(provenance),
          legacySourceNoteIds: [],
          sourceTag: "imported_chat_messages",
          importTags: [],
          evidence: [
            `chat:${chat.id}`,
            `chat_name:${chatDisplayName}`,
            `message_entry:${entryId}`,
            `message_range:${range}`,
            // Standard pieces record nothing, so notes imported before sizes existed keep their fingerprints.
            ...(cap === CHAT_PIECE_CHARS.standard ? [] : [`${CHAT_PIECE_SIZE_EVIDENCE}${cap}`]),
          ],
          provenance,
          scope,
          modes: [chatMode],
          extractionMode: chatMode,
          mutationCount: 1,
          summary: `Import ${title}`,
          ...(before ? { previousPiece: before } : {}),
        });
        const last = {
          sourceNoteId: sourceNoteIdForProvenance(provenance),
          tail: piece.content.slice(-CHAT_PIECE_TAIL_CHARS),
        };
        if (piece.hidden) previousHidden = last;
        else previousPiece = last;
      }
    }
  }
  const filtered = result.filter(
      (item) =>
        (request.includeOutOfScope || matchesScope(item, request.sourceScope)) &&
        (!request.mode || item.modes.includes(request.mode)) &&
        matchesQuery(item, request.query) &&
        (!selected || selected.has(item.sourceId)),
    ),
    ordered = selected ? [...selected].flatMap((id) => filtered.filter((item) => item.sourceId === id)) : filtered;
  return ordered.map((item) => mode(item, importedSourceMode(item.provenance.kind, request.mode), request.modes));
}

function normalizedSearchText(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase();
}

function matchesQuery(
  candidate: Pick<Candidate, "sourceId" | "title" | "summary" | "sourceText" | "lorebookEntryName">,
  query?: string,
) {
  if (!query) return true;
  const needle = normalizedSearchText(query);
  if (!needle) return true;
  return [candidate.sourceId, candidate.title, candidate.summary, candidate.sourceText, candidate.lorebookEntryName]
    .filter((value): value is string => Boolean(value))
    .some((value) => normalizedSearchText(value).includes(needle));
}

function provenanceKey(provenance: LtmSourceProvenance) {
  return `${provenance.kind}\0${provenance.sourceId}\0${provenance.entryId ?? ""}`;
}

async function existingMatcher(storage: LongTermMemoryStorage) {
  const notes = await storage.listNotes(),
    byId = new Map(notes.map((note) => [note.id, note])),
    byProvenance = new Map<string, LtmNote>(),
    pieceStarts = new Map<string, Set<string>>(),
    // Piece size per chat, read from its imported pieces.
    pieceSizes = new Map<string, number>(),
    sourceNotes: Array<{ note: LtmNote; provenance: LtmSourceProvenance }> = [];
  for (const note of notes) {
    if (note.type !== "source") continue;
    const provenance = inferSourceProvenance(note);
    if (provenance) sourceNotes.push({ note, provenance });
    if (provenance && !byProvenance.has(provenanceKey(provenance))) byProvenance.set(provenanceKey(provenance), note);
    if (provenance?.kind === "chat_transcript" && provenance.entryId) {
      pieceStarts.set(provenance.sourceId, (pieceStarts.get(provenance.sourceId) ?? new Set()).add(provenance.entryId));
      if (!pieceSizes.has(provenance.sourceId))
        pieceSizes.set(
          provenance.sourceId,
          note.sections.source?.evidence?.includes(`${CHAT_PIECE_SIZE_EVIDENCE}${CHAT_PIECE_CHARS.detailed}`)
            ? CHAT_PIECE_CHARS.detailed
            : CHAT_PIECE_CHARS.standard,
        );
    }
  }
  const match = (row: Candidate) =>
    [row.sourceNoteId, ...row.legacySourceNoteIds]
      .map((id) => byId.get(id))
      .find((note): note is LtmNote => Boolean(note)) ?? byProvenance.get(provenanceKey(row.provenance));
  return Object.assign(match, { pieceStarts, pieceSizes, sourceNotes });
}

// Each chat's piece starts and size. A chat with imported pieces keeps their size. A branch copies its parent's messages
// under new ids, so one never imported takes its chat group's size and its shared pieces still match the parent's.
// Other chats cut at the Chat import detail setting's size. Only a messages source reads chats or the setting. foreign
// holds each chat's messages recorded under another chat's source note: a branch's copies hidden for its parent's
// piece stay out of the branch's pieces, as when the copy was not recorded.
async function chatPieces(
  source: LtmInteropPreviewRequest["source"],
  matchExisting: Awaited<ReturnType<typeof existingMatcher>>,
  root: string,
) {
  if (source !== "messages") return undefined;
  const sizes = new Map(matchExisting.pieceSizes);
  if (sizes.size) {
    const chats = await getPackagePersistence().listChats(),
      groupSizes = new Map<string, number>();
    // ponytail: a group whose chats were imported at different sizes takes the first listed chat's; a mixed group
    // only arises from chats imported before they were linked. Prefer the parent's size if that ever matters.
    for (const chat of chats)
      if (chat.groupId && sizes.has(chat.id) && !groupSizes.has(chat.groupId))
        groupSizes.set(chat.groupId, sizes.get(chat.id)!);
    for (const chat of chats)
      if (chat.groupId && !sizes.has(chat.id) && groupSizes.has(chat.groupId))
        sizes.set(chat.id, groupSizes.get(chat.groupId)!);
  }
  const sourceChatOf = new Map(matchExisting.sourceNotes.map(({ note, provenance }) => [note.id, provenance.sourceId]));
  return {
    starts: matchExisting.pieceStarts,
    sizes,
    size: CHAT_PIECE_CHARS[(await getLtmExtractionConfig(root)).chatImportDetail],
    foreign: new Map(
      Object.entries(await readLtmHiddenMessages(root)).map(([chatId, notes]) => [
        chatId,
        new Set(
          Object.entries(notes).flatMap(([noteId, ids]) => {
            const owner = sourceChatOf.get(noteId);
            return owner && owner !== chatId ? ids : [];
          }),
        ),
      ]),
    ),
  };
}

const HAND_HIDDEN_PREVIEW_CHARS = 280;
/**
 * Every message the user hid by hand in the chat, as the unbroken runs the Sources rows show them in, each whole (no
 * size cut), so the dialog can unhide any of them: a blank one, or one also hidden from some characters, is listed
 * though no row holds it. A run ends at a readable message, as in transcriptPieces; command-only, blank and
 * partly hidden messages do not end it, and a branch's hidden copies that stay its parent's piece (`foreign`) are
 * neither listed nor ending a run. Each run carries a preview line per message (number, sender, public text cut to
 * HAND_HIDDEN_PREVIEW_CHARS); `full` is a run's first message id, which returns only that run with each message whole.
 * Read-only: unhiding is the user's click in the client.
 */
export async function handHiddenRuns(root: string, chat: { id: string; characterIds: unknown }, full?: string) {
  const chatId = chat.id;
  const [messages, pieces, speaker] = await Promise.all([
    getPackagePersistence().listMessages(chatId),
    existingMatcher(new LongTermMemoryStorage(root)).then((matchExisting) =>
      chatPieces("messages", matchExisting, root),
    ),
    transcriptSpeaker([chat]),
  ]);
  const foreign = pieces?.foreign.get(chatId);
  const runs: Array<{
    first: number;
    last: number;
    messageIds: string[];
    messages: Array<{ number: number; name: string; text: string; cut: boolean }>;
  }> = [];
  let current: (typeof runs)[number] | undefined;
  for (const [index, message] of messages.entries()) {
    const extra = object(message.extra);
    if (extra.hiddenFromAI === true && foreign?.has(message.id)) continue;
    if (extra.hiddenFromAI === true && extra.visibilityManual === true) {
      if (!current) runs.push((current = { first: index + 1, last: index + 1, messageIds: [], messages: [] }));
      current.last = index + 1;
      current.messageIds.push(message.id);
      // Public content only, never agentContent. The list collapses whitespace and cuts; `full` keeps the line breaks.
      const body = full ? text(message.content) : text(message.content).replace(/\s+/g, " "),
        cut = !full && body.length > HAND_HIDDEN_PREVIEW_CHARS;
      current.messages.push({
        number: index + 1,
        name: speaker(message),
        text: cut ? `${body.slice(0, HAND_HIDDEN_PREVIEW_CHARS).replace(/[\ud800-\udbff]$/, "")}…` : body,
        cut,
      });
    } else if (
      text(message.content) &&
      extra.commandOnly !== true &&
      !(Array.isArray(extra.hiddenFromAICharacterIds) && extra.hiddenFromAICharacterIds.length)
    )
      current = undefined;
  }
  return full ? runs.filter((run) => run.messageIds[0] === full) : runs;
}

// Mirrors the Engine's normalizeSummaryTailMessages, except that unset keeps the Memory Settings tail (10 by default),
// and anything invalid or negative keeps none.
function summaryTailMessages(value: unknown, fallback: number) {
  if (value === undefined || value === null) return fallback;
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/** `chat` followed by its parents, nearest first, up to the first deleted or repeated one. */
async function branchChain(chat: { id: string; metadata: unknown }) {
  const persistence = getPackagePersistence(),
    chain: Array<{ id: string; metadata: unknown }> = [chat];
  for (
    let id: unknown = parseLtmChatMetadata(chat.metadata).branchParentChatId;
    typeof id === "string" && !chain.some((link) => link.id === id);
  ) {
    const next = await persistence.getChat(id);
    if (!next) break;
    chain.push(next);
    id = parseLtmChatMetadata(next.metadata).branchParentChatId;
  }
  return chain;
}

/**
 * A branch copies its parent's messages under new ids with their hidden state, and a record lists only its own chat's
 * ids. This maps the recorded ids of the nearest ancestor with a record (parent, grandparent, ...) to the branch's
 * copies by position, up to the messages the branch shares with that ancestor, where `createdAt` still matches. A copy
 * whose ancestor id is not in that record is left alone (a hidden one, someone else hid it), unless the walk below finds it.
 * A copy hidden for a source the branch shares (the rule recall uses, `isLtmSourceSharedWithChat`) is adopted under
 * that source note, so turning the setting off, archiving and deleting the source treat it as in the ancestor. One
 * hidden for a piece that crosses the fork is to be shown again, since the branch keeps no memory of it until it
 * imports it itself. A visible copy of a shared source is offered to hide like the branch's own pieces, so one its
 * tail showed hides again once newer messages push it out. A copy set by hand or already recorded stays as it is.
 * A hidden or visible, unrecorded copy that the nearest record does not list may be one that ancestor showed itself
 * (its tail released it, or a crossing piece was shown), or one it has not hidden yet while a farther record lists it.
 * The walk then goes on to the farther ancestors with a record, nearest first, but only past an ancestor whose
 * own copy is visible and not set by hand: a hidden or hand-set copy there means someone else hid it again, so it
 * stays. The first record listing the position decides it by the rule above (a visible copy is offered, or left alone
 * when the source is not shared).
 */
async function ancestorHiddenCopies(
  chat: { id: string; metadata: unknown },
  messages: ReadonlyArray<{ id: string; createdAt: string }>,
  extras: ReadonlyMap<string, Record<string, unknown>>,
  owned: LtmHiddenMessages,
  sourceNotes: ReadonlyMap<string, LtmNote>,
) {
  const adopt = new Map<string, string[]>(),
    show: string[] = [],
    offer = new Map<string, string>();
  const parentId = parseLtmChatMetadata(chat.metadata).branchParentChatId;
  if (typeof parentId !== "string" || parentId === chat.id) return { adopt, show, offer };
  const chain = await branchChain(chat);
  // A deleted parent took its messages, and with them the positions to map.
  if (chain[1]?.id !== parentId) return { adopt, show, offer };
  // The nearest ancestor with a record has had its own pass, which took over what is recorded farther up: a position
  // missing from it was decided there (someone else hid the message again), unless that ancestor's copy is visible and
  // not set by hand, which is how it left the record (it showed the copy itself); the walk below then reads farther
  // records. A branch's recall pass runs the passes of its ancestors with a record first, oldest first, so this holds
  // for records an older build wrote too; but that pass re-adopts a position the ancestor's record lacks while a farther
  // record lists it, so "decided there" holds as stated only for a pass for the branch alone (an import into it).
  // ponytail: an ancestor whose pass left an empty record has none on file, so it reads as not yet run. Upgrade: keep
  // a per-chat "passed" marker in the record.
  const withRecord = chain.slice(1).filter((ancestor) => Object.keys(owned[ancestor.id] ?? {}).length),
    link = withRecord[0];
  if (!link) return { adopt, show, offer };
  const persistence = getPackagePersistence(),
    listed = new Map<string, Promise<ReadonlyArray<{ id: string; createdAt: string; extra?: unknown }>>>([
      [chat.id, Promise.resolve(messages)],
    ]);
  const listMessages = (id: string) => {
    if (!listed.has(id)) listed.set(id, persistence.listMessages(id));
    return listed.get(id)!;
  };
  const chainIds = new Set(chain.map((link) => link.id));
  const sharedMessageCounts = await sharedLtmMessageCounts({
    chatId: chat.id,
    chats: chain,
    otherChatIds: withRecord.flatMap((ancestor) => [
      ancestor.id,
      ...Object.keys(owned[ancestor.id]!).flatMap((noteId) => {
        const sourceId = sourceNotes.get(noteId)?.provenance?.sourceId;
        return sourceId && chainIds.has(sourceId) ? [sourceId] : [];
      }),
    ]),
    listMessages,
  });
  const recorded = new Set(Object.values(owned[chat.id] ?? {}).flat()),
    linkMessages = await listMessages(link.id),
    copied = Math.min(sharedMessageCounts.get(link.id) ?? 0, messages.length, linkMessages.length),
    copyOf = new Map<string, string>(),
    decided = new Set<string>();
  for (let index = 0; index < copied; index++)
    if (linkMessages[index]!.createdAt === messages[index]!.createdAt)
      copyOf.set(linkMessages[index]!.id, messages[index]!.id);
  for (const [noteId, ids] of Object.entries(owned[link.id]!)) {
    const shared = isLtmSourceSharedWithChat(sourceNotes.get(noteId), { chatId: chat.id, sharedMessageCounts });
    for (const id of ids) {
      const copy = copyOf.get(id),
        extra = copy ? extras.get(copy) : undefined;
      if (copy) decided.add(copy);
      if (!copy || !extra || extra.visibilityManual === true || recorded.has(copy)) continue;
      if (extra.hiddenFromAI !== true) {
        if (shared) offer.set(copy, noteId);
      } else if (shared) adopt.set(noteId, [...(adopt.get(noteId) ?? []), copy]);
      else show.push(copy);
    }
  }
  const undecided = messages.flatMap((message, index) => {
    const extra = extras.get(message.id);
    if (!extra || extra.visibilityManual === true || recorded.has(message.id) || decided.has(message.id)) return [];
    // The walk's first step reads the nearest record's ancestor: past the fork, with another timestamp, or with a hidden
    // or hand-set copy there, it stops at once, so the farther ancestors are not listed for it.
    const source = index < copied ? linkMessages[index] : undefined,
      sourceExtra = object(source?.extra);
    return source?.createdAt === message.createdAt &&
      sourceExtra.hiddenFromAI !== true &&
      sourceExtra.visibilityManual !== true
      ? [index]
      : [];
  });
  if (!undecided.length) return { adopt, show, offer };
  const ancestors = await Promise.all(
    withRecord.map(async (ancestor) => {
      const list = await listMessages(ancestor.id),
        owner = new Map<string, string>();
      for (const [noteId, ids] of Object.entries(owned[ancestor.id]!)) for (const id of ids) owner.set(id, noteId);
      return { owner, list, copied: Math.min(sharedMessageCounts.get(ancestor.id) ?? 0, messages.length, list.length) };
    }),
  );
  for (const index of undecided) {
    const copy = messages[index]!.id;
    for (const ancestor of ancestors) {
      const source = ancestor.list[index];
      if (index >= ancestor.copied || !source || source.createdAt !== messages[index]!.createdAt) break;
      const noteId = ancestor.owner.get(source.id);
      if (noteId) {
        const shared = isLtmSourceSharedWithChat(sourceNotes.get(noteId), { chatId: chat.id, sharedMessageCounts });
        if (extras.get(copy)!.hiddenFromAI !== true) {
          if (shared) offer.set(copy, noteId);
        } else if (shared) adopt.set(noteId, [...(adopt.get(noteId) ?? []), copy]);
        else show.push(copy);
        break;
      }
      const sourceExtra = object(source.extra);
      if (sourceExtra.hiddenFromAI === true || sourceExtra.visibilityManual === true) break;
    }
  }
  return { adopt, show, offer };
}

/**
 * The latest messages an import hid in each chat, for the chat card's "saved as memories and hidden" line.
 * ponytail: in memory, one entry per chat; a restart forgets it, a deleted chat's pass drops it, and the client shows
 * the line only while `at` is newer than the last reply. Upgrade path: record the positions on the import event.
 */
const justHidden = new Map<string, { from: number; to: number; at: string }>();
const justHiddenKey = (root: string, chatId: string) => `${resolve(root)}\u0000${chatId}`;

function noteLtmMessagesJustHidden(root: string, chatId: string, messages: Array<{ id: string }>, ids: string[]) {
  const hidden = new Set(ids);
  if (!hidden.size) return;
  // 1-based positions in the chat's message order; ids that are not one run report the lowest and highest.
  const positions = messages.flatMap((message, index) => (hidden.has(message.id) ? [index + 1] : []));
  if (positions.length)
    justHidden.set(justHiddenKey(root, chatId), {
      from: positions[0]!,
      to: positions[positions.length - 1]!,
      at: new Date().toISOString(),
    });
}

/** The latest messages an import hid in this chat since the server started, or null. */
export function readLtmMessagesJustHidden(root: string, chatId: string) {
  return justHidden.get(justHiddenKey(root, chatId)) ?? null;
}

/**
 * "Hide imported messages from the AI": hides the messages of each Chat Messages piece whose source note is active,
 * extracted from its current text and has no suggestions still waiting in review, except the chat's latest visible
 * messages: its own summaryTailMessages (the tail the Engine's summary hiding keeps) or else the Memory Settings tail. Records under the source note only the ids the host changed, so a message hidden by someone
 * else is never shown by this package. A message the user hid or showed by hand leaves the record and stays theirs.
 * A branch also takes over its copies of the messages its ancestors hid (`ancestorHiddenCopies`).
 * Runs for the given chats in the order given, or every chat with imported pieces or a record and their branches,
 * ancestors first: a branch reads the record its parent's pass has just completed, and the pass mutates it in place.
 * Pass a branch with its ancestors, oldest first, to heal records an older build wrote (`hideBranchCopiesOnce`).
 * ponytail: a branch takes over its copies only in a pass for it (a full pass, its first recall in this process,
 * or an import of its own), from its ancestors' current records. Until then its copies stay hidden unrecorded:
 * turning the setting off, deleting the source note or deleting the parent before that pass leaves them hidden. A
 * deleted ancestor between the branch and a recorded one breaks the chain, so the records beyond it are not read.
 * The Engine reads the history before recall, so a new branch's first reply still sees them hidden. Upgrade: an
 * Engine branch event, mapping branch copies in those paths.
 */
export async function hideImportedChatMessages(root: string, chatIds?: Iterable<string>) {
  const setHidden = ltmSetMessagesHiddenFromAI();
  if (!setHidden || !(await getLtmGlobalSettings(root)).longTermMemoryHideImportedMessages) return;
  await withLtmVaultLock(root, async () => {
    // A save that turned the setting off while this waited for the lock already showed everything.
    const settings = await getLtmGlobalSettings(root);
    if (!settings.longTermMemoryHideImportedMessages) return;
    const persistence = getPackagePersistence(),
      matchExisting = await existingMatcher(new LongTermMemoryStorage(root)),
      pieces = await chatPieces("messages", matchExisting, root),
      noteIds = new Set(matchExisting.sourceNotes.map(({ note }) => note.id)),
      sourceNoteById = new Map(matchExisting.sourceNotes.map(({ note }) => [note.id, note])),
      // A piece whose memories wait in review is not saved yet, so the AI still reads its messages.
      reviewing = new Set(
        (await new LongTermMemoryDraftStore(root).listDrafts({ status: "pending" }))
          .filter((draft) => draft.mutations.length)
          .map((draft) => draft.source.sourceNoteId),
      ),
      owned = await readLtmHiddenMessages(root),
      before = JSON.stringify(owned),
      wanted = new Set(chatIds ?? [...matchExisting.pieceStarts.keys(), ...Object.keys(owned)]);
    let order = [...wanted];
    // Every chat also brings its branches, which take over their copies of what it hides.
    if (!chatIds) {
      const chats = await persistence.listChats();
      for (let grew = true; grew;) {
        grew = false;
        for (const chat of chats) {
          const parentId = parseLtmChatMetadata(chat.metadata).branchParentChatId;
          if (typeof parentId === "string" && wanted.has(parentId) && !wanted.has(chat.id)) {
            wanted.add(chat.id);
            grew = true;
          }
        }
      }
      // Ancestors first, so each branch reads its parent's finished record whatever order the chats were listed in.
      const parentOf = new Map(chats.map((chat) => [chat.id, parseLtmChatMetadata(chat.metadata).branchParentChatId]));
      const depth = (id: string) => {
        const seen = new Set([id]);
        for (
          let parent = parentOf.get(id);
          typeof parent === "string" && !seen.has(parent);
          parent = parentOf.get(parent)
        )
          seen.add(parent);
        return seen.size;
      };
      order = [...wanted].sort((a, b) => depth(a) - depth(b));
    }
    // Written even when a later chat fails, so every message the host already hid stays recorded.
    try {
      for (const chatId of order) {
        const chat = await persistence.getChat(chatId);
        // A deleted chat took its messages with it.
        if (!chat) {
          delete owned[chatId];
          justHidden.delete(justHiddenKey(root, chatId));
          continue;
        }
        const messages = await persistence.listMessages(chatId),
          extras = new Map(messages.map((message) => [message.id, object(message.extra)])),
          record = (owned[chatId] ??= {});
        // A note deleted while showing its messages failed gets them shown now; its record goes once they are.
        const orphaned: string[] = [];
        for (const [noteId, ids] of Object.entries(record)) {
          const kept = ids.filter((id) => extras.has(id) && extras.get(id)!.visibilityManual !== true);
          if (!noteIds.has(noteId)) orphaned.push(...kept);
          else if (kept.length) record[noteId] = kept;
          else delete record[noteId];
        }
        if (orphaned.length)
          for (const id of await setHidden(chatId, orphaned, false))
            extras.set(id, { ...extras.get(id)!, hiddenFromAI: false });
        for (const noteId of Object.keys(record)) if (!noteIds.has(noteId)) delete record[noteId];
        const branch = await ancestorHiddenCopies(chat, messages, extras, owned, sourceNoteById);
        for (const [noteId, ids] of branch.adopt) (record[noteId] ??= []).push(...ids);
        if (branch.show.length)
          for (const id of await setHidden(chatId, branch.show, false))
            extras.set(id, { ...extras.get(id)!, hiddenFromAI: false });
        // The tail counts the messages only this package hid, so a branch whose copies all came hidden keeps its last
        // ones visible, and a recorded message back inside the tail (a raised setting, deleted later messages) shows.
        const tail = summaryTailMessages(
            parseLtmChatMetadata(chat.metadata).summaryTailMessages,
            settings.longTermMemoryHideTailMessages,
          ),
          ownIds = new Set(Object.values(record).flat()),
          counted = messages.filter(
            (message) => extras.get(message.id)!.hiddenFromAI !== true || ownIds.has(message.id),
          ),
          tailIds = new Set(tail ? counted.slice(-tail).map((message) => message.id) : []),
          noteFor = new Map<string, string>(),
          // A long message split over several pieces hides only once every one of them is extracted.
          pending = new Set<string>();
        const showTail = [...ownIds].filter((id) => tailIds.has(id));
        for (const id of showTail.length ? await setHidden(chatId, showTail, false) : []) {
          extras.set(id, { ...extras.get(id)!, hiddenFromAI: false });
          for (const [noteId, ids] of Object.entries(record))
            if (ids.includes(id)) {
              const kept = ids.filter((other) => other !== id);
              if (kept.length) record[noteId] = kept;
              else delete record[noteId];
            }
        }
        for (const [id, noteId] of branch.offer) noteFor.set(id, noteId);
        for (const row of await candidates({ source: "messages", chatId }, undefined, pieces)) {
          if (row.provenance.sourceId !== chatId) continue;
          const note = matchExisting(row),
            current = note?.status === "active" && !reviewing.has(note.id) && sourceFingerprintCurrent(note, row);
          for (const id of row.messageIds ?? [])
            if (!current) pending.add(id);
            else if (!noteFor.has(id)) noteFor.set(id, note.id);
        }
        const hide = [...noteFor.keys()].filter((id) => {
          const extra = extras.get(id)!;
          // A copy the branch shares is extracted in its parent's piece, whatever the branch's own row covering it says.
          return (
            (branch.offer.has(id) || !pending.has(id)) &&
            !tailIds.has(id) &&
            extra.hiddenFromAI !== true &&
            extra.visibilityManual !== true
          );
        });
        const newlyHidden = hide.length ? await setHidden(chatId, hide, true) : [];
        for (const id of newlyHidden) {
          const noteId = noteFor.get(id);
          if (noteId && !record[noteId]?.includes(id)) (record[noteId] ??= []).push(id);
        }
        noteLtmMessagesJustHidden(root, chatId, messages, newlyHidden);
        if (!Object.keys(record).length) delete owned[chatId];
      }
    } finally {
      if (JSON.stringify(owned) !== before) await writeLtmHiddenMessages(owned, root);
    }
  });
}

const branchesPassed = new Set<string>();

/**
 * A branch's pass runs when it or any ancestor hid messages, so a new branch shows the tail its copies arrived
 * without. Later passes come with its own imports and full passes. It runs with the passes of its ancestors that
 * have a record first, oldest first (idempotent; they also hide an ancestor's newly current pieces, as an import there
 * would): an ancestor made by an older build recorded only its own pieces, and each takes over from the one above
 * before the next reads it. An ancestor with no record is read through, as `ancestorHiddenCopies` does, not passed:
 * its first pass would show its tail before its branches read which copies it hid.
 * ponytail: once per branch per process. Engines with the `chatBranched` hook run it as the branch is made; older
 * ones run it at the branch's first recall. A restart repeats it once. A deleted ancestor ends the chain walked.
 */
export async function hideBranchCopiesOnce(root: string, chat: { id: string; metadata: unknown }) {
  const parentId = parseLtmChatMetadata(chat.metadata).branchParentChatId;
  if (typeof parentId !== "string" || branchesPassed.has(chat.id) || !ltmSetMessagesHiddenFromAI()) return;
  branchesPassed.add(chat.id);
  const hidden = await readLtmHiddenMessages(root),
    chain = await branchChain(chat);
  if (chain.some((link) => hidden[link.id]))
    await hideImportedChatMessages(
      root,
      chain
        .filter((link, index) => !index || hidden[link.id])
        .map((link) => link.id)
        .reverse(),
    );
}

/** The Engine made `chatId` a branch: run its pass now. An unknown chat or a chat that is no branch does nothing. */
export async function hideBranchCopiesWhenBranched(root: string, chatId: string) {
  const chat = await getPackagePersistence().getChat(chatId);
  if (chat) await outsideLtmVaultLock(() => hideBranchCopiesOnce(root, chat));
}

/**
 * The branch's latest messages (its summary tail, hidden or not) that it copied hidden by hand from its parent and no
 * memory it shares covers yet: past the last active Chat Messages piece of its own or of an ancestor that ends within
 * what it copied (`isLtmSourceSharedWithChat`). The branch pass leaves a hand-set copy alone and a piece crossing the
 * fork stays in the parent, so the AI reads neither these nor their memories until the user shows them. A pop-up on
 * opening the branch and Chat Settings offer that; the offer ends once the branch's own messages fill the tail or its own pieces cover them.
 */
export async function branchHandHiddenTail(root: string, chat: { id: string; metadata: unknown }) {
  const metadata = parseLtmChatMetadata(chat.metadata),
    parentId = metadata.branchParentChatId,
    tail = summaryTailMessages(
      metadata.summaryTailMessages,
      (await getLtmGlobalSettings(root)).longTermMemoryHideTailMessages,
    );
  if (typeof parentId !== "string" || parentId === chat.id || !tail) return [];
  const persistence = getPackagePersistence(),
    chain: Array<{ id: string; metadata: unknown }> = [chat];
  for (let id: unknown = parentId; typeof id === "string" && !chain.some((link) => link.id === id);) {
    const next = await persistence.getChat(id);
    if (!next) break;
    chain.push(next);
    id = parseLtmChatMetadata(next.metadata).branchParentChatId;
  }
  // A deleted parent took its messages, and with them the hand marks to compare.
  if (chain[1]?.id !== parentId) return [];
  const listed = new Map<string, ReturnType<typeof persistence.listMessages>>();
  const listMessages = (id: string) => {
    if (!listed.has(id)) listed.set(id, persistence.listMessages(id));
    return listed.get(id)!;
  };
  const chainIds = chain.map((link) => link.id),
    [messages, parentMessages, sharedMessageCounts, notes] = await Promise.all([
      listMessages(chat.id),
      listMessages(parentId),
      sharedLtmMessageCounts({ chatId: chat.id, chats: chain, otherChatIds: chainIds.slice(1), listMessages }),
      new LongTermMemoryStorage(root).listNotes(),
    ]);
  let covered = 0;
  for (const note of notes) {
    const sourceId = note.type === "source" && note.status === "active" ? note.provenance?.sourceId : undefined;
    if (
      sourceId &&
      chainIds.includes(sourceId) &&
      isLtmSourceSharedWithChat(note, { chatId: chat.id, sharedMessageCounts })
    )
      covered = Math.max(covered, ltmSourceLastMessageNumber(note) ?? 0);
  }
  return messages
    .map((message, index) => ({ message, number: index + 1, parent: parentMessages[index] }))
    .slice(-tail)
    .filter(
      ({ message, number, parent }) =>
        number > covered &&
        parent?.createdAt === message.createdAt &&
        hiddenByHand(message.extra) &&
        hiddenByHand(parent.extra),
    )
    .map(({ message }) => message.id);
}

/**
 * A source note's suggestions left review (accepted, skipped or deleted): hide its chat's messages that may hide now.
 * ponytail: only the piece's own chat; a branch sharing the piece hides on its next import. Pass the group's chats if
 * that wait shows up.
 */
export async function hideImportedMessagesAfterReview(root: string, sourceNoteId: string | undefined) {
  if (!sourceNoteId || !ltmSetMessagesHiddenFromAI()) return;
  if (!(await getLtmGlobalSettings(root)).longTermMemoryHideImportedMessages) return;
  const note = await new LongTermMemoryStorage(root).getNote(sourceNoteId);
  if (note?.provenance?.kind === "chat_transcript") await hideImportedChatMessages(root, [note.provenance.sourceId]);
}

const OUTDATED_NOTE_LIMIT = 1_000;
const OUTDATED_PROVENANCE_KIND = {
  characters: "character",
  lorebooks: "lorebook",
  chats: "chat_summary",
  messages: "chat_transcript",
} as const;

/**
 * Source notes of this source kind that no current candidate matches. `rows` must be the whole source, before
 * mode, query and branch-sibling filters, so a note is only reported when its source is really gone. A lorebook or
 * chat note without an entry id cannot be tied to one entry, so it is never reported. A chat note is judged by its
 * chat's current scope, the one `candidates` walks by, and by its own scope once the chat itself is gone.
 * ponytail: lists at most OUTDATED_NOTE_LIMIT notes; a vault with more gone sources shows the rest after removals.
 */
function outdatedSourceNotes(
  source: keyof typeof OUTDATED_PROVENANCE_KIND,
  rows: Candidate[],
  matchExisting: Awaited<ReturnType<typeof existingMatcher>>,
  sourceScope: LtmScope | undefined,
  chatScopes: Map<string, LtmScope>,
): LtmInteropPreviewOutdated[] {
  const matchedIds = new Set<string>(),
    matchedKeys = new Set<string>();
  for (const row of rows) {
    const note = matchExisting(row);
    if (note) matchedIds.add(note.id);
    matchedKeys.add(provenanceKey(row.provenance));
  }
  return matchExisting.sourceNotes
    .filter(
      ({ note, provenance }) =>
        provenance.kind === OUTDATED_PROVENANCE_KIND[source] &&
        (provenance.kind === "character" || provenance.entryId) &&
        !matchedIds.has(note.id) &&
        !matchedKeys.has(provenanceKey(provenance)) &&
        (!isChatSource(provenance.kind) ||
          matchesChatSummaryScope(chatScopes.get(provenance.sourceId) ?? note.scope, sourceScope)),
    )
    .map(({ note, provenance }) => ({
      noteId: note.id,
      title: (note.title || provenance.sourceId).slice(0, 240),
      provenance,
    }))
    .sort((left, right) => (left.title < right.title ? -1 : left.title > right.title ? 1 : 0))
    .slice(0, OUTDATED_NOTE_LIMIT);
}

// The same source text under a new title or message range is still read: only its labels moved.
function sourceFingerprintCurrent(note: LtmNote, candidate: Candidate) {
  const existing = note.extractionFingerprint,
    fresh = candidateFingerprintForNote(candidate, note);
  return (
    existing?.sourceHash === fresh.sourceHash ||
    extractionFingerprintsMatchSourceText(existing, fresh) ||
    // A chat piece read before 1.6.0 has no text hash, so compare it under the title it was saved with.
    (candidate.provenance.kind === "chat_transcript" &&
      existing?.sourceHash ===
        candidateFingerprintForNote({ ...candidate, title: note.title ?? candidate.title }, note).sourceHash)
  );
}

function previewFreshness(note: LtmNote, candidate: Candidate): Exclude<LtmInteropPreviewFreshness, "new"> {
  const existingFingerprint = note.extractionFingerprint;
  if (!existingFingerprint) return "extraction_incomplete";
  if (!sourceFingerprintCurrent(note, candidate)) return "source_updated";
  const candidateFingerprint = candidateFingerprintForNote(candidate, note);
  // The text hash only exists on newer fingerprints, so it is not part of the context.
  const { sourceHash: _existingSourceHash, textHash: _existingTextHash, ...existingContext } = existingFingerprint,
    { sourceHash: _candidateSourceHash, textHash: _candidateTextHash, ...candidateContext } = candidateFingerprint;
  return JSON.stringify(existingContext) === JSON.stringify(candidateContext) ? "current" : "context_updated";
}

/**
 * Issue #2498: a branch copies its parent's first messages, and another chat of its conversation may already hold them
 * as source notes. A chat summary row (or, for Chat Messages, a chat piece) with a message range and no note of its own
 * is covered when the active, extracted source notes of one other chat of its group, all within the messages the two
 * chats share, hold every message of it: a piece's own numbers, else its range. A piece that is part of a cut message
 * is never covered, and a chat does not cover a message it would cut. Gives the covering note that holds the first
 * message, by row source id.
 */
async function coveredRows(
  rows: Candidate[],
  matchExisting: Awaited<ReturnType<typeof existingMatcher>>,
  kind: LtmSourceProvenance["kind"],
) {
  const covered = new Map<string, LtmNote>();
  const open = rows.filter(
    (row) =>
      row.provenance.kind === kind && row.messageRange && row.scope.groupId && !row.splitMessage && !matchExisting(row),
  );
  if (!open.length) return covered;
  const notesByChat = new Map<string, LtmNote[]>();
  // A fingerprint left from an earlier text or range does not count: those messages may never have been extracted.
  for (const { note, provenance } of matchExisting.sourceNotes)
    if (
      note.status === "active" &&
      note.extractionFingerprint &&
      isLtmSourceExtractionFingerprintCurrent(note, note.extractionFingerprint) &&
      ltmSourceMessageRange(note)
    )
      notesByChat.set(provenance.sourceId, [...(notesByChat.get(provenance.sourceId) ?? []), note]);
  if (!notesByChat.size) return covered;
  const persistence = getPackagePersistence(),
    chats = await persistence.listChats(),
    listed = new Map<string, ReturnType<typeof persistence.listMessages>>(),
    listMessages = (id: string) => {
      if (!listed.has(id)) listed.set(id, persistence.listMessages(id));
      return listed.get(id)!;
    },
    countsByChat = new Map<string, ReturnType<typeof sharedLtmMessageCounts>>(),
    speakers = new Map<string, ReturnType<typeof transcriptSpeaker>>();
  for (const row of open) {
    const chatId = row.provenance.sourceId,
      chat = chats.find((candidate) => candidate.id === chatId);
    if (!chat?.groupId) continue;
    const group = chats.filter((other) => other.groupId === chat.groupId && other.id !== chatId),
      related = group.filter((other) => notesByChat.has(other.id));
    if (!related.length) continue;
    if (!countsByChat.has(chatId))
      countsByChat.set(
        chatId,
        sharedLtmMessageCounts({
          chatId,
          chats: [chat, ...group],
          otherChatIds: related.map((other) => other.id),
          listMessages,
        }),
      );
    // A chat whose messages cannot be read leaves its summaries to import instead of failing the preview.
    const sharedMessageCounts = await countsByChat.get(chatId)!.catch(() => undefined);
    if (!sharedMessageCounts) continue;
    // ponytail: a covering note holds first..last of its `message_range` evidence, though its piece skipped what was
    // hidden by hand there, and a part of a cut message names only the message's number. A chat with a hand-hidden or
    // cut message in the wanted ranges does not cover. That reads today's marks, text and names, not the ones at import
    // (#2553): a message unhidden or shortened there since can read as covered, and one hidden or lengthened since
    // keeps a read row pending, as does a cut message whose every part was read. Upgrade path: store the note's runs,
    // and the parts it read.
    const { first, last } = row.messageRange!,
      wanted = row.ranges ?? [[first, last]];
    for (const other of related) {
      if (last > (sharedMessageCounts.get(other.id) ?? 0)) continue;
      const ranges = notesByChat
        .get(other.id)!
        .filter((note) => isLtmSourceSharedWithChat(note, { chatId, sharedMessageCounts }))
        .map((note) => ({ note, ...ltmSourceMessageRange(note)! }))
        .sort((left, right) => left.first - right.first);
      let start: LtmNote | undefined;
      const whole = wanted.every(([from, to]) => {
        let next = from;
        for (const range of ranges) {
          if (range.first > next) break;
          if (range.last < next) continue;
          start ??= range.note;
          next = range.last + 1;
          if (next > to) return true;
        }
        return false;
      });
      if (!start || !whole) continue;
      const otherMessages = await listMessages(other.id).catch(() => undefined);
      if (!otherMessages) continue;
      // Summaries are not cut by message length. The smallest size among the chat's notes decides what was cut.
      let cutAt = Infinity;
      if (kind === "chat_transcript") {
        const detailed = notesByChat
          .get(other.id)!
          .some((note) =>
            note.sections.source?.evidence?.includes(`${CHAT_PIECE_SIZE_EVIDENCE}${CHAT_PIECE_CHARS.detailed}`),
          );
        cutAt = detailed ? CHAT_PIECE_CHARS.detailed : CHAT_PIECE_CHARS.standard;
        if (!speakers.has(other.id)) speakers.set(other.id, transcriptSpeaker([other]));
      }
      const speaker = await speakers.get(other.id);
      const unread = (message: TranscriptMessage) =>
        hiddenByHand(message.extra) || (speaker ? transcriptLine(message, speaker).length > cutAt : false);
      if (wanted.some(([from, to]) => otherMessages.slice(from - 1, to).some(unread))) continue;
      covered.set(row.sourceId, start);
      break;
    }
  }
  return covered;
}

function previewSample(row: Candidate, note: LtmNote | undefined) {
  const base = {
    sourceId: row.sourceId,
    title: row.title,
    importMode: row.extractionMode,
    mutationCount: row.mutationCount,
    summary: row.summary,
    snippet: row.sourceText.length > 200 ? `${row.sourceText.slice(0, 200)}...` : row.sourceText,
    ...(row.messageRange ? { messageRange: row.messageRange } : {}),
    ...(row.summaryRange ? { summaryRange: row.summaryRange } : {}),
    ...(row.hiddenSourceIds ? { hiddenSourceIds: row.hiddenSourceIds } : {}),
  };
  return note
    ? {
        ...base,
        status: "imported" as const,
        freshness: previewFreshness(note, row),
        existingNoteId: note.id,
        existingNoteTitle: note.title || row.title,
      }
    : { ...base, status: "pending" as const, freshness: "new" as const };
}
/** A summary or message row whose messages a source note of a related chat already holds (#2498). */
function coveredSample(row: Candidate, covered: LtmNote) {
  return {
    ...previewSample(row, undefined),
    status: "covered" as const,
    freshness: "current" as const,
    coveredBy: { noteId: covered.id, title: (covered.title || covered.id).slice(0, 240) },
  };
}
function previewPage<T>(
  rows: T[],
  request: LtmLorebookPreviewRequest & { branchChatId?: string; hidden?: boolean },
  source: string,
  key: (row: T) => string,
) {
  const binding = hash(
    JSON.stringify([
      source,
      scopeKey(requestedSourceScope(request)),
      request.mode ?? null,
      normalizedSearchText(request.query ?? ""),
      request.branchChatId ?? null,
      request.hidden ?? false,
    ]),
    64,
  );
  let after = "";
  if (request.cursor) {
    try {
      const cursor = JSON.parse(Buffer.from(request.cursor, "base64url").toString("utf8"));
      if (cursor.v !== 1 || cursor.binding !== binding || typeof cursor.after !== "string" || cursor.after.length > 512)
        throw new Error();
      after = cursor.after;
    } catch {
      throw new LtmServiceError(
        "The source cursor is invalid for these filters. Refresh the preview.",
        400,
        "ltm_invalid_source_cursor",
      );
    }
  }
  const ordered = rows
    .filter((row) => key(row) > after)
    .sort((left, right) => (key(left) < key(right) ? -1 : key(left) > key(right) ? 1 : 0));
  const items = ordered.slice(0, request.limit);
  const hasMore = ordered.length > items.length;
  const nextCursor = hasMore
    ? Buffer.from(JSON.stringify({ v: 1, binding, after: key(items.at(-1)!) })).toString("base64url")
    : null;
  return { items, hasMore, nextCursor };
}

export async function previewPackageInterop(
  request: LtmInteropPreviewRequest,
  root: string,
  /** `ownPiecesOnly` leaves a parent's rows out of `branchChatId`'s list: background import reads only its own chat. */
  { ownPiecesOnly = false }: { ownPiecesOnly?: boolean } = {},
): Promise<LtmInteropPreviewResponse> {
  const sourceScope = requestedSourceScope(request);
  const matchExisting = await existingMatcher(new LongTermMemoryStorage(root));
  const pieces = await chatPieces(request.source, matchExisting, root);
  const { branchChatId } = request;
  // The imported sources whose messages the picked branch records as hidden.
  const inherited = new Set(
    request.source === "messages" && branchChatId && !ownPiecesOnly
      ? Object.keys((await readLtmHiddenMessages(root))[branchChatId] ?? {})
      : [],
  );
  // "Hide from list" takes a row off the list only; `hidden: true` lists just those rows.
  const hiddenIds = new Set(request.source === "lorebooks" ? [] : (await readLtmHiddenSources(root))[request.source]);
  const candidateRequest = { ...request, sourceScope, includeOutOfScope: sourceScope !== undefined },
    found = await candidates({ ...candidateRequest, query: undefined }, undefined, pieces),
    resolved = resolvePreviewCandidates(
      found.filter((row) => !row.hiddenFromAI && candidateVisibleInScope(row, sourceScope)),
      matchExisting,
      inherited,
      hiddenIds,
      (row) => matchesQuery(row, request.query),
    );
  // Identical branch pieces are already merged, so a branch keeps the pieces its chat contributed to. It also keeps
  // a parent's imported pieces whose copies it records as hidden: it produces no piece of its own for those messages.
  let listed = resolved;
  if (request.source === "messages" && branchChatId) {
    const groupId = inherited.size ? (await getPackagePersistence().getChat(branchChatId))?.groupId : undefined;
    listed = resolved.filter(
      (row) =>
        row.branchChatIds?.includes(branchChatId) ||
        (groupId && getLtmScopeGroupIds(row.scope).includes(groupId) && inherited.has(matchExisting(row)?.id ?? "")),
    );
  }
  const hiddenCount = listed.filter((row) => row.hiddenSourceIds).length,
    rows = listed.filter((row) => Boolean(row.hiddenSourceIds) === (request.hidden ?? false));
  // Only an unfiltered first page of the visible list has seen the whole source, so only it can say which notes lost
  // theirs.
  const outdated =
    request.cursor || request.query || request.hidden
      ? undefined
      : outdatedSourceNotes(
          request.source,
          // ponytail: a mode filter reads the source a second time; one unfiltered walk would halve a messages preview.
          request.mode ? await candidates({ ...candidateRequest, mode: undefined }, undefined, pieces) : found,
          matchExisting,
          sourceScope,
          isChatSource(OUTDATED_PROVENANCE_KIND[request.source]) ? await chatScopesById() : new Map(),
        );
  const page = previewPage(rows, request, request.source, (row) => row.previewOrder ?? row.sourceId);
  // ponytail: host resource APIs list complete source records; only this page gets
  // rendered previews and freshness hashes. Host-side cursors can replace the scan later.
  const covered =
    request.source === "chats" || request.source === "messages"
      ? await coveredRows(rows, matchExisting, request.source === "chats" ? "chat_summary" : "chat_transcript")
      : new Map<string, LtmNote>();
  const samples = page.items.map((row) => {
    const note = matchExisting(row),
      by = covered.get(row.sourceId);
    return !note && by ? coveredSample(row, by) : previewSample(row, note);
  });
  const imported = rows.filter((row) => matchExisting(row) ?? covered.has(row.sourceId)).length;
  return {
    source: request.source,
    scanned: samples.length,
    draftable: samples.filter((item) => item.status === "pending").length,
    importedCount: samples.filter((item) => item.status !== "pending").length,
    samples,
    totals: {
      matches: rows.length,
      ready: rows.length - imported,
      imported,
      ...(hiddenCount ? { hidden: hiddenCount } : {}),
    },
    ...(outdated?.length ? { outdated } : {}),
    truncated: page.hasMore,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  };
}

export async function previewPackageLorebooks(
  request: LtmLorebookPreviewRequest,
  root: string,
): Promise<LtmLorebookPreviewResponse> {
  const sourceScope = requestedSourceScope(request);
  const matchExisting = await existingMatcher(new LongTermMemoryStorage(root));
  const allBooks = normalizeLorebooks(await getPackageResources().listLorebooks());
  const matchingBooks = allBooks
    .map((book) => {
      const bookMatches = matchesQuery(
        {
          sourceId: book.id,
          title: book.name,
          sourceText: [book.description, book.category, ...book.tags].join("\n"),
          summary: book.description,
        },
        request.query,
      );
      const rows = book.candidates
        .filter(
          (row) =>
            (!request.mode || row.modes.includes(request.mode)) &&
            candidateVisibleInScope(row, sourceScope) &&
            (bookMatches || matchesQuery(row, request.query)),
        )
        .map((row) => mode(row, importedSourceMode(row.provenance.kind, request.mode)));
      const imported = rows.filter((row) => matchExisting(row)).length;
      return {
        ...book,
        candidates: rows,
        totals: {
          entries: new Set(rows.map((row) => row.lorebookEntryId)).size,
          candidates: rows.length,
          pending: rows.length - imported,
          imported,
        },
      };
    })
    .filter((book) => !normalizedSearchText(request.query ?? "") || book.candidates.length > 0);
  // An empty book occupies one position, so it remains browsable without an
  // independent book cap. A large entry can continue in the next page.
  const positions = matchingBooks.flatMap((book) =>
    book.candidates.length
      ? book.candidates.map((candidate) => ({ book, candidate: candidate as Candidate | null }))
      : [{ book, candidate: null }],
  );
  const page = previewPage(
    positions,
    request,
    "lorebook-groups",
    ({ book, candidate }) => `${book.id}\0${candidate?.sourceId ?? ""}`,
  );
  const pageBooks = new Map<string, typeof page.items>();
  for (const position of page.items) {
    const rows = pageBooks.get(position.book.id) ?? [];
    rows.push(position);
    pageBooks.set(position.book.id, rows);
  }
  const books = [...pageBooks.values()].map((positions) => {
    const book = positions[0]!.book;
    const grouped = new Map<string, LtmLorebookPreviewResponse["books"][number]["entries"][number]>();
    for (const { candidate } of positions) {
      if (!candidate) continue;
      const id = candidate.lorebookEntryId!;
      const entry = grouped.get(id) ?? { id, name: candidate.lorebookEntryName!, candidates: [], candidateCount: 0 };
      entry.candidates.push(previewSample(candidate, matchExisting(candidate)));
      entry.candidateCount = entry.candidates.length;
      grouped.set(id, entry);
    }
    const entries = [...grouped.values()];
    const samples = entries.flatMap((entry) => entry.candidates);
    const imported = samples.filter((sample) => sample.status === "imported").length;
    return {
      id: book.id,
      name: book.name,
      description: book.description.length > 600 ? `${book.description.slice(0, 597)}...` : book.description,
      category: book.category,
      tags: book.tags,
      scope: book.scope,
      entries,
      counts: { entries: entries.length, candidates: samples.length, pending: samples.length - imported, imported },
      totals: book.totals,
    };
  });
  const counts = (values: typeof books) =>
    values.reduce(
      (result, book) => {
        const count = book.counts;
        return {
          entries: result.entries + count.entries,
          candidates: result.candidates + count.candidates,
          pending: result.pending + count.pending,
          imported: result.imported + count.imported,
        };
      },
      { entries: 0, candidates: 0, pending: 0, imported: 0 },
    );
  const totals = matchingBooks.reduce(
    (sum, book) => ({
      entries: sum.entries + book.totals.entries,
      candidates: sum.candidates + book.totals.candidates,
      pending: sum.pending + book.totals.pending,
      imported: sum.imported + book.totals.imported,
    }),
    { entries: 0, candidates: 0, pending: 0, imported: 0 },
  );
  const outdated =
    request.cursor || request.query
      ? undefined
      : outdatedSourceNotes(
          "lorebooks",
          allBooks.flatMap((book) => book.candidates),
          matchExisting,
          sourceScope,
          new Map(),
        );
  return {
    counts: { books: books.length, ...counts(books) },
    books,
    totals: { books: matchingBooks.length, ...totals },
    ...(outdated?.length ? { outdated } : {}),
    truncated: page.hasMore,
    hasMore: page.hasMore,
    nextCursor: page.nextCursor,
  };
}

export async function sourcePackageDetails(
  request: LtmSourceDetailsRequest,
  root: string,
): Promise<LtmSourceDetailsResponse> {
  const sourceScope = requestedSourceScope(request),
    matchExisting = await existingMatcher(new LongTermMemoryStorage(root)),
    rows = await candidates(
      {
        source: request.source,
        sourceScope,
        mode: request.mode,
        chatId: request.chatId,
        includeOutOfScope: sourceScope !== undefined,
      },
      new Set(request.sourceIds),
      await chatPieces(request.source, matchExisting, root),
    ),
    details = rows.flatMap((row) => {
      const existing = matchExisting(row);
      return candidateVisibleInScope(row, sourceScope)
        ? [{ ...previewSample(row, existing), content: row.sourceText.slice(0, 500_000) }]
        : [];
    }),
    resolvedIds = new Set(details.map((detail) => detail.sourceId));
  return {
    source: request.source,
    details,
    missingSourceIds: request.sourceIds.filter((sourceId) => !resolvedIds.has(sourceId)),
  };
}

/** A written source that this import does not extract. */
function notExtracted(item: ImportedSourceItem): LtmImportSourceNotesResponse["imported"][number] {
  return {
    sourceId: item.sourceId,
    title: item.title,
    note: item.note,
    created: item.created,
    sourceWriteStatus: item.created ? "created" : "refreshed",
    extractionMode: item.extractionMode,
    extractionStatus: "not_started",
    extractionMethod: "none",
    retryable: false,
    draft: null,
    diagnostics: [],
    outcome: {
      state: "no_suggestions_created",
      incomplete: false,
      totalCandidates: 0,
      keptUnits: 0,
      droppedUnits: 0,
      droppedCandidates: [],
      droppedCandidateDetailsTruncated: false,
    },
    accounting: {
      providerCandidates: 0,
      normalizedAdditions: 0,
      parserRejections: 0,
      validationRejections: 0,
      deduplications: 0,
      keptUnits: 0,
    },
    appliedMutationIds: [],
    skippedMutationIds: [],
  };
}

export async function importPackageInterop(
  request: LtmImportSourceNotesRequest,
  root: string,
  signal: AbortSignal,
  /**
   * keepPendingDrafts (background import): skip a source whose draft from the same text still waits in Review, and
   * send a read that keeps far fewer memories than the last read of the same text to Review.
   * keepStoredDestination (background import): a source already imported keeps the destination its note stores
   * instead of conflicting with the request's.
   */
  options: { keepPendingDrafts?: boolean; keepStoredDestination?: boolean } = {},
): Promise<LtmImportSourceNotesResponse> {
  const chat = request.chatId ? await getPackagePersistence().getChat(request.chatId) : null;
  if (request.chatId && !chat) throw new LtmServiceError("Chat not found", 404, "ltm_chat_not_found");
  if (request.destinationScope && isGlobalLtmScope(request.destinationScope))
    throw new LtmServiceError(
      "Choose at least one destination for imported memories.",
      400,
      "ltm_destination_scope_required",
    );
  const sourceScope = requestedSourceScope(request),
    legacyScopeRequest = request.sourceScope === undefined && request.scope !== undefined,
    legacyDestinationScope =
      legacyScopeRequest && request.scope && !isGlobalLtmScope(request.scope) ? request.scope : undefined,
    destinationScope =
      request.destinationScope ??
      (legacyScopeRequest ? legacyDestinationScope : chat ? resolveChatLtmWriteScope(chat) : undefined),
    operationId = globalThis.crypto.randomUUID(),
    selected = new Set(request.sourceIds),
    storage = new LongTermMemoryStorage(root),
    matchExisting = await existingMatcher(storage),
    extractionConfig = await getLtmExtractionConfig(root, request.mode),
    candidateRows = await candidates(
      { ...request, sourceScope, includeOutOfScope: sourceScope !== undefined },
      selected,
      await chatPieces(request.source, matchExisting, root),
    ),
    visibleRows = candidateRows.filter((row) => candidateVisibleInScope(row, sourceScope)),
    resolvedIds = new Set(visibleRows.map((item) => item.sourceId)),
    missingSourceIds = request.sourceIds.filter((id) => !resolvedIds.has(id)),
    candidateResolution = resolveImportCandidates(visibleRows),
    rows = candidateResolution.rows,
    writeFailures: LtmImportSourceNotesResponse["writeFailures"] = candidateResolution.conflicts.map((row) => {
      const title = row.title.slice(0, 240);
      return {
        sourceId: row.sourceId,
        title,
        sourceWriteStatus: "failed" as const,
        extractionStatus: "not_started" as const,
        retryable: false,
        error: {
          code: "ltm_source_identity_conflict" as const,
          message: `Source ${title} has multiple records with different content for the same source ID.`,
        },
      };
    }),
    conflictingSourceIds = new Set<string>();
  throwIfAborted(signal);
  if (!destinationScope && rows.some((row) => !chat && !legacyScopeRequest && !isGlobalLtmScope(row.scope)))
    throw new LtmServiceError(
      "Choose a destination before importing scoped memories.",
      400,
      "ltm_destination_scope_required",
    );
  // A Game Mode session needs no model, unless the extraction agent is set to read them.
  const deterministic = (row: Candidate) =>
    Boolean(row.deterministicSourceText) &&
    row.extractionMode === "game" &&
    !extractionConfig.useExtractionAgentOnGameMode;
  const useExtractionAgent = rows.some(
    (row) =>
      row.extractionMode !== "game" ||
      !row.sourceId.includes(":game-session-") ||
      extractionConfig.useExtractionAgentOnGameMode,
  );
  let languageModel = null;
  if (request.extract && useExtractionAgent) {
    languageModel = await resolvePackageLanguageModel({
      connectionId: request.connectionId ?? extractionConfig.connectionId,
      chatConnectionId: chat?.connectionId ?? null,
      model: request.model,
    });
  }
  throwIfAborted(signal);
  const written: ImportedSourceItem[] = [];
  // Sources whose text and context did not change, only their title or message range: not read again.
  const relabelled = new Set<string>();
  const storedDestinations = new Map<string, LtmScope>();
  const relabelCandidates = new Map<
    string,
    { noteId: string; fingerprint: NonNullable<LtmNote["extractionFingerprint"]> }
  >();
  for (const row of rows) {
    const existing = destinationScope ? matchExisting(row) : undefined;
    if (!destinationScope || !existing) continue;
    const existingDestinationScope =
      existing.destinationScope ?? existing.extractionFingerprint?.scope ?? existing.scope;
    if (scopeKey(existingDestinationScope) === scopeKey(destinationScope)) continue;
    if (options.keepStoredDestination) storedDestinations.set(row.sourceId, existingDestinationScope);
    else {
      conflictingSourceIds.add(row.sourceId);
      writeFailures.push({
        sourceId: row.sourceId,
        title: row.title,
        sourceWriteStatus: "failed",
        extractionStatus: "not_started",
        retryable: false,
        error: {
          code: "ltm_source_destination_conflict",
          message: `Source ${row.title} is already imported with a different destination. Manage its availability in Memory Vault.`,
        },
      });
    }
  }
  // Each chat's World State is read once per import.
  const chatStoryTimeSources = new Map<string, Promise<LtmChatStoryTimeSources>>();
  const storyTimeSources = ({ chat, messages }: NonNullable<Candidate["storyTimeChat"]>) => {
    let sources = chatStoryTimeSources.get(chat.id);
    if (!sources)
      chatStoryTimeSources.set(
        chat.id,
        (sources = (async () =>
          loadChatStoryTimeSources(chat, typeof messages === "function" ? await messages() : messages))()),
      );
    return sources;
  };
  // A summary's date is extra: a chat that cannot be read leaves the summary undated, and it still imports.
  const summaryStoryTime = async (row: Candidate) => {
    try {
      return stampSummaryStoryTime(
        row.summaryEntry!,
        row.sourceText,
        row.storyTimeChat ? await storyTimeSources(row.storyTimeChat) : undefined,
      );
    } catch (error) {
      logger.warn("[ltm] Could not read the messages of %s for its story date: %s", row.sourceId, String(error));
      return undefined;
    }
  };
  for (const row of rows) {
    if (conflictingSourceIds.has(row.sourceId)) continue;
    try {
      const rowDestination = storedDestinations.get(row.sourceId) ?? destinationScope,
        sourceNoteScope = isChatSource(row.provenance.kind) ? { chatIds: [row.provenance.sourceId] } : row.scope,
        scope = withMergedLtmScopeLinks(sourceNoteScope, rowDestination ?? row.scope),
        input = {
          id: row.sourceNoteId,
          title: row.title,
          type: "source" as const,
          status: "active" as const,
          modes: row.modes,
          scope,
          ...(rowDestination ? { destinationScope: rowDestination } : {}),
          tags: ["source_summary", row.sourceTag, ...row.importTags],
          keywords: [],
          links: [],
          provenance: row.provenance,
          sections: {
            source: {
              text: row.sourceText,
              updatedAt: nowIso(),
              confidence: 0.8,
              evidence: row.evidence,
            },
          },
        },
        stamp = row.summaryEntry
          ? await summaryStoryTime(row)
          : row.messageIds && row.storyTimeChat
            ? stampPieceStoryTime(
                { messageIds: row.messageIds, sourceText: row.sourceText },
                await storyTimeSources(row.storyTimeChat),
              )
            : undefined,
        found = matchExisting(row),
        existing =
          found && found.id !== row.sourceNoteId ? await storage.renameNoteId(found.id, row.sourceNoteId) : found,
        // A date the user typed is never replaced (mergeStoryTime), so the merge reads the note under the vault lock
        // (updateNote joins it) and not as the import's start found it.
        note = existing
          ? await withLtmVaultLock(root, async () => {
              const storyTime = mergeStoryTime(((await storage.getNote(existing.id)) ?? existing).storyTime, stamp);
              return storage.updateNote(existing.id, {
                title: row.title,
                status: "active",
                modes: request.modes ?? (request.mode ? [request.mode] : undefined) ?? existing.modes ?? row.modes,
                scope,
                ...(rowDestination ? { destinationScope: rowDestination } : {}),
                tags: Array.from(new Set([...existing.tags, ...input.tags])),
                provenance: row.provenance,
                sections: { ...existing.sections, source: input.sections.source },
                ...(storyTime ? { storyTime } : {}),
              });
            })
          : // ponytail: createNote's draft schema drops storyTime, so a new dated note takes a second write; if that
            // write fails, the note stays undated and the row reports failed for a retry. Upgrade path: let the draft
            // schema carry storyTime.
            await storage
              .createNote(input)
              .then((created) => (stamp ? storage.updateNote(created.id, { storyTime: stamp }) : created));
      const previousFingerprint = existing?.extractionFingerprint;
      // Only a background import skips; a manual import is an explicit read and always extracts.
      if (request.extract && options.keepPendingDrafts && previousFingerprint) {
        const refreshed = extractionFingerprintForLtmSourceNote(note, {
          extractionMode: previousFingerprint.extractionMode,
        });
        if (
          refreshed.sourceHash !== previousFingerprint.sourceHash &&
          extractionFingerprintsMatchSourceText(previousFingerprint, refreshed)
        ) {
          relabelCandidates.set(row.sourceId, { noteId: note.id, fingerprint: refreshed });
        }
      }
      written.push({
        sourceId: row.sourceId,
        title: row.title,
        note,
        created: !existing,
        extractionMode: row.extractionMode,
        ...(deterministic(row) ? { deterministicSourceText: row.deterministicSourceText } : {}),
        ...(row.previousPiece ? { previousPiece: row.previousPiece } : {}),
      });
    } catch (error) {
      // An unexpected failure's message can carry file paths or library internals, so it stays in the server log.
      if (!(error instanceof LtmServiceError))
        logger.error(error, "[ltm] Failed to write imported source %s", row.sourceId);
      writeFailures.push({
        sourceId: row.sourceId,
        title: row.title,
        sourceWriteStatus: "failed",
        extractionStatus: "not_started",
        retryable: true,
        error: {
          code: "source_write_failed",
          message:
            error instanceof LtmServiceError
              ? error.message
              : "Failed to write imported source note. Details are in the server log.",
        },
      });
    }
  }
  // A background import leaves a source alone while a draft read from the same text and context waits in Review:
  // extracting it again would supersede that draft with a second attempt. Changed text or context makes the draft
  // stale, so the source is extracted.
  const waiting =
      request.extract && options.keepPendingDrafts && written.length
        ? (await new LongTermMemoryDraftStore(root).listDrafts({ status: "pending" })).filter(
            (draft) => draft.mutations.length && draft.source.extractionFingerprint,
          )
        : [],
    // A pending draft is bound to the old fingerprint; refreshing it would leave that draft stale, so those sources are read.
    refreshed = await Promise.all(
      [...relabelCandidates].map(async ([sourceId, { noteId, fingerprint }]) => {
        if (waiting.some((draft) => draft.source.sourceNoteId === noteId)) return;
        await storage.updateNote(noteId, { extractionFingerprint: fingerprint });
        relabelled.add(sourceId);
      }),
    ),
    toExtract = request.extract
      ? written.filter(
          (item) =>
            !relabelled.has(item.sourceId) &&
            !waiting.some(
              (draft) =>
                draft.source.sourceNoteId === item.note.id &&
                isLtmSourceExtractionFingerprintCurrent(item.note, draft.source.extractionFingerprint!),
            ),
        )
      : [],
    extracted = new Map(
      (toExtract.length
        ? await processLongTermMemorySourceBatch({
            items: toExtract,
            languageModel,
            mode: request.mode,
            modes: request.modes,
            instruction: request.instruction,
            operationId,
            chatId: request.chatId,
            signal,
            // An import of only the open chat follows that chat's "Memories from this chat" choice when it has one.
            applyLowRisk:
              request.applyLowRisk ??
              (chat &&
              rows.length > 0 &&
              rows.every((row) => isChatSource(row.provenance.kind) && row.provenance.sourceId === chat.id)
                ? resolveLtmChatMemories(parseLtmChatMetadata(chat.metadata), extractionConfig).autoAccept
                : extractionConfig.autoAcceptSafeChanges),
            keepPendingDrafts: options.keepPendingDrafts,
            concurrency: request.importConcurrency ?? 3,
            root,
          })
        : []
      ).map((result) => [result.sourceId, result]),
    ),
    // A background import does not report a piece its batch stopped before starting, so the job does not hold it back.
    results = written.flatMap((item) => {
      const result = extracted.get(item.sourceId);
      if (result) return [result];
      return options.keepPendingDrafts && toExtract.includes(item) ? [] : [notExtracted(item)];
    }),
    cancelled = results.filter((item) => item.extractionStatus === "cancelled").length,
    failed = results.filter((item) => item.extractionStatus === "failed").length,
    succeeded = results.filter((item) => item.extractionStatus === "succeeded").length,
    hasIncomplete = results.some((item) => item.extractionStatus === "incomplete");
  const counts = {
      requested: request.sourceIds.length,
      sourceNotesWritten: written.length,
      succeeded,
      failed,
      cancelled,
      missing: missingSourceIds.length,
      sourceWriteFailed: writeFailures.length,
    },
    incomplete = counts.failed + counts.cancelled + counts.missing + counts.sourceWriteFailed,
    batchStatus =
      incomplete === 0 && !hasIncomplete
        ? ("success" as const)
        : counts.succeeded || hasIncomplete
          ? ("partial_success" as const)
          : counts.cancelled && !counts.failed && !counts.missing && !counts.sourceWriteFailed
            ? ("cancelled" as const)
            : ("failed" as const);
  // The pass hides only pieces this or an earlier import extracted, so failed and cancelled pieces stay visible. The
  // notes are already written, so a failure here only leaves the messages visible until the next import.
  if (request.source === "messages" && written.length)
    await hideImportedChatMessages(root, new Set(rows.map((row) => row.provenance.sourceId))).catch((error) =>
      logger.warn(error, "[ltm] Could not hide imported chat messages from the AI"),
    );
  return {
    operationId,
    batchStatus,
    source: request.source,
    imported: results,
    writeFailures,
    missingSourceIds,
    counts,
  };
}
