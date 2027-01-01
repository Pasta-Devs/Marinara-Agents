import {
  DEFAULT_LTM_GLOBAL_SETTINGS,
  type LtmExtractionSettingsPatch,
  type LtmGlobalSettings,
  type LtmMode,
  type LtmTrySettingsRequest,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  DEFAULT_LTM_EXTRACTION_MAX_SOURCE_TOKENS,
  DEFAULT_LTM_EXTRACTION_MAX_TOKENS,
  DEFAULT_LTM_EXTRACTION_REASONING_EFFORT,
  DEFAULT_LTM_EXTRACTION_TEMPERATURE,
  DEFAULT_LTM_EXTRACTION_VERBOSITY,
  LTM_RECALL_STYLE_WEIGHTS,
} from "../../../../../shared/src/features/agents/long-term-memory/constants.js";
import { ltmChatMemoriesModeOf } from "../../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";
import { chatMemoriesFlags } from "../chat-memories-mode";
import { nearestRecallPreset, type RecallPreset, type RecallWeights } from "../recall-style";

export const RECALL_WEIGHT_KEYS = [
  "longTermMemorySemanticWeight",
  "longTermMemoryLexicalWeight",
  "longTermMemoryGraphWeight",
  "longTermMemoryKeywordWeight",
] as const;
export type RecallWeightKey = (typeof RECALL_WEIGHT_KEYS)[number];

export type GlobalForm = {
  version: 1;
  longTermMemoryBudgetTokens: number;
  longTermMemoryScoreThreshold: number;
  longTermMemoryRecallContextMessages: number;
  longTermMemoryRecallStyle: RecallPreset | "custom";
  /** The picked style. Moving a weight makes the style above "custom"; this one stays, so the page can still name it. */
  longTermMemoryRecallStyleBase: RecallPreset;
  longTermMemorySemanticWeight: number;
  longTermMemoryLexicalWeight: number;
  longTermMemoryGraphWeight: number;
  longTermMemoryKeywordWeight: number;
  longTermMemoryStopWordsText: string;
  longTermMemoryStopWordsFilterGenerated: boolean;
  longTermMemoryIncludeResolved: boolean;
  longTermMemoryRecallPreamble: string;
  // The client writes only the per-Agent map; the deprecated global switches stay for older Slurp and Noodle.
  longTermMemoryPackageAccess: PackageAccess;
  longTermMemoryHideImportedMessages: boolean;
  longTermMemoryHideTailMessages: number;
  sourcesAvailabilityModes?: ("conversation" | "roleplay" | "game")[];
};
export type PackageAccess = Record<string, { read: boolean; add: boolean }>;
export type InstalledPackage = {
  id: string;
  manifest?: { name?: string; localizations?: Record<string, { name?: string } | undefined> };
};
// The existing-memory window is fixed in code; a stored value stays in the file untouched.
export type ExtractionForm = Required<
  Omit<LtmExtractionSettingsPatch, "existingNoteMaxChunks" | "existingNoteMaxTokens">
> & {
  systemPrompt?: string;
  activePromptTemplateId?: string | null;
};
export type SettingsForms = { global: GlobalForm; extraction: ExtractionForm };
export type PromptTemplate = ExtractionForm["promptTemplates"][number];

export const promptModes: LtmMode[] = ["conversation", "roleplay", "game"];

/** The user's own template a chat type uses, or null for the built-in prompt. */
export function activeTemplate(form: ExtractionForm, mode: LtmMode): PromptTemplate | null {
  const activeId = form.activePromptTemplateIdsByMode[mode];
  return form.promptTemplates.find((template) => template.id === activeId) ?? null;
}

// The recall budget range; the field and its visible hint read the same pair.
export const RECALL_BUDGET_MIN = 128;
export const RECALL_BUDGET_MAX = 16384;

export function same(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function settingsForm(settings: LtmGlobalSettings): GlobalForm {
  const recallStyle = settings.longTermMemoryRecallStyle ?? "balanced";
  const preset = presetWeights(recallStyle === "custom" ? "balanced" : recallStyle);
  // Recall reads stored weights for a custom style only. A named style can still carry an older version's weights in
  // the file; showing those would mark sliders nobody moved as adjusted, and the next slider would save them.
  const weights: RecallWeights =
    recallStyle === "custom"
      ? {
          longTermMemorySemanticWeight: settings.longTermMemorySemanticWeight ?? preset.longTermMemorySemanticWeight,
          longTermMemoryLexicalWeight: settings.longTermMemoryLexicalWeight ?? preset.longTermMemoryLexicalWeight,
          longTermMemoryGraphWeight: settings.longTermMemoryGraphWeight ?? preset.longTermMemoryGraphWeight,
          longTermMemoryKeywordWeight: settings.longTermMemoryKeywordWeight ?? preset.longTermMemoryKeywordWeight,
        }
      : preset;
  const form: GlobalForm = {
    version: 1,
    longTermMemoryBudgetTokens:
      settings.longTermMemoryBudgetTokens ?? DEFAULT_LTM_GLOBAL_SETTINGS.longTermMemoryBudgetTokens,
    longTermMemoryScoreThreshold: settings.longTermMemoryScoreThreshold ?? 0,
    longTermMemoryRecallContextMessages: settings.longTermMemoryRecallContextMessages ?? 4,
    longTermMemoryRecallStyle: recallStyle,
    longTermMemoryRecallStyleBase:
      recallStyle === "custom" ? (settings.longTermMemoryRecallStyleBase ?? nearestRecallPreset(weights)) : recallStyle,
    ...weights,
    longTermMemoryStopWordsText: (settings.longTermMemoryStopWords ?? []).join("\n"),
    longTermMemoryStopWordsFilterGenerated: settings.longTermMemoryStopWordsFilterGenerated ?? true,
    longTermMemoryIncludeResolved: settings.longTermMemoryIncludeResolved ?? false,
    longTermMemoryRecallPreamble: settings.longTermMemoryRecallPreamble ?? "",
    longTermMemoryPackageAccess: sortedAccess(
      Object.fromEntries(
        Object.entries(settings.longTermMemoryPackageAccess ?? {}).flatMap(([id, access]) =>
          access ? [[id, { read: access.read ?? false, add: access.add ?? false }]] : [],
        ),
      ),
    ),
    longTermMemoryHideImportedMessages: settings.longTermMemoryHideImportedMessages ?? false,
    longTermMemoryHideTailMessages: settings.longTermMemoryHideTailMessages ?? 10,
    ...(settings.sourcesAvailabilityModes ? { sourcesAvailabilityModes: settings.sourcesAvailabilityModes } : {}),
  };
  // Custom weights that are exactly the style's own are that style, so putting every slider back leaves a clean form.
  return movedWeights(form).length ? form : applyRecallStyle(form, form.longTermMemoryRecallStyleBase);
}

export function stopWordsFromText(text: string) {
  return Array.from(
    new Set(
      text
        .split(/[\n,]+/)
        .map((word) => word.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

// Rows keep one order, so removing and adding back an Agent leaves the form clean.
export function sortedAccess(access: PackageAccess): PackageAccess {
  return Object.fromEntries(Object.entries(access).sort(([left], [right]) => left.localeCompare(right)));
}

export function globalPayload(form: GlobalForm, saved: GlobalForm | null) {
  const { longTermMemoryStopWordsText, longTermMemoryPackageAccess, longTermMemoryRecallStyleBase, ...settings } = form;
  // A write names only the rows this form shows, plus null for each saved row removed, so an Agent another writer
  // added meanwhile keeps its access.
  const removed = Object.keys(saved?.longTermMemoryPackageAccess ?? {}).filter(
    (id) => !(id in longTermMemoryPackageAccess),
  );
  return {
    ...settings,
    ...(settings.longTermMemoryRecallStyle === "custom" ? { longTermMemoryRecallStyleBase } : {}),
    longTermMemoryStopWords: stopWordsFromText(longTermMemoryStopWordsText),
    longTermMemoryPackageAccess: {
      ...longTermMemoryPackageAccess,
      ...Object.fromEntries(removed.map((id) => [id, null])),
    },
  };
}

export function presetWeights(style: RecallPreset): RecallWeights {
  const weights = LTM_RECALL_STYLE_WEIGHTS[style];
  return {
    longTermMemorySemanticWeight: weights.semanticWeight,
    longTermMemoryLexicalWeight: weights.lexicalWeight,
    longTermMemoryGraphWeight: weights.graphWeight,
    longTermMemoryKeywordWeight: weights.keywordWeight,
  };
}

export function applyRecallStyle(form: GlobalForm, style: RecallPreset): GlobalForm {
  return {
    ...form,
    longTermMemoryRecallStyle: style,
    longTermMemoryRecallStyleBase: style,
    ...presetWeights(style),
  };
}

/** The weights that differ from the picked style's own. */
export function movedWeights(form: GlobalForm): RecallWeightKey[] {
  const preset = presetWeights(form.longTermMemoryRecallStyleBase);
  return RECALL_WEIGHT_KEYS.filter((key) => form[key] !== preset[key]);
}

/** Moves one weight. The last moved weight back in its place makes the form the plain style again. */
export function applyWeight(form: GlobalForm, key: RecallWeightKey, value: number): GlobalForm {
  const next: GlobalForm = { ...form, longTermMemoryRecallStyle: "custom", [key]: value };
  return movedWeights(next).length ? next : applyRecallStyle(form, form.longTermMemoryRecallStyleBase);
}

/**
 * A row that shows only because of the setting above it takes its saved value back when that setting hides it.
 * Otherwise the page could stay unsaved with nothing on it to undo.
 */
export function withoutHiddenEdits(forms: SettingsForms, saved: SettingsForms): SettingsForms {
  return {
    global: forms.global.longTermMemoryHideImportedMessages
      ? forms.global
      : { ...forms.global, longTermMemoryHideTailMessages: saved.global.longTermMemoryHideTailMessages },
    extraction: forms.extraction.autoImportChatSources
      ? forms.extraction
      : {
          ...forms.extraction,
          autoImportReadFrom: saved.extraction.autoImportReadFrom,
          autoImportLeaveMessages: saved.extraction.autoImportLeaveMessages,
        },
  };
}

/** What the Try panel searches with: the page's recall settings, saved or not. */
export function trySettings(form: GlobalForm): LtmTrySettingsRequest["settings"] {
  return {
    longTermMemoryBudgetTokens: form.longTermMemoryBudgetTokens,
    longTermMemoryScoreThreshold: form.longTermMemoryScoreThreshold,
    longTermMemoryRecallContextMessages: form.longTermMemoryRecallContextMessages,
    longTermMemoryRecallStyle: form.longTermMemoryRecallStyle,
    longTermMemorySemanticWeight: form.longTermMemorySemanticWeight,
    longTermMemoryLexicalWeight: form.longTermMemoryLexicalWeight,
    longTermMemoryGraphWeight: form.longTermMemoryGraphWeight,
    longTermMemoryKeywordWeight: form.longTermMemoryKeywordWeight,
    longTermMemoryIncludeResolved: form.longTermMemoryIncludeResolved,
    longTermMemoryRecallPreamble: form.longTermMemoryRecallPreamble,
  };
}

/** Missing fields take their defaults, so `extractionForm({ version: 1 })` is what a reset leaves. */
export function extractionForm(settings: LtmExtractionSettingsPatch): ExtractionForm {
  const resolved = settings as LtmExtractionSettingsPatch & {
    systemPrompt?: string;
    activePromptTemplateId?: string | null;
  };
  return {
    version: 1,
    connectionId: resolved.connectionId ?? null,
    reasoningEffort: resolved.reasoningEffort ?? DEFAULT_LTM_EXTRACTION_REASONING_EFFORT,
    verbosity: resolved.verbosity ?? DEFAULT_LTM_EXTRACTION_VERBOSITY,
    maxOutputTokens: resolved.maxOutputTokens ?? DEFAULT_LTM_EXTRACTION_MAX_TOKENS,
    temperature: resolved.temperature ?? DEFAULT_LTM_EXTRACTION_TEMPERATURE,
    maxSourceTokens: resolved.maxSourceTokens ?? DEFAULT_LTM_EXTRACTION_MAX_SOURCE_TOKENS,
    promptTemplates: resolved.promptTemplates ?? [],
    activePromptTemplateIdsByMode: Object.fromEntries(
      promptModes.map((mode) => [mode, resolved.activePromptTemplateIdsByMode?.[mode] ?? null]),
    ),
    aiKeywordExtraction: resolved.aiKeywordExtraction ?? false,
    finishCutOffAnswers: resolved.finishCutOffAnswers ?? false,
    autoAcceptSafeChanges: resolved.autoAcceptSafeChanges ?? false,
    autoImportChatSources: resolved.autoImportChatSources ?? false,
    autoImportReadFrom: resolved.autoImportReadFrom ?? "messages",
    autoImportLeaveMessages: resolved.autoImportLeaveMessages ?? 0,
    chatImportDetail: resolved.chatImportDetail ?? "standard",
    useExtractionAgentOnGameMode: resolved.useExtractionAgentOnGameMode ?? false,
    ...(resolved.systemPrompt === undefined ? {} : { systemPrompt: resolved.systemPrompt }),
    ...(resolved.activePromptTemplateId === undefined
      ? {}
      : { activePromptTemplateId: resolved.activePromptTemplateId }),
  };
}

export function extractionPayload({
  systemPrompt: _systemPrompt,
  activePromptTemplateId: _activePromptTemplateId,
  ...settings
}: ExtractionForm) {
  // Saving writes the two flags the shown choice stands for, so a stored import-off + accept-on becomes "I add them myself".
  return { ...settings, ...chatMemoriesFlags(ltmChatMemoriesModeOf(settings)) };
}
