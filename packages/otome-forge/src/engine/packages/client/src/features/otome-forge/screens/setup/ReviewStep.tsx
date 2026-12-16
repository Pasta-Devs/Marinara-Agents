// Otome Hearth setup, step 6: review. Everything chosen, each with a way back to change it, and what forging will cost:
// one planning call, one bible for the protagonist and one per love interest, and images only when the player asks.
// #2570: the protagonist's card says how they were made and, for someone new, shows the six traits their answers gave.
// #2925: whoever came from a Bibles file shows their portrait from it, and costs no bible call nor a paint when it
// brought a portrait.
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PencilLine } from "lucide-react";
import { Avatar } from "../../components/Avatar";
import { CostHint, usePaintsByItself } from "../../components/CostHint";
import { useConnections } from "../../hooks/use-engine-resources";
import { nameAccent } from "../../lib/accent";
import type { Darkness, Heat, ImageRating } from "../../shared/content";
import { ARCHETYPE_LABELS } from "./CastStep";
import {
  FACES_PER_LOOK,
  importedLi,
  protagonistName,
  resolvePronouns,
  type PronounChoice,
  type SetupDraft,
  type SetupStep,
} from "./draft";
import { TraitResults } from "./McQuiz";

const HEAT_KEYS: Record<Heat, string> = {
  sfw: "ui.otomeForge.setup.heatSfw",
  fade: "ui.otomeForge.setup.heatFade",
  explicit: "ui.otomeForge.setup.heatExplicit",
};
const DARKNESS_KEYS: Record<Darkness, string> = {
  gentle: "ui.otomeForge.setup.darknessGentle",
  angst: "ui.otomeForge.setup.darknessAngst",
  dark: "ui.otomeForge.setup.darknessDark",
};
const RATING_KEYS: Record<ImageRating, string> = {
  sfw: "ui.otomeForge.setup.ratingSfw",
  suggestive: "ui.otomeForge.setup.ratingSuggestive",
  explicit: "ui.otomeForge.setup.ratingExplicit",
};

export function pronounText(choice: PronounChoice): string {
  const pronouns = resolvePronouns(choice);
  return pronouns ? `${pronouns.subject}/${pronouns.object}` : "";
}

function ReviewCard({
  title,
  step,
  onEdit,
  children,
}: {
  title: string;
  step: SetupStep;
  onEdit: (step: SetupStep) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className="of-review of-glass">
      <div className="of-review-head">
        <h3 className="of-section-title">{title}</h3>
        <button
          type="button"
          className="of-button of-button--text of-button--small"
          aria-label={t("ui.otomeForge.setup.reviewEdit", { section: title })}
          onClick={() => onEdit(step)}
        >
          <PencilLine size={14} strokeWidth={2} aria-hidden="true" />
          {t("ui.otomeForge.setup.edit")}
        </button>
      </div>
      {children}
    </section>
  );
}

interface ReviewStepProps {
  draft: SetupDraft;
  onEdit: (step: SetupStep) => void;
}

export function ReviewStep({ draft, onEdit }: ReviewStepProps) {
  const { t } = useTranslation();
  const connections = useConnections();
  const costId = useId();
  const nameOf = (id: string) => connections.text.find((connection) => connection.id === id)?.name ?? id;
  const imageConnection = connections.image.find((connection) => connection.id === draft.images.connectionId);
  const count = draft.lis.length;
  const { protagonist } = draft;
  const made = protagonist.mode === "quiz";
  const filed = protagonist.mode === "bible" ? (draft.imported?.player ?? null) : null;
  const playerName = protagonistName(draft);
  const playerPicture = made ? protagonist.avatar || null : (filed?.portrait ?? null);
  // What forging writes and paints: no bible for anyone from the file, no look for anyone whose portrait came with it.
  const bibleCalls = draft.lis.filter((li) => !importedLi(draft, li)).length + (filed ? 0 : 1);
  const looks = draft.lis.filter((li) => !importedLi(draft, li)?.portrait).length + (playerPicture ? 0 : 1);
  // With an image connection the looks paint by themselves, unless Ask before painting or prompt review holds them.
  const byItself = usePaintsByItself(draft.images);
  const lines = Object.values(draft.content.limits).filter((level) => level === "line").length;
  const veils = Object.values(draft.content.limits).filter((level) => level === "veil").length;
  const customs = draft.content.custom.filter((limit) => limit.text.trim()).length;
  const liName = (li: SetupDraft["lis"][number]) =>
    li.name.trim() || (li.archetype ? t(ARCHETYPE_LABELS[li.archetype].nameKey) : "");
  const liSource = (li: SetupDraft["lis"][number]) =>
    li.source === "bible"
      ? t("ui.otomeForge.setup.fromBibles")
      : li.source === "card"
        ? t("ui.otomeForge.setup.fromCard")
        : t("ui.otomeForge.setup.fromArchetype", {
            archetype: li.archetype ? t(ARCHETYPE_LABELS[li.archetype].nameKey) : "",
          });

  return (
    <div className="of-step-body">
      <p className="of-hand of-step-note">{t("ui.otomeForge.setup.reviewNote")}</p>
      <ReviewCard title={t("ui.otomeForge.setup.stepPremise")} step="premise" onEdit={onEdit}>
        {draft.title.trim() ? <p className="of-review-title">{draft.title.trim()}</p> : null}
        <p className="of-review-premise">{draft.premise.trim()}</p>
        <p className="of-hint">
          {t("ui.otomeForge.setup.reviewLanguage", { language: draft.language.trim() })}
          {draft.centralMystery ? "" : ` · ${t("ui.otomeForge.setup.reviewNoMystery")}`}
        </p>
      </ReviewCard>
      <ReviewCard title={t("ui.otomeForge.setup.stepContent")} step="content" onEdit={onEdit}>
        <dl className="of-review-list">
          <dt>{t("ui.otomeForge.setup.heatLegend")}</dt>
          <dd>{t(HEAT_KEYS[draft.content.heat])}</dd>
          <dt>{t("ui.otomeForge.setup.darknessLegend")}</dt>
          <dd>{t(DARKNESS_KEYS[draft.content.darkness])}</dd>
          <dt>{t("ui.otomeForge.setup.limitsLegend")}</dt>
          <dd>{t("ui.otomeForge.setup.reviewLimits", { lines, veils, customs })}</dd>
          <dt>{t("ui.otomeForge.setup.ratingLegend")}</dt>
          <dd>{t(RATING_KEYS[draft.images.rating])}</dd>
        </dl>
      </ReviewCard>
      <ReviewCard title={t("ui.otomeForge.setup.stepProtagonist")} step="protagonist" onEdit={onEdit}>
        <div className="of-review-person">
          <Avatar name={playerName} url={playerPicture} size={38} />
          <div>
            <p className="of-member-name">{playerName}</p>
            <p className="of-hint">
              {pronounText(protagonist.pronouns)} ·{" "}
              {t(
                filed
                  ? "ui.otomeForge.setup.fromBibles"
                  : made
                    ? "ui.otomeForge.setup.reviewFromQuiz"
                    : "ui.otomeForge.setup.reviewFromPersona",
              )}
            </p>
          </div>
        </div>
        {!filed && protagonist.traits.length ? <p className="of-body">{protagonist.traits.join(" · ")}</p> : null}
        {!filed && protagonist.goal.trim() ? <p className="of-hint">{protagonist.goal.trim()}</p> : null}
        {made ? (
          <>
            <p className="of-legend of-legend--small">{t("ui.otomeForge.setup.reviewTraits")}</p>
            <TraitResults statements={protagonist.quiz.statements} />
          </>
        ) : null}
      </ReviewCard>
      <ReviewCard title={t("ui.otomeForge.setup.stepCast")} step="cast" onEdit={onEdit}>
        <ul className="of-review-cast">
          {draft.lis.map((li) => (
            <li key={li.key} className="of-review-person">
              <Avatar
                name={liName(li)}
                url={li.source === "card" ? li.avatarUrl : (importedLi(draft, li)?.portrait ?? null)}
                accent={nameAccent(liName(li))}
                size={38}
              />
              <div>
                <p className="of-member-name">{liName(li)}</p>
                <p className="of-hint">
                  {pronounText(li.pronouns)} · {liSource(li)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </ReviewCard>
      <ReviewCard title={t("ui.otomeForge.setup.stepConnections")} step="connections" onEdit={onEdit}>
        <dl className="of-review-list">
          <dt>{t("ui.otomeForge.setup.connectionNarration")}</dt>
          <dd>{nameOf(draft.connections.narration)}</dd>
          <dt>{t("ui.otomeForge.setup.connectionImage")}</dt>
          <dd>{imageConnection ? imageConnection.name : t("ui.otomeForge.setup.noImages")}</dd>
        </dl>
      </ReviewCard>
      <section className="of-review of-review--cost of-glass" aria-labelledby={costId}>
        <h3 id={costId} className="of-section-title">
          {t("ui.otomeForge.setup.costTitle")}
        </h3>
        {/* The protagonist's bible (#2570), the world, each love interest's bible, and the personality quiz's answers
            in the background (#2174); #2925: no bible for anyone from a Bibles file. */}
        <p className="of-body">
          {bibleCalls === count + 1
            ? t("ui.otomeForge.setup.costText", { count: count + 3 })
            : t("ui.otomeForge.setup.costTextBibles", { count: bibleCalls + 2 })}
        </p>
        {imageConnection ? (
          <>
            {/* Everyone's look; a new protagonist's uploaded picture is theirs, so nothing is painted over it, nor over
                a portrait from a Bibles file. */}
            <CostHint
              images={looks}
              note={t(byItself ? "ui.otomeForge.setup.costLooksAutoNote" : "ui.otomeForge.setup.costLooksNote")}
            />
            {draft.images.expressions ? (
              <CostHint
                images={FACES_PER_LOOK * count}
                about
                note={t(
                  byItself ? "ui.otomeForge.setup.costExpressionsAutoNote" : "ui.otomeForge.setup.costExpressionsNote",
                )}
              />
            ) : null}
          </>
        ) : (
          <p className="of-hint">{t("ui.otomeForge.setup.costNoImages")}</p>
        )}
      </section>
    </div>
  );
}
