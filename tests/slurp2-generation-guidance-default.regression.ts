import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  LEGACY_EXPLICIT_SLURP_DEFAULT_GENERATION_GUIDANCE,
  LEGACY_SLP_CREATOR_DEFAULT_GENERATION_GUIDANCE,
  LEGACY_SLURP_DEFAULT_GENERATION_GUIDANCE,
  LEGACY_STEAMY_SLURP_DEFAULT_GENERATION_GUIDANCE,
  LEGACY_TYPO_SLURP_DEFAULT_GENERATION_GUIDANCE,
  SLP_CREATOR_DEFAULT_GENERATION_GUIDANCE,
  SLURP_GUIDANCE_PRESETS,
  SLURP_HOUSE_STYLE_GUIDANCE,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/settings/slp-settings-guidance";
import {
  LEGACY_GRAPHIC_SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
  LEGACY_SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
  LEGACY_SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION,
  SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
  SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION,
} from "../packages/slurp2/src/engine/packages/server/src/slp/modules/settings/slp-settings-image-prompts";
import { slurp2BackstageSource } from "./slurp2-backstage-source";
import { slurp2Source } from "./slurp2-source";

// The shipped NoodleR generation guidance is the whole tone contract: it is the only place the
// adult-first balance is stated, it is duplicated in the client so settings can show "Default",
// and normalizeSlurpSettings silently rewrites it for installs that never edited it. A drift
// between any of those three is invisible until a user's customized guidance is thrown away or
// the feature ships a tone the README and onboarding deny.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const storage = slurp2Source("packages/slurp2/src/engine/packages/server/src/services/storage/slurp.storage.ts");
const home = slurp2Source("packages/slurp2/src/engine/packages/client/src/components/slurp/SlurpHome.tsx");
const settings = slurp2BackstageSource();
const readme = slurp2Source("packages/slurp2/README.md");
const enLocale = slurp2Source("packages/slurp2/src/engine/packages/client/src/localization/locales/en.json");
const generation = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-generation.service.ts",
);
const stageDraft = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-stage-profile-draft.service.ts",
);
const replyGeneration = slurp2Source(
  "packages/slurp2/src/engine/packages/server/src/services/slurp/slurp-reply-generation.service.ts",
);

/** The three spice levels, as the literal block both sides must agree on character for character. */
function guidancePresets(source: string): string {
  const match = source.match(/const SLURP_GUIDANCE_PRESETS = \{([\s\S]*?)\n\} as const;/u);
  assert.ok(match, "SLURP_GUIDANCE_PRESETS must be a single object of double-quoted literals");
  return match[1];
}

const serverPresets = guidancePresets(storage);
const serverDefault = SLP_CREATOR_DEFAULT_GENERATION_GUIDANCE;
assert.doesNotMatch(home, /SLP_CREATOR_DEFAULT_GENERATION_GUIDANCE/u);
assert.equal(
  guidancePresets(settings),
  serverPresets,
  "Slurp settings and server spice levels must match exactly, or the level picker cannot tell which one is active",
);

// Since 0.3.17 the shipped default is the house style. It names no spice level: the level and the
// Language choice reach the prompt as their own lines. The three old levels stay so an install that
// still holds one can be recognised and migrated. Every level is adult-first; they differ only in
// how explicit they let the posts get.
assert.match(serverDefault, /adults \(18\+\)/u);
assert.match(serverDefault, /^All Slurp creators and viewers/u);

const levels = ["mild", "steamy", "explicit"] as const;
for (const level of levels)
  assert.match(serverPresets, new RegExp(`\\n  ${level}:\\s+"`, "u"), `missing level: ${level}`);
assert.equal(serverDefault, SLURP_HOUSE_STYLE_GUIDANCE, "the house style must be the shipped default");
assert.ok(
  !(Object.values(SLURP_GUIDANCE_PRESETS) as string[]).includes(serverDefault),
  "the shipped default must not be one of the spice levels",
);
// Settings writes the client's copy on "Restore default" and compares against it to show "Default".
const clientDefault = settings.match(/export const DEFAULT_SLURP_GENERATION_GUIDANCE =\s+("(?:[^"\\]|\\.)*");/u);
assert.ok(clientDefault, "the client default must be a single double-quoted literal");
assert.equal(JSON.parse(clientDefault[1]), serverDefault, "the client and server defaults must match exactly");
// The levels must actually differ in explicitness, or the control does nothing.
assert.match(
  serverPresets,
  /\n  mild:\s+"[^"]*[Dd]o not write explicit/u,
  "the mild level must forbid explicit detail",
);
assert.match(serverPresets, /\n  explicit:\s+"[^"]*norm here rather than the exception/u);
assert.doesNotMatch(serverPresets, /\n  mild:\s+"[^"]*norm here rather than the exception/u);
for (const level of levels) assert.match(serverPresets, new RegExp(`\\n  ${level}:\\s+"[^"]*adults \\(18\\+\\)`, "u"));
// The typo'd build of the middle level must migrate forward rather than look like a user edit.
assert.doesNotMatch(serverPresets, /normallly/u);
assert.match(serverPresets, /\n  steamy:\s+"[^"]*tits, nipples, ass, pussy, clit, cock, balls, cum/u);
assert.match(serverPresets, /\n  explicit:\s+"[^"]*tits, nipples, ass, pussy, clit, cock, balls, cum/u);
assert.doesNotMatch(serverPresets, /\n  mild:\s+"[^"]*tits, nipples, ass/u);
// Since 0.2.9 both image defaults follow the post's own explicitness instead of carrying a word list.
assert.match(
  SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
  /Add nudity, explicit anatomy, or sexual activity only when the post or an explicit trusted instruction already requires it\./u,
  "the image instructions must draw a post as explicit as the post itself",
);
assert.match(
  SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION,
  /Preserve [^.]*sexual intensity\. Preserve explicit style/u,
  "the prompt rewrite must keep the post's sexual intensity and explicit style",
);
assert.doesNotMatch(generation, /"[^"\n]*NoodleR/u);
assert.doesNotMatch(stageDraft, /"[^"\n]*NoodleR/u);
assert.doesNotMatch(replyGeneration, /"[^"\n]*NoodleR/u);

// Creator settings must stay package-owned. The migration reads prior Slurp values once, but
// active normalization and writes must not use the public Noodle schema, defaults, or key.
assert.match(storage, /const SLURP_SETTINGS_KEY = "slurp2\.settings";/u);
assert.match(storage, /export const slurpSettingsSchema = z\.object\(/u);
assert.match(storage, /export type SlurpSettings = z\.infer<typeof slurpSettingsSchema>;/u);
assert.doesNotMatch(storage, /DEFAULT_SLP_SETTINGS|slpSettingsSchema|SlpSettingsUpdateInput/u);
assert.doesNotMatch(storage, /"noodle\.settings"/u);

// Player-facing copy must not deny the shipped default.
assert.doesNotMatch(readme, /does not make content mature by default/u);
assert.doesNotMatch(enLocale, /does not make content mature by default/u);
assert.match(readme, /shipped default guidance is adult-first/u);
// The copy itself lives in the locale catalog; the surface only references the keys.
assert.match(enLocale, /"ui\.slurp\.settings\.prompts\.restoreDefault": "Restore default"/u);
assert.match(enLocale, /"ui\.slurp\.settings\.prompts\.edit": "Edit prompt"/u);
assert.match(enLocale, /"ui\.slurp\.settings\.prompts\.save": "Save prompt"/u);
assert.match(settings, /ui\.slurp\.settings\.images\.instructions/u);
assert.match(enLocale, /Edit image generation prompt/u);
// The spice picker must reach the surface, not just the catalog.
assert.match(settings, /SLURP_GUIDANCE_PRESETS\[level\]/u, "the spice picker must apply a shipped level");
assert.match(settings, /restoreDefaultImagePrompt/u);
assert.match(settings, /saveImagePrompt/u);
assert.match(settings, /DEFAULT_SLURP_IMAGE_GENERATION_PROMPT/u);

// normalizeSlurpSettings imports the Engine's logger; the package build stacks the host overlay's logger there.
const overlayLogger = join(repo, "sources/host-runtime-overlay/packages/server/src/lib/logger.ts");
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith("/lib/logger.js") && context.parentURL?.endsWith("/modules/settings/slp-settings.ts"))
      return { url: pathToFileURL(overlayLogger).href, shortCircuit: true };
    return next(specifier, context);
  },
});

async function main() {
  const { normalizeSlurpSettings } = await import(
    pathToFileURL(join(repo, "packages/slurp2/src/engine/packages/server/src/slp/modules/settings/slp-settings.ts"))
      .href
  );
  // Stored settings arrive as the JSON string saved under slurp2.settings.
  const read = (stored: Record<string, unknown>) => normalizeSlurpSettings(JSON.stringify(stored));

  const fresh = normalizeSlurpSettings(null);
  assert.equal(fresh.generationGuidance, SLURP_HOUSE_STYLE_GUIDANCE);
  assert.equal(fresh.imageGenerationPrompt, SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT);
  assert.equal(fresh.imagePromptInterpretation, SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION);

  // An install that never edited the guidance stored a shipped default verbatim; it moves to today's default.
  for (const shipped of [
    LEGACY_SLP_CREATOR_DEFAULT_GENERATION_GUIDANCE,
    LEGACY_SLURP_DEFAULT_GENERATION_GUIDANCE,
    LEGACY_TYPO_SLURP_DEFAULT_GENERATION_GUIDANCE,
    LEGACY_STEAMY_SLURP_DEFAULT_GENERATION_GUIDANCE,
  ])
    assert.equal(read({ generationGuidance: shipped }).generationGuidance, SLURP_HOUSE_STYLE_GUIDANCE);
  // The old explicit default becomes the explicit level, which the spice migration then reads as dirty Language.
  assert.equal(
    read({ generationGuidance: LEGACY_EXPLICIT_SLURP_DEFAULT_GENERATION_GUIDANCE }).generationGuidance,
    SLURP_GUIDANCE_PRESETS.explicit,
  );
  // A level is left for the spice migration, which needs it to pick the Language.
  assert.equal(
    read({ generationGuidance: SLURP_GUIDANCE_PRESETS.mild }).generationGuidance,
    SLURP_GUIDANCE_PRESETS.mild,
  );
  // The comparison is exact: one changed character makes the text the player's own, and it is kept.
  for (const edited of [`${LEGACY_STEAMY_SLURP_DEFAULT_GENERATION_GUIDANCE} `, "Keep every post short."])
    assert.equal(read({ generationGuidance: edited }).generationGuidance, edited);

  for (const shipped of [
    undefined,
    "",
    LEGACY_SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
    LEGACY_GRAPHIC_SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
  ])
    assert.equal(
      read({ imageGenerationPrompt: shipped }).imageGenerationPrompt,
      SLP_CREATOR_DEFAULT_IMAGE_GENERATION_PROMPT,
    );
  assert.equal(read({ imageGenerationPrompt: "Soft film grain." }).imageGenerationPrompt, "Soft film grain.");
  assert.equal(
    read({ imagePromptInterpretation: LEGACY_SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION })
      .imagePromptInterpretation,
    SLP_CREATOR_DEFAULT_IMAGE_PROMPT_INTERPRETATION,
  );

  console.log("NoodleR generation guidance default regressions passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
