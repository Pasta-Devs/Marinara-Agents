// ──────────────────────────────────────────────
// Otome Forge: Games, the dock's screen with id "dates" (titled Dates before #2429, which left that name to the dates
// won in Wish). Pick who to spend time with, then one of the seven activities: Read {{name}}, Read Me (#1945),
// Tarot night (#2151), the Photo Shoot (#2087: only with an image connection, and it pays nothing), (0.35.0) Kitty Cards,
// (0.65.0) Pinball and the Claw Machine (last since 0.36.7, the maintainer's call), each with what it pays and what it
// costs; today's capped rewards; and the plush shelf. Play is never limited, only the day's rewards are (plan M5, design: Mini-games).
// #2303: Date Night is gone; dates are won on Wish's Dates banner and planned from Album → Dates.
// ──────────────────────────────────────────────
// GET /runs/:run/play → PlayView (S/routes/claw.ts). Each activity is a screen of its own that OtomeForgeView opens
// with ActivityScreenProps; one that has not arrived yet in this build shows its card without a Play button, and so
// does the Photo Shoot without an image connection ("Needs an image connection"). #2156: while his grievance with her
// stands every activity with him shows "{name} needs space" instead (the server refuses them too).
import { useEffect, useId, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarHeart,
  Camera,
  Cat,
  CircleDot,
  Eye,
  Feather,
  Heart,
  HeartCrack,
  Image as ImageIcon,
  MoonStar,
  NotebookPen,
  RotateCcw,
  Sparkles,
  Star,
  type LucideIcon,
} from "lucide-react";
import { useOtomeApi } from "../../api";
import { Avatar } from "../../components/Avatar";
import { PlushShelf, withPlush } from "../../components/PlushShelf";
import { imagesOn } from "../../hooks/use-items";
import { runPath } from "../../hooks/use-reader";
import { accentOf } from "../../lib/accent";
import type { RunLiView, RunView } from "../../shared/api-types";
import { PLUSH_SERIES, liPlushId, type PlayView } from "../../shared/claw";
import { AFFECTION_EARNINGS, STARLIGHT_EARNINGS } from "../../shared/economy";
import { PINBALL_SCORE_BONUS_MAX, PINBALL_SCORE_STEP } from "../../shared/pinball";

/** The Games list, top to bottom. The Claw Machine always stays last: a new game goes above it. */
export const DATE_ACTIVITIES = ["read-him", "read-me", "tarot", "photo-shoot", "kitty", "pinball", "claw"] as const;
export type DateActivity = (typeof DATE_ACTIVITIES)[number];

/** What OtomeForgeView gives each activity's screen: the run, the love interest it is played with, and the way back. */
export interface ActivityScreenProps {
  runKey: string;
  view: RunView;
  li: RunLiView;
  onExit: () => void;
}

export const playQueryKey = (runKey: string) => ["otome-forge", "play", runKey] as const;

const KITTEN_POLL_MS = 3_000;

/**
 * GET /runs/:run/play: today's capped earnings, the shelf, and how each love interest plays. `kittens` (Kitty Cards,
 * 0.35.0): read again every few seconds while a painted kitten may still land by itself (`kittensPending`).
 */
export function usePlay(runKey: string, { kittens = false, table = false } = {}) {
  const otome = useOtomeApi();
  return useQuery({
    queryKey: playQueryKey(runKey),
    queryFn: () => otome.get<PlayView>(`${runPath(runKey)}/play`),
    // Kitty Cards' pictures, or Pinball's table while it paints (a paint started before this screen opened included).
    refetchInterval: (query) =>
      (kittens && query.state.data?.kittensPending) || (table && query.state.data?.pinball?.table?.state === "pending")
        ? KITTEN_POLL_MS
        : false,
  });
}

interface ActivityCopy {
  Icon: LucideIcon;
  title: string;
  text: string;
  cost: string;
  /** The cost with an image connection, when it differs (Tarot night paints the cards it draws). */
  costImages?: string;
  CostIcon: LucideIcon;
}

// Literal keys, so the locale validator sees each one.
const ACTIVITY_COPY: Record<DateActivity, ActivityCopy> = {
  "read-him": {
    Icon: Eye,
    title: "ui.otomeForge.dates.readTitle",
    text: "ui.otomeForge.dates.readText",
    cost: "ui.otomeForge.dates.readCost",
    CostIcon: Feather,
  },
  "read-me": {
    Icon: NotebookPen,
    title: "ui.otomeForge.dates.readMeTitle",
    text: "ui.otomeForge.dates.readMeText",
    cost: "ui.otomeForge.dates.readMeCost",
    CostIcon: Feather,
  },
  tarot: {
    Icon: MoonStar,
    title: "ui.otomeForge.dates.tarotTitle",
    text: "ui.otomeForge.dates.tarotText",
    cost: "ui.otomeForge.dates.tarotCost",
    costImages: "ui.otomeForge.dates.tarotCostImages",
    CostIcon: Feather,
  },
  "photo-shoot": {
    Icon: Camera,
    title: "ui.otomeForge.dates.photoTitle",
    text: "ui.otomeForge.dates.photoText",
    cost: "ui.otomeForge.dates.photoCost",
    CostIcon: ImageIcon,
  },
  claw: {
    Icon: Heart,
    title: "ui.otomeForge.dates.clawTitle",
    text: "ui.otomeForge.dates.clawText",
    cost: "ui.otomeForge.dates.clawCost",
    CostIcon: Sparkles,
  },
  kitty: {
    Icon: Cat,
    title: "ui.otomeForge.kitty.hubTitle",
    text: "ui.otomeForge.kitty.hubText",
    cost: "ui.otomeForge.kitty.cost",
    CostIcon: Sparkles,
  },
  pinball: {
    Icon: CircleDot,
    title: "ui.otomeForge.pinball.hubTitle",
    text: "ui.otomeForge.pinball.hubText",
    cost: "ui.otomeForge.pinball.cost",
    CostIcon: Sparkles,
  },
};

/** What each activity pays (SH/economy.ts), within the day's caps. */
const REWARDS: Record<DateActivity, { key: string; values: Record<string, number> }> = {
  "read-him": {
    key: "ui.otomeForge.dates.rewardFlat",
    values: { starlight: STARLIGHT_EARNINGS.readHim, affection: AFFECTION_EARNINGS.readHim },
  },
  // A set's pay, and more affection for each guess spot on or close.
  "read-me": {
    key: "ui.otomeForge.dates.rewardReadMe",
    values: {
      starlight: STARLIGHT_EARNINGS.readMe,
      affection: AFFECTION_EARNINGS.readMe,
      right: AFFECTION_EARNINGS.readMeRight,
      close: AFFECTION_EARNINGS.readMeClose,
    },
  },
  tarot: {
    key: "ui.otomeForge.dates.rewardFlat",
    values: { starlight: STARLIGHT_EARNINGS.tarot, affection: AFFECTION_EARNINGS.tarot },
  },
  // No Starlight and no affection: the photo is all it gives.
  "photo-shoot": { key: "ui.otomeForge.dates.photoReward", values: {} },
  claw: {
    key: "ui.otomeForge.dates.rewardClaw",
    values: {
      starlight: STARLIGHT_EARNINGS.clawRound,
      plush: STARLIGHT_EARNINGS.clawPlush,
      affection: AFFECTION_EARNINGS.clawRound,
    },
  },
  kitty: {
    key: "ui.otomeForge.kitty.reward",
    values: {
      starlight: STARLIGHT_EARNINGS.kittyGame,
      win: STARLIGHT_EARNINGS.kittyWin,
      affection: AFFECTION_EARNINGS.kittyGame,
    },
  },
  // 0.65.0: more Starlight the higher she scores.
  pinball: {
    key: "ui.otomeForge.pinball.reward",
    values: {
      starlight: STARLIGHT_EARNINGS.pinballGame,
      step: STARLIGHT_EARNINGS.pinballScore,
      points: PINBALL_SCORE_STEP,
      max: PINBALL_SCORE_BONUS_MAX,
      affection: AFFECTION_EARNINGS.pinballGame,
    },
  },
};

interface DatesHubProps {
  runKey: string;
  view: RunView;
  /** The love interest picked here (kept by OtomeForgeView, so a game's Back returns to the same one). */
  li: string | null;
  onPickLi: (li: string) => void;
  /** The activities this build can open. */
  available: ReadonlySet<DateActivity>;
  onPlay: (activity: DateActivity, li: string) => void;
}

/** One of today's capped rewards, as a bar; Cook together shows the same two at home (#2542). */
export function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const shown = Math.min(value, max);
  return (
    <div className="of-meter">
      <div className="of-meter-head">
        <span>{label}</span>
        <span className="of-meter-value">
          {shown} / {max}
        </span>
      </div>
      <div
        className="of-meter-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={shown}
      >
        <span style={{ inlineSize: `${max ? (shown / max) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

export function DatesHub({ runKey, view, li, onPickLi, available, onPlay }: DatesHubProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const play = usePlay(runKey);
  const shelfId = useId();
  const partner = view.lis.find((item) => item.id === li) ?? view.lis[0] ?? null;

  // A love interest the run no longer has, or none picked yet: the first of the cast.
  useEffect(() => {
    if (partner && partner.id !== li) onPickLi(partner.id);
  }, [li, onPickLi, partner]);

  const data = play.data ?? null;
  // #2156: his grievance with her stands: every date with him waits.
  const held = !!(partner && data?.lis[partner.id]?.held);
  const plush = data?.plush ?? {};
  const slots = [...PLUSH_SERIES, ...view.lis.map((item) => liPlushId(item.id))];
  const owned = slots.filter((prize) => (plush[prize] ?? 0) > 0).length;

  return (
    <div className="of-page of-dates">
      <div className="of-page-head">
        <div className="of-emblem of-glass" aria-hidden="true">
          <CalendarHeart size={30} strokeWidth={1.6} />
        </div>
        <h1 className="of-title" tabIndex={-1}>
          {t("ui.otomeForge.common.screenDates")}
        </h1>
        <p className="of-hand">{t("ui.otomeForge.dates.note")}</p>
      </div>

      {view.lis.length === 0 ? (
        <p className="of-empty">{t("ui.otomeForge.dates.noCast")}</p>
      ) : (
        <div role="radiogroup" className="of-section of-glass of-partners" aria-labelledby={`${shelfId}-pick`}>
          <h2 id={`${shelfId}-pick`} className="of-section-title">
            {t("ui.otomeForge.dates.pickTitle")}
          </h2>
          <div className="of-partner-list">
            {view.lis.map((item) => {
              const accent = accentOf(item);
              const checked = item.id === partner?.id;
              return (
                <label
                  key={item.id}
                  className="of-partner"
                  data-checked={checked}
                  style={{ "--of-li-accent": accent } as CSSProperties}
                >
                  <input
                    type="radio"
                    className="of-visually-hidden"
                    name={`of-dates-partner-${runKey}`}
                    value={item.id}
                    checked={checked}
                    onChange={() => onPickLi(item.id)}
                  />
                  <Avatar name={item.name} url={item.portrait} accent={accent} size={46} />
                  <span className="of-partner-name">{item.name}</span>
                  <span className="of-partner-level">
                    <Heart size={10} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                    {t("ui.otomeForge.story.level", { level: item.level })}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {partner ? (
        <>
          <section className="of-section of-glass" aria-labelledby={`${shelfId}-today`}>
            <h2 id={`${shelfId}-today`} className="of-section-title">
              {t("ui.otomeForge.dates.todayTitle")}
            </h2>
            {data ? (
              <>
                <Meter
                  label={t("ui.otomeForge.dates.todayStarlight")}
                  value={data.starlight.earned}
                  max={data.starlight.cap}
                />
                <Meter
                  label={t("ui.otomeForge.dates.todayAffection", { name: partner.name })}
                  value={data.affection.earned[partner.id] ?? 0}
                  max={data.affection.cap}
                />
                <p className="of-hint">{t("ui.otomeForge.dates.todayNote")}</p>
              </>
            ) : play.isError ? (
              <div className="of-inline-actions" role="alert">
                <p className="of-hint">{otome.errorMessage(play.error, "ui.otomeForge.dates.loadFailed")}</p>
                <button
                  type="button"
                  className="of-button of-button--quiet of-glass of-button--small"
                  onClick={() => void play.refetch()}
                >
                  <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                  {t("ui.otomeForge.common.retry")}
                </button>
              </div>
            ) : (
              <p className="of-hint" role="status">
                {t("ui.otomeForge.common.loading")}
              </p>
            )}
          </section>

          {held ? (
            <p className="of-notice">
              <HeartCrack size={15} strokeWidth={2} aria-hidden="true" />
              <span>{t("ui.otomeForge.dates.heldNote", { name: partner.name })}</span>
            </p>
          ) : null}
          <ul className="of-activities" aria-label={t("ui.otomeForge.dates.activitiesLabel", { name: partner.name })}>
            {DATE_ACTIVITIES.map((activity) => {
              const copy = ACTIVITY_COPY[activity];
              const title = t(copy.title, { name: partner.name });
              const reward = REWARDS[activity];
              // The Photo Shoot is only an image call: without an image connection it is shown as unavailable.
              const needsImages = activity === "photo-shoot" && !imagesOn(view);
              const ready = available.has(activity) && !needsImages && !held;
              return (
                <li
                  key={activity}
                  className="of-activity of-glass"
                  data-activity={activity}
                  style={{ "--of-li-accent": accentOf(partner) } as CSSProperties}
                >
                  <span className="of-activity-icon" aria-hidden="true">
                    <copy.Icon size={22} strokeWidth={1.8} />
                  </span>
                  <div className="of-activity-body">
                    <h2 className="of-activity-title">{title}</h2>
                    <p className="of-activity-text">{t(copy.text, { name: partner.name })}</p>
                    <p className="of-activity-reward">
                      <Star size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                      <span>{t(reward.key, { ...reward.values, name: partner.name })}</span>
                    </p>
                    <p className="of-cost">
                      <copy.CostIcon size={13} strokeWidth={2} aria-hidden="true" />
                      <span>{t(copy.costImages && imagesOn(view) ? copy.costImages : copy.cost)}</span>
                    </p>
                  </div>
                  {ready ? (
                    <button
                      type="button"
                      className="of-button of-button--primary of-button--small of-activity-play"
                      aria-label={t("ui.otomeForge.dates.playLabel", { title })}
                      onClick={() => onPlay(activity, partner.id)}
                    >
                      {t("ui.otomeForge.dates.play")}
                    </button>
                  ) : (
                    <span className="of-badge of-badge--soft of-activity-play">
                      {held && available.has(activity)
                        ? t("ui.otomeForge.dates.needsSpace", { name: partner.name })
                        : available.has(activity) && needsImages
                          ? t("ui.otomeForge.dates.needsImages")
                          : t("ui.otomeForge.dates.soon")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          <section className="of-section of-glass" aria-labelledby={`${shelfId}-shelf`}>
            <div className="of-shelf-head">
              <h2 id={`${shelfId}-shelf`} className="of-section-title">
                {t("ui.otomeForge.claw.shelfTitle")}
              </h2>
              <span className="of-badge of-badge--soft">
                {t("ui.otomeForge.claw.shelfCount", { owned, total: slots.length })}
              </span>
            </div>
            <PlushShelf
              plush={plush}
              lis={view.lis.map((entry) => withPlush(entry, play.data))}
              labelledBy={`${shelfId}-shelf`}
            />
          </section>
        </>
      ) : null}
    </div>
  );
}
