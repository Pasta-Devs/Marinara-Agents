import { useMemo, useRef } from "react";
import { ChevronRight, Link2, X } from "lucide-react";
import type { Lorebook, LorebookEntry, SpatialContextDefinition } from "@marinara-engine/shared";
import {
  applyLoreTidyProposals,
  findLoreTidyProposals,
  type SpatialLoreTidyProposal,
} from "../../../../../maps-shared/src/lore-inside";
import type { SpatialHierarchyProfile } from "../../../../../maps-shared/src/maps-model";
import { estimatedLoreTokensByPlace, placesNewlyOverLoreBudget, readableLoreEntries } from "../lore-budget";
import { eligibleSpatialLorebooks } from "./SpatialLorebookChecklist";
import { SpatialLoreBudgetNote } from "./SpatialLoreBudgetNote";
import { SpatialSuggestionReview, useSuggestionTicks } from "./SpatialSuggestionReview";
import { useModalKeyboardNavigation } from "./use-modal-keyboard-navigation";

interface SpatialMapLoreTidyProps {
  definition: SpatialContextDefinition;
  hierarchyProfile: SpatialHierarchyProfile;
  lorebooks: Lorebook[];
  excludedLorebookIds: string[];
  /** Undefined while the entries are still loading. */
  lorebookEntries: LorebookEntry[] | undefined;
  onClose: () => void;
  onApply: (
    definition: SpatialContextDefinition,
    hierarchyProfile: SpatialHierarchyProfile,
    removedLinkCount: number,
  ) => void;
}

function proposalKey(proposal: SpatialLoreTidyProposal): string {
  return JSON.stringify([proposal.locationId, proposal.entryId]);
}

/** Offers one "Everywhere inside" link for entries that are linked place by place. Changes only the unsaved map. */
export function SpatialMapLoreTidy({
  definition,
  hierarchyProfile,
  lorebooks,
  excludedLorebookIds,
  lorebookEntries,
  onClose,
  onApply,
}: SpatialMapLoreTidyProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalKeyboardNavigation({ dialogRef, initialFocusRef: closeRef, open: true, onEscape: onClose });
  const ticks = useSuggestionTicks();
  const proposals = useMemo(() => findLoreTidyProposals(definition, hierarchyProfile), [definition, hierarchyProfile]);
  const entryById = useMemo(
    () => new Map((lorebookEntries ?? []).map((entry) => [entry.id, entry])),
    [lorebookEntries],
  );
  const readableEntries = useMemo(
    () => readableLoreEntries(lorebookEntries ?? [], eligibleSpatialLorebooks(lorebooks, excludedLorebookIds)),
    [excludedLorebookIds, lorebookEntries, lorebooks],
  );
  const nameById = useMemo(
    () => new Map(definition.locations.map((location) => [location.id, location.name || "Untitled location"])),
    [definition.locations],
  );
  const names = (locationIds: readonly string[]) => locationIds.map((id) => nameById.get(id)).join(", ");
  const accepted = proposals.filter((proposal) => ticks.isTicked(proposalKey(proposal)));
  const next = applyLoreTidyProposals(definition, hierarchyProfile, accepted);
  const removedLinkCount = accepted.reduce((sum, proposal) => sum + proposal.removedLocationIds.length, 0);
  const fullPlaces = placesNewlyOverLoreBudget(
    estimatedLoreTokensByPlace(definition, hierarchyProfile, readableEntries),
    estimatedLoreTokensByPlace(next.definition, next.hierarchyProfile, readableEntries),
  );

  return (
    <div
      ref={dialogRef}
      data-chat-floating-panel
      data-marinara-lore-tidy
      role="dialog"
      aria-modal="true"
      aria-label="Tidy links"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--background)]/90 p-3 sm:p-4"
    >
      <div className="flex max-h-[min(90vh,52rem)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--background)] shadow-2xl">
        <div className="flex min-h-12 items-center gap-3 border-b border-[var(--marinara-chat-chrome-panel-divider)] px-4 py-3">
          <Link2 size="0.9375rem" className="text-[var(--marinara-chat-chrome-accent)]" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-[var(--marinara-chat-chrome-panel-title)]">Tidy links</h2>
            <p className="text-[0.6875rem] text-[var(--marinara-chat-chrome-panel-muted)]">
              Replace the same link on many places with a single one.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="mari-chrome-control h-11 w-11 shrink-0 justify-center p-0"
            aria-label="Close Tidy links"
          >
            <X size="0.875rem" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 pt-1">
          <SpatialSuggestionReview
            summary={
              proposals.length === 0 ? (
                <p>Nothing to tidy. No entry is linked to most of the places inside another place.</p>
              ) : (
                <>
                  <p>No place loses an entry. Nothing is saved until you click Save on the map.</p>
                  <SpatialLoreBudgetNote definition={definition} locationIds={fullPlaces} />
                </>
              )
            }
            listLabel="Links to tidy"
            keys={proposals.map(proposalKey)}
            ticks={ticks}
            applyLabel={() => `Remove ${removedLinkCount} ${removedLinkCount === 1 ? "link" : "links"}`}
            onApply={() => onApply(next.definition, next.hierarchyProfile, removedLinkCount)}
          >
            {proposals.map((proposal) => {
              const key = proposalKey(proposal);
              const removedCount = proposal.removedLocationIds.length;
              const gainedCount = proposal.gainedLocationIds.length;
              return (
                <li
                  key={key}
                  className="rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] p-2 text-xs"
                >
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 hover:bg-[var(--marinara-chat-chrome-highlight-bg)]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={ticks.isTicked(key)}
                      onChange={() => ticks.toggle(key)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-[var(--marinara-editor-title)]">
                        {entryById.get(proposal.entryId)?.name || "Untitled entry"}
                      </span>
                      <span className="mt-0.5 block leading-relaxed text-[var(--marinara-editor-muted)]">
                        One link at {nameById.get(proposal.locationId)}, read everywhere inside.
                      </span>
                    </span>
                  </label>
                  {gainedCount > 0 && (
                    <p className="px-2 pb-2 leading-relaxed text-[var(--marinara-editor-title)]">
                      {gainedCount} {gainedCount === 1 ? "place gets" : "places get"} it for the first time:{" "}
                      {names(proposal.gainedLocationIds)}
                    </p>
                  )}
                  <details className="group px-2">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[var(--marinara-editor-muted)]">
                      <ChevronRight
                        size="0.75rem"
                        aria-hidden="true"
                        className="transition-transform duration-200 group-open:rotate-90"
                      />
                      {removedCount} {removedCount === 1 ? "link" : "links"} no longer needed
                    </summary>
                    <p className="pb-2 leading-relaxed text-[var(--marinara-editor-muted)]">
                      {names(proposal.removedLocationIds)}
                    </p>
                  </details>
                </li>
              );
            })}
          </SpatialSuggestionReview>
        </div>
      </div>
    </div>
  );
}
