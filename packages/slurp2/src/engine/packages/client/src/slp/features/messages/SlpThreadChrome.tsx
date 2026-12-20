import { Check, Link, X } from "lucide-react";
import { useRef } from "react";
import { useTranslation as useUiTranslation } from "react-i18next";
import { cn } from "../../../lib/utils";
import { useCancelSlurpFollowUp } from "../../features/messages/slp-message-action-hooks";

import { slurpWorldNow } from "../../../../../shared/src/slp/slp-world-clock.js";
// The connection switcher and one follow-up row.

export function SlurpConnectionSwitcher({
  connections,
  activeConnectionId,
  open,
  onOpenChange,
  pending,
  onChange,
}: {
  connections: Array<{ id: string; name?: string; model?: string; provider?: string }>;
  activeConnectionId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  onChange: (connectionId: string | null) => void;
}) {
  const { t } = useUiTranslation();
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const active = connections.find((connection) => connection.id === activeConnectionId);
  const defaultConnection = t("ui.noodle.connection.default", { defaultValue: "Default connection" });
  const label = t("ui.slurp.messages.textConnection", {
    defaultValue: "Text connection: {{name}}",
    name: active?.name ?? active?.model ?? defaultConnection,
  });

  return (
    <div className="relative shrink-0">
      <button
        ref={anchorRef}
        type="button"
        disabled={pending}
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={label}
        title={label}
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition-colors hover:bg-[var(--noodle-accent)]/10 hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-50",
          open && "bg-[var(--noodle-accent)]/10 text-[var(--noodle-accent-foreground)]",
        )}
      >
        <Link size={15} className="shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={t("ui.slurp.messages.textConnections", { defaultValue: "Text connections" })}
          className="absolute bottom-full start-0 z-20 mb-2 max-h-72 min-w-56 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl bg-[var(--slurp-surface-raised)] p-1 shadow-[var(--slurp-shadow-floating)] ring-1 ring-inset ring-[var(--noodle-divider)]"
        >
          <button
            type="button"
            role="option"
            aria-selected={activeConnectionId === null}
            onClick={() => {
              onChange(null);
              onOpenChange(false);
            }}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-xs hover:bg-[var(--slurp-surface)]"
          >
            <span className="min-w-0 flex-1 truncate">{defaultConnection}</span>
            {activeConnectionId === null && <Check size={14} aria-hidden="true" />}
          </button>
          {connections.map((connection) => {
            const selected = connection.id === activeConnectionId;
            return (
              <button
                key={connection.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(connection.id);
                  onOpenChange(false);
                }}
                className="flex min-h-12 w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-[var(--slurp-surface)]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">{connection.name ?? connection.id}</span>
                  {connection.model && (
                    <span className="block truncate text-[0.65rem] text-[var(--muted-foreground)]">
                      {connection.model}
                    </span>
                  )}
                </span>
                {selected && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
          {connections.length === 0 && (
            <p className="px-3 py-3 text-xs text-[var(--muted-foreground)]">
              {t("ui.slurp.messages.noTextConnections", { defaultValue: "No text connections found." })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function SlurpFollowUpItem({
  followUp,
  threadId,
  personaId,
  editable,
}: {
  followUp: {
    id: string;
    scheduledAt: string;
    type: string;
    reason: string;
    context: string;
    sequenceNumber?: number;
    totalInSequence?: number;
  };
  threadId: string | null;
  personaId: string | null;
  editable: boolean;
}) {
  const { t: localizeUi } = useUiTranslation();
  const cancelFollowUp = useCancelSlurpFollowUp();

  const formatTime = (isoString: string) => {
    const date = new Date(isoString);
    const now = slurpWorldNow();
    const diffMs = date.getTime() - now.getTime();
    const diffMin = Math.round(diffMs / 60_000);

    if (diffMin < 0) return localizeUi("ui.slurp.messages.followUpOverdue", { defaultValue: "Overdue" });
    if (diffMin < 60)
      return localizeUi("ui.slurp.messages.followUpMinutes", { defaultValue: "{{count}}min", count: diffMin });
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24)
      return localizeUi("ui.slurp.messages.followUpHours", { defaultValue: "{{count}}hr", count: diffHr });
    const diffDays = Math.round(diffHr / 24);
    return localizeUi("ui.slurp.messages.followUpDays", { defaultValue: "{{count}}d", count: diffDays });
  };

  const typeLabel =
    {
      reminder: localizeUi("ui.slurp.messages.followUpTypeReminder", { defaultValue: "Reminder" }),
      promise_delivery: localizeUi("ui.slurp.messages.followUpTypePromise", { defaultValue: "Promise" }),
      task_update: localizeUi("ui.slurp.messages.followUpTypeTask", { defaultValue: "Task update" }),
      check_in: localizeUi("ui.slurp.messages.followUpTypeCheckIn", { defaultValue: "Check-in" }),
      recurring: localizeUi("ui.slurp.messages.followUpTypeRecurring", { defaultValue: "Update" }),
    }[followUp.type] || followUp.type;

  const handleCancel = async () => {
    if (!threadId || !personaId) return;
    await cancelFollowUp.mutateAsync({ threadId, followUpId: followUp.id, personaId });
  };

  return (
    <li className="flex items-start gap-1.5 rounded-xl bg-[var(--slurp-surface)] px-2.5 py-1.5 text-xs leading-snug">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5">
          <span className="rounded bg-[var(--slurp-surface-raised)] px-1.5 py-0.5 text-[0.65rem] font-bold text-[var(--muted-foreground)]">
            {typeLabel}
          </span>
          <span className="text-[0.65rem] text-[var(--muted-foreground)]">
            {localizeUi("ui.slurp.messages.followUpIn", {
              defaultValue: "in {{time}}",
              time: formatTime(followUp.scheduledAt),
            })}
          </span>
          {followUp.sequenceNumber && followUp.totalInSequence && (
            <span className="text-[0.65rem] text-[var(--muted-foreground)]">
              ({followUp.sequenceNumber}/{followUp.totalInSequence})
            </span>
          )}
        </p>
        <p className="mt-0.5 break-words">{followUp.reason}</p>
        {followUp.context && <p className="mt-0.5 text-[0.65rem] text-[var(--muted-foreground)]">{followUp.context}</p>}
      </div>
      {editable && (
        <button
          type="button"
          disabled={cancelFollowUp.isPending}
          onClick={handleCancel}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--slurp-surface-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-40"
          aria-label={localizeUi("ui.slurp.messages.cancelFollowUp", { defaultValue: "Cancel follow-up" })}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

/**
 * What the creator remembers about this fan, and the one place it can be corrected.
 *
 * These notes are written by the model and were read-only, so a creator who had misheard a name
 * or kept a job the fan had left said it back forever. Editing is the cheapest possible fix and
 * it goes through the same normalizer the model's own writes do, so nothing here can be longer,
 * more numerous, or shaped differently than a memory the creator wrote herself.
 */
