// Hook: Turn-Game (UNO) API, made by the shared turn-game hooks (turn-game-hooks.ts).
import type { UnoConfig, UnoPublicView } from "@marinara-engine/shared";
import { useUnoGameStore } from "../stores/uno-game.store";
import { createTurnGameHooks } from "./turn-game-hooks";

export interface StartUnoBody {
  gameType: string;
  config?: Partial<UnoConfig>;
  botCharacterIds?: string[];
  seatOrder?: string[];
  humanFirst?: boolean;
}

const uno = createTurnGameHooks<UnoPublicView, unknown, StartUnoBody>({
  gameType: "uno",
  store: useUnoGameStore,
  startError: "Failed to start the game",
  moveError: "Illegal move",
  bareStateKey: true,
});

export const useUnoState = uno.useGameState;
export const useStartUno = uno.useStart;
export const useUnoMove = uno.useMove;
export const useResignUno = uno.useResign;
