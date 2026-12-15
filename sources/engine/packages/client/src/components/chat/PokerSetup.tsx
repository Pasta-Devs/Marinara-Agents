// ──────────────────────────────────────────────
// PokerSetup — game configuration modal (conversation mode)
// ──────────────────────────────────────────────
// Opened from the /poker command or the natural-language launcher. Lets the
// player pick which characters sit down as bots, an optional character to
// voice the dealer, and the table's starting stakes.
import { useState } from "react";
import { Spade } from "lucide-react";
import { DEFAULT_POKER_CONFIG } from "@marinara-engine/shared";
import { useStartPoker } from "../../hooks/use-poker";
import { usePokerGameStore } from "../../stores/poker-game.store";
import { PlayerChecklist, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

// 8 seats total (you + up to this many bots).
const MAX_BOTS = 7;

export function PokerSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartPoker(chatId);
  const activeGame = usePokerGameStore((s) => (s.current?.chatId === chatId ? s.current : null));
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [dealerCharacterId, setDealerCharacterId] = useState<string | null>(null);
  const [startingStack, setStartingStack] = useState(DEFAULT_POKER_CONFIG.startingStack);
  const [smallBlind, setSmallBlind] = useState(DEFAULT_POKER_CONFIG.smallBlind);
  const [blindIncreaseEveryHands, setBlindIncreaseEveryHands] = useState(DEFAULT_POKER_CONFIG.blindIncreaseEveryHands);
  const [handLimit, setHandLimit] = useState(DEFAULT_POKER_CONFIG.handLimit);

  // Default selection = every character in the chat, capped at the 7-bot seat
  // limit (recomputed lazily once ids are known).
  const selectedIds = selected ?? new Set(charIds.slice(0, MAX_BOTS));

  const toggleSelected = (id: string) =>
    // Derive from the updater's `current` (not the render-time `selectedIds`) so
    // batched toggles don't clobber each other; fall back to the capped default
    // only before the user's first selection (current === null).
    setSelected((current) => {
      const base = current ?? new Set(charIds.slice(0, MAX_BOTS));
      const next = new Set(base);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_BOTS) next.add(id);
      return next;
    });

  const botCount = selectedIds.size;
  const bigBlind = Math.max(1, Math.floor(smallBlind)) * 2;

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Poker"
      icon={Spade}
      start={start}
      body={
        botCount >= 1
          ? {
              gameType: "poker",
              config: {
                startingStack,
                smallBlind,
                blindIncreaseEveryHands,
                handLimit,
                dealerCharacterId,
              },
              botCharacterIds: charIds.filter((id) => selectedIds.has(id)),
              humanFirst: true,
            }
          : null
      }
      label={`Deal (${botCount + 1}p)`}
      pendingLabel="Dealing…"
    >
      {/* Players */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Players</h3>
        {charIds.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">Add at least one character to this chat to play.</p>
        ) : (
          <PlayerChecklist
            ids={charIds}
            nameById={nameById}
            selected={selectedIds}
            max={MAX_BOTS}
            onToggle={toggleSelected}
          />
        )}
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">8 seats max (you + up to {MAX_BOTS} characters).</p>
      </section>

      {/* Dealer */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Dealer</h3>
        <select
          value={dealerCharacterId ?? ""}
          onChange={(e) => setDealerCharacterId(e.target.value || null)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]"
        >
          <option value="">House dealer (silent)</option>
          {charIds.map((id) => (
            <option key={id} value={id}>
              {nameById.get(id) ?? id}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          A character dealer announces hands, flops and showdowns in their own voice. The house dealer deals silently.
          The cards are dealt fairly either way.
        </p>
      </section>

      {/* Stakes */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Stakes</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm text-[var(--foreground)]">
            Starting stack
            <input
              type="number"
              min={100}
              max={1_000_000}
              value={startingStack}
              onChange={(e) => setStartingStack(Math.max(100, Number(e.target.value) || DEFAULT_POKER_CONFIG.startingStack))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
            />
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Small blind
            <input
              type="number"
              min={1}
              value={smallBlind}
              onChange={(e) => setSmallBlind(Math.max(1, Number(e.target.value) || DEFAULT_POKER_CONFIG.smallBlind))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
            />
            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">Big blind is double ({bigBlind}).</span>
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Blinds double every
            <input
              type="number"
              min={0}
              value={blindIncreaseEveryHands}
              onChange={(e) => setBlindIncreaseEveryHands(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
            />
            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">Hands (0 = never).</span>
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Hand limit
            <input
              type="number"
              min={0}
              value={handLimit}
              onChange={(e) => setHandLimit(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]"
            />
            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">0 = play until someone busts.</span>
          </label>
        </div>
      </section>
    </TurnGameSetup>
  );
}
