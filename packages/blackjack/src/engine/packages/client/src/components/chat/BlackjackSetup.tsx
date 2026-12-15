// BlackjackSetup — game configuration modal (conversation mode)
// Opened from the /blackjack command or the natural-language launcher. Lets
// the player pick which characters sit down to play, an optional character
// to deal for the house, and the table's stakes and house rules.
import { useState } from "react";
import { Club } from "lucide-react";
import { Select } from "../ui/Select";
import { useStartBlackjack } from "../../hooks/use-blackjack";
import { useBlackjackGameStore } from "../../stores/blackjack-game.store";
import {
  BLACKJACK_MAX_PLAYERS,
  DEFAULT_BLACKJACK_CONFIG,
} from "../../../../shared/src/features/turn-games/blackjack/types";
import { PlayerChecklist, TurnGameSetup, useTurnGameSetup, type TurnGameSetupProps } from "./TurnGameSetup";

const DECK_CHOICES = [1, 2, 4, 6, 8];
/** An integer from a number field's text, held to [min, max]; blank or unreadable text falls back. */
function clampInput(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.floor(Number(raw));
  return raw.trim() === "" || !Number.isFinite(value) ? fallback : Math.min(max, Math.max(min, value));
}

const inputClass =
  "mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-sm text-[var(--foreground)]";

export function BlackjackSetup({ chatId, open, onClose }: TurnGameSetupProps) {
  const start = useStartBlackjack(chatId);
  const activeGame = useBlackjackGameStore((s) => s.byChat[chatId] ?? null);
  const { charIds, nameById } = useTurnGameSetup({ chatId, open, onClose }, activeGame);

  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [dealerCharacterId, setDealerCharacterId] = useState<string | null>(null);
  // Raw strings so a half-typed number survives; each is clamped to the engine's bounds on blur and on submit.
  const [bankrollInput, setBankrollInput] = useState(String(DEFAULT_BLACKJACK_CONFIG.startingBankroll));
  const [minBetInput, setMinBetInput] = useState(String(DEFAULT_BLACKJACK_CONFIG.minBet));
  const [decks, setDecks] = useState(DEFAULT_BLACKJACK_CONFIG.decks);
  const [roundLimitInput, setRoundLimitInput] = useState(String(DEFAULT_BLACKJACK_CONFIG.roundLimit));
  const [dealerHitsSoft17, setDealerHitsSoft17] = useState(DEFAULT_BLACKJACK_CONFIG.dealerHitsSoft17);

  // A character dealer takes one of the seven spots and plays no hand.
  const maxPlayers = BLACKJACK_MAX_PLAYERS - 1 - (dealerCharacterId ? 1 : 0);
  const playerIds = charIds.filter((id) => id !== dealerCharacterId);
  const defaultSelection = () => new Set(playerIds.slice(0, maxPlayers));
  const selectedIds = new Set([...(selected ?? defaultSelection())].filter((id) => playerIds.includes(id)));

  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set([...(current ?? defaultSelection())].filter((entry) => playerIds.includes(entry)));
      if (next.has(id)) next.delete(id);
      else if (next.size < maxPlayers) next.add(id);
      return next;
    });

  const botCharacterIds = [
    ...playerIds.filter((id) => selectedIds.has(id)).slice(0, maxPlayers),
    ...(dealerCharacterId ? [dealerCharacterId] : []),
  ];
  const playerCount = selectedIds.size + 1;
  const startingBankroll = clampInput(bankrollInput, 100, 1_000_000, DEFAULT_BLACKJACK_CONFIG.startingBankroll);
  const minBetCap = Math.max(1, Math.floor(startingBankroll / 4));
  const minBet = clampInput(minBetInput, 1, minBetCap, Math.min(DEFAULT_BLACKJACK_CONFIG.minBet, minBetCap));
  const roundLimit = clampInput(roundLimitInput, 0, 1000, DEFAULT_BLACKJACK_CONFIG.roundLimit);

  return (
    <TurnGameSetup
      open={open}
      onClose={onClose}
      title="Start Blackjack"
      icon={Club}
      start={start}
      body={
        botCharacterIds.length >= 1
          ? {
              gameType: "blackjack",
              config: {
                startingBankroll,
                minBet,
                decks,
                dealerHitsSoft17,
                roundLimit,
                dealerCharacterId,
              },
              botCharacterIds,
              humanFirst: true,
            }
          : null
      }
      label={`Deal (${playerCount}p)`}
      pendingLabel="Shuffling…"
    >
      {/* Dealer */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Dealer</h3>
        <Select
          label="Dealer"
          value={dealerCharacterId ?? ""}
          options={[
            { value: "", label: "House dealer (silent)" },
            ...charIds.map((id) => ({ value: id, label: nameById.get(id) ?? id })),
          ]}
          onChange={(value) => setDealerCharacterId(value || null)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]"
        />
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          A character dealer runs the table for the house and calls each round in their own voice instead of playing.
          The cards are dealt fairly either way.
        </p>
      </section>

      {/* Players */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Players</h3>
        {playerIds.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">
            {charIds.length === 0 ? "Add at least one character to this chat to play." : "Just you against the dealer."}
          </p>
        ) : (
          <PlayerChecklist
            ids={playerIds}
            nameById={nameById}
            selected={selectedIds}
            max={maxPlayers}
            onToggle={toggleSelected}
          />
        )}
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          Seven spots at the table: you plus up to {maxPlayers} character{maxPlayers === 1 ? "" : "s"}.
        </p>
      </section>

      {/* Stakes and house rules */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-[var(--foreground)]">Table</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm text-[var(--foreground)]">
            Starting chips
            <input
              type="number"
              min={100}
              max={1_000_000}
              value={bankrollInput}
              onChange={(e) => setBankrollInput(e.target.value)}
              onBlur={() => {
                // The bet cap follows the chips, so settle the bet against the new cap too.
                setBankrollInput(String(startingBankroll));
                setMinBetInput(String(minBet));
              }}
              className={inputClass}
            />
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Minimum bet
            <input
              type="number"
              min={1}
              max={minBetCap}
              value={minBetInput}
              onChange={(e) => setMinBetInput(e.target.value)}
              onBlur={() => setMinBetInput(String(minBet))}
              className={inputClass}
            />
            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">Up to {minBetCap}.</span>
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Decks in the shoe
            <Select
              label="Decks in the shoe"
              value={String(decks)}
              options={DECK_CHOICES.map((count) => ({ value: String(count), label: String(count) }))}
              onChange={(value) => setDecks(Number(value))}
              className={inputClass}
            />
          </label>
          <label className="text-sm text-[var(--foreground)]">
            Round limit
            <input
              type="number"
              min={0}
              max={1000}
              value={roundLimitInput}
              onChange={(e) => setRoundLimitInput(e.target.value)}
              onBlur={() => setRoundLimitInput(String(roundLimit))}
              className={inputClass}
            />
            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">0 = until you run out of chips.</span>
          </label>
        </div>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-[var(--foreground)]">
          <input
            type="checkbox"
            checked={dealerHitsSoft17}
            onChange={(e) => setDealerHitsSoft17(e.target.checked)}
            className="accent-[var(--primary)]"
          />
          Dealer hits soft 17
        </label>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          Blackjack pays 3 to 2. Double on any two cards, split a pair once.
        </p>
      </section>
    </TurnGameSetup>
  );
}
