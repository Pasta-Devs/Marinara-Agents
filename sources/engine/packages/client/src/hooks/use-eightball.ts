// Hook: Turn-Game (8-Ball Pool) API, made by the shared turn-game hooks (turn-game-hooks.ts). The announcer's
// narration ("rack over", "great shot", "game over") is drained even after the match-winning shot finishes the game.
import type { EightBallConfig, EightBallMove, EightBallPublicView } from "@marinara-engine/shared";
import { useEightBallGameStore } from "../stores/eightball-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartEightBallBody {
  gameType: "eightball";
  config?: Partial<EightBallConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const eightBall = createTurnGameHooks<EightBallPublicView, EightBallMove, StartEightBallBody>({
  gameType: "eightball",
  store: useEightBallGameStore,
  startError: "Failed to start the game",
  announcements: "even-finished",
  moveError: "Illegal shot",
});

export const useEightBallState = eightBall.useGameState;
export const useStartEightBall = eightBall.useStart;
export const useEightBallMove = eightBall.useMove;
export const useResignEightBall = eightBall.useResign;
