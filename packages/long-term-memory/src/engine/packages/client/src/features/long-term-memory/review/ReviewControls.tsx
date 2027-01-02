import { forwardRef, useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import {
  type LtmDraftMutation,
  type LtmNote,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Select } from "../../../components/ui/Select";
import { Button, controlHeight, inputClass, pressedButtonStyle } from "../shared-controls";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import {
  ambiguousLinkChoiceTarget,
  ambiguousLinkUnresolvedChoiceValue,
  ambiguousLinkDetails,
  replaceAmbiguousLinkTarget,
  type AmbiguousLinkDiagnostic,
} from "./review-queue-ambiguous-link";
import { readableSectionText } from "./review-state";

const CONFLICT_TEXT_PREVIEW_LENGTH = 280;

function previewConflictText(value: string) {
  return value.length > CONFLICT_TEXT_PREVIEW_LENGTH ? `${value.slice(0, CONFLICT_TEXT_PREVIEW_LENGTH)}...` : value;
}

export function ConflictValue({ label, value: text }: { label: string; value: string }) {
  const labelParts = label.split("{{value}}", 2);
  const readable = readableSectionText(text);
  const value = labelParts[0] ? readable : readable.trimStart();
  const renderedLabel = (
    <>
      {labelParts[0]}
      <span className="whitespace-pre-wrap font-normal">
        {value.length <= CONFLICT_TEXT_PREVIEW_LENGTH ? value : previewConflictText(value)}
      </span>
      {labelParts[1]}
    </>
  );
  if (value.length <= CONFLICT_TEXT_PREVIEW_LENGTH) return renderedLabel;
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3">{renderedLabel}</summary>
      <p className="mt-1 whitespace-pre-wrap break-words">{value.trimStart()}</p>
    </details>
  );
}

/**
 * One titled part of Review. The title sits on a band, and a thin line divides the direct children, so each child
 * brings its own padding.
 */
export const ReviewBox = forwardRef<
  HTMLElement,
  Omit<HTMLAttributes<HTMLElement>, "title"> & {
    title: ReactNode;
    /** The full name, for a title that is shown shortened. */
    titleHint?: string;
    /** Sits right after the title, such as an info button. */
    info?: ReactNode;
    /** Buttons at the end of the band. */
    actions?: ReactNode;
  }
>(function ReviewBox({ title, titleHint, info, actions, children, ...props }, ref) {
  return (
    <section ref={ref} data-ltm-box className="min-w-0 rounded-md border border-[var(--border)]" {...props}>
      <div data-ltm-band className="flex flex-wrap items-center gap-2 px-3 py-1">
        <h3 className="min-w-0 break-words font-semibold" title={titleHint}>
          {title}
        </h3>
        {info}
        {actions ? <div className="ml-auto flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
});

export function ReviewProgress({
  sources,
  pending,
  ready,
  blocked,
  blockedOnly = false,
  onToggleBlockedOnly,
}: {
  sources: number;
  pending: number;
  ready: number;
  blocked: number;
  /** Whether the list shows only the sources that hold a blocked suggestion. */
  blockedOnly?: boolean;
  /** Makes the blocked count a filter chip; without it the count is plain text. */
  onToggleBlockedOnly?: () => void;
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const blockedLabel = localizeUi("ui.longTermMemory.reviewqueue.reviewSummaryBlocked", { blocked });
  return (
    <span data-ltm-review-summary data-ltm-review-progress className="text-xs text-[var(--muted-foreground)]">
      {localizeUi(
        selectLtmPluralForm(locale, sources) === "one"
          ? "ui.longTermMemory.reviewqueue.reviewSummaryOne"
          : "ui.longTermMemory.reviewqueue.reviewSummaryOther",
        {
          sources,
          pending,
          ready,
        },
      )}
      {blocked ? (
        <>
          {" · "}
          {onToggleBlockedOnly ? (
            <Button
              chip
              data-ltm-review-blocked-filter
              aria-pressed={blockedOnly}
              // A chip's own text colour is too faint to read at this size.
              style={{
                minHeight: controlHeight,
                minWidth: controlHeight,
                color: "var(--foreground)",
                ...pressedButtonStyle(blockedOnly),
              }}
              title={localizeUi("ui.longTermMemory.reviewqueue.reviewBlockedFilterHint")}
              onClick={onToggleBlockedOnly}
            >
              {blockedLabel}
            </Button>
          ) : (
            blockedLabel
          )}
        </>
      ) : null}
    </span>
  );
}

export function SelectionCheckbox({
  checked,
  indeterminate = false,
  label,
  compact = false,
  onChange,
}: {
  checked: boolean;
  indeterminate?: boolean;
  label: string;
  compact?: boolean;
  onChange: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <label
      className={`flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--foreground)] ${compact ? "min-w-11 shrink-0 justify-center" : ""}`}
    >
      <input
        ref={inputRef}
        type="checkbox"
        data-ltm-control="review-select"
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 rounded accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]"
      />
      <span className={compact ? "sr-only" : undefined}>{label}</span>
    </label>
  );
}

export function AmbiguousLinkChoice({
  mutation,
  diagnostic,
  noteById,
  explicitTarget,
  onChange,
}: {
  mutation: LtmDraftMutation;
  diagnostic: AmbiguousLinkDiagnostic;
  noteById: ReadonlyMap<string, LtmNote>;
  explicitTarget?: string;
  onChange: (mutation: LtmDraftMutation, selectedTarget: string | null) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const details = ambiguousLinkDetails(diagnostic);
  if (!details) return null;
  const selectedTarget = ambiguousLinkChoiceTarget(mutation, diagnostic, explicitTarget);
  if (selectedTarget === null) return null;
  return (
    <div data-ltm-review-link-choice className="mari-editor-panel mari-editor-panel--soft space-y-2 p-3 text-xs">
      <p className="font-semibold">{localizeUi("ui.longTermMemory.reviewqueue.ambiguousLinkChoiceTitle")}</p>
      <p className="text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.reviewqueue.ambiguousLinkChoiceDescription", {
          target: details.linkTarget,
        })}
      </p>
      <label className="block space-y-1 font-medium">
        <span>{localizeUi("ui.longTermMemory.reviewqueue.ambiguousLinkChoiceLabel")}</span>
        <Select
          label={localizeUi("ui.longTermMemory.reviewqueue.ambiguousLinkChoiceLabel")}
          className={inputClass}
          value={selectedTarget}
          onChange={(target) => {
            const selected = target === ambiguousLinkUnresolvedChoiceValue(details) ? null : target;
            onChange(replaceAmbiguousLinkTarget(mutation, details, target), selected);
          }}
          options={[
            {
              value: ambiguousLinkUnresolvedChoiceValue(details),
              label: localizeUi("ui.longTermMemory.reviewqueue.ambiguousLinkChoiceUnresolved"),
            },
            ...details.candidateTargetNoteIds.map((candidateId) => ({
              value: candidateId,
              label: noteById.get(candidateId)?.title?.trim() || candidateId,
            })),
          ]}
        />
      </label>
    </div>
  );
}
