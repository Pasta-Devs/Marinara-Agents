import { useId, useRef, useState, type ReactNode, type Ref } from "react";
import { ChevronDown, RefreshCw, Search } from "lucide-react";
import type { LtmMode } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Select } from "../../../components/ui/Select";
import { Button, IconButton, ShowMore, inputClass } from "../shared-controls";
import type { LtmTranslationFunction } from "../localization";

export type SourceStatusFilter = "all" | "ready" | "imported" | "hidden";

/** The status tabs' id prefix; the results list under them is `${prefix}-panel-${filter}`. */

/**
 * The one navigator header every source list uses: title and count, then one filter line: search, one filter button that
 * opens Mode plus whatever else the caller puts in `filterContent` (Branch, Find sources in), and an icon-only Reload.
 * The caller says what the button reads (`filterSummary`); lorebooks pass `onToggleSelection` for their Select/Done
 * button, flat sources tick rows in place and pass none. "Load more" is `SourceLoadMore`, under the list.
 */
export function SourceNavigatorBar({
  localizeUi,
  title,
  count,
  onToggleSelection,
  selectionMode = false,
  top,
  query,
  onQueryChange,
  searchRef,
  filterSummary,
  filterContent,
  modeFilter,
  modeLocked,
  onModeChange,
  reloading,
  onReload,
  afterFilters,
  children,
}: {
  localizeUi: LtmTranslationFunction;
  title: string;
  count: number;
  selectionMode?: boolean;
  onToggleSelection?: () => void;
  top?: ReactNode;
  query: string;
  onQueryChange: (value: string) => void;
  searchRef?: Ref<HTMLInputElement>;
  filterSummary: string;
  filterContent?: ReactNode;
  modeFilter: LtmMode | "all";
  modeLocked: boolean;
  onModeChange: (mode: LtmMode | "all") => void;
  reloading: boolean;
  onReload: () => void;
  afterFilters?: ReactNode;
  children?: ReactNode;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelId = useId();
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  return (
    <header className="space-y-3 border-b border-[var(--border)] bg-[var(--secondary)]/25 p-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--muted-foreground)]">{count}</span>
          {onToggleSelection ? (
            <Button className="mari-editor-action--compact" onClick={onToggleSelection}>
              {localizeUi(
                selectionMode
                  ? "ui.longTermMemory.sourcesworkspace.doneSelecting"
                  : "ui.longTermMemory.sourcesworkspace.selectSources",
              )}
            </Button>
          ) : null}
        </div>
      </div>
      {top}
      {/* One wrapping row: search, one filter button, Reload. The button opens the panel under the row. */}
      <div className="flex flex-wrap items-center gap-2" data-ltm-source-filters>
        <label className="relative block" style={{ flex: "1 1 12rem" }}>
          <Search
            aria-hidden="true"
            size="0.875rem"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
          />
          <input
            ref={searchRef}
            className={`${inputClass} pl-9`}
            value={query}
            placeholder={localizeUi("ui.longTermMemory.sourcesworkspace.searchSources")}
            aria-label={localizeUi("ui.longTermMemory.sourcesworkspace.searchSources")}
            data-ltm-source-search
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </label>
        <Button
          className="max-w-full"
          aria-expanded={filtersOpen}
          aria-controls={panelId}
          ref={filterToggleRef}
          data-ltm-source-filter-toggle
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <span className="min-w-0 truncate">{filterSummary}</span>
          <ChevronDown
            aria-hidden="true"
            size="0.875rem"
            className={`shrink-0 transition-transform${filtersOpen ? " rotate-180" : ""}`}
          />
        </Button>
        <IconButton
          icon={RefreshCw}
          iconClassName={reloading ? "animate-spin motion-reduce:animate-none" : undefined}
          label={localizeUi("ui.longTermMemory.sourcesworkspace.reloadList")}
          disabled={reloading}
          onClick={onReload}
          data-ltm-source-action="refresh-preview"
        />
        {/* Always mounted so the toggle's aria-controls resolves; the layout sits on the inner div so no display class overrides `hidden`. */}
        <div
          id={panelId}
          role="group"
          aria-label={localizeUi("ui.longTermMemory.sourcesworkspace.filters")}
          hidden={!filtersOpen}
          className="w-full"
          data-ltm-source-filter-panel
          onKeyDown={(event) => {
            // An open picker in the panel (Find sources in) owns its own Escape.
            if (
              event.key !== "Escape" ||
              event.defaultPrevented ||
              event.currentTarget.querySelector('[aria-expanded="true"]')
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            setFiltersOpen(false);
            filterToggleRef.current?.focus();
          }}
        >
          <div className="flex w-full flex-wrap items-start gap-3 rounded-md border border-[var(--border)] p-3">
            <label className="flex min-h-11 items-center gap-2 text-xs font-medium">
              {localizeUi("ui.longTermMemory.transferworkbench.mode")}
              {/* While a task runs the field stays focusable and dimmed and ignores a pick, as a locked button does. */}
              <Select<LtmMode | "all">
                label={localizeUi("ui.longTermMemory.sourcesworkspace.filterSourcesByMode")}
                className={`${inputClass} w-36${modeLocked ? " opacity-50" : ""}`}
                value={modeFilter}
                onChange={(mode) => {
                  if (!modeLocked) onModeChange(mode);
                }}
                options={[
                  { value: "all", label: localizeUi("ui.longTermMemory.sourcesworkspace.all") },
                  { value: "game", label: localizeUi("ui.longTermMemory.sourcesworkspace.game") },
                  { value: "conversation", label: localizeUi("ui.longTermMemory.sourcesworkspace.conversation") },
                  { value: "roleplay", label: localizeUi("ui.longTermMemory.sourcesworkspace.roleplay") },
                ]}
              />
            </label>
            {filterContent}
          </div>
        </div>
      </div>
      {afterFilters}
      {children}
    </header>
  );
}

/** "Load more" for a source list: under the list, where the next rows will appear. */
export function SourceLoadMore({
  localizeUi,
  hasNextPage,
  fetching,
  fetchingNextPage,
  onLoadMore,
}: {
  localizeUi: LtmTranslationFunction;
  hasNextPage: boolean;
  fetching: boolean;
  fetchingNextPage: boolean;
  onLoadMore: () => void;
}) {
  if (!hasNextPage) return null;
  return (
    <div className="border-t border-[var(--border)] p-3">
      <ShowMore busy={fetchingNextPage} disabled={fetching} onClick={onLoadMore} data-ltm-source-action="load-more">
        {localizeUi(
          fetchingNextPage
            ? "ui.longTermMemory.sourcesworkspace.loadingMoreSources"
            : "ui.longTermMemory.sourcesworkspace.loadMoreSources",
        )}
      </ShowMore>
    </div>
  );
}

/** The one Cancel for a running import or refresh; `attribute` keeps each surface's existing test hook. */
export function SourceCancelButton({
  localizeUi,
  onCancel,
  attribute = "data-ltm-source-action",
}: {
  localizeUi: LtmTranslationFunction;
  onCancel: () => void;
  attribute?: "data-ltm-source-action" | "data-ltm-lorebook-action";
}) {
  const label = localizeUi("ui.longTermMemory.memoryvault.cancel");
  return attribute === "data-ltm-lorebook-action" ? (
    <Button destructive onClick={onCancel} data-ltm-lorebook-action="cancel-import">
      {label}
    </Button>
  ) : (
    <Button destructive onClick={onCancel} data-ltm-source-action="cancel-import">
      {label}
    </Button>
  );
}
