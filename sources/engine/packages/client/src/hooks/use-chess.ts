// Hook: Turn-Game (Chess) API, made by the shared turn-game hooks (turn-game-hooks.ts).
import type { ChessConfig, ChessMove, ChessPublicView } from "@marinara-engine/shared";
import { useChessGameStore } from "../stores/chess-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartChessBody {
  gameType: "chess";
  config?: Partial<ChessConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const chess = createTurnGameHooks<ChessPublicView, ChessMove, StartChessBody>({
  gameType: "chess",
  store: useChessGameStore,
  startError: "Failed to start the game",
  moveError: "Illegal move",
});

export const useChessState = chess.useGameState;
export const useStartChess = chess.useStart;
export const useChessMove = chess.useMove;
export const useResignChess = chess.useResign;
