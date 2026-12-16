// Noodle's and Slurp's "use memories" status depends on Long-Term Memory's "Other Agents can read memories" switch.
// Reads are injected so the decisions run without a DOM.

export type MemoryStatus = "ok" | "missing" | "off" | "error" | null;

/**
 * The server keeps the outcome of the last recall, so an "off" can outlive the switch that caused it.
 * Only "off" is checked against Long-Term Memory's current setting; every other status is returned as is.
 */
export async function currentMemoryStatus(deps: {
  read: () => Promise<{ status: MemoryStatus }>;
  readLtm: () => Promise<{ longTermMemoryShareWithPackages?: boolean }>;
}): Promise<{ status: MemoryStatus }> {
  const result = await deps.read();
  if (result.status !== "off") return result;
  try {
    if ((await deps.readLtm()).longTermMemoryShareWithPackages !== false) return { status: null };
  } catch {
    // Unreadable: keep the recorded "off".
  }
  return result;
}

export type LtmSharingOfferResult = "skipped" | "declined" | "enabled";
