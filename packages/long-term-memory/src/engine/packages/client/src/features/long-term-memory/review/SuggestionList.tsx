import type { ReactNode, Ref } from "react";
import { ChevronRight, CircleAlert } from "lucide-react";
import { Button, Chip, JoinedSwitch, openRowStyle, pressedButtonStyle } from "../shared-controls";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { SelectionCheckbox } from "./ReviewControls";

/** A mark that needs attention: said in words with an icon, never by colour alone. */
export function AttentionChip({ children, ...props }: { children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <Chip tone="warning" {...props}>
      <CircleAlert aria-hidden="true" size="0.75rem" className="mr-1 inline-block" style={{ verticalAlign: "-1px" }} />
      {children}
    </Chip>
  );
}

export type SuggestionListRow = {
  id: string;
  title: string;
  subtitle: string;
  selected: boolean;
  marks: ReactNode;
};

export type SuggestionListSource = {
  id: string;
  title: string;
  titleHint?: string;
  folded: boolean;
  conflicts: number;
  blocked: boolean;
  total: number;
  rows: SuggestionListRow[];
};

function SuggestionSource({
  source,
  openId,
  resultsOpen,
  onToggleFold,
  onToggleSource,
  onToggleRow,
  onOpenRow,
  onResults,
}: {
  source: SuggestionListSource;
  openId: string | null;
  resultsOpen: boolean;
  onToggleFold: () => void;
  onToggleSource: () => void;
  onToggleRow: (id: string) => void;
  onOpenRow: (id: string) => void;
  onResults: () => void;
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const plural = (count: number, key: string) =>
    localizeUi(
      `ui.longTermMemory.reviewqueue.${key}${selectLtmPluralForm(locale, count) === "one" ? "One" : "Other"}`,
      {
        count,
      },
    );
  const selected = source.rows.filter((row) => row.selected).length;
  const panelId = `ltm-review-source-panel-${source.id}`;
  return (
    <div data-ltm-review-source={source.id}>
      <div
        data-ltm-band={resultsOpen ? undefined : ""}
        className="flex items-center gap-1 pr-2"
        style={openRowStyle(resultsOpen)}
      >
        {source.rows.length ? (
          <SelectionCheckbox
            compact
            checked={selected === source.rows.length}
            indeterminate={selected > 0 && selected < source.rows.length}
            label={localizeUi("ui.longTermMemory.reviewqueue.selectAllInSource", { title: source.title })}
            onChange={onToggleSource}
          />
        ) : (
          // Nothing to tick here; the space keeps the title in line with the other headings.
          <span aria-hidden="true" className="w-11 shrink-0" />
        )}
        <button
          type="button"
          data-ltm-review-source-select={source.id}
          aria-expanded={!source.folded}
          aria-controls={panelId}
          onClick={onToggleFold}
          className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-start gap-1.5 rounded-md py-2 text-left hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
        >
          <ChevronRight
            aria-hidden="true"
            size="0.875rem"
            className={`mt-0.5 shrink-0 transition-transform ${source.folded ? "" : "rotate-90"}`}
          />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold" title={source.titleHint}>
              {source.title}
            </span>
            <span className="block text-xs text-[var(--muted-foreground)]">
              {plural(source.total, "suggestionCount")}
              {source.folded && source.conflicts ? `, ${plural(source.conflicts, "conflictCount")}` : ""}
            </span>
            {source.blocked ? (
              <span className="mt-1 flex flex-wrap gap-1 text-xs">
                <AttentionChip data-ltm-review-source-blocked="">
                  {localizeUi("ui.longTermMemory.reviewqueue.sourceHasBlocked")}
                </AttentionChip>
              </span>
            ) : null}
          </span>
        </button>
        <Button
          data-ltm-review-results={source.id}
          aria-label={localizeUi("ui.longTermMemory.reviewqueue.resultsForSource", { title: source.title })}
          aria-pressed={resultsOpen}
          className="shrink-0"
          style={pressedButtonStyle(resultsOpen)}
          onClick={onResults}
        >
          {localizeUi("ui.longTermMemory.reviewqueue.results")}
        </Button>
      </div>
      <div id={panelId} hidden={source.folded}>
        {source.rows.map((row) => (
          // Set in from the source above it: its tick box is under the source's fold arrow, its title under the title.
          <div
            key={row.id}
            data-ltm-review-row={row.id}
            className={`flex items-start border-t border-[var(--border)] pl-5 pr-2 hover:bg-[var(--accent)] ${row.selected ? "bg-[var(--accent)]/50" : ""}`}
            style={openRowStyle(openId === row.id)}
          >
            <SelectionCheckbox
              compact
              checked={row.selected}
              label={localizeUi("ui.longTermMemory.memoryvault.selectValue1", {
                value1: `${row.title}, ${row.subtitle}`,
              })}
              onChange={() => onToggleRow(row.id)}
            />
            <button
              type="button"
              data-ltm-review-mutation-toggle={row.id}
              aria-current={openId === row.id || undefined}
              onClick={() => onOpenRow(row.id)}
              className="min-h-11 min-w-0 flex-1 cursor-pointer px-1 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
            >
              <span className={`block break-words text-sm ${openId === row.id ? "font-bold" : "font-medium"}`}>
                {row.title}
              </span>
              <span className="block break-words text-xs text-[var(--muted-foreground)]">{row.subtitle}</span>
              {row.marks ? <span className="mt-1 flex flex-wrap gap-1 text-xs">{row.marks}</span> : null}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The queue's left column: filters, bulk choices, then every waiting suggestion under its source. */
export default function SuggestionList({
  sources,
  openId,
  resultsSourceId,
  filter,
  total,
  conflicts,
  allSelected,
  someSelected,
  bulk,
  bulkRef,
  onFilter,
  onToggleAll,
  onToggleFold,
  onToggleSource,
  onToggleRow,
  onOpenRow,
  onResults,
}: {
  sources: SuggestionListSource[];
  openId: string | null;
  resultsSourceId: string | null;
  /** The filter in force; `null` while only the sources with a blocked suggestion are listed. */
  filter: "all" | "conflicts" | null;
  total: number;
  conflicts: number;
  allSelected: boolean;
  someSelected: boolean;
  /** The actions for the ticked suggestions, once any are ticked. */
  bulk: ReactNode;
  bulkRef: Ref<HTMLDivElement>;
  onFilter: (conflictsOnly: boolean) => void;
  onToggleAll: () => void;
  onToggleFold: (id: string) => void;
  onToggleSource: (id: string) => void;
  onToggleRow: (id: string) => void;
  onOpenRow: (id: string) => void;
  onResults: (id: string) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <div data-ltm-review-navigator>
      {total ? (
        <>
          <div className="border-b border-[var(--border)] p-2">
            <JoinedSwitch
              label={localizeUi("ui.longTermMemory.reviewqueue.filterSuggestions")}
              value={filter}
              onChange={(next) => onFilter(next === "conflicts")}
              options={[
                {
                  id: "all",
                  label: localizeUi("ui.longTermMemory.reviewqueue.filterAll"),
                  count: total,
                  buttonProps: { "data-ltm-review-filter": "all" },
                },
                {
                  id: "conflicts",
                  label: localizeUi("ui.longTermMemory.reviewqueue.filterConflicts"),
                  count: conflicts,
                  buttonProps: { "data-ltm-review-filter": "conflicts" },
                },
              ]}
            />
          </div>
          {/* The actions join the row Select all is in, so ticking a suggestion moves the list as little as possible. */}
          <div
            ref={bulkRef}
            data-ltm-review-batch-actions={bulk ? "" : undefined}
            role={bulk ? "group" : undefined}
            aria-label={bulk ? localizeUi("ui.longTermMemory.reviewqueue.batchActions") : undefined}
            className={`flex items-start gap-1 border-b border-[var(--border)] bg-[var(--background)] py-1 pr-2 ${bulk ? "" : "pl-3.5"}`}
          >
            <SelectionCheckbox
              compact={Boolean(bulk)}
              checked={allSelected}
              indeterminate={someSelected}
              label={localizeUi("ui.longTermMemory.reviewqueue.selectAll")}
              onChange={onToggleAll}
            />
            {bulk ? <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{bulk}</div> : null}
          </div>
        </>
      ) : null}
      <div data-ltm-review-rows>
        {sources.map((source) => (
          <SuggestionSource
            key={source.id}
            source={source}
            openId={openId}
            resultsOpen={resultsSourceId === source.id}
            onToggleFold={() => onToggleFold(source.id)}
            onToggleSource={() => onToggleSource(source.id)}
            onToggleRow={onToggleRow}
            onOpenRow={onOpenRow}
            onResults={() => onResults(source.id)}
          />
        ))}
        {sources.length ? null : (
          <p className="p-3 text-xs text-[var(--muted-foreground)]">
            {localizeUi(
              total
                ? "ui.longTermMemory.reviewqueue.noSuggestionsMatch"
                : "ui.longTermMemory.reviewqueue.noProposedMemoriesAwaitReviewForSource",
            )}
          </p>
        )}
      </div>
    </div>
  );
}
