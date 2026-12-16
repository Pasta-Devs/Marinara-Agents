/**
 * Noodle's "Use memories from Long-Term Memory" switch depends on Long-Term Memory's own
 * "Other Agents can read memories" switch. Reads are injected so the decisions run without a DOM,
 * and this file imports only a type so the regression can load it directly.
 */
import type { LtmSharingOfferResult } from "@social-kit/ltm-sharing";

/**
 * Turning on "Use memories from Long-Term Memory" does nothing for memories while Long-Term Memory's
 * "Other Agents can read memories" switch is off. This asks the player once, and only then writes
 * that one setting.
 */
export async function offerLtmSharing(deps: {
  read: () => Promise<{ longTermMemoryShareWithPackages?: boolean }>;
  confirm: () => Promise<boolean>;
  save: () => Promise<unknown>;
}): Promise<LtmSharingOfferResult> {
  let settings: { longTermMemoryShareWithPackages?: boolean };
  try {
    settings = await deps.read();
  } catch {
    // Long-Term Memory missing or unreadable: the memory status line already says so.
    return "skipped";
  }
  if (settings.longTermMemoryShareWithPackages !== false) return "skipped";
  if (!(await deps.confirm())) return "declined";
  await deps.save();
  return "enabled";
}
