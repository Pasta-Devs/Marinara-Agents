// ──────────────────────────────────────────────
// Otome Forge: the dock. Story · Dates · Wish (raised) · Wardrobe · Album. 0.21.0: the Wardrobe and the Album carry a
// dot while they hold an item won from Wish that has not been looked at (RunView `unseen`), said to screen readers too.
// 0.51.0: a story begun on 0.51.0 or later starts with Wish and Games locked (RunView `locked`): each is greyed out
// under a small lock, still takes focus, and says what to finish first instead of opening: as its title and
// description, and in a note above the dock that goes after a few seconds, on Escape, or with another item.
// #2592: each item carries `data-of-guide="dock-<screen>"`, by which Home's guide (HomeGuide.tsx) shows it.
// ──────────────────────────────────────────────
import { Fragment, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { SCREEN_ICONS } from "../screens/screen-icons";
import { DOCK_SCREENS, SCREEN_NAME_KEYS, type DockScreen, type ScreenId } from "../screens/screens";
import type { RunView } from "../shared/api-types";
import type { UnseenCounts } from "../shared/wish";

interface DockProps {
  active: ScreenId;
  onSelect: (screen: DockScreen) => void;
  /** How many unseen items the Wardrobe and the Album hold (absent from an older server). */
  unseen?: UnseenCounts;
  /** #2459: the story has ended: Games and Wish, where only playing happens, leave the menu. */
  ended?: boolean;
  /** 0.51.0: what the story keeps locked for now (absent: nothing, as in every story begun before 0.51.0). */
  locked?: RunView["locked"];
}

/** #2459: the screens an ended story no longer offers. */
const PLAY_ONLY = new Set<DockScreen>(["dates", "wish"]);

/** 0.51.0: how long the note of what to finish first stays above the dock. */
const LOCK_NOTE_MS = 5000;

export function Dock({ active, onSelect, unseen, ended = false, locked }: DockProps) {
  const { t } = useTranslation();
  const id = useId();
  // What to finish first, for each item the story keeps locked ("dates" is the screen shown as Games).
  const lockKeys: Partial<Record<DockScreen, string>> = {
    ...(locked?.wish ? { wish: "ui.otomeForge.common.lockedWish" } : {}),
    ...(locked?.games ? { dates: "ui.otomeForge.common.lockedGames" } : {}),
  };
  // The locked item whose note shows: a new object on each activation, so pressing it again starts its time again.
  const [noted, setNoted] = useState<{ screen: DockScreen } | null>(null);
  const noteKey = noted ? lockKeys[noted.screen] : undefined;
  useEffect(() => {
    if (!noted) return;
    const hide = () => setNoted(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    const timer = window.setTimeout(hide, LOCK_NOTE_MS);
    document.addEventListener("keydown", escape);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", escape);
    };
  }, [noted]);

  return (
    <nav className="of-dock of-glass of-glass--strong" aria-label={t("ui.otomeForge.common.dockLabel")}>
      {/* There before its text, so a screen reader hears the note as it arrives (styles.ts `.of-live:empty`). */}
      {locked?.wish || locked?.games ? (
        <p className="of-dock-note of-live" role="status">
          {noteKey ? t(noteKey) : null}
        </p>
      ) : null}
      {DOCK_SCREENS.filter((screen) => !ended || !PLAY_ONLY.has(screen)).map((screen) => {
        const Icon = SCREEN_ICONS[screen];
        const current = active === screen ? "page" : undefined;
        const label = <span className="of-dock-label">{t(SCREEN_NAME_KEYS[screen])}</span>;
        const lockKey = lockKeys[screen];
        const lockId = `${id}-${screen}`;
        // aria-disabled, not disabled: a locked item keeps its focus and its reason reaches a screen reader.
        const lockProps = lockKey ? { "aria-disabled": true, "aria-describedby": lockId, title: t(lockKey) } : {};
        const select = () => {
          setNoted(lockKey ? { screen } : null);
          if (!lockKey) onSelect(screen);
        };
        const lock = lockKey ? (
          <span className="of-dock-lock" aria-hidden="true">
            <Lock size={10} strokeWidth={2.6} />
          </span>
        ) : null;
        return (
          <Fragment key={screen}>
            {screen === "wish" ? (
              <button
                type="button"
                className="of-dock-item of-dock-wish"
                aria-current={current}
                {...lockProps}
                onClick={select}
                data-of-guide={`dock-${screen}`}
              >
                <span className="of-wish" aria-hidden="true">
                  <span className="of-wish-halo" />
                  <span className="of-wish-orb">
                    <Icon size={27} strokeWidth={1.8} />
                  </span>
                </span>
                {lock}
                {label}
              </button>
            ) : (
              <button
                type="button"
                className="of-dock-item"
                aria-current={current}
                {...lockProps}
                onClick={select}
                data-of-guide={`dock-${screen}`}
              >
                <span className="of-dock-icon" aria-hidden="true">
                  <Icon size={21} strokeWidth={1.8} />
                </span>
                {lock}
                {label}
                {(screen === "wardrobe" || screen === "album") && unseen?.[screen] ? (
                  <span className="of-tab-dot of-dock-dot">
                    <span className="of-visually-hidden">
                      {t("ui.otomeForge.common.newItems", { count: unseen[screen] })}
                    </span>
                  </span>
                ) : null}
              </button>
            )}
            {/* Beside the button, not in it: inside, it would be read as part of the button's name. Hidden, so a screen
                reader hears it only as the button's description, never as a text item of its own in the menu. */}
            {lockKey ? (
              <span id={lockId} hidden>
                {t(lockKey)}
              </span>
            ) : null}
          </Fragment>
        );
      })}
    </nav>
  );
}
