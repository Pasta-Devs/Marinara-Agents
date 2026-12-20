import { extractSlpMentionHandles } from "../../../../../shared/src/slp/slp-mentions.js";
import {
  type SlpAccount,
  type SlpAccountProfileSettings,
  type SlpInteractionType,
} from "../../../../../shared/src/slp/slp-social.types.js";
import { basename } from "path";
import { parseSlpAvatarCrop } from "../records/slp-storage-model.js";
import { normalizeHandle as normalizeSlpHandle } from "@social-kit/handle";

import { slurpWorldNowMs } from "../../../../../shared/src/slp/slp-world-clock.js";
import { parseNestedRecord } from "@social-kit/public-support";

export { characterNameFromRow, getErrorMessage, parseNestedRecord } from "@social-kit/public-support";
export {
  characterContextFromRow,
  escapePromptAttribute,
  escapePromptText,
  slpCreatorCharacterCanonText,
} from "../../base/prompting/slp-prompt-safety.js";

export function galleryImageUrl(filePath: string, fallbackChatId: string) {
  const filename = basename(filePath.replace(/\\/g, "/"));
  return `/api/gallery/file/${encodeURIComponent(fallbackChatId)}/${encodeURIComponent(filename)}`;
}

export function characterGalleryImageUrl(characterId: string, filePath: string) {
  const filename = basename(filePath.replace(/\\/g, "/"));
  return `/api/characters/${encodeURIComponent(characterId)}/gallery/file/${encodeURIComponent(filename)}`;
}

export function sinceHoursIso(hours: number) {
  return new Date(slurpWorldNowMs() - Math.max(1, hours) * 60 * 60 * 1000).toISOString();
}

export function characterAvatarCrop(row: { data: unknown }) {
  return parseSlpAvatarCrop(parseNestedRecord(parseNestedRecord(row.data).extensions).avatarCrop);
}

export function mentionedCharacterAccounts(accounts: SlpAccount[], content: string): SlpAccount[] {
  const mentionedHandles = new Set(extractSlpMentionHandles(content).map(normalizeSlpHandle));
  if (mentionedHandles.size === 0) return [];
  return accounts.filter(
    (account) => account.kind === "character" && mentionedHandles.has(normalizeSlpHandle(account.handle)),
  );
}

export function mentionedAccountMetadata(accounts: SlpAccount[]) {
  return {
    mentionedAccountIds: accounts.map((account) => account.id),
    mentionedEntityIds: accounts.map((account) => account.entityId),
  };
}

export function generatedProfileSettings(location: string, bannerUrl: string | null): SlpAccountProfileSettings {
  return {
    profileGenerated: true,
    location,
    bannerUrl: bannerUrl ?? "",
  };
}

export function interactionDigestVerb(type: SlpInteractionType) {
  if (type === "reply") return "replied on";
  if (type === "vote") return "voted in";
  return "liked";
}

export function noodleDigestAccountLabel(account: Pick<SlpAccount, "kind" | "displayName" | "handle">) {
  const identity = `${account.displayName} (@${account.handle})`;
  return account.kind === "persona" ? `Persona ${identity}` : identity;
}
