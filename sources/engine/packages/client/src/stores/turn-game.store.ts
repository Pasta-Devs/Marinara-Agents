// Zustand stores for the turn-game boards. Each game's <game>-game.store.ts makes its store here. Synchronous only:
// all async lives in hooks/turn-game-hooks.ts.
import { create, type StateCreator } from "zustand";

export interface TurnGameStore<V> {
  current: (V & { chatId: string }) | null;
  /** Chat whose setup modal is open (null = closed). Driven by the game's command. */
  setupChatId: string | null;
  /** Replace the board with a fresh server snapshot for a chat. */
  setView: (view: V, chatId: string) => void;
  /** Clear the board (optionally only if it belongs to a given chat). */
  clearView: (chatId?: string) => void;
  /** Open the game-setup modal for a chat. */
  openSetup: (chatId: string) => void;
  closeSetup: () => void;
  reset: () => void;
}

type SetBoard<V> = (
  partial: Partial<TurnGameStore<V>> | ((state: TurnGameStore<V>) => Partial<TurnGameStore<V>>),
) => void;

/**
 * The live, per-viewer snapshot pushed by the server (turn_game_state_patch SSE, dispatched by gameType) or fetched on
 * mount. chatId-guarded so a background chat's game can never paint over the visible board. `extend` adds a game's own
 * state and may replace any member.
 */
export function createTurnGameStore<V, Extra extends object = object>(
  extend?: StateCreator<TurnGameStore<V> & Extra, [], [], Extra & Partial<TurnGameStore<V>>>,
) {
  return create<TurnGameStore<V> & Extra>((set, get, api) => {
    // The shared members write only the shared state.
    const setBoard = set as SetBoard<V>;
    const board: TurnGameStore<V> = {
      current: null,
      setupChatId: null,
      setView: (view, chatId) => setBoard({ current: { ...view, chatId } }),
      clearView: (chatId) =>
        setBoard((state) => (!chatId || state.current?.chatId === chatId ? { current: null } : {})),
      openSetup: (chatId) => setBoard({ setupChatId: chatId }),
      closeSetup: () => setBoard({ setupChatId: null }),
      reset: () => setBoard({ current: null, setupChatId: null }),
    };
    return { ...board, ...extend?.(set, get, api) } as TurnGameStore<V> & Extra;
  });
}

export interface TurnGameTableStore<V> {
  byChat: Record<string, V>;
  /** Replace a chat's table with a fresh server snapshot. */
  setView: (view: V, chatId: string) => void;
  /** Clear a chat's table. */
  clearView: (chatId: string) => void;
}

/** One snapshot per chat, so a response for a chat the player has left can never replace the visible table. */
export function createTurnGameTableStore<V>() {
  return create<TurnGameTableStore<V>>((set) => ({
    byChat: {},
    setView: (view, chatId) => set((state) => ({ byChat: { ...state.byChat, [chatId]: view } })),
    clearView: (chatId) =>
      set((state) => {
        if (!(chatId in state.byChat)) return {};
        const byChat = { ...state.byChat };
        delete byChat[chatId];
        return { byChat };
      }),
  }));
}
