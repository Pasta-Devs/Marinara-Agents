import { slpWardrobeImageSelection, slpWardrobePictureReferences } from "../../data/creators/slp-engine-wardrobe.js";

export async function slpImageWardrobe(
  input: {
    disclosureMode: string;
    suppressCharacterContext?: boolean;
    wardrobeImage?: unknown;
    linkedPublicAccount: { entityId: string } | null;
    settings: { imageGenerationUseAvatarReferences: boolean; imageGenerationIncludeDescriptions: boolean };
  },
  { allowReferences, referenceImages }: { allowReferences: boolean; referenceImages?: string[] },
) {
  const wardrobe =
    input.disclosureMode === "open" && !input.suppressCharacterContext
      ? slpWardrobeImageSelection(input.wardrobeImage, input.linkedPublicAccount?.entityId)
      : undefined;
  if (!wardrobe) return { referenceImages, hasForm: false };
  if (input.settings.imageGenerationUseAvatarReferences && allowReferences) {
    const { outfit, form } = await slpWardrobePictureReferences(
      wardrobe.ownerId,
      wardrobe.outfit,
      wardrobe.form,
      wardrobe.formDescription,
    );
    const identity = form.length ? form : (referenceImages?.slice(0, 6 - outfit.length) ?? []);
    if (outfit.length || form.length) referenceImages = [...new Set([...identity, ...outfit])].slice(0, 6);
  }
  return {
    referenceImages,
    hasForm: Boolean(wardrobe.form),
    formDescription: input.settings.imageGenerationIncludeDescriptions
      ? wardrobe.formDescription || undefined
      : undefined,
  };
}
