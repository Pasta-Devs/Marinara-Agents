// WordleSetup — today's Wordle (conversation mode)
// Opened from the /fiveletters command or the natural-language launcher. Shows the
// chat's results and streaks for today and lets the player pick which
// characters race them for the word. Each chat has one word a day, and every
// seat gets one go at it.
import { useState } from "react";
import { Grid3x3 } from "lucide-react";
import { localWordleDay, useStartWordle, useWordleDaily, type WordleDailyResult } from "../../hooks/use-wordle";
import { useWordleGameStore } from "../../stores/wordle-game.store";
import { WORDLE_MAX_PLAYERS } from "../../../../shared/src/features/turn-games/wordle/types";
import { PlayerChecklist, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

function resultLabel(result: WordleDailyResult): string {
  if (result.status === "solved") return `solved in ${result.guesses}`;
  if (result.status === "failed") return "missed it";
  return "gave up";
}

function untilMidnight(now: Date): string {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minutes = Math.max(1, Math.ceil((midnight.getTime() - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export function WordleSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartWordle(chatId);
  const day = localWordleDay();
  const daily = useWordleDaily(chatId, day, open);
  const activeGame = useWordleGameStore((s) => s.byChat[chatId] ?? null);
  const { chat, charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);
  // The runner seats the human as the chat's persona, or "human" without one.
  const humanSeatId = (chat as { personaId?: string | null } | undefined)?.personaId || "human";

  // Reopening the modal refetches the record while the one from before the last game is still cached. Nothing that
  // depends on it (who has played, the players list, Play) shows until the fresh copy arrives.
  const checking = daily.isPending || daily.isFetching;
  const ready = daily.isSuccess && !daily.isFetching;
  const results = daily.data?.results ?? {};
  const standings = daily.data?.standings ?? {};
  const youPlayed = !!results[humanSeatId];
  const maxCharacters = WORDLE_MAX_PLAYERS - 1;
  const available = charIds.filter((id) => !results[id]);

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const defaultSelection = () => new Set(available.slice(0, maxCharacters));
  const selectedIds = new Set([...(selected ?? defaultSelection())].filter((id) => available.includes(id)));
  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set([...(current ?? defaultSelection())].filter((entry) => available.includes(entry)));
      if (next.has(id)) next.delete(id);
      else if (next.size < maxCharacters) next.add(id);
      return next;
    });

  const botCharacterIds = available.filter((id) => selectedIds.has(id)).slice(0, maxCharacters);
  const streaks: Record<string, number> = {};
  for (const seatId of [humanSeatId, ...botCharacterIds]) streaks[seatId] = standings[seatId]?.before ?? 0;

  const streakOf = (seatId: string) => {
    const current = standings[seatId]?.current ?? 0;
    return current > 0 ? `${current}-day streak` : "";
  };
  const todayRows = Object.entries(results);

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Today's Five Letters"
      icon={Grid3x3}
      start={start}
      body={
        ready && !youPlayed
          ? {
              gameType: "wordle",
              config: { day, chatId, streaks, players: botCharacterIds },
              botCharacterIds,
              humanFirst: true,
            }
          : null
      }
      label={`Play (${botCharacterIds.length + 1}p)`}
      pendingLabel="Picking the word…"
      closeLabel={ready && youPlayed ? "Close" : undefined}
    >
      <p className="text-sm text-[var(--muted-foreground)]">
        One word a day for this chat ({day}). Everyone guesses the same word on their own board, one guess per turn. The
        table sees your colors, not your letters, until the game is over. Fewest guesses wins.
      </p>

      {checking && <p className="text-sm text-[var(--muted-foreground)]">Checking today's results…</p>}
      {daily.isError && (
        <p className="text-sm text-red-600">Could not load today's results. Close this and try again.</p>
      )}

      {ready && todayRows.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Today so far</h3>
          <ul className="space-y-0.5 text-sm text-[var(--foreground)]">
            {todayRows.map(([seatId, result]) => (
              <li key={seatId}>
                {seatId === humanSeatId ? "You" : (nameById.get(seatId) ?? result.name)}: {resultLabel(result)}
                {streakOf(seatId) && <span className="text-[var(--muted-foreground)]"> · {streakOf(seatId)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready && youPlayed ? (
        <p className="rounded-lg bg-[var(--primary)]/10 px-3 py-2 text-center text-sm font-semibold text-[var(--primary)]">
          You've had your go at today's word. The next one unlocks in {untilMidnight(new Date())}.
        </p>
      ) : (
        ready && (
          <section>
            <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Players</h3>
            {available.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                {charIds.length === 0
                  ? "Just you today. Add characters to this chat to race them."
                  : "Every character here has played today, so it's just you."}
              </p>
            ) : (
              <PlayerChecklist
                ids={available}
                nameById={nameById}
                selected={selectedIds}
                max={maxCharacters}
                onToggle={toggleSelected}
                extra={(id) => <span className="ml-auto text-xs text-[var(--muted-foreground)]">{streakOf(id)}</span>}
              />
            )}
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              You plus up to {maxCharacters} characters. Once you've made a guess, ending the game early still uses your
              go for today.
            </p>
          </section>
        )
      )}
    </TurnGameSetup>
  );
}
