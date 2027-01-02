import {
  hasLtmSourceSummarySceneTag,
  isLtmSourceLikeNote,
  ltmDraftMutationSchema,
  type LtmDraftLinkChoice,
  type LtmDraftMutation,
  type LtmDraftPreflightResponse,
  type LtmExtractionDraft,
  type LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { ltmScopesOverlap } from "../../../../../shared/src/features/agents/long-term-memory/scope.js";
import { recordLtmDebugEvent, withLtmDebugOperation } from "../maintenance/debug-log.js";
import {
  groupLtmDraftMutationsByNote,
  LtmDraftProjectionError,
  isAdditiveLtmSection,
  isDestructiveLtmRewrite,
  projectLtmDraftMutationGroup,
  projectLtmDraftOntoNotes,
} from "./draft-projector.js";
import { LongTermMemoryDraftStore } from "./draft-store.js";
import { nowIso } from "../ltm-utils.js";
import { logger } from "../package-runtime.js";
import { scheduleLongTermMemoryIndexRebuild } from "../recall/rebuild.js";
import { canUpdateLtmScopedTarget, isSharedLtmScopedTarget } from "../extraction/scoped-targets.js";
import { isLtmSourceExtractionFingerprintCurrent } from "../extraction/source-hash.js";
import { LongTermMemoryStorage } from "../persistence/storage.js";
import { LtmServiceError } from "../service-error.js";

export interface ApplyLtmDraftOptions {
  root?: string;
  actor?: string;
  rebuildIndexes?: boolean;
  autoApplyLowRiskOnly?: boolean;
  mutationIds?: string[];
  editedMutations?: Array<{ id: string } & Record<string, unknown>>;
  linkChoices?: LtmDraftLinkChoice[];
  /** One of several changes added together; the others can be in other drafts. */
  bulk?: boolean;
  operationId?: string;
}
export interface ApplyLtmDraftResult {
  draft: LtmExtractionDraft;
  appliedMutationIds: string[];
  skippedMutationIds: string[];
  autoIncludedMutationIds: string[];
  indexRebuild:
    { status: "not_requested" } | { status: "pending" } | { status: "succeeded" } | { status: "failed"; error: string };
}
export class LtmDraftApplyError extends LtmServiceError {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
  ) {
    super(message, statusCode, code);
    this.name = "LtmDraftApplyError";
  }
}

const DESTRUCTIVE_DISPOSITION_MESSAGE =
  "Rewrite and other destructive changes must be reviewed and applied one at a time.";

// Marking a thread resolved, or reopening it, keeps its text and can be switched back, so it is added with the rest
// of a bulk accept; archiving and an anchor note's status still go one at a time. "Save them for me" still skips it.
function blocksBulkAccept(...[note, mutation, disposition]: Parameters<typeof isDestructiveLtmRewrite>) {
  if (mutation.kind === "set_status" && mutation.status !== "archived" && !note?.tags.includes("anchor")) return false;
  return isDestructiveLtmRewrite(note, mutation, disposition);
}

function applyEdits(mutations: LtmDraftMutation[], edits: NonNullable<ApplyLtmDraftOptions["editedMutations"]>) {
  const originals = new Map(mutations.map((mutation) => [mutation.id, mutation]));
  const edited = new Map<string, LtmDraftMutation>();
  for (const edit of edits) {
    const original = originals.get(edit.id);
    if (!original)
      throw new LtmDraftApplyError(
        `Long-term memory edited mutation not found: ${edit.id}`,
        409,
        "ltm_draft_mutation_missing",
      );
    if (edited.has(edit.id))
      throw new LtmDraftApplyError(
        `Long-term memory edited mutation appears more than once: ${edit.id}`,
        400,
        "ltm_draft_edit_invalid",
      );
    if (edit.kind !== undefined && edit.kind !== original.kind)
      throw new LtmDraftApplyError(
        `Long-term memory edited mutation cannot change kind: ${edit.id}`,
        400,
        "ltm_draft_edit_invalid",
      );
    if (edit.claimKind !== undefined && edit.claimKind !== original.claimKind)
      throw new LtmDraftApplyError(
        `Long-term memory edited mutation cannot change claimKind: ${edit.id}`,
        400,
        "ltm_draft_edit_invalid",
      );
    const { id: _id, kind: _kind, claimKind: _claimKind, ...patch } = edit;
    const parsed = ltmDraftMutationSchema.safeParse({
      ...original,
      ...patch,
      id: original.id,
      kind: original.kind,
      claimKind: original.claimKind,
    });
    if (!parsed.success)
      throw new LtmDraftApplyError(
        `Long-term memory edited mutation is invalid (${edit.id}): ${parsed.error.issues[0]?.message ?? "schema validation failed"}`,
        400,
        "ltm_draft_edit_invalid",
      );
    edited.set(edit.id, parsed.data);
  }
  return mutations.map((mutation) => edited.get(mutation.id) ?? mutation);
}

export function ambiguousLtmDraftLinkChoiceError(
  draft: Pick<LtmExtractionDraft, "diagnostics">,
  original: LtmDraftMutation,
  edited: LtmDraftMutation,
  linkChoices: ReadonlyMap<string, LtmDraftLinkChoice> = new Map(),
) {
  const noteId = mutationTargetId(original);
  for (const diagnostic of draft.diagnostics ?? []) {
    if (diagnostic.code !== "ambiguous_subject_link_target" || diagnostic.noteId !== noteId) continue;
    const details = diagnostic.details as
      { linkTarget?: string; linkRelation?: string; candidateTargetNoteIds?: string[] } | undefined;
    if (!details?.linkTarget || !details.linkRelation || !details.candidateTargetNoteIds?.length) continue;
    const links = (mutation: LtmDraftMutation) =>
      mutation.kind === "create_note" ? mutation.note.links : mutation.kind === "add_link" ? [mutation.link] : [];
    if (!links(original).some((link) => link.target === details.linkTarget && link.relation === details.linkRelation))
      continue;
    const choice = linkChoices.get(linkChoiceKey(original.id, details.linkTarget, details.linkRelation));
    const chosen = links(edited).filter(
      (link) => link.relation === details.linkRelation && link.target === choice?.selectedTarget,
    );
    const candidates = links(edited).filter(
      (link) =>
        link.relation === details.linkRelation &&
        (link.target === details.linkTarget || details.candidateTargetNoteIds!.includes(link.target)),
    );
    if (
      !choice ||
      choice.linkTarget !== details.linkTarget ||
      choice.linkRelation !== details.linkRelation ||
      !details.candidateTargetNoteIds.includes(choice.selectedTarget) ||
      chosen.length !== 1 ||
      (edited.kind === "create_note" && candidates.length !== 1)
    )
      return new LtmDraftApplyError(
        `Choose a scoped target for ${details.linkTarget} from ${details.candidateTargetNoteIds.join(", ")} before accepting mutation ${original.id}.`,
        409,
        "ltm_draft_ambiguous_link",
      );
  }
  return null;
}

function mutationTargetId(mutation: LtmDraftMutation) {
  return mutation.kind === "create_note" ? mutation.note.id : mutation.noteId;
}

function linkChoiceKey(mutationId: string, linkTarget: string, linkRelation: string) {
  return `${mutationId}\u0000${linkRelation}\u0000${linkTarget}`;
}

function mutationLinks(mutation: LtmDraftMutation) {
  return mutation.kind === "create_note" ? mutation.note.links : mutation.kind === "add_link" ? [mutation.link] : [];
}

function assertCurrentAmbiguousLinkTargets(
  draft: LtmExtractionDraft,
  mutations: readonly LtmDraftMutation[],
  originals: readonly LtmDraftMutation[],
  existing: ReadonlyMap<string, LtmNote>,
  createIds: ReadonlySet<string>,
) {
  for (const mutation of mutations) {
    const links = mutationLinks(mutation);
    const original = originals.find((item) => item.id === mutation.id)!;
    for (const diagnostic of draft.diagnostics ?? []) {
      if (diagnostic.code !== "ambiguous_subject_link_target" || diagnostic.noteId !== mutationTargetId(mutation))
        continue;
      const details = diagnostic.details as
        { linkTarget?: string; linkRelation?: string; candidateTargetNoteIds?: string[] } | undefined;
      if (
        !details?.linkTarget ||
        !details.linkRelation ||
        !details.candidateTargetNoteIds?.length ||
        !mutationLinks(original).some(
          (link) => link.target === details.linkTarget && link.relation === details.linkRelation,
        )
      )
        continue;
      const chosen = links.filter(
        (link) => details.candidateTargetNoteIds!.includes(link.target) && link.relation === details.linkRelation,
      );
      if (chosen.length !== 1) continue;
      if (createIds.has(chosen[0]!.target)) {
        const create = mutations.find(
          (item): item is Extract<LtmDraftMutation, { kind: "create_note" }> =>
            item.kind === "create_note" && item.note.id === chosen[0]!.target,
        )!;
        const status =
          mutations
            .filter(
              (item): item is Extract<LtmDraftMutation, { kind: "set_status" }> =>
                item.kind === "set_status" && item.noteId === create.note.id,
            )
            .at(-1)?.status ?? (existing.get(create.note.id)?.status === "archived" ? "archived" : create.note.status);
        if (status === "archived")
          throw new LtmDraftApplyError(
            `The selected link target ${create.note.id} is archived. Choose another target.`,
            409,
            "ltm_draft_ambiguous_link_stale",
          );
        continue;
      }
      const target = existing.get(chosen[0]!.target);
      if (!target)
        throw new LtmDraftApplyError(
          `The selected link target ${chosen[0]!.target} is no longer available. Choose another target.`,
          409,
          "ltm_draft_ambiguous_link_stale",
        );
      if (target.status === "archived")
        throw new LtmDraftApplyError(
          `The selected link target ${target.id} is archived. Choose another target.`,
          409,
          "ltm_draft_ambiguous_link_stale",
        );
      if (!ltmScopesOverlap(target.scope, draft.scope, { includeGlobal: false }))
        throw new LtmDraftApplyError(
          `The selected link target ${target.id} is outside the draft scope. Choose another target.`,
          409,
          "ltm_draft_ambiguous_link_scope",
        );
    }
  }
}

function fallbackDisposition(mutation: LtmDraftMutation, existing: ReadonlyMap<string, LtmNote>) {
  if (mutation.kind === "create_note") return existing.has(mutation.note.id) ? "merge" : "new";
  if (mutation.kind === "append_section" || mutation.kind === "update_section") {
    const note = existing.get(mutation.noteId);
    return note && isAdditiveLtmSection(note, mutation.sectionKey) ? "merge" : "rewrite";
  }
  return mutation.kind === "add_link" || mutation.kind === "set_keywords" ? "merge" : "rewrite";
}

async function assertFresh(storage: LongTermMemoryStorage, draft: LtmExtractionDraft) {
  const id = draft.source.sourceNoteId;
  const source = id ? await storage.getNote(id) : null;
  if (!source)
    throw new LtmDraftApplyError(
      `Long-term memory draft source note not found: ${id ?? "unknown"}`,
      409,
      "ltm_draft_source_missing",
    );
  if (!isLtmSourceLikeNote(source))
    throw new LtmDraftApplyError(
      `Long-term memory draft source is not a source note: ${source.id}`,
      409,
      "ltm_draft_source_invalid",
    );
  if (!draft.source.extractionFingerprint)
    throw new LtmDraftApplyError(
      "This long-term memory draft was created before context-bound extraction. Extract the source again before applying it.",
      409,
      "ltm_draft_source_context_unbound",
    );
  if (!isLtmSourceExtractionFingerprintCurrent(source, draft.source.extractionFingerprint))
    throw new LtmDraftApplyError(
      "The long-term memory draft source or extraction context changed. Extract it again before applying this draft.",
      409,
      "ltm_draft_source_stale",
    );
}

async function preflight(
  storage: LongTermMemoryStorage,
  draft: LtmExtractionDraft,
  mutations: LtmDraftMutation[],
  {
    originals = draft.mutations,
    namedIds,
    holdOverLimit = false,
  }: { originals?: readonly LtmDraftMutation[]; namedIds: ReadonlySet<string> | null; holdOverLimit?: boolean },
) {
  const createIds = new Set<string>();
  const required = new Set<string>();
  const links = new Set<string>();
  const sourceEvidence = `source_note:${draft.source.sourceNoteId}`;
  for (const mutation of mutations) {
    if (!mutation.evidence.includes(sourceEvidence))
      throw new LtmDraftApplyError(
        `Long-term memory draft mutation ${mutation.id} must reference ${sourceEvidence}.`,
        400,
        "ltm_draft_mutation_invalid",
      );
    if (mutation.kind === "create_note") {
      if (isLtmSourceLikeNote(mutation.note) || mutation.note.type === "scene")
        throw new LtmDraftApplyError(
          `Long-term memory source extraction draft cannot create scene/source notes: ${mutation.note.id}`,
          400,
          "ltm_draft_mutation_invalid",
        );
      if (createIds.has(mutation.note.id))
        throw new LtmDraftApplyError(
          `Long-term memory draft creates the same note more than once: ${mutation.note.id}`,
          400,
          "ltm_draft_mutation_invalid",
        );
      createIds.add(mutation.note.id);
      for (const link of mutation.note.links) links.add(link.target);
    } else {
      required.add(mutation.noteId);
      if (mutation.kind === "add_link") links.add(mutation.link.target);
    }
  }
  const ids = [...new Set([...links, ...required, ...createIds])];
  let existing = await storage.getNotesByIds(ids);
  const storedLinkTargets = [...required].flatMap((id) => existing.get(id)?.links.map((link) => link.target) ?? []);
  for (const target of storedLinkTargets) links.add(target);
  if (storedLinkTargets.length) {
    existing = new Map([...existing, ...(await storage.getNotesByIds(storedLinkTargets))]);
  }
  assertCurrentAmbiguousLinkTargets(draft, mutations, originals, existing, createIds);
  for (const id of links)
    if (!createIds.has(id) && !existing.has(id))
      throw new LtmDraftApplyError(
        `Long-term memory draft link target not found: ${id}`,
        409,
        "ltm_draft_target_missing",
      );
  // A memory shared beyond the draft's scope takes only changes the caller named itself: never low-risk auto-apply's
  // (those changes are never low risk; this is the backstop), and never one included alongside another row.
  const unnamedTargetIds = new Set(
    mutations.filter((mutation) => !namedIds?.has(mutation.id)).map((mutation) => mutationTargetId(mutation)),
  );
  for (const id of required)
    if (!createIds.has(id)) {
      const note = existing.get(id);
      if (!note)
        throw new LtmDraftApplyError(
          `Long-term memory draft mutation target not found: ${id}`,
          409,
          "ltm_draft_target_missing",
        );
      if (isLtmSourceLikeNote(note) || note.type === "scene")
        throw new LtmDraftApplyError(
          `Long-term memory source extraction draft cannot mutate scene/source notes: ${id}`,
          400,
          "ltm_draft_mutation_invalid",
        );
      if (
        !canUpdateLtmScopedTarget(note.scope, draft.scope) &&
        !(isSharedLtmScopedTarget(note.scope, draft.scope) && !unnamedTargetIds.has(id))
      )
        throw new LtmDraftApplyError(
          `Long-term memory draft cannot mutate ${id} because it belongs to another scope.`,
          409,
          "ltm_draft_target_scope_conflict",
        );
    }
  for (const mutation of mutations)
    if (mutation.kind === "create_note") {
      if (!canUpdateLtmScopedTarget(mutation.note.scope, draft.scope))
        throw new LtmDraftApplyError(
          `Long-term memory draft cannot create ${mutation.note.id} because its scope does not match the draft.`,
          400,
          "ltm_draft_mutation_invalid",
        );
      const note = existing.get(mutation.note.id);
      if (note && !canUpdateLtmScopedTarget(note.scope, mutation.note.scope))
        throw new LtmDraftApplyError(
          `Long-term memory draft cannot merge scoped create ${mutation.note.id} into an existing note from another scope.`,
          409,
          "ltm_draft_target_scope_conflict",
        );
    }
  const pendingConflicts = mutations.flatMap((mutation) => {
    const note =
      mutation.kind === "create_note"
        ? (existing.get(mutation.note.id) ?? mutation.note)
        : existing.get(mutation.noteId);
    return (note?.conflicts ?? []).filter((conflict) => conflict.resolution === "pending");
  });
  if (pendingConflicts.length)
    throw new LtmDraftProjectionError(
      "This change has unresolved conflicts. Choose a resolution before applying it.",
      "unresolved_conflict",
    );
  const baseNotes = new Map(existing);
  const projected = projectLtmDraftOntoNotes({
    notes: baseNotes,
    mutations,
    context: { source: draft.source, scope: draft.scope, modes: draft.modes },
    timestamp: nowIso(),
    holdOverLimit,
  });
  const heldIds = new Set(projected.held.map((item) => item.mutationId));
  const projectedMutations = mutations.filter((mutation) => !heldIds.has(mutation.id));
  const eventIds = new Set(
    [...projected.notes.values()].flatMap((note) =>
      note.type === "timeline_event" &&
      note.links.some((link) => link.relation === "extracted_from" && link.target === draft.source.sourceNoteId)
        ? [note.id]
        : [],
    ),
  );
  const affectedIds = new Set(
    projectedMutations.map((mutation) => (mutation.kind === "create_note" ? mutation.note.id : mutation.noteId)),
  );
  const changedIds = new Set(
    projectedMutations.flatMap((mutation) =>
      mutation.claimKind === "change" ? [mutation.kind === "create_note" ? mutation.note.id : mutation.noteId] : [],
    ),
  );
  for (const noteId of affectedIds) {
    const note = projected.notes.get(noteId);
    if (!note) continue;
    if (note.type === "timeline_event") {
      if (!eventIds.has(note.id))
        throw new LtmDraftProjectionError(
          `Timeline event ${note.id} must link to draft source ${draft.source.sourceNoteId}.`,
          "missing_timeline_grounding",
        );
    } else if (changedIds.has(noteId) && !note.links.some((link) => eventIds.has(link.target))) {
      // Its event, or the link to it, is what did not fit, so the change waits with it.
      if (heldIds.size) {
        for (const mutation of projectedMutations)
          if (mutation.claimKind === "change" && mutationTargetId(mutation) === noteId) heldIds.add(mutation.id);
        continue;
      }
      throw new LtmDraftProjectionError(
        `Long-term memory ${note.id} must link to a timeline event grounded in the same source.`,
        "missing_timeline_grounding",
      );
    }
  }
  return { ...projected, heldIds };
}

export async function preflightLongTermMemoryDraft(
  id: string,
  options: {
    root?: string;
    mutationIds: string[];
    editedMutations?: Array<{ id: string } & Record<string, unknown>>;
    linkChoices?: LtmDraftLinkChoice[];
    bulk?: boolean;
  },
): Promise<LtmDraftPreflightResponse> {
  const store = new LongTermMemoryDraftStore(options.root);
  const draft = await store.getDraft(id);
  if (!draft) throw new LtmDraftApplyError(`Long-term memory draft not found: ${id}`, 404, "ltm_draft_not_found");
  if (draft.status !== "pending")
    throw new LtmDraftApplyError(`Long-term memory draft is not pending: ${id}`, 409, "ltm_draft_not_pending");
  const selectedIds = new Set(options.mutationIds);
  const unknown = options.mutationIds.filter(
    (mutationId) => !draft.mutations.some((mutation) => mutation.id === mutationId),
  );
  if (unknown.length)
    throw new LtmDraftApplyError(
      `Long-term memory draft mutation not found: ${unknown.join(", ")}`,
      409,
      "ltm_draft_mutation_missing",
    );
  const storage = new LongTermMemoryStorage(options.root);
  try {
    await assertFresh(storage, draft);
  } catch (error) {
    if (!(error instanceof LtmDraftApplyError)) throw error;
    const selectedMutations = draft.mutations.filter((mutation) => selectedIds.has(mutation.id));
    return {
      draftId: id,
      selectedMutationIds: [...selectedIds],
      readyMutationIds: [],
      blockedMutationIds: selectedMutations.map((mutation) => mutation.id),
      autoIncludedMutationIds: [],
      rows: selectedMutations.map((mutation) => ({
        mutationId: mutation.id,
        targetId: mutationTargetId(mutation),
        disposition: "rewrite" as const,
        status: "blocked" as const,
        autoIncluded: false,
        blockers: [{ code: error.code, message: error.message }],
        conflicts: mutation.kind === "create_note" ? (mutation.note.conflicts ?? []) : [],
      })),
    };
  }
  const previouslyApplied = new Set(draft.appliedMutationIds ?? []);
  const edited = applyEdits(draft.mutations, options.editedMutations ?? []);
  const mutations = edited.filter((mutation) => selectedIds.has(mutation.id) && !previouslyApplied.has(mutation.id));
  if (!mutations.length)
    throw new LtmDraftApplyError(
      "Long-term memory draft has no pending mutations selected for preflight.",
      409,
      "ltm_draft_no_pending_mutations",
    );

  const blockers = new Map<string, { code: string; message: string }[]>();
  const addBlocker = (mutationIds: string[], error: unknown) => {
    // An unexpected failure's message can carry file paths or library internals, so it stays in the server log.
    if (!(error instanceof LtmServiceError)) logger.error(error, "[ltm] Preflight failed for draft %s", id);
    const message =
      error instanceof LtmServiceError
        ? error.message
        : "Long-term memory preflight failed. Details are in the server log.";
    const code = error instanceof LtmDraftProjectionError ? error.code : "preflight_blocked";
    for (const mutationId of mutationIds)
      blockers.set(mutationId, [...(blockers.get(mutationId) ?? []), { code, message }]);
  };

  const linkChoices = new Map(
    (options.linkChoices ?? []).map((choice) => [
      linkChoiceKey(choice.mutationId, choice.linkTarget, choice.linkRelation),
      choice,
    ]),
  );
  for (const mutation of mutations) {
    const original = draft.mutations.find((item) => item.id === mutation.id)!;
    const error = ambiguousLtmDraftLinkChoiceError(draft, original, mutation, linkChoices);
    if (error) addBlocker([mutation.id], error);
  }

  const selected = [...mutations];
  let existing = await storage.getNotesByIds([
    ...new Set(
      edited.flatMap((mutation) => [
        mutationTargetId(mutation),
        ...(mutation.kind === "create_note"
          ? mutation.note.links.map((link) => link.target)
          : mutation.kind === "add_link"
            ? [mutation.link.target]
            : []),
      ]),
    ),
  ]);
  const eventCreateByNoteId = new Map(
    edited.flatMap((mutation) =>
      mutation.kind === "create_note" && mutation.note.type === "timeline_event"
        ? [[mutation.note.id, mutation] as const]
        : [],
    ),
  );
  let preflightMutations = [...selected];
  let expanded = true;
  while (expanded) {
    expanded = false;
    const selectedNoteIds = new Set(preflightMutations.map((mutation) => mutationTargetId(mutation)));
    const changedNoteIds = new Set(
      preflightMutations
        .filter((mutation) => mutation.claimKind === "change")
        .map((mutation) => mutationTargetId(mutation)),
    );
    const dependencies = edited.filter((mutation) => {
      if (preflightMutations.some((item) => item.id === mutation.id)) return false;
      if (mutation.kind === "create_note" && selectedNoteIds.has(mutation.note.id) && !existing.has(mutation.note.id))
        return true;
      if (
        mutation.kind === "add_link" &&
        changedNoteIds.has(mutation.noteId) &&
        eventCreateByNoteId.has(mutation.link.target)
      )
        return true;
      return preflightMutations.some((item) => {
        const links =
          item.kind === "create_note"
            ? item.note.links
            : item.kind === "add_link"
              ? [item.link]
              : (existing.get(item.noteId)?.links ?? []);
        return links.some((link) => eventCreateByNoteId.has(link.target) && mutationTargetId(mutation) === link.target);
      });
    });
    if (dependencies.length) {
      preflightMutations = [...dependencies, ...preflightMutations];
      expanded = true;
    }
  }
  for (const mutation of preflightMutations.filter((item) => !selectedIds.has(item.id))) {
    const original = draft.mutations.find((item) => item.id === mutation.id)!;
    const error = ambiguousLtmDraftLinkChoiceError(draft, original, mutation, linkChoices);
    if (error) addBlocker([mutation.id], error);
  }
  const autoIncludedIds = preflightMutations
    .filter((mutation) => !selectedIds.has(mutation.id))
    .map((mutation) => mutation.id);
  const targetIds = new Set(preflightMutations.map(mutationTargetId));
  const bulkApply = options.bulk || selected.length > 1;
  const projectionRows = new Map<string, { disposition: "new" | "merge" | "rewrite" }>();
  try {
    const projection = await preflight(storage, draft, preflightMutations, { namedIds: selectedIds });
    for (const item of projection.projections)
      for (const row of item.mutations) projectionRows.set(row.mutationId, row);
  } catch (error) {
    const mutationsByTarget = new Map<string, LtmDraftMutation[]>();
    for (const mutation of preflightMutations) {
      const targetId = mutationTargetId(mutation);
      mutationsByTarget.set(targetId, [...(mutationsByTarget.get(targetId) ?? []), mutation]);
    }
    let failedGroup = false;
    for (const mutationsForTarget of mutationsByTarget.values()) {
      try {
        const projection = await preflight(storage, draft, mutationsForTarget, { namedIds: selectedIds });
        for (const item of projection.projections)
          for (const row of item.mutations) projectionRows.set(row.mutationId, row);
      } catch (singleError) {
        failedGroup = true;
        addBlocker(
          mutationsForTarget.map((mutation) => mutation.id),
          singleError,
        );
      }
    }
    if (!failedGroup)
      addBlocker(
        preflightMutations.map((mutation) => mutation.id),
        error,
      );
  }

  existing = new Map([...existing, ...(await storage.getNotesByIds([...targetIds]))]);
  const rows = preflightMutations.map((mutation) => {
    const projectedRow = projectionRows.get(mutation.id);
    const disposition = projectedRow?.disposition ?? fallbackDisposition(mutation, existing);
    const mutationBlockers = [...(blockers.get(mutation.id) ?? [])];
    if (bulkApply && blocksBulkAccept(existing.get(mutationTargetId(mutation)) ?? null, mutation, disposition))
      mutationBlockers.push({
        code: "destructive_disposition_requires_explicit_review",
        message: DESTRUCTIVE_DISPOSITION_MESSAGE,
      });
    const noteConflicts = mutation.kind === "create_note" ? (mutation.note.conflicts ?? []) : [];
    const storedConflicts = existing.get(mutationTargetId(mutation))?.conflicts ?? [];
    const conflicts = [
      ...new Map(
        [...storedConflicts, ...noteConflicts].map((conflict) => [JSON.stringify(conflict), conflict]),
      ).values(),
    ];
    return {
      mutationId: mutation.id,
      targetId: mutationTargetId(mutation),
      disposition,
      status: mutationBlockers.length ? ("blocked" as const) : ("ready" as const),
      autoIncluded: autoIncludedIds.includes(mutation.id),
      blockers: mutationBlockers,
      conflicts,
    };
  });
  const blockedMutationIds = rows.filter((row) => row.status === "blocked").map((row) => row.mutationId);
  return {
    draftId: id,
    selectedMutationIds: [...selectedIds],
    readyMutationIds: rows.filter((row) => row.status === "ready").map((row) => row.mutationId),
    blockedMutationIds,
    autoIncludedMutationIds: autoIncludedIds,
    rows,
  };
}

function lowRisk(mutation: LtmDraftMutation) {
  if (mutation.risk !== "low") return false;
  const scene =
    mutation.kind === "create_note"
      ? mutation.note.id.startsWith("scene_")
      : mutation.noteId.startsWith("scene_") ||
        (mutation.kind === "add_link" && mutation.link.target.startsWith("scene_"));
  return (
    !scene &&
    !(
      mutation.kind === "create_note" &&
      (hasLtmSourceSummarySceneTag(mutation.note.tags) || mutation.note.conflicts?.length)
    )
  );
}

async function filterAutoApplyDependencies(storage: LongTermMemoryStorage, mutations: LtmDraftMutation[]) {
  const createIds = new Set(
    mutations.flatMap((mutation) => (mutation.kind === "create_note" ? [mutation.note.id] : [])),
  );
  const targets = [
    ...new Set(
      mutations.flatMap((mutation) =>
        mutation.kind === "add_link"
          ? [mutation.link.target]
          : mutation.kind === "create_note"
            ? mutation.note.links.map((link) => link.target)
            : [],
      ),
    ),
  ];
  if (!targets.length) return mutations;
  const existing = await storage.getNotesByIds(targets.filter((target) => !createIds.has(target)));
  let selected = mutations;
  while (true) {
    const selectedCreates = new Set(
      selected.flatMap((mutation) => (mutation.kind === "create_note" ? [mutation.note.id] : [])),
    );
    const next = selected.filter((mutation) => {
      const available = (target: string) => existing.has(target) || selectedCreates.has(target);
      if (mutation.kind === "add_link") return available(mutation.link.target);
      if (mutation.kind === "create_note") return mutation.note.links.every((link) => available(link.target));
      return true;
    });
    if (next.length === selected.length) return selected;
    selected = next;
  }
}

export async function applyLongTermMemoryDraft(
  id: string,
  options: ApplyLtmDraftOptions = {},
): Promise<ApplyLtmDraftResult> {
  return withLtmDebugOperation(
    {
      root: options.root,
      operationId: options.operationId,
      phase: "apply",
      action: "apply_draft",
      draftId: id,
      details: {
        actor: options.actor,
        mutationIds: options.mutationIds,
        autoApplyLowRiskOnly: options.autoApplyLowRiskOnly,
      },
    },
    (operationId) => applyInner(id, { ...options, operationId }),
  );
}

async function applyInner(
  id: string,
  options: ApplyLtmDraftOptions & { operationId: string },
): Promise<ApplyLtmDraftResult> {
  const store = new LongTermMemoryDraftStore(options.root);
  return store.withDraftLock(id, async () => {
    let draft = await store.getDraft(id);
    if (!draft) throw new LtmDraftApplyError(`Long-term memory draft not found: ${id}`, 404, "ltm_draft_not_found");
    if (draft.status !== "pending")
      throw new LtmDraftApplyError(
        `Long-term memory draft is not pending: ${id}`,
        409,
        draft.status === "superseded"
          ? "ltm_draft_superseded"
          : draft.status === "invalidated"
            ? "ltm_draft_invalidated"
            : "ltm_draft_not_pending",
      );
    if (draft.reviewRequired && options.autoApplyLowRiskOnly)
      return {
        draft,
        appliedMutationIds: [],
        skippedMutationIds: draft.mutations.map((mutation) => mutation.id),
        autoIncludedMutationIds: [],
        indexRebuild: { status: "not_requested" },
      };
    const duplicateIds = draft.mutations
      .map((mutation) => mutation.id)
      .filter((item, index, all) => all.indexOf(item) !== index);
    if (duplicateIds.length) throw new Error(`Long-term memory draft has duplicate mutation id: ${duplicateIds[0]}`);
    const storage = new LongTermMemoryStorage(options.root);
    await assertFresh(storage, draft);
    const selectedIds = options.mutationIds ? new Set(options.mutationIds) : null;
    const unknown = options.mutationIds?.filter(
      (mutationId) => !draft!.mutations.some((mutation) => mutation.id === mutationId),
    );
    if (unknown?.length)
      throw new LtmDraftApplyError(
        `Long-term memory draft mutation not found: ${unknown.join(", ")}`,
        409,
        "ltm_draft_mutation_missing",
      );
    const previouslyApplied = new Set(draft.appliedMutationIds ?? []);
    const originalDraftMutations = draft.mutations;
    if (options.editedMutations?.length) {
      for (const edit of options.editedMutations) {
        if (previouslyApplied.has(edit.id))
          throw new LtmDraftApplyError(
            `Long-term memory edited mutation was already applied: ${edit.id}`,
            409,
            "ltm_draft_edit_already_applied",
          );
      }
      draft = {
        ...draft,
        mutations: applyEdits(draft.mutations, options.editedMutations),
      };
    }
    let selected = draft.mutations.filter(
      (mutation) =>
        (!selectedIds || selectedIds.has(mutation.id)) && (!options.autoApplyLowRiskOnly || lowRisk(mutation)),
    );
    const autoApplyEligibleIds = options.autoApplyLowRiskOnly ? new Set(selected.map((mutation) => mutation.id)) : null;
    const autoIncludedMutationIds: string[] = [];
    if (selectedIds && !options.autoApplyLowRiskOnly) {
      const targets = new Set(
        selected
          .filter((mutation) => mutation.kind !== "create_note")
          .map((mutation) => (mutation as Exclude<LtmDraftMutation, { kind: "create_note" }>).noteId),
      );
      const dependencies = draft.mutations.filter(
        (mutation): mutation is Extract<LtmDraftMutation, { kind: "create_note" }> =>
          mutation.kind === "create_note" && !selectedIds.has(mutation.id) && targets.has(mutation.note.id),
      );
      const existing = await storage.getNotesByIds([
        ...dependencies.map((mutation) => mutation.note.id),
        ...draft.mutations.flatMap((mutation) => (mutation.kind === "create_note" ? [] : [mutation.noteId])),
      ]);
      const included = dependencies.filter((mutation) => !existing.has(mutation.note.id));
      autoIncludedMutationIds.push(...included.map((mutation) => mutation.id));
      selected = [...included, ...selected];
      let added = true;
      while (added) {
        added = false;
        const eventCreateByNoteId = new Map(
          draft.mutations.flatMap((mutation) =>
            mutation.kind === "create_note" && mutation.note.type === "timeline_event"
              ? [[mutation.note.id, mutation] as const]
              : [],
          ),
        );
        const eventMutationsByNoteId = new Map<string, LtmDraftMutation[]>();
        for (const mutation of draft.mutations) {
          const note =
            mutation.kind === "create_note"
              ? (existing.get(mutation.note.id) ?? mutation.note)
              : existing.get(mutation.noteId);
          if (note?.type !== "timeline_event") continue;
          eventMutationsByNoteId.set(mutation.kind === "create_note" ? mutation.note.id : mutation.noteId, [
            ...(eventMutationsByNoteId.get(mutation.kind === "create_note" ? mutation.note.id : mutation.noteId) ?? []),
            mutation,
          ]);
        }
        const selectedChangedNoteIds = new Set(
          selected.flatMap((mutation) =>
            mutation.claimKind === "change"
              ? [mutation.kind === "create_note" ? mutation.note.id : mutation.noteId]
              : [],
          ),
        );
        const selectedEventTargets = new Set(
          selected.flatMap((mutation) =>
            (mutation.kind === "create_note"
              ? mutation.note.links
              : mutation.kind === "add_link"
                ? [mutation.link]
                : (existing.get(mutation.noteId)?.links ?? [])
            )
              .filter((link) => eventMutationsByNoteId.has(link.target))
              .map((link) => link.target),
          ),
        );
        const eventLinks = draft.mutations.filter(
          (mutation): mutation is Extract<LtmDraftMutation, { kind: "add_link" }> =>
            mutation.kind === "add_link" &&
            selectedChangedNoteIds.has(mutation.noteId) &&
            eventCreateByNoteId.has(mutation.link.target),
        );
        for (const link of eventLinks) {
          if (!selected.some((mutation) => mutation.id === link.id)) {
            selected.push(link);
            autoIncludedMutationIds.push(link.id);
            added = true;
          }
          const create = eventCreateByNoteId.get(link.link.target);
          if (create && !selected.some((mutation) => mutation.id === create.id)) {
            selected.unshift(create);
            autoIncludedMutationIds.push(create.id);
            added = true;
          }
        }
        for (const target of selectedEventTargets) {
          const event = existing.get(target);
          if (
            event?.links.some((link) => link.relation === "extracted_from" && link.target === draft.source.sourceNoteId)
          )
            continue;
          // A shared event's changes wait for their own review rows.
          if (event && isSharedLtmScopedTarget(event.scope, draft.scope)) continue;
          for (const mutation of eventMutationsByNoteId.get(target) ?? []) {
            if (!selected.some((item) => item.id === mutation.id)) {
              selected.unshift(mutation);
              autoIncludedMutationIds.push(mutation.id);
              added = true;
            }
          }
        }
      }
    }
    const linkChoices = new Map(
      (options.linkChoices ?? []).map((choice) => [
        linkChoiceKey(choice.mutationId, choice.linkTarget, choice.linkRelation),
        choice,
      ]),
    );
    const excludedAmbiguousCreateIds = new Set<string>();
    selected = selected.filter((mutation) => {
      const original = originalDraftMutations.find((item) => item.id === mutation.id)!;
      const error = ambiguousLtmDraftLinkChoiceError(draft, original, mutation, linkChoices);
      if (error && !options.autoApplyLowRiskOnly) throw error;
      if (error && mutation.kind === "create_note") excludedAmbiguousCreateIds.add(mutation.note.id);
      return !error;
    });
    if (options.autoApplyLowRiskOnly) {
      selected = selected.filter(
        (mutation) => mutation.kind === "create_note" || !excludedAmbiguousCreateIds.has(mutation.noteId),
      );
      // A memory shared after extraction keeps its stored low risk: leave its rows for Review instead of failing the batch.
      const draftScope = draft.scope;
      const targets = await storage.getNotesByIds(
        selected.flatMap((mutation) => (mutation.kind === "create_note" ? [] : [mutation.noteId])),
      );
      selected = selected.filter((mutation) => {
        if (mutation.kind === "create_note") return true;
        const target = targets.get(mutation.noteId);
        return !target || !isSharedLtmScopedTarget(target.scope, draftScope);
      });
      selected = await filterAutoApplyDependencies(storage, selected);
    }
    if (options.editedMutations?.length) {
      const includedIds = new Set(selected.map((mutation) => mutation.id));
      for (const edit of options.editedMutations) {
        if (!includedIds.has(edit.id) && !autoApplyEligibleIds?.has(edit.id))
          throw new LtmDraftApplyError(
            `Edited mutation ${edit.id} is not selected and cannot be auto-included. Select it or discard its edit before accepting this batch.`,
            409,
            "ltm_draft_edit_not_included",
          );
      }
    }
    selected = selected.filter((mutation) => !previouslyApplied.has(mutation.id));
    // A rewrite always waits for explicit review, and so does a change its memory has no room for: leave it and what
    // depends on it in the draft and apply the rest.
    while (options.autoApplyLowRiskOnly && selected.length) {
      const byId = new Map(selected.map((mutation) => [mutation.id, mutation]));
      const { projections, heldIds } = await preflight(storage, draft, selected, {
        originals: originalDraftMutations,
        namedIds: null,
        holdOverLimit: true,
      });
      const waiting = new Set([
        ...heldIds,
        ...projections.flatMap((group) =>
          group.mutations
            .filter((row) => isDestructiveLtmRewrite(group.before, byId.get(row.mutationId)!, row.disposition))
            .map((row) => row.mutationId),
        ),
      ]);
      if (!waiting.size) break;
      selected = await filterAutoApplyDependencies(
        storage,
        selected.filter((mutation) => !waiting.has(mutation.id)),
      );
    }
    const skippedMutationIds = draft.mutations
      .filter((mutation) => !previouslyApplied.has(mutation.id) && !selected.some((item) => item.id === mutation.id))
      .map((mutation) => mutation.id);
    await recordLtmDebugEvent({
      root: options.root,
      operationId: options.operationId,
      phase: "apply",
      action: "mutations_selected",
      status: selected.length ? "ok" : options.autoApplyLowRiskOnly ? "skipped" : "warning",
      draftId: id,
      sourceNoteId: draft.source.sourceNoteId,
      mutationIds: selected.map((mutation) => mutation.id),
      details: { skippedMutationIds },
    });
    if (!selected.length) {
      if (options.autoApplyLowRiskOnly)
        return {
          draft,
          appliedMutationIds: [],
          skippedMutationIds,
          autoIncludedMutationIds,
          indexRebuild: { status: "not_requested" },
        };
      throw new LtmDraftApplyError(
        `Long-term memory draft has no mutations selected for apply: ${id}`,
        409,
        "ltm_draft_no_pending_mutations",
      );
    }
    const projection = await preflight(storage, draft, selected, {
      originals: originalDraftMutations,
      namedIds: options.autoApplyLowRiskOnly
        ? null
        : (selectedIds ?? new Set(draft.mutations.map((mutation) => mutation.id))),
    });
    const userSelectedCount = selectedIds
      ? selected.filter((mutation) => selectedIds.has(mutation.id)).length
      : selected.length;
    const selectedById = new Map(selected.map((mutation) => [mutation.id, mutation]));
    if (
      (options.bulk || userSelectedCount > 1) &&
      projection.projections.some((group) =>
        group.mutations.some((row) =>
          blocksBulkAccept(group.before, selectedById.get(row.mutationId)!, row.disposition),
        ),
      )
    )
      throw new LtmDraftApplyError(
        DESTRUCTIVE_DISPOSITION_MESSAGE,
        409,
        "destructive_disposition_requires_explicit_review",
      );
    let progress = await store.updateDraftUnlocked(id, {
      applyState: "applying",
      mutations: draft.mutations,
    });
    if (!progress) throw new Error(`Long-term memory draft disappeared during apply: ${id}`);
    const appliedMutationIds: string[] = [];
    for (const group of groupLtmDraftMutationsByNote(selected)) {
      const create = group.mutations.find(
        (mutation): mutation is Extract<LtmDraftMutation, { kind: "create_note" }> => mutation.kind === "create_note",
      );
      const existing = await storage.getNote(group.noteId);
      const type = existing?.type ?? create?.note.type;
      if (!type)
        throw new LtmDraftProjectionError(
          `Long-term memory mutation target not found: ${group.noteId}`,
          "missing_target",
        );
      await storage.projectNote(
        group.noteId,
        type,
        (current) =>
          projectLtmDraftMutationGroup({
            existing: current,
            mutations: group.mutations,
            context: {
              source: draft.source,
              scope: draft.scope,
              modes: draft.modes,
            },
            timestamp: nowIso(),
          }).after,
      );
      const groupIds = group.mutations.map((mutation) => mutation.id);
      appliedMutationIds.push(...groupIds);
      progress = (await store.updateDraftUnlocked(id, {
        applyState: "applying",
        appliedAt: progress.appliedAt ?? nowIso(),
        appliedMutationIds: [...new Set([...(progress.appliedMutationIds ?? []), ...groupIds])],
      }))!;
    }
    const partial = skippedMutationIds.length > 0;
    const shouldRebuild = options.rebuildIndexes !== false && appliedMutationIds.length > 0;
    const final = await store.updateDraftStatusUnlocked(
      id,
      options.autoApplyLowRiskOnly && !partial ? "auto_applied" : partial ? "pending" : "accepted",
      {
        appliedAt: progress.appliedAt,
        applyState: partial ? "not_started" : "complete",
        indexRebuildStatus: shouldRebuild ? "pending" : "not_requested",
        indexRebuildAt: shouldRebuild ? nowIso() : undefined,
        indexRebuildError: undefined,
        mutations: partial
          ? draft.mutations.filter((mutation) => skippedMutationIds.includes(mutation.id))
          : draft.mutations,
        appliedMutationIds: [...new Set([...(progress.appliedMutationIds ?? []), ...appliedMutationIds])],
        skippedMutationIds,
      },
    );
    if (!final) throw new Error(`Long-term memory draft disappeared during apply: ${id}`);
    let indexRebuild: ApplyLtmDraftResult["indexRebuild"] = {
      status: "not_requested",
    };
    if (shouldRebuild) {
      // One background rebuild covers every draft applied within its quiet period ("apply all" sends one request
      // per draft); recall waits for it, so the draft stays `pending` and a failure shows in the index status.
      scheduleLongTermMemoryIndexRebuild(options.root);
      indexRebuild = { status: "pending" };
    }
    return {
      draft: final,
      appliedMutationIds,
      skippedMutationIds,
      autoIncludedMutationIds,
      indexRebuild,
    };
  });
}
