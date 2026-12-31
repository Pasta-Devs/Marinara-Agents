import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type FocusEvent,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Check, Info, ListFilter, RefreshCw, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { Checkbox } from "../../components/ui/Checkbox";
import { Modal } from "../../components/ui/Modal";
import { Spinner as HostSpinner } from "../../components/ui/Spinner";
import { LtmLocalizationProvider, useLtmTranslation } from "./localization";
import type { CapabilityProps } from "./types";

let activePopover: { id: string; close: () => void } | null = null;

/**
 * The height of a button or field: 2.25rem in a wide window with only a mouse, 2.75rem on touch, in a narrow window and
 * wherever `ltmControlCss` isn't on the page.
 */
export const controlHeight = "var(--ltm-control, 2.75rem)";

export const inputClass = "ltm-field mari-editor-field w-full px-3 text-sm";
// py-1, not py-2: on touch devices the Engine sets field text to 16px (no iOS focus zoom), and the field must stay 36px.
export const compactInputClass = "mari-chrome-field min-h-9 w-full !rounded-md px-3 py-1 text-xs";
// `relative` paints the field above a compact info button's enlarged hit area.
export const compactInputStyle = { color: "var(--foreground)", position: "relative" } as const;

/**
 * Scrolls a keyboard-focused control out from under a pinned batch bar. The browser scrolls focus
 * only to the edge of the scroller, which leaves Shift+Tab under a top bar and Tab under a bottom one.
 */
export function revealFocusUnderStickyBar(event: FocusEvent<HTMLElement>, bar: HTMLElement | null) {
  const target = event.target;
  if (!bar || bar.contains(target)) return;
  requestAnimationFrame(() => {
    if (getComputedStyle(bar).position !== "sticky" || !target.matches(":focus-visible")) return;
    const barRect = bar.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (targetRect.bottom > barRect.top && targetRect.top < barRect.bottom) target.scrollIntoView({ block: "center" });
  });
}

/**
 * Props for a control whose lock is temporary (work running, loading, edits unsaved elsewhere): it stays
 * focusable and `Button`/`IconButton` dim on `aria-disabled`. Enter and Space still fire `onClick`, and a
 * submit button still submits, so the caller's handler needs its own early return. Native `disabled` is for
 * permanent unavailability or input validity.
 */
export function lockedActionProps(locked: boolean, reasonId?: string) {
  return locked ? ({ "aria-disabled": true, ...(reasonId ? { "aria-describedby": reasonId } : {}) } as const) : {};
}

/**
 * How many tabs fit on one line of a place-kind tab row: all four once the row is `wideRem` wide, one at `narrowRem` or
 * narrower, else two. The Engine's Tabs take a fixed column count, so this reads the row's width as the container
 * query it replaced did.
 */
export function useTabColumns(row: HTMLElement | null, wideRem: number, narrowRem = 0) {
  const [columns, setColumns] = useState(2);
  useLayoutEffect(() => {
    if (!row) return;
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const width = row.getBoundingClientRect().width / rem;
      setColumns(width >= wideRem ? 4 : width > narrowRem ? 2 : 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row, wideRem, narrowRem]);
  return columns;
}

/** The pressed look of a full-height `Button`: a light primary tint keeps its text readable, and the border shows it is on. */
export function pressedButtonStyle(pressed: boolean) {
  return pressed
    ? {
        background: "color-mix(in srgb, var(--primary) 16%, transparent)",
        borderColor: "var(--primary)",
      }
    : undefined;
}

/** The look of the list row whose item is open beside the list: a tint and a thin outline. Its title is also bold, so it doesn't rest on colour alone. */
export function openRowStyle(open: boolean) {
  return open
    ? {
        background: "color-mix(in srgb, var(--primary) 12%, transparent)",
        boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--primary) 22%, transparent)",
      }
    : undefined;
}

/** The Engine's `Tabs` as a short joined row: each icon beside its name, and a little more room than its full-width rows. */
export const joinedTabsProps = {
  inlineIcons: true,
  className: "ltm-joined ltm-joined--snug",
  tabClassName: "px-2.5 text-[0.6875rem] whitespace-nowrap",
} as const;

/**
 * A few views of one page, or a filter's choices, as the Engine's one joined row. As wide as its names, or all of its
 * row with `fill`. `value` is null when none of the choices is on; the Engine's `Tabs` always need one.
 */
export function JoinedSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
  fill = false,
  ...data
}: {
  label: string;
  options: readonly {
    id: T;
    label: string;
    icon?: LucideIcon;
    count?: number;
    buttonProps?: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string | boolean | undefined>;
  }[];
  value: T | null;
  onChange: (value: T) => void;
  fill?: boolean;
} & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <div
      role="group"
      aria-label={label}
      {...data}
      className={`mari-chrome-segmented ltm-joined${fill ? "" : " ltm-joined--snug"}`}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        width: fill ? "100%" : "max-content",
        maxWidth: "100%",
      }}
    >
      {options.map(({ id, label: name, icon: Icon, count, buttonProps }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          {...buttonProps}
          onClick={() => onChange(id)}
          className={`mari-chrome-segmented__button min-w-0 ${joinedTabsProps.tabClassName} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]${buttonProps?.["aria-disabled"] ? " opacity-50" : ""}`}
        >
          {Icon ? <Icon aria-hidden="true" size="0.875rem" className="shrink-0" /> : null}
          <span className="min-w-0 truncate">{name}</span>
          {count === undefined ? null : (
            <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)] px-1.5 text-[0.625rem] font-semibold tabular-nums leading-4">
              {count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    children: ReactNode;
    primary?: boolean;
    destructive?: boolean;
    /** A toggle or filter chip: the Engine's small chrome control, which draws its own `aria-pressed` look. */
    chip?: boolean;
    /** A square icon-only chip; implies `chip`. */
    icon?: boolean;
  }
>(function Button(
  { children, primary = false, destructive = false, chip = false, icon = false, className = "", style, ...props },
  ref,
) {
  if (chip || icon) {
    return (
      <button
        ref={ref}
        type="button"
        data-ltm-control="button"
        className={`mari-chrome-control mari-chrome-control--small ${icon ? "mari-chrome-control--icon" : ""} ${props["aria-disabled"] ? "opacity-50" : ""} ${className}`}
        // The Engine's chrome control sets no size, so without this a chip takes its parent's body text size.
        style={{ fontSize: "0.75rem", ...style }}
        {...props}
      >
        {children}
      </button>
    );
  }
  const tone = primary ? "mari-editor-action--primary" : destructive ? "mari-editor-action--danger" : "";
  return (
    <button
      ref={ref}
      type="button"
      data-ltm-control="button"
      className={`mari-editor-action px-3 ${props["aria-disabled"] ? "opacity-50" : ""} ${tone} ${className}`}
      style={className.includes("mari-editor-action--compact") ? style : { minHeight: controlHeight, ...style }}
      {...props}
    >
      {children}
    </button>
  );
});

export const IconButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    icon: LucideIcon;
    label: string;
    destructive?: boolean;
    iconSize?: string;
    iconClassName?: string;
  }
>(function IconButton(
  { icon: Icon, label, destructive = false, iconSize = "0.875rem", iconClassName, className = "", style, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      data-ltm-control="icon-button"
      className={`mari-editor-action shrink-0 p-0 ${props["aria-disabled"] ? "opacity-50" : ""} ${destructive ? "mari-editor-action--danger" : ""} ${className}`}
      style={{
        height: controlHeight,
        minHeight: controlHeight,
        width: controlHeight,
        minWidth: controlHeight,
        ...style,
      }}
      {...props}
    >
      <Icon aria-hidden="true" size={iconSize} className={iconClassName} />
    </button>
  );
});

export function ClickSurface({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`focus-within:ring-2 focus-within:ring-[var(--ring)] ${className}`} {...props} />;
}

export type ChipTone = "plain" | "neutral" | "muted" | "success" | "warning" | "critical" | "danger";

const chipToneClass: Record<ChipTone, string> = {
  // The normal state: no border or fill, so only a state that needs attention draws the eye.
  plain: "",
  neutral: "border border-[var(--border)] bg-[var(--secondary)]",
  // A place or other secondary fact: outlined, no fill.
  muted: "border border-[var(--border)] text-[var(--muted-foreground)]",
  // The accent tint is an inline style in Chip: the Engine stopped serving that fill class after 2.5.3.
  success: "border border-[var(--border)]",
  warning: "border border-[var(--marinara-editor-border-strong)]",
  // Like danger but the text stays at full strength (a missing or invalid source).
  critical: "border border-[var(--destructive)]",
  danger: "border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 text-[var(--destructive)]",
};

/** The one small label: a memory's type, state, origin or place, and every status beside a row or heading. */
export function Chip({
  tone = "neutral",
  className = "",
  style,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: ChipTone }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 ${chipToneClass[tone]} ${className}`}
      style={
        tone === "success"
          ? { background: "color-mix(in oklab, var(--marinara-editor-accent) 15%, transparent)", ...style }
          : style
      }
      {...props}
    />
  );
}

/** "Global default" (with the value when there is one) beside a setting that follows the default for all chats. */
export function DefaultChip({ value }: { value?: string }) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <span className="text-[0.5625rem] text-[var(--muted-foreground)]">
      <Chip className="inline-flex">
        {value === undefined
          ? localizeUi("ui.longTermMemory.chatsettings.globalDefault")
          : localizeUi("ui.longTermMemory.chatsettings.globalDefaultValue", { value })}
      </Chip>
    </span>
  );
}

const REMOVABLE_FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex]:not([tabindex="-1"])';

// Removing a chip unmounts its focused button, so focus moves to the chip now in its place, else
// the previous chip, else the first control after the chip list. That control is looked up after the re-render, so
// a picker that takes the last chip's place gets focus, not the control that followed the list before. When onRemove
// focuses a control itself (Clear linked memory focuses the link search), or the button never took focus (the keyword
// field keeps it), focus stays there. A list that isn't chips
// marks its rows with the same two attributes, and can name the control that takes focus after its last row.
export function removeAndKeepFocus(
  event: MouseEvent<HTMLButtonElement>,
  onRemove: () => void,
  afterLast?: HTMLElement | null,
) {
  const button = event.currentTarget;
  const list = button.closest("[data-ltm-pill]")?.parentElement;
  if (!list) return onRemove();
  const index = [...list.querySelectorAll("[data-ltm-pill-remove]")].indexOf(button);
  // A live range keeps the place just after the list, even when the list unmounts with its last chip.
  const afterList = document.createRange();
  afterList.setStartAfter(list);
  onRemove();
  requestAnimationFrame(() => {
    const focused = document.activeElement;
    if (
      focused !== button &&
      focused !== document.body &&
      focused instanceof HTMLElement &&
      focused.getClientRects().length > 0
    )
      return;
    const remaining = list.isConnected ? [...list.querySelectorAll<HTMLElement>("[data-ltm-pill-remove]")] : [];
    const target =
      remaining[Math.min(index, remaining.length - 1)] ??
      afterLast ??
      [...document.querySelectorAll<HTMLElement>(REMOVABLE_FOCUSABLE)].find(
        (element) => afterList.comparePoint(element, 0) === 1 && element.getClientRects().length > 0,
      );
    target?.focus({ preventScroll: true });
  });
}

/** A chip with a remove button, for values the person can take away (places, subjects, keywords, links, filters). */
export function RemovableChip({
  children,
  label,
  removeLabel: removeLabelOverride,
  disabled,
  onRemove,
  ...props
}: Omit<HTMLAttributes<HTMLSpanElement>, "onClick" | "className"> & {
  children: ReactNode;
  /** Names the chip in the default "Remove {name}" button label. */
  label?: string;
  /** Replaces the whole remove-button label ("Clear memory filter"). */
  removeLabel?: string;
  /** Keeps the button reachable and named but inert, with the reason given by the caller (aria-disabled). */
  disabled?: boolean;
  onRemove: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const removeLabel =
    removeLabelOverride ??
    localizeUi("ui.longTermMemory.pill.removeValue1", {
      value1: label ?? String(children),
    });
  return (
    <span
      {...props}
      data-ltm-pill
      className="inline-flex max-w-full items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-2 text-xs text-[var(--foreground)]"
      // The chip keeps the room its remove button reaches into, so stacked chips' 44px targets never overlap.
      style={{ marginBlock: "0.375rem", ...props.style }}
    >
      <span className="truncate">{children}</span>
      <button
        type="button"
        data-ltm-pill-remove
        onClick={(event) => {
          if (!disabled) removeAndKeepFocus(event, onRemove);
        }}
        aria-disabled={disabled || undefined}
        aria-label={removeLabel}
        title={removeLabel}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded leading-none hover:bg-[var(--accent)]${disabled ? " opacity-50" : ""}`}
        // The 44px target reaches past the chip's edges instead of making the chip 44px tall.
        style={{ marginBlock: "-0.375rem" }}
      >
        <X aria-hidden="true" size="0.75rem" />
      </button>
    </span>
  );
}

export function InfoPopover({
  label,
  content,
  wide = false,
  compact = false,
}: {
  label: string;
  content: ReactNode;
  wide?: boolean;
  compact?: boolean;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const closeRef = useRef<(restoreFocus?: boolean) => void>(() => undefined);

  const clearCloseTimer = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const close = (restoreFocus = false) => {
    clearCloseTimer();
    setOpen(false);
    setPinned(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };
  closeRef.current = close;
  const show = () => {
    clearCloseTimer();
    if (activePopover?.id !== id) activePopover?.close();
    activePopover = { id, close: closeRef.current };
    setOpen(true);
  };
  const scheduleClose = () => {
    if (pinned) return;
    clearCloseTimer();
    closeTimer.current = window.setTimeout(close, 120);
  };

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const trigger = triggerRef.current?.getBoundingClientRect();
      if (!trigger) return;
      const width = panelRef.current?.offsetWidth ?? (wide ? 416 : 288);
      const height = panelRef.current?.offsetHeight ?? 160;
      const gap = 8;
      const left = Math.min(Math.max(8, trigger.left), Math.max(8, window.innerWidth - width - 8));
      const below = trigger.bottom + gap;
      const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, trigger.top - gap - height);
      setPosition({ top, left });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [compact, open, wide]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) closeRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [id, open]);

  useEffect(() => {
    if (open) activePopover = { id, close: closeRef.current };
    return () => {
      clearCloseTimer();
      if (activePopover?.id === id) activePopover = null;
    };
  }, [id, open, pinned]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={localizeUi("ui.longTermMemory.infopopover.aboutValue1", {
          value1: label,
        })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-describedby={open && !pinned ? `${id}-panel` : undefined}
        data-ltm-info={label}
        className={`${compact ? "h-7 w-7 " : ""}inline-flex shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]`}
        style={
          compact
            ? { position: "relative", height: "1.75rem", width: "1.75rem", flexShrink: 0 }
            : { height: controlHeight, width: controlHeight, flexShrink: 0 }
        }
        onMouseEnter={show}
        onMouseLeave={scheduleClose}
        onFocus={show}
        onBlur={(event) => {
          if (!panelRef.current?.contains(event.relatedTarget as Node)) scheduleClose();
        }}
        onClick={() => {
          if (pinned) close();
          else {
            show();
            setPinned(true);
          }
        }}
      >
        <Info aria-hidden="true" size="0.875rem" />
        {/* The compact glyph keeps its 1.75rem box; this layer widens the touch target to 2.75rem. */}
        {compact ? <span aria-hidden="true" style={{ position: "absolute", inset: "-0.5rem" }} /> : null}
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              id={`${id}-panel`}
              role={pinned ? "dialog" : "tooltip"}
              aria-modal={pinned ? false : undefined}
              aria-label={pinned ? label : undefined}
              data-ltm-info-panel={label}
              style={{
                top: position.top,
                left: position.left,
                // ponytail: an unpinned panel never takes a click meant for the control under it, so hover content cannot be hovered, scrolled or selected; click the trigger to pin it.
                pointerEvents: pinned ? undefined : "none",
                maxHeight: "min(20rem, calc(100vh - 1rem))",
                width: wide ? "min(26rem, calc(100vw - 1rem))" : "min(18rem, calc(100vw - 1rem))",
              }}
              className="mari-editor-panel fixed z-[100] overflow-auto p-3 text-xs leading-5 text-[var(--marinara-editor-text)] shadow-lg"
              onMouseEnter={clearCloseTimer}
              onMouseLeave={scheduleClose}
            >
              {content}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled = false,
  busy = false,
  help,
  hint,
  unit,
  compact = false,
  placeholder,
  integer = false,
  liveCommit = false,
}: {
  label: string;
  /** `null` is a value not yet known: the field stays empty (showing `placeholder`) instead of an invented number. */
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  /** A save is in flight: stay focusable (aria-disabled, read-only) instead of dropping focus like `disabled`. */
  busy?: boolean;
  help?: ReactNode;
  /** Muted lines under the input, read with it (`aria-describedby`); use instead of `help` when the text is short. */
  hint?: ReactNode;
  /** A short suffix beside the input, such as "tokens". */
  unit?: string;
  compact?: boolean;
  placeholder?: string;
  /** Whole numbers only: a typed decimal is rounded after the clamp, before it is shown or reported. */
  integer?: boolean;
  /**
   * Report a valid in-range number while it is typed, not only on blur or Enter, so a form that tracks unsaved changes
   * sees it at once. An empty, out-of-range or non-whole draft waits for the commit, which keeps its revert and clamp.
   */
  liveCommit?: boolean;
}) {
  const id = useId();
  const valueText = value === null ? "" : String(value);
  const [text, setText] = useState(valueText);
  const committedText = useRef(valueText);
  // The value when editing began: a live-committed draft that is then emptied or escaped goes back to it, not to a prefix.
  const editStart = useRef(valueText);
  const restoreEditStart = () => {
    const start = editStart.current;
    if (!liveCommit || !start.trim() || start === committedText.current) return false;
    setText(start);
    committedText.current = start;
    onChange(Number(start));
    return true;
  };
  const commit = () => {
    if (!text.trim()) {
      if (!restoreEditStart()) setText(committedText.current);
      return;
    }
    const next = Number(text);
    if (!Number.isFinite(next)) {
      setText(valueText);
      return;
    }
    const clamped = Math.max(min, Math.min(max, integer ? Math.round(next) : next));
    setText(String(clamped));
    if (String(clamped) === committedText.current) return;
    committedText.current = String(clamped);
    onChange(clamped);
  };
  const typeLive = (draft: string) => {
    setText(draft);
    if (!liveCommit || !draft.trim()) return;
    const next = Number(draft);
    if (!Number.isFinite(next) || next < min || next > max || (integer && !Number.isInteger(next))) return;
    if (String(next) === committedText.current) return;
    committedText.current = String(next);
    onChange(next);
  };
  // Before paint: Undo focuses the field on the next frame, and focusing it takes the text as the edit's start.
  useLayoutEffect(() => {
    // A live-committed draft already reads as typed; only a value that came from elsewhere replaces the text.
    const external = committedText.current !== valueText;
    committedText.current = valueText;
    if (external) setText(valueText);
  }, [valueText]);
  const input = (
    <input
      id={id}
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      data-ltm-control="number"
      className={`${compact ? compactInputClass : inputClass}${unit ? " min-w-0" : ""}${busy ? " opacity-50" : ""}`}
      style={{ ...(compact ? compactInputStyle : null), width: compact ? "min(100%, 8rem)" : "min(100%, 9rem)" }}
      type="number"
      value={text}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      disabled={disabled}
      aria-disabled={busy || undefined}
      readOnly={busy}
      onChange={(event) => typeLive(event.target.value)}
      onFocus={() => {
        editStart.current = committedText.current;
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          if (!restoreEditStart()) setText(valueText);
        }
      }}
    />
  );
  return (
    <div className={`space-y-1 font-semibold ${compact ? "text-[0.625rem]" : "text-xs"}`}>
      <span className="flex items-center gap-1 text-[var(--foreground)]">
        <span id={`${id}-label`}>{label}</span>
        {help ? <InfoPopover label={label} content={help} compact={compact} /> : null}
      </span>
      {unit ? (
        <div className="flex items-center gap-2">
          {input}
          <span aria-hidden="true" data-ltm-unit className="shrink-0 font-normal text-[var(--muted-foreground)]">
            {unit}
          </span>
        </div>
      ) : (
        input
      )}
      {hint ? (
        <div
          id={`${id}-hint`}
          data-ltm-field-hint
          className="space-y-0.5 text-[0.6875rem] font-normal text-[var(--muted-foreground)]"
        >
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** A dial for a value people tune by feel (a weight, a threshold): the label row reads the value out, and optional ends say which way is which. */
export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  help,
  hint,
  ends,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  help?: ReactNode;
  /** One muted line under the label, read with the track; use instead of `help` when the text is short. */
  hint?: string;
  /** What the low and high ends mean, shown under the track and read with it. */
  ends?: [low: string, high: string];
  disabled?: boolean;
}) {
  const id = useId();
  // Two decimals unless the value needs a third (preset weights such as 0.105).
  const readout = value.toFixed(Math.round(value * 1000) % 10 ? 3 : 2);
  return (
    <div className="space-y-1 text-xs font-semibold">
      <span className="flex items-center gap-1 text-[var(--foreground)]">
        <span id={`${id}-label`}>{label}</span>
        {help ? <InfoPopover label={label} content={help} /> : null}
        <output
          htmlFor={id}
          data-ltm-slider-readout
          className="ml-auto tabular-nums font-normal text-[var(--muted-foreground)]"
        >
          {readout}
        </output>
      </span>
      <input
        id={id}
        type="range"
        data-ltm-control="slider"
        aria-labelledby={`${id}-label`}
        aria-describedby={
          [hint ? `${id}-hint` : null, ends ? `${id}-ends` : null].filter(Boolean).join(" ") || undefined
        }
        aria-valuetext={readout}
        className="block min-h-11 w-full cursor-pointer accent-[var(--primary)]"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint ? (
        <div
          id={`${id}-hint`}
          data-ltm-field-hint
          className="text-[0.6875rem] font-normal text-[var(--muted-foreground)]"
        >
          {hint}
        </div>
      ) : null}
      {ends ? (
        <div
          id={`${id}-ends`}
          data-ltm-slider-ends
          className="flex justify-between gap-2 text-[0.625rem] font-normal text-[var(--muted-foreground)]"
        >
          <span>{ends[0]}</span>
          <span className="text-right">{ends[1]}</span>
        </div>
      ) : null}
    </div>
  );
}

export function StatusSurface({
  children,
  tone = "neutral",
  busy = false,
  compact = false,
  className = "",
  style,
  ...props
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
  busy?: boolean;
  compact?: boolean;
  className?: string;
} & HTMLAttributes<HTMLDivElement>) {
  const toneClass = {
    neutral: "text-[var(--marinara-editor-muted)]",
    success: "",
    warning: "text-[var(--marinara-editor-text)]",
    danger: "text-[var(--destructive)]",
  }[tone];
  // No Engine defines a warning color, so a warning says so with an icon and the strong editor border. Tone
  // borders are inline because the Engine's unlayered .mari-editor-panel border outranks utility classes.
  const warning = tone === "warning";
  const borderColor = warning
    ? "var(--marinara-editor-border-strong)"
    : tone === "danger"
      ? "color-mix(in oklab, var(--destructive) 35%, transparent)"
      : undefined;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      aria-live="polite"
      data-ltm-status={tone}
      className={`${compact ? `rounded-md border ${borderColor ? "" : "border-[var(--border)]"} bg-[var(--background)]/75 px-2 py-1.5 text-[0.625rem]` : "mari-editor-panel mari-editor-panel--soft px-3 py-2 text-xs"} flex items-center gap-2 ${toneClass} ${className}`}
      style={{
        ...(borderColor ? { borderColor } : null),
        // Accent text on the accent-tinted surface is below 4.5:1 in the light theme, so success text uses a
        // package-local token (accent mixed toward the editor text) set in LongTermMemoryDetail's style block.
        ...(tone === "success" ? { color: "var(--ltm-success, var(--marinara-editor-text))" } : null),
        ...(compact ? null : { minHeight: controlHeight }),
        ...style,
      }}
      {...props}
    >
      {busy ? <Spinner /> : null}
      {warning ? (
        <TriangleAlert
          aria-hidden="true"
          size={compact ? "0.75rem" : "1rem"}
          className="shrink-0"
          data-ltm-status-icon
        />
      ) : null}
      {tone === "success" ? (
        <Check aria-hidden="true" size={compact ? "0.75rem" : "1rem"} className="shrink-0" data-ltm-status-icon />
      ) : null}
      {children}
    </div>
  );
}

/** The one "working" mark, at the size of a button's icon. It says nothing to assistive technology, so the label beside it carries the state. */
export function Spinner(props: ComponentProps<typeof HostSpinner>) {
  return <HostSpinner size="sm" {...props} />;
}

/** Nothing here yet: one muted line. Not a live region; a result line is `StatusSurface`. */
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="px-3 py-3 text-xs text-[var(--muted-foreground)]">{children}</p>;
}

/** The one way to try a failed load or action again. `busy` shows the spinner and holds the button while it runs. */
export function RetryButton({
  busy = false,
  children,
  onClick,
  ...props
}: { busy?: boolean; children?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <Button {...props} {...lockedActionProps(busy)} onClick={busy ? undefined : onClick}>
      {busy ? <Spinner /> : <RefreshCw aria-hidden="true" size="0.875rem" />}
      {children ?? localizeUi("ui.longTermMemory.activityview.retry")}
    </Button>
  );
}

/** The one "Filters" button beside a list's search. It counts the choices that narrow the list; its tooltip names them. */
export const FiltersButton = forwardRef<
  HTMLButtonElement,
  { open: boolean; active: readonly string[] } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">
>(function FiltersButton({ open, active, ...props }, ref) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <Button
      {...props}
      ref={ref}
      className="shrink-0"
      style={pressedButtonStyle(open || active.length > 0)}
      title={active.join(" · ") || undefined}
      aria-expanded={open}
    >
      <ListFilter aria-hidden="true" size="1rem" className="shrink-0" />
      {localizeUi("ui.longTermMemory.memoryvault.refine")}
      {active.length ? (
        <span data-ltm-filter-count>
          {localizeUi("ui.longTermMemory.memoryvault.refineCount", { count: active.length })}
        </span>
      ) : null}
    </Button>
  );
});

/** The one button that reveals the rest of a list; `busy` shows the spinner while the rest loads. */
export function ShowMore({
  busy = false,
  children,
  ...props
}: { busy?: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button {...props}>
      {busy ? <Spinner /> : null}
      {children}
    </Button>
  );
}

export const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * The one dialog every confirmation, unsaved-changes prompt and page dialog sits in: the Engine's own, so on a phone it
 * slides up from the bottom. It exists only while it is open; Escape, the close button and a press outside call
 * `onCancel`, and closing returns focus to the control that was focused when it opened.
 */
export function ModalDialog({
  title,
  descriptionId,
  initialFocus,
  onCancel,
  closeLocked = false,
  children,
  panelClassName = "max-w-md",
  ...data
}: {
  title: string;
  descriptionId?: string;
  /** Selector of the control that takes focus on open. */
  initialFocus: string;
  onCancel: () => void;
  /** Work is running: the dialog can't be closed until it ends. */
  closeLocked?: boolean;
  children: ReactNode;
  /** Width of the panel; prompts keep the default. */
  panelClassName?: string;
} & Record<`data-${string}`, string | boolean | undefined>) {
  const contentRef = useRef<HTMLDivElement>(null);
  // The Engine's dialog looks for its opener after `initialFocus` took the focus, so it is told which control that was.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const openerRef = useRef(opener);
  useEffect(() => {
    const content = contentRef.current;
    if (descriptionId) content?.closest('[role="dialog"]')?.setAttribute("aria-describedby", descriptionId);
    // preventScroll: a long dialog opens at its title, not scrolled down to a focused footer button.
    content?.querySelector<HTMLElement>(initialFocus)?.focus({ preventScroll: true });
  }, [descriptionId, initialFocus]);
  // The Engine's dialog only gives focus back once it has fully opened. Escape can close it before that.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body))
          opener.focus({ preventScroll: true });
      });
    },
    [opener],
  );
  return (
    <Modal
      open
      title={title}
      onClose={onCancel}
      closeDisabled={closeLocked}
      width={panelClassName}
      restoreFocusRef={openerRef}
    >
      {/* relative: sr-only captions and labels would otherwise escape the scrolling box and make it scroll too far. */}
      <div ref={contentRef} data-ltm-modal {...data} className="relative space-y-3">
        {children}
      </div>
    </Modal>
  );
}

const LAST_MODE_NOTE_MS = 6000;

/**
 * The one chat-type group: a checkbox per mode. At `minSelected` (default 1) the last checked box cannot be
 * cleared; trying to shows a one-line note at the group for a few seconds, or until the choice changes. `dataPrefix` keeps a surface's own data attributes
 * (`data-<prefix>-modes-fieldset`, `-modes`, `-mode-label`, `-mode-checkbox`).
 */
export function ModeCheckboxes<Mode extends string>({
  modes,
  selected,
  onChange,
  labelFor,
  legend,
  help,
  error,
  minSelected = 1,
  disabled = false,
  describedBy,
  dataPrefix,
  className = "space-y-2 border-b border-[var(--border)] pb-4",
  legendClassName = "text-sm font-semibold",
  textClassName = "text-sm",
  fieldsetProps,
}: {
  modes: readonly Mode[];
  selected: readonly Mode[];
  onChange: (modes: Mode[]) => void;
  labelFor: (mode: Mode) => string;
  legend: string;
  help?: string;
  error?: string;
  minSelected?: number;
  disabled?: boolean;
  describedBy?: string;
  dataPrefix?: string;
  className?: string;
  legendClassName?: string;
  textClassName?: string;
  fieldsetProps?: Record<string, string | boolean | undefined>;
}) {
  const { t: localizeUi } = useLtmTranslation();
  // A new object per refused try, so another try starts the time again.
  const [refused, setRefused] = useState<object | null>(null);
  useEffect(() => {
    if (!refused) return;
    const timer = window.setTimeout(() => setRefused(null), LAST_MODE_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [refused]);
  const atMinimum = minSelected > 0 && selected.length <= minSelected;
  const showNote = refused !== null && atMinimum;
  const prefixed = (name: string, value: string | true = true) =>
    dataPrefix ? { [`data-${dataPrefix}-${name}`]: value } : {};
  return (
    <fieldset className={className} {...fieldsetProps} {...prefixed("modes-fieldset")}>
      <legend className={legendClassName}>{legend}</legend>
      {help ? <p className="text-xs text-[var(--muted-foreground)]">{help}</p> : null}
      <div className="flex flex-wrap gap-x-3 gap-y-1" {...prefixed("modes")}>
        {modes.map((mode) => {
          const checked = selected.includes(mode);
          const isLast = checked && atMinimum;
          return (
            <label
              key={mode}
              className={`flex min-h-11 items-center gap-2 font-medium ${textClassName}`}
              {...prefixed("mode-label", mode)}
            >
              <Checkbox
                className={`shrink-0${disabled ? " opacity-50" : ""}`}
                checked={checked}
                aria-disabled={disabled || isLast || undefined}
                aria-describedby={disabled ? describedBy : undefined}
                {...prefixed("mode-checkbox", mode)}
                onChange={() => {
                  if (disabled) return;
                  if (isLast) {
                    setRefused({});
                    return;
                  }
                  setRefused(null);
                  onChange(checked ? selected.filter((value) => value !== mode) : [...selected, mode]);
                }}
              />
              <span>{labelFor(mode)}</span>
            </label>
          );
        })}
      </div>
      {/* Always mounted, so the note is announced when it appears. */}
      <p role="status" className={showNote ? "text-xs text-[var(--muted-foreground)]" : "sr-only"}>
        {showNote ? (
          <span data-ltm-last-mode-note>{localizeUi("ui.longTermMemory.memoryvault.lastModeRequired")}</span>
        ) : null}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-[var(--destructive)]">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onResult,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onResult: (confirmed: boolean) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const id = useId();
  return (
    <ModalDialog
      title={title}
      descriptionId={`${id}-description`}
      // A destructive prompt opens on Cancel so a stray Enter cannot confirm it.
      initialFocus={destructive ? "[data-ltm-confirm-cancel]" : "[data-ltm-confirm-ok]"}
      onCancel={() => onResult(false)}
      data-ltm-confirm-dialog
    >
      <p id={`${id}-description`} className="whitespace-pre-line text-sm text-[var(--muted-foreground)]">
        {message}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button data-ltm-confirm-cancel onClick={() => onResult(false)}>
          {cancelLabel ?? localizeUi("ui.longTermMemory.memoryvault.cancel")}
        </Button>
        <Button data-ltm-confirm-ok destructive={destructive} primary={!destructive} onClick={() => onResult(true)}>
          {confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}

/**
 * Asks before a destructive or hard-to-undo action. The host's `confirmAction` is used when it has one;
 * otherwise the package's own `ConfirmDialog` stands in for the browser's own confirm prompt.
 */
export async function confirm(
  props: Pick<CapabilityProps, "confirmAction" | "localization">,
  title: string,
  message: string,
  confirmLabel: string,
  destructive = false,
  cancelLabel?: string,
) {
  if (props.confirmAction)
    return props.confirmAction({
      title,
      message,
      confirmLabel,
      ...(cancelLabel ? { cancelLabel } : {}),
      tone: destructive ? "destructive" : "default",
    });
  return new Promise<boolean>((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const finish = (confirmed: boolean) => {
      resolve(confirmed);
      queueMicrotask(() => {
        root.unmount();
        host.remove();
      });
    };
    root.render(
      <LtmLocalizationProvider localization={props.localization}>
        <ConfirmDialog
          title={title}
          message={message}
          confirmLabel={confirmLabel}
          cancelLabel={cancelLabel}
          destructive={destructive}
          onResult={finish}
        />
      </LtmLocalizationProvider>,
    );
  });
}

/**
 * Save, discard or stay: the one prompt for leaving a screen with unsaved edits. Render it only while the
 * question is open. While `busy` (a save is running) the buttons stay focusable but do nothing, and Esc waits.
 */
export function UnsavedChangesDialog({
  description,
  stayLabel,
  busy = false,
  saveFailedText,
  onDecision,
}: {
  description: string;
  /** Each caller keeps its own wording for staying ("Keep editing", "Stay"). */
  stayLabel?: string;
  busy?: boolean;
  saveFailedText?: string | null;
  onDecision: (decision: "save" | "discard" | "stay") => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const id = useId();
  const decide = (decision: "save" | "discard" | "stay") => {
    if (!busy) onDecision(decision);
  };
  const locked = lockedActionProps(busy);
  return (
    <ModalDialog
      title={localizeUi("ui.longTermMemory.memoryvault.unsavedNavigationTitle")}
      descriptionId={`${id}-description`}
      initialFocus="[data-ltm-unsaved-stay]"
      onCancel={() => decide("stay")}
      closeLocked={busy}
      data-ltm-unsaved-dialog
    >
      <p id={`${id}-description`} className="text-sm text-[var(--muted-foreground)]">
        {description}
      </p>
      {saveFailedText ? (
        <StatusSurface tone="danger" data-ltm-unsaved-save-failed>
          {saveFailedText}
        </StatusSurface>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button {...locked} data-ltm-unsaved-stay onClick={() => decide("stay")}>
          {stayLabel ?? localizeUi("ui.longTermMemory.memoryvault.keepEditing")}
        </Button>
        <Button {...locked} destructive onClick={() => decide("discard")}>
          {localizeUi("ui.longTermMemory.memoryvault.discardAndContinue")}
        </Button>
        <Button {...locked} primary onClick={() => decide("save")}>
          {localizeUi("ui.longTermMemory.memoryvault.saveAndContinue")}
        </Button>
      </div>
    </ModalDialog>
  );
}
