import { createHash } from "node:crypto";
import type { SlpWardrobeLook } from "../../../../../shared/src/slp/slp-wardrobe.js";

// The read-only capability surface used by Slurp. The vendored build snapshot predates wardrobe.
export type SlpEngineWardrobeItem = {
  id: string;
  name: string;
  kind: "outfit" | "form";
  description: string;
  tags?: string[];
  pictures: { index: number }[];
};

type WardrobeChat = { id: string; name: string; characterIds: string[]; personaId: string | null };

export type SlpWardrobeRuntime = {
  wardrobe?: {
    list(ownerId: string): Promise<SlpEngineWardrobeItem[]>;
    active(
      ownerId: string,
      options: { chatId: string },
    ): Promise<{
      outfit: SlpEngineWardrobeItem | null;
      form: SlpEngineWardrobeItem | null;
      outfitOff?: true;
    }>;
    readPicture(ownerId: string, itemId: string, index: number): Promise<{ base64: string; mimeType: string } | null>;
  };
  persistence?: {
    getChat(chatId: string): Promise<WardrobeChat | null>;
    listChats(): Promise<WardrobeChat[]>;
  };
};

let runtime: SlpWardrobeRuntime | undefined;

export function setSlpWardrobeRuntime(value: SlpWardrobeRuntime | undefined) {
  runtime = value;
}

export function slpWardrobeRuntime() {
  return runtime?.wardrobe ? runtime : undefined;
}

export type SlpWardrobeOwner = { kind: string; entityId: string; displayName: string };

export function slpWardrobeChatMatches(owner: SlpWardrobeOwner, chat: WardrobeChat): boolean {
  return owner.kind === "persona"
    ? chat.personaId === owner.entityId
    : owner.kind === "character" && chat.characterIds.includes(owner.entityId);
}

export function slpEngineLookId(ownerId: string, itemId: string): string {
  return `engine:${createHash("sha256")
    .update(JSON.stringify([ownerId, itemId]))
    .digest("hex")}`;
}

export function slpEngineLook(owner: SlpWardrobeOwner, item: SlpEngineWardrobeItem): SlpWardrobeLook {
  const name = item.name.trim() || "Outfit";
  const description = item.description.trim() || name;
  return {
    id: slpEngineLookId(owner.entityId, item.id),
    name,
    // The closet list is an index; the look a post picks sends its whole description.
    summary: description.slice(0, 180),
    description,
    tags: item.tags ?? [],
    suitability: "both",
    enabled: true,
    source: { kind: "engine", label: owner.displayName },
    // The host gives no timestamps. Recency comes from Slurp's own post history.
    createdAt: "1970-01-01T00:00:00.000Z",
    updatedAt: "1970-01-01T00:00:00.000Z",
  };
}
