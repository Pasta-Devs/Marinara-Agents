// The Poker Table snapshot, in the shared turn-game store (turn-game.store.ts).
import type { PokerPublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type PokerBoardSnapshot = PokerPublicView & { chatId: string };

export const usePokerGameStore = createTurnGameStore<PokerPublicView>();
