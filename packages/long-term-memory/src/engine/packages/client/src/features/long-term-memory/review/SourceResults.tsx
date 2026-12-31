import type { ReactNode } from "react";
import { type LtmDraftReviewDraft } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { humanizeLabel } from "../display-labels";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { Button, Spinner, lockedActionProps } from "../shared-controls";
import { ReviewBox } from "./ReviewControls";

const diagnosticCategoryKeys: Record<string, string> = {
  source_backed_npc_identity: "ui.longTermMemory.extractiondetails.normalizedCorrected",
  subject_identity_corrected: "ui.longTermMemory.extractiondetails.normalizedCorrected",
  subject_identity_normalized: "ui.longTermMemory.extractiondetails.normalizedCorrected",
  borrowed_subject_identity: "ui.longTermMemory.extractiondetails.normalizedCorrected",
  low_lexical_evidence: "ui.longTermMemory.extractiondetails.lowEvidence",
  missing_evidence: "ui.longTermMemory.extractiondetails.lowEvidence",
  missing_source_note_evidence: "ui.longTermMemory.extractiondetails.lowEvidence",
  resolved_thread_missing_fanout: "ui.longTermMemory.extractiondetails.resolvedThreadHandling",
  relationship_state_missing_caused_by: "ui.longTermMemory.extractiondetails.resolvedThreadHandling",
  ambiguous_subject_link_target: "ui.longTermMemory.extractiondetails.identityTargetHandling",
  unknown_link_target: "ui.longTermMemory.extractiondetails.identityTargetHandling",
  target_note_identity_variant: "ui.longTermMemory.extractiondetails.identityTargetHandling",
  target_note_scoped_variant: "ui.longTermMemory.extractiondetails.identityTargetHandling",
};

const linkClass =
  "min-h-11 text-left text-xs font-semibold text-[var(--primary)] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

function diagnosticsOf(item: LtmDraftReviewDraft) {
  return item.diagnostics.filter((diagnostic) => diagnostic.code !== "deduplicated_evidence_unit");
}

export type SourceResultRun = {
  item: LtmDraftReviewDraft;
  /** The run's own name, shown only when the source has more than one. */
  title: string;
  status: ReactNode;
  blocks: string[];
};

export type SourceResultKept = { id: string; title: string; state: string };

export type SourceResultRejected = {
  id: string;
  name: string;
  reason: string;
  onRecover?: () => void;
};

/**
 * What the extraction did with one source: what waits for review, what it left out, what was already saved, and the
 * run's own notes. None of this belongs to a single suggestion, so it opens in place of the suggestion.
 */
export default function SourceResults({
  title,
  onOpenSource,
  runs,
  kept,
  rejected,
  humanizeText,
  onOpenSuggestion,
  onSeeRejected,
  dismissingId,
  dismissLocked,
  onDismissRun,
  reextract,
}: {
  title: string;
  onOpenSource?: () => void;
  runs: SourceResultRun[];
  kept: SourceResultKept[];
  rejected: SourceResultRejected[];
  humanizeText: (text: string) => string;
  onOpenSuggestion: (id: string) => void;
  onSeeRejected: () => void;
  dismissingId: string | null;
  dismissLocked: boolean;
  onDismissRun: (item: LtmDraftReviewDraft) => void;
  reextract?: { run: () => void; locked: boolean; busy: boolean; lockReasonId?: string };
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const offered = runs.reduce((count, run) => count + (run.item.draft.accounting?.providerCandidates ?? 0), 0);
  const duplicates = runs.flatMap((run) => run.item.deduplications);
  return (
    <div data-ltm-results className="min-w-0 space-y-4" style={{ maxWidth: "42rem" }}>
      <div>
        <h2
          data-ltm-review-open-title
          tabIndex={-1}
          className="break-words text-base font-semibold focus-visible:outline-none"
        >
          {localizeUi("ui.longTermMemory.reviewqueue.resultsFor", { title })}
        </h2>
        {onOpenSource ? (
          <button type="button" className={linkClass} onClick={onOpenSource}>
            {localizeUi("ui.longTermMemory.reviewqueue.openSource")}
          </button>
        ) : null}
        {offered ? (
          <p className="text-sm">
            {localizeUi(
              selectLtmPluralForm(locale, offered) === "one"
                ? "ui.longTermMemory.reviewqueue.offeredOne"
                : "ui.longTermMemory.reviewqueue.offeredOther",
              { count: offered },
            )}
          </p>
        ) : null}
      </div>

      {runs.map((run) => (
        <div key={run.item.draft.id} data-ltm-review-draft={run.item.draft.id} className="space-y-2">
          {runs.length > 1 || run.status ? (
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span data-ltm-review-draft-title className="min-w-0 break-words">
                {run.title}
              </span>
              {run.status}
            </p>
          ) : null}
          {run.blocks.length ? (
            <div data-ltm-review-blocks className="space-y-1 text-xs text-[var(--destructive)]">
              {run.blocks.map((block) => (
                <p key={block}>{block}</p>
              ))}
            </div>
          ) : null}
          {run.item.draft.mutations.length === 0 || run.item.draft.status === "invalidated" ? (
            <Button destructive {...lockedActionProps(dismissLocked)} onClick={() => onDismissRun(run.item)}>
              {dismissingId === run.item.draft.id
                ? localizeUi("ui.longTermMemory.reviewqueue.dismissing")
                : run.item.draft.status === "invalidated"
                  ? localizeUi("ui.longTermMemory.reviewqueue.discardInvalidatedDraft")
                  : localizeUi("ui.longTermMemory.reviewqueue.dismissReport")}
            </Button>
          ) : null}
        </div>
      ))}

      <ReviewBox title={localizeUi("ui.longTermMemory.reviewqueue.keptHeading", { count: kept.length })}>
        {kept.map((item) => (
          <div key={item.id} data-ltm-results-kept={item.id} className="flex items-center justify-between gap-3 px-3">
            <button
              type="button"
              className={`min-w-0 break-words ${linkClass}`}
              onClick={() => onOpenSuggestion(item.id)}
            >
              {item.title}
            </button>
            <span className="shrink-0 text-xs text-[var(--muted-foreground)]">{item.state}</span>
          </div>
        ))}
      </ReviewBox>

      {rejected.length ? (
        <ReviewBox title={localizeUi("ui.longTermMemory.reviewqueue.notKeptHeading", { count: rejected.length })}>
          {rejected.map((item) => (
            <div key={item.id} data-ltm-results-not-kept={item.id} className="px-3 py-2 text-xs">
              <p className="break-words">{item.name}</p>
              <p className="text-[var(--muted-foreground)]">{item.reason}</p>
              {item.onRecover ? (
                <Button
                  aria-label={localizeUi("ui.longTermMemory.reviewqueue.recoverSuggestionNamed", { value1: item.name })}
                  className="mt-2"
                  onClick={item.onRecover}
                >
                  {localizeUi("ui.longTermMemory.reviewqueue.recoverManually")}
                </Button>
              ) : null}
            </div>
          ))}
          <div className="px-3">
            <button type="button" data-ltm-results-see-rejected className={linkClass} onClick={onSeeRejected}>
              {localizeUi("ui.longTermMemory.reviewqueue.seeInRejected")}
            </button>
          </div>
        </ReviewBox>
      ) : null}

      {duplicates.length ? (
        <ReviewBox title={localizeUi("ui.longTermMemory.reviewqueue.duplicatesHeading", { count: duplicates.length })}>
          <div data-ltm-deduplications>
            {duplicates.map((diagnostic, index) => (
              <p
                key={`${diagnostic.code}-${index}`}
                className={`px-3 py-2 text-xs ${index ? "border-t border-[var(--border)]" : ""}`}
              >
                {humanizeText(diagnostic.message)}
              </p>
            ))}
          </div>
        </ReviewBox>
      ) : null}

      {runs.some((run) => run.item.draft.accounting || diagnosticsOf(run.item).length) ? (
        <details data-ltm-draft-diagnostics className="text-xs">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            {localizeUi("ui.longTermMemory.extractiondetails.advancedExtractionDetails")}
          </summary>
          <div className="space-y-2 text-[var(--muted-foreground)]">
            {runs.map((run) => {
              const accounting = run.item.draft.accounting;
              const byCategory = new Map<string, LtmDraftReviewDraft["diagnostics"]>();
              for (const diagnostic of diagnosticsOf(run.item)) {
                const category =
                  diagnosticCategoryKeys[diagnostic.code] ?? "ui.longTermMemory.extractiondetails.otherWarnings";
                byCategory.set(category, [...(byCategory.get(category) ?? []), diagnostic]);
              }
              return (
                <div key={run.item.draft.id}>
                  {accounting ? (
                    <p data-ltm-extraction-accounting>
                      {localizeUi("ui.longTermMemory.extractiondetails.accountingSummary", {
                        candidates: accounting.providerCandidates,
                        additions: accounting.normalizedAdditions,
                        kept: accounting.keptUnits,
                        unreadable: accounting.parserRejections,
                        notAllowed: accounting.validationRejections,
                        duplicates: accounting.deduplications,
                      })}
                    </p>
                  ) : null}
                  {[...byCategory].map(([category, entries]) => (
                    <details key={category}>
                      <summary className="min-h-11 cursor-pointer py-3 font-medium">
                        {localizeUi(category)} ({entries.length})
                      </summary>
                      <div className="space-y-1 pl-3">
                        {entries.map((diagnostic, index) => (
                          <p key={`${diagnostic.code}-${index}`}>
                            {humanizeLabel(diagnostic.code)}: {humanizeText(diagnostic.message)}
                          </p>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              );
            })}
          </div>
        </details>
      ) : null}

      {reextract ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            data-ltm-review-reextract
            {...lockedActionProps(reextract.locked, reextract.lockReasonId)}
            onClick={() => {
              if (!reextract.locked) reextract.run();
            }}
          >
            {reextract.busy ? <Spinner /> : null}
            {localizeUi("ui.longTermMemory.reviewqueue.reExtractSource")}
          </Button>
          <p className="text-xs text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.reextractHint")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
