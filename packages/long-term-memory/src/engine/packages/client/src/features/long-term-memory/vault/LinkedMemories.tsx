import { useRef, useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import type { LtmLink, LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { labelKeys, localizedLabel } from "../display-labels";
import { useLtmTranslation } from "../localization";
import { ltmMouseOnlyWideQuery } from "../LtmWorkspace";
import { InfoPopover, removeAndKeepFocus } from "../shared-controls";
import { quietLinkClass } from "./KeywordBox";
import { kindIcon } from "./memory-node";
import { linkedMemoryEntries } from "./memory-links";

/**
 * A memory's links as the Graph's and the Timeline's preview card show them: one read-only row per link (relation, kind
 * icon, title), at most `limit` rows and then "N more".
 */
export type LinkedMemoriesProps = {
  /** Links from this memory, `extracted_from` excluded. */
  outgoing: readonly LtmLink[];
  extractedFrom?: readonly LtmLink[];
  /** Memories that link to this one. */
  incoming: readonly LtmNote[];
  notesById: ReadonlyMap<string, LtmNote>;
  /** Link targets the host no longer has; they read "Deleted memory" instead of "Untitled memory". */
  deletedIds?: ReadonlySet<string>;
  memoryLabel: (note: LtmNote | undefined) => string;
  relationLabel: (relation: string) => string;
  onOpen: (noteId: string) => void;
  /** `selfId` is this memory, so a memory linking here names its own relation. */
  rows: { selfId: string; limit: number; icon: (note: LtmNote) => ReactNode; onMore: () => void };
};

export function LinkedMemories({
  outgoing,
  extractedFrom = [],
  incoming,
  notesById,
  deletedIds,
  memoryLabel,
  relationLabel,
  onOpen,
  rows,
}: LinkedMemoriesProps) {
  const { t: localizeUi } = useLtmTranslation();
  const labelOf = (id: string) =>
    deletedIds?.has(id) && !notesById.has(id)
      ? localizeUi("ui.longTermMemory.memoryvault.deletedMemory")
      : memoryLabel(notesById.get(id));
  const entries = [
    ...[...outgoing, ...extractedFrom].map((link) => ({ id: link.target, relation: link.relation, back: false })),
    ...incoming.map((note) => ({
      id: note.id,
      relation: note.links.find((link) => link.target === rows.selfId)?.relation ?? "",
      back: true,
    })),
  ];
  const shown = entries.slice(0, rows.limit);
  const more = entries.length - shown.length;
  return (
    <>
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        {localizeUi("ui.longTermMemory.memoryvault.linkedMemories")}
        <span className="font-medium text-[var(--muted-foreground)]">
          {entries.length ? entries.length : localizeUi("ui.longTermMemory.memorygraph.emptyNoLinks")}
        </span>
      </div>
      {entries.length ? (
        <div data-ltm-graph-links>
          {shown.map((entry, index) => {
            const note = notesById.get(entry.id);
            return (
              <button
                key={`${entry.id}-${entry.relation}-${index}`}
                type="button"
                data-ltm-graph-link-row
                onClick={() => onOpen(entry.id)}
              >
                <span data-ltm-graph-link-rel>
                  {entry.back ? <span aria-hidden="true">← </span> : null}
                  {relationLabel(entry.relation)}
                </span>
                {note ? rows.icon(note) : null}
                <span data-ltm-graph-link-title>{labelOf(entry.id)}</span>
              </button>
            );
          })}
          {more > 0 ? (
            <button type="button" data-ltm-graph-link-row data-ltm-graph-link-more onClick={rows.onMore}>
              {localizeUi("ui.longTermMemory.memorygraph.moreLinks", { count: more })}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

const SHOWN_LINKS = 5;

/** The kind colours for icons as small as a row's: the Graph's families, a little stronger than on its large discs. */
export const kindIconColoursCss = (selector: string) => `
        ${selector} {
          --ltm-graph-people: #952c46;
          --ltm-graph-story: #a85a10;
          --ltm-graph-threads: #6650b4;
          --ltm-graph-world: #0f7a50;
          --ltm-graph-source: #606078;
        }
        [data-theme="dark"] ${selector} {
          --ltm-graph-people: #d9739d;
          --ltm-graph-story: #d98a2e;
          --ltm-graph-threads: #a093ea;
          --ltm-graph-world: #3fb98a;
          --ltm-graph-source: #8888a0;
        }`;

export const linkedListCss = `${kindIconColoursCss("[data-ltm-linked-memories]")}
        [data-ltm-link-list] {
          border: 1px solid var(--marinara-editor-border);
          border-radius: 0.5rem;
          overflow: hidden;
        }
        [data-ltm-link-list] > li {
          display: flex;
          align-items: stretch;
        }
        [data-ltm-link-list] > li + li {
          border-top: 1px solid var(--marinara-editor-border);
        }
        [data-ltm-link-row] {
          display: flex;
          min-width: 0;
          min-height: 2.875rem;
          flex: 1;
          align-items: center;
          gap: 0.5625rem;
          padding: 0.25rem 0.5rem;
          text-align: start;
        }
        button[data-ltm-link-row]:hover {
          background: color-mix(in srgb, var(--foreground) 5%, transparent);
        }
        button[data-ltm-link-row]:focus-visible,
        [data-ltm-link-remove]:focus-visible {
          outline: 2px solid var(--ring);
          outline-offset: -2px;
        }
        [data-ltm-link-remove] {
          display: grid;
          width: 2.75rem;
          flex: none;
          place-items: center;
          color: var(--muted-foreground);
        }
        [data-ltm-link-remove]:hover {
          background: color-mix(in srgb, var(--foreground) 10%, transparent);
          color: var(--foreground);
        }
        @media ${ltmMouseOnlyWideQuery} {
          [data-ltm-link-row] {
            min-height: 2.625rem;
          }
          [data-ltm-link-remove] {
            width: 2rem;
          }
        }`;

/**
 * The editor's Linked memories: a two-line row per link that opens the memory, the ones this memory holds first. A link
 * that lives on the other memory has no remove button, because it is that memory's to change. Give it the memory's id
 * as `key`, so "Show all" belongs to one memory.
 */
export function LinkedMemoryList({
  noteId,
  outgoing,
  incoming,
  notesById,
  deletedIds,
  memoryLabel,
  noteTypeLabel,
  relationLabel,
  onOpen,
  onRemove,
  onAdd,
}: Pick<
  LinkedMemoriesProps,
  "outgoing" | "incoming" | "notesById" | "deletedIds" | "memoryLabel" | "relationLabel" | "onOpen"
> & {
  noteId: string;
  noteTypeLabel: (type: string) => string;
  onRemove: (link: LtmLink) => void;
  onAdd: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const addRef = useRef<HTMLButtonElement>(null);
  const [showAll, setShowAll] = useState(false);
  const entries = linkedMemoryEntries(noteId, outgoing, incoming);
  const shown = showAll ? entries : entries.slice(0, SHOWN_LINKS);
  const heading = localizeUi("ui.longTermMemory.memoryvault.linkedMemories");
  return (
    <section data-ltm-linked-memories className="space-y-1.5 border-t border-[var(--border)] pt-3">
      <div className="flex flex-wrap items-center gap-x-1">
        <h4 className="text-xs font-medium">
          {heading}
          {entries.length ? (
            <span className="font-normal text-[var(--muted-foreground)]"> ({entries.length})</span>
          ) : null}
        </h4>
        <InfoPopover
          label={heading}
          content={localizeUi("ui.longTermMemory.memoryvault.explicitRelationshipsUsedToConnectThisMemoryToRelated")}
          compact
        />
        <button ref={addRef} type="button" data-ltm-link-add className={`${quietLinkClass} ml-auto`} onClick={onAdd}>
          <Plus aria-hidden="true" size="0.75rem" />
          {localizeUi("ui.longTermMemory.memoryvault.linkMemory")}
        </button>
      </div>
      {entries.length ? (
        <ul data-ltm-link-list>
          {shown.map((entry, index) => {
            const note = notesById.get(entry.id);
            const deleted = !note && deletedIds?.has(entry.id);
            const title = deleted ? localizeUi("ui.longTermMemory.memoryvault.deletedMemory") : memoryLabel(note);
            const relation = entry.link
              ? relationLabel(entry.relation)
              : localizedLabel(entry.relation, localizeUi, labelKeys.relationBack);
            const { link } = entry;
            const removeLabel = localizeUi("ui.longTermMemory.memoryvault.removeLinkTo", { value1: title });
            const text = (
              <>
                {note ? kindIcon(note) : <span aria-hidden="true" style={{ flex: "none", width: 14 }} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-medium leading-5">{title}</span>
                  <span className="block truncate text-[0.6875rem] leading-4 text-[var(--muted-foreground)]">
                    {[relation, note ? noteTypeLabel(note.type) : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </>
            );
            return (
              <li
                key={`${entry.id}-${entry.relation}-${link ? "out" : "in"}-${index}`}
                data-ltm-pill
                data-ltm-row-reveal
              >
                {deleted ? (
                  <div data-ltm-link-row>{text}</div>
                ) : (
                  <button type="button" data-ltm-link-row title={title} onClick={() => onOpen(entry.id)}>
                    {text}
                  </button>
                )}
                {link ? (
                  <button
                    type="button"
                    data-ltm-pill-remove
                    data-ltm-link-remove
                    data-ltm-row-hover-actions
                    aria-label={removeLabel}
                    title={removeLabel}
                    onClick={(event) => removeAndKeepFocus(event, () => onRemove(link), addRef.current)}
                  >
                    <X aria-hidden="true" size="0.75rem" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-[var(--muted-foreground)]">
          {localizeUi("ui.longTermMemory.memoryvault.noLinkedMemories")}
        </p>
      )}
      {entries.length > SHOWN_LINKS ? (
        <button
          type="button"
          data-ltm-link-more
          className={quietLinkClass}
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll
            ? localizeUi("ui.longTermMemory.memoryvault.showFewer")
            : localizeUi("ui.longTermMemory.memoryvault.showAllCount", { count: entries.length })}
        </button>
      ) : null}
    </section>
  );
}
