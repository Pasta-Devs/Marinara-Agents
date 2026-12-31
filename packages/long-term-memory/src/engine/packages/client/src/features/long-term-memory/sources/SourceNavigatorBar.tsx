import { useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { RefreshCw } from "lucide-react";
import type { LtmMode } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { SearchInput } from "../../../components/ui/SearchInput";
import { Select } from "../../../components/ui/Select";
import { Button, FiltersButton, IconButton, ShowMore, inputClass } from "../shared-controls";
import type { LtmTranslationFunction } from "../localization";

/**
 * The one row of search and filters every source list uses, above its card as in Memories: search, one Filters button
 * that opens Mode plus whatever else the caller puts in `filterContent` (Branch, Find sources in), and an icon-only
 * Reload. `activeFilters` names the choices that narrow the list: the button counts them and its tooltip names them.
 * Lorebooks pass `onToggleSelection` for their Select/Done button, flat sources tick rows in place and pass none.
 * "Load more" is `SourceLoadMore`, under the list.
 */
export function SourceNavigatorBar({
  localizeUi,
  onToggleSelection,
  selectionMode = false,
  hidden = false,
  query,
  onQueryChange,
  searchRef,
  activeFilters,
  filterContent,
  modeFilter,
  modeLocked,
  onModeChange,
  reloading,
  onReload,
}: {
  localizeUi: LtmTranslationFunction;
  selectionMode?: boolean;
  onToggleSelection?: () => void;
  /** Out of sight while the card shows an operation or a task's result; the open panel and its choices are kept. */
  hidden?: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  activeFilters: readonly string[];
  filterContent?: ReactNode;
  modeFilter: LtmMode | "all";
  modeLocked: boolean;
  onModeChange: (mode: LtmMode | "all") => void;
  reloading: boolean;
  onReload: () => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelId = useId();
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  return (
    <div hidden={hidden} data-ltm-source-filter-row>
      {/* One wrapping row: search, one filter button, Reload. The button opens the panel under the row. */}
      <div className="flex flex-wrap items-center gap-2" data-ltm-source-filters>
        <div className="min-w-0" style={{ flex: "1 1 8rem" }}>
          <SearchInput
            inputRef={searchRef}
            className="ltm-search"
            value={query}
            onChange={onQueryChange}
            placeholder={localizeUi("ui.longTermMemory.sourcesworkspace.searchSources")}
            label={localizeUi("ui.longTermMemory.sourcesworkspace.searchSources")}
            data-ltm-source-search
          />
        </div>
        <FiltersButton
          open={filtersOpen}
          active={activeFilters}
          aria-controls={panelId}
          ref={filterToggleRef}
          data-ltm-source-filter-toggle
          onClick={() => setFiltersOpen((open) => !open)}
        />
        <IconButton
          icon={RefreshCw}
          iconClassName={reloading ? "animate-spin motion-reduce:animate-none" : undefined}
          label={localizeUi("ui.longTermMemory.sourcesworkspace.reloadList")}
          disabled={reloading}
          onClick={onReload}
          data-ltm-source-action="refresh-preview"
        />
        {onToggleSelection ? (
          <Button className="shrink-0" onClick={onToggleSelection}>
            {localizeUi(
              selectionMode
                ? "ui.longTermMemory.sourcesworkspace.doneSelecting"
                : "ui.longTermMemory.sourcesworkspace.selectSources",
            )}
          </Button>
        ) : null}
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
          <div
            className="mari-editor-panel mari-editor-panel--soft grid items-start gap-3 p-3"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))" }}
          >
            <label className="min-w-0 space-y-1 text-xs font-medium">
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.transferworkbench.mode")}
              </span>
              {/* While a task runs the field stays focusable and dimmed and ignores a pick, as a locked button does. */}
              <Select<LtmMode | "all">
                label={localizeUi("ui.longTermMemory.sourcesworkspace.filterSourcesByMode")}
                className={`${inputClass}${modeLocked ? " opacity-50" : ""}`}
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
    </div>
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
    <div className="border-t border-[var(--border)] p-2">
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
