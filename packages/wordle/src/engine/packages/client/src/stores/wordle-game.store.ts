// Holds the live, per-viewer Wordle snapshot of each chat, in the shared turn-game table store (turn-game.store.ts).
// Synchronous only: all async lives in use-wordle.ts.
import type { WordlePublicView } from "../../../shared/src/features/turn-games/wordle/types";
import { createTurnGameTableStore } from "./turn-game.store";

export const useWordleGameStore = createTurnGameTableStore<WordlePublicView>();
