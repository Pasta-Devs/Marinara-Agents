import { z } from "zod";
import type { LongTermMemoryRecallStyle } from "../constants.js";
import type { LtmRecallSettingKey } from "../runtime-settings.js";
import { ltmResolvedGlobalSettingsSchema } from "./settings.js";

const idSchema = z.string().min(1).max(200);

/** "Try these settings": the page's unsaved recall settings, and the chat message to search with. */
export const ltmTrySettingsRequestSchema = z
  .object({
    /** Left out: the chat with the newest message. */
    chatId: idSchema.optional(),
    /** A message already in the chat. Left out with no `text`: the user's latest message. */
    messageId: idSchema.optional(),
    /** With `messageId`: the logged reply to compare with, when the message has had more than one. */
    operationId: idSchema.optional(),
    /** A message the user typed, searched as if it were sent next. */
    text: z.string().max(20_000).optional(),
    settings: ltmResolvedGlobalSettingsSchema
      .pick({
        longTermMemoryBudgetTokens: true,
        longTermMemoryScoreThreshold: true,
        longTermMemoryRecallContextMessages: true,
        longTermMemoryRecallStyle: true,
        longTermMemorySemanticWeight: true,
        longTermMemoryLexicalWeight: true,
        longTermMemoryGraphWeight: true,
        longTermMemoryKeywordWeight: true,
        longTermMemoryIncludeResolved: true,
        longTermMemoryRecallPreamble: true,
      })
      .strict(),
  })
  .strict()
  .refine((request) => request.messageId === undefined || request.text === undefined, {
    message: "Choose a message or type one, not both.",
  });
export type LtmTrySettingsRequest = z.infer<typeof ltmTrySettingsRequestSchema>;

export type LtmTryMemory = {
  noteId: string;
  /** Null when the memory was deleted since. */
  title: string | null;
  /** How well it matches, 0 to 1. */
  relevance: number;
  /** Below the strictness, and added because a link leads to it. */
  linked: boolean;
};

/** Why a memory is not added: too weak a match, no room in the budget, and so on. */
export type LtmTryReason = "threshold" | "room" | "duplicate" | "resolved" | "archived" | "deleted" | "unmatched";
export type LtmTryLeftOut = LtmTryMemory & { reason: LtmTryReason };

export type LtmTrySettingsResult = {
  /** Newest first. */
  chats: Array<{ id: string; name: string; ownSettings: boolean }>;
  chat: {
    id: string;
    /** The recall settings the chat sets itself. */
    own: LtmRecallSettingKey[];
    /** The changed settings that do not reach this chat, because it uses its own. */
    unaffected: LtmRecallSettingKey[];
    /** What the chat would use once the page is saved. */
    settings: {
      budgetTokens: number;
      scoreThreshold: number;
      recallStyle: LongTermMemoryRecallStyle;
      contextMessages: number;
      includeResolved: boolean;
    };
  } | null;
  /** The user's newest messages the AI can see, newest first, plus the requested one. */
  messages: Array<{ id: string; number: number; at: string }>;
  /** The requested message is no longer in the chat, so the latest one was used. */
  messageMissing: boolean;
  /** Null when there is nothing to search with yet. */
  message: {
    /** Null for a typed message. */
    id: string | null;
    number: number | null;
    role: string;
    characterId: string | null;
    text: string;
    /** How many earlier messages are searched with it. */
    before: number;
    replyNumber: number | null;
    /** A searched message is hidden now: whether it was when the reply was written is not known. */
    hiddenSince: boolean;
  } | null;
  /** The character the search answers for, when the chat's characters reply one at a time. */
  replyAs: string | null;
  result: {
    memories: LtmTryMemory[];
    usedTokens: number;
    maxTokens: number;
    /** The closest memories that were not added. */
    next: LtmTryLeftOut[];
  } | null;
  /**
   * What the result is compared with: the saved settings when the changes reach this chat, else what the logged reply
   * to this message got. Null when no change reaches this chat and no reply is logged, or when the log lists only some
   * of that reply's memories: the others would read as newly added.
   */
  compared: {
    with: "saved" | "reply";
    memories: LtmTryMemory[];
    usedTokens: number;
    maxTokens: number;
    /** Its memories that the result leaves out. */
    dropped: LtmTryLeftOut[];
  } | null;
};
