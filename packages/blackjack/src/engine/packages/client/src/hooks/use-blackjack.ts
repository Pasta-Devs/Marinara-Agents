// Blackjack's hooks, made by the shared turn-game hooks (turn-game-hooks.ts). The human's own last move of a round
// makes the engine play the dealer and settle, which queues announcements with the turn already back on the human, and
// the opening "place your bets" announcement is queued at setup.
import type {
  BlackjackConfig,
  BlackjackMove,
  BlackjackPublicView,
} from "../../../shared/src/features/turn-games/blackjack/types";
import { useBlackjackGameStore } from "../stores/blackjack-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartBlackjackBody {
  gameType: "blackjack";
  config?: Partial<BlackjackConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const blackjack = createTurnGameHooks<BlackjackPublicView, BlackjackMove, StartBlackjackBody>({
  gameType: "blackjack",
  store: useBlackjackGameStore,
  announcements: "while-playing",
  startError: "Failed to start the game",
  moveError: "Illegal move",
  resignError: "Failed to end the game",
});

export const useBlackjackState = blackjack.useGameState;
export const useStartBlackjack = blackjack.useStart;
export const useBlackjackMove = blackjack.useMove;
export const useResignBlackjack = blackjack.useResign;
