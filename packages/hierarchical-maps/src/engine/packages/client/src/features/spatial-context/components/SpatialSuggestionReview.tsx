import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";

/** Which suggestions the user turned down. Everything starts ticked. */
export function useSuggestionTicks() {
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  return {
    isTicked: (key: string) => !unticked.has(key),
    reset: () => setUnticked(new Set()),
    untickAll: (keys: string[]) => setUnticked(new Set(keys)),
    toggle: (key: string) =>
      setUnticked((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
  };
}

interface SpatialSuggestionReviewProps {
  summary: ReactNode;
  listLabel: string;
  keys: string[];
  ticks: ReturnType<typeof useSuggestionTicks>;
  applyLabel: (count: number) => string;
  onApply: () => void;
  /** One list item per place. */
  children: ReactNode;
}

/** The review list of an AI tool, with the button that applies what is still ticked. */
export function SpatialSuggestionReview({
  summary,
  listLabel,
  keys,
  ticks,
  applyLabel,
  onApply,
  children,
}: SpatialSuggestionReviewProps) {
  const tickedCount = keys.filter(ticks.isTicked).length;
  return (
    <div className="mt-3 flex flex-1 flex-col">
      <div className="space-y-2 text-xs text-[var(--marinara-editor-muted)]">{summary}</div>
      {keys.length > 0 && (
        <>
          <ul className="mt-3 max-h-[60vh] space-y-3 overflow-y-auto pr-1" aria-label={listLabel}>
            {children}
          </ul>
          <div className="mt-auto flex flex-wrap justify-end gap-2 pt-4">
            <button
              type="button"
              onClick={() => (tickedCount > 0 ? ticks.untickAll(keys) : ticks.reset())}
              className="mari-editor-action inline-flex min-h-11 px-3 text-xs"
            >
              {tickedCount > 0 ? "Untick all" : "Tick all"}
            </button>
            <button
              type="button"
              disabled={tickedCount === 0}
              onClick={onApply}
              className="mari-editor-action mari-editor-action--primary inline-flex min-h-11 px-4 text-xs disabled:opacity-50"
            >
              <Check size="0.8125rem" /> {applyLabel(tickedCount)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
