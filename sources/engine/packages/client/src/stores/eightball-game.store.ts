// The 8-Ball Pool Table snapshot, in the shared turn-game store (turn-game.store.ts), plus the last animated shot.
import type { EightBallPublicView } from "@marinara-engine/shared";
import { createTurnGameStore } from "./turn-game.store";

export type EightBallBoardSnapshot = EightBallPublicView & { chatId: string };

interface EightBallShotMarker {
  /**
   * The `shotCounter` of the last shot the board finished (or skipped)
   * animating. Lives HERE — not in board React state — so a board
   * remount/chat-tab flicker can't replay an already-seen animation.
   * `setView` fast-forwards it on chat switch and on lastShot-less
   * snapshots (fresh game / hydration) so a historical shot is never animated
   * on mount; the board only animates when `view.shotCounter` differs.
   */
  lastAnimatedShotCounter: number;
  /** Record that the board has animated (or deliberately skipped) the shot
   * identified by `shotCounter`. */
  markShotAnimated: (shotCounter: number) => void;
}

export const useEightBallGameStore = createTurnGameStore<EightBallPublicView, EightBallShotMarker>((set) => ({
  lastAnimatedShotCounter: 0,
  setView: (view, chatId) =>
    set((state) => {
      // Don't animate a shot the viewer didn't just witness: hydrating a
      // different chat's table (or any snapshot that carries no lastShot —
      // fresh game, next_rack reset) marks the current counter as already
      // animated. Same-chat snapshots WITH a lastShot leave the marker alone
      // so the board can compare and animate genuinely new shots.
      const skipTo =
        state.current?.chatId !== chatId || view.lastShot === null ? { lastAnimatedShotCounter: view.shotCounter } : {};
      return { current: { ...view, chatId }, ...skipTo };
    }),
  markShotAnimated: (shotCounter) => set({ lastAnimatedShotCounter: shotCounter }),
  reset: () => set({ current: null, setupChatId: null, lastAnimatedShotCounter: 0 }),
}));
