// Hook: Turn-Game (Tic-Tac-Toe) API, made by the shared turn-game hooks (turn-game-hooks.ts).
import type { TicTacToeConfig, TicTacToeMove, TicTacToePublicView } from "@marinara-engine/shared";
import { useTicTacToeGameStore } from "../stores/tic-tac-toe-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartTicTacToeBody {
  gameType: "tic-tac-toe";
  config?: Partial<TicTacToeConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const ticTacToe = createTurnGameHooks<TicTacToePublicView, TicTacToeMove, StartTicTacToeBody>({
  gameType: "tic-tac-toe",
  store: useTicTacToeGameStore,
  startError: "Failed to start the game",
  moveError: "Illegal move",
});

export const useTicTacToeState = ticTacToe.useGameState;
export const useStartTicTacToe = ticTacToe.useStart;
export const useTicTacToeMove = ticTacToe.useMove;
export const useResignTicTacToe = ticTacToe.useResign;
