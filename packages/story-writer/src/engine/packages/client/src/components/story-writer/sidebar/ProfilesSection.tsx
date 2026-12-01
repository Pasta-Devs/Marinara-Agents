// ──────────────────────────────────────────────
// Story Writer sidebar: profiles, named sets of Writing settings shared by every story
// ──────────────────────────────────────────────
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, Plus, Save, Trash2 } from "lucide-react";
import { useLorebookOptions } from "../../../hooks/use-engine-resources";
import type { PreferencesUpdate } from "../../../hooks/use-story-writer";
import {
  appliedProfile,
  LIMITS,
  profileSettings,
  type ProfileSettings,
  type StoryProfile,
  type StorySettings,
  type StoryWriterPreferences,
} from "../../../lib/story-writer/model";
import { createClientId } from "../../../lib/story-writer/prompt";
import { EntryText, Toggle } from "./fields";

export function ProfilesSection(props: {
  preferences: StoryWriterPreferences;
  onChange: PreferencesUpdate;
  /** The open story's settings; null while none is open. */
  settings: StorySettings | null;
  onApply(settings: ProfileSettings): void;
  onDelete(profile: StoryProfile): void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { preferences, onChange, settings } = props;
  const { profiles, defaultProfileId } = preferences;
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [name, setName] = useState("");
  // Only lorebooks that still exist go into a profile or out of one (#2567): a deleted one could never be unticked
  // under Cast & world again. Until the list has come back, the ids are kept as they are.
  const lorebooks = useLorebookOptions();
  const known = lorebooks.loaded ? new Set(lorebooks.items.map((item) => item.id)) : null;
  const existing = (values: ProfileSettings): ProfileSettings =>
    known ? { ...values, lorebookIds: values.lorebookIds.filter((lorebookId) => known.has(lorebookId)) } : values;
  const chosen =
    profiles.find((profile) => profile.id === chosenId) ??
    profiles.find((profile) => profile.id === defaultProfileId) ??
    profiles[0] ??
    null;
  const edit = (profileId: string, patch: Partial<StoryProfile>, debounce = false) =>
    onChange(
      { profiles: profiles.map((profile) => (profile.id === profileId ? { ...profile, ...patch } : profile)) },
      { debounce },
    );
  const add = () => {
    if (!settings || !name.trim()) return;
    const profile = { id: createClientId("profile"), name: name.trim(), settings: existing(profileSettings(settings)) };
    onChange({ profiles: [...profiles, profile] });
    setChosenId(profile.id);
    setName("");
  };
  return (
    <>
      <p className="sw-hint">{t("profiles.hint")}</p>
      {chosen ? (
        <>
          <div className="sw-field">
            <label className="sw-label" htmlFor={`${id}-pick`}>
              {t("profiles.profile")}
            </label>
            <select
              id={`${id}-pick`}
              className="sw-select"
              value={chosen.id}
              onChange={(event) => setChosenId(event.target.value)}
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.id === defaultProfileId ? t("profiles.optionDefault", { name: profile.name }) : profile.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sw-field">
            <label className="sw-label" htmlFor={`${id}-name`}>
              {t("profiles.name")}
            </label>
            <EntryText
              key={chosen.id}
              id={`${id}-name`}
              value={chosen.name}
              label={t("profiles.name")}
              maxLength={LIMITS.profileName}
              onChange={(next) => edit(chosen.id, { name: next }, true)}
            />
          </div>
          <Toggle
            label={t("profiles.default")}
            hint={t("profiles.defaultHint")}
            checked={chosen.id === defaultProfileId}
            onChange={(checked) => onChange({ defaultProfileId: checked ? chosen.id : null })}
          />
          <div className="sw-button-row">
            <button
              type="button"
              className="sw-button"
              data-variant="primary"
              disabled={!settings}
              onClick={() => {
                if (!settings) return;
                props.onApply(appliedProfile(settings, existing(chosen.settings)));
                toast.success(t("profiles.applied", { name: chosen.name }));
              }}
            >
              <Check size={15} aria-hidden="true" />
              {t("profiles.apply")}
            </button>
            <button
              type="button"
              className="sw-button"
              disabled={!settings}
              onClick={() => {
                if (!settings) return;
                edit(chosen.id, { settings: existing(profileSettings(settings)) });
                toast.success(t("profiles.updated", { name: chosen.name }));
              }}
            >
              <Save size={15} aria-hidden="true" />
              {t("profiles.update")}
            </button>
            <button type="button" className="sw-button" data-variant="danger" onClick={() => props.onDelete(chosen)}>
              <Trash2 size={15} aria-hidden="true" />
              {t("profiles.delete")}
            </button>
          </div>
        </>
      ) : (
        <p className="sw-empty">{t("profiles.empty")}</p>
      )}
      {profiles.length >= LIMITS.profiles ? null : (
        <form
          className="sw-quick-add"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <label className="sw-label" htmlFor={`${id}-new`}>
            {t("profiles.newName")}
          </label>
          <input
            id={`${id}-new`}
            type="text"
            className="sw-input"
            value={name}
            maxLength={LIMITS.profileName}
            placeholder={t("profiles.newNamePlaceholder")}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="sw-button-row">
            <button type="submit" className="sw-button" disabled={!settings || !name.trim()}>
              <Plus size={15} aria-hidden="true" />
              {t("profiles.save")}
            </button>
          </div>
        </form>
      )}
    </>
  );
}
