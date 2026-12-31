import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Tabs } from "../../components/ui/Tabs";

export type LtmWorkspacePane = "navigator" | "workbench" | "inspector";

const compactBreakpointRem = 48;
/** From this width a destination has room for a third column beside its workbench. */
export const ltmWideBreakpointRem = 72;

/** The list column the Vault and Sources both put beside their preview from 48rem. It grows on a wide screen. */
export const ltmListColumn = "minmax(17rem, clamp(20rem, 23%, 28rem))";

/**
 * From 48rem a list scrolls inside its own box instead of growing the page, so a long list never pushes the page far
 * down. The Vault's memory list and Sources' result list both take this rule, so their heights cannot drift apart:
 * the vh line covers browsers without dvh, and the 10rem floor stops a very short window collapsing the list.
 */
export const ltmBoundedListCss = (container: string, selector: string) => `
        @container ${container} (min-width: ${compactBreakpointRem}rem) {
          ${selector} {
            max-height: calc(100vh - 12rem);
            max-height: max(10rem, calc(100dvh - 12rem));
            overflow-y: auto;
          }
        }`;

/**
 * The look of a titled box on every page: an edge and a title band mixed from the text colour. The plain
 * border is too faint to show where one part stops and the next starts, and inside the chat chrome the secondary
 * background is the panel's own. A `data-ltm-box` also draws a thin line between its direct children.
 * `[data-ltm-surface]` is there for its weight: the editor frame recolours every `border-[var(--border)]` below it.
 */
export const ltmBoxCss = `
        [data-ltm-surface] [data-ltm-section-box],
        [data-ltm-surface] [data-ltm-info-box],
        [data-ltm-surface] [data-ltm-box] {
          border-color: color-mix(in srgb, var(--foreground) 24%, transparent);
        }
        [data-ltm-surface] [data-ltm-band] {
          min-height: var(--ltm-control, 2.75rem);
          background: color-mix(in srgb, var(--foreground) 7%, transparent);
          font-size: 0.8125rem;
          line-height: 1.4;
        }
        [data-ltm-box] > * + * {
          border-top: 1px solid var(--border);
        }
        [data-ltm-box] > [data-ltm-band] {
          border-radius: inherit;
          border-bottom-left-radius: 0;
          border-bottom-right-radius: 0;
        }`;

/** A mouse and no touch screen, a laptop's included: the one case where a control may go under the 2.75rem touch target. */
export const ltmMouseOnlyQuery = "(hover: hover) and (pointer: fine) and (not (any-pointer: coarse))";
/** Where controls take their small sizes: a wide window with only a mouse. */
export const ltmMouseOnlyWideQuery = `(min-width: ${compactBreakpointRem}rem) and ${ltmMouseOnlyQuery}`;

/**
 * One height for every button, field and tab row: `--ltm-control`. It is the 2.75rem touch target, or the Engine's own
 * 2.25rem in a wide window with a mouse. The fallbacks keep the touch target where `ltmControlCss` isn't on the page,
 * as in the chat drawer. The Engine's joined tabs are never lower than their own 2.5rem; a snug row gives each name only
 * the width it needs, so the row fits beside a page's title. The Engine's editor frames every input, and its search box
 * has a frame of its own, so the input inside goes without.
 */
export const ltmFieldCss = `
        .ltm-search,
        input.ltm-field,
        select.ltm-field,
        button.ltm-field {
          min-height: var(--ltm-control, 2.75rem);
        }
        .ltm-joined,
        .ltm-joined > button {
          min-height: max(2.5rem, var(--ltm-control, 2.75rem));
        }
        .ltm-joined--snug {
          grid-template-columns: none !important;
          grid-auto-columns: minmax(0, auto);
          grid-auto-flow: column;
        }
        .ltm-search input {
          border: 0 !important;
          border-radius: 0 !important;
          background: transparent !important;
          box-shadow: none !important;
        }`;
export const ltmControlCss = `
        :root {
          --ltm-control: 2.75rem;
        }
        @media ${ltmMouseOnlyWideQuery} {
          :root {
            --ltm-control: 2.25rem;
          }
        }${ltmFieldCss}`;

// With a mouse, a row's action icons wait until the row is pointed at, focused or chosen, so a long list reads as
// titles. They only fade, so they keep their place, their tab stop and their click. Touch has no hover, so they stay
// wherever there is a touch screen, a laptop's included: a tap must never land on a button nobody can see.
export const ltmRowRevealCss = `
        @media ${ltmMouseOnlyQuery} {
          [data-ltm-row-reveal]:not(:hover):not(:focus-within):not([data-ltm-row-selected]) [data-ltm-row-hover-actions] {
            opacity: 0;
          }
        }
        @media ${ltmMouseOnlyQuery} and (prefers-reduced-motion: no-preference) {
          [data-ltm-row-hover-actions] {
            transition: opacity 120ms ease-out;
          }
        }`;

type WorkspaceSlot = {
  label: string;
  content: ReactNode;
  disabled?: boolean;
};

type LtmWorkspaceBaseProps = {
  activeMobilePane: LtmWorkspacePane;
  onMobilePaneChange: (pane: LtmWorkspacePane) => void;
  switcherLabel: string;
  workbench: WorkspaceSlot;
  className?: string;
};

type LtmWorkspaceProps = LtmWorkspaceBaseProps &
  ({ navigator?: WorkspaceSlot; inspector?: never } | { navigator: WorkspaceSlot; inspector?: WorkspaceSlot });

/** An element's own width in rem, kept current as it resizes or the user changes the text size: 0 until it is drawn. */
export function useWidthRem(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  const [rootFontSize, setRootFontSize] = useState(
    () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
  );
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    const rootObserver = new MutationObserver(() =>
      setRootFontSize(Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16),
    );
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return () => {
      observer.disconnect();
      rootObserver.disconnect();
    };
  }, [ref]);
  return width / rootFontSize;
}

export function LtmWorkspace({
  activeMobilePane,
  onMobilePaneChange,
  switcherLabel,
  navigator,
  workbench,
  inspector,
  className = "",
}: LtmWorkspaceProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const widthRem = useWidthRem(containerRef);
  const panes = [
    ...(navigator ? (["navigator"] as const) : []),
    "workbench" as const,
    ...(inspector ? (["inspector"] as const) : []),
  ];
  const slots = { navigator, workbench, inspector };
  const tabPanes =
    widthRem < compactBreakpointRem
      ? panes
      : inspector && widthRem < ltmWideBreakpointRem
        ? panes.filter((pane) => pane !== "navigator")
        : [];
  const availablePanes = tabPanes.filter((pane) => !slots[pane]?.disabled);
  const nextAvailablePane = availablePanes.includes(activeMobilePane) ? undefined : availablePanes[0];
  const effectiveActivePane = nextAvailablePane ?? activeMobilePane;

  useEffect(() => {
    if (tabPanes.length && nextAvailablePane) onMobilePaneChange(nextAvailablePane);
  }, [nextAvailablePane, onMobilePaneChange, tabPanes.length]);

  return (
    <div
      ref={containerRef}
      data-ltm-workspace-container
      className={`min-h-0 min-w-0 ${className}`}
      style={{ containerName: "ltm-workspace", containerType: "inline-size" }}
    >
      <style>{`
        [data-ltm-workspace] {
          display: grid;
          gap: 1rem;
        }
        [data-ltm-workspace] [data-ltm-workspace-pane] {
          display: none;
          min-width: 0;
          min-height: 0;
        }
        [data-ltm-workspace] [data-ltm-workspace-pane][data-active="true"] {
          display: block;
        }
        [data-ltm-workspace] [data-ltm-control="icon-button"].mari-editor-action--primary {
          height: 2.75rem;
          min-height: 2.75rem;
          width: 2.75rem;
          min-width: 2.75rem;
        }
        [data-ltm-workspace] [data-ltm-row-actions="inline"] {
          display: none;
        }
        @container ltm-workspace (min-width: ${compactBreakpointRem}rem) {
          [data-ltm-workspace] [data-ltm-workspace-pane] {
            min-height: 0;
            overflow: visible;
          }
          [data-ltm-workspace] [data-ltm-row-actions="inline"] {
            display: flex;
          }
          [data-ltm-workspace] [data-ltm-row-actions="menu"] {
            display: none;
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="false"][data-ltm-workspace-navigator="true"] {
            grid-template-columns: ${ltmListColumn} minmax(0, 1fr);
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="false"] [data-ltm-workspace-pane] {
            display: block !important;
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="false"] [data-ltm-workspace-switcher] {
            display: none;
          }
        }
        @container ltm-workspace (min-width: ${compactBreakpointRem}rem) and (max-width: ${ltmWideBreakpointRem - 0.01}rem) {
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] {
            grid-template-columns: ${ltmListColumn} minmax(0, 1fr);
            grid-template-rows: auto minmax(0, 1fr);
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] [data-ltm-workspace-switcher] {
            grid-column: 2;
            grid-row: 1;
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] [data-ltm-workspace-pane="navigator"] {
            display: block !important;
            grid-column: 1;
            grid-row: 1 / 3;
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] [data-ltm-workspace-pane]:not([data-ltm-workspace-pane="navigator"])[data-active="true"] {
            display: block !important;
            grid-column: 2;
            grid-row: 2;
          }
        }
        @container ltm-workspace (min-width: ${ltmWideBreakpointRem}rem) {
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] {
            grid-template-columns: ${ltmListColumn} minmax(0, 1fr) minmax(16rem, 22rem);
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] [data-ltm-workspace-pane] {
            display: block !important;
          }
          [data-ltm-workspace][data-ltm-workspace-inspector="true"] [data-ltm-workspace-switcher] {
            display: none;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-ltm-workspace] *,
          [data-ltm-workspace] *::before,
          [data-ltm-workspace] *::after {
            scroll-behavior: auto !important;
            transition-duration: 0.01ms !important;
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
          }
        }
      `}</style>
      <div
        data-ltm-workspace
        data-ltm-workspace-inspector={inspector ? "true" : "false"}
        data-ltm-workspace-navigator={navigator ? "true" : "false"}
      >
        {availablePanes.length ? (
          <div data-ltm-workspace-switcher>
            <Tabs<LtmWorkspacePane>
              label={switcherLabel}
              idPrefix={id}
              value={effectiveActivePane}
              onChange={onMobilePaneChange}
              className="ltm-joined"
              items={availablePanes.map((pane) => ({
                id: pane,
                label: slots[pane]!.label,
                buttonProps: { "data-ltm-workspace-pane-tab": pane },
              }))}
            />
          </div>
        ) : null}
        {panes.map((pane) => {
          const slot = slots[pane];
          if (!slot) return null;
          const tabbed = availablePanes.includes(pane);
          return (
            <section
              key={pane}
              id={`${id}-panel-${pane}`}
              role={tabbed ? "tabpanel" : undefined}
              aria-labelledby={tabbed ? `${id}-tab-${pane}` : undefined}
              tabIndex={pane === "workbench" ? -1 : undefined}
              data-ltm-workspace-pane={pane}
              data-active={effectiveActivePane === pane}
              className={effectiveActivePane === pane ? "block" : "hidden"}
            >
              {slot.content}
            </section>
          );
        })}
      </div>
    </div>
  );
}
