import assert from "node:assert/strict";

import { slurp2Source } from "./slurp2-source";

const root = "packages/slurp2/src/engine/packages/client/src/slp/features/creators/";
const modal = slurp2Source(`${root}settings/SlpCreatorSettingsModal.tsx`);
const editor = slurp2Source(`${root}SlpCreatorProfileEditor.tsx`);
const sections = slurp2Source(`${root}settings/slp-creator-settings-sections.ts`);
const modalSections = slurp2Source(`${root}settings/SlpCreatorSettingsSections.tsx`);
const publishingSections = slurp2Source(`${root}settings/SlpCreatorPublishingSection.tsx`);
const profileScreen = slurp2Source(
  "packages/slurp2/src/engine/packages/client/src/slp/app/screens/SlpScreenProfile.tsx",
);
const contract = slurp2Source(`${root}settings/slp-creator-settings-contract.ts`);
const creatorsPanel = slurp2Source(
  "packages/slurp2/src/engine/packages/client/src/slp/features/creators/SlpCreatorsPanel.tsx",
);
const bulkEdit = slurp2Source(
  "packages/slurp2/src/engine/packages/client/src/slp/features/creators/SlpCreatorBulkEdit.tsx",
);
const metrics = slurp2Source(
  "packages/slurp2/src/engine/packages/client/src/slp/features/creators/SlpCreatorMetrics.tsx",
);

assert.match(modal, /accountsQuery\.isError/u, "Creator load failures must render an error state");
assert.match(modal, /accountsQuery\.refetch\(\)/u, "Creator load failures must offer retry");
assert.match(modal, /sections\.map\(\(section\) =>/u, "all sections stay mounted across tab changes");
assert.match(modal, /hidden=\{section\.id !== activeSection\?\.id\}/u, "inactive sections stay out of view");
assert.match(modal, /dirtyRef\.current &&[\s\S]*showConfirmDialog/u, "modal exit confirms dirty profile edits");
assert.match(modal, /onSaveStateChange=\{section\.id === "profile" \? reportProfileSaveState : undefined\}/u);
assert.match(modal, /dirtyRef\.current = state\.dirty/u, "Identity reports dirty and save state to the modal");
// The phone section picker is the Engine's Select: its trigger is announced and labelled, its list
// opens in a dialog, and focus returns to the trigger when it closes.
assert.match(
  modal,
  /<Select\s+label=\{t\("ui\.slurp\.settings\.creators\.sectionsTitle"[\s\S]*?onChange=\{setTab\}/u,
  "mobile section picker is a labelled field that opens the section list",
);
assert.match(
  modal,
  /<div className="hidden sm:block">\s*<Tabs\s[\s\S]*?onChange=\{setTab\}[\s\S]*?columns=\{1\}/u,
  "desktop keeps the vertical section list, as the Engine's tab bar in one column",
);
assert.match(modal, /panelClassName="noodle-icon-scope sm:h-\[min\(90dvh,52rem\)\]"/u);
assert.match(modal, /contentClassName="flex min-h-0 flex-col !overflow-hidden"/u);
assert.match(modal, /sm:min-h-0 sm:w-52 sm:overflow-y-auto/u, "desktop sidebar scrolls independently");
assert.match(modal, /className=\{`min-h-11 w-full [^`]*sm:hidden/u, "the section field shows on phones only");
assert.match(modal, /className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain/u);
assert.match(modal, /profileSaveState &&[\s\S]*profileSaveState\.save/u, "modal owns the profile save footer");
assert.match(modal, /profileSaveState\.discard/u, "modal footer can discard the profile draft");
assert.match(
  modal,
  /role="tabpanel"[\s\S]*sticky bottom-0[\s\S]*profileSaveState\.save[\s\S]*<\/div>\n\s*<\/div>\n\s*\)\}\n\s*<\/Modal>/u,
  "the profile save bar sits inside the tab panel, so it never takes width from the tab content",
);
assert.doesNotMatch(modal, /sm:ps-56/u, "the save bar is no longer a padded column beside the panel");
assert.match(editor, /showFooter=\{false\}/u, "nested profile footer is hidden in the modal");
assert.match(editor, /showAvatarControls=\{false\}/u, "the artwork editor replaces the old avatar-only controls");
assert.match(editor, /useUploadCreatorAvatar\(\)/u);
assert.match(editor, /useUploadCreatorBanner\(\)/u);
// 3c: drawing the avatar or banner folds into the shared picture assist.
assert.match(editor, /<SlpPictureAssist/u);
assert.match(editor, /onSaveStateChange\?\.\(/u, "profile editor reports save state to the modal");
assert.match(editor, /onDirtyChange\?\.\(JSON\.stringify\(draft\) !== JSON\.stringify\(initialDraft\)\)/u);
assert.match(editor, /onDirtyChange\?\.\(false\)/u, "save and discard clear the dirty state");
assert.match(sections, /id: "overview"[\s\S]*Component: SlpCreatorOverviewSection/u);
assert.doesNotMatch(sections, /group:/u, "seven tabs need no group headings");
const overview = slurp2Source(`${root}settings/SlpCreatorOverviewSection.tsx`);
assert.match(overview, /export function SlpCreatorOverviewSection/u);
assert.match(overview, /overviewNeedsReview/u);
assert.match(overview, /useSlpCreatorSettingsStore\.getState\(\)\.setTab\(block\)/u, "every tile opens its block");
for (const block of ["automation", "storylines", "continuity", "audience"]) {
  assert.match(overview, new RegExp(`block="${block}"`, "u"), `a status tile opens ${block}`);
}
assert.match(overview, /<Switch[\s\S]*updateAuto\.mutate/u, "auto-post is switchable from the overview");
assert.match(
  overview,
  /useSlurpContinuity\(active \? creator\.id : null\)/u,
  "memory counts load only while the tab is visible",
);
assert.doesNotMatch(modalSections, /SlpCreatorOverviewSection/u);
assert.match(sections, /defaultLabel: "Audience activity"/u);
assert.match(sections, /id: "content-rules",[\s\S]*blocks: blocks\("content-rules"\)/u);
assert.match(publishingSections, /mode === "content-rules"/u);
assert.match(modalSections, /SettingAnchor settingKey="creatorCollabs"/u);
assert.match(contract, /creatorCollabs: "collaborations"/u);
assert.match(contract, /characterImageInstructions: "production"/u);
assert.match(profileScreen, /tab: "automation"/u);
assert.match(creatorsPanel, /attentionReasons\(creator, t\)/u);
assert.match(creatorsPanel, /reasons\.join\(" · "\)/u);
assert.ok(creatorsPanel.indexOf("{!bulkCreatorIds && accountsQuery") < 0, "continuity no longer precedes the roster");
assert.match(creatorsPanel, /<SlpContinuityOverview/u, "continuity remains available below the roster");
assert.match(bulkEdit, /changeSummary/u);
assert.match(bulkEdit, /pendingChanges/u);
assert.match(bulkEdit, /Object\.keys\(patch\)\.length === 0/u, "empty bulk patches stay disabled");
assert.match(metrics, /compact\.format\(metrics\.posts\)/u, "directory rows use compact metrics");

// Seven tabs; every older section id still opens the tab that holds it.
const store = slurp2Source(`${root}settings/slp-creator-settings-store.ts`);
const tabBlocks = slurp2Source(`${root}settings/SlpCreatorSettingsTab.tsx`);
assert.equal((sections.match(/^  \{\n    id: "/gmu) ?? []).length, 14 + 7, "14 blocks, 7 tabs");
for (const [block, tab] of [
  ["identity", "profile"],
  ["appearance", "profile"],
  ["wardrobe", "profile"],
  ["automation", "posting"],
  ["production", "posting"],
  ["storylines", "posting"],
  ["collaborations", "posting"],
  ["audience", "fans"],
  ["messages", "fans"],
  ["continuity", "memory"],
  ["improve", "tools"],
  ["danger", "tools"],
]) {
  assert.match(store, new RegExp(`\\n  "?${block}"?: "${tab}",`, "u"), `${block} opens ${tab}`);
}
assert.match(store, /tab: slpCreatorSettingsTabFor\(options\?\.tab \?\? "overview"\)/u);
assert.match(
  store,
  /setTab: \(tab\) => set\(\{ tab: slpCreatorSettingsTabFor\(tab\), settingKey: slpCreatorBlockAnchor\(tab\) \}\)/u,
);
assert.match(
  tabBlocks,
  /onDirtyChange=\{block\.id === "identity" \? props\.onDirtyChange : undefined\}/u,
  "only Identity guards unsaved edits",
);
assert.match(tabBlocks, /settingKey=\{`block:\$\{block\.id\}`\}/u, "older ids scroll to their block");
assert.match(modal, /\{tab === "profile" && profileSaveState && \(/u);

console.log("slurp2 Creator settings safety regression passed");
