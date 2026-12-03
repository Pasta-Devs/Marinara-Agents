import type {
  LtmEvidenceUnit,
  LtmExtractionDropReason,
  LtmExtractionDroppedCandidate,
  LtmExtractionRecoveryHint,
  LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { RELATIONSHIP_DIMENSIONS } from "../../../../../shared/src/features/agents/long-term-memory/constants.js";
import {
  isLtmSourceLikeNote,
  ltmNoteIdSchema,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { tokenize } from "../../../../../shared/src/features/agents/long-term-memory/utils.js";
import type { LtmExtractionDiagnostic } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { safeSnippet } from "../ltm-utils.js";

const DIALOGUE_BUCKETS = new Set<LtmEvidenceUnit["bucket"]>(["tone"]);
const PLACEHOLDER_UUID = "550e8400-e29b-41d4-a716-446655440000";
const CHARACTER_FACT_EVENT_SECTION_KEYS = new Set(["facts", "core", "profile"]);
const CHARACTER_FACT_DURABLE_SECTION_KEYS = new Set(["developments", "abilities", "items", "voice"]);
const EVENT_SHAPED_CHARACTER_FACT_PATTERN =
  /\b(?:arrived|departed|entered|left|went|came|returned|walked|walking|ran|fled|attacked|fought|killed|died|met|spoke|told|asked|answered|promised|decided|agreed|refused|accepted|rejected|gave|took|found|discovered|revealed|learned|opened|closed|escaped|rescued|betrayed|confronted|warned|saved|stopped)\b/i;
const INCIDENTAL_CHARACTER_NARRATION_PATTERN = /\b(?:met|told)\b/gi;
const DURABLE_CHARACTER_ASSERTION_PATTERN =
  /\b(?:(?:is|are|was|were|remains?|(?:works?|serves?)\s+as)\s+(?:an?\s+|the\s+|their\s+|his\s+|her\s+|its\s+)?(?:assigned\s+)?(?:case\s+)?(?:officer|member|ally|captain|guard|leader|partner|friend|sibling|parent|doctor|lawyer|teacher|owner|resident|citizen|exoneree)\b|belongs?\s+to\b|can\s+(?:read|speak|write|understand|control|operate)\b|knows?\s+(?:how\s+to|the|a|an)\b|lives?\s+in\b)/i;
const SCENE_ONLY_TONE_PATTERN =
  /\b(?:this scene|single scene|momentarily|for the scene|scene tone|currently|right now)\b/i;
const RELATIONSHIP_DIMENSION_KEYS = new Set<string>(RELATIONSHIP_DIMENSIONS);
const SUSPICIOUS_RELATIONSHIP_DELTA_THRESHOLD = 30;
const MAJOR_RELATIONSHIP_CAUSE_PATTERN =
  /\b(?:betray(?:al|ed|s|ing)?|breakdown|breakthrough|confess(?:ed|es|ion|ing)?|crisis|danger|life[- ]threatening|public commitment|reconcil(?:e|ed|es|iation|ing)|rescu(?:e|ed|es|ing)|saved|saves|saving)\b/i;

function hasNonZeroRelationshipChange(unit: LtmEvidenceUnit): boolean {
  return Object.values(unit.dimensionChanges ?? {}).some((value) => value !== 0);
}

function relationshipDescribesChange(unit: LtmEvidenceUnit): boolean {
  return unit.claimKind === "change" || hasNonZeroRelationshipChange(unit);
}

// `tokenize` keeps only the first 500 tokens; a unit drawn from later in a long source must still overlap.
export function sourceTokenSet(sourceText: string) {
  return new Set(
    sourceText
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((token) => token.length >= 4),
  );
}

export function lexicalOverlap(sourceTokens: Set<string>, proposedText: string) {
  const proposedTokens = tokenize(proposedText);
  if (sourceTokens.size === 0 || proposedTokens.size === 0) return 0;
  let shared = 0;
  for (const token of proposedTokens) {
    if (sourceTokens.has(token)) shared++;
  }
  return shared / proposedTokens.size;
}

function quotedStrings(text: string) {
  return Array.from(text.matchAll(/"([^"]{1,240})"/g), (match) => match[1]!.trim()).filter(Boolean);
}

function hasRelationshipSupport(unit: LtmEvidenceUnit, units: LtmEvidenceUnit[], existingNotes: LtmNote[]) {
  if (unit.bucket !== "relationship_state") return true;
  if (!relationshipDescribesChange(unit)) return true;
  const currentTimelineNoteIds = new Set(
    units
      .filter((candidate) => candidate.bucket === "timeline_event")
      .map((candidate) => noteIdForEvidenceUnit(candidate)),
  );
  const existingTimelineNoteIds = new Set(
    existingNotes.filter((note) => note.type === "timeline_event").map((note) => note.id),
  );
  if (
    unit.links.some(
      (link) =>
        link.relation === "caused_by" &&
        (currentTimelineNoteIds.has(link.target) || existingTimelineNoteIds.has(link.target)),
    )
  ) {
    return true;
  }
  return false;
}

function isSourceNote(note: LtmNote) {
  return isLtmSourceLikeNote(note);
}

export function riskForEvidenceUnit(unit: LtmEvidenceUnit): "low" | "medium" | "high" {
  // A relationship's new state keeps the old one as an earlier contribution, so "Save them for me" saves it.
  // An event-shaped character fact holds only its own mutation for review; the rest of the draft still applies.
  if (isEventShapedCharacterFact(unit)) return "medium";
  return "low";
}

export type LtmEvidenceUnitValidationResult = {
  keptUnits: LtmEvidenceUnit[];
  diagnostics: LtmExtractionDiagnostic[];
  droppedCandidates: LtmExtractionDroppedCandidate[];
  /** Each kept unit's index in the validated input, so later passes report the same candidate. */
  candidateIndexes?: ReadonlyMap<LtmEvidenceUnit, number>;
};

type DroppedCandidateInput = {
  candidateIndex: number;
  reason: LtmExtractionDropReason;
  message: string;
  code?: string;
  unit?: LtmEvidenceUnit;
  snippet?: string;
  details?: Record<string, unknown>;
};

export function validateLtmEvidenceUnits({
  units,
  sourceText,
  sourceNote,
  existingNotes,
  expectedSourceHash,
  allowedBuckets,
  eventSubjectIdentityKeys,
  participantTargets,
}: {
  units: LtmEvidenceUnit[];
  sourceText: string;
  sourceNote?: LtmNote;
  existingNotes: LtmNote[];
  expectedSourceHash?: string;
  allowedBuckets?: readonly LtmEvidenceUnit["bucket"][];
  eventSubjectIdentityKeys?: ReadonlySet<string>;
  /** Character ids an earlier piece of this chat saved, which an event may link with involves. */
  participantTargets?: ReadonlySet<string>;
}): LtmEvidenceUnitValidationResult {
  const diagnostics: LtmExtractionDiagnostic[] = [];
  const droppedCandidates: LtmExtractionDroppedCandidate[] = [];
  const keptUnits: LtmEvidenceUnit[] = [];
  const keptCandidateIndexes = new Map<LtmEvidenceUnit, number>();
  const sourceEvidence = sourceNote ? `source_note:${sourceNote.id}` : null;
  const allowedBucketSet = allowedBuckets ? new Set(allowedBuckets) : null;
  const validLinkTargets = new Set<string>([
    ...(sourceNote ? [sourceNote.id] : []),
    ...existingNotes.map((note) => note.id),
    ...units.flatMap((unit) => {
      const noteId = noteIdForEvidenceUnit(unit);
      return isValidNoteId(noteId) ? [noteId] : [];
    }),
  ]);

  if (sourceNote && !isSourceNote(sourceNote)) {
    diagnostics.push({
      severity: "error",
      code: "invalid_source_note",
      noteId: sourceNote.id,
      message: "Evidence unit extraction requires a source note.",
    });
  }

  const drop = (input: DroppedCandidateInput) => {
    // Review keeps the unit exactly as the provider returned it, before any link or cause repair.
    const providedUnit = units[input.candidateIndex]!;
    const noteId = noteIdForEvidenceUnit(providedUnit);
    const dropped = droppedCandidate({
      ...input,
      unit: providedUnit,
    });
    droppedCandidates.push(dropped);
    diagnostics.push({
      severity: "error",
      code: dropReasonDiagnosticCode(dropped.reason),
      candidateIndex: input.candidateIndex,
      mutationId: providedUnit.id,
      ...(isValidNoteId(noteId) ? { noteId } : {}),
      message: dropped.message,
      ...(input.code ? { details: { validatorCode: input.code, validationStage: "initial", ...input.details } } : {}),
    });
  };

  const sourceTokens = sourceTokenSet(sourceText);
  for (const [candidateIndex, providedUnit] of units.entries()) {
    const noteId = noteIdForEvidenceUnit(providedUnit);
    // A copied placeholder link target still drops the unit, so it is checked before unusable links are removed.
    const unitDiagnostics: LtmExtractionDiagnostic[] = placeholderDiagnostics(providedUnit, noteId, candidateIndex);
    const repaired = withoutUnusableLinks(providedUnit, candidateIndex, noteId, validLinkTargets, participantTargets);
    const unit = repaired.unit;
    unitDiagnostics.push(...repaired.diagnostics);

    if (allowedBucketSet && !allowedBucketSet.has(unit.bucket)) {
      unitDiagnostics.push({
        severity: "error",
        code: "unsupported_mode_bucket",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: `Memory stream '${unit.bucket}' is not enabled for this extraction mode.`,
      });
    }

    if (unit.bucket === "character_fact" && unit.sectionKey === "current_state") {
      unitDiagnostics.push({
        severity: "error",
        code: "transient_character_state",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Character facts cannot store the removed transient current_state section.",
      });
    }

    if (unit.bucket === "timeline_event" && unit.sectionKey !== "event") {
      unitDiagnostics.push({
        severity: "error",
        code: "invalid_timeline_section",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Timeline events must use the event section.",
      });
    }

    if (
      unit.bucket === "timeline_event" &&
      eventSubjectIdentityKeys?.has(normalizeEventSubjectIdentifier(unit.subjectId))
    ) {
      unitDiagnostics.push({
        severity: "error",
        code: "event_subject_matches_character_alias",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Timeline event identifiers must describe the event, not a known character alias.",
      });
    }

    if (unit.evidence.length === 0) {
      unitDiagnostics.push({
        severity: "error",
        code: "missing_evidence",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit has no evidence reference.",
      });
    }

    if (sourceEvidence && !unit.evidence.includes(sourceEvidence)) {
      unitDiagnostics.push({
        severity: "error",
        code: "missing_source_note_evidence",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit must reference the source note evidence.",
      });
    }

    if (expectedSourceHash && unit.sourceHash !== expectedSourceHash) {
      unitDiagnostics.push({
        severity: "error",
        code: "source_hash_mismatch",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit sourceHash does not match the source note hash.",
      });
    }

    if (unit.text.length > 2_000) {
      unitDiagnostics.push({
        severity: "error",
        code: "overlong_evidence_unit",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit text exceeds the maximum memory stream length.",
      });
    }

    if (!isValidNoteId(noteId)) {
      unitDiagnostics.push({
        severity: "error",
        code: "overlong_target_note_id",
        candidateIndex,
        mutationId: unit.id,
        message: `Generated target note id '${noteId}' exceeds the long-term memory storage contract.`,
      });
    }

    if (isSourceSummaryPayload(unit.text)) {
      unitDiagnostics.push({
        severity: "error",
        code: "source_summary_payload",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit copies source-summary/transcript structure instead of a memory stream.",
      });
    }

    if (isEventShapedCharacterFact(unit)) {
      // Lexical event shape is ambiguous: durable abilities/roles/possessions are often
      // phrased with the same verbs. Keep the candidate for review instead of deleting it.
      unitDiagnostics.push({
        severity: "warning",
        code: "event_shaped_character_fact",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message:
          "Character fact wording looks event-shaped; confirm it is a durable outcome rather than an ordinary scene action.",
      });
    }

    if (isSceneOnlyToneOrAnchor(unit)) {
      unitDiagnostics.push({
        severity: "error",
        code: "scene_only_tone_or_anchor",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Tone and anchor candidates must describe durable atmosphere, motifs, or callbacks.",
      });
    }

    unitDiagnostics.push(...relationshipDimensionDiagnostics(unit, candidateIndex, noteId));
    if (unit.claimKind === "static" && hasNonZeroRelationshipChange(unit)) {
      unitDiagnostics.push({
        severity: "error",
        code: "static_relationship_dimension_change",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Relationship dimension changes must be classified as change claims.",
      });
    }
    unitDiagnostics.push(...relationshipDeltaMagnitudeDiagnostics(unit, candidateIndex, noteId, units, existingNotes));

    for (const quote of DIALOGUE_BUCKETS.has(unit.bucket) ? quotedStrings(unit.text) : []) {
      if (!sourceText.includes(quote)) {
        unitDiagnostics.push({
          severity: "error",
          code: "unsupported_dialogue_quote",
          candidateIndex,
          mutationId: unit.id,
          noteId,
          message: "Voice/tone quote is not present in the source text.",
        });
      }
    }

    if (lexicalOverlap(sourceTokens, unit.text) < 0.08) {
      unitDiagnostics.push({
        severity: "warning",
        code: "low_lexical_evidence",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit has low lexical overlap with the source note.",
      });
    }

    const dropDiagnostic = unitDiagnostics.find((diagnostic) => diagnostic.severity === "error");
    if (dropDiagnostic) {
      const reason = diagnosticToDropReason(dropDiagnostic.code);
      if (reason) {
        drop({
          candidateIndex,
          reason,
          message: userFacingDropMessageForDiagnostic(dropDiagnostic, reason),
          code: dropDiagnostic.code,
          details: dropDiagnostic.details,
        });
      } else {
        diagnostics.push(...unitDiagnostics);
      }
      continue;
    }

    diagnostics.push(...unitDiagnostics);
    keptUnits.push(unit);
    keptCandidateIndexes.set(unit, candidateIndex);
  }

  const closure = closeLtmEvidenceUnitLinks({
    units: withoutThreadsOfDroppedEvents(units, keptUnits, keptCandidateIndexes, existingNotes, drop),
    sourceNote,
    existingNotes,
    candidateIndexes: keptCandidateIndexes,
    participantTargets,
  });
  diagnostics.push(...closure.diagnostics);
  const finalKeptUnits = closure.keptUnits;

  for (const unit of finalKeptUnits) {
    if (unit.bucket !== "thread" || unit.status !== "resolved") continue;
    const timelineTargets = new Set<string>([
      noteIdForEvidenceUnit({ bucket: "timeline_event", subjectId: unit.subjectId, sectionKey: "event" }),
      ...unit.links.map((link) => link.target),
    ]);
    const hasFanOut = finalKeptUnits.some(
      (other) => other.bucket === "timeline_event" && timelineTargets.has(noteIdForEvidenceUnit(other)),
    );
    if (!hasFanOut) {
      diagnostics.push({
        severity: "warning",
        code: "resolved_thread_missing_fanout",
        mutationId: unit.id,
        noteId: noteIdForEvidenceUnit(unit),
        message: `Resolved thread '${unit.subjectId}' has no parallel timeline_event capturing the resolution as history.`,
      });
    }
  }

  return { keptUnits: finalKeptUnits, diagnostics, droppedCandidates, candidateIndexes: closure.candidateIndexes };
}

/**
 * Drops a new thread whose every event link points at an event of the same response that was dropped, since nothing
 * is left behind it. A thread with another event link that is kept or saved, or one that updates an existing note,
 * stays.
 */
function withoutThreadsOfDroppedEvents(
  units: LtmEvidenceUnit[],
  keptUnits: LtmEvidenceUnit[],
  keptCandidateIndexes: ReadonlyMap<LtmEvidenceUnit, number>,
  existingNotes: LtmNote[],
  drop: (input: DroppedCandidateInput) => void,
): LtmEvidenceUnit[] {
  const keptIndexes = new Set(keptCandidateIndexes.values());
  const existingIds = new Set(existingNotes.map((note) => note.id));
  const survivingIds = new Set([...existingIds, ...keptUnits.map((unit) => noteIdForEvidenceUnit(unit))]);
  const droppedEventIds = new Set(
    units.flatMap((unit, index) => {
      const noteId = noteIdForEvidenceUnit(unit);
      return unit.bucket === "timeline_event" && !keptIndexes.has(index) && !survivingIds.has(noteId) ? [noteId] : [];
    }),
  );
  if (droppedEventIds.size === 0) return keptUnits;
  const eventIds = new Set([
    ...droppedEventIds,
    ...keptUnits.filter((unit) => unit.bucket === "timeline_event").map((unit) => noteIdForEvidenceUnit(unit)),
    ...existingNotes.filter((note) => note.type === "timeline_event").map((note) => note.id),
  ]);
  return keptUnits.filter((unit) => {
    if (unit.bucket !== "thread" || existingIds.has(noteIdForEvidenceUnit(unit))) return true;
    const eventTargets = unit.links.map((link) => link.target).filter((target) => eventIds.has(target));
    if (eventTargets.length === 0 || !eventTargets.every((target) => droppedEventIds.has(target))) return true;
    drop({
      candidateIndex: keptCandidateIndexes.get(unit)!,
      reason: "missing_source_evidence",
      message: "Dropped the thread because the event it depends on was dropped.",
      code: "thread_event_dropped",
      details: { droppedEventTargets: eventTargets, validationStage: "closure" },
    });
    return false;
  });
}

/**
 * Keeps every unit and removes only the part that lost its target: a relationship change whose caused_by event was
 * not kept becomes a static relationship claim, and a link to a note that is neither kept, existing nor the source is
 * removed. Each removal is a warning with the validator code that used to drop the unit.
 */
export function closeLtmEvidenceUnitLinks({
  units,
  sourceNote,
  existingNotes,
  candidateIndexes,
  participantTargets,
}: {
  units: LtmEvidenceUnit[];
  sourceNote?: LtmNote;
  existingNotes: LtmNote[];
  candidateIndexes?: ReadonlyMap<LtmEvidenceUnit, number>;
  participantTargets?: ReadonlySet<string>;
}): LtmEvidenceUnitValidationResult & { candidateIndexes: ReadonlyMap<LtmEvidenceUnit, number> } {
  const diagnostics: LtmExtractionDiagnostic[] = [];
  const indexes = new Map(units.map((unit, index) => [unit, candidateIndexes?.get(unit) ?? index]));
  const closedTargets = new Set<string>([
    ...(sourceNote ? [sourceNote.id] : []),
    ...existingNotes.map((note) => note.id),
    ...units.map((unit) => noteIdForEvidenceUnit(unit)),
  ]);
  const keptUnits = units.map((unit) => {
    const candidateIndex = indexes.get(unit)!;
    const noteId = noteIdForEvidenceUnit(unit);
    let closed = unit;
    if (!hasRelationshipSupport(unit, units, existingNotes)) {
      const causedByTargets = unit.links.filter((link) => link.relation === "caused_by").map((link) => link.target);
      diagnostics.push({
        severity: "warning",
        code: "relationship_state_missing_caused_by",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Kept the relationship without its change because the event that caused it was not kept.",
        details: { causedByTargets, validationStage: "closure" },
      });
      closed = withoutRelationshipChange(closed);
    }
    const danglingLinks = closed.links.filter(
      (link) => !isUsableLinkTarget(closed, link, closedTargets, participantTargets),
    );
    for (const link of danglingLinks)
      diagnostics.push({
        severity: "warning",
        code: "unknown_link_target",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: `Removed the link to '${link.target}' because that memory was not kept.`,
        details: { linkTarget: link.target, linkRelation: link.relation, validationStage: "closure" },
      });
    if (danglingLinks.length)
      closed = { ...closed, links: closed.links.filter((link) => !danglingLinks.includes(link)) };
    indexes.set(closed, candidateIndex);
    return closed;
  });
  return { keptUnits, diagnostics, droppedCandidates: [], candidateIndexes: indexes };
}

/** A relationship change without a usable cause keeps its fact as a static claim with no dimension changes. */
function withoutRelationshipChange(unit: LtmEvidenceUnit): LtmEvidenceUnit {
  const { dimensionChanges: _dimensionChanges, ...rest } = unit;
  return { ...rest, claimKind: "static" };
}

/** A link may target a known note, and a timeline_event may also link a listed participant character with involves. */
function isUsableLinkTarget(
  unit: LtmEvidenceUnit,
  link: LtmEvidenceUnit["links"][number],
  targets: ReadonlySet<string>,
  participantTargets: ReadonlySet<string> | undefined,
) {
  if (targets.has(link.target)) return true;
  return (
    unit.bucket === "timeline_event" && link.relation === "involves" && Boolean(participantTargets?.has(link.target))
  );
}

/**
 * Removes a provider unit's links to notes that are neither in this batch nor stored, and keeps a relationship change
 * with no usable caused_by link as a static claim, so the rest of the memory is kept. Each removal is a warning.
 */
function withoutUnusableLinks(
  unit: LtmEvidenceUnit,
  candidateIndex: number,
  noteId: string,
  validLinkTargets: Set<string>,
  participantTargets?: ReadonlySet<string>,
): { unit: LtmEvidenceUnit; diagnostics: LtmExtractionDiagnostic[] } {
  const usable = (link: LtmEvidenceUnit["links"][number]) =>
    isUsableLinkTarget(unit, link, validLinkTargets, participantTargets);
  const diagnostics: LtmExtractionDiagnostic[] = unit.links.flatMap((link) =>
    usable(link)
      ? []
      : [
          {
            severity: "warning" as const,
            code: "unknown_link_target",
            candidateIndex,
            mutationId: unit.id,
            noteId,
            message: `Removed the link to '${link.target}' because that memory does not exist in this extraction or the stored memories.`,
            details: { linkTarget: link.target, linkRelation: link.relation, validationStage: "initial" },
          },
        ],
  );
  let repaired = diagnostics.length ? { ...unit, links: unit.links.filter(usable) } : unit;
  // Only a declared change is repaired; a static claim with deltas is still rejected as static_relationship_dimension_change.
  if (
    unit.bucket === "relationship_state" &&
    unit.claimKind === "change" &&
    !repaired.links.some((link) => link.relation === "caused_by")
  ) {
    const causedByTargets = unit.links.filter((link) => link.relation === "caused_by").map((link) => link.target);
    diagnostics.push({
      severity: "warning",
      code: "relationship_state_missing_caused_by",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Kept the relationship without its change because no event that caused it was linked.",
      details: {
        causedByTargets,
        invalidCausedByTargets: causedByTargets.filter((target) => !validLinkTargets.has(target)),
        validationStage: "initial",
      },
    });
    repaired = withoutRelationshipChange(repaired);
  }
  return { unit: repaired, diagnostics };
}

function normalizeEventSubjectIdentifier(value: string) {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
}

// Whole-text placeholders a model writes when it has nothing to add ("- ignore", "None.", "n/a").
const PLACEHOLDER_UNIT_TEXTS = new Set([
  "ignore",
  "none",
  "n a",
  "na",
  "skip",
  "nothing",
  "no new",
  "nothing new",
  "no change",
  "no changes",
  "same as above",
  "tbd",
]);

function isPlaceholderUnitText(text: string) {
  // Bullets, dashes, quotes and punctuation do not count: "- ignore" and "None." are the placeholders "ignore", "none".
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const normalized = words.join(" ");
  // Only the whole text counts: a real sentence that merely contains "ignore", or a short real fact, is kept.
  return !normalized || PLACEHOLDER_UNIT_TEXTS.has(normalized);
}

function placeholderDiagnostics(
  unit: LtmEvidenceUnit,
  noteId: string,
  candidateIndex: number,
): LtmExtractionDiagnostic[] {
  const diagnostics: LtmExtractionDiagnostic[] = [];
  const hasPlaceholderIdentifier = (value: string) => value.toLowerCase().includes("lowercase_snake_case");

  if (unit.id.toLowerCase() === PLACEHOLDER_UUID) {
    diagnostics.push({
      severity: "error",
      code: "placeholder_evidence_unit_id",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Evidence unit uses a copied placeholder UUID.",
    });
  }

  if (isPlaceholderUnitText(unit.text)) {
    diagnostics.push({
      severity: "error",
      code: "placeholder_text",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Evidence unit text is empty or a placeholder instead of a memory.",
    });
  }

  if (hasPlaceholderIdentifier(unit.subjectId)) {
    diagnostics.push({
      severity: "error",
      code: "placeholder_subject_id",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Evidence unit subjectId uses a copied placeholder identifier.",
    });
  }

  if (hasPlaceholderIdentifier(unit.sectionKey)) {
    diagnostics.push({
      severity: "error",
      code: "placeholder_section_key",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Evidence unit sectionKey uses a copied placeholder identifier.",
    });
  }

  for (const link of unit.links) {
    if (link.target === "target_note_id") {
      diagnostics.push({
        severity: "error",
        code: "placeholder_link_target",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: "Evidence unit link target uses a copied placeholder note id.",
      });
    }
  }

  return diagnostics;
}

function isEventShapedCharacterFact(unit: LtmEvidenceUnit) {
  if (unit.bucket !== "character_fact") return false;
  if (CHARACTER_FACT_DURABLE_SECTION_KEYS.has(unit.sectionKey)) return false;
  if (!CHARACTER_FACT_EVENT_SECTION_KEYS.has(unit.sectionKey)) return false;
  if (DURABLE_CHARACTER_ASSERTION_PATTERN.test(unit.text)) {
    const withoutIncidentalNarration = unit.text.replace(INCIDENTAL_CHARACTER_NARRATION_PATTERN, " ");
    if (!EVENT_SHAPED_CHARACTER_FACT_PATTERN.test(withoutIncidentalNarration)) return false;
  }
  return EVENT_SHAPED_CHARACTER_FACT_PATTERN.test(unit.text);
}

function isSceneOnlyToneOrAnchor(unit: LtmEvidenceUnit) {
  if (unit.bucket !== "tone" && unit.bucket !== "anchor") return false;
  return SCENE_ONLY_TONE_PATTERN.test(unit.text);
}

function relationshipDimensionDiagnostics(
  unit: LtmEvidenceUnit,
  candidateIndex: number,
  noteId: string,
): LtmExtractionDiagnostic[] {
  if (unit.bucket !== "relationship_state") return [];
  const diagnostics: LtmExtractionDiagnostic[] = [];
  for (const key of Object.keys(unit.dimensions ?? {})) {
    if (!RELATIONSHIP_DIMENSION_KEYS.has(key)) {
      diagnostics.push({
        severity: "error",
        code: "invalid_relationship_dimension",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: `Relationship dimension '${key}' is not supported.`,
      });
    }
  }
  for (const key of Object.keys(unit.dimensionChanges ?? {})) {
    if (!RELATIONSHIP_DIMENSION_KEYS.has(key)) {
      diagnostics.push({
        severity: "error",
        code: "invalid_relationship_dimension_change",
        candidateIndex,
        mutationId: unit.id,
        noteId,
        message: `Relationship dimension change '${key}' is not supported.`,
      });
    }
  }
  return diagnostics;
}

function relationshipDeltaMagnitudeDiagnostics(
  unit: LtmEvidenceUnit,
  candidateIndex: number,
  noteId: string,
  units: LtmEvidenceUnit[],
  existingNotes: LtmNote[],
): LtmExtractionDiagnostic[] {
  if (unit.bucket !== "relationship_state") return [];
  const largeChanges = Object.fromEntries(
    Object.entries(unit.dimensionChanges ?? {}).filter(
      ([, value]) => Math.abs(value) >= SUSPICIOUS_RELATIONSHIP_DELTA_THRESHOLD,
    ),
  );
  if (Object.keys(largeChanges).length === 0) return [];
  const causeText = relationshipCauseSupportText(unit, units, existingNotes);
  if (MAJOR_RELATIONSHIP_CAUSE_PATTERN.test(`${unit.text} ${causeText}`)) return [];
  return [
    {
      severity: "warning",
      code: "suspicious_relationship_delta",
      candidateIndex,
      mutationId: unit.id,
      noteId,
      message: "Relationship dimension changes look large for the available causal support.",
      details: {
        threshold: SUSPICIOUS_RELATIONSHIP_DELTA_THRESHOLD,
        dimensionChanges: largeChanges,
        causedByTargets: unit.links.filter((link) => link.relation === "caused_by").map((link) => link.target),
      },
    },
  ];
}

function relationshipCauseSupportText(unit: LtmEvidenceUnit, units: LtmEvidenceUnit[], existingNotes: LtmNote[]) {
  const causedByTargets = new Set(
    unit.links.filter((link) => link.relation === "caused_by").map((link) => link.target),
  );
  if (causedByTargets.size === 0) return "";
  const currentTexts = units.flatMap((candidate) => {
    if (!causedByTargets.has(noteIdForEvidenceUnit(candidate))) return [];
    return [candidate.text];
  });
  const existingTexts = existingNotes.flatMap((note) => {
    if (!causedByTargets.has(note.id)) return [];
    return Object.values(note.sections).map((section) => section.text);
  });
  return [...currentTexts, ...existingTexts].join(" ");
}

export function noteIdForEvidenceUnit(unit: Pick<LtmEvidenceUnit, "bucket" | "subjectId" | "sectionKey">) {
  if (unit.bucket === "timeline_event") return prefixed("timeline", unit.subjectId);
  if (unit.bucket === "thread") return prefixed("thread", unit.subjectId);
  if (unit.bucket === "world_fact") return prefixed("world", unit.subjectId);
  if (unit.bucket === "tone") return prefixed("tone", unit.subjectId);
  if (unit.bucket.startsWith("relationship_")) return prefixed("rel", unit.subjectId);
  if (unit.bucket === "anchor") return noteIdForAnchor(unit.subjectId, unit.sectionKey);
  return prefixed("char", unit.subjectId);
}

/**
 * The copy of a dropped unit that Review can recover. Removing the bucket prefix from a note id with a digit after
 * it (`rel_96dfe1cd8f75`, or `char_2_b` for a character named "2B") leaves a subject id the draft schema rejects,
 * which fails the whole draft. That copy carries the full note id instead, which names the same note.
 */
export function recoveryCandidateForUnit(unit: LtmEvidenceUnit): LtmEvidenceUnit {
  return /^[a-z]/.test(unit.subjectId) ? unit : { ...unit, subjectId: noteIdForEvidenceUnit(unit) };
}

function prefixed(prefix: string, subjectId: string) {
  return subjectId.startsWith(`${prefix}_`) ? subjectId : `${prefix}_${subjectId}`;
}

/**
 * `id` without its prefix, unless what is left starts with the prefix again, so `prefixed` maps the result back to
 * the same note. A character named "Char Aznable" has the note `char_char_aznable`, and `char_aznable` names another.
 */
export function unprefixedSubjectId(prefix: string, id: string) {
  const rest = id.startsWith(`${prefix}_`) ? id.slice(prefix.length + 1) : id;
  return rest.startsWith(`${prefix}_`) ? id : rest;
}

function noteIdForAnchor(subjectId: string, sectionKey: string) {
  if (sectionKey.startsWith("tone")) return prefixed("tone", subjectId);
  return prefixed("world", subjectId);
}

function isSourceSummaryPayload(text: string) {
  return /\b(?:source note|chat summary|transcript|events?:|timeline:|scene summary:)\b/i.test(text);
}

function droppedCandidate(
  input: Required<Pick<DroppedCandidateInput, "candidateIndex" | "reason" | "message" | "unit">> & {
    code?: string;
    snippet?: string;
  },
): LtmExtractionDroppedCandidate {
  const recovery = recoveryHintForUnit(input.unit);
  return {
    index: input.candidateIndex,
    reason: input.reason,
    ...(input.code ? { validatorCode: input.code } : {}),
    message: input.message,
    ...(safeSnippet(input.snippet ?? input.unit.text)
      ? { snippet: safeSnippet(input.snippet ?? input.unit.text)! }
      : {}),
    ...(recovery ? { recovery } : {}),
    ...(input.unit ? { recoveryCandidate: recoveryCandidateForUnit(input.unit) } : {}),
  };
}

function recoveryHintForUnit(unit: LtmEvidenceUnit): LtmExtractionRecoveryHint {
  const noteId = noteIdForEvidenceUnit(unit);
  return {
    noteType: targetNoteTypeForUnit(unit),
    ...(isValidNoteId(noteId) ? { noteId } : {}),
    sectionKey: noteIdSectionKeyForUnit(unit),
    status: targetStatusForUnit(unit),
  };
}

function isValidNoteId(noteId: string) {
  return ltmNoteIdSchema.safeParse(noteId).success;
}

export function targetNoteTypeForUnit(unit: LtmEvidenceUnit): LtmNote["type"] {
  if (unit.bucket.startsWith("relationship_")) return "relationship";
  if (unit.bucket === "timeline_event") return "timeline_event";
  if (unit.bucket === "thread") return "thread";
  if (unit.bucket === "world_fact") return "world";
  if (unit.bucket === "tone") return "tone";
  if (unit.bucket === "anchor") return noteIdForEvidenceUnit(unit).startsWith("tone_") ? "tone" : "world";
  return "character";
}

function noteIdSectionKeyForUnit(unit: LtmEvidenceUnit) {
  if (unit.bucket === "timeline_event") return unit.sectionKey || "event";
  if (unit.bucket === "relationship_state") return "state";
  if (unit.bucket === "character_fact") return unit.sectionKey || "facts";
  if (unit.bucket === "tone") return "observations";
  if (unit.bucket === "thread" && unit.status === "resolved") return "summary";
  return unit.sectionKey;
}

function targetStatusForUnit(unit: LtmEvidenceUnit): LtmNote["status"] {
  if (unit.status === "archived") return "archived";
  if (unit.bucket === "thread" && unit.status === "resolved") return "archived";
  return "active";
}

function diagnosticToDropReason(code: string): LtmExtractionDropReason | null {
  if (
    code === "placeholder_evidence_unit_id" ||
    code === "placeholder_subject_id" ||
    code === "placeholder_section_key" ||
    code === "placeholder_link_target" ||
    code === "placeholder_text"
  ) {
    return "placeholder_output";
  }
  if (code === "unsupported_dialogue_quote") return "quote_not_found_in_source";
  if (code === "missing_source_note_evidence" || code === "missing_evidence" || code === "source_hash_mismatch")
    return "missing_source_evidence";
  if (code === "source_summary_payload") return "source_summary_payload";
  if (
    code === "unsupported_source_extraction_bucket" ||
    code === "unsupported_mode_bucket" ||
    code === "transient_character_state" ||
    code === "invalid_timeline_section" ||
    code === "event_subject_matches_character_alias" ||
    code === "relationship_state_without_history" ||
    code === "invalid_relationship_dimension" ||
    code === "invalid_relationship_dimension_change" ||
    code === "static_relationship_dimension_change" ||
    code === "scene_only_tone_or_anchor"
  ) {
    return "unsupported_bucket";
  }
  if (code === "overlong_evidence_unit" || code === "overlong_target_note_id") return "too_long_to_keep_safely";
  return null;
}

function dropReasonDiagnosticCode(reason: LtmExtractionDropReason) {
  switch (reason) {
    case "placeholder_output":
      return "candidate_dropped_placeholder_output";
    case "quote_not_found_in_source":
      return "candidate_dropped_quote_not_found_in_source";
    case "missing_source_evidence":
      return "candidate_dropped_missing_source_evidence";
    case "source_summary_payload":
      return "candidate_dropped_source_summary_payload";
    case "unsupported_bucket":
      return "candidate_dropped_unsupported_bucket";
    case "target_note_outside_scope":
      return "candidate_dropped_target_note_outside_scope";
    case "ambiguous_subject":
      return "candidate_dropped_ambiguous_subject";
    case "untrusted_subject":
      return "candidate_dropped_untrusted_subject";
    case "invalid_subject_cardinality":
      return "candidate_dropped_invalid_subject_cardinality";
    case "too_long_to_keep_safely":
      return "candidate_dropped_too_long_to_keep_safely";
    case "invalid_format":
      return "candidate_dropped_invalid_format";
    case "candidate_overflow":
      return "candidate_dropped_overflow";
  }
}

function userFacingDropMessageForDiagnostic(
  diagnostic: Pick<LtmExtractionDiagnostic, "code" | "message">,
  reason: LtmExtractionDropReason,
) {
  if (diagnostic.code === "overlong_target_note_id") return userFacingDropMessage(reason);
  return diagnostic.message.trim().slice(0, 240) || "The candidate did not pass validation.";
}

function userFacingDropMessage(reason: LtmExtractionDropReason) {
  switch (reason) {
    case "placeholder_output":
      return "Dropped copied placeholder output.";
    case "quote_not_found_in_source":
      return "Dropped a quote that was not present in the source.";
    case "missing_source_evidence":
      return "Dropped a candidate that did not include usable source evidence.";
    case "source_summary_payload":
      return "Dropped a candidate that looked like a source-summary transcript instead of a memory stream.";
    case "unsupported_bucket":
      return "Dropped a candidate that used the wrong memory stream for source-summary extraction.";
    case "target_note_outside_scope":
      return "Dropped a candidate that targeted a memory outside this source's scope.";
    case "ambiguous_subject":
      return "Dropped a candidate whose subject matched more than one trusted identity.";
    case "untrusted_subject":
      return "Dropped a candidate whose subject was not in the trusted roster.";
    case "invalid_subject_cardinality":
      return "Dropped a candidate with the wrong number of subjects for its memory type.";
    case "too_long_to_keep_safely":
      return "Dropped a candidate that was too long to keep safely.";
    case "invalid_format":
      return "Dropped a malformed candidate.";
    case "candidate_overflow":
      return "Dropped candidates exceeding the candidate limit.";
  }
}
