import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { Ellipsis, type LucideIcon } from "lucide-react";
import { Popover } from "../../components/ui/Popover";
import { IconButton, lockedActionProps } from "./shared-controls";

const CloseMenu = createContext<() => void>(() => undefined);
const MENU_ACTIONS = "button, a[href]";

type DataProps = HTMLAttributes<HTMLElement> & { [key: `data-${string}`]: string | boolean | undefined };

/**
 * The panel a button opens, in the Engine's own menu look. The Engine draws it above the page, on the side of the
 * button that has room, and closes it on Escape, a press elsewhere or back. It is no longer beside its button in the
 * page, so the keyboard is moved into it, and tabbing out of either end carries on from the button.
 */
export function MenuPanel({
  onClose,
  anchorRef,
  width,
  children,
  ...group
}: {
  onClose: () => void;
  /** The button that opened it. */
  anchorRef: RefObject<HTMLElement | null>;
  width: string;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement> & { [key: `data-${string}`]: string | boolean | undefined }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const firstAction = {
    get current() {
      return panelRef.current?.querySelector<HTMLElement>(MENU_ACTIONS) ?? null;
    },
  };
  // The newer Engine's Popover hands the focus back to the button; the older Engine's plain panel does not.
  useEffect(() => {
    const anchor = anchorRef.current;
    return () => {
      const active = document.activeElement;
      if (anchor?.isConnected && (!active || active === document.body)) anchor.focus({ preventScroll: true });
    };
  }, [anchorRef]);
  return (
    <Popover
      open
      onClose={onClose}
      anchorRef={anchorRef}
      initialFocusRef={firstAction}
      align="end"
      gap={8}
      className="p-1 text-[var(--foreground)]"
      style={{ width, maxWidth: "calc(100vw - 1rem)" }}
    >
      <div
        ref={panelRef}
        role="group"
        {...group}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const actions = [...event.currentTarget.querySelectorAll<HTMLElement>(MENU_ACTIONS)];
          if (document.activeElement !== actions.at(event.shiftKey ? 0 : -1)) return;
          // Back to the button; forward, the browser's own Tab then moves on from it.
          if (event.shiftKey) event.preventDefault();
          anchorRef.current?.focus();
          onClose();
        }}
      >
        {children}
      </div>
    </Popover>
  );
}

/** A "⋯" button that opens a short list of the less common actions. The focus moves into it when it opens. */
export function ActionMenu({
  label,
  menuId,
  toggleProps,
  menuProps,
  children,
}: {
  label: string;
  menuId?: string;
  toggleProps?: DataProps;
  menuProps?: DataProps;
  children: ReactNode;
}) {
  const ownId = useId();
  const id = menuId ?? ownId;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        ref={toggleRef}
        icon={Ellipsis}
        label={label}
        iconSize="1rem"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((current) => !current)}
        {...toggleProps}
      />
      {open ? (
        <MenuPanel
          anchorRef={toggleRef}
          onClose={() => setOpen(false)}
          width="max-content"
          id={id}
          aria-label={label}
          // As wide as its longest line, up to a readable measure.
          style={{ maxWidth: "22rem" }}
          {...menuProps}
        >
          <CloseMenu.Provider
            value={() => {
              // The chosen action may open a dialog, which hands focus back to whatever had it: the button, not
              // the list item that is about to go.
              toggleRef.current?.focus();
              setOpen(false);
            }}
          >
            {children}
          </CloseMenu.Provider>
        </MenuPanel>
      ) : null}
    </>
  );
}

/** A named part of an `ActionMenu`, for a list long enough to need one. */
export function ActionMenuGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="pb-1">
      <p id={id} className="px-3 pb-1 pt-2 text-xs font-medium text-[var(--muted-foreground)]">
        {label}
      </p>
      {children}
    </div>
  );
}

/** One action: its name, and one line saying what it does when the name alone does not. */
export function ActionMenuItem({
  icon: Icon,
  label,
  description,
  destructive = false,
  locked = false,
  onSelect,
  ...props
}: {
  icon: LucideIcon;
  label: string;
  description?: string;
  destructive?: boolean;
  /** A running save or task holds the vault: the action stays readable and ignores the click. */
  locked?: boolean;
  onSelect: () => void;
} & { [key: `data-${string}`]: string | boolean | undefined }) {
  const close = useContext(CloseMenu);
  const hintId = useId();
  return (
    <button
      type="button"
      aria-label={label}
      aria-describedby={description ? hintId : undefined}
      className={`flex min-h-11 w-full items-start gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${destructive ? "text-[var(--destructive)]" : ""} ${locked ? "opacity-50" : ""}`}
      onClick={() => {
        if (locked) return;
        close();
        onSelect();
      }}
      {...lockedActionProps(locked)}
      {...props}
    >
      <Icon aria-hidden="true" size="1rem" className="shrink-0" style={{ marginTop: "0.125rem" }} />
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {description ? (
          <span id={hintId} className="block text-xs leading-5 text-[var(--muted-foreground)]">
            {description}
          </span>
        ) : null}
      </span>
    </button>
  );
}
