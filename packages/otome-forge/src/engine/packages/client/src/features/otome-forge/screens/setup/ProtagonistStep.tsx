// Otome Hearth setup, step 3: the protagonist. Either an Engine persona (Otome keeps its id: the Engine has no active
// persona) or, #2570, someone made new with a quiz and a sheet (McQuiz.tsx), a few questions at a time. Either way:
// pronouns the player chooses (nothing is assumed), up to five traits, a goal of their own, and "Kinks and turn-ons"
// while Heat is NSFW (the step before this one chose it). The forge writes their bible from whichever was given.
// #2925: with a Bibles file imported that has a protagonist, they can be played as its bible says, with its portrait;
// only their pronouns are asked.
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookUser, Plus, UserRound, UserRoundPen, X } from "lucide-react";
import { pickerMatches, usePersonaOptions, type PickerItem } from "../../hooks/use-engine-resources";
import { Avatar } from "../../components/Avatar";
import { PictureButton } from "../../components/PictureButton";
import { CheckAgain, RetryNotice } from "../../components/RetryNotice";
import { intimacyOpen } from "../../shared/content";
import { MC_NAME_MAX } from "../../shared/mc-quiz";
import { GOAL_MAX, TRAIT_MAX, TRAITS_MAX, type DraftProtagonist, type SetupDraft } from "./draft";
import { KinksField, McQuiz } from "./McQuiz";
import { ChoiceCards, PronounPicker, Section, TextField } from "./parts";

interface ProtagonistStepProps {
  draft: SetupDraft;
  update: (change: (draft: SetupDraft) => SetupDraft) => void;
}

const SEARCH_FROM = 7;

function PersonaGrid({
  items,
  value,
  onChange,
}: {
  items: PickerItem[];
  value: string;
  onChange: (item: PickerItem) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const shown = query ? items.filter((item) => pickerMatches(item, query)) : items;
  return (
    <fieldset className="of-fieldset">
      <legend className="of-legend">{t("ui.otomeForge.setup.personaLegend")}</legend>
      {items.length >= SEARCH_FROM ? (
        <input
          className="of-input of-search"
          type="search"
          value={search}
          placeholder={t("ui.otomeForge.setup.personaSearch")}
          aria-label={t("ui.otomeForge.setup.personaSearch")}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      <div className="of-tiles">
        {shown.map((item) => (
          <label
            key={item.id}
            className="of-tile of-glass"
            data-checked={value === item.id}
            title={item.detail || item.name}
          >
            <input
              className="of-visually-hidden"
              type="radio"
              name={name}
              value={item.id}
              checked={value === item.id}
              onChange={() => onChange(item)}
            />
            <Avatar name={item.name} url={item.avatarUrl} crop={item.avatarCrop} />
            <span className="of-tile-name">{item.name}</span>
            {item.title ? <span className="of-tile-title">{item.title}</span> : null}
          </label>
        ))}
      </div>
      {shown.length === 0 ? <p className="of-hint">{t("ui.otomeForge.setup.noMatches")}</p> : null}
    </fieldset>
  );
}

function Traits({ traits, onChange }: { traits: string[]; onChange: (traits: string[]) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState("");
  const full = traits.length >= TRAITS_MAX;
  const add = () => {
    const trait = text.trim().slice(0, TRAIT_MAX);
    if (!trait || full || traits.includes(trait)) return;
    onChange([...traits, trait]);
    setText("");
  };
  return (
    <div className="of-field">
      <label className="of-label" htmlFor={id}>
        {t("ui.otomeForge.setup.traitsLabel")}
      </label>
      <div className="of-select-row">
        <input
          id={id}
          className="of-input"
          value={text}
          maxLength={TRAIT_MAX}
          disabled={full}
          placeholder={full ? t("ui.otomeForge.setup.traitsFull") : t("ui.otomeForge.setup.traitsPlaceholder")}
          aria-describedby={`${id}-hint`}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          className="of-icon-button of-glass"
          aria-label={t("ui.otomeForge.setup.traitsAdd")}
          title={t("ui.otomeForge.setup.traitsAdd")}
          disabled={full || !text.trim()}
          onClick={add}
        >
          <Plus size={17} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <p id={`${id}-hint`} className="of-field-hint">
        <span>{t("ui.otomeForge.setup.traitsHint")}</span>
        <span className="of-counter">
          {traits.length} / {TRAITS_MAX}
        </span>
      </p>
      {traits.length ? (
        <ul className="of-chips" aria-label={t("ui.otomeForge.setup.traitsChosen")}>
          {traits.map((trait) => (
            <li key={trait} className="of-trait">
              <span>{trait}</span>
              <button
                type="button"
                className="of-trait-remove"
                aria-label={t("ui.otomeForge.setup.traitsRemove", { trait })}
                onClick={() => onChange(traits.filter((other) => other !== trait))}
              >
                <X size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A new protagonist's picture: the upload, what was chosen, and a way to take it back. */
function PictureField({ name, value, onChange }: { name: string; value: string; onChange: (avatar: string) => void }) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="of-field">
      <span className="of-label">{t("ui.otomeForge.mcQuiz.avatarLegend")}</span>
      <div className="of-inline-actions">
        <Avatar name={name} url={value || null} size={56} />
        <PictureButton
          inputRef={inputRef}
          label={t(value ? "ui.otomeForge.mcQuiz.avatarReplace" : "ui.otomeForge.mcQuiz.avatarUpload")}
          onPicture={onChange}
        />
        {value ? (
          <button
            type="button"
            className="of-button of-button--text of-button--small"
            onClick={() => {
              onChange("");
              // This button leaves with the picture; the upload beside it keeps the focus.
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={14} strokeWidth={2.2} aria-hidden="true" />
            {t("ui.otomeForge.mcQuiz.avatarRemove")}
          </button>
        ) : null}
      </div>
      <p className="of-hint">{t("ui.otomeForge.mcQuiz.avatarHint")}</p>
      <span className="of-visually-hidden" role="status">
        {value ? t("ui.otomeForge.mcQuiz.avatarReady") : ""}
      </span>
    </div>
  );
}

export function ProtagonistStep({ draft, update }: ProtagonistStepProps) {
  const { t } = useTranslation();
  const personas = usePersonaOptions();
  const protagonist = draft.protagonist;
  const filed = draft.imported?.player ?? null;
  const nsfw = intimacyOpen(draft.content);
  const setProtagonist = (patch: Partial<DraftProtagonist>) =>
    update((current) => ({ ...current, protagonist: { ...current.protagonist, ...patch } }));
  const pronouns = (
    <PronounPicker
      legend={t("ui.otomeForge.setup.yourPronouns")}
      value={protagonist.pronouns}
      onChange={(next) => setProtagonist({ pronouns: next })}
    />
  );
  const traitsAndGoal = (
    <>
      <Traits traits={protagonist.traits} onChange={(traits) => setProtagonist({ traits })} />
      <TextField
        label={t("ui.otomeForge.setup.goalLabel")}
        placeholder={t("ui.otomeForge.setup.goalPlaceholder")}
        hint={t("ui.otomeForge.setup.goalHint")}
        rows={3}
        max={GOAL_MAX}
        counter
        value={protagonist.goal}
        onChange={(goal) => setProtagonist({ goal })}
      />
    </>
  );
  return (
    <div className="of-step-body">
      <p className="of-hand of-step-note">{t("ui.otomeForge.setup.protagonistNote")}</p>
      <ChoiceCards<DraftProtagonist["mode"]>
        legend={t("ui.otomeForge.setup.protagonistModeLegend")}
        value={protagonist.mode}
        columns={1}
        choices={[
          {
            value: "persona",
            title: t("ui.otomeForge.setup.protagonistModePersona"),
            description: t("ui.otomeForge.setup.protagonistModePersonaText"),
            Icon: UserRound,
          },
          {
            value: "quiz",
            title: t("ui.otomeForge.setup.protagonistModeQuiz"),
            description: t("ui.otomeForge.setup.protagonistModeQuizText"),
            Icon: UserRoundPen,
          },
          ...(filed
            ? [
                {
                  value: "bible" as const,
                  title: t("ui.otomeForge.setup.protagonistModeBibles"),
                  description: t("ui.otomeForge.setup.protagonistModeBiblesText", { name: filed.name }),
                  Icon: BookUser,
                },
              ]
            : []),
        ]}
        onChange={(mode) => setProtagonist({ mode })}
      />
      {protagonist.mode === "bible" && filed ? (
        <Section title={t("ui.otomeForge.setup.aboutYou")}>
          <div className="of-inline-actions">
            <Avatar name={filed.name} url={filed.portrait ?? null} size={56} />
            <span className="of-member-name">{filed.name}</span>
          </div>
          {pronouns}
          <p className="of-hint">{t("ui.otomeForge.setup.biblesProgressHint")}</p>
        </Section>
      ) : protagonist.mode === "quiz" ? (
        <McQuiz
          value={protagonist}
          onChange={setProtagonist}
          nsfw={nsfw}
          page={protagonist.page}
          onPage={(page) => setProtagonist({ page })}
          basics={
            <>
              <TextField
                label={t("ui.otomeForge.mcQuiz.nameLabel")}
                placeholder={t("ui.otomeForge.mcQuiz.namePlaceholder")}
                max={MC_NAME_MAX}
                value={protagonist.newName}
                onChange={(newName) => setProtagonist({ newName })}
              />
              {pronouns}
              <PictureField
                name={protagonist.newName}
                value={protagonist.avatar}
                onChange={(avatar) => setProtagonist({ avatar })}
              />
            </>
          }
          sheetExtras={traitsAndGoal}
        />
      ) : (
        <>
          {personas.isLoading ? (
            <p className="of-hint" role="status">
              {t("ui.otomeForge.setup.loadingPersonas")}
            </p>
          ) : personas.isError ? (
            <RetryNotice
              message={t("ui.otomeForge.setup.personasFailed")}
              onRetry={() => void personas.refetch()}
              retrying={personas.retrying}
            />
          ) : personas.items.length === 0 ? (
            <div className="of-empty of-glass">
              <UserRound size={22} strokeWidth={1.7} aria-hidden="true" />
              <p>{t("ui.otomeForge.setup.noPersonas")}</p>
              <CheckAgain onCheck={personas.refetch} />
            </div>
          ) : (
            <PersonaGrid
              items={personas.items}
              value={protagonist.personaId}
              onChange={(item) => setProtagonist({ personaId: item.id, name: item.name })}
            />
          )}
          <Section title={t("ui.otomeForge.setup.aboutYou")}>
            {pronouns}
            {traitsAndGoal}
            {nsfw ? <KinksField value={protagonist.kinks} onChange={(kinks) => setProtagonist({ kinks })} /> : null}
          </Section>
        </>
      )}
    </div>
  );
}
