// Hook: Turn-Game (Poker) API, made by the shared turn-game hooks (turn-game-hooks.ts). Poker queues dealer narration
// (hand start, street deals, showdown) that the bot loop drains even on the human's turn: the human's own call can
// close the betting round and reveal the flop. Blinds post and hole cards deal on start, so the loop may run at once.
import type { PokerConfig, PokerMove, PokerPublicView } from "@marinara-engine/shared";
import { usePokerGameStore } from "../stores/poker-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartPokerBody {
  gameType: "poker";
  config?: Partial<PokerConfig>;
  botCharacterIds: string[];
  humanFirst?: boolean;
}

const poker = createTurnGameHooks<PokerPublicView, PokerMove, StartPokerBody>({
  gameType: "poker",
  store: usePokerGameStore,
  startError: "Failed to start the game",
  moveError: "Illegal move",
  announcements: "while-playing",
});

export const usePokerState = poker.useGameState;
export const useStartPoker = poker.useStart;
export const usePokerMove = poker.useMove;
export const useResignPoker = poker.useResign;
