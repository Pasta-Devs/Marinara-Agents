import {
  isLtmSourceLikeNote,
  ltmDraftReviewResponseSchema,
  type LtmDraftBlockReason,
  type LtmDraftFreshness,
  type LtmDraftMutation,
  type LtmDraftReviewDraft,
  type LtmDraftReviewMutation,
  type LtmDraftReviewResponse,
  type LtmDraftReviewSource,
  type LtmDraftReviewTarget,
  type LtmDraftStatus,
  type LtmExtractionDiagnostic,
  type LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { changesWaitingForHeld, noteIdForLtmDraftMutation, projectLtmDraftOntoNotes } from "./draft-projector.js";
import { LongTermMemoryDraftStore } from "./draft-store.js";
import { nowIso, uniqueStrings } from "../ltm-utils.js";
import { isLtmSourceExtractionFingerprintCurrent } from "../extraction/source-hash.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { canUpdateLtmScopedTarget, isSharedLtmScopedTarget } from "../extraction/scoped-targets.js";

export type ProjectLtmDraftReviewOptions = {
  root?: string;
  sourceNoteId?: string;
  chatId?: string;
  status?: LtmDraftStatus;
  includeInvalidated?: boolean;
};
type MutableSource = {
  sourceNoteId: string;
  modes: Set<LtmNote["modes"][number]>;
  drafts: LtmDraftReviewDraft[];
  targets: Map<string, LtmDraftReviewTarget>;
};

export async function projectLongTermMemoryDraftReview(
  options: ProjectLtmDraftReviewOptions = {},
): Promise<LtmDraftReviewResponse> {
  const store = new LongTermMemoryDraftStore(options.root);
  const storage = new LongTermMemoryStorage(options.root);
  const drafts = (await store.listDrafts({ chatId: options.chatId }))
    .filter((draft) =>
      options.status
        ? draft.status === options.status
        : draft.status === "pending" || (options.includeInvalidated && draft.status === "invalidated"),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const sourceNoteIds = drafts.map((draft) => draft.source.sourceNoteId);
  const overlayNoteIds = drafts.flatMap((draft) => draft.mutations.map(noteIdForLtmDraftMutation));
  const notes = await storage.getNotesByIds(uniqueStrings([...sourceNoteIds, ...overlayNoteIds]));
  const openThreads = await storage.listNotes({ type: "thread", status: "active" });
  const overlay = new Map(notes);
  const sourceNotes = notes;
  const sources = new Map<string, MutableSource>();
  for (const draft of drafts) {
    const sourceNoteId = draft.source.sourceNoteId;
    if (!sourceNoteId) continue;
    const included = !options.sourceNoteId || sourceNoteId === options.sourceNoteId;
    const source: MutableSource | null = included
      ? (sources.get(sourceNoteId) ?? { sourceNoteId, modes: new Set(), drafts: [], targets: new Map() })
      : null;
    if (source) {
      sources.set(sourceNoteId, source);
      for (const mode of draft.modes) source.modes.add(mode);
    }
    const freshness = draftFreshness(draft, sourceNotes.get(sourceNoteId) ?? null);
    const blockReasons = blockReasonsForDraft(draft, freshness);
    const mutationIds = new Set(draft.mutations.map((mutation) => mutation.id));
    const rowDiagnostics = new Map<string, LtmExtractionDiagnostic[]>();
    const deduplications: LtmExtractionDiagnostic[] = [];
    const diagnostics: LtmExtractionDiagnostic[] = [];
    for (const diagnostic of draft.diagnostics ?? []) {
      if (diagnostic.code === "deduplicated_evidence_unit") deduplications.push(diagnostic);
      else if (diagnostic.mutationId && mutationIds.has(diagnostic.mutationId))
        rowDiagnostics.set(diagnostic.mutationId, [...(rowDiagnostics.get(diagnostic.mutationId) ?? []), diagnostic]);
      else diagnostics.push(diagnostic);
    }
    if (draft.mutations.length) {
      try {
        const projection = projectLtmDraftOntoNotes({
          notes: overlay,
          mutations: draft.mutations,
          context: { source: draft.source, scope: draft.scope, modes: draft.modes },
          timestamp: nowIso(),
          holdOverLimit: true,
        });
        const mutations = new Map(draft.mutations.map((mutation) => [mutation.id, mutation]));
        const waiting = projection.held.length
          ? changesWaitingForHeld({
              ...projection,
              notes: new Map([
                ...(await storage.getNotesByIds(linkTargets(draft.mutations, projection.notes))),
                ...projection.notes,
              ]),
              mutations: draft.mutations,
              sourceNoteId,
            })
          : new Set<string>();
        const addRows = (
          noteId: string,
          note: { title?: string; type: LtmNote["type"] },
          rows: LtmDraftReviewMutation[],
        ) => {
          if (!source) return;
          const target = source.targets.get(noteId);
          if (target) {
            target.rows.push(...rows);
            target.title ??= note.title;
          } else source.targets.set(noteId, { noteId, title: note.title, noteType: note.type, rows });
        };
        for (const note of projection.projections) {
          // Read at review time, so a memory shared after extraction still says so before you accept.
          const shared = Boolean(note.before && isSharedLtmScopedTarget(note.before.scope, draft.scope));
          const rows: LtmDraftReviewMutation[] = note.mutations.map((item) => ({
            draftId: draft.id,
            mutation: mutations.get(item.mutationId)!,
            disposition: item.disposition,
            diagnostics: [
              ...(rowDiagnostics.get(item.mutationId) ?? []),
              ...suspiciousResolvedThreadDiagnostics(item, note.after, openThreads),
              ...(waiting.has(item.mutationId) ? [waitsForFullMemoryDiagnostic(item.mutationId, note.noteId)] : []),
              ...(shared ? [sharedMemoryUpdateDiagnostic(item.mutationId, note.noteId)] : []),
            ],
            changes: item.changes,
          }));
          addRows(note.noteId, note.after, rows);
        }
        const newNotes = new Map(
          draft.mutations.flatMap((mutation) =>
            mutation.kind === "create_note" ? [[mutation.note.id, mutation.note] as const] : [],
          ),
        );
        for (const item of projection.held) {
          const mutation = mutations.get(item.mutationId)!;
          const before = overlay.get(item.noteId);
          const saved = projection.notes.get(item.noteId);
          const note = saved ?? newNotes.get(item.noteId);
          if (!note) continue;
          addRows(item.noteId, note, [
            {
              draftId: draft.id,
              mutation,
              disposition: item.disposition,
              diagnostics: [
                ...(rowDiagnostics.get(item.mutationId) ?? []),
                saved || mutation.kind === "create_note"
                  ? memoryFullDiagnostic(item.mutationId, item.noteId)
                  : waitsForFullMemoryDiagnostic(item.mutationId, item.noteId),
                ...(before && isSharedLtmScopedTarget(before.scope, draft.scope)
                  ? [sharedMemoryUpdateDiagnostic(item.mutationId, item.noteId)]
                  : []),
              ],
              changes: [],
            },
          ]);
        }
        if (!blockReasons.length) for (const note of projection.projections) overlay.set(note.noteId, note.after);
      } catch (error) {
        blockReasons.push({
          code: "projection_failed",
          message: error instanceof Error ? error.message : "Draft projection failed.",
        });
      }
    }
    if (source)
      source.drafts.push({
        draft,
        freshness,
        blockReasons,
        diagnostics,
        candidateRejections: draft.extractionOutcome?.droppedCandidates ?? [],
        deduplications,
      });
  }
  const projectedSources: LtmDraftReviewSource[] = [...sources.values()].map((source) => ({
    sourceNoteId: source.sourceNoteId,
    modes: [...source.modes],
    drafts: source.drafts,
    targets: [...source.targets.values()],
  }));
  return ltmDraftReviewResponseSchema.parse({
    generatedAt: nowIso(),
    sources: projectedSources,
    counts: {
      sources: projectedSources.length,
      drafts: projectedSources.reduce((sum, source) => sum + source.drafts.length, 0),
      mutations: projectedSources.reduce(
        (sum, source) =>
          sum +
          source.drafts.reduce(
            (draftSum, item) => draftSum + (item.draft.status === "pending" ? item.draft.mutations.length : 0),
            0,
          ),
        0,
      ),
      blockedDrafts: projectedSources.reduce(
        (sum, source) => sum + source.drafts.filter((item) => item.blockReasons.length).length,
        0,
      ),
      candidateRejections: projectedSources.reduce(
        (sum, source) => sum + source.drafts.reduce((draftSum, item) => draftSum + item.candidateRejections.length, 0),
        0,
      ),
      deduplications: projectedSources.reduce(
        (sum, source) => sum + source.drafts.reduce((draftSum, item) => draftSum + item.deduplications.length, 0),
        0,
      ),
    },
  });
}

function suspiciousResolvedThreadDiagnostics(
  item: { mutationId: string; disposition: string },
  note: LtmNote,
  openThreads: LtmNote[],
): LtmExtractionDiagnostic[] {
  if (item.disposition !== "new" || note.type !== "thread" || note.status !== "resolved") return [];
  const text = noteText(note);
  if (!text) return [];
  const match = openThreads
    .filter((candidate) => canUpdateLtmScopedTarget(candidate.scope, note.scope))
    .map((candidate) => ({ candidate, score: lexicalSimilarity(text, noteText(candidate)) }))
    .filter((entry) => entry.score >= 0.72)
    .sort((left, right) => right.score - left.score)[0];
  if (!match) return [];
  return [
    {
      severity: "warning",
      code: "suspicious_resolved_thread_create",
      mutationId: item.mutationId,
      noteId: note.id,
      message: `Resolved thread text closely matches open thread ${match.candidate.id}; review whether this should update the existing thread.`,
      details: { existingThreadId: match.candidate.id, similarity: Number(match.score.toFixed(3)) },
    },
  ];
}

function sharedMemoryUpdateDiagnostic(mutationId: string, noteId: string): LtmExtractionDiagnostic {
  return {
    severity: "warning",
    code: "shared_memory_update",
    mutationId,
    noteId,
    message:
      "This memory is shared beyond this source, for example with a character or persona. Accepting adds this change everywhere it is shared; reject it to keep the change out.",
  };
}

function memoryFullDiagnostic(mutationId: string, noteId: string): LtmExtractionDiagnostic {
  return {
    severity: "warning",
    code: "projection_limit_exceeded",
    mutationId,
    noteId,
    message: "This memory is full, so this change does not fit. Remove some of its text or links, then add the change.",
  };
}

function waitsForFullMemoryDiagnostic(mutationId: string, noteId: string): LtmExtractionDiagnostic {
  return {
    severity: "warning",
    code: "waits_for_full_memory",
    mutationId,
    noteId,
    message:
      "This change goes with another one that does not fit because a memory is full. Make room for that one, then add them together.",
  };
}

/** Everything the changed memories link to, with the links still waiting in the draft. */
function linkTargets(mutations: LtmDraftMutation[], notes: ReadonlyMap<string, LtmNote>) {
  return uniqueStrings(
    mutations.flatMap((mutation) => [
      ...(notes.get(noteIdForLtmDraftMutation(mutation))?.links ?? []).map((link) => link.target),
      ...(mutation.kind === "add_link" ? [mutation.link.target] : []),
    ]),
  );
}

function noteText(note: LtmNote) {
  return Object.values(note.sections)
    .map((section) => section.text.trim())
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function lexicalSimilarity(left: string, right: string) {
  const leftTokens = new Set(left.split(" ").filter((token) => token.length >= 3));
  const rightTokens = new Set(right.split(" ").filter((token) => token.length >= 3));
  if (!leftTokens.size || !rightTokens.size) return 0;
  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared += 1;
  return shared / Math.min(leftTokens.size, rightTokens.size);
}

function draftFreshness(draft: LtmDraftReviewDraft["draft"], source: LtmNote | null): LtmDraftFreshness {
  if (draft.status === "superseded") return "superseded";
  if (draft.status === "invalidated") return "invalidated";
  if (draft.status !== "pending") return "not_pending";
  if (!source) return "missing";
  if (!isLtmSourceLikeNote(source)) return "invalid";
  if (!draft.source.extractionFingerprint) return "hashless";
  return isLtmSourceExtractionFingerprintCurrent(source, draft.source.extractionFingerprint) ? "fresh" : "stale";
}

function blockReasonsForDraft(
  draft: LtmDraftReviewDraft["draft"],
  freshness: LtmDraftFreshness,
): LtmDraftBlockReason[] {
  const reasons: LtmDraftBlockReason[] = [];
  const reason =
    freshness === "missing"
      ? { code: "source_missing" as const, message: "The source note no longer exists." }
      : freshness === "invalid"
        ? { code: "source_invalid" as const, message: "The source is no longer a source note." }
        : freshness === "hashless"
          ? {
              code: "source_context_unbound" as const,
              message:
                "This legacy draft is not bound to its extraction context. Extract the source again before applying it.",
            }
          : freshness === "stale"
            ? {
                code: "source_stale" as const,
                message: "The source or extraction context changed after this extraction.",
              }
            : freshness === "superseded"
              ? { code: "draft_superseded" as const, message: "A newer extraction superseded this draft." }
              : freshness === "invalidated"
                ? {
                    code: "draft_invalidated" as const,
                    message: draft.invalidationReason ?? "A targeted memory detail was deleted.",
                  }
                : freshness === "not_pending"
                  ? { code: "draft_not_pending" as const, message: "This draft is no longer pending review." }
                  : null;
  if (reason) reasons.push(reason);
  if (!draft.mutations.length) reasons.push({ code: "no_mutations", message: "No mutation survived extraction." });
  return reasons;
}
