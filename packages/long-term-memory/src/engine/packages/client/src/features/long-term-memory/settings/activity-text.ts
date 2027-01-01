import type { LtmDebugEvent } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { humanizeLabel, localizedLabel, recallReasonLabelKeys } from "../display-labels";
import type { LtmTranslationFunction } from "../localization";
import { selectLtmPluralForm } from "../plural-form";
import {
  daysAgo,
  eventNeedsAttention,
  formatDuration,
  humanizeDebugText,
  isTruncatedResponse,
  operationType,
  type DebugMemoryPart,
  type DebugOperation,
  type DebugOperationStatus,
} from "./debug-activity";

// The words for one run of the Activity log: its title, subject, status, problems and steps.

const debugStatusLabelKeys: Record<DebugOperationStatus, string> = {
  started: "ui.longTermMemory.activityview.running",
  ok: "ui.longTermMemory.activityview.completed",
  skipped: "ui.longTermMemory.activityview.skipped",
  warning: "ui.longTermMemory.activityview.warning",
  completed_with_warnings: "ui.longTermMemory.activityview.completedWithWarnings",
  error: "ui.longTermMemory.activityview.failed",
  incomplete: "ui.longTermMemory.activityview.noCompletionRecorded",
  fixed: "ui.longTermMemory.activityview.failedFixedLater",
};

// A timeline step reports its own lifecycle verb. A recorded start step inside a
// completed operation reads "Started", not the whole-operation "Running"; the stale
// threshold and "No completion recorded" wording stay whole-operation only.
export const timelineStatusLabelKeys: Record<DebugOperationStatus, string> = {
  started: "ui.longTermMemory.activityview.started",
  ok: "ui.longTermMemory.activityview.succeeded",
  skipped: "ui.longTermMemory.activityview.skipped",
  warning: "ui.longTermMemory.activityview.warning",
  completed_with_warnings: "ui.longTermMemory.activityview.completedWithWarnings",
  error: "ui.longTermMemory.activityview.failed",
  incomplete: "ui.longTermMemory.activityview.noCompletionRecorded",
  fixed: "ui.longTermMemory.activityview.failedFixedLater",
};

const actionLabelKeys: Record<string, string> = {
  extract_source_note: "ui.longTermMemory.activityview.actionAiExtraction",
  evidence_unit_request: "ui.longTermMemory.activityview.actionAiExtraction",
  evidence_unit_context_preflight: "ui.longTermMemory.activityview.actionAiExtraction",
  evidence_unit_response: "ui.longTermMemory.activityview.actionAiExtraction",
  evidence_unit_json_parse: "ui.longTermMemory.activityview.actionReadExtractionResult",
  recall_explanation: "ui.longTermMemory.activityview.actionMemoryRecall",
  package_list: "ui.longTermMemory.activityview.actionReadByAnotherAgent",
  package_recall: "ui.longTermMemory.activityview.actionReadByAnotherAgent",
  evidence_units_compiled: "ui.longTermMemory.activityview.actionCompileEvidence",
  candidate_reconciliation: "ui.longTermMemory.activityview.actionCandidateReconciliation",
  draft_deferred: "ui.longTermMemory.activityview.actionDraftDeferred",
  auto_import: "ui.longTermMemory.activityview.actionAutoImport",
  apply_draft: "ui.longTermMemory.activityview.actionApplyDraft",
  mutations_selected: "ui.longTermMemory.activityview.actionApplyDraft",
  package_add: "ui.longTermMemory.activityview.actionAddedByAnotherAgent",
  evidence_unit_continuation: "ui.longTermMemory.activityview.actionContinueAnswer",
  evidence_unit_response_format_fallback: "ui.longTermMemory.activityview.actionAskedAgain",
  evidence_unit_reasoning_fallback: "ui.longTermMemory.activityview.actionAskedAgain",
  existing_target_notes_loaded: "ui.longTermMemory.activityview.actionLoadTargets",
  recovery_subject_id_validation_failed: "ui.longTermMemory.activityview.actionCheckIdentityChoice",
  tidy_chunk: "ui.longTermMemory.activityview.actionTidyChunk",
  tidy_apply: "ui.longTermMemory.activityview.actionTidyApply",
  tidy_sections: "ui.longTermMemory.activityview.actionTidySections",
  tidy_sections_apply: "ui.longTermMemory.activityview.actionTidySectionsApply",
  story_dates_chunk: "ui.longTermMemory.activityview.actionStoryDatesChunk",
  story_dates_apply: "ui.longTermMemory.activityview.actionStoryDatesApply",
  people_chunk: "ui.longTermMemory.activityview.actionPeopleChunk",
  people_apply: "ui.longTermMemory.activityview.actionPeopleApply",
  links_chunk: "ui.longTermMemory.activityview.actionLinksChunk",
  links_apply: "ui.longTermMemory.activityview.actionLinksApply",
};

// Steps the extraction takes for itself. They stay in the copied JSON; on screen they only pad the list.
const internalActions = new Set(["source_note_loaded", "existing_notes_loaded", "source_hash_ready"]);

/** The records worth a line in a run's steps. */
export function visibleSteps(events: readonly LtmDebugEvent[]) {
  const steps = events.filter((event) => !internalActions.has(event.action) || eventNeedsAttention(event, events));
  return steps.length ? steps : events;
}

// Known runtime count/weight names render as readable labels instead of humanized camelCase.
export const weightLabelKeys: Record<string, string> = {
  semanticWeight: "ui.longTermMemory.memorysettings.meaningMatch",
  lexicalWeight: "ui.longTermMemory.memorysettings.exactWordsMatch",
  graphWeight: "ui.longTermMemory.memorysettings.linkedMemoriesMatch",
  keywordWeight: "ui.longTermMemory.memorysettings.storedKeywordsMatch",
};

export const countLabelKeys: Record<string, string> = {
  usedTokens: "ui.longTermMemory.activityview.countUsedTokens",
  droppedUnits: "ui.longTermMemory.activityview.countDroppedUnits",
  totalCandidates: "ui.longTermMemory.activityview.countTotalCandidates",
  deduplications: "ui.longTermMemory.activityview.countDeduped",
  targetNotes: "ui.longTermMemory.activityview.countTargetMemories",
  units: "ui.longTermMemory.activityview.countUnits",
  mutations: "ui.longTermMemory.activityview.countMutations",
  candidateRejectionDiagnostics: "ui.longTermMemory.activityview.countFailedChecks",
  memories: "ui.longTermMemory.activityview.countMemories",
  suggestions: "ui.longTermMemory.activityview.countSuggestions",
  people: "ui.longTermMemory.activityview.countPeople",
  requested: "ui.longTermMemory.activityview.countRequested",
  merged: "ui.longTermMemory.activityview.countMerged",
  archived: "ui.longTermMemory.activityview.countArchived",
  skipped: "ui.longTermMemory.activityview.countSkipped",
  linked: "ui.longTermMemory.activityview.countLinked",
  rejected: "ui.longTermMemory.activityview.countRejected",
  applied: "ui.longTermMemory.activityview.countSaved",
  imported: "ui.longTermMemory.activityview.countImported",
  sections: "ui.longTermMemory.activityview.countSections",
  pieces: "ui.longTermMemory.activityview.countPieces",
  answered: "ui.longTermMemory.activityview.countAnswered",
  relationships: "ui.longTermMemory.activityview.countRelationships",
  removed: "ui.longTermMemory.activityview.countRemoved",
};

export function formatTimestamp(timestamp: string, locale: string) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString(locale);
}

export function formatClock(timestamp: string, locale: string, timeStyle: "short" | "medium") {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleTimeString(locale, { timeStyle });
}

/** "Today", "Yesterday" or the date; the year only when it is another one. */
export function dayLabel(timestamp: string, localizeUi: LtmTranslationFunction, locale: string) {
  const days = daysAgo(timestamp, Date.now());
  if (days === null) return timestamp;
  if (days === 0) return localizeUi("ui.longTermMemory.activityview.groupToday");
  if (days === 1) return localizeUi("ui.longTermMemory.activityview.groupYesterday");
  const date = new Date(timestamp);
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

/** The clock time, with its day in front unless that is today. */
export function whenLabel(timestamp: string, localizeUi: LtmTranslationFunction, locale: string) {
  const days = daysAgo(timestamp, Date.now());
  const clock = formatClock(timestamp, locale, "short");
  return days === null || days === 0 ? clock : `${dayLabel(timestamp, localizeUi, locale)} ${clock}`;
}

/** A sentence with a count in it, in the plural form the language needs. */
export function counted(
  localizeUi: LtmTranslationFunction,
  locale: string,
  count: number,
  one: string,
  other: string,
  values: Record<string, string> = {},
) {
  return localizeUi(selectLtmPluralForm(locale, count) === "one" ? one : other, {
    count: count.toLocaleString(locale),
    ...values,
  });
}

export function percent(value: number, localizeUi: LtmTranslationFunction) {
  return localizeUi("ui.longTermMemory.activityview.value1", { value1: Math.round(value * 100) });
}

const unreadableAnswerCodes = new Set(["ltm_model_output_unusable", "ltm_model_output_empty"]);

/** Whether the model answered with something the run could not use. The log's own sentence names JSON and limits. */
function isUnreadableAnswer(event: LtmDebugEvent) {
  return event.error
    ? unreadableAnswerCodes.has(event.error.code ?? "")
    : event.status === "warning" &&
        /reply (was not usable JSON|broke the preview limits)\.$/u.test(event.message ?? "");
}

export function describeEvent(
  event: LtmDebugEvent,
  run: readonly LtmDebugEvent[],
  noteTitles: ReadonlyMap<string, string>,
  localizeUi: LtmTranslationFunction,
) {
  const internalRecordLabel = localizeUi("ui.longTermMemory.activityview.anInternalRecord");
  if (isUnreadableAnswer(event)) return localizeUi("ui.longTermMemory.activityview.unreadableAnswer");
  if (event.error) return humanizeDebugText(event.error.message, noteTitles, internalRecordLabel);
  if (isTruncatedResponse(event, run))
    return localizeUi("ui.longTermMemory.activityview.outputTruncated", {
      finishReason: String(event.details?.finishReason),
    });
  if (event.action === "evidence_unit_context_preflight") {
    if (event.details?.reason === "prompt_trim_required")
      return localizeUi("ui.longTermMemory.activityview.promptTooLarge");
    if (event.details?.reason === "output_budget_below_viability_floor")
      return localizeUi("ui.longTermMemory.activityview.outputBudgetTooSmall");
  }
  if (event.message) return humanizeDebugText(event.message, noteTitles, internalRecordLabel);
  if (event.uiSummary) return humanizeDebugText(event.uiSummary, noteTitles, internalRecordLabel);
  const summary = event.details?.summary;
  if (typeof summary === "string") return humanizeDebugText(summary, noteTitles, internalRecordLabel);
  const reason = event.details?.reason;
  if (typeof reason === "string")
    return localizeUi("ui.longTermMemory.activityview.eventDescription", {
      action: actionLabel(event.action, localizeUi),
      detail: humanizeLabel(reason),
    });
  // A bare "{action}: {status}." only repeats the title and the status icon.
  return "";
}

export function actionLabel(action: string, localizeUi: LtmTranslationFunction) {
  const key = actionLabelKeys[action];
  return key ? localizeUi(key) : humanizeLabel(action);
}

export function operationStatus({ status }: DebugOperation, localizeUi: LtmTranslationFunction) {
  return { status, label: localizeUi(debugStatusLabelKeys[status]) };
}

/** How many candidates failed checks, the unreadable ones included. Older logs counted only the others. */
const failedChecks = (counts: LtmDebugEvent["counts"]) =>
  typeof counts?.parserRejections === "number" && typeof counts.validationRejections === "number"
    ? counts.parserRejections + counts.validationRejections
    : counts?.candidateRejectionDiagnostics;

/** What the log counted for a run, as labelled values: tokens first, then the counts people have a name for. */
export function countRows(
  events: LtmDebugEvent[],
  localizeUi: LtmTranslationFunction,
  locale: string,
): [term: string, value: string][] {
  const counts = new Map<string, number>();
  for (const event of events)
    for (const [label, count] of Object.entries(event.counts ?? {}))
      counts.set(
        event.action === "evidence_unit_request" && label === "promptTokens" ? "estimatedPromptTokens" : label,
        label === "candidateRejectionDiagnostics" ? (failedChecks(event.counts) ?? count) : count,
      );
  const rows: [string, string][] = [];
  const tokens = (term: string, ...labels: string[]) => {
    const label = labels.find((candidate) => counts.has(candidate));
    if (label)
      rows.push([
        localizeUi(term),
        counted(
          localizeUi,
          locale,
          counts.get(label)!,
          "ui.longTermMemory.activityview.tokenCountOne",
          "ui.longTermMemory.activityview.tokenCount",
        ),
      ]);
    for (const candidate of labels) counts.delete(candidate);
  };
  tokens("ui.longTermMemory.activityview.factInput", "promptTokens");
  tokens("ui.longTermMemory.activityview.factEstimatedInput", "estimatedPromptTokens", "inputTokens");
  tokens("ui.longTermMemory.activityview.factReasoning", "completionReasoningTokens", "reasoningTokens");
  tokens("ui.longTermMemory.activityview.factOutput", "completionTokens", "outputTokens", "responseTokens");
  tokens("ui.longTermMemory.activityview.factTotal", "totalTokens");
  for (const [label, count] of counts)
    if (countLabelKeys[label])
      rows.push([humanizeLabel(localizedLabel(label, localizeUi, countLabelKeys)), count.toLocaleString(locale)]);
  return rows;
}

/** The kinds of change a run proposed, as "5 new, 1 update"; empty when the log did not count them. */
export function changeKinds(events: LtmDebugEvent[], localizeUi: LtmTranslationFunction, locale: string) {
  const totals = { added: 0, updated: 0, other: 0 };
  for (const event of events)
    for (const [kind, count] of Object.entries(recordDetails(event.details?.mutationKinds) ?? {}))
      if (typeof count === "number" && Number.isFinite(count))
        totals[
          kind === "create_note"
            ? "added"
            : kind === "append_section" || kind === "update_section"
              ? "updated"
              : "other"
        ] += count;
  return [
    totals.added
      ? localizeUi("ui.longTermMemory.activityview.changesNew", { count: totals.added.toLocaleString(locale) })
      : "",
    totals.updated
      ? counted(
          localizeUi,
          locale,
          totals.updated,
          "ui.longTermMemory.activityview.changesUpdatedOne",
          "ui.longTermMemory.activityview.changesUpdated",
        )
      : "",
    totals.other
      ? localizeUi("ui.longTermMemory.activityview.changesOther", { count: totals.other.toLocaleString(locale) })
      : "",
  ]
    .filter(Boolean)
    .join(localizeUi("ui.longTermMemory.activityview.listSeparator"));
}

// The server logs a compile-evidence warning with a count of candidates that failed checks and the
// model's own summary of the extraction; the warning is about the count, so the summary never names it.
function isCompileWarning(event: LtmDebugEvent) {
  return event.action === "evidence_units_compiled" && event.status === "warning" && !event.error;
}

function unnamedProblem(event: LtmDebugEvent, localizeUi: LtmTranslationFunction, locale: string) {
  if (event.action === "evidence_units_compiled") {
    const count = failedChecks(event.counts);
    if (typeof count !== "number" || !Number.isFinite(count))
      return localizeUi("ui.longTermMemory.activityview.candidatesFailedChecksSome");
    return localizeUi(
      selectLtmPluralForm(locale, count) === "one"
        ? "ui.longTermMemory.activityview.candidatesFailedChecksOne"
        : "ui.longTermMemory.activityview.candidatesFailedChecks",
      { count: count.toLocaleString(locale) },
    );
  }
  return localizeUi("ui.longTermMemory.activityview.eventDescription", {
    action: actionLabel(event.action, localizeUi),
    detail: humanizeLabel(event.status),
  });
}

/** What went wrong in a run and what to try, one entry per recorded error, warning or cut-off reply. */
export function problemMessages(
  operation: DebugOperation,
  noteTitles: ReadonlyMap<string, string>,
  localizeUi: LtmTranslationFunction,
  locale: string,
) {
  const { events } = operation;
  const failed = events.filter((event) => eventNeedsAttention(event, events));
  const problems = failed.map((event) => {
    const message = isCompileWarning(event)
      ? unnamedProblem(event, localizeUi, locale)
      : describeEvent(event, events, noteTitles, localizeUi) || unnamedProblem(event, localizeUi, locale);
    return {
      message,
      guidance:
        isTruncatedResponse(event, events) || event.details?.reason === "output_budget_below_viability_floor"
          ? "ui.longTermMemory.activityview.tryOutputBudget"
          : event.details?.reason === "prompt_trim_required"
            ? "ui.longTermMemory.activityview.tryContext"
            : event.action === "auto_import"
              ? needsExtractionConnection(operation)
                ? "ui.longTermMemory.activityview.tryChooseConnection"
                : "ui.longTermMemory.activityview.tryConnection"
              : isCompileWarning(event)
                ? "ui.longTermMemory.activityview.tryReadNotKept"
                : isUnreadableAnswer(event)
                  ? "ui.longTermMemory.activityview.tryUnreadableAnswer"
                  : "ui.longTermMemory.activityview.tryRecordedProblem",
    };
  });
  if (operation.status === "incomplete")
    problems.push({
      message: localizeUi("ui.longTermMemory.activityview.problemNoCompletion"),
      guidance:
        operationType(operation) === "extraction"
          ? "ui.longTermMemory.activityview.trySourceAgain"
          : "ui.longTermMemory.activityview.tryRecordedProblem",
    });
  // One failure is often logged by the request, the parser and the run itself; it is still one problem.
  return problems.filter(
    (problem, index) =>
      problems.findIndex((other) => other.message === problem.message && other.guidance === problem.guidance) === index,
  );
}

/** A background import that cannot work until the user picks a connection; trying again would fail the same way. */
export function needsExtractionConnection(operation: DebugOperation) {
  return operation.events.some(
    (event) => event.action === "auto_import" && event.error?.code === "ltm_model_configuration",
  );
}

export function recordDetails(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function recordRows(value: unknown) {
  return Array.isArray(value) ? value.map(recordDetails).filter((row) => row !== null) : [];
}

/** The chat a run belongs to, when its records name one. */
export function operationChatId(operation: DebugOperation) {
  for (const event of operation.events) {
    if (event.chatId) return event.chatId;
    if (typeof event.details?.chatId === "string") return event.details.chatId;
  }
  return null;
}

/** What a run was about: the source it read, the chat, or who asked. Empty when the log does not say. */
export function operationSubject(
  operation: DebugOperation,
  noteTitles: ReadonlyMap<string, string>,
  chatLabel: (chatId: string) => string,
  localizeUi: LtmTranslationFunction,
) {
  const sourceNoteId = operation.events.find((event) => event.sourceNoteId)?.sourceNoteId;
  const source = sourceNoteId ? noteTitles.get(sourceNoteId) : undefined;
  if (source && operationType(operation) !== "recall") return source;
  const chatId = operationChatId(operation);
  if (chatId) return chatLabel(chatId);
  const actions = operation.events.map((event) => event.action);
  if (actions.includes("package_list") || actions.includes("package_recall"))
    return localizeUi("ui.longTermMemory.activityview.subjectAgentRead");
  if (actions.includes("package_add")) return localizeUi("ui.longTermMemory.activityview.subjectAgentAdded");
  return source ?? "";
}

export function recordedCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** How many memories a reply used, and how many it left out. A memory it used only a part of counts as used. */
export function recallMemoryCounts(recall: LtmDebugEvent) {
  const used = new Set<unknown>();
  // The log counts sections, and one memory can have several. A row it could not keep in full names no memory.
  const memories = (key: "selected" | "rejected") => {
    const recorded = recordedCount(recall.counts?.[`${key}Memories`]);
    if (recorded !== null) return recorded;
    // Older logs counted only sections.
    const count = recordedCount(recall.counts?.[key]);
    const rows = Array.isArray(recall.details?.[key]) ? recall.details[key] : null;
    if (!rows || (count !== null && rows.length < count)) return count;
    const ids = new Set(
      rows.map((row, index) => recordDetails(row)?.noteId ?? `${key}:${index}`).filter((id) => !used.has(id)),
    );
    if (key === "selected") ids.forEach((id) => used.add(id));
    return ids.size;
  };
  return { selected: memories("selected"), rejected: memories("rejected") };
}

/**
 * The recorded rows of a recall, one entry per memory with its parts under it. A memory the reply used any part of is an
 * added one, along with its parts that were left out.
 */
export function recallMemories(selected: Record<string, unknown>[], rejected: Record<string, unknown>[]) {
  const memories = new Map<
    unknown,
    { noteId: string; added: boolean; parts: { row: Record<string, unknown>; added: boolean }[] }
  >();
  for (const [rows, added] of [
    [selected, true],
    [rejected, false],
  ] as const)
    for (const row of rows) {
      const noteId = typeof row.noteId === "string" ? row.noteId : "";
      const memory = memories.get(noteId || row) ?? { noteId, added: added || row.memoryUsed === true, parts: [] };
      memory.parts.push({ row, added });
      memories.set(noteId || row, memory);
    }
  return [...memories.values()];
}

/** Saved and skipped change counts, in the shape the server logs on `mutations_selected`. */
export function appliedChangeCounts(event: LtmDebugEvent) {
  const skipped = event.details?.skippedMutationIds;
  return Array.isArray(event.mutationIds) && Array.isArray(skipped)
    ? { saved: event.mutationIds.length, skipped: skipped.length }
    : null;
}

/** One sentence for what a log record did, from the counts it logged; null when the record has no such sentence. */
export function stepText(
  event: LtmDebugEvent,
  localizeUi: LtmTranslationFunction,
  locale: string,
): { text: string; note?: string; hasDuration?: boolean } | null {
  if (event.status === "error" || event.status === "skipped") return null;
  const count = (value: number | null) => (value === null ? null : value.toLocaleString(locale));
  switch (event.action) {
    case "evidence_unit_request": {
      const tokens = count(
        recordedCount(event.counts?.estimatedPromptTokens ?? event.counts?.promptTokens ?? event.counts?.inputTokens),
      );
      return {
        text: localizeUi("ui.longTermMemory.activityview.stepSentToModel"),
        note: tokens ? localizeUi("ui.longTermMemory.activityview.estimatedInputTokens", { count: tokens }) : undefined,
      };
    }
    case "evidence_unit_response":
      return event.durationMs != null
        ? {
            text: localizeUi("ui.longTermMemory.activityview.stepModelRepliedAfter", {
              duration: formatDuration(event.durationMs, locale, localizeUi),
            }),
            hasDuration: true,
          }
        : { text: localizeUi("ui.longTermMemory.activityview.stepModelReplied") };
    case "evidence_units_compiled": {
      const kept = recordedCount(event.counts?.units);
      const candidates = recordedCount(event.counts?.totalCandidates);
      if (kept === null || candidates === null) return null;
      return {
        text: localizeUi(
          selectLtmPluralForm(locale, candidates) === "one"
            ? "ui.longTermMemory.activityview.stepKeptOne"
            : "ui.longTermMemory.activityview.stepKept",
          { kept: kept.toLocaleString(locale), candidates: candidates.toLocaleString(locale) },
        ),
      };
    }
    case "draft_deferred":
      return { text: localizeUi("ui.longTermMemory.activityview.stepPrepared") };
    case "mutations_selected": {
      const applied = appliedChangeCounts(event);
      if (!applied) return null;
      const total = applied.saved + applied.skipped;
      return {
        text: localizeUi(
          selectLtmPluralForm(locale, total) === "one"
            ? "ui.longTermMemory.activityview.stepSelectedOne"
            : "ui.longTermMemory.activityview.stepSelected",
          { saved: applied.saved.toLocaleString(locale), total: total.toLocaleString(locale) },
        ),
      };
    }
    case "apply_draft":
      return event.status === "ok" ? { text: localizeUi("ui.longTermMemory.activityview.stepSaved") } : null;
    case "recall_explanation": {
      const eligible = recordedCount(event.details?.eligibleChunks);
      const selected = count(recordedCount(event.counts?.selected));
      if (eligible === null || !selected) return null;
      return {
        text: localizeUi(
          selectLtmPluralForm(locale, eligible) === "one"
            ? "ui.longTermMemory.activityview.stepRankedOne"
            : "ui.longTermMemory.activityview.stepRanked",
          { eligible: eligible.toLocaleString(locale), selected },
        ),
      };
    }
    default:
      return null;
  }
}

const sum = (values: (number | null | undefined)[]) =>
  values.length && values.every((value) => typeof value === "number")
    ? values.reduce<number>((total, value) => total + (value ?? 0), 0)
    : null;

/** `mutations_selected` is logged before the changes are written, so a failed apply saved an unknown share. An extraction
 * can apply several drafts in one run, so a failure counts against its own draft, or against all when it names none. */
export function applyFailedFor(operation: DebugOperation, selection: LtmDebugEvent) {
  return operation.events.some(
    (event) =>
      event.action === "apply_draft" &&
      event.status === "error" &&
      (!event.draftId || !selection.draftId || event.draftId === selection.draftId),
  );
}

/** What a run did, as one plain line. A run the log says too little about is named by its first record. */
export function operationTitle(
  operation: DebugOperation,
  noteTitles: ReadonlyMap<string, string>,
  localizeUi: LtmTranslationFunction,
  locale: string,
) {
  const { events, status } = operation;
  const byAction = (action: string) => events.filter((event) => event.action === action);
  const fallback = actionLabel(events[0].action, localizeUi);

  const recall = byAction("recall_explanation")[0];
  if (recall) {
    const { selected } = recallMemoryCounts(recall);
    if (selected === null) return fallback;
    return selected
      ? counted(
          localizeUi,
          locale,
          selected,
          "ui.longTermMemory.activityview.titleRecallOne",
          "ui.longTermMemory.activityview.titleRecall",
        )
      : localizeUi("ui.longTermMemory.activityview.titleRecallNone");
  }

  const agent = events.find((event) => event.action.startsWith("package_"));
  if (agent) {
    const memories = recordedCount(agent.counts?.memories);
    if (memories === null) return fallback;
    const added = agent.action === "package_add";
    return counted(
      localizeUi,
      locale,
      memories,
      added ? "ui.longTermMemory.activityview.titleAgentAddedOne" : "ui.longTermMemory.activityview.titleAgentReadOne",
      added ? "ui.longTermMemory.activityview.titleAgentAdded" : "ui.longTermMemory.activityview.titleAgentRead",
      {
        agent: agent.source
          ? humanizeLabel(agent.source.replaceAll("-", " "))
          : localizeUi("ui.longTermMemory.activityview.anotherAgent"),
      },
    );
  }

  const imported = byAction("auto_import")[0];
  if (imported) {
    if (imported.status === "error") return localizeUi("ui.longTermMemory.activityview.titleImportFailed");
    const pieces = recordedCount(imported.counts?.imported);
    const summaries = imported.source === "chats";
    if (pieces)
      return counted(
        localizeUi,
        locale,
        pieces,
        summaries
          ? "ui.longTermMemory.activityview.titleImportedSummaryOne"
          : "ui.longTermMemory.activityview.titleImportedOne",
        summaries
          ? "ui.longTermMemory.activityview.titleImportedSummaries"
          : "ui.longTermMemory.activityview.titleImported",
      );
    return recordedCount(imported.counts?.waiting)
      ? localizeUi("ui.longTermMemory.activityview.titleImportWaiting")
      : fallback;
  }

  const type = operationType(operation);
  if (type === "extraction") {
    const sourceNoteId = events.find((event) => event.sourceNoteId)?.sourceNoteId;
    const source = (sourceNoteId && noteTitles.get(sourceNoteId)) || "";
    const named = (withSource: string, without: string) =>
      source ? localizeUi(withSource, { source }) : localizeUi(without);
    if (status === "started")
      return named(
        "ui.longTermMemory.activityview.titleExtractionReading",
        "ui.longTermMemory.activityview.titleExtractionReadingUnnamed",
      );
    if (status === "incomplete") return localizeUi("ui.longTermMemory.activityview.titleExtractionLost");
    if (status === "error")
      return named(
        "ui.longTermMemory.activityview.titleExtractionFailed",
        "ui.longTermMemory.activityview.titleExtractionFailedUnnamed",
      );
    // Changes can be saved inside the extraction's own run; what it kept then says less than the save that failed.
    if (byAction("apply_draft").some((event) => event.status === "error"))
      return localizeUi("ui.longTermMemory.activityview.titleSaveFailed");
    const compiled = byAction("evidence_units_compiled");
    const kept = sum(compiled.map((event) => recordedCount(event.counts?.units)));
    const candidates = sum(compiled.map((event) => recordedCount(event.counts?.totalCandidates)));
    const cutOff = events.some((event) => isTruncatedResponse(event, events));
    if (kept !== null && candidates !== null) {
      if (!candidates && !cutOff) return localizeUi("ui.longTermMemory.activityview.titleNothingFound");
      // Two facts about one memory are one suggestion in Review.
      const deferred = byAction("draft_deferred");
      const sent = sum(deferred.map((event) => recordedCount(event.counts?.mutations))) ?? kept;
      // Only while nothing in this run saved the changes itself.
      if (sent && !cutOff && deferred.length && !byAction("mutations_selected").length)
        return counted(
          localizeUi,
          locale,
          sent,
          "ui.longTermMemory.activityview.titleKeptForReviewOne",
          "ui.longTermMemory.activityview.titleKeptForReview",
        );
      const [one, other] = cutOff
        ? ["ui.longTermMemory.activityview.titleKeptCutOffOne", "ui.longTermMemory.activityview.titleKeptCutOff"]
        : ["ui.longTermMemory.activityview.stepKeptOne", "ui.longTermMemory.activityview.stepKept"];
      return counted(localizeUi, locale, candidates, one, other, {
        kept: kept.toLocaleString(locale),
        candidates: candidates.toLocaleString(locale),
      });
    }
    if (cutOff) return localizeUi("ui.longTermMemory.activityview.titleCutOff");
    return named(
      "ui.longTermMemory.activityview.titleExtractionRead",
      "ui.longTermMemory.activityview.titleExtractionReadUnnamed",
    );
  }

  const selections = byAction("mutations_selected");
  if (selections.length || byAction("apply_draft").length) {
    if (byAction("apply_draft").some((event) => event.status === "error"))
      return localizeUi("ui.longTermMemory.activityview.titleSaveFailed");
    // The selection is logged before the changes are written, so it is no proof that they were.
    if (status === "incomplete") return localizeUi("ui.longTermMemory.activityview.titleSaveLost");
    if (status === "started") return fallback;
    const applied = selections.map(appliedChangeCounts);
    const saved = sum(applied.map((counts) => counts?.saved));
    const skipped = sum(applied.map((counts) => counts?.skipped));
    if (saved === null || skipped === null)
      return status === "ok" ? localizeUi("ui.longTermMemory.activityview.stepSaved") : fallback;
    return skipped
      ? counted(
          localizeUi,
          locale,
          saved + skipped,
          "ui.longTermMemory.activityview.titleSavedSomeOne",
          "ui.longTermMemory.activityview.titleSavedSome",
          { saved: saved.toLocaleString(locale), total: (saved + skipped).toLocaleString(locale) },
        )
      : counted(
          localizeUi,
          locale,
          saved,
          "ui.longTermMemory.activityview.titleSavedOne",
          "ui.longTermMemory.activityview.titleSaved",
        );
  }
  return fallback;
}

// How recall found a memory. Several names of one lane share its words, so they are said once.
const laneLabelKeys: Record<string, string> = {
  direct: "ui.longTermMemory.activityview.laneNamed",
  vector: "ui.longTermMemory.activityview.laneMeaning",
  semantic: "ui.longTermMemory.activityview.laneMeaning",
  bm25: "ui.longTermMemory.activityview.laneExactWords",
  lexical: "ui.longTermMemory.activityview.laneExactWords",
  keyword: "ui.longTermMemory.activityview.laneKeywords",
  graph: "ui.longTermMemory.activityview.laneLinked",
  status_companion: "ui.longTermMemory.activityview.laneStatus",
};

/** Why a memory was added, in words: "Meaning, exact words". */
export function addedReason(lanes: unknown, localizeUi: LtmTranslationFunction) {
  const labels = Array.isArray(lanes)
    ? lanes
        .filter((lane): lane is string => typeof lane === "string")
        .map((lane) => localizedLabel(lane, localizeUi, laneLabelKeys))
    : [];
  if (!labels.length) return localizeUi("ui.longTermMemory.activityview.notRecorded");
  return humanizeLabel([...new Set(labels)].join(localizeUi("ui.longTermMemory.activityview.listSeparator")));
}

/** Why a memory was left out, with the limit that applied when the run recorded it. */
export function rejectedReason(
  reason: string,
  recall: Record<string, unknown> | null,
  localizeUi: LtmTranslationFunction,
  locale: string,
) {
  const maxTokens = recordedCount(recall?.maxTokens);
  const maxChunks = recordedCount(recall?.maxChunks);
  if (reason === "budget" && maxTokens !== null)
    return localizeUi("ui.longTermMemory.activityview.recallReasonTokenLimit", {
      tokens: maxTokens.toLocaleString(locale),
    });
  if (reason === "lower_rank" && maxChunks !== null)
    return localizeUi("ui.longTermMemory.activityview.recallReasonMemoryLimit", {
      count: maxChunks.toLocaleString(locale),
    });
  return localizedLabel(reason, localizeUi, recallReasonLabelKeys);
}

/** What a run did with the memory the list is filtered by. */
export function memoryVerdict(
  part: DebugMemoryPart,
  memory: string,
  operation: DebugOperation,
  localizeUi: LtmTranslationFunction,
  locale: string,
) {
  if (part.kind === "added")
    return part.score === null
      ? localizeUi("ui.longTermMemory.activityview.verdictAddedPlain", { memory })
      : localizeUi("ui.longTermMemory.activityview.verdictAdded", {
          memory,
          relevance: percent(part.score, localizeUi),
        });
  if (part.kind === "not_added") {
    const recall = recordDetails(operation.events.find((event) => event.action === "recall_explanation")?.details);
    const sentence = rejectedReason(part.rejectionReason ?? "rejected", recall, localizeUi, locale);
    const reason = sentence.charAt(0).toLocaleLowerCase(locale) + sentence.slice(1);
    return part.score === null
      ? localizeUi("ui.longTermMemory.activityview.verdictNotAddedPlain", { memory, reason })
      : localizeUi("ui.longTermMemory.activityview.verdictNotAdded", {
          memory,
          relevance: percent(part.score, localizeUi),
          reason,
        });
  }
  return localizeUi(
    part.kind === "proposed"
      ? "ui.longTermMemory.activityview.verdictProposed"
      : part.kind === "source"
        ? "ui.longTermMemory.activityview.verdictSource"
        : "ui.longTermMemory.activityview.verdictNamed",
    { memory },
  );
}

/** Everything the page shows about a run, lower-cased, so that a word read on screen is found by the search. */
export function operationSearchText(
  operation: DebugOperation,
  noteTitles: ReadonlyMap<string, string>,
  chatLabel: (chatId: string) => string,
  localizeUi: LtmTranslationFunction,
  locale: string,
) {
  const memories = operation.events.flatMap((event) => {
    const details = recordDetails(event.details);
    return [
      ...recordRows(details?.selected).map((row) => row.noteId),
      ...recordRows(details?.rejected).map((row) => row.noteId),
      ...(Array.isArray(details?.targetNoteIds) ? details.targetNoteIds : []),
    ].map((id) => (typeof id === "string" ? (noteTitles.get(id) ?? "") : ""));
  });
  const recall = operation.events.find((event) => event.action === "recall_explanation");
  const notAdded = recall ? recallMemoryCounts(recall).rejected : 0;
  const sentText = recordDetails(recall?.details)?.sentText;
  return [
    operationTitle(operation, noteTitles, localizeUi, locale),
    operationSubject(operation, noteTitles, chatLabel, localizeUi),
    operationStatus(operation, localizeUi).label,
    ...problemMessages(operation, noteTitles, localizeUi, locale).flatMap((problem) => [
      problem.message,
      localizeUi(problem.guidance),
    ]),
    notAdded
      ? localizeUi("ui.longTermMemory.activityview.notAddedCount", { count: notAdded.toLocaleString(locale) })
      : "",
    changeKinds(
      operation.events.filter((event) => event.action === "evidence_units_compiled"),
      localizeUi,
      locale,
    ),
    Array.isArray(sentText) ? sentText.join("") : "",
    ...memories,
    ...operation.events.flatMap((event) => [
      event.action,
      event.phase,
      event.model ?? "",
      actionLabel(event.action, localizeUi),
      describeEvent(event, operation.events, noteTitles, localizeUi),
      stepText(event, localizeUi, locale)?.text ?? "",
    ]),
    ...countRows(operation.events, localizeUi, locale).flat(),
  ]
    .join(" ")
    .toLocaleLowerCase(locale);
}
