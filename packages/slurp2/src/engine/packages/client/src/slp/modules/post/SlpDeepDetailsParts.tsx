import i18next from "i18next";
import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SLP_TYPE } from "../../base/chrome/SlpChrome";
import { formatFullTime } from "../../base/ui/slp-date-time";
import { formatSlpPercent } from "../../base/ui/slp-number-format";

/** Building blocks shared by the Deep details view and its image runs. */

export type SlpStepStatus = "done" | "skipped" | "rejected" | "retried" | "failed" | "missing";

// "Completed" is never shown (see StepStatus), so it has no locale key.
const STATUS_LABEL: Record<Exclude<SlpStepStatus, "done">, readonly [key: string, english: string]> = {
  skipped: ["ui.slurp.deepDetails.status.skipped", "Skipped"],
  rejected: ["ui.slurp.deepDetails.status.rejected", "Rejected"],
  retried: ["ui.slurp.deepDetails.status.retried", "Retried"],
  failed: ["ui.slurp.deepDetails.status.failed", "Failed"],
  missing: ["ui.slurp.deepDetails.status.missing", "Not recorded"],
};

const STATUS_DOT: Record<SlpStepStatus, string> = {
  done: "bg-[var(--slurp-success)]",
  skipped: "bg-[var(--muted-foreground)]",
  rejected: "bg-[var(--slurp-warning)]",
  retried: "bg-[var(--slurp-warning)]",
  failed: "bg-[var(--destructive)]",
  missing: "bg-transparent ring-1 ring-inset ring-[var(--muted-foreground)]",
};

/**
 * Status as a colored dot beside plain words, so it reads in any theme and never by color alone.
 * "Completed" is the normal case and says nothing, so only the exceptions show.
 */
export function StepStatus({ status }: { status: SlpStepStatus }) {
  const { t } = useTranslation();
  if (status === "done") return null;
  // A status looked up from a stored value outside the known set (an unknown rewrite status) shows nothing.
  const entry = STATUS_LABEL[status];
  if (!entry) return null;
  const [key, defaultValue] = entry;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
      <span className={`size-2 rounded-full ${STATUS_DOT[status]}`} aria-hidden="true" />
      {t(key, { defaultValue })}
    </span>
  );
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Every date in Deep details: the full form of Slurp's one Timestamp ("Sep 27, 2026, 5:24 AM"). */
export function formatTime(value: string): string {
  return formatFullTime(value, i18next.language) || value;
}

/** Every rate in Deep details: the stored whole-number percent (0–100) as Slurp's one percent format. */
export function formatRate(percent: number): string {
  return formatSlpPercent(percent / 100, i18next.language);
}

/** One step of the timeline. `step` numbers it; `status` says what happened, in words. */
export function Section({
  title,
  step,
  status,
  action,
  children,
}: {
  title: string;
  step?: number;
  status?: SlpStepStatus;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl bg-[var(--slurp-surface-raised)] p-4 shadow-[var(--slurp-highlight)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h4 className={`${SLP_TYPE.title} flex items-center gap-2`}>
          {step !== undefined && (
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-[var(--slurp-canvas)] text-xs tabular-nums">
              {step}
            </span>
          )}
          {title}
        </h4>
        <div className="flex items-center gap-3">
          {status && <StepStatus status={status} />}
          {action}
        </div>
      </div>
      {children}
    </section>
  );
}

export function Rows({ rows, mono = false }: { rows: [string, string | null][]; mono?: boolean }) {
  const shown = rows.filter((row): row is [string, string] => Boolean(row[1]));
  if (shown.length === 0) return <p className="text-xs text-[var(--muted-foreground)]">—</p>;
  return (
    <dl className="grid grid-cols-[minmax(6rem,8rem)_minmax(0,1fr)] gap-x-4 gap-y-2 sm:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)]">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-xs font-semibold text-[var(--muted-foreground)]">{label}</dt>
          <dd className={`min-w-0 whitespace-pre-wrap break-words text-xs leading-5 ${mono ? "font-mono" : ""}`}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Long text. Collapsed by default when `collapsed`, so the prompt is there without being the view. */
export function Block({ label, text, collapsed = false }: { label: string; text: string; collapsed?: boolean }) {
  const { t } = useTranslation();
  const body = (
    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--slurp-canvas)] p-3 font-mono text-xs leading-5">
      {text}
    </pre>
  );
  if (collapsed) {
    return (
      <details className="mt-3">
        <summary className="mb-1 min-h-9 cursor-pointer text-xs font-semibold text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]">
          {label}{" "}
          <span className="font-normal tabular-nums">
            · {t("ui.slurp.deepDetails.characters", { count: text.length })}
          </span>
        </summary>
        {body}
      </details>
    );
  }
  return (
    <div className="mt-3">
      <p className="mb-1 text-xs font-semibold text-[var(--muted-foreground)]">{label}</p>
      {body}
    </div>
  );
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          .writeText(value)
          .then(() => setCopied(true))
          .catch(() => setCopied(false));
      }}
      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[var(--noodle-accent-foreground)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]"
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? t("ui.slurp.deepDetails.copied", { defaultValue: "Copied" }) : label}
    </button>
  );
}
