import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { LtmMode } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { AvailabilityTabRail, type AvailabilityPlaceKind } from "../AvailabilityTabRail";
import { Button, InfoPopover, ModeCheckboxes, RemovableChip } from "../shared-controls";
import { labelKeys, localizedLabel } from "../display-labels";
import { useLtmTranslation } from "../localization";
import {
  ALL_LTM_MODES,
  mergedDestinationScope,
  sourceModeLabel,
  targetDisplayLabel,
  targetFitsDestinationScope,
} from "./source-shared";
import type { ScopeTarget, Source } from "./source-shared";

const placeId = (target: ScopeTarget) => target.id.split(":").slice(1).join(":");

export function DestinationScopePanel({
  targets,
  selectedIds,
  onChange,
  mode,
  source,
  availabilityModes,
  onAvailabilityModesChange,
  modesError = "",
  availabilityDisabled = false,
  disabled = false,
  currentChatId,
  reasonId,
  line,
  action,
  hint,
  detailLabel,
  detailPanel,
}: {
  targets: ScopeTarget[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  mode: LtmMode | "all";
  source: Source;
  availabilityModes: LtmMode[];
  onAvailabilityModesChange: (modes: LtmMode[]) => void;
  modesError?: string;
  availabilityDisabled?: boolean;
  disabled?: boolean;
  /** The open chat: a destination that is only this chat reads "This chat". */
  currentChatId?: string;
  /** Id of the screen-reader-only status that says why Import waits; the waiting buttons point at it. */
  reasonId: string;
  /** What the bar says about the selection: the tick prompt, or how many are ticked. */
  line?: ReactNode;
  /** The selection's buttons, rendered after the line. */
  action?: ReactNode;
  /** The one hint line under the bar's controls. */
  hint?: ReactNode;
  /** The chosen Import detail ("Standard" or "Detailed") for the summary line; left out where detail does not apply. */
  detailLabel?: string;
  /** The Import detail choice the detail button opens; left out where detail does not apply. */
  detailPanel?: ReactNode;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const labelId = useId();
  const destinationPanelId = useId();
  const detailPanelId = useId();
  // One panel at a time, each opened by the button for what it changes and anchored under the summary line.
  const [openPanel, setOpenPanel] = useState<"destination" | "detail" | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const destinationToggleRef = useRef<HTMLButtonElement>(null);
  const detailToggleRef = useRef<HTMLButtonElement>(null);
  const destinationOpen = openPanel === "destination";
  // A source type without an import detail choice drops the detail button, so its panel counts as closed too.
  const detailOpen = openPanel === "detail" && Boolean(detailLabel && detailPanel);
  useEffect(() => {
    if (openPanel === "detail" && !(detailLabel && detailPanel)) setOpenPanel(null);
  }, [openPanel, detailLabel, detailPanel]);
  const listScroll = useRef<{ scroller: Element; top: number } | null>(null);
  const sortedTargets = useMemo(
    () =>
      [...targets].sort(
        (left, right) =>
          Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) || left.label.localeCompare(right.label),
      ),
    [targets],
  );
  const selectedTargets = sortedTargets.filter((target) => selectedIds.includes(target.id));
  const destinationSummary = selectedTargets.length
    ? currentChatId && selectedTargets.length === 1 && selectedTargets[0]?.id === `chat:${currentChatId}`
      ? localizeUi("ui.longTermMemory.sourcesworkspace.thisChat")
      : selectedTargets.map((target) => targetDisplayLabel(target, true)).join(", ")
    : localizeUi("ui.longTermMemory.sourcesworkspace.chooseDestinationShort");
  const currentDestinationScope = mergedDestinationScope(selectedTargets);
  const targetExceedsLimit = (target: ScopeTarget) =>
    !selectedIds.includes(target.id) && !targetFitsDestinationScope(currentDestinationScope, target);
  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((value) => value !== id));
      return;
    }
    const target = sortedTargets.find((item) => item.id === id);
    if (target && !targetExceedsLimit(target)) onChange([...selectedIds, id]);
  };
  const placeRows = (kind: AvailabilityPlaceKind) =>
    sortedTargets
      .filter((target) => target.kind === kind)
      .map((target) => ({
        id: placeId(target),
        label: target.label,
        comment: target.comment,
        searchText: [target.destinationLabel, target.searchText].filter(Boolean).join(" "),
      }));
  const chatTargets = sortedTargets.filter((target) => target.kind === "chat");
  // "All chats" is on once no further chat fits: choosing it adds every chat within the limits, choosing it again
  // clears them.
  const allChatsSelected =
    chatTargets.some((target) => selectedIds.includes(target.id)) &&
    chatTargets.every((target) => selectedIds.includes(target.id) || targetExceedsLimit(target));
  const railSelectedIds = new Set(selectedTargets.map((target) => `${target.kind}:${placeId(target)}`));
  if (allChatsSelected) railSelectedIds.add("chat:all");
  const toggleRail = (kind: AvailabilityPlaceKind, id: string) => {
    if (kind === "chat" && id === "all") {
      if (allChatsSelected) {
        onChange(selectedIds.filter((value) => !chatTargets.some((target) => target.id === value)));
        return;
      }
      const nextIds = [...selectedIds];
      const nextTargets = [...selectedTargets];
      for (const target of chatTargets) {
        if (nextIds.includes(target.id) || !targetFitsDestinationScope(mergedDestinationScope(nextTargets), target))
          continue;
        nextIds.push(target.id);
        nextTargets.push(target);
      }
      onChange(nextIds);
      return;
    }
    const target = sortedTargets.find((item) => item.kind === kind && placeId(item) === id);
    if (target) toggle(target.id);
  };
  const modeSummary =
    availabilityModes.length > 1
      ? `${localizeUi("ui.longTermMemory.memoryvault.availableIn")}: ${availabilityModes
          .map((m) => localizedLabel(m, localizeUi, labelKeys.mode))
          .join(", ")}`
      : mode === "all"
        ? source === "chats" || source === "messages"
          ? localizeUi("ui.longTermMemory.sourcesworkspace.automatic")
          : localizeUi("ui.longTermMemory.sourcesworkspace.importsDefaultToRoleplay")
        : sourceModeLabel(mode, localizeUi);
  // At phone width the open picker leaves the pin and sits after the list: opening scrolls to it, closing returns the
  // list to where it was.
  useEffect(() => {
    const bar = barRef.current;
    if (!destinationOpen) {
      const saved = listScroll.current;
      listScroll.current = null;
      if (saved) saved.scroller.scrollTop = saved.top;
      return;
    }
    if (!bar || getComputedStyle(bar).position !== "static") return;
    // The first ancestor that really scrolls: the editor content in the app, the page where it is not height-bound.
    let scroller: Element | null = bar.parentElement;
    while (
      scroller &&
      !(
        /(auto|scroll|hidden)/u.test(getComputedStyle(scroller).overflowY) &&
        scroller.scrollHeight > scroller.clientHeight
      )
    )
      scroller = scroller.parentElement;
    scroller ??= document.scrollingElement;
    if (scroller) listScroll.current = { scroller, top: scroller.scrollTop };
    bar.querySelector("[data-ltm-destination-scope]")?.scrollIntoView({ block: "start" });
  }, [destinationOpen]);
  const closePanel = () => {
    const toggle = openPanel === "detail" ? detailToggleRef.current : destinationToggleRef.current;
    setOpenPanel(null);
    toggle?.focus();
  };
  // Escape closes the open panel from inside it or from its button; a picker open inside the panel owns its own Escape.
  const closeOnEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented || !openPanel) return;
    const target = event.target as Node;
    const toggle = openPanel === "detail" ? detailToggleRef.current : destinationToggleRef.current;
    const panel = document.getElementById(openPanel === "detail" ? detailPanelId : destinationPanelId);
    if (!panel?.contains(target) && !toggle?.contains(target)) return;
    if (panel?.contains(target) && panel.querySelector('[aria-expanded="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    closePanel();
  };
  // One bar under the list: Import, where the memories will be saved and at what detail, one hint. It pins to the
  // bottom of the card while the list scrolls and grows (scrolling inside itself) while the picker is open; at phone
  // width the open picker unpins instead (see the effect above).
  return (
    <div
      id="ltm-destination-scope-control"
      ref={barRef}
      role="group"
      aria-labelledby={labelId}
      data-ltm-import-bar
      onKeyDown={closeOnEscape}
      className="z-10 flex min-h-0 flex-col gap-2 border-t border-[var(--border)] p-3"
    >
      {disabled ? (
        <p
          id={`${labelId}-lock`}
          className="shrink-0 text-xs text-[var(--muted-foreground)]"
          data-ltm-import-lock="destination"
        >
          {localizeUi("ui.longTermMemory.sourcesworkspace.lockedWhileImportRuns")}
        </p>
      ) : null}
      <style>{`
        [data-ltm-import-bar] {
          position: sticky;
          bottom: 0;
          /* Theme card colours are see-through; the opaque page colour under them keeps the list from showing through. */
          background: linear-gradient(var(--card), var(--card)), var(--background);
        }
        [data-ltm-source-column] :is(button, a, input, summary, select, [tabindex]):focus {
          scroll-margin-bottom: 10rem;
        }
        [data-ltm-import-bar]:has([data-ltm-destination-scope]:not([hidden])) {
          max-height: min(36rem, 60dvh);
          overflow-y: auto;
        }
        /* The layout sits on :not([hidden]) so no display rule overrides the hidden attribute. */
        [data-ltm-destination-scope]:not([hidden]) {
          display: flex;
          flex: 1 1 auto;
          flex-direction: column;
          gap: 0.75rem;
          min-height: 0;
          min-width: 0;
        }
        /* The summary line reads as words with two buttons in it, so each button is underlined and ends in a chevron. */
        [data-ltm-summary-toggle] {
          display: inline-flex;
          align-items: center;
          gap: 0.25rem;
          max-width: 100%;
          min-height: 1.5rem;
          font-weight: 600;
          color: var(--primary);
          text-decoration: underline;
          text-underline-offset: 0.2em;
        }
        [data-ltm-summary-toggle] > svg {
          transition: transform 150ms ease;
        }
        [data-ltm-summary-toggle][aria-expanded="true"] > svg {
          transform: rotate(180deg);
        }
        /* A phone screen has no room for a scroll box inside the page: the open picker leaves the pin and reads in
           the page's own scroll, its heading and Close held at the top so one tap closes it. A narrow docked
           column on a desktop window keeps the box. */
        @media (max-width: 47.99rem) {
          [data-ltm-summary-toggle] {
            min-height: 2.75rem;
          }
          [data-ltm-import-bar]:has([data-ltm-destination-scope]:not([hidden])) {
            position: static;
            max-height: none;
            overflow: visible;
          }
          [data-ltm-destination-scope-head] {
            position: sticky;
            top: 0;
            z-index: 1;
            /* Theme card colours are see-through; the opaque page colour under them keeps the list from showing through. */
            background: linear-gradient(var(--card), var(--card)), var(--background);
          }
        }
      `}</style>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          {line ? (
            <p className="text-xs font-semibold" data-ltm-import-line>
              {line}
            </p>
          ) : null}
          <p
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-[var(--muted-foreground)]"
            data-ltm-import-summary
          >
            <span>{localizeUi("ui.longTermMemory.sourcesworkspace.savingSourceTo")}</span>
            <button
              type="button"
              ref={destinationToggleRef}
              aria-expanded={destinationOpen}
              aria-controls={destinationPanelId}
              data-ltm-summary-toggle
              data-ltm-destination-toggle
              onClick={() => setOpenPanel(destinationOpen ? null : "destination")}
            >
              <span className="min-w-0 truncate">{destinationSummary}</span>
              <ChevronDown aria-hidden="true" size="0.875rem" className="shrink-0" />
            </button>
            {detailLabel && detailPanel ? (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  ref={detailToggleRef}
                  aria-expanded={detailOpen}
                  aria-controls={detailPanelId}
                  data-ltm-summary-toggle
                  data-ltm-import-detail-toggle
                  onClick={() => setOpenPanel(openPanel === "detail" ? null : "detail")}
                >
                  <span className="min-w-0 truncate">
                    {localizeUi("ui.longTermMemory.sourcesworkspace.importDetailValue", { detail: detailLabel })}
                  </span>
                  <ChevronDown aria-hidden="true" size="0.875rem" className="shrink-0" />
                </button>
              </>
            ) : null}
          </p>
        </div>
        {action}
      </div>
      {hint}
      {/* The panels are always mounted, so the group label below stays in the page for the bar's name and each button's
          aria-controls resolves; each is hidden until its button opens it. */}
      <div id={detailPanelId} hidden={!detailOpen} data-ltm-import-detail-panel>
        {detailPanel}
      </div>
      <div id={destinationPanelId} hidden={!destinationOpen} data-ltm-destination-scope>
        <div className="flex shrink-0 items-center gap-2" data-ltm-destination-scope-head>
          <p className="min-w-0 flex-1 truncate text-xs">
            <span className="font-medium text-[var(--marinara-editor-muted)]">
              {localizeUi("ui.longTermMemory.memoryvault.availableIn")}:
            </span>{" "}
            <span className="font-semibold text-[var(--marinara-editor-text)]" data-ltm-destination-scope-summary>
              {destinationSummary}
            </span>
          </p>
          <Button className="shrink-0" onClick={closePanel} data-ltm-destination-close>
            {localizeUi("ui.longTermMemory.memoryvault.close")}
          </Button>
        </div>
        <p className="shrink-0 text-xs text-[var(--muted-foreground)]" data-ltm-import-mode-summary>
          {modeSummary}
        </p>
        <div className="flex shrink-0 items-center gap-2 text-xs font-semibold">
          <span id={labelId}>{localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}</span>
          <InfoPopover
            label={localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}
            content={localizeUi("ui.longTermMemory.sourcesworkspace.bulkDestinationHelp")}
          />
        </div>
        <ModeCheckboxes
          modes={ALL_LTM_MODES}
          selected={availabilityModes}
          onChange={onAvailabilityModesChange}
          labelFor={(chatMode) => localizedLabel(chatMode, localizeUi, labelKeys.mode)}
          legend={localizeUi("ui.longTermMemory.memoryvault.chatModes")}
          error={modesError}
          disabled={availabilityDisabled || disabled}
          describedBy={disabled ? `${labelId}-lock` : undefined}
          dataPrefix="ltm-availability"
          className="shrink-0 space-y-1.5 border-b border-[var(--border)] pb-2.5"
          legendClassName="text-xs font-semibold text-[var(--muted-foreground)]"
          textClassName="text-xs"
        />
        {selectedTargets.length ? (
          <div className="shrink-0 space-y-2">
            <p className="text-xs font-semibold">
              {localizeUi("ui.longTermMemory.sourcesworkspace.selectedLocations")}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {selectedTargets.map((target) => (
                <RemovableChip
                  key={target.id}
                  disabled={disabled}
                  removeLabel={localizeUi("ui.longTermMemory.sourcesworkspace.removeLocationValue1", {
                    value1: targetDisplayLabel(target, true),
                  })}
                  onRemove={() => onChange(selectedIds.filter((id) => id !== target.id))}
                >
                  <span className="block truncate">{targetDisplayLabel(target, true)}</span>
                  {target.comment ? (
                    <span className="block truncate text-xs text-[var(--muted-foreground)]">{target.comment}</span>
                  ) : null}
                </RemovableChip>
              ))}
            </div>
          </div>
        ) : null}
        {sortedTargets.some(targetExceedsLimit) ? (
          <p role="note" className="shrink-0 text-xs text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.sourcesworkspace.destinationScopeLimitReached")}
          </p>
        ) : null}
        <AvailabilityTabRail
          chats={placeRows("chat")}
          characters={placeRows("character")}
          personas={placeRows("persona")}
          selectedIds={railSelectedIds}
          tablistLabel={localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}
          disabled={disabled}
          onToggle={toggleRail}
        />
      </div>
      {/* Always mounted, so emptying the selection is read as a change. Screen-reader only, and the id the waiting
          Import buttons point at: no warning sentence and no second link beside the chip. */}
      <span id={reasonId} role="status" className="sr-only" data-ltm-destination-hint>
        {selectedTargets.length ? null : localizeUi("ui.longTermMemory.sourcesworkspace.chooseDestinationBeforeImport")}
      </span>
    </div>
  );
}
