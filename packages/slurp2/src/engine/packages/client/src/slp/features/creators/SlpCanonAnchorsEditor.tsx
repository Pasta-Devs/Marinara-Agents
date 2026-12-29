import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { showConfirmDialog } from "../../../lib/app-dialogs";
import { useSlurpUIStore } from "../../base/state/slp-package-store";
import { textareaClass } from "../../modules/post/SlpPostHelpers";
import { errorMessage } from "../../modules/settings/slp-backstage-format";
import { ChipListInput, ChoiceSetting } from "../../modules/settings/SlpSettingsInputs";
import { useSlurpSettings } from "../settings/slp-settings-contract";
import { accentButton, noteClass, quietButton } from "./slp-creator-classes";
import { useSlurpCanonAnchorMutations, useSlurpCanonAnchors } from "./slp-canon-anchor-hooks";
import { slpCanonAnchorDraft, slpCanonAnchorsFromDraft, type SlpCanonAnchorDraft } from "./slp-canon-anchor-text";

const LIST_FIELDS = ["people", "places", "work", "objects", "habits", "runningJokes"] as const;
/** The draft keeps one entry per line, so the chip editor and the text parser share one format. */
const entries = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
const HEAT_LEVELS = [0, 1, 2, 3] as const;
const ERAS = ["modern", "historical", "fantasy", "scifi", "other"] as const;
const WORLD_TEXT = ["worldDevice", "worldMoney", "worldFestivals"] as const;
/** The setting's default and its highest value (`lifeDetailsMax` on the server). */
const LIST_MAX_DEFAULT = 6;
const LIST_MAX_HIGHEST = 30;

/**
 * What Slurp took from this Creator's card, editable: the facts that always hold (in every post,
 * Story and chat) and the life details post ideas are built from. An extraction can miss a person
 * or invent a habit; this is where the player fixes it. Saved edits are kept when the card changes.
 */
export function SlpCanonAnchorsEditor({
  creatorId,
  onClose,
}: {
  creatorId: string;
  /** Closes the surface around the editor, for the way to the setting that limits the lists; false when it stays open. */
  onClose: () => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const setNavigation = useSlurpUIStore((store) => store.setNavigation);
  const listMax = useSlurpSettings().data?.lifeDetailsMax ?? LIST_MAX_DEFAULT;
  const query = useSlurpCanonAnchors(creatorId);
  const { save, reread } = useSlurpCanonAnchorMutations(creatorId);
  const [draft, setDraft] = useState<SlpCanonAnchorDraft>(() => slpCanonAnchorDraft(null));
  const state = query.data;
  useEffect(() => {
    if (state) setDraft(slpCanonAnchorDraft(state.anchors));
  }, [state]);
  if (query.isError) return <p className={noteClass}>{t("ui.slurp.canonAnchors.loadFailed")}</p>;
  if (!state) return <p className={noteClass}>{t("ui.slurp.settings.loading", { defaultValue: "Loading…" })}</p>;
  const busy = save.isPending || reread.isPending;
  const status = !state.hasCard
    ? t("ui.slurp.canonAnchors.noCard")
    : !state.read
      ? t("ui.slurp.canonAnchors.notRead")
      : !state.current
        ? t("ui.slurp.canonAnchors.stale")
        : state.edited
          ? t("ui.slurp.canonAnchors.edited")
          : t("ui.slurp.canonAnchors.extracted");
  const onSave = () =>
    save.mutate(slpCanonAnchorsFromDraft(draft, state.anchors?.palette ?? {}, state.anchors?.niches), {
      onSuccess: () => toast.success(t("ui.slurp.canonAnchors.saved")),
      onError: (error) => toast.error(errorMessage(error)),
    });
  // A list keeps what it holds when the setting is lowered; at or over the limit it takes no more.
  const full = [draft.essentials, ...LIST_FIELDS.map((field) => draft[field])].some(
    (text) => entries(text).length >= listMax,
  );
  const openLimit = async () => {
    const unsaved = JSON.stringify(draft) !== JSON.stringify(slpCanonAnchorDraft(state.anchors));
    if (
      unsaved &&
      !(await showConfirmDialog({
        title: t("ui.slurp.settings.creators.unsavedTitle"),
        message: t("ui.slurp.canonAnchors.unsaved"),
        confirmLabel: t("ui.slurp.settings.creators.discardChanges"),
        cancelLabel: t("ui.slurp.actions.cancel"),
      }))
    )
      return;
    if (!(await onClose())) return;
    setNavigation({ mode: "creator-settings", section: "basic", target: "general", settingKey: "lifeDetailsMax" });
  };
  const onReread = () =>
    reread.mutate(undefined, {
      onSuccess: () => toast.success(t("ui.slurp.canonAnchors.rereadQueued")),
      onError: (error) => toast.error(errorMessage(error)),
    });
  return (
    <section className="space-y-3" aria-labelledby={`canon-anchors-${creatorId}`}>
      <h3 id={`canon-anchors-${creatorId}`} className="text-sm font-bold">
        {t("ui.slurp.canonAnchors.title")}
      </h3>
      <p className={noteClass}>
        {t("ui.slurp.canonAnchors.detail")} {status}
      </p>
      {full && listMax < LIST_MAX_HIGHEST && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 text-xs leading-5 text-[var(--slurp-muted)]">
            {t("ui.slurp.canonAnchors.full", { max: listMax })}
          </p>
          <button type="button" onClick={() => void openLimit()} className={quietButton}>
            {t("ui.slurp.canonAnchors.fullAction")}
          </button>
        </div>
      )}
      <ChipListInput
        label={t("ui.slurp.canonAnchors.essentials")}
        values={entries(draft.essentials)}
        disabled={busy || !state.hasCard}
        max={listMax}
        maxLength={140}
        wrap
        onChange={(values) => setDraft((current) => ({ ...current, essentials: values.join("\n") }))}
        placeholder={t("ui.slurp.canonAnchors.essentialsPlaceholder")}
      />
      <div className="grid gap-3 lg:grid-cols-2">
        {LIST_FIELDS.map((field) => (
          <ChipListInput
            key={field}
            label={t(`ui.slurp.canonAnchors.${field}`)}
            values={entries(draft[field])}
            disabled={busy || !state.hasCard}
            max={listMax}
            // A person is "Name - relation": two entries of sixty.
            maxLength={field === "people" ? undefined : 60}
            onChange={(values) => setDraft((current) => ({ ...current, [field]: values.join("\n") }))}
            placeholder={t(`ui.slurp.canonAnchors.${field}Placeholder`)}
          />
        ))}
      </div>
      {/* Routine is time + activity pairs, one per line: text, not chips. */}
      <label className="block space-y-1">
        <span className="text-xs font-semibold">{t("ui.slurp.canonAnchors.routine")}</span>
        <textarea
          rows={3}
          disabled={busy || !state.hasCard}
          value={draft.routine}
          onChange={(event) => setDraft((current) => ({ ...current, routine: event.target.value }))}
          placeholder={t("ui.slurp.canonAnchors.routinePlaceholder")}
          className={`${textareaClass} !min-h-0`}
        />
      </label>
      <div className="grid gap-3 lg:grid-cols-2">
        {(["heatMin", "heatMax"] as const).map((field) => (
          <ChoiceSetting
            key={field}
            label={t(`ui.slurp.canonAnchors.${field}`)}
            options={HEAT_LEVELS.map((level) => ({
              value: String(level) as "0" | "1" | "2" | "3",
              label: t(`ui.slurp.canonAnchors.heat${level}`),
            }))}
            value={String(draft[field]) as "0" | "1" | "2" | "3"}
            disabled={busy || !state.hasCard}
            onChange={(level) => setDraft((current) => ({ ...current, [field]: Number(level) }))}
          />
        ))}
      </div>
      <ChoiceSetting
        label={t("ui.slurp.canonAnchors.worldEra")}
        options={ERAS.map((era) => ({ value: era, label: t(`ui.slurp.canonAnchors.era.${era}`) }))}
        value={
          (ERAS as readonly string[]).includes(draft.worldEra) ? (draft.worldEra as (typeof ERAS)[number]) : "modern"
        }
        disabled={busy || !state.hasCard}
        onChange={(era) => setDraft((current) => ({ ...current, worldEra: era }))}
      />
      {draft.worldEra !== "modern" && (
        <div className="grid gap-3 lg:grid-cols-3">
          {WORLD_TEXT.map((field) => (
            <ChipListInput
              key={field}
              label={t(`ui.slurp.canonAnchors.${field}`)}
              values={entries(draft[field])}
              disabled={busy || !state.hasCard}
              max={field === "worldFestivals" ? 4 : 1}
              maxLength={60}
              onChange={(values) => setDraft((current) => ({ ...current, [field]: values.join("\n") }))}
              placeholder={t(`ui.slurp.canonAnchors.${field}Placeholder`)}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onSave} disabled={busy || !state.hasCard} className={accentButton}>
          {t("ui.slurp.canonAnchors.save")}
        </button>
        <button type="button" onClick={onReread} disabled={busy || !state.hasCard} className={quietButton}>
          {t("ui.slurp.canonAnchors.reread")}
        </button>
      </div>
    </section>
  );
}
