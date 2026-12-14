/** Read a metadata value that the Engine stores as a JSON string or hands over as an object. */
function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== "string" || !value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

type ChatModelPick = {
  connectionId: string;
  model: string;
  name?: string;
  maxContext?: number;
  maxTokensOverride?: number;
};

/** A trimmed string of 1 to `max` characters, or null. */
function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
}

/**
 * The pick as the Engine's chatModelChoiceSchema reads it: one malformed field (a null limit, an empty name)
 * drops the whole pick, so the call uses the saved Model as the chat does. An absent optional field is fine.
 */
function readPick(value: unknown): ChatModelPick | null {
  const raw = asRecord(value);
  const connectionId = boundedText(raw.connectionId, 200);
  const model = boundedText(raw.model, 512);
  if (!connectionId || !model) return null;
  const pick: ChatModelPick = { connectionId, model };
  if (raw.name !== undefined) {
    const name = boundedText(raw.name, 200);
    if (!name) return null;
    pick.name = name;
  }
  for (const key of ["maxContext", "maxTokensOverride"] as const) {
    if (raw[key] === undefined) continue;
    const limit = raw[key];
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1) return null;
    pick[key] = limit;
  }
  return pick;
}

/**
 * Apply the chat's own model pick (a catalog model chosen in the model selector and not saved) to the chat's
 * Model, as the Engine's readChatModelOverride and applyChatModelOverride do for a chat reply: the pick runs on
 * the Model's key and endpoint, takes the catalog limits, and every other setting goes back to its neutral
 * default. A pick that belongs to another Model is stale, and a connection that is not the chat's Model is left
 * as it is. Without this a call answered with the saved Model's model (Pasta-Devs/Marinara-Engine#10793).
 */
export function applyChatModelPick<T extends { id: string }>(
  chat: { connectionId?: string | null; metadata?: unknown },
  connection: T,
): T {
  const pick = readPick(asRecord(chat.metadata).modelOverride);
  if (!pick || pick.connectionId !== chat.connectionId || connection.id !== chat.connectionId) return connection;
  return {
    ...connection,
    defaultParameters: null,
    promptPresetId: null,
    enableCaching: "false",
    anthropicExtendedCacheTtl: "false",
    cachingAtDepth: 5,
    openrouterProvider: null,
    claudeFastMode: "false",
    maxStateTokens: null,
    name: pick.name ?? pick.model,
    model: pick.model,
    maxContext: pick.maxContext ?? 128000,
    maxTokensOverride: pick.maxTokensOverride ?? null,
  };
}

/** The Engine's NON_CHAT_PROVIDERS: Models that cannot answer a chat request. */
const NON_CHAT_PROVIDERS = new Set(["image_generation", "video_generation", "audio_generation", "audio", "decision"]);

/**
 * The Model a call answers with: the one picked as Call model in the chat's Calls settings, or, when none is picked or
 * it was deleted or cannot chat, the chat's own Model with the chat's model pick. A picked Model is used as saved.
 * `connection` is null when the chat's Model is not saved (the Local Model, or a deleted Model).
 */
export async function resolveCallConnection<T extends { id: string; provider: string }>(
  connections: { getWithKey(id: string): Promise<T | null> },
  chat: { connectionId?: string | null; metadata?: unknown },
): Promise<{ connectionId: string; connection: T | null } | null> {
  const pickedId = boundedText(asRecord(chat.metadata).conversationCallConnectionId, 200);
  const picked = pickedId ? await connections.getWithKey(pickedId) : null;
  if (picked && !NON_CHAT_PROVIDERS.has(picked.provider)) return { connectionId: picked.id, connection: picked };
  if (!chat.connectionId) return null;
  const saved = await connections.getWithKey(chat.connectionId);
  return { connectionId: chat.connectionId, connection: saved ? applyChatModelPick(chat, saved) : null };
}

const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "maximum"];

/** A saved reasoning effort: a level, "none" for Off (the Engine saves Off as null), or undefined when unset. */
function readEffort(value: unknown): string | undefined {
  if (value === null || value === "none") return "none";
  return typeof value === "string" && EFFORT_LEVELS.includes(value) ? value : undefined;
}

export type CallReasoning = {
  reasoningEffort?: "none" | "low" | "medium" | "high" | "xhigh" | "max";
  enableThinking?: boolean;
};

/**
 * What a call sends for reasoning. Call reasoning in the chat's Calls settings wins. Unset (its null is "Same as this
 * chat", not Off), the call thinks as the chat's replies do: the chat's own setting, then the Model's, then the Engine's
 * default, maximum. Codex keeps its own level when nothing is saved and has no Off (the Engine's
 * keepsCodexDefaultEffort). A Reasoning Effort send switch turned off on the chat or the Model sends nothing. The
 * provider maps each level to one its model takes.
 */
export function resolveCallReasoning(input: {
  callEffort: unknown;
  chatParameters: unknown;
  connectionParameters: unknown;
  provider: string;
}): CallReasoning {
  const chat = asRecord(input.chatParameters);
  const connection = asRecord(input.connectionParameters);
  const send =
    asRecord(chat.enabledParameters).reasoningEffort ?? asRecord(connection.enabledParameters).reasoningEffort;
  if (send === false) return {};
  const codex = input.provider === "openai_chatgpt";
  const effort =
    readEffort(input.callEffort ?? undefined) ??
    readEffort(chat.reasoningEffort) ??
    readEffort(connection.reasoningEffort) ??
    (codex ? undefined : "maximum");
  if (!effort || (effort === "none" && codex)) return {};
  if (effort === "none") return { reasoningEffort: "none", enableThinking: false };
  return {
    reasoningEffort: effort === "maximum" ? "max" : (effort as CallReasoning["reasoningEffort"]),
    enableThinking: true,
  };
}

const CALL_REPLY_MAX_TOKENS = 1400;
/** Providers that size thinking on top of max tokens themselves, or send none (the Engine's list). */
const PROVIDERS_WITHOUT_THINKING_HEADROOM = new Set([
  "anthropic",
  "claude_subscription",
  "openai_chatgpt",
  "grok_subscription",
]);

/**
 * A call reply's max tokens: 1,400 for the reply, plus room for thinking where the provider counts it inside the limit,
 * as the Engine gives an agent call (resolveThinkingHeadroom: the effort's budget, at most twice the reply's).
 */
export function callReplyMaxTokens(provider: string, reasoning: CallReasoning): number {
  const effort = reasoning.reasoningEffort;
  if (!effort || effort === "none" || PROVIDERS_WITHOUT_THINKING_HEADROOM.has(provider)) return CALL_REPLY_MAX_TOKENS;
  return CALL_REPLY_MAX_TOKENS + Math.min(effort === "low" ? 1024 : 4096, CALL_REPLY_MAX_TOKENS * 2);
}
