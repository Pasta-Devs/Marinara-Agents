import type {
  LtmExtractionDroppedCandidate,
  LtmExtractionDropReason,
  LtmNote,
} from "../../../../shared/src/features/agents/long-term-memory/schema.js";
import { ltmConflictMatchesSection } from "../../../../shared/src/features/agents/long-term-memory/utils.js";

export type LabelLocalizer = (key: string) => string;

/** Why recall left a candidate out, by the reason the recall explanation records. */
export const recallReasonLabelKeys: Record<string, string> = {
  budget: "ui.longTermMemory.activityview.recallReasonBudget",
  lower_rank: "ui.longTermMemory.activityview.lowerFusedRank",
  duplicate_text: "ui.longTermMemory.activityview.recallReasonDuplicate",
  type_cap: "ui.longTermMemory.activityview.recallReasonTypeCap",
  score_threshold: "ui.longTermMemory.activityview.recallReasonThreshold",
  missing_chunk: "ui.longTermMemory.activityview.recallReasonMissingChunk",
  prompt_budget: "ui.longTermMemory.activityview.recallReasonPromptBudget",
};

export const rejectionReasonLabels: Partial<Record<LtmExtractionDropReason, string>> = {
  invalid_format: "ui.longTermMemory.reviewqueue.rejectionReasonInvalidFormat",
  candidate_overflow: "ui.longTermMemory.reviewqueue.rejectionReasonCandidateOverflow",
  placeholder_output: "ui.longTermMemory.reviewqueue.rejectionReasonPlaceholderOutput",
  quote_not_found_in_source: "ui.longTermMemory.reviewqueue.rejectionReasonQuoteNotFound",
  missing_source_evidence: "ui.longTermMemory.reviewqueue.rejectionReasonMissingEvidence",
  source_summary_payload: "ui.longTermMemory.reviewqueue.rejectionReasonSourceSummary",
  unsupported_bucket: "ui.longTermMemory.reviewqueue.rejectionReasonUnsupportedBucket",
  target_note_outside_scope: "ui.longTermMemory.reviewqueue.rejectionReasonOutsideScope",
  ambiguous_subject: "ui.longTermMemory.reviewqueue.rejectionReasonAmbiguousSubject",
  untrusted_subject: "ui.longTermMemory.reviewqueue.rejectionReasonUntrustedSubject",
  invalid_subject_cardinality: "ui.longTermMemory.reviewqueue.rejectionReasonInvalidSubjectCardinality",
  too_long_to_keep_safely: "ui.longTermMemory.reviewqueue.rejectionReasonTooLong",
};

/** Validator codes whose own sentence says more than the broad reason they fall under. */
const rejectionReasonLabelsByCode: Record<string, string> = {
  source_hash_mismatch: "ui.longTermMemory.reviewqueue.rejectionCodeSourceHashMismatch",
  source_event_graph_open: "ui.longTermMemory.reviewqueue.rejectionCodeSourceEventGraph",
  unsupported_mode_bucket: "ui.longTermMemory.reviewqueue.rejectionCodeModeBucket",
  transient_character_state: "ui.longTermMemory.reviewqueue.rejectionCodeTransientCharacterState",
  invalid_timeline_section: "ui.longTermMemory.reviewqueue.rejectionCodeTimelineSection",
  invalid_relationship_dimension: "ui.longTermMemory.reviewqueue.rejectionCodeRelationshipDimension",
  invalid_relationship_dimension_change: "ui.longTermMemory.reviewqueue.rejectionCodeRelationshipDimensionChange",
  static_relationship_dimension_change: "ui.longTermMemory.reviewqueue.rejectionCodeStaticRelationshipChange",
  scene_only_tone_or_anchor: "ui.longTermMemory.reviewqueue.rejectionCodeSceneOnlyToneOrAnchor",
  composite_character_subject: "ui.longTermMemory.reviewqueue.rejectionCodeCompositeCharacterSubject",
  ambiguous_subject_identity: "ui.longTermMemory.reviewqueue.rejectionCodeAmbiguousSubjectIdentity",
  untrusted_subject_identity: "ui.longTermMemory.reviewqueue.rejectionCodeUntrustedSubjectIdentity",
};

/**
 * The locale key for why a suggestion was rejected, as one plain sentence: by validator code, then by reason, then one
 * generic sentence. The server's own message is raw validator text and is never the sentence itself.
 */
export function rejectionReasonKey(candidate: Pick<LtmExtractionDroppedCandidate, "reason" | "validatorCode">) {
  return (
    (candidate.validatorCode ? rejectionReasonLabelsByCode[candidate.validatorCode] : undefined) ??
    rejectionReasonLabels[candidate.reason] ??
    "ui.longTermMemory.reviewqueue.rejectionReasonOther"
  );
}

const rejectionRecommendedLabels: Partial<Record<LtmExtractionDropReason, string>> = {
  invalid_format: "ui.longTermMemory.reviewqueue.recommendedFixInvalidFormat",
  placeholder_output: "ui.longTermMemory.reviewqueue.recommendedFixPlaceholderOutput",
  quote_not_found_in_source: "ui.longTermMemory.reviewqueue.recommendedFixQuoteNotFound",
  missing_source_evidence: "ui.longTermMemory.reviewqueue.recommendedFixMissingEvidence",
  source_summary_payload: "ui.longTermMemory.reviewqueue.recommendedFixSourceSummary",
  unsupported_bucket: "ui.longTermMemory.reviewqueue.recommendedFixUnsupportedBucket",
  target_note_outside_scope: "ui.longTermMemory.reviewqueue.recommendedFixOutsideScope",
  ambiguous_subject: "ui.longTermMemory.reviewqueue.recommendedFixAmbiguousSubject",
  untrusted_subject: "ui.longTermMemory.reviewqueue.recommendedFixUntrustedSubject",
  invalid_subject_cardinality: "ui.longTermMemory.reviewqueue.recommendedFixInvalidSubjectCardinality",
  too_long_to_keep_safely: "ui.longTermMemory.reviewqueue.recommendedFixTooLong",
};

const rejectionRecommendedLabelsByCode: Record<string, string> = {
  invalid_evidence_unit_format: "ui.longTermMemory.reviewqueue.recommendedFixInvalidFormat",
  source_hash_mismatch: "ui.longTermMemory.reviewqueue.recommendedFixSourceHashMismatch",
  source_event_graph_open: "ui.longTermMemory.reviewqueue.recommendedFixSourceEventGraph",
  unsupported_source_extraction_bucket: "ui.longTermMemory.reviewqueue.recommendedFixSourceExtractionBucket",
  unsupported_mode_bucket: "ui.longTermMemory.reviewqueue.recommendedFixModeBucket",
  transient_character_state: "ui.longTermMemory.reviewqueue.recommendedFixTransientCharacterState",
  invalid_timeline_section: "ui.longTermMemory.reviewqueue.recommendedFixTimelineSection",
  relationship_state_without_history: "ui.longTermMemory.reviewqueue.recommendedFixRelationshipHistory",
  relationship_state_missing_caused_by: "ui.longTermMemory.reviewqueue.recommendedFixRelationshipCause",
  invalid_relationship_dimension: "ui.longTermMemory.reviewqueue.recommendedFixRelationshipDimension",
  invalid_relationship_dimension_change: "ui.longTermMemory.reviewqueue.recommendedFixRelationshipDimensionChange",
  static_relationship_dimension_change: "ui.longTermMemory.reviewqueue.recommendedFixStaticRelationshipChange",
  unknown_link_target: "ui.longTermMemory.reviewqueue.recommendedFixUnknownLinkTarget",
  event_shaped_character_fact: "ui.longTermMemory.reviewqueue.recommendedFixEventShapedCharacterFact",
  vague_thread: "ui.longTermMemory.reviewqueue.recommendedFixVagueThread",
  scene_only_tone_or_anchor: "ui.longTermMemory.reviewqueue.recommendedFixSceneOnlyToneOrAnchor",
  composite_character_subject: "ui.longTermMemory.reviewqueue.recommendedFixCompositeCharacterSubject",
  ambiguous_subject_identity: "ui.longTermMemory.reviewqueue.recommendedFixAmbiguousSubjectIdentity",
  untrusted_subject_identity: "ui.longTermMemory.reviewqueue.recommendedFixUntrustedSubjectIdentity",
};

/** The locale key for the fix a rejected suggestion recommends: by validator code first, then by reason. */
export function rejectionRecommendedFixKey(candidate: Pick<LtmExtractionDroppedCandidate, "reason" | "validatorCode">) {
  return (
    (candidate.validatorCode ? rejectionRecommendedLabelsByCode[candidate.validatorCode] : undefined) ??
    rejectionRecommendedLabels[candidate.reason] ??
    "ui.longTermMemory.reviewqueue.recommendedFixOther"
  );
}

/** Whether the recommended fix is to extract the source again: its text changed after the suggestion was made. */
export function rejectionNeedsReextract(candidate: Pick<LtmExtractionDroppedCandidate, "validatorCode">) {
  return candidate.validatorCode === "source_hash_mismatch";
}

/**
 * Whether a rejected suggestion carries content worth recovering. One cut off by the extraction limit, or one whose
 * only text is the error message (no snippet and no recovery candidate), has nothing to add back, so it offers Discard only.
 */
export function rejectionCanRecover(
  candidate: Pick<LtmExtractionDroppedCandidate, "reason" | "snippet" | "recoveryCandidate">,
) {
  return (
    candidate.reason !== "candidate_overflow" && Boolean(candidate.snippet?.trim() || candidate.recoveryCandidate?.text)
  );
}

const healthLabelKeys = {
  not_built: "ui.longTermMemory.longtermmemorydetail.vaultNotBuilt",
  healthy: "ui.longTermMemory.longtermmemorydetail.vaultHealthy",
  degraded: "ui.longTermMemory.longtermmemorydetail.vaultDegraded",
  stale: "ui.longTermMemory.longtermmemorydetail.vaultStale",
  corrupt: "ui.longTermMemory.longtermmemorydetail.vaultCorrupt",
  building: "ui.longTermMemory.longtermmemorydetail.vaultRebuilding",
  failed: "ui.longTermMemory.longtermmemorydetail.rebuildFailed",
};

export const labelKeys = {
  noteType: {
    source: "ui.longTermMemory.memoryvault.source",
    timeline_event: "ui.longTermMemory.memoryvault.timelineEvent",
    character: "ui.longTermMemory.memoryvault.character",
    relationship: "ui.longTermMemory.memoryvault.relationship",
    scene: "ui.longTermMemory.memoryvault.scene",
    thread: "ui.longTermMemory.memoryvault.thread",
    world: "ui.longTermMemory.memoryvault.world",
    tone: "ui.longTermMemory.memoryvault.tone",
  },
  status: {
    active: "ui.longTermMemory.memoryvault.active",
    resolved: "ui.longTermMemory.memoryvault.resolved",
    archived: "ui.longTermMemory.memoryvault.archived",
  },
  mode: {
    conversation: "ui.longTermMemory.sourcesworkspace.conversation",
    roleplay: "ui.longTermMemory.sourcesworkspace.roleplay",
    game: "ui.longTermMemory.sourcesworkspace.game",
  },
  scopeKind: {
    all: "ui.longTermMemory.sourcesworkspace.all",
    chat: "ui.longTermMemory.sourcesworkspace.chats",
    character: "ui.longTermMemory.sourcesworkspace.characters",
    persona: "ui.longTermMemory.sourcesworkspace.personas",
  },
  importance: {
    critical: "ui.longTermMemory.memoryvault.critical",
    major: "ui.longTermMemory.memoryvault.major",
    moderate: "ui.longTermMemory.memoryvault.moderate",
    minor: "ui.longTermMemory.memoryvault.minor",
  },
  risk: {
    low: "ui.longTermMemory.reviewqueue.riskLow",
    medium: "ui.longTermMemory.reviewqueue.riskMedium",
    high: "ui.longTermMemory.reviewqueue.riskHigh",
  },
  /** Vault integrity and index health are one set of states; the Vault fix flow adds "loading". */
  health: healthLabelKeys,
  integrity: { ...healthLabelKeys, loading: "ui.longTermMemory.memoryvault.fixLoading" },
  maintenanceAction: {
    rebuild_indexes: "ui.longTermMemory.memoryvault.fixReindex",
    quarantine_malformed_notes: "ui.longTermMemory.memoryvault.fixQuarantine",
    backfill_imported_source_titles: "ui.longTermMemory.memoryvault.fixBackfillTitles",
  },
  identityMatchBasis: {
    bound_subjects: "ui.longTermMemory.memorysettings.basisBoundSubjects",
    exact_name: "ui.longTermMemory.memorysettings.basisExactName",
    unique_alias: "ui.longTermMemory.memorysettings.basisUniqueAlias",
    trait_or_qualified_alias: "ui.longTermMemory.memorysettings.basisQualifiedAlias",
    spelling_variation: "ui.longTermMemory.memorysettings.basisSpellingVariation",
    unordered_pair: "ui.longTermMemory.memorysettings.basisUnorderedPair",
  },
  maintenanceResult: {
    rebuilt: "ui.longTermMemory.memoryvault.fixResultRebuilt",
    backfilled: "ui.longTermMemory.memoryvault.fixResultBackfilled",
    no_titles_to_backfill: "ui.longTermMemory.memoryvault.fixResultNoTitlesToBackfill",
    quarantined: "ui.longTermMemory.memoryvault.fixResultQuarantined",
    no_malformed_notes: "ui.longTermMemory.memoryvault.fixResultNoMalformedNotes",
  },
  relation: {
    occurred_in: "ui.longTermMemory.memoryvault.relationOccurredIn",
    triggered_by: "ui.longTermMemory.memoryvault.relationTriggeredBy",
    resolved_in: "ui.longTermMemory.memoryvault.relationResolvedIn",
    evidenced_by: "ui.longTermMemory.memoryvault.relationEvidencedBy",
    affects_relationship: "ui.longTermMemory.memoryvault.relationAffectsRelationship",
    affects_character: "ui.longTermMemory.memoryvault.relationAffectsCharacter",
    caused_by: "ui.longTermMemory.memoryvault.relationCausedBy",
    involves: "ui.longTermMemory.memoryvault.relationInvolves",
    blocks: "ui.longTermMemory.memoryvault.relationBlocks",
    planted_in: "ui.longTermMemory.memoryvault.relationPlantedIn",
    paid_off_in: "ui.longTermMemory.memoryvault.relationPaidOffIn",
    extracted_from: "ui.longTermMemory.memoryvault.relationExtractedFrom",
  },
  /** The same relations read from the memory the link points to. */
  relationBack: {
    occurred_in: "ui.longTermMemory.memoryvault.relationBackOccurredIn",
    triggered_by: "ui.longTermMemory.memoryvault.relationBackTriggeredBy",
    resolved_in: "ui.longTermMemory.memoryvault.relationBackResolvedIn",
    evidenced_by: "ui.longTermMemory.memoryvault.relationBackEvidencedBy",
    affects_relationship: "ui.longTermMemory.memoryvault.relationBackAffects",
    affects_character: "ui.longTermMemory.memoryvault.relationBackAffects",
    caused_by: "ui.longTermMemory.memoryvault.relationBackCausedBy",
    involves: "ui.longTermMemory.memoryvault.relationBackInvolves",
    blocks: "ui.longTermMemory.memoryvault.relationBackBlocks",
    planted_in: "ui.longTermMemory.memoryvault.relationBackPlantedIn",
    paid_off_in: "ui.longTermMemory.memoryvault.relationBackPaidOffIn",
    extracted_from: "ui.longTermMemory.memoryvault.relationBackExtractedFrom",
  },
  debugPhase: {
    import: "ui.longTermMemory.activityview.phaseImport",
    source_note: "ui.longTermMemory.activityview.phaseSourceNote",
    extraction: "ui.longTermMemory.activityview.phaseExtraction",
    llm: "ui.longTermMemory.activityview.phaseLlm",
    compiler: "ui.longTermMemory.activityview.phaseCompiler",
    draft: "ui.longTermMemory.activityview.phaseDraft",
    apply: "ui.longTermMemory.activityview.phaseApply",
    injection: "ui.longTermMemory.activityview.phaseInjection",
    retrieval: "ui.longTermMemory.activityview.phaseRetrieval",
    rebuild: "ui.longTermMemory.activityview.phaseRebuild",
    repair: "ui.longTermMemory.activityview.phaseRepair",
    replay: "ui.longTermMemory.activityview.phaseReplay",
    diagnostic: "ui.longTermMemory.activityview.phaseDiagnostic",
  },
  debugStatus: {
    started: "ui.longTermMemory.activityview.running",
    ok: "ui.longTermMemory.activityview.completed",
    skipped: "ui.longTermMemory.activityview.skipped",
    warning: "ui.longTermMemory.activityview.warning",
    error: "ui.longTermMemory.activityview.failed",
  },
  reviewCode: {
    source_stale: "ui.longTermMemory.reviewqueue.codeSourceStale",
    source_context_unbound: "ui.longTermMemory.reviewqueue.codeSourceContextUnbound",
    source_missing: "ui.longTermMemory.reviewqueue.codeSourceMissing",
    source_invalid: "ui.longTermMemory.reviewqueue.codeSourceInvalid",
    draft_superseded: "ui.longTermMemory.reviewqueue.codeDraftSuperseded",
    draft_invalidated: "ui.longTermMemory.reviewqueue.codeDraftInvalidated",
    draft_not_pending: "ui.longTermMemory.reviewqueue.codeDraftNotPending",
    projection_failed: "ui.longTermMemory.reviewqueue.codeProjectionFailed",
    no_mutations: "ui.longTermMemory.reviewqueue.codeNoMutations",
    ltm_draft_source_stale: "ui.longTermMemory.reviewqueue.codeSourceStale",
    ltm_draft_source_context_unbound: "ui.longTermMemory.reviewqueue.codeSourceContextUnbound",
    ltm_draft_source_missing: "ui.longTermMemory.reviewqueue.codeSourceMissing",
    ltm_draft_source_invalid: "ui.longTermMemory.reviewqueue.codeSourceInvalid",
    ltm_draft_superseded: "ui.longTermMemory.reviewqueue.codeDraftSuperseded",
    ltm_draft_invalidated: "ui.longTermMemory.reviewqueue.codeDraftInvalidated",
    ltm_draft_not_pending: "ui.longTermMemory.reviewqueue.codeDraftNotPending",
    ltm_draft_target_missing: "ui.longTermMemory.reviewqueue.codeDraftTargetMissing",
    ltm_draft_target_scope_conflict: "ui.longTermMemory.reviewqueue.codeDraftTargetScopeConflict",
    ltm_draft_mutation_invalid: "ui.longTermMemory.reviewqueue.codeDraftMutationInvalid",
    ltm_draft_edit_invalid: "ui.longTermMemory.reviewqueue.codeDraftEditInvalid",
    ltm_draft_ambiguous_link: "ui.longTermMemory.reviewqueue.codeDraftAmbiguousLink",
    ltm_draft_ambiguous_link_stale: "ui.longTermMemory.reviewqueue.codeDraftAmbiguousLinkStale",
    ltm_draft_ambiguous_link_scope: "ui.longTermMemory.reviewqueue.codeDraftAmbiguousLinkScope",
    preflight_blocked: "ui.longTermMemory.reviewqueue.codePreflightBlocked",
    unresolved_conflict: "ui.longTermMemory.reviewqueue.codeUnresolvedConflict",
    projection_limit_exceeded: "ui.longTermMemory.reviewqueue.codeMemoryFull",
    projection_invalid: "ui.longTermMemory.reviewqueue.codeDraftMutationInvalid",
    waits_for_full_memory: "ui.longTermMemory.reviewqueue.codeWaitsForFullMemory",
    destructive_disposition_requires_explicit_review: "ui.longTermMemory.reviewqueue.codeAddOnItsOwn",
  },
  transferClassification: {
    ready: "ui.longTermMemory.sourcesworkspace.transferReady",
    conflict: "ui.longTermMemory.sourcesworkspace.transferConflict",
    no_op: "ui.longTermMemory.sourcesworkspace.transferNoOp",
  },
} as const;

export function localizedLabel(value: string, localizeUi: LabelLocalizer, keys: Readonly<Record<string, string>>) {
  const key = keys[value];
  return key ? localizeUi(key) : humanizeLabel(value);
}

/** Codes the engine raises for many different causes: the sentence alone would hide which one. */
const catchAllReviewCodes: ReadonlySet<string> = new Set(["preflight_blocked", "projection_failed"]);

/**
 * A review-queue block or preflight code as one plain sentence; the engine's own message stays the fallback.
 * A catch-all code keeps its message after the sentence, so the cause is read rather than hovered.
 */
export function reviewCodeText(
  code: string,
  message: string,
  localizeUi: LabelLocalizer,
  humanizeText: (text: string) => string = (text) => text,
) {
  const key: string | undefined = labelKeys.reviewCode[code as keyof typeof labelKeys.reviewCode];
  if (!key) return `${humanizeLabel(code)}: ${humanizeText(message)}`;
  const detail = catchAllReviewCodes.has(code) ? humanizeText(message).trim() : "";
  return detail ? `${localizeUi(key)} ${detail}` : localizeUi(key);
}

export type ScopeKind = keyof typeof labelKeys.scopeKind;

/** The scope-picker tab rail: every kind in display order with its localized label. */
export function scopeKindCategories(localizeUi: LabelLocalizer): Array<[ScopeKind, string]> {
  return (Object.keys(labelKeys.scopeKind) as ScopeKind[]).map((kind) => [kind, localizeUi(labelKeys.scopeKind[kind])]);
}

export function memoryLabel(note: Pick<LtmNote, "title"> | null | undefined, untitledMemory: string) {
  return note?.title?.trim() || untitledMemory;
}

export function noteTypeLabel(type: string, localizeUi?: LabelLocalizer) {
  return localizeUi ? localizedLabel(type, localizeUi, labelKeys.noteType) : humanizeLabel(type);
}

export function humanizeLabel(value: string) {
  const label = value.replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function scopeTargetLabel(
  kind: "chat" | "character" | "group" | "persona" | "local_character",
  id: string,
  targets: ReadonlyArray<{ id: string; label: string }>,
  fallbackLabels: Partial<Record<"chat" | "character" | "group" | "persona" | "local_character", string>> = {},
) {
  const target = targets.find((item) => item.id === id || item.id === `${kind}:${id}`);
  if (target?.label && target.label !== id) return target.label;
  return fallbackLabels[kind] ?? humanizeLabel(kind);
}

/** Whether a conflict's field names this section; the Vault and the review share the match. */
export const conflictMatchesSection = ltmConflictMatchesSection;
