import {
  ltmNoteIdSchema,
  type LtmResolvedGlobalSettings,
  type LtmTryLeftOut,
  type LtmTryMemory,
  type LtmTryReason,
  type LtmTrySettingsRequest,
  type LtmTrySettingsResult,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  LTM_RECALL_SETTING_KEYS,
  ltmChatOwnRecallSettings,
  resolveLongTermMemoryRecallSettings,
  type LtmRecallSettingKey,
  type ResolvedLongTermMemoryRecallSettings,
} from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import { getLtmChatDisplayName, normalizeLtmChatCharacterIds, parseLtmChatMetadata } from "../identity/chat-scope.js";
import { readLtmDebugLog } from "../maintenance/debug-log.js";
import {
  getPackagePersistence,
  resolvePackageEmbeddingAdapter,
  type PackageEmbeddingAdapter,
} from "../package-runtime.js";
import { readLtmHiddenMessages } from "../persistence/hidden-messages.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { getLtmGlobalSettings } from "../settings.js";
import { PROFESSOR_MARI_CHARACTER_ID } from "../sources/interop.js";
import { stableStringify } from "./chunking.js";
import { recallForReply, type RecallChat } from "./generation-injection.js";

const CHATS_LISTED = 100;
const MESSAGES_LISTED = 20;
const NEXT_LISTED = 3;
// Every rejection is kept, so a dropped memory always has its reason; the search ranks the same with or without them.
const REJECTED_ROWS = Number.MAX_SAFE_INTEGER;
const EXCERPT_CHARS = 300;

type ChatMessage = Awaited<ReturnType<ReturnType<typeof getPackagePersistence>["listMessages"]>>[number];
type Found = NonNullable<Awaited<ReturnType<typeof recallForReply>>>;

const newest = <T>(items: readonly T[], matches: (item: T) => boolean) => [...items].reverse().find(matches);
const listed = (value: unknown, id: string) => Array.isArray(value) && value.includes(id);

/**
 * The messages a reply after `messages` would be sent, as the Engine picks them: from the last conversation start, and
 * without what is hidden from the AI or from the characters who reply. `shown` stays in whatever its flags say.
 * ponytail: the Engine also resolves macros and adds attachment notes to a message's text, and in Conversation chats
 * the date, time and speaker, without the days a summary covers. A package cannot repeat that, so such a window can
 * match a little differently. Upgrade path: an Engine call that returns the window.
 */
function replyWindow(messages: ChatMessage[], chat: RecallChat, characterIds: string[], shown: ReadonlySet<string>) {
  const only = characterIds.length === 1 ? characterIds[0]! : null;
  const start = messages
    .map((message) => {
      const extra = parseLtmChatMetadata(message.extra);
      return (
        extra.isConversationStart === true || (only !== null && listed(extra.conversationStartForCharacterIds, only))
      );
    })
    .lastIndexOf(true);
  return messages.slice(Math.max(0, start)).filter((message) => {
    if (shown.has(message.id)) return true;
    const extra = parseLtmChatMetadata(message.extra);
    if (extra.hiddenFromAI === true && chat.mode !== "game") return false;
    return !characterIds.some((id) => listed(extra.hiddenFromAICharacterIds, id));
  });
}

/**
 * How many messages the chat's own "Context Message Limit" lets a reply see; none while Advanced Memory sizes it.
 * ponytail: the plain limit only. The Engine also brings back up to ten pinned messages, drops old ones in steps when
 * the chat asks for that, and caps a roleplay's already summarized ones, which matters when recall reads more
 * messages than those leave. Upgrade path: the same Engine call as for the window.
 */
function contextLimit(chat: RecallChat, metadata: Record<string, unknown>) {
  const limit = Math.floor(Number(metadata.contextMessageLimit) || 0);
  const sizedByMemory =
    (chat.mode === "roleplay" || chat.mode === "game") &&
    parseLtmChatMetadata(metadata.advancedMemory).enabled === true;
  return limit > 0 && !sizedByMemory ? limit : Infinity;
}

/**
 * The logged recall that searched with this message: the named one, else the newest. Older log entries do not name
 * their message.
 */
async function loggedRecall(root: string, chatId: string, messageId: string, operationId?: string) {
  const event = newest(
    await readLtmDebugLog({ phase: "retrieval" }, root),
    (entry) =>
      entry.action === "recall_explanation" &&
      entry.details?.chatId === chatId &&
      entry.details.queryMessageId === messageId &&
      (!operationId || entry.operationId === operationId),
  );
  const selected = event?.details?.selected;
  if (!event || !Array.isArray(selected)) return null;
  const threshold = Number(event.details?.scoreThreshold) || 0;
  return {
    // The log lists the first memories only, so what it leaves out cannot be told from what the reply never got.
    incomplete: Number(event.counts?.selected) > selected.length,
    targeted: event.details?.exclusiveCharacterTargeting === true,
    usedTokens: Number(event.counts?.usedTokens) || 0,
    maxTokens: Number(event.details?.maxTokens) || 0,
    memories: byNote(
      selected.flatMap((row: { noteId?: unknown; relevanceScore?: unknown }) =>
        ltmNoteIdSchema.safeParse(row?.noteId).success
          ? [{ noteId: row.noteId as string, title: null, relevance: Number(row.relevanceScore) || 0 }]
          : [],
      ),
      threshold,
    ),
  };
}

/** One row per memory: recall adds sections, and the best one says how well its memory matches. */
function byNote(rows: Array<Omit<LtmTryMemory, "linked">>, threshold: number): LtmTryMemory[] {
  const memories = new Map<string, LtmTryMemory>();
  for (const row of rows) {
    const relevance = Math.max(row.relevance, memories.get(row.noteId)?.relevance ?? 0);
    memories.set(row.noteId, { ...row, relevance, linked: relevance < threshold });
  }
  return [...memories.values()];
}

const reasonOf = (rejection: string): LtmTryReason =>
  rejection === "score_threshold"
    ? "threshold"
    : rejection === "duplicate_text"
      ? "duplicate"
      : rejection === "missing_chunk"
        ? "unmatched"
        : "room";

function summarize(found: Found | null, recall: ResolvedLongTermMemoryRecallSettings) {
  const threshold = recall.scoreThreshold ?? 0;
  const chunks = found?.artifact?.chunks ?? [];
  const row = (item: Found["retrieval"]["chunks"][number]) => ({
    noteId: item.chunk.noteId,
    title: item.chunk.title ?? null,
    relevance: item.relevanceScore,
  });
  const memories = byNote(chunks.map(row), threshold);
  const leftOut = new Map<string, LtmTryLeftOut>();
  const candidates = [
    // What the prompt's own text left no room for was found and ranked first.
    ...(found?.retrieval.chunks ?? [])
      .filter((item) => !chunks.includes(item))
      .map((item) => ({ ...row(item), reason: "room" as const })),
    ...(found?.retrieval.rejected ?? []).flatMap((item) =>
      item.noteId
        ? [
            {
              noteId: item.noteId,
              title: null,
              relevance: item.relevanceScore,
              reason: reasonOf(item.rejectionReason),
            },
          ]
        : [],
    ),
  ];
  for (const candidate of candidates)
    if (!memories.some(({ noteId }) => noteId === candidate.noteId) && !leftOut.has(candidate.noteId))
      leftOut.set(candidate.noteId, { ...candidate, linked: false });
  return {
    memories,
    leftOut,
    usedTokens: found?.artifact?.estimatedTokens ?? 0,
    maxTokens: recall.budgetTokens ?? 0,
  };
}

/**
 * Which memories a chat message brings up with recall settings that are not saved, next to what the saved ones bring
 * up or what the logged reply got. It runs a reply's own recall but records none: no usage, receipt or log entry.
 * Like any search, it can refresh an index that is out of date. Null when the requested chat does not exist.
 */
export async function tryLtmRecallSettings(input: {
  root: string;
  request: LtmTrySettingsRequest;
  signal?: AbortSignal;
}): Promise<LtmTrySettingsResult | null> {
  const { root, request } = input;
  const persistence = getPackagePersistence();
  const allChats = (await persistence.listChats())
    .filter((chat) => !normalizeLtmChatCharacterIds(chat.characterIds).includes(PROFESSOR_MARI_CHARACTER_ID))
    .sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
  const chatId = request.chatId ?? allChats[0]?.id;
  const chat = chatId && allChats.some(({ id }) => id === chatId) ? await persistence.getChat(chatId) : null;
  if (!chat && request.chatId) return null;
  const chats = allChats
    .filter((entry, index) => index < CHATS_LISTED || entry.id === chatId)
    .map((entry) => ({
      id: entry.id,
      name: getLtmChatDisplayName(entry) || entry.id,
      ownSettings: ltmChatOwnRecallSettings(parseLtmChatMetadata(entry.metadata)).length > 0,
    }));
  const empty = { chats, messages: [], messageMissing: false, message: null, replyAs: null };
  if (!chat) return { ...empty, chat: null, result: null, compared: null };

  const metadata = parseLtmChatMetadata(chat.metadata);
  const saved = await getLtmGlobalSettings(root);
  const edited: LtmResolvedGlobalSettings = { ...saved, ...request.settings };
  const resolve = (globalSettings: LtmResolvedGlobalSettings, chatMetadata = metadata) =>
    resolveLongTermMemoryRecallSettings({ chatMode: chat.mode, chatMetadata, globalSettings });
  const recall = resolve(edited);
  const savedRecall = resolve(saved);
  // A style is its four weights, so naming the same weights "custom" is no change.
  const differs = (
    a: ResolvedLongTermMemoryRecallSettings,
    b: ResolvedLongTermMemoryRecallSettings,
    key: LtmRecallSettingKey,
  ) => (key === "recallStyle" ? stableStringify(a.weights) !== stableStringify(b.weights) : a[key] !== b[key]);
  const changed = LTM_RECALL_SETTING_KEYS.filter((key) => differs(recall, savedRecall, key));
  const chatResult = {
    id: chat.id,
    own: ltmChatOwnRecallSettings(metadata),
    unaffected: LTM_RECALL_SETTING_KEYS.filter(
      (key) => !changed.includes(key) && differs(resolve(edited, {}), resolve(saved, {}), key),
    ),
    settings: {
      budgetTokens: recall.budgetTokens ?? edited.longTermMemoryBudgetTokens,
      scoreThreshold: recall.scoreThreshold ?? 0,
      recallStyle: recall.recallStyle,
      contextMessages: recall.contextMessages,
      includeResolved: recall.includeResolved,
    },
  };

  const messages = await persistence.listMessages(chat.id);
  const characterIds = normalizeLtmChatCharacterIds(chat.characterIds);
  const nobody: ReadonlySet<string> = new Set();
  const visible = replyWindow(messages, chat, characterIds, nobody);
  const numberOf = new Map(messages.map((message, index) => [message.id, index + 1]));
  const typed = request.text;
  const requested = request.messageId ? messages.find((message) => message.id === request.messageId) : undefined;
  const chosen =
    typed === undefined
      ? (requested ?? newest(visible, (message) => message.role === "user") ?? visible.at(-1))
      : undefined;
  const offered = visible.filter((message) => message.role === "user").slice(-MESSAGES_LISTED);
  if (requested && !offered.includes(requested)) offered.push(requested);
  const listing = {
    chats,
    chat: chatResult,
    messages: offered
      .map((message) => ({ id: message.id, number: numberOf.get(message.id)!, at: message.createdAt }))
      .sort((a, b) => b.number - a.number),
    messageMissing: Boolean(request.messageId && !requested),
  };
  if (typed === undefined ? !chosen : !typed.trim())
    return { ...listing, message: null, replyAs: null, result: null, compared: null };

  const past = chosen ? messages.slice(0, numberOf.get(chosen.id)!) : messages;
  const later = chosen ? messages.slice(past.length) : [];
  const answer = later.find((message) => message.role === "assistant" || message.role === "user");
  const reply = answer?.role === "assistant" ? answer : undefined;
  const logged = chosen ? await loggedRecall(root, chat.id, chosen.id, request.operationId) : null;
  // When a group's characters reply one at a time, the Engine recalls for the one who replies: here the one who did,
  // else the one who spoke last.
  const speaker = (reply ?? newest(past, (message) => message.role === "assistant"))?.characterId ?? null;
  const oneAtATime = logged ? logged.targeted : metadata.groupChatMode === "individual";
  const replyAs = oneAtATime && characterIds.length > 1 && speaker && characterIds.includes(speaker) ? speaker : null;
  const responders = replyAs ? [replyAs] : characterIds;
  // Messages this package hid after importing them were still visible when an older reply was written. When each was
  // hidden is not recorded, so the panel says the preview can differ once it has brought one back.
  const shownThen = later.length ? Object.values((await readLtmHiddenMessages(root))[chat.id] ?? {}).flat() : [];
  const sent = replyWindow(past, chat, responders, new Set([...(chosen ? [chosen.id] : []), ...shownThen]));
  const window = sent.map((message) => ({ role: message.role, content: message.agentContent ?? message.content }));
  if (typed !== undefined) window.push({ role: "user", content: typed });
  window.splice(0, window.length - contextLimit(chat, metadata));
  const now = new Set(replyWindow(past, chat, responders, new Set(chosen ? [chosen.id] : [])));
  // Only what is searched counts: the last of the window, less the typed message's place.
  const searched = Math.min(window.length, recall.contextMessages) - (typed === undefined ? 0 : 1);
  const hiddenSince = sent.slice(sent.length - searched).some((message) => !now.has(message));

  // Both searches of a comparison often ask for the same text, which can be a paid request: the second one shares it.
  const embeddings = await resolvePackageEmbeddingAdapter();
  const asked = new Map<string, ReturnType<PackageEmbeddingAdapter["embed"]>>();
  const embeddingAdapter = embeddings && {
    spaceId: embeddings.spaceId,
    label: embeddings.label,
    embed: (...args: Parameters<PackageEmbeddingAdapter["embed"]>) => {
      const key = JSON.stringify([args[0], args[2]]);
      const vectors = asked.get(key) ?? embeddings.embed(...args);
      asked.set(key, vectors);
      return vectors;
    },
  };
  const search = (settings: ResolvedLongTermMemoryRecallSettings) =>
    recallForReply({
      root,
      chat,
      characterIds: responders,
      messages: window,
      recall: settings,
      explain: true,
      rejectedLimit: REJECTED_ROWS,
      embeddingAdapter,
      signal: input.signal,
    });
  const result = summarize(await search(recall), recall);
  const before = changed.length
    ? summarize(await search(savedRecall), savedRecall)
    : logged?.incomplete
      ? null
      : logged;

  // A memory that was added before is listed as dropped, so it is not also next in line.
  const beforeIds = new Set(before?.memories.map(({ noteId }) => noteId));
  const next = [...result.leftOut.values()]
    .filter(({ noteId, reason }) => (reason === "threshold" || reason === "room") && !beforeIds.has(noteId))
    .slice(0, NEXT_LISTED);
  const notes = await new LongTermMemoryStorage(root).getNotesByIds([
    ...new Set([...result.memories, ...next, ...(before?.memories ?? [])].map(({ noteId }) => noteId)),
  ]);
  const titled = <T extends LtmTryMemory>(memory: T): T => ({
    ...memory,
    title: notes.get(memory.noteId)?.title ?? memory.title,
  });
  const whyDropped = (memory: LtmTryMemory): LtmTryLeftOut => {
    const row = result.leftOut.get(memory.noteId);
    const status = notes.get(memory.noteId)?.status;
    const reason: LtmTryReason =
      row?.reason ??
      (!status
        ? "deleted"
        : status === "archived"
          ? "archived"
          : status === "resolved" && !recall.includeResolved
            ? "resolved"
            : "unmatched");
    return { ...titled(memory), relevance: row?.relevance ?? memory.relevance, linked: false, reason };
  };
  return {
    ...listing,
    message: {
      id: chosen?.id ?? null,
      number: chosen ? numberOf.get(chosen.id)! : null,
      role: chosen?.role ?? "user",
      characterId: chosen?.characterId ?? null,
      text: (chosen?.content ?? typed ?? "").trim().slice(0, EXCERPT_CHARS),
      before: Math.min(window.length, recall.contextMessages) - 1,
      replyNumber: reply ? numberOf.get(reply.id)! : null,
      hiddenSince,
    },
    replyAs,
    result: {
      memories: result.memories.map(titled),
      usedTokens: result.usedTokens,
      maxTokens: result.maxTokens,
      next: next.map(titled),
    },
    compared: before && {
      with: changed.length ? "saved" : "reply",
      memories: before.memories.map(titled),
      usedTokens: before.usedTokens,
      maxTokens: before.maxTokens,
      dropped: before.memories
        .filter(({ noteId }) => !result.memories.some((memory) => memory.noteId === noteId))
        .map(whyDropped),
    },
  };
}
