import { ChevronRight } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Button, Chip, NumberInput, controlHeight, inputClass, type NumberProblem } from "../shared-controls";
import { Select } from "../../../components/ui/Select";
import { Switch } from "../../../components/ui/Switch";
import { useLtmTranslation } from "../localization";

/** The way back for one changed setting. `was` is the saved value, or null when it is too long to print. */
export type SettingUndo = { was: string | null; run: () => void };

/** The accent, mixed with the text colour: small text in the accent alone is too faint on a light theme. */
export const accentTextColor = "color-mix(in oklab, var(--marinara-editor-accent) 70%, var(--marinara-editor-text))";

/** A text button in running text: its 44px target reaches past the line instead of making the line that tall. */
export function TextButton({ className = "", style, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-11 items-center underline ${className}`}
      style={{ marginBlock: "-0.875rem", ...style }}
    />
  );
}

function UndoChange({ label, undo }: { label: string; undo: SettingUndo }) {
  const { t: localizeUi } = useLtmTranslation();
  const run = (event: MouseEvent<HTMLButtonElement>) => {
    const control = event.currentTarget
      .closest("[data-ltm-setting-row]")
      ?.querySelector<HTMLElement>("[data-ltm-setting-control] :is(input, select, textarea, button)");
    undo.run();
    // This button leaves with the change. The frame lets the old value land first: a number field remembers the value
    // it holds when it takes focus.
    requestAnimationFrame(() => control?.focus());
  };
  return (
    <span data-ltm-setting-was className="text-xs text-[var(--muted-foreground)]">
      {undo.was === null
        ? localizeUi("ui.longTermMemory.memorysettings.settingChanged")
        : localizeUi("ui.longTermMemory.memorysettings.settingWas", { value: undo.was })}{" "}
      <TextButton
        aria-label={localizeUi("ui.longTermMemory.memorysettings.undoSetting", { setting: label })}
        onClick={run}
        className="px-2"
        style={{ marginInline: "-0.25rem -0.5rem", color: accentTextColor }}
      >
        {localizeUi("ui.longTermMemory.memorysettings.undo")}
      </TextButton>
    </span>
  );
}

type RowProps = {
  label: string;
  /** One or two muted lines under the name, read with the control. */
  hint?: ReactNode;
  undo?: SettingUndo | null;
  /** Shown only because of the setting above it. */
  dependent?: boolean;
} & Omit<HTMLAttributes<HTMLDivElement>, "className" | "style" | "onChange">;

/** One setting: its name and hint, and the control that sets it beside them (below them where there is no room). */
export function SettingRow({
  id,
  label,
  htmlFor,
  hint,
  undo,
  chip,
  dependent = false,
  side = false,
  children,
  ...rest
}: RowProps & {
  /** Prefix for `-label` and `-hint`, which the control points at. */
  id: string;
  htmlFor?: string;
  chip?: ReactNode;
  /** A small control stays beside its name at every width. */
  side?: boolean;
}) {
  const Name = htmlFor ? "label" : "span";
  return (
    <div {...rest} data-ltm-setting-row={side ? "side" : ""} data-ltm-dependent={dependent ? "" : undefined}>
      <div className="min-w-0 space-y-1">
        {/* On a line of its own, Undo needs this much room to keep its 44px target off the name, which is a target too. */}
        <div className="flex flex-wrap items-center gap-x-3" style={{ rowGap: "0.875rem" }}>
          <Name id={`${id}-label`} htmlFor={htmlFor} className="text-sm font-medium text-[var(--foreground)]">
            {label}
          </Name>
          {chip}
          {undo ? <UndoChange label={label} undo={undo} /> : null}
        </div>
        {hint ? (
          <div id={`${id}-hint`} data-ltm-field-hint className="space-y-1 text-xs text-[var(--muted-foreground)]">
            {hint}
          </div>
        ) : null}
      </div>
      <div data-ltm-setting-control>{children}</div>
    </div>
  );
}

export function SwitchRow({
  checked,
  onChange,
  disabled = false,
  ...row
}: RowProps & { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <SettingRow {...row} id={id} htmlFor={id} side>
      <span className={`flex items-center gap-2 ${disabled ? "opacity-60" : ""}`} style={{ minHeight: controlHeight }}>
        <Switch
          id={id}
          data-ltm-switch
          checked={checked}
          disabled={disabled}
          aria-labelledby={`${id}-label`}
          aria-describedby={row.hint ? `${id}-hint` : undefined}
          onCheckedChange={onChange}
        />
        <OnOff on={checked} />
      </span>
    </SettingRow>
  );
}

/** The state of the switch beside it, in words. */
export function OnOff({ on }: { on: boolean }) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <span aria-hidden="true" className="text-xs" style={{ minWidth: "1.75rem" }}>
      {localizeUi(on ? "ui.longTermMemory.memorysettings.on" : "ui.longTermMemory.memorysettings.off")}
    </span>
  );
}

export function NumberRow({
  unit,
  ...props
}: RowProps & {
  unit?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  onChange: (value: number) => void;
}) {
  const { value, min, max, step, integer, onChange, ...row } = props;
  const { t: localizeUi, locale } = useLtmTranslation();
  const id = useId();
  const [problem, setProblem] = useState<NumberProblem>(null);
  return (
    <SettingRow {...row} id={id} htmlFor={id}>
      <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
        <NumberInput
          id={id}
          liveCommit
          value={value}
          min={min}
          max={max}
          step={step}
          integer={integer}
          onChange={onChange}
          onProblem={setProblem}
          aria-labelledby={`${id}-label`}
          aria-describedby={[row.hint ? `${id}-hint` : null, problem ? `${id}-problem` : null]
            .filter(Boolean)
            .join(" ")}
          aria-invalid={problem ? true : undefined}
        />
        {unit ? (
          <span aria-hidden="true" data-ltm-unit className="whitespace-nowrap">
            {unit}
          </span>
        ) : null}
      </div>
      {problem ? (
        <p id={`${id}-problem`} role="alert" data-ltm-number-problem className="text-xs">
          {problem.kind === "empty"
            ? localizeUi("ui.longTermMemory.memorysettings.numberEmpty", {
                value: Number(problem.value).toLocaleString(locale),
              })
            : localizeUi("ui.longTermMemory.memorysettings.numberOutOfRange", {
                min: min.toLocaleString(locale),
                max: max.toLocaleString(locale),
              })}
        </p>
      ) : null}
    </SettingRow>
  );
}

/** A dial for a value people tune by feel (a weight, a threshold), with its value beside the track. */
export function SliderRow({
  value,
  min,
  max,
  step,
  readout,
  ends,
  onChange,
  ...row
}: RowProps & {
  value: number;
  min: number;
  max: number;
  step: number;
  readout: string;
  /** What the low and high ends mean, shown under the track and read with it. */
  ends?: [low: string, high: string];
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <SettingRow {...row} id={id} htmlFor={id}>
      <div className="flex w-full items-center gap-3">
        <input
          id={id}
          type="range"
          data-ltm-control="slider"
          aria-labelledby={`${id}-label`}
          aria-describedby={
            [row.hint ? `${id}-hint` : null, ends ? `${id}-ends` : null].filter(Boolean).join(" ") || undefined
          }
          aria-valuetext={readout}
          className="block min-h-11 min-w-0 flex-1 cursor-pointer accent-[var(--primary)]"
          // The host fills a track as it is dragged; picking a style or Undo moves this one without a drag.
          style={{ "--range-progress": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {/* Not an <output>: that would announce the value a second time, after the slider itself. */}
        <span data-ltm-slider-readout className="text-right text-xs tabular-nums" style={{ minWidth: "2.75rem" }}>
          {readout}
        </span>
      </div>
      {ends ? (
        <div
          id={`${id}-ends`}
          data-ltm-slider-ends
          className="flex w-full justify-between gap-3 text-xs text-[var(--muted-foreground)]"
          style={{ marginTop: "-0.75rem" }}
        >
          <span>{ends[0]}</span>
          <span className="text-right">{ends[1]}</span>
        </div>
      ) : null}
    </SettingRow>
  );
}

type SelectProps<T extends string> = Parameters<typeof Select<T>>[0];

export function SelectRow<T extends string>({
  controlId,
  value,
  options,
  onChange,
  chip,
  children,
  ...row
}: RowProps &
  Pick<SelectProps<T>, "value" | "options" | "onChange"> & {
    /** The dropdown's own id, when something outside the row focuses it. */
    controlId?: string;
    chip?: ReactNode;
    /** Goes under the dropdown. */
    children?: ReactNode;
  }) {
  const id = useId();
  return (
    <SettingRow {...row} id={id} chip={chip}>
      <Select<T>
        id={controlId}
        label={row.label}
        aria-describedby={row.hint ? `${id}-hint` : undefined}
        className={inputClass}
        value={value}
        options={options}
        onChange={onChange}
      />
      {children}
    </SettingRow>
  );
}

export function TextRow({
  value,
  onChange,
  maxLength,
  placeholder,
  spellCheck,
  ...row
}: RowProps & {
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  spellCheck?: boolean;
}) {
  const id = useId();
  return (
    <SettingRow {...row} id={id} htmlFor={id}>
      <textarea
        id={id}
        rows={3}
        aria-describedby={row.hint ? `${id}-hint` : undefined}
        className={`${inputClass} min-h-24 py-2`}
        maxLength={maxLength}
        placeholder={placeholder}
        spellCheck={spellCheck}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </SettingRow>
  );
}

/** A question asked in place, next to what it is about. */
export function AskBox({
  title,
  text,
  confirmLabel,
  cancelLabel,
  destructive = false,
  focus = true,
  onConfirm,
  onCancel,
  ...rest
}: {
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  /** Off for a question that appears by itself: it must not pull focus from what the user is doing. */
  focus?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
} & Record<`data-${string}`, string | boolean | undefined>) {
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) cancel.current?.focus();
  }, [focus]);
  return (
    <div
      {...rest}
      role="group"
      aria-labelledby={`${id}-text`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
      className="mari-editor-panel mari-editor-panel--soft w-full space-y-3 p-3"
    >
      <p id={`${id}-text`} className="text-sm">
        <strong className="font-semibold">{title}</strong> {text}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button primary={!destructive} destructive={destructive} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button ref={cancel} onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}

export function EditedChip() {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <Chip tone="neutral" className="text-[0.6875rem] font-semibold">
      {localizeUi("ui.longTermMemory.memorysettings.edited")}
    </Chip>
  );
}

type SectionProps = Omit<HTMLAttributes<HTMLDivElement>, "className" | "style" | "title"> & {
  title: string;
  children: ReactNode;
};

/** A named group of settings: the name and what the group is for, then its rows. */
export function SettingsSection({ title, description, children, ...rest }: SectionProps & { description?: string }) {
  const id = useId();
  return (
    <div
      {...rest}
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      data-ltm-form-section
      data-ltm-box
      className="min-w-0 rounded-md border border-[var(--border)]"
    >
      <div data-ltm-section-head data-ltm-band className="flex flex-wrap items-center gap-x-2.5 px-3.5 py-1.5">
        <h3 id={`${id}-title`} data-ltm-group-heading className="font-semibold">
          {title}
        </h3>
        {description ? (
          <p id={`${id}-description`} className="text-xs text-[var(--muted-foreground)]">
            {description}
          </p>
        ) : null}
      </div>
      <div data-ltm-section-rows>{children}</div>
    </div>
  );
}

/** A section that stays closed: one line says what its settings are now, so most visits need not open it. */
export function FoldSection({
  title,
  edited,
  summary,
  note,
  open,
  onOpenChange,
  children,
  ...rest
}: SectionProps & {
  edited: boolean;
  summary: ReactNode;
  note?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  return (
    <div
      {...rest}
      role="group"
      aria-labelledby={`${id}-title`}
      data-ltm-form-section="fold"
      data-ltm-box
      className="min-w-0 rounded-md border border-[var(--border)]"
    >
      <div data-ltm-section-head data-ltm-band className="flex items-center px-3.5">
        <h3 data-ltm-group-heading className="min-w-0 flex-1 font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-describedby={`${id}-summary`}
            onClick={() => onOpenChange(!open)}
            style={{ minHeight: controlHeight }}
            className="flex w-full items-center gap-2 text-left"
          >
            <ChevronRight
              aria-hidden="true"
              size="1rem"
              data-ltm-disclosure-chevron
              className="shrink-0"
              style={open ? { transform: "rotate(90deg)" } : undefined}
            />
            <span id={`${id}-title`}>{title}</span>
            {edited ? <EditedChip /> : null}
          </button>
        </h3>
      </div>
      <div data-ltm-section-rows>
        <p id={`${id}-summary`} data-ltm-fold-summary className="flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums">
          {summary}
          {note ? <span className="text-xs text-[var(--muted-foreground)]">{note}</span> : null}
        </p>
        {open ? children : null}
      </div>
    </div>
  );
}

/** The layout of the rows above. It follows the width of the page's own column, not of the window. */
export function SettingsFormStyles() {
  return (
    <style>{`
    /* Pinned to the top edge of the scrolling area, past its own padding, so no row shows above the bar. */
    [data-ltm-settings-header] {
      top: -1.5rem;
    }
    @media (max-width: 767px) {
      [data-ltm-settings-header] {
        top: -1rem;
      }
    }
    /* Keep a control focused by keyboard clear of the sticky Save bar, which takes two lines on a phone. */
    .mari-editor-content:has([data-ltm-surface="memory-settings"]) {
      scroll-padding-top: 4.5rem;
    }
    .mari-editor-content:has([data-ltm-try-bar]) {
      scroll-padding-top: 7rem;
    }
    @media (max-width: 40rem) {
      .mari-editor-content:has([data-ltm-surface="memory-settings"]) {
        scroll-padding-top: 8rem;
      }
      .mari-editor-content:has([data-ltm-try-bar]) {
        scroll-padding-top: 11rem;
      }
    }
    [data-ltm-section-rows] {
      padding: 0.125rem 0.875rem;
    }
    [data-ltm-fold-summary] {
      padding-block: 0.75rem;
    }
    [data-ltm-setting-row] {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
      padding-block: 0.875rem;
      border-top: 1px solid var(--marinara-editor-divider);
    }
    /* The title bar above already closes with a line. */
    [data-ltm-section-rows] > [data-ltm-setting-row]:first-child {
      border-top: 0;
    }
    [data-ltm-setting-row="side"] {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 1rem;
    }
    [data-ltm-dependent] {
      padding-inline-start: 0.75rem;
    }
    [data-ltm-setting-control] {
      display: grid;
      gap: 0.5rem;
      justify-items: start;
      align-content: start;
      min-width: 0;
    }
    [data-ltm-setting-control] > :is(select, button[role="combobox"], textarea) {
      width: 100%;
    }
    /* The name, a 1.5rem line, lines up with the middle of the control beside it. */
    [data-ltm-setting-row="side"] [data-ltm-setting-control] {
      margin-block: calc((1.5rem - var(--ltm-control, 2.75rem)) / 2);
    }
    /* The host's handle is near white, so on a light theme only this ring shows where it is. */
    [data-ltm-form] input[type="range"] {
      --range-thumb-shadow: 0 0 0 0.125rem var(--primary);
    }
    /* The host shows the handle on hover only, which leaves a touch screen without one. */
    [data-ltm-form] input[type="range"]::-webkit-slider-thumb {
      opacity: 1;
    }
    [data-ltm-form] input[type="range"]::-moz-range-thumb {
      opacity: 1;
    }
    [data-ltm-style-footer] {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      padding-block: 0.875rem;
      border-top: 1px solid var(--marinara-editor-divider);
    }
    [data-ltm-agent-head] {
      display: none;
    }
    [data-ltm-sharing-agent] {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 2.75rem;
      gap: 0 0.5rem;
      align-items: center;
    }
    [data-ltm-agent-name] {
      grid-column: 1 / -1;
    }
    @container ltm-memory-settings (max-width: 35.99rem) {
      [data-ltm-settings-actions],
      [data-ltm-settings-tabs] > *,
      [data-ltm-reset-style] {
        width: 100%;
      }
      [data-ltm-settings-tabs] > .ltm-joined {
        grid-auto-columns: minmax(0, 1fr);
      }
      [data-ltm-settings-actions] > * {
        flex: 1;
      }
    }
    @container ltm-memory-settings (min-width: 36rem) {
      [data-ltm-agent-head],
      [data-ltm-sharing-agent] {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 6.5rem 6.5rem 2.75rem;
        gap: 0.5rem;
      }
      [data-ltm-agent-name] {
        grid-column: auto;
      }
      [data-ltm-agent-column] {
        display: none;
      }
    }
    @container ltm-memory-settings (min-width: 48rem) {
      [data-ltm-setting-row],
      [data-ltm-setting-row="side"] {
        grid-template-columns: minmax(0, 1fr) minmax(0, 20rem);
        gap: 1.5rem;
      }
      [data-ltm-dependent] {
        padding-inline-start: 1.25rem;
      }
    }
    /* Beside the open Try panel the form has less room: its rows stack until the page is wide enough for both. */
    @container ltm-memory-settings (min-width: 48rem) and (max-width: 71.99rem) {
      [data-ltm-try-picks] {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      [data-ltm-try-open] [data-ltm-setting-row] {
        grid-template-columns: minmax(0, 1fr);
        gap: 0.5rem;
      }
      [data-ltm-try-open] [data-ltm-setting-row="side"] {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 1rem;
      }
    }
    @container ltm-memory-settings (min-width: 72rem) {
      [data-ltm-try-bar] {
        display: none;
      }
      [data-ltm-try-open] {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 25rem;
        gap: 1rem;
        align-items: start;
      }
      [data-ltm-try-open] > [data-ltm-form] {
        grid-column: 1;
        grid-row: 1;
      }
      [data-ltm-try-open] > [data-ltm-try-panel] {
        grid-column: 2;
        position: sticky;
        top: 2.5rem;
        max-height: calc(100dvh - 9rem);
        overflow-y: auto;
      }
    }
    `}</style>
  );
}
