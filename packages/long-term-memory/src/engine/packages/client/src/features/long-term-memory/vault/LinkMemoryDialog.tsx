import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, Link2, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { LtmLink, LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Checkbox } from "../../../components/ui/Checkbox";
import { SearchInput } from "../../../components/ui/SearchInput";
import { Select } from "../../../components/ui/Select";
import { queryKeys } from "../api";
import { ltmMouseOnlyQuery, ltmMouseOnlyWideQuery } from "../LtmWorkspace";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { placeListLimit } from "../scope-targets";
import { Button, IconButton, JoinedSwitch, ModalDialog, ShowMore, inputClass } from "../shared-controls";
import { GRAPH_FAMILIES, NODE_FAMILY, type GraphFamily } from "./graph-layout";
import { kindIconColoursCss } from "./LinkedMemories";
import { kindIcon } from "./memory-node";
import {
  LINK_RELATIONS,
  MOST_USED_RELATIONS,
  linkSuggestions,
  matchesLinkSearch,
  sortLinkCandidates,
  usualLinkRelation,
  type LinkSort,
} from "./memory-links";

const FAMILY_LABELS: Record<GraphFamily, string> = {
  people: "ui.longTermMemory.memorygraph.familyPeople",
  story: "ui.longTermMemory.memorygraph.familyStory",
  threads: "ui.longTermMemory.memorygraph.familyThreads",
  world: "ui.longTermMemory.memorygraph.familyWorld",
};
const familyOf = (note: LtmNote) => (note.type === "source" ? null : NODE_FAMILY[note.type]);

// The Engine's dialog sits outside the Vault, so it brings its own styles. The list and the picked memories
// share one height, so the dialog doesn't jump while typing or ticking and its button stays in view.
const dialogCss = `${kindIconColoursCss("[data-ltm-link-dialog]")}
        [data-ltm-link-dialog] {
          container-type: inline-size;
        }
        [data-ltm-link-lists] {
          display: flex;
          height: clamp(14rem, 42vh, 24rem);
          height: clamp(14rem, 42dvh, 24rem);
          flex-direction: column;
          gap: 0.75rem;
        }
        [data-ltm-link-results] {
          min-height: 0;
          flex: 1;
          overflow-y: auto;
          overscroll-behavior: contain;
          border: 1px solid var(--border);
          border-radius: 0.5rem;
        }
        [data-ltm-link-option] {
          display: flex;
          min-height: 3.375rem;
          align-items: center;
          gap: 0.625rem;
          padding: 0.3125rem 0.75rem;
          cursor: pointer;
        }
        [data-ltm-link-option] + [data-ltm-link-option] {
          border-top: 1px solid var(--border);
        }
        [data-ltm-link-option]:hover {
          background: color-mix(in srgb, var(--foreground) 5%, transparent);
        }
        [data-ltm-link-option][aria-selected="true"] {
          background: color-mix(in srgb, var(--primary) 9%, transparent);
        }
        [data-ltm-link-option]:focus-visible {
          outline: 2px solid var(--ring);
          outline-offset: -2px;
        }
        [data-ltm-link-tick] {
          display: grid;
          width: 1.0625rem;
          height: 1.0625rem;
          flex: none;
          place-items: center;
          border: 1px solid color-mix(in srgb, var(--foreground) 45%, transparent);
          border-radius: 0.25rem;
        }
        [aria-selected="true"] > [data-ltm-link-tick] {
          border-color: var(--primary);
          background: var(--primary);
          color: var(--primary-foreground);
        }
        [data-ltm-link-picks] {
          display: grid;
          max-height: 7.25rem;
          flex: none;
          gap: 0.375rem;
          overflow-y: auto;
        }
        [data-ltm-link-pick] {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 11rem auto;
          align-items: center;
          gap: 0.5rem;
        }
        @container (max-width: 27rem) {
          [data-ltm-link-types] button {
            padding-inline: 0.125rem;
          }
          [data-ltm-link-types] button > span + span {
            display: none;
          }
          [data-ltm-link-pick] {
            grid-template-columns: minmax(0, 1fr) auto;
          }
          [data-ltm-link-pick] > [data-ltm-link-pick-title] {
            grid-column: 1 / -1;
          }
          [data-ltm-link-submit] {
            width: 100%;
          }
        }
        @media ${ltmMouseOnlyWideQuery} {
          [data-ltm-link-option] {
            min-height: 3rem;
          }
        }`;

/**
 * Picks memories to link to: search, a kind and an order over one list, then the picked ones with a link type each.
 * Nothing changes until the button is pressed; then `onLink` gets the new links and the memory's own Save stores them.
 */
export function LinkMemoryDialog({
  note,
  placeNotes,
  loadEverywhere,
  memoryLabel,
  noteTypeLabel,
  relationLabel,
  onLink,
  onClose,
}: {
  note: LtmNote;
  /** The memories of the place the Vault shows. */
  placeNotes: readonly LtmNote[];
  /** Loads the memories of every place; left out when the Vault already shows them all. */
  loadEverywhere?: () => Promise<LtmNote[]>;
  memoryLabel: (note: LtmNote) => string;
  noteTypeLabel: (type: string) => string;
  relationLabel: (relation: string) => string;
  onLink: (links: LtmLink[]) => void;
  onClose: () => void;
}) {
  const { locale, t: localizeUi } = useLtmTranslation();
  const descriptionId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // On a touch screen the search field would open the keyboard over the list, which is already in a useful order.
  const [initialFocus] = useState(() =>
    window.matchMedia(ltmMouseOnlyQuery).matches ? "[data-ltm-link-search]" : "[data-ltm-link-option]",
  );
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState<GraphFamily | "all">("all");
  const [sort, setSort] = useState<LinkSort>("suggested");
  const [everywhere, setEverywhere] = useState(false);
  const [limit, setLimit] = useState(placeListLimit);
  const [activeId, setActiveId] = useState("");
  const [picks, setPicks] = useState<{ note: LtmNote; relation: LtmLink["relation"] }[]>([]);

  const everyNote = useQuery({
    queryKey: [...queryKeys.notes, "every-place"],
    enabled: Boolean(loadEverywhere),
    queryFn: () => loadEverywhere!(),
  });
  const { here, elsewhere } = useMemo(() => {
    const linked = new Set([note.id, ...note.links.map((link) => link.target)]);
    const hereIds = new Set(placeNotes.map((candidate) => candidate.id));
    return {
      here: placeNotes.filter((candidate) => !linked.has(candidate.id)),
      elsewhere: (loadEverywhere ? (everyNote.data ?? []) : []).filter(
        (candidate) => !linked.has(candidate.id) && !hereIds.has(candidate.id),
      ),
    };
  }, [everyNote.data, loadEverywhere, note.id, note.links, placeNotes]);
  const elsewhereIds = useMemo(() => new Set(elsewhere.map((candidate) => candidate.id)), [elsewhere]);
  const pool = useMemo(() => (everywhere ? [...here, ...elsewhere] : here), [elsewhere, everywhere, here]);
  const suggestions = useMemo(() => linkSuggestions(note, pool), [note, pool]);
  const found = pool.filter((candidate) =>
    matchesLinkSearch(candidate, query, [memoryLabel(candidate), noteTypeLabel(candidate.type)]),
  );
  const results = sortLinkCandidates(
    family === "all" ? found : found.filter((candidate) => familyOf(candidate) === family),
    sort,
    suggestions,
    memoryLabel,
    locale,
  );
  const shown = results.slice(0, limit);
  const activeIndex = Math.max(
    0,
    shown.findIndex((candidate) => candidate.id === activeId),
  );
  const changeList = (change: () => void) => {
    change();
    setLimit(placeListLimit);
    setActiveId("");
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const toggle = (target: LtmNote) => {
    setActiveId(target.id);
    // The first picks make the list shorter, which can push the row that was just ticked out of it.
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector('[data-ltm-link-option][tabindex="0"][aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" }),
    );
    setPicks((current) =>
      current.some((pick) => pick.note.id === target.id)
        ? current.filter((pick) => pick.note.id !== target.id)
        : [...current, { note: target, relation: usualLinkRelation(note.type, target.type) }],
    );
  };
  const focusOption = (index: number) => {
    const target = shown[index];
    if (!target) return;
    setActiveId(target.id);
    listRef.current?.querySelectorAll<HTMLElement>("[data-ltm-link-option]")[index]?.focus();
  };
  const handleOptionKey = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: shown.length - 1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      if (next < 0) searchRef.current?.focus();
      else focusOption(next);
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      toggle(shown[index]!);
    }
  };
  const dateText = (value: string) => {
    const date = new Date(value);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      ...(sameYear ? {} : { year: "numeric" }),
    });
  };
  const details = (candidate: LtmNote) => {
    const shared = sort === "suggested" ? suggestions.get(candidate.id)?.shared : undefined;
    return [
      noteTypeLabel(candidate.type),
      dateText(candidate.createdAt),
      candidate.status === "archived" ? localizeUi("ui.longTermMemory.memoryvault.linkArchived") : "",
      elsewhereIds.has(candidate.id) ? localizeUi("ui.longTermMemory.memoryvault.linkOtherPlace") : "",
      candidate.links.some((link) => link.target === note.id)
        ? localizeUi("ui.longTermMemory.memoryvault.linkAlreadyLinksHere")
        : "",
      shared?.length ? localizeUi("ui.longTermMemory.memoryvault.linkShares", { value1: shared.join(", ") }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const count = (value: number) => value.toLocaleString(locale);

  return (
    <ModalDialog
      title={localizeUi("ui.longTermMemory.memoryvault.linkMemory")}
      descriptionId={descriptionId}
      initialFocus={initialFocus}
      onCancel={onClose}
      panelClassName="max-w-xl"
      data-ltm-link-dialog
    >
      <style>{dialogCss}</style>
      <p id={descriptionId} className="truncate text-xs text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.memoryvault.linkMemoryTo", { value1: memoryLabel(note) })}
      </p>
      <SearchInput
        inputRef={searchRef}
        className="ltm-search"
        value={query}
        placeholder={localizeUi("ui.longTermMemory.memoryvault.linkSearch")}
        label={localizeUi("ui.longTermMemory.memoryvault.linkSearch")}
        data-ltm-link-search
        onChange={(value) => changeList(() => setQuery(value))}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          event.preventDefault();
          focusOption(0);
        }}
      />
      <JoinedSwitch
        fill
        label={localizeUi("ui.longTermMemory.activityview.type")}
        data-ltm-link-types
        value={family}
        onChange={(value) => changeList(() => setFamily(value))}
        options={[
          { id: "all" as const, label: localizeUi("ui.longTermMemory.memoryvault.all"), count: found.length },
          ...GRAPH_FAMILIES.map((id) => ({
            id,
            label: localizeUi(FAMILY_LABELS[id]),
            count: found.filter((candidate) => familyOf(candidate) === id).length,
          })),
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span aria-hidden="true" className="whitespace-nowrap text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.memoryvault.sortBy")}
          </span>
          <Select
            label={localizeUi("ui.longTermMemory.memoryvault.sortBy")}
            className={inputClass}
            fitLongestOption
            value={sort}
            onChange={(value) => changeList(() => setSort(value))}
            options={[
              { value: "suggested", label: localizeUi("ui.longTermMemory.memoryvault.linkSortSuggested") },
              { value: "newest", label: localizeUi("ui.longTermMemory.memoryvault.linkSortNewest") },
              { value: "title", label: localizeUi("ui.longTermMemory.memoryvault.linkSortTitle") },
            ]}
          />
        </div>
        {elsewhere.length ? (
          <label
            data-ltm-link-everywhere
            className="flex items-center gap-2 text-xs"
            style={{ minHeight: "var(--ltm-control, 2.75rem)" }}
          >
            <Checkbox
              className="shrink-0"
              checked={everywhere}
              onChange={(event) => changeList(() => setEverywhere(event.target.checked))}
            />
            {localizeUi("ui.longTermMemory.memoryvault.linkOtherPlacesToo", { count: count(elsewhere.length) })}
          </label>
        ) : everyNote.isError ? (
          <span role="alert" className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.memoryvault.linkOtherPlacesCouldNotLoad")}
            <Button chip disabled={everyNote.isFetching} onClick={() => void everyNote.refetch()}>
              {localizeUi("ui.longTermMemory.activityview.retry")}
            </Button>
          </span>
        ) : null}
      </div>
      <div data-ltm-link-lists>
        <div ref={listRef} data-ltm-link-results>
          {shown.length ? (
            <div
              role="listbox"
              aria-multiselectable="true"
              aria-label={localizeUi("ui.longTermMemory.longtermmemorynavigation.memories")}
            >
              {shown.map((candidate, index) => (
                <div
                  key={candidate.id}
                  role="option"
                  aria-selected={picks.some((pick) => pick.note.id === candidate.id)}
                  tabIndex={index === activeIndex ? 0 : -1}
                  data-ltm-link-option
                  onClick={() => toggle(candidate)}
                  onKeyDown={(event) => handleOptionKey(event, index)}
                >
                  <span aria-hidden="true" data-ltm-link-tick>
                    {picks.some((pick) => pick.note.id === candidate.id) ? (
                      <Check size="0.75rem" strokeWidth={3} />
                    ) : null}
                  </span>
                  {kindIcon(candidate)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" title={memoryLabel(candidate)}>
                      {memoryLabel(candidate)}
                    </span>
                    <span className="block truncate text-xs text-[var(--muted-foreground)]" title={details(candidate)}>
                      {details(candidate)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 p-4 text-center text-sm text-[var(--muted-foreground)]">
              <p role="status">{localizeUi("ui.longTermMemory.memoryvault.noMatchingMemories")}</p>
              {query || family !== "all" ? (
                <Button
                  chip
                  onClick={() => {
                    changeList(() => {
                      setQuery("");
                      setFamily("all");
                    });
                    searchRef.current?.focus();
                  }}
                >
                  {localizeUi("ui.longTermMemory.memoryvault.linkClearSearch")}
                </Button>
              ) : null}
            </div>
          )}
          {results.length > shown.length ? (
            <div className="p-2 text-center">
              <ShowMore
                onClick={() => {
                  setLimit(limit + placeListLimit);
                  setActiveId(results[shown.length]!.id);
                  // The next row takes focus, as the button moves down under the new rows.
                  requestAnimationFrame(() =>
                    listRef.current?.querySelectorAll<HTMLElement>("[data-ltm-link-option]")[shown.length]?.focus(),
                  );
                }}
              >
                {localizeUi("ui.longTermMemory.memoryvault.showMoreMemories", {
                  value1: count(Math.min(placeListLimit, results.length - shown.length)),
                })}
              </ShowMore>
            </div>
          ) : null}
        </div>
        {picks.length ? (
          <ul data-ltm-link-picks>
            {picks.map((pick) => {
              const title = memoryLabel(pick.note);
              return (
                <li key={pick.note.id} data-ltm-link-pick>
                  <span data-ltm-link-pick-title className="truncate text-sm font-medium" title={title}>
                    {title}
                  </span>
                  <Select
                    label={localizeUi("ui.longTermMemory.memoryvault.linkTypeFor", { value1: title })}
                    className={inputClass}
                    value={pick.relation}
                    onChange={(relation) =>
                      setPicks((current) =>
                        current.map((candidate) =>
                          candidate.note.id === pick.note.id ? { ...candidate, relation } : candidate,
                        ),
                      )
                    }
                    options={LINK_RELATIONS.map((relation, index) => ({
                      value: relation as LtmLink["relation"],
                      label: relationLabel(relation),
                      group: localizeUi(
                        index < MOST_USED_RELATIONS
                          ? "ui.longTermMemory.memoryvault.linkTypesMostUsed"
                          : "ui.longTermMemory.memoryvault.linkTypesOther",
                      ),
                    }))}
                  />
                  <IconButton
                    icon={X}
                    label={localizeUi("ui.longTermMemory.pill.removeValue1", { value1: title })}
                    onClick={() => {
                      toggle(pick.note);
                      searchRef.current?.focus();
                    }}
                  />
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          primary
          data-ltm-link-submit
          disabled={!picks.length}
          onClick={() => {
            onLink(picks.map((pick) => ({ target: pick.note.id, relation: pick.relation })));
            onClose();
          }}
        >
          <Link2 aria-hidden="true" size="1rem" className="shrink-0" />
          {picks.length
            ? localizeUi(
                selectLtmPluralForm(locale, picks.length) === "one"
                  ? "ui.longTermMemory.memoryvault.linkMemoriesOne"
                  : "ui.longTermMemory.memoryvault.linkMemoriesOther",
                { count: picks.length },
              )
            : localizeUi("ui.longTermMemory.memoryvault.linkPickOne")}
        </Button>
      </div>
    </ModalDialog>
  );
}
