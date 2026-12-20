// Hook: Turn-Game (Rock-Paper-Scissors) API, made by the shared turn-game hooks (turn-game-hooks.ts).
import type {
  RockPaperScissorsConfig,
  RockPaperScissorsMove,
  RockPaperScissorsPublicView,
} from "@marinara-engine/shared";
import { useRockPaperScissorsGameStore } from "../stores/rock-paper-scissors-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartRockPaperScissorsBody {
  gameType: "rock-paper-scissors";
  config?: Partial<RockPaperScissorsConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const rps = createTurnGameHooks<RockPaperScissorsPublicView, RockPaperScissorsMove, StartRockPaperScissorsBody>({
  gameType: "rock-paper-scissors",
  store: useRockPaperScissorsGameStore,
  startError: "Failed to start the match",
  moveError: "Illegal throw",
});

export const useRockPaperScissorsState = rps.useGameState;
export const useStartRockPaperScissors = rps.useStart;
export const useRockPaperScissorsThrow = rps.useMove;
export const useResignRockPaperScissors = rps.useResign;
