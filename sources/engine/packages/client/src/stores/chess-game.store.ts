// The Chess Board snapshot, in the shared turn-game store (turn-game.store.ts).
import type { ChessPublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type ChessBoardSnapshot = ChessPublicView & { chatId: string };

export const useChessGameStore = createTurnGameStore<ChessPublicView>();
