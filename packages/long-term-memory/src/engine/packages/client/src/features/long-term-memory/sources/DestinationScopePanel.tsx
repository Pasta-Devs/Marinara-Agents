import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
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

const POPUP_MARGIN = 8;
const POPUP_GAP = 6;
const TABBABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A pop-up anchored to one of the bar's buttons. The card clips what sticks out of it, so the pop-up is drawn on the
 * page body (as the info popover is) and placed from its button's rectangle: above the button because the bar sits at
 * the bottom, below only when the content does not fit above and there is more room below, left edges aligned and
 * clamped inside the window. It follows resize and scroll, and a press outside it closes it.
 */
function ImportPopup({
  id,
  label,
  anchorRef,
  onDismiss,
  onLeave,
  data,
  wide,
  children,
}: {
  id: string;
  label: string;
  anchorRef: RefObject<HTMLElement | null>;
  /** A press outside the pop-up and its button. */
  onDismiss: () => void;
  /** Tab past either end of the pop-up: it closes and the keyboard goes back to its button. */
  onLeave: () => void;
  data: Record<string, true>;
  wide?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{
    left: number;
    maxHeight: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useLayoutEffect(() => {
    const measure = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!panel || !anchor) return;
      const above = anchor.top - POPUP_GAP - POPUP_MARGIN;
      const below = window.innerHeight - anchor.bottom - POPUP_GAP - POPUP_MARGIN;
      const natural = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const left = Math.max(POPUP_MARGIN, Math.min(anchor.left, window.innerWidth - panel.offsetWidth - POPUP_MARGIN));
      setPlace(
        natural > above && below > above
          ? { left, top: anchor.bottom + POPUP_GAP, maxHeight: below }
          : { left, bottom: window.innerHeight - anchor.top + POPUP_GAP, maxHeight: above },
      );
    };
    measure();
    const onScroll = (event: Event) => {
      if (!panelRef.current?.contains(event.target as Node)) measure();
    };
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", onScroll, true);
    // A button that leaves the page (its column swapped for a result) takes its pop-up with it. The pop-up is placed
    // again when it changes size (the Detailed hint widens it) or the bar does (a lock line moves the button).
    const anchorEl = anchorRef.current;
    const watchAnchor = new ResizeObserver(() => {
      if (anchorEl && anchorEl.getClientRects().length === 0) dismissRef.current();
      else measure();
    });
    for (const element of [anchorEl, anchorEl?.closest("[data-ltm-import-bar]"), panelRef.current])
      if (element) watchAnchor.observe(element);
    return () => {
      watchAnchor.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchorRef]);
  // The pop-up is placed before the keyboard moves into it; the info buttons are skipped so opening does not pop up
  // their text as well.
  const placed = place !== null;
  useEffect(() => {
    const panel = panelRef.current;
    if (!placed || !panel) return;
    const first = [...panel.querySelectorAll<HTMLElement>(TABBABLE)].find(
      (item) => !item.hasAttribute("data-ltm-info"),
    );
    (first ?? panel).focus({ preventScroll: true });
  }, [placed]);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (
        panelRef.current?.contains(target) ||
        anchorRef.current?.contains(target) ||
        target.closest("[data-ltm-info-panel]")
      )
        return;
      dismissRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [anchorRef]);
  const onTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)];
    const active = document.activeElement;
    if (event.shiftKey ? active !== items[0] && active !== event.currentTarget : active !== items[items.length - 1])
      return;
    if (event.shiftKey) event.preventDefault();
    onLeave();
  };
  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      tabIndex={-1}
      className="shadow-lg"
      data-ltm-import-popup
      data-ltm-popup-wide={wide ? "" : undefined}
      {...data}
      onKeyDown={onTab}
      style={{
        top: place?.top,
        bottom: place?.bottom,
        left: place?.left ?? 0,
        maxHeight: place?.maxHeight,
        visibility: place ? undefined : "hidden",
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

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
  /** The selection's buttons, at the bar's right end with the line. */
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
  // One pop-up at a time, each opened by the button for what it changes and anchored to that button.
  const [openPanel, setOpenPanel] = useState<"destination" | "detail" | null>(null);
  const destinationToggleRef = useRef<HTMLButtonElement>(null);
  const detailToggleRef = useRef<HTMLButtonElement>(null);
  const destinationOpen = openPanel === "destination";
  // A source type without an import detail choice drops the detail button, so its panel counts as closed too.
  const detailOpen = openPanel === "detail" && Boolean(detailLabel && detailPanel);
  useEffect(() => {
    if (openPanel === "detail" && !(detailLabel && detailPanel)) setOpenPanel(null);
  }, [openPanel, detailLabel, detailPanel]);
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
  // One bar under the list: where the memories will be saved and at what detail on the left, the tick prompt or the
  // Import buttons on the right, one hint. It pins to the screen's bottom edge; the destination and the detail open in
  // pop-ups above their buttons, so the bar never grows or moves.
  return (
    <div
      id="ltm-destination-scope-control"
      role="group"
      aria-label={localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}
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
        /* The pop-ups are drawn on the page body, above the bar's buttons. */
        [data-ltm-import-popup] {
          position: fixed;
          z-index: 100;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
          width: min(32rem, calc(100vw - 1rem));
          overflow-y: auto;
          padding: 0.75rem;
          border: 1px solid var(--border);
          border-radius: 0.5rem;
          color: var(--marinara-editor-text);
          /* Theme card colours are see-through; the opaque page colour under them keeps the list from showing through. */
          background: linear-gradient(var(--card), var(--card)), var(--background);
        }
        /* The pop-up is the one scroller: no part of it shrinks, so chosen-destination chips on a short phone screen
           cannot squeeze the place list (and its search results) to nothing. */
        [data-ltm-import-popup] > * {
          flex-shrink: 0;
        }
        [data-ltm-import-popup]:focus {
          outline: none;
        }
        [data-ltm-import-popup]:not([data-ltm-popup-wide]) {
          width: max-content;
          max-width: calc(100vw - 1rem);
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
        /* On a phone the pop-ups take the width of the screen. */
        @media (max-width: 47.99rem) {
          [data-ltm-summary-toggle] {
            min-height: 2.75rem;
          }
          [data-ltm-import-popup]:not([data-ltm-popup-wide]) {
            width: calc(100vw - 1rem);
          }
        }
      `}</style>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-[var(--muted-foreground)]"
            data-ltm-import-summary
          >
            <span>{localizeUi("ui.longTermMemory.sourcesworkspace.savingSourceTo")}</span>
            <button
              type="button"
              ref={destinationToggleRef}
              aria-haspopup="dialog"
              aria-expanded={destinationOpen}
              aria-controls={destinationOpen ? destinationPanelId : undefined}
              data-ltm-summary-toggle
              data-ltm-destination-toggle
              onClick={() => (destinationOpen ? closePanel() : setOpenPanel("destination"))}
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
                  aria-haspopup="dialog"
                  aria-expanded={detailOpen}
                  aria-controls={detailOpen ? detailPanelId : undefined}
                  data-ltm-summary-toggle
                  data-ltm-import-detail-toggle
                  onClick={() => (detailOpen ? closePanel() : setOpenPanel("detail"))}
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
        {/* The tick prompt stands where the buttons for the ticks appear. */}
        {line ? (
          <p className="ml-auto text-xs font-semibold" data-ltm-import-line>
            {line}
          </p>
        ) : null}
        {action}
      </div>
      {hint}
      {detailOpen ? (
        <ImportPopup
          id={detailPanelId}
          label={localizeUi("ui.longTermMemory.sourcesworkspace.importDetail")}
          anchorRef={detailToggleRef}
          onDismiss={() => setOpenPanel(null)}
          onLeave={closePanel}
          data={{ "data-ltm-import-detail-panel": true }}
        >
          {detailPanel}
        </ImportPopup>
      ) : null}
      {destinationOpen ? (
        <ImportPopup
          id={destinationPanelId}
          label={localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}
          anchorRef={destinationToggleRef}
          onDismiss={() => setOpenPanel(null)}
          onLeave={closePanel}
          data={{ "data-ltm-destination-scope": true }}
          wide
        >
          <div className="flex shrink-0 items-center gap-2">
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
            <span>{localizeUi("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn")}</span>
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
        </ImportPopup>
      ) : null}
      {/* Always mounted, so emptying the selection is read as a change. Screen-reader only, and the id the waiting
          Import buttons point at: no warning sentence and no second link beside the chip. */}
      <span id={reasonId} role="status" className="sr-only" data-ltm-destination-hint>
        {selectedTargets.length ? null : localizeUi("ui.longTermMemory.sourcesworkspace.chooseDestinationBeforeImport")}
      </span>
    </div>
  );
}
