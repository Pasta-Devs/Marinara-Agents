import { createHash } from "node:crypto";
import { basename } from "node:path";
import type {
  LtmExtractionAccounting,
  LtmExtractionDiagnostic,
  LtmExtractionDraft,
  LtmExtractionFingerprint,
  LtmExtractionOutcome,
  LtmExtractionResponse,
  LtmImportedSourceResult,
  LtmMode,
  LtmNote,
  LtmScope,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { isLtmSourceLikeNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { logger, type PackageLanguageModel } from "../package-runtime.js";
import { scheduleLongTermMemoryIndexRebuild } from "../recall/rebuild.js";
import { applyLongTermMemoryDraft, LtmDraftApplyError } from "../drafts/reconciliation.js";
import {
  extractLongTermMemoryFromSourceNote,
  finalizeLongTermMemoryExtractionDraft,
  type LtmSourceExtractionRecompile,
} from "./source-extraction.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { loadTrustedLtmSubjectCatalog } from "../identity/subject-catalog.js";
import {
  compileEvidenceUnitExtraction,
  sourceHashForEvidenceUnitExtraction,
  diagnosticsRequireExtractionReview,
  type LtmPreviousPieceContext,
} from "./evidence-unit-extraction.js";
import { extractionFingerprintForLtmSourceNote } from "./source-hash.js";
import { canUpdateLtmScopedTarget } from "./scoped-targets.js";
import { LtmServiceError } from "../service-error.js";
import { addRejectedSuggestions } from "../drafts/rejected-suggestions.js";
import { LongTermMemoryDraftStore } from "../drafts/draft-store.js";
import { withLtmVaultLock } from "../persistence/vault-lock.js";
import { watchLtmVaultWrites } from "../persistence/vault-snapshot.js";
import { LTM_VAULT_DIR } from "../persistence/paths.js";

export type ImportedSourceItem = {
  sourceId: string;
  title: string;
  note: LtmNote;
  created: boolean;
  extractionMode: LtmMode;
  deterministicSourceText?: string;
  /** The chat piece before this one: its source note id and the end of its text. */
  previousPiece?: { sourceNoteId: string; tail: string };
};
type PreparedSource = {
  operationId: string;
  chatId?: string;
  extractionMethod: "llm" | "deterministic";
  sourceNote: LtmNote;
  sourceFingerprintBeforeBinding: LtmExtractionFingerprint;
  extractionMode: LtmMode;
  diagnostics: LtmExtractionDiagnostic[];
  outcome: LtmExtractionOutcome;
  accounting: LtmExtractionAccounting;
  response: LtmExtractionResponse;
  reviewRequired: boolean;
  /** Present for LLM extractions: recompiles against fresh candidates at commit without a provider call. */
  recompile?: LtmSourceExtractionRecompile;
};
type PrepareOptions = {
  sourceNote: LtmNote;
  languageModel?: PackageLanguageModel | null;
  scope?: LtmScope;
  modes?: LtmMode[];
  mode?: LtmMode;
  extractionMode?: LtmMode;
  instruction?: string;
  operationId: string;
  signal?: AbortSignal;
  root: string;
  chatId?: string;
  directGameMode?: boolean;
  directSourceText?: string;
  existingNotes?: LtmNote[];
  previousPiece?: LtmPreviousPieceContext;
};

const RETRYABLE_FAILURE_CODES = new Set([
  "ltm_model_output_empty",
  "ltm_model_output_unusable",
  "ltm_model_output_truncated",
]);
const PERMANENT_FAILURE_CODES = new Set([
  "authentication_error",
  "billing_hard_limit",
  "insufficient_quota",
  "model_unavailable",
  "quota_exceeded",
]);
const SAFE_ERROR_CODE = /^[a-z][a-z0-9_.-]{0,119}$/u;

// Providers report a wrong model name by code or only in the message. A bare 404 can be a wrong base URL, so the
// status alone does not count.
function modelUnavailable(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    code === "model_not_found" ||
    (typeof message === "string" && /no available channel for model|model .* (not found|does not exist)/i.test(message))
  );
}

function failureCode(error: unknown, stage: "extract" | "finalize") {
  if (modelUnavailable(error)) return "model_unavailable";
  const code =
    error instanceof LtmServiceError
      ? error.code
      : error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "";
  return SAFE_ERROR_CODE.test(code) ? code : `${stage}_failed`;
}

function retryableFailure(error: unknown, code: string, isCancelled: boolean) {
  if (isCancelled || RETRYABLE_FAILURE_CODES.has(code)) return true;
  if (PERMANENT_FAILURE_CODES.has(code)) return false;
  const statusCode =
    error instanceof LtmServiceError
      ? error.statusCode
      : error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : undefined;
  if (statusCode !== undefined) return statusCode === 408 || statusCode === 429 || statusCode >= 500;
  return true;
}

function abortError() {
  const error = new Error("Long-term memory import was cancelled.");
  error.name = "AbortError";
  return error;
}
function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}
function cancelled(error: unknown, signal?: AbortSignal) {
  return signal?.aborted || (error instanceof Error && error.name === "AbortError");
}
function reviewRequiredForExtraction(
  sourceNote: LtmNote,
  options: { requiresReview?: boolean; diagnostics?: readonly LtmExtractionDiagnostic[] } = {},
) {
  return (
    sourceNote.provenance?.kind === "character" ||
    sourceNote.provenance?.kind === "lorebook" ||
    // Prefer the pre-truncation signal from compile/extract. Fall back to scanning retained
    // diagnostics only when a path did not carry requiresReview (e.g. deterministic game ingest).
    options.requiresReview === true ||
    diagnosticsRequireExtractionReview(options.diagnostics ?? [])
  );
}
function canMarkCurrent(prepared: PreparedSource) {
  if (prepared.outcome.incomplete) return false;
  // An error with a candidate index is one dropped candidate, which Review lists; any other error fails the run.
  if (prepared.diagnostics.some((item) => item.severity === "error" && item.candidateIndex === undefined)) return false;
  if (prepared.outcome.state === "success") return true;
  // Nothing kept and something dropped: the run produced nothing to review, so a later pass tries again. Dropped
  // placeholders are the model saying there is nothing to add, which is the same answer as an empty list.
  if (prepared.outcome.state === "no_suggestions_created")
    return (
      prepared.outcome.droppedUnits === 0 ||
      (!prepared.outcome.droppedCandidateDetailsTruncated &&
        prepared.outcome.droppedCandidates.every((item) => item.validatorCode === "placeholder_text"))
    );
  // A finished run that kept some candidates is done: extracting the same text again only replaces its draft with
  // another attempt. Its dropped candidates are stored as rejected suggestions, which Review lists and counts, while
  // the draft with the kept ones may still apply on its own. Past the detail cap Review cannot list them all.
  return prepared.outcome.state === "partial_success" && !prepared.outcome.droppedCandidateDetailsTruncated;
}
function deterministicUuid(seed: string) {
  const hex = createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function directGameUnits(sourceNote: LtmNote, sourceText: string, sourceHash: string) {
  const evidence = [`source_note:${sourceNote.id}`, ...(sourceNote.sections.source?.evidence ?? [])];
  const units = [] as import("../../../../../shared/src/features/agents/long-term-memory/schema.js").LtmEvidenceUnit[];
  const sourceSuffix = createHash("sha256").update(sourceNote.id).digest("hex").slice(0, 10);
  const occurrences = new Map<string, number>();
  for (const block of sourceText.split(/\n\n+/)) {
    const match = block.match(/^##\s+(timeline_event|thread|world_fact)\n([^:]+):\s*(.+)$/s);
    if (!match) continue;
    const bucket = match[1] as "timeline_event" | "thread" | "world_fact";
    const field = match[2]!.trim();
    const value = match[3]!.trim();
    const text = (bucket === "thread" ? `${field}: ${value}` : value).slice(0, 2000);
    if (!text) continue;
    const fieldKey =
      field
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "entry";
    const occurrence = occurrences.get(fieldKey) ?? 0;
    occurrences.set(fieldKey, occurrence + 1);
    const subjectId = `${bucket === "timeline_event" ? "session_event" : bucket === "thread" ? "session_thread" : "game_fact"}_${fieldKey}_${occurrence + 1}_${sourceSuffix}`;
    units.push({
      id: deterministicUuid(`${sourceNote.id}:${sourceHash}:${bucket}:${subjectId}:${text}`),
      bucket,
      subjectId,
      sectionKey: bucket === "timeline_event" ? "event" : bucket === "thread" ? "status" : "facts",
      text,
      claimKind: bucket === "timeline_event" ? "change" : "static",
      importance: bucket === "timeline_event" ? "major" : "moderate",
      keywords: [],
      evidence,
      confidence: 0.9,
      salience: 0.75,
      status: "active",
      links: bucket === "timeline_event" ? [{ target: sourceNote.id, relation: "extracted_from" }] : [],
      sourceHash,
    });
  }
  return units;
}

export async function prepareLongTermMemorySource(options: PrepareOptions): Promise<PreparedSource> {
  throwIfAborted(options.signal);
  const scope = options.scope ?? options.sourceNote.destinationScope ?? options.sourceNote.scope;
  const extractionMode = options.extractionMode ?? options.mode ?? options.sourceNote.modes[0] ?? "roleplay";
  // Game Mode summaries are ingested without a model call; the caller decides when.
  if (options.directGameMode) {
    const requestedScope = options.scope ?? options.sourceNote.destinationScope ?? options.sourceNote.scope;
    const requestedModes = options.modes ?? options.sourceNote.modes;
    const sourceFingerprintBeforeBinding = extractionFingerprintForLtmSourceNote(options.sourceNote, {
      extractionMode,
    });
    const sourceNote = {
      ...options.sourceNote,
      destinationScope: requestedScope,
      modes: requestedModes,
    };
    const sourceHash = sourceHashForEvidenceUnitExtraction(sourceNote);
    const sourceText = options.directSourceText ?? sourceNote.sections.source?.text ?? "";
    const existingNotes = (options.existingNotes ?? (await new LongTermMemoryStorage(options.root).listNotes())).filter(
      (note) => !isLtmSourceLikeNote(note) && canUpdateLtmScopedTarget(note.scope, requestedScope),
    );
    const response = {
      summary: "Directly ingested Game Mode summary.",
      incomplete: false,
      units: directGameUnits(options.sourceNote, sourceText, sourceHash),
    };
    const compiled = compileEvidenceUnitExtraction({
      unitResponse: response,
      sourceText,
      sourceNote,
      existingNotes,
      scope: requestedScope,
      modes: requestedModes,
      mode: extractionMode,
      sourceHash,
      skipStructuredBackfill: true,
    });
    return {
      operationId: options.operationId,
      chatId: options.chatId,
      sourceNote,
      sourceFingerprintBeforeBinding,
      extractionMode,
      response: compiled.compiledResponse,
      diagnostics: compiled.diagnostics,
      outcome: compiled.outcome,
      accounting: compiled.accounting,
      extractionMethod: "deterministic",
      reviewRequired: false,
    };
  }
  if (!options.languageModel)
    throw new LtmServiceError("No language model available for source note extraction", 400, "ltm_model_configuration");
  // Earlier pieces' characters may still wait in Review, so they join the vault's for this piece's names: a first name
  // then relates to the one full name it is part of (two fail closed) instead of creating a character of its own.
  const listedSubjects = options.previousPiece
    ? [...options.previousPiece.characters, ...options.previousPiece.relationships]
    : [];
  const result = await extractLongTermMemoryFromSourceNote({
    noteId: options.sourceNote.id,
    languageModel: options.languageModel,
    scope,
    modes: options.modes ?? options.sourceNote.modes,
    mode: options.mode,
    extractionMode: options.extractionMode,
    instruction: options.instruction,
    operationId: options.operationId,
    signal: options.signal,
    root: options.root,
    chatId: options.chatId,
    trustedSubjectCatalog: await loadTrustedLtmSubjectCatalog(
      scope,
      options.root,
      listedSubjects.length
        ? [
            ...new Map(
              [...(await new LongTermMemoryStorage(options.root).listNotes()), ...listedSubjects].map((note) => [
                note.id,
                note,
              ]),
            ).values(),
          ]
        : undefined,
    ),
    previousPiece: options.previousPiece,
  });
  throwIfAborted(options.signal);
  return {
    ...result,
    extractionMethod: "llm",
    reviewRequired: reviewRequiredForExtraction(options.sourceNote, {
      requiresReview: result.requiresReview,
      diagnostics: result.diagnostics,
    }),
  };
}

/**
 * Merge by id so a note that reached the vault and is still projected in the batch overlay is one
 * candidate, not two identical ones that read as an ambiguous match. The overlay carries this
 * batch's newer projected state, so it normally wins — except when the durable note reached a
 * terminal status after the projection, which the stale active copy must not revive.
 */
async function batchCandidateNotes(
  storage: LongTermMemoryStorage,
  overlay?: ReadonlyMap<string, LtmNote>,
  committedNotes?: BatchCommittedNotes,
) {
  const candidates = new Map<string, LtmNote>();
  for (const note of await (committedNotes?.list() ?? storage.listNotes())) candidates.set(note.id, note);
  for (const note of overlay?.values() ?? []) {
    const durable = candidates.get(note.id);
    candidates.set(
      note.id,
      durable && (durable.status === "archived" || durable.status === "resolved") ? durable : note,
    );
  }
  return [...candidates.values()];
}

/** Listed threads carry their whole text, so fewer are listed than characters or relationships. */
const LISTED_THREAD_LIMIT = 20;

/**
 * The events the previous chat piece extracted, and the still-open threads, characters and relationships every
 * earlier piece (`chainSourceIds`) extracted, found by their link back to the piece's source note, so a later piece can
 * close a thread any earlier piece opened. A thread an earlier piece resolved, even in a pending draft, is not active.
 * Only notes this piece may link to or update are listed, so a listed id never fails scope resolution.
 * ponytail: events are not capped; one piece's output keeps them small. Threads are listed whole, so only the newest
 * LISTED_THREAD_LIMIT are returned; an older open thread is not offered for closing. To offer more, list older
 * threads by title only. Characters and relationships accumulate over the chain and are all returned, because identity
 * matching needs every one to keep a shared first name unmatched; the prompt lists the newest LISTED_MEMORY_LIMIT of
 * each kind. World and tone memories are returned for existingWorld and existingTone, which cap them with the vault's.
 * Like a listed thread or event, a pending character a later piece updates must be approved before that update.
 */
async function previousPieceContext(
  previous: NonNullable<ImportedSourceItem["previousPiece"]>,
  chainSourceIds: ReadonlySet<string>,
  scope: LtmScope,
  storage: LongTermMemoryStorage,
  overlay: ReadonlyMap<string, LtmNote>,
  committedNotes: BatchCommittedNotes,
): Promise<LtmPreviousPieceContext> {
  const usable = (await batchCandidateNotes(storage, overlay, committedNotes)).filter(
    (note) => note.status === "active" && canUpdateLtmScopedTarget(note.scope, scope),
  );
  const extractedFrom = (note: LtmNote, sourceIds: ReadonlySet<string>) =>
    note.links.some((link) => link.relation === "extracted_from" && sourceIds.has(link.target));
  const fromPrevious = usable.filter((note) => extractedFrom(note, new Set([previous.sourceNoteId])));
  const newestFromChain = (type: "character" | "relationship" | "thread" | "world" | "tone") =>
    usable
      .filter((note) => note.type === type && extractedFrom(note, chainSourceIds))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));
  return {
    tail: previous.tail,
    events: fromPrevious.filter((note) => note.type === "timeline_event"),
    threads: newestFromChain("thread").slice(0, LISTED_THREAD_LIMIT),
    characters: newestFromChain("character"),
    relationships: newestFromChain("relationship"),
    world: newestFromChain("world"),
    tone: newestFromChain("tone"),
  };
}

async function recompilePreparedWithFreshCandidates(
  prepared: PreparedSource,
  storage: LongTermMemoryStorage,
  overlay?: ReadonlyMap<string, LtmNote>,
  committedNotes?: BatchCommittedNotes,
) {
  if (!prepared.recompile) return null;
  try {
    return await prepared.recompile({
      candidateNotes: await batchCandidateNotes(storage, overlay, committedNotes),
    });
  } catch (error) {
    // Freshness is best-effort: a failed scan must not fail a commit that the preparation
    // snapshot could already finalize.
    logger.warn(error, "[ltm] Commit-time reconciliation refresh failed; using the preparation snapshot");
    return null;
  }
}

type BatchCommittedNotes = ReturnType<typeof batchCommittedNotes>;

/**
 * The committed vault notes for one batch, listed once instead of once per item. Notes that any vault write touches
 * afterwards (source refreshes, draft apply, anything else) are re-read before the next listing, so the list stays
 * equal to a fresh listNotes(), in the same order. A write that names no files, or a failed re-read, lists again.
 */
function batchCommittedNotes(storage: LongTermMemoryStorage) {
  let notes: Map<string, LtmNote> | undefined;
  const written = new Set<string>();
  const stop = watchLtmVaultWrites(storage.root, (paths) => {
    if (!notes) return;
    if (!paths) notes = undefined;
    else for (const path of paths) if (path.startsWith(`${LTM_VAULT_DIR}/`)) written.add(basename(path, ".json"));
  });
  const refresh = async () => {
    if (notes && written.size) {
      const noteIds = [...written];
      written.clear();
      const fresh = await storage.getNotesByIds(noteIds).catch(() => undefined);
      // A failed re-read, or a write that named no files while it ran, falls back to a full listing below.
      if (!fresh || !notes) notes = undefined;
      else {
        let added = false;
        for (const noteId of noteIds) {
          const note = fresh.get(noteId);
          if (!note) notes.delete(noteId);
          else {
            added ||= !notes.has(noteId);
            notes.set(noteId, note);
          }
        }
        // listNotes() orders by id; keep that order so the candidate order a fresh listing gives is unchanged.
        if (added) notes = new Map([...notes].sort(([left], [right]) => left.localeCompare(right)));
      }
    }
    if (!notes) {
      written.clear();
      notes = new Map((await storage.listNotes()).map((note) => [note.id, note]));
    }
    return notes.values();
  };
  return {
    stop,
    // Chain workers list outside the commit lock; refreshing under the (reentrant) vault lock keeps two callers from
    // seeing each other's cleared writes as already applied.
    list: () => withLtmVaultLock(storage.root, refresh),
  };
}

async function commitPreparedLongTermMemorySource(
  prepared: PreparedSource,
  options: {
    root?: string;
    overlay?: Map<string, LtmNote>;
    applyLowRisk?: boolean;
    committedNotes?: BatchCommittedNotes;
    /** A background import's earlier drafts, newest first: a read that falls far short of the last one waits. */
    earlierDrafts?: () => Promise<LtmExtractionDraft[]>;
  },
) {
  const storage = new LongTermMemoryStorage(options.root);
  // ponytail: serialize finalization per vault; use narrower locks only if local commit throughput becomes a bottleneck.
  return withLtmVaultLock(storage.root, async () => {
    // Reconcile against the committed vault plus any sibling projections this batch already
    // prepared, then finalize. A concurrent import or sibling source may have created the
    // compatible target after the preparation snapshot that reconciliation originally saw.
    const fresh = await recompilePreparedWithFreshCandidates(
      prepared,
      storage,
      options.overlay,
      options.committedNotes,
    );
    const response = fresh?.response ?? prepared.response;
    const diagnostics = fresh?.diagnostics ?? prepared.diagnostics;
    const outcome = fresh?.outcome ?? prepared.outcome;
    const accounting = fresh?.accounting ?? prepared.accounting;
    // Prefer preparation's reviewRequired when recompile did not run; otherwise use the
    // pre-truncation requiresReview from the fresh compile so truncated warnings still gate.
    const reviewRequired = fresh
      ? reviewRequiredForExtraction(prepared.sourceNote, {
          requiresReview: fresh.requiresReview,
          diagnostics,
        })
      : prepared.reviewRequired ||
        reviewRequiredForExtraction(prepared.sourceNote, {
          diagnostics,
        });
    // A background read of unchanged text that keeps far fewer memories than the last read of it is more likely a
    // model slip than a better reading: it waits in Review, and the last read's draft stays if it is still waiting.
    const sourceHash = sourceHashForEvidenceUnitExtraction(prepared.sourceNote);
    const readsThisText = (draft: LtmExtractionDraft) =>
      draft.source.sourceNoteId === prepared.sourceNote.id && draft.source.sourceHash === sourceHash;
    const passedDrafts = await options.earlierDrafts?.();
    const lastRead = passedDrafts?.find(readsThisText);
    // Units that match memories already saved are deduplicated, not kept, so a re-read of applied text counts them.
    const found = (counts?: LtmExtractionAccounting) => (counts?.keptUnits ?? 0) + (counts?.deduplications ?? 0);
    const lastFound = found(lastRead?.accounting);
    const fallsShort = lastFound >= 6 && found(accounting) * 3 < lastFound;
    if (fallsShort)
      logger.info(
        "[ltm] Source %s found %d memories where its last read found %d; the new draft waits in Review",
        prepared.sourceNote.id,
        found(accounting),
        lastFound,
      );
    // A reworded memory passes the duplicate match, so once a read of this text was applied, a later read that creates
    // notes waits in Review. Any applied read counts: the newest may itself still be waiting. Drafts are listed here
    // when the caller passed none, which covers Re-extract.
    // A partly applied draft stays pending, and a later read supersedes it, so its applied mutation ids count too.
    // ponytail: finished drafts expire (persistence/retention.ts), after which a re-read applies again. To hold for
    // longer, record on the source note which text was applied.
    const rereadOfApplied =
      response.mutations.some((mutation) => mutation.kind === "create_note") &&
      (passedDrafts ?? (await new LongTermMemoryDraftStore(options.root).listDrafts())).some(
        (draft) =>
          readsThisText(draft) &&
          (draft.status === "accepted" || draft.status === "auto_applied" || Boolean(draft.appliedMutationIds?.length)),
      );
    const draft = await finalizeLongTermMemoryExtractionDraft(
      {
        sourceNote: prepared.sourceNote,
        sourceFingerprintBeforeBinding: prepared.sourceFingerprintBeforeBinding,
        response,
        scope: prepared.sourceNote.destinationScope ?? prepared.sourceNote.scope,
        modes: prepared.sourceNote.modes,
        extractionMode: prepared.extractionMode,
        operationId: prepared.operationId,
        diagnostics,
        outcome,
        accounting,
        reviewRequired: reviewRequired || fallsShort || rereadOfApplied,
        ...(fallsShort && lastRead?.status === "pending" ? { keepPendingDraftId: lastRead.id } : {}),
        chatId: prepared.chatId,
        afterWrite: (draft, superseded) => addRejectedSuggestions(draft, options.root, superseded),
      },
      { root: options.root, overlay: options.overlay },
    );
    const markCurrent = canMarkCurrent({ ...prepared, outcome, diagnostics });
    const note =
      markCurrent && draft.source.extractionFingerprint
        ? await storage.updateNote(prepared.sourceNote.id, {
            ...(prepared.sourceNote.destinationScope !== undefined
              ? { destinationScope: prepared.sourceNote.destinationScope }
              : {}),
            modes: prepared.sourceNote.modes,
            extractionFingerprint: draft.source.extractionFingerprint,
          })
        : prepared.sourceNote;
    const fingerprintPersisted = markCurrent && Boolean(note.extractionFingerprint);
    const applyResult =
      options.applyLowRisk && !draft.reviewRequired && fingerprintPersisted && draft.mutations.length
        ? await applyLongTermMemoryDraft(draft.id, {
            root: options.root,
            actor: "maintenance_api",
            autoApplyLowRiskOnly: true,
            rebuildIndexes: false,
            operationId: prepared.operationId,
          }).catch((error: unknown) => {
            // Apply drops a rewrite from an auto-apply, so this is for other refusals: it may name a note only
            // the previous piece's still-unapplied draft creates. The draft is already written, so it waits for
            // review instead of failing the piece.
            if (
              error instanceof LtmDraftApplyError &&
              (error.code === "destructive_disposition_requires_explicit_review" ||
                error.code === "ltm_draft_target_missing")
            )
              return null;
            throw error;
          })
        : null;
    const finalDraft = applyResult?.draft ?? draft;
    return {
      draft: finalDraft,
      note,
      fingerprintPersisted,
      applyResult,
      response,
      diagnostics,
      outcome,
      accounting,
      reviewRequired: draft.reviewRequired,
    };
  });
}

export async function processLongTermMemorySource(options: PrepareOptions & { applyLowRisk?: boolean }) {
  const prepared = await prepareLongTermMemorySource(options);
  const committed = await commitPreparedLongTermMemorySource(prepared, {
    root: options.root,
    applyLowRisk: options.applyLowRisk,
  });
  if (committed.applyResult?.appliedMutationIds.length) scheduleLongTermMemoryIndexRebuild(options.root);
  return {
    operationId: prepared.operationId,
    draft: committed.draft,
    diagnostics: committed.diagnostics,
    outcome: committed.outcome,
    accounting: committed.accounting,
    response: committed.response,
    appliedMutationIds: committed.applyResult?.appliedMutationIds ?? [],
    skippedMutationIds: committed.applyResult?.skippedMutationIds ?? [],
  };
}

function failed(
  item: ImportedSourceItem,
  method: "llm" | "deterministic",
  stage: "extract" | "finalize",
  error: unknown,
  isCancelled: boolean,
  prepared?: PreparedSource,
  modelName?: string,
): LtmImportedSourceResult {
  // An unexpected failure's message can carry file paths or library internals, so it stays in the server log.
  const unexpected = !isCancelled && !(error instanceof LtmServiceError);
  if (unexpected) logger.error(error, "[ltm] Failed to %s imported source %s", stage, item.sourceId);
  const message =
      !isCancelled && failureCode(error, stage) === "model_unavailable"
        ? `The connection does not serve the extraction model${modelName ? ` "${modelName}"` : ""}. Check the model name.`
        : unexpected
          ? `Failed to ${stage} imported source. Details are in the server log.`
          : error instanceof Error
            ? error.message
            : `Failed to ${stage} imported source`,
    base = {
      sourceId: item.sourceId,
      title: item.title,
      note: item.note,
      created: item.created,
      sourceWriteStatus: item.created ? ("created" as const) : ("refreshed" as const),
      extractionMode: item.extractionMode,
      extractionMethod: method,
      retryable: retryableFailure(error, failureCode(error, stage), isCancelled),
      draft: null,
      outcome: prepared?.outcome ?? {
        state: "no_suggestions_created" as const,
        incomplete: false,
        totalCandidates: 0,
        keptUnits: 0,
        droppedUnits: 0,
        droppedCandidates: [],
        droppedCandidateDetailsTruncated: false,
      },
      accounting: prepared?.accounting ?? {
        providerCandidates: 0,
        normalizedAdditions: 0,
        parserRejections: 0,
        validationRejections: 0,
        deduplications: 0,
        keptUnits: 0,
      },
      appliedMutationIds: [],
      skippedMutationIds: [],
    };
  return isCancelled
    ? {
        ...base,
        extractionStatus: "cancelled",
        // retryableFailure() is always true for a cancellation; this only tells the type.
        retryable: true,
        error: { code: "cancelled", message },
        diagnostics: [...(prepared?.diagnostics ?? []), { severity: "warning", code: "cancelled", message }],
      }
    : {
        ...base,
        extractionStatus: "failed",
        error: { code: failureCode(error, stage), message },
        diagnostics: [
          ...(prepared?.diagnostics ?? []),
          { severity: "error", code: failureCode(error, stage), message },
        ],
      };
}

export async function processLongTermMemorySourceBatch(options: {
  items: ImportedSourceItem[];
  languageModel?: PackageLanguageModel | null;
  mode?: LtmMode;
  modes?: LtmMode[];
  instruction?: string;
  operationId: string;
  signal: AbortSignal;
  applyLowRisk?: boolean;
  /** Background import: a read that keeps far fewer memories than the last read of the same text waits in Review. */
  keepPendingDrafts?: boolean;
  concurrency: number;
  root: string;
  chatId?: string;
}) {
  type Outcome =
    | { state: "prepared"; item: ImportedSourceItem; prepared: PreparedSource }
    | { state: "failed"; result: LtmImportedSourceResult }
    | { state: "committed"; result: LtmImportedSourceResult };
  const outcomes: Array<Outcome | undefined> = new Array(options.items.length);
  const overlay = new Map<string, LtmNote>();
  // Only applied mutations change indexed memories; a draft left for review or a source refresh does not.
  let hasAppliedMutations = false;
  const storage = new LongTermMemoryStorage(options.root);
  const committedNotes = batchCommittedNotes(storage);
  let deterministicSnapshot: Promise<LtmNote[]> | undefined;
  // Listed once per batch: a batch reads each source once, so its own drafts never count as an earlier read.
  let earlierDrafts: Promise<LtmExtractionDraft[]> | undefined;
  const commitItem = async (item: ImportedSourceItem, prepared: PreparedSource): Promise<LtmImportedSourceResult> => {
    try {
      throwIfAborted(options.signal);
      const committed = await commitPreparedLongTermMemorySource(prepared, {
        root: options.root,
        overlay,
        applyLowRisk: options.applyLowRisk,
        committedNotes,
        ...(options.keepPendingDrafts
          ? { earlierDrafts: () => (earlierDrafts ??= new LongTermMemoryDraftStore(options.root).listDrafts()) }
          : {}),
      });
      hasAppliedMutations ||= (committed.applyResult?.appliedMutationIds.length ?? 0) > 0;
      // extractionStatus and retryable both follow outcome.incomplete, which the union type cannot see.
      return {
        sourceId: item.sourceId,
        title: item.title,
        note: committed.note,
        created: item.created,
        sourceWriteStatus: item.created ? "created" : "refreshed",
        extractionMode: item.extractionMode,
        extractionStatus: committed.outcome.incomplete === true ? "incomplete" : "succeeded",
        extractionMethod: prepared.extractionMethod,
        retryable: committed.outcome.incomplete === true,
        draft: committed.draft,
        diagnostics: committed.diagnostics,
        outcome: committed.outcome,
        accounting: committed.accounting,
        appliedMutationIds: committed.applyResult?.appliedMutationIds ?? [],
        skippedMutationIds: committed.applyResult?.skippedMutationIds ?? [],
        markedCurrent: committed.fingerprintPersisted,
      } as LtmImportedSourceResult;
    } catch (error) {
      return failed(item, prepared.extractionMethod, "finalize", error, cancelled(error, options.signal), prepared);
    }
  };
  // A chat piece extracts after the piece before it, so that piece's committed events and threads are known: the
  // pieces of one chat form a chain that prepares and commits in order, while separate chains run in parallel.
  const indexBySourceNote = new Map(options.items.map((item, index) => [item.note.id, index]));
  const followers = new Map<number, number>();
  options.items.forEach((item, index) => {
    const before = item.previousPiece ? indexBySourceNote.get(item.previousPiece.sourceNoteId) : undefined;
    if (before !== undefined && before !== index && !followers.has(before)) followers.set(before, index);
  });
  // The source notes of every earlier piece of an item's chat in this batch, back to the first or to one an earlier
  // import read.
  const chainSourceIds = (item: ImportedSourceItem) => {
    const ids = new Set<string>();
    for (
      let previous = item.previousPiece;
      previous && !ids.has(previous.sourceNoteId);
      previous = options.items[indexBySourceNote.get(previous.sourceNoteId) ?? -1]?.previousPiece
    )
      ids.add(previous.sourceNoteId);
    return ids;
  };
  const followerIndexes = new Set(followers.values());
  const heads = options.items.flatMap((_, index) => (followerIndexes.has(index) ? [] : [index]));
  let next = 0;
  // A permanent failure fails every later model call the same way, so no new item starts, not even a deterministic one
  // (#2497). Items already running finish; the rest get no result.
  let stopped = false;
  try {
    await Promise.all(
      Array.from({ length: Math.min(Math.max(options.concurrency, 1), heads.length) }, async () => {
        while (!stopped && next < heads.length) {
          for (
            let index: number | undefined = heads[next++];
            index !== undefined && !stopped;
            index = followers.get(index)
          ) {
            const item = options.items[index]!,
              directGameMode = Boolean(item.deterministicSourceText);
            try {
              const prepared = await prepareLongTermMemorySource({
                sourceNote: item.note,
                languageModel: options.languageModel,
                mode: options.mode,
                modes: options.modes,
                extractionMode: item.extractionMode,
                instruction: options.instruction,
                operationId: options.operationId,
                signal: options.signal,
                root: options.root,
                chatId: options.chatId,
                directGameMode,
                directSourceText: item.deterministicSourceText,
                existingNotes: directGameMode
                  ? await (deterministicSnapshot ??= new LongTermMemoryStorage(options.root).listNotes())
                  : undefined,
                previousPiece: item.previousPiece
                  ? await previousPieceContext(
                      item.previousPiece,
                      chainSourceIds(item),
                      item.note.destinationScope ?? item.note.scope,
                      storage,
                      overlay,
                      committedNotes,
                    )
                  : undefined,
              });
              outcomes[index] = { state: "prepared", item, prepared };
            } catch (error) {
              const isCancelled = cancelled(error, options.signal);
              // A cancelled import still runs every item, so each one reports as cancelled.
              stopped ||= !isCancelled && PERMANENT_FAILURE_CODES.has(failureCode(error, "extract"));
              outcomes[index] = {
                state: "failed",
                result: failed(
                  item,
                  directGameMode ? "deterministic" : "llm",
                  "extract",
                  error,
                  isCancelled,
                  undefined,
                  options.languageModel?.model,
                ),
              };
            }
            const prepared = outcomes[index];
            if (followers.has(index) && prepared?.state === "prepared")
              outcomes[index] = { state: "committed", result: await commitItem(prepared.item, prepared.prepared) };
          }
        }
      }),
    );
    const results: LtmImportedSourceResult[] = [];
    // Hold one vault lock across the ordered commit loop: the shared overlay carries this batch's
    // projections, so an independent write landing between items could otherwise make it stale
    // against the vault at the next item's commit-time reconciliation. The lock is reentrant, so each
    // commit reuses it; the post-batch index rebuild stays outside and runs after release.
    // ponytail: a chat piece with a follower committed above under its own lock, so an overlay copy can go stale while
    // the follower's model call runs. Apply's freshness check still guards the vault; to close the gap, drop overlay
    // entries for ids committedNotes reports written.
    await withLtmVaultLock(storage.root, async () => {
      for (const entry of outcomes) {
        if (!entry) continue;
        results.push(entry.state === "prepared" ? await commitItem(entry.item, entry.prepared) : entry.result);
      }
    });
    if (hasAppliedMutations) scheduleLongTermMemoryIndexRebuild(options.root);
    return results;
  } finally {
    committedNotes.stop();
  }
}
