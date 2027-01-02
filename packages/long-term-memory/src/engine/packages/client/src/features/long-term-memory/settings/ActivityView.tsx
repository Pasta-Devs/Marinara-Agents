import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  HelpCircle,
  Loader2,
  MinusCircle,
  RefreshCw,
  Trash2,
  TriangleAlert,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type {
  LtmDebugEvent,
  LtmDraftReviewResponse,
  LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  errorMessage,
  failedResponseError,
  invalidateLtmQueries,
  queryKeys,
  request,
  requestNotesByIds,
  requestRaw,
  scopeTargetsQueryOptions,
  statusQueryOptions,
} from "../api";
import { labelKeys, localizedLabel } from "../display-labels";
import { useLtmTranslation } from "../localization";
import { ltmBoxCss } from "../LtmWorkspace";
import {
  Button,
  FiltersButton,
  IconButton,
  JoinedSwitch,
  RetryButton,
  ShowMore,
  Spinner,
  StatusSurface,
  confirm,
  inputClass,
  openRowStyle,
  pressedButtonStyle,
} from "../shared-controls";
import type { LongTermMemoryDestinationProps } from "../types";
import { ActivityDetail } from "./ActivityDetail";
import {
  counted,
  dayLabel,
  formatClock,
  formatTimestamp,
  memoryVerdict,
  operationSearchText,
  operationStatus,
  operationSubject,
  operationTitle,
  recallMemoryCounts,
  whenLabel,
} from "./activity-text";
import {
  collectDebugNoteIds,
  groupOperations,
  memoryPartInOperation,
  operationHasProblem,
  operationType,
  type DebugOperation,
  type DebugOperationStatus,
  type DebugRunType,
} from "./debug-activity";
import { SearchInput } from "../../../components/ui/SearchInput";
import { Select } from "../../../components/ui/Select";
import { Toggle } from "./settings-shared";

/** `holdsDeletedText` is missing from an answer of an older version. */
type DebugLogResponse = { events: LtmDebugEvent[]; holdsDeletedText?: boolean };

/** All and Problems are buttons, the run types a list beside them; one of them is on at a time. */
type ActivityFilter = "all" | "problems" | DebugRunType;

const runTypeLabelKeys: Record<DebugRunType, string> = {
  recall: "ui.longTermMemory.activityview.chipRecall",
  extraction: "ui.longTermMemory.activityview.chipExtraction",
  import: "ui.longTermMemory.activityview.phaseImport",
  apply: "ui.longTermMemory.activityview.typeSavedChanges",
};

const debugStatusIcons: Record<DebugOperationStatus, LucideIcon> = {
  started: Loader2,
  ok: CheckCircle2,
  skipped: MinusCircle,
  warning: AlertTriangle,
  completed_with_warnings: AlertTriangle,
  error: XCircle,
  incomplete: HelpCircle,
  fixed: CheckCircle2,
};

const HIDDEN_PROBLEMS_KEY = "ltm-activity-hidden-problems";
// As many as the page loads, so hiding one never brings another back.
const HIDDEN_PROBLEMS_LIMIT = 1_000;

// Hiding a problem is a per-device choice: it changes what this list asks attention for, not the log.
// Null means there is no stored list to go by: nothing was hidden yet, or storage is blocked.
function readHiddenProblems(): string[] | null {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_PROBLEMS_KEY) ?? "null");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : null;
  } catch {
    return null;
  }
}

function writeHiddenProblems(ids: string[]) {
  try {
    window.localStorage.setItem(HIDDEN_PROBLEMS_KEY, JSON.stringify(ids));
  } catch {
    // Storage can be blocked; the choice then lasts until the page closes.
  }
}

const RETRY_POLL_MS = 2_000;
const RETRY_POLL_LIMIT_MS = 60_000;
const RUNNING_POLL_MS = 5_000;

/** The chat's latest background import record, to tell when a retry has reported back. */
function newestImport(events: readonly LtmDebugEvent[] | undefined, chatId: string) {
  return (events ?? [])
    .filter((event) => event.action === "auto_import" && event.chatId === chatId)
    .reduce<LtmDebugEvent | null>((newest, event) => (newest && newest.ts >= event.ts ? newest : event), null);
}

/** Prefer the server-provided same-origin filename, else a timestamped jsonl fallback. */
function exportFilename(response: Response) {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition);
  const name = match?.[1]?.trim().replaceAll('"', "");
  if (name) return name;
  return `ltm-debug-log-${new Date().toISOString().replaceAll(/[:.]/g, "-")}.jsonl`;
}

// Two columns once the page is 44rem wide, the Details column beside them from 69rem. Below that one column
// shows at a time, and an open run hides the filters, so a phone starts at the run.
// The run's own width decides its table, since the list and Details take their share first.
const activityCss = `${ltmBoxCss}
  /* The list and the event share one frame; a line parts them where they stand side by side. */
  [data-ltm-activity-layout] {
    overflow: clip;
  }
  [data-ltm-debug-list] {
    /* vh first for browsers without dvh; the floor keeps a very short window from collapsing the log. */
    max-height: calc(100vh - 12rem);
    max-height: max(10rem, calc(100dvh - 12rem));
    overflow-y: auto;
  }
  [data-ltm-debug-list] li,
  [data-ltm-debug-group] + [data-ltm-debug-group] {
    border-top: 1px solid var(--marinara-editor-border, var(--border));
  }
  [data-ltm-debug-operation] {
    display: grid;
    grid-template-columns: 1rem minmax(0, 1fr) auto;
    gap: 0.5rem;
    align-content: center;
    min-height: 3.5rem;
    padding: 0.5625rem 0.75rem;
  }
  [data-ltm-debug-operation]:hover [data-ltm-debug-muted],
  [data-ltm-debug-operation][aria-current="true"] [data-ltm-debug-muted] {
    color: var(--marinara-editor-text, var(--foreground));
  }
  @container ltm-memory-settings (max-width: 43.99rem) {
    [data-ltm-surface="activity"][data-pane="detail"] [data-ltm-activity-list-only],
    [data-ltm-surface="activity"][data-pane="list"] [data-ltm-activity-detail-pane] {
      display: none;
    }
  }
  @container ltm-memory-settings (min-width: 44rem) {
    [data-ltm-activity-layout] {
      display: grid;
      grid-template-columns: 18rem minmax(0, 1fr);
    }
    [data-ltm-activity-detail-pane] {
      border-left: 1px solid var(--marinara-editor-border, var(--border));
    }
    [data-ltm-activity-back] {
      display: none;
    }
  }
  [data-ltm-activity-back] {
    margin: 0.75rem 0 0 1rem;
  }
  [data-ltm-debug-details] {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    padding: 0.875rem 1rem 1rem;
  }
  [data-ltm-debug-facts] dl {
    grid-template-columns: fit-content(50%) minmax(0, 1fr);
  }
  [data-ltm-activity-body] {
    container: ltm-activity-run / inline-size;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  @container ltm-memory-settings (min-width: 69rem) {
    [data-ltm-activity-layout] {
      grid-template-columns: 19.5rem minmax(0, 1fr);
    }
    [data-ltm-debug-details][data-details-open="true"] {
      grid-template-columns: minmax(0, 1fr) 18rem;
      grid-template-rows: auto 1fr;
    }
    [data-details-open="true"] [data-ltm-debug-facts] {
      grid-area: 1 / 2 / span 2;
      align-self: start;
    }
  }
  [data-ltm-recall-columns] {
    display: none;
  }
  [data-ltm-recall-row],
  [data-ltm-recall-part] {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 0.75rem;
    row-gap: 0.125rem;
  }
  [data-ltm-recall-row] {
    position: relative;
    min-height: 2.75rem;
    padding: 0.5rem 0.875rem;
  }
  [data-ltm-recall-part] {
    padding-top: 0.375rem;
  }
  [data-ltm-recall-row] + [data-ltm-recall-row],
  [data-ltm-activity-memories] li + li {
    border-top: 1px solid var(--marinara-editor-border, var(--border));
  }
  [data-ltm-recall-score] {
    grid-area: 1 / 2;
    text-align: right;
  }
  [data-ltm-recall-text],
  [data-ltm-recall-why],
  [data-ltm-recall-parts] {
    grid-column: 1 / -1;
  }
  [data-ltm-activity-memories] li {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.25rem 0.875rem;
  }
  /* The memory's name is the button; its row is the touch target. */
  [data-ltm-recalled-note]::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  li[data-highlighted],
  li:has(> [data-ltm-recalled-note]):hover,
  [data-ltm-recall-row]:has([data-ltm-recalled-note]):hover {
    background: var(--accent);
  }
  [data-ltm-recall-row][data-highlighted] [data-ltm-recall-text],
  [data-ltm-recall-row]:has([data-ltm-recalled-note]):hover [data-ltm-recall-text] {
    color: var(--foreground);
  }
  [data-ltm-recall-table] {
    display: grid;
    gap: 1rem;
  }
  @container ltm-activity-run (min-width: 27rem) {
    [data-ltm-recall-columns],
    [data-ltm-recall-row],
    [data-ltm-recall-part] {
      display: grid;
      grid-template-columns: minmax(0, 7fr) 4rem minmax(0, 5fr);
      column-gap: 0.75rem;
    }
    [data-ltm-recall-columns] {
      padding: 0.5rem 0.875rem;
    }
    [data-ltm-recall-score] {
      text-align: left;
    }
    [data-ltm-recall-title],
    [data-ltm-recall-text] {
      grid-column: 1;
    }
    [data-ltm-recall-why] {
      grid-area: 1 / 3 / span 2;
    }
  }
  [data-ltm-activity-sent] > summary {
    cursor: pointer;
    list-style: none;
  }
  [data-ltm-activity-sent] > summary::-webkit-details-marker {
    display: none;
  }
  [data-ltm-activity-sent][open] > summary > svg {
    transform: rotate(90deg);
  }
  [data-ltm-activity-sent-text] {
    font-family: ui-monospace, monospace;
    overflow-wrap: anywhere;
  }
`;

const focusSoon = (find: () => HTMLElement | null | undefined, preventScroll = true) =>
  requestAnimationFrame(() => find()?.focus({ preventScroll }));

export default function ActivityView({
  props,
  recording,
  onOpenMemory,
  onOpenReview,
  onOpenRecallSettings,
  onOpenExtractionSettings,
  onOpenSources,
  openActivityMemoryId,
  onOpenActivityMemoryIdHandled,
  openActivityOperationId,
  onOpenActivityOperationIdHandled,
}: LongTermMemoryDestinationProps & {
  /** The switch that records recall explanations; `value` is undefined until the settings have loaded. */
  recording: { value: boolean | undefined; locked: boolean; change: (value: boolean) => void };
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const queryClient = useQueryClient();
  const activityRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [pending, setPending] = useState<"clear" | "export" | null>(null);
  const refreshRef = useRef<HTMLButtonElement>(null);
  const exportRef = useRef<HTMLButtonElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const clearDeletedRef = useRef<HTMLButtonElement>(null);
  // The initiating control keeps focus across the action and the host confirmation flow instead of
  // stranding focus on a dismissed dialog.
  const restoreFocus = (ref: { current: HTMLButtonElement | null }) => focusSoon(() => ref.current);
  // A native `disabled` button drops keyboard focus while its action runs, so these controls stay
  // focusable with `aria-disabled` plus this synchronous guard, which also blocks a duplicate action
  // before React re-renders.
  const pendingRef = useRef(false);
  const beginPending = (kind: "clear" | "export") => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(kind);
    return true;
  };
  const endPending = () => {
    pendingRef.current = false;
    setPending(null);
  };
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [search, setSearch] = useState("");
  const [memoryFilterId, setMemoryFilterId] = useState<string | null>(openActivityMemoryId ?? null);
  // Null opens the newest listed run, so the page starts with something to read.
  const [selectedOperationId, setSelectedOperationId] = useState<string | null>(null);
  // The open run stays in the Problems list when it is hidden or fixed, until the reader moves on.
  const [keepId, setKeepId] = useState<string | null>(null);
  // Only matters while one column shows.
  const [pane, setPane] = useState<"list" | "detail">(openActivityOperationId ? "detail" : "list");
  const listScrollRef = useRef(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // A hand-over from Memories sets the memory filter, so its panel opens to show which memory it is.
  const [filtersOpen, setFiltersOpen] = useState(Boolean(openActivityMemoryId));
  const filtersRef = useRef<HTMLButtonElement>(null);
  const [searchModelNoteOpen, setSearchModelNoteOpen] = useState(false);
  const [hiddenProblems, setHiddenProblems] = useState(() => readHiddenProblems() ?? []);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [limit, setLimit] = useState(200);

  // A hand-over (the Vault's "View activity", the drawer's "Open in Activity") starts at the page's
  // heading; plain navigation keeps focus on the tab.
  const handedOff = useRef(Boolean(openActivityMemoryId || openActivityOperationId));
  useEffect(() => {
    if (handedOff.current) titleRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!openActivityMemoryId) return;
    setMemoryFilterId(openActivityMemoryId);
    setFiltersOpen(true);
    setSelectedOperationId(null);
    setPane("list");
    // The handoff target is consumed once; the tab must not re-apply a filter the
    // user cleared when it is reopened.
    onOpenActivityMemoryIdHandled?.();
  }, [openActivityMemoryId, onOpenActivityMemoryIdHandled]);
  // The chat drawer's "Open in Activity" selects that recall; it is consumed once like the memory handoff.
  useEffect(() => {
    if (!openActivityOperationId) return;
    setFilter("all");
    setSearch("");
    setMemoryFilterId(null);
    setSelectedOperationId(openActivityOperationId);
    setPane("detail");
    onOpenActivityOperationIdHandled?.();
  }, [openActivityOperationId, onOpenActivityOperationIdHandled]);

  const activity = useQuery({
    queryKey: [...queryKeys.activity, limit],
    queryFn: () => request<DebugLogResponse>(`/debug-log?limit=${limit}`),
    // A larger limit keeps the current log, selection and "Show up to 1,000" control on screen
    // while the longer log loads.
    placeholderData: keepPreviousData,
    // A run that is still going finishes on screen, without a press on Refresh.
    refetchInterval: (query) =>
      groupOperations(query.state.data?.events ?? [], Date.now()).some((operation) => operation.status === "started")
        ? RUNNING_POLL_MS
        : false,
  });
  // Follows the press, not `isFetching`: the page's own refetches must not keep spinning the button.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    if (pendingRef.current || refreshing) return;
    setRefreshing(true);
    // Disable refetch cancellation so a press coalesces onto a request already in flight instead of restarting it.
    void activity.refetch({ cancelRefetch: false }).then(() => {
      setRefreshing(false);
      restoreFocus(refreshRef);
    });
  };
  const listRef = useRef<HTMLElement>(null);
  const showMorePendingRef = useRef(false);
  // When the longer log arrives, the "Show up to 1,000" control is gone; focus moves to the log.
  useEffect(() => {
    if (!showMorePendingRef.current || activity.isFetching) return;
    showMorePendingRef.current = false;
    if (!document.activeElement || document.activeElement === document.body) listRef.current?.focus();
  }, [activity.isFetching]);
  // Shares the shell's cached /status query rather than adding an endpoint; pending or
  // errored status is never flattened into "healthy".
  const health = useQuery(statusQueryOptions);
  const noteIds = useMemo(() => collectDebugNoteIds(activity.data?.events ?? []), [activity.data]);
  const notes = useQuery({
    queryKey: [...queryKeys.notes, "activity-context", noteIds],
    queryFn: ({ signal }) => requestNotesByIds<LtmNote>(noteIds, signal, true),
    enabled: noteIds.length > 0,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
  const notesById = useMemo(() => new Map((notes.data ?? []).map((note) => [note.id, note])), [notes.data]);
  const noteTitles = useMemo(
    () =>
      new Map(
        (notes.data ?? []).map((note) => [
          note.id,
          note.title || localizeUi("ui.longTermMemory.activityview.untitledMemory"),
        ]),
      ),
    [localizeUi, notes.data],
  );
  // A refresh can bring the same records back, but a run that never finished goes stale with the clock alone.
  const loadedAt = activity.dataUpdatedAt;
  const operations = useMemo(
    () => groupOperations(activity.data?.events ?? [], loadedAt || Date.now()),
    [activity.data, loadedAt],
  );
  // Reuse the same scope-targets lookup the Vault uses so a recall row can name its
  // source chat; the raw id remains the fallback for unknown or absent chats.
  const scopeTargets = useQuery(scopeTargetsQueryOptions(props.chatId));
  const chatLabel = useMemo(() => {
    const labels = new Map((scopeTargets.data?.chats ?? []).map((chat) => [chat.id, chat.label]));
    return (chatId: string) => labels.get(chatId) ?? chatId;
  }, [scopeTargets.data]);
  // Filtering walks up to 1,000 events, so the list follows the typed text one render behind.
  const deferredSearch = useDeferredValue(search);
  const query = deferredSearch.trim().toLocaleLowerCase(locale);
  const memoryOptions = useMemo(() => {
    const named = [...noteTitles].filter(
      ([id]) => id === memoryFilterId || operations.some((operation) => memoryPartInOperation(operation, id)),
    );
    // The filter must read as set even when the log names the memory nowhere.
    if (memoryFilterId && !noteTitles.has(memoryFilterId))
      named.push([memoryFilterId, localizeUi("ui.longTermMemory.activityview.unknownMemory")]);
    return named.sort(([, left], [, right]) => left.localeCompare(right, locale));
  }, [noteTitles, operations, memoryFilterId, localizeUi, locale]);
  // The memory filter selects whole runs and composes with the other filters rather than replacing
  // them; each matching run keeps its full event list.
  const filteredOperations = useMemo(
    () =>
      memoryFilterId ? operations.filter((operation) => memoryPartInOperation(operation, memoryFilterId)) : operations,
    [operations, memoryFilterId],
  );
  // A run a later one finished needs nobody, and a hidden one was looked at already.
  const attentionIds = useMemo(() => {
    const hidden = new Set(hiddenProblems);
    return new Set(
      operations
        .filter((operation) => !hidden.has(operation.operationId) && operationHasProblem(operation))
        .map((operation) => operation.operationId),
    );
  }, [operations, hiddenProblems]);
  // The line above the list is about the whole log, so no filter can hide a problem. The count on the button
  // describes the memory-filtered domain, so it matches the runs that button lists.
  const problems = useMemo(
    () => operations.filter((operation) => attentionIds.has(operation.operationId)),
    [operations, attentionIds],
  );
  const listedProblems = filteredOperations.filter((operation) => attentionIds.has(operation.operationId)).length;
  const visibleOperations = useMemo(
    () =>
      filteredOperations.filter(
        (operation) =>
          (filter === "all" ||
            (filter === "problems"
              ? attentionIds.has(operation.operationId) || operation.operationId === keepId
              : operationType(operation) === filter)) &&
          (!query || operationSearchText(operation, noteTitles, chatLabel, localizeUi, locale).includes(query)),
      ),
    [filteredOperations, filter, attentionIds, keepId, query, noteTitles, chatLabel, localizeUi, locale],
  );
  // A run the log no longer holds is not swapped for another one: a link that named it must not
  // answer with a different run.
  const selectedOperation = useMemo(() => {
    const selected = visibleOperations.find((operation) => operation.operationId === selectedOperationId);
    if (selected) return selected;
    const known = !selectedOperationId || operations.some((operation) => operation.operationId === selectedOperationId);
    return known ? (visibleOperations[0] ?? null) : null;
  }, [operations, visibleOperations, selectedOperationId]);
  const shownId = selectedOperation?.operationId;
  // Whatever opens stays open: a refresh that brings a newer run must not swap it under the reader. A hand-over that
  // is still to be taken names its own run.
  useEffect(() => {
    if (!shownId || openActivityMemoryId || openActivityOperationId) return;
    setSelectedOperationId(shownId);
    setKeepId(shownId);
  }, [shownId, selectedOperationId, keepId, openActivityMemoryId, openActivityOperationId]);
  // With one column, a link to a run the log does not hold would leave only the way back.
  const nothingToShow = Boolean(activity.data) && !activity.isFetching && !shownId;
  useEffect(() => {
    if (nothingToShow) setPane("list");
  }, [nothingToShow, pane]);
  const selectedIndex = selectedOperation ? visibleOperations.indexOf(selectedOperation) : -1;
  const review = useQuery({
    queryKey: queryKeys.review,
    queryFn: () => request<LtmDraftReviewResponse>("/drafts/review?includeInvalidated=true"),
    enabled: Boolean(onOpenReview && selectedOperation?.events.some((event) => event.action === "draft_deferred")),
  });

  const find = (selector: string) => activityRef.current?.querySelector<HTMLElement>(selector);
  const scroller = () => activityRef.current?.closest<HTMLElement>(".mari-editor-content");
  const applyFilter = (next: ActivityFilter) => {
    setFilter(next);
    setKeepId(null);
  };
  const goTo = (operationId: string | undefined) => {
    if (!operationId) return;
    setSelectedOperationId(operationId);
    setKeepId(operationId);
  };
  const findRow = (operationId: string | undefined) =>
    operationId ? find(`[data-ltm-debug-operation="${CSS.escape(operationId)}"]`) : null;
  // Newer and Older move through the list from beside it, so the list follows.
  const stepTo = (operationId: string | undefined) => {
    goTo(operationId);
    requestAnimationFrame(() => findRow(operationId)?.scrollIntoView({ block: "nearest" }));
  };
  const openRow = (operationId: string, byKeyboard: boolean) => {
    goTo(operationId);
    listScrollRef.current = scroller()?.scrollTop ?? 0;
    setPane("detail");
    requestAnimationFrame(() => {
      // The button shows only where the list made way for the run. Beside the list, a pointer leaves focus on the
      // row; the keyboard goes on to what it opened.
      const replacedList = Boolean(find("[data-ltm-activity-back]")?.offsetParent);
      if (replacedList) scroller()?.scrollTo({ top: 0 });
      if (replacedList || byKeyboard) find("#ltm-activity-run-title")?.focus({ preventScroll: replacedList });
    });
  };
  const backToList = () => {
    const operationId = selectedOperation?.operationId;
    setPane("list");
    requestAnimationFrame(() => {
      scroller()?.scrollTo({ top: listScrollRef.current });
      const row = findRow(operationId);
      (row ?? titleRef.current)?.focus({ preventScroll: Boolean(row) });
      // Newer or Older may have moved on to a run the list was not showing.
      row?.scrollIntoView({ block: "nearest" });
    });
  };
  const showProblems = () => {
    applyFilter("problems");
    setSearch("");
    setMemoryFilterId(null);
    setSelectedOperationId(problems[0]?.operationId ?? null);
    setPane("list");
    focusSoon(() => find('[data-ltm-debug-chip="problems"]'), false);
  };
  const clearFilters = () => {
    applyFilter("all");
    setSearch("");
    setMemoryFilterId(null);
    focusSoon(() => find('[data-ltm-debug-chip="all"]'));
  };
  const setProblemHidden = (operationId: string, hidden: boolean) => {
    // Another tab may have hidden or shown one since this page read the list.
    const others = (readHiddenProblems() ?? hiddenProblems).filter((id) => id !== operationId);
    const next = hidden ? [...others, operationId].slice(-HIDDEN_PROBLEMS_LIMIT) : others;
    setHiddenProblems(next);
    writeHiddenProblems(next);
    toast.success(
      localizeUi(
        hidden ? "ui.longTermMemory.activityview.problemHidden" : "ui.longTermMemory.activityview.problemShown",
      ),
    );
  };

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // The server only takes the request and runs the import afterwards, so the outcome is a new run in the
  // log: look for it until it arrives, or for a minute.
  const retryImport = async (operation: DebugOperation, chatId: string) => {
    if (retryingId) return;
    setRetryingId(operation.operationId);
    try {
      // The cached log can be old: an import that ended since it was read is not this retry's outcome.
      const before = newestImport((await activity.refetch()).data?.events, chatId)?.id;
      await request(`/chat-memories/${encodeURIComponent(chatId)}/retry`, "POST");
      toast.success(localizeUi("ui.longTermMemory.activityview.retryStarted"));
      const deadline = Date.now() + RETRY_POLL_LIMIT_MS;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_POLL_MS));
        if (!mountedRef.current) return;
        const { data } = await activity.refetch({ cancelRefetch: false });
        const newest = newestImport(data?.events, chatId);
        if (newest && newest.id !== before) {
          if (newest.status === "error") toast.error(localizeUi("ui.longTermMemory.activityview.retryFailedAgain"));
          return;
        }
      }
      if (mountedRef.current) toast(localizeUi("ui.longTermMemory.activityview.retryNoResult"));
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.activityview.couldNotRetry")));
    } finally {
      setRetryingId(null);
    }
  };

  const clear = async (pressed = clearRef) => {
    // Acquire the guard before the host confirmation (export does the same in
    // `beginPending`) so a second activation in the same turn cannot open a duplicate
    // dialog; a cancel or failure releases it in `finally`.
    if (!beginPending("clear")) return;
    try {
      if (
        !(await confirm(
          props,
          localizeUi("ui.longTermMemory.activityview.clearActivityLog"),
          localizeUi("ui.longTermMemory.activityview.clearActivityLogDescription"),
          localizeUi("ui.longTermMemory.activityview.clearLog"),
          true,
        ))
      )
        return;
      await request<unknown>("/debug-log", "DELETE");
      await invalidateLtmQueries(queryClient, [queryKeys.activity, queryKeys.packageReaders]);
      setSelectedOperationId(null);
      setPane("list");
      // A filter left on would hide what the empty log records next.
      applyFilter("all");
      setSearch("");
      setMemoryFilterId(null);
      toast.success(localizeUi("ui.longTermMemory.activityview.clearedLog"));
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.activityview.couldNotClearActivity")));
    } finally {
      endPending();
      // The notice about deleted memories leaves with its button once the log is clear.
      focusSoon(() => pressed.current ?? titleRef.current);
    }
  };

  const exportLog = async () => {
    if (!beginPending("export")) return;
    try {
      const response = await requestRaw("/debug-log/export");
      if (!response.ok) throw await failedResponseError(response);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = exportFilename(response);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
      toast.success(localizeUi("ui.longTermMemory.activityview.exportedFullLog"));
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.activityview.couldNotExportActivity")));
    } finally {
      endPending();
      restoreFocus(exportRef);
    }
  };

  const indexes = health.data?.indexes;
  const healthIndex =
    indexes?.rebuildState === "building" ? "building" : indexes?.rebuildState === "failed" ? "failed" : indexes?.health;
  // A failed rebuild can leave an old index with embeddings on disk; the shell already
  // treats that as semantic recall being unavailable, so the health line must not
  // contradict it.
  const indexUnusable = indexes?.rebuildState === "failed" || indexes?.health === "corrupt";
  const healthPending = health.isLoading || !health.data;
  const healthMissing = health.isError;
  const healthUnavailable = localizeUi("ui.longTermMemory.activityview.healthUnavailable");
  const healthChecking = localizeUi("ui.longTermMemory.activityview.healthChecking");
  const healthIndexText = healthMissing
    ? healthUnavailable
    : healthPending
      ? healthChecking
      : healthIndex === "healthy"
        ? localizeUi("ui.longTermMemory.activityview.indexHealthy")
        : localizedLabel(healthIndex ?? "not_built", localizeUi, labelKeys.health);
  const healthSemanticText = healthMissing
    ? healthUnavailable
    : healthPending
      ? healthChecking
      : indexes?.embeddingsAvailable && !indexUnusable
        ? localizeUi("ui.longTermMemory.activityview.semanticAvailable")
        : localizeUi("ui.longTermMemory.activityview.semanticUnavailable");
  const embeddingSource = indexes?.embeddingSource ?? null;
  const indexedEmbeddingSource = indexes?.indexedEmbeddingSource ?? null;
  const healthSemanticWithSource =
    embeddingSource && !healthMissing && !healthPending
      ? localizeUi("ui.longTermMemory.activityview.semanticWithSource", {
          state: healthSemanticText,
          source: embeddingSource,
        })
      : healthSemanticText;
  // Vectors are reused or re-embedded by embedding space, not by display label, so the
  // note follows the server's availability verdict: a renamed connection with the same
  // model keeps working, and a switched sidecar model with the same label does not.
  const embeddingSourceChanged =
    !healthMissing &&
    !healthPending &&
    Boolean(embeddingSource && indexedEmbeddingSource && indexes?.embeddingsAvailable === false);

  const days: { label: string; operations: DebugOperation[] }[] = [];
  for (const operation of visibleOperations) {
    const label = dayLabel(operation.events.at(-1)!.ts, localizeUi, locale);
    if (days.at(-1)?.label === label) days.at(-1)!.operations.push(operation);
    else days.push({ label, operations: [operation] });
  }
  const isFiltered = filter !== "all" || Boolean(query) || Boolean(memoryFilterId);
  const emptyText = !operations.length
    ? "ui.longTermMemory.activityview.noActivityHasBeenRecordedYet"
    : filter === "problems" && !query && !memoryFilterId
      ? "ui.longTermMemory.activityview.noProblems"
      : memoryFilterId && !filteredOperations.length
        ? "ui.longTermMemory.activityview.noOperationsForMemory"
        : "ui.longTermMemory.activityview.noActivityMatchesThisFilter";
  const latestProblem = problems[0];
  const mutedText = "text-[var(--muted-foreground)]";
  const activeFilters = [
    filter === "all" || filter === "problems"
      ? ""
      : `${localizeUi("ui.longTermMemory.activityview.type")}: ${localizeUi(runTypeLabelKeys[filter])}`,
    memoryFilterId
      ? `${localizeUi("ui.longTermMemory.activityview.memory")}: ${noteTitles.get(memoryFilterId) ?? localizeUi("ui.longTermMemory.activityview.unknownMemory")}`
      : "",
  ].filter(Boolean);

  const renderRow = (operation: DebugOperation) => {
    const { operationId, events } = operation;
    const lastEvent = events.at(-1)!;
    const status = operationStatus(operation, localizeUi);
    const StatusIcon = debugStatusIcons[status.status];
    const needsAttention = attentionIds.has(operationId);
    const isSelected = operation === selectedOperation;
    const part = memoryFilterId ? memoryPartInOperation(operation, memoryFilterId) : null;
    const recall = events.find((event) => event.action === "recall_explanation");
    const notAdded = recall ? recallMemoryCounts(recall).rejected : null;
    const title = operationTitle(operation, noteTitles, localizeUi, locale);
    const subject = operationSubject(operation, noteTitles, chatLabel, localizeUi);
    const line = [
      status.status === "ok" ? "" : status.label,
      title.includes(subject) ? "" : subject,
      notAdded
        ? localizeUi("ui.longTermMemory.activityview.notAddedCount", { count: notAdded.toLocaleString(locale) })
        : "",
    ]
      .filter(Boolean)
      .join(localizeUi("ui.longTermMemory.activityview.metaSeparator"));
    return (
      <li key={operationId}>
        <button
          type="button"
          data-ltm-debug-operation={operationId}
          data-ltm-debug-status={status.status}
          data-ltm-tab-focus
          aria-current={isSelected || undefined}
          style={openRowStyle(isSelected)}
          // A press of Enter or Space arrives as a click with no pointer detail.
          onClick={(event) => openRow(operationId, event.detail === 0)}
          className="w-full text-left text-xs hover:bg-[var(--accent)]"
        >
          <span className={status.status === "error" ? "text-[var(--destructive)]" : ""} data-ltm-activity-attention>
            {needsAttention ? <StatusIcon aria-hidden="true" size="0.875rem" /> : null}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span data-ltm-row-title className={`block text-sm ${isSelected ? "font-bold" : "font-medium"}`}>
              {title}
            </span>
            {line ? (
              <span data-ltm-debug-muted className={`block ${mutedText}`}>
                {line}
              </span>
            ) : null}
            {part && memoryFilterId ? (
              <span data-ltm-activity-verdict className="block">
                {memoryVerdict(
                  part,
                  noteTitles.get(memoryFilterId) ?? localizeUi("ui.longTermMemory.activityview.unknownMemory"),
                  operation,
                  localizeUi,
                  locale,
                )}
              </span>
            ) : null}
          </span>
          <time
            data-ltm-debug-muted
            dateTime={lastEvent.ts}
            title={formatTimestamp(lastEvent.ts, locale)}
            className={`whitespace-nowrap tabular-nums ${mutedText}`}
          >
            {formatClock(lastEvent.ts, locale, "short")}
          </time>
        </button>
      </li>
    );
  };

  return (
    <section
      ref={activityRef}
      data-ltm-surface="activity"
      data-pane={pane}
      aria-labelledby="ltm-activity-title"
      className="space-y-3"
    >
      {/* Unlayered, so it wins over the editor shell's rules; hover stays out of React state, so moving the
          pointer down a long log re-renders nothing. */}
      <style>{activityCss}</style>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 ref={titleRef} id="ltm-activity-title" tabIndex={-1} className="text-base font-semibold">
            {localizeUi("ui.longTermMemory.longtermmemorynavigation.activity")}
          </h2>
          <p data-ltm-tab-subtitle className={`text-xs ${mutedText}`}>
            {localizeUi("ui.longTermMemory.longtermmemorynavigation.activityHint")}
          </p>
        </div>
        <Button
          data-ltm-activity-options
          aria-expanded={optionsOpen}
          aria-controls={optionsOpen ? "ltm-activity-log-options" : undefined}
          style={pressedButtonStyle(optionsOpen)}
          onClick={() => setOptionsOpen((open) => !open)}
        >
          {localizeUi("ui.longTermMemory.activityview.logOptions")}{" "}
          {optionsOpen ? (
            <ChevronUp aria-hidden="true" size="0.875rem" />
          ) : (
            <ChevronDown aria-hidden="true" size="0.875rem" />
          )}
        </Button>
      </div>

      {optionsOpen ? (
        <div
          id="ltm-activity-log-options"
          role="group"
          aria-label={localizeUi("ui.longTermMemory.activityview.logOptions")}
          className="mari-editor-panel space-y-3 p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1" style={{ flexBasis: "14rem" }} data-ltm-debug-export-warning>
              {localizeUi("ui.longTermMemory.activityview.exportPrivacyWarning")}
            </p>
            <Button ref={exportRef} aria-disabled={pending !== null} onClick={() => void exportLog()}>
              {pending === "export" ? <Spinner /> : <Download aria-hidden="true" size="0.875rem" />}{" "}
              {localizeUi("ui.longTermMemory.activityview.exportFullLog")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1" style={{ flexBasis: "14rem" }}>
              {localizeUi("ui.longTermMemory.activityview.clearHint")}
            </p>
            <Button ref={clearRef} destructive aria-disabled={pending !== null} onClick={() => void clear()}>
              {pending === "clear" ? <Spinner /> : <Trash2 aria-hidden="true" size="0.875rem" />}{" "}
              {localizeUi("ui.longTermMemory.activityview.clearAction")}
            </Button>
          </div>
        </div>
      ) : null}

      {recording.value === false ? (
        <div className="mari-editor-panel p-3 text-xs" data-ltm-activity-recording-off>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1" style={{ flexBasis: "14rem" }}>
              <strong>{localizeUi("ui.longTermMemory.activityview.recordingOff")}</strong>{" "}
              {localizeUi("ui.longTermMemory.activityview.recordingOffHint")}
            </p>
            <Button
              aria-disabled={recording.locked}
              onClick={() => {
                if (recording.locked) return;
                recording.change(true);
                titleRef.current?.focus({ preventScroll: true });
              }}
            >
              {localizeUi("ui.longTermMemory.activityview.turnOn")}
            </Button>
          </div>
        </div>
      ) : null}

      {activity.isLoading ? (
        <StatusSurface busy>{localizeUi("ui.longTermMemory.activityview.loadingActivity")}</StatusSurface>
      ) : null}
      {activity.isError ? (
        <StatusSurface tone="danger">
          {localizeUi(
            activity.data
              ? "ui.longTermMemory.activityview.couldNotRefresh"
              : "ui.longTermMemory.activityview.couldNotLoadActivity",
          )}{" "}
          <RetryButton busy={refreshing} onClick={refresh} />
        </StatusSurface>
      ) : null}

      {activity.data?.holdsDeletedText ? (
        <StatusSurface tone="warning" className="flex-wrap" data-ltm-activity-holds-deleted>
          <p className="min-w-0 flex-1" style={{ flexBasis: "14rem" }}>
            {localizeUi("ui.longTermMemory.activityview.holdsDeletedText")}
          </p>
          <Button
            ref={clearDeletedRef}
            destructive
            aria-disabled={pending !== null}
            onClick={() => void clear(clearDeletedRef)}
          >
            {pending === "clear" ? <Spinner /> : <Trash2 aria-hidden="true" size="0.875rem" />}{" "}
            {localizeUi("ui.longTermMemory.activityview.clearAction")}
          </Button>
        </StatusSurface>
      ) : null}

      <div data-ltm-activity-bar data-ltm-activity-list-only className="flex flex-wrap items-center gap-2">
        <JoinedSwitch
          label={localizeUi("ui.longTermMemory.activityview.showEvents")}
          data-ltm-debug-controls
          // A chosen type is neither of the two; "All" takes it off again.
          value={filter === "all" || filter === "problems" ? filter : null}
          onChange={applyFilter}
          options={[
            {
              id: "all",
              label: localizeUi("ui.longTermMemory.activityview.chipAll"),
              buttonProps: { "data-ltm-debug-chip": "all" },
            },
            {
              id: "problems",
              label: localizeUi("ui.longTermMemory.activityview.chipProblems"),
              count: listedProblems || undefined,
              buttonProps: { "data-ltm-debug-chip": "problems" },
            },
          ]}
        />
        <div className="min-w-0" style={{ flex: "1 1 12rem" }}>
          <SearchInput
            className="ltm-search"
            value={search}
            onChange={setSearch}
            placeholder={localizeUi("ui.longTermMemory.activityview.searchActivity")}
            label={localizeUi("ui.longTermMemory.activityview.searchActivity")}
            data-ltm-debug-search
          />
        </div>
        <FiltersButton
          ref={filtersRef}
          open={filtersOpen}
          active={activeFilters}
          aria-controls="ltm-activity-filters"
          data-ltm-activity-filter-toggle
          onClick={() => setFiltersOpen((open) => !open)}
        />
        <IconButton
          ref={refreshRef}
          icon={RefreshCw}
          iconClassName={refreshing ? "animate-spin motion-reduce:animate-none" : undefined}
          label={localizeUi("ui.longTermMemory.activityview.refresh")}
          aria-disabled={pending !== null || refreshing}
          onClick={refresh}
          data-ltm-activity-refresh
        />
        {/* Always mounted so the toggle's aria-controls resolves; the layout sits on the inner div so no display class overrides `hidden`. */}
        <div
          id="ltm-activity-filters"
          role="group"
          aria-label={localizeUi("ui.longTermMemory.sourcesworkspace.filters")}
          hidden={!filtersOpen}
          className="w-full"
          onKeyDown={(event) => {
            // An open dropdown in the panel owns its own Escape.
            if (
              event.key !== "Escape" ||
              event.defaultPrevented ||
              event.currentTarget.querySelector('[aria-expanded="true"]')
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            setFiltersOpen(false);
            filtersRef.current?.focus();
          }}
        >
          <div
            className="mari-editor-panel mari-editor-panel--soft grid items-start gap-3 p-3"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))" }}
          >
            <label data-ltm-activity-type className="min-w-0 space-y-1 text-xs font-medium">
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.activityview.type")}
              </span>
              <Select
                label={localizeUi("ui.longTermMemory.activityview.type")}
                className={inputClass}
                value={filter === "problems" ? "all" : filter}
                options={[
                  { value: "all", label: localizeUi("ui.longTermMemory.activityview.anyType") },
                  ...(Object.keys(runTypeLabelKeys) as DebugRunType[]).map((type) => ({
                    value: type,
                    label: localizeUi(runTypeLabelKeys[type]),
                  })),
                ]}
                onChange={(next) => applyFilter(next as ActivityFilter)}
              />
            </label>
            <label
              data-ltm-debug-memory-filter={memoryFilterId ?? ""}
              className="min-w-0 space-y-1 text-xs font-medium"
            >
              <span className="block text-[var(--marinara-editor-muted)]">
                {localizeUi("ui.longTermMemory.activityview.memory")}
              </span>
              <Select
                label={localizeUi("ui.longTermMemory.activityview.memory")}
                className={inputClass}
                value={memoryFilterId ?? ""}
                options={[
                  { value: "", label: localizeUi("ui.longTermMemory.activityview.anyMemory") },
                  ...memoryOptions.map(([id, title]) => ({ value: id, label: title })),
                ]}
                onChange={(next) => {
                  setMemoryFilterId(next || null);
                  setKeepId(null);
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {latestProblem && filter !== "problems" ? (
        <div
          data-ltm-activity-problems
          data-ltm-activity-list-only
          className="mari-editor-panel text-xs"
          style={{ borderColor: "var(--marinara-editor-border-strong)" }}
        >
          <div className="flex items-center gap-2 px-3 py-1">
            <TriangleAlert aria-hidden="true" size="1rem" className="shrink-0" />
            <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <strong>
                {counted(
                  localizeUi,
                  locale,
                  problems.length,
                  "ui.longTermMemory.activityview.problemsCountOne",
                  "ui.longTermMemory.activityview.problemsCount",
                )}
              </strong>{" "}
              {localizeUi("ui.longTermMemory.activityview.problemsLatest", {
                event: operationTitle(latestProblem, noteTitles, localizeUi, locale),
                time: whenLabel(latestProblem.events.at(-1)!.ts, localizeUi, locale),
              })}
            </p>
            <Button
              aria-label={counted(
                localizeUi,
                locale,
                problems.length,
                "ui.longTermMemory.activityview.showProblemsOne",
                "ui.longTermMemory.activityview.showProblems",
              )}
              onClick={showProblems}
            >
              {localizeUi("ui.longTermMemory.activityview.show")}
            </Button>
          </div>
        </div>
      ) : null}

      {activity.data ? (
        <div data-ltm-activity-layout className="mari-editor-panel">
          <section
            ref={listRef}
            tabIndex={-1}
            data-ltm-debug-list
            data-ltm-activity-list-only
            aria-label={localizeUi("ui.longTermMemory.activityview.longTermMemoryActivityLog")}
            className="min-w-0"
          >
            {days.length ? (
              days.map((day) => (
                <div key={day.label} data-ltm-debug-group>
                  <h3 data-ltm-band className="flex items-center px-3 font-semibold">
                    {day.label}
                  </h3>
                  <ul>{day.operations.map(renderRow)}</ul>
                </div>
              ))
            ) : (
              <div className="space-y-2 p-3 text-xs">
                <p>{localizeUi(emptyText)}</p>
                {operations.length && isFiltered ? (
                  <Button onClick={clearFilters}>{localizeUi("ui.longTermMemory.activityview.clearFilters")}</Button>
                ) : null}
              </div>
            )}
            {memoryFilterId && operations.length ? (
              <p className={`px-3 py-2 text-[0.6875rem] ${mutedText}`} data-ltm-activity-coverage>
                {localizeUi("ui.longTermMemory.activityview.memoryFilterCoverage")}
              </p>
            ) : null}
            {activity.data.events.length >= limit || activity.isPlaceholderData ? (
              <div className={`flex flex-wrap items-center gap-2 p-3 text-xs ${mutedText}`}>
                <span>
                  {localizeUi("ui.longTermMemory.activityview.newestEventsShown", {
                    count: (activity.isPlaceholderData ? activity.data.events.length : limit).toLocaleString(locale),
                  })}
                </span>
                {limit < 1_000 || activity.isPlaceholderData ? (
                  <ShowMore
                    busy={activity.isFetching}
                    aria-disabled={activity.isFetching || undefined}
                    data-ltm-activity-show-more
                    onClick={() => {
                      if (activity.isFetching || limit >= 1_000) return;
                      showMorePendingRef.current = true;
                      setLimit(1_000);
                    }}
                  >
                    {localizeUi("ui.longTermMemory.activityview.showUpTo1_000Events")}
                  </ShowMore>
                ) : null}
              </div>
            ) : null}
          </section>
          <div data-ltm-activity-detail-pane className="min-w-0">
            <Button data-ltm-activity-back onClick={backToList}>
              <ArrowLeft aria-hidden="true" size="1rem" />
              {localizeUi("ui.longTermMemory.activityview.allEvents")}
            </Button>
            {selectedOperation ? (
              <ActivityDetail
                operation={selectedOperation}
                notes={notesById}
                noteTitles={noteTitles}
                chatLabel={chatLabel}
                review={review.data}
                highlightedMemoryId={memoryFilterId}
                problem={{
                  hidden: hiddenProblems.includes(selectedOperation.operationId),
                  retrying: retryingId === selectedOperation.operationId,
                  retryBusy: retryingId !== null,
                }}
                onHiddenChange={(hidden) => setProblemHidden(selectedOperation.operationId, hidden)}
                onRetry={(chatId) => void retryImport(selectedOperation, chatId)}
                detailsOpen={detailsOpen}
                onDetailsOpenChange={setDetailsOpen}
                onNewer={
                  selectedIndex > 0 ? () => stepTo(visibleOperations[selectedIndex - 1]?.operationId) : undefined
                }
                onOlder={
                  selectedIndex < visibleOperations.length - 1
                    ? () => stepTo(visibleOperations[selectedIndex + 1]?.operationId)
                    : undefined
                }
                onOpenMemory={onOpenMemory}
                onOpenReview={onOpenReview}
                onOpenRecallSettings={onOpenRecallSettings}
                onOpenExtractionSettings={onOpenExtractionSettings}
                onOpenSources={onOpenSources}
              />
            ) : visibleOperations.length ? (
              <p className={`p-3 text-xs ${mutedText}`}>
                {localizeUi("ui.longTermMemory.activityview.selectOperation")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-ltm-activity-record className="min-w-0 flex-1" style={{ flexBasis: "18rem" }}>
          <Toggle
            label={localizeUi("ui.longTermMemory.activityview.recordRecallExplanations")}
            hint={localizeUi("ui.longTermMemory.activityview.recordRecallExplanationsHint")}
            checked={recording.value ?? false}
            locked={recording.locked}
            onChange={recording.change}
          />
        </div>
        <div className={`min-w-0 text-[0.6875rem] ${mutedText}`}>
          <p data-ltm-debug-health>
            {[
              ...(activity.data
                ? [
                    localizeUi("ui.longTermMemory.activityview.healthEventsLoaded", {
                      count: activity.data.events.length.toLocaleString(locale),
                    }),
                  ]
                : []),
              localizeUi("ui.longTermMemory.activityview.healthIndex", { index: healthIndexText }),
              localizeUi("ui.longTermMemory.activityview.healthSemantic", { state: healthSemanticWithSource }),
            ].join(localizeUi("ui.longTermMemory.activityview.metaSeparator"))}
          </p>
          {embeddingSourceChanged ? (
            <button
              type="button"
              data-ltm-activity-search-model
              aria-expanded={searchModelNoteOpen}
              className="inline-flex min-h-11 items-center underline underline-offset-2"
              onClick={() => setSearchModelNoteOpen((open) => !open)}
            >
              {localizeUi(
                searchModelNoteOpen
                  ? "ui.longTermMemory.activityview.hideSearchModelNote"
                  : "ui.longTermMemory.activityview.searchModelChanged",
              )}
            </button>
          ) : null}
        </div>
      </div>
      {embeddingSourceChanged && searchModelNoteOpen ? (
        <p className="text-xs" data-ltm-embedding-source-changed>
          {localizeUi("ui.longTermMemory.activityview.embeddingSourceChanged", {
            indexed: indexedEmbeddingSource,
            current: embeddingSource,
          })}
        </p>
      ) : null}
    </section>
  );
}
