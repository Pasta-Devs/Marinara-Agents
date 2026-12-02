// ──────────────────────────────────────────────
// Otome Hearth: the protagonist's quiz and sheet (#2570, SH/mc-quiz.ts), a few questions at a time
// ──────────────────────────────────────────────
// Shared by the setup wizard's "Create someone new" and by "Create your bible" for a story that has none
// (screens/CreatePlayerBible.tsx). The parts, in order: what the caller puts first (the wizard's name, pronouns and
// picture), the pick-one questions, the trait statements on the personality quiz's 1–5 scale with the six traits
// scored as the player answers (no model call), and the free-text sheet, which ends with "Kinks and turn-ons" only
// while Heat is NSFW. Every question is a radio group and may be skipped: a second press on the chosen answer clears
// it. Moving to another part puts focus on its heading and brings its top into view.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  MC_KINKS_MAX,
  MC_PICKS,
  MC_SHEET_FIELDS,
  MC_STATEMENTS,
  MC_TRAIT_POLES,
  MC_TRAITS,
  sheetFieldMax,
  traitLeaning,
  traitScores,
  type McPick,
  type McQuizAnswers,
  type McSheet,
  type McSheetField,
  type McStatement,
} from "../../shared/mc-quiz";
import { MIN_AGE, PLAYER_AGE_MAX } from "../../shared/player-bible";
import { QUIZ_SCALE, type QuizScore } from "../../shared/quiz";
import { SCALE_KEYS } from "../story/PersonalityQuiz";
import { ageOf } from "./draft";
import { Section, TextField } from "./parts";

const PICKS_PER_PART = 4;
const STATEMENTS_PER_PART = 6;
/** How wide the marker on a trait's bar is, in percent of the bar. */
const MARKER = 14;

/** What the quiz and the sheet collect. The age is kept as typed ("" lets the model pick an adult age). */
export interface McAnswers {
  quiz: McQuizAnswers;
  sheet: McSheet;
  age: string;
  kinks: string;
}

export const emptyMcAnswers = (): McAnswers => ({ quiz: { picks: {}, statements: {} }, sheet: {}, age: "", kinks: "" });

type Part =
  | { kind: "basics" }
  | { kind: "picks"; picks: readonly McPick[] }
  | { kind: "statements"; statements: readonly McStatement[] }
  | { kind: "sheet" };

const chunks = <T,>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

function partsOf(basics: boolean): Part[] {
  return [
    ...(basics ? [{ kind: "basics" as const }] : []),
    ...chunks(MC_PICKS, PICKS_PER_PART).map((picks) => ({ kind: "picks" as const, picks })),
    ...chunks(MC_STATEMENTS, STATEMENTS_PER_PART).map((statements) => ({ kind: "statements" as const, statements })),
    { kind: "sheet" as const },
  ];
}

/** The sheet's part, which is the last: with the caller's own first part (`basics`), or without. */
export const mcQuizLastPart = (basics: boolean) => partsOf(basics).length - 1;

const PART_TITLE_KEYS: Record<Part["kind"], string> = {
  basics: "ui.otomeForge.mcQuiz.partBasics",
  picks: "ui.otomeForge.mcQuiz.partPicks",
  statements: "ui.otomeForge.mcQuiz.partStatements",
  sheet: "ui.otomeForge.mcQuiz.partSheet",
};

const PART_HINT_KEYS: Record<Part["kind"], string> = {
  basics: "ui.otomeForge.mcQuiz.partBasicsHint",
  picks: "ui.otomeForge.mcQuiz.partPicksHint",
  statements: "ui.otomeForge.mcQuiz.partStatementsHint",
  sheet: "ui.otomeForge.mcQuiz.partSheetHint",
};

const SHEET_LABEL_KEYS: Record<McSheetField, string> = {
  appearance: "ui.otomeForge.mcQuiz.sheetAppearance",
  personality: "ui.otomeForge.mcQuiz.sheetPersonality",
  backstory: "ui.otomeForge.mcQuiz.sheetBackstory",
  traumas: "ui.otomeForge.mcQuiz.sheetTraumas",
  fears: "ui.otomeForge.mcQuiz.sheetFears",
  likes: "ui.otomeForge.mcQuiz.sheetLikes",
  dislikes: "ui.otomeForge.mcQuiz.sheetDislikes",
  speech: "ui.otomeForge.mcQuiz.sheetSpeech",
  more: "ui.otomeForge.mcQuiz.sheetMore",
};

/** One sentence the player finishes: a radio group of pills that wrap. */
function PickQuestion({
  pick,
  value,
  onChange,
}: {
  pick: McPick;
  value: string | undefined;
  onChange: (option: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <fieldset className="of-fieldset">
      <legend className="of-legend of-legend--small">{t(pick.key)}</legend>
      <div className="of-pills of-pills--wrap">
        {pick.options.map((option) => {
          const checked = value === option.id;
          return (
            <label key={option.id} className="of-pill" data-checked={checked}>
              <input
                className="of-visually-hidden"
                type="radio"
                name={name}
                value={option.id}
                checked={checked}
                onChange={() => onChange(option.id)}
                // A second press on the chosen answer clears it (a radio group alone cannot be emptied again).
                onClick={() => {
                  if (checked) onChange(undefined);
                }}
              />
              <span>{t(option.key)}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** One statement on the personality quiz's scale, from strongly disagree (1) to strongly agree (5). */
function StatementQuestion({
  statement,
  value,
  onChange,
}: {
  statement: McStatement;
  value: QuizScore | undefined;
  onChange: (score: QuizScore | undefined) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <fieldset className="of-fieldset">
      <legend className="of-quiz-statement">{t(statement.key)}</legend>
      <div className="of-quiz-scale">
        {QUIZ_SCALE.map((score) => {
          const checked = value === score;
          return (
            <label key={score} className="of-quiz-point" data-checked={checked}>
              <input
                className="of-visually-hidden"
                type="radio"
                name={name}
                value={score}
                checked={checked}
                aria-label={t("ui.otomeForge.quiz.point", { score, label: t(SCALE_KEYS[score]) })}
                onChange={() => onChange(score)}
                onClick={() => {
                  if (checked) onChange(undefined);
                }}
              />
              <span aria-hidden="true">{score}</span>
            </label>
          );
        })}
      </div>
      <div className="of-quiz-ends" aria-hidden="true">
        <span>{t(SCALE_KEYS[1])}</span>
        <span>{t(SCALE_KEYS[5])}</span>
      </div>
    </fieldset>
  );
}

/**
 * The six traits as the statements answered so far score them (SH/mc-quiz.ts traitScores): each a bar between its two
 * poles with a marker where the player falls, and the result in words, which is what a screen reader reads.
 */
export function TraitResults({ statements }: { statements: McQuizAnswers["statements"] }) {
  const { t } = useTranslation();
  const scores = traitScores(statements);
  return (
    <div className="of-fieldset" role="list">
      {MC_TRAITS.map((trait) => {
        const poles = MC_TRAIT_POLES[trait];
        const first = t(poles.firstKey);
        const second = t(poles.secondKey);
        const score = scores[trait];
        const leaning = score === null ? null : traitLeaning(score);
        const pole = leaning === "strong-first" || leaning === "first" ? first : second;
        const result =
          leaning === null
            ? t("ui.otomeForge.mcQuiz.leaningNone")
            : leaning === "balanced"
              ? t("ui.otomeForge.mcQuiz.leaningBalanced")
              : leaning === "first" || leaning === "second"
                ? t("ui.otomeForge.mcQuiz.leaning", { pole })
                : t("ui.otomeForge.mcQuiz.leaningStrong", { pole });
        return (
          <div key={trait} className="of-meter" role="listitem">
            <div className="of-meter-head" aria-hidden="true">
              <span>{first}</span>
              <span>{second}</span>
            </div>
            <div className="of-meter-bar" aria-hidden="true">
              {score === null ? null : (
                <span
                  style={{ inlineSize: `${MARKER}%`, marginInlineStart: `${((score - 1) / 4) * (100 - MARKER)}%` }}
                />
              )}
            </div>
            <p className="of-hint">
              <span className="of-visually-hidden">{t("ui.otomeForge.mcQuiz.traitPair", { first, second })} </span>
              {result}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** "Kinks and turn-ons": one free-text field, offered only while Heat is NSFW (the caller decides). */
export function KinksField({ value, onChange }: { value: string; onChange: (kinks: string) => void }) {
  const { t } = useTranslation();
  return (
    <TextField
      label={t("ui.otomeForge.mcQuiz.kinksLabel")}
      hint={t("ui.otomeForge.mcQuiz.kinksHint")}
      rows={3}
      max={MC_KINKS_MAX}
      counter
      value={value}
      onChange={onChange}
    />
  );
}

interface McQuizProps {
  value: McAnswers;
  onChange: (patch: Partial<McAnswers>) => void;
  /** Heat is NSFW: the sheet ends with the kinks field. */
  nsfw: boolean;
  /** The part shown; one past the end shows the last. */
  page: number;
  onPage: (page: number) => void;
  /** The first part, before the questions (the wizard's name, pronouns and picture). */
  basics?: ReactNode;
  /** What the first part says in place of its usual hint, when it asks less than the wizard's does. */
  basicsHint?: string;
  /** What the sheet asks after its own fields (the wizard's traits and goal). */
  sheetExtras?: ReactNode;
  /** Focus starts on the part's heading (a dialog whose own button just left). */
  focusOnMount?: boolean;
}

export function McQuiz({
  value,
  onChange,
  nsfw,
  page,
  onPage,
  basics,
  basicsHint,
  sheetExtras,
  focusOnMount,
}: McQuizProps) {
  const { t } = useTranslation();
  const parts = partsOf(basics !== undefined);
  const index = Math.min(Math.max(page, 0), parts.length - 1);
  const part = parts[index]!;
  const titleId = useId();
  const topRef = useRef<HTMLParagraphElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The part focus last moved for: none yet when focus starts here, else the one the quiz opened on.
  const focused = useRef(focusOnMount ? -1 : index);
  useEffect(() => {
    if (focused.current === index) return;
    focused.current = index;
    headingRef.current?.focus({ preventScroll: true });
    topRef.current?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const setPick = (id: string, option: string | undefined) => {
    const { [id]: _cleared, ...picks } = value.quiz.picks;
    onChange({ quiz: { ...value.quiz, picks: option ? { ...picks, [id]: option } : picks } });
  };
  const setStatement = (id: string, score: QuizScore | undefined) => {
    const { [id]: _cleared, ...statements } = value.quiz.statements;
    onChange({ quiz: { ...value.quiz, statements: score ? { ...statements, [id]: score } : statements } });
  };
  const ageInvalid = ageOf(value.age) === null;

  return (
    <>
      <section className="of-section of-glass" aria-labelledby={titleId}>
        <p ref={topRef} className="of-step-count">
          {t("ui.otomeForge.mcQuiz.partOf", { number: index + 1, total: parts.length })}
        </p>
        <h3 ref={headingRef} id={titleId} className="of-section-title" tabIndex={-1}>
          {t(PART_TITLE_KEYS[part.kind])}
        </h3>
        <p className="of-hint">{part.kind === "basics" && basicsHint ? basicsHint : t(PART_HINT_KEYS[part.kind])}</p>
        {part.kind === "basics" ? basics : null}
        {part.kind === "picks"
          ? part.picks.map((pick) => (
              <PickQuestion
                key={pick.id}
                pick={pick}
                value={value.quiz.picks[pick.id]}
                onChange={(option) => setPick(pick.id, option)}
              />
            ))
          : null}
        {part.kind === "statements"
          ? part.statements.map((statement) => (
              <StatementQuestion
                key={statement.id}
                statement={statement}
                value={value.quiz.statements[statement.id]}
                onChange={(score) => setStatement(statement.id, score)}
              />
            ))
          : null}
        {part.kind === "sheet" ? (
          <>
            <TextField
              label={t("ui.otomeForge.mcQuiz.ageLabel")}
              hint={t(ageInvalid ? "ui.otomeForge.setup.needAdultAge" : "ui.otomeForge.mcQuiz.ageHint")}
              type="number"
              min={MIN_AGE}
              max={PLAYER_AGE_MAX}
              invalid={ageInvalid}
              value={value.age}
              onChange={(age) => onChange({ age })}
            />
            {MC_SHEET_FIELDS.map((field) => (
              <TextField
                key={field}
                label={t(SHEET_LABEL_KEYS[field])}
                rows={field === "backstory" ? 5 : 3}
                max={sheetFieldMax(field)}
                counter
                value={value.sheet[field] ?? ""}
                onChange={(text) => onChange({ sheet: { ...value.sheet, [field]: text } })}
              />
            ))}
            {sheetExtras}
            {nsfw ? <KinksField value={value.kinks} onChange={(kinks) => onChange({ kinks })} /> : null}
          </>
        ) : null}
      </section>
      {part.kind === "statements" ? (
        <Section title={t("ui.otomeForge.mcQuiz.resultsTitle")} hint={t("ui.otomeForge.mcQuiz.resultsHint")}>
          <TraitResults statements={value.quiz.statements} />
        </Section>
      ) : null}
      <nav className="of-wizard-actions" aria-label={t("ui.otomeForge.mcQuiz.partsLabel")}>
        {index > 0 ? (
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            onClick={() => onPage(index - 1)}
          >
            <ChevronLeft className="of-back-icon" size={15} strokeWidth={2.2} aria-hidden="true" />
            {t("ui.otomeForge.mcQuiz.previous")}
          </button>
        ) : (
          <span />
        )}
        {index < parts.length - 1 ? (
          <button
            type="button"
            className="of-button of-button--quiet of-glass of-button--small"
            onClick={() => onPage(index + 1)}
          >
            {t("ui.otomeForge.mcQuiz.next")}
            <ChevronRight className="of-back-icon" size={15} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : (
          <span />
        )}
      </nav>
    </>
  );
}
