import { useId, useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { LtmScope } from "../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmScopeChatIds,
  getLtmScopeGroupIds,
  getLtmScopePersonaIds,
  normalizeLtmScope,
  withMergedLtmScopeLinks,
} from "../../../../shared/src/features/agents/long-term-memory/scope.js";
import { scopeTargetsQueryOptions } from "./api";
import { AvailabilityTabRail, type AvailabilityPlaceKind } from "./AvailabilityTabRail";
import { useLtmTranslation } from "./localization";
import { Button, StatusSurface, controlHeight } from "./shared-controls";
import { hasDestinationScopeCapacity } from "./sources/source-shared";

/** The picker's selection keys are `${kind}:${id}`, the keys Sources uses. */
function selectionOf(scope: LtmScope | null) {
  return new Set([
    ...getLtmScopeChatIds(scope).map((id) => `chat:${id}`),
    ...(scope?.characterIds ?? []).map((id) => `character:${id}`),
    ...getLtmScopePersonaIds(scope).map((id) => `persona:${id}`),
  ]);
}

function scopeOf(selection: ReadonlySet<string>): LtmScope | null {
  const idsOf = (kind: AvailabilityPlaceKind) =>
    [...selection].filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1));
  const chatIds = idsOf("chat");
  const characterIds = idsOf("character");
  const personaIds = idsOf("persona");
  if (!chatIds.length && !characterIds.length && !personaIds.length) return null;
  return normalizeLtmScope({ chatIds, characterIds, personaIds });
}

/**
 * "Save new memories to": where background import saves what it learns from this chat, picked with the places picker
 * Sources uses. No pick keeps them in this chat.
 */
export function ChatDestinationField({
  chatId,
  destination,
  disabled,
  pending,
  onChange,
}: {
  chatId: string;
  /** The saved destination, null when memories stay in this chat. */
  destination: LtmScope | null;
  disabled: boolean;
  pending: boolean;
  onChange: (scope: LtmScope | null) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const labelId = useId();
  const descriptionId = useId();
  const summaryId = useId();
  const targets = useQuery(scopeTargetsQueryOptions(chatId));
  const selection = useMemo(() => selectionOf(destination), [destination]);
  const places = useMemo(() => {
    const chats = targets.data?.chats ?? [];
    return {
      chats: [
        { id: chatId, label: localizeUi("ui.longTermMemory.sourcesworkspace.thisChat") },
        ...chats.filter((chat) => chat.id !== chatId).map((chat) => ({ id: chat.id, label: chat.label })),
      ],
      characters: targets.data?.characters ?? [],
      personas: targets.data?.personas ?? [],
    };
  }, [chatId, localizeUi, targets.data]);
  const labelByKey = useMemo(
    () =>
      new Map<string, string>([
        ...places.chats.map((place) => [`chat:${place.id}`, place.label] as const),
        ...places.characters.map((place) => [`character:${place.id}`, place.label] as const),
        ...places.personas.map((place) => [`persona:${place.id}`, place.label] as const),
      ]),
    [places],
  );
  const summary = destination
    ? [...selection].map((key) => labelByKey.get(key) ?? key.slice(key.indexOf(":") + 1)).join(", ")
    : localizeUi("ui.longTermMemory.sourcesworkspace.thisChat");
  const shared = Boolean(destination?.characterIds?.length || getLtmScopePersonaIds(destination).length);
  // This chat recalls the new memories when the pick names it, or names its group, a character in it or its persona.
  const thisChat = targets.data?.chats.find((chat) => chat.id === chatId);
  const leavesChatOut =
    destination !== null &&
    Boolean(thisChat) &&
    !getLtmScopeChatIds(destination).includes(chatId) &&
    !(thisChat!.groupId && getLtmScopeGroupIds(destination).includes(thisChat!.groupId)) &&
    !thisChat!.characterIds.some((id) => destination.characterIds?.includes(id)) &&
    !(thisChat!.personaId && getLtmScopePersonaIds(destination).includes(thisChat!.personaId));
  const toggle = (kind: AvailabilityPlaceKind, id: string) => {
    if (disabled || pending) return;
    const key = `${kind}:${id}`;
    const next = new Set(selection);
    if (!next.delete(key)) next.add(key);
    const scope = scopeOf(next);
    // A pick the scope cannot hold (100 places of one kind) is left out rather than saved and dropped later. Import
    // adds this chat to the scope of what it saves, so the check counts it too.
    const saved = scope ? withMergedLtmScopeLinks(scope, { chatIds: [chatId] }) : undefined;
    if (!next.has(key) || hasDestinationScopeCapacity(saved)) onChange(scope);
  };
  return (
    <div data-ltm-chat-destination-field className="space-y-1 text-[0.625rem] font-medium">
      <span id={labelId} className="flex items-center gap-1 text-[var(--foreground)]">
        {localizeUi("ui.longTermMemory.chatsettings.saveTo")}
      </span>
      <details data-ltm-chat-destination-picker className="group">
        <summary
          aria-labelledby={`${labelId} ${summaryId}`}
          aria-describedby={descriptionId}
          data-ltm-tab-focus
          style={{ minHeight: controlHeight }}
          className="mari-editor-action flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-left [&::-webkit-details-marker]:hidden"
        >
          <span
            id={summaryId}
            className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--marinara-editor-text)]"
            data-ltm-chat-destination-summary
          >
            {summary}
          </span>
          <ChevronRight
            aria-hidden="true"
            size="0.875rem"
            className="shrink-0 transition-transform group-open:rotate-90"
          />
        </summary>
        <AvailabilityTabRail
          chats={places.chats}
          characters={places.characters}
          personas={places.personas}
          selectedIds={selection}
          tablistLabel={localizeUi("ui.longTermMemory.chatsettings.saveTo")}
          disabled={disabled || pending || !targets.data}
          allChatsRow={false}
          onToggle={toggle}
        />
      </details>
      <p
        id={descriptionId}
        data-ltm-chat-destination-description
        className="text-[0.6875rem] font-normal leading-snug text-[var(--muted-foreground)]"
      >
        {localizeUi("ui.longTermMemory.chatsettings.saveToDescription")}
      </p>
      {shared ? (
        <p
          role="note"
          data-ltm-chat-destination-shared
          className="text-[0.6875rem] font-normal leading-snug text-[var(--muted-foreground)]"
        >
          {localizeUi("ui.longTermMemory.chatsettings.saveToShared")}
        </p>
      ) : null}
      {leavesChatOut ? (
        <StatusSurface tone="warning" compact data-ltm-chat-destination-warning>
          {localizeUi("ui.longTermMemory.chatsettings.saveToLeavesChatOut")}
        </StatusSurface>
      ) : null}
      {destination !== null && !disabled ? (
        <Button
          className="mari-editor-action--compact text-[0.625rem]"
          style={{ minHeight: "2rem" }}
          data-ltm-chat-destination-reset
          onClick={() => onChange(null)}
          aria-disabled={pending || undefined}
        >
          {localizeUi("ui.longTermMemory.chatsettings.saveToUseThisChat")}
        </Button>
      ) : null}
    </div>
  );
}
