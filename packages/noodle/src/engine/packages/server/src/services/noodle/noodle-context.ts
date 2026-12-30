import {
  PROFESSOR_MARI_ID,
  type ChatMode,
  type NoodleCarryoverTarget,
  type NoodleDigestEntry,
} from "@marinara-engine/shared";
import type { DB } from "../../db/connection.js";
import { wrapContent } from "../prompt/format-engine.js";
import { createNoodleStorage } from "../storage/noodle.storage.js";
import { sinceHoursIso } from "./noodle-public-support.js";

function modeAllowed(carryoverModes: readonly NoodleCarryoverTarget[], chatMode: ChatMode) {
  if (carryoverModes.includes("conversation") && chatMode === "conversation") return true;
  if (carryoverModes.includes("roleplay") && chatMode === "roleplay") return true;
  if (carryoverModes.includes("game") && chatMode === "game") return true;
  return false;
}

/** The newest `maxItems` digest entries, in chronological order. */
export function buildNoodleCarryoverBlock(
  newestFirstDigests: readonly Pick<NoodleDigestEntry, "content">[],
  maxItems: number,
  wrapFormat: "xml" | "markdown" | "none",
): string | null {
  const lines = newestFirstDigests
    .slice(0, Math.max(0, Math.floor(maxItems)))
    .map((digest) => digest.content.trim())
    .filter(Boolean)
    .reverse()
    .map((content) => `- ${content}`);
  return lines.length > 0 ? wrapContent(lines.join("\n"), "Recent Social Media Activity", wrapFormat) : null;
}

export async function buildRecentSocialMediaActivityBlock(input: {
  db: DB;
  chatMode: ChatMode;
  characterIds: string[];
  personaId: string | null;
  wrapFormat: "xml" | "markdown" | "none";
}): Promise<string | null> {
  const noodle = createNoodleStorage(input.db);
  const settings = await noodle.getSettings();
  if (!modeAllowed(settings.carryoverModes, input.chatMode)) return null;

  const accountIds = new Set<string>();
  const characterAccounts = await noodle.getAccountsByEntities("character", input.characterIds);
  for (const account of characterAccounts) {
    if (account.entityId === PROFESSOR_MARI_ID && !settings.allowProfessorMari) continue;
    if (account.invited) accountIds.add(account.id);
  }
  if (input.personaId) {
    const personaAccount = await noodle.getAccountByEntity("persona", input.personaId);
    if (personaAccount) accountIds.add(personaAccount.id);
  }
  if (accountIds.size === 0) return null;

  const digests = await noodle.listDigests({
    since: sinceHoursIso(settings.carryoverHours),
    limit: Math.max(settings.carryoverMaxItems * 4, 20),
  });
  const relevant = digests.filter((digest) => digest.accountIds.some((id) => accountIds.has(id)));
  return buildNoodleCarryoverBlock(relevant, settings.carryoverMaxItems, input.wrapFormat);
}
