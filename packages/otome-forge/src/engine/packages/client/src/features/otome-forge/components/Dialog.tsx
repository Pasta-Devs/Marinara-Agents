// ──────────────────────────────────────────────
// Otome Forge: a modal dialog over the stage. It traps focus, closes on Escape, makes the stage behind it inert, and
// gives focus back to whatever had it when it closes.
// ──────────────────────────────────────────────
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useStageLayer } from "./Stage";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  title: ReactNode;
  children: ReactNode;
  /** Escape and the backdrop call it; omit it for a dialog that must be answered. */
  onClose?: () => void;
  /** The action row, under the body. */
  actions: ReactNode;
  /** Where focus starts; the first field or button otherwise. */
  initialFocus?: RefObject<HTMLElement | null>;
  wide?: boolean;
  /** The id of what a screen reader reads with the title as the dialog opens (its aria-describedby). */
  describedBy?: string;
}

/** What Tab stops at in the panel. A named radio group is one stop: its checked radio, or each radio while none is. */
function tabStops(panel: HTMLElement): HTMLElement[] {
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.getClientRects().length > 0);
  const radio = (item: HTMLElement): item is HTMLInputElement =>
    item instanceof HTMLInputElement && item.type === "radio";
  return items.filter(
    (item) =>
      !radio(item) ||
      item.checked ||
      !item.name ||
      !items.some((other) => radio(other) && other.name === item.name && other.checked),
  );
}

/**
 * Keeps Tab and Shift+Tab going round the panel's stops, for a dialog and for Home's guide (HomeGuide.tsx) alike.
 * Shift+Tab goes round to the last stop from the first one, and from wherever focus waits before it: the panel as it
 * opens, or (#2587) a part of the body that took focus as its own button left.
 */
export function trapTab(event: KeyboardEvent, panel: HTMLElement) {
  if (event.key !== "Tab") return;
  const items = tabStops(panel);
  if (items.length === 0) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  const atStart = !items.some(
    (item) => !!active && !!(item.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
  if (event.shiftKey && atStart) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

export function Dialog({ title, children, onClose, actions, initialFocus, wide, describedBy }: DialogProps) {
  const stage = useStageLayer();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!stage) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stage.body.inert = true;
    const panel = panelRef.current;
    const first = initialFocus?.current ?? (panel ? tabStops(panel)[0] : undefined) ?? panel;
    first?.focus({ preventScroll: true });
    return () => {
      stage.body.inert = false;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
    // Once per open dialog: where focus starts is read when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  if (!stage) return null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && onClose) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (panelRef.current) trapTab(event, panelRef.current);
  };

  return createPortal(
    <div
      className="of-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        className={wide ? "of-dialog of-dialog--wide of-glass of-glass--strong" : "of-dialog of-glass of-glass--strong"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="of-dialog-title">
          {title}
        </h2>
        <div className="of-dialog-body">{children}</div>
        <div className="of-dialog-actions">{actions}</div>
      </div>
    </div>,
    stage.layer,
  );
}
