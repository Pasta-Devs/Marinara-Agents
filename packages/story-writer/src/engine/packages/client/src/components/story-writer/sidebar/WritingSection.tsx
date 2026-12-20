// Story Writer sidebar: the model, chapter and story length, and the prompt
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, RotateCcw } from "lucide-react";
import {
  resolveDefaultConnectionId,
  resolveImageConnectionId,
  type ConnectionOption,
} from "../../../hooks/use-engine-resources";
import {
  DEFAULT_ILLUSTRATION_PROMPT,
  DEFAULT_SYSTEM_PROMPT,
  LIMITS,
  type StorySettings,
} from "../../../lib/story-writer/model";
import { systemPromptOf } from "../../../lib/story-writer/prompt";
import { NumberField, TextField, Toggle, useNumberFormat } from "./fields";

const CHAPTER_PRESETS = [
  { key: "presetShort", words: 1000 },
  { key: "presetMedium", words: 2000 },
  { key: "presetLong", words: 4000 },
] as const;

export function WritingSection(props: {
  settings: StorySettings;
  onChange(patch: Partial<StorySettings>, options?: { immediate?: boolean }): void;
  connections: ConnectionOption[];
  /** Image connections, for Illustrate. */
  imageConnections: ConnectionOption[];
  connectionsLoading: boolean;
  onEditConnection(connectionId: string): void;
  onManageConnections(): void;
  streaming: boolean;
  onStreamingChange(streaming: boolean): void;
  totalWords: number;
}) {
  const { t } = useTranslation();
  const formatNumber = useNumberFormat();
  const selectId = useId();
  const imageSelectId = useId();
  const { settings, onChange, connections, imageConnections } = props;
  const connectionId = resolveDefaultConnectionId(connections, settings.connectionId);
  const imageConnectionId = resolveImageConnectionId(imageConnections, settings.imageConnectionId);
  const target = settings.targetWords;
  const percent = target ? Math.min(100, Math.round((props.totalWords / target) * 100)) : 0;
  return (
    <>
      <div className="sw-field">
        <label className="sw-label" htmlFor={selectId}>
          {t("writing.connection")}
        </label>
        {props.connectionsLoading && connections.length === 0 ? (
          <p className="sw-empty">{t("writing.loadingConnections")}</p>
        ) : connections.length === 0 ? (
          <>
            <p className="sw-hint">{t("writing.noConnections")}</p>
            <div className="sw-button-row">
              <button type="button" className="sw-button" onClick={props.onManageConnections}>
                <ExternalLink size={15} aria-hidden="true" />
                {t("writing.manageConnections")}
              </button>
            </div>
          </>
        ) : (
          <>
            <select
              id={selectId}
              className="sw-select"
              value={connectionId ?? ""}
              aria-describedby={`${selectId}-hint`}
              onChange={(event) => onChange({ connectionId: event.target.value || null }, { immediate: true })}
            >
              {connectionId ? null : <option value="">—</option>}
              {connections.map((connection) => (
                <option key={connection.id} value={connection.id}>
                  {`${connection.isDefault ? t("writing.connectionDefault", { name: connection.name }) : connection.name}${
                    connection.model ? ` · ${connection.model}` : ""
                  }`}
                </option>
              ))}
            </select>
            <div className="sw-button-row">
              <button
                type="button"
                className="sw-button"
                disabled={!connectionId}
                onClick={() => connectionId && props.onEditConnection(connectionId)}
              >
                <ExternalLink size={15} aria-hidden="true" />
                {t("writing.editConnection")}
              </button>
            </div>
            <p id={`${selectId}-hint`} className="sw-hint">
              {t("writing.connectionHint")}
            </p>
          </>
        )}
      </div>

      {/* Never a default: without a choice here, Illustrate sends nothing and costs nothing. */}
      <div className="sw-field">
        <label className="sw-label" htmlFor={imageSelectId}>
          {t("writing.imageConnection")}
        </label>
        {props.connectionsLoading && imageConnections.length === 0 ? (
          <p className="sw-empty">{t("writing.loadingConnections")}</p>
        ) : imageConnections.length === 0 ? (
          <>
            <p className="sw-hint">{t("writing.noImageConnections")}</p>
            <div className="sw-button-row">
              <button type="button" className="sw-button" onClick={props.onManageConnections}>
                <ExternalLink size={15} aria-hidden="true" />
                {t("writing.manageConnections")}
              </button>
            </div>
          </>
        ) : (
          <>
            <select
              id={imageSelectId}
              className="sw-select"
              value={imageConnectionId ?? ""}
              aria-describedby={`${imageSelectId}-hint`}
              onChange={(event) => onChange({ imageConnectionId: event.target.value || null }, { immediate: true })}
            >
              <option value="">{t("writing.imageConnectionNone")}</option>
              {imageConnections.map((connection) => (
                <option key={connection.id} value={connection.id}>
                  {`${connection.name}${connection.model ? ` · ${connection.model}` : ""}`}
                </option>
              ))}
            </select>
            <p id={`${imageSelectId}-hint`} className="sw-hint">
              {t("writing.imageConnectionHint")}
            </p>
          </>
        )}
      </div>

      {imageConnectionId ? (
        <>
          <TextField
            label={t("writing.illustrationPrompt")}
            hint={t("writing.illustrationPromptHint")}
            value={settings.illustrationPrompt}
            maxLength={LIMITS.systemPrompt}
            multiline
            rows={5}
            extra={
              <button
                type="button"
                className="sw-button"
                aria-label={t("writing.resetIllustrationPrompt")}
                disabled={settings.illustrationPrompt === DEFAULT_ILLUSTRATION_PROMPT}
                onClick={() => onChange({ illustrationPrompt: DEFAULT_ILLUSTRATION_PROMPT }, { immediate: true })}
              >
                <RotateCcw size={14} aria-hidden="true" />
                {t("writing.resetPrompt")}
              </button>
            }
            onChange={(illustrationPrompt) => onChange({ illustrationPrompt })}
          />
          <TextField
            label={t("writing.picturePromptPrefix")}
            hint={t("writing.picturePromptPrefixHint")}
            placeholder={t("writing.picturePromptPrefixPlaceholder")}
            value={settings.picturePromptPrefix}
            maxLength={LIMITS.picturePrefix}
            multiline
            rows={2}
            onChange={(picturePromptPrefix) => onChange({ picturePromptPrefix })}
          />
          <TextField
            label={t("writing.pictureNegativePrefix")}
            hint={t("writing.pictureNegativePrefixHint")}
            placeholder={t("writing.pictureNegativePrefixPlaceholder")}
            value={settings.pictureNegativePrefix}
            maxLength={LIMITS.picturePrefix}
            multiline
            rows={2}
            onChange={(pictureNegativePrefix) => onChange({ pictureNegativePrefix })}
          />
          <Toggle
            label={t("writing.pictureReferences")}
            hint={t("writing.pictureReferencesHint")}
            checked={settings.pictureReferences}
            onChange={(pictureReferences) => onChange({ pictureReferences }, { immediate: true })}
          />
        </>
      ) : null}

      {/* "Off (I decide)" keeps the number for when a length is picked again; typing one picks it. */}
      <NumberField
        label={t("writing.chapterLength")}
        extra={<span className="sw-label-extra">{t("writing.wordsUnit")}</span>}
        value={settings.writerDecides ? null : settings.chapterWords}
        min={LIMITS.chapterWords.min}
        max={LIMITS.chapterWords.max}
        step={100}
        placeholder={settings.writerDecides ? t("writing.presetOff") : undefined}
        hint={settings.writerDecides ? t("writing.chapterLengthOffHint") : undefined}
        onCommit={(chapterWords) => chapterWords !== null && onChange({ chapterWords, writerDecides: false })}
      >
        <div className="sw-button-row" role="group" aria-label={t("writing.presetsLabel")}>
          {CHAPTER_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className="sw-chip"
              aria-pressed={!settings.writerDecides && settings.chapterWords === preset.words}
              onClick={() => onChange({ chapterWords: preset.words, writerDecides: false }, { immediate: true })}
            >
              {t("writing.preset", { name: t(`writing.${preset.key}`), words: formatNumber(preset.words) })}
            </button>
          ))}
          <button
            type="button"
            className="sw-chip"
            aria-pressed={settings.writerDecides}
            onClick={() => onChange({ writerDecides: true }, { immediate: true })}
          >
            {t("writing.presetOff")}
          </button>
        </div>
      </NumberField>

      <NumberField
        label={t("writing.targetLength")}
        extra={<span className="sw-label-extra">{t("writing.wordsUnit")}</span>}
        value={target}
        optional
        min={LIMITS.targetWords.min}
        max={LIMITS.targetWords.max}
        step={1000}
        placeholder={t("writing.targetPlaceholder")}
        hint={t("writing.targetHint")}
        onCommit={(targetWords) => onChange({ targetWords })}
      >
        {target ? (
          <>
            <div
              className="sw-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-label={t("writing.targetLength")}
            >
              <span style={{ width: `${percent}%` }} />
            </div>
            <p className="sw-hint">
              {t("writing.targetProgress", {
                written: formatNumber(props.totalWords),
                target: formatNumber(target),
                percent,
              })}
            </p>
          </>
        ) : null}
      </NumberField>

      <Toggle
        label={t("writing.chapterTitles")}
        hint={t("writing.chapterTitlesHint")}
        checked={settings.chapterTitles}
        onChange={(chapterTitles) => onChange({ chapterTitles }, { immediate: true })}
      />

      <TextField
        label={t("writing.continueMessage")}
        hint={t("writing.continueMessageHint")}
        value={settings.continueMessage}
        multiline
        rows={2}
        onChange={(continueMessage) => onChange({ continueMessage })}
      />

      <TextField
        label={t("writing.prompt")}
        hint={t("writing.promptHint")}
        // An unchanged default reads as the prompt the model gets: "the next part" when the writer decides.
        value={systemPromptOf(settings, settings.writerDecides)}
        multiline
        rows={5}
        extra={
          <button
            type="button"
            className="sw-button"
            disabled={settings.systemPrompt === DEFAULT_SYSTEM_PROMPT}
            onClick={() => onChange({ systemPrompt: DEFAULT_SYSTEM_PROMPT }, { immediate: true })}
          >
            <RotateCcw size={14} aria-hidden="true" />
            {t("writing.resetPrompt")}
          </button>
        }
        onChange={(systemPrompt) => onChange({ systemPrompt })}
      />

      <TextField
        label={t("writing.banned")}
        hint={t("writing.bannedHint")}
        placeholder={t("writing.bannedPlaceholder")}
        value={settings.bannedPhrases}
        multiline
        rows={2}
        onChange={(bannedPhrases) => onChange({ bannedPhrases })}
      />

      <Toggle
        label={t("writing.streaming")}
        hint={t("writing.streamingHint")}
        checked={props.streaming}
        onChange={props.onStreamingChange}
      />
    </>
  );
}
