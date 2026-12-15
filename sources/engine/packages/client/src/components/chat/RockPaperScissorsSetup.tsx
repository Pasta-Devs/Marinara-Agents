// ──────────────────────────────────────────────
// RockPaperScissorsSetup — game configuration modal (conversation mode)
// ──────────────────────────────────────────────
// Opened from the /rps command or the natural-language launcher.
// Rock-paper-scissors is strictly one-on-one: pick a single opponent
// character and the match length.
import { useState } from "react";
import { Swords } from "lucide-react";
import type { RockPaperScissorsConfig } from "@marinara-engine/shared";
import { useStartRockPaperScissors } from "../../hooks/use-rock-paper-scissors";
import { useRockPaperScissorsGameStore } from "../../stores/rock-paper-scissors-game.store";
import { OpponentChoice, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

const ROUNDS_OPTIONS: Array<{ value: RockPaperScissorsConfig["roundsToWin"]; label: string }> = [
  { value: 2, label: "Best of 3" },
  { value: 3, label: "Best of 5" },
  { value: 4, label: "Best of 7" },
];

export function RockPaperScissorsSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartRockPaperScissors(chatId);
  const activeGame = useRockPaperScissorsGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [opponentId, setOpponentId] = useState<string | null>(null);
  const [roundsToWin, setRoundsToWin] = useState<RockPaperScissorsConfig["roundsToWin"]>(2);

  // Default opponent = the chat's first character (until the user picks one).
  const selectedOpponent = opponentId ?? charIds[0] ?? null;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Rock-Paper-Scissors"
      icon={Swords}
      start={start}
      body={
        selectedOpponent
          ? {
              gameType: "rock-paper-scissors",
              config: { roundsToWin },
              botCharacterIds: [selectedOpponent],
              humanFirst: true,
            }
          : null
      }
      label="Start match"
      pendingLabel="Setting up…"
    >
      <OpponentChoice
        name="rps-opponent"
        charIds={charIds}
        nameById={nameById}
        selected={selectedOpponent}
        onSelect={setOpponentId}
      />

      {/* Match length */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Match length</h3>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
          {ROUNDS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setRoundsToWin(opt.value)}
              className={`flex-1 px-3 py-1.5 text-sm font-medium transition-colors ${
                roundsToWin === opt.value
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>
    </TurnGameSetup>
  );
}
