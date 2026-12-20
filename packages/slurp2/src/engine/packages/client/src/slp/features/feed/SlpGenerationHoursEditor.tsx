import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { Field, Toggle } from "../../modules/settings/SlpSettingsControls";
import type { SlpBackstagePageProps } from "../backstage/slp-backstage-contract";
import {
  SLP_MAX_GENERATION_RANGES,
  slpGenerationHoursSchema,
  type SlpGenerationHours,
} from "../../../../../shared/src/slp/slp-generation-hours.js";

type HoursRange = SlpGenerationHours["ranges"][number];
const DEFAULT_RANGE: HoursRange = { start: "22:00", end: "06:00" };

export function SlpGenerationHoursEditor({
  settingKey,
  value,
  timeZone,
  disabled,
  t,
  onApply,
}: {
  settingKey: string;
  value: SlpGenerationHours;
  timeZone?: string;
  disabled: boolean;
  t: SlpBackstagePageProps["t"];
  onApply: (value: SlpGenerationHours) => void;
}) {
  const initial = value.ranges.length ? value : { ...value, ranges: [DEFAULT_RANGE] };
  const [draft, setDraft] = useState(initial);
  const errorId = useId();
  const valid = slpGenerationHoursSchema.safeParse(draft).success;
  const changed = JSON.stringify(draft) !== JSON.stringify(initial);
  const label = (name: string, index?: number) =>
    t(`ui.slurp.settings.generationHours.${name}`, index === undefined ? undefined : { number: index + 1 });
  const buttonClass =
    "min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm font-semibold hover:bg-[var(--muted)] disabled:opacity-50";
  const setTime = (index: number, field: keyof HoursRange, time: string) =>
    setDraft((current) => ({
      ...current,
      ranges: current.ranges.map((range, item) => (item === index ? { ...range, [field]: time } : range)),
    }));

  return (
    <div className="space-y-2">
      <Toggle
        settingKey={settingKey}
        label={label("title")}
        detail={label("detail")}
        value={draft.enabled}
        onChange={(enabled) =>
          setDraft((current) => {
            const next = { ...current, enabled };
            return !enabled && !slpGenerationHoursSchema.safeParse(next).success ? { ...initial, enabled } : next;
          })
        }
      />
      <Field
        label={label("ranges")}
        detail={timeZone ? t("ui.slurp.settings.generationHours.zone", { timeZone }) : undefined}
        wide
        group
      >
        <div className="space-y-2">
          {draft.ranges.map((range, index) => (
            <fieldset key={index} disabled={disabled} className="min-w-0 space-y-1">
              <legend className={draft.ranges.length === 1 ? "sr-only" : "text-xs font-semibold"}>
                {label("range", index)}
              </legend>
              <div className="flex flex-wrap items-end gap-2">
                {(["start", "end"] as const).map((field) => (
                  <label key={field} className="grid gap-1">
                    <span className="text-xs">{label(field)}</span>
                    <input
                      type="time"
                      required
                      value={range[field]}
                      aria-describedby={!valid ? errorId : undefined}
                      aria-invalid={Boolean(!range[field] || range.start === range.end)}
                      className="min-h-11 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2"
                      onChange={(event) => setTime(index, field, event.target.value)}
                    />
                  </label>
                ))}
                {draft.ranges.length > 1 && (
                  <button
                    type="button"
                    className={`inline-flex min-w-11 items-center justify-center ${buttonClass}`}
                    aria-label={label("removeRange", index)}
                    title={label("removeRange", index)}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        ranges: current.ranges.filter((_, item) => item !== index),
                      }))
                    }
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </fieldset>
          ))}
          {!valid && (
            <p id={errorId} role="status" className="text-xs text-[var(--destructive)]">
              {label("invalid")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {draft.ranges.length < SLP_MAX_GENERATION_RANGES && (
              <button
                type="button"
                disabled={disabled}
                className={`inline-flex items-center gap-2 ${buttonClass}`}
                onClick={() => setDraft((current) => ({ ...current, ranges: [...current.ranges, DEFAULT_RANGE] }))}
              >
                <Plus size={16} aria-hidden="true" />
                {label("add")}
              </button>
            )}
            <button
              type="button"
              className={buttonClass}
              disabled={disabled || !valid || !changed}
              onClick={() => onApply(draft)}
            >
              {label("apply")}
            </button>
          </div>
        </div>
      </Field>
    </div>
  );
}
