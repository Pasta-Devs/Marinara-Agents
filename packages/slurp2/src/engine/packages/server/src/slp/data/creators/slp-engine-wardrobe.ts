import { slurpWardrobeChatKey } from "./slp-wardrobe-storage.js";
import { z } from "zod";
import type { DB } from "../../../db/connection.js";
import { logger } from "../../../lib/logger.js";
import { createAppSettingsStorage } from "../../../services/storage/app-settings.storage.js";
import {
  slpEngineLook,
  slpWardrobeChatMatches,
  slpWardrobeRuntime,
  type SlpWardrobeOwner,
  type SlpEngineWardrobeItem,
} from "../../base/host/slp-wardrobe-host.js";

const link = z.object({ ownerId: z.string(), ownerKind: z.string(), chatId: z.string() });

export async function slpWardrobeChatLink(db: DB, accountId: string) {
  const raw = await createAppSettingsStorage(db).get(slurpWardrobeChatKey(accountId));
  if (typeof raw !== "string") return null;
  try {
    return link.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function saveSlpWardrobeChat(
  db: DB,
  accountId: string,
  owner: SlpWardrobeOwner | null,
  chatId: string | null,
): Promise<boolean> {
  const settings = createAppSettingsStorage(db);
  if (!chatId) {
    await settings.remove(slurpWardrobeChatKey(accountId));
    return true;
  }
  const chat = await slpWardrobeRuntime()?.persistence?.getChat(chatId);
  if (!owner || !chat || !slpWardrobeChatMatches(owner, chat)) return false;
  await settings.set(
    slurpWardrobeChatKey(accountId),
    JSON.stringify({ ownerId: owner.entityId, ownerKind: owner.kind, chatId }),
  );
  return true;
}

export async function loadSlpEngineWardrobe(db: DB, accountId: string, owner: SlpWardrobeOwner | null) {
  const host = slpWardrobeRuntime();
  const saved = await slpWardrobeChatLink(db, accountId);
  const items = new Map<string, SlpEngineWardrobeItem>();
  const result = {
    looks: [] as ReturnType<typeof slpEngineLook>[],
    items,
    chatId: saved?.chatId ?? null,
    chatAvailable: false,
    activeId: null as string | null,
    outfitOff: false,
    form: null as SlpEngineWardrobeItem | null,
  };
  if (!host?.wardrobe || !owner) return result;
  const wardrobe = host.wardrobe;
  try {
    for (const item of await wardrobe.list(owner.entityId)) {
      if (item.kind !== "outfit") continue;
      const look = slpEngineLook(owner, item);
      items.set(look.id, item);
      result.looks.push(look);
    }
  } catch (error) {
    logger.warn(error, "[slurp] Could not read the Engine wardrobe");
  }
  if (saved?.ownerId !== owner.entityId || saved.ownerKind !== owner.kind) return result;
  try {
    const chat = await host.persistence?.getChat(saved.chatId);
    if (!chat || !slpWardrobeChatMatches(owner, chat)) return result;
    const active = await wardrobe.active(owner.entityId, { chatId: saved.chatId });
    result.chatAvailable = true;
    result.outfitOff = active.outfitOff === true;
    result.form = active.form;
    if (active.outfit) {
      const look = slpEngineLook(owner, active.outfit);
      if (!items.has(look.id)) result.looks.push(look);
      items.set(look.id, active.outfit);
      result.activeId = look.id;
    }
  } catch (error) {
    logger.warn(error, "[slurp] Could not read the linked chat wardrobe");
  }
  return result;
}

const imageSelection = z.object({
  ownerId: z.string(),
  outfit: z.string().optional(),
  form: z.string().optional(),
  formDescription: z.string().max(2000).optional(),
});

export function slpWardrobeImageSelection(value: unknown, ownerId: string | undefined) {
  const { data } = imageSelection.safeParse(value);
  return data?.ownerId === ownerId ? data : undefined;
}

export async function slpWardrobePictureReferences(
  ownerId: string,
  outfitId?: string,
  formId?: string,
  formDescription?: string,
) {
  const wardrobe = slpWardrobeRuntime()?.wardrobe;
  if (!wardrobe) return { outfit: [], form: [] };
  try {
    const items = await wardrobe.list(ownerId);
    const pictures = async (item: SlpEngineWardrobeItem | undefined) => {
      if (!item) return [];
      const refs = await Promise.all(
        item.pictures.slice(0, 3).map(async ({ index }) => {
          try {
            const image = await wardrobe.readPicture(ownerId, item.id, index);
            return image ? image.base64 : null;
          } catch {
            return null;
          }
        }),
      );
      return refs.filter((ref) => ref !== null);
    };
    const formItem = items.find((item) => item.id === formId && item.kind === "form");
    // A redraw keeps the saved form. An edited description can make new reference pictures contradict it.
    const matchingForm = formItem?.description.slice(0, 2000) === formDescription ? formItem : undefined;
    const [outfit, form] = await Promise.all([
      pictures(items.find((item) => item.id === outfitId && item.kind === "outfit")),
      pictures(matchingForm),
    ]);
    return { outfit, form };
  } catch (error) {
    logger.warn(error, "[slurp] Could not read Engine wardrobe pictures");
    return { outfit: [], form: [] };
  }
}
