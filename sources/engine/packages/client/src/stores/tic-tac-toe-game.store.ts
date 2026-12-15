// The Tic-Tac-Toe Board snapshot, in the shared turn-game store (turn-game.store.ts).
import type { TicTacToePublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type TicTacToeBoardSnapshot = TicTacToePublicView & { chatId: string };

export const useTicTacToeGameStore = createTurnGameStore<TicTacToePublicView>();
