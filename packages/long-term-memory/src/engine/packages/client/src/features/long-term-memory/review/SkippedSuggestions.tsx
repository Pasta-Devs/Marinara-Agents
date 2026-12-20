import { useEffect, useRef, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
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

export const SKIPPED_LIST_ID = "ltm-skipped-list";

/** The page's Re-extract action for one source, as a rejected card needs it. */
export type RejectedReextract = { run: () => void; locked: boolean; busy: boolean; lockReasonId?: string };

/** The "Rejected (N)" chip in the Review heading row; it opens and closes the list below. */
export function SkippedChip({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  const { t: localizeUi } = useLtmTranslation();
  if (!count) return null;
  return (
    <Button
      chip
      data-ltm-skipped-toggle
      aria-expanded={open}
      aria-controls={open ? SKIPPED_LIST_ID : undefined}
      className="shrink-0"
      style={{ minHeight: "2.75rem" }}
      onClick={onToggle}
    >
      <CircleAlert aria-hidden="true" size="0.875rem" />
      {localizeUi("ui.longTermMemory.reviewqueue.skippedCount", { count })}
    </Button>
  );
}

/**
 * One rejected suggestion, drawn the same in the "Rejected (N)" list and in its source's "N rejected" panel: the
 * proposed content, why it was rejected, where it would go, the recommended fix and one button set (Recover manually,
 * Discard, Open source). A rejection with nothing to recover offers Discard only. `children` is extra content a
 * caller owns, such as the identity choices in the source panel.
 */
export function RejectedSuggestionCard({
  item,
  sourceTitle,
  destination,
  discardLocked = false,
  onRecover,
  onDiscard,
  onOpenSource,
  reextract,
  children,
}: {
  item: LtmRejectedSuggestion;
  /** The source note's title; the source panel is already inside its source, so it leaves this out. */
  sourceTitle?: string;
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
    <article
      data-ltm-rejected-suggestion={item.id}
      className="space-y-3 rounded-md border border-[var(--border)] p-3 text-xs"
    >
      <div>
        <p className="text-xs font-semibold text-[var(--muted-foreground)]">
          {localizeUi("ui.longTermMemory.reviewqueue.proposedContent")}
        </p>
        <p className="mt-1 text-sm font-semibold leading-6">{name}</p>
      </div>
      <div className="space-y-1 border-t border-[var(--border)] pt-3 text-[var(--muted-foreground)]">
        <p>
          <span className="font-medium text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.whyItWasntSaved")}:
          </span>{" "}
          {localizeUi(rejectionReasonKey(candidate))}
        </p>
        <p>
          <span className="font-medium text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.suggestedDestination")}:
          </span>{" "}
          {destination}
        </p>
        <p>
          <span className="font-medium text-[var(--foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.recommendedFix")}:
          </span>{" "}
          {localizeUi(rejectionRecommendedFixKey(candidate))}
        </p>
        {sourceTitle !== undefined ? (
          <p>{localizeUi("ui.longTermMemory.reviewqueue.sourceNote", { title: sourceTitle })}</p>
        ) : null}
        {technicalDetails.length ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--foreground)]">
              {localizeUi("ui.longTermMemory.reviewqueue.rejectionTechnicalDetails")}
            </summary>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {technicalDetails.map((detail) => (
                <li key={detail}>{detail}</li>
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

/**
 * The list behind the "Rejected (N)" chip: every suggestion the extraction rejected, across sources, drawn with the
 * same card as a source's "N rejected" panel. The server keeps a reason per suggestion (reason, message), so no
 * run-level fallback is needed. Open source goes to the memory the suggestion came from.
 */
export default function SkippedSuggestions({
  open,
  suggestions,
  sourceTitle,
  sourceExists,
  destinationLabel,
  discardLocked,
  onOpenSource,
  onRecover,
  onDiscard,
  reextractFor,
}: {
  open: boolean;
  suggestions: LtmRejectedSuggestion[];
  sourceTitle: (sourceNoteId: string) => string;
  sourceExists: (sourceNoteId: string) => boolean;
  destinationLabel: (item: LtmRejectedSuggestion) => string;
  discardLocked: boolean;
  onOpenSource?: (sourceNoteId: string) => void;
  onRecover?: LongTermMemoryDestinationProps["onRecoverCandidate"];
  onDiscard: (item: LtmRejectedSuggestion) => void;
  /** The Re-extract action for a suggestion's source, or undefined when that source cannot be extracted again. */
  reextractFor?: (sourceNoteId: string) => RejectedReextract | undefined;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // The list renders away from the chip that opened it, so move focus to it: a keyboard or screen-reader user
    // lands on the revealed content (announced by its label) instead of having to search backwards for it.
    if (open) listRef.current?.focus({ preventScroll: true });
    if (open) listRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  if (!open || !suggestions.length) return null;
  return (
    <section
      ref={listRef}
      id={SKIPPED_LIST_ID}
      data-ltm-skipped-list
      tabIndex={-1}
      aria-label={localizeUi("ui.longTermMemory.reviewqueue.skippedCount", { count: suggestions.length })}
      className="mari-editor-panel overflow-hidden focus:outline-none"
    >
      <div className="space-y-2 p-3">
        <p className="text-xs text-[var(--muted-foreground)]">
          {localizeUi("ui.longTermMemory.reviewqueue.skippedHelp")}
        </p>
        <ul className="space-y-2">
          {suggestions.map((item) => (
            <li key={item.id} data-ltm-skipped-item={item.id}>
              <RejectedSuggestionCard
                item={item}
                sourceTitle={sourceTitle(item.source.sourceNoteId)}
                destination={destinationLabel(item)}
                discardLocked={discardLocked}
                onRecover={onRecover}
                onDiscard={onDiscard}
                onOpenSource={onOpenSource && sourceExists(item.source.sourceNoteId) ? onOpenSource : undefined}
                reextract={reextractFor?.(item.source.sourceNoteId)}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
