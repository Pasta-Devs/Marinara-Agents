// The UNO Board snapshot, in the shared turn-game store (turn-game.store.ts).
import type { UnoPublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type UnoBoardSnapshot = UnoPublicView & { chatId: string };

export const useUnoGameStore = createTurnGameStore<UnoPublicView>();
