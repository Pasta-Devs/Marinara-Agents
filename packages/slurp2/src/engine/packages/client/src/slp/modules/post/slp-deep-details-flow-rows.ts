import type { SlpFlowRow } from "./slp-deep-details-flow";
import { slpSay, type SlpLabel as Label, type SlpLocalize as Localize } from "./slp-deep-details-text";

/* The rows every Deep details step shows: their labels and the builders that fill them. */

export const clip = (text: string | null | undefined, length = 120) => {
  const value = text?.trim().replace(/\s+/gu, " ");
  if (!value) return null;
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
};

export const modelLabel = (model: string | null | undefined, connection: string | null | undefined) =>
  [model, connection].filter(Boolean).join(" · ") || null;

/** Row labels as [locale key, English]. Some reuse the All data view's keys. */
export const ROW = {
  productionStyle: ["ui.slurp.deepDetails.row.productionStyle", "Production style"],
  intentWeights: ["ui.slurp.deepDetails.row.intentWeights", "Intent weights"],
  skippedPosts: ["ui.slurp.deepDetails.row.skippedPosts", "Skipped posts"],
  postsWithoutPictures: ["ui.slurp.deepDetails.row.postsWithoutPictures", "Posts without pictures"],
  workflow: ["ui.slurp.deepDetails.row.workflow", "Workflow"],
  due: ["ui.slurp.deepDetails.row.due", "Due"],
  playerDirection: ["ui.slurp.deepDetails.row.playerDirection", "Player direction"],
  subscribersAskedFor: ["ui.slurp.deepDetails.row.subscribersAskedFor", "Subscribers asked for"],
  campaign: ["ui.slurp.deepDetails.row.campaign", "Campaign"],
  project: ["ui.slurp.deepDetails.row.project", "Project"],
  postNumber: ["ui.slurp.deepDetails.row.postNumber", "Post number"],
  accessSetting: ["ui.slurp.deepDetails.row.accessSetting", "Access setting"],
  intent: ["ui.slurp.deepDetails.row.intent", "Intent"],
  delivery: ["ui.slurp.deepDetails.row.delivery", "Delivery"],
  access: ["ui.slurp.deepDetails.row.access", "Access"],
  format: ["ui.slurp.deepDetails.row.format", "Format"],
  teaser: ["ui.slurp.deepDetails.row.teaser", "Teaser"],
  reusesPictureFrom: ["ui.slurp.deepDetails.row.reusesPictureFrom", "Reuses picture from"],
  place: ["ui.slurp.deepDetails.row.place", "Place"],
  moment: ["ui.slurp.deepDetails.row.moment", "Moment"],
  company: ["ui.slurp.deepDetails.row.company", "Company"],
  camera: ["ui.slurp.deepDetails.row.camera", "Camera"],
  effort: ["ui.slurp.deepDetails.row.effort", "Effort"],
  planAndAngle: ["ui.slurp.deepDetails.row.planAndAngle", "Plan and angle"],
  cardAndMemory: ["ui.slurp.deepDetails.row.cardAndMemory", "Creator card and memory"],
  promptTemplate: ["ui.slurp.deepDetails.row.promptTemplate", "Prompt template"],
  chat: ["ui.slurp.deepDetails.row.chat", "Chat"],
  connection: ["ui.slurp.deepDetails.row.connection", "Connection"],
  temperature: ["ui.slurp.deepDetails.row.temperature", "Temperature"],
  maxTokens: ["ui.slurp.deepDetails.row.maxTokens", "Max tokens"],
  title: ["ui.slurp.deepDetails.row.title", "Title"],
  caption: ["ui.slurp.deepDetails.row.caption", "Caption"],
  scene: ["ui.slurp.deepDetails.row.scene", "Scene"],
  modelImagePrompt: ["ui.slurp.deepDetails.row.modelImagePrompt", "Model image prompt"],
  wardrobe: ["ui.slurp.deepDetails.row.wardrobe", "Wardrobe"],
  rawAnswer: ["ui.slurp.deepDetails.row.rawAnswer", "Raw answer"],
  imageBrief: ["ui.slurp.deepDetails.row.imageBrief", "Image brief"],
  visualContract: ["ui.slurp.deepDetails.row.visualContract", "Visual contract"],
  contentLevel: ["ui.slurp.deepDetails.row.contentLevel", "Content level"],
  source: ["ui.slurp.deepDetails.row.source", "Source"],
  look: ["ui.slurp.deepDetails.row.look", "Look"],
  referenceImages: ["ui.slurp.deepDetails.row.referenceImages", "Reference images"],
  template: ["ui.slurp.deepDetails.row.template", "Template"],
  imageInstructions: ["ui.slurp.deepDetails.row.imageInstructions", "Image instructions"],
  templatePrompt: ["ui.slurp.deepDetails.row.templatePrompt", "Template prompt"],
  profile: ["ui.slurp.deepDetails.row.profile", "Profile"],
  styleText: ["ui.slurp.deepDetails.row.styleText", "Style text"],
  tags: ["ui.slurp.deepDetails.row.tags", "Tags"],
  negativeTags: ["ui.slurp.deepDetails.row.negativeTags", "Negative tags"],
  style: ["ui.slurp.deepDetails.row.style", "Style"],
  styledPrompt: ["ui.slurp.deepDetails.row.styledPrompt", "Styled prompt"],
  draft: ["ui.slurp.deepDetails.row.draft", "Draft"],
  rewriteRules: ["ui.slurp.deepDetails.row.rewriteRules", "Rewrite rules"],
  outcome: ["ui.slurp.deepDetails.row.outcome", "Outcome"],
  reason: ["ui.slurp.deepDetails.row.reason", "Reason"],
  added: ["ui.slurp.deepDetails.row.added", "Added"],
  leftOut: ["ui.slurp.deepDetails.row.leftOut", "Left out"],
  answer: ["ui.slurp.deepDetails.row.answer", "Answer"],
  rewriteStyledAgain: ["ui.slurp.deepDetails.row.rewriteStyledAgain", "Rewrite, styled again"],
  styledTemplate: ["ui.slurp.deepDetails.row.styledTemplate", "Styled template"],
  finalPrompt: ["ui.slurp.deepDetails.section.finalPrompt", "Final prompt"],
  negativePrompt: ["ui.slurp.deepDetails.block.negativePrompt", "Negative prompt"],
  viewpoint: ["ui.slurp.deepDetails.row.viewpoint", "Viewpoint"],
  size: ["ui.slurp.deepDetails.row.size", "Size"],
  fallbackConnection: ["ui.slurp.deepDetails.row.fallbackConnection", "Fallback connection"],
  attempts: ["ui.slurp.deepDetails.row.attempts", "Attempts"],
  servedByFallback: ["ui.slurp.deepDetails.row.servedByFallback", "Served by fallback"],
  providerReceived: ["ui.slurp.deepDetails.block.promptProviderReceived", "Prompt the provider received"],
  lastError: ["ui.slurp.deepDetails.row.lastError", "Last error"],
  file: ["ui.slurp.deepDetails.row.file", "File"],
  error: ["ui.slurp.deepDetails.row.error", "Error"],
  storedImagePrompt: ["ui.slurp.deepDetails.row.storedImagePrompt", "Stored image prompt"],
  retriesSoFar: ["ui.slurp.deepDetails.row.retriesSoFar", "Retries so far"],
  sourcePost: ["ui.slurp.deepDetails.row.sourcePost", "Source post"],
  earlierImageSteps: ["ui.slurp.deepDetails.row.earlierImageSteps", "Appearance, template, style, rewrite"],
  styleProfile: ["ui.slurp.deepDetails.row.styleProfile", "Style profile"],
} as const satisfies Record<string, Label>;

/** The row builders with `t` bound. A label is [locale key, English], and its English is the row's id. */
export function builders(t: Localize) {
  const named = ([key, english]: Label) => ({ id: english, label: slpSay(t, key, english) });
  return {
    say: (key: string, english: string, values?: Record<string, unknown>) => slpSay(t, key, english, values),
    /** A row with its exact text. The text opens only when it says more than the short value. */
    row(
      label: Label,
      text: string | null | undefined,
      options: { value?: string | null; note?: string } = {},
    ): SlpFlowRow {
      const exact = text?.trim() || null;
      const value = options.value === undefined ? clip(exact) : options.value;
      return { ...named(label), value, text: exact && exact !== value ? exact : null, note: options.note ?? null };
    },
    fact: (label: Label, value: string | null | undefined, note?: string): SlpFlowRow => ({
      ...named(label),
      value: value ?? null,
      note: note ?? null,
    }),
    chars: (text: string | null | undefined) =>
      text
        ? t("ui.slurp.deepDetails.flow.characters", { count: text.length, length: text.length.toLocaleString() })
        : null,
    messages: (count: number) => t("ui.slurp.deepDetails.flow.messages", { count }),
  };
}

export const chat = (messages: { role: string; content: string }[]) =>
  messages.map((message) => `### ${message.role}\n${message.content}`).join("\n\n");
