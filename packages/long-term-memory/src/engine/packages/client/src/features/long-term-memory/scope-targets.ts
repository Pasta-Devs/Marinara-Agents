import type { LtmMode, LtmScope } from "../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmScopeChatIds,
  getLtmScopeGroupIds,
  getLtmScopePersonaIds,
} from "../../../../shared/src/features/agents/long-term-memory/scope.js";
import { uniqueStrings } from "../../../../shared/src/features/agents/long-term-memory/utils.js";

export type ScopeTargetChat = {
  id: string;
  label: string;
  mode: LtmMode;
  groupId: string | null;
  personaId: string | null;
  characterIds: string[];
  chatName?: string | null;
  /** A branch only: the chat it was made from, and its own title numbered within that chat. */
  branchPlace?: { chat: string; label: string };
};
export type ScopeTargetGroup = {
  id: string;
  label: string;
  chatIds: string[];
  /** A group of branches only: named after the chat they were made from, when that differs from `label`. */
  placeLabel?: string;
};
export type ScopeTargetCharacter = {
  id: string;
  label: string;
  /** The card's name without the "(1)" that tells same-name cards apart in a picker. */
  name?: string;
  comment?: string;
};
export type ScopeTargetPersona = {
  id: string;
  label: string;
  comment?: string;
};
export type ScopeTargetLocalCharacter = {
  id: string;
  label: string;
  comment?: string;
  familyId: string;
};
export type ScopeTargets = {
  currentScope: LtmScope | null;
  chats: ScopeTargetChat[];
  groups: ScopeTargetGroup[];
  characters: ScopeTargetCharacter[];
  personas: ScopeTargetPersona[];
  localCharacters: ScopeTargetLocalCharacter[];
  memoryPresence?: LtmScope[] | null;
};
export type ScopeIndexes = {
  chatsById: Map<string, ScopeTargetChat>;
  characterIdsByChatId: Map<string, Set<string>>;
  chatsByCharacterId: Map<string, ScopeTargetChat[]>;
};

/** A chat's place name in two parts: a branch's chat and its own title. `chat` is left out when it would only repeat the title. */
export function chatPlaceParts(
  chat: Pick<ScopeTargetChat, "label" | "chatName" | "branchPlace"> & { groupId?: string | null },
): { chat?: string; label: string } {
  if (chat.branchPlace) {
    const { chat: root, label } = chat.branchPlace;
    return root.trim() === label.trim() ? { label } : chat.branchPlace;
  }
  const name = chat.groupId ? chat.chatName?.trim() : undefined;
  // "Luna (1)" is "Luna" numbered to tell two chats apart, so the name adds nothing to it.
  return name && chat.label !== name && !chat.label.startsWith(`${name} (`)
    ? { chat: name, label: chat.label }
    : { label: chat.label };
}

/** "Chat - Branch", or the chat's own name. */
export function chatPlaceLabel(chat: Parameters<typeof chatPlaceParts>[0]) {
  const { chat: name, label } = chatPlaceParts(chat);
  return name ? `${name} - ${label}` : label;
}

/**
 * One distinct name for each of these branches: its own title, with its chat where two in the conversation share one. A
 * title nobody shares is taken first, so a number only ever goes to a name that was built here.
 */
export function siblingBranchNames(chats: ScopeTargetChat[], branches: { chatId: string; name: string }[]) {
  const wanted = new Set(branches.map((branch) => branch.chatId));
  const groups = new Set(chats.flatMap((chat) => (wanted.has(chat.id) && chat.groupId ? [chat.groupId] : [])));
  const siblings = chats
    .filter((chat) => wanted.has(chat.id) || (chat.groupId && groups.has(chat.groupId)))
    .map((chat) => ({
      id: chat.id,
      title: chat.branchPlace?.label ?? chat.label,
      full: chatPlaceParts(chat).chat ? chatPlaceLabel(chat) : chat.label,
    }));
  const uses = new Map<string, number>();
  for (const { title } of siblings) uses.set(title, (uses.get(title) ?? 0) + 1);
  const taken = new Set(siblings.flatMap(({ title }) => (uses.get(title) === 1 ? [title] : [])));
  const names = new Map<string, string>();
  const claim = (id: string, base: string) => {
    let name = base;
    for (let number = 1; taken.has(name); number++) name = `${base} (${number})`;
    taken.add(name);
    names.set(id, name);
  };
  for (const { id, title, full } of siblings) {
    if (uses.get(title) === 1) names.set(id, title);
    else claim(id, full);
  }
  // A branch that is not listed comes last, in id order: it never renames a listed one, nor do its memories renumber it.
  const unlisted = branches.filter((branch) => !names.has(branch.chatId));
  for (const { chatId, name } of unlisted.sort((left, right) => (left.chatId < right.chatId ? -1 : 1)))
    if (!names.has(chatId)) claim(chatId, name);
  return names;
}

/** The Vault's names for groups of branches, in name order. Other lists keep `label`. */
export function withPlaceGroupLabels<T extends { groups: ScopeTargetGroup[] }>(data: T): T {
  return {
    ...data,
    groups: data.groups
      .map((group) => (group.placeLabel ? { ...group, label: group.placeLabel } : group))
      .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id)),
  };
}

/** Places a picker list renders before its "Show N more" row, so a hover or keystroke never re-renders thousands. */
export const placeListLimit = 100;

/** Keeps the first item for each id, in order, without the quadratic `findIndex` scan. */
export function uniqueById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** Maps each id to its first item, so a lookup per item costs one `get` instead of a scan of the list. */
export function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  const byId = new Map<string, T>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return byId;
}

/**
 * Answers `memoryPresence.some((scope) => ltmScopesOverlap(scope, place, { includeGlobal: false }))`
 * from one id index. Without globals, two scopes overlap only by sharing a chat, group,
 * character or persona id, so pickers no longer rescan every memory for every place.
 */
export function buildScopeMemoryPresence(memoryPresence: readonly LtmScope[]) {
  const chatIds = new Set(memoryPresence.flatMap((scope) => getLtmScopeChatIds(scope)));
  const groupIds = new Set(memoryPresence.flatMap((scope) => getLtmScopeGroupIds(scope)));
  const characterIds = new Set(memoryPresence.flatMap((scope) => uniqueStrings(scope.characterIds ?? [])));
  const personaIds = new Set(memoryPresence.flatMap((scope) => getLtmScopePersonaIds(scope)));
  return (scope: LtmScope | null | undefined) =>
    getLtmScopeChatIds(scope).some((id) => chatIds.has(id)) ||
    getLtmScopeGroupIds(scope).some((id) => groupIds.has(id)) ||
    uniqueStrings(scope?.characterIds ?? []).some((id) => characterIds.has(id)) ||
    getLtmScopePersonaIds(scope).some((id) => personaIds.has(id));
}

export function buildScopeIndexes(chats: ScopeTargetChat[]): ScopeIndexes {
  const chatsById = new Map(chats.map((chat) => [chat.id, chat]));
  const characterIdsByChatId = new Map(chats.map((chat) => [chat.id, new Set(chat.characterIds)]));
  const chatsByCharacterId = new Map<string, ScopeTargetChat[]>();
  for (const chat of chats) {
    for (const characterId of chat.characterIds) {
      const characterChats = chatsByCharacterId.get(characterId) ?? [];
      characterChats.push(chat);
      chatsByCharacterId.set(characterId, characterChats);
    }
  }
  return { chatsById, characterIdsByChatId, chatsByCharacterId };
}

export function deriveScopeBranchChats(chats: ScopeTargetChat[]) {
  return chats.filter((chat) => Boolean(chat.groupId));
}

export function deriveScopeConversations(
  chats: ScopeTargetChat[],
  groups: ScopeTargetGroup[],
  selectedCharacterId: string,
  indexes: ScopeIndexes,
  getGroupLabel: (group: ScopeTargetGroup) => string = (group) => group.label,
) {
  const visibleChatIds = new Set(chats.map((chat) => chat.id));
  return [
    ...groups
      .map((group) => ({
        id: `group:${group.id}`,
        label: getGroupLabel(group),
        chatIds: group.chatIds.filter((id) => visibleChatIds.has(id)),
      }))
      .filter((group) => group.chatIds.length),
    ...chats
      .filter((chat) => !chat.groupId)
      .map((chat) => ({
        id: `chat:${chat.id}`,
        label: chat.label,
        chatIds: [chat.id],
      })),
  ].filter(
    (conversation) =>
      !selectedCharacterId ||
      conversation.chatIds.some((id) => indexes.characterIdsByChatId.get(id)?.has(selectedCharacterId)),
  );
}
