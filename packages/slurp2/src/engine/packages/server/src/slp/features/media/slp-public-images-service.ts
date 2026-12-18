import { PROFESSOR_MARI_ID } from "@marinara-engine/shared";
import { type SlpAccount } from "../../../../../shared/src/slp/slp-social.types.js";
import type { DB } from "../../../db/connection.js";
import type { SlurpSettings } from "../../modules/settings/slp-settings.js";
import { logger, logDebugOverride } from "../../../lib/logger.js";
import { slpEngineMedia } from "../../base/host/slp-package-files.js";
import { slpResolveCardMacros } from "../../base/prompting/slp-prompt-safety.js";
import { resolveImageConnectionFallback } from "../../../services/generation/media-connection-fallback.js";
import { loadSlurpImageSettings } from "../../base/media/slp-image-settings.js";
import { generateImage, stageImageToDisk, type StagedGalleryImage } from "../../../services/image/image-generation.js";
import { resolveConnectionImageDefaults } from "../../../services/image/image-generation-defaults.js";
import { compileImagePrompt, resolveImageStyleGuidanceText } from "../../../services/image/image-prompt-compiler.js";
import { resolveImagePromptReviewSize } from "../../../services/image/image-prompt-review.js";
import type { SlurpVisualBrief } from "../../base/media/slp-visual-brief.js";
import { slurpVisualBriefPromptViolatesPolicy, slurpVisualBriefText } from "../../base/media/slp-visual-brief.js";
import {
  readIllustratorAppearance,
  resolveIllustratorCharacterReferences,
} from "../../../services/image/illustrator-references.js";
import { createCharacterGalleryStorage } from "../../../services/storage/character-gallery.storage.js";
import { createCharactersStorage } from "../../../lib/host-characters-storage.js";
import { createConnectionsStorage } from "../../../services/storage/connections.storage.js";
import { createPromptOverridesStorage } from "../../../services/storage/prompt-overrides.storage.js";
import { loadPrompt, NOODLE_IMAGE_POST } from "../../../services/prompt-overrides/index.js";
import { generateSlpImageWithRetry } from "../../base/media/slp-image-retry.js";
import { rewriteSlpImagePrompt } from "../../base/media/slp-image-prompt-rewrite.js";
import { slpImageReferencesSupported } from "../../base/media/slp-image-references.js";
import { resolveSlurpLoreImageReferences } from "../../data/host/slp-lore-context.js";
import { resolveImageAppearance } from "./slp-appearance-service.js";
import {
  slurpApplyImageLook,
  slurpLookForWriter,
  capFallbackImagePrompt,
  selectSlpImageProviderPrompt,
  slurpWithoutCameraDevice,
  stripAppearanceLabel,
} from "../../base/media/slp-image-prompt.js";
import { resolveCreatorImageStyleProfileId } from "../../base/media/slp-image-connections.js";
import type { ConnectionAdmissionMode } from "../../../services/generation/connection-admission.js";
import {
  characterGalleryImageUrl,
  characterNameFromRow,
  galleryImageUrl,
  parseNestedRecord,
} from "../../modules/creators/slp-public-support.js";
import { slurpPromptContext } from "../../base/prompting/slp-prompt-blocks.js";
import { withSlurpConditionLook } from "../storylines/slp-storylines-contract.js";

type ImageConnection = NonNullable<Awaited<ReturnType<ReturnType<typeof createConnectionsStorage>["getWithKey"]>>>;

export type SlpImagePromptReviewItem = {
  id: string;
  kind: "illustration";
  title: string;
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
};

export type ReviewedSlpImagePrompt = Pick<SlpImagePromptReviewItem, "id" | "prompt" | "negativePrompt">;

export type StagedSlpPostMedia = {
  file: StagedGalleryImage;
  characterGalleryInput?: {
    characterId: string;
    filePath: string;
    prompt: string;
    provider: string;
    model: string;
    width: number;
    height: number;
  };
};

// Professor Mari's sprites ship with the Engine's client; the Engine reads them for Slurp (api.media).
const PROFESSOR_MARI_REFERENCE_ASSETS = [
  "/sprites/mari/Mari_profile.png",
  "/sprites/mari/chibi-professor-mari.png",
  // Newer Engines ship the chibi as WebP only.
  "/sprites/mari/chibi-professor-mari.webp",
] as const;

async function readProfessorMariReferenceImages(): Promise<string[]> {
  const pictures = await Promise.all(
    // Inside the promise, so a missing media host skips the references instead of failing the picture.
    PROFESSOR_MARI_REFERENCE_ASSETS.map((url) =>
      Promise.resolve()
        .then(() => slpEngineMedia().read(url))
        .catch(() => null),
    ),
  );
  return pictures.flatMap((picture) => (picture ? [Buffer.from(picture.bytes).toString("base64")] : []));
}

/**
 * The card's own appearance field, and nothing else.
 *
 * This used to fall back to the whole `description` when a card had no appearance field. Many
 * downloaded cards have none, so their entire description — backstory, personality, scenario —
 * was appended to every image prompt. A Creator's Stage appearance is the place to set a look.
 */
export function characterAppearanceFromRow(row: { data: unknown }) {
  const data = parseNestedRecord(row.data);
  // Picture prompts get the card's appearance as written; `{{char}}` there reached the image model.
  return slpResolveCardMacros(readIllustratorAppearance(data) ?? "", typeof data.name === "string" ? data.name : "");
}

/**
 * `applyInstructions` is Slurp's own per-character choice. Until a character has one, the Engine's
 * Noodle-named checkbox still decides, so an upgrade changes nothing for anybody.
 */
export function characterSlpImageContextFromRow(row: { data: unknown }, applyInstructions?: boolean) {
  const data = parseNestedRecord(row.data);
  const extensions = parseNestedRecord(data.extensions);
  return {
    personality: typeof data.personality === "string" ? data.personality.trim() : "",
    imageInstructions:
      (applyInstructions ?? extensions.applyConversationImageInstructionsToNoodle === true) &&
      typeof extensions.conversationImageInstructions === "string"
        ? extensions.conversationImageInstructions.trim()
        : "",
  };
}

export async function generateSlpPostImage(input: {
  account: SlpAccount;
  referenceAccounts: SlpAccount[];
  postContent: string;
  draftPrompt: string;
  contentPolicy?: string;
  visualBrief?: SlurpVisualBrief;
  settings: SlurpSettings;
  characters: ReturnType<typeof createCharactersStorage>;
  characterGallery: ReturnType<typeof createCharacterGalleryStorage>;
  promptOverrides: ReturnType<typeof createPromptOverridesStorage>;
  imageConnection: ImageConnection;
  db: DB;
  debugMode: boolean;
  previewOnly?: boolean;
  promptOverride?: { prompt: string; negativePrompt?: string };
  admissionMode?: ConnectionAdmissionMode;
}) {
  const imageSettings = await loadSlurpImageSettings(input.db);
  const creatorStyleProfileId = await resolveCreatorImageStyleProfileId(input.db, input.account.id);
  const imageDefaults = resolveConnectionImageDefaults(input.imageConnection);
  const selectedStyleProfileId = creatorStyleProfileId ?? input.settings.imageStyleProfileId;
  if (imageDefaults && selectedStyleProfileId) {
    imageDefaults.styleProfileId = selectedStyleProfileId;
    for (const providerDefaults of [imageDefaults.automatic1111, imageDefaults.comfyui, imageDefaults.novelai]) {
      if (providerDefaults) {
        providerDefaults.promptPrefix = "";
        providerDefaults.negativePromptPrefix = "";
      }
    }
  }
  const imageModel = input.imageConnection.model || "";
  const imageBaseUrl = input.imageConnection.baseUrl || "https://image.pollinations.ai";
  const imageSource = input.imageConnection.imageGenerationSource || imageModel;
  const imageServiceHint = input.imageConnection.imageService || imageSource;
  const imageFallback = await resolveImageConnectionFallback(
    createConnectionsStorage(input.db),
    input.imageConnection.id,
  );
  const allowReferences = slpImageReferencesSupported(input.imageConnection, imageFallback);
  // The Creator's own appearance, written on the Creator rather than borrowed from a card.
  // `imageGenerationIncludeDescriptions` ("Use the Creator's look") gates this: off, a public
  // picture uses only the post, image habits and avatar references, same as the DM path in
  // slp-images-service.ts. The player-facing copy for the toggle says exactly that.
  const stageAppearance = input.settings.imageGenerationIncludeDescriptions
    ? await resolveImageAppearance({
        db: input.db,
        account: input.account,
        connectionId: input.settings.generationConnectionId,
        mode: input.settings.appearanceProfileMode,
        foreground: input.admissionMode?.kind === "foreground",
      })
    : "";
  let characterDescription = stageAppearance;
  // This Creator's look only: the reference block below may describe the other people in the post too.
  let ownLook = stageAppearance;
  let characterImageInstructions = "";
  let characterPersonality = "";
  let referenceImages: string[] | undefined;

  if (input.account.kind === "character") {
    const character = await input.characters.getById(input.account.entityId);
    if (character) {
      const imageContext = characterSlpImageContextFromRow(
        character,
        input.settings.characterImageInstructions[character.id],
      );
      if (input.settings.imageGenerationIncludeDescriptions && !stageAppearance)
        characterDescription = ownLook = characterAppearanceFromRow(character);
      characterPersonality = imageContext.personality;
      characterImageInstructions = imageContext.imageInstructions;

      if (input.settings.imageGenerationIncludeDescriptions || input.settings.imageGenerationUseAvatarReferences) {
        const referenceAccountByEntityId = new Map(
          [input.account, ...input.referenceAccounts]
            .filter((account) => account.kind === "character")
            .map((account) => [account.entityId, account]),
        );
        const referenceRows = await Promise.all(
          Array.from(referenceAccountByEntityId.keys()).map((characterId) =>
            characterId === character.id ? Promise.resolve(character) : input.characters.getById(characterId),
          ),
        );
        const chatCharacters = referenceRows
          .filter((row): row is NonNullable<typeof row> => !!row)
          .map((row) => {
            const account = referenceAccountByEntityId.get(row.id);
            return {
              id: row.id,
              name: account?.displayName || characterNameFromRow(row),
              avatarPath: row.avatarPath ?? null,
              appearance: characterAppearanceFromRow(row),
            };
          });
        const referenceResolution = await resolveIllustratorCharacterReferences({
          charactersStore: input.characters,
          chatCharacters,
          persona: null,
          requestedNames: [input.account.displayName],
          promptText: [input.account.displayName, input.postContent, input.draftPrompt].join("\n"),
          maxReferences: 6,
        });
        if (
          input.settings.imageGenerationIncludeDescriptions &&
          !stageAppearance &&
          referenceResolution.appearanceBlock
        ) {
          characterDescription = referenceResolution.appearanceBlock;
        }
        if (input.settings.imageGenerationUseAvatarReferences && allowReferences) {
          const builtInMariReferences =
            input.account.entityId === PROFESSOR_MARI_ID ? await readProfessorMariReferenceImages() : [];
          const combinedReferences = [...builtInMariReferences, ...referenceResolution.referenceImages];
          if (combinedReferences.length > 0) referenceImages = Array.from(new Set(combinedReferences)).slice(0, 6);
        }
      }
    }
  }

  const postPrompt = await loadPrompt(input.promptOverrides, NOODLE_IMAGE_POST, {
    authorName: input.account.displayName,
    postContent: input.postContent,
    visualBrief: input.visualBrief,
    draftPrompt: input.draftPrompt,
    userInstructions: input.settings.imageGenerationPrompt,
    characterDescription: stripAppearanceLabel(characterDescription),
    characterImageInstructions,
    // Empty on purpose. The default template concatenates this straight into the prompt the image
    // provider receives, and "arrogant, impatient with staged sentimentality" is not a visual
    // fact — it is noise a diffusion model still tries to draw. The rewrite already treats
    // personality as private context that must never appear in a visual prompt; the template that
    // produces the fallback prompt should not be the one place that disagrees. A custom template
    // that genuinely wants it can still read the character card.
    characterPersonality: "",
  });
  const compiledPrompt = compileImagePrompt({
    kind: "illustration",
    prompt: postPrompt,
    styleProfiles: imageSettings.styleProfiles,
    imageDefaults,
  });
  const styleGuidance = resolveImageStyleGuidanceText(imageSettings.styleProfiles, compiledPrompt.profile.id);
  // A reviewed prompt replaces the generated wording, but the style profile is composition rather
  // than wording, so recompile the approved text instead of sending it bare. The compiler omits
  // style values the prompt already carries, so an approved prompt is never double-styled.
  const overridePrompt = input.promptOverride?.prompt.trim();
  const compiledOverride = overridePrompt
    ? compileImagePrompt({
        kind: "illustration",
        prompt: overridePrompt,
        styleProfiles: imageSettings.styleProfiles,
        imageDefaults,
      })
    : null;
  // The rewrite is skipped when interpretation is off and discarded when it leaks, and both land on
  // this fallback. Sending the bare draft there dropped the style profile exactly like the review
  // path did, so the draft is compiled too.
  const draftPrompt = input.draftPrompt.trim();
  const compiledDraft = draftPrompt
    ? compileImagePrompt({
        kind: "illustration",
        prompt: draftPrompt,
        styleProfiles: imageSettings.styleProfiles,
        imageDefaults,
      })
    : null;
  const rawFinalPrompt = compiledOverride?.prompt || compiledPrompt.prompt;
  const rawProviderPrompt = compiledOverride?.prompt || compiledDraft?.prompt || draftPrompt;
  const configuredImageInstructions = input.settings.imageGenerationPrompt.trim();
  const connectionImageInstructions = input.imageConnection.imagePromptInstructions?.trim() ?? "";
  const imagePromptInstructions = [
    configuredImageInstructions && !postPrompt.includes(configuredImageInstructions) ? configuredImageInstructions : "",
    connectionImageInstructions,
  ]
    .filter(Boolean)
    .join("\n");
  characterImageInstructions = await withSlurpConditionLook(input.db, input.account.id, characterImageInstructions);
  const lookMode = input.settings.imageAppearanceMode ?? "writer";
  const characterContext = [
    characterDescription && slurpLookForWriter(lookMode) ? `Appearance:\n${characterDescription}` : "",
    characterPersonality ? `Personality:\n${characterPersonality}` : "",
    characterImageInstructions ? `Character image preferences:\n${characterImageInstructions}` : "",
    input.contentPolicy ? `Creator content policy:\n${input.contentPolicy}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  let rewriteAttempted = Boolean(
    (imagePromptInstructions || characterContext || styleGuidance) &&
    input.settings.enableImageInterpretation !== false &&
    !input.promptOverride,
  );
  let rewriteFailure: string | null = null;
  const rewrittenPrompt = rewriteAttempted
    ? await rewriteSlpImagePrompt({
        db: input.db,
        prompt: rawFinalPrompt,
        postContent: input.postContent,
        interpretationInstruction: input.settings.imagePromptInterpretation,
        instructions: imagePromptInstructions,
        characterContext,
        styleGuidance,
        promptBlocks: slurpPromptContext(input.settings).blocks,
        connectionId: input.settings.imagePromptConnectionId || input.settings.generationConnectionId,
        budget: input.settings.modelBudget,
        onBudgetSkip: () => {
          rewriteAttempted = false;
        },
        onFailure: (reason) => {
          rewriteFailure = reason;
        },
      })
    : null;
  // The style profile is an Engine setting, not something the interpretation model owns. The
  // rewrite is a text transformation, and it freely drops the style's positive tags and wording,
  // so the rewritten text is compiled again before it reaches the provider. Without this the style
  // applied only when the rewrite was skipped, failed, or was rejected — which is exactly why the
  // setting looked intermittent rather than broken. The compiler dedupes against the prompt it is
  // given, so a rewrite that kept its style is not styled twice.
  const compiledRewrittenPrompt = rewrittenPrompt
    ? compileImagePrompt({
        kind: "illustration",
        prompt: rewrittenPrompt,
        styleProfiles: imageSettings.styleProfiles,
        imageDefaults,
      })
    : null;
  const rewriteViolatesPolicy = slurpVisualBriefPromptViolatesPolicy(
    input.visualBrief,
    rewrittenPrompt,
    [rawFinalPrompt, characterDescription].join("\n"),
  );
  const acceptedRewrittenPrompt = rewriteViolatesPolicy ? null : compiledRewrittenPrompt?.prompt || rewrittenPrompt;
  let usedRewrite = Boolean(acceptedRewrittenPrompt);
  const finalPromptBase = selectSlpImageProviderPrompt({
    rewrittenPrompt: acceptedRewrittenPrompt,
    rawPrompt: rawProviderPrompt,
    fallbackPrefix: [
      characterDescription
        ? `Appearance: ${capFallbackImagePrompt(stripAppearanceLabel(characterDescription), 500)}`
        : "",
      input.visualBrief ? slurpVisualBriefText(input.visualBrief) : "",
    ]
      .filter(Boolean)
      .join("\n"),
    rewriteAttempted,
    rewriteFailure: rewriteViolatesPolicy ? "the rewrite broke the scene's content level" : rewriteFailure,
    onFallback: (reason) => {
      usedRewrite = false;
      logger.warn("[slurp] Image prompt rewrite unusable (%s); sending the capped draft", reason);
    },
    // Art style and the character's image habits are meant to reach the provider, so a rewrite
    // that applies them is doing its job. Personality never belongs in a visual prompt at any
    // length; the instruction fields are guidance and only leak as a copied block.
    privateContext: [characterPersonality],
    guidanceContext: [configuredImageInstructions, connectionImageInstructions],
  });
  // The rewrite reads the caption, which may say "I held my phone up", so the device is removed
  // once more from what actually reaches the provider.
  // One copy of the look: the writer's words, Slurp's insert, or the writer's plus the missing traits.
  const finalPrompt = slurpApplyImageLook(
    slurpWithoutCameraDevice(finalPromptBase) || finalPromptBase,
    ownLook,
    lookMode,
    usedRewrite,
  );
  // A reviewer who cleared the negative prompt still gets the style profile's own negatives back,
  // for the same reason the positive prompt is recompiled above.
  const finalNegativePrompt = input.promptOverride
    ? input.promptOverride.negativePrompt?.trim() || compiledOverride?.negativePrompt || undefined
    : compiledPrompt.negativePrompt || undefined;
  logDebugOverride(
    input.debugMode,
    "[debug/noodle/image] final image prompt for %s:\n%s",
    input.account.displayName,
    finalPrompt,
  );
  if (finalNegativePrompt) {
    logDebugOverride(input.debugMode, "[debug/noodle/image] negative prompt:\n%s", finalNegativePrompt);
  }

  if (input.previewOnly) {
    const previewSize = resolveImagePromptReviewSize({
      connection: input.imageConnection,
      prompt: finalPrompt,
      width: input.settings.imageWidth,
      height: input.settings.imageHeight,
      imageDefaults,
    });
    return {
      imageUrl: null,
      metadata: {},
      preview: {
        kind: "illustration" as const,
        title: `${input.account.displayName} Noodle image`,
        prompt: finalPrompt,
        negativePrompt: finalNegativePrompt,
        width: previewSize.width,
        height: previewSize.height,
      },
      stagedMedia: null,
    };
  }

  const providerReferences = await resolveSlurpLoreImageReferences(input.db, {
    enabled: input.settings.enableLorebookContext && allowReferences,
    source: input.account,
    texts: [input.postContent, input.promptOverride?.prompt ?? input.draftPrompt],
    prompt: finalPrompt,
    referenceImages,
  });

  const image = await generateSlpImageWithRetry(
    () =>
      generateImage(imageSource, imageBaseUrl, input.imageConnection.apiKey || "", imageServiceHint, {
        prompt: providerReferences.prompt,
        negativePrompt: finalNegativePrompt,
        model: imageModel,
        width: input.settings.imageWidth,
        height: input.settings.imageHeight,
        imageEndpointId: input.imageConnection.imageEndpointId || undefined,
        comfyWorkflow: input.imageConnection.comfyuiWorkflow || undefined,
        imageDefaults,
        referenceImages: providerReferences.referenceImages,
        debugMode: input.debugMode,
        fallback: imageFallback,
        admissionMode: input.admissionMode,
      }),
    (error, attempt, maxAttempts) => {
      logger.warn(
        error,
        "[slurp] Image generation attempt %d/%d failed for %s",
        attempt,
        maxAttempts,
        input.account.displayName,
      );
    },
  );
  const provider = input.imageConnection.provider ?? "image_generation";
  const file = stageImageToDisk(
    input.account.kind === "character" ? `characters/${input.account.entityId}` : "noodle",
    image.base64,
    image.ext,
  );
  if (input.account.kind === "character") {
    return {
      imageUrl: characterGalleryImageUrl(input.account.entityId, file.filePath),
      metadata: {
        imageGenerated: true,
        imageProvider: provider,
        imageModel: imageModel || "unknown",
        imageStyleProfileId: compiledPrompt.profile.id,
      },
      preview: null,
      stagedMedia: {
        file,
        characterGalleryInput: {
          characterId: input.account.entityId,
          filePath: file.filePath,
          prompt: finalPrompt,
          provider,
          model: imageModel || "unknown",
          width: input.settings.imageWidth,
          height: input.settings.imageHeight,
        },
      } satisfies StagedSlpPostMedia,
    };
  }
  return {
    imageUrl: galleryImageUrl(file.filePath, "noodle"),
    metadata: {
      imageGenerated: true,
      imageProvider: provider,
      imageModel: imageModel || "unknown",
      imageStyleProfileId: compiledPrompt.profile.id,
    },
    preview: null,
    stagedMedia: { file } satisfies StagedSlpPostMedia,
  };
}
