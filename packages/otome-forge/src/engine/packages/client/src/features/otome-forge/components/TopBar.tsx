// ──────────────────────────────────────────────
// Otome Forge: the top bar. Back, when the screen has one; inside a run, the Home chip (0.21.0: a house in the colour of
// the love interest on Home, with their name) and the Starlight counter; on Home, the guide's question mark (#2592,
// components/HomeGuide.tsx); always fullscreen; the settings gear everywhere but Settings. When a pressed button leaves
// with its screen, OtomeForgeView moves focus to the new screen's heading. `data-of-guide` names what the guide shows.
// ──────────────────────────────────────────────
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, CircleQuestionMark, House, Settings, Sparkle } from "lucide-react";
import { useOtomeProps } from "../props";
import { FullscreenButton } from "./Stage";

export interface TopBarLoveInterest {
  name: string;
  /** Their accent colour (sampled from their portrait from M1 on): the house is drawn in it. */
  accent?: string | null;
}

export interface TopBarRun {
  /** The love interest on Home; null before one is chosen. */
  li: TopBarLoveInterest | null;
  /** The wallet; null before a run has one. */
  starlight: number | null;
}

interface TopBarProps {
  run?: TopBarRun | null;
  /** The screen's way back, when it has one. */
  onBack?: () => void;
  onHome?: () => void;
  /** Omitted on the settings screen itself. */
  onSettings?: () => void;
  /** #2592: opens Home's guide; given only on Home. */
  onHelp?: () => void;
}

function LoveInterestChip({ li, onHome }: { li: TopBarLoveInterest | null; onHome?: () => void }) {
  const { t } = useTranslation();
  const label = li ? t("ui.otomeForge.common.homeWith", { name: li.name }) : t("ui.otomeForge.common.screenHome");
  const avatarStyle = li?.accent ? ({ "--of-li-accent": li.accent } as CSSProperties) : undefined;
  return (
    <button
      type="button"
      className="of-chip of-glass"
      aria-label={label}
      title={label}
      onClick={onHome}
      data-of-guide="home"
    >
      {/* A house, so the chip reads as the way Home; in the colour of whoever is there. */}
      <span
        className={li ? "of-avatar of-avatar--home" : "of-avatar of-avatar--empty"}
        style={avatarStyle}
        aria-hidden="true"
      >
        <House size={17} strokeWidth={2} />
      </span>
      <span className={li ? "of-chip-name" : "of-chip-name of-chip-name--empty"} aria-hidden="true">
        {li ? li.name : t("ui.otomeForge.common.noLoveInterest")}
      </span>
    </button>
  );
}

function StarlightCounter({ amount }: { amount: number | null }) {
  const { t } = useTranslation();
  const { locale } = useOtomeProps().localization;
  const label = t("ui.otomeForge.common.starlight");
  return (
    <div className="of-starlight of-glass" title={label} data-of-guide="starlight">
      <Sparkle size={15} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
      {amount === null ? (
        <>
          <span className="of-visually-hidden">{t("ui.otomeForge.common.starlightNone")}</span>
          <span aria-hidden="true">—</span>
        </>
      ) : (
        <>
          <span className="of-visually-hidden">{label}</span>
          <span>{new Intl.NumberFormat(locale).format(amount)}</span>
        </>
      )}
    </div>
  );
}

export function TopBar({ run, onBack, onHome, onSettings, onHelp }: TopBarProps) {
  const { t } = useTranslation();
  const backLabel = t("ui.otomeForge.common.back");
  const settingsLabel = t("ui.otomeForge.common.screenSettings");
  const helpLabel = t("ui.otomeForge.homeGuide.open");
  return (
    <header className="of-topbar">
      {onBack ? (
        <button
          type="button"
          className="of-icon-button of-glass"
          aria-label={backLabel}
          title={backLabel}
          onClick={onBack}
        >
          <ChevronLeft className="of-back-icon" size={20} strokeWidth={2.1} aria-hidden="true" />
        </button>
      ) : null}
      {run ? <LoveInterestChip li={run.li} onHome={onHome} /> : null}
      <div className="of-topbar-spacer" />
      {run ? <StarlightCounter amount={run.starlight} /> : null}
      {onHelp ? (
        <button
          type="button"
          className="of-icon-button of-glass"
          aria-label={helpLabel}
          title={helpLabel}
          onClick={onHelp}
          data-of-guide="guide"
        >
          <CircleQuestionMark size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>
      ) : null}
      <FullscreenButton />
      {onSettings ? (
        <button
          type="button"
          className="of-icon-button of-glass"
          aria-label={settingsLabel}
          title={settingsLabel}
          onClick={onSettings}
          data-of-guide="settings"
        >
          <Settings size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>
      ) : null}
    </header>
  );
}
