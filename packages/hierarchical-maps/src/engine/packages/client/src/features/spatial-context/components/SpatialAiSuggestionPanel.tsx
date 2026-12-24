import type { ReactNode } from "react";
import { AlertCircle, LoaderCircle, Sparkles, X } from "lucide-react";
import { cn } from "../package-utils";

interface SpatialAiSuggestionPanelProps {
  title: string;
  description: string;
  toolPicker: ReactNode;
  form: ReactNode;
  generateLabel: string;
  generateDisabled: boolean;
  pending: boolean;
  error: string | null;
  /** The suggestions to review, or null before the first request. */
  review: ReactNode;
  emptyHint: string;
  onGenerate: () => void;
  onClose: () => void;
}

/** The frame of an AI tool that suggests changes to existing places: the request on the left, the review beside it. */
export function SpatialAiSuggestionPanel({
  title,
  description,
  toolPicker,
  form,
  generateLabel,
  generateDisabled,
  pending,
  error,
  review,
  emptyHint,
  onGenerate,
  onClose,
}: SpatialAiSuggestionPanelProps) {
  return (
    <section
      className="min-h-0 flex-1 overflow-y-auto border-b border-[var(--marinara-editor-divider)] bg-[var(--marinara-editor-surface)]"
      aria-label={title}
    >
      <div className="flex items-start gap-3 border-b border-[var(--marinara-editor-divider)] px-4 py-3">
        <span className="mari-editor-icon-tile mt-0.5">
          <Sparkles size="1rem" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[var(--marinara-editor-title)]">{title}</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[var(--marinara-editor-muted)]">{description}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI tools"
          className="mari-editor-action min-h-11 min-w-11"
        >
          <X size="0.875rem" />
        </button>
      </div>

      {toolPicker}

      <div className="mari-maps-ai-grid grid min-h-0 gap-px bg-[var(--marinara-editor-divider)]">
        <div className="min-w-0 bg-[var(--marinara-editor-bg)] p-4">
          {form}
          <button
            type="button"
            onClick={onGenerate}
            disabled={generateDisabled}
            className={cn(
              "mari-editor-action mt-4 inline-flex min-h-11 px-4 text-xs disabled:opacity-50",
              !review && "mari-editor-action--primary",
            )}
          >
            {pending ? <LoaderCircle size="0.8125rem" className="animate-spin" /> : <Sparkles size="0.8125rem" />}{" "}
            {pending ? "Working…" : generateLabel}
          </button>
        </div>

        <div className="flex min-h-56 min-w-0 flex-col bg-[var(--marinara-editor-bg)] p-4" aria-live="polite">
          <h3 className="text-xs font-semibold text-[var(--marinara-editor-title)]">Suggestions</h3>
          {pending ? (
            <div className="mt-4 space-y-3" aria-label="Waiting for suggestions">
              <p className="text-xs text-[var(--marinara-editor-muted)]">A whole map can take a few minutes.</p>
              <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--marinara-editor-surface)]" />
              <div className="h-12 animate-pulse rounded-lg bg-[var(--marinara-editor-surface)]" />
              <div className="h-12 animate-pulse rounded-lg bg-[var(--marinara-editor-surface)]" />
            </div>
          ) : error ? (
            <p
              className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-300"
              role="alert"
            >
              <AlertCircle size="0.8125rem" className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          ) : (
            (review ?? <p className="mt-4 text-xs leading-relaxed text-[var(--marinara-editor-muted)]">{emptyHint}</p>)
          )}
        </div>
      </div>
    </section>
  );
}
