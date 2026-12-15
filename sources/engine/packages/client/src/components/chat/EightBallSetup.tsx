// ──────────────────────────────────────────────
// EightBallSetup — game configuration modal (conversation mode)
// ──────────────────────────────────────────────
// Opened from the /8ball (alias /pool) command or the natural-language
// launcher. 8-ball is strictly one-on-one like chess, but adds poker's
// "character announcer" idiom — the announcer only narrates and, unlike the
// opponent, may be any character in the chat (including a non-playing one).
import { useState } from "react";
import { CircleDot } from "lucide-react";
import { DEFAULT_EIGHTBALL_CONFIG, type EightBallConfig } from "@marinara-engine/shared";
import { useStartEightBall } from "../../hooks/use-eightball";
import { useEightBallGameStore } from "../../stores/eightball-game.store";
import { OpponentChoice, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

const RACE_OPTIONS: Array<{ value: EightBallConfig["raceTo"]; label: string }> = [
  { value: 1, label: "Race to 1" },
  { value: 3, label: "Race to 3" },
  { value: 5, label: "Race to 5" },
];

const BREAK_OPTIONS: Array<{ value: EightBallConfig["humanBreaks"]; label: string }> = [
  { value: "you", label: "You" },
  { value: "random", label: "Random" },
  { value: "opponent", label: "Them" },
];

export function EightBallSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartEightBall(chatId);
  const activeGame = useEightBallGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [opponentId, setOpponentId] = useState<string | null>(null);
  const [announcerCharacterId, setAnnouncerCharacterId] = useState<string | null>(
    DEFAULT_EIGHTBALL_CONFIG.announcerCharacterId,
  );
  const [raceTo, setRaceTo] = useState<EightBallConfig["raceTo"]>(DEFAULT_EIGHTBALL_CONFIG.raceTo);
  const [humanBreaks, setHumanBreaks] = useState<EightBallConfig["humanBreaks"]>(DEFAULT_EIGHTBALL_CONFIG.humanBreaks);

  // Default opponent = the chat's first character (until the user picks one).
  const selectedOpponent = opponentId ?? charIds[0] ?? null;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start 8-Ball Pool"
      icon={CircleDot}
      start={start}
      body={
        selectedOpponent
          ? {
              gameType: "eightball",
              config: { raceTo, humanBreaks, announcerCharacterId },
              botCharacterIds: [selectedOpponent],
              humanFirst: true,
            }
          : null
      }
      label="Start game"
      pendingLabel="Racking up…"
    >
      <OpponentChoice
        name="eightball-opponent"
        charIds={charIds}
        nameById={nameById}
        selected={selectedOpponent}
        onSelect={setOpponentId}
      />

      {/* Announcer */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Announcer</h3>
        <select
          value={announcerCharacterId ?? ""}
          onChange={(e) => setAnnouncerCharacterId(e.target.value || null)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]"
        >
          <option value="">Silent (no announcer)</option>
          {charIds.map((id) => (
            <option key={id} value={id}>
              {nameById.get(id) ?? id}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          A character announcer calls the break, fouls and rack wins in their own voice — even the opponent, or a
          character not otherwise playing. Narration only; it never changes the rules.
        </p>
      </section>

      {/* Race to */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Match length</h3>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
          {RACE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setRaceTo(opt.value)}
              className={`flex-1 px-3 py-1.5 text-sm font-medium transition-colors ${
                raceTo === opt.value
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Who breaks */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Who breaks first</h3>
        <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
          {BREAK_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setHumanBreaks(opt.value)}
              className={`flex-1 px-3 py-1.5 text-sm font-medium transition-colors ${
                humanBreaks === opt.value
                  ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                  : "bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--muted)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">Later racks alternate the break.</p>
      </section>
    </TurnGameSetup>
  );
}
