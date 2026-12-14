// The Engine's anchored layer (`__MARINARA_HOST__.components.Popover`, capability API 1.836): it flips when there is
// no room, stays inside the window, and closes on Escape, an outside press and back, topmost layer first. On an older
// Engine it is a plain panel below or above the anchor that closes on Escape and an outside press, so a package can
// use it without raising its capability API.
import { useContext, useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { marinaraHost } from "../../lib/marinara-host-bridge";
import { ModalPortalContext } from "./Modal";

export interface DismissOptions {
  /** Close on a press outside the layer. Off for layers that stay while you work elsewhere (a pinned window). */
  outsideClick?: boolean;
  /** Close on Escape when this is the topmost layer in its window. */
  escape?: boolean;
  /** Close on the hardware / gesture back button. */
  back?: boolean;
  /** The control that opened the layer. A press on it does not close the layer from outside: it toggles it. */
  openerRef?: RefObject<Element | null>;
  /** The opener belongs to the layer, so a press on it is not outside. */
  openerInside?: boolean;
  /** The press outside that closes the layer goes no further, so it never also opens the row under it. */
  swallowOutsideClick?: boolean;
}

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The element the popover sits next to. Also its opener, unless `dismiss.openerRef` names another. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Sits above or below this element instead, still lined up with the anchor's edge. */
  verticalAnchorRef?: RefObject<HTMLElement | null>;
  /** Focused once the popover shows, like `autoFocus`, which can't work here: the popover is hidden until placed. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
  /** Preferred side. "right" falls back to below or above when there is no room. Default "bottom". */
  side?: "top" | "bottom" | "right";
  /** Picks the side as if the panel were this tall, so a panel that a search shortens stays on its side. */
  sideHeight?: number;
  /** Edge of the anchor the popover lines up with. Default "start". */
  align?: "start" | "center" | "end";
  /** Space between anchor and popover, in px. Default 6. */
  gap?: number;
  /** At least as wide as the anchor. */
  matchAnchorWidth?: boolean;
  className?: string;
  /** Classes for a box inside the panel that scrolls in its place; put padding here, not on the panel. */
  scrollClassName?: string;
  style?: CSSProperties;
  role?: "menu" | "dialog" | "listbox";
  "aria-label"?: string;
  /** Data attributes for the panel, such as a test hook. */
  panelAttributes?: Record<`data-${string}`, string | boolean | undefined>;
  /** Overrides for the dismissal, such as `{ outsideClick: false }`. */
  dismiss?: DismissOptions;
  /** Stacking level; default 10001, above a dialog. */
  zIndex?: number;
}

// Gap kept between the panel and the window's edge, as the Engine's Popover keeps.
const WINDOW_PADDING = 8;

/**
 * The older Engine's layer. `verticalAnchorRef`, `initialFocusRef`, `sideHeight`, `scrollClassName` and `back` do
 * nothing here, and "right" opens below.
 * ponytail: placed from the anchor's box when it renders, so it does not follow a scroll, flip or stay inside the
 * window, and Escape closes every open one; the Engine's Popover (capability API 1.836) does all of that.
 */
function PlainPopover({
  open,
  onClose,
  anchorRef,
  children,
  side = "bottom",
  align = "start",
  gap = 6,
  matchAnchorWidth = false,
  className,
  style,
  role,
  "aria-label": ariaLabel,
  panelAttributes,
  dismiss,
  zIndex = 10001,
}: PopoverProps) {
  // Inside a package dialog this is its layer, which carries the package's scoped styles.
  const portalContainer = useContext(ModalPortalContext);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const view = anchorRef.current?.ownerDocument.defaultView;
    if (!open || !view) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || dismiss?.escape === false) return;
      event.stopPropagation();
      onClose();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const opener = (dismiss?.openerRef ?? anchorRef).current;
      if (dismiss?.outsideClick === false || panelRef.current?.contains(target) || opener?.contains(target)) return;
      onClose();
    };
    view.addEventListener("keydown", onKeyDown, true);
    view.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      view.removeEventListener("keydown", onKeyDown, true);
      view.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onClose, anchorRef, dismiss]);

  const anchor = anchorRef.current;
  const view = anchor?.ownerDocument.defaultView;
  if (!open || !anchor || !view) return null;
  const box = anchor.getBoundingClientRect();
  const above = side === "top";
  const placement: CSSProperties = {
    ...(above ? { bottom: view.innerHeight - box.top + gap } : { top: box.bottom + gap }),
    ...(align === "end"
      ? { right: view.innerWidth - box.right }
      : align === "center"
        ? { left: box.left + box.width / 2, transform: "translateX(-50%)" }
        : { left: box.left }),
  };
  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      {...panelAttributes}
      data-component="Popover"
      className={className}
      style={{
        ...style,
        ...placement,
        position: "fixed",
        // A package dialog's layer passes presses through; its panels take them back.
        pointerEvents: "auto",
        zIndex,
        overflowY: "auto",
        maxHeight: Math.max(0, (above ? box.top : view.innerHeight - box.bottom) - gap - WINDOW_PADDING),
        minWidth: matchAnchorWidth ? box.width : style?.minWidth,
      }}
    >
      {children}
    </div>,
    portalContainer ?? anchor.ownerDocument.body,
  );
}

export const Popover =
  (marinaraHost()?.components?.Popover as ((props: PopoverProps) => ReactNode) | undefined) ?? PlainPopover;
