import {
  LTM_CHAT_MEMORIES_MODES,
  LTM_CHAT_READ_FROM,
  type LtmChatMemoriesMode,
  type LtmChatReadFrom,
} from "../../../../shared/src/features/agents/long-term-memory/runtime-settings.js";

export const chatMemoriesModes = LTM_CHAT_MEMORIES_MODES;

const labelKeys = {
  manual: "ui.longTermMemory.chatsettings.chatMemoriesManual",
  review: "ui.longTermMemory.chatsettings.chatMemoriesReview",
  save: "ui.longTermMemory.chatsettings.chatMemoriesSave",
} as const;
const descriptionKeys = {
  manual: "ui.longTermMemory.chatsettings.chatMemoriesManualDescription",
  review: "ui.longTermMemory.chatsettings.chatMemoriesReviewDescription",
  save: "ui.longTermMemory.chatsettings.chatMemoriesSaveDescription",
} as const;

export const chatReadFromOptions = LTM_CHAT_READ_FROM;
const readFromLabelKeys = {
  messages: "ui.longTermMemory.chatsettings.readFromMessages",
  summaries: "ui.longTermMemory.chatsettings.readFromSummaries",
} as const;
const readFromDescriptionKeys = {
  messages: "ui.longTermMemory.chatsettings.readFromMessagesDescription",
  summaries: "ui.longTermMemory.chatsettings.readFromSummariesDescription",
} as const;
export const chatReadFromLabelKey = (readFrom: LtmChatReadFrom) => readFromLabelKeys[readFrom];
export const chatReadFromDescriptionKey = (readFrom: LtmChatReadFrom) => readFromDescriptionKeys[readFrom];

export const chatMemoriesLabelKey = (mode: LtmChatMemoriesMode) => labelKeys[mode];
export const chatMemoriesDescriptionKey = (mode: LtmChatMemoriesMode) => descriptionKeys[mode];

/** The two stored extraction booleans a mode stands for. */
export const chatMemoriesFlags = (mode: LtmChatMemoriesMode) => ({
  autoImportChatSources: mode !== "manual",
  autoAcceptSafeChanges: mode === "save",
});
