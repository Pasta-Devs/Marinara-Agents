// Otome Hearth setup, step 1: the premise, the Engine lorebooks for its world (#2637), the story's language, how it's
// written, banned phrases and an optional title. "Surprise me" asks the model for a premise (POST /premise/suggest) and
// can be undone. #2925: a Bibles file saved from another story's Your cast can be imported here; its love interests
// and protagonist then fill the cast and You steps (POST /bibles/read checks it first).
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { Dices, Undo2, Upload, X } from "lucide-react";
import { otomeErrorCode, useOtomeApi } from "../../api";
import { OWN_BANNED_PHRASES_MAX } from "../../shared/banned-phrases";
import { BIBLE_FILE_BYTES_MAX, bibleFileProblem, type BibleFile } from "../../shared/bible-file";
import {
  LANGUAGE_MAX,
  LANGUAGE_SUGGESTIONS,
  PREMISE_MAX,
  TITLE_MAX,
  withImportedBibles,
  withoutImportedBibles,
  type SetupDraft,
} from "./draft";
import { LorebookPicker, Section, Switch, TextField } from "./parts";

/** What `error` holds when there is no connection to ask (any other failure is kept as it was thrown). */
const NO_CONNECTION = Symbol("no connection");

interface PremiseStepProps {
  draft: SetupDraft;
  update: (change: (draft: SetupDraft) => SetupDraft) => void;
  /** The connection "Surprise me" asks: the draft's planning connection, else its story one. */
  connectionId: string;
}

/** #2925: Import Bibles, and what the file brought, with a button to set it aside again. */
function BiblesImport({ draft, update }: Pick<PremiseStepProps, "draft" | "update">) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const imported = draft.imported;
  // Counts imports: Remove the file and leaving this step move it on, so an import still being read then is dropped
  // when it arrives instead of bringing back a file the player set aside.
  const importing = useRef(0);
  useEffect(
    () => () => {
      importing.current += 1;
    },
    [],
  );

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setProblem(null);
    if (file.size > BIBLE_FILE_BYTES_MAX) {
      setProblem(t("ui.otomeForge.setup.biblesInvalid"));
      return;
    }
    const turn = ++importing.current;
    const dropped = () => turn !== importing.current;
    setBusy(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        if (!dropped()) setProblem(t("ui.otomeForge.setup.biblesUnreadable"));
        return;
      }
      if (dropped()) return;
      const wrong = bibleFileProblem(parsed);
      if (wrong) {
        setProblem(wrong === "newer" ? t("ui.otomeForge.setup.biblesNewer") : t("ui.otomeForge.setup.biblesNotBibles"));
        return;
      }
      const { bibles } = await otome.post<{ bibles: BibleFile }>("/bibles/read", { file: parsed });
      if (!dropped()) update((current) => withImportedBibles(current, bibles));
    } catch (failure) {
      if (dropped()) return;
      setProblem(
        otomeErrorCode(failure) === "bad-request"
          ? t("ui.otomeForge.setup.biblesInvalid")
          : otome.errorMessage(failure),
      );
    } finally {
      setBusy(false);
    }
  };

  const onRemove = () => {
    importing.current += 1;
    update(withoutImportedBibles);
  };

  return (
    <Section title={t("ui.otomeForge.setup.biblesImportTitle")} hint={t("ui.otomeForge.setup.biblesImportHint")}>
      <div className="of-inline-actions">
        <label className="of-button of-button--quiet of-button--small of-glass of-file-button">
          <input
            className="of-visually-hidden"
            type="file"
            accept="application/json,.json"
            aria-disabled={busy}
            onChange={(event) => void onImport(event)}
          />
          <Upload className={busy ? "of-pulse" : undefined} size={15} strokeWidth={2} aria-hidden="true" />
          {busy ? t("ui.otomeForge.setup.biblesImporting") : t("ui.otomeForge.setup.biblesImport")}
        </label>
        {imported ? (
          <button type="button" className="of-button of-button--text of-button--small" onClick={onRemove}>
            <X size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.setup.biblesRemove")}
          </button>
        ) : null}
      </div>
      <div className="of-live" role="status" aria-live="polite">
        {problem ? (
          <p className="of-notice of-notice--error">{problem}</p>
        ) : imported ? (
          <p className="of-hint">
            {imported.player
              ? t("ui.otomeForge.setup.biblesImportedWithYou", {
                  count: imported.lis.length,
                  name: imported.player.name,
                })
              : t("ui.otomeForge.setup.biblesImported", { count: imported.lis.length })}
          </p>
        ) : null}
      </div>
      <p className="of-hint">{t("ui.otomeForge.setup.biblesProgressHint")}</p>
    </Section>
  );
}

export function PremiseStep({ draft, update, connectionId }: PremiseStepProps) {
  const { t } = useTranslation();
  const otome = useOtomeApi();
  const [busy, setBusy] = useState(false);
  // #2594: kept as it was thrown and put into words when shown, so a provider failure names its connection once the
  // connection list is here.
  const [error, setError] = useState<unknown>(null);
  const [previous, setPrevious] = useState<string | null>(null);
  const id = useId();
  // The premise as it is now, or null once this step has closed (the player moved on, or Start over remounted it), so a
  // suggestion that arrives late never replaces what the player wrote meanwhile.
  const livePremise = useRef<string | null>(draft.premise);
  const liveCentralMystery = useRef(draft.centralMystery);
  useEffect(() => {
    livePremise.current = draft.premise;
    liveCentralMystery.current = draft.centralMystery;
  }, [draft.premise, draft.centralMystery]);
  useEffect(
    () => () => {
      livePremise.current = null;
    },
    [],
  );

  const surprise = async () => {
    if (busy) return;
    if (!connectionId) {
      setError(NO_CONNECTION);
      return;
    }
    const before = draft.premise;
    const requestedMystery = draft.centralMystery;
    setBusy(true);
    setError(null);
    try {
      const { premise } = await otome.post<{ premise: string }>("/premise/suggest", {
        language: draft.language.trim() || "English",
        connectionId,
        // #2594: which Settings slot it is, so a provider failure names Story when Planning was left as Story's.
        job: connectionId === draft.connections.structured ? "structured" : "narration",
        centralMystery: requestedMystery,
      });
      if (livePremise.current !== before || liveCentralMystery.current !== requestedMystery) return;
      setPrevious(before);
      update((current) => ({ ...current, premise: premise.slice(0, PREMISE_MAX) }));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="of-step-body">
      <p className="of-hand of-step-note">{t("ui.otomeForge.setup.premiseNote")}</p>
      <TextField
        label={t("ui.otomeForge.setup.premiseLabel")}
        placeholder={t("ui.otomeForge.setup.premisePlaceholder")}
        rows={7}
        max={PREMISE_MAX}
        counter
        value={draft.premise}
        onChange={(premise) => update((current) => ({ ...current, premise }))}
      />
      <div className="of-inline-actions">
        <button
          type="button"
          className="of-button of-button--quiet of-glass of-button--small"
          aria-disabled={busy}
          aria-describedby={`${id}-surprise`}
          onClick={() => void surprise()}
        >
          <Dices className={busy ? "of-pulse" : undefined} size={16} strokeWidth={2} aria-hidden="true" />
          {busy ? t("ui.otomeForge.setup.surpriseBusy") : t("ui.otomeForge.setup.surprise")}
        </button>
        {previous !== null && !busy ? (
          <button
            type="button"
            className="of-button of-button--text of-button--small"
            onClick={() => {
              update((current) => ({ ...current, premise: previous }));
              setPrevious(null);
            }}
          >
            <Undo2 size={15} strokeWidth={2} aria-hidden="true" />
            {t("ui.otomeForge.setup.surpriseUndo")}
          </button>
        ) : null}
      </div>
      <p id={`${id}-surprise`} className="of-hint">
        {t("ui.otomeForge.setup.surpriseHint")}
      </p>
      <div role="status" aria-live="polite" className="of-live">
        {error ? (
          <p className="of-notice of-notice--error">
            {error === NO_CONNECTION ? t("ui.otomeForge.errors.noConnection") : otome.errorMessage(error)}
          </p>
        ) : null}
      </div>
      <Switch
        label={t("ui.otomeForge.setup.centralMysteryLabel")}
        hint={t("ui.otomeForge.setup.centralMysteryHint")}
        checked={draft.centralMystery}
        onChange={(centralMystery) => update((current) => ({ ...current, centralMystery }))}
      />
      <LorebookPicker
        value={draft.lorebookIds}
        onChange={(lorebookIds) => update((current) => ({ ...current, lorebookIds }))}
      />
      <TextField
        label={t("ui.otomeForge.setup.languageLabel")}
        hint={t("ui.otomeForge.setup.languageHint")}
        list={`${id}-languages`}
        max={LANGUAGE_MAX}
        value={draft.language}
        onChange={(language) => update((current) => ({ ...current, language }))}
      />
      <datalist id={`${id}-languages`}>
        {LANGUAGE_SUGGESTIONS.map((language) => (
          <option key={language} value={language} />
        ))}
      </datalist>
      <TextField
        label={t("ui.otomeForge.setup.writingStyleLabel")}
        hint={t("ui.otomeForge.setup.writingStyleHint")}
        placeholder={t("ui.otomeForge.setup.writingStylePlaceholder")}
        rows={3}
        value={draft.writingStyle}
        onChange={(writingStyle) => update((current) => ({ ...current, writingStyle }))}
      />
      <TextField
        label={t("ui.otomeForge.settings.bannedPhrasesLabel")}
        hint={t("ui.otomeForge.settings.bannedPhrasesHint")}
        placeholder={t("ui.otomeForge.settings.bannedPhrasesPlaceholder")}
        rows={3}
        max={OWN_BANNED_PHRASES_MAX}
        counter
        value={draft.bannedPhrases}
        onChange={(bannedPhrases) => update((current) => ({ ...current, bannedPhrases }))}
      />
      <TextField
        label={t("ui.otomeForge.setup.titleLabel")}
        hint={t("ui.otomeForge.setup.titleHint")}
        max={TITLE_MAX}
        value={draft.title}
        onChange={(title) => update((current) => ({ ...current, title }))}
      />
      <BiblesImport draft={draft} update={update} />
    </div>
  );
}
