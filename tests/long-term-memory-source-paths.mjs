import { fileURLToPath } from "node:url";

// Long-Term Memory source files read by the source-text regressions. Moving a file changes one line here.
const client = "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/";
const server = "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/";
const at = (path) => fileURLToPath(new URL(path, import.meta.url));

export const ltmClientRoot = at(client);

export const ltmSourcePaths = {
  activity: at(`${client}settings/ActivityView.tsx`),
  activityDetail: at(`${client}settings/ActivityDetail.tsx`),
  activityText: at(`${client}settings/activity-text.ts`),
  api: at(`${client}api.ts`),
  availabilityTabRail: at(`${client}AvailabilityTabRail.tsx`),
  bulkAvailability: at(`${client}vault/BulkAvailabilityWorkbench.tsx`),
  detail: at(`${client}LongTermMemoryDetail.tsx`),
  interop: at(`${server}sources/interop.ts`),
  lastInjectionSummary: at(`${client}LastInjectionSummary.tsx`),
  locale: at(`${client}locales/en.json`),
  localeKo: at(`${client}locales/ko.json`),
  localization: at(`${client}localization.tsx`),
  fixBar: at(`${client}vault/useVaultFix.tsx`),
  identityRepairItem: at(`${client}review/IdentityRepairItem.tsx`),
  troubleshooting: at(`${client}settings/TroubleshootingPanel.tsx`),
  navigation: at(`${client}LongTermMemoryNavigation.tsx`),
  picker: at(`${client}picker.tsx`),
  reviewQueue: at(`${client}review/ReviewQueue.tsx`),
  routes: at(`${server}routes/notes.ts`),
  settings: at(`${client}settings/MemorySettings.tsx`),
  sharedControls: at(`${client}shared-controls.tsx`),
  sourceScopeCombobox: at(`${client}SourceScopeCombobox.tsx`),
  sourcesWorkspace: at(`${client}sources/SourcesWorkspace.tsx`),
  types: at(`${client}types.ts`),
  vault: at(`${client}vault/MemoryVault.tsx`),
  vaultRow: at(`${client}vault/VaultRow.tsx`),
  vaultKeywordBox: at(`${client}vault/KeywordBox.tsx`),
  vaultLinkDialog: at(`${client}vault/LinkMemoryDialog.tsx`),
  workspaceLayout: at(`${client}LtmWorkspace.tsx`),
};
