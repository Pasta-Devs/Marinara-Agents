import {
  ltmNoteSchema,
  type LtmConflict,
  type LtmDraftMutation,
  type LtmDraftSource,
  type LtmLink,
  type LtmMode,
  type LtmNote,
  type LtmScope,
  type LtmSection,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmScopeChatIds,
  getLtmScopeGroupIds,
  getLtmScopePersonaIds,
  withMergedLtmScopeLinks,
} from "../../../../../shared/src/features/agents/long-term-memory/scope.js";
import {
  getLtmActiveKeywords,
  ltmKeywordKey,
  normalizeLtmKeywordIntent,
  uniqueLtmKeywords,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import { uniqueLinks } from "../../../../../shared/src/features/agents/long-term-memory/utils.js";
import { stableStringify } from "../recall/chunking.js";
import { uniqueStrings } from "../ltm-utils.js";
import { canUpdateLtmScopedTarget, isSharedLtmScopedTarget } from "../extraction/scoped-targets.js";
import { subjectsEqual } from "../identity/subject-equality.js";
import { LtmServiceError } from "../service-error.js";
import { logger } from "../package-runtime.js";
import {
  absorbsSource,
  isAbsorbedEvidence,
  renderSectionContributions,
  sectionContributions,
  sourceContribution,
} from "../persistence/section-contributions.js";

export type LtmMutationDisposition = "new" | "merge" | "rewrite";
export type LtmDraftProjectionContext = { source: LtmDraftSource; scope: LtmScope; modes: LtmMode[] };
export type LtmProjectedChange = {
  kind: "section" | "link" | "keywords" | "status" | "subjects" | "title";
  key: string;
  before?: string;
  after: string;
};
export type LtmMutationProjection = {
  mutationId: string;
  noteId: string;
  disposition: LtmMutationDisposition;
  changes: LtmProjectedChange[];
};
export type LtmProjectedNoteMutationGroup = {
  noteId: string;
  before: LtmNote | null;
  after: LtmNote;
  changed: boolean;
  mutations: LtmMutationProjection[];
};
/** A change left out of a projection because its memory has no room for it. */
export type LtmHeldMutation = Pick<LtmMutationProjection, "mutationId" | "noteId" | "disposition">;

export class LtmDraftProjectionError extends LtmServiceError {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message, 409, code);
    this.name = "LtmDraftProjectionError";
  }
}

export function noteIdForLtmDraftMutation(mutation: LtmDraftMutation) {
  return mutation.kind === "create_note" ? mutation.note.id : mutation.noteId;
}

export function groupLtmDraftMutationsByNote(mutations: LtmDraftMutation[]) {
  const groups = new Map<string, LtmDraftMutation[]>();
  for (const mutation of mutations) {
    const id = noteIdForLtmDraftMutation(mutation);
    groups.set(id, [...(groups.get(id) ?? []), mutation]);
  }
  return [...groups.entries()].map(([noteId, group]) => ({
    noteId,
    mutations: [
      ...group.filter((item) => item.kind === "create_note"),
      ...group.filter((item) => item.kind !== "create_note"),
    ],
  }));
}

type LtmDraftMutationGroupOptions = {
  existing: LtmNote | null;
  mutations: LtmDraftMutation[];
  context: LtmDraftProjectionContext;
  timestamp: string;
};

export function projectLtmDraftMutationGroup(options: LtmDraftMutationGroupOptions): LtmProjectedNoteMutationGroup {
  try {
    return projectMutationGroup(options);
  } catch (error) {
    // The client gets the blocker; the server log keeps the code and note id (no memory text) to trace a lost piece.
    if (error instanceof LtmDraftProjectionError) {
      const noteId = options.mutations[0] ? noteIdForLtmDraftMutation(options.mutations[0]) : "none";
      logger.warn("[ltm] Draft projection failed for %s: %s", noteId, error.code);
    }
    throw error;
  }
}

function projectMutationGroup(options: LtmDraftMutationGroupOptions): LtmProjectedNoteMutationGroup {
  if (!options.mutations.length)
    throw new LtmDraftProjectionError("Cannot project an empty mutation group.", "empty_mutation_group");
  const noteId = noteIdForLtmDraftMutation(options.mutations[0]!);
  if (options.mutations.some((mutation) => noteIdForLtmDraftMutation(mutation) !== noteId)) {
    throw new LtmDraftProjectionError("A projected mutation group must target one note.", "mixed_mutation_targets");
  }
  let working = options.existing ? structuredClone(options.existing) : null;
  const projections: LtmMutationProjection[] = [];
  for (const mutation of options.mutations) {
    const before = working;
    working = projectMutation(before, mutation, options.context, options.timestamp);
    projections.push({
      mutationId: mutation.id,
      noteId,
      disposition: dispositionForMutation(before, mutation),
      changes: changesForMutation(before, working, mutation),
    });
  }
  if (!working)
    throw new LtmDraftProjectionError(`Long-term memory mutation target not found: ${noteId}`, "missing_target");
  working = { ...working, links: withSourceLink(noteId, working.links, options.context.source.sourceNoteId) };
  const changed =
    !options.existing || stableStringify(semanticNote(options.existing)) !== stableStringify(semanticNote(working));
  if (!changed && options.existing)
    return { noteId, before: options.existing, after: options.existing, changed: false, mutations: projections };
  const after = ltmNoteSchema.safeParse(
    options.existing
      ? {
          ...working,
          id: options.existing.id,
          type: options.existing.type,
          createdAt: options.existing.createdAt,
          updatedAt: options.timestamp,
          version: options.existing.version + 1,
        }
      : working,
  );
  if (after.success)
    return { noteId, before: options.existing, after: after.data, changed: true, mutations: projections };
  // Only a memory that is purely too big has run out of room; making room does not help any other failure.
  throw after.error.issues.every((issue) => issue.code === "too_big")
    ? new LtmDraftProjectionError(
        `Long-term memory projection for ${noteId} exceeds its storage contract: ${after.error.message}`,
        "projection_limit_exceeded",
      )
    : new LtmDraftProjectionError(
        `Long-term memory projection for ${noteId} breaks its storage contract: ${after.error.message}`,
        "projection_invalid",
      );
}

/**
 * Adds a note's changes one at a time and holds each one that does not fit, so a full section does not cost the rest.
 * ponytail: projects the kept changes again for each one, and only for a note already over a limit; carry the working
 * note forward if one draft ever holds hundreds of changes for one note.
 */
function projectWithinLimits(options: LtmDraftMutationGroupOptions) {
  let projection: LtmProjectedNoteMutationGroup | null = null;
  const kept: LtmDraftMutation[] = [];
  const held: LtmHeldMutation[] = [];
  for (const mutation of options.mutations) {
    // When a new memory itself does not fit, there is nothing to add its other changes to, so they are held with it.
    if (options.existing || projection || mutation.kind === "create_note") {
      try {
        projection = projectMutationGroup({ ...options, mutations: [...kept, mutation] });
        kept.push(mutation);
        continue;
      } catch (error) {
        if (!isProjectionLimitError(error)) throw error;
      }
    }
    held.push({
      mutationId: mutation.id,
      noteId: noteIdForLtmDraftMutation(mutation),
      disposition: dispositionForMutation(projection?.after ?? options.existing, mutation),
    });
  }
  return { projection, held };
}

function isProjectionLimitError(error: unknown) {
  return error instanceof LtmDraftProjectionError && error.code === "projection_limit_exceeded";
}

/** With `holdOverLimit`, a change its memory has no room for is listed in `held` instead of failing the whole draft. */
export function projectLtmDraftOntoNotes(options: {
  notes: ReadonlyMap<string, LtmNote>;
  mutations: LtmDraftMutation[];
  context: LtmDraftProjectionContext;
  timestamp: string;
  holdOverLimit?: boolean;
}) {
  const notes = new Map(options.notes);
  const projections: LtmProjectedNoteMutationGroup[] = [];
  const held: LtmHeldMutation[] = [];
  for (const group of groupLtmDraftMutationsByNote(options.mutations)) {
    const groupOptions = { ...options, existing: notes.get(group.noteId) ?? null, mutations: group.mutations };
    let projection: LtmProjectedNoteMutationGroup | null;
    try {
      projection = projectLtmDraftMutationGroup(groupOptions);
    } catch (error) {
      if (!options.holdOverLimit || !isProjectionLimitError(error)) throw error;
      const within = projectWithinLimits(groupOptions);
      projection = within.projection;
      held.push(...within.held);
    }
    if (!projection) continue;
    notes.set(group.noteId, projection.after);
    projections.push(projection);
  }
  return { notes, projections, held };
}

/**
 * The changes that fit but have to wait for a held one: their event, its new text or the link to it did not fit, or
 * they belong or link to a new memory that is held or waits. `notes` must include the events the changed memories link
 * to.
 */
export function changesWaitingForHeld(options: {
  notes: ReadonlyMap<string, LtmNote>;
  projections: LtmProjectedNoteMutationGroup[];
  held: LtmHeldMutation[];
  mutations: LtmDraftMutation[];
  sourceNoteId?: string;
}) {
  const waiting = new Set<string>();
  if (!options.held.length) return waiting;
  const heldIds = new Set(options.held.map((item) => item.mutationId));
  const newNoteIds = new Set(options.projections.flatMap((group) => (group.before ? [] : [group.noteId])));
  const isGroundedEvent = (id: string) => isLtmEventFromSource(options.notes.get(id), options.sourceNoteId);
  let before: number;
  do {
    before = waiting.size;
    const left = options.mutations.filter((mutation) => heldIds.has(mutation.id) || waiting.has(mutation.id));
    const leftNoteIds = new Set(left.map(noteIdForLtmDraftMutation));
    const missingNoteIds = new Set(
      left.flatMap((mutation) =>
        mutation.kind === "create_note" && (newNoteIds.has(mutation.note.id) || !options.notes.has(mutation.note.id))
          ? [mutation.note.id]
          : [],
      ),
    );
    const leftTextNoteIds = new Set(
      left
        .filter((mutation) => ["create_note", "append_section", "update_section"].includes(mutation.kind))
        .map(noteIdForLtmDraftMutation),
    );
    for (const mutation of options.mutations) {
      if (heldIds.has(mutation.id) || waiting.has(mutation.id)) continue;
      const noteId = noteIdForLtmDraftMutation(mutation);
      if (
        [noteId, ...ltmDraftMutationLinks(mutation).map((link) => link.target)].some((id) => missingNoteIds.has(id))
      ) {
        waiting.add(mutation.id);
        continue;
      }
      const note = options.notes.get(noteId);
      if (mutation.claimKind !== "change" || !note || note.type === "timeline_event") continue;
      if (note.links.some((link) => isGroundedEvent(link.target) && !leftTextNoteIds.has(link.target))) continue;
      const links = [
        ...note.links,
        ...left.filter((item) => noteIdForLtmDraftMutation(item) === noteId).flatMap(ltmDraftMutationLinks),
      ];
      if (links.some((link) => isGroundedEvent(link.target) || leftNoteIds.has(link.target))) waiting.add(mutation.id);
    }
  } while (waiting.size > before);
  return waiting;
}

/** A change rests on an event read from the same source. */
export function isLtmEventFromSource(note: LtmNote | undefined, sourceNoteId: string | undefined) {
  return (
    note?.type === "timeline_event" &&
    note.links.some((link) => link.relation === "extracted_from" && link.target === sourceNoteId)
  );
}

export function ltmDraftMutationLinks(mutation: LtmDraftMutation): LtmLink[] {
  return mutation.kind === "create_note" ? mutation.note.links : mutation.kind === "add_link" ? [mutation.link] : [];
}

export function isAdditiveLtmSection(note: Pick<LtmNote, "type" | "tags">, key: string) {
  if (note.tags.includes("anchor")) return false;
  if (note.type === "timeline_event") return true;
  if (note.type === "character") return !["items", "progression"].includes(key);
  if (note.type === "relationship" && key === "history") return true;
  if (note.type === "world") return true;
  if (note.type === "tone" && key === "observations") return true;
  return key === "anchors";
}

// The compiler replaces a non-additive section on purpose (a thread's sections, a relationship's state, a
// character's items and progression), so a section update on any non-anchor note applies with the rest; only an
// anchor note's sections and status, title or subject changes still apply one at a time.
export function isDestructiveLtmRewrite(
  note: Pick<LtmNote, "tags"> | null,
  mutation: LtmDraftMutation,
  disposition: LtmMutationDisposition,
) {
  if (disposition !== "rewrite") return false;
  if (mutation.kind === "update_section" || mutation.kind === "append_section")
    return Boolean(note?.tags.includes("anchor"));
  return true;
}

function projectMutation(
  current: LtmNote | null,
  mutation: LtmDraftMutation,
  context: LtmDraftProjectionContext,
  timestamp: string,
): LtmNote {
  if (mutation.kind === "create_note") {
    if (!canUpdateLtmScopedTarget(mutation.note.scope, context.scope))
      throw new LtmDraftProjectionError(
        `Long-term memory draft cannot create ${mutation.note.id} because its scope does not match the draft.`,
        "scope_mismatch",
      );
    const sections = Object.fromEntries(
      Object.entries(mutation.note.sections).map(([key, section]) => [
        key,
        renderSectionContributions(
          [
            sourceContribution(
              {
                ...section,
                evidence: uniqueStrings([...mutation.evidence, ...(section.evidence ?? [])]).slice(0, 100),
              },
              context.source,
            ),
          ],
          isAdditiveLtmSection(mutation.note, key),
        )!,
      ]),
    );
    const incoming = ltmNoteSchema.parse({
      ...mutation.note,
      // A suggestion from before 1.6.16 has no manual list: extraction chose its keywords (#2604).
      ...normalizeLtmKeywordIntent({ ...mutation.note, manualKeywords: mutation.note.manualKeywords ?? [] }),
      sections,
      createdAt: mutation.note.createdAt ?? timestamp,
      updatedAt: mutation.note.updatedAt ?? timestamp,
      version: mutation.note.version ?? 1,
    });
    if (!current) return incoming;
    assertCompatibleCreate(current, incoming);
    const mergedSections = { ...current.sections };
    // A piece a "Tidy sections" rewrite absorbed adds nothing on an unchanged re-read: its facts are already in the text.
    if (!absorbsSource(current, context.source))
      for (const [key, section] of Object.entries(incoming.sections))
        mergedSections[key] = mergeSection(
          current.sections[key],
          section,
          isAdditiveLtmSection(current, key),
          mutation.confidence,
          timestamp,
          context.source,
        );
    const currentKeywordIntent = normalizeLtmKeywordIntent(current);
    const incomingKeywordIntent = normalizeLtmKeywordIntent(incoming);
    const manualKeywords = uniqueLtmKeywords([
      ...currentKeywordIntent.manualKeywords,
      ...incomingKeywordIntent.manualKeywords,
    ]);
    // A keyword the user typed stays manual only, even when extraction proposes it again.
    const manualKeys = new Set(manualKeywords.map(ltmKeywordKey));
    const keywordIntent = withinLtmKeywordLimit(
      {
        keywords: uniqueLtmKeywords([...currentKeywordIntent.keywords, ...incomingKeywordIntent.keywords]).filter(
          (keyword) => !manualKeys.has(ltmKeywordKey(keyword)),
        ),
        manualKeywords,
        suppressedKeywords: uniqueLtmKeywords([
          ...currentKeywordIntent.suppressedKeywords,
          ...incomingKeywordIntent.suppressedKeywords,
        ]),
      },
      currentKeywordIntent.keywords,
    );
    return {
      ...current,
      title: current.title ?? incoming.title,
      status: current.status === "archived" ? current.status : incoming.status,
      modes: uniqueStrings([...current.modes, ...incoming.modes]) as LtmMode[],
      scope: mergeScopes(current.scope, incoming.scope),
      tags: uniqueStrings([...current.tags, ...incoming.tags]),
      ...keywordIntent,
      links: uniqueLinks([...current.links, ...incoming.links]),
      sections: mergedSections,
      conflicts: optionalConflicts(uniqueConflicts([...(current.conflicts ?? []), ...(incoming.conflicts ?? [])])),
      subjects: current.subjects ?? incoming.subjects,
    };
  }
  if (!current)
    throw new LtmDraftProjectionError(
      `Long-term memory mutation target not found: ${mutation.noteId}`,
      "missing_target",
    );
  // A shared note is projected for review; `preflight` in reconciliation.ts admits only changes the reviewer named.
  if (!canUpdateLtmScopedTarget(current.scope, context.scope) && !isSharedLtmScopedTarget(current.scope, context.scope))
    throw new LtmDraftProjectionError(
      `Long-term memory draft cannot mutate ${current.id} because it belongs to another scope.`,
      "scope_mismatch",
    );
  if (
    (mutation.kind === "append_section" || mutation.kind === "update_section") &&
    absorbsSource(current, context.source)
  )
    return current;
  if (mutation.kind === "append_section") {
    const section: LtmSection = {
      text: mutation.text,
      updatedAt: timestamp,
      salience: mutation.salience,
      confidence: mutation.confidence,
      importance: mutation.importance,
      dimensions: mutation.dimensions,
      dimensionChanges: mutation.dimensionChanges,
      evidence: mutation.evidence,
    };
    return {
      ...current,
      sections: {
        ...current.sections,
        [mutation.sectionKey]: mergeSection(
          current.sections[mutation.sectionKey],
          section,
          isAdditiveLtmSection(current, mutation.sectionKey),
          mutation.confidence,
          timestamp,
          context.source,
        ),
      },
    };
  }
  if (mutation.kind === "update_section")
    return {
      ...current,
      sections: {
        ...current.sections,
        [mutation.sectionKey]: mergeSection(
          current.sections[mutation.sectionKey],
          {
            ...mutation.section,
            evidence: uniqueStrings([...(mutation.section.evidence ?? []), ...mutation.evidence]),
          },
          isAdditiveLtmSection(current, mutation.sectionKey),
          mutation.confidence,
          timestamp,
          context.source,
        ),
      },
    };
  if (mutation.kind === "add_link") return { ...current, links: uniqueLinks([...current.links, mutation.link]) };
  if (mutation.kind === "set_keywords") {
    // Settle a note saved before origin tracking first: its keywords stay manual, extracted ones stay generated,
    // and a keyword the user typed is not copied into the generated list.
    const intent = normalizeLtmKeywordIntent(current);
    const manualKeys = new Set(intent.manualKeywords.map(ltmKeywordKey));
    const keywords = uniqueLtmKeywords([...intent.keywords, ...mutation.keywords]).filter(
      (keyword) => !manualKeys.has(ltmKeywordKey(keyword)),
    );
    return { ...current, ...withinLtmKeywordLimit({ ...intent, keywords }, intent.keywords) };
  }
  if (mutation.kind === "set_status") return { ...current, status: mutation.status };
  if (mutation.kind === "set_title") {
    if (current.type !== "character" || !current.subjects)
      throw new LtmDraftProjectionError(
        `Long-term memory alias choice requires a bound character note: ${current.id}.`,
        "invalid_subject_target",
      );
    return { ...current, title: mutation.title };
  }
  if (current.type !== "character" && current.type !== "relationship")
    throw new LtmDraftProjectionError(
      `Long-term memory subjects cannot be assigned to ${current.type} note ${current.id}.`,
      "invalid_subject_target",
    );
  if (current.subjects && !subjectsEqual(current.subjects, mutation.subjects))
    throw new LtmDraftProjectionError(
      `Long-term memory subject identity is already bound for ${current.id}.`,
      "subject_identity_mismatch",
    );
  return { ...current, subjects: current.subjects ?? mutation.subjects };
}

// A memory holds at most 30 keywords in all, as the note schema allows per list. Stacked drafts trim instead of
// failing the piece: manual keywords and the note's own generated ones stay, and new ones fill the room left, in
// arrival order. Removed keywords stay listed but leave room, as recall skips them.
export const LTM_NOTE_KEYWORD_LIMIT = 30;
function withinLtmKeywordLimit(
  intent: { keywords: string[]; manualKeywords: string[]; suppressedKeywords: string[] },
  existingKeywords: string[],
) {
  const manualKeywords = intent.manualKeywords.slice(0, LTM_NOTE_KEYWORD_LIMIT);
  const existingKeys = new Set(existingKeywords.map(ltmKeywordKey));
  // Only the removals that are kept leave room, so the count matches the note that is returned.
  const suppressedKeywords = intent.suppressedKeywords.slice(0, LTM_NOTE_KEYWORD_LIMIT);
  const suppressedKeys = new Set(suppressedKeywords.map(ltmKeywordKey));
  const keywords = intent.keywords.filter((keyword) => existingKeys.has(ltmKeywordKey(keyword)));
  const isActive = (keyword: string) => !suppressedKeys.has(ltmKeywordKey(keyword));
  let active = manualKeywords.filter(isActive).length + keywords.filter(isActive).length;
  for (const keyword of intent.keywords) {
    const key = ltmKeywordKey(keyword);
    if (existingKeys.has(key) || keywords.length >= LTM_NOTE_KEYWORD_LIMIT) continue;
    if (suppressedKeys.has(key)) keywords.push(keyword);
    else if (active < LTM_NOTE_KEYWORD_LIMIT) {
      keywords.push(keyword);
      active += 1;
    }
  }
  return { keywords, manualKeywords, suppressedKeywords };
}

function assertCompatibleCreate(existing: LtmNote, incoming: LtmNote) {
  if (existing.type !== incoming.type)
    throw new LtmDraftProjectionError(
      `Long-term memory draft cannot merge ${incoming.type} note ${incoming.id} into ${existing.type}.`,
      "note_type_mismatch",
    );
  if (!canUpdateLtmScopedTarget(existing.scope, incoming.scope))
    throw new LtmDraftProjectionError(
      `Long-term memory draft cannot merge scoped create ${incoming.id} into an existing note from another scope.`,
      "scope_mismatch",
    );
  if (existing.subjects && incoming.subjects && !subjectsEqual(existing.subjects, incoming.subjects))
    throw new LtmDraftProjectionError(
      `Long-term memory draft cannot merge a different subject identity into ${existing.id}.`,
      "subject_identity_mismatch",
    );
}

function mergeSection(
  existing: LtmSection | undefined,
  incoming: LtmSection,
  additive: boolean,
  confidence: number,
  timestamp: string,
  source: LtmDraftSource,
): LtmSection {
  if (!source.sourceNoteId || !source.sourceHash)
    throw new Error("Source-backed sections require source identity and hash.");
  const existingContributions = existing ? sectionContributions(existing) : [];
  const sameExtraction = existingContributions.filter(
    (item) =>
      item.owner === "source" && item.sourceNoteId === source.sourceNoteId && item.sourceHash === source.sourceHash,
  );
  const sourceSection = sameExtraction.length
    ? {
        ...incoming,
        text: additive
          ? mergeNormalizedSectionLines(sameExtraction.map((item) => item.text).join("\n\n"), incoming.text)
          : incoming.text,
        evidence: uniqueStrings([
          ...sameExtraction.flatMap((item) => item.evidence ?? []),
          ...(incoming.evidence ?? []),
        ]),
      }
    : incoming;
  // A section a removal-only tidy left linked to this piece keeps the pieces it absorbed when the piece is read again.
  const absorbed = existingContributions.flatMap((item) =>
    item.owner === "source" && item.sourceNoteId === source.sourceNoteId
      ? (item.evidence ?? []).filter(isAbsorbedEvidence)
      : [],
  );
  const contribution = sourceContribution(
    {
      ...sourceSection,
      ...(absorbed.length ? { evidence: uniqueStrings([...absorbed, ...(sourceSection.evidence ?? [])]) } : {}),
      confidence: Math.max(sourceSection.confidence ?? 0, confidence),
      updatedAt: timestamp,
    },
    source,
  );
  const contributions = [
    ...existingContributions.filter((item) => item.owner !== "source" || item.sourceNoteId !== source.sourceNoteId),
    contribution,
  ];
  if (contributions.length > 100)
    throw new LtmDraftProjectionError(
      "A projected section exceeds the 100-contribution limit.",
      "projection_limit_exceeded",
    );
  const rendered = renderSectionContributions(contributions, additive)!;
  if (rendered.text.length > 20_000)
    throw new LtmDraftProjectionError(
      "A projected section exceeds the 20,000-character text limit.",
      "projection_limit_exceeded",
    );
  return rendered;
}

export function mergeNormalizedSectionLines(existing: string | undefined, incoming: string) {
  const original = existing?.trim() ?? "";
  const seen = new Set(lines(original).map(normalizedLine));
  const novel = lines(incoming).filter((line) => {
    const key = normalizedLine(line);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return !original ? novel.join("\n") : novel.length ? `${original}\n\n${novel.join("\n")}` : original;
}

function dispositionForMutation(current: LtmNote | null, mutation: LtmDraftMutation): LtmMutationDisposition {
  if (mutation.kind === "create_note") return current ? "merge" : "new";
  if (mutation.kind === "append_section" || mutation.kind === "update_section")
    return current && isAdditiveLtmSection(current, mutation.sectionKey) ? "merge" : "rewrite";
  return mutation.kind === "add_link" || mutation.kind === "set_keywords" ? "merge" : "rewrite";
}

function changesForMutation(before: LtmNote | null, after: LtmNote, mutation: LtmDraftMutation): LtmProjectedChange[] {
  if (mutation.kind === "append_section" || mutation.kind === "update_section")
    return sectionChange(before, after, mutation.sectionKey);
  if (mutation.kind === "add_link")
    return before?.links.some((link) => linksEqual(link, mutation.link))
      ? []
      : [
          {
            kind: "link",
            key: `${mutation.link.relation}:${mutation.link.target}`,
            after: `${mutation.link.relation} ${mutation.link.target}${mutation.link.aspect ? ` (${mutation.link.aspect})` : ""}`,
          },
        ];
  if (mutation.kind === "set_keywords")
    return textChange(
      "keywords",
      before ? getLtmActiveKeywords(before).join(", ") : undefined,
      getLtmActiveKeywords(after).join(", "),
    );
  if (mutation.kind === "set_status") return textChange("status", before?.status, after.status);
  if (mutation.kind === "set_title") return textChange("title", before?.title, after.title!);
  if (mutation.kind === "set_subjects")
    return before?.subjects && subjectsEqual(before.subjects, after.subjects)
      ? []
      : textChange(
          "subjects",
          before?.subjects?.map((item) => item.key).join(", "),
          (after.subjects ?? mutation.subjects).map((item) => item.key).join(", "),
        );
  const changes = Object.keys(mutation.note.sections).flatMap((key) => sectionChange(before, after, key));
  if (mutation.note.keywords.length)
    changes.push(...textChange("keywords", before?.keywords.join(", "), after.keywords.join(", ")));
  for (const link of mutation.note.links)
    if (!before?.links.some((item) => linksEqual(item, link)))
      changes.push({
        kind: "link",
        key: `${link.relation}:${link.target}`,
        after: `${link.relation} ${link.target}${link.aspect ? ` (${link.aspect})` : ""}`,
      });
  if (before && before.status !== after.status) changes.push(...textChange("status", before.status, after.status));
  if (mutation.note.subjects && !before?.subjects)
    changes.push(...textChange("subjects", undefined, mutation.note.subjects.map((item) => item.key).join(", ")));
  return changes;
}

function sectionChange(before: LtmNote | null, after: LtmNote, key: string): LtmProjectedChange[] {
  // A section can still be missing after a mutation that skipped an absorbed piece (see absorbsSource).
  const text = after.sections[key]?.text;
  return text === undefined ? [] : textChange("section", before?.sections[key]?.text, text, key);
}
function textChange(
  kind: LtmProjectedChange["kind"],
  before: string | undefined,
  after: string,
  key: string = kind,
): LtmProjectedChange[] {
  return before === after ? [] : [{ kind, key, ...(before ? { before } : {}), after }];
}
function linksEqual(left: LtmLink, right: LtmLink) {
  return left.target === right.target && left.relation === right.relation && left.aspect === right.aspect;
}
/** Adds the draft's source link unless the note already has one to that source, with or without an aspect. */
function withSourceLink(noteId: string, links: LtmLink[], sourceId: string | undefined) {
  return !sourceId ||
    sourceId === noteId ||
    links.some((link) => link.target === sourceId && link.relation === "extracted_from")
    ? uniqueLinks(links)
    : uniqueLinks([...links, { target: sourceId, relation: "extracted_from" }]);
}
function mergeScopes(existing: LtmScope, incoming: LtmScope) {
  return withMergedLtmScopeLinks(existing, {
    chatIds: getLtmScopeChatIds(incoming),
    groupIds: getLtmScopeGroupIds(incoming),
    characterIds: incoming.characterIds ?? [],
    personaIds: getLtmScopePersonaIds(incoming),
  });
}
function uniqueConflicts(values: LtmConflict[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = stableStringify(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function optionalConflicts(values: LtmConflict[]) {
  return values.length ? values : undefined;
}
function lines(text: string) {
  return text
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean);
}
function normalizedLine(line: string) {
  return line
    .trim()
    .replace(/^[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}
function semanticNote(note: LtmNote) {
  return {
    ...note,
    updatedAt: undefined,
    version: undefined,
    sections: Object.fromEntries(
      Object.entries(note.sections).map(([key, section]) => [key, { ...section, updatedAt: undefined }]),
    ),
  };
}
