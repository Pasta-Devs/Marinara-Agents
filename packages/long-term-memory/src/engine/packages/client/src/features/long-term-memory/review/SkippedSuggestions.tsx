import { type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { LtmRejectedSuggestion } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  rejectionCanRecover,
  rejectionNeedsReextract,
  rejectionReasonKey,
  rejectionRecommendedFixKey,
} from "../display-labels";
import { useLtmTranslation } from "../localization";
import { Button, Spinner, lockedActionProps } from "../shared-controls";
import type { LongTermMemoryDestinationProps } from "../types";
import { ReviewBox } from "./ReviewControls";

/** The page's Re-extract action for one source, as a rejected card needs it. */
export type RejectedReextract = { run: () => void; locked: boolean; busy: boolean; lockReasonId?: string };

/**
 * One rejected suggestion, a row in its source's box: the proposed content, why it was rejected, where it would go, the recommended fix and one
 * button set (Recover manually, Re-extract, Discard, Open source). A rejection with nothing to recover offers no
 * Recover. `children` is extra content a caller owns, such as the identity choices.
 */
export function RejectedSuggestionCard({
  item,
  destination,
  discardLocked = false,
  onRecover,
  onDiscard,
  onOpenSource,
  reextract,
  children,
}: {
  item: LtmRejectedSuggestion;
  destination: string;
  discardLocked?: boolean;
  onRecover?: LongTermMemoryDestinationProps["onRecoverCandidate"];
  onDiscard?: (item: LtmRejectedSuggestion) => void;
  /** Only passed when the source note still exists. */
  onOpenSource?: (sourceNoteId: string) => void;
  /** Only passed when the source can be extracted again; shown when the recommended fix is to extract again. */
  reextract?: RejectedReextract;
  children?: ReactNode;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const { candidate } = item;
  // The server's message and parser issues are raw validator text: they stay behind the details disclosure.
  const name =
    candidate.snippet ||
    candidate.recoveryCandidate?.text?.trim() ||
    localizeUi("ui.longTermMemory.reviewqueue.rejectedNoText");
  const technicalDetails = [
    ...(candidate.message?.trim() && candidate.message.trim() !== candidate.snippet?.trim()
      ? [candidate.message.trim()]
      : []),
    ...(candidate.issues ?? []),
  ];
  return (
    <article data-ltm-rejected-suggestion={item.id} className="space-y-3 p-3 text-xs">
      <div>
        <p className="text-xs font-semibold text-[var(--muted-foreground)]">
          {localizeUi("ui.longTermMemory.reviewqueue.proposedContent")}
        </p>
        <p className="mt-1 text-sm font-semibold leading-6">{name}</p>
      </div>
      <div className="space-y-1 text-[var(--muted-foreground)]">
        <p>
          <span className="font-semibold text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.whyItWasntSaved")}:
          </span>{" "}
          {localizeUi(rejectionReasonKey(candidate))}
        </p>
        <p>
          <span className="font-semibold text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.suggestedDestination")}:
          </span>{" "}
          {destination}
        </p>
        <p>
          <span className="font-semibold text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.recommendedFix")}:
          </span>{" "}
          {localizeUi(rejectionRecommendedFixKey(candidate))}
        </p>
        {technicalDetails.length ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--foreground)]">
              {localizeUi("ui.longTermMemory.reviewqueue.rejectionTechnicalDetails")}
            </summary>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {technicalDetails.map((detail) => (
                <li key={detail} className="break-words">
                  {detail}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      {children}
      <div className="flex flex-wrap gap-2">
        {onRecover && rejectionCanRecover(candidate) ? (
          <Button
            aria-label={localizeUi("ui.longTermMemory.reviewqueue.recoverSuggestionNamed", { value1: name })}
            onClick={() => onRecover(candidate, item.scope, item.modes, item.id)}
          >
            {localizeUi("ui.longTermMemory.reviewqueue.recoverManually")}
          </Button>
        ) : null}
        {reextract && rejectionNeedsReextract(candidate) ? (
          <Button {...lockedActionProps(reextract.locked, reextract.lockReasonId)} onClick={reextract.run}>
            {reextract.busy ? <Spinner /> : null}
            {localizeUi("ui.longTermMemory.reviewqueue.reExtractSource")}
          </Button>
        ) : null}
        {onDiscard ? (
          <Button
            destructive
            aria-label={localizeUi("ui.longTermMemory.reviewqueue.deleteSuggestionNamed", { value1: name })}
            {...lockedActionProps(discardLocked)}
            onClick={() => onDiscard(item)}
          >
            {localizeUi("ui.longTermMemory.reviewqueue.discard")}
          </Button>
        ) : null}
        {onOpenSource ? (
          <Button onClick={() => onOpenSource(item.source.sourceNoteId)}>
            {localizeUi("ui.longTermMemory.reviewqueue.openSource")}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

export type RejectedSource = {
  id: string;
  title: string;
  titleHint?: string;
  suggestions: LtmRejectedSuggestion[];
  /** Identity choices already saved for this source; discarding one reopens its suggestion. */
  savedChoices: Array<{ suggestion: LtmRejectedSuggestion; label: string }>;
  clearing: boolean;
  /** The inline "clear these?" question, while it is being asked. */
  clearQuestion?: ReactNode;
};

/** The Rejected view: every suggestion the extraction left out, under the source it came from. */
export default function RejectedSuggestions({
  sources,
  total,
  destinationLabel,
  discardLocked,
  clearLocked,
  lockReasonId,
  dismissingId,
  sourceExists,
  onClear,
  onOpenSource,
  onRecover,
  onDiscard,
  reextractFor,
  identityReview,
}: {
  sources: RejectedSource[];
  total: number;
  destinationLabel: (item: LtmRejectedSuggestion) => string;
  discardLocked: boolean;
  clearLocked: boolean;
  lockReasonId?: string;
  dismissingId: string | null;
  sourceExists: (sourceNoteId: string) => boolean;
  onClear: (sourceNoteId: string) => void;
  onOpenSource?: (sourceNoteId: string) => void;
  onRecover?: LongTermMemoryDestinationProps["onRecoverCandidate"];
  onDiscard: (item: LtmRejectedSuggestion) => void;
  /** The Re-extract action for a suggestion's source, or undefined when that source cannot be extracted again. */
  reextractFor: (sourceNoteId: string) => RejectedReextract | undefined;
  identityReview: (item: LtmRejectedSuggestion) => ReactNode;
}) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <section
      data-ltm-skipped-list
      tabIndex={-1}
      aria-label={
        total
          ? localizeUi("ui.longTermMemory.reviewqueue.skippedCount", { count: total })
          : localizeUi("ui.longTermMemory.reviewqueue.skippedBare")
      }
      className="space-y-4 focus:outline-none"
    >
      <p className="text-xs text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.reviewqueue.skippedHelp")}
      </p>
      {sources.map((source) => (
        <ReviewBox
          key={source.id}
          data-ltm-rejected-source={source.id}
          tabIndex={-1}
          title={source.title}
          titleHint={source.titleHint}
          actions={
            source.suggestions.length && !source.clearQuestion ? (
              <Button
                destructive
                data-ltm-clear-rejected-suggestions
                {...lockedActionProps(clearLocked, lockReasonId)}
                onClick={() => {
                  if (!clearLocked) onClear(source.id);
                }}
              >
                {source.clearing ? <Spinner /> : null}
                {localizeUi("ui.longTermMemory.reviewqueue.clearRejectedSuggestions")}
              </Button>
            ) : null
          }
        >
          {source.clearQuestion}
          {source.suggestions.length ? (
            <ul>
              {source.suggestions.map((item) => (
                <li key={item.id} data-ltm-skipped-item={item.id}>
                  <RejectedSuggestionCard
                    item={item}
                    destination={destinationLabel(item)}
                    discardLocked={discardLocked}
                    onRecover={onRecover}
                    onDiscard={onDiscard}
                    onOpenSource={onOpenSource && sourceExists(source.id) ? onOpenSource : undefined}
                    reextract={reextractFor(source.id)}
                  >
                    {identityReview(item)}
                  </RejectedSuggestionCard>
                </li>
              ))}
            </ul>
          ) : null}
          {source.savedChoices.length ? (
            <details
              data-ltm-saved-identity-choices
              aria-label={localizeUi("ui.longTermMemory.reviewqueue.savedIdentityChoices")}
              className="group"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-start gap-2 rounded-md p-3 hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]">
                <ChevronRight
                  aria-hidden="true"
                  size="0.875rem"
                  className="mt-1 shrink-0 transition-transform group-open:rotate-90"
                />
                <span>
                  <span className="block text-sm font-semibold">
                    {localizeUi("ui.longTermMemory.reviewqueue.savedIdentityChoices")}
                  </span>
                  <span className="block text-xs text-[var(--foreground)]">
                    {localizeUi("ui.longTermMemory.reviewqueue.savedIdentityChoicesDescription")}
                  </span>
                </span>
              </summary>
              <div>
                {source.savedChoices.map(({ suggestion, label }) => (
                  <article
                    key={suggestion.id}
                    data-ltm-saved-identity-choice={suggestion.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-2"
                  >
                    <p className="text-sm font-medium">{label}</p>
                    <Button
                      destructive
                      {...lockedActionProps(discardLocked)}
                      aria-label={localizeUi("ui.longTermMemory.reviewqueue.deleteSuggestionNamed", {
                        value1: suggestion.candidate.message,
                      })}
                      onClick={() => onDiscard(suggestion)}
                    >
                      {dismissingId === suggestion.id ? <Spinner /> : null}
                      {localizeUi("ui.longTermMemory.reviewqueue.discard")}
                    </Button>
                  </article>
                ))}
              </div>
            </details>
          ) : null}
        </ReviewBox>
      ))}
    </section>
  );
}
