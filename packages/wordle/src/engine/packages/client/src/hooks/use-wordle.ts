// Wordle's hooks, made by the shared turn-game hooks (turn-game-hooks.ts), plus the package's own daily record at
// /api/wordle.
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api-client";
import { useWordleGameStore } from "../stores/wordle-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";
import { turnGameKeys } from "./turn-game-keys";
import type { WordleConfig, WordleMove, WordlePublicView } from "../../../shared/src/features/turn-games/wordle/types";

export interface StartWordleBody {
  gameType: "wordle";
  config: WordleConfig;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

/** Mirrors the server's WordleDaily (packages/server/src/services/wordle/daily-store.ts). */
export interface WordleDailyResult {
  name: string;
  status: "playing" | "solved" | "failed";
  guesses: number;
}

export interface WordleDaily {
  day: string;
  results: Record<string, WordleDailyResult>;
  standings: Record<string, { current: number; before: number; best: number; played: number; solved: number }>;
}

/** Today's date on this device (YYYY-MM-DD): the word rolls over at the player's own midnight. */
export function localWordleDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dailyKey = (chatId: string, day: string) => [...turnGameKeys.all, "wordle-daily", chatId, day] as const;

const wordle = createTurnGameHooks<WordlePublicView, WordleMove, StartWordleBody>({
  gameType: "wordle",
  store: useWordleGameStore,
  startError: "Failed to start the game",
  moveError: "That guess was not accepted",
  resignError: "Failed to end the game",
  afterMove: (view, chatId, qc) => qc.invalidateQueries({ queryKey: dailyKey(chatId, view.day) }),
  afterResign: (chatId, qc) => qc.invalidateQueries({ queryKey: [...turnGameKeys.all, "wordle-daily", chatId] }),
});

export const useWordleState = wordle.useGameState;
export const useStartWordle = wordle.useStart;
export const useWordleMove = wordle.useMove;
export const useResignWordle = wordle.useResign;

/** The chat's results and streaks for a day, from the package's record. */
export function useWordleDaily(chatId: string, day: string, enabled: boolean) {
  return useQuery({
    queryKey: dailyKey(chatId, day),
    enabled: enabled && !!chatId,
    staleTime: 0,
    queryFn: () => api.get<WordleDaily>(`/wordle/${encodeURIComponent(chatId)}/days/${day}`),
  });
}
