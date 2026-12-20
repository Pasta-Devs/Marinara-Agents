import assert from "node:assert/strict";

import {
  labelKeys,
  localizedLabel,
  rejectionReasonKey,
  scopeTargetLabel,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/display-labels.js";

const localizedDefaults = {
  chat: "Localized chat",
  character: "Localized character",
  group: "Localized branch group",
  persona: "Localized persona",
} as const;
const missingPersona = "Missing persona";
const personaFallbacks = {
  ...localizedDefaults,
  persona: missingPersona,
};

assert.equal(
  scopeTargetLabel("persona", "missing-persona", [], personaFallbacks),
  missingPersona,
  "a missing persona uses the caller override",
);
assert.equal(
  scopeTargetLabel(
    "persona",
    "deleted-persona",
    [{ id: "deleted-persona", label: "deleted-persona" }],
    personaFallbacks,
  ),
  missingPersona,
  "an unresolved ID-shaped persona label uses the caller override",
);

for (const kind of ["chat", "character", "group"] as const) {
  assert.equal(
    scopeTargetLabel(kind, `missing-${kind}`, [], personaFallbacks),
    localizedDefaults[kind],
    `the persona override preserves the localized ${kind} fallback`,
  );
}

assert.equal(
  scopeTargetLabel("persona", "known-persona", [{ id: "known-persona", label: "Known persona" }], personaFallbacks),
  "Known persona",
  "a real target label takes precedence over every fallback",
);

assert.equal(
  scopeTargetLabel("local_character", "missing-local", [], { local_character: "Local character fallback" }),
  "Local character fallback",
  "local_character respects fallback overrides",
);

const testLocalize = (key: string) => `translated:${key}`;
assert.equal(
  localizedLabel("critical", testLocalize, labelKeys.importance),
  "translated:ui.longTermMemory.memoryvault.critical",
);
assert.equal(
  localizedLabel("roleplay", testLocalize, labelKeys.mode),
  "translated:ui.longTermMemory.sourcesworkspace.roleplay",
);
assert.equal(localizedLabel("future_value", testLocalize, labelKeys.mode), "Future value");

process.stdout.write(
  "Long-Term Memory scope fallback regression: localized defaults, per-kind overrides, and display labels ok\n",
);

// A rejection says why in one plain sentence: by validator code, then by reason, then one generic sentence.
const rq = "ui.longTermMemory.reviewqueue.";
assert.equal(
  rejectionReasonKey({ reason: "invalid_format", validatorCode: "scene_only_tone_or_anchor" }),
  `${rq}rejectionCodeSceneOnlyToneOrAnchor`,
  "a known validator code has its own sentence",
);
assert.equal(
  rejectionReasonKey({ reason: "placeholder_output", validatorCode: "placeholder_section_key" }),
  `${rq}rejectionReasonPlaceholderOutput`,
  "an unmapped code falls back to its reason's sentence",
);
assert.equal(
  rejectionReasonKey({ reason: "invalid_format" }),
  `${rq}rejectionReasonInvalidFormat`,
  "no code uses the reason's sentence",
);
assert.equal(
  rejectionReasonKey({ reason: "from_a_newer_server" as never, validatorCode: "also_new" }),
  `${rq}rejectionReasonOther`,
  "an unknown reason and code use the generic sentence",
);
