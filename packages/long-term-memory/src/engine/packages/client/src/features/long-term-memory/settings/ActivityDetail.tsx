import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronRight, ChevronUp, Copy, PanelRight } from "lucide-react";
import type {
  LtmDebugEvent,
  LtmDraftReviewResponse,
  LtmExtractionDropReason,
  LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { humanizeLabel, labelKeys, localizedLabel, rejectionReasonKey, rejectionReasonLabels } from "../display-labels";
import { useLtmTranslation } from "../localization";
import { readableSectionText } from "../review/review-state";
import {
  Button,
  Chip,
  IconButton,
  RetryButton,
  StatusSurface,
  controlHeight,
  pressedButtonStyle,
} from "../shared-controls";
import type { LongTermMemoryDestinationProps } from "../types";
import {
  actionLabel,
  addedReason,
  appliedChangeCounts,
  applyFailedFor,
  changeKinds,
  counted,
  countRows,
  dayLabel,
  describeEvent,
  formatClock,
  formatTimestamp,
  needsExtractionConnection,
  operationChatId,
  operationStatus,
  operationSubject,
  operationTitle,
  percent,
  problemMessages,
  recordDetails,
  recordedCount,
  recallMemories,
  recallMemoryCounts,
  recordRows,
  rejectedReason,
  stepText,
  timelineStatusLabelKeys,
  visibleSteps,
  weightLabelKeys,
  whenLabel,
} from "./activity-text";
import {
  deriveOperationStatus,
  eventNeedsAttention,
  formatAge,
  formatDuration,
  isTruncatedResponse,
  operationType,
  type DebugOperation,
} from "./debug-activity";

/** One part of an event: a box with a shaded title bar. Lists bring their own row padding, so they pass `flush`. */
function RunBox({ title, flush = false, children }: { title: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section data-ltm-box className="min-w-0 rounded-md border border-[var(--border)]">
      <h4 data-ltm-band className="flex flex-wrap items-center gap-x-1.5 px-3.5 py-1.5 font-semibold">
        {title}
      </h4>
      {flush ? children : <div className="space-y-2 px-3.5 py-2.5">{children}</div>}
    </section>
  );
}

/** Writes to the clipboard, through a hidden text field where the browser refuses the clipboard API. */
async function copyToClipboard(value: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the legacy mobile-safe copy path.
  }
  const active = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "-9999px";
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  }
}

export type ActivityProblemState = {
  hidden: boolean;
  /** Whether this run's import is being tried again, and whether any run's is: one retry runs at a time. */
  retrying: boolean;
  retryBusy: boolean;
};

type ActivityDetailProps = Pick<
  LongTermMemoryDestinationProps,
  "onOpenMemory" | "onOpenReview" | "onOpenRecallSettings" | "onOpenExtractionSettings" | "onOpenSources"
> & {
  operation: DebugOperation;
  notes: ReadonlyMap<string, LtmNote>;
  noteTitles: ReadonlyMap<string, string>;
  chatLabel: (chatId: string) => string;
  /** Undefined while unknown, so Open Review is offered only for a draft that is known to wait. */
  review: LtmDraftReviewResponse | undefined;
  highlightedMemoryId: string | null;
  problem: ActivityProblemState;
  onHiddenChange: (hidden: boolean) => void;
  onRetry: (chatId: string) => void;
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
  onNewer?: () => void;
  onOlder?: () => void;
};

/** The open run: what it did, then its problems, memories and steps; settings and raw records sit behind Details. */
export function ActivityDetail({
  operation,
  notes,
  noteTitles,
  chatLabel,
  review,
  highlightedMemoryId,
  problem,
  onHiddenChange,
  onRetry,
  detailsOpen,
  onDetailsOpenChange,
  onNewer,
  onOlder,
  onOpenMemory,
  onOpenReview,
  onOpenRecallSettings,
  onOpenExtractionSettings,
  onOpenSources,
}: ActivityDetailProps) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const [copied, setCopied] = useState<{ operationId: string; kind: "json" | "text" } | null>(null);
  const isCopied = (kind: "json" | "text") => copied?.operationId === operation.operationId && copied.kind === kind;
  const copy = async (kind: "json" | "text", value: string) => {
    if (!(await copyToClipboard(value))) {
      toast.error(
        localizeUi(
          kind === "json"
            ? "ui.longTermMemory.activityview.couldNotCopyTechnicalDetails"
            : "ui.longTermMemory.activityview.couldNotCopyText",
        ),
      );
      return;
    }
    const mark = { operationId: operation.operationId, kind };
    setCopied(mark);
    window.setTimeout(() => setCopied((current) => (current === mark ? null : current)), 2_000);
  };

  const { events } = operation;
  const firstEvent = events[0];
  const lastEvent = events.at(-1)!;
  const status = operationStatus(operation, localizeUi);
  const isFixed = status.status === "fixed";
  const type = operationType(operation);
  const title = operationTitle(operation, noteTitles, localizeUi, locale);
  const subject = operationSubject(operation, noteTitles, chatLabel, localizeUi);
  const problems = problemMessages(operation, noteTitles, localizeUi, locale);
  const separator = localizeUi("ui.longTermMemory.activityview.metaSeparator");
  const notRecorded = localizeUi("ui.longTermMemory.activityview.notRecorded");
  const number = (value: unknown) => recordedCount(value)?.toLocaleString(locale) ?? notRecorded;
  const relevance = (value: unknown) => {
    const score = recordedCount(value);
    return score === null ? notRecorded : percent(score, localizeUi);
  };
  // A memory still waiting in Review has no saved title, only the one its suggestion proposes.
  const suggestedTitle = (noteId: string) => {
    for (const source of review?.sources ?? [])
      for (const { draft } of source.drafts)
        for (const mutation of draft.mutations)
          if (mutation.kind === "create_note" && mutation.note.id === noteId && mutation.note.title?.trim())
            return mutation.note.title;
    return undefined;
  };
  const memoryTitle = (noteId: string) => noteTitles.get(noteId) ?? suggestedTitle(noteId) ?? humanizeLabel(noteId);
  const memoryButton = (noteId: string) =>
    noteTitles.has(noteId) && onOpenMemory ? (
      <button
        type="button"
        data-ltm-recalled-note={noteId}
        title={localizeUi("ui.longTermMemory.activityview.openInMemories")}
        className="min-w-0 text-left font-semibold"
        onClick={() => onOpenMemory(noteId)}
      >
        {noteTitles.get(noteId)}
      </button>
    ) : (
      <span className="font-semibold">{memoryTitle(noteId)}</span>
    );

  const recallEvent = events.find((event) => event.action === "recall_explanation");
  const recallWorkflow = recordDetails(recallEvent?.details);
  const compiled = events.filter((event) => event.action === "evidence_units_compiled");
  const deferred = events.filter((event) => event.action === "draft_deferred");
  const applied = events.filter((event) => event.action === "mutations_selected");
  const chatId = operationChatId(operation);
  // Retry goes away once it worked, and would leave the keyboard nowhere.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const retriedIdRef = useRef<string | null>(null);
  useEffect(() => {
    const lostFocus = !document.activeElement || document.activeElement === document.body;
    if (isFixed && lostFocus && retriedIdRef.current === operation.operationId)
      titleRef.current?.focus({ preventScroll: true });
    retriedIdRef.current = problem.retrying ? operation.operationId : null;
  }, [isFixed, operation.operationId, problem.retrying]);
  const answeredMessageId = typeof recallWorkflow?.queryMessageId === "string" ? recallWorkflow.queryMessageId : null;

  const hasPendingDraft = (event: LtmDebugEvent) => {
    const draftId = events.find((item) => item.draftId && item.sourceNoteId === event.sourceNoteId)?.draftId;
    return Boolean(
      review?.sources.some(
        (source) =>
          source.sourceNoteId === event.sourceNoteId &&
          source.drafts.some(
            (item) =>
              item.draft.status === "pending" &&
              item.freshness !== "not_pending" &&
              (!draftId || item.draft.id === draftId),
          ),
      ),
    );
  };
  const reviewButton = (event: LtmDebugEvent) => (
    <Button onClick={() => onOpenReview?.(event.sourceNoteId)}>
      {localizeUi("ui.longTermMemory.longtermmemorydetail.openReviewQueue")}
    </Button>
  );

  // One next step per run, the one that can settle it; the text of each problem says the rest.
  const nextStep = ((): { note?: string; button: ReactNode; opensReview?: boolean } | null => {
    if (!problems.length || isFixed) return null;
    const failedImport = events.some((event) => event.action === "auto_import" && event.status === "error");
    if (failedImport && chatId && !needsExtractionConnection(operation))
      return {
        button: (
          <RetryButton
            busy={problem.retrying}
            aria-disabled={problem.retryBusy || undefined}
            onClick={() => (problem.retryBusy ? undefined : onRetry(chatId))}
          >
            {problem.retrying ? localizeUi("ui.longTermMemory.activityview.retrying") : null}
          </RetryButton>
        ),
      };
    const outOfRoom = events.some(
      (event) =>
        isTruncatedResponse(event, events) ||
        event.details?.reason === "output_budget_below_viability_floor" ||
        event.details?.reason === "prompt_trim_required",
    );
    if ((outOfRoom || needsExtractionConnection(operation)) && onOpenExtractionSettings)
      return {
        button: (
          <Button onClick={() => onOpenExtractionSettings()}>
            {localizeUi("ui.longTermMemory.activityview.openExtractionSettings")}
          </Button>
        ),
      };
    if (deferred.length === 1 && onOpenReview && hasPendingDraft(deferred[0])) {
      const waiting = recordedCount(deferred[0].counts?.mutations);
      return {
        note: waiting
          ? counted(
              localizeUi,
              locale,
              waiting,
              "ui.longTermMemory.activityview.changesWaitOne",
              "ui.longTermMemory.activityview.changesWait",
            )
          : undefined,
        button: reviewButton(deferred[0]),
        opensReview: true,
      };
    }
    if (type === "extraction" && (status.status === "error" || status.status === "incomplete") && onOpenSources)
      return {
        button: (
          <Button
            onClick={() => void onOpenSources(undefined, events.find((event) => event.sourceNoteId)?.sourceNoteId)}
          >
            {localizeUi("ui.longTermMemory.activityview.openSources")}
          </Button>
        ),
      };
    return null;
  })();

  const problemBox = problems.length ? (
    <StatusSurface
      tone={isFixed ? "neutral" : "warning"}
      role="group"
      aria-live="off"
      aria-label={localizeUi("ui.longTermMemory.activityview.problem")}
      data-ltm-activity-warnings
      style={{ alignItems: "flex-start", padding: "0.75rem" }}
    >
      <div className="min-w-0 space-y-2">
        <ul className="space-y-2">
          {problems.map((item, index) => (
            <li key={index}>
              <p>{item.message}</p>
              {/* Neighbours with the same advice say it once, after the last of them. */}
              {isFixed || problems[index + 1]?.guidance === item.guidance ? null : (
                <p className="mt-1">
                  <strong>{localizeUi("ui.longTermMemory.activityview.whatToTry")}: </strong>
                  {localizeUi(item.guidance)}
                </p>
              )}
            </li>
          ))}
        </ul>
        {isFixed ? (
          <p>
            <strong>{localizeUi("ui.longTermMemory.activityview.fixedLater")}. </strong>
            {localizeUi("ui.longTermMemory.activityview.fixedLaterHint")}
          </p>
        ) : (
          <>
            {nextStep?.note ? <p>{nextStep.note}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              {nextStep?.button}
              <button
                type="button"
                data-ltm-activity-hide
                className={`inline-flex items-center ${nextStep ? "px-2" : "pr-2"} font-semibold text-[var(--primary)]`}
                style={{ minHeight: controlHeight }}
                onClick={() => onHiddenChange(!problem.hidden)}
              >
                {localizeUi(
                  problem.hidden
                    ? "ui.longTermMemory.activityview.showInProblems"
                    : "ui.longTermMemory.activityview.hideFromProblems",
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </StatusSurface>
  ) : null;

  const steps = (
    <>
      <ol className="space-y-2">
        {visibleSteps(events).map((event) => {
          // Only a whole run can go stale: a completed run's start step must not read as unfinished.
          const eventStatus = deriveOperationStatus([event], { run: events });
          const step = stepText(event, localizeUi, locale);
          // A step with its own sentence keeps the log's message only when it reports a problem. The start step's
          // message says no more than its label.
          const description =
            eventNeedsAttention(event, events) || (!step && event.action !== "extract_source_note")
              ? describeEvent(event, events, noteTitles, localizeUi)
              : "";
          const offsetMs = Date.parse(event.ts) - Date.parse(firstEvent.ts);
          // A run over several sources repeats its steps once per source.
          const source =
            event.action === "evidence_units_compiled" && compiled.length > 1 && event.sourceNoteId
              ? memoryTitle(event.sourceNoteId)
              : "";
          const notes = [
            step?.note,
            source,
            description,
            event.durationMs != null && !step?.hasDuration
              ? localizeUi("ui.longTermMemory.activityview.tookDuration", {
                  duration: formatDuration(event.durationMs, locale, localizeUi),
                })
              : "",
          ].filter(Boolean);
          return (
            <li
              key={event.id}
              className="grid gap-x-3"
              style={{ gridTemplateColumns: "4rem minmax(0, 1fr) auto", rowGap: "0.125rem" }}
            >
              <time
                dateTime={event.ts}
                title={formatTimestamp(event.ts, locale)}
                className="text-[0.6875rem] tabular-nums text-[var(--muted-foreground)]"
              >
                {offsetMs > 0
                  ? localizeUi("ui.longTermMemory.activityview.stepOffset", {
                      duration: formatDuration(offsetMs, locale, localizeUi),
                    })
                  : formatClock(event.ts, locale, "medium")}
              </time>
              <span className="min-w-0">{step?.text ?? actionLabel(event.action, localizeUi)}</span>
              <span data-ltm-debug-step-status={eventStatus} className="text-[var(--muted-foreground)]">
                {localizeUi(timelineStatusLabelKeys[eventStatus])}
              </span>
              {notes.map((note, index) => (
                <p key={index} className="text-[var(--muted-foreground)]" style={{ gridColumn: "2 / -1" }}>
                  {note}
                </p>
              ))}
            </li>
          );
        })}
      </ol>
      {recallWorkflow ? (
        <p className="mt-2 text-[var(--muted-foreground)]">
          {localizeUi("ui.longTermMemory.activityview.sectionCounts", {
            counts: (
              [
                [recallWorkflow.indexedChunks, "ui.longTermMemory.activityview.resultIndexed"],
                [recallWorkflow.eligibleChunks, "ui.longTermMemory.activityview.resultUsable"],
                [recallEvent?.counts?.selected, "ui.longTermMemory.activityview.resultAdded"],
              ] as const
            )
              .filter(([value]) => recordedCount(value) !== null)
              .map(([value, label]) =>
                localizeUi("ui.longTermMemory.activityview.countWithLabel", {
                  count: number(value),
                  label: localizeUi(label),
                }),
              )
              .join(localizeUi("ui.longTermMemory.activityview.listSeparator")),
          })}
        </p>
      ) : null}
    </>
  );

  const facts: [term: string, value: string][] = [
    [localizeUi("ui.longTermMemory.activityview.result"), status.label],
    [localizeUi("ui.longTermMemory.activityview.type"), actionLabel(firstEvent.action, localizeUi)],
  ];
  const addFact = (term: string, value: string | undefined | null) => {
    if (value) facts.push([localizeUi(term), value]);
  };
  addFact(
    "ui.longTermMemory.activityview.detailAgent",
    events.find((event) => event.action.startsWith("package_"))?.source,
  );
  if (type !== "recall") addFact("ui.longTermMemory.activityview.detailSource", subject);
  addFact("ui.longTermMemory.activityview.detailModel", events.find((event) => event.model)?.model);
  addFact("ui.longTermMemory.activityview.detailProvider", events.find((event) => event.provider)?.provider);
  if (lastEvent.durationMs != null)
    addFact("ui.longTermMemory.activityview.detailDuration", formatDuration(lastEvent.durationMs, locale, localizeUi));
  // Recall counts read under Recall settings used and beside the memories.
  facts.push(
    ...countRows(
      events.filter((event) => event !== recallEvent),
      localizeUi,
      locale,
    ),
  );
  addFact("ui.longTermMemory.activityview.detailChanges", changeKinds(compiled, localizeUi, locale));

  const factList = (rows: readonly (readonly [string, string])[]) =>
    rows.map(([term, value]) => (
      <Fragment key={term}>
        <dt className="text-[var(--muted-foreground)]">{term}</dt>
        <dd className="min-w-0" style={{ textAlign: "right" }}>
          {value}
        </dd>
      </Fragment>
    ));

  const details = detailsOpen ? (
    <section
      id="ltm-activity-details"
      data-ltm-debug-facts
      data-ltm-box
      aria-labelledby="ltm-activity-details-title"
      className="min-w-0 rounded-md border border-[var(--border)]"
    >
      <h3 id="ltm-activity-details-title" data-ltm-band className="flex items-center px-3.5 font-semibold">
        {localizeUi("ui.longTermMemory.activityview.paneDetails")}
      </h3>
      <dl data-ltm-debug-facts-grid className="grid gap-x-4 gap-y-1.5 px-3.5 py-2.5">
        {factList(facts)}
      </dl>
      {recallWorkflow ? (
        <>
          <section className="px-3.5 py-2.5">
            <h4 className="mb-2 font-semibold">{localizeUi("ui.longTermMemory.activityview.whatHappened")}</h4>
            {steps}
          </section>
          <section className="px-3.5 py-2.5">
            <h4 className="mb-2 font-semibold">{localizeUi("ui.longTermMemory.activityview.recallSettingsUsed")}</h4>
            <dl data-ltm-debug-settings-grid className="grid gap-x-4 gap-y-1.5">
              {factList(recallSettingRows(recallWorkflow, recallEvent, localizeUi, locale, number, relevance))}
            </dl>
            <p className="mt-2 text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.activityview.rejectedCandidatesUpTo", {
                limit: number(recallWorkflow.rejectedLimit ?? 20),
              })}
            </p>
          </section>
        </>
      ) : null}
      <div className="space-y-2 px-3.5 py-2.5">
        {/* The only way to the raw records, identifiers and the model's reply excerpt included. */}
        <Button
          aria-label={localizeUi("ui.longTermMemory.activityview.copyJsonForOperation", { value1: title })}
          onClick={() => void copy("json", JSON.stringify(events, null, 2))}
        >
          {isCopied("json") ? (
            <Check aria-hidden="true" size="0.875rem" />
          ) : (
            <Copy aria-hidden="true" size="0.875rem" />
          )}
          {localizeUi(
            isCopied("json") ? "ui.longTermMemory.activityview.copied" : "ui.longTermMemory.activityview.copyJson",
          )}
        </Button>
        <p className="text-[var(--muted-foreground)]">
          {counted(
            localizeUi,
            locale,
            events.length,
            "ui.longTermMemory.activityview.copyJsonNoteOne",
            "ui.longTermMemory.activityview.copyJsonNote",
          )}
          {events.some((event) => typeof event.details?.responseSnippet === "string")
            ? ` ${localizeUi("ui.longTermMemory.activityview.copyJsonNoteExcerpt")}`
            : ""}
          {events.some((event) => event.details?.sentText !== undefined)
            ? ` ${localizeUi("ui.longTermMemory.activityview.copyJsonNoteSentText")}`
            : ""}
        </p>
      </div>
    </section>
  ) : null;

  const memoryText = (row: Record<string, unknown>) =>
    notes.get(String(row.noteId))?.sections[String(row.sectionKey)]?.text;

  // Shown only where the rows stand in columns.
  const recallColumns = (
    <div aria-hidden="true" data-ltm-recall-columns className="text-[var(--muted-foreground)]">
      <span>{localizeUi("ui.longTermMemory.activityview.memory")}</span>
      <span>{localizeUi("ui.longTermMemory.activityview.relevance")}</span>
      <span>{localizeUi("ui.longTermMemory.activityview.why")}</span>
    </div>
  );

  type RecallMemory = ReturnType<typeof recallMemories>[number];

  // A memory with one part names it only in Details; with more, each part stands under the memory with its own name.
  const recallPart = ({ row, added }: RecallMemory["parts"][number], memory: RecallMemory) => {
    const named = memory.parts.length > 1;
    const sectionKey = typeof row.sectionKey === "string" ? row.sectionKey : "";
    const section = sectionKey
      ? humanizeLabel(sectionKey)
      : localizeUi("ui.longTermMemory.activityview.sectionKeyFallback");
    const text = memoryText(row);
    const rank = recordedCount(row.fusedRank);
    const facts = [
      named ? "" : section,
      rank === null ? "" : localizeUi("ui.longTermMemory.activityview.fusedRank", { rank: number(rank) }),
    ].filter(Boolean);
    return (
      <>
        {named ? <p data-ltm-recall-title>{section}</p> : null}
        {text ? (
          <p data-ltm-recall-text className="truncate text-[var(--muted-foreground)]">
            {readableSectionText(text).trim()}
          </p>
        ) : null}
        <p data-ltm-recall-score className="tabular-nums">
          <span className="sr-only">{localizeUi("ui.longTermMemory.activityview.relevance")} </span>
          {relevance(row.score)}
        </p>
        <div data-ltm-recall-why>
          <p>
            {memory.added && !added ? `${localizeUi("ui.longTermMemory.activityview.notAdded")}${separator}` : ""}
            {added
              ? addedReason(row.lanes, localizeUi)
              : rejectedReason(String(row.rejectionReason ?? "rejected"), recallWorkflow, localizeUi, locale)}
          </p>
          {detailsOpen && facts.length ? (
            <p className="text-[var(--muted-foreground)]">{facts.join(separator)}</p>
          ) : null}
        </div>
      </>
    );
  };

  const recallRows = (memories: RecallMemory[]) => (
    <ul>
      {memories.map((memory, index) => (
        <li
          key={memory.noteId || index}
          data-ltm-recall-row={memory.added ? "added" : "not-added"}
          data-highlighted={memory.noteId === highlightedMemoryId || undefined}
        >
          <div data-ltm-recall-title className="min-w-0">
            {memory.noteId ? memoryButton(memory.noteId) : localizeUi("ui.longTermMemory.activityview.unknownMemory")}
          </div>
          {memory.parts.length > 1 ? (
            <ul data-ltm-recall-parts>
              {memory.parts.map((part, partIndex) => (
                <li key={partIndex} data-ltm-recall-part={part.added ? "added" : "not-added"}>
                  {recallPart(part, memory)}
                </li>
              ))}
            </ul>
          ) : (
            recallPart(memory.parts[0]!, memory)
          )}
        </li>
      ))}
    </ul>
  );

  const renderRecall = () => {
    if (!recallWorkflow || !recallEvent) return null;
    const selected = recordRows(recallWorkflow.selected);
    const rejected = recordRows(recallWorkflow.rejected);
    const memories = recallMemories(selected, rejected);
    const added = memories.filter((memory) => memory.added);
    const notAdded = memories.filter((memory) => !memory.added);
    // The same counts as the title, which also cover the memories a shortened log does not list.
    const memoryCounts = recallMemoryCounts(recallEvent);
    // `selected` recorded as an empty array, or a recorded count of zero, means nothing was added; a
    // malformed `selected` with no count is not evidence either way.
    const nothingAdded = Array.isArray(recallWorkflow.selected)
      ? recallWorkflow.selected.length === 0
      : recordedCount(recallEvent.counts?.selected) === 0;
    // Rests on the logged sample of rejected rows; Details says how many the log keeps.
    const allBelowMinimum =
      recordedCount(recallWorkflow.scoreThreshold) !== null &&
      rejected.length > 0 &&
      rejected.every((row) => row.rejectionReason === "score_threshold");
    const noneFit =
      rejected.length > 0 &&
      rejected.every((row) => row.rejectionReason === "budget" || row.rejectionReason === "prompt_budget");
    const usedTokens = recordedCount(recallEvent.counts?.usedTokens);
    const maxTokens = recordedCount(recallWorkflow.maxTokens);
    const sentText = Array.isArray(recallWorkflow.sentText)
      ? recallWorkflow.sentText.filter((piece): piece is string => typeof piece === "string").join("")
      : "";
    const usedOf = (one: string, other: string, withLimit: string) =>
      usedTokens === null
        ? ""
        : maxTokens === null
          ? counted(localizeUi, locale, usedTokens, one, other)
          : localizeUi(withLimit, { used: number(usedTokens), limit: number(maxTokens) });
    return (
      <>
        {nothingAdded ? (
          <StatusSurface
            role="group"
            aria-live="off"
            aria-label={title}
            data-ltm-debug-nothing-added
            style={{
              borderColor: "var(--marinara-editor-border-strong)",
              color: "var(--marinara-editor-text)",
              padding: "0.75rem",
            }}
          >
            {/* StatusSurface is a flex row; one child keeps the paragraphs stacked. */}
            <div className="space-y-2">
              <p>
                {recallWorkflow.skipReason === "unrelated_to_latest_messages"
                  ? localizeUi("ui.longTermMemory.activityview.recallNothingRelated")
                  : allBelowMinimum
                    ? localizeUi("ui.longTermMemory.activityview.recallNothingBelowMinimum", {
                        threshold: relevance(recallWorkflow.scoreThreshold),
                      })
                    : localizeUi(
                        noneFit
                          ? "ui.longTermMemory.activityview.recallNothingFit"
                          : "ui.longTermMemory.activityview.recallNothingAdded",
                      )}
              </p>
              <p>
                <strong>{localizeUi("ui.longTermMemory.activityview.whatToTry")}: </strong>
                {localizeUi(
                  noneFit
                    ? "ui.longTermMemory.activityview.tryRaiseBudget"
                    : "ui.longTermMemory.activityview.tryRecallNothingAdded",
                )}
              </p>
              {onOpenRecallSettings ? (
                <Button onClick={() => onOpenRecallSettings()}>
                  {localizeUi("ui.longTermMemory.activityview.openRecallSettings")}
                </Button>
              ) : null}
            </div>
          </StatusSurface>
        ) : null}
        {selected.length || rejected.length ? (
          <div data-ltm-recall-table>
            {added.length ? (
              <RunBox
                flush
                title={
                  <>
                    {localizeUi("ui.longTermMemory.activityview.addedToReply")} (
                    {number(memoryCounts.selected ?? added.length)}){" "}
                    <span className="text-xs font-normal text-[var(--muted-foreground)]">
                      {usedOf(
                        "ui.longTermMemory.activityview.tokenCountOne",
                        "ui.longTermMemory.activityview.tokenCount",
                        "ui.longTermMemory.activityview.tokensOfLimit",
                      )}
                    </span>
                  </>
                }
              >
                {recallColumns}
                {recallRows(added)}
              </RunBox>
            ) : null}
            {notAdded.length ? (
              <RunBox
                flush
                title={
                  <>
                    {localizeUi("ui.longTermMemory.activityview.notAdded")} (
                    {number(memoryCounts.rejected ?? notAdded.length)}){" "}
                    {recordedCount(recallWorkflow.scoreThreshold) === null ? null : (
                      <span className="text-xs font-normal text-[var(--muted-foreground)]">
                        {localizeUi("ui.longTermMemory.activityview.minimumRelevanceIs", {
                          threshold: relevance(recallWorkflow.scoreThreshold),
                        })}
                      </span>
                    )}
                  </>
                }
              >
                {recallColumns}
                {recallRows(notAdded)}
              </RunBox>
            ) : null}
            {[...selected, ...rejected].some(memoryText) ? (
              <p data-ltm-recall-text-note className="text-[var(--muted-foreground)]">
                {localizeUi("ui.longTermMemory.activityview.memoryTextIsCurrent")}
              </p>
            ) : null}
          </div>
        ) : null}
        {nothingAdded ? null : (
          <details
            key={operation.operationId}
            data-ltm-activity-sent
            data-ltm-box
            className="overflow-hidden rounded-md border border-[var(--border)]"
          >
            <summary data-ltm-tab-focus data-ltm-band className="flex items-center gap-2 px-3.5 font-semibold">
              <ChevronRight aria-hidden="true" size="0.875rem" className="shrink-0" />
              {localizeUi("ui.longTermMemory.activityview.sentText")}
            </summary>
            {sentText ? (
              <div className="space-y-2 px-3.5 py-2.5">
                <pre
                  data-ltm-activity-sent-text
                  tabIndex={0}
                  aria-label={localizeUi("ui.longTermMemory.activityview.sentText")}
                  className="mari-editor-panel mari-editor-panel--soft whitespace-pre-wrap p-3"
                >
                  {sentText}
                </pre>
                {recallWorkflow.sentTextCut === true ? (
                  <p>{localizeUi("ui.longTermMemory.activityview.sentTextCut")}</p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 text-[var(--muted-foreground)]">
                    {usedOf(
                      "ui.longTermMemory.activityview.sentTokensOne",
                      "ui.longTermMemory.activityview.sentTokens",
                      "ui.longTermMemory.activityview.sentTokensOfLimit",
                    )}
                  </p>
                  <Button onClick={() => void copy("text", sentText)}>
                    {isCopied("text") ? (
                      <Check aria-hidden="true" size="0.875rem" />
                    ) : (
                      <Copy aria-hidden="true" size="0.875rem" />
                    )}
                    {localizeUi(
                      isCopied("text")
                        ? "ui.longTermMemory.activityview.copied"
                        : "ui.longTermMemory.activityview.copyText",
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="px-3.5 py-2.5 text-[var(--muted-foreground)]">
                {localizeUi(
                  recallWorkflow.sentTextRemoved === true
                    ? "ui.longTermMemory.activityview.sentTextRemoved"
                    : "ui.longTermMemory.activityview.sentTextNotKept",
                )}
              </p>
            )}
          </details>
        )}
      </>
    );
  };

  const notKeptUnits = (event: LtmDebugEvent) =>
    recordedCount(recordDetails(event.details?.extractionOutcome)?.droppedUnits) ??
    recordedCount(event.counts?.droppedUnits);

  const renderDroppedCandidates = (event: LtmDebugEvent) => {
    const outcome = recordDetails(event.details?.extractionOutcome);
    const dropped = recordRows(outcome?.droppedCandidates);
    const groups = new Map<string, typeof dropped>();
    for (const candidate of dropped) {
      const reason = typeof candidate.reason === "string" ? candidate.reason : "other";
      groups.set(reason, [...(groups.get(reason) ?? []), candidate]);
    }
    const droppedUnits = notKeptUnits(event);
    const remaining = droppedUnits === null ? null : Math.max(0, droppedUnits - dropped.length);
    const offersReview = !nextStep?.opensReview && onOpenReview && hasPendingDraft(event);
    const textRemoved = event.details?.textRemoved === true;
    // Everything was kept: the title says so.
    if (droppedUnits === 0 && !dropped.length && !offersReview) return null;
    return (
      <div key={event.id} className="space-y-2">
        {deferred.length > 1 && event.sourceNoteId ? (
          <p className="font-medium">{memoryTitle(event.sourceNoteId)}</p>
        ) : null}
        {deferred.length > 1 || droppedUnits === null ? (
          <p>
            {droppedUnits === null
              ? notRecorded
              : localizeUi("ui.longTermMemory.activityview.notKeptCount", { count: number(droppedUnits) })}
          </p>
        ) : null}
        {[...groups].map(([dropReason, candidates]) => {
          const reason = dropReason as LtmExtractionDropReason;
          const heading = rejectionReasonLabels[reason] ?? "ui.longTermMemory.reviewqueue.rejectionReasonOther";
          // The log's own message is raw validator text, which stays in the copied JSON.
          const lines = candidates
            .map((candidate) => {
              const validatorCode = typeof candidate.validatorCode === "string" ? candidate.validatorCode : undefined;
              const key = rejectionReasonKey({ reason, validatorCode });
              return {
                why: key === heading ? "" : localizeUi(key),
                snippet: typeof candidate.snippet === "string" ? candidate.snippet.trim() : "",
              };
            })
            .filter((line) => line.why || line.snippet);
          return (
            <div key={reason} data-ltm-debug-drop-reason={reason}>
              <h5>
                {localizeUi(heading)} ({number(candidates.length)})
              </h5>
              {textRemoved || !lines.length ? null : (
                <ul className="space-y-1 text-[var(--muted-foreground)]">
                  {lines.map((line, index) => (
                    <li key={index}>
                      {line.why ? <p>{line.why}</p> : null}
                      {line.snippet ? <blockquote>“{line.snippet}”</blockquote> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {textRemoved && dropped.length ? (
          <p className="text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.activityview.notKeptTextRemoved")}
          </p>
        ) : null}
        {remaining ? <p>{localizeUi("ui.longTermMemory.activityview.andMore", { count: number(remaining) })}</p> : null}
        {remaining !== 0 ||
        !Array.isArray(outcome?.droppedCandidates) ||
        outcome?.droppedCandidateDetailsTruncated === true ? (
          <p className="text-[var(--muted-foreground)]">{localizeUi("ui.longTermMemory.activityview.samplesOnly")}</p>
        ) : null}
        {offersReview ? reviewButton(event) : null}
      </div>
    );
  };

  const renderOther = () => {
    const notKept = deferred.map(renderDroppedCandidates).filter(Boolean);
    const onlyNotKept = deferred.length === 1 ? notKeptUnits(deferred[0]!) : null;
    const candidates = compiled.map((event) => [event.counts?.units, event.counts?.totalCandidates]);
    const missingReasons =
      !deferred.length && candidates.some(([kept, found]) => recordedCount(found) === null || kept !== found);
    // A failed apply saved an unknown share, so its skipped count is not a result.
    const skipped = applied.map((event) =>
      applyFailedFor(operation, event) ? undefined : appliedChangeCounts(event)?.skipped,
    );
    const targets = new Set(
      compiled.flatMap((event) =>
        Array.isArray(event.details?.targetNoteIds)
          ? event.details.targetNoteIds.filter((id): id is string => typeof id === "string")
          : [],
      ),
    );
    return (
      <>
        {notKept.length || missingReasons ? (
          <RunBox
            title={`${localizeUi("ui.longTermMemory.activityview.notKept")}${onlyNotKept === null ? "" : ` (${number(onlyNotKept)})`}`}
          >
            {notKept.length ? notKept : <p>{notRecorded}</p>}
          </RunBox>
        ) : null}
        {targets.size ? (
          <RunBox flush title={localizeUi("ui.longTermMemory.activityview.memoriesInRun")}>
            <ul data-ltm-activity-memories>
              {[...targets].map((noteId) => (
                <li key={noteId} data-highlighted={noteId === highlightedMemoryId || undefined}>
                  {memoryButton(noteId)}
                </li>
              ))}
            </ul>
          </RunBox>
        ) : null}
        {skipped.some((count) => count !== 0) ? (
          <RunBox title={localizeUi("ui.longTermMemory.activityview.notSaved")}>
            {skipped.map((count, index) =>
              count === 0 ? null : (
                <p key={index}>
                  {count === undefined
                    ? notRecorded
                    : counted(
                        localizeUi,
                        locale,
                        count,
                        "ui.longTermMemory.activityview.skippedChangesOne",
                        "ui.longTermMemory.activityview.skippedChanges",
                      )}
                </p>
              ),
            )}
          </RunBox>
        ) : null}
        <RunBox title={localizeUi("ui.longTermMemory.activityview.whatHappened")}>{steps}</RunBox>
      </>
    );
  };

  return (
    <article
      data-ltm-debug-details
      data-details-open={detailsOpen}
      aria-labelledby="ltm-activity-run-title"
      className="min-w-0 text-xs [overflow-wrap:anywhere]"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1" style={{ flex: "1 1 11rem" }}>
          <h3 ref={titleRef} id="ltm-activity-run-title" tabIndex={-1} className="text-base font-semibold">
            {title}
          </h3>
          <p className="text-[var(--muted-foreground)]">
            {subject ? <span data-ltm-debug-recall-source={subject}>{`${subject}${separator}`}</span> : null}
            <time dateTime={lastEvent.ts} title={formatTimestamp(lastEvent.ts, locale)}>
              {whenLabel(lastEvent.ts, localizeUi, locale)}
            </time>
            {`${localizeUi("ui.longTermMemory.activityview.listSeparator")}${formatAge(lastEvent.ts, locale, Date.now())}`}
          </p>
          {status.status === "ok" ? null : (
            <p>
              <Chip
                data-ltm-debug-detail-status={status.status}
                tone={
                  status.status === "error"
                    ? "danger"
                    : status.status === "started" || status.status === "skipped" || isFixed
                      ? "neutral"
                      : "warning"
                }
              >
                {status.label}
              </Chip>
            </p>
          )}
          {onOpenRecallSettings && chatId && answeredMessageId ? (
            <button
              type="button"
              data-ltm-activity-try-again
              className="inline-flex min-h-11 items-center text-left font-semibold text-[var(--primary)] underline underline-offset-2"
              onClick={() =>
                onOpenRecallSettings({ chatId, messageId: answeredMessageId, operationId: operation.operationId })
              }
            >
              {localizeUi("ui.longTermMemory.activityview.tryAgain")}
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <IconButton
            icon={ChevronUp}
            label={localizeUi("ui.longTermMemory.activityview.newerEvent")}
            aria-disabled={!onNewer}
            onClick={() => onNewer?.()}
          />
          <IconButton
            icon={ChevronDown}
            label={localizeUi("ui.longTermMemory.activityview.olderEvent")}
            aria-disabled={!onOlder}
            onClick={() => onOlder?.()}
          />
          <Button
            data-ltm-activity-details-toggle
            aria-expanded={detailsOpen}
            aria-controls={detailsOpen ? "ltm-activity-details" : undefined}
            style={pressedButtonStyle(detailsOpen)}
            onClick={() => onDetailsOpenChange(!detailsOpen)}
          >
            <PanelRight aria-hidden="true" size="1rem" />
            {localizeUi("ui.longTermMemory.activityview.paneDetails")}
          </Button>
        </div>
      </header>
      {details}
      <div data-ltm-activity-body className="min-w-0">
        {problemBox}
        {recallWorkflow ? renderRecall() : renderOther()}
      </div>
      <span className="sr-only" role="status">
        {isCopied("json") || isCopied("text") ? localizeUi("ui.longTermMemory.activityview.copied") : ""}
      </span>
    </article>
  );
}

const meaningMatchLabelKeys: Record<string, string> = {
  disabled: "ui.longTermMemory.activityview.meaningOff",
  unavailable: "ui.longTermMemory.activityview.meaningUnavailable",
  incompatible: "ui.longTermMemory.activityview.meaningIncompatible",
  no_matches: "ui.longTermMemory.activityview.meaningNoMatches",
  contributed: "ui.longTermMemory.activityview.meaningUsed",
};

const indexLabelKeys: Record<string, string> = {
  loaded: "ui.longTermMemory.activityview.indexLoaded",
  preloaded: "ui.longTermMemory.activityview.indexLoaded",
  upgraded: "ui.longTermMemory.activityview.indexUpgraded",
  rebuilt: "ui.longTermMemory.activityview.indexRebuilt",
};

/** The memory budget, tokens used and match strictness always show; the rest only when the run recorded them. */
function recallSettingRows(
  recallWorkflow: Record<string, unknown>,
  recallEvent: LtmDebugEvent | undefined,
  localizeUi: ReturnType<typeof useLtmTranslation>["t"],
  locale: string,
  number: (value: unknown) => string,
  relevance: (value: unknown) => string,
) {
  const rows: [string, string][] = [
    [localizeUi("ui.longTermMemory.activityview.settingTokenLimit"), number(recallWorkflow.maxTokens)],
    [localizeUi("ui.longTermMemory.activityview.settingTokensUsed"), number(recallEvent?.counts?.usedTokens)],
    [localizeUi("ui.longTermMemory.activityview.settingMinimumRelevance"), relevance(recallWorkflow.scoreThreshold)],
  ];
  // Chat recall has no limit on the number of memories; only a run that was given one records it.
  if (recordedCount(recallWorkflow.maxChunks) !== null)
    rows.unshift([localizeUi("ui.longTermMemory.activityview.settingMemoryLimit"), number(recallWorkflow.maxChunks)]);
  if (typeof recallWorkflow.contextMessagesUsed === "number")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingMessagesRead"),
      number(recallWorkflow.contextMessagesUsed),
    ]);
  if (typeof recallWorkflow.semanticOutcome === "string")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingSemanticMatching"),
      localizedLabel(recallWorkflow.semanticOutcome, localizeUi, meaningMatchLabelKeys),
    ]);
  if (typeof recallWorkflow.mode === "string")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingRecallMode"),
      localizedLabel(recallWorkflow.mode, localizeUi, labelKeys.mode),
    ]);
  if (typeof recallWorkflow.includeResolved === "boolean")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingResolvedMemories"),
      localizeUi(
        recallWorkflow.includeResolved
          ? "ui.longTermMemory.activityview.valueEligible"
          : "ui.longTermMemory.activityview.valueExcluded",
      ),
    ]);
  if (typeof recallWorkflow.exclusiveCharacterTargeting === "boolean")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingCharacterTargeting"),
      localizeUi(
        recallWorkflow.exclusiveCharacterTargeting
          ? "ui.longTermMemory.activityview.valueRespondingCharacter"
          : "ui.longTermMemory.activityview.valueWholeChat",
      ),
    ]);
  if (typeof recallWorkflow.indexLoadOutcome === "string")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingIndex"),
      localizedLabel(recallWorkflow.indexLoadOutcome, localizeUi, indexLabelKeys),
    ]);
  if (typeof recallWorkflow.indexGeneratedAt === "string")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingIndexBuilt"),
      `${dayLabel(recallWorkflow.indexGeneratedAt, localizeUi, locale)} ${formatClock(recallWorkflow.indexGeneratedAt, locale, "short")}`,
    ]);
  if (typeof recallWorkflow.embeddedChunks === "number")
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingEmbeddedChunks"),
      number(recallWorkflow.embeddedChunks),
    ]);
  // Weights read as recorded; the log does not guarantee they sum to 1.
  const weights = recordDetails(recallWorkflow.weights);
  if (weights)
    rows.push([
      localizeUi("ui.longTermMemory.activityview.settingRankingWeights"),
      Object.entries(weights)
        .filter(([, value]) => typeof value === "number")
        .map(([name, value]) => `${localizedLabel(name, localizeUi, weightLabelKeys)} ${value}`)
        .join(localizeUi("ui.longTermMemory.activityview.metaSeparator")),
    ]);
  return rows;
}
