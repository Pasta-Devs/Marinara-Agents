import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A review's findings: settings and cross-cutting, low.
const pkg = join(import.meta.dirname, "..", "packages/slurp2/src/engine/packages");
const read = (path: string) => readFileSync(join(pkg, path), "utf8");
const en = JSON.parse(read("client/src/slp/locales/en.json")) as Record<string, string>;

// Reset drops staged edits of the same keys.
assert.match(read("client/src/slp/app/backstage/SlpBackstageShell.tsx"), /!\(key in reset\)/u);
// Studio, Activity and valid Backstage places survive a reload.
const store = read("client/src/slp/base/state/slp-package-store.ts");
assert.match(store, /case "studio":\s*case "notifications":\s*return true;/u);
assert.match(store, /legacy && !\(isSlpBackstageSection\(value\.section\) && isSlpBackstageTarget\(value\.target\)\)/u);
// Page names are localized.
assert.equal(en["ui.slurp.settings.backstage.targets.improve"], "Improve with AI");
assert.doesNotMatch(
  read("client/src/slp/features/backstage/SlpBackstageNavigation.tsx"),
  /\{SLP_BACKSTAGE_TARGET_LABELS\[item\]\}/u,
);
// No persona → an honest empty page.
assert.match(
  read("client/src/slp/app/screens/SlpHomeDestinations.tsx"),
  /!viewerPersonaId &&\s*\(navigation\.view === "wallet"/u,
);
// The open chat resets with the persona.
assert.match(
  read("client/src/slp/features/messages/SlpMessages.tsx"),
  /if \(threadPersonaId !== personaId\) \{\s*setThreadPersonaId\(personaId\);\s*setOpenThreadId\(null\);/u,
);
// Rebalance failures are reported.
assert.equal(
  (read("client/src/slp/features/audience/SlpFanTypesPanel.tsx").match(/rebalanceFailed/gu) ?? []).length >= 2,
  true,
);
// English singulars exist for count copy.
for (const key of [
  "ui.slurp.studio.likes",
  "ui.slurp.moments.views",
  "ui.slurp.settings.backstage.apply.staged",
  "ui.noodle.noodlepostcard.showMoreComments",
])
  assert.ok(en[`${key}_one`] && !/\{\{count\}\} \w+s\b/u.test(en[`${key}_one`]!.replace("{{count}} more", "")), key);

console.log("slurp2 fix1 settings low regression passed");
