// ──────────────────────────────────────────────
// Otome Forge: Wish's tabs. Memories · Dates (#2303) · {name}'s Wardrobe · My Wardrobe · Echoes · Shop (#2128:
// ShopPanel.tsx, where Starlight buys gifts and figurines). The love interest's wardrobe is named after the one it
// features this fortnight (whoever they are), never "his". #2584: "Welcome, {name}" comes first, only while a love
// interest who arrived mid-story has a live welcome banner or is still owed one. TabList is the tab row itself, which
// the Album shares: arrow keys move between the tabs and select them, Home and End jump to the ends, as Settings' do.
// ──────────────────────────────────────────────
import { useRef, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { BookHeart, History, PartyPopper, Shirt, Sparkles, Store, Wine, type LucideIcon } from "lucide-react";
import type { BannerKind } from "../../shared/wish";

interface TabListProps<T extends string> {
  /** Prefix for the tab and panel ids: tab `${id}-${tab}-tab` controls panel `${id}-${tab}-panel`. */
  id: string;
  tabs: readonly T[];
  tab: T;
  onChange: (tab: T) => void;
  label: string;
  labelOf: (tab: T) => string;
  iconOf: (tab: T) => LucideIcon;
  /** Tabs with something new, marked with a dot (and said to screen readers). */
  fresh?: ReadonlySet<T>;
  /** What the dot says to screen readers (Wish's "New this fortnight" by default), for every tab or for each. */
  freshLabel?: string | ((tab: T) => string);
  className?: string;
}

export function TabList<T extends string>({
  id,
  tabs,
  tab,
  onChange,
  label,
  labelOf,
  iconOf,
  fresh,
  freshLabel,
  className,
}: TabListProps<T>) {
  const { t } = useTranslation();
  const refs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  const onKeyDown = (event: KeyboardEvent) => {
    const index = tabs.indexOf(tab);
    const rtl = (event.currentTarget as HTMLElement).closest("[dir]")?.getAttribute("dir") === "rtl";
    const next =
      event.key === (rtl ? "ArrowLeft" : "ArrowRight")
        ? tabs[(index + 1) % tabs.length]
        : event.key === (rtl ? "ArrowRight" : "ArrowLeft")
          ? tabs[(index - 1 + tabs.length) % tabs.length]
          : event.key === "Home"
            ? tabs[0]
            : event.key === "End"
              ? tabs[tabs.length - 1]
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    onChange(next);
    refs.current[next]?.focus();
  };

  return (
    <div
      className={className ? `of-tabs of-glass ${className}` : "of-tabs of-glass"}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {tabs.map((name) => {
        const Icon = iconOf(name);
        const selected = name === tab;
        return (
          <button
            key={name}
            ref={(element) => {
              refs.current[name] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-${name}-tab`}
            className="of-tab"
            aria-selected={selected}
            aria-controls={`${id}-${name}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(name)}
          >
            <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
            <span>{labelOf(name)}</span>
            {fresh?.has(name) ? (
              <span className="of-tab-dot">
                <span className="of-visually-hidden">
                  {(typeof freshLabel === "function" ? freshLabel(name) : freshLabel) ?? t("ui.otomeForge.wish.tabNew")}
                </span>
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type WishTab = BannerKind | "echoes" | "shop";
/** The tabs that are always there. */
export const WISH_TABS: readonly WishTab[] = ["memories", "dates", "his-wardrobe", "my-wardrobe", "echoes", "shop"];
/** #2584: with a newcomer's welcome banner, live or still to be written, its tab comes first. */
const WELCOME_TABS: readonly WishTab[] = ["welcome", ...WISH_TABS];

const TAB_ICONS: Record<WishTab, LucideIcon> = {
  welcome: PartyPopper,
  memories: BookHeart,
  "his-wardrobe": Shirt,
  "my-wardrobe": Sparkles,
  dates: Wine,
  echoes: History,
  shop: Store,
};

/** A tab's name, and an Echo's kind. `name`: the love interest a wardrobe or a welcome banner features, when known. */
export function tabLabel(t: ReturnType<typeof useTranslation>["t"], tab: WishTab, name: string | null): string {
  return tab === "welcome"
    ? name
      ? t("ui.otomeForge.wish.tabWelcomeNamed", { name })
      : t("ui.otomeForge.wish.tabWelcome")
    : tab === "memories"
      ? t("ui.otomeForge.wish.tabMemories")
      : tab === "his-wardrobe"
        ? name
          ? t("ui.otomeForge.wish.tabTheirWardrobeNamed", { name })
          : t("ui.otomeForge.wish.tabTheirWardrobe")
        : tab === "my-wardrobe"
          ? t("ui.otomeForge.wish.tabMyWardrobe")
          : tab === "dates"
            ? t("ui.otomeForge.wish.tabDates")
            : tab === "shop"
              ? t("ui.otomeForge.wish.tabShop")
              : t("ui.otomeForge.wish.tabEchoes");
}

interface BannerTabsProps {
  id: string;
  tab: WishTab;
  onChange: (tab: WishTab) => void;
  /** The love interest the current wardrobe banner features, for its tab's name; null before it exists. */
  wardrobeName: string | null;
  /**
   * #2584: the welcome tab, named after the newcomer its banner is for (`name` null while the cast view has not got
   * them); null without a welcome banner, live or still to be written, when the row has no such tab.
   */
  welcome: { name: string | null } | null;
  /** Kinds whose banner (this fortnight's, or the newcomer's welcome banner) is still to be written. */
  fresh?: ReadonlySet<WishTab>;
}

export function BannerTabs({ id, tab, onChange, wardrobeName, welcome, fresh }: BannerTabsProps) {
  const { t } = useTranslation();
  return (
    <TabList
      id={id}
      tabs={welcome ? WELCOME_TABS : WISH_TABS}
      tab={tab}
      onChange={onChange}
      label={t("ui.otomeForge.wish.tabsLabel")}
      labelOf={(name) => tabLabel(t, name, name === "welcome" ? (welcome?.name ?? null) : wardrobeName)}
      iconOf={(name) => TAB_ICONS[name]}
      fresh={fresh}
      // #2584: the welcome banner is no fortnight's.
      freshLabel={(name) => t(name === "welcome" ? "ui.otomeForge.wish.tabWelcomeNew" : "ui.otomeForge.wish.tabNew")}
      className="of-banner-tabs"
    />
  );
}
