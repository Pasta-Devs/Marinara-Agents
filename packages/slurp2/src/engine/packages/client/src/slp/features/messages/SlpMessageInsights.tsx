import { SlpMessageDetailsEditor, SlpEditableDetail } from "./SlpMessageDetailsEditor";
import { Toggle } from "../../modules/settings/SlpSettingsControls";
import {
  Activity,
  BriefcaseBusiness,
  Check,
  Coffee,
  Crown,
  Handshake,
  MessageCircle,
  Palette,
  Search,
  ShieldCheck,
  Star,
  UserRound,
} from "lucide-react";
import { SlpHeartGlyph, SlpLockGlyph, SlpSparkleGlyph } from "../../base/chrome/SlpGlyphs";
import { useState, type ReactNode } from "react";
import { useTranslation as useUiTranslation } from "react-i18next";
import { cn } from "../../../lib/utils";
import { SlpCoinText, SlurpCoinAmount } from "../../modules/coin/SlpCoin";
import { SlpSegment } from "../../modules/chrome/SlpButton";
import { SlurpPromptDebugPanel } from "./SlpMessageInsightParts";
export { SlurpPromptDebugPanel };
import type { SlurpRapport, SlurpFanRelationship } from "./slp-messages-contract";
import { DivergingBar, Field, Meter, PanelSection, StatusRow, Stepper } from "./SlpDetailsParts";
import {
  moodWord,
  slpAdultLevelHint,
  slpDetailFieldName,
  slpDetailValue,
  slpEnergyLine,
  slpEscalationBlock,
  slpOverviewText,
  slpPictureBlock,
  slpStandingLine,
  type SlpDetailField,
  type SlpOverviewText,
} from "./slp-message-details-text";

import { slurpWorldNow } from "../../../../../shared/src/slp/slp-world-clock.js";
const ADULT_LEVELS = ["ordinary", "suggestive", "provocative", "intimate", "explicit"] as const;
// Where a sentence shows an editable control ("Creator state updated <time>."), so the sentence stays one key.
const SLOT = "\u0000";
function withControl(sentence: string, control: ReactNode) {
  const [before, after = ""] = sentence.split(SLOT);
  return (
    <>
      {before}
      {control}
      {after}
    </>
  );
}

export function SlurpRapportBadge({ rapport, ownsCreator }: { rapport: SlurpRapport; ownsCreator: boolean }) {
  const { t: localizeUi } = useUiTranslation();
  if (!rapport) return null;
  const Icon = SLURP_TIER_ICONS[rapport.tier] ?? UserRound;
  return (
    <span
      title={localizeUi(
        ownsCreator ? `ui.slurp.rapport.creatorHint.${rapport.tier}` : `ui.slurp.rapport.viewerHint.${rapport.tier}`,
      )}
      aria-label={localizeUi(`ui.slurp.rapport.tier.${rapport.tier}`)}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--noodle-accent)]/15 text-[var(--noodle-accent-foreground)]"
    >
      <Icon size={12} aria-hidden="true" />
    </span>
  );
}

const SLURP_TIERS = ["stranger", "acquaintance", "regular", "favourite", "whale"] as const;
const SLURP_TIER_ICONS: Record<SlurpRapport["tier"], typeof SlpHeartGlyph> = {
  stranger: UserRound,
  acquaintance: Handshake,
  regular: Coffee,
  favourite: Star,
  whale: Crown,
};

export function SlurpTierLadder({ tier, className }: { tier: SlurpRapport["tier"]; className?: string }) {
  const { t: localizeUi } = useUiTranslation();
  const current = Math.max(0, SLURP_TIERS.indexOf(tier));
  return (
    <ol className={cn("relative grid grid-cols-5", className)}>
      <span className="absolute inset-x-[10%] top-4 h-1 rounded-full bg-[var(--slurp-outline)]" aria-hidden="true" />
      <span
        className="absolute start-[10%] top-4 h-1 rounded-full bg-[var(--noodle-accent)] transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${(current / (SLURP_TIERS.length - 1)) * 80}%` }}
        aria-hidden="true"
      />
      {SLURP_TIERS.map((step, index) => {
        const Icon = SLURP_TIER_ICONS[step];
        const reached = index <= current;
        const isCurrent = index === current;
        return (
          <li
            key={step}
            aria-current={isCurrent ? "step" : undefined}
            className="relative flex min-w-0 flex-col items-center gap-1.5"
          >
            <span
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-full ring-2 transition-transform motion-reduce:transition-none",
                reached
                  ? "bg-[var(--noodle-accent)] ring-[var(--noodle-accent)] [&_svg]:!text-[var(--slurp-on-accent)]"
                  : "bg-[var(--slurp-surface-raised)] ring-[var(--slurp-outline)] [&_svg]:!text-[var(--muted-foreground)]",
                isCurrent &&
                  "scale-110 shadow-[0_0_0_4px_color-mix(in_srgb,var(--noodle-accent)_25%,transparent),0_0_18px_color-mix(in_srgb,var(--noodle-accent)_55%,transparent)]",
              )}
            >
              <Icon size={16} aria-hidden="true" />
            </span>
            <span
              className={cn(
                "w-full hyphens-auto break-words text-center text-[11px] leading-[13px]",
                isCurrent ? "font-black text-[var(--foreground)]" : "text-[var(--muted-foreground)]",
              )}
            >
              {localizeUi(`ui.slurp.rapport.tier.${step}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// What each tier opens; mirrors `slurpRapportDoors` (server modules/messages/slp-rapport.ts).
const SLURP_TIER_DOORS: Partial<Record<SlurpRapport["tier"], string[]>> = {
  regular: ["spicierTalk"],
  favourite: ["gifts", "customDiscount"],
  whale: ["fullSpice"],
};

/** The doors the highest reached tier has opened (rapport ladder). */
export function SlurpTierDoors({ tier }: { tier: SlurpRapport["tier"] }) {
  const { t: localizeUi } = useUiTranslation();
  const at = SLURP_TIERS.indexOf(tier);
  const doors = SLURP_TIERS.slice(0, at + 1).flatMap((step) => SLURP_TIER_DOORS[step] ?? []);
  return (
    <div className="mt-4">
      <p className="text-xs font-bold text-[var(--muted-foreground)]">{localizeUi("ui.slurp.rapport.doorsTitle")}</p>
      {doors.length === 0 ? (
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{localizeUi("ui.slurp.rapport.doorsNone")}</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {doors.map((door) => (
            <li key={door}>✓ {localizeUi(`ui.slurp.rapport.door.${door}`)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SlurpRelationshipPanel({
  relationship,
  threadId,
  personaId,
}: {
  relationship: NonNullable<SlurpFanRelationship>;
  threadId: string | null;
  personaId: string | null;
}) {
  const editKey = `slurp2:details-edit:${personaId}:${threadId}`;
  const [editable, setEditable] = useState(() => {
    try {
      return localStorage.getItem(editKey) === "true";
    } catch {
      return false;
    }
  });
  const [advanced, setAdvanced] = useState(editable);
  const changeEditable = (value: boolean) => {
    setEditable(value);
    try {
      localStorage.setItem(editKey, String(value));
    } catch {
      /* Editing still works without storage. */
    }
  };
  const { t: localizeUi } = useUiTranslation();
  const text = (name: SlpOverviewText, values?: Record<string, unknown>) => slpOverviewText(localizeUi, name, values);
  /** An editable figure's id and its shown label, for the parts' `field` and `label`. */
  const figure = (field: SlpDetailField) => ({ field, label: slpDetailFieldName(localizeUi, field) });
  const { creatorState, threadState, availability } = relationship;
  const cooling = Boolean(relationship.coolUntil && relationship.coolUntil > slurpWorldNow().toISOString());
  const mood = relationship.mood ?? 0;
  const signedMood = mood > 0 ? `+${mood}` : String(mood);
  const moodName = slpDetailValue(localizeUi, "mood", moodWord(mood));
  const tierName = slpDetailValue(localizeUi, "tier", relationship.tier);
  const adultLevelName = slpDetailValue(localizeUi, "adultLevel", threadState.adultLevel);
  const adultLevelStep = (step: string) => slpDetailValue(localizeUi, "adultLevel", step);
  const coins = <SlurpCoinAmount amount={relationship.spentCoins} />;
  // The server's verdicts. "top" is not a block: there is simply no step left.
  const riseBlock = relationship.escalation?.blockedBy ?? null;
  const blockedBy = slpEscalationBlock(localizeUi, riseBlock === "top" ? null : riseBlock);
  const pictures = relationship.pictures ?? { mode: relationship.imageMode, blockedBy: null };
  const pictureBlock = slpPictureBlock(localizeUi, pictures.blockedBy);
  const modifiers = creatorState.modifiers ?? [];
  // Her partner (You two above) is no fan: the fan tier and its ladder say nothing about them.
  const partnered = Boolean(relationship.couple && relationship.couple.stage !== "split");

  return (
    <SlpMessageDetailsEditor
      relationship={relationship}
      threadId={threadId}
      personaId={personaId}
      enabled={advanced && editable}
    >
      <header className="shrink-0 border-b border-[var(--noodle-divider)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-[var(--slurp-muted)]">{text("title")}</h2>
            {!partnered && <p className="mt-0.5 text-xl font-extrabold capitalize leading-[26px]">{tierName}</p>}
            <p className="mt-0.5 text-xs text-[var(--slurp-muted)]">
              {advanced
                ? text("advancedLine", { score: relationship.score, mood: signedMood })
                : slpStandingLine(localizeUi, mood)}
            </p>
          </div>
          {/* Both words are on screen, one selected. A single button that swapped its own label
              left it ambiguous whether it named the current mode or the one it would switch to. */}
          <SlpSegment
            label={text("detailLevel")}
            value={advanced ? "advanced" : "basic"}
            onChange={(value) => setAdvanced(value === "advanced")}
            options={[
              { value: "basic", label: text("basic") },
              { value: "advanced", label: text("advanced") },
            ]}
            className="shrink-0"
          />
        </div>
        <div
          className={partnered ? "hidden" : "mt-4"}
          role="meter"
          aria-label={localizeUi("ui.slurp.messages.relationshipLevel", { defaultValue: "Relationship level" })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={relationship.score}
          aria-valuetext={tierName}
        >
          <SlurpTierLadder tier={relationship.tier as SlurpRapport["tier"]} />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 [scrollbar-gutter:stable]">
        {advanced ? (
          <div className="flex flex-col">
            <PanelSection
              icon={MessageCircle}
              title={text("creatorNow")}
              summary={slpEnergyLine(localizeUi, creatorState.emotion, creatorState.energy)}
              defaultOpen
            >
              <div className="grid grid-cols-2 gap-2">
                <Field {...figure("Emotion")} value={slpDetailValue(localizeUi, "emotion", creatorState.emotion)} />
                <Field {...figure("Intent")} value={slpDetailValue(localizeUi, "intent", creatorState.intent)} />
              </div>
              <Meter {...figure("Energy")} value={creatorState.energy} hint={text("energyHint")} />
              <Meter {...figure("Arousal")} value={creatorState.arousal} tone="warning" hint={text("arousalHint")} />
              <Meter {...figure("Emotion intensity")} value={creatorState.emotionIntensity} />
              <Meter {...figure("Exposure")} value={creatorState.exposure} tone="warning" hint={text("exposureHint")} />
              <div>
                <p className="mb-1 text-[0.7rem] text-[var(--muted-foreground)]">
                  {text("trueNowCount", { number: modifiers.length })}
                </p>
                <SlpEditableDetail {...figure("True right now")}>
                  {modifiers.length === 0 ? (
                    <p className="text-[0.68rem] text-[var(--muted-foreground)]">{text("nothingToday")}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-1.5">
                      {modifiers.map((modifier) => (
                        <li
                          key={`${modifier.kind}-${modifier.until}`}
                          title={modifier.source || undefined}
                          className="rounded-full bg-[color-mix(in_srgb,var(--noodle-accent)_15%,transparent)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--noodle-accent-foreground)]"
                        >
                          {slpDetailValue(localizeUi, "modifier", modifier.kind)}
                        </li>
                      ))}
                    </ul>
                  )}
                </SlpEditableDetail>
              </div>
            </PanelSection>

            <PanelSection
              icon={SlpSparkleGlyph}
              title={text("thisConversation")}
              summary={`${slpDetailValue(localizeUi, "posture", threadState.posture)} · ${adultLevelName}`}
              defaultOpen
            >
              <DivergingBar
                {...figure("Mood")}
                value={mood}
                max={100}
                negativeLabel={slpDetailValue(localizeUi, "mood", "cold")}
                positiveLabel={slpDetailValue(localizeUi, "mood", "warm")}
                reading={`${signedMood} · ${moodName}`}
              />
              <Stepper
                {...figure("Adult level")}
                steps={ADULT_LEVELS}
                current={threadState.adultLevel}
                stepName={adultLevelStep}
              />
              <p className="text-[0.65rem] leading-snug text-[var(--muted-foreground)]">
                {slpAdultLevelHint(localizeUi, threadState.adultLevel)} {text("adultLevelRises")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Field {...figure("Posture")} value={slpDetailValue(localizeUi, "posture", threadState.posture)} />
                <Field {...figure("Strikes")} value={String(relationship.strikes)} />
              </div>
              <Meter {...figure("Conversation desire")} value={threadState.threadDesire} tone="warning" />
              <Meter {...figure("Familiarity")} value={threadState.familiarity} />
            </PanelSection>

            <PanelSection
              icon={ShieldCheck}
              title={text("boundaries")}
              summary={blockedBy ? text("escalationBlocked") : text("escalationAllowed")}
              defaultOpen={Boolean(blockedBy) || cooling}
            >
              <StatusRow
                icon={ShieldCheck}
                tone={blockedBy ? "serious" : "good"}
                title={blockedBy ? text("adultEscalationBlocked") : text("adultEscalationAllowed")}
                detail={blockedBy ?? (riseBlock === "top" ? text("atTop") : text("barCleared"))}
              />
              {cooling && (
                <StatusRow
                  icon={SlpLockGlyph}
                  tone="warning"
                  title={text("takingSpace")}
                  detail={text("noAnswerUntil")}
                />
              )}
              <Field {...figure("Cool-off until")} value={relationship.coolUntil ?? text("notCooling")} />
              <Meter
                {...figure("Sexual comfort")}
                value={threadState.sexualComfort}
                tone={threadState.sexualComfort < 36 ? "serious" : "accent"}
              />
              <Meter
                {...figure("Respect")}
                value={threadState.respect}
                tone={threadState.respect < 36 ? "serious" : "accent"}
              />
              <Meter {...figure("Emotional trust")} value={threadState.emotionalTrust} />
              <Meter
                {...figure("Resentment")}
                value={threadState.resentment}
                tone={threadState.resentment > 60 ? "serious" : "warning"}
              />
            </PanelSection>

            <PanelSection
              icon={BriefcaseBusiness}
              title={text("rapportBreakdown")}
              summary={
                <>
                  {relationship.score}/100 · {coins}
                </>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                <Field {...figure("Tier")} value={tierName} />
                <Field {...figure("Spent")} value={coins} />
              </div>
              {relationship.contributions.length === 0 ? (
                <p className="text-[0.68rem] text-[var(--muted-foreground)]">{text("nothingMoved")}</p>
              ) : (
                <div className="space-y-2">
                  {[...relationship.contributions]
                    .sort((left, right) => Math.abs(right.points) - Math.abs(left.points))
                    .map((entry) => (
                      <DivergingBar
                        key={entry.key}
                        field={`contribution:${entry.key}`}
                        label={entry.detail}
                        value={entry.points}
                        max={Math.max(...relationship.contributions.map((row) => Math.abs(row.points)), 1)}
                      />
                    ))}
                </div>
              )}
            </PanelSection>

            <PanelSection
              icon={Activity}
              title={text("context")}
              summary={availability.online ? text("available") : text("away")}
            >
              <div className="grid grid-cols-2 gap-2">
                <Field {...figure("Availability")} value={availability.online ? text("available") : text("away")} />
                <Field {...figure("Activity")} value={availability.activity ?? text("nothingRecorded")} />
                {(editable || (availability.minutesUntilOnline !== null && !availability.online)) && (
                  <Field
                    {...figure("Back in")}
                    value={
                      (availability.minutesUntilOnline ?? 0) < 60
                        ? text("backInMinutes", { minutes: Math.round(availability.minutesUntilOnline ?? 0) })
                        : text("backInHours", { hours: Math.round((availability.minutesUntilOnline ?? 0) / 60) })
                    }
                  />
                )}
                <Field
                  {...figure("Audience tone")}
                  value={slpDetailValue(localizeUi, "audienceTone", relationship.audienceTone)}
                />
                <Field
                  {...figure("Pictures")}
                  value={
                    pictures.mode === "none" ? text("notNow") : slpDetailValue(localizeUi, "pictures", pictures.mode)
                  }
                  hint={pictureBlock}
                />
              </div>
              <Field {...figure("Day vibe")} value={relationship.dayVibe ?? text("ordinaryDay")} />
            </PanelSection>

            <PanelSection icon={Search} title={text("exactValues")} summary={text("everyFigure")}>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
                {(
                  [
                    ["Rapport", `${relationship.score}/100`],
                    ["Mood", String(mood)],
                    ["Energy", String(creatorState.energy)],
                    ["Arousal", String(creatorState.arousal)],
                    ["Exposure", String(creatorState.exposure)],
                    ["Emotion intensity", String(creatorState.emotionIntensity)],
                    ["Familiarity", String(threadState.familiarity)],
                    ["Sexual comfort", String(threadState.sexualComfort)],
                    ["Emotional trust", String(threadState.emotionalTrust)],
                    ["Respect", String(threadState.respect)],
                    ["Resentment", String(threadState.resentment)],
                    ["Conversation desire", String(threadState.threadDesire)],
                    ["Strikes", String(relationship.strikes)],
                    ["Spent", coins],
                  ] as const
                ).map(([term, value]) => (
                  <div
                    key={term}
                    className={cn(
                      "flex justify-between gap-2 border-b border-[var(--noodle-divider)] py-0.5",
                      editable && "flex-col",
                    )}
                  >
                    <dt className="text-[var(--muted-foreground)]">{slpDetailFieldName(localizeUi, term)}</dt>
                    <dd className="min-w-0 flex-1 text-right font-bold">
                      <SlpEditableDetail {...figure(term)}>{value}</SlpEditableDetail>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-[0.65rem] text-[var(--muted-foreground)]">
                {withControl(
                  text("creatorUpdated", { time: SLOT }),
                  <SlpEditableDetail {...figure("Creator updated at")}>{creatorState.updatedAt}</SlpEditableDetail>,
                )}{" "}
                {withControl(
                  text("threadUpdated", { time: SLOT }),
                  <SlpEditableDetail {...figure("Conversation updated at")}>{threadState.updatedAt}</SlpEditableDetail>,
                )}
              </p>
            </PanelSection>
            <Toggle
              compact
              label={localizeUi("ui.slurp.messages.editDetails")}
              value={editable}
              onChange={changeEditable}
              disabledReason={
                !threadId || !personaId ? localizeUi("ui.slurp.messages.editDetailsNeedsThread") : undefined
              }
            />
          </div>
        ) : (
          <div className="flex flex-col">
            <PanelSection icon={SlpSparkleGlyph} title={text("rightNow")} summary={moodName} defaultOpen>
              <DivergingBar
                label={text("howItIsGoing")}
                value={mood}
                max={100}
                negativeLabel={slpDetailValue(localizeUi, "mood", "cold")}
                positiveLabel={slpDetailValue(localizeUi, "mood", "warm")}
                reading={moodName}
              />
              {cooling ? (
                <StatusRow
                  icon={SlpLockGlyph}
                  tone="warning"
                  title={text("takingSpace")}
                  detail={text("giveThemTime")}
                />
              ) : (
                <StatusRow
                  icon={availability.online ? Check : Activity}
                  tone={availability.online ? "good" : "accent"}
                  title={availability.online ? text("aroundNow") : text("awayNow")}
                  detail={availability.activity ?? (availability.online ? undefined : text("answerWhenBack"))}
                />
              )}
              {(modifiers.length > 0 || relationship.dayVibe) && (
                <div>
                  <p className="mb-1 text-[0.7rem] text-[var(--muted-foreground)]">{text("goingOnToday")}</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {modifiers.map((modifier) => (
                      <li
                        key={`${modifier.kind}-${modifier.until}`}
                        className="rounded-full bg-[color-mix(in_srgb,var(--noodle-accent)_15%,transparent)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--noodle-accent-foreground)]"
                      >
                        {slpDetailValue(localizeUi, "modifier", modifier.kind)}
                      </li>
                    ))}
                  </ul>
                  {relationship.dayVibe && (
                    <p className="mt-1.5 text-[0.68rem] leading-snug text-[var(--muted-foreground)]">
                      {relationship.dayVibe}
                    </p>
                  )}
                </div>
              )}
            </PanelSection>

            {partnered ? (
              <PanelSection icon={SlpHeartGlyph} title={text("betweenYouTwo")} summary={adultLevelName} defaultOpen>
                <Meter label={text("howClose")} value={threadState.familiarity} />
                <Meter label={text("trust")} value={threadState.emotionalTrust} />
                <Meter label={text("desire")} value={threadState.threadDesire} tone="warning" />
                <Meter label={text("comfort")} value={threadState.sexualComfort} tone="accent" />
                {threadState.resentment > 0 && (
                  <Meter
                    label={text("stillHurt")}
                    value={threadState.resentment}
                    tone={threadState.resentment > 40 ? "serious" : "warning"}
                    hint={text("fadesWhenTalked")}
                  />
                )}
                <StatusRow
                  icon={SlpHeartGlyph}
                  tone="good"
                  title={text("nothingForSale")}
                  detail={text("picturesFree")}
                />
              </PanelSection>
            ) : (
              <>
                <PanelSection icon={ShieldCheck} title={text("whatCanHappen")} summary={adultLevelName} defaultOpen>
                  <Stepper
                    steps={ADULT_LEVELS}
                    current={threadState.adultLevel}
                    label={text("howFar")}
                    stepName={adultLevelStep}
                  />
                  <p className="text-[0.68rem] leading-snug text-[var(--muted-foreground)]">
                    {slpAdultLevelHint(localizeUi, threadState.adultLevel)}
                  </p>
                  <StatusRow
                    icon={blockedBy ? SlpLockGlyph : SlpHeartGlyph}
                    tone={blockedBy ? "warning" : "good"}
                    title={blockedBy ? text("asFarForNow") : riseBlock === "top" ? text("goneAsFar") : text("roomToGo")}
                    detail={blockedBy ? `${blockedBy} ${text("movesWhenThatDoes")}` : text("risesWhileWanted")}
                  />
                  <StatusRow
                    icon={Palette}
                    tone={pictures.mode === "none" ? "accent" : "good"}
                    title={pictures.mode === "none" ? text("notSendingPictures") : text("openToPictures")}
                    detail={
                      pictures.blockedBy
                        ? pictureBlock
                        : pictures.mode === "none"
                          ? text("changesAsWarms")
                          : text("sendsIfCalled")
                    }
                  />
                </PanelSection>

                <PanelSection
                  icon={BriefcaseBusiness}
                  title={text("betweenYou")}
                  summary={<SlpCoinText>{text("coinsSpent", { amount: relationship.spentCoins })}</SlpCoinText>}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={text("whereYouStand")} value={tierName} hint={text("standHint")} />
                    <Field label={text("spentWithThem")} value={coins} />
                  </div>
                  {relationship.strikes > 0 && (
                    <StatusRow
                      icon={SlpLockGlyph}
                      tone="warning"
                      title={text("strikes", { count: relationship.strikes })}
                      detail={text("twoStrikes")}
                    />
                  )}
                </PanelSection>
              </>
            )}
          </div>
        )}
      </div>
    </SlpMessageDetailsEditor>
  );
}
