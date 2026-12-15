// Hooks for one turn game against the game-agnostic /turn-games REST surface. Each game's use-<game>.ts makes its
// hooks here. One chat has at most one active turn game, so every board shares the chat's /state resource under the
// turnGameKeys root (invalidation stays coherent), and only the game's own views reach its store (a chess view
// rendered as UNO crashes the board).
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isRecord } from "@helper-kit/readers";
import { ApiError, api } from "../lib/api-client";
import { requestTurnGameBotGeneration } from "../lib/capability-turn-game-events";
import { turnGameKeys } from "./turn-game-keys";

interface TurnGameView {
  gameType: string;
  yourSeatId: string | null;
  hasPendingAnnouncements?: boolean;
}

interface StateResponse<V> {
  view: V | { gameType?: string };
}

interface OutcomeResponse<V> {
  ok: boolean;
  view?: V;
  error?: string;
  finished?: boolean;
  winnerSeatId?: string | null;
  currentSeatId?: string | null;
  legalMoves?: unknown[];
}

export interface TurnGameHookOptions<V> {
  gameType: string;
  /** The game's store: the hooks put its views there and clear its table. */
  store: { getState(): { setView: (view: V, chatId: string) => void; clearView: (chatId: string) => void } };
  /** UNO, the first board, keeps the chat's state under the bare key; every later game adds its gameType. */
  bareStateKey?: boolean;
  /**
   * Also drive the bot loop when the view has queued narration, with the turn back on the human: the human's own move
   * can close a betting round or settle a round and queue the dealer's lines. "while-playing" stops at a finished game.
   * "even-finished" also drains the finishing response (8-Ball's match-winning shot queues a "game_over" line on the
   * response that carries finished=true), but never fires for a bot turn once the match is over.
   */
  announcements?: "while-playing" | "even-finished";
  /** Toast texts for an error without a message. */
  startError: string;
  moveError: string;
  /** Toast text for a failed resign. With it, a 404 (no game left to end) drops the stale table instead. */
  resignError?: string;
  /** Runs after a move's view reached the store. */
  afterMove?: (view: V, chatId: string, qc: QueryClient) => void;
  /** Runs after a resign succeeded. */
  afterResign?: (chatId: string, qc: QueryClient) => void;
}

export function createTurnGameHooks<V extends TurnGameView, M, B>(options: TurnGameHookOptions<V>) {
  const { gameType, store } = options;
  const keySuffix = options.bareStateKey ? [] : [gameType];
  const isView = (view: unknown): view is V => isRecord(view) && view.gameType === gameType;

  /**
   * Open a generate request so the server drives the bot seats over SSE, but only when the resulting turn belongs to a
   * bot (not the human, and not a finished game) or narration is queued (see `announcements`). Fired after a move and
   * right after starting, since the opening draw (colors, seat order, the break) can hand the first turn to a bot. The
   * server loop no-ops when there is nothing to do.
   */
  function maybeFireBotTurns(chatId: string, res: OutcomeResponse<V> | undefined): void {
    const view = res?.view;
    if (!view) return;
    const botTurn = !res?.finished && !!res?.currentSeatId && res.currentSeatId !== view.yourSeatId;
    const announcing =
      (options.announcements === "even-finished" || (options.announcements === "while-playing" && !res?.finished)) &&
      isView(view) &&
      view.hasPendingAnnouncements === true;
    if (botTurn || announcing) requestTurnGameBotGeneration(chatId);
  }

  /** Fetch the current board for a chat (404 = no active game). Feeds the store only when the active game is this one,
   * and clears it when another game type is active. */
  function useGameState(chatId: string | null) {
    return useQuery({
      queryKey: chatId
        ? [...turnGameKeys.state(chatId), ...keySuffix]
        : [...turnGameKeys.all, "state", "none", ...keySuffix],
      enabled: !!chatId,
      staleTime: 30_000,
      retry: false,
      queryFn: async () => {
        if (!chatId) return null;
        try {
          const res = await api.get<StateResponse<V>>(`/turn-games/${chatId}/state`);
          if (isView(res?.view)) store.getState().setView(res.view, chatId);
          else if (res?.view) store.getState().clearView(chatId);
          return res;
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            store.getState().clearView(chatId);
            return null;
          }
          throw err;
        }
      },
    });
  }

  function useStart(chatId: string) {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: (body: B) => api.post<OutcomeResponse<V>>(`/turn-games/${chatId}/start`, body),
      onSuccess: (res) => {
        if (isView(res?.view)) store.getState().setView(res.view, chatId);
        qc.invalidateQueries({ queryKey: turnGameKeys.state(chatId) });
        maybeFireBotTurns(chatId, res);
      },
      onError: (err: unknown) => toast.error(err instanceof Error ? err.message : options.startError),
    });
  }

  function useMove(chatId: string) {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: (vars: { move: M }) => api.post<OutcomeResponse<V>>(`/turn-games/${chatId}/move`, vars),
      onSuccess: (res) => {
        if (isView(res?.view)) {
          store.getState().setView(res.view, chatId);
          options.afterMove?.(res.view, chatId, qc);
        }
        maybeFireBotTurns(chatId, res);
      },
      onError: (err: unknown) => {
        // The server returns 409 with { error, legalMoves, view } for an illegal move.
        if (err instanceof ApiError && isRecord(err.payload) && isView(err.payload.view)) {
          store.getState().setView(err.payload.view, chatId);
        }
        toast.error(err instanceof Error ? err.message : options.moveError);
      },
    });
  }

  function useResign(chatId: string) {
    const qc = useQueryClient();
    return useMutation({
      mutationFn: () => api.post(`/turn-games/${chatId}/resign`, {}),
      onSuccess: () => {
        store.getState().clearView(chatId);
        qc.invalidateQueries({ queryKey: turnGameKeys.state(chatId) });
        options.afterResign?.(chatId, qc);
      },
      onError: options.resignError
        ? (err: unknown) => {
            if (err instanceof ApiError && err.status === 404) {
              store.getState().clearView(chatId);
              qc.invalidateQueries({ queryKey: turnGameKeys.state(chatId) });
              return;
            }
            toast.error(err instanceof Error ? err.message : options.resignError);
          }
        : undefined,
    });
  }

  return { useGameState, useStart, useMove, useResign };
}
