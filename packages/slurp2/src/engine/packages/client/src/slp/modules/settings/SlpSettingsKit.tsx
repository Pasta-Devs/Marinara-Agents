/** Shared Backstage building blocks: page header, summary rows, fine-tune disclosure, search anchors, wizard. */
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../lib/utils";

/** A persisted Slurp setting key. The placement map types the real key union; anchors take the
    string so this shared kit stays a module and imports no feature. */
export type SlpSettingKey = string;
/** Who a setting applies to. Shown on page headers and in search results. */
export type SlpSettingScope = "all-slurp" | "this-viewer" | "new-creators" | "creator";

import { focusRing } from "../../base/chrome/slp-focus";

/**
 * The lead of a page: what it is for, plus page actions. The page title itself is the frame's
 * `h1`, so the panel does not repeat it. A scope badge shows only when the page is not Slurp-wide.
 */
export function BackstagePageHeader({
  detail,
  scope,
  actions,
}: {
  detail: string;
  scope?: Exclude<SlpSettingScope, "all-slurp">;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <p className="min-w-0 max-w-2xl flex-1 basis-64 text-sm leading-6 text-[var(--slurp-muted)] text-pretty">
        {detail}
      </p>
      {(scope || actions) && (
        <div className="flex flex-wrap items-start gap-2">
          {scope && <SlpSettingScopeBadge scope={scope} />}
          {actions}
        </div>
      )}
    </header>
  );
}

/** Marks where a setting renders, so Backstage search can scroll to it and focus it. */
export function SettingAnchor({ settingKey, children }: { settingKey: SlpSettingKey; children: ReactNode }) {
  return (
    <div data-setting-key={settingKey} tabIndex={-1} className="scroll-mt-24 rounded-lg outline-none">
      {children}
    </div>
  );
}

/**
 * Opens closed disclosures around a setting, scrolls to it, and focuses its first control. A lazy fold
 * (`SlpLazyFold`) draws its settings only once open, so it names them in `data-setting-keys`: open it,
 * and try again once it has drawn.
 */
export function focusSettingAnchor(settingKey: string, retry = true): boolean {
  const anchor = document.querySelector<HTMLElement>(`[data-setting-key="${CSS.escape(settingKey)}"]`);
  if (!anchor) {
    const fold = document.querySelector<HTMLDetailsElement>(`details[data-setting-keys~="${CSS.escape(settingKey)}"]`);
    if (!fold || fold.open || !retry) return false;
    fold.open = true;
    // Tried each frame until the fold has drawn, for a second at most: a setting that is not shown in
    // this state stays unfocused.
    const deadline = window.performance.now() + 1000;
    const retryUntilDrawn = () => {
      if (focusSettingAnchor(settingKey, false)) return;
      if (window.performance.now() < deadline) window.requestAnimationFrame(retryUntilDrawn);
    };
    window.requestAnimationFrame(retryUntilDrawn);
    return true;
  }
  for (let node = anchor.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  anchor.scrollIntoView({
    block: "center",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  const control = anchor.querySelector<HTMLElement>(
    "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])",
  );
  (control ?? anchor).focus({ preventScroll: true });
  return true;
}

export type BackstageWizardStep = { id: string; title: string; content: ReactNode };

export function BackstageWizard<P extends string, S extends object>({
  title,
  steps,
  patch,
  current,
  proposed,
  preset,
  presetLabel,
  preview,
  pending = false,
  onApply,
  onCancel,
}: {
  title: string;
  steps: readonly BackstageWizardStep[];
  /** The one patch the wizard writes. */
  patch: Partial<S>;
  current: S;
  proposed: S;
  /** Preset matcher result for the proposed values; null shows "Custom" and the values stay as they are. */
  preset: P | null;
  presetLabel?: (preset: P) => string;
  preview?: ReactNode;
  pending?: boolean;
  onApply: (patch: Partial<S>) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const reviewing = index >= steps.length;
  const changed = (Object.keys(patch) as Array<keyof S>).filter(
    (key) => JSON.stringify(current[key]) !== JSON.stringify(proposed[key]),
  );
  const heading = reviewing
    ? t("ui.slurp.settings.backstage.apply.title", { defaultValue: "Review and apply" })
    : steps[index]!.title;
  return (
    <section
      aria-label={title}
      className="space-y-4 rounded-xl bg-[var(--slurp-surface)] p-4 ring-1 ring-inset ring-[var(--slurp-outline)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--noodle-accent-foreground)]">
            {title}
          </p>
          <h2 className="text-lg font-bold">{heading}</h2>
        </div>
        <span className="rounded-full bg-[var(--slurp-canvas)] px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-[var(--slurp-outline)]">
          {preset === null
            ? t("ui.slurp.settings.presets.custom", { defaultValue: "Custom" })
            : (presetLabel?.(preset) ?? preset)}
        </span>
      </div>
      <ol className="flex gap-1.5" aria-hidden="true">
        {[...steps, null].map((step, stepIndex) => (
          <li
            key={step?.id ?? "review"}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              stepIndex <= index ? "bg-[var(--noodle-accent)]" : "bg-[var(--slurp-outline)]",
            )}
          />
        ))}
      </ol>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,0.7fr)]">
        <div className="min-w-0">
          {reviewing ? (
            changed.length ? (
              <dl className="text-xs">
                {changed.map((key) => (
                  <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-1.5">
                    <dt className="truncate text-[var(--slurp-muted)]">{key}</dt>
                    <dd className="max-w-52 truncate font-semibold text-[var(--noodle-accent-foreground)]">
                      {typeof proposed[key] === "object"
                        ? t("ui.slurp.settings.backstage.preview.updated", { defaultValue: "Updated" })
                        : `${String(current[key])} → ${String(proposed[key])}`}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-[var(--slurp-muted)]">
                {t("ui.slurp.settings.backstage.preview.noChanges", { defaultValue: "No changes" })}
              </p>
            )
          ) : (
            steps[index]!.content
          )}
        </div>
        {preview && <div className="min-w-0">{preview}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && index === 0 && (
          <button
            type="button"
            onClick={onCancel}
            className={cn("me-auto min-h-11 rounded-lg px-3 text-sm font-semibold", focusRing)}
          >
            {t("ui.slurp.settings.backstage.leave.discard", { defaultValue: "Discard" })}
          </button>
        )}
        {index > 0 && (
          <button
            type="button"
            onClick={() => setIndex((value) => value - 1)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold ring-1 ring-inset ring-[var(--slurp-outline)]",
              focusRing,
            )}
          >
            <ArrowLeft size={16} className="rtl:rotate-180" aria-hidden="true" />
            {t("ui.slurp.settings.backstage.kit.back", { defaultValue: "Back" })}
          </button>
        )}
        {reviewing ? (
          <button
            type="button"
            disabled={pending || changed.length === 0}
            onClick={() => onApply(patch)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--noodle-accent)] px-4 text-sm font-black text-[var(--slurp-on-accent)] [&_svg]:!text-[var(--slurp-on-accent)] disabled:opacity-50",
              focusRing,
            )}
          >
            <Check size={16} aria-hidden="true" />
            {t("ui.slurp.settings.backstage.apply.apply", { defaultValue: "Apply changes" })}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIndex((value) => value + 1)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--slurp-text)] px-4 text-sm font-bold text-[var(--slurp-canvas)]",
              focusRing,
            )}
          >
            {t("ui.slurp.settings.backstage.kit.next", { defaultValue: "Next" })}
            <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}

const scopeLabels: Record<SlpSettingScope, string> = {
  "all-slurp": "All Slurp",
  "this-viewer": "This viewer",
  "new-creators": "New Creators",
  creator: "This Creator",
};

export function SlpSettingScopeBadge({ scope, creatorName }: { scope: SlpSettingScope; creatorName?: string | null }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex min-h-7 max-w-40 items-center truncate rounded-full bg-[color-mix(in_srgb,var(--slurp-violet)_12%,var(--slurp-surface-raised))] px-2.5 text-xs font-semibold text-[var(--slurp-violet)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--slurp-violet)_24%,transparent)]">
      {scope === "creator" && creatorName
        ? creatorName
        : t(`ui.slurp.settings.backstage.scope.${scope}`, { defaultValue: scopeLabels[scope] })}
    </span>
  );
}
