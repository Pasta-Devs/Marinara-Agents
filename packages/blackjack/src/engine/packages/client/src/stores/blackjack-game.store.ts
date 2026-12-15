// Holds the live, per-viewer blackjack snapshot of each chat, in the shared turn-game table store
// (turn-game.store.ts). Synchronous only: all async lives in use-blackjack.ts.
import type { BlackjackPublicView } from "../../../shared/src/features/turn-games/blackjack/types";
import { createTurnGameTableStore } from "./turn-game.store";

export const useBlackjackGameStore = createTurnGameTableStore<BlackjackPublicView>();
