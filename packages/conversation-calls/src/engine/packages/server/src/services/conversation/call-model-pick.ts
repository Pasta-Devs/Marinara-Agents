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
