import type { ImageStyleProfile, ImageStyleProfileSettings } from "@marinara-engine/shared";

const PONY_SCORE_TAGS = "score_9, score_8_up, score_7_up";
const TAGGED_RULES: ImageStyleProfile["rules"] = {
  dedupeStrength: "normal",
  preferTagsOverNarrative: true,
  preserveUserPhrases: true,
};
// The Engine's Danbooru / Illustrious framing: Pony models read the same tags.
const TAG_SUBJECTS: ImageStyleProfile["subjectTags"] = {
  portrait: "solo, portrait, upper body, looking at viewer",
  avatar: "solo, portrait, upper body, centered composition",
  selfie: "solo, selfie, close-up, looking at viewer",
  background: "scenery, environment, landscape, no humans",
  illustration: "visual novel CG, cinematic composition, dramatic lighting",
  sprite: "solo, full body, standing, transparent background",
};

/**
 * Slurp's own image styles for Pony-family SDXL models (#2922), in the Engine's style profile shape. The score tags
 * lead the positive prompt, as Pony models need. AutismMix's author says generic quality negatives make its pictures
 * worse, so its negative prompt names only what to leave out. No style text: it would reach the image model as words.
 * ponytail: Slurp-only. Move them to the Engine's built-in profiles if other image features need them.
 */
const SLURP_IMAGE_STYLE_PROFILES: readonly ImageStyleProfile[] = [
  {
    id: "pony",
    name: "Pony",
    baseStyle: "danbooru",
    promptMode: "danbooru",
    styleText: "",
    positiveTags: `${PONY_SCORE_TAGS}, masterpiece, best quality, absurdres`,
    negativeTags:
      "score_5, score_4, score_3, score_2, score_1, worst quality, low quality, lowres, bad composition, bad anatomy, bad hands, extra digits, fewer digits, text, watermark, logo, signature",
    subjectTags: TAG_SUBJECTS,
    rules: TAGGED_RULES,
    builtIn: true,
  },
  {
    id: "pony-autismmix",
    name: "Pony (AutismMix)",
    baseStyle: "danbooru",
    promptMode: "danbooru",
    styleText: "",
    positiveTags: PONY_SCORE_TAGS,
    negativeTags: "text, watermark, logo, signature",
    subjectTags: TAG_SUBJECTS,
    rules: TAGGED_RULES,
    builtIn: true,
  },
];

/**
 * The Engine's image settings with Slurp's own styles listed after its Danbooru profile. A profile the Engine or the
 * player already has under the same id wins.
 */
export function withSlurpImageStyleProfiles<T extends { styleProfiles: ImageStyleProfileSettings }>(settings: T): T {
  const profiles = settings.styleProfiles.profiles;
  const missing = SLURP_IMAGE_STYLE_PROFILES.filter((own) => !profiles.some((profile) => profile.id === own.id));
  if (missing.length === 0) return settings;
  const at = profiles.findIndex((profile) => profile.id === "danbooru") + 1 || profiles.length;
  return {
    ...settings,
    styleProfiles: {
      ...settings.styleProfiles,
      profiles: [...profiles.slice(0, at), ...missing, ...profiles.slice(at)],
    },
  };
}
