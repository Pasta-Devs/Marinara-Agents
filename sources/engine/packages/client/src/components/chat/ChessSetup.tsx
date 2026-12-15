// ──────────────────────────────────────────────
// ChessSetup — game configuration modal (conversation mode)
// ──────────────────────────────────────────────
// Opened from the /chess command or the natural-language launcher. Chess is
// strictly one-on-one: pick a single opponent character and your color.
import { useState } from "react";
import { Crown } from "lucide-react";
import type { ChessColor } from "@marinara-engine/shared";
import { useStartChess } from "../../hooks/use-chess";
import { useChessGameStore } from "../../stores/chess-game.store";
import { OpponentChoice, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

const COLOR_OPTIONS: Array<{ value: ChessColor | "random"; label: string }> = [
  { value: "white", label: "White" },
  { value: "random", label: "Random" },
  { value: "black", label: "Black" },
];

export function ChessSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartChess(chatId);
  const activeGame = useChessGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [opponentId, setOpponentId] = useState<string | null>(null);
  const [humanColor, setHumanColor] = useState<ChessColor | "random">("random");

  // Default opponent = the chat's first character (until the user picks one).
  const selectedOpponent = opponentId ?? charIds[0] ?? null;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Chess"
      icon={Crown}
      start={start}
      body={
        selectedOpponent
          ? { gameType: "chess", config: { humanColor }, botCharacterIds: [selectedOpponent], humanFirst: true }
          : null
      }
      label="Start game"
      pendingLabel="Setting up…"
    >
      <OpponentChoice
        name="chess-opponent"
        charIds={charIds}
        nameById={nameById}
        selected={selectedOpponent}
        onSelect={setOpponentId}
      />

      {/* Color */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Your color</h3>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
          {COLOR_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setHumanColor(opt.value)}
              className={`flex-1 px-3 py-1.5 text-sm font-medium transition-colors ${
                humanColor === opt.value
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">White moves first.</p>
      </section>
    </TurnGameSetup>
  );
}
