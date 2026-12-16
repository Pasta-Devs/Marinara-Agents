import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compileImagePrompt } from "../sources/engine/packages/shared/dist/utils/image-prompt-compiler.js";
import { normalizeImageGenerationProfile } from "../sources/engine/packages/shared/dist/constants/image-generation-defaults.js";
import { normalizeImageStyleProfileSettings } from "../sources/engine/packages/shared/dist/constants/image-style-profiles.js";
import {
  capFallbackImagePrompt,
  MAX_FALLBACK_IMAGE_PROMPT_LENGTH,
  selectSlpImageProviderPrompt,
  slurpSplitStyleLead,
  slurpStyledImagePrompt,
} from "../packages/slurp2/src/engine/packages/server/src/slp/base/media/slp-image-prompt";
import { withSlurpImageStyleProfiles } from "../packages/slurp2/src/engine/packages/server/src/slp/base/media/slp-image-style-profiles";
import { slurpVisualBriefText } from "../packages/slurp2/src/engine/packages/server/src/slp/base/media/slp-visual-brief";
import {
  slurpImageNegativePrompt,
  slurpImageNegativeTerms,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/feed/slp-image-brief";
import { slurp2Source } from "./slurp2-source";

const root = join(import.meta.dirname, "..");

// A rewrite that could not run, or that was rejected, falls back to the draft capped at 1500 chars
// and reports why. A deliberate skip (interpretation off, reviewed prompt) sends the draft untouched.
{
  const longDraft = "x".repeat(4_000);
  const reasons: string[] = [];
  const onFallback = (reason: string) => reasons.push(reason);
  assert.equal(
    selectSlpImageProviderPrompt({ rewrittenPrompt: null, rawPrompt: longDraft, rewriteAttempted: true, onFallback })
      .length,
    1_500,
  );
  assert.equal(
    selectSlpImageProviderPrompt({
      rewrittenPrompt: "Personality: guarded",
      rawPrompt: longDraft,
      rewriteAttempted: true,
      onFallback,
    }).length,
    1_500,
  );
  assert.equal(reasons.length, 2);
  assert.equal(selectSlpImageProviderPrompt({ rewrittenPrompt: null, rawPrompt: longDraft, onFallback }), longDraft);
  assert.equal(reasons.length, 2);

  const identityAndScene = "Appearance: copper hair, green eyes. Expression: an amused, guarded half-smile.";
  const fallbackWithIdentity = selectSlpImageProviderPrompt({
    rewrittenPrompt: null,
    rawPrompt: longDraft,
    fallbackPrefix: identityAndScene,
    rewriteAttempted: true,
  });
  assert.ok(fallbackWithIdentity.startsWith(identityAndScene), "a failed rewrite must retain identity and expression");

  const visualBrief = slurpVisualBriefText({
    subject: "the Creator",
    action: "holding a phone",
    setting: "a lived-in apartment",
    company: "alone",
    clothing: "a pastel sweater",
    camera: `Camera rules: ${"long camera boilerplate ".repeat(100)}`,
    mood: "chaotic, playful, and visibly amused",
    sexualLevel: "none",
  });
  const fallbackWithPersonality = selectSlpImageProviderPrompt({
    rewrittenPrompt: null,
    rawPrompt: longDraft,
    fallbackPrefix: `Appearance: petite, blonde, blue-brown eyes.\n${visualBrief}`,
    rewriteAttempted: true,
  });
  assert.match(fallbackWithPersonality, /Mood and production effort: chaotic, playful, and visibly amused/u);
  assert.ok(
    fallbackWithPersonality.indexOf("Mood and production effort:") < fallbackWithPersonality.indexOf("Camera rules:"),
    "personality-bearing mood must precede camera boilerplate in a capped fallback",
  );
}

// The cap cuts on a boundary: a mid-word cut mangles the last, most specific visual detail.
{
  assert.equal(capFallbackImagePrompt("short prompt"), "short prompt");

  const sentences = `${"Wide shot of a lit room. ".repeat(200)}Trailing filler.`;
  const capped = capFallbackImagePrompt(sentences);
  assert.ok(capped.length <= MAX_FALLBACK_IMAGE_PROMPT_LENGTH);
  assert.ok(capped.endsWith("."), "a cap must land on a sentence end when one is near the ceiling");
  assert.ok(sentences.startsWith(capped), "the kept text is the head, where the draft and appearance live");

  const words = `${"detail ".repeat(1_000)}tail`;
  const cappedWords = capFallbackImagePrompt(words);
  assert.ok(cappedWords.length <= MAX_FALLBACK_IMAGE_PROMPT_LENGTH);
  assert.ok(cappedWords.endsWith("detail"), "no mid-word cut");

  // No boundary at all: the hard ceiling still holds.
  assert.equal(capFallbackImagePrompt("x".repeat(4_000)).length, MAX_FALLBACK_IMAGE_PROMPT_LENGTH);
}
const rawPrompt = "A person reading beside a window.";
const renderedTemplatePrompt =
  "Create a post. User image instructions: private instructions. Personality: private context.";
const internalContext = "User image instructions: preserve the personality notes. Personality: private context.";
const rewrittenPrompt = "A person reading beside a sunlit window, medium shot.";
const appearancePrompt = "Appearance: green eyes, short black hair, and a blue jacket.";
const styleGuidance = "Use a hand-painted editorial watercolor style.";

const animeStyles = normalizeImageStyleProfileSettings({ defaultProfileId: "anime", profiles: [] });
const emptyPromptPreset = normalizeImageGenerationProfile(
  { styleProfileId: "anime", automatic1111: { promptPrefix: "", negativePromptPrefix: "" } },
  "automatic1111",
).profile;
// The remaster compiles the rewrite at the call site instead of behind a prepare helper, so the
// style profile is applied to the interpretation model's output before the provider sees it.
const rewrittenProviderPrompt = selectSlpImageProviderPrompt({
  rewrittenPrompt: compileImagePrompt({
    kind: "illustration",
    prompt: "A person reading beside a window.",
    styleProfiles: animeStyles,
    imageDefaults: emptyPromptPreset,
  }).prompt,
  rawPrompt: "A person reading beside a window.",
});
assert.match(rewrittenProviderPrompt, /anime style/u);
assert.match(rewrittenProviderPrompt, /visual novel CG/u);

const directCompiledPrompt = compileImagePrompt({
  kind: "illustration",
  prompt: "A person reading beside a window.",
  styleProfiles: animeStyles,
  imageDefaults: emptyPromptPreset,
});
assert.match(directCompiledPrompt.negativePrompt, /photorealistic/u);

// Interpretation success sends the rewritten visual prompt only.
assert.equal(selectSlpImageProviderPrompt({ rewrittenPrompt, rawPrompt }), rewrittenPrompt);
assert.equal(selectSlpImageProviderPrompt({ rewrittenPrompt, rawPrompt }).includes(internalContext), false);
assert.equal(selectSlpImageProviderPrompt({ rewrittenPrompt: appearancePrompt, rawPrompt }), appearancePrompt);

for (const leakedRewrite of [
  `A person reading beside a window.\n${internalContext}`,
  "A person reading beside a window.\n<character_context>private context</character_context>",
  "A person reading beside a window.\n<generation_guidance>private context</generation_guidance>",
  "A person reading beside a window.\n<user_image_instructions>private context</user_image_instructions>",
  "A person reading beside a window.\nCharacter image preferences: private context",
  "A person reading beside a window.\n<art_style_guidance>private style</art_style_guidance>",
]) {
  assert.equal(
    selectSlpImageProviderPrompt({
      rewrittenPrompt: leakedRewrite,
      rawPrompt,
      privateContext: [internalContext],
    }),
    rawPrompt,
  );
}

// Applying the art style is the rewriter's job, so a prompt that carries the style through must
// survive. Treating style guidance as private context discarded every correctly rewritten prompt
// and sent the styleless draft to the provider instead.
const styledRewrite = `A person reading beside a sunlit window. ${styleGuidance}`;
assert.equal(
  selectSlpImageProviderPrompt({ rewrittenPrompt: styledRewrite, rawPrompt, privateContext: [internalContext] }),
  styledRewrite,
);

// Short user guidance appears verbatim in any prompt that honours it, so it must not be treated as
// a leak. `anime style` in the image instructions used to reject every generation.
const shortInstructionRewrite = "A person reading beside a window, anime style, warm light.";
assert.equal(
  selectSlpImageProviderPrompt({
    rewrittenPrompt: shortInstructionRewrite,
    rawPrompt,
    guidanceContext: ["anime style"],
  }),
  shortInstructionRewrite,
);

// Personality never belongs in a visual prompt, so it stays matched at any length. The block-length
// floor applies only to guidance the user wrote to steer the image.
assert.equal(
  selectSlpImageProviderPrompt({
    rewrittenPrompt: "A person reading beside a window, sardonic and guarded.",
    rawPrompt,
    privateContext: ["sardonic and guarded"],
  }),
  rawPrompt,
);

// A copied prose block is still a leak.
const longPrivateBlock =
  "Mention build, clothing, appearance, pose, expression, setting, lighting, mood, and composition.";
assert.equal(
  selectSlpImageProviderPrompt({
    rewrittenPrompt: `A person reading beside a window. ${longPrivateBlock}`,
    rawPrompt,
    guidanceContext: [longPrivateBlock],
  }),
  rawPrompt,
);

assert.equal(
  selectSlpImageProviderPrompt({
    rewrittenPrompt: "A person reading beside a window with no text.",
    rawPrompt,
    privateContext: ["no text"],
  }),
  rawPrompt,
);
assert.equal(
  selectSlpImageProviderPrompt({
    rewrittenPrompt,
    rawPrompt,
    privateContext: ["."],
  }),
  rewrittenPrompt,
);
for (const shortContext of ["a", "1"]) {
  const contextPrompt = `${rewrittenPrompt} ${shortContext}`;
  assert.equal(
    selectSlpImageProviderPrompt({
      rewrittenPrompt: contextPrompt,
      rawPrompt,
      privateContext: [shortContext],
    }),
    contextPrompt,
  );
}

// Disabled interpretation and rewrite failure both use the raw visual prompt only.
for (const unavailablePrompt of [null, undefined, ""]) {
  const providerPrompt = selectSlpImageProviderPrompt({
    rewrittenPrompt: unavailablePrompt,
    rawPrompt,
  });
  assert.equal(providerPrompt, rawPrompt);
  assert.equal(providerPrompt.includes(internalContext), false);
  assert.equal(providerPrompt.includes(renderedTemplatePrompt), false);
}

// Pony and Pony (AutismMix) (#2922): Slurp lists them after the Engine's Danbooru profile, and a picture drawn with
// either one sends its score tags first and its own negatives, through the same compile the image service runs.
{
  const engineStyles = normalizeImageStyleProfileSettings(null);
  const { styleProfiles } = withSlurpImageStyleProfiles({ styleProfiles: engineStyles });
  const ids = styleProfiles.profiles.map((profile) => profile.id);
  const danbooru = ids.indexOf("danbooru");
  assert.deepEqual(ids.slice(danbooru, danbooru + 3), ["danbooru", "pony", "pony-autismmix"]);
  assert.equal(ids.length, engineStyles.profiles.length + 2);
  assert.equal(
    engineStyles.profiles.some((profile) => profile.id === "pony"),
    false,
    "the Engine's list is not changed",
  );
  // A profile the player (or a later Engine) already has under the same id wins.
  const own = normalizeImageStyleProfileSettings({
    profiles: [{ id: "pony", name: "My Pony", positiveTags: "score_9" }],
  });
  const withOwn = withSlurpImageStyleProfiles({ styleProfiles: own }).styleProfiles.profiles;
  assert.deepEqual(
    withOwn.filter((profile) => profile.id.startsWith("pony")).map((profile) => profile.name),
    ["Pony (AutismMix)", "My Pony"],
  );

  // As the image service draws: the chosen style rides on the connection's defaults, whose own prefixes are dropped.
  const draw = (styleProfileId: string, prompt: string) =>
    compileImagePrompt({
      kind: "illustration",
      prompt,
      styleProfiles,
      imageDefaults: normalizeImageGenerationProfile(
        { styleProfileId, automatic1111: { promptPrefix: "", negativePromptPrefix: "" } },
        "automatic1111",
      ).profile,
    });
  const scene = "1girl, red hair, sitting in a cafe, smiling";

  const pony = draw("pony", scene);
  assert.equal(pony.profile.name, "Pony");
  assert.ok(
    pony.prompt.startsWith("score_9, score_8_up, score_7_up, masterpiece, best quality, absurdres, "),
    pony.prompt,
  );
  assert.match(pony.prompt, /1girl, red hair, sitting in a cafe, smiling$/u);
  assert.ok(
    pony.negativePrompt.startsWith("score_5, score_4, score_3, score_2, score_1, worst quality, low quality, lowres, "),
    pony.negativePrompt,
  );
  assert.match(pony.negativePrompt, /bad composition/u);

  const autismMix = draw("pony-autismmix", scene);
  assert.equal(autismMix.profile.name, "Pony (AutismMix)");
  assert.ok(autismMix.prompt.startsWith("score_9, score_8_up, score_7_up, "), autismMix.prompt);
  assert.doesNotMatch(autismMix.prompt, /masterpiece|best quality|absurdres/u);
  // The negative the provider gets, with Slurp's own terms merged in: specific things only, no quality tags.
  const autismMixNegative = slurpImageNegativeTerms(autismMix.negativePrompt, slurpImageNegativePrompt("suggestive"));
  assert.match(autismMixNegative ?? "", /^text, watermark, logo, signature, /u);
  assert.doesNotMatch(autismMixNegative ?? "", /quality|lowres|bad (?:anatomy|hands|composition)|score_/u);

  // An anime Creator's art style goes behind the score tags for a tag model; a natural prompt still opens with it.
  const [styleLead, body] = slurpSplitStyleLead(pony.prompt, draw("pony", "").prompt);
  assert.ok(styleLead.startsWith("score_9"), styleLead);
  const look = "Anime girl with long red hair and green eyes.";
  const tagged = slurpStyledImagePrompt(styleLead + body, look, "", styleLead);
  assert.ok(tagged.startsWith(styleLead), tagged);
  assert.match(tagged.slice(styleLead.length), /^anime illustration, cel-shaded, 2D\n1girl, red hair/u);
  assert.ok(slurpStyledImagePrompt(styleLead + body, look).startsWith("anime illustration, cel-shaded, 2D\nscore_9"));

  // Every Slurp read of the Engine's image settings goes through Slurp's loader, or a picked style falls back.
  const serverRoot = join(root, "packages/slurp2/src/engine/packages/server/src/slp");
  const sources = readdirSync(serverRoot, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    .map((path) => [path.replaceAll("\\", "/"), readFileSync(join(serverRoot, path), "utf8")] as const);
  assert.deepEqual(
    sources.filter(([, source]) => /\bloadImageGenerationUserSettings\(/u.test(source)).map(([path]) => path),
    ["base/media/slp-image-settings.ts"],
  );
  assert.ok(
    sources.reduce((count, [, source]) => count + (source.match(/\bloadSlurpImageSettings\(/gu)?.length ?? 0), 0) >= 5,
    "the loader, the style list, the Creator style check and both picture services",
  );
  assert.match(
    sources.find(([path]) => path === "features/media/slp-images-service.ts")?.[1] ?? "",
    /const tagModelLead = promptFamily === "natural" \? "" : styleLead;/u,
  );
}

const images = slurp2Source(
  join(root, "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-images.service.ts"),
);
const publicImages = slurp2Source(
  join(root, "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-public-images.service.ts"),
);
for (const source of [images, publicImages]) {
  assert.doesNotMatch(source, /User image instructions:/u);
  assert.match(
    source,
    /privateContext: \[characterPersonality\],\s*guidanceContext: \[configuredImageInstructions, connectionImageInstructions\],/u,
    "art style and image preferences must reach the provider; personality is checked at any length",
  );
  assert.match(source, /selectSlpImageProviderPrompt/u);
  // Creator posts carry the clothing-free look inside the rendered template; a full card paragraph as
  // a prefix pushed the scene past the length cap. Public posts still lead with appearance.
  if (source === images) assert.match(source, /slurpImageLook\(characterDescription\)/u, "creator look must be used");
  else
    assert.match(source, /fallbackPrefix: \[\s*characterDescription/u, "fallbacks must lead with Creator appearance");
  // Both fallback paths — interpretation disabled, and a rejected rewrite — must still carry style.
  assert.match(source, /compiledDraft|compiledPrompt/u);
  // A reviewed prompt is recompiled so the style profile survives the review path.
  assert.match(source, /compiledOverride/u);
  // The success path must be compiled too. The style profile is an Engine setting, and the
  // interpretation model is a text transformation that drops style tags and wording. Sending its
  // output straight to the provider made a selected style apply only when the rewrite was skipped,
  // failed, or was rejected — the style looked intermittent rather than broken.
  assert.match(
    source,
    /const compiledRewrittenPrompt = rewrittenPrompt\s*\?\s*compile(?:Slurp)?ImagePrompt\(\{/u,
    "a successful rewrite must be recompiled before it reaches the provider",
  );
  assert.match(
    source,
    /rewrittenPrompt: acceptedRewrittenPrompt/u,
    "the provider must receive the policy-checked recompiled rewrite, not the raw model output",
  );
  // The recompile must use the same style inputs as the first compile, or it silently applies the
  // global default instead of the connection's selected profile.
  assert.match(
    source,
    /prompt: rewrittenPrompt,\s*styleProfiles: imageSettings\.styleProfiles,\s*imageDefaults,/u,
    "the recompile must use the connection's own style profile and image defaults",
  );
}

console.log("Slurp image instruction regressions passed");
