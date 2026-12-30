import { type APIProvider } from "@marinara-engine/shared";
import { type SlpStageProfileDraftRequest } from "../../../../../shared/src/slp/slp-social-generation.schema.js";
import { type SlpIdentityDisclosure } from "../../../../../shared/src/slp/slp-social.types.js";
import { isDebugAgentsEnabled } from "../../../config/runtime-config.js";
import { assertSlurpNotPaused } from "../../base/model/slp-pause.js";
import type { DB } from "../../../db/connection.js";
import { logDebugOverride } from "../../../lib/logger.js";
import { resolveBaseUrl } from "../../../services/generation/connection-base-url.js";
import {
  resolveStoredChatOptions,
  resolveStoredMaxTokens,
} from "../../../services/generation/generation-parameters.js";
import { clampGenerationMaxOutputTokens } from "../../../services/generation/output-token-limits.js";
import { slpSamplingOptions } from "../../base/prompting/slp-sampling-options.js";
import { parseGameJsonish } from "../../../services/game/jsonish.js";
import { modelAnswerForCorrection, requireModelAnswer } from "../../base/model/slp-model-answer.js";
import { withConnectionFallbackProvider } from "../../../services/llm/connection-fallback-provider.js";
import type { ChatMessage } from "../../../services/llm/base-provider.js";
import { createLLMProvider } from "../../../services/llm/provider-registry.js";
import { createConnectionsStorage } from "../../../services/storage/connections.storage.js";
import { createCharactersStorage } from "../../../lib/host-characters-storage.js";
import { createSlurpStorage } from "../../data/slp-storage.js";
import { slpResponseFormat } from "../../base/prompting/slp-response-format.js";
import {
  buildCreatorPublicIdentity,
  protectCreatorGeneratedIdentity,
  stageProfileContainsPublicIdentity,
} from "../feed/slp-feed-contract.js";
import { resolveCreatorSourceSnapshot } from "../../data/creators/slp-source-resolve.js";
import { jsonrepair } from "jsonrepair";
import {
  repairSlurpStageProfileDraft,
  SLURP_STAGE_PROFILE_LIMITS,
} from "../../modules/creators/slp-stage-profile-repair.js";
import { noodlerConcealedSourceText, slpCreatorSourceText } from "../../base/prompting/slp-prompt-safety.js";
import { createCreatorSourceRevisionToken } from "../../base/identity/slp-source-revision.js";
import type { SlurpStageProfileInput } from "../../modules/discovery/slp-discovery-profile.js";
import { composeSlurpPromptBlocks, type SlurpPromptBlockOverrides } from "../../base/prompting/slp-prompt-blocks.js";
import { slurpPromptContext } from "../../base/prompting/slp-prompt-blocks.js";
import { slpRetryProviderCall } from "../../base/model/slp-provider-retry.js";
import { slpFitCall, slpMarkData } from "../../base/model/slp-prompt-fit.js";

/** Used only when a source card carries no usable prose, so the model still gets a starting point. */
const CONCEALED_SOURCE_FALLBACK_BRIEF = "General temperament and creative interests from the source profile.";

type GenerationConnection = NonNullable<Awaited<ReturnType<ReturnType<typeof createConnectionsStorage>["getWithKey"]>>>;

function disclosureRules(mode: SlpIdentityDisclosure, publicIdentity: { displayName: string; handle: string }) {
  if (mode === "open")
    return `This is the same public creator. Use exactly ${publicIdentity.displayName} as displayName and ${publicIdentity.handle} as handle. Write a concise social profile bio that summarizes the linked source. Preserve a direct bio edit from the current draft. Do not invent a stage identity.`;
  return "Create the same person behind a different stage name and handle, as an open secret. Preserve species, body, age range, unusual anatomy, scars, missing or unusual features, clothing preferences, voice, interests, and recurring visual traits. Preserve indirect clues that regular followers may recognize. Never use the exact public name or handle, and never copy canonical biography sentences.";
}

export function buildCreatorStageProfileDraftMessages(input: {
  request: Pick<SlpStageProfileDraftRequest, "disclosureMode" | "guidance" | "currentDraft">;
  publicAccount: { displayName: string; handle: string; bio: string };
  source: {
    data: string | ({ name?: unknown } & Record<string, unknown>);
  } | null;
  /** The `discoveryTags` setting; the model may only pick from these. */
  allowedTags: readonly string[];
  promptBlocks?: SlurpPromptBlockOverrides;
}): ChatMessage[] {
  const identity = buildCreatorPublicIdentity(input.publicAccount, input.source);
  const protectedDraft = input.request.currentDraft
    ? Object.fromEntries(
        Object.entries(input.request.currentDraft).map(([key, value]) => [
          key,
          typeof value === "string"
            ? (protectCreatorGeneratedIdentity(value, input.request.disclosureMode, identity) ?? "")
            : value,
        ]),
      )
    : null;
  const sourceDetails = input.source
    ? slpCreatorSourceText(input.source.data)
    : "General temperament and creative interests from the source profile.";
  // Anything that is not Open is Hinted: Slurp no longer offers a Secret tier.
  const rawSourceContext =
    input.request.disclosureMode !== "open"
      ? [
          "# Open-secret inspiration brief",
          "The stage identity is the same person as the source. Carry over look, vibe, interests, and daily life so a regular follower can recognize them.",
          // Worded to match the validator, which strips words shorter than four characters before
          // checking 4-grams. "Four consecutive words" invited a faithful paraphrase that only
          // swapped the stopwords the validator drops anyway, so the more carefully the model
          // obeyed, the more likely it tripped and the creation failed.
          "Never use the source name or handle. Do not reuse four or more of the source's distinctive words in sequence, ignoring short connecting words — change the notable nouns, verbs, and adjectives, not just the words between them. Rewrite everything in the stage voice.",
          noodlerConcealedSourceText(input.source?.data) || CONCEALED_SOURCE_FALLBACK_BRIEF,
        ].join("\n")
      : [
          "# Source character or persona",
          // `Public name:` is dropped: slpCreatorSourceText already opens with `Name:` from the same
          // card, so the Open block stated the name twice in consecutive lines.
          `Public handle: @${input.publicAccount.handle}`,
          `Public bio: ${input.publicAccount.bio || "No bio provided."}`,
          sourceDetails,
        ].join("\n");
  const sourceContext =
    input.request.disclosureMode === "open"
      ? rawSourceContext
      : rawSourceContext
          .split("\n")
          .map((line) => protectCreatorGeneratedIdentity(line, input.request.disclosureMode, identity) ?? "")
          .join("\n");
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: composeSlurpPromptBlocks(
        "stageProfile",
        [
          {
            id: "task",
            kind: "editable" as const,
            text: "Create one editable Slurp creator profile draft.",
          },
          {
            id: "profileRules",
            kind: "editable" as const,
            text: [
              "The source character is who this Creator actually is. The stage voice describes how they perform on Slurp and how they treat the people reading, layered over that person, not a replacement for them.",
              "stagePersonality is the performance, not the person. Describe how they post: how they address readers, their recurring habits and bits, their register and pacing on a feed. Do not restate the source character's traits, because those are supplied separately every time a post is written.",
              "Make the profile concise and usable for future Slurp post generation.",
            ].join("\n"),
          },
          {
            id: "disclosure",
            kind: "required" as const,
            text: disclosureRules(input.request.disclosureMode, identity),
          },
          {
            id: "output",
            kind: "required" as const,
            text: [
              "Return JSON only with displayName, handle, bio, stagePersonality, gender, and tags.",
              "gender must be male, female, or other. Choose the one the source supports best; use other when it is unclear. Never leave it out or use null.",
              `tags must contain three to eight relevant values selected only from: ${input.allowedTags.join(", ")}. Always include at least three.`,
              `Length limits: displayName at most ${SLURP_STAGE_PROFILE_LIMITS.displayName} characters, handle at most ${SLURP_STAGE_PROFILE_LIMITS.handle} characters without @, bio at most ${SLURP_STAGE_PROFILE_LIMITS.bio} characters, stagePersonality at most ${SLURP_STAGE_PROFILE_LIMITS.stagePersonality} characters (three to six sentences).`,
            ].join("\n"),
          },
          { id: "source", kind: "context" as const, text: "The source character context follows." },
          { id: "guidance", kind: "context" as const, text: input.request.guidance || "" },
        ],
        input.promptBlocks,
      ),
    },
    {
      role: "user",
      content: [
        sourceContext,
        ...(protectedDraft ? ["", "# Current draft", JSON.stringify(protectedDraft)] : []),
        "",
        "# Creator guidance",
        input.request.guidance || "Create a compelling stage identity with a clear voice.",
      ].join("\n"),
    },
  ];
  return slpMarkData(messages, [sourceContext, input.request.guidance]);
}

/**
 * Read one model answer into a repaired draft, or null when nothing usable came back.
 *
 * The tolerant game parser handles fences, prose, and trailing commas. `jsonrepair` is the last
 * resort for what it cannot read: single-quoted values and unescaped quotes inside a value.
 */
export function parseCreatorStageProfileDraft(content: string, allowedTags?: readonly string[]) {
  const answer = content.trim();
  if (!answer) return null;
  let value: unknown;
  try {
    value = parseGameJsonish(answer);
  } catch {
    const start = answer.indexOf("{");
    const end = answer.lastIndexOf("}");
    try {
      value = JSON.parse(jsonrepair(start >= 0 && end > start ? answer.slice(start, end + 1) : answer));
    } catch {
      return null;
    }
  }
  return repairSlurpStageProfileDraft(value, allowedTags);
}

export async function generateCreatorStageProfileDraft(
  db: DB,
  input: {
    request: SlpStageProfileDraftRequest;
    connection: GenerationConnection;
    /** Told when the connection answers "too many requests" (a bulk add slows down). */
    onRateLimit?: () => void;
  },
): Promise<
  SlurpStageProfileInput & {
    sourceSnapshot?: Awaited<ReturnType<typeof resolveCreatorSourceSnapshot>>;
    sourceRevisionToken?: string;
  }
> {
  const noodle = createSlurpStorage(db);
  const slpCreatorAccount = input.request.noodlerAccountId
    ? await noodle.getNoodlerAccountById(input.request.noodlerAccountId)
    : null;
  const publicAccount = slpCreatorAccount
    ? await noodle.resolveAccountSource(slpCreatorAccount)
    : input.request.noodleAccountId
      ? await noodle.resolveSourceByEntityId(input.request.noodleAccountId)
      : null;
  if (!publicAccount) throw new Error("Noodle source account not found.");
  const characters = createCharactersStorage(db);
  const source =
    publicAccount.kind === "character"
      ? await characters.getById(publicAccount.entityId)
      : publicAccount.kind === "persona"
        ? await characters.getPersona(publicAccount.entityId).then((persona) =>
            persona
              ? {
                  data: {
                    name: persona.name,
                    description: persona.description,
                    personality: persona.personality,
                    scenario: persona.scenario,
                    appearance: persona.appearance,
                    backstory: persona.backstory,
                  },
                }
              : null,
          )
        : null;
  const identity = buildCreatorPublicIdentity(publicAccount, source);
  const sourceSnapshot = await resolveCreatorSourceSnapshot(db, publicAccount);
  const allowedTags = (await noodle.getSettings()).discoveryTags.map((entry) => entry.tag);
  const messages = buildCreatorStageProfileDraftMessages({
    request: input.request,
    publicAccount,
    source,
    allowedTags,
    promptBlocks: slurpPromptContext(await noodle.getSettings()).blocks,
  });
  const debugMode = isDebugAgentsEnabled();
  logDebugOverride(
    debugMode,
    "[debug/slurp] Stage profile draft prompt prepared with %d messages; private source content is redacted.",
    messages.length,
  );
  // "Pause all": this draft skips the retry wrapper, so it checks the switch itself.
  assertSlurpNotPaused();
  const connections = createConnectionsStorage(db);
  const fallbackConnection = await connections.getFallbackForMain();
  const fallbackProvider = withConnectionFallbackProvider({
    primary: createLLMProvider(
      input.connection.provider,
      resolveBaseUrl(input.connection),
      input.connection.apiKey,
      input.connection.maxContext,
      input.connection.openrouterProvider,
      input.connection.maxTokensOverride,
      input.connection.claudeFastMode === "true",
      input.connection.treatAsLocalEndpoint === "true",
      input.connection.defaultParameters,
    ),
    primaryConnectionId: input.connection.id,
    fallbackConnection,
    fallbackBaseUrl: fallbackConnection ? resolveBaseUrl(fallbackConnection) : "",
    category: "main",
  });
  // A bulk add drafts several Creators on one connection; a busy provider is waited out, not failed,
  // and the batch hears about it so it can go one at a time.
  const provider = {
    chatComplete: (...args: Parameters<typeof fallbackProvider.chatComplete>) =>
      slpRetryProviderCall(() => fallbackProvider.chatComplete(...slpFitCall(fallbackProvider, args)), {
        onRateLimit: input.onRateLimit,
      }),
  };
  const completionOptions = {
    model: input.connection.model,
    maxTokens: clampGenerationMaxOutputTokens({
      provider: input.connection.provider as APIProvider,
      model: input.connection.model,
      maxTokens: resolveStoredMaxTokens(input.connection.defaultParameters, 1200),
      maxTokensOverride: input.connection.maxTokensOverride,
    }),
    ...slpSamplingOptions(
      resolveStoredChatOptions(input.connection.defaultParameters, input.connection.provider, input.connection.model),
      { temperature: 0.7, topP: 0.9 },
    ),
    stream: false,
    debugMode,
    responseFormat: slpResponseFormat(input.connection.model, "noodler_profile"),
  } as const;
  const response = await provider.chatComplete(messages, completionOptions);
  let repaired = parseCreatorStageProfileDraft(response.content ?? "", allowedTags);
  let lastAnswer = response.content ?? "";
  // One retry, only when nothing usable came back. A draft with fixable fields is repaired instead,
  // so a long bio or a missing gender no longer costs a second model call or fails the draft.
  if (!repaired) {
    const retry = await provider.chatComplete(
      [
        ...messages,
        // An empty assistant turn is rejected by several providers, so only echo a real answer.
        ...(modelAnswerForCorrection(response.content)
          ? [{ role: "assistant" as const, content: modelAnswerForCorrection(response.content)! }]
          : []),
        {
          role: "user",
          content:
            "That was not a valid stage profile object. Return exactly one JSON object with string keys displayName, handle, bio, and stagePersonality; gender as male, female, or other; and tags as an array of three to eight allowed tag strings. Use double quotes. No other keys, no prose.",
        },
      ],
      completionOptions,
    );
    repaired = parseCreatorStageProfileDraft(retry.content ?? "", allowedTags);
    lastAnswer = retry.content ?? "";
  }
  if (!repaired) {
    // An empty last answer has its own advice (raise max output tokens); anything else is unusable JSON.
    requireModelAnswer(lastAnswer, "a creator profile");
    throw new Error(
      "The model did not return a usable creator profile. Try again, or pick a model that answers with JSON.",
    );
  }
  const parsedDraft = repaired.draft;
  const notes = [...repaired.notes];
  // A hinted draft that names its source in prose is rewritten, not rejected. The name and handle
  // still have to be the model's own; the check below refuses those.
  if (input.request.disclosureMode !== "open") {
    for (const field of ["bio", "stagePersonality"] as const) {
      const protectedValue =
        protectCreatorGeneratedIdentity(parsedDraft[field], input.request.disclosureMode, identity) ?? "";
      if (protectedValue !== parsedDraft[field].trim()) {
        parsedDraft[field] = protectedValue;
        notes.push(`The source name was removed from the ${field === "bio" ? "bio" : "stage personality"}.`);
      }
    }
  }
  const draft = {
    ...parsedDraft,
    disclosureMode: input.request.disclosureMode,
  };
  if (input.request.disclosureMode !== "open" && stageProfileContainsPublicIdentity(draft, identity)) {
    throw new Error("Generated stage draft included the linked public identity. Try again with different guidance.");
  }
  return {
    ...draft,
    // What the repair changed or still needs, for the create form. Never saved on the Creator.
    notes,
    ...(input.request.disclosureMode === "open"
      ? {
          displayName: publicAccount.displayName,
          handle: publicAccount.handle,
          bio: input.request.currentDraft?.bio ?? parsedDraft.bio,
        }
      : {}),
    ...(input.request.disclosureMode === "open" && sourceSnapshot ? { sourceSnapshot } : {}),
    ...(input.request.disclosureMode !== "open" && input.request.noodlerAccountId && sourceSnapshot
      ? {
          sourceRevisionToken: createCreatorSourceRevisionToken(input.request.noodlerAccountId, sourceSnapshot),
        }
      : {}),
  };
}
