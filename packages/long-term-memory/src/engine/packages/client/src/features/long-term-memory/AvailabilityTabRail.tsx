import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { labelKeys } from "./display-labels";
import { useLtmTranslation } from "./localization";
import { placeListLimit } from "./scope-targets";
import { PickerRowBody, pickerRowClass } from "./picker";
import { inputClass } from "./shared-controls";
import { nextTabIndex } from "./tab-keys";

export type AvailabilityTarget = {
  id: string;
  label: string;
  comment?: string;
  groupId?: string;
  searchText?: string;
};
export type AvailabilityChatTarget = AvailabilityTarget & {
  mode?: string;
  characterIds?: string[];
  personaId?: string | null;
  chatIds?: string[];
  members?: AvailabilityChatTarget[];
};
export type AvailabilityPlaceKind = "chat" | "character" | "persona";

/**
 * The multi-place picker for the availability editors and the Sources destination. Selection keys are
 * `${kind}:${id}`; the Chats tab adds a `chat:all` row whose meaning belongs to the caller.
 */
export function AvailabilityTabRail({
  characters,
  personas,
  chats,
  selectedIds,
  tablistLabel,
  disabled = false,
  allChatsRow = true,
  onToggle,
}: {
  characters: readonly AvailabilityTarget[];
  personas: readonly AvailabilityTarget[];
  chats: readonly AvailabilityChatTarget[];
  selectedIds: ReadonlySet<string>;
  tablistLabel: string;
  disabled?: boolean;
  /** The Chats tab's "All chats" row; a picker where that has no meaning leaves it out. */
  allChatsRow?: boolean;
  onToggle: (kind: AvailabilityPlaceKind, id: string) => void;
}) {
  const { locale, t: localizeUi } = useLtmTranslation();
  type SectionKind = "all" | AvailabilityPlaceKind;
  type Row = AvailabilityTarget & { kind: AvailabilityPlaceKind; haystack: string };
  const allChatsLabel = localizeUi("ui.longTermMemory.memoryvault.allChats");
  const sections = useMemo((): Array<[SectionKind, Row[]]> => {
    const rows = (kind: AvailabilityPlaceKind, targets: readonly AvailabilityTarget[]): Row[] =>
      targets.map((target) => ({
        ...target,
        kind,
        haystack: `${target.label} ${target.comment ?? ""} ${target.searchText ?? ""}`.toLocaleLowerCase(),
      }));
    const chatRows = rows("chat", chats);
    const characterRows = rows("character", characters);
    const personaRows = rows("persona", personas);
    return [
      ["all", [...chatRows, ...characterRows, ...personaRows]],
      ["chat", [...(allChatsRow ? rows("chat", [{ id: "all", label: allChatsLabel }]) : []), ...chatRows]],
      ["character", characterRows],
      ["persona", personaRows],
    ];
  }, [allChatsLabel, allChatsRow, characters, chats, personas]);
  const copy = {
    all: {
      searchPlaceholder: localizeUi("ui.longTermMemory.sourcesworkspace.searchScopes"),
      emptyLabel: localizeUi("ui.longTermMemory.sourcesworkspace.noMatchingScopes"),
    },
    chat: {
      searchPlaceholder: localizeUi("ui.longTermMemory.memoryvault.searchChats"),
      emptyLabel: localizeUi("ui.longTermMemory.memoryvault.noMatchingChats"),
    },
    character: {
      searchPlaceholder: localizeUi("ui.longTermMemory.memoryvault.searchCharacters"),
      emptyLabel: localizeUi("ui.longTermMemory.memoryvault.noMatchingCharacters"),
    },
    persona: {
      searchPlaceholder: localizeUi("ui.longTermMemory.memoryvault.searchPersonas"),
      emptyLabel: localizeUi("ui.longTermMemory.memoryvault.noMatchingPersonas"),
    },
  } satisfies Record<SectionKind, { searchPlaceholder: string; emptyLabel: string }>;
  const kindLabels: Record<AvailabilityPlaceKind, string> = {
    chat: localizeUi("ui.longTermMemory.memoryvault.chat"),
    character: localizeUi("ui.longTermMemory.memoryvault.character"),
    persona: localizeUi("ui.longTermMemory.memoryvault.persona"),
  };
  const railId = useId();
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [activeSection, setActiveSection] = useState<SectionKind>("all");
  const [activeKind, activeTargets] = sections.find(([kind]) => kind === activeSection)!;
  const activeCopy = copy[activeKind];
  const query = queries[activeKind] ?? "";
  const needle = query.trim().toLocaleLowerCase();
  const filtered = activeTargets.filter((target) => target.haystack.includes(needle));
  // The list renders placeListLimit places at a time; a new tab or search starts again at the limit.
  const shownKey = `${activeKind}\n${needle}`;
  const [shown, setShown] = useState({ key: shownKey, count: placeListLimit });
  if (shown.key !== shownKey && shown.count !== placeListLimit) setShown({ key: shownKey, count: placeListLimit });
  const shownCount = shown.key === shownKey ? shown.count : placeListLimit;
  const shownTargets = filtered.slice(0, shownCount);
  const listRef = useRef<HTMLDivElement>(null);
  // Show more moves focus to the first place it adds, so keyboard users continue where the list grew.
  const showMore = () => {
    const next = filtered[shownCount];
    setShown({ key: shownKey, count: shownCount + placeListLimit });
    if (!next) return;
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-ltm-availability-target="${CSS.escape(`${next.kind}:${next.id}`)}"]`)
        ?.focus(),
    );
  };
  const panelId = `${railId}-panel`;
  // Arrow Up and Down move between the search box, the rows and Show more; Tab still reaches every row.
  const handlePanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const stops = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        "[data-ltm-availability-search], [data-ltm-availability-target], [data-ltm-availability-show-more]",
      ),
    );
    const index = stops.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const next = stops[index + (event.key === "ArrowDown" ? 1 : -1)];
    event.preventDefault();
    next?.focus();
  };
  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = nextTabIndex(event.key, index, sections.length);
    if (nextIndex === null) return;
    event.preventDefault();
    const nextKind = sections[nextIndex]![0];
    setActiveSection(nextKind);
    requestAnimationFrame(() => document.getElementById(`${railId}-${nextKind}-tab`)?.focus({ preventScroll: true }));
  };

  return (
    <div
      data-ltm-availability-tabs
      className="overflow-hidden border-y border-[var(--marinara-editor-divider)]"
      style={{ containerType: "inline-size", backgroundColor: "var(--marinara-editor-control-bg)" }}
    >
      <style>{`
        [data-ltm-availability-tablist] {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 1px;
          width: 100%;
          box-sizing: border-box;
          border-bottom: 1px solid var(--marinara-editor-divider);
          background: var(--marinara-editor-divider);
        }
        [data-ltm-availability-count] {
          flex: 0 0 auto;
          margin-left: 0.25rem;
          padding-inline: 0.25rem;
          font-size: 0.625rem;
        }
        [data-ltm-availability-tab] {
          justify-self: stretch;
          min-width: 0;
          border: 0;
          border-radius: 0;
          background: var(--marinara-editor-control-bg);
        }
        [data-ltm-availability-tab][data-active="true"] {
          background: var(--secondary);
        }
        /* The Engine's unlayered .mari-editor-tab and --compact heights beat min-h-11, so the touch floor is set here. */
        [data-ltm-availability-tabs] :is([data-ltm-availability-tab], [data-ltm-availability-target], [data-ltm-availability-show-more]) {
          height: auto;
          min-height: 2.75rem;
        }
        @container (min-width: 22rem) {
          [data-ltm-availability-tablist] {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
        }
        @container (max-width: 36rem) {
          [data-ltm-availability-tab] {
            padding-inline: 0.5rem;
            font-size: 0.625rem;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-ltm-availability-tab] {
            transition-duration: 0.01ms;
          }
        }
      `}</style>
      <div
        role="tablist"
        aria-label={tablistLabel}
        data-ltm-availability-tablist
        className="mari-editor-tab-rail grid w-full"
      >
        {sections.map(([kind, targets], index) => {
          const label = localizeUi(labelKeys.scopeKind[kind]);
          const active = activeSection === kind;
          const count = targets.filter((target) => selectedIds.has(`${target.kind}:${target.id}`)).length;
          const tabId = `${railId}-${kind}-tab`;
          return (
            <button
              key={kind}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              aria-label={localizeUi("ui.longTermMemory.memoryvault.availabilitySectionSelected", { label, count })}
              tabIndex={active ? 0 : -1}
              data-ltm-availability-tab={kind}
              data-active={active}
              data-ltm-tab-focus
              className="mari-editor-tab flex min-h-11 min-w-0 items-center justify-center rounded-md border border-[var(--marinara-editor-divider)] px-1 text-[0.6875rem] font-semibold transition-colors"
              onClick={() => setActiveSection(kind)}
              onKeyDown={(event) => handleTabKey(event, index)}
            >
              <span className="min-w-0 flex-1 truncate text-center">{label}</span>
              <span data-ltm-availability-count className="mari-editor-tab-badge">
                {count}
              </span>
            </button>
          );
        })}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${railId}-${activeKind}-tab`}
        data-ltm-availability-panel={activeKind}
        className="space-y-3 p-3"
        onKeyDown={handlePanelKey}
      >
        <label className="relative block">
          <Search
            aria-hidden="true"
            size="0.875rem"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--marinara-editor-muted)]"
          />
          <input
            className={`${inputClass} pl-9${disabled ? " opacity-50" : ""}`}
            value={query}
            placeholder={activeCopy.searchPlaceholder}
            aria-label={activeCopy.searchPlaceholder}
            data-ltm-availability-search={activeKind}
            readOnly={disabled}
            aria-disabled={disabled || undefined}
            onChange={(event) => setQueries((current) => ({ ...current, [activeKind]: event.target.value }))}
          />
        </label>
        <div ref={listRef} data-ltm-availability-list className="max-h-52 overflow-y-auto">
          {filtered.length ? (
            shownTargets.map((target) => {
              const key = `${target.kind}:${target.id}`;
              const selected = selectedIds.has(key);
              const comment =
                activeKind === "all"
                  ? [kindLabels[target.kind], target.comment].filter(Boolean).join(" · ")
                  : target.comment;
              return (
                <button
                  key={key}
                  type="button"
                  data-ltm-availability-target={key}
                  data-selected={selected ? "true" : "false"}
                  aria-pressed={selected}
                  aria-disabled={disabled || undefined}
                  className={`${pickerRowClass({ selected })}${disabled ? " opacity-50" : ""}`}
                  onClick={() => {
                    if (!disabled) onToggle(target.kind, target.id);
                  }}
                >
                  <PickerRowBody kind={target.kind} label={target.label} comment={comment} selected={selected} />
                </button>
              );
            })
          ) : (
            <p className="px-3 py-2 text-xs text-[var(--marinara-editor-muted)]">{activeCopy.emptyLabel}</p>
          )}
          {filtered.length > shownTargets.length ? (
            <button
              type="button"
              data-ltm-availability-show-more
              aria-disabled={disabled || undefined}
              className={`${pickerRowClass()} text-xs font-semibold text-[var(--marinara-editor-muted)]${disabled ? " opacity-50" : ""}`}
              onClick={() => {
                if (!disabled) showMore();
              }}
            >
              {localizeUi("ui.longTermMemory.memoryvault.showMoreMemories", {
                value1: Math.min(placeListLimit, filtered.length - shownTargets.length).toLocaleString(locale),
              })}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
