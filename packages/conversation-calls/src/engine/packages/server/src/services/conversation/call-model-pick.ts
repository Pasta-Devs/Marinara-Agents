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

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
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
  const pick = asRecord(asRecord(chat.metadata).modelOverride);
  const model = typeof pick.model === "string" ? pick.model.trim() : "";
  if (!model || pick.connectionId !== chat.connectionId || connection.id !== chat.connectionId) return connection;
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
    name: typeof pick.name === "string" && pick.name.trim() ? pick.name.trim() : model,
    model,
    maxContext: positiveInteger(pick.maxContext) ?? 128000,
    maxTokensOverride: positiveInteger(pick.maxTokensOverride),
  };
}
