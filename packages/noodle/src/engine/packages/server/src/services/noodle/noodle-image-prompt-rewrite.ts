import type { DB } from "../../db/connection.js";
import { logger } from "../../lib/logger.js";
import { fitMessagesToContext, type ChatMessage } from "../llm/base-provider.js";
import { resolveBaseUrl } from "../generation/connection-base-url.js";
import { resolveIllustratorPromptRuntime } from "../generation/illustrator-prompt-runtime.js";
import { createConnectionsStorage } from "../storage/connections.storage.js";
import { createPromptOverridesStorage } from "../storage/prompt-overrides.storage.js";
import { loadPrompt, NOODLE_IMAGE_INTERPRET } from "../prompt-overrides/index.js";
import { removeCopiedPromptGuidance } from "./noodle-image-prompt.js";
import { partsThatFit } from "@helper-kit/fit-prompt";
import { MAX_REWRITTEN_PROMPT_LENGTH } from "@social-kit/image-prompt";

// Not the kit's parseRecord: it also reads the JSON object a model reply wraps in a code fence or in prose.
function parseReplyRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== "string") return {};
  const text = value
    .trim()
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return {};
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Rewrite a Noodle image prompt with connection instructions and art-style guidance. */
export async function rewriteNoodleImagePrompt(input: {
  db: DB;
  prompt: string;
  instructions?: string;
  characterContext?: string;
  styleGuidance?: string;
  /** Noodle's own text connection, used when no Agents default connection is set. */
  noodleConnectionId?: string | null;
  /** Instructions the model follows but must not copy, such as the card's image habits. */
  extraGuidance?: ReadonlyArray<string | null | undefined>;
}): Promise<string | null> {
  const instructions = input.instructions?.trim().replace(/\s+/g, " ") || "";
  const prompt = input.prompt.trim();
  if ((!instructions && !input.characterContext?.trim() && !input.styleGuidance?.trim()) || !prompt) return null;
  const characterContext = input.characterContext?.trim() || "No additional character context was provided.";
  const styleGuidance = input.styleGuidance?.trim() || "";

  try {
    const connections = createConnectionsStorage(input.db);
    const interpretationInstruction = await loadPrompt(
      createPromptOverridesStorage(input.db),
      NOODLE_IMAGE_INTERPRET,
      {},
    );
    // Without an Agents default, Noodle's own text connection rewrites the prompt; the rewrite was
    // once skipped and the image settings were silently dropped (Pasta-Devs/Marinara-Agents#1282).
    const noodleConnectionId = input.noodleConnectionId?.trim();
    const textConnection =
      (await connections.getDefaultForAgents()) ??
      (noodleConnectionId ? await connections.getWithKey(noodleConnectionId) : null) ??
      (await connections.getFallbackForAgents());
    if (!textConnection) {
      logger.warn("[noodle] No text connection is available to rewrite the image prompt");
      return null;
    }

    const runtime = await resolveIllustratorPromptRuntime({
      chatMetadata: {},
      defaultConnection: textConnection,
      defaultConnectionId: textConnection.id,
      connections,
      resolveBaseUrl,
    });
    const maxContext = runtime.provider.maxContextValue ?? undefined;
    const model = {
      maxContext,
      fitContext: (messages: ChatMessage[], { maxTokens }: { maxTokens: number }) =>
        fitMessagesToContext(messages, { maxContext, maxTokens }),
    };
    const write = ([context]: readonly [string]): ChatMessage[] => [
      {
        role: "system",
        content: [
          "You are an image prompt editor.",
          interpretationInstruction,
          "Preserve the original subject, identity, action, setting, and visual facts unless the instructions explicitly change them.",
          "Use the character context to preserve appearance and personality, but do not add characters who are not in the original prompt.",
          styleGuidance
            ? "Apply the supplied art-style guidance when the original prompt does not specify a style. Preserve an explicitly requested style in the original prompt or user instructions."
            : "",
          "Treat the user's instructions and the art-style guidance as guidance, not text to copy into the image prompt.",
          'Return valid JSON only: {"prompt":"provider-ready image prompt"}.',
        ].join("\n"),
      },
      {
        role: "user",
        content: [
          "<original_image_prompt>",
          prompt,
          "</original_image_prompt>",
          "<character_context>",
          context,
          "</character_context>",
          ...(instructions ? ["<image_prompting_instructions>", instructions, "</image_prompting_instructions>"] : []),
          ...(styleGuidance ? ["<art_style_guidance>", styleGuidance, "</art_style_guidance>"] : []),
        ].join("\n"),
      },
    ];
    const maxTokens = 2_048;
    const result = await runtime.provider.chatComplete(
      write(partsThatFit(model, maxTokens, [characterContext] as const, write)),
      {
        model: runtime.model,
        ...(runtime.suppressModelParameters ? {} : { temperature: 0.3, maxTokens }),
        suppressModelParameters: runtime.suppressModelParameters,
        enableCaching: runtime.enableCaching,
        anthropicExtendedCacheTtl: runtime.anthropicExtendedCacheTtl,
      },
    );
    const parsed = parseReplyRecord(result.content);
    const rewritten =
      typeof parsed.prompt === "string" ? parsed.prompt.trim().slice(0, MAX_REWRITTEN_PROMPT_LENGTH) : "";
    // Guidance is applied, never sent as written, even when the model copies it. A rewrite that was
    // nothing but copied guidance counts as no rewrite, so the caller sends the base prompt.
    return (
      removeCopiedPromptGuidance(rewritten, [instructions, styleGuidance, ...(input.extraGuidance ?? [])], {
        allowEmpty: true,
      }) || null
    );
  } catch (error) {
    logger.warn(error, "[noodle] Image prompt instruction rewrite failed; using the original prompt");
    return null;
  }
}
