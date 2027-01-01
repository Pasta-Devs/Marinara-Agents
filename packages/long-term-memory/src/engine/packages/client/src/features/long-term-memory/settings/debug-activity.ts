import type { LtmDebugEvent } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import type { LtmTranslationFunction } from "../localization";

/** `fixed` is a background import that failed and whose sources later imports read. */
export type DebugOperationStatus = LtmDebugEvent["status"] | "completed_with_warnings" | "incomplete" | "fixed";
export type DebugOperation = { operationId: string; events: LtmDebugEvent[]; status: DebugOperationStatus };

/** A started-only operation older than this reads "No completion recorded" instead of "Running". */
export const LTM_DEBUG_STALE_OPERATION_MS = 60 * 60 * 1000;

// Ids are lowercase snake_case (`schema.ts` `ltmIdentifierSchema`); UUIDs are the
// internal record identifiers. Match whole tokens so an id that is a prefix of an
// unknown id (deleted, proposed, another vault) is left alone instead of mangled.
const UUID_SOURCE = "\\b[0-9a-f]{8}-[0-9a-f-]{27,}\\b";
const NOTE_ID_SOURCE = "[a-z][a-z0-9]*(?:_[a-z0-9]+)*";
const NOTE_ID_ONLY_PATTERN = new RegExp(`^${NOTE_ID_SOURCE}$`);
const DEBUG_TOKEN_PATTERN = new RegExp(
  `(?:${UUID_SOURCE})|(?<![A-Za-z0-9_])(?:${NOTE_ID_SOURCE})(?![A-Za-z0-9_])`,
  "gi",
);
const UUID_ONLY_PATTERN = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i;

const relativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>();

/** How long ago a timestamp was, as "4 min. ago"; empty when it isn't a date. */
export function formatAge(timestamp: string, locale: string, now: number) {
  const then = Date.parse(timestamp);
  if (!Number.isFinite(then)) return "";
  // A timestamp ahead of the clock reads "0 sec. ago" rather than a future time.
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  const [value, unit] =
    seconds < 60
      ? ([seconds, "second"] as const)
      : seconds < 3600
        ? ([Math.floor(seconds / 60), "minute"] as const)
        : seconds < 86400
          ? ([Math.floor(seconds / 3600), "hour"] as const)
          : ([Math.floor(seconds / 86400), "day"] as const);
  // One formatter per locale: the Debug list formats an age for every row it renders.
  let format = relativeTimeFormats.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" });
    relativeTimeFormats.set(locale, format);
  }
  return format.format(-value, unit);
}

/** Under a second in ms, under a minute in seconds (one decimal below 10 s), then minutes and seconds. */
export function formatDuration(ms: number, locale: string, localizeUi: LtmTranslationFunction) {
  if (ms < 1000) return localizeUi("ui.longTermMemory.activityview.durationMs", { value: ms.toLocaleString(locale) });
  if (ms < 60_000) {
    const value =
      ms < 10_000
        ? (Math.floor(ms / 100) / 10).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
        : Math.floor(ms / 1000).toLocaleString(locale);
    return localizeUi("ui.longTermMemory.activityview.durationSeconds", { value });
  }
  const seconds = Math.floor(ms / 1000);
  return localizeUi("ui.longTermMemory.activityview.durationMinutes", {
    minutes: Math.floor(seconds / 60).toLocaleString(locale),
    seconds: (seconds % 60).toLocaleString(locale),
  });
}

const answerActions = new Set(["evidence_unit_response", "evidence_unit_continuation"]);

/** Whether "Finish cut-off answers" got the rest of this answer later in its run. The server logs that as "ok". */
const isFinishedLater = (event: LtmDebugEvent, run: readonly LtmDebugEvent[]) =>
  answerActions.has(event.action) &&
  run.some(
    (other) =>
      other.action === "evidence_unit_continuation" &&
      other.status === "ok" &&
      other.sourceNoteId === event.sourceNoteId &&
      other.ts >= event.ts,
  );

/** Whether an answer was cut off and the rest of it never came. `run` is every record of the event's run. */
export function isTruncatedResponse(event: LtmDebugEvent, run: readonly LtmDebugEvent[]) {
  return (
    event.action === "evidence_unit_response" &&
    ["length", "max_tokens", "token_limit"].includes(String(event.details?.finishReason ?? "").toLowerCase()) &&
    !isFinishedLater(event, run)
  );
}

// Warnings about something the run had already worked around when it logged them, so there is nothing to act on.
const settledWarningActions = new Set([
  "evidence_unit_response_format_fallback",
  "evidence_unit_reasoning_fallback",
  "existing_target_notes_loaded",
]);

/** Whether a record is about something that still went wrong: a failure, a cut-off answer or an open warning. */
export function eventNeedsAttention(event: LtmDebugEvent, run: readonly LtmDebugEvent[]) {
  return (
    event.status === "error" ||
    isTruncatedResponse(event, run) ||
    (event.status === "warning" && !settledWarningActions.has(event.action) && !isFinishedLater(event, run))
  );
}

/** Settles each run's status once, against one clock, so its label, icon and count always agree. */
export function groupOperations(events: readonly LtmDebugEvent[], now: number): DebugOperation[] {
  const operations = new Map<string, LtmDebugEvent[]>();
  for (const event of events) {
    const operation = operations.get(event.operationId) ?? [];
    operation.push(event);
    operations.set(event.operationId, operation);
  }
  return [...operations.entries()]
    .map(([operationId, operationEvents]) => ({
      operationId,
      events: [...operationEvents].sort((left, right) => left.ts.localeCompare(right.ts)),
    }))
    .map((operation) => ({
      ...operation,
      status: isFixedByLaterRuns(operation.events, events)
        ? ("fixed" as const)
        : deriveOperationStatus(operation.events, { now, staleMs: LTM_DEBUG_STALE_OPERATION_MS }),
    }))
    .sort((left, right) => right.events.at(-1)!.ts.localeCompare(left.events.at(-1)!.ts));
}

/** `run` is the whole run when `events` is only one step of it. */
export function deriveOperationStatus(
  events: readonly LtmDebugEvent[],
  options: { now?: number; staleMs?: number; run?: readonly LtmDebugEvent[] } = {},
): DebugOperationStatus {
  const needsAttention = (event: LtmDebugEvent) => eventNeedsAttention(event, options.run ?? events);
  const started = events.find((event) => event.status === "started");
  const terminal = started
    ? events.findLast(
        (event) =>
          event.phase === started.phase &&
          (event.action === started.action ||
            (started.action === "evidence_unit_request" && event.action === "evidence_unit_response")) &&
          event.status !== "started",
      )
    : events.at(-1);
  const recorded =
    terminal?.status ?? (events.some((event) => event.status === "error") ? "error" : started ? "started" : "warning");
  const status = recorded === "warning" && terminal && !needsAttention(terminal) ? "ok" : recorded;
  if (status === "ok" && events.some(needsAttention)) return "completed_with_warnings";
  if (status === "started" && options.now != null && options.staleMs != null) {
    const lastMs = Date.parse(events.at(-1)?.ts ?? "");
    if (Number.isFinite(lastMs) && options.now - lastMs > options.staleMs) return "incomplete";
  }
  return status;
}

export type DebugRunType = "recall" | "extraction" | "import" | "apply";

/**
 * What a run did, for the Type filter. Extraction logs `retrieval` events of its own and applies drafts inside its run,
 * so a run is named by its actions in this order, and by its first phase only when no action is known.
 */
const runTypeActions: ReadonlyArray<readonly [DebugRunType, ReadonlySet<string>]> = [
  ["recall", new Set(["recall_explanation", "package_list", "package_recall"])],
  ["import", new Set(["auto_import"])],
  [
    "extraction",
    new Set([
      "extract_source_note",
      "evidence_unit_request",
      "evidence_unit_response",
      "evidence_units_compiled",
      "draft_deferred",
    ]),
  ],
  ["apply", new Set(["apply_draft", "mutations_selected", "package_add"])],
];

const runTypePhases: Partial<Record<LtmDebugEvent["phase"], DebugRunType>> = {
  import: "import",
  source_note: "extraction",
  extraction: "extraction",
  compiler: "extraction",
  draft: "extraction",
  apply: "apply",
  injection: "recall",
  retrieval: "recall",
};

/** Null for maintenance runs, which are listed under every filter but a type. */
export function operationType(operation: DebugOperation): DebugRunType | null {
  for (const [type, actions] of runTypeActions)
    if (operation.events.some((event) => actions.has(event.action))) return type;
  return runTypePhases[operation.events[0]?.phase ?? "diagnostic"] ?? null;
}

const idList = (value: unknown) =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

/**
 * A background import skips a source that just failed and carries on with the others, so a later run that worked says
 * nothing about it: the failure is settled once later runs of the same chat read every source it failed on. A record
 * without those ids, from before they were kept or with too many to keep, is never settled.
 */
function isFixedByLaterRuns(operationEvents: readonly LtmDebugEvent[], events: readonly LtmDebugEvent[]) {
  const failed = operationEvents.find((event) => event.action === "auto_import" && event.status === "error");
  const open = new Set(idList(failed?.details?.failedSourceIds));
  if (!failed?.chatId || !open.size) return false;
  for (const event of events)
    if (
      event.action === "auto_import" &&
      event.chatId === failed.chatId &&
      event.source === failed.source &&
      event.ts > failed.ts
    )
      for (const id of idList(event.details?.readSourceIds)) open.delete(id);
  return !open.size;
}

/** Whether a run failed, warned, was cut off or never reported finishing, and nothing has settled it since. */
export function operationHasProblem({ events, status }: DebugOperation) {
  return status !== "fixed" && (status === "incomplete" || events.some((event) => eventNeedsAttention(event, events)));
}

type DebugRecallCandidate = { score: number | null; rejectionReason: string | null };
export type DebugMemoryPart =
  ({ kind: "added" | "not_added" } & DebugRecallCandidate) | { kind: "proposed" | "source" | "named" };

/**
 * What a run did with one memory, or null when its records do not name it. Only structured ids count: titles and prose
 * are no evidence, and apply records log change ids, not memory ids.
 */
export function memoryPartInOperation(operation: DebugOperation, memoryId: string): DebugMemoryPart | null {
  const candidate = (key: "selected" | "rejected"): DebugRecallCandidate | null => {
    for (const event of operation.events) {
      const rows = (event.details as Record<string, unknown> | undefined)?.[key];
      const row = Array.isArray(rows)
        ? rows.find((item) => item && typeof item === "object" && (item as { noteId?: unknown }).noteId === memoryId)
        : undefined;
      if (row)
        return {
          score: typeof row.score === "number" && Number.isFinite(row.score) ? row.score : null,
          rejectionReason: typeof row.rejectionReason === "string" ? row.rejectionReason : null,
        };
    }
    return null;
  };
  const added = candidate("selected");
  if (added) return { kind: "added", ...added };
  const rejected = candidate("rejected");
  if (rejected) return { kind: "not_added", ...rejected };
  if (
    operation.events.some((event) => {
      const targets = event.details?.targetNoteIds;
      return Array.isArray(targets) && targets.includes(memoryId);
    })
  )
    return { kind: "proposed" };
  if (operation.events.some((event) => event.sourceNoteId === memoryId)) return { kind: "source" };
  return operation.events.some((event) => event.noteId === memoryId) ? { kind: "named" } : null;
}

/** Whole days between a timestamp's local date and today's: 0 today, 1 yesterday; null when it isn't a date. */
export function daysAgo(timestamp: string, now: number) {
  const then = new Date(timestamp);
  if (Number.isNaN(then.getTime())) return null;
  const today = new Date(now);
  // UTC of the local dates, so a day that is 23 or 25 hours long still counts as one.
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day(today) - day(then)) / 86_400_000);
}

/** Collects the note ids that can appear in an event's rendered text or structured fields. */
export function collectDebugNoteIds(events: readonly LtmDebugEvent[]): string[] {
  const ids = new Set<string>();
  const collectText = (value: unknown) => {
    if (typeof value !== "string") return;
    for (const [token] of value.matchAll(DEBUG_TOKEN_PATTERN)) {
      // ponytail: only multi-segment ids are collected from prose, so ordinary
      // lowercase words are not requested as ids. Single-segment ids in prose
      // stay raw; collect them too if that shows up in practice.
      // Ids are capped at 120 chars (`ltmIdentifierSchema`); a longer prose
      // token would fail the whole batch and blank every title.
      if (!UUID_ONLY_PATTERN.test(token) && token.includes("_") && token.length <= 120) ids.add(token.toLowerCase());
    }
  };
  for (const event of events) {
    if (event.sourceNoteId) ids.add(event.sourceNoteId);
    if (event.noteId) ids.add(event.noteId);
    collectText(event.error?.message);
    collectText(event.message);
    collectText(event.uiSummary);
    const details = event.details;
    if (!details || typeof details !== "object" || Array.isArray(details)) continue;
    collectText((details as Record<string, unknown>).summary);
    if (Array.isArray(details.targetNoteIds))
      for (const id of details.targetNoteIds)
        if (typeof id === "string" && id.length <= 120 && NOTE_ID_ONLY_PATTERN.exec(id)?.[0] === id) ids.add(id);
    for (const key of ["selected", "rejected"] as const) {
      const candidates = (details as Record<string, unknown>)[key];
      if (!Array.isArray(candidates)) continue;
      for (const candidate of candidates) {
        if (
          candidate &&
          typeof candidate === "object" &&
          typeof (candidate as { noteId?: unknown }).noteId === "string"
        )
          ids.add((candidate as { noteId: string }).noteId);
      }
    }
  }
  return [...ids].sort();
}

/** Replaces known note ids with their titles and UUIDs with the internal-record label. */
export function humanizeDebugText(
  text: string,
  titlesByNoteId: ReadonlyMap<string, string>,
  internalRecordLabel: string,
) {
  return text.replace(DEBUG_TOKEN_PATTERN, (token) => {
    if (UUID_ONLY_PATTERN.test(token)) return internalRecordLabel;
    return titlesByNoteId.get(token.toLowerCase()) ?? token;
  });
}
