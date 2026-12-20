import type { ReactNode, Ref } from "react";
import { RefreshCw, Search } from "lucide-react";
import type { LtmMode } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Select } from "../../../components/ui/Select";
import { Tabs } from "../../../components/ui/Tabs";
import { Button, ShowMore, Spinner, inputClass } from "../shared-controls";
import type { LtmTranslationFunction } from "../localization";

export type SourceStatusFilter = "all" | "ready" | "imported" | "hidden";

/** The status tabs' id prefix; the results list under them is `${prefix}-panel-${filter}`. */
export const sourceStatusIdPrefix = (source: string) => `ltm-source-status-${source}`;

const statusLabelKeys: Record<SourceStatusFilter, string> = {
  all: "ui.longTermMemory.sourcesworkspace.all",
  ready: "ui.longTermMemory.sourcesworkspace.readyToImport",
  imported: "ui.longTermMemory.sourcesworkspace.alreadyImported",
  hidden: "ui.longTermMemory.sourcesworkspace.hiddenTab",
};

/**
 * The one navigator header every source list uses: title and count, then one wrapping row of search, Mode, Reload and the status
 * tabs. The Hidden tab shows only when the caller passes a hidden count; lorebooks cannot be hidden, so theirs has none.
 * Callers pass what only they have (destination panel, Import all new, Branch, outdated sources, the selection
 * bar) as slots. "Load more" is `SourceLoadMore`, under the list.
 */
export function SourceNavigatorBar({
  localizeUi,
  title,
  count,
  selectionMode,
  onToggleSelection,
  top,
  query,
  onQueryChange,
  searchRef,
  filterStart,
  modeFilter,
  modeLocked,
  onModeChange,
  reloading,
  onReload,
  afterFilters,
  source,
  statusFilter,
  statusCounts,
  onStatusChange,
  children,
}: {
  localizeUi: LtmTranslationFunction;
  title: string;
  count: number;
  selectionMode: boolean;
  onToggleSelection: () => void;
  top?: ReactNode;
  query: string;
  onQueryChange: (value: string) => void;
  searchRef?: Ref<HTMLInputElement>;
  filterStart?: ReactNode;
  modeFilter: LtmMode | "all";
  modeLocked: boolean;
  onModeChange: (mode: LtmMode | "all") => void;
  reloading: boolean;
  onReload: () => void;
  afterFilters?: ReactNode;
  source: string;
  statusFilter: SourceStatusFilter;
  statusCounts: Record<Exclude<SourceStatusFilter, "hidden">, number> & { hidden?: number };
  onStatusChange: (filter: SourceStatusFilter) => boolean | void | Promise<boolean | void>;
  children?: ReactNode;
}) {
  const statusFilters: SourceStatusFilter[] =
    statusCounts.hidden === undefined ? ["all", "ready", "imported"] : ["all", "ready", "imported", "hidden"];
  return (
    <header className="space-y-3 border-b border-[var(--border)] bg-[var(--secondary)]/25 p-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--muted-foreground)]">{count}</span>
          <Button className="mari-editor-action--compact" onClick={onToggleSelection}>
            {localizeUi(
              selectionMode
                ? "ui.longTermMemory.sourcesworkspace.doneSelecting"
                : "ui.longTermMemory.sourcesworkspace.selectSources",
            )}
          </Button>
        </div>
      </div>
      {top}
      {/* One wrapping row: search, chat type, Reload, then the status control. */}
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
        {filterStart}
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
        <Button disabled={reloading} onClick={onReload} data-ltm-source-action="refresh-preview">
          {reloading ? <Spinner size="0.75rem" /> : <RefreshCw aria-hidden="true" size="0.75rem" />}
          {localizeUi("ui.longTermMemory.sourcesworkspace.reloadList")}
        </Button>
        <div style={{ flex: "1 1 20rem" }}>
          <Tabs<SourceStatusFilter>
            label={localizeUi("ui.longTermMemory.sourcesworkspace.sourceStatus")}
            idPrefix={sourceStatusIdPrefix(source)}
            value={statusFilter}
            onChange={(filter) => void onStatusChange(filter)}
            tabClassName="!min-h-11"
            items={statusFilters.map((filter) => ({
              id: filter,
              label: localizeUi(statusLabelKeys[filter]),
              count: statusCounts[filter],
              buttonProps: { "data-ltm-source-status-filter": filter },
            }))}
          />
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
