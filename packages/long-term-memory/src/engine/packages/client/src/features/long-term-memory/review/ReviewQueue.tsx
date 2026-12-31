import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Check, CircleAlert, Link2, PanelRight, Pencil, X } from "lucide-react";
import {
  type LtmConflict,
  type LtmDraftLinkChoice,
  type LtmDraftMutation,
  type LtmDraftPreflightResponse,
  type LtmDraftReviewDraft,
  type LtmDraftReviewResponse,
  type LtmNote,
  type LtmRejectedSuggestionsClearResponse,
  type LtmRejectedSuggestion,
  type LtmRejectedSuggestionsResponse,
  type LtmSavedSubjectIdentityChoice,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { errorMessage, invalidateLtmQueries, queryKeys, request, requestAllNotes, requestNotesByIds } from "../api";
import {
  conflictMatchesSection,
  humanizeLabel,
  labelKeys,
  localizedLabel,
  noteTypeLabel,
  rejectionCanRecover,
  rejectionReasonKey,
  reviewCodeText,
} from "../display-labels";
import {
  addKeepsSavedText,
  keptConflictText,
  locateConflict,
  settleMutationConflict,
  storedConflictPatch,
  type ConflictChoice,
} from "./conflict-settle";
import {
  Button,
  Chip,
  type ChipTone,
  confirm,
  controlHeight,
  JoinedSwitch,
  lockedActionProps,
  pressedButtonStyle,
  RetryButton,
  Spinner,
  StatusSurface,
  revealFocusUnderStickyBar,
} from "../shared-controls";
import type { LongTermMemoryDestinationProps } from "../types";
import type { PickerItem } from "../picker";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { LtmWorkspace, ltmBoundedListCss, ltmBoxCss, type LtmWorkspacePane } from "../LtmWorkspace";
import { getLtmActiveKeywords } from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import IdentityRepairItem from "./IdentityRepairItem";
import RejectedSuggestions, { type RejectedReextract, type RejectedSource } from "./SkippedSuggestions";
import SuggestionList, { AttentionChip, type SuggestionListSource } from "./SuggestionList";
import SubjectIdentityReview from "./SubjectIdentityReview";
import { ambiguousLinkDetails, type AmbiguousLinkDiagnostic } from "./review-queue-ambiguous-link";
import {
  acceptedMutationIds,
  buildPersistedReviewState,
  buildReviewRows,
  cleanupPersistedReviewStates,
  dispositionLabels,
  draftDisplayTitle,
  draftReviewContextFingerprint,
  draftReviewFingerprint,
  groupByDraft,
  humanizeReviewText,
  linkChoiceKey,
  mutationDisplayLabel,
  readableSectionText,
  mutationFingerprint,
  mutationLabels,
  mutationHasOverlongText,
  mutationProposedText,
  noteDisplayTitle,
  parsePersistedLinkChoice,
  parsePersistedMutation,
  readPersistedReviewState,
  reviewStateStorageKey,
  sameMutation,
  selectedEditIsValid,
  writePersistedReviewState,
} from "./review-state";
import type { ReviewRow } from "./review-state";
import { visibleEvidence } from "./evidence-tags";
import { MutationEditor, importanceOptions, isEditableMutation } from "./MutationEditor";
import { AmbiguousLinkChoice, ConflictValue, ReviewBox, ReviewProgress } from "./ReviewControls";
import SourceResults from "./SourceResults";

type ApplyDraftResponse = {
  appliedMutationIds: string[];
  skippedMutationIds: string[];
  autoIncludedMutationIds: string[];
  indexRebuild: { status: "not_requested" | "pending" | "succeeded" } | { status: "failed"; error: string };
};

type PreflightRow = LtmDraftPreflightResponse["rows"][number];
type AcceptRequest = {
  draftId: string;
  mutationIds: string[];
  editedMutations: LtmDraftMutation[];
  linkChoices: LtmDraftLinkChoice[];
};

type SkipDraftResponse = {
  mutationIds: string[];
};

type ReviewAction = "accept" | "skip";

type BatchResult = {
  action: "accepted" | "skipped";
  phase: "preflight" | "complete";
  ready: number;
  completed: number;
  failed: number;
  remaining: number;
  autoIncluded: number;
  indexRebuildFailures: string[];
  messages: string[];
  cascadeMutationLabels: string[];
  savedMemoryIds: string[];
  failedMutationIds: string[];
  failedDraftIds: string[];
  completedMutationIds: string[];
  blockedMutationIds: string[];
};

const CONFLICT_PREVIEW_LIMIT = 3;
// Under this a suggestion is shaky; the compiler marks the same changes as more than low risk.
const LOW_CONFIDENCE = 0.85;

type ReviewView = "waiting" | "person" | "rejected";

/** A question asked in place, where the buttons that raised it were. */
type Question = {
  /** The suggestions it would act on. */
  rows?: string[];
  /** The rejected suggestions it counted, for a question about clearing them. */
  rejected?: string;
  at: "bulk" | `single:${string}` | `clear:${string}`;
  title: string;
  message: string;
  confirmLabel: string;
  resolve: (confirmed: boolean) => void;
};

function QuestionBox({
  question,
  cancelLabel,
  boxed = true,
  onAnswer,
}: {
  question: Question;
  cancelLabel: string;
  /** False where the question is already a part of a titled box, so no box sits in another. */
  boxed?: boolean;
  onAnswer: (confirmed: boolean) => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  useEffect(() => cancelRef.current?.focus(), [question]);
  return (
    <div
      role="group"
      aria-label={question.title}
      aria-describedby={messageId}
      data-ltm-review-question
      className={`space-y-2 p-3 text-xs ${boxed ? "rounded-lg border border-[var(--foreground)]/40" : ""}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onAnswer(false);
      }}
    >
      <p className="font-semibold">{question.title}</p>
      <p id={messageId} className="break-words">
        {question.message}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button destructive data-ltm-review-question-confirm onClick={() => onAnswer(true)}>
          {question.confirmLabel}
        </Button>
        <Button ref={cancelRef} data-ltm-review-question-cancel onClick={() => onAnswer(false)}>
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}

// The page itself is never a control: a click that does not focus its button (Safari) leaves the body active.
const focusable = (element: HTMLElement | null): element is HTMLElement =>
  Boolean(
    element?.isConnected &&
    element !== document.body &&
    element !== document.documentElement &&
    !element.matches(":disabled") &&
    element.getClientRects().length,
  );

const freshnessLabel: Record<string, string> = {
  fresh: "ui.longTermMemory.reviewqueue.fresh",
  hashless: "ui.longTermMemory.reviewqueue.contextUnbound",
  stale: "ui.longTermMemory.reviewqueue.stale",
  missing: "ui.longTermMemory.reviewqueue.sourceMissing",
  invalid: "ui.longTermMemory.reviewqueue.sourceInvalid",
  superseded: "ui.longTermMemory.reviewqueue.superseded",
  invalidated: "ui.longTermMemory.reviewqueue.invalidated",
  not_pending: "ui.longTermMemory.reviewqueue.notPending",
};

// Fresh is the normal state, so it reads as plain text. A state that needs attention follows DESIGN.md: the warning
// border (no hue) for stale or replaced drafts, destructive for a missing or invalid source. The text stays at full
// strength, because the accent and muted tokens miss 4.5:1 at this size.
function freshnessTone(freshness: string): ChipTone {
  if (freshness === "fresh") return "plain";
  if (freshness === "missing" || freshness === "invalid" || freshness === "invalidated") return "critical";
  if (freshness === "stale" || freshness === "superseded" || freshness === "not_pending") return "warning";
  return "neutral";
}

function isAbortError(error: unknown) {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

// Every part is a whole sentence so a translator can reorder words and punctuation inside it.
function batchResultSentences(
  result: BatchResult,
  localizeUi: ReturnType<typeof useLtmTranslation>["t"],
  locale: string,
) {
  const pick = (count: number, one: string, other: string) =>
    selectLtmPluralForm(locale, count) === "one" ? one : other;
  const endSentence = (text: string) => (/[.!?…。！？]$/u.test(text.trim()) ? text.trim() : `${text.trim()}.`);
  const sentences = [
    result.phase === "preflight"
      ? localizeUi("ui.longTermMemory.reviewqueue.preflightSummary", {
          ready: result.ready,
          blocked: result.blockedMutationIds.length,
        })
      : localizeUi(
          result.action === "accepted"
            ? result.failed
              ? pick(
                  result.completed,
                  "ui.longTermMemory.reviewqueue.appliedSummaryOne",
                  "ui.longTermMemory.reviewqueue.appliedSummary",
                )
              : pick(
                  result.completed,
                  "ui.longTermMemory.reviewqueue.addedAllOne",
                  "ui.longTermMemory.reviewqueue.addedAll",
                )
            : result.failed
              ? pick(
                  result.completed,
                  "ui.longTermMemory.reviewqueue.discardedSummaryOne",
                  "ui.longTermMemory.reviewqueue.discardedSummary",
                )
              : pick(
                  result.completed,
                  "ui.longTermMemory.reviewqueue.discardedAllOne",
                  "ui.longTermMemory.reviewqueue.discardedAll",
                ),
          { completed: result.completed, failed: result.failed },
        ),
  ];
  // A check's own sentence already counts the blocked ones.
  if (result.phase !== "preflight" && result.blockedMutationIds.length)
    sentences.push(
      localizeUi("ui.longTermMemory.reviewqueue.blockedBeforeApply", { count: result.blockedMutationIds.length }),
    );
  if (result.remaining)
    sentences.push(
      localizeUi(
        pick(
          result.remaining,
          "ui.longTermMemory.reviewqueue.otherPendingOne",
          "ui.longTermMemory.reviewqueue.otherPending",
        ),
        { count: result.remaining },
      ),
    );
  if (result.autoIncluded)
    sentences.push(
      localizeUi(
        pick(
          result.autoIncluded,
          "ui.longTermMemory.reviewqueue.dependenciesIncludedAutomaticallyOne",
          "ui.longTermMemory.reviewqueue.dependenciesIncludedAutomatically",
        ),
        { count: result.autoIncluded },
      ),
    );
  if (result.indexRebuildFailures.length)
    sentences.push(
      endSentence(
        localizeUi("ui.longTermMemory.reviewqueue.changesWereSavedButTheIndexRebuildFailedValue1", {
          value1: result.indexRebuildFailures.join(" "),
        }),
      ),
    );
  sentences.push(...result.messages.map(endSentence));
  if (result.cascadeMutationLabels.length)
    sentences.push(
      localizeUi(
        pick(
          result.cascadeMutationLabels.length,
          "ui.longTermMemory.reviewqueue.cascadeSkippedMutationsOne",
          "ui.longTermMemory.reviewqueue.cascadeSkippedMutations",
        ),
        { count: result.cascadeMutationLabels.length, labels: result.cascadeMutationLabels.join(", ") },
      ),
    );
  return sentences;
}

function recoveryLabel(
  recovery: NonNullable<LtmDraftReviewDraft["candidateRejections"][number]["recovery"]>,
  localizeUi: ReturnType<typeof useLtmTranslation>["t"],
  noteById: ReadonlyMap<string, LtmNote>,
) {
  // Kind and name only: the memory's type label and its title. Never an id, section key or status.
  const note = recovery.noteId ? noteById.get(recovery.noteId) : undefined;
  const type = recovery.noteType ?? note?.type;
  const kind = type ? noteTypeLabel(type, localizeUi) : "";
  const name = note?.title?.trim() ?? "";
  if (kind && name) return localizeUi("ui.longTermMemory.reviewqueue.recoveryDestinationNamed", { kind, name });
  return kind || name || localizeUi("ui.longTermMemory.reviewqueue.reviewRejectedCandidate");
}

function savedIdentityChoiceLabel(
  choice: LtmSavedSubjectIdentityChoice,
  localizeUi: ReturnType<typeof useLtmTranslation>["t"],
) {
  if (choice.action === "skip") return localizeUi("ui.longTermMemory.reviewqueue.skipIdentityParticipant");
  if (choice.action === "different") return localizeUi("ui.longTermMemory.reviewqueue.differentIdentity");
  return choice.subject.ref?.id ?? choice.subject.key;
}

export default function ReviewQueue({
  props,
  onDirtyChange,
  onSaveRequest,
  onOpenMemory,
  onOpenVault,
  onOpenSources,
  onOpenExtractionSettings,
  onRecoverCandidate,
  reviewSourceNoteId,
}: LongTermMemoryDestinationProps) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const queryClient = useQueryClient();
  // The source a link into Review asked for: its first suggestion opens, or its results when nothing waits.
  const [focusSourceId, setFocusSourceId] = useState(reviewSourceNoteId ?? null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resultsSourceId, setResultsSourceId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [view, setView] = useState<ReviewView>("waiting");
  const [rejectedVisited, setRejectedVisited] = useState(false);
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [foldedIds, setFoldedIds] = useState<Set<string>>(new Set());
  const [question, setQuestion] = useState<Question | null>(null);
  const questionRef = useRef<Question | null>(null);
  const [samePerson, setSamePerson] = useState({ pairs: 0, shown: false });
  const onSamePersonChange = useCallback((pairs: number, shown: boolean) => setSamePerson({ pairs, shown }), []);
  const [mobilePane, setMobilePane] = useState<LtmWorkspacePane>("navigator");
  // Stays as the user left it while the page is open.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // What the user chose for each settled conflict, by mutation id. The check that listed the conflict is cleared once
  // the choice is saved, so the row keeps this line to say which text it kept.
  const [settledConflicts, setSettledConflicts] = useState<
    Map<string, Array<{ field: string; text: string | null; added?: boolean }>>
  >(new Map());
  const [settlingConflict, setSettlingConflict] = useState(false);
  const reviewRef = useRef<HTMLElement>(null);
  const batchBarRef = useRef<HTMLDivElement>(null);

  // Focuses the first of these that is on screen, after React has drawn the change.
  const focusSoon = (...selectors: string[]) =>
    requestAnimationFrame(() => {
      for (const selector of selectors) {
        const target = reviewRef.current?.querySelector<HTMLElement>(selector);
        if (!focusable(target ?? null)) continue;
        target!.focus({ preventScroll: true });
        target!.scrollIntoView?.({ block: "nearest" });
        return;
      }
    });
  // Scrolls it into view once React has drawn it.
  const revealSoon = (selector: string) =>
    requestAnimationFrame(() => reviewRef.current?.querySelector(selector)?.scrollIntoView({ block: "nearest" }));
  const answer = (confirmed: boolean, ...returnTo: string[]) => {
    const asked = questionRef.current;
    questionRef.current = null;
    setQuestion(null);
    asked?.resolve(confirmed);
    if (!confirmed) focusSoon(...returnTo);
  };
  const ask = (next: Omit<Question, "resolve">) =>
    new Promise<boolean>((resolve) => {
      questionRef.current?.resolve(false);
      questionRef.current = { ...next, resolve };
      setQuestion(questionRef.current);
    });
  const dropQuestion = () => {
    if (questionRef.current) answer(false);
  };
  useEffect(() => () => questionRef.current?.resolve(false), []);

  useEffect(() => {
    setFocusSourceId(reviewSourceNoteId ?? null);
    if (!reviewSourceNoteId) return;
    // A link names what to open, so a phone shows that and not the list.
    setMobilePane("workbench");
    setOpenId(null);
    setResultsSourceId(null);
    setEditingId(null);
    setConflictsOnly(false);
    setView("waiting");
    setFoldedIds((current) => new Set([...current].filter((id) => id !== reviewSourceNoteId)));
  }, [reviewSourceNoteId]);
  const review = useQuery({
    queryKey: queryKeys.review,
    queryFn: () => request<LtmDraftReviewResponse>("/drafts/review?includeInvalidated=true"),
  });
  const rejectedSuggestions = useQuery({
    queryKey: queryKeys.rejectedSuggestions,
    queryFn: () => request<LtmRejectedSuggestionsResponse>("/rejected-suggestions"),
  });
  const savedIdentityChoices = useQuery({
    queryKey: queryKeys.savedIdentityChoices,
    queryFn: () => request<LtmRejectedSuggestionsResponse>("/rejected-suggestions?includeResolved=true"),
  });
  // A rejected list that failed to load must not hold back the names and texts the waiting suggestions need.
  const rejectedSettled = rejectedSuggestions.isSuccess || rejectedSuggestions.isError;
  const contextNoteIds = useMemo(() => {
    const ids = new Set<string>();
    for (const source of review.data?.sources ?? []) {
      ids.add(source.sourceNoteId);
      source.targets.forEach((target) => {
        if (target.rows.some((row) => row.disposition !== "new")) ids.add(target.noteId);
      });
    }
    for (const suggestion of rejectedSuggestions.data?.suggestions ?? []) {
      ids.add(suggestion.source.sourceNoteId);
      if (suggestion.candidate.recovery?.noteId) ids.add(suggestion.candidate.recovery.noteId);
    }
    for (const suggestion of savedIdentityChoices.data?.suggestions ?? []) {
      ids.add(suggestion.source.sourceNoteId);
    }
    return [...ids].sort();
  }, [rejectedSuggestions.data?.suggestions, savedIdentityChoices.data?.suggestions, review.data?.sources]);
  const notes = useQuery({
    queryKey: [...queryKeys.notes, "review-context", contextNoteIds],
    queryFn: ({ signal }) => requestNotesByIds<LtmNote>(contextNoteIds, signal, true),
    enabled: review.isSuccess && rejectedSettled,
    // A changed id list keeps the last context on screen; Accept stays off until the new one loads.
    placeholderData: keepPreviousData,
  });
  const noteById = useMemo(() => new Map((notes.data ?? []).map((note) => [note.id, note])), [notes.data]);
  // The link picker lists saved memories, read once a row with a link editor (a new memory or a link) is open.
  const linkEditorOpen = useMemo(
    () =>
      (review.data?.sources ?? []).some((source) =>
        source.drafts.some(({ draft }) =>
          draft.mutations.some(
            (mutation) =>
              editingId === mutation.id && (mutation.kind === "create_note" || mutation.kind === "add_link"),
          ),
        ),
      ),
    [review.data?.sources, editingId],
  );
  const linkTargetNotes = useQuery({
    queryKey: [...queryKeys.notes, "review-link-targets"],
    queryFn: () => requestAllNotes<LtmNote>("/notes?"),
    enabled: linkEditorOpen,
  });
  const linkTargetItems = useMemo<PickerItem[]>(
    () =>
      (linkTargetNotes.data ?? [])
        .filter((note) => note.type !== "source")
        .map((note) => ({
          id: note.id,
          kind: "memory" as const,
          label: note.title?.trim() || localizeUi("ui.longTermMemory.memoryvault.untitledMemory"),
          comment: noteTypeLabel(note.type, localizeUi),
        })),
    [linkTargetNotes.data, localizeUi],
  );
  const linkTitleById = useMemo(() => new Map(linkTargetItems.map((item) => [item.id, item.label])), [linkTargetItems]);
  const reviewContextBusy =
    review.isSuccess && rejectedSettled && !notes.isError && (!notes.isSuccess || notes.isFetching);
  const reviewContextLoading = reviewContextBusy && !notes.isSuccess;
  const reviewContextRefreshing = reviewContextBusy && !reviewContextLoading;
  const reviewContextFailed = notes.isError;
  const reviewContextReady = notes.isSuccess && !notes.isFetching && !notes.isPlaceholderData;
  const missingContextTitle = reviewContextFailed
    ? localizeUi("ui.longTermMemory.reviewqueue.memoryContextUnavailable")
    : reviewContextBusy
      ? localizeUi("ui.longTermMemory.reviewqueue.loadingMemoryContext")
      : localizeUi("ui.longTermMemory.reviewqueue.untitledMemory");
  const sourceIds = useMemo(
    () => [
      ...new Set([
        ...(review.data?.sources ?? []).map((source) => source.sourceNoteId),
        ...(rejectedSuggestions.data?.suggestions ?? []).map((suggestion) => suggestion.source.sourceNoteId),
        ...(savedIdentityChoices.data?.suggestions ?? []).map((suggestion) => suggestion.source.sourceNoteId),
      ]),
    ],
    [rejectedSuggestions.data?.suggestions, savedIdentityChoices.data?.suggestions, review.data?.sources],
  );
  // "Deleted source" is a claim about the notes, so it waits for a loaded context that lacks the id.
  const sourceDisplayTitle = (id: string) =>
    noteById.has(id)
      ? noteDisplayTitle(noteById.get(id), missingContextTitle)
      : reviewContextReady
        ? localizeUi("ui.longTermMemory.reviewqueue.missingSourceTitle")
        : missingContextTitle;
  const sourceTitleHint = (id: string) => (noteById.has(id) ? undefined : id);
  /** Where a rejected suggestion would go, worded the same wherever it is shown. */
  const rejectedDestination = (item: LtmRejectedSuggestion) =>
    item.candidate.recovery
      ? recoveryLabel(item.candidate.recovery, localizeUi, noteById)
      : localizeUi("ui.longTermMemory.reviewqueue.reviewAndCorrectSuggestion");
  const needsSourceReextraction = (sourceId: string) =>
    Boolean(
      review.data?.sources
        .find((source) => source.sourceNoteId === sourceId)
        ?.drafts.some(
          (item) =>
            item.blockReasons.length > 0 ||
            ["stale", "missing", "invalid", "superseded", "not_pending"].includes(item.freshness),
        ),
    );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editedById, setEditedById] = useState<Map<string, LtmDraftMutation>>(new Map());
  const [linkChoicesById, setLinkChoicesById] = useState<Map<string, LtmDraftLinkChoice>>(new Map());
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(new Set());
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [reviewStateHydrated, setReviewStateHydrated] = useState<string | null>(null);
  const [running, setRunning] = useState<"accept" | "skip" | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [preflightRows, setPreflightRows] = useState<Map<string, PreflightRow>>(new Map());
  const [preflightByDraftId, setPreflightByDraftId] = useState<Map<string, LtmDraftPreflightResponse>>(new Map());
  const [preflightKey, setPreflightKey] = useState<string | null>(null);
  const [runMutationIds, setRunMutationIds] = useState<ReadonlySet<string>>(new Set());
  const [identityDirtyIds, setIdentityDirtyIds] = useState<Set<string>>(new Set());
  const identitySaveRequestsRef = useRef(new Map<string, () => Promise<boolean>>());
  const [clearingSourceId, setClearingSourceId] = useState<string | null>(null);
  const [extractingSourceId, setExtractingSourceId] = useState<string | null>(null);
  const [reviewStateMessage, setReviewStateMessage] = useState<string | null>(null);
  const [reviewStatePersisted, setReviewStatePersisted] = useState(true);
  const batchControllerRef = useRef<AbortController | null>(null);
  // A run keeps focus on the control that started it. When that control is gone (an applied or
  // discarded row, or an emptied selection) or disabled (a blocked row), focus moves to the row
  // now at the first acted row's place, else to the result (a clean run has none: its outcome is a toast), else
  // to the first control left in the queue. Acted rows stay on screen until the queue reloads, so they are
  // skipped. Focus the user moved elsewhere stays.
  const runFocusRef = useRef<{ trigger: HTMLElement | null; index: number; acted: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    const pending = runFocusRef.current;
    const root = reviewRef.current;
    if (!pending || !root) return;
    const { trigger, index, acted } = pending;
    const active = document.activeElement;
    const focusLost = !active || active === document.body || active === trigger;
    if (focusable(trigger) && active !== trigger && running !== null && focusLost) {
      trigger.focus({ preventScroll: true });
      return;
    }
    if (focusable(trigger) && active === trigger) return;
    if (!focusLost || focusable(trigger)) {
      runFocusRef.current = null;
      return;
    }
    // Focus moves on only once something was added or discarded, so a failed run does not leave its suggestion.
    if (running !== null && ![...acted].some((id) => reviewedIds.has(id))) return;
    const toggles = [...root.querySelectorAll<HTMLElement>("[data-ltm-review-mutation-toggle]")].filter(
      (toggle) => focusable(toggle) && !acted.has(toggle.dataset.ltmReviewMutationToggle ?? ""),
    );
    // An acted suggestion stays open until the queue reloads, and its title would take focus with it when it goes.
    const title = acted.has(openIdRef.current ?? "")
      ? null
      : root.querySelector<HTMLElement>("[data-ltm-review-open-title]");
    const next =
      toggles[Math.min(index, toggles.length - 1)] ??
      (focusable(title) ? title : null) ??
      root.querySelector<HTMLElement>("[data-ltm-review-result]") ??
      (running === null
        ? (root.querySelector<HTMLElement>('[data-ltm-review-view][aria-pressed="true"]') ??
          (focusable(root) ? root : null))
        : null);
    // With every row acted on, a run that is still going has no result to land on yet.
    if (!next && running !== null) return;
    runFocusRef.current = null;
    next?.focus({ preventScroll: true });
  }, [running, reviewedIds, review.data]);
  const selectedIdsRef = useRef(selectedIds);
  const editedByIdRef = useRef(editedById);
  const linkChoicesByIdRef = useRef(linkChoicesById);
  const reviewDataRef = useRef(review.data);
  const reviewDataSignatureRef = useRef<string | null>(null);
  const reviewStateHydratedRef = useRef<string | null>(null);
  // The saved-state key of the chat whose own accept, discard or re-extract run is refetching: that refetch is not an
  // outside change. Keyed so a chat switch before the refetch lands still reads the new chat's saved state.
  const ownReviewChangeRef = useRef<string | null>(null);
  const persistenceTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const persistReviewStateSnapshotRef = useRef<(key: string, chatId: string | null | undefined) => boolean>(() => true);
  const flushReviewStateRef = useRef<() => boolean>(() => true);
  const reviewStateKey = reviewStateStorageKey(props.chatId);
  const onIdentityDirtyChange = useCallback((suggestionId: string, dirty: boolean) => {
    setIdentityDirtyIds((current) => {
      const next = new Set(current);
      if (dirty) next.add(suggestionId);
      else next.delete(suggestionId);
      return next;
    });
  }, []);
  const onIdentityRegisterSave = useCallback((suggestionId: string, save: (() => Promise<boolean>) | null) => {
    if (save) identitySaveRequestsRef.current.set(suggestionId, save);
    else identitySaveRequestsRef.current.delete(suggestionId);
  }, []);
  const onIdentityResolved = useCallback(
    (skipped: boolean) =>
      toast.success(
        localizeUi(
          skipped
            ? "ui.longTermMemory.reviewqueue.identitySuggestionSkipped"
            : "ui.longTermMemory.reviewqueue.identitySuggestionResolved",
        ),
      ),
    [localizeUi],
  );
  const reviewDataSignature = useMemo(
    () =>
      review.data
        ? JSON.stringify(
            review.data.sources.flatMap((source) =>
              source.drafts.map((item) => [item.draft.id, draftReviewFingerprint(item)]),
            ),
          )
        : null,
    [review.data],
  );
  selectedIdsRef.current = selectedIds;
  editedByIdRef.current = editedById;
  linkChoicesByIdRef.current = linkChoicesById;
  reviewDataRef.current = review.data;
  reviewDataSignatureRef.current = reviewDataSignature;
  reviewStateHydratedRef.current = reviewStateHydrated;

  const persistReviewStateSnapshot = (key: string, chatId: string | null | undefined) => {
    const state = buildPersistedReviewState(
      reviewDataRef.current,
      reviewDataSignatureRef.current,
      reviewStateHydratedRef.current,
      key,
      chatId,
      selectedIdsRef.current,
      editedByIdRef.current,
      linkChoicesByIdRef.current,
    );
    if (!state) return true;
    const persisted = writePersistedReviewState(key, state);
    if (mountedRef.current) {
      setReviewStatePersisted(persisted === "ok");
      if (persisted !== "ok")
        setReviewStateMessage(
          localizeUi(
            persisted === "unavailable"
              ? "ui.longTermMemory.reviewqueue.reviewStateUnavailable"
              : "ui.longTermMemory.reviewqueue.reviewStateSaveFailed",
          ),
        );
    }
    return persisted === "ok";
  };
  const flushReviewState = () => {
    if (persistenceTimerRef.current !== null) {
      window.clearTimeout(persistenceTimerRef.current);
      persistenceTimerRef.current = null;
    }
    return persistReviewStateSnapshot(reviewStateKey, props.chatId);
  };
  persistReviewStateSnapshotRef.current = persistReviewStateSnapshot;
  flushReviewStateRef.current = flushReviewState;

  useEffect(() => {
    setSelectedIds(new Set());
    setEditedById(new Map());
    setSettledConflicts(new Map());
    setLinkChoicesById(new Map());
    setReviewedIds(new Set());
    setResult(null);
    setReviewStateHydrated(null);
    setReviewStateMessage(null);
    setPreflightRows(new Map());
    setPreflightByDraftId(new Map());
    setPreflightKey(null);
    setOpenId(null);
    setResultsSourceId(null);
    setEditingId(null);
    setConflictsOnly(false);
    questionRef.current?.resolve(false);
    questionRef.current = null;
    setQuestion(null);
  }, [props.chatId]);
  useEffect(() => {
    if (!review.isSuccess) return;
    cleanupPersistedReviewStates();
  }, [review.isSuccess]);
  useEffect(
    () => () => {
      batchControllerRef.current?.abort();
      batchControllerRef.current = null;
    },
    [],
  );
  useEffect(() => {
    const key = reviewStateKey;
    const chatId = props.chatId;
    return () => {
      if (persistenceTimerRef.current !== null) {
        window.clearTimeout(persistenceTimerRef.current);
        persistenceTimerRef.current = null;
      }
      persistReviewStateSnapshotRef.current(key, chatId);
    };
  }, [props.chatId, reviewStateKey]);
  useEffect(() => {
    const handlePageHide = () => flushReviewStateRef.current();
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, []);
  useEffect(() => {
    if (!identityDirtyIds.size && (reviewStatePersisted || (!editedById.size && !linkChoicesById.size))) {
      onSaveRequest?.(null);
      return;
    }
    onSaveRequest?.(async () => {
      for (const save of identitySaveRequestsRef.current.values()) {
        if (!(await save())) return false;
      }
      return flushReviewStateRef.current();
    });
    return () => onSaveRequest?.(null);
  }, [editedById.size, identityDirtyIds.size, linkChoicesById.size, onSaveRequest, reviewStatePersisted]);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );
  useEffect(() => {
    setPreflightRows(new Map());
    setPreflightByDraftId(new Map());
    setPreflightKey(null);
  }, [contextNoteIds, notes.data, notes.isError, notes.isFetching, notes.isSuccess]);

  useEffect(() => {
    if (!review.isSuccess) return;
    if (!reviewDataSignature) {
      setReviewStatePersisted(writePersistedReviewState(reviewStateKey, null) === "ok");
      setReviewStateHydrated(`${reviewStateKey}:empty`);
      return;
    }
    const hydrationKey = `${reviewStateKey}:${reviewDataSignature}`;
    if (reviewStateHydrated === hydrationKey) return;
    const ownChange = ownReviewChangeRef.current === reviewStateKey;
    ownReviewChangeRef.current = null;
    if (ownChange) {
      const pendingIds = new Set(
        review.data.sources.flatMap((source) =>
          source.drafts.flatMap((item) => {
            if (item.draft.status !== "pending") return [];
            const applied = new Set(item.draft.appliedMutationIds ?? []);
            return item.draft.mutations.filter((mutation) => !applied.has(mutation.id)).map((mutation) => mutation.id);
          }),
        ),
      );
      setSelectedIds((current) => new Set([...current].filter((id) => pendingIds.has(id))));
      setEditedById((current) => new Map([...current].filter(([id]) => pendingIds.has(id))));
      setLinkChoicesById((current) => new Map([...current].filter(([, choice]) => pendingIds.has(choice.mutationId))));
      setReviewStateHydrated(hydrationKey);
      return;
    }
    if (selectedIds.size || editedById.size || linkChoicesById.size) {
      setSelectedIds(new Set());
      setEditedById(new Map());
      setSettledConflicts(new Map());
      setLinkChoicesById(new Map());
      setReviewStateMessage(localizeUi("ui.longTermMemory.reviewqueue.savedReviewStateDiscarded"));
      setReviewStateHydrated(hydrationKey);
      return;
    }
    const persistedResult = readPersistedReviewState(reviewStateKey, props.chatId ?? null);
    const persisted = persistedResult.state;
    const restoredSelectedIds = new Set<string>();
    const restoredEdits = new Map<string, LtmDraftMutation>();
    const restoredLinkChoices = new Map<string, LtmDraftLinkChoice>();
    let discardedState = false;
    const currentDrafts = new Map(
      review.data.sources.flatMap((source) => source.drafts.map((item) => [item.draft.id, item] as const)),
    );
    for (const [draftId, saved] of Object.entries(persisted?.drafts ?? {})) {
      const current = currentDrafts.get(draftId);
      if (
        !current ||
        current.draft.status !== "pending" ||
        saved.draftFingerprint !== draftReviewFingerprint(current) ||
        saved.contextFingerprint !== draftReviewContextFingerprint(current)
      ) {
        discardedState = true;
        continue;
      }
      const appliedMutationIds = new Set(current.draft.appliedMutationIds ?? []);
      const pendingMutations = current.draft.mutations.filter((mutation) => !appliedMutationIds.has(mutation.id));
      const currentMutationIds = new Set(pendingMutations.map((mutation) => mutation.id));
      const currentMutations = new Map(pendingMutations.map((mutation) => [mutation.id, mutation] as const));
      const savedMutationFingerprints = new Map(saved.mutationFingerprints);
      saved.selectedIds.forEach((id) => {
        if (!currentMutationIds.has(id)) return;
        if (savedMutationFingerprints.get(id) !== mutationFingerprint(currentMutations.get(id)!)) discardedState = true;
        else restoredSelectedIds.add(id);
      });
      for (const [id, mutation] of saved.editedMutations) {
        if (!currentMutationIds.has(id)) continue;
        if (savedMutationFingerprints.get(id) !== mutationFingerprint(currentMutations.get(id)!)) {
          discardedState = true;
          continue;
        }
        const parsed = parsePersistedMutation(mutation);
        if (parsed?.id === id) restoredEdits.set(id, parsed);
        else discardedState = true;
      }
      for (const [key, choice] of saved.linkChoices ?? []) {
        const parsed = parsePersistedLinkChoice(choice);
        if (!parsed || !currentMutationIds.has(parsed.mutationId)) {
          discardedState = true;
          continue;
        }
        if (
          savedMutationFingerprints.get(parsed.mutationId) !==
          mutationFingerprint(currentMutations.get(parsed.mutationId)!)
        ) {
          discardedState = true;
          continue;
        }
        if (parsed.mutationId === key.split("\u0000", 1)[0]) restoredLinkChoices.set(key, parsed);
        else discardedState = true;
      }
    }
    setSelectedIds(restoredSelectedIds);
    setEditedById(restoredEdits);
    setLinkChoicesById(restoredLinkChoices);
    setReviewStateMessage(
      persistedResult.error
        ? localizeUi(
            persistedResult.error === "unavailable"
              ? "ui.longTermMemory.reviewqueue.reviewStateUnavailable"
              : "ui.longTermMemory.reviewqueue.reviewStateSaveFailed",
          )
        : discardedState
          ? localizeUi("ui.longTermMemory.reviewqueue.savedReviewStateDiscarded")
          : null,
    );
    setReviewStatePersisted(!discardedState && !persistedResult.error);
    setReviewStateHydrated(hydrationKey);
  }, [
    localizeUi,
    props.chatId,
    review.isSuccess,
    review.data,
    reviewDataSignature,
    reviewStateHydrated,
    reviewStateKey,
    selectedIds.size,
    editedById.size,
    linkChoicesById.size,
  ]);

  useEffect(() => {
    if (!review.isSuccess || !reviewDataSignature || reviewStateHydrated !== `${reviewStateKey}:${reviewDataSignature}`)
      return;
    if (persistenceTimerRef.current !== null) window.clearTimeout(persistenceTimerRef.current);
    persistenceTimerRef.current = window.setTimeout(() => {
      persistenceTimerRef.current = null;
      flushReviewStateRef.current();
    }, 250);
    return () => {
      if (persistenceTimerRef.current !== null) {
        window.clearTimeout(persistenceTimerRef.current);
        persistenceTimerRef.current = null;
      }
    };
  }, [
    editedById,
    linkChoicesById,
    review.isSuccess,
    reviewDataSignature,
    reviewStateHydrated,
    reviewStateKey,
    selectedIds,
  ]);

  const { rowByMutationId, rows } = useMemo(() => buildReviewRows(review.data), [review.data]);
  const mutationDisplayLabels = useMemo(
    () =>
      new Map(
        rows.flatMap((row) => [
          [row.mutation.id, mutationDisplayLabel(row.mutation, noteById, localizeUi)] as const,
          ...(row.mutation.kind === "create_note"
            ? [
                [
                  row.mutation.note.id,
                  row.mutation.note.title || localizeUi("ui.longTermMemory.reviewqueue.thisMemory"),
                ] as const,
              ]
            : []),
        ]),
      ),
    [localizeUi, noteById, rows],
  );
  const replacementEntries = useMemo(() => {
    const replacements = new Map<string, string>([
      ...[...noteById].map(
        ([id, note]) =>
          [
            id,
            noteDisplayTitle(
              note,
              note.type === "source"
                ? localizeUi("ui.longTermMemory.reviewqueue.thisSource")
                : localizeUi("ui.longTermMemory.reviewqueue.thisMemory"),
            ),
          ] as const,
      ),
      ...mutationDisplayLabels,
    ]);
    const ids = [...replacements.keys()].sort((left, right) => right.length - left.length);
    return {
      replacements,
      pattern: ids.length
        ? new RegExp(ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|"), "gu")
        : undefined,
    };
  }, [localizeUi, mutationDisplayLabels, noteById]);
  const humanizeText = (text: string) =>
    humanizeReviewText(
      text,
      noteById,
      replacementEntries.pattern,
      replacementEntries.replacements,
      localizeUi("ui.longTermMemory.reviewqueue.sourcePrefix"),
      missingContextTitle,
    );
  // A link reads as `Caused by "<title>"`, never "caused_by timeline_..._4c7b": the relation has a label and the
  // target is a saved memory or one created in this draft, both named by `replacements`.
  const linkText = (relation: string, target: string, aspect?: string) =>
    `${localizedLabel(relation, localizeUi, labelKeys.relation)} "${
      replacementEntries.replacements.get(target) ??
      linkTitleById.get(target) ??
      localizeUi("ui.longTermMemory.reviewqueue.linkedMemoryFallback")
    }"${aspect ? ` (${humanizeLabel(aspect)})` : ""}`;
  // A change's name: a section reads as its own name, the other kinds through the locale.
  const changeLabel = (change: { kind: string; key: string }) =>
    change.kind === "section"
      ? humanizeLabel(change.key)
      : change.kind === "keywords"
        ? localizeUi("ui.longTermMemory.memoryvault.keywords")
        : change.kind === "link"
          ? localizeUi("ui.longTermMemory.reviewqueue.changeKindLink")
          : change.kind === "status"
            ? localizeUi("ui.longTermMemory.reviewqueue.changeKindStatus")
            : change.kind === "subjects"
              ? localizeUi("ui.longTermMemory.reviewqueue.changeKindSubjects")
              : change.kind === "title"
                ? localizeUi("ui.longTermMemory.reviewqueue.changeKindTitle")
                : humanizeLabel(change.kind);
  const changeAfterText = (change: { kind: string; key: string; after: string }) => {
    const split = change.key.indexOf(":");
    if (change.kind !== "link" || split < 0) return change.after;
    const relation = change.key.slice(0, split);
    const target = change.key.slice(split + 1);
    const aspectPrefix = `${relation} ${target} (`;
    const aspect =
      change.after.startsWith(aspectPrefix) && change.after.endsWith(")")
        ? change.after.slice(aspectPrefix.length, -1)
        : undefined;
    return linkText(relation, target, aspect);
  };
  const reviewDraftTitle = (item: LtmDraftReviewDraft) => draftDisplayTitle(item, localizeUi);
  useEffect(
    () =>
      onDirtyChange?.(
        identityDirtyIds.size > 0 || (!reviewStatePersisted && (editedById.size > 0 || linkChoicesById.size > 0)),
      ),
    [editedById.size, identityDirtyIds.size, linkChoicesById.size, onDirtyChange, reviewStatePersisted],
  );
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const drafts = useMemo(
    () =>
      new Map(
        (review.data?.sources ?? []).flatMap((source) =>
          source.drafts.map((item) => [item.draft.id, { item, sourceNoteId: source.sourceNoteId }] as const),
        ),
      ),
    [review.data],
  );
  // Everything waiting, in the order the list shows it: by source, then run, then the memory it changes.
  const queue = useMemo(
    () =>
      (review.data?.sources ?? []).flatMap((source) =>
        source.drafts.flatMap((item) => {
          const applied = new Set(item.draft.appliedMutationIds ?? []);
          const projected = source.targets.flatMap((target) =>
            target.rows.filter((row) => row.draftId === item.draft.id).map((row) => row.mutation.id),
          );
          const seen = new Set(projected);
          return [...projected, ...item.draft.mutations.map((mutation) => mutation.id).filter((id) => !seen.has(id))]
            .filter((id) => !applied.has(id))
            .map((id) => rowByMutationId.get(id)!);
        }),
      ),
    [review.data, rowByMutationId],
  );
  // A projected preview is stale once any change to the same memory in the same run has been edited.
  const staleProjections = new Set(
    queue.filter((row) => editedById.has(row.mutation.id)).map((row) => `${row.draftId}:${row.targetId}`),
  );
  const selectedRows = queue.filter((row) => selectedIds.has(row.mutation.id));
  const eligibleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const source of review.data?.sources ?? []) {
      if (!noteById.has(source.sourceNoteId)) continue;
      for (const item of source.drafts) {
        if (item.freshness !== "fresh" || item.blockReasons.length) continue;
        for (const mutation of item.draft.mutations) {
          if (!item.draft.appliedMutationIds?.includes(mutation.id)) ids.add(mutation.id);
        }
      }
    }
    return ids;
  }, [noteById, review.data]);
  const eligibleSelectedRows = selectedRows.filter((row) => eligibleIds.has(row.mutation.id));
  const skippableDraftIds = useMemo(
    () =>
      new Set(
        (review.data?.sources ?? []).flatMap((source) =>
          source.drafts.filter((item) => item.draft.status === "pending").map((item) => item.draft.id),
        ),
      ),
    [review.data],
  );
  const skippableSelectedRows = selectedRows.filter((row) => skippableDraftIds.has(row.draftId));
  // Unsaved identity choices lock Re-extract and Clear rejected, which would replace what is being chosen about;
  // they stay focusable and point at one reason node instead of dropping keyboard focus with `disabled`.
  const identityLocked = identityDirtyIds.size > 0;
  const identityLockReasonId = "ltm-review-identity-lock-reason";
  const invalidSelectedEdits = eligibleSelectedRows.filter((row) => {
    const edited = editedById.get(row.mutation.id);
    return edited ? !selectedEditIsValid(edited) : false;
  });
  // Why the batch Accept is off, when the bar itself does not already say so.
  const batchAcceptReason = invalidSelectedEdits.length
    ? localizeUi(
        selectLtmPluralForm(locale, invalidSelectedEdits.length) === "one"
          ? "ui.longTermMemory.reviewqueue.invalidEditedMutationOne"
          : "ui.longTermMemory.reviewqueue.invalidEditedMutationOther",
        {
          count: invalidSelectedEdits.length,
          labels: invalidSelectedEdits
            .map(
              (row) =>
                mutationDisplayLabels.get(row.mutation.id) ?? localizeUi("ui.longTermMemory.reviewqueue.editedChange"),
            )
            .join(", "),
        },
      )
    : selectedRows.length && !eligibleSelectedRows.length && reviewContextReady
      ? localizeUi("ui.longTermMemory.reviewqueue.acceptNoEligibleSelection")
      : null;
  const reviewMutationIds = useMemo(
    () =>
      new Set(
        review.data?.sources.flatMap((source) =>
          source.drafts.flatMap((item) =>
            item.draft.mutations
              .filter((mutation) => !item.draft.appliedMutationIds?.includes(mutation.id))
              .map((mutation) => mutation.id),
          ),
        ) ?? [],
      ),
    [review.data],
  );
  const blockedDraftCount = (source: { sourceNoteId: string; drafts: { blockReasons: unknown[] }[] }) =>
    source.drafts.filter(
      (item) => item.blockReasons.length || (reviewContextReady && !noteById.has(source.sourceNoteId)),
    ).length;
  const blockedSourceIds = new Set(
    review.data?.sources.filter((source) => blockedDraftCount(source) > 0).map((source) => source.sourceNoteId),
  );
  const reviewProgress = {
    sources: review.data?.counts.sources ?? 0,
    pending: reviewMutationIds.size,
    blocked: review.data?.sources.reduce((count, source) => count + blockedDraftCount(source), 0) ?? 0,
  };
  // The filter ends when nothing is blocked any more, so a later blocked suggestion does not arrive pre-filtered.
  // A context refresh can make the count dip, so only a ready context may clear it.
  useEffect(() => {
    if (reviewContextReady && !reviewProgress.blocked) setBlockedOnly(false);
  }, [reviewContextReady, reviewProgress.blocked]);
  // While the memory list reloads the count can dip, so the filter holds until the context is ready again.
  const blockedFilterActive = blockedOnly && (reviewProgress.blocked > 0 || !reviewContextReady);
  /** The conflicts that stop this change: the check's own once it has run, else what the memory already holds. */
  const conflictsOf = (row: ReviewRow): LtmConflict[] => {
    const preflight = preflightRows.get(row.mutation.id);
    if (preflight && (preflight.status === "ready" || preflight.conflicts.length))
      return preflight.conflicts.filter((conflict) => conflict.resolution === "pending");
    const mutation = editedById.get(row.mutation.id) ?? row.mutation;
    const own = mutation.kind === "create_note" ? (mutation.note.conflicts ?? []) : [];
    const stored = noteById.get(mutation.kind === "create_note" ? mutation.note.id : mutation.noteId)?.conflicts ?? [];
    return [
      ...new Map(
        [...stored, ...own]
          .filter((conflict) => conflict.resolution === "pending")
          .map((conflict) => [`${conflict.field}\u0000${conflict.proposed}`, conflict] as const),
      ).values(),
    ];
  };
  const conflictIds = new Set(queue.filter((row) => conflictsOf(row).length).map((row) => row.mutation.id));
  // A suggestion that still needs a text choice cannot be added yet, so it is not counted as ready.
  const readyCount = [...eligibleIds].filter((id) => !conflictIds.has(id)).length;
  const rowBlocked = (row: ReviewRow) =>
    preflightRows.get(row.mutation.id)?.status === "blocked" ||
    (reviewContextReady && !eligibleIds.has(row.mutation.id));
  const listed = queue.filter(
    (row) =>
      (!conflictsOnly || conflictIds.has(row.mutation.id)) &&
      (!blockedFilterActive || blockedSourceIds.has(row.sourceNoteId)),
  );
  const openRow = resultsSourceId
    ? undefined
    : (queue.find((row) => row.mutation.id === openId) ??
      listed.find((row) => row.sourceNoteId === focusSourceId) ??
      listed[0]);
  const activeSourceId = resultsSourceId ?? openRow?.sourceNoteId ?? null;
  const allSelected = listed.length > 0 && listed.every((row) => selectedIds.has(row.mutation.id));
  const someSelected = !allSelected && listed.some((row) => selectedIds.has(row.mutation.id));
  // A selected suggestion that still needs a text choice stays out of Add, so it does not hold up the others. The
  // open suggestion's own Add is off for the same reason, even when a check would take the change as it is.
  const addableSelectedRows = eligibleSelectedRows.filter((row) => !conflictIds.has(row.mutation.id));
  // Add on the open suggestion checks that one alone, which says nothing about the ticked ones.
  const checkCoversSelection =
    result?.phase === "preflight" && addableSelectedRows.every((row) => preflightRows.has(row.mutation.id));
  // The count on Add after a check: what it found ready, less the ready ones that still need a choice.
  const checkedReadyCount =
    checkCoversSelection && result
      ? result.ready -
        selectedRows.filter(
          (row) => conflictIds.has(row.mutation.id) && preflightRows.get(row.mutation.id)?.status === "ready",
        ).length
      : null;
  // Ticked rows the list is not showing: filtered out, or under a folded source.
  const hiddenSelectedCount = selectedRows.filter(
    (row) => !listed.some((candidate) => candidate.mutation.id === row.mutation.id) || foldedIds.has(row.sourceNoteId),
  ).length;
  const hiddenSelectedText = hiddenSelectedCount
    ? localizeUi(
        selectLtmPluralForm(locale, hiddenSelectedCount) === "one"
          ? "ui.longTermMemory.reviewqueue.hiddenSelectedOne"
          : "ui.longTermMemory.reviewqueue.hiddenSelectedOther",
        { count: hiddenSelectedCount },
      )
    : null;
  const preflightApplyDisabled = checkCoversSelection && result?.ready === 0;
  const batchAcceptDisabled = !addableSelectedRows.length || invalidSelectedEdits.length > 0 || preflightApplyDisabled;
  const runBusy = !reviewContextReady || running !== null;

  // What is open right now, for a run that finishes after the user has moved on.
  const openIdRef = useRef<string | undefined>(undefined);
  openIdRef.current = openRow?.mutation.id;
  const editingIdRef = useRef(editingId);
  editingIdRef.current = editingId;
  const listedRef = useRef(listed);
  listedRef.current = listed;

  // The suggestion shown first stays open when a refresh reorders the queue.
  useEffect(() => {
    if (reviewContextReady && openRow && !queue.some((row) => row.mutation.id === openId))
      setOpenId(openRow.mutation.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRow?.mutation.id, openId, reviewContextReady]);

  // A bulk question names a fixed set of rows, so it goes when the selection or what the list shows changes, or one
  // of those rows leaves the queue. A confirm can only act on exactly what the question said.
  const bulkScope = `${[...selectedIds].sort().join()}|${conflictsOnly}|${blockedFilterActive}`;
  useEffect(() => {
    if (questionRef.current?.at === "bulk") dropQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkScope]);
  useEffect(() => {
    if (question?.rows?.some((id) => !queue.some((row) => row.mutation.id === id))) dropQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question, queue]);
  // Clear rejected is locked while identity choices are unsaved, including a question already asked.
  useEffect(() => {
    if (identityLocked && question?.at.startsWith("clear:")) dropQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityLocked, question]);
  const rejectedIn = (sourceId: string) =>
    (rejectedSuggestions.data?.suggestions ?? []).filter((item) => item.source.sourceNoteId === sourceId);
  const idsOf = (items: LtmRejectedSuggestion[]) => items.map((item) => item.id).join();
  // It says how many suggestions it clears, so it also goes when an extraction changes them.
  useEffect(() => {
    if (!question?.at.startsWith("clear:")) return;
    const sourceId = question.at.slice("clear:".length);
    if (question.rejected === idsOf(rejectedIn(sourceId))) return;
    dropQuestion();
    focusRejected(sourceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question, rejectedSuggestions.data]);

  const clearPreflight = () => {
    setPreflightRows(new Map());
    setPreflightByDraftId(new Map());
    setPreflightKey(null);
    // A preflight summary goes stale with the selection or an edit. A finished run's result, with its
    // failures and index-rebuild warning, stays until the next run.
    setResult((current) => (current?.phase === "preflight" ? null : current));
  };

  // Nothing waits in the source a link asked for, so show what was done with it.
  useEffect(() => {
    if (!focusSourceId || !reviewContextReady || !rejectedSuggestions.isSuccess) return;
    if (queue.some((row) => row.sourceNoteId === focusSourceId) || !sourceIds.includes(focusSourceId)) return;
    setResultsSourceId(focusSourceId);
    setFocusSourceId(null);
  }, [focusSourceId, queue, rejectedSuggestions.isSuccess, reviewContextReady, sourceIds]);
  useEffect(() => {
    if (resultsSourceId && review.isSuccess && rejectedSuggestions.isSuccess && !sourceIds.includes(resultsSourceId))
      setResultsSourceId(null);
  }, [rejectedSuggestions.isSuccess, resultsSourceId, review.isSuccess, sourceIds]);
  // A check's summary and lines belong to where it was run, unless a selection still spans sources.
  useEffect(() => {
    if (selectedIdsRef.current.size) return;
    clearPreflight();
  }, [activeSourceId]);

  const toggleSelection = (id: string) => {
    clearPreflight();
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateMutation = (original: LtmDraftMutation, next: LtmDraftMutation, forceEdit = false) => {
    setEditedById((current) => {
      const updated = new Map(current);
      if (!forceEdit && sameMutation(original, next)) updated.delete(original.id);
      else updated.set(original.id, next);
      return updated;
    });
    clearPreflight();
  };

  const updateLinkChoice = (
    mutation: LtmDraftMutation,
    diagnostic: AmbiguousLinkDiagnostic,
    selectedTarget: string | null,
  ) => {
    const details = ambiguousLinkDetails(diagnostic);
    if (!details) return;
    const key = linkChoiceKey(mutation.id, details.linkTarget, details.linkRelation);
    setLinkChoicesById((current) => {
      const next = new Map(current);
      if (selectedTarget) {
        next.set(key, {
          mutationId: mutation.id,
          linkTarget: details.linkTarget,
          linkRelation: details.linkRelation as LtmDraftLinkChoice["linkRelation"],
          selectedTarget,
        });
      } else next.delete(key);
      return next;
    });
    clearPreflight();
  };

  const invalidClosureEditIds = (applicableRows: readonly ReviewRow[], allRows: readonly ReviewRow[] = rows) => {
    const invalidIds: string[] = [];
    for (const [draftId, selectedDraftRows] of groupByDraft(applicableRows)) {
      const draftRows = allRows
        .filter((row) => row.draftId === draftId)
        .map((row) => ({
          ...row,
          mutation: editedById.get(row.mutation.id) ?? row.mutation,
        }));
      const acceptedIds = acceptedMutationIds(
        draftRows,
        selectedDraftRows.map((row) => row.mutation.id),
      );
      for (const id of acceptedIds) {
        const edited = editedById.get(id);
        if (edited && !selectedEditIsValid(edited)) invalidIds.push(id);
      }
    }
    return invalidIds;
  };

  const buildAcceptRequests = (applicableRows: readonly ReviewRow[], allRows: readonly ReviewRow[]): AcceptRequest[] =>
    [...groupByDraft(applicableRows)].map(([draftId, selectedDraftRows]) => {
      const draftRows = allRows
        .filter((row) => row.draftId === draftId)
        .map((row) => ({ ...row, mutation: editedById.get(row.mutation.id) ?? row.mutation }));
      const mutationIds = [
        ...acceptedMutationIds(
          draftRows,
          selectedDraftRows.map((row) => row.mutation.id),
        ),
      ].sort();
      return {
        draftId,
        mutationIds,
        editedMutations: [...editedById].filter(([id]) => mutationIds.includes(id)).map(([, edited]) => edited),
        linkChoices: [...linkChoicesById]
          .filter(([, choice]) => mutationIds.includes(choice.mutationId))
          .map(([, choice]) => choice),
      };
    });

  const acceptRequestKey = (requests: AcceptRequest[]) =>
    JSON.stringify(
      requests.map((request) => ({
        draftId: request.draftId,
        mutationIds: request.mutationIds,
        editedMutations: request.editedMutations,
        linkChoices: request.linkChoices,
      })),
    );

  // `single` is the open suggestion's own Discard, which asks right there; every other discard asks above the list.
  const confirmDiscard = (applicableRows: readonly ReviewRow[], single: boolean) => {
    const message = localizeUi(
      applicableRows.length === 1
        ? "ui.longTermMemory.reviewqueue.discardProposalDescription"
        : "ui.longTermMemory.reviewqueue.discardSelectedDescription",
      {
        count: applicableRows.length,
        title: mutationDisplayLabel(applicableRows[0]?.mutation, noteById, localizeUi),
        dependent: localizeUi("ui.longTermMemory.reviewqueue.discardDependentWarning"),
      },
    );
    if (!single) {
      // The list it asks above is only in this view, and the result with Retry failed stays in every view.
      setView("waiting");
      setMobilePane("navigator");
    }
    return ask({
      at: single ? `single:${applicableRows[0]!.mutation.id}` : "bulk",
      rows: applicableRows.map((row) => row.mutation.id),
      title: localizeUi(
        applicableRows.length === 1
          ? "ui.longTermMemory.reviewqueue.discardProposalTitle"
          : "ui.longTermMemory.reviewqueue.discardSelectedTitle",
      ),
      message: !single && hiddenSelectedText ? `${message} ${hiddenSelectedText}` : message,
      confirmLabel: localizeUi("ui.longTermMemory.reviewqueue.discard"),
    });
  };

  const runBatch = async (
    action: ReviewAction,
    explicitRows?: ReviewRow[],
    allRows: readonly ReviewRow[] = rows,
    allRowByMutationId: ReadonlyMap<string, ReviewRow> = rowByMutationId,
    retrying = false,
  ) => {
    const applicableRows = explicitRows ?? (action === "accept" ? addableSelectedRows : skippableSelectedRows);
    // Each draft is sent on its own and may hold one of several changes, so the server is told they come together.
    const bulk = applicableRows.length > 1;
    // The run controls use `aria-disabled` so they keep focus; this blocks a second run that
    // starts before React re-renders them.
    if (!applicableRows.length || batchControllerRef.current) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const actedIds = new Set(applicableRows.map((row) => row.mutation.id));
    const rowToggles = [
      ...(reviewRef.current?.querySelectorAll<HTMLElement>("[data-ltm-review-mutation-toggle]") ?? []),
    ].filter(focusable);
    const focusIndex = Math.max(
      0,
      rowToggles.findIndex((toggle) => actedIds.has(toggle.dataset.ltmReviewMutationToggle ?? "")),
    );
    if (action === "accept" && (!reviewContextReady || applicableRows.some((row) => !noteById.has(row.sourceNoteId))))
      return;
    const invalidEditIds = action === "accept" ? invalidClosureEditIds(applicableRows, allRows) : [];
    if (invalidEditIds.length) {
      setResult({
        action: "accepted",
        phase: "preflight",
        ready: 0,
        completed: 0,
        failed: invalidEditIds.length,
        remaining: 0,
        autoIncluded: 0,
        indexRebuildFailures: [],
        messages: [
          localizeUi(
            selectLtmPluralForm(locale, invalidEditIds.length) === "one"
              ? "ui.longTermMemory.reviewqueue.invalidEditedMutationOne"
              : "ui.longTermMemory.reviewqueue.invalidEditedMutationOther",
            {
              count: invalidEditIds.length,
              labels: invalidEditIds
                .map((id) => mutationDisplayLabels.get(id) ?? localizeUi("ui.longTermMemory.reviewqueue.editedChange"))
                .join(", "),
            },
          ),
        ],
        cascadeMutationLabels: [],
        savedMemoryIds: [],
        failedMutationIds: invalidEditIds,
        failedDraftIds: [...new Set(applicableRows.map((row) => row.draftId))],
        completedMutationIds: [],
        blockedMutationIds: [],
      });
      revealSoon("[data-ltm-review-result]");
      return;
    }
    const openedAtStart = openIdRef.current;
    const single =
      action === "skip" &&
      !retrying &&
      explicitRows?.length === 1 &&
      explicitRows[0]!.mutation.id === openRow?.mutation.id;
    if (action === "skip" && !(await confirmDiscard(applicableRows, single))) return;
    // A second Skip can confirm while the first run already started.
    if (batchControllerRef.current) return;
    runFocusRef.current = { trigger, index: focusIndex, acted: actedIds };
    const acceptRequests = action === "accept" ? buildAcceptRequests(applicableRows, allRows) : [];
    const requestKey = action === "accept" ? acceptRequestKey(acceptRequests) : null;
    const controller = new AbortController();
    batchControllerRef.current = controller;
    // The apply phase reads the check it just made, not the state the check wrote (stale until the next render).
    let preflightMap = preflightByDraftId;
    if (action === "accept" && preflightKey !== requestKey) {
      setRunning("accept");
      setRunMutationIds(actedIds);
      setResult(null);
      const preflights = new Map<string, LtmDraftPreflightResponse>();
      const nextRows = new Map<string, PreflightRow>();
      const blockedMutationIds = new Set<string>();
      const messages: string[] = [];
      const failedMutationIds = new Set<string>();
      // A clean check goes straight on to adding; anything blocked or failed stops here for the user.
      let addNow = false;
      try {
        for (const requestBody of acceptRequests) {
          try {
            const response = await request<LtmDraftPreflightResponse>(
              `/drafts/${requestBody.draftId}/preflight`,
              "POST",
              {
                mutationIds: requestBody.mutationIds,
                ...(requestBody.editedMutations.length ? { editedMutations: requestBody.editedMutations } : {}),
                ...(requestBody.linkChoices.length ? { linkChoices: requestBody.linkChoices } : {}),
                bulk,
              },
              controller.signal,
            );
            preflights.set(requestBody.draftId, response);
            response.rows.forEach((row) => nextRows.set(row.mutationId, row));
            response.blockedMutationIds.forEach((id) => blockedMutationIds.add(id));
          } catch (error) {
            if (isAbortError(error)) return;
            requestBody.mutationIds.forEach((id) => failedMutationIds.add(id));
            messages.push(
              localizeUi("ui.longTermMemory.reviewqueue.draftActionFailed", {
                message: errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")),
              }),
            );
          }
          if (controller.signal.aborted) return;
        }
        setPreflightByDraftId(preflights);
        setPreflightRows(nextRows);
        setPreflightKey(messages.length ? null : requestKey);
        const toRead = [...nextRows.values()].filter(
          (row) => row.status === "blocked" || row.conflicts.some((conflict) => conflict.resolution === "pending"),
        );
        // Show the first one to read, unless the user has moved to another suggestion or is editing.
        if (
          toRead.length &&
          openIdRef.current === openedAtStart &&
          !editingIdRef.current &&
          !toRead.some((row) => row.mutationId === openedAtStart)
        ) {
          setOpenId(toRead[0]!.mutationId);
          setResultsSourceId(null);
        }
        setResult({
          action: "accepted",
          phase: "preflight",
          ready: [...preflights.values()].reduce((sum, response) => sum + response.readyMutationIds.length, 0),
          completed: 0,
          failed: failedMutationIds.size,
          // Everything asked for was checked, and the counts above already say what became of it.
          remaining: 0,
          autoIncluded: [...preflights.values()].reduce(
            (sum, response) => sum + response.autoIncludedMutationIds.length,
            0,
          ),
          indexRebuildFailures: [],
          messages: retrying
            ? [localizeUi("ui.longTermMemory.reviewqueue.retryPreflightReady"), ...messages]
            : messages,
          cascadeMutationLabels: [],
          savedMemoryIds: [],
          failedMutationIds: [...failedMutationIds],
          failedDraftIds: [],
          completedMutationIds: [],
          blockedMutationIds: [...blockedMutationIds],
        });
        preflightMap = preflights;
        // Only a plain clean check goes straight on to adding. Conflicts, linked changes added automatically, or a
        // different outcome than the row promised stop here so the preflight lines are read first.
        addNow =
          !retrying &&
          !messages.length &&
          !blockedMutationIds.size &&
          [...preflights.values()].every((response) => !response.autoIncludedMutationIds.length) &&
          applicableRows.every((row) => {
            const checked = nextRows.get(row.mutation.id);
            return (
              checked?.status === "ready" &&
              !checked.conflicts.some((conflict) => conflict.resolution === "pending") &&
              checked.disposition === row.disposition
            );
          });
      } finally {
        if (!addNow && !controller.signal.aborted && batchControllerRef.current === controller) {
          batchControllerRef.current = null;
          setRunning(null);
        }
      }
      if (!addNow) {
        revealSoon("[data-ltm-review-result]");
        return;
      }
    }
    setRunning(action);
    setRunMutationIds(actedIds);
    setResult(null);
    const completedIds = new Set<string>();
    const remainingIds = new Set<string>();
    const failedIds = new Set<string>();
    const failedDraftIds = new Set<string>();
    const autoIncludedIds = new Set<string>();
    const indexRebuildFailures: string[] = [];
    const messages: string[] = [];
    const cascadeMutationLabels = new Set<string>();
    const blockedMutationIds = new Set<string>();
    try {
      for (const [draftId, draftRows] of groupByDraft(applicableRows)) {
        const mutationIds = draftRows.map((row) => row.mutation.id);
        try {
          if (action === "accept") {
            const preflight = preflightMap.get(draftId);
            if (!preflight) throw new Error(localizeUi("ui.longTermMemory.reviewqueue.preflightMissing"));
            preflight.blockedMutationIds.forEach((id) => blockedMutationIds.add(id));
            const readyIds = new Set(preflight.readyMutationIds);
            if (!readyIds.size) continue;
            const requestBody = acceptRequests.find((request) => request.draftId === draftId)!;
            const response = await request<ApplyDraftResponse>(
              `/drafts/${draftId}/accept`,
              "POST",
              {
                mutationIds: [...readyIds],
                ...(requestBody.editedMutations.length
                  ? { editedMutations: requestBody.editedMutations.filter((mutation) => readyIds.has(mutation.id)) }
                  : {}),
                ...(requestBody.linkChoices.length
                  ? { linkChoices: requestBody.linkChoices.filter((choice) => readyIds.has(choice.mutationId)) }
                  : {}),
                bulk,
              },
              controller.signal,
            );
            const applied = new Set(response.appliedMutationIds);
            const skipped = new Set(response.skippedMutationIds);
            response.skippedMutationIds.forEach((id) => remainingIds.add(id));
            readyIds.forEach((id) => {
              if (applied.has(id)) completedIds.add(id);
              else if (skipped.has(id)) return;
              else failedIds.add(id);
            });
            response.autoIncludedMutationIds.forEach((id) => autoIncludedIds.add(id));
            response.autoIncludedMutationIds.forEach((id) => {
              if (applied.has(id)) completedIds.add(id);
            });
            if (response.indexRebuild.status === "failed") indexRebuildFailures.push(response.indexRebuild.error);
          } else {
            const response = await request<SkipDraftResponse>(
              `/drafts/${draftId}/skip`,
              "POST",
              { mutationIds },
              controller.signal,
            );
            const deleted = new Set(response.mutationIds);
            response.mutationIds.forEach((id) => {
              completedIds.add(id);
              if (!mutationIds.includes(id)) {
                cascadeMutationLabels.add(
                  mutationDisplayLabels.get(id) ?? localizeUi("ui.longTermMemory.reviewqueue.dependentChange"),
                );
              }
            });
            mutationIds.forEach((id) => {
              if (!deleted.has(id)) failedIds.add(id);
            });
          }
          if (mutationIds.some((id) => failedIds.has(id))) failedDraftIds.add(draftId);
        } catch (error) {
          if (isAbortError(error)) return;
          const failedRequestIds =
            action === "accept" ? new Set(preflightMap.get(draftId)?.readyMutationIds ?? []) : new Set(mutationIds);
          failedRequestIds.forEach((id) => failedIds.add(id));
          if (failedRequestIds.size) failedDraftIds.add(draftId);
          messages.push(
            localizeUi("ui.longTermMemory.reviewqueue.draftActionFailed", {
              message: errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")),
            }),
          );
        }
        if (controller.signal.aborted) return;
      }
      setSelectedIds((current) => {
        const next = new Set(current);
        completedIds.forEach((id) => next.delete(id));
        return next;
      });
      setEditedById((current) => {
        const next = new Map(current);
        completedIds.forEach((id) => next.delete(id));
        return next;
      });
      setReviewedIds((current) => new Set([...current, ...completedIds]));
      setPreflightKey(null);
      // The check has been acted on, so its "ready" lines are out of date. What still needs reading stays.
      setPreflightRows(
        (current) =>
          new Map(
            [...current].filter(
              ([id, row]) =>
                !completedIds.has(id) &&
                (row.status === "blocked" || row.conflicts.some((conflict) => conflict.resolution === "pending")),
            ),
          ),
      );
      // Move on only when the suggestion open now was one of those done: to the one after it in the list, else
      // the one before. With none left, a phone goes back to the list.
      const openNow = openIdRef.current;
      if (openNow && completedIds.has(openNow)) {
        const shown = listedRef.current;
        const at = shown.findIndex((row) => row.mutation.id === openNow);
        const waits = (row: ReviewRow) => !completedIds.has(row.mutation.id);
        const next = shown.slice(at + 1).find(waits) ?? shown.slice(0, Math.max(at, 0)).reverse().find(waits);
        setOpenId(next?.mutation.id ?? null);
        setEditingId(null);
        if (next) revealSoon("[data-ltm-review-open-title]");
        else setMobilePane("navigator");
      }
      if (completedIds.size) setFocusSourceId(null);
      const outcome: BatchResult = {
        action: action === "accept" ? "accepted" : "skipped",
        phase: "complete",
        ready: 0,
        completed: completedIds.size,
        failed: failedIds.size,
        remaining: remainingIds.size,
        autoIncluded: autoIncludedIds.size,
        indexRebuildFailures,
        messages,
        cascadeMutationLabels: [...cascadeMutationLabels],
        failedMutationIds: [...failedIds],
        failedDraftIds: [...failedDraftIds],
        completedMutationIds: [...completedIds],
        savedMemoryIds:
          action === "accept"
            ? [
                ...new Set(
                  [...completedIds].flatMap((id) => {
                    const currentRow = allRowByMutationId.get(id);
                    return currentRow ? [currentRow.targetId] : [];
                  }),
                ),
              ]
            : [],
        blockedMutationIds: [...blockedMutationIds],
      };
      // A run with nothing to retry, review or read in the preflight lines is finished: its outcome is a toast.
      // Failures and blocked rows stay in the result surface, which holds Retry failed and Review failed.
      if (outcome.failed || outcome.blockedMutationIds.length || outcome.messages.length) {
        setResult(outcome);
        revealSoon("[data-ltm-review-result]");
      } else {
        const text = batchResultSentences(outcome, localizeUi, locale).join(" ");
        if (outcome.indexRebuildFailures.length) toast.warning(text, { duration: 12_000 });
        else
          toast.success(
            text,
            outcome.action === "accepted" && outcome.completed && onOpenVault
              ? {
                  action: {
                    label: localizeUi("ui.longTermMemory.reviewqueue.viewSavedMemories"),
                    onClick: () => {
                      const noteId = outcome.savedMemoryIds.length === 1 ? outcome.savedMemoryIds[0] : undefined;
                      if (noteId && onOpenMemory) onOpenMemory(noteId);
                      else onOpenVault();
                    },
                  },
                  duration: 10_000,
                }
              : undefined,
          );
      }
      // A discard that removed nothing leaves focus on the button that asked for it.
      if (action === "skip" && !completedIds.size) {
        runFocusRef.current = null;
        if (!document.activeElement || document.activeElement === document.body)
          focusSoon(
            single
              ? `[data-ltm-review-discard="${applicableRows[0]!.mutation.id}"]`
              : "[data-ltm-review-batch-discard]",
          );
      }
      if (completedIds.size) {
        ownReviewChangeRef.current = reviewStateKey;
        await invalidateLtmQueries(queryClient, [
          queryKeys.review,
          queryKeys.pendingDrafts,
          queryKeys.scopeTargetsRoot,
          queryKeys.localCharactersRoot,
          ...(action === "accept"
            ? [queryKeys.notes, queryKeys.status, queryKeys.integrity, queryKeys.identityRepair, queryKeys.preview]
            : []),
        ]);
      }
    } finally {
      if (!controller.signal.aborted && batchControllerRef.current === controller) {
        batchControllerRef.current = null;
        setRunning(null);
      }
    }
  };

  const retryInFlightRef = useRef(false);
  const retryFailed = async () => {
    if (!result?.failedMutationIds.length || running !== null || retryInFlightRef.current) return;
    const action = result.action === "accepted" ? "accept" : "skip";
    retryInFlightRef.current = true;
    try {
      const refreshed = await review.refetch();
      if (refreshed.error) throw refreshed.error;
      const refreshedRows = buildReviewRows(refreshed.data);
      const pendingMutationIds = new Set(
        refreshed.data?.sources.flatMap((source) =>
          source.drafts
            .filter((item) => item.draft.status === "pending")
            .flatMap((item) =>
              item.draft.mutations
                .filter((mutation) => !item.draft.appliedMutationIds?.includes(mutation.id))
                .map((mutation) => mutation.id),
            ),
        ) ?? [],
      );
      const failedRows = result.failedMutationIds
        .filter((id) => pendingMutationIds.has(id))
        .map((id) => refreshedRows.rowByMutationId.get(id))
        .filter((row): row is ReviewRow => Boolean(row));
      if (!failedRows.length) {
        setResult((current) =>
          current
            ? {
                ...current,
                messages: [...current.messages, localizeUi("ui.longTermMemory.reviewqueue.retryNoLongerNeeded")],
              }
            : current,
        );
        return;
      }
      // Not for a discard: a change of selection takes back the question it is about to ask.
      if (action === "accept")
        setSelectedIds((current) => new Set([...current, ...failedRows.map((row) => row.mutation.id)]));
      const pendingRows = refreshedRows.rows.filter((row) => pendingMutationIds.has(row.mutation.id));
      await runBatch(action, failedRows, pendingRows, refreshedRows.rowByMutationId, true);
    } catch (error) {
      setResult((current) =>
        current
          ? {
              ...current,
              messages: [
                ...current.messages,
                localizeUi("ui.longTermMemory.reviewqueue.draftActionFailed", {
                  message: errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")),
                }),
              ],
            }
          : current,
      );
    } finally {
      retryInFlightRef.current = false;
    }
  };

  const reviewFailed = () => {
    if (!result?.failedDraftIds.length || running !== null) return;
    const row =
      queue.find((candidate) => result.failedMutationIds.includes(candidate.mutation.id)) ??
      rows.find((candidate) => result.failedDraftIds.includes(candidate.draftId));
    if (!row) return;
    openSuggestion(row.mutation.id);
    focusSoon("[data-ltm-review-open-title]");
  };

  const dismissReport = async (item: LtmDraftReviewDraft) => {
    if (dismissingId !== null || running !== null) return;
    const draftId = item.draft.id;
    const invalidated = item.draft.status === "invalidated";
    setDismissingId(draftId);
    try {
      if (invalidated) {
        const title = localizeUi("ui.longTermMemory.reviewqueue.discardInvalidatedDraft");
        const message = localizeUi("ui.longTermMemory.reviewqueue.discardInvalidatedDraftDescription", {
          title: reviewDraftTitle(item),
        });
        if (!(await confirm(props, title, message, title, true))) return;
      }
      setResult(null);
      await request(`/drafts/${draftId}`, "DELETE");
      await invalidateLtmQueries(queryClient, [queryKeys.review, queryKeys.pendingDrafts]);
      // The button that held focus went with the report: go on to what the page shows in its place.
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        reviewRef.current?.focus({ preventScroll: true });
        focusSoon("[data-ltm-review-open-title]");
      });
    } catch (error) {
      toast.error(
        localizeUi(
          invalidated
            ? "ui.longTermMemory.reviewqueue.draftDiscardFailed"
            : "ui.longTermMemory.reviewqueue.reportDismissalFailed",
          {
            message: errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")),
          },
        ),
      );
    } finally {
      setDismissingId(null);
    }
  };

  // The card that held focus is gone: go on to the one after it, else its source, the list or the view's button.
  const focusRejected = (sourceId: string, nextId?: string) =>
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      focusSoon(
        ...(nextId ? [`[data-ltm-skipped-item="${CSS.escape(nextId)}"] button`] : []),
        `[data-ltm-rejected-source="${CSS.escape(sourceId)}"]`,
        "[data-ltm-skipped-list]",
        '[data-ltm-review-view][aria-pressed="true"]',
        "[data-ltm-review-mutation-toggle]",
      );
    });

  const deleteRejectedSuggestion = async (suggestion: LtmRejectedSuggestion) => {
    if (dismissingId !== null || clearingSourceId !== null) return;
    const title = noteById.get(suggestion.source.sourceNoteId)?.title ?? missingContextTitle;
    const confirmed = await confirm(
      props,
      localizeUi("ui.longTermMemory.reviewqueue.deleteRejectedSuggestion"),
      localizeUi("ui.longTermMemory.reviewqueue.deleteRejectedSuggestionDescription", { title }),
      localizeUi("ui.longTermMemory.reviewqueue.discard"),
      true,
    );
    if (!confirmed) return;
    const { sourceNoteId } = suggestion.source;
    const shown =
      rejectedSources.find((source) => source.id === sourceNoteId)?.suggestions.map((item) => item.id) ?? [];
    const at = shown.indexOf(suggestion.id);
    setDismissingId(suggestion.id);
    try {
      await request(`/rejected-suggestions/${encodeURIComponent(suggestion.id)}`, "DELETE");
      // A saved identity choice also drops its pending recovery draft on delete.
      await invalidateLtmQueries(queryClient, [
        queryKeys.rejectedSuggestions,
        ...(suggestion.identityResolution ? [queryKeys.review, queryKeys.pendingDrafts] : []),
      ]);
      toast.success(localizeUi("ui.longTermMemory.reviewqueue.rejectedDiscarded"));
      focusRejected(sourceNoteId, shown[at + 1] ?? shown[at - 1]);
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")));
    } finally {
      setDismissingId(null);
    }
  };

  const clearRejectedSuggestions = async (sourceId: string) => {
    const rejected = rejectedIn(sourceId);
    const count = rejected.length;
    if (!count || clearingSourceId || dismissingId !== null || identityLocked) return;
    const title = noteDisplayTitle(noteById.get(sourceId), humanizeLabel(sourceId));
    const message = localizeUi(
      selectLtmPluralForm(locale, count) === "one"
        ? "ui.longTermMemory.reviewqueue.clearRejectedSuggestionsDescriptionOne"
        : "ui.longTermMemory.reviewqueue.clearRejectedSuggestionsDescription",
      { title, count },
    );
    const clearLabel = localizeUi("ui.longTermMemory.reviewqueue.clearRejectedSuggestions");
    const confirmed = await ask({
      at: `clear:${sourceId}`,
      rejected: idsOf(rejected),
      title: clearLabel,
      message,
      confirmLabel: clearLabel,
    });
    if (!confirmed) return;
    setClearingSourceId(sourceId);
    try {
      const result = await request<LtmRejectedSuggestionsClearResponse>(
        `/rejected-suggestions?sourceNoteId=${encodeURIComponent(sourceId)}`,
        "DELETE",
      );
      await invalidateLtmQueries(queryClient, [queryKeys.rejectedSuggestions]);
      toast.success(
        localizeUi(
          selectLtmPluralForm(locale, result.deletedCount) === "one"
            ? "ui.longTermMemory.reviewqueue.rejectedSuggestionsClearedOne"
            : "ui.longTermMemory.reviewqueue.rejectedSuggestionsClearedOther",
          { count: result.deletedCount, title },
        ),
      );
      focusRejected(sourceId);
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")));
      focusRejected(sourceId);
    } finally {
      setClearingSourceId(null);
    }
  };

  const reextractSource = async (sourceId: string) => {
    if (!sourceId || extractingSourceId || identityLocked) return;
    const editedSourceMutationIds = new Set(
      [...editedById.keys()].filter((id) => rowByMutationId.get(id)?.sourceNoteId === sourceId),
    );
    const sourceMutationIds = new Set(
      rows.filter((row) => row.sourceNoteId === sourceId).map((row) => row.mutation.id),
    );
    if (editedSourceMutationIds.size) {
      const action = localizeUi("ui.longTermMemory.reviewqueue.reExtractSource");
      const confirmed = await confirm(
        props,
        localizeUi("ui.longTermMemory.longtermmemorydetail.discardUnsavedChanges"),
        localizeUi("ui.longTermMemory.memoryvault.changesLostBeforeAction", { action }),
        localizeUi("ui.longTermMemory.longtermmemorydetail.discardChanges"),
        true,
      );
      if (!confirmed) return;
    }
    setExtractingSourceId(sourceId);
    try {
      await request(`/notes/${encodeURIComponent(sourceId)}/extract`, "POST", {});
      ownReviewChangeRef.current = reviewStateKey;
      await invalidateLtmQueries(queryClient, [
        queryKeys.review,
        queryKeys.pendingDrafts,
        queryKeys.rejectedSuggestions,
      ]);
      if (editedSourceMutationIds.size) {
        setEditedById((current) => {
          const next = new Map(current);
          editedSourceMutationIds.forEach((id) => next.delete(id));
          return next;
        });
      }
      setSelectedIds((current) => {
        const next = new Set(current);
        sourceMutationIds.forEach((id) => next.delete(id));
        return next;
      });
      toast.success(localizeUi("ui.longTermMemory.reviewqueue.sourceReextracted"));
    } catch (error) {
      const message = errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.sourceReextractionFailed"));
      // With no extraction model chosen, the toast carries the way to choose one.
      if (onOpenExtractionSettings && (error as { code?: unknown }).code === "ltm_model_configuration")
        toast.error(message, {
          action: {
            label: localizeUi("ui.longTermMemory.reviewqueue.chooseExtractionModel"),
            onClick: onOpenExtractionSettings,
          },
          duration: 10_000,
        });
      else toast.error(message);
    } finally {
      setExtractingSourceId(null);
    }
  };

  // The Re-extract action a rejected card carries: the same handler as the source button, for any source that can be extracted.
  const reextractFor = (sourceNoteId: string): RejectedReextract | undefined =>
    noteById.get(sourceNoteId)?.type === "source"
      ? {
          run: () => void reextractSource(sourceNoteId),
          locked: extractingSourceId !== null || identityLocked,
          busy: extractingSourceId === sourceNoteId,
          lockReasonId: identityLocked ? identityLockReasonId : undefined,
        }
      : undefined;

  // Saves the choice the way the Vault editor does (the conflict gets `resolution: "user_decided"` and the kept text in
  // `existing`) and makes Add follow it (conflict-settle.ts). A conflict carried by the proposed note is settled on the
  // change; one stored on the saved memory is patched on that memory. A conflict whose field names no section can
  // only be marked settled.
  const settleConflict = async (
    row: ReviewRow,
    mutation: LtmDraftMutation,
    conflict: LtmConflict,
    choice: ConflictChoice,
  ) => {
    if (settlingConflict) return;
    const stored = noteById.get(row.targetId);
    const { inStored, inMutation } = locateConflict(conflict, mutation, stored);
    setSettlingConflict(true);
    try {
      // A choice that reached neither list would say "kept" while the conflict stays pending.
      if (!inStored && !inMutation) throw new Error(localizeUi("ui.longTermMemory.reviewqueue.conflictSettleFailed"));
      if (inStored && stored?.conflicts) {
        await request(
          `/notes/${encodeURIComponent(stored.id)}`,
          "PATCH",
          storedConflictPatch(stored, conflict, choice, new Date().toISOString()),
        );
        await invalidateLtmQueries(queryClient, [queryKeys.notes, queryKeys.review, queryKeys.pendingDrafts]);
      }
      if (inMutation) {
        // Built from the edit as it is now, so text typed while the save ran is kept.
        setEditedById((current) =>
          new Map(current).set(
            row.mutation.id,
            settleMutationConflict(current.get(row.mutation.id) ?? row.mutation, conflict, choice, stored),
          ),
        );
      }
      clearPreflight();
      setSettledConflicts((current) =>
        new Map(current).set(row.mutation.id, [
          ...(current.get(row.mutation.id) ?? []),
          {
            field: conflict.field,
            text: keptConflictText(conflict, choice, stored),
            ...(choice === "proposed" && addKeepsSavedText(conflict, mutation, stored) ? { added: true } : {}),
          },
        ]),
      );
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`[data-ltm-review-mutation="${row.mutation.id}"] [data-ltm-review-conflict-kept]`)
          ?.focus(),
      );
    } catch (error) {
      toast.error(errorMessage(error, localizeUi("ui.longTermMemory.reviewqueue.conflictSettleFailed")));
    } finally {
      setSettlingConflict(false);
    }
  };

  const unfold = (sourceId: string) =>
    setFoldedIds((current) =>
      current.has(sourceId) ? new Set([...current].filter((id) => id !== sourceId)) : current,
    );

  const openSuggestion = (id: string) => {
    if (id !== openRow?.mutation.id) {
      setEditingId(null);
      dropQuestion();
    }
    setView("waiting");
    setOpenId(id);
    setResultsSourceId(null);
    setFocusSourceId(null);
    const sourceId = rowByMutationId.get(id)?.sourceNoteId;
    if (sourceId) unfold(sourceId);
    setMobilePane("workbench");
  };

  const openResults = (sourceId: string) => {
    dropQuestion();
    setEditingId(null);
    setFocusSourceId(null);
    if (resultsSourceId === sourceId) {
      setResultsSourceId(null);
      return;
    }
    setResultsSourceId(sourceId);
    setMobilePane("workbench");
    // Where the list stays beside it, focus stays on the pressed button.
    focusSoon(`[data-ltm-review-results="${CSS.escape(sourceId)}"]`, "[data-ltm-review-open-title]");
  };

  const backToList = () => {
    const sourceId = resultsSourceId;
    setMobilePane("navigator");
    setResultsSourceId(null);
    focusSoon(
      sourceId
        ? `[data-ltm-review-results="${CSS.escape(sourceId)}"]`
        : `[data-ltm-review-mutation-toggle="${openRow?.mutation.id}"]`,
      // With nothing open there is no row to go back to.
      '[data-ltm-review-filter="all"]',
    );
  };

  const rowFreshness = (row: ReviewRow) =>
    reviewContextReady && !noteById.has(row.sourceNoteId)
      ? "missing"
      : (drafts.get(row.draftId)?.item.freshness ?? "fresh");

  const rowFacts = (row: ReviewRow) => {
    const mutation = editedById.get(row.mutation.id) ?? row.mutation;
    const targetNote = mutation.kind === "create_note" ? mutation.note : noteById.get(row.targetId);
    const targetTitle = noteDisplayTitle(targetNote, row.targetTitle ?? missingContextTitle);
    const targetType =
      noteById.get(row.targetId)?.type ??
      row.targetType ??
      (mutation.kind === "create_note" ? mutation.note.type : undefined);
    const sectionKeys =
      mutation.kind === "create_note"
        ? Object.keys(mutation.note.sections)
        : mutation.kind === "append_section" || mutation.kind === "update_section"
          ? [mutation.sectionKey]
          : [];
    return {
      mutation,
      targetNote,
      targetTitle,
      targetType,
      sectionKeys,
      sections: sectionKeys.map((key) => humanizeLabel(key)).join(", "),
      subtitle: [
        localizeUi(dispositionLabels[row.disposition]),
        sectionKeys.map((key) => humanizeLabel(key)).join(", ") || localizeUi(mutationLabels[mutation.kind]),
      ].join(" · "),
    };
  };

  const freshnessChip = (freshness: string) =>
    freshness === "fresh" ? null : (
      <Chip data-ltm-freshness={freshness} tone={freshnessTone(freshness)} className="text-[var(--foreground)]">
        {localizeUi(freshnessLabel[freshness])}
      </Chip>
    );

  const rowMarks = (row: ReviewRow) => {
    const freshness = rowFreshness(row);
    const conflicted = conflictIds.has(row.mutation.id);
    const settled = !conflicted && settledConflicts.has(row.mutation.id);
    const unsure = row.mutation.confidence < LOW_CONFIDENCE;
    const blocked = preflightRows.get(row.mutation.id)?.status === "blocked";
    const edited = editedById.has(row.mutation.id);
    if (freshness === "fresh" && !conflicted && !settled && !unsure && !blocked && !edited) return null;
    return (
      <>
        {conflicted ? (
          <AttentionChip data-ltm-review-conflict-mark="">
            {localizeUi("ui.longTermMemory.reviewqueue.conflictMark")}
          </AttentionChip>
        ) : null}
        {settled ? <Chip>{localizeUi("ui.longTermMemory.reviewqueue.choiceMade")}</Chip> : null}
        {edited ? <Chip>{localizeUi("ui.longTermMemory.reviewqueue.editedMark")}</Chip> : null}
        {unsure ? (
          <AttentionChip data-ltm-review-low-confidence="">
            {localizeUi("ui.longTermMemory.reviewqueue.lowConfidence")}
          </AttentionChip>
        ) : null}
        {blocked ? <AttentionChip>{localizeUi("ui.longTermMemory.reviewqueue.sourceHasBlocked")}</AttentionChip> : null}
        {freshnessChip(freshness)}
      </>
    );
  };

  const linkClass =
    "min-h-11 text-left text-xs font-semibold text-[var(--primary)] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

  const renderSuggestion = (row: ReviewRow) => {
    const { mutation, targetNote, targetTitle, targetType, sectionKeys, sections } = rowFacts(row);
    const rowId = row.mutation.id;
    const targetExists = noteById.has(row.targetId);
    const canEditTitle =
      mutation.kind === "create_note" &&
      (row.disposition === "new" || (targetExists && !noteById.get(row.targetId)?.title));
    const edited = editedById.has(rowId);
    const hideProjection = edited || staleProjections.has(`${row.draftId}:${row.targetId}`);
    const valid = selectedEditIsValid(mutation);
    const acceptReasonId = `ltm-review-accept-reason-${rowId}`;
    const previewChanges = hideProjection ? [] : row.changes;
    // Without a preview there is nothing to call out of date.
    const previewStale = hideProjection && row.changes.length > 0;
    const editing = editingId === rowId && isEditableMutation(mutation);
    const preflight = preflightByDraftId.get(row.draftId)?.selectedMutationIds.includes(rowId)
      ? preflightRows.get(rowId)
      : undefined;
    // A check of several together turns down a change that has to be added on its own. That is no reason to stop this
    // suggestion's own Add, which is how to add it.
    const addsOnItsOwn =
      preflight?.status === "blocked" &&
      preflight.blockers.length > 0 &&
      preflight.blockers.every((blocker) => blocker.code === "destructive_disposition_requires_explicit_review");
    const preflightBlocked = preflight?.status === "blocked" && !addsOnItsOwn;
    const conflicts = conflictsOf(row);
    const acceptDisabled = !eligibleIds.has(rowId) || !valid || preflightBlocked || conflicts.length > 0;
    const acceptReason = !valid
      ? localizeUi(
          mutationHasOverlongText(mutation)
            ? "ui.longTermMemory.reviewqueue.acceptNeedsShorterText"
            : "ui.longTermMemory.reviewqueue.acceptNeedsText",
        )
      : preflightBlocked && preflight?.blockers[0]
        ? // The check's own blocker (a conflict, a stale source) says what is stopping the add.
          reviewCodeText(preflight.blockers[0].code, preflight.blockers[0].message, localizeUi, humanizeText)
        : preflightBlocked || (reviewContextReady && !eligibleIds.has(rowId))
          ? localizeUi("ui.longTermMemory.reviewqueue.acceptRowNotEligible")
          : conflicts.length
            ? localizeUi("ui.longTermMemory.reviewqueue.acceptChooseFirst")
            : null;
    // Why the change is risky, from data the review already holds; no reason is known for a plain risk level.
    const riskReasons = [
      conflicts.length ? ("conflict" as const) : null,
      row.diagnostics.some((diagnostic) => diagnostic.code === "suspicious_resolved_thread_create")
        ? ("duplicate" as const)
        : null,
      row.diagnostics.some((diagnostic) => diagnostic.code === "shared_memory_update") ? ("shared" as const) : null,
    ].filter((reason): reason is "conflict" | "duplicate" | "shared" => reason !== null);
    const riskReasonText = {
      conflict: "ui.longTermMemory.reviewqueue.riskReasonConflict",
      duplicate: "ui.longTermMemory.reviewqueue.riskReasonDuplicate",
      shared: "ui.longTermMemory.reviewqueue.riskReasonShared",
    };
    const draft = drafts.get(row.draftId)?.item;
    const freshness = rowFreshness(row);
    const sourceExists = noteById.has(row.sourceNoteId);
    const sourceTitle = sourceDisplayTitle(row.sourceNoteId);
    const displayTitle =
      mutation.kind === "create_note" && targetType === "character"
        ? localizeUi("ui.longTermMemory.reviewqueue.proposedCharacterMemory", { title: targetTitle })
        : targetTitle;
    // ponytail: the client has no scope target names here, so "where" says everywhere / this chat / chosen
    // places from the target note's own scope; a name needs the scope-targets query (a later item).
    const noteScope = targetNote?.scope;
    const scopedChatIds = [...(noteScope?.chatId ? [noteScope.chatId] : []), ...(noteScope?.chatIds ?? [])];
    const scopedElsewhere = Boolean(
      noteScope?.groupId ||
      noteScope?.groupIds?.length ||
      noteScope?.characterIds?.length ||
      noteScope?.personaId ||
      noteScope?.personaIds?.length,
    );
    const whereText = !targetNote
      ? undefined
      : scopedChatIds.length === 0 && !scopedElsewhere
        ? localizeUi("ui.longTermMemory.reviewqueue.whereEverywhere")
        : !scopedElsewhere && props.chatId && scopedChatIds.every((id) => id === props.chatId)
          ? localizeUi("ui.longTermMemory.reviewqueue.whereThisChat")
          : localizeUi("ui.longTermMemory.reviewqueue.wherePlaces");
    const importance =
      mutation.kind === "create_note"
        ? importanceOptions.find((value) =>
            Object.values(mutation.note.sections).some((section) => section.importance === value),
          )
        : mutation.kind === "append_section"
          ? mutation.importance
          : mutation.kind === "update_section"
            ? mutation.section.importance
            : undefined;
    // Imports add internal tags to the evidence (`chat_name:...`); those are never shown.
    // The line under the quotes already names the source.
    const shownEvidence = visibleEvidence(row.mutation.evidence).filter(
      (evidence) => evidence.trim() !== `source_note:${row.sourceNoteId}`,
    );
    const newTexts =
      mutation.kind === "create_note"
        ? sectionKeys.map((key) => ({ key, text: mutation.note.sections[key]!.text }))
        : mutation.kind === "append_section"
          ? [{ key: mutation.sectionKey, text: mutation.text }]
          : mutation.kind === "update_section"
            ? [{ key: mutation.sectionKey, text: mutation.section.text }]
            : [];
    // A conflict's comparison stands in for a section's text only when it shows that same text.
    const plainTexts = newTexts.filter(
      (entry) =>
        !conflicts.some(
          (conflict) =>
            conflictMatchesSection(conflict.field, entry.key) && conflict.proposed.trim() === entry.text.trim(),
        ),
    );
    const savedBefore = previewChanges.filter((change) => change.kind === "section" && change.before);
    // Adding into a saved memory can change its status, subject, keywords or links, and an edit to the text does not
    // undo that, so those stay listed.
    const mergesNote = mutation.kind === "create_note" && targetExists;
    const otherChanges = (mergesNote ? row.changes : previewChanges).filter((change) => change.kind !== "section");
    // What a merge leaves behind where it does not simply add after the saved text.
    const appended = savedBefore.every(
      (change) => change.after !== change.before && change.after.includes(change.before!),
    );
    const linkTextValue =
      mutation.kind === "add_link"
        ? linkText(mutation.link.relation, mutation.link.target, mutation.link.aspect)
        : null;
    const keywords = targetNote ? getLtmActiveKeywords(targetNote) : [];
    const links = [...(targetNote?.links ?? []), ...(mutation.kind === "add_link" ? [mutation.link] : [])].filter(
      (link) => link.relation !== "extracted_from",
    );
    // The other changes this one cannot be added without.
    const dependencies = [
      ...acceptedMutationIds(
        rows.filter((candidate) => candidate.draftId === row.draftId),
        [rowId],
      ),
    ]
      .filter((id) => id !== rowId)
      .map((id) => rowByMutationId.get(id))
      .filter((candidate): candidate is ReviewRow => Boolean(candidate))
      .map((candidate) => rowFacts(candidate).targetTitle);
    const addEffect = localizeUi(
      row.disposition === "new"
        ? "ui.longTermMemory.reviewqueue.acceptCreatesSavedMemory"
        : row.disposition === "merge"
          ? "ui.longTermMemory.reviewqueue.acceptAddsToSavedMemory"
          : "ui.longTermMemory.reviewqueue.acceptReplacesSavedMemory",
    );
    const rowRunning = running === "accept" && runMutationIds.has(rowId);
    const actionLabel = localizeUi(
      rowRunning
        ? "ui.longTermMemory.reviewqueue.applyingChange"
        : acceptDisabled
          ? "ui.longTermMemory.reviewqueue.applyBlockedForTitle"
          : "ui.longTermMemory.reviewqueue.applyChangeForTitle",
      { title: targetTitle },
    );
    const startEditing = () => {
      setEditingId(rowId);
      focusSoon('[data-ltm-review-mutation-details] :is(textarea, input, [role="combobox"])');
    };
    const renderConflict = (conflict: LtmConflict, key: string) => {
      const located = locateConflict(conflict, mutation, noteById.get(row.targetId));
      const settleable = located.storedKeys.length > 0 || located.mutationKeys.length > 0;
      const choiceButton = (keep: ConflictChoice, label: string) => (
        <Button
          data-ltm-review-conflict-keep={keep}
          className="w-full"
          aria-disabled={settlingConflict || runBusy || undefined}
          onClick={() => {
            if (!runBusy) void settleConflict(row, mutation, conflict, keep);
          }}
        >
          {label}
        </Button>
      );
      return (
        <ReviewBox key={key} data-ltm-review-conflict title={humanizeLabel(conflict.field)}>
          <div data-ltm-review-compare role="group" aria-label={humanizeLabel(conflict.field)}>
            {(["existing", "proposed"] as const).map((side) => (
              <div key={side} data-ltm-review-compare-side={side} className="flex min-w-0 flex-col gap-2 p-3">
                <p className="font-semibold">
                  {localizeUi(
                    side === "existing"
                      ? "ui.longTermMemory.reviewqueue.existingHeading"
                      : "ui.longTermMemory.reviewqueue.proposedHeading",
                  )}
                </p>
                <div className="flex-1 break-words text-sm">
                  <ConflictValue label="{{value}}" value={conflict[side]} />
                </div>
                {settleable
                  ? choiceButton(
                      side,
                      localizeUi(
                        side === "existing"
                          ? "ui.longTermMemory.reviewqueue.keepExistingText"
                          : addKeepsSavedText(conflict, mutation, noteById.get(row.targetId))
                            ? "ui.longTermMemory.reviewqueue.addNewText"
                            : "ui.longTermMemory.reviewqueue.useNewText",
                      ),
                    )
                  : null}
              </div>
            ))}
          </div>
          {settleable ? null : (
            <div className="p-3">
              {choiceButton("settled", localizeUi("ui.longTermMemory.reviewqueue.markConflictSettled"))}
            </div>
          )}
        </ReviewBox>
      );
    };
    return (
      <article
        key={rowId}
        data-ltm-review-mutation={rowId}
        data-ltm-review-open=""
        data-details={detailsOpen}
        data-ltm-risk={row.mutation.risk}
        data-ltm-disposition={row.disposition}
      >
        <header data-ltm-review-head className="min-w-0 space-y-2">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <h2
                data-ltm-review-open-title
                tabIndex={-1}
                className="break-words text-base font-semibold focus-visible:outline-none"
              >
                {displayTitle}
              </h2>
              <p className="flex flex-wrap gap-1 text-xs">
                {targetType ? (
                  <Chip data-ltm-review-type={targetType}>
                    {localizedLabel(targetType, localizeUi, labelKeys.noteType)}
                  </Chip>
                ) : null}
                <Chip data-ltm-review-disposition={row.disposition}>
                  {localizeUi(dispositionLabels[row.disposition])}
                </Chip>
                {mutation.kind === "create_note" ||
                mutation.kind === "append_section" ||
                mutation.kind === "update_section" ? null : (
                  <Chip data-ltm-review-operation={mutation.kind}>{localizeUi(mutationLabels[mutation.kind])}</Chip>
                )}
                {riskReasons.map((reason) => (
                  <AttentionChip key={reason} data-ltm-review-risk-reason={reason}>
                    {localizeUi(riskReasonText[reason])}
                  </AttentionChip>
                ))}
                {!conflicts.length && settledConflicts.has(rowId) ? (
                  <Chip>{localizeUi("ui.longTermMemory.reviewqueue.choiceMade")}</Chip>
                ) : null}
                {row.mutation.confidence < LOW_CONFIDENCE ? (
                  <AttentionChip data-ltm-review-low-confidence="">
                    {localizeUi("ui.longTermMemory.reviewqueue.lowConfidence")}
                  </AttentionChip>
                ) : null}
                {freshnessChip(freshness)}
                {edited ? (
                  <Chip data-ltm-review-edited="">{localizeUi("ui.longTermMemory.reviewqueue.editedMark")}</Chip>
                ) : null}
              </p>
            </div>
            <Button
              data-ltm-details-toggle
              aria-expanded={detailsOpen}
              aria-controls={detailsOpen ? "ltm-review-details" : undefined}
              className="shrink-0"
              style={pressedButtonStyle(detailsOpen)}
              onClick={() => setDetailsOpen((current) => !current)}
            >
              <PanelRight aria-hidden="true" size="1rem" />
              {localizeUi("ui.longTermMemory.reviewqueue.details")}
            </Button>
          </div>
          <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <dt className="text-[var(--muted-foreground)]">{localizeUi("ui.longTermMemory.reviewqueue.savesTo")}</dt>
              <dd className="m-0 min-w-0 break-words font-semibold">
                {sections ? `${targetTitle}, ${sections}` : targetTitle}
              </dd>
              {onOpenMemory && targetExists ? (
                <dd className="m-0">
                  <button
                    type="button"
                    data-ltm-review-open-memory
                    className={linkClass}
                    onClick={() => onOpenMemory(row.targetId)}
                  >
                    {localizeUi("ui.longTermMemory.reviewqueue.openMemory")}
                  </button>
                </dd>
              ) : null}
            </div>
            {whereText ? (
              <div className="flex items-center gap-2" data-ltm-review-meta>
                <dt className="text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.reviewqueue.availableLabel")}
                </dt>
                <dd className="m-0 font-semibold">{whereText}</dd>
              </div>
            ) : null}
            <div className="flex items-center gap-2" data-ltm-review-importance={importance ?? ""}>
              <dt className="text-[var(--muted-foreground)]">
                {localizeUi("ui.longTermMemory.memoryvault.importance")}
              </dt>
              <dd className="m-0 font-semibold">
                {importance
                  ? localizedLabel(importance, localizeUi, labelKeys.importance)
                  : localizeUi("ui.longTermMemory.importancefield.notSpecified")}
              </dd>
            </div>
          </dl>
        </header>
        {detailsOpen ? (
          <aside
            id="ltm-review-details"
            data-ltm-review-details
            aria-label={localizeUi("ui.longTermMemory.reviewqueue.details")}
            className="min-w-0 text-xs"
          >
            <ReviewBox title={localizeUi("ui.longTermMemory.reviewqueue.details")}>
              <dl className="space-y-1 px-3 py-2">
                <div className="flex gap-3">
                  <dt className="w-20 shrink-0 text-[var(--muted-foreground)]">
                    {localizeUi("ui.longTermMemory.reviewqueue.confidence")}
                  </dt>
                  <dd className="m-0" data-ltm-review-confidence>
                    {Math.round(row.mutation.confidence * 100)}%
                  </dd>
                </div>
                <div className="flex gap-3">
                  <dt className="w-20 shrink-0 text-[var(--muted-foreground)]">
                    {localizeUi("ui.longTermMemory.reviewqueue.risk")}
                  </dt>
                  <dd className="m-0 min-w-0" data-ltm-review-risk={row.mutation.risk}>
                    {localizedLabel(row.mutation.risk, localizeUi, labelKeys.risk)}
                    {riskReasons.length
                      ? ` · ${riskReasons.map((reason) => localizeUi(riskReasonText[reason])).join(" · ")}`
                      : ""}
                  </dd>
                </div>
                {conflicts.length ? (
                  <div className="flex gap-3" data-ltm-review-conflict-rule>
                    <dt className="w-20 shrink-0 text-[var(--muted-foreground)]">
                      {localizeUi("ui.longTermMemory.reviewqueue.conflictRule")}
                    </dt>
                    <dd className="m-0 min-w-0">
                      {[...new Set(conflicts.map((conflict) => humanizeLabel(conflict.policy)))].join(", ")}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {[
                {
                  key: "keywords",
                  title: "ui.longTermMemory.memoryvault.keywords",
                  values: keywords.length ? [keywords.join(", ")] : [],
                },
                {
                  key: "links",
                  title: "ui.longTermMemory.reviewqueue.linkedMemories",
                  values: links.map((link) => linkText(link.relation, link.target, link.aspect)),
                },
              ].map((group) => (
                <div key={group.key} data-ltm-review-detail={group.key} className="space-y-1 px-3 py-2">
                  <h4 className="font-semibold">{localizeUi(group.title)}</h4>
                  {group.values.length ? (
                    group.values.map((value) => (
                      <p key={value} className="break-words">
                        {value}
                      </p>
                    ))
                  ) : (
                    <p>{localizeUi("ui.longTermMemory.reviewqueue.noneNoted")}</p>
                  )}
                </div>
              ))}
            </ReviewBox>
          </aside>
        ) : null}
        <div data-ltm-review-body className="min-w-0 space-y-4 text-xs">
          {sourceExists || !reviewContextReady ? null : (
            <StatusSurface tone="danger" data-ltm-review-source-missing className="justify-between">
              <span className="min-w-0 flex-1">{localizeUi("ui.longTermMemory.reviewqueue.missingSourceHelp")}</span>
              {onOpenSources ? (
                <Button onClick={() => void onOpenSources()}>
                  {localizeUi("ui.longTermMemory.longtermmemorydetail.importSources")}
                </Button>
              ) : null}
            </StatusSurface>
          )}
          {draft?.blockReasons.length ? (
            <div
              data-ltm-review-blocks
              className="mari-editor-panel mari-editor-panel--soft space-y-1 border-[var(--destructive)]/35 p-3 text-[var(--destructive)]"
            >
              {draft.blockReasons.map((reason) => (
                <p key={reason.code} title={humanizeText(reason.message)}>
                  {reviewCodeText(reason.code, reason.message, localizeUi, humanizeText)}
                </p>
              ))}
            </div>
          ) : null}
          {draft && noteById.get(row.sourceNoteId)?.type === "source" && needsSourceReextraction(row.sourceNoteId) ? (
            <Button
              data-ltm-review-reextract
              {...lockedActionProps(
                extractingSourceId !== null || identityLocked,
                identityLocked ? identityLockReasonId : undefined,
              )}
              onClick={() => void reextractSource(row.sourceNoteId)}
            >
              {extractingSourceId === row.sourceNoteId ? <Spinner /> : null}
              {localizeUi("ui.longTermMemory.reviewqueue.reExtractSource")}
            </Button>
          ) : null}
          {draft?.draft.status === "invalidated" ? (
            <Button
              destructive
              {...lockedActionProps(dismissingId !== null || running !== null)}
              onClick={() => void dismissReport(draft)}
            >
              {dismissingId === draft.draft.id
                ? localizeUi("ui.longTermMemory.reviewqueue.dismissing")
                : localizeUi("ui.longTermMemory.reviewqueue.discardInvalidatedDraft")}
            </Button>
          ) : null}
          {conflicts.length ? (
            <div data-ltm-review-conflicts className="space-y-3">
              <p className="text-sm">{localizeUi("ui.longTermMemory.reviewqueue.conflictIntro")}</p>
              {conflicts
                .slice(0, CONFLICT_PREVIEW_LIMIT)
                .map((conflict, index) => renderConflict(conflict, `${conflict.field}-${index}`))}
              {conflicts.length > CONFLICT_PREVIEW_LIMIT ? (
                <details>
                  <summary className="min-h-11 cursor-pointer py-3 text-[var(--muted-foreground)]">
                    {localizeUi(
                      selectLtmPluralForm(locale, conflicts.length - CONFLICT_PREVIEW_LIMIT) === "one"
                        ? "ui.longTermMemory.reviewqueue.moreConflictsOne"
                        : "ui.longTermMemory.reviewqueue.moreConflictsOther",
                      { count: conflicts.length - CONFLICT_PREVIEW_LIMIT },
                    )}
                  </summary>
                  <div className="mt-2 space-y-3">
                    {conflicts
                      .slice(CONFLICT_PREVIEW_LIMIT)
                      .map((conflict, index) =>
                        renderConflict(conflict, `${conflict.field}-${index + CONFLICT_PREVIEW_LIMIT}`),
                      )}
                  </div>
                </details>
              ) : null}
            </div>
          ) : null}
          {settledConflicts.get(rowId)?.length ? (
            <div
              data-ltm-review-conflict-kept
              role="status"
              tabIndex={-1}
              className="mari-editor-panel mari-editor-panel--soft space-y-1 p-3"
            >
              {settledConflicts.get(rowId)!.map((settled, index) =>
                settled.text === null ? (
                  <p key={`${settled.field}-${index}`}>
                    {localizeUi("ui.longTermMemory.reviewqueue.conflictSettled", {
                      field: humanizeLabel(settled.field),
                    })}
                  </p>
                ) : (
                  <ConflictValue
                    key={`${settled.field}-${index}`}
                    label={localizeUi(
                      settled.added
                        ? "ui.longTermMemory.reviewqueue.conflictAdded"
                        : "ui.longTermMemory.reviewqueue.conflictKept",
                      { field: humanizeLabel(settled.field), value: "{{value}}" },
                    )}
                    value={settled.text}
                  />
                ),
              )}
            </div>
          ) : null}
          {editing ? (
            <ReviewBox data-ltm-review-mutation-details title={localizeUi("ui.longTermMemory.reviewqueue.headingEdit")}>
              <div className="space-y-3 p-3">
                <p className="text-[var(--muted-foreground)]">
                  {localizeUi("ui.longTermMemory.reviewqueue.editSavedHint")}
                </p>
                {(mutation.kind === "create_note" || mutation.kind === "add_link") && !linkTargetNotes.data ? (
                  linkTargetNotes.isError && !linkTargetNotes.isFetching ? (
                    <div role="alert" data-ltm-link-targets-error className="flex flex-wrap items-center gap-2">
                      <span className="text-[var(--destructive)]">
                        {localizeUi("ui.longTermMemory.memoryvault.memoriesCouldNotLoad")}
                      </span>
                      <RetryButton onClick={() => void linkTargetNotes.refetch()} />
                    </div>
                  ) : (
                    <p role="status" className="text-[var(--muted-foreground)]">
                      {localizeUi("ui.longTermMemory.memoryvault.loadingMemories")}
                    </p>
                  )
                ) : null}
                <MutationEditor
                  mutation={mutation}
                  canEditTitle={canEditTitle}
                  linkTargets={linkTargetItems}
                  linkLabel={(link) => linkText(link.relation, link.target, link.aspect)}
                  relationLabel={(relation) => localizedLabel(relation, localizeUi, labelKeys.relation)}
                  onChange={(next) => updateMutation(row.mutation, next)}
                  onBlur={() => queueMicrotask(() => flushReviewStateRef.current())}
                />
              </div>
              <div className="flex flex-wrap gap-2 p-3">
                <Button
                  data-ltm-review-edit-done
                  onClick={() => {
                    setEditingId(null);
                    focusSoon(`[data-ltm-review-edit="${rowId}"]`);
                  }}
                >
                  {localizeUi("ui.longTermMemory.reviewqueue.doneEditing")}
                </Button>
                {edited ? (
                  <Button
                    data-ltm-review-restore
                    {...lockedActionProps(running !== null)}
                    onClick={() => {
                      if (running !== null) return;
                      updateMutation(row.mutation, row.mutation);
                      focusSoon('[data-ltm-review-mutation-details] :is(textarea, input, [role="combobox"])');
                    }}
                  >
                    {localizeUi("ui.longTermMemory.reviewqueue.restoreOriginal")}
                  </Button>
                ) : null}
              </div>
            </ReviewBox>
          ) : (
            <>
              {plainTexts.length ? (
                <ReviewBox
                  data-ltm-review-text
                  title={localizeUi(
                    row.disposition === "new"
                      ? "ui.longTermMemory.reviewqueue.newMemoryHeading"
                      : "ui.longTermMemory.reviewqueue.newTextHeading",
                  )}
                >
                  {plainTexts.map((entry) => (
                    <div key={entry.key} className="px-3 py-2">
                      {plainTexts.length > 1 ? <h4 className="font-semibold">{humanizeLabel(entry.key)}</h4> : null}
                      <p className="whitespace-pre-wrap break-words text-sm leading-6" style={{ maxWidth: "76ch" }}>
                        {readableSectionText(entry.text).trimStart()}
                      </p>
                    </div>
                  ))}
                  {savedBefore.length || row.disposition === "new" ? (
                    <div className="space-y-1 px-3 py-2 text-[var(--muted-foreground)]">
                      {savedBefore.map((change) => (
                        <p key={change.key} data-ltm-review-saved-now className="whitespace-pre-wrap break-words">
                          {localizeUi("ui.longTermMemory.reviewqueue.savedNow", {
                            value: readableSectionText(change.before!),
                          })}
                        </p>
                      ))}
                      {row.disposition === "new" ? (
                        <p>{localizeUi("ui.longTermMemory.reviewqueue.nothingSavedYet")}</p>
                      ) : row.disposition === "merge" ? (
                        appended ? (
                          <p>{localizeUi("ui.longTermMemory.reviewqueue.addedAfterSaved")}</p>
                        ) : (
                          savedBefore.map((change) => (
                            <p key={change.key} className="whitespace-pre-wrap break-words">
                              {localizeUi("ui.longTermMemory.reviewqueue.afterAdding", {
                                value: readableSectionText(change.after),
                              })}
                            </p>
                          ))
                        )
                      ) : null}
                    </div>
                  ) : null}
                </ReviewBox>
              ) : null}
              {linkTextValue || (!newTexts.length && !otherChanges.length) ? (
                <ReviewBox data-ltm-review-text title={localizeUi("ui.longTermMemory.reviewqueue.headingChanges")}>
                  <p className="break-words px-3 py-2 text-sm">
                    {linkTextValue || humanizeText(mutationProposedText(mutation, noteById) || mutation.summary)}
                  </p>
                </ReviewBox>
              ) : null}
            </>
          )}
          {otherChanges.length &&
          !editing &&
          mutation.kind !== "add_link" &&
          (mutation.kind !== "create_note" || mergesNote) ? (
            <ReviewBox data-ltm-review-changes title={localizeUi("ui.longTermMemory.reviewqueue.headingChanges")}>
              {otherChanges.map((change) => (
                <p key={`${change.kind}-${change.key}`} className="break-words px-3 py-2 text-sm">
                  <span className="font-semibold">{changeLabel(change)}:</span>{" "}
                  {change.before ? localizeUi("ui.longTermMemory.reviewqueue.value1", { value1: change.before }) : ""}
                  {changeAfterText(change)}
                </p>
              ))}
            </ReviewBox>
          ) : null}
          {previewStale ? (
            <p data-ltm-review-preview-stale role="status" className="text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.reviewqueue.projectionPreviewIsStaleBecauseThisTargetHasEdited")}
            </p>
          ) : null}
          {targetType === "character" && sectionKeys.includes("appearance") ? (
            <p className="text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.reviewqueue.appearanceProposalHelp")}
            </p>
          ) : null}
          <ReviewBox data-ltm-review-evidence title={localizeUi("ui.longTermMemory.reviewqueue.evidence_3ef3540")}>
            {shownEvidence.map((evidence, index) => (
              <blockquote key={`${evidence}-${index}`} className="break-words px-3 py-2 text-sm leading-6">
                “{humanizeText(evidence)}”
              </blockquote>
            ))}
            <div className="flex min-h-11 flex-wrap items-center gap-x-3 px-3">
              <p className="min-w-0 break-words py-2 text-[var(--muted-foreground)]" data-ltm-review-from>
                {localizeUi("ui.longTermMemory.reviewqueue.evidenceFromSource", { source: sourceTitle })}
              </p>
              {onOpenMemory && sourceExists ? (
                <button
                  type="button"
                  data-ltm-review-open-source
                  className={linkClass}
                  onClick={() => onOpenMemory(row.sourceNoteId)}
                >
                  {localizeUi("ui.longTermMemory.reviewqueue.openSource")}
                </button>
              ) : null}
            </div>
          </ReviewBox>
          {row.diagnostics.length ? (
            <div
              data-ltm-review-diagnostics
              className="mari-editor-panel mari-editor-panel--soft space-y-1 border-[var(--destructive)]/35 p-3 text-[var(--destructive)]"
            >
              {row.diagnostics.map((diagnostic, index) => (
                <p key={`${diagnostic.code}-${index}`} title={humanizeText(diagnostic.message)}>
                  {reviewCodeText(diagnostic.code, diagnostic.message, localizeUi, humanizeText)}
                </p>
              ))}
            </div>
          ) : null}
          {row.diagnostics.map((diagnostic, index) => (
            <AmbiguousLinkChoice
              key={`${diagnostic.code}-choice-${index}`}
              mutation={mutation}
              diagnostic={diagnostic}
              noteById={noteById}
              explicitTarget={(() => {
                const details = ambiguousLinkDetails(diagnostic);
                return details
                  ? linkChoicesById.get(linkChoiceKey(rowId, details.linkTarget, details.linkRelation))?.selectedTarget
                  : undefined;
              })()}
              onChange={(next, selectedTarget) => {
                updateMutation(row.mutation, next);
                updateLinkChoice(row.mutation, diagnostic, selectedTarget);
              }}
            />
          ))}
          {preflight ? (
            <div
              data-ltm-review-preflight
              role={preflightBlocked ? "alert" : "status"}
              className={`mari-editor-panel mari-editor-panel--soft space-y-2 p-3 ${
                preflightBlocked ? "border-[var(--destructive)]/35 text-[var(--destructive)]" : ""
              }`}
            >
              <p className="font-semibold">
                {preflightBlocked
                  ? localizeUi("ui.longTermMemory.reviewqueue.preflightBlocked")
                  : addsOnItsOwn
                    ? localizeUi("ui.longTermMemory.reviewqueue.preflightOnItsOwn")
                    : localizeUi("ui.longTermMemory.reviewqueue.preflightReady")}
              </p>
              {preflight.blockers.map((blocker) => (
                <p key={`${blocker.code}-${blocker.message}`} title={humanizeText(blocker.message)}>
                  {reviewCodeText(blocker.code, blocker.message, localizeUi, humanizeText)}
                </p>
              ))}
            </div>
          ) : null}
          <div className="space-y-2 border-t border-[var(--border)] pt-4">
            {question?.at === `single:${rowId}` ? (
              <QuestionBox
                question={question}
                cancelLabel={localizeUi("ui.longTermMemory.memoryvault.cancel")}
                onAnswer={(confirmed) => answer(confirmed, `[data-ltm-review-discard="${rowId}"]`)}
              />
            ) : (
              <>
                {dependencies.length ? (
                  <p data-ltm-review-dependency className="flex items-start gap-2">
                    <Link2 aria-hidden="true" size="0.875rem" className="mt-0.5 shrink-0" />
                    <span className="min-w-0 break-words">
                      {localizeUi("ui.longTermMemory.reviewqueue.alsoAdds", { titles: dependencies.join(", ") })}
                    </span>
                  </p>
                ) : null}
                <div
                  role="group"
                  aria-label={localizeUi("ui.longTermMemory.reviewqueue.mutationActions")}
                  className="flex flex-wrap items-center gap-2"
                >
                  <button
                    type="button"
                    data-ltm-control="button"
                    data-ltm-review-action={acceptDisabled ? "blocked" : "add"}
                    aria-label={actionLabel}
                    title={actionLabel}
                    className={`mari-editor-action mari-editor-action--primary ${acceptDisabled || runBusy ? "opacity-50" : ""}`}
                    style={{ minHeight: controlHeight, minWidth: controlHeight }}
                    aria-disabled={acceptDisabled || runBusy || undefined}
                    aria-describedby={acceptReason ? acceptReasonId : `ltm-review-add-effect-${rowId}`}
                    onClick={() => {
                      if (!runBusy && !acceptDisabled) void runBatch("accept", [row]);
                    }}
                  >
                    <Check data-ltm-review-action-icon aria-hidden="true" size="1rem" />
                    <span data-ltm-review-action-text>
                      {localizeUi(
                        rowRunning
                          ? "ui.longTermMemory.reviewqueue.rowApplying"
                          : "ui.longTermMemory.reviewqueue.rowApply",
                      )}
                    </span>
                  </button>
                  {isEditableMutation(mutation) && !editing ? (
                    <button
                      type="button"
                      data-ltm-control="button"
                      data-ltm-review-edit={rowId}
                      aria-label={localizeUi("ui.longTermMemory.reviewqueue.editChangeForTitle", {
                        title: targetTitle,
                      })}
                      className={`mari-editor-action ${runBusy ? "opacity-50" : ""}`}
                      style={{ minHeight: controlHeight, minWidth: controlHeight }}
                      aria-disabled={runBusy || undefined}
                      onClick={() => {
                        if (!runBusy) startEditing();
                      }}
                    >
                      <Pencil aria-hidden="true" size="1rem" />
                      {localizeUi("ui.longTermMemory.reviewqueue.rowEdit")}
                    </button>
                  ) : null}
                  <Button
                    data-ltm-review-discard={rowId}
                    aria-label={localizeUi("ui.longTermMemory.reviewqueue.discardProposalNamed", {
                      title: targetTitle,
                    })}
                    disabled={!skippableDraftIds.has(row.draftId)}
                    aria-disabled={running !== null || undefined}
                    onClick={() => {
                      if (running === null) void runBatch("skip", [row]);
                    }}
                  >
                    <X aria-hidden="true" size="1rem" />
                    {localizeUi("ui.longTermMemory.reviewqueue.discard")}
                  </Button>
                </div>
                {acceptReason ? (
                  <p
                    id={acceptReasonId}
                    data-ltm-review-accept-reason
                    className="flex items-start gap-1.5 text-[var(--destructive)]"
                  >
                    <CircleAlert aria-hidden="true" size="0.875rem" className="mt-0.5 shrink-0" />
                    {acceptReason}
                  </p>
                ) : (
                  <p
                    id={`ltm-review-add-effect-${rowId}`}
                    data-ltm-review-add-effect
                    className="text-[var(--muted-foreground)]"
                  >
                    {addEffect}
                    {edited ? ` ${localizeUi("ui.longTermMemory.reviewqueue.editSavedHint")}` : ""}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </article>
    );
  };

  const renderResults = (sourceId: string) => {
    const runs = (review.data?.sources.find((source) => source.sourceNoteId === sourceId)?.drafts ?? []).map(
      (item) => ({
        item,
        title: reviewDraftTitle(item),
        status: freshnessChip(reviewContextReady && !noteById.has(sourceId) ? "missing" : item.freshness),
        blocks: item.blockReasons.map((reason) =>
          reviewCodeText(reason.code, reason.message, localizeUi, humanizeText),
        ),
      }),
    );
    return (
      <SourceResults
        key={sourceId}
        title={sourceDisplayTitle(sourceId)}
        onOpenSource={onOpenMemory && noteById.has(sourceId) ? () => onOpenMemory(sourceId) : undefined}
        runs={runs}
        kept={queue
          .filter((row) => row.sourceNoteId === sourceId)
          .map((row) => {
            const facts = rowFacts(row);
            return {
              id: row.mutation.id,
              title: facts.sections ? `${facts.targetTitle}, ${facts.sections}` : facts.targetTitle,
              state: localizeUi(
                conflictIds.has(row.mutation.id)
                  ? "ui.longTermMemory.reviewqueue.stateConflictWaiting"
                  : rowBlocked(row)
                    ? "ui.longTermMemory.reviewqueue.sourceHasBlocked"
                    : "ui.longTermMemory.reviewqueue.stateWaiting",
              ),
            };
          })}
        rejected={(rejectedSuggestions.data?.suggestions ?? [])
          .filter((item) => item.source.sourceNoteId === sourceId)
          .map((item) => ({
            id: item.id,
            name:
              item.candidate.snippet ||
              item.candidate.recoveryCandidate?.text?.trim() ||
              localizeUi("ui.longTermMemory.reviewqueue.rejectedNoText"),
            reason: localizeUi(rejectionReasonKey(item.candidate)),
            onRecover:
              onRecoverCandidate && rejectionCanRecover(item.candidate)
                ? () => onRecoverCandidate(item.candidate, item.scope, item.modes, item.id)
                : undefined,
          }))}
        humanizeText={humanizeText}
        onOpenSuggestion={(id) => {
          openSuggestion(id);
          focusSoon("[data-ltm-review-open-title]");
        }}
        onSeeRejected={() => {
          setView("rejected");
          setRejectedVisited(true);
          focusSoon(`[data-ltm-rejected-source="${CSS.escape(sourceId)}"]`);
        }}
        dismissingId={dismissingId}
        dismissLocked={dismissingId !== null || running !== null}
        onDismissRun={(item) => void dismissReport(item)}
        reextract={reextractFor(sourceId)}
      />
    );
  };

  const reviewQueueEmpty =
    !review.isLoading &&
    !review.isError &&
    !rejectedSuggestions.isLoading &&
    !rejectedSuggestions.isError &&
    !review.data?.sources.length &&
    !rejectedSuggestions.data?.suggestions.length &&
    !savedIdentityChoices.data?.suggestions.some((suggestion) => suggestion.identityResolution);
  const workspaceUnavailable = reviewQueueEmpty || reviewContextLoading || reviewContextFailed;
  const reviewDataUnavailable = review.isLoading || review.isError;

  // The run summary sits above the rows it describes, and stays when the queue empties.
  const resultSurface = result ? (
    <StatusSurface
      data-ltm-review-result
      className="flex-wrap"
      tabIndex={-1}
      tone={
        result.failed || result.indexRebuildFailures.length
          ? "danger"
          : result.phase === "preflight" && result.ready > 0
            ? "warning"
            : result.blockedMutationIds.length
              ? "danger"
              : "success"
      }
    >
      <span className="min-w-0 flex-1 basis-60 break-words">
        {batchResultSentences(result, localizeUi, locale).join(" ")}
      </span>
      {result.failedMutationIds.length ? (
        <Button {...lockedActionProps(running !== null)} onClick={retryFailed}>
          {localizeUi("ui.longTermMemory.reviewqueue.retryFailed")}
        </Button>
      ) : null}
      {result.failedDraftIds.length ? (
        <Button {...lockedActionProps(running !== null)} onClick={reviewFailed}>
          {localizeUi("ui.longTermMemory.reviewqueue.reviewFailed")}
        </Button>
      ) : null}
      {result.action === "accepted" && result.completed && onOpenVault ? (
        <Button
          onClick={() => {
            const noteId = result.savedMemoryIds.length === 1 ? result.savedMemoryIds[0] : undefined;
            if (noteId && onOpenMemory) onOpenMemory(noteId);
            else onOpenVault();
          }}
        >
          {localizeUi("ui.longTermMemory.reviewqueue.viewSavedMemories")}
        </Button>
      ) : null}
    </StatusSurface>
  ) : null;

  const allRejected = rejectedSuggestions.data?.suggestions ?? [];
  const rejectedSources: RejectedSource[] = sourceIds
    .map((id) => ({
      id,
      title: sourceDisplayTitle(id),
      titleHint: sourceTitleHint(id),
      suggestions: allRejected.filter((item) => item.source.sourceNoteId === id),
      savedChoices: (savedIdentityChoices.data?.suggestions ?? [])
        .filter((item) => item.identityResolution && item.source.sourceNoteId === id)
        .map((suggestion) => ({
          suggestion,
          label: (suggestion.identityResolution?.choices ?? [])
            .map((choice) => `${choice.name}: ${savedIdentityChoiceLabel(choice, localizeUi)}`)
            .join(" · "),
        })),
      clearing: clearingSourceId === id,
      clearQuestion:
        question?.at === `clear:${id}` ? (
          <QuestionBox
            question={question}
            boxed={false}
            cancelLabel={localizeUi("ui.longTermMemory.memoryvault.cancel")}
            onAnswer={(confirmed) =>
              answer(confirmed, `[data-ltm-rejected-source="${CSS.escape(id)}"] [data-ltm-clear-rejected-suggestions]`)
            }
          />
        ) : undefined,
    }))
    .filter((source) => source.suggestions.length || source.savedChoices.length);
  const hasRejected = rejectedSources.length > 0;
  // Once a view's last item is gone, a later extraction must not switch back to it unasked.
  const viewEmptied =
    (view === "person" && !samePerson.shown) ||
    (view === "rejected" && !hasRejected && rejectedSuggestions.isSuccess && savedIdentityChoices.isSuccess);
  useEffect(() => {
    if (!viewEmptied) return;
    setView("waiting");
    if (!document.activeElement || document.activeElement === document.body) reviewRef.current?.focus();
  }, [viewEmptied]);
  const shownView: ReviewView =
    (view === "person" && !samePerson.shown) || (view === "rejected" && !hasRejected) ? "waiting" : view;

  const views: Array<{ id: ReviewView; label: string; count?: number }> = [
    {
      id: "waiting",
      label: localizeUi("ui.longTermMemory.reviewqueue.waitingTabBare"),
      count: review.data ? reviewProgress.pending : undefined,
    },
    ...(samePerson.shown
      ? [
          {
            id: "person" as const,
            label: localizeUi("ui.longTermMemory.reviewqueue.samePersonTitleBare"),
            count: samePerson.pairs || undefined,
          },
        ]
      : []),
    ...(hasRejected
      ? [
          {
            id: "rejected" as const,
            label: localizeUi("ui.longTermMemory.reviewqueue.skippedBare"),
            // Saved identity choices alone still need the view, without a count of nothing.
            count: allRejected.length || undefined,
          },
        ]
      : []),
  ];

  const bulkAsked = question?.at === "bulk" ? question : null;
  const unsettledSelected = selectedRows.filter((row) => conflictIds.has(row.mutation.id)).length;
  const batchAddDescriptions = [
    unsettledSelected ? "ltm-review-batch-unsettled" : null,
    batchAcceptReason ? "ltm-review-batch-accept-reason" : null,
  ].filter(Boolean);
  const bulkBar =
    selectedRows.length || bulkAsked ? (
      <>
        {bulkAsked ? (
          <div className="min-w-0 flex-1 basis-60">
            <QuestionBox
              question={bulkAsked}
              cancelLabel={localizeUi("ui.longTermMemory.memoryvault.cancel")}
              onAnswer={(confirmed) =>
                answer(confirmed, "[data-ltm-review-batch-discard]", "[data-ltm-review-result] button")
              }
            />
          </div>
        ) : (
          <>
            <Button
              primary
              data-ltm-review-batch-add
              className={batchAcceptDisabled || runBusy ? "opacity-50" : ""}
              aria-disabled={batchAcceptDisabled || runBusy || undefined}
              aria-describedby={batchAddDescriptions.join(" ") || undefined}
              onClick={() => {
                if (!runBusy && !batchAcceptDisabled) void runBatch("accept");
              }}
            >
              {running === "accept"
                ? localizeUi("ui.longTermMemory.reviewqueue.accepting")
                : localizeUi("ui.longTermMemory.reviewqueue.acceptEligibleValue1", {
                    value1: checkedReadyCount ?? addableSelectedRows.length,
                  })}
            </Button>
            <Button
              destructive
              data-ltm-review-batch-discard
              className={running !== null ? "opacity-50" : ""}
              disabled={!skippableSelectedRows.length}
              aria-disabled={running !== null || undefined}
              onClick={() => {
                if (running === null) void runBatch("skip");
              }}
            >
              {running === "skip"
                ? localizeUi("ui.longTermMemory.reviewqueue.skipping")
                : localizeUi("ui.longTermMemory.reviewqueue.skipSelectedValue1", {
                    value1: skippableSelectedRows.length,
                  })}
            </Button>
            <Button
              {...lockedActionProps(running !== null)}
              onClick={() => {
                if (running !== null) return;
                clearPreflight();
                setSelectedIds(new Set());
              }}
            >
              {localizeUi("ui.longTermMemory.activityview.clear")}
            </Button>
            {unsettledSelected ? (
              <p
                id="ltm-review-batch-unsettled"
                data-ltm-review-batch-unsettled
                className="basis-full text-xs text-[var(--muted-foreground)]"
              >
                {localizeUi(
                  selectLtmPluralForm(locale, unsettledSelected) === "one"
                    ? "ui.longTermMemory.reviewqueue.needsChoiceFirstOne"
                    : "ui.longTermMemory.reviewqueue.needsChoiceFirstOther",
                  { count: unsettledSelected },
                )}
              </p>
            ) : null}
            {hiddenSelectedText ? (
              <p data-ltm-review-batch-hidden className="basis-full text-xs text-[var(--muted-foreground)]">
                {hiddenSelectedText}
              </p>
            ) : null}
            {batchAcceptReason ? (
              <p
                id="ltm-review-batch-accept-reason"
                data-ltm-review-batch-accept-reason
                className="flex basis-full items-start gap-1.5 text-xs text-[var(--destructive)]"
              >
                <CircleAlert aria-hidden="true" size="0.875rem" className="mt-0.5 shrink-0" />
                {batchAcceptReason}
              </p>
            ) : null}
          </>
        )}
      </>
    ) : null;

  const listSources: SuggestionListSource[] = sourceIds
    .filter((id) => !blockedFilterActive || blockedSourceIds.has(id))
    .map((id) => {
      const sourceQueue = listed.filter((row) => row.sourceNoteId === id);
      return {
        id,
        title: sourceDisplayTitle(id),
        titleHint: sourceTitleHint(id),
        folded: foldedIds.has(id),
        conflicts: sourceQueue.filter((row) => conflictIds.has(row.mutation.id)).length,
        blocked: blockedSourceIds.has(id),
        total: queue.filter((row) => row.sourceNoteId === id).length,
        rows: sourceQueue.map((row) => {
          const facts = rowFacts(row);
          return {
            id: row.mutation.id,
            title: facts.targetTitle,
            subtitle: facts.subtitle,
            selected: selectedIds.has(row.mutation.id),
            marks: rowMarks(row),
          };
        }),
      };
    })
    .filter((source) => !conflictsOnly || source.rows.length);

  const toggleRows = (ids: string[]) => {
    clearPreflight();
    setSelectedIds((current) => {
      const next = new Set(current);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  return (
    <section
      ref={reviewRef}
      data-ltm-surface="review-queue"
      tabIndex={-1}
      aria-label={localizeUi("ui.longTermMemory.longtermmemorynavigation.review")}
      className="space-y-3 focus-visible:outline-none"
    >
      <style>{`
        [data-ltm-surface="review-queue"] [data-ltm-workspace] {
          gap: 0;
        }
        [data-ltm-surface="review-queue"] [data-ltm-review-batch-actions] {
          position: sticky;
          top: 0.25rem;
          z-index: 10;
        }
        ${ltmBoxCss}
        /* Where one source, rejected suggestion or pair stops and the next starts: as strong as a box's edge. */
        [data-ltm-review-source],
        [data-ltm-skipped-item]:not(:last-child),
        [data-ltm-identity-preview] > div:not(:last-child) {
          border-bottom: 1px solid color-mix(in srgb, var(--foreground) 24%, transparent);
        }
        /* Leaves "All suggestions" above the title in view on a phone. */
        [data-ltm-review-open-title] {
          scroll-margin-top: 4.5rem;
        }
        [data-ltm-review-open],
        [data-ltm-review-compare] {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
        }
        [data-ltm-review-open] {
          gap: 1rem;
          align-content: start;
        }
        [data-ltm-review-compare-side="proposed"] {
          border-top: 1px solid var(--border);
        }
        @container ltm-workspace (min-width: 40rem) {
          [data-ltm-review-field-grid] {
            grid-template-columns: minmax(0, 1fr) 10rem;
          }
          [data-ltm-review-workbench] {
            padding: 1rem;
          }
          [data-ltm-review-compare] {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          [data-ltm-review-compare-side="proposed"] {
            border-top: 0;
            border-left: 1px solid var(--border);
          }
        }
        /* On a phone the counts often wrap to their own line, which must not start or end with a stray dot. */
        [data-ltm-review-subtitle-dot] {
          display: none;
        }
        @container ltm-destination (min-width: 48rem) {
          [data-ltm-review-subtitle-dot] {
            display: inline;
          }
        }
        @container ltm-workspace (min-width: 48rem) {
          [data-ltm-surface="review-queue"] [data-ltm-workspace-pane="navigator"] {
            border-right: 1px solid var(--border);
          }
          [data-ltm-surface="review-queue"] [data-ltm-review-back] {
            display: none;
          }
          [data-ltm-surface="review-queue"] [data-ltm-review-batch-actions] {
            position: static;
          }
        }
        @container ltm-workspace (min-width: 72rem) {
          [data-ltm-review-open][data-details="true"] {
            grid-template-columns: minmax(0, 1fr) 18rem;
            grid-template-rows: auto 1fr;
          }
          [data-ltm-review-open][data-details="true"] > [data-ltm-review-details] {
            grid-column: 2;
            grid-row: 1 / span 2;
            align-self: start;
          }
        }
        ${ltmBoundedListCss("ltm-workspace", "[data-ltm-review-rows]")}
      `}</style>
      {reviewStateMessage ? (
        <StatusSurface tone="warning" data-ltm-review-state-warning>
          {reviewStateMessage}
        </StatusSurface>
      ) : null}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            {localizeUi("ui.longTermMemory.longtermmemorynavigation.review")}
            {reviewContextRefreshing ? (
              <Spinner data-ltm-review-context-refreshing className="text-[var(--muted-foreground)]" />
            ) : null}
          </h2>
          <div className="flex flex-wrap items-center gap-x-1.5">
            <p data-ltm-tab-subtitle className="text-xs text-[var(--muted-foreground)]">
              {localizeUi("ui.longTermMemory.longtermmemorynavigation.reviewHint")}
            </p>
            {workspaceUnavailable || reviewDataUnavailable ? null : (
              <>
                <span
                  data-ltm-review-subtitle-dot
                  aria-hidden="true"
                  className="text-xs text-[var(--muted-foreground)]"
                >
                  ·
                </span>
                <ReviewProgress
                  {...reviewProgress}
                  ready={readyCount}
                  blockedOnly={blockedFilterActive}
                  onToggleBlockedOnly={() => {
                    setView("waiting");
                    if (!blockedFilterActive && openRow && !blockedSourceIds.has(openRow.sourceNoteId)) setOpenId(null);
                    setBlockedOnly((current) => !current);
                  }}
                />
              </>
            )}
          </div>
        </div>
        {views.length > 1 ? (
          <JoinedSwitch
            label={localizeUi("ui.longTermMemory.reviewqueue.reviewSections")}
            value={shownView}
            onChange={(next) => {
              dropQuestion();
              setView(next);
              if (next === "rejected") setRejectedVisited(true);
            }}
            options={views.map((item) => ({
              ...item,
              buttonProps: {
                "data-ltm-review-view": item.id,
                "data-ltm-skipped-toggle": item.id === "rejected" ? "" : undefined,
              },
            }))}
          />
        ) : null}
      </header>
      {review.isLoading ? (
        <StatusSurface busy>{localizeUi("ui.longTermMemory.reviewqueue.loadingPendingReviewDrafts")}</StatusSurface>
      ) : null}
      {review.isError ? (
        <StatusSurface tone="danger">
          <span className="min-w-0 flex-1">
            {errorMessage(review.error, localizeUi("ui.longTermMemory.reviewqueue.pendingReviewDraftsCouldNotLoad"))}
          </span>
          <RetryButton className="shrink-0" busy={review.isFetching} onClick={() => void review.refetch()} />
        </StatusSurface>
      ) : null}
      {resultSurface}
      {identityLocked ? (
        <p
          id={identityLockReasonId}
          data-ltm-review-identity-lock-reason
          role="status"
          className="flex items-start gap-1.5 text-xs text-[var(--muted-foreground)]"
        >
          <CircleAlert aria-hidden="true" size="0.875rem" className="mt-0.5 shrink-0" />
          {localizeUi("ui.longTermMemory.reviewqueue.identityLockReason")}
        </p>
      ) : null}
      {rejectedSuggestions.isLoading ? (
        <StatusSurface busy>{localizeUi("ui.longTermMemory.reviewqueue.loadingRejectedSuggestions")}</StatusSurface>
      ) : null}
      {reviewQueueEmpty && shownView === "waiting" ? (
        <StatusSurface className="justify-between">
          <span className="min-w-0 flex-1">
            {localizeUi("ui.longTermMemory.reviewqueue.noProposedMemoriesNeedReviewYetImportASource")}
          </span>
          {onOpenSources ? (
            <Button onClick={() => void onOpenSources()}>
              {localizeUi("ui.longTermMemory.longtermmemorydetail.importSources")}
            </Button>
          ) : null}
        </StatusSurface>
      ) : null}
      {rejectedSuggestions.isError ? (
        <StatusSurface tone="danger">
          <span className="min-w-0 flex-1">
            {localizeUi("ui.longTermMemory.reviewqueue.rejectedSuggestionsCouldNotLoad")}
          </span>
          <RetryButton
            className="shrink-0"
            busy={rejectedSuggestions.isFetching}
            onClick={() => void rejectedSuggestions.refetch()}
          />
        </StatusSurface>
      ) : null}
      {reviewContextLoading ? (
        <StatusSurface busy>{localizeUi("ui.longTermMemory.reviewqueue.loadingMemoryContext")}</StatusSurface>
      ) : null}
      {reviewContextFailed ? (
        <StatusSurface tone="danger">
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
            {localizeUi("ui.longTermMemory.reviewqueue.memoryContextCouldNotLoad")} {errorMessage(notes.error, "")}
          </span>
          <RetryButton className="shrink-0" busy={notes.isFetching} onClick={() => void notes.refetch()} />
        </StatusSurface>
      ) : null}
      {/* Always mounted, so screen readers hear a refresh while the queue stays on screen. */}
      <span data-ltm-review-context-status role="status" aria-live="polite" className="sr-only">
        {reviewContextRefreshing ? localizeUi("ui.longTermMemory.reviewqueue.loadingMemoryContext") : null}
      </span>
      {/* Stays mounted, so an open merge preview survives a look at another view. */}
      <div hidden={shownView !== "person"}>
        <IdentityRepairItem props={props} onStateChange={onSamePersonChange} />
      </div>
      {/* Stays mounted once visited, so identity choices still being made are not lost. */}
      {hasRejected && (rejectedVisited || shownView === "rejected") ? (
        <div hidden={shownView !== "rejected"}>
          <RejectedSuggestions
            sources={rejectedSources}
            total={allRejected.length}
            destinationLabel={rejectedDestination}
            discardLocked={dismissingId !== null || clearingSourceId !== null}
            clearLocked={dismissingId !== null || clearingSourceId !== null || identityLocked}
            lockReasonId={identityLocked ? identityLockReasonId : undefined}
            dismissingId={dismissingId}
            sourceExists={(id) => noteById.has(id)}
            onClear={(id) => void clearRejectedSuggestions(id)}
            onOpenSource={onOpenMemory}
            onRecover={onRecoverCandidate}
            onDiscard={(suggestion) => void deleteRejectedSuggestion(suggestion)}
            reextractFor={reextractFor}
            identityReview={(item) =>
              item.candidate.identityReview?.length ? (
                <SubjectIdentityReview
                  suggestionId={item.id}
                  review={item.candidate.identityReview}
                  onDirtyChange={onIdentityDirtyChange}
                  onRegisterSave={onIdentityRegisterSave}
                  onResolved={onIdentityResolved}
                />
              ) : null
            }
          />
        </div>
      ) : null}
      <div hidden={shownView !== "waiting"}>
        <div
          className={workspaceUnavailable || reviewDataUnavailable ? "hidden" : "mari-editor-panel"}
          onFocus={(event) => revealFocusUnderStickyBar(event, batchBarRef.current)}
        >
          <LtmWorkspace
            switcher={false}
            activeMobilePane={mobilePane}
            onMobilePaneChange={setMobilePane}
            switcherLabel={localizeUi("ui.longTermMemory.longtermmemorynavigation.workspacePanes")}
            navigator={{
              label: localizeUi("ui.longTermMemory.reviewqueue.sourcesPane"),
              content: (
                <SuggestionList
                  sources={listSources}
                  openId={openRow?.mutation.id ?? null}
                  resultsSourceId={resultsSourceId}
                  filter={conflictsOnly ? "conflicts" : blockedFilterActive ? null : "all"}
                  total={reviewProgress.pending}
                  conflicts={conflictIds.size}
                  allSelected={allSelected}
                  someSelected={someSelected}
                  bulk={bulkBar}
                  bulkRef={batchBarRef}
                  onFilter={(only) => {
                    setConflictsOnly(only);
                    if (!only) {
                      setBlockedOnly(false);
                      return;
                    }
                    const first = queue.find((row) => conflictIds.has(row.mutation.id));
                    if (!first) return;
                    setOpenId(first.mutation.id);
                    setResultsSourceId(null);
                    setEditingId(null);
                    unfold(first.sourceNoteId);
                  }}
                  onToggleAll={() => toggleRows(listed.map((row) => row.mutation.id))}
                  onToggleFold={(id) =>
                    setFoldedIds((current) => {
                      const next = new Set(current);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onToggleSource={(id) =>
                    toggleRows(listed.filter((row) => row.sourceNoteId === id).map((row) => row.mutation.id))
                  }
                  onToggleRow={toggleSelection}
                  onOpenRow={(id) => {
                    openSuggestion(id);
                    // Where the list stays beside it, focus stays on the row.
                    focusSoon(`[data-ltm-review-mutation-toggle="${id}"]`, "[data-ltm-review-open-title]");
                  }}
                  onResults={openResults}
                />
              ),
            }}
            workbench={{
              label: localizeUi("ui.longTermMemory.reviewqueue.reviewPane"),
              content: (
                <div data-ltm-review-workbench className="min-w-0 space-y-3 p-3">
                  <Button data-ltm-review-back onClick={backToList}>
                    <ArrowLeft aria-hidden="true" size="1rem" />
                    {localizeUi("ui.longTermMemory.reviewqueue.allSuggestions")}
                  </Button>
                  {resultsSourceId ? (
                    renderResults(resultsSourceId)
                  ) : openRow ? (
                    renderSuggestion(openRow)
                  ) : (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {localizeUi(
                        queue.length
                          ? "ui.longTermMemory.reviewqueue.noSuggestionsMatch"
                          : "ui.longTermMemory.reviewqueue.noProposedMemoriesAwaitReviewForSource",
                      )}
                    </p>
                  )}
                </div>
              ),
            }}
          />
        </div>
      </div>
    </section>
  );
}
