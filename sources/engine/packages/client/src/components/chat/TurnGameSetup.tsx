// The setup modal every turn game shares (conversation mode): the chat's characters by name, the player lists, the
// Cancel and Start buttons, and closing when a game starts underneath it. Each <Game>Setup renders its own sections
// inside and builds its own start request.
import { useEffect, useMemo, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Modal } from "../ui/Modal";
import { useCharacters } from "../../hooks/use-characters";
import { useChats } from "../../hooks/use-chats";
import { parseCharacterDisplayData } from "../../lib/character-display";
import { getChatCharacterIds } from "../../lib/chat-macros";

/** The props the game's client entry gives each <Game>Setup. */
export interface TurnGameSetupProps {
  chatId: string;
  open: boolean;
  onClose: () => void;
}

/**
 * The chat, its characters' ids and their names. A game can start underneath the open modal (the user's "let's play"
 * message opens this setup and a character accepts through the game's command), so the modal closes when
 * `activeGame`, this chat's game in the store, is live. Finished games linger in the store, so a rematch's setup stays
 * open instead of closing itself on the frame it opens.
 */
export function useTurnGameSetup({ chatId, open, onClose }: TurnGameSetupProps, activeGame: { status: string } | null) {
  const { data: chats } = useChats();
  const { data: characters } = useCharacters(open);

  useEffect(() => {
    if (open && activeGame && activeGame.status !== "finished") onClose();
  }, [open, activeGame, onClose]);

  const chat = useMemo(() => (chats ?? []).find((c) => c.id === chatId), [chats, chatId]);
  const charIds = useMemo(() => getChatCharacterIds(chat), [chat]);

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of characters ?? []) {
      const item = c as { id?: string; data?: unknown; comment?: string | null };
      if (typeof item.id === "string")
        map.set(item.id, parseCharacterDisplayData({ data: item.data, comment: item.comment }).name);
    }
    return map;
  }, [characters]);

  return { chat, charIds, nameById };
}

interface TurnGameSetupShellProps<B> {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: LucideIcon;
  start: { isPending: boolean; mutate: (body: B, options: { onSuccess: () => void }) => void };
  /** The start request, or null while the game cannot start. */
  body: B | null;
  /** The start button's text, and its text while the request runs. */
  label: string;
  pendingLabel: string;
  /** Replaces Cancel and hides the start button, for a setup with nothing left to start (Wordle after today's go). */
  closeLabel?: string;
  children: ReactNode;
}

export function TurnGameSetup<B>({
  open,
  onClose,
  title,
  icon: Icon,
  start,
  body,
  label,
  pendingLabel,
  closeLabel,
  children,
}: TurnGameSetupShellProps<B>) {
  const startGame = () => {
    if (body === null || start.isPending) return;
    start.mutate(body, { onSuccess: () => onClose() });
  };

  return (
    <Modal open={open} onClose={onClose} title={title} width="max-w-md">
      <div className="space-y-4 p-1">
        {children}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
          >
            {closeLabel ?? "Cancel"}
          </button>
          {closeLabel === undefined && (
            <button
              type="button"
              disabled={body === null || start.isPending}
              onClick={startGame}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-1.5 text-sm font-semibold text-[var(--primary-foreground)] transition-transform active:scale-95 disabled:opacity-50"
            >
              <Icon className="h-4 w-4" />
              {start.isPending ? pendingLabel : label}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** A one-on-one game's opponent: one of the chat's characters. */
export function OpponentChoice({
  name,
  charIds,
  nameById,
  selected,
  onSelect,
}: {
  /** The radio group's name. */
  name: string;
  charIds: string[];
  nameById: Map<string, string>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Opponent</h3>
      {charIds.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">Add at least one character to this chat to play.</p>
      ) : (
        <div className="space-y-1">
          {charIds.map((id) => (
            <label
              key={id}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--muted)]"
            >
              <input
                type="radio"
                name={name}
                checked={selected === id}
                onChange={() => onSelect(id)}
                className="accent-[var(--primary)]"
              />
              <span className="text-sm text-[var(--foreground)]">{nameById.get(id) ?? id}</span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

/** A table game's players: a checkbox per character, the unchecked ones disabled once `max` are seated. */
export function PlayerChecklist({
  ids,
  nameById,
  selected,
  max,
  onToggle,
  extra,
}: {
  ids: string[];
  nameById: Map<string, string>;
  selected: Set<string>;
  max: number;
  onToggle: (id: string) => void;
  /** Shown after a player's name. */
  extra?: (id: string) => ReactNode;
}) {
  return (
    <div className="space-y-1">
      {ids.map((id) => {
        const checked = selected.has(id);
        const capped = !checked && selected.size >= max;
        return (
          <label
            key={id}
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--muted)] ${
              capped ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            }`}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={capped}
              onChange={() => onToggle(id)}
              className="accent-[var(--primary)]"
            />
            <span className="text-sm text-[var(--foreground)]">{nameById.get(id) ?? id}</span>
            {extra?.(id)}
          </label>
        );
      })}
    </div>
  );
}
