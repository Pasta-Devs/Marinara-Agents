// The Rock-Paper-Scissors Match snapshot, in the shared turn-game store (turn-game.store.ts).
import type { RockPaperScissorsPublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type RockPaperScissorsSnapshot = RockPaperScissorsPublicView & { chatId: string };

export const useRockPaperScissorsGameStore = createTurnGameStore<RockPaperScissorsPublicView>();
