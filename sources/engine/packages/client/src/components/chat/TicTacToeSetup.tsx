// ──────────────────────────────────────────────
// TicTacToeSetup — game configuration modal (conversation mode)
// ──────────────────────────────────────────────
// Opened from the /tictactoe command or the natural-language launcher.
// Tic-tac-toe is strictly one-on-one: pick a single opponent character and
// your mark.
import { useState } from "react";
import { Hash } from "lucide-react";
import type { TicTacToeMark } from "@marinara-engine/shared";
import { useStartTicTacToe } from "../../hooks/use-tic-tac-toe";
import { useTicTacToeGameStore } from "../../stores/tic-tac-toe-game.store";
import { OpponentChoice, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

const MARK_OPTIONS: Array<{ value: TicTacToeMark | "random"; label: string }> = [
  { value: "X", label: "X" },
  { value: "random", label: "Random" },
  { value: "O", label: "O" },
];

export function TicTacToeSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartTicTacToe(chatId);
  const activeGame = useTicTacToeGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [opponentId, setOpponentId] = useState<string | null>(null);
  const [humanMark, setHumanMark] = useState<TicTacToeMark | "random">("random");

  // Default opponent = the chat's first character (until the user picks one).
  const selectedOpponent = opponentId ?? charIds[0] ?? null;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Tic-Tac-Toe"
      icon={Hash}
      start={start}
      body={
        selectedOpponent
          ? { gameType: "tic-tac-toe", config: { humanMark }, botCharacterIds: [selectedOpponent], humanFirst: true }
          : null
      }
      label="Start game"
      pendingLabel="Setting up…"
    >
      <OpponentChoice
        name="tic-tac-toe-opponent"
        charIds={charIds}
        nameById={nameById}
        selected={selectedOpponent}
        onSelect={setOpponentId}
      />

      {/* Mark */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Your mark</h3>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
          {MARK_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setHumanMark(opt.value)}
              className={`flex-1 px-3 py-1.5 text-sm font-medium transition-colors ${
                humanMark === opt.value
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">X moves first.</p>
      </section>
    </TurnGameSetup>
  );
}
