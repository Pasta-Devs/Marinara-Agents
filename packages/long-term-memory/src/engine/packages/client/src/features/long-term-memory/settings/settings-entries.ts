import {
  DEFAULT_LTM_GLOBAL_SETTINGS,
  type LtmExtractionSettingsPatch,
  type LtmGlobalSettings,
  type LtmMode,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { ltmChatMemoriesModeOf } from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import { chatMemoriesLabelKey, chatReadFromLabelKey } from "../chat-memories-mode";
import { selectLtmPluralForm, type useLtmTranslation } from "../localization";
import { recallStyleLabelKey } from "../recall-style";
import {
  RECALL_WEIGHT_KEYS,
  activeTemplate,
  applyWeight,
  extractionForm,
  movedWeights,
  promptModes,
  settingsForm,
  sortedAccess,
  stopWordsFromText,
  type ExtractionForm,
  type GlobalForm,
  type RecallWeightKey,
  type SettingsForms,
} from "./settings-form";

type Translate = ReturnType<typeof useLtmTranslation>["t"];
/** One setting as the page's Undo, "Edited" marks and reset dialogs see it. */
export type SettingEntry = {
  key: string;
  label: string;
  /** Its value in words. */
  text: (forms: SettingsForms) => string;
  /** The forms with this one setting taken from another copy of them. */
  take: (forms: SettingsForms, from: SettingsForms) => SettingsForms;
};

export const promptModeLabelKeys: Record<LtmMode, string> = {
  conversation: "ui.longTermMemory.extractionprompttemplates.conversation",
  roleplay: "ui.longTermMemory.extractionprompttemplates.roleplay",
  game: "ui.longTermMemory.extractionprompttemplates.game",
};
export const weightLabelKeys: Record<RecallWeightKey, string> = {
  longTermMemorySemanticWeight: "ui.longTermMemory.memorysettings.meaningMatch",
  longTermMemoryLexicalWeight: "ui.longTermMemory.memorysettings.exactWordsMatch",
  longTermMemoryGraphWeight: "ui.longTermMemory.memorysettings.linkedMemoriesMatch",
  longTermMemoryKeywordWeight: "ui.longTermMemory.memorysettings.storedKeywordsMatch",
};
export const levelLabelKeys: Record<ExtractionForm["reasoningEffort"], string> = {
  none: "ui.longTermMemory.memorysettings.off",
  low: "ui.longTermMemory.memorysettings.low",
  medium: "ui.longTermMemory.memorysettings.medium",
  high: "ui.longTermMemory.memorysettings.high",
};

export function defaultForms(): SettingsForms {
  return { global: settingsForm(DEFAULT_LTM_GLOBAL_SETTINGS), extraction: extractionForm({ version: 1 }) };
}

export function strictnessText(t: Translate, value: number) {
  return value > 0 ? `${Math.round(value * 100)}%` : t("ui.longTermMemory.memorysettings.off");
}

/** Two decimals, or three when the slider rests between them. A links weight of 0 turns links off. */
export function weightText(t: Translate, key: RecallWeightKey, value: number) {
  if (key === "longTermMemoryGraphWeight" && value === 0) return t("ui.longTermMemory.memorysettings.off");
  return value.toFixed(Math.round(value * 1000) % 10 ? 3 : 2);
}

export function countText(
  t: Translate,
  locale: string,
  what: "messageCount" | "wordCount" | "tokenCount",
  count: number,
) {
  const one = what !== "tokenCount" && selectLtmPluralForm(locale, count) === "one" ? "One" : "";
  return t(`ui.longTermMemory.memorysettings.${what}${one}`, { count: count.toLocaleString(locale) });
}

/** Every setting on the page, in page order. */
export function settingEntries({
  t,
  locale,
  agentIds,
  agentName,
  connectionName,
}: {
  t: Translate;
  locale: string;
  agentIds: string[];
  agentName: (id: string) => string;
  connectionName: (id: string | null) => string;
}): SettingEntry[] {
  const ui = (key: string) => t(`ui.longTermMemory.memorysettings.${key}`);
  const onOff = (on: boolean) => ui(on ? "on" : "off");
  const number = (value: number) => value.toLocaleString(locale);
  const messages = (count: number) => countText(t, locale, "messageCount", count);
  const global = (
    key: string,
    label: string,
    names: Array<keyof GlobalForm>,
    text: (form: GlobalForm) => string,
  ): SettingEntry => ({
    key,
    label,
    text: (forms) => text(forms.global),
    take: (forms, from) => ({
      ...forms,
      global: { ...forms.global, ...Object.fromEntries(names.map((name) => [name, from.global[name]])) },
    }),
  });
  const extraction = (
    key: string,
    label: string,
    names: Array<keyof ExtractionForm>,
    text: (form: ExtractionForm) => string,
  ): SettingEntry => ({
    key,
    label,
    text: (forms) => text(forms.extraction),
    take: (forms, from) => ({
      ...forms,
      extraction: { ...forms.extraction, ...Object.fromEntries(names.map((name) => [name, from.extraction[name]])) },
    }),
  });

  return [
    global("budget", ui("recallBudgetTokens"), ["longTermMemoryBudgetTokens"], (form) =>
      countText(t, locale, "tokenCount", form.longTermMemoryBudgetTokens),
    ),
    global("strictness", ui("scoreThreshold"), ["longTermMemoryScoreThreshold"], (form) =>
      strictnessText(t, form.longTermMemoryScoreThreshold),
    ),
    global("resolved", ui("includeResolvedMemories"), ["longTermMemoryIncludeResolved"], (form) =>
      onOff(form.longTermMemoryIncludeResolved),
    ),
    global(
      "style",
      t("ui.longTermMemory.chatsettings.recallStyle"),
      ["longTermMemoryRecallStyle", "longTermMemoryRecallStyleBase", ...RECALL_WEIGHT_KEYS],
      (form) => {
        const style = t(recallStyleLabelKey(form.longTermMemoryRecallStyleBase));
        return movedWeights(form).length ? t("ui.longTermMemory.memorysettings.styleAdjusted", { style }) : style;
      },
    ),
    ...RECALL_WEIGHT_KEYS.map((key): SettingEntry => ({
      key,
      label: t(weightLabelKeys[key]),
      text: (forms) => weightText(t, key, forms.global[key]),
      take: (forms, from) => ({ ...forms, global: applyWeight(forms.global, key, from.global[key]) }),
    })),
    global("recent", ui("recentMessagesForRecall"), ["longTermMemoryRecallContextMessages"], (form) =>
      messages(form.longTermMemoryRecallContextMessages),
    ),
    global("intro", ui("memoryContextInstructions"), ["longTermMemoryRecallPreamble"], (form) =>
      ui(
        !form.longTermMemoryRecallPreamble.trim()
          ? "textNone"
          : form.longTermMemoryRecallPreamble === DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemoryRecallPreamble
            ? "textDefault"
            : "textYours",
      ),
    ),
    global("stopWords", ui("memoryStopWords"), ["longTermMemoryStopWordsText"], (form) => {
      const count = stopWordsFromText(form.longTermMemoryStopWordsText).length;
      return count ? countText(t, locale, "wordCount", count) : ui("textNone");
    }),
    global(
      "stopKeywords",
      ui("blockStopWordsInGeneratedKeywords"),
      ["longTermMemoryStopWordsFilterGenerated"],
      (form) => onOff(form.longTermMemoryStopWordsFilterGenerated),
    ),
    ...agentIds.map((id): SettingEntry => ({
      key: `agent-${id}`,
      label: agentName(id),
      text: ({ global: form }) => {
        const access = form.longTermMemoryPackageAccess[id];
        return ui(
          !access
            ? "accessNone"
            : access.read && access.add
              ? "accessReadAdd"
              : access.read
                ? "sharingCanRead"
                : access.add
                  ? "sharingCanAdd"
                  : "accessOff",
        );
      },
      take: (forms, from) => {
        const { [id]: _replaced, ...others } = forms.global.longTermMemoryPackageAccess;
        const access = from.global.longTermMemoryPackageAccess[id];
        return {
          ...forms,
          global: {
            ...forms.global,
            longTermMemoryPackageAccess: sortedAccess(access ? { ...others, [id]: access } : others),
          },
        };
      },
    })),
    extraction("chatMemories", ui("memoriesFromChats"), ["autoImportChatSources", "autoAcceptSafeChanges"], (form) =>
      t(chatMemoriesLabelKey(ltmChatMemoriesModeOf(form))),
    ),
    extraction("readFrom", t("ui.longTermMemory.chatsettings.readFrom"), ["autoImportReadFrom"], (form) =>
      t(chatReadFromLabelKey(form.autoImportReadFrom)),
    ),
    extraction("leave", ui("autoImportLeaveMessages"), ["autoImportLeaveMessages"], (form) =>
      messages(form.autoImportLeaveMessages),
    ),
    global("hide", ui("hideImportedMessages"), ["longTermMemoryHideImportedMessages"], (form) =>
      onOff(form.longTermMemoryHideImportedMessages),
    ),
    global("tail", ui("hideTailMessages"), ["longTermMemoryHideTailMessages"], (form) =>
      messages(form.longTermMemoryHideTailMessages),
    ),
    extraction("connection", ui("extractionConnection"), ["connectionId"], (form) => connectionName(form.connectionId)),
    extraction("keywords", ui("aiKeywordExtraction"), ["aiKeywordExtraction"], (form) =>
      onOff(form.aiKeywordExtraction),
    ),
    extraction("game", ui("useExtractionAgentOnGameMode"), ["useExtractionAgentOnGameMode"], (form) =>
      onOff(form.useExtractionAgentOnGameMode),
    ),
    ...promptModes.map((mode): SettingEntry => ({
      key: `prompt-${mode}`,
      label: t("ui.longTermMemory.memorysettings.modePrompt", { mode: t(promptModeLabelKeys[mode]) }),
      text: (forms) =>
        activeTemplate(forms.extraction, mode)?.name ?? t("ui.longTermMemory.extractionprompttemplates.builtInDefault"),
      take: (forms, from) => ({
        ...forms,
        extraction: {
          ...forms.extraction,
          activePromptTemplateIdsByMode: {
            ...forms.extraction.activePromptTemplateIdsByMode,
            [mode]: from.extraction.activePromptTemplateIdsByMode[mode] ?? null,
          },
        },
      }),
    })),
    extraction("effort", ui("reasoningEffort"), ["reasoningEffort"], (form) => t(levelLabelKeys[form.reasoningEffort])),
    extraction("verbosity", ui("verbosity"), ["verbosity"], (form) => t(levelLabelKeys[form.verbosity])),
    extraction("maxOutput", ui("maximumOutputTokens"), ["maxOutputTokens"], (form) => number(form.maxOutputTokens)),
    extraction("temperature", ui("temperature"), ["temperature"], (form) => number(form.temperature)),
    extraction("maxSource", ui("maximumSourceTokens"), ["maxSourceTokens"], (form) => number(form.maxSourceTokens)),
    extraction("cutOff", ui("finishCutOffAnswers"), ["finishCutOffAnswers"], (form) => onOff(form.finishCutOffAnswers)),
  ];
}

/**
 * Equal by content. A shared branch is not walked: every render compares each setting, and serializing all the prompt
 * templates each time delayed typing in them.
 */
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => sameValue(a[key], b[key]));
}

/** The settings that differ between two copies of the forms. A new style counts once, not once more per slider. */
export function changedSettings(entries: SettingEntry[], forms: SettingsForms, against: SettingsForms) {
  const newStyle = forms.global.longTermMemoryRecallStyleBase !== against.global.longTermMemoryRecallStyleBase;
  return entries.filter((entry) => {
    if (entry.key === "style") return newStyle;
    if (newStyle && (RECALL_WEIGHT_KEYS as readonly string[]).includes(entry.key)) return false;
    return !sameValue(entry.take(forms, against), forms);
  });
}

/** One line of a reset: what the setting is now, and what it goes back to. */
export type ResetRow = { key: string; label: string; now: string; next: string };

/**
 * What "Reset to defaults" changes: the saved settings, whatever is edited on the page. It also covers settings that
 * other pages show, so those are listed too when they would change.
 */
export function resetRows({
  t,
  entries,
  saved,
  global,
  extraction,
}: {
  t: Translate;
  entries: SettingEntry[];
  saved: SettingsForms;
  global: LtmGlobalSettings | undefined;
  extraction: LtmExtractionSettingsPatch | undefined;
}): ResetRow[] {
  const defaults = defaultForms();
  const rows = changedSettings(entries, saved, defaults).map((entry) => ({
    key: entry.key,
    label: entry.label,
    now: entry.text(saved),
    next: entry.text(defaults),
  }));
  if (global?.longTermMemoryDebug)
    rows.push({
      key: "debug",
      label: t("ui.longTermMemory.activityview.recordRecallExplanations"),
      now: t("ui.longTermMemory.memorysettings.on"),
      next: t("ui.longTermMemory.memorysettings.off"),
    });
  if (extraction?.chatImportDetail === "detailed")
    rows.push({
      key: "importDetail",
      label: t("ui.longTermMemory.sourcesworkspace.importDetail"),
      now: t("ui.longTermMemory.sourcesworkspace.importDetailDetailed"),
      next: t("ui.longTermMemory.sourcesworkspace.importDetailStandard"),
    });
  if (global?.sourcesAvailabilityModes?.length)
    rows.push({
      key: "availability",
      label: t("ui.longTermMemory.sourcesworkspace.makeMemoriesAvailableIn"),
      now: global.sourcesAvailabilityModes.map((mode) => t(promptModeLabelKeys[mode])).join(", "),
      next: t("ui.longTermMemory.memorysettings.resetColumnDefault"),
    });
  return rows;
}
