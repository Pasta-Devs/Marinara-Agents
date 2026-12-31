// Quartermaster — capability package server entrypoint.
// Owns the per-chat, per-owner inventory: stored in persistence.documents
// (kind "inventory", one document per chat+owner), served under
// /api/quartermaster so the client element can read and mutate it. Item
// images and outfit portraits are files in the package's own folder
// (api.files), and the routes take and return web-standard Request/Response
// (api.registerRoutes), both Capability API 1.866. The copy of an outfit
// portrait that becomes the persona's real avatar is saved and removed by the
// Engine (api.media, Capability API 1.867).
//
// A flat item list for the persona only (name, description, quantity,
// location), a fixed equip-slot vocabulary, and saved outfits (named
// snapshots of the equip-slot state). No party members yet.
//
// Also wires up agents.json's single "quartermaster" entry as a real
// post_processing pipeline agent — an LLM call that reads each turn's
// narration and returns a full-snapshot description of the owner's current
// items/equip state, which reconcileTrackerOutput turns into real mutations
// against this same store. One agent def doing both UI/storage identity and
// the real LLM call, not two — every other package in this repo ships
// exactly one (Memory Nag is the precedent for this exact hybrid shape:
// client+server+routes AND a real post_processing agent, all under one
// entry). See reconcileTrackerOutput's own comment for the design.
//
// Also registers a prompt-context contributor (inventorySummaryText) that
// feeds a curated, location-aware inventory summary to the NARRATOR every
// generation — separate from the agent's own prepareContext, which feeds the
// TRACKER AGENT its prior state instead.
//
// location is one of:
//   "bag"                 — carried, unequipped
//   "equipped:<slot>"     — <slot> must be one of EQUIP_SLOTS
//   "stored:<free text>"  — a named stash ("at home", "in the car")
//
// Slot naming: deliberately NOT split left/right the way Beholder's physical-
// state tracker is (head/foot/ear/eye pairs stay one slot each here — an
// equip model needs one item per slot, and a pair of boots is one inventory
// item, not two). Hands stay split (weapon_left_hand/weapon_right_hand)
// since dual-wielding and shield+weapon are real, common cases worth the
// precision. Layered slots (underwear/clothing/armor) are named
// <garment-type>_<region> rather than reusing the extension's UI-column
// grouping, so a future narrative-driven equip agent can reason about
// exactly what and where from the slot id alone. Clothing layers by
// position, inside out: clothing_* (inner, the first layer over underwear),
// midlayer_*, outerwear_* — so layering stays one item per slot. The ids are
// never renamed (saved data stores them); only the display labels say
// Inner/Mid/Outer. extra_wearable_1-3 hold worn items no other slot fits.
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// The order equippedItemNamesText (appearance macro, image prompts) lists
// items in, so worn layers run outer → inner: armor, outerwear, midlayer,
// clothing, underwear; footwear before socks; extras last. Mirrored exactly by
// 05-state.js's QM_EQUIP_SLOTS and agents.json's slot list (a test checks).
const EQUIP_SLOTS = [
  "head",
  "neck",
  "eyes",
  "ears",
  "armor_torso",
  "armor_legs",
  "outerwear_torso",
  "outerwear_legs",
  "midlayer_torso",
  "midlayer_legs",
  "clothing_torso",
  "clothing_legs",
  "underwear_top",
  "underwear_bottom",
  "back",
  "hands",
  "weapon_left_hand",
  "weapon_right_hand",
  "feet",
  "socks",
  "belt",
  "extra_wearable_1",
  "extra_wearable_2",
  "extra_wearable_3",
];
const EQUIP_SLOT_SET = new Set(EQUIP_SLOTS);
// Three of the extension's original SLOT_GROUPS toggles (armor/underwear/
// weapon) — the rest of the slots ("just regular slots", per the request)
// have no group and are always on. SLOT_GROUP_DEFAULTS is the fresh-owner
// default for each: underwear off (SFW by default), armor/weapons on (most
// characters use them; hiding is for the RP styles that don't).
const SLOT_GROUPS = {
  underwear: new Set(["underwear_top", "underwear_bottom"]),
  armor: new Set(["armor_torso", "armor_legs"]),
  weapons: new Set(["weapon_left_hand", "weapon_right_hand"]),
};
const SLOT_GROUP_DEFAULTS = { underwear: false, armor: true, weapons: true };
const APPEARANCE_FEED_MODES = new Set([
  "off",
  "outfitName",
  "outfitDescription",
  "outfitNameDescription",
  "equippedNames",
  "equippedDescriptions",
  "equippedNamesDescriptions",
]);
// What the tracker agent may do to an item the user hid (applyAgentItemChange)
// when it isn't asking first; with askBeforeHiddenChanges on, only which way
// the popup's "Show item" box starts. "user*": the item's details stay as the
// user set them. "*Shown": the agent touching it unhides it.
const HIDDEN_ITEM_ACCESS_MODES = new Set(["userHidden", "userShown", "agentHidden", "agentShown"]);

// A slot with no group is always visible/equippable. `visibility` is the
// {showUnderwear, showArmor, showWeapons} slice of an inventory state.
function slotGroupVisible(slot, visibility) {
  for (const [group, slots] of Object.entries(SLOT_GROUPS)) {
    if (slots.has(slot)) return visibility[`show${group[0].toUpperCase()}${group.slice(1)}`] === true;
  }
  return true;
}

const PACKAGE_ID = "quartermaster";
const INVENTORY_KIND = "inventory";
const QM_EXPORT_FORMAT_VERSION = 1;
const MAX_ITEM_NAME_LENGTH = 200;
const MAX_ITEM_DESCRIPTION_LENGTH = 4000;
const MAX_STORED_LOCATION_LENGTH = 200;
const MAX_OUTFIT_NAME_LENGTH = 200;
const MAX_OUTFIT_DESCRIPTION_LENGTH = 4000;
// A single tracker-agent turn touching more items than this is far more
// likely a malformed/hallucinated response than a real narrative event —
// reconcileTrackerOutput skips the whole turn (logged, not applied) rather
// than trust a suspiciously large batch. See that function's own comment.
const MAX_TRACKER_OPERATIONS_PER_TURN = 25;
// The tracker's own "reasoning" field, now persisted into lastTrackerChange
// (not just logged) so the Recent Changes UI can show it -- capped short
// since it's meant to be brief, unlike a real item/outfit description.
const MAX_TRACKER_REASONING_LENGTH = 500;

// Generate Image (item/outfit portrait AI generation)
// Ported from the legacy RPG Inventory extension's own default prompt
// templates/dimensions -- dimensions are fixed constants, not user-editable
// (unlike the legacy extension's own config.itemImageW/H), templates ARE
// user-editable (see itemImagePromptTemplate/outfitPortraitPromptTemplate in
// loadInventoryState).
const DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE =
  "A crisp, studio photograph of a detailed {item}, {item_description}, set on a dark slate surface, dramatic cinematic side-lighting, 8k resolution, dark neutral background, perfectly centered item sheet asset.";
const DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE =
  "A full body portrait in a casual pose of {name}, {persona_appearance}, wearing {equipped_items}.";
const ITEM_IMAGE_GEN_WIDTH = 512;
const ITEM_IMAGE_GEN_HEIGHT = 512;
const OUTFIT_PORTRAIT_GEN_WIDTH = 768;
const OUTFIT_PORTRAIT_GEN_HEIGHT = 1152;
const MAX_PROMPT_TEMPLATE_LENGTH = 4000; // same scale as MAX_ITEM_DESCRIPTION_LENGTH/MAX_OUTFIT_DESCRIPTION_LENGTH
const MAX_REVIEW_PROMPT_LENGTH = 4000; // the one-off, possibly-edited review-step text sent to /generate

// The package's own folder (api.files): items/ holds item images, and
// portraits/<chatId>/ each chat's outfit portraits. Before 0.2.0 both sat in
// the data folder's gallery/quartermaster, which activate() copies here once
// (adoptLegacyFolder) and leaves in place. Backups carry this folder.
const LEGACY_DATA_FOLDER = "gallery/quartermaster";
const ITEMS_FOLDER = "items";

function portraitPath(chatId, file) {
  return `portraits/${chatId}/${file}`;
}

function itemImagePath(file) {
  return `${ITEMS_FOLDER}/${file}`;
}

// Best effort: a file that's already gone must never fail the request that's
// replacing or clearing it.
function removeStoredFile(files, path) {
  return files.remove(path).catch(() => false);
}

// Outfit portraits
// Stored as files in the package's folder, NOT in this package's own
// documents store: at pack-image scale this belongs in files, and even for a
// single portrait a real file avoids base64's ~33% size inflation. Metadata
// (which file belongs to which outfit) still lives in the outfit record
// itself, which IS a document — only the bytes are files.
//
// Filenames always include a fresh random component on every upload, never
// reused for a replacement — this is what makes the portrait URL
// cache-safe: a browser that already cached the old image at the old URL
// never sees the new one at that URL, because the new one has a different
// URL. No cache-busting query params or headers needed.
const PORTRAIT_MIME_TO_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const PORTRAIT_EXT_TO_CONTENT_TYPE = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const MAX_PORTRAIT_BYTES = 3 * 1024 * 1024; // post-decode; client resizes/compresses before upload

// The URL of a copy in the chat's avatar folder, the Engine's
// /api/avatars/npc/<chatId>/: the persona's real avatar points there while
// "replace persona's real avatar on equip" is on (syncRealAvatarForOutfit).
// The Engine saves and removes the copy (api.media).
function chatAvatarUrl(chatId, file) {
  return `/api/avatars/npc/${encodeURIComponent(chatId)}/${file}`;
}

// Decodes a `data:image/...;base64,...` string into bytes + a safe filename
// extension, or returns null for anything malformed/oversized/unsupported —
// callers turn that into a 400 rather than writing anything to disk.
function decodePortraitDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const ext = PORTRAIT_MIME_TO_EXT[match[1]];
  if (!ext) return null;
  let buffer;
  try {
    buffer = Buffer.from(match[2], "base64");
  } catch {
    return null;
  }
  if (buffer.length === 0 || buffer.length > MAX_PORTRAIT_BYTES) return null;
  return { buffer, ext, contentType: PORTRAIT_EXT_TO_CONTENT_TYPE[ext] };
}

// Item images
// Not chat-scoped, and not a stored per-item reference the way outfit
// portraits are — matched purely by normalized name against whatever's in
// items/ in the package's folder (recursively), same convention the original
// extension used for its own image-pack matching. This is deliberate: it's
// what lets a user drop a whole pre-made pack's folder structure straight
// into items/ and have it "just work" without needing per-item state for
// every one of thousands of pack images, and it means a rename that happens
// to land on another pack image's name picks it up automatically. Read-time
// only (no persisted index) so a hand-added file is found immediately, the
// same tradeoff the original extension made for the same reason.
//
// Broader extension set than PORTRAIT_MIME_TO_EXT/decodePortraitDataUrl:
// this only ever reads pre-existing files, never decodes uploaded bytes, so
// gif (animated pack art) is fine here even though the upload path (canvas
// re-encode) doesn't support it.
const ITEM_IMAGE_EXT_TO_CONTENT_TYPE = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

// The order a depth-first walk of items/ meets two files in: at each level
// files before subfolders, each alphabetical (localeCompare).
function itemImageWalkOrder(left, right) {
  const a = left.split("/");
  const b = right.split("/");
  for (let index = 0; ; index++) {
    const aIsFile = index === a.length - 1;
    const bIsFile = index === b.length - 1;
    if (aIsFile !== bIsFile) return aIsFile ? -1 : 1;
    if (a[index] !== b[index]) return a[index].localeCompare(b[index]) || (a[index] < b[index] ? -1 : 1);
  }
}

// The first match in that walk wins — same tie-break the outfit/item
// name-matching (qmNormalizeMatchKey) already uses elsewhere in this file.
// `file` is relative to items/. A missing folder just has no match; any other
// read error throws, so the image route answers 500 (worth retrying) rather
// than a 404 the client would remember as "no image" for the rest of the
// session. Names with ":" or a backslash are skipped: api.files can't open
// them.
async function findItemImageFile(files, targetKey) {
  let best = null;
  for (const entry of await files.list(`${ITEMS_FOLDER}/`)) {
    const file = entry.path.slice(ITEMS_FOLDER.length + 1);
    const name = file.slice(file.lastIndexOf("/") + 1);
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || /[:\\]/.test(file)) continue;
    if (!ITEM_IMAGE_EXT_TO_CONTENT_TYPE[name.slice(dot + 1).toLowerCase()]) continue;
    if (qmNormalizeMatchKey(name.slice(0, dot)) !== targetKey) continue;
    if (!best || itemImageWalkOrder(file, best) < 0) best = file;
  }
  return best;
}

// An uploaded or generated image's filename is also saved on the item
// (imageFile, with imageSource "uploaded" or "generated"), so a renamed item
// keeps its picture. Name matching stays the fallback for everything else:
// image packs, uploads from before 0.1.32, and items whose saved image was
// unlinked. Only the server sets imageFile, always to a plain top-level file in
// items/ whose name api.files can open (no ":"); the client may only clear it.
const MAX_ITEM_IMAGE_FILE_LENGTH = 200;

function normalizeItemImageFile(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_ITEM_IMAGE_FILE_LENGTH) return null;
  if (/[/\\:\x00-\x1f]/.test(value) || value.startsWith(".")) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0 || !ITEM_IMAGE_EXT_TO_CONTENT_TYPE[value.slice(dot + 1).toLowerCase()]) return null;
  return value;
}

// The saved-image fields to copy wherever an item is copied (outfit snapshots,
// revert records, Export/Import), validated on the way in. Empty when there's
// no valid saved image, so older shapes stay unchanged.
function itemImageFields(source) {
  const imageFile = normalizeItemImageFile(source?.imageFile);
  if (!imageFile) return {};
  return { imageFile, imageSource: source.imageSource === "generated" ? "generated" : "uploaded" };
}

function setItemImageFields(target, fields) {
  delete target.imageFile;
  delete target.imageSource;
  Object.assign(target, fields);
}

// Outfits keep their own copy of each item (itemSlotSnapshot). Keep its image
// fields in step, so an outfit that rebuilds a deleted item restores its image.
function syncOutfitSnapshotImages(state, item) {
  for (const outfit of state.outfits) {
    for (const snapshot of Object.values(outfit.slots ?? {})) {
      if (snapshot && typeof snapshot === "object" && snapshot.itemId === item.id) {
        setItemImageFields(snapshot, itemImageFields(item));
      }
    }
  }
}

// A new upload's filename stem: the item's match key, so same-named items in
// other chats find it by name, minus anything a filename can't hold (which
// also keeps "/" and ".." from ever reaching a path). A name with nothing safe
// left becomes "item"; the saved imageFile shows the file either way.
function itemImageStem(name) {
  const stem = qmNormalizeMatchKey(name)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "")
    .slice(0, 120);
  if (!stem) return "item";
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? `${stem}item` : stem;
}

// Never overwrites: another chat's item may have that file saved. The first
// image for a name gets the plain stem, so same-named items match it; later
// ones get "stem (1)", "stem (2)" and so on, like a browser's repeat
// downloads. Taken names (top-level files and folders in items/) are compared
// by match key, so "Apple.jpg" blocks "apple.png" too (both would compete for
// the same name match). api.files.write replaces a file, so saves take turns:
// two at once could otherwise both pick the same free name.
let itemImageSaves = Promise.resolve();

function writeNewItemImage(files, stem, ext, bytes) {
  const save = itemImageSaves.then(async () => {
    const taken = new Set();
    for (const entry of await files.list(`${ITEMS_FOLDER}/`)) {
      const name = entry.path.slice(ITEMS_FOLDER.length + 1).split("/")[0];
      const dot = name.lastIndexOf(".");
      taken.add(qmNormalizeMatchKey(dot > 0 ? name.slice(0, dot) : name));
    }
    for (let n = 0; n < 10000; n++) {
      const candidate = n === 0 ? stem : `${stem} (${n})`;
      if (taken.has(qmNormalizeMatchKey(candidate))) continue;
      const filename = `${candidate}.${ext}`;
      await files.write(itemImagePath(filename), bytes);
      return filename;
    }
    throw new Error("No free image filename");
  });
  itemImageSaves = save.catch(() => undefined);
  return save;
}

// Which file an item shows: its saved image while that file exists, otherwise
// its name match (image packs included). `path` is its api.files path; `file`
// is relative to items/; `pack` marks a match inside a subfolder (an image
// pack, never deleted from Quartermaster); `savedMissing` flags a saved file
// that's gone. Disk errors other than "not found" throw (see findItemImageFile).
async function resolveItemImage(files, item) {
  const saved = itemImageFields(item);
  if (saved.imageFile && (await files.stat(itemImagePath(saved.imageFile)))?.kind === "file") {
    return {
      path: itemImagePath(saved.imageFile),
      file: saved.imageFile,
      source: saved.imageSource,
      pack: false,
      savedMissing: false,
    };
  }
  const savedMissing = Boolean(saved.imageFile);
  const file = await findItemImageFile(files, qmNormalizeMatchKey(item.name));
  if (!file) return { path: null, file: null, source: null, pack: false, savedMissing };
  return { path: itemImagePath(file), file, source: "name", pack: file.includes("/"), savedMissing };
}

// Bundled slot icons
// Generic, always-available equip-slot artwork (a hat, gloves, a breastplate,
// a sword, ...) — distinct from item images above: those are per-item,
// stored in the package's folder, and optional; these ship as part of the package itself so
// every slot looks right immediately after install, with no setup step. Read
// from disk beside this very file (`icons/<slot>.webp`, declared in
// manifest.json's files list and archived byte-identical, same guarantee
// client.js has) rather than from api.files — this is package code, not
// package data. import.meta.url resolves into this install's own extracted
// snapshot directory, which carries a copy of every declared file, icons/
// included.
// NOT cached in memory, despite living beside genuinely immutable code —
// confirmed live as a real bug, not just a theoretical one: this package's
// own dev-catalog test loop reinstalls the SAME version repeatedly
// with different icon file *contents* each time, so "a version bump gets a
// fresh process" (this comment's own prior justification for caching) does
// not hold here — the Marinara Engine process can easily outlive several
// icon-content swaps without restarting, and an in-memory Map has no way to
// notice the files on disk changed out from under it. A plain readFile per
// request costs nothing meaningful at this size (1-2KB each) and is simply
// always correct, which an unbounded process-lifetime cache with no
// invalidation path was not.
const SLOT_ICON_DIR = join(dirname(fileURLToPath(import.meta.url)), "icons");
// weapon_right_hand has no file of its own — the left-hand sword art is
// reused as-is (the generated blade points straight up, symmetric enough
// that a distinct or mirrored asset wasn't worth a second generation). The
// three extra_wearable_* slots share one ring the same way. A slot missing
// here 404s and the client draws its own icon instead (04-icons.js).
const SLOT_ICON_FILES = {
  head: "head",
  neck: "neck",
  eyes: "eyes",
  ears: "ears",
  armor_torso: "armor_torso",
  armor_legs: "armor_legs",
  outerwear_torso: "outerwear_torso",
  midlayer_torso: "midlayer_torso",
  clothing_torso: "clothing_torso",
  outerwear_legs: "outerwear_legs",
  midlayer_legs: "midlayer_legs",
  clothing_legs: "clothing_legs",
  underwear_top: "underwear_top",
  underwear_bottom: "underwear_bottom",
  back: "back",
  hands: "hands",
  weapon_left_hand: "weapon_left_hand",
  weapon_right_hand: "weapon_left_hand",
  feet: "feet",
  socks: "socks",
  belt: "belt",
  extra_wearable_1: "extra_wearable",
  extra_wearable_2: "extra_wearable",
  extra_wearable_3: "extra_wearable",
};
async function loadSlotIconBuffer(slot) {
  const baseName = SLOT_ICON_FILES[slot];
  if (!baseName) return null;
  try {
    return await readFile(join(SLOT_ICON_DIR, `${baseName}.webp`));
  } catch {
    return null;
  }
}

function inventoryDocId(chatId, ownerId) {
  return `${chatId}:${ownerId}`;
}

// 0 is a valid quantity — "used up but still tracked" — so this only rejects
// genuinely invalid input (non-numeric, negative), not zero.
function normalizeQuantity(value) {
  const quantity = Math.trunc(Number(value));
  return Number.isFinite(quantity) && quantity >= 0 ? quantity : 1;
}

function normalizeText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

// Returns the normalized default-slot value (a slot id or null to clear),
// or undefined if invalid.
function normalizeDefaultSlot(value) {
  if (value === null || value === "") return null;
  return typeof value === "string" && EQUIP_SLOT_SET.has(value) ? value : undefined;
}

// Returns the normalized location string, or null if invalid. `visibility`
// gates equipping INTO a hidden group's slot the same way it gates the
// client's slot picker — "enable/disable", not just hide — so an agent or
// direct API call can't equip one while the owner has that group turned off.
// Already-equipped items in a since-hidden group are left alone by this
// check; it only blocks new equips.
function normalizeLocation(value, visibility) {
  const text = normalizeText(value, MAX_STORED_LOCATION_LENGTH);
  if (!text || text === "bag") return "bag";
  if (text.startsWith("equipped:")) {
    const slot = text.slice("equipped:".length);
    if (!EQUIP_SLOT_SET.has(slot)) return null;
    if (!slotGroupVisible(slot, visibility)) return null;
    return text;
  }
  if (text.startsWith("stored:")) {
    return text.length > "stored:".length ? text : null;
  }
  return null;
}

// Equipping into an already-occupied slot bumps the previous occupant back
// to the bag — an equip slot holds one item, matching how the extension's
// slots behaved.
function applyLocation(items, item, location) {
  if (location.startsWith("equipped:")) {
    for (const candidate of items) {
      if (candidate.id !== item.id && candidate.location === location) candidate.location = "bag";
    }
  }
  item.location = location;
}

function isEquipped(item) {
  return item.location.startsWith("equipped:");
}

// item.hidden is the user's choice and nothing else changes it. A hidden item
// stays out of every model-facing feed except while it's equipped: wearing it
// shows it, taking it off hides it again. Rules about who may CHANGE an item
// (applyAgentItemChange, Build Wardrobe's confirm) read item.hidden itself,
// equipped or not.
function visibleToModel(item) {
  return item.hidden !== true || isEquipped(item);
}

// The items and outfits the tracker agent is shown, in stored order.
// prepareContext assigns the [1]/[A] tags from these and reconcileTrackerOutput
// resolves them from these, so both must use exactly this filter.
function agentVisibleItems(state) {
  return state.items.filter(visibleToModel);
}
function agentVisibleOutfits(state) {
  return state.outfits.filter((outfit) => outfit.hidden !== true);
}

// What an outfit keeps per slot: enough to rebuild the item exactly if it's
// deleted later (applyOutfitEquip), not just its id.
function itemSlotSnapshot(item) {
  return {
    itemId: item.id,
    name: item.name,
    description: item.description,
    defaultSlot: item.defaultSlot ?? null,
    descriptionLocked: item.descriptionLocked === true,
    ...itemImageFields(item),
  };
}

// slot -> a snapshot of the currently-equipped item, not just its id. Saved
// outfits carry name/description alongside the id so a saved outfit is a
// durable, self-contained record — see applyOutfitEquip's own comment for
// why this matters (an item can go missing from the live inventory for
// reasons that have nothing to do with the outfit itself).
function currentEquippedSlots(items) {
  const slots = {};
  for (const item of items) {
    if (isEquipped(item)) slots[item.location.slice("equipped:".length)] = itemSlotSnapshot(item);
  }
  return slots;
}

// Outfits saved before this shape existed stored a bare itemId string per
// slot, and before 0.1.29 no defaultSlot/descriptionLocked. Normalize on read
// so old data keeps working (comparisons just never match once the id is
// stale, same as before) rather than throwing — new saves/updates always write
// the full shape via itemSlotSnapshot.
function normalizeOutfitSlotSnapshot(value) {
  if (typeof value === "string") {
    return { itemId: value, name: null, description: null, defaultSlot: null, descriptionLocked: false };
  }
  if (value && typeof value === "object") {
    return {
      itemId: value.itemId ?? null,
      name: value.name ?? null,
      description: value.description ?? null,
      defaultSlot: normalizeDefaultSlot(value.defaultSlot) ?? null,
      descriptionLocked: value.descriptionLocked === true,
      ...itemImageFields(value),
    };
  }
  return { itemId: null, name: null, description: null, defaultSlot: null, descriptionLocked: false };
}

// An outfit stays "the current outfit" as long as every slot IT saved is
// still worn exactly as saved — equipping something extra in a slot the
// outfit never claimed (a backpack, a ring) doesn't unequip it, only
// swapping out one of the outfit's own slots does. Used to be exact-set
// equality (same slot COUNT, not just the outfit's own slots matching),
// which meant putting on literally anything else while an outfit was worn
// silently dropped it as "active" — the appearance-macro description and
// the real-avatar-replace sync would both revert as if the whole outfit had
// been removed, even though every one of its own items was still on.
// extraEquippedNames below is what surfaces that "something extra" instead
// of just silently ignoring it.
function outfitMatchesCurrent(outfit, items) {
  const current = currentEquippedSlots(items);
  const outfitEntries = Object.entries(outfit.slots ?? {});
  if (outfitEntries.length === 0) return false; // a slotless outfit is never "currently worn"
  return outfitEntries.every(
    ([slot, snapshot]) => current[slot]?.itemId === normalizeOutfitSlotSnapshot(snapshot).itemId,
  );
}

// The one outfit that counts as worn. Several can match at once (one saved
// with a coat and one without, or two saved from the same items), and only
// one of them is "equipped": the match that covers the most slots, then the
// one equipped or saved by name most recently (`chosen`, see chooseOutfit),
// then the first. `candidates` narrows which outfits may be picked.
function activeOutfit(state, candidates = state.outfits) {
  let best = null;
  let bestSize = 0;
  for (const outfit of candidates) {
    if (!outfitMatchesCurrent(outfit, state.items)) continue;
    const size = Object.keys(outfit.slots ?? {}).length;
    if (!best || size > bestSize || (size === bestSize && (Number(outfit.chosen) || 0) > (Number(best.chosen) || 0))) {
      best = outfit;
      bestSize = size;
    }
  }
  return best;
}

// Numbers the outfit the user or the agent asks for above every earlier one,
// for activeOutfit's tie-break between outfits made of the same items. A
// number rather than a flag, so the order survives when the newest choice
// stops matching what is worn.
function chooseOutfit(state, outfit) {
  const latest = Math.max(0, ...state.outfits.map((candidate) => Number(candidate.chosen) || 0));
  outfit.chosen = latest + 1;
}

// Names of currently equipped items in a slot the given (already-matching)
// outfit doesn't itself reference — gear worn alongside the outfit rather
// than part of it. Stable EQUIP_SLOTS order, matching equippedItemNamesText.
function extraEquippedNames(outfit, items) {
  const current = currentEquippedSlots(items);
  const outfitSlots = new Set(Object.keys(outfit.slots ?? {}));
  const names = [];
  for (const slot of EQUIP_SLOTS) {
    if (outfitSlots.has(slot)) continue;
    const item = current[slot];
    if (item) names.push(item.name);
  }
  return names;
}

// Equips a saved outfit: unequips everything currently worn, then applies
// each saved slot. If a slot's referenced item no longer exists — deleted,
// or dropped by a tracker-agent turn that (mistakenly or not) omitted it
// from a full-snapshot response — the outfit's OWN saved name/description
// recreates it fresh instead of the slot silently staying empty. This is
// what makes an outfit a durable backup rather than a set of live item-id
// references: re-equipping it is what restores anything that went missing,
// which is also why item deletion no longer prunes outfit slot data (see the
// two call sites this replaced). Mutates `state` in place; no return value.
function applyOutfitEquip(state, outfit) {
  chooseOutfit(state, outfit);
  for (const item of state.items) {
    if (item.location.startsWith("equipped:")) item.location = "bag";
  }
  for (const [slot, rawSnapshot] of Object.entries(outfit.slots ?? {})) {
    if (!slotGroupVisible(slot, state)) continue;
    const snapshot = normalizeOutfitSlotSnapshot(rawSnapshot);
    let item = snapshot.itemId ? state.items.find((candidate) => candidate.id === snapshot.itemId) : undefined;
    // Recreating strictly by id would duplicate an item that already exists
    // under the same name but a different id — e.g. two outfits each saved
    // their own "sneakers" snapshot at different times, neither of whose
    // itemId still resolves; equipping both used to mint two separate
    // "sneakers" items. Match by normalized name first, same as
    // reconcileTrackerOutput's own find-or-create just below, before ever
    // minting a new item — only create when NEITHER the id nor the name
    // resolves to anything already in the inventory.
    if (!item && snapshot.name) {
      const key = qmNormalizeMatchKey(snapshot.name);
      item = state.items.find((candidate) => qmNormalizeMatchKey(candidate.name) === key);
    }
    if (!item && snapshot.name) {
      // An outfit saved before snapshots kept defaultSlot falls back to the
      // slot it's going into, rather than rebuilding the item with none.
      item = {
        id: globalThis.crypto.randomUUID(),
        name: snapshot.name,
        description: snapshot.description || "",
        quantity: 1,
        location: "bag",
        defaultSlot: snapshot.defaultSlot ?? slot,
        favorite: false,
        descriptionLocked: snapshot.descriptionLocked,
        ...itemImageFields(snapshot),
      };
      state.items.push(item);
    }
    if (!item) continue; // legacy slot with neither a live id nor a recreatable name
    // A hidden item goes on too (whoever equips the outfit), which shows it
    // until it's taken off again -- see visibleToModel.
    item.location = `equipped:${slot}`;
    outfit.slots[slot] = itemSlotSnapshot(item);
  }
}

// Commits a Build Wardrobe proposal (already validated by
// parseWardrobeProposal) into real items/outfits. Deliberately does NOT
// call applyOutfitEquip -- this only builds saved definitions, nothing gets
// worn. Two passes: items first (so an outfit in the same proposal can
// reference an item defined earlier in it), then outfits, which resolve
// "itemNames" against ALL of state.items -- not just this proposal's own
// new ones -- so an outfit can equally reference something the persona
// already owned before this call. Mutates `state` in place.
//
// Outfit members are listed inside out (the prompt asks), and each item only
// carries its usual slot, so two pieces of one outfit can share a clothing
// slot (tights and the skirt over them). The later one moves to the next free
// layer up in its region instead of being dropped; the item's own defaultSlot
// is untouched, so the skirt still goes to the inner layer when worn alone.
const CLOTHING_LAYERS_INSIDE_OUT = [
  ["clothing_torso", "midlayer_torso", "outerwear_torso"],
  ["clothing_legs", "midlayer_legs", "outerwear_legs"],
];
//
// A hidden item the proposal uses (wardrobeHiddenMatches) is only touched as
// the user chose in the confirm window: `hiddenChoices` maps its id to
// { action: "overwrite" | "keep" | "skip", show }. No choice means skip, and a
// skipped piece is dropped from its outfits. "overwrite" is the user's own
// decision, so it applies even to a locked description.
function applyGeneratedWardrobe(state, proposal, hiddenChoices = {}) {
  const hiddenAction = (item) => {
    if (item.hidden !== true) return null;
    const action = hiddenChoices[item.id]?.action;
    return action === "overwrite" || action === "keep" ? action : "skip";
  };
  const createdItemNames = [];
  for (const entry of proposal.items) {
    const key = qmNormalizeMatchKey(entry.name);
    const existing = state.items.find((candidate) => qmNormalizeMatchKey(candidate.name) === key);
    if (existing) {
      // reuse as-is -- never overwrite a possibly-customized existing item,
      // unless it's a hidden one the user chose to overwrite
      if (hiddenAction(existing) === "overwrite") {
        existing.description = entry.description || "";
        if (entry.defaultSlot) existing.defaultSlot = entry.defaultSlot;
      }
      continue;
    }
    state.items.push({
      id: globalThis.crypto.randomUUID(),
      name: entry.name,
      description: entry.description || "",
      quantity: entry.quantity,
      location: "bag",
      defaultSlot: entry.defaultSlot,
      favorite: false,
    });
    createdItemNames.push(entry.name);
  }

  const createdOutfitNames = [];
  const reusedItemNames = new Set();
  const skipped = [];
  for (const outfitEntry of proposal.outfits) {
    const outfitKey = qmNormalizeMatchKey(outfitEntry.name);
    if (state.outfits.some((candidate) => qmNormalizeMatchKey(candidate.name) === outfitKey)) {
      skipped.push({ name: outfitEntry.name, reason: "duplicate-name" });
      continue;
    }
    const slots = {};
    for (const memberName of outfitEntry.itemNames) {
      const memberKey = qmNormalizeMatchKey(memberName);
      const item = state.items.find((candidate) => qmNormalizeMatchKey(candidate.name) === memberKey);
      if (!item || !item.defaultSlot) continue; // unresolvable member, or nothing to place it in -- drop silently
      if (hiddenAction(item) === "skip") {
        skipped.push({ outfitName: outfitEntry.name, itemName: memberName, reason: "hidden" });
        continue;
      }
      let slot = item.defaultSlot;
      if (slots[slot]) {
        const layers = CLOTHING_LAYERS_INSIDE_OUT.find((region) => region.includes(slot)) ?? [];
        slot = layers.slice(layers.indexOf(slot) + 1).find((layer) => !slots[layer]);
      }
      if (!slot) {
        skipped.push({ outfitName: outfitEntry.name, itemName: memberName, reason: "slot-collision" });
        continue;
      }
      slots[slot] = itemSlotSnapshot(item);
      if (!createdItemNames.includes(item.name)) reusedItemNames.add(item.name);
    }
    state.outfits.push({
      id: globalThis.crypto.randomUUID(),
      name: outfitEntry.name,
      description: outfitEntry.description || "",
      slots,
      portraitFile: null,
    });
    createdOutfitNames.push(outfitEntry.name);
  }

  // Unhidden last, so both passes above saw the same hidden state.
  for (const item of state.items) {
    const action = hiddenAction(item);
    if (action && action !== "skip" && hiddenChoices[item.id]?.show === true) item.hidden = false;
  }

  return { createdItemNames, createdOutfitNames, reusedItemNames: [...reusedItemNames], skipped };
}

// Hidden items a Build Wardrobe proposal would use: a proposed item whose name
// matches one (applyGeneratedWardrobe would otherwise reuse it), or an outfit
// piece naming one. These are what the confirm window asks about; `proposed`
// is null for a piece only named in an outfit (no new details to overwrite with).
function wardrobeHiddenMatches(state, proposal) {
  const hiddenByKey = new Map(
    state.items.filter((item) => item.hidden === true).map((item) => [qmNormalizeMatchKey(item.name), item]),
  );
  const matches = new Map();
  for (const entry of proposal.items) {
    const item = hiddenByKey.get(qmNormalizeMatchKey(entry.name));
    if (item) {
      matches.set(item.id, {
        item,
        proposed: { name: entry.name, description: entry.description || "", defaultSlot: entry.defaultSlot ?? null },
      });
    }
  }
  for (const outfit of proposal.outfits) {
    for (const memberName of outfit.itemNames) {
      const item = hiddenByKey.get(qmNormalizeMatchKey(memberName));
      if (item && !matches.has(item.id)) matches.set(item.id, { item, proposed: null });
    }
  }
  return [...matches.values()].map(({ item, proposed }) => ({
    itemId: item.id,
    name: item.name,
    description: item.description,
    defaultSlot: item.defaultSlot ?? null,
    descriptionLocked: item.descriptionLocked === true,
    proposed,
  }));
}

// Equipped items in EQUIP_SLOTS order (outer layers first).
function equippedItemsInOrder(items) {
  const equipped = [];
  for (const slot of EQUIP_SLOTS) {
    const item = items.find((candidate) => candidate.location === `equipped:${slot}`);
    if (item) equipped.push(item);
  }
  return equipped;
}

// Descriptions read as sentences: each gets a closing "." unless it already
// ends in punctuation, so separators are never doubled (", ," or "..").
function qmAsSentence(text) {
  const trimmed = text.trim();
  return /[.,!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function qmNameAndDescription(name, description) {
  const text = (description || "").trim();
  return text ? `${name}, ${text}` : name;
}

// Items (live, or an outfit's saved pieces) as feed text: "names" is a comma
// list; "descriptions" and "namesDescriptions" are sentences, e.g.
// "Red hat, A weathered red hat. Black Sneakers, Sporty black sneakers." An
// item without a description uses its name.
function itemsFeedText(entries, style) {
  if (style === "names") return entries.map((entry) => entry.name).join(", ");
  return entries
    .map((entry) =>
      qmAsSentence(
        style === "descriptions"
          ? (entry.description || "").trim() || entry.name
          : qmNameAndDescription(entry.name, entry.description),
      ),
    )
    .join(" ");
}

function equippedItemNamesText(items) {
  return itemsFeedText(equippedItemsInOrder(items), "names");
}

// appearanceFeedMode -> how items are written; the outfit modes use their
// item equivalent when no saved outfit matches what's worn.
const FEED_ITEM_STYLE = {
  outfitName: "names",
  outfitDescription: "descriptions",
  outfitNameDescription: "namesDescriptions",
  equippedNames: "names",
  equippedDescriptions: "descriptions",
  equippedNamesDescriptions: "namesDescriptions",
};

function outfitFeedText(outfit, mode) {
  if (mode === "outfitName") return outfit.name;
  if (mode === "outfitDescription") return (outfit.description || "").trim();
  return qmAsSentence(qmNameAndDescription(outfit.name, outfit.description));
}

// Image generation (loopback to the Engine's own REST API)
// No api.runtime.images method exists (confirmed against every package's own
// package-runtime.ts: the full CapabilityRuntimeHost surface is only
// persistence/resources/languageModels/json/logger/isDebugAgentsEnabled).
// packages/gacha-forge/server.mjs is this repo's only other AI-image-
// generation package, and it works by calling the Engine's own internal REST
// route via a loopback fetch() from its own server-side Node code -- this
// ports that exact, real, shipped mechanism in readable form, not through
// api.runtime.
function engineLoopbackBaseUrl(env) {
  const port = Number.parseInt(env.PORT, 10);
  const scheme = env.SSL_CERT && env.SSL_KEY ? "https" : "http";
  return `${scheme}://127.0.0.1:${Number.isFinite(port) ? port : 7860}`;
}

// An Android app install sets MARINARA_ANDROID_SECRET, and the Engine then
// answers 401 to a request from the device itself (as these loopback calls
// are) unless it carries that secret. It is read the way the Engine's `mari`
// CLI reads it: the variable, else the first line of
// MARINARA_ANDROID_SECRET_FILE or ~/.marinara-engine/android-secret, and only
// 64 hex characters. Never logged. A file is read once per process.
// ponytail: a copy of sources/forge-kit/engine-local-auth.mjs, because this
// hand-authored server.mjs ships as written and bundles nothing; the upgrade
// path is a build step that bundles the kit module instead.
const QM_ANDROID_SECRET_HEX = /^[a-f0-9]{64}$/iu;
const qmAndroidSecretFiles = new Map();
function engineAndroidSecret() {
  const configured = process.env.MARINARA_ANDROID_SECRET?.trim();
  if (configured) return QM_ANDROID_SECRET_HEX.test(configured) ? configured : "";
  const file =
    process.env.MARINARA_ANDROID_SECRET_FILE?.trim() || join(homedir(), ".marinara-engine", "android-secret");
  if (!qmAndroidSecretFiles.has(file)) {
    qmAndroidSecretFiles.set(
      file,
      readFile(file, "utf8").then(
        (text) => {
          const stored = text.split(/\r?\n/u, 1)[0]?.trim() ?? "";
          return QM_ANDROID_SECRET_HEX.test(stored) ? stored : "";
        },
        () => "",
      ),
    );
  }
  return qmAndroidSecretFiles.get(file);
}

async function engineApiFetch(path, options) {
  if (typeof fetch !== "function") throw new Error("engine-image: no fetch available");
  // The address is always this device's own (engineLoopbackBaseUrl), so the secret may go with it.
  const secret = await engineAndroidSecret();
  const init = secret
    ? { ...options, headers: { ...options?.headers, "x-marinara-android-secret": secret } }
    : options;
  const response = await fetch(`${engineLoopbackBaseUrl(process.env)}${path}`, init);
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      detail = typeof body?.error === "string" ? body.error : "";
    } catch {
      detail = "";
    }
    throw Object.assign(new Error(`engine ${path} -> ${response.status}${detail ? `: ${detail}` : ""}`), { detail });
  }
  return response.json();
}

// Never trusts a caller-supplied connectionId blindly -- re-lists real
// connections every call and validates/falls back, same as gacha-forge's own
// md() helper: exact id match, else the provider's isDefault connection,
// else the first one. Returns null only when there is truly no
// image_generation connection configured at all. Purely a READ (GET
// /api/connections) -- preferredConnectionId (Quartermaster's own saved
// setting) only steers which entry this one call's result picks; nothing
// here can mutate a connection's config or default flag, and nothing here
// is written back to the Engine.
async function resolveImageConnection(preferredConnectionId) {
  const connections = await engineApiFetch("/api/connections", { method: "GET" });
  const imageConnections = Array.isArray(connections)
    ? connections.filter((candidate) => candidate && candidate.provider === "image_generation")
    : [];
  if (imageConnections.length === 0) return null;
  const preferred = imageConnections.find((candidate) => candidate.id === preferredConnectionId);
  if (preferred) return preferred;
  return (
    imageConnections.find((candidate) => candidate.isDefault === true || candidate.isDefault === "true") ||
    imageConnections[0]
  );
}

// Mirrors the legacy RPG Inventory extension's own imgKey/normName exactly
// (normName = lowercase+trim, imgKey = replace non-alphanumeric
// runs with "-", trim leading/trailing "-", fall back to "item" if empty).
function qmImageSlug(text) {
  const normalized = String(text || "")
    .trim()
    .toLowerCase();
  return normalized.replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "item";
}

// The actual paid call. Confirmed live (a real generated item image came
// back showing the chat's active persona instead of a clean product shot,
// for multiple different items) that this endpoint was silently rewriting
// our prompt to blend in persona/character appearance -- the
// "prompt override may not have taken" warning below fired every time. A
// first attempted fix (dropping purpose: "avatar", adding
// includeReferenceImages/includePersonaWhenMentionedInPrompt opt-out flags
// guessed from a DIFFERENT, unrelated engine mechanism) did NOT fix it --
// confirmed live that the SAME chat, SAME connection, generating via the
// legacy extension's own original code against this same running Engine
// produces a clean result RIGHT NOW, proving the endpoint itself still
// supports this correctly and the bug is a real difference in what we send,
// not an Engine-side regression. Re-diffed our request against the legacy
// extension's own proven-working one field-by-field and found two REAL
// differences beyond the guessed flags above (now removed): (1) `name` was
// the raw display name ("Pink slippers") instead of a normalized slug --
// the very field the Engine's own hardcoded avatar-portrait template
// interpolates verbatim ("...portrait for Pink slippers..."), and (2) our
// promptOverrides id used a "qm-item-"/"qm-outfit-" prefix instead of the
// legacy extension's own "avatar:" prefix. This now matches that proven
// request shape exactly (connectionId/name/appearance/width/height/
// promptOverrides, nothing else) rather than gacha-forge's differently-
// shaped, never-independently-verified one.
async function generateImageViaEngine({ connectionId, name, prompt, width, height, logger }) {
  const slug = qmImageSlug(name);
  const result = await engineApiFetch("/api/characters/avatar-generation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      connectionId,
      name: slug,
      appearance: prompt,
      width,
      height,
      promptOverrides: [{ id: `avatar:${slug}`, prompt }],
    }),
  });
  if (typeof result?.image !== "string" || !result.image.startsWith("data:")) {
    throw new Error("Engine returned no usable image");
  }
  if (typeof result.prompt === "string" && result.prompt !== prompt) {
    // The echoed prompt itself, not just a boolean warning -- if the Engine
    // still rewrites the prompt, seeing exactly what it rewrote it to is the
    // next real lead, same way seeing the actual capabilityProps object (not
    // just a guess) is what settled the debugMode investigation earlier in
    // this package's own history.
    logger?.warn(
      "[quartermaster] image generation prompt override may not have taken for %s -- Engine echoed: %s",
      name,
      result.prompt,
    );
  }
  return result.image;
}

// Ports the legacy RPG Inventory extension's buildItemPrompt exactly: fills
// {item}/{item_description}, but when the item has no description, drops
// "{item_description}" AND one adjacent comma rather than leaving a dangling
// ", ," in the final prompt.
function buildItemImagePrompt(template, item) {
  const tmpl = typeof template === "string" && template.trim() ? template : DEFAULT_ITEM_IMAGE_PROMPT_TEMPLATE;
  const description = (item.description || "").trim();
  let out = tmpl;
  if (description) {
    out = out.replace(/\{item_description\}/g, description);
  } else {
    out = out
      .replace(/,\s*\{item_description\}\s*,/g, ",")
      .replace(/,?\s*\{item_description\}\s*,?/g, "")
      .replace(/\{item_description\}/g, "");
  }
  out = out.replace(/\{item\}/g, item.name || "item");
  return out.replace(/\s{2,}/g, " ").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").trim();
}

// A portrait is generated for one SPECIFIC saved outfit, which may not even
// be what's currently equipped right now (the user could be viewing/editing
// a different outfit than the one actually worn) -- so this is scoped to
// THIS outfit's own saved data, never state.items' live equip state. Prefers
// the outfit's own descriptive text (the same whole-look description Build
// Wardrobe already writes / users already author) since that's what
// actually makes the image model render the character IN the described
// outfit; falls back to a plain name list from the outfit's own saved slots
// only when it has no description at all.
function outfitVisualDescriptionText(outfit) {
  const description = (outfit.description || "").trim();
  if (description) return description;
  const names = Object.values(outfit.slots || {})
    .map((slot) => slot.name)
    .filter(Boolean);
  return names.length > 0 ? names.join(", ") : "no special equipment";
}

// Ports the legacy extension's buildPortraitPrompt, with one deliberate
// deviation: personaAppearance must be ONLY the persona's own
// Appearance field text (see resolvePersonaWardrobeContext's own appearance
// key) -- never a fallback to description/personality/scenario/backstory,
// unlike the legacy extension's own `persona.appearance || persona.description`.
// An empty personaAppearance resolves to "", cleaned up by the same
// comma/whitespace collapse below, not silently backfilled from anything else.
function buildOutfitPortraitPrompt(template, { personaName, personaAppearance, equippedItemsText }) {
  const tmpl = typeof template === "string" && template.trim() ? template : DEFAULT_OUTFIT_PORTRAIT_PROMPT_TEMPLATE;
  // Sentence-style feed text ends in "."; the template supplies its own
  // punctuation after {equipped_items}, so drop ours rather than doubling it.
  const itemsText = (equippedItemsText || "no special equipment").replace(/\.$/, "");
  const out = tmpl
    .replace(/\{name\}/g, personaName || "the character")
    .replace(/\{persona_appearance\}/g, personaAppearance || "")
    .replace(/\{equipped_items\}/g, itemsText);
  return out.replace(/\s{2,}/g, " ").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").trim();
}

// The text a {{getvar::quartermaster_appearance_<ownerId>}} macro should
// currently resolve to, per the owner's appearanceFeedMode. The outfit modes
// fall back to their item equivalent when the current equip state doesn't
// match any (shown) saved outfit, or that outfit has nothing to say in this
// mode — there's no "current outfit" then, but showing nothing would be worse
// than showing what's actually worn. Equipped hidden items count as worn
// (visibleToModel), so they're included.
function computeAppearanceText(state) {
  const mode = state.appearanceFeedMode;
  const style = FEED_ITEM_STYLE[mode];
  if (!style) return "";
  if (mode.startsWith("outfit")) {
    const matching = activeOutfit(
      state,
      state.outfits.filter((outfit) => outfit.hidden !== true),
    );
    const text = matching ? outfitFeedText(matching, mode) : "";
    if (text) {
      const extras = extraEquippedNames(matching, state.items);
      return extras.length > 0 ? `${qmAsSentence(text)} Also wearing ${extras.join(", ")}.` : text;
    }
  }
  return itemsFeedText(equippedItemsInOrder(state.items), style);
}

// {equipped_items} for one saved outfit's portrait, per the same feed setting,
// from the outfit's own saved pieces (never live equip state -- see
// outfitVisualDescriptionText). With the feed off it keeps the original
// behavior: the outfit's description, else its piece names.
function outfitPortraitItemsText(outfit, mode) {
  const style = FEED_ITEM_STYLE[mode];
  if (!style) return outfitVisualDescriptionText(outfit);
  if (mode.startsWith("outfit")) {
    const text = outfitFeedText(outfit, mode);
    if (text) return text;
  }
  const pieces = EQUIP_SLOTS.map((slot) => outfit.slots?.[slot])
    .filter(Boolean)
    .map(normalizeOutfitSlotSnapshot)
    .filter((piece) => piece.name);
  return itemsFeedText(pieces, style) || "no special equipment";
}

// Agent-driven inventory sync
// The single "quartermaster" agent (agents.json), running post_processing,
// reads each turn's narration and returns a full-snapshot JSON description of
// what the owner currently has/wears. reconcileTrackerOutput (wired up in
// activate() via the agent-runtime capability) turns that into real mutations
// against this same persisted state, through the same applyLocation/
// persistState paths the HTTP routes use — so a change made by the agent and
// a change made by clicking around the dock are indistinguishable afterward.
//
// Persona-only for now (QM_TRACKER_OWNER_ID is a reserved sentinel, matching
// the extension's player-subject "id: player" and Character Tracker's own
// convention of keeping the player out of presentCharacters), but this
// function takes ownerId as a real parameter rather than assuming it, so
// adding party members later is a call-site change, not a rewrite.
const QM_TRACKER_OWNER_ID = "persona";

// Same rule every built-in tracker (World State, Character Tracker, Persona
// Stats, Hierarchical Maps, the roleplay-summary agent) uses to decide
// whether it's active for a chat — confirmed against the Engine's own
// generation code, not guessed: chatMeta.enableAgents plus
// chatMeta.activeAgentIds is the one signal the pipeline itself uses to
// decide whether an agent's post_processing turn even runs, so gating our
// own prompt-context contribution on the same fields keeps us consistent
// with what "disabling the agent" already means everywhere else. Without
// this, a user who disables Quartermaster after using it keeps getting its
// last-known inventory fed to the narrator indefinitely — the exact bug
// found in another package's contributor, which isn't self-gated this way.
function isQuartermasterAgentActive(chatMeta) {
  if (!chatMeta || chatMeta.enableAgents !== true) return false;
  const activeAgentIds = Array.isArray(chatMeta.activeAgentIds) ? chatMeta.activeAgentIds : [];
  return activeAgentIds.includes(PACKAGE_ID);
}

// Case/separator-insensitive only — "Blue Hat" and "blue-hat" are the same
// item, but "Blue Hat" and "Hat" are never merged automatically. Matching on
// meaning (not just formatting) would risk silently merging visually-distinct
// items once per-item images exist.
function qmNormalizeMatchKey(name) {
  return typeof name === "string" ? name.trim().toLowerCase().replace(/[-_\s]+/g, "") : "";
}

// A, B, ... Z, AA, AB, ... in the order shown to this turn.
function qmOutfitTagLetter(index) {
  let n = index;
  let letters = "";
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

// The prompt gets one flat list. The runtime keeps the IDs separately
// so later dock edits cannot change which item or outfit a tag denotes.
function formatAgentRuntimeContext(items, outfitNames) {
  const lines = ["Items:"];
  if (items.length === 0) {
    lines.push("(none)");
  } else {
    items.forEach((item, index) => {
      const description = item.description ? ` -- ${item.description}` : "";
      lines.push(`[${index + 1}] ${item.name}${description} (qty ${item.quantity}, ${item.location})`);
    });
  }
  lines.push("Outfits:");
  if (outfitNames.length === 0) {
    lines.push("(none)");
  } else {
    outfitNames.forEach((name, index) => lines.push(`[${qmOutfitTagLetter(index)}] ${name}`));
  }
  return lines.join("\n");
}

const MAX_WARDROBE_EXISTING_ITEMS_LISTED = 100;

// Builds the two messages for one Build Wardrobe generation call. Pure --
// no I/O, no state mutation -- so it's trivially testable and reusable
// between the initial attempt and a retry. `existingItems` lets the model
// reuse something the persona already owns instead of inventing a
// near-duplicate; outfits are allowed to reference them by exact name (see
// applyGeneratedWardrobe's own comment for why that's safe to allow).
// `personaText` and `inventoryText` come from the two functions below.
function buildWardrobePrompt(direction, personaText, inventoryText) {
  const systemMessage = [
    "You are designing a wardrobe of clothing/gear items and outfits for a persona in a roleplay, based on the user's style direction below.",
    "",
    "Respond ONLY with valid JSON, no prose, no markdown:",
    "{",
    '  "items": [',
    '    { "name": "string", "description": "string (optional, 1-2 sentences)", "quantity": integer >= 1, "defaultSlot": "<slot id>" | null }',
    "  ],",
    '  "outfits": [',
    '    { "name": "string", "description": "string (how the complete outfit looks and fits on the persona when worn)", "itemNames": ["exact name of an item -- either one you defined above, or an already-existing item from the list below", "..."] }',
    "  ]",
    "}",
    "",
    `Valid slot ids (use these exact strings only, or null): ${EQUIP_SLOTS.join(", ")}.`,
    "",
    "RULES:",
    "1. Design enough NEW items to cover whatever the direction describes that the persona doesn't already own -- don't skip or merge requested outfits.",
    '2. An outfit\'s "itemNames" may reference an item you just defined in "items" above, OR an already-existing item from the list below, by its exact name -- prefer reusing an existing item that already fits over inventing a near-duplicate.',
    '3. Only include WEARABLE items in "itemNames" -- clothing, footwear, armor, and worn accessories. Never a phone, wallet, book, or other carried-but-not-worn object, even if it already exists in the inventory below.',
    '4. Give a NEW item a "defaultSlot" whenever it\'s worn in a fixed spot; leave it null only for something with no natural equip slot.',
    "5. Never give two items in the same outfit the same defaultSlot, except layered clothing (rule 10).",
    "6. Only invent a new item when nothing existing already fits what the outfit needs.",
    '7. An outfit\'s "description" describes the complete look as a whole -- how it appears and fits on the persona when worn -- not a list of its items.',
    "8. Keep new item names short and distinct (a color/material/type in the name -- never shorten a distinguishing detail out of it).",
    "9. quantity is almost always 1 for wearables.",
    "10. Give each garment its usual slot: shirts, blouses, dresses, trousers, skirts, shorts and tights -> clothing_torso / clothing_legs; waistcoats, vests and sweaters -> midlayer_torso; jackets, blazers and coats -> outerwear_torso. List each outfit's itemNames from innermost to outermost (tights before the skirt over them). When two pieces of one outfit share a clothing slot, the later one is moved up a layer for you.",
    "11. feet is footwear (shoes, boots, sandals); socks go in socks. extra_wearable_1, extra_wearable_2 and extra_wearable_3 are only for worn items that no other slot fits (a second necklace, rings, bracelets, a coat over a suit jacket).",
  ].join("\n");

  const userLines = ["## Style direction (what the user is asking for)", direction];

  if (personaText) userLines.push("", "## Persona (who you're designing this wardrobe for)", personaText);
  if (inventoryText) {
    userLines.push("", '## Existing wearable inventory (reuse these by exact name in "itemNames" when they fit)', inventoryText);
  }

  return [
    { role: "system", content: systemMessage },
    { role: "user", content: userLines.join("\n") },
  ];
}

function wardrobePersonaText(personaContext) {
  if (!personaContext) return "";
  const lines = [];
  if (personaContext.description) lines.push(`Description: ${personaContext.description}`);
  if (personaContext.personality) lines.push(`Personality: ${personaContext.personality}`);
  if (personaContext.scenario) lines.push(`Scenario: ${personaContext.scenario}`);
  if (personaContext.appearance) lines.push(`Appearance: ${personaContext.appearance}`);
  if (personaContext.backstory) lines.push(`Backstory: ${personaContext.backstory}`);
  return lines.join("\n");
}

function wardrobeInventoryText(existingItems) {
  return existingItems
    .slice(0, MAX_WARDROBE_EXISTING_ITEMS_LISTED)
    .map((item) => `- "${item.name}" (${item.defaultSlot})${item.description ? `: ${item.description}` : ""}`)
    .join("\n");
}

// `texts` as long as `fits` takes them: whole when there is room, else
// shortened as little as possible, the first one first. The Engine would cut
// the rules instead. Packages with a bundled server use the same thing from
// sources/helper-kit/fit-prompt.ts; this file ships as it is written.
function shortenToFit(texts, fits) {
  const fitted = [...texts];
  for (const [index, whole] of texts.entries()) {
    const fitsAt = (length) => {
      fitted[index] = whole.slice(0, length);
      return fits(fitted);
    };
    if (fitsAt(whole.length)) break;
    let [shorter, tooLong] = [0, whole.length];
    while (tooLong - shorter > 1) {
      const middle = Math.floor((shorter + tooLong) / 2);
      if (fitsAt(middle)) shorter = middle;
      else tooLong = middle;
    }
    if (fitsAt(shorter)) break;
  }
  return fitted;
}

// Reconciles one tracker-agent turn's raw JSON output into the owner's
// canonical inventory. `persistState` is passed in rather than imported,
// since it's a closure defined in activate() (it also syncs the appearance
// macro — see persistState's own definition there).
//
const MAX_WARDROBE_ITEMS = 60;
const MAX_WARDROBE_OUTFITS = 12;
const WARDROBE_LLM_TEMPERATURE = 0.8; // creative -- unlike the tracker agent's temperature 0, this is meant to invent varied ideas, not report facts
const WARDROBE_LLM_MAX_TOKENS = 4096;
const WARDROBE_MAX_ATTEMPTS = 2; // 1 initial + 1 retry, same cap gacha-forge's own generation retry loop uses

// Validates/coerces a Build Wardrobe response (either the raw LLM completion
// text, or the client's echoed-back proposal re-serialized to a string by
// the /confirm route) into a trustworthy `{items, outfits}` shape. Every
// field goes through the SAME normalizers the rest of this file already
// uses for item/outfit input -- this never accepts the LLM's (or a
// tampered client's) JSON as-is. Returns null, never throws, when nothing
// usable survives -- an outfit built entirely from reused existing items is
// valid even with zero new items, so an empty "items" array alone is not a
// failure; only BOTH being empty is. `parseJsonish` is `runtime.json.
// parseJsonish` (a lenient extractor -- strips code fences etc.), passed in
// rather than imported since this file has no direct Engine import for it.
function parseWardrobeProposal(raw, parseJsonish, logger) {
  let parsed;
  try {
    parsed = parseJsonish(raw);
  } catch (error) {
    logger?.warn("[quartermaster] wardrobe proposal was not parseable JSON: %s", error instanceof Error ? error.message : String(error));
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const items = [];
  for (const entry of Array.isArray(parsed.items) ? parsed.items : []) {
    if (items.length >= MAX_WARDROBE_ITEMS) break;
    if (!entry || typeof entry !== "object") continue;
    const name = normalizeText(entry.name, MAX_ITEM_NAME_LENGTH);
    if (!name) continue;
    const defaultSlot = normalizeDefaultSlot(entry.defaultSlot);
    items.push({
      name,
      description: normalizeText(entry.description, MAX_ITEM_DESCRIPTION_LENGTH),
      quantity: normalizeQuantity(entry.quantity) || 1,
      defaultSlot: defaultSlot || null,
    });
  }

  const outfits = [];
  for (const entry of Array.isArray(parsed.outfits) ? parsed.outfits : []) {
    if (outfits.length >= MAX_WARDROBE_OUTFITS) break;
    if (!entry || typeof entry !== "object") continue;
    const name = normalizeText(entry.name, MAX_OUTFIT_NAME_LENGTH);
    if (!name) continue;
    const itemNames = (Array.isArray(entry.itemNames) ? entry.itemNames : [])
      .map((value) => normalizeText(value, MAX_ITEM_NAME_LENGTH))
      .filter(Boolean);
    outfits.push({ name, description: normalizeText(entry.description, MAX_OUTFIT_DESCRIPTION_LENGTH), itemNames });
  }

  if (items.length === 0 && outfits.length === 0) return null;
  return { items, outfits };
}

// The retry loop for one Build Wardrobe generation call. Mirrors
// gacha-forge's own proven inline-retry shape (simpler than hierarchical-
// maps' separate fitContext-guarded repair sub-request, which this payload
// is too small to need): on a parse/shape failure, the bad response is
// appended back into the SAME conversation with a corrective instruction
// and retried once, at a lower temperature. Never throws -- every failure
// path returns `{ok: false, error}` and is logged via `logger.warn` first.
async function generateWardrobeProposal({
  runtime,
  logger,
  debugMode,
  agentConnectionId,
  chatConnectionId,
  direction,
  personaContext,
  existingItems,
}) {
  const texts = [wardrobePersonaText(personaContext), wardrobeInventoryText(existingItems)];
  const correction = [];

  for (let attempt = 1; attempt <= WARDROBE_MAX_ATTEMPTS; attempt += 1) {
    let resolved;
    try {
      // Explicit connectionId first: the tracker agent's OWN configured
      // connection (getAgentConfig, resolved by the route below), so
      // switching that in the Agents menu also moves wardrobe generation
      // with it. Falls back to the chat's own default connection only when
      // the agent has no override set, same fallback chain every other
      // package in this repo already uses.
      resolved = await runtime.languageModels.resolveForRequest({ connectionId: agentConnectionId, chatConnectionId });
    } catch (error) {
      logger?.warn("[quartermaster] wardrobe generation could not resolve a language model: %s", error instanceof Error ? error.message : String(error));
      return { ok: false, error: "no-connection" };
    }

    const write = ([persona, inventory]) => [...buildWardrobePrompt(direction, persona, inventory), ...correction];
    const replyWith = (tried) => {
      const { trimmed, maxTokens = WARDROBE_LLM_MAX_TOKENS } = resolved.fitContext(write(tried), { maxTokens: WARDROBE_LLM_MAX_TOKENS });
      return trimmed ? 0 : maxTokens;
    };
    // The reply gives way before the persona and the inventory do, down to half of the model's context. Where the rules
    // and the request leave less than that, the reply and the two texts share what is left.
    const half = Math.min(WARDROBE_LLM_MAX_TOKENS, (resolved.maxContext || Infinity) / 2);
    const without = replyWith(["", ""]);
    const least = without >= half ? half : Math.max(1, without / 2);
    const messages = write(shortenToFit(texts, (tried) => replyWith(tried) >= least));

    // Passing debugMode to chatComplete does NOT itself produce any logging --
    // it's just forwarded to the provider call. The Engine's own
    // "[agent-debug] <id> raw response" line for the tracker agent comes from
    // the pipeline executor calling the host's `logger.debugOverride`, so
    // this call does the same: `debugOverride` logs at `.warn` (visible even
    // at the default `warn` log level) when debugMode is on, `.debug`
    // otherwise, exactly like every other package's on-demand LLM route.
    logger?.debugOverride?.(debugMode, "[quartermaster] wardrobe request (attempt %d): %s", attempt, JSON.stringify(messages));

    let result;
    try {
      result = await resolved.chatComplete(messages, {
        temperature: attempt === 1 ? WARDROBE_LLM_TEMPERATURE : Math.min(WARDROBE_LLM_TEMPERATURE, 0.3),
        maxTokens: WARDROBE_LLM_MAX_TOKENS,
        debugMode,
      });
    } catch (error) {
      logger?.warn("[quartermaster] wardrobe generation call failed: %s", error instanceof Error ? error.message : String(error));
      return { ok: false, error: "generation-failed" };
    }

    const rawContent = typeof result.content === "string" ? result.content : "";
    logger?.debugOverride?.(debugMode, "[quartermaster] wardrobe raw response (attempt %d, %d chars): %s", attempt, rawContent.length, rawContent);
    const proposal = rawContent ? parseWardrobeProposal(rawContent, runtime.json.parseJsonish, logger) : null;
    if (proposal) return { ok: true, proposal };

    if (result.finishReason === "length") {
      logger?.warn("[quartermaster] wardrobe generation response was truncated (attempt %d)", attempt);
      return { ok: false, error: "truncated" };
    }

    if (attempt < WARDROBE_MAX_ATTEMPTS) {
      logger?.warn("[quartermaster] wardrobe generation produced unusable JSON, retrying (attempt %d)", attempt);
      correction.push(
        { role: "assistant", content: rawContent },
        { role: "user", content: "That was not valid JSON matching the requested schema. Respond again with ONLY the corrected JSON object -- no prose, no markdown." },
      );
    }
  }
  return { ok: false, error: "generation-failed" };
}

const pendingFieldsOf = (item) => ({
  name: item.name,
  description: item.description,
  quantity: item.quantity,
  location: item.location,
});

// Holds an agent change to a hidden item for the user to accept or keep
// (askBeforeHiddenChanges). One entry per item: a newer change replaces the
// older one. `before` is the item as the change found it -- accepting refuses
// if the item has moved on since (the /pending resolve route).
function queuePendingHiddenChange(state, item, wanted) {
  const before = pendingFieldsOf(item);
  const after = { ...before };
  for (const key of ["description", "quantity", "location"]) {
    if (key in wanted) after[key] = wanted[key];
  }
  state.pendingHiddenChanges = state.pendingHiddenChanges.filter((entry) => entry.itemId !== item.id);
  state.pendingHiddenChanges.push({
    id: globalThis.crypto.randomUUID(),
    itemId: item.id,
    createdAt: new Date().toISOString(),
    seen: false,
    before,
    after,
    remove: wanted.remove === true,
    descriptionLocked: item.descriptionLocked === true,
  });
}

// Applies the tracker agent's change to one EXISTING item, through the
// description lock and the hidden-item rules. `change` holds only what the
// agent set: { description?, quantity?, location?, remove? }. ctx carries the
// turn's outfitItemIds (an outfit equipped this turn keeps its placement),
// removeIds (applied after all updates) and hiddenOutcomes (what happened to
// hidden items, for the client's toasts).
//
// A hidden item (item.hidden, equipped or not):
// - Taking it off while it's worn is always allowed; that hides it again.
// - Anything else goes to pendingHiddenChanges when askBeforeHiddenChanges is
//   on, otherwise follows hiddenItemAccess: the "user*" modes skip details
//   (description, quantity, removal) and only "userShown" lets it be equipped
//   or moved; the "agent*" modes apply everything; "*Shown" unhides it (except
//   a skipped removal, which leaves it hidden).
// The description lock blocks the agent everywhere (silently); only the user
// accepting a pending change can override it.
function applyAgentItemChange(state, item, change, ctx) {
  const wanted = {};
  if ("description" in change) wanted.description = normalizeText(change.description, MAX_ITEM_DESCRIPTION_LENGTH);
  if ("quantity" in change) wanted.quantity = normalizeQuantity(change.quantity);
  if ("location" in change && !ctx.outfitItemIds?.has(item.id)) {
    const location = typeof change.location === "string" ? normalizeLocation(change.location, state) : null;
    if (location !== null) wanted.location = location;
  }
  if (change.remove === true) wanted.remove = true;
  for (const key of ["description", "quantity", "location"]) {
    if (key in wanted && wanted[key] === item[key]) delete wanted[key];
  }

  const applyFields = (fields) => {
    if (fields.remove) {
      ctx.removeIds.add(item.id);
      return;
    }
    if ("description" in fields) item.description = fields.description;
    if ("quantity" in fields) item.quantity = fields.quantity;
    if ("location" in fields) applyLocation(state.items, item, fields.location);
  };

  if (item.hidden !== true) {
    if (item.descriptionLocked === true) delete wanted.description;
    applyFields(wanted);
    return;
  }

  if (wanted.location && !wanted.remove && isEquipped(item) && !wanted.location.startsWith("equipped:")) {
    applyLocation(state.items, item, wanted.location);
    delete wanted.location;
  }
  if (Object.keys(wanted).length === 0) return;

  if (state.askBeforeHiddenChanges) {
    queuePendingHiddenChange(state, item, wanted);
    ctx.hiddenOutcomes.push({ itemId: item.id, name: item.name, outcome: "pending" });
    return;
  }

  const mode = state.hiddenItemAccess;
  const agentMayChange = mode === "agentHidden" || mode === "agentShown";
  // A lone removal attempt is most likely the agent guessing at an item it
  // was never told about, so in "userShown" it's skipped without showing it.
  const shows = (mode === "userShown" && !wanted.remove) || mode === "agentShown";
  if (agentMayChange) {
    if (item.descriptionLocked === true) delete wanted.description;
    applyFields(wanted);
  } else if (mode === "userShown" && wanted.location && !wanted.remove) {
    applyLocation(state.items, item, wanted.location);
  }
  if (shows && !(agentMayChange && wanted.remove)) item.hidden = false;
  const outcome = agentMayChange ? (shows ? "appliedShown" : "applied") : shows ? "shown" : "skipped";
  ctx.hiddenOutcomes.push({ itemId: item.id, name: item.name, outcome });
}

// Patch semantics, NOT full-snapshot (see git history for the prior design,
// which matched every other tracker in this ecosystem — Inventory Tracker/
// Character Tracker/World State — but risked a weaker model's incomplete
// re-listing silently deleting anything it forgot to mention, and risked a
// large inventory's own full re-listing hitting the agent's maxTokens cap
// mid-output). The tracker now targets EXISTING items/outfits by the exact
// bracketed tag formatAgentRuntimeContext showed it ([1].. items, [A]..
// outfits) instead of retyping a name for qmNormalizeMatchKey to fuzzy-match
// back — a garbled tag just fails to resolve, where a garbled retyped name
// could plausibly land on the wrong item. Nothing is deleted by omission any
// more: only an explicit "removeItem" entry removes anything.
// `syncAvatar(state, outfit)` moves the persona avatar to the outfit now worn
// when this turn changes which one that is (syncRealAvatarForOutfit).
// Each tag refers to the visible item or outfit from this specific turn.
async function reconcileTrackerOutput(documents, persistState, chatId, ownerId, data, logger, syncAvatar, shown) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return;

  const addEntries = Array.isArray(data.addItem) ? data.addItem : [];
  const updateEntries = Array.isArray(data.updateItem) ? data.updateItem : [];
  const removeEntries = Array.isArray(data.removeItem) ? data.removeItem : [];
  const totalOps = addEntries.length + updateEntries.length + removeEntries.length;
  if (totalOps > MAX_TRACKER_OPERATIONS_PER_TURN) {
    // A turn genuinely touching this many items is far less likely than a
    // malformed/hallucinated response — skip the WHOLE turn (nothing
    // partially applied), same as a JSON-parse failure already does
    // upstream: the next turn's context is unaffected and gets a fresh try.
    logger?.warn(
      "[quartermaster] tracker turn touched %d items (cap %d) -- skipping the whole turn as likely malformed",
      totalOps,
      MAX_TRACKER_OPERATIONS_PER_TURN,
    );
    return;
  }

  if (shown?.chatId !== chatId && (updateEntries.length || removeEntries.length || data.equipOutfit != null)) {
    logger?.warn("[quartermaster] no matching tracker context for these tags -- skipping turn");
    return;
  }
  const doc = await loadInventoryDoc(documents, chatId, ownerId);
  const state = inventoryStateFromDoc(doc);
  const wornBefore = activeOutfit(state)?.id ?? null;

  // Snapshot exactly as this turn found it, before any of this turn's own
  // changes apply. Serves two purposes: the existing "Restore Inventory"
  // whole-state safety net, AND the "before" side of the lastTrackerChange
  // diff below. Overwrites whatever was snapshotted last turn: single-level
  // undo by design, not a full history stack.
  state.previousSnapshot = {
    items: state.items.map((item) => ({ ...item })),
    outfits: state.outfits.map((savedOutfit) => ({ ...savedOutfit, slots: { ...savedOutfit.slots } })),
  };

  // Keep the original positions, but skip entries hidden or removed since.
  const byShownIds = (ids, list, tagOf) => {
    const visible = new Map(list.map((entry) => [entry.id, entry]));
    const map = new Map();
    ids.forEach((id, index) => {
      const entry = visible.get(id);
      if (entry) map.set(tagOf(index), entry);
    });
    return map;
  };
  const itemByTag = byShownIds(shown?.itemIds ?? [], agentVisibleItems(state), (index) => index + 1);
  const outfitByTag = byShownIds(shown?.outfitIds ?? [], agentVisibleOutfits(state), qmOutfitTagLetter);

  // The context shows tags as [3] and [A], and models often send them back
  // with the brackets ("[3]", " [a] "), so those are read the same.
  const bareTag = (tag) => {
    if (typeof tag !== "string" && typeof tag !== "number") return "";
    const text = String(tag).trim();
    const value = text.startsWith("[") && text.endsWith("]") ? text.slice(1, -1).trim() : text;
    return /^(?:[0-9]+|[A-Za-z]+)$/u.test(value) ? value : "";
  };
  let outfit = null;
  if (data.equipOutfit !== null && data.equipOutfit !== undefined) {
    outfit = outfitByTag.get(bareTag(data.equipOutfit).toUpperCase()) || null;
    if (!outfit) {
      logger?.warn("[quartermaster] tracker equipOutfit targeted an unknown tag %s -- skipped", JSON.stringify(data.equipOutfit));
    }
  }
  // applyOutfitEquip mutates outfit.slots to the resolved (possibly freshly
  // recreated) item ids, so outfitItemIds has to be read back AFTER it runs.
  let outfitItemIds = null;
  if (outfit) {
    applyOutfitEquip(state, outfit);
    outfitItemIds = new Set(Object.values(outfit.slots).map((snapshot) => snapshot.itemId));
  }

  // An item the active outfit already placed keeps that placement — the
  // outfit is authoritative over its own slots this turn (applyAgentItemChange
  // reads ctx.outfitItemIds).
  const ctx = { outfitItemIds, removeIds: new Set(), hiddenOutcomes: [] };

  for (const entry of addEntries) {
    if (!entry || typeof entry !== "object") continue;
    const name = normalizeText(entry.name, MAX_ITEM_NAME_LENGTH);
    if (!name) continue;
    const key = qmNormalizeMatchKey(name);

    // Same find-or-create-by-normalized-name merge the full-snapshot design
    // always used: an "addItem" for something already tracked under this
    // name merges into it instead of creating a duplicate. Only merges on a
    // matching NAME, never similarity — "Blue Hat" and "Red Hat" always stay
    // separate items. Merging into a HIDDEN item is how the agent reaches one
    // it can't see; applyAgentItemChange decides what's allowed.
    const existing = state.items.find((candidate) => qmNormalizeMatchKey(candidate.name) === key);
    const change = { location: typeof entry.location === "string" ? entry.location : "bag" };
    if (entry.description !== undefined) change.description = entry.description;
    if (entry.quantity !== undefined) change.quantity = entry.quantity;
    if (existing) {
      applyAgentItemChange(state, existing, change, ctx);
      continue;
    }
    const item = {
      id: globalThis.crypto.randomUUID(),
      name,
      description: "",
      quantity: 1,
      location: "bag",
      defaultSlot: null,
      favorite: false,
    };
    state.items.push(item);
    applyAgentItemChange(state, item, change, ctx);
  }

  for (const entry of updateEntries) {
    if (!entry || typeof entry !== "object") continue;
    const item = itemByTag.get(Number(bareTag(entry.target)));
    if (!item) {
      logger?.warn("[quartermaster] tracker updateItem targeted an unknown tag %s -- skipped", JSON.stringify(entry.target));
      continue;
    }
    // Patch-only, guarded by KEY PRESENCE, not truthiness: an omitted key
    // leaves that field completely untouched; a key present with an empty/
    // falsy value ("", 0) is a deliberate change and does apply. location
    // in particular must NOT default to anything here (unlike addItem's
    // "bag" default for a brand-new item) — defaulting a missing location
    // to "bag" on an update would silently reset an item's placement every
    // time only its quantity/description changed.
    const change = {};
    for (const key of ["description", "quantity", "location"]) {
      if (key in entry) change[key] = entry[key];
    }
    applyAgentItemChange(state, item, change, ctx);
  }

  for (const tag of removeEntries) {
    const item = itemByTag.get(Number(bareTag(tag)));
    if (!item) {
      logger?.warn("[quartermaster] tracker removeItem targeted an unknown tag %s -- skipped", JSON.stringify(tag));
      continue;
    }
    applyAgentItemChange(state, item, { remove: true }, ctx);
  }
  const removeIds = ctx.removeIds;
  // Saved outfits are NOT pruned when an item they reference is removed here
  // — see applyOutfitEquip's own comment: the outfit keeps its own name/
  // description snapshot precisely so it can recreate the item next time
  // it's equipped.
  if (removeIds.size > 0) state.items = state.items.filter((item) => !removeIds.has(item.id));

  // lastTrackerChange: one diff pass against previousSnapshot, taken AFTER
  // every operation above has applied. This uniformly covers a plain add,
  // an addItem that merged into an existing item, and an outfit-equip's own
  // side effects on its items (including anything it unequipped), with no
  // bookkeeping needed at each call site above. Always overwritten — even
  // to an empty record on a turn that changed nothing — same single-turn
  // scope as previousSnapshot, so the two always describe the same
  // most-recent turn. See the /revert-item route for how a stale entry here
  // (something changed again since) is guarded against rather than blindly
  // overwritten.
  const fieldsOf = (item) => ({ description: item.description, quantity: item.quantity, location: item.location });
  const beforeById = new Map(state.previousSnapshot.items.map((item) => [item.id, item]));
  const afterById = new Map(state.items.map((item) => [item.id, item]));
  const changeLog = {
    appliedAt: new Date().toISOString(),
    reasoning: normalizeText(data.reasoning, MAX_TRACKER_REASONING_LENGTH),
    addedItems: [],
    updatedItems: [],
    removedItems: [],
    equippedOutfitName: outfit ? outfit.name : null,
    hiddenOutcomes: ctx.hiddenOutcomes,
  };
  for (const [id, after] of afterById) {
    const before = beforeById.get(id);
    if (!before) {
      changeLog.addedItems.push({ id, name: after.name });
    } else if (
      before.description !== after.description ||
      before.quantity !== after.quantity ||
      before.location !== after.location
    ) {
      changeLog.updatedItems.push({ id, name: after.name, before: fieldsOf(before), after: fieldsOf(after) });
    }
  }
  // The whole removed item rides along so a Revert rebuilds it exactly
  // (default slot, hidden, description lock), not just its tracked fields.
  for (const [id, before] of beforeById) {
    if (!afterById.has(id)) {
      changeLog.removedItems.push({ id, name: before.name, before: fieldsOf(before), item: { ...before } });
    }
  }
  state.lastTrackerChange = changeLog;

  const worn = activeOutfit(state);
  if ((worn?.id ?? null) !== wornBefore) await syncAvatar?.(state, worn);
  if (!(await persistState(chatId, ownerId, state, doc))) {
    logger?.warn("[quartermaster] inventory changed during tracker finalization -- skipped sheet update");
  }
}

// The narrator-facing summary — deliberately separate from
// computeAppearanceText/the {{getvar}} macro above, which stays equipped-only
// for image generation. This one is location-aware (equipped/carried/stored
// in one list, since item.location already encodes which) and includes only
// what the narrator needs to write consistent prose: never reasoning, the
// raw add/remove mechanics, or (once built) image-generation bookkeeping.
// Returns null when there's nothing to say, so the prompt-context contributor
// can skip contributing entirely rather than send an empty block.
function inventorySummaryText(personaName, items) {
  if (items.length === 0) return null;
  const lines = [];

  const equipped = equippedItemNamesText(items);
  if (equipped) lines.push(`Equipped: ${equipped}`);

  const nameWithQuantity = (item) => (item.quantity > 1 ? `${item.name} ×${item.quantity}` : item.name);

  const carried = items.filter((item) => item.location === "bag");
  if (carried.length > 0) lines.push(`Carrying: ${carried.map(nameWithQuantity).join(", ")}`);

  const storedByLocation = new Map();
  for (const item of items) {
    if (!item.location.startsWith("stored:")) continue;
    const label = item.location.slice("stored:".length);
    if (!storedByLocation.has(label)) storedByLocation.set(label, []);
    storedByLocation.get(label).push(item);
  }
  for (const [label, storedItems] of [...storedByLocation.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`Stored (${label}): ${storedItems.map(nameWithQuantity).join(", ")}`);
  }

  if (lines.length === 0) return null;
  return `${personaName}'s inventory —\n${lines.join("\n")}`;
}

// One dynamic variable per owner (quartermaster_appearance_persona for now;
// quartermaster_appearance_<characterId> once party support lands), written
// via chatMeta.macroVariables so a user-placed {{getvar::...}} token in that
// owner's appearance field resolves to it per chat. updateChatMetadata is a
// full REPLACE of the chat's metadata, not a merge (confirmed against the
// Engine's capability-persistence.service.ts), so this always reads the
// current metadata first and writes back the merged object — never the
// macroVariables patch alone, which would wipe every other metadata key the
// chat (or another package) has written. withChatLock serializes this
// against the Engine's own per-turn metadata writes (e.g. the narrator's own
// {{setvar}} persistence) so the two can't race and drop each other's
// change.
function appearanceVariableName(ownerId) {
  return `quartermaster_appearance_${ownerId}`;
}

// A user following this package's own README places
// {{getvar::quartermaster_appearance_<ownerId>}} literally in the persona's
// Appearance field so the Engine's own per-turn template rendering can
// substitute it during narration. The portrait-generation prompt reads that
// field straight from persistence, bypassing that rendering entirely, so the
// literal unresolved token would otherwise leak into the image-generation
// request as dead syntax. Strip it out entirely (not resolve it to real
// content -- unlike Build Wardrobe's own persona context, which deliberately
// leaves this macro untouched to avoid anchoring generation toward the
// CURRENT outfit; a portrait prompt has no such concern since it isn't
// trying to describe an existing look, only clean up noise the model has no
// use for).
function stripAppearanceMacroToken(text, ownerId) {
  if (!text) return text;
  const pattern = new RegExp(String.raw`\{\{\s*getvar::${appearanceVariableName(ownerId)}\s*\}\}`, "gi");
  return text
    .replace(pattern, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function syncAppearanceMacro(persistence, chatId, ownerId) {
  const variableName = appearanceVariableName(ownerId);
  await persistence.withChatLock(chatId, async () => {
    const chat = await persistence.getChat(chatId);
    if (!chat) return;
    // A newer sheet can reach disk while a portrait write holds this lock.
    const text = computeAppearanceText(await loadInventoryState(persistence.documents, chatId, ownerId));
    const rawMetadata = chat.metadata;
    const metadata =
      typeof rawMetadata === "string"
        ? (() => {
            try {
              const parsed = JSON.parse(rawMetadata);
              return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
            } catch {
              return {};
            }
          })()
        : rawMetadata && typeof rawMetadata === "object"
          ? { ...rawMetadata }
          : {};
    const macroVariables =
      metadata.macroVariables && typeof metadata.macroVariables === "object" ? { ...metadata.macroVariables } : {};
    if (macroVariables[variableName] === text) return;
    macroVariables[variableName] = text;
    metadata.macroVariables = macroVariables;
    await persistence.updateChatMetadata({ chatId, metadata, updatedAt: new Date().toISOString() });
  });
}

async function loadInventoryDoc(documents, chatId, ownerId) {
  return documents.getById(PACKAGE_ID, inventoryDocId(chatId, ownerId));
}

async function loadInventoryState(documents, chatId, ownerId) {
  return inventoryStateFromDoc(await loadInventoryDoc(documents, chatId, ownerId));
}

function inventoryStateFromDoc(doc) {
  const outfits = Array.isArray(doc?.data?.outfits) ? doc.data.outfits : [];
  return {
    items: Array.isArray(doc?.data?.items) ? doc.data.items : [],
    // portraitFile defaults to null for outfits saved before this feature
    // existed — same forward-compatible-read pattern as
    // normalizeOutfitSlotSnapshot above.
    outfits: outfits.map((outfit) => ({ portraitFile: null, ...outfit })),
    appearanceFeedMode: APPEARANCE_FEED_MODES.has(doc?.data?.appearanceFeedMode) ? doc.data.appearanceFeedMode : "off",
    // Per-group defaults (SLOT_GROUP_DEFAULTS): underwear off so a fresh
    // inventory is SFW, armor/weapons on since most characters use them.
    showUnderwear: typeof doc?.data?.showUnderwear === "boolean" ? doc.data.showUnderwear : SLOT_GROUP_DEFAULTS.underwear,
    showArmor: typeof doc?.data?.showArmor === "boolean" ? doc.data.showArmor : SLOT_GROUP_DEFAULTS.armor,
    showWeapons: typeof doc?.data?.showWeapons === "boolean" ? doc.data.showWeapons : SLOT_GROUP_DEFAULTS.weapons,
    // Opt-in, default-off, per-chat: also push the active outfit's portrait
    // to the persona's real avatar (resources.updatePersona), not just
    // Quartermaster's own dock. originalPersonaAvatarPath/originalAvatarCaptured
    // let a later revert (outfit unequipped, or one with no portrait equipped)
    // restore exactly what was there before Quartermaster ever touched it —
    // captured lazily, the first time the toggle actually fires.
    replaceRealAvatarOnEquip: typeof doc?.data?.replaceRealAvatarOnEquip === "boolean" ? doc.data.replaceRealAvatarOnEquip : false,
    originalAvatarCaptured: typeof doc?.data?.originalAvatarCaptured === "boolean" ? doc.data.originalAvatarCaptured : false,
    originalPersonaAvatarPath:
      typeof doc?.data?.originalPersonaAvatarPath === "string" || doc?.data?.originalPersonaAvatarPath === null
        ? doc.data.originalPersonaAvatarPath
        : null,
    // The name of the copy in avatars/npc Quartermaster last saved for this
    // chat, so the next sync can remove it first — the Engine keeps those
    // copies until the package removes them, so without this every equip
    // cycle leaks one file.
    lastAvatarNpcFile: typeof doc?.data?.lastAvatarNpcFile === "string" ? doc.data.lastAvatarNpcFile : null,
    // A single-level undo for the tracker agent specifically: captured at
    // the top of reconcileTrackerOutput, right before that turn's changes
    // are applied, so a bad or wildly wrong agent response can be reverted
    // via "Restore Inventory" in Settings. Not a full history stack — see
    // that function's own comment and the /restore route for the scope.
    // The inventory before the last kit import, for Undo kit import (0.5.0).
    kitUndo:
      doc?.data?.kitUndo && Array.isArray(doc.data.kitUndo.items) && Array.isArray(doc.data.kitUndo.outfits)
        ? doc.data.kitUndo
        : null,
    // Which linked kits this chat has handled for its played card (0.5.0).
    kitOffers:
      doc?.data?.kitOffers && typeof doc.data.kitOffers.playerKey === "string" && Array.isArray(doc.data.kitOffers.handled)
        ? { playerKey: doc.data.kitOffers.playerKey, handled: doc.data.kitOffers.handled.filter((id) => typeof id === "string") }
        : null,
    previousSnapshot:
      doc?.data?.previousSnapshot && typeof doc.data.previousSnapshot === "object"
        ? {
            items: Array.isArray(doc.data.previousSnapshot.items) ? doc.data.previousSnapshot.items : [],
            outfits: Array.isArray(doc.data.previousSnapshot.outfits) ? doc.data.previousSnapshot.outfits : [],
          }
        : null,
    // What the last tracker-agent turn actually did, in review-able form —
    // the "Recent Changes" view in Settings, plus the source of truth for
    // /revert-item's per-item undo. Written by reconcileTrackerOutput
    // alongside previousSnapshot (same single-turn scope, always in
    // lockstep with it — see that function's own comment).
    lastTrackerChange:
      doc?.data?.lastTrackerChange && typeof doc.data.lastTrackerChange === "object"
        ? {
            appliedAt: typeof doc.data.lastTrackerChange.appliedAt === "string" ? doc.data.lastTrackerChange.appliedAt : "",
            reasoning: typeof doc.data.lastTrackerChange.reasoning === "string" ? doc.data.lastTrackerChange.reasoning : "",
            addedItems: Array.isArray(doc.data.lastTrackerChange.addedItems) ? doc.data.lastTrackerChange.addedItems : [],
            updatedItems: Array.isArray(doc.data.lastTrackerChange.updatedItems) ? doc.data.lastTrackerChange.updatedItems : [],
            removedItems: Array.isArray(doc.data.lastTrackerChange.removedItems) ? doc.data.lastTrackerChange.removedItems : [],
            equippedOutfitName:
              typeof doc.data.lastTrackerChange.equippedOutfitName === "string"
                ? doc.data.lastTrackerChange.equippedOutfitName
                : null,
            hiddenOutcomes: Array.isArray(doc.data.lastTrackerChange.hiddenOutcomes)
              ? doc.data.lastTrackerChange.hiddenOutcomes
              : [],
          }
        : null,
    // Hidden items: per-chat. askBeforeHiddenChanges holds agent
    // changes to them as pendingHiddenChanges for the user to decide;
    // hiddenItemAccess is what happens without asking (applyAgentItemChange).
    askBeforeHiddenChanges:
      typeof doc?.data?.askBeforeHiddenChanges === "boolean" ? doc.data.askBeforeHiddenChanges : true,
    hiddenItemAccess: HIDDEN_ITEM_ACCESS_MODES.has(doc?.data?.hiddenItemAccess)
      ? doc.data.hiddenItemAccess
      : "userHidden",
    wardrobeUsesHidden: typeof doc?.data?.wardrobeUsesHidden === "boolean" ? doc.data.wardrobeUsesHidden : false,
    hiddenOnlyInHiddenTab:
      typeof doc?.data?.hiddenOnlyInHiddenTab === "boolean" ? doc.data.hiddenOnlyInHiddenTab : true,
    pendingHiddenChanges: Array.isArray(doc?.data?.pendingHiddenChanges)
      ? doc.data.pendingHiddenChanges.filter((entry) => entry && typeof entry === "object" && entry.id && entry.itemId)
      : [],
    // Generate Image settings -- a purely local preference read only when
    // THIS package calls the Engine's own image-generation route (see
    // resolveImageConnection/generateImageViaEngine below); never anything
    // that touches an Engine-wide default. Empty template string means "use
    // the built-in default", not the literal default text -- same
    // fallback-at-use-time pattern as every other optional text field here.
    imageConnectionId: typeof doc?.data?.imageConnectionId === "string" ? doc.data.imageConnectionId : null,
    itemImagePromptTemplate:
      typeof doc?.data?.itemImagePromptTemplate === "string" ? doc.data.itemImagePromptTemplate : "",
    outfitPortraitPromptTemplate:
      typeof doc?.data?.outfitPortraitPromptTemplate === "string" ? doc.data.outfitPortraitPromptTemplate : "",
  };
}

// Neither slot instance's capabilityProps carries personaInfo/avatarUrl --
// confirmed against the Engine's actual render sites
// (RoleplayHUD.tsx's roleplay-tracker props and TrackerDataSidebar.tsx's
// tracker-panel props are both far narrower than assumed). So the persona's
// avatar/name are resolved server-side instead: the chat's personaId, then
// that persona's record via the resources facade — the same field names the
// Engine's own client reads (persona.avatarPath, persona.name) for the
// identical purpose. One lookup shared by both resolvers below, rather than
// two copies of the same chat→persona round trip.
//
// The user may play a Characters card instead of a persona (Capability API
// 1.844): `chat.player` names the played card and its library, and
// `personaId` is then empty. Engines before 1.844 only have `personaId`.
function chatPlayer(chat) {
  if (!chat) return null;
  if (chat.player !== undefined) {
    const player = chat.player;
    return player && typeof player.id === "string" && player.id ? player : null;
  }
  return chat.personaId ? { id: chat.personaId, library: "persona" } : null;
}

// A Characters card's `data` is the stored card JSON (a string), and its
// avatar comes from the summaries; a persona record carries both already.
async function resolveChatPersonaData(persistence, resources, chatId) {
  const player = chatPlayer(await persistence.getChat(chatId));
  if (!player) return null;
  if (player.library !== "character") {
    const [persona] = await resources.listPersonas([player.id]);
    return persona?.data ?? null;
  }
  const [character] = await resources.listCharacters([player.id]);
  let data = character?.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      data = null;
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const [summary] = (await resources.listCharacterSummaries?.([player.id]).catch(() => [])) ?? [];
  return { ...data, avatarPath: summary?.avatarUrl ?? null };
}

async function resolvePersonaAvatarUrl(persistence, resources, chatId) {
  const data = await resolveChatPersonaData(persistence, resources, chatId);
  const avatarPath = data && typeof data.avatarPath === "string" ? data.avatarPath : null;
  return avatarPath || null;
}

// A persona has one real avatar even when several chat sheets dress it.
// Finish reading and retiring its copies before the next chat starts a swap.
const avatarSwaps = new Map();
async function withPersonaAvatarLock(personaId, swap) {
  const prior = avatarSwaps.get(personaId) ?? Promise.resolve();
  const pending = prior.then(swap, swap);
  avatarSwaps.set(personaId, pending);
  try {
    return await pending;
  } finally {
    if (Object.is(avatarSwaps.get(personaId), pending)) avatarSwaps.delete(personaId);
  }
}

// The opt-in real-avatar-replace sync. `outfit` is the outfit now considered
// "active" (currently equipped, per activeOutfit) — pass null when
// nothing matches any saved outfit at all (unequip-all). Whether that outfit
// actually has a portrait decides swap vs. revert; a portrait-less active
// outfit is treated the same as "nothing active" (revert), so the avatar
// always reflects the current specific outfit's portrait or the persona's
// normal avatar, never a stale one from a previously-equipped outfit.
//
// Mutates `state` (originalAvatarCaptured/originalPersonaAvatarPath/
// lastAvatarNpcFile). Settings commit before publishing the avatar. Other
// callers persist their outfit edit after the swap. `storage` is
// { files: api.files, media: api.media }. Returns true only after a persona write.
async function syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, outfit, disabling = false, settings) {
  if (!state.replaceRealAvatarOnEquip && !settings) return false;
  return persistence.withChatLock(chatId, async () => {
    const player = chatPlayer(await persistence.getChat(chatId));
    if (player?.library !== "persona" || !player.id) return false;
    return withPersonaAvatarLock(player.id, () => swap(player.id));
  });

  async function swap(personaId) {
    const [persona] = await resources.listPersonas([personaId]);
    const current = typeof persona?.data?.avatarPath === "string" ? persona.data.avatarPath : null;

    // The persona and the sheet save independently. Remember each copy before
    // publishing it so the next swap can retire it even after a sheet conflict
    // and restart. Serialize the swap so another writer can't retire it early.
    const { files, media } = storage;
    const folderFor = (encodedChatId) => `avatar-copies/chat-${encodedChatId}/persona-${encodeURIComponent(personaId)}/`;
    const folder = folderFor(encodeURIComponent(chatId));
    const copyName = /^quartermaster_[0-9a-f]{32}\.(?:png|jpg|webp|gif|avif)$/u;
    const record = (file) => folder + file + ".json";
    const copies = new Set();
    for (const entry of await files.list(folder)) {
      if (!entry.path.endsWith(".json")) continue;
      const file = entry.path.slice(folder.length, -5);
      if (copyName.test(file)) copies.add(file);
    }
    if (disabling && !state.originalAvatarCaptured && copies.size === 0) return false;

    // A different chat's copy is temporary too. Only a record for this
    // persona can identify its original. Cleanup stays local to this chat.
    const active = /^\/api\/avatars\/npc\/([a-zA-Z0-9_.!~*'()%-]+)\/([^/]+)$/u.exec(current ?? "");
    const marker = active && copyName.test(active[2]) ? folderFor(active[1]) + active[2] + ".json" : null;
    const saved = marker ? await files.readText(marker) : null;
    const otherChat = saved != null && active[1] !== encodeURIComponent(chatId);
    if (saved != null || !state.originalAvatarCaptured) {
      const original = saved != null ? JSON.parse(saved) : current;
      if (original !== null && typeof original !== "string") throw new Error("Invalid saved avatar path");
      state.originalPersonaAvatarPath = original;
      state.originalAvatarCaptured = true;
    }

    // Before 0.3.5, the only record was in the sheet. Use it only for the
    // copy this persona is still wearing. Engine enforces media ownership.
    const previous = state.lastAvatarNpcFile;
    if (previous && copyName.test(previous) && current === chatAvatarUrl(chatId, previous)) copies.add(previous);
    const bytes = outfit?.portraitFile
      ? await files.read(portraitPath(chatId, outfit.portraitFile)).catch(() => null)
      : null;
    let avatarPath = state.originalPersonaAvatarPath;
    let nextCopy = null;
    if (bytes) {
      avatarPath = await media.saveChatAvatar(chatId, bytes);
      nextCopy = avatarPath.slice(avatarPath.lastIndexOf("/") + 1);
      try {
        await files.write(record(nextCopy), JSON.stringify(state.originalPersonaAvatarPath));
      } catch (error) {
        await media.removeChatAvatar(avatarPath).catch(() => false);
        throw error;
      }
    }
    state.lastAvatarNpcFile = nextCopy;
    const discardCopy = async () => {
      if (!nextCopy) return;
      await media.removeChatAvatar(avatarPath).catch(() => false);
      await removeStoredFile(files, record(nextCopy));
    };
    if (settings) {
      let committed = false;
      try {
        committed = await settings.save();
      } finally {
        if (!committed) await discardCopy();
      }
      if (!committed) return false;
    }
    const keepActive = disabling && otherChat;
    if (!keepActive) {
      try {
        await resources.updatePersona(personaId, { avatarPath });
      } catch (error) {
        if (!settings) throw error;
        // A write can throw after publishing. Never retire a live portrait.
        const [after] = await resources.listPersonas([personaId]);
        if (!after || (after.data?.avatarPath ?? null) !== avatarPath) {
          await settings.restore();
          if (after) await discardCopy();
          throw error;
        }
      }
    }
    for (const file of copies) {
      const url = chatAvatarUrl(chatId, file);
      if (url === avatarPath || url === state.originalPersonaAvatarPath) continue;
      try {
        await media.removeChatAvatar(url);
        await removeStoredFile(files, record(file));
      } catch {
        // Keep the record for the next avatar change.
      }
    }
    return !keepActive;
  }
}

// Falls back to a generic label rather than failing the whole prompt-context
// contribution when there's no active persona to name.
async function resolvePersonaName(persistence, resources, chatId) {
  const data = await resolveChatPersonaData(persistence, resources, chatId);
  const name = data && typeof data.name === "string" ? data.name.trim() : "";
  return name || "The persona";
}

// Personas share the same character-card-shaped record characters do (confirmed against
// another package's own character-context reader) — description/personality/scenario/
// appearance/backstory are all real, if usually sparser than a full character. Used by the
// wardrobe builder to give the model a sense of who it's dressing; every other Quartermaster
// feature only ever needed avatarPath/name. Each field is whole, and omitted entirely when blank,
// so a persona with nothing filled in still returns a valid (empty) context rather than failing.
async function resolvePersonaWardrobeContext(persistence, resources, chatId) {
  const data = await resolveChatPersonaData(persistence, resources, chatId);
  if (!data || typeof data !== "object") return null;
  const extensions = data.extensions && typeof data.extensions === "object" ? data.extensions : {};
  const context = {};
  const fields = {
    description: data.description,
    personality: data.personality,
    scenario: data.scenario,
    appearance: data.appearance ?? extensions.appearance,
    backstory: data.backstory ?? extensions.backstory,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === "string" && value.trim()) {
      context[key] = value.trim();
    }
  }
  return Object.keys(context).length > 0 ? context : null;
}

async function saveInventoryState(documents, chatId, ownerId, state, loadedDoc) {
  const id = inventoryDocId(chatId, ownerId);
  const now = new Date().toISOString();
  // A tracker or portrait edit must commit against the version it read,
  // even if an avatar write gave another edit time to finish.
  const existing = loadedDoc === undefined ? await documents.getById(PACKAGE_ID, id) : loadedDoc;
  const data = { chatId, ownerId, ...state };
  if (!existing) {
    await documents.create({
      id,
      packageId: PACKAGE_ID,
      kind: INVENTORY_KIND,
      name: `Inventory ${id}`,
      description: "Quartermaster inventory record.",
      data,
      createdAt: now,
      updatedAt: now,
    });
    return true;
  }
  // The Engine answers null, without an error, when another write got in
  // between; callers that remove files wait for a true.
  const saved = await documents.update({
    id,
    packageId: PACKAGE_ID,
    expectedRevision: existing.revision,
    name: existing.name,
    description: existing.description,
    data,
    updatedAt: now,
  });
  return saved !== null && saved !== false;
}

// Copies gallery/quartermaster (item images and outfit portraits from before
// 0.2.0) into the package's folder once, before anything reads it; the Engine
// checks every copy and records that it's done. The old folder stays as it
// was. A failed copy stops activation, so Quartermaster never starts without
// the pictures it already has.
async function adoptLegacyPictures(api, logger) {
  const files = api.files;
  if (
    typeof files?.adoptLegacyFolder !== "function" ||
    typeof api.registerRoutes !== "function" ||
    typeof api.media?.saveChatAvatar !== "function"
  ) {
    throw new Error(
      "Quartermaster needs Marinara Engine with Capability API 1.867 (package files, web routes and chat avatars).",
    );
  }
  let adoption;
  try {
    adoption = await files.adoptLegacyFolder(LEGACY_DATA_FOLDER);
  } catch (error) {
    throw new Error(
      `Quartermaster did not start: copying its pictures from ${LEGACY_DATA_FOLDER} failed, and that folder ` +
        "was left as it was. Restart Marinara Engine to try again; if the reason names a file, rename or move " +
        `that file first. Reason: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (adoption.status === "copied") {
    logger?.info("[quartermaster] copied %d files (%d bytes) from %s", adoption.files, adoption.bytes, LEGACY_DATA_FOLDER);
  }
  if (adoption.skipped?.length) {
    logger?.warn(
      "[quartermaster] did not copy %d links or special files from %s: %s",
      adoption.skipped.length,
      LEGACY_DATA_FOLDER,
      adoption.skipped.join(", "),
    );
  }
  return files;
}

// Kits (0.5.0, issue #3159): saved sets of items and outfits in Quartermaster's
// own documents, never on a card. A kit can be linked to personas and
// characters by id; the dock offers a played card's linked kits. Importing goes
// through planKitImport (the preview) and applyKitImport (the merge). No model
// calls, and the Agent never sees a kit.
const KIT_KIND = "kit";
const KITS_FOLDER = "kits";
const MAX_KIT_NAME_LENGTH = 120;
const MAX_KIT_LINKS = 500;
const KIT_CHOICES = new Set(["current", "kit", "both"]);

function kitFilePath(kitId, file) {
  return `${KITS_FOLDER}/${kitId}/${file}`;
}

function normalizeKitLinks(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const links = [];
  for (const raw of value) {
    const id = typeof raw?.id === "string" ? raw.id.trim() : "";
    const library = raw?.library === "character" ? "character" : "persona";
    const key = `${library}:${id}`;
    if (!id || id.length > 200 || seen.has(key)) continue;
    seen.add(key);
    links.push({ id, library });
    if (links.length >= MAX_KIT_LINKS) break;
  }
  return links;
}

// An item as a kit keeps it: the item's own fields, a fresh id, any location.
function kitItemFrom(item, id = globalThis.crypto.randomUUID()) {
  const location = typeof item?.location === "string" && /^(bag|equipped:[a-z_0-9]+)$/u.test(item.location) ? item.location : "bag";
  const slot = location.startsWith("equipped:") ? location.slice("equipped:".length) : null;
  return {
    id,
    name: normalizeText(item?.name, MAX_ITEM_NAME_LENGTH),
    description: normalizeText(item?.description, MAX_ITEM_DESCRIPTION_LENGTH),
    quantity: normalizeQuantity(item?.quantity),
    location: slot && !EQUIP_SLOT_SET.has(slot) ? "bag" : location,
    ...(normalizeDefaultSlot(item?.defaultSlot) && { defaultSlot: normalizeDefaultSlot(item.defaultSlot) }),
    favorite: item?.favorite === true,
    ...(item?.hidden === true && { hidden: true }),
    ...(item?.descriptionLocked === true && { descriptionLocked: true }),
    ...itemImageFields(item),
  };
}

// An outfit as a kit keeps it: its pieces by name (the kit's item ids change).
function kitOutfitFrom(outfit, id = globalThis.crypto.randomUUID()) {
  const slots = {};
  for (const [slot, raw] of Object.entries(outfit?.slots ?? {})) {
    if (!EQUIP_SLOT_SET.has(slot)) continue;
    const snapshot = normalizeOutfitSlotSnapshot(raw);
    const name = normalizeText(snapshot.name, MAX_ITEM_NAME_LENGTH);
    if (name) slots[slot] = { ...snapshot, name, description: normalizeText(snapshot.description, MAX_ITEM_DESCRIPTION_LENGTH), itemId: null };
  }
  return {
    id,
    name: normalizeText(outfit?.name, MAX_OUTFIT_NAME_LENGTH),
    description: normalizeText(outfit?.description, MAX_OUTFIT_DESCRIPTION_LENGTH),
    slots,
    // A plain file name only, as for item pictures: it names a file in the kit's folder.
    portraitFile: normalizeItemImageFile(outfit?.portraitFile),
    ...(outfit?.hidden === true && { hidden: true }),
    // Equipped on import, as Equip in the dock does.
    ...(outfit?.equip === true && { equip: true }),
  };
}

function oneEquipped(outfits) {
  let seen = false;
  return outfits.map((outfit) => {
    if (!outfit?.equip) return outfit;
    if (seen) return { ...outfit, equip: false };
    seen = true;
    return outfit;
  });
}

// The kit as this chat imports it: items in a slot group the chat hides go
// to the Bag, as equipping them by hand would refuse.
function kitForChat(kit, state) {
  return {
    ...kit,
    items: kit.items.map((item) =>
      item.location.startsWith("equipped:") && !slotGroupVisible(item.location.slice("equipped:".length), state)
        ? { ...item, location: "bag" }
        : item,
    ),
  };
}

// The kit items and outfits an import takes: `only`'s, plus the pieces of a
// ticked outfit that goes on, so equipping it never makes unlisted items.
function kitSelection(kit, only) {
  const pick = (list, ids) => (Array.isArray(ids) ? list.filter((entry) => ids.includes(entry.id)) : list);
  const outfits = pick(kit.outfits, only?.outfits);
  const pieces = new Set(
    outfits.filter((outfit) => outfit.equip).flatMap((outfit) => Object.values(outfit.slots).map((raw) => qmNormalizeMatchKey(normalizeOutfitSlotSnapshot(raw).name ?? ""))),
  );
  const picked = new Set(pick(kit.items, only?.items).map((item) => item.id));
  return { ...kit, items: kit.items.filter((item) => picked.has(item.id) || pieces.has(qmNormalizeMatchKey(item.name))), outfits };
}

function normalizeKit(doc) {
  const data = doc?.data ?? {};
  return {
    id: doc.id,
    name: normalizeText(data.name, MAX_KIT_NAME_LENGTH) || "Kit",
    items: (Array.isArray(data.items) ? data.items : []).map((item) => kitItemFrom(item, item?.id)).filter((item) => item.name),
    outfits: oneEquipped((Array.isArray(data.outfits) ? data.outfits : []).map((outfit) => kitOutfitFrom(outfit, outfit?.id))).filter((outfit) => outfit.name),
    links: normalizeKitLinks(data.links),
    revision: doc.revision,
    updatedAt: doc.updatedAt,
  };
}

// The fields an import compares. A kit item's location is where it goes on
// import: the Bag, or worn in a slot.
const KIT_FIELDS = ["description", "quantity", "location"];
const sameItemDetails = (a, b) => KIT_FIELDS.every((field) => a[field] === b[field]);
const outfitPieces = (outfit) =>
  Object.entries(outfit.slots ?? {})
    .map(([slot, raw]) => `${slot}=${qmNormalizeMatchKey(normalizeOutfitSlotSnapshot(raw).name)}`)
    .sort()
    .join("|");

// The preview: what importing `kit` into `state` would do, before anything
// changes. Items match by name (case and spacing ignored, as elsewhere).
// - items: one entry per kit item: "new" (not in the chat), "same" (same
//   details), or "conflict" (`differs` lists description/quantity/location).
// - slots: a kit item worn in a slot another chat item fills.
// - chatOnly: chat items the kit doesn't have (kept unless removed).
// - outfits: "new", "same" (same pieces) or "conflict".
function planKitImport(state, kit) {
  const byKey = new Map();
  for (const item of state.items) {
    const key = qmNormalizeMatchKey(item.name);
    if (!byKey.has(key)) byKey.set(key, item);
  }
  const kitKeys = new Set(kit.items.map((item) => qmNormalizeMatchKey(item.name)));
  const items = kit.items.map((kitItem) => {
    const current = byKey.get(qmNormalizeMatchKey(kitItem.name));
    if (!current) return { kitItemId: kitItem.id, status: "new" };
    if (sameItemDetails(current, kitItem)) return { kitItemId: kitItem.id, status: "same", itemId: current.id };
    const differs = KIT_FIELDS.filter((field) => current[field] !== kitItem[field]);
    return { kitItemId: kitItem.id, status: "conflict", itemId: current.id, differs };
  });
  const slots = [];
  for (const kitItem of kit.items) {
    if (!kitItem.location.startsWith("equipped:")) continue;
    const key = qmNormalizeMatchKey(kitItem.name);
    const occupant = state.items.find((item) => item.location === kitItem.location && qmNormalizeMatchKey(item.name) !== key);
    if (occupant) slots.push({ slot: kitItem.location.slice("equipped:".length), kitItemId: kitItem.id, itemId: occupant.id });
  }
  const chatOnly = state.items.filter((item) => !kitKeys.has(qmNormalizeMatchKey(item.name))).map((item) => item.id);
  const outfits = kit.outfits.map((kitOutfit) => {
    const current = state.outfits.find((outfit) => qmNormalizeMatchKey(outfit.name) === qmNormalizeMatchKey(kitOutfit.name));
    if (!current) return { kitOutfitId: kitOutfit.id, status: "new" };
    const same = outfitPieces(current) === outfitPieces(kitOutfit) && (current.description ?? "") === kitOutfit.description;
    return { kitOutfitId: kitOutfit.id, status: same ? "same" : "conflict", outfitId: current.id };
  });
  return { items, slots, chatOnly, outfits };
}

// "Keep both" gives the kit's copy a name of its own, so the two stay apart.
function distinctName(list, name, max = MAX_ITEM_NAME_LENGTH) {
  const taken = new Set(list.map((entry) => qmNormalizeMatchKey(entry.name)));
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const candidate = `${name.slice(0, max - suffix.length)}${suffix}`;
    if (!taken.has(qmNormalizeMatchKey(candidate))) return candidate;
  }
}

// Applies a kit to `state` (changes it in place) and returns { added, changed,
// removed, unequipped, outfitsAdded, copies }: `copies` lists the kit pictures
// to copy in, which the route does. `choices`:
// - only: { items, outfits } kit ids to import; without it, the whole kit.
// - mode: "merge" (default) or "replace" (the chat's items and outfits go).
// - items / outfits: { [kitId]: "current" | "kit" | "both" } for conflicts;
//   "current" (the default) changes nothing.
// - slots: { [slot]: "current" | "kit" }: where a kit item to equip and a worn
//   chat item meet, "current" (default) keeps what's worn.
// - unequip: chat item ids to move to the Bag.
// - remove / removeOutfits: chat item and outfit ids to delete.
// Kit items set to a slot go on, and a kit outfit set to equip is equipped as
// the dock does it. Quantities are never added together, and applying the
// same kit again with the defaults changes nothing.
function applyKitImport(state, fullKit, choices = {}) {
  const report = { added: 0, changed: 0, removed: 0, unequipped: 0, outfitsAdded: 0, copies: [] };
  const kit = kitSelection(kitForChat(fullKit, state), choices.only);
  const ids = (value) => new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
  if (choices.mode === "replace") {
    report.removed = state.items.length;
    state.items = [];
    state.outfits = [];
  } else {
    const remove = ids(choices.remove);
    const removeOutfits = ids(choices.removeOutfits);
    const before = state.items.length;
    state.items = state.items.filter((item) => !remove.has(item.id));
    state.outfits = state.outfits.filter((outfit) => !removeOutfits.has(outfit.id));
    report.removed = before - state.items.length;
    const unequip = ids(choices.unequip);
    for (const item of state.items) {
      if (unequip.has(item.id) && item.location.startsWith("equipped:")) {
        item.location = "bag";
        report.unequipped += 1;
      }
    }
  }
  const plan = planKitImport(state, kit);
  const itemChoice = (id) => (KIT_CHOICES.has(choices.items?.[id]) ? choices.items[id] : "current");
  // Which chat item each kit item became, for outfits and equipping.
  const became = new Map();
  const toEquip = [];
  const addCopy = (kitItem, name = kitItem.name) => {
    const { imageFile, imageSource, ...fields } = kitItem;
    const item = { ...fields, id: globalThis.crypto.randomUUID(), name, location: "bag" };
    state.items.push(item);
    if (imageFile) report.copies.push({ from: imageFile, item, imageSource });
    report.added += 1;
    return item;
  };
  for (const entry of plan.items) {
    const kitItem = kit.items.find((candidate) => candidate.id === entry.kitItemId);
    if (entry.status === "new") {
      const item = addCopy(kitItem);
      became.set(kitItem.id, item);
      if (kitItem.location.startsWith("equipped:")) toEquip.push([item, kitItem.location, false]);
      continue;
    }
    const current = state.items.find((item) => item.id === entry.itemId);
    became.set(kitItem.id, current);
    if (entry.status === "same") {
      if (kitItem.location.startsWith("equipped:")) toEquip.push([current, kitItem.location, false]);
      continue;
    }
    const choice = itemChoice(kitItem.id);
    if (choice === "both") {
      const copy = addCopy(kitItem, distinctName([...state.items, ...kit.items], kitItem.name));
      became.set(kitItem.id, copy);
      if (kitItem.location.startsWith("equipped:")) toEquip.push([copy, kitItem.location, false]);
      continue;
    }
    if (choice !== "kit") continue;
    current.description = kitItem.description;
    current.quantity = kitItem.quantity;
    if (kitItem.defaultSlot) current.defaultSlot = kitItem.defaultSlot;
    if (kitItem.location.startsWith("equipped:")) toEquip.push([current, kitItem.location, false]);
    else if (current.location.startsWith("equipped:")) current.location = "bag";
    if (kitItem.imageFile) report.copies.push({ from: kitItem.imageFile, item: current, imageSource: kitItem.imageSource });
    report.changed += 1;
  }
  // "Wear the kit's" on a slot clash: what the kit's item became goes on.
  for (const entry of plan.slots) {
    if (choices.slots?.[entry.slot] !== "kit") continue;
    const item = became.get(entry.kitItemId);
    if (item) toEquip.push([item, `equipped:${entry.slot}`, true]);
  }
  const kitPiece = (name) => kit.items.find((item) => qmNormalizeMatchKey(item.name) === qmNormalizeMatchKey(name ?? ""));
  const slotsFor = (kitOutfit) => {
    const slots = {};
    for (const [slot, raw] of Object.entries(kitOutfit.slots)) {
      const snapshot = normalizeOutfitSlotSnapshot(raw);
      const piece = kitPiece(snapshot.name);
      const item =
        (piece && became.get(piece.id)) ??
        state.items.find((candidate) => qmNormalizeMatchKey(candidate.name) === qmNormalizeMatchKey(snapshot.name ?? ""));
      slots[slot] = item ? itemSlotSnapshot(item) : { ...snapshot, itemId: null };
    }
    return slots;
  };
  // The outfit that goes on: only one holding the kit's pieces.
  let outfitToEquip = null;
  for (const entry of plan.outfits) {
    const kitOutfit = kit.outfits.find((candidate) => candidate.id === entry.kitOutfitId);
    const choice = entry.status === "new" ? "new" : KIT_CHOICES.has(choices.outfits?.[kitOutfit.id]) ? choices.outfits[kitOutfit.id] : "current";
    if (entry.status === "same") {
      if (kitOutfit.equip) outfitToEquip = state.outfits.find((outfit) => outfit.id === entry.outfitId) ?? null;
      continue;
    }
    if (choice === "current") continue;
    let outfit;
    if (choice === "kit") {
      outfit = state.outfits.find((candidate) => candidate.id === entry.outfitId);
      outfit.description = kitOutfit.description;
      outfit.slots = slotsFor(kitOutfit);
      report.changed += 1;
    } else {
      const name = choice === "both" ? distinctName([...state.outfits, ...kit.outfits], kitOutfit.name, MAX_OUTFIT_NAME_LENGTH) : kitOutfit.name;
      outfit = { id: globalThis.crypto.randomUUID(), name, description: kitOutfit.description, slots: slotsFor(kitOutfit), portraitFile: null, ...(kitOutfit.hidden && { hidden: true }) };
      state.outfits.push(outfit);
      report.outfitsAdded += 1;
    }
    if (kitOutfit.portraitFile) report.copies.push({ from: kitOutfit.portraitFile, outfit });
    if (kitOutfit.equip) outfitToEquip = outfit;
  }
  // The outfit goes on first, as Equip does; then items set to equip, except
  // into the outfit's own slots.
  if (outfitToEquip) applyOutfitEquip(state, outfitToEquip);
  const outfitSlots = new Set(outfitToEquip ? Object.keys(outfitToEquip.slots ?? {}) : []);
  for (const [item, location, chosen] of toEquip) {
    const slot = location.slice("equipped:".length);
    if (!slotGroupVisible(slot, state) || outfitSlots.has(slot)) continue;
    const occupant = state.items.find((other) => other !== item && other.location === location);
    if (occupant && !chosen && !outfitToEquip && choices.slots?.[slot] !== "kit") continue;
    applyLocation(state.items, item, location);
  }
  const present = new Set(state.items.map((item) => item.id));
  state.pendingHiddenChanges = (state.pendingHiddenChanges ?? []).filter((entry) => present.has(entry.itemId));
  report.outfit = outfitToEquip?.id ?? null;
  return report;
}

// Pairs chat items with the kit items an Add to kit would update: by name,
// in order, a numbered "Name (n)" counting as the nth "Name". Map chat id ->
// kit item. 17-kits.js pairs the same way (qmKitPair).
function pairKitItems(kitItems, chatItems) {
  const base = (name) => qmNormalizeMatchKey(String(name ?? "").replace(/ \(\d+\)$/u, ""));
  const rank = (name) => Number(/ \((\d+)\)$/u.exec(String(name ?? ""))?.[1] ?? 1);
  const queues = new Map();
  for (const kitItem of kitItems) {
    const key = base(kitItem.name);
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(kitItem);
  }
  for (const queue of queues.values()) queue.sort((a, b) => rank(a.name) - rank(b.name));
  const pairs = new Map();
  for (const item of chatItems) {
    const queue = queues.get(base(item.name));
    if (queue?.length) pairs.set(item.id, queue.shift());
  }
  return pairs;
}

// What changes between two inventories, by item and outfit id, for the
// import's confirm list (a dry run) and the undo window. Each line is
// [name, detail].
function kitDiff(before, after, outfitOnId = null) {
  // "worn: <slot id>": the dock shows the slot's label.
  const place = (location) => (location?.startsWith("equipped:") ? `worn: ${location.slice("equipped:".length)}` : "Bag");
  const text = (item) => `${item.name}${item.quantity !== 1 ? ` ×${item.quantity}` : ""}`;
  const beforeItems = new Map(before.items.map((item) => [item.id, item]));
  const afterItems = new Map(after.items.map((item) => [item.id, item]));
  const diff = { added: [], deleted: [], changed: [], equipped: [], unequipped: [], outfitOn: null };
  for (const item of after.items) {
    const old = beforeItems.get(item.id);
    if (!old) {
      diff.added.push([text(item), place(item.location)]);
      continue;
    }
    if (old.description !== item.description || old.quantity !== item.quantity || old.name !== item.name) {
      diff.changed.push([text(old), `becomes ${text(item)}${item.description !== old.description ? `: ${item.description || "no description"}` : ""}`]);
    }
    if (old.location !== item.location) {
      if (item.location.startsWith("equipped:")) diff.equipped.push([text(item), place(item.location)]);
      else diff.unequipped.push([text(item), "to the Bag"]);
    }
  }
  for (const item of before.items) if (!afterItems.has(item.id)) diff.deleted.push([text(item), place(item.location)]);
  const beforeOutfits = new Map(before.outfits.map((outfit) => [outfit.id, outfit]));
  const afterOutfits = new Set(after.outfits.map((outfit) => outfit.id));
  const pieces = (outfit) =>
    Object.values(outfit.slots ?? {})
      .map((raw) => normalizeOutfitSlotSnapshot(raw).name)
      .filter(Boolean)
      .join(", ");
  // Which piece is in which slot, for spotting a slot-only change.
  const layout = (outfit) =>
    Object.entries(outfit.slots ?? {})
      .map(([slot, raw]) => `${slot}=${qmNormalizeMatchKey(normalizeOutfitSlotSnapshot(raw).name ?? "")}`)
      .sort()
      .join("|");
  for (const outfit of after.outfits) {
    const old = beforeOutfits.get(outfit.id);
    if (!old) diff.added.push([`Outfit: ${outfit.name}`, pieces(outfit)]);
    else if (layout(old) !== layout(outfit) || (old.description ?? "") !== (outfit.description ?? "") || old.name !== outfit.name) {
      diff.changed.push([`Outfit: ${old.name}`, `becomes ${old.name !== outfit.name ? `${outfit.name}: ` : ""}${pieces(outfit) || "no items"}`]);
    }
  }
  for (const outfit of before.outfits) if (!afterOutfits.has(outfit.id)) diff.deleted.push([`Outfit: ${outfit.name}`, pieces(outfit)]);
  // The outfit that goes on, as the import (or the undo) puts it on.
  if (outfitOnId) diff.outfitOn = after.outfits.find((outfit) => outfit.id === outfitOnId)?.name ?? null;
  return diff;
}

// Whether an import changed anything the user would see: items and outfits,
// not the bookkeeping Equip adds (`chosen`).
const kitInventoryKey = (state) =>
  JSON.stringify({
    worn: activeOutfit(state)?.id ?? null,
    items: state.items,
    outfits: state.outfits.map((outfit) => ({
      id: outfit.id,
      name: outfit.name,
      description: outfit.description ?? "",
      portraitFile: outfit.portraitFile ?? null,
      hidden: outfit.hidden === true,
      slots: Object.entries(outfit.slots ?? {})
        .map(([slot, raw]) => `${slot}=${normalizeOutfitSlotSnapshot(raw).itemId}`)
        .sort(),
    })),
  });

// Records kits as handled (imported or "Not now") for the chat's played card
// ("persona:<id>" or "character:<id>"). A different card starts a new list.
function markKitHandled(state, playerKey, kitIds) {
  if (!playerKey) return;
  const handled = state.kitOffers?.playerKey === playerKey ? state.kitOffers.handled : [];
  const ids = kitIds.filter((id) => typeof id === "string" && id.startsWith("kit-"));
  state.kitOffers = { playerKey, handled: [...new Set([...handled, ...ids])].slice(-500) };
}

const json = (body, status = 200) => Response.json(body, { status });

// A persona write has its own permanent version history. A sheet conflict
// cannot roll it back, so tell both the dock and API callers what survived.
function outfitConflict(avatarUpdated) {
  const error = avatarUpdated
    ? "Your avatar was updated, but the outfit didn't save. Reload Marinara and check your persona's avatar before trying again."
    : "The sheet changed while saving. Reload Marinara and try again.";
  return json({ error, avatarUpdated }, 409);
}

// A JSON body arrives as JSON text; a request without one reads as {}.
async function readBody(request) {
  const text = await request.text();
  return (text ? JSON.parse(text) : null) ?? {};
}

// The routes `define` adds with route(method, path, handler), for api.registerRoutes.
function collectRoutes(define) {
  const routes = [];
  define((method, path, handler) => routes.push({ method, path, handler }));
  return routes;
}

export async function activate({ api }) {
  const { persistence, resources, logger } = api.runtime;
  const { documents } = persistence;
  const files = await adoptLegacyPictures(api, logger);
  const storage = { files, media: api.media };

  // Settings that also swap the avatar split these two steps around the
  // chat lock. All other sheet changes can run them together.
  // Resolves false when the save didn't land (see saveInventoryState).
  async function persistState(chatId, ownerId, state, loadedDoc) {
    const saved = await saveInventoryState(documents, chatId, ownerId, state, loadedDoc);
    if (saved) await syncAppearanceMacro(persistence, chatId, ownerId);
    return saved;
  }

  // Wires the "quartermaster" agent's post_processing pipeline run to this
  // package's own store — see reconcileTrackerOutput's own comment. Keyed
  // "agent-runtime:<packageId>" per the capability-agent-runtime contract;
  // requires the "agent-runtime" permission in the manifest.
  //
  // prepareContext hands the owner's CURRENT persisted items back into the
  // agent's own prompt (via <agent_runtime_context>, referenced in the
  // prompt template) — sourced from our own canonical store rather than
  // depending on the engine's generic committed-tracker-state carryback,
  // which isn't confirmed to apply to third-party packages.

  // The Engine returns this exact object to finalizeResult. Keep IDs out of
  // the serialized prompt and let abandoned preparations be collected.
  const shownToTracker = new WeakMap();

  const releaseAgentRuntime = api.registerService(`agent-runtime:${PACKAGE_ID}`, {
    async prepareContext({ context }) {
      if (context.chatMode !== "roleplay") return null;
      const state = await loadInventoryState(documents, context.chatId, QM_TRACKER_OWNER_ID);
      const items = agentVisibleItems(state);
      const outfits = agentVisibleOutfits(state);
      const prepared = {
        inventory: formatAgentRuntimeContext(items, outfits.map((outfit) => outfit.name)),
      };
      shownToTracker.set(prepared, {
        chatId: context.chatId,
        itemIds: items.map((item) => item.id),
        outfitIds: outfits.map((outfit) => outfit.id),
      });
      return prepared;
    },
    async finalizeResult({ context, preparedContext, result }) {
      if (context.chatMode === "roleplay" && result?.success && result.data && typeof result.data === "object") {
        try {
          await reconcileTrackerOutput(
            documents,
            persistState,
            context.chatId,
            QM_TRACKER_OWNER_ID,
            result.data,
            logger,
            (state, outfit) => syncRealAvatarForOutfit(persistence, resources, storage, context.chatId, state, outfit),
            shownToTracker.get(preparedContext),
          );
        } catch (error) {
          // A bad or malformed turn must never break generation — the next
          // turn's full-snapshot output self-corrects, same as every other
          // tracker in this ecosystem tolerates an occasional bad response.
          // Still logged (not just swallowed) so a turn that fails EVERY
          // time — as opposed to an occasional bad model response — is
          // actually visible instead of looking identical to silent success.
          logger.warn(
            "[quartermaster] reconcileTrackerOutput failed for chat %s: %s",
            context.chatId,
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      return result;
    },
  });

  // The curated narrator feed — separate from, and narrower
  // than, agent-runtime's prepareContext above: that one feeds the TRACKER
  // AGENT its own prior state so it can decide what changed; this feeds the
  // NARRATOR a short, location-aware summary so prose stays consistent with
  // what's actually equipped/carried. Gated on the agent being currently
  // enabled for the chat (isQuartermasterAgentActive) — disabling the agent
  // now stops this feed the same turn, matching every built-in tracker's own
  // behavior, rather than continuing to report whatever was last written.
  // provides.inventory:true hands us the built-in [inventory:] block/command
  // instead of running both side by side.
  const releasePromptContext = api.registerPromptContext(async ({ chatId, mode, chatMeta }) => {
    if (mode !== "roleplay" || !chatId || !isQuartermasterAgentActive(chatMeta)) return null;
    try {
      const state = await loadInventoryState(documents, chatId, QM_TRACKER_OWNER_ID);
      const items = state.items.filter(visibleToModel);
      // Skip the persona lookup entirely when there's nothing to report yet —
      // this runs on every generation, not just once.
      if (items.length === 0) return null;
      const personaName = await resolvePersonaName(persistence, resources, chatId);
      const text = inventorySummaryText(personaName, items);
      if (!text) return null;
      return { text, provides: { inventory: true } };
    } catch {
      return null;
    }
  });

  const releaseRoutes = await api.registerRoutes(
    collectRoutes((route) => {
      // Bundled, not per-chat — no chatId/ownerId in the path. NOT cached
      // aggressively, despite that: this route's URL is just the slot name
      // ("/inventory/slot-icon/head"), which never changes across package
      // versions, unlike the outfit-portrait route below (whose filename
      // gets a fresh random suffix on every replace, making long caching
      // actually safe there). An immutable/year-long Cache-Control here
      // would tell the browser to keep serving pre-update bytes forever once
      // cached once. Confirmed live as TWO stacked stale-cache bugs, not
      // one: clearing the browser's own site data still kept showing old
      // icons, because loadSlotIconBuffer also cached the file contents in
      // memory for the Engine process's own lifetime (see that function's
      // own comment) — a real icon-content swap needed both layers cleared,
      // browser cache and a server restart, to actually show up. Same short
      // cache window the item-image route uses.
      route("GET", "/inventory/slot-icon/:slot", async (request, { params }) => {
        const { slot } = params;
        const buffer = await loadSlotIconBuffer(slot);
        if (!buffer) return json({ error: "No icon for slot" }, 404);
        return new Response(buffer, { headers: { "Cache-Control": "public, max-age=300", "Content-Type": "image/webp" } });
      });

      route("GET", "/inventory/:chatId/:ownerId", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const personaAvatarUrl = await resolvePersonaAvatarUrl(persistence, resources, chatId);
        const playerIsCharacter = chatPlayer(await persistence.getChat(chatId))?.library === "character";
        return json({ ...state, equipSlots: EQUIP_SLOTS, personaAvatarUrl, playerIsCharacter });
      });

      route("POST", "/inventory/:chatId/:ownerId/items", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const name = normalizeText(body.name, MAX_ITEM_NAME_LENGTH);
        if (!name) return json({ error: "Item name is required" }, 400);

        const defaultSlot = body.defaultSlot === undefined ? null : normalizeDefaultSlot(body.defaultSlot);
        if (defaultSlot === undefined) return json({ error: "Invalid defaultSlot" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const location = body.location === undefined ? "bag" : normalizeLocation(body.location, state);
        if (location === null) return json({ error: "Invalid location" }, 400);

        const item = {
          id: globalThis.crypto.randomUUID(),
          name,
          description: normalizeText(body.description, MAX_ITEM_DESCRIPTION_LENGTH),
          quantity: normalizeQuantity(body.quantity),
          location: "bag",
          defaultSlot,
          favorite: false,
        };
        applyLocation(state.items, item, location);
        state.items.push(item);
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      route("PATCH", "/inventory/:chatId/:ownerId/items/:itemId", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const body = await readBody(request);
        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);
        // Only the server sets a saved image (upload, rename); the client can
        // only clear it ("Unlink"), which goes back to name matching.
        if (body.imageFile !== undefined && body.imageFile !== null) {
          return json({ error: "imageFile can only be cleared" }, 400);
        }

        if (body.name !== undefined) {
          const name = normalizeText(body.name, MAX_ITEM_NAME_LENGTH);
          if (!name) return json({ error: "Item name is required" }, 400);
          // An image from before 0.1.32 has no saved filename: save the one
          // this item shows now, so the rename doesn't lose it. Image-pack
          // matches (in a subfolder) aren't saved, so renaming onto another
          // pack image's name still switches to it.
          if (!itemImageFields(item).imageFile && qmNormalizeMatchKey(name) !== qmNormalizeMatchKey(item.name)) {
            const shown = await resolveItemImage(files, item).catch(() => null);
            if (shown?.path && !shown.pack) setItemImageFields(item, { imageFile: shown.file, imageSource: "uploaded" });
          }
          item.name = name;
          // Outfit slots carry their own name/description snapshot, not a
          // live reference (see applyOutfitEquip's own comment) — a rename
          // has to be pushed into every saved outfit's copy too, or a
          // renamed item shows its old name the next time that outfit's
          // equipped, and (worse) would fail to name-match itself on a
          // future recreate, minting a duplicate under the old name.
          for (const outfit of state.outfits) {
            for (const snapshot of Object.values(outfit.slots ?? {})) {
              if (snapshot && typeof snapshot === "object" && snapshot.itemId === item.id) snapshot.name = name;
            }
          }
        }
        if (body.imageFile === null) setItemImageFields(item, {});
        if (body.name !== undefined || body.imageFile === null) syncOutfitSnapshotImages(state, item);
        if (body.description !== undefined) item.description = normalizeText(body.description, MAX_ITEM_DESCRIPTION_LENGTH);
        if (body.quantity !== undefined) item.quantity = normalizeQuantity(body.quantity);
        if (body.location !== undefined) {
          const location = normalizeLocation(body.location, state);
          if (location === null) return json({ error: "Invalid location" }, 400);
          applyLocation(state.items, item, location);
        }
        if (body.defaultSlot !== undefined) {
          const defaultSlot = normalizeDefaultSlot(body.defaultSlot);
          if (defaultSlot === undefined) return json({ error: "Invalid defaultSlot" }, 400);
          item.defaultSlot = defaultSlot;
        }
        if (body.favorite !== undefined) item.favorite = Boolean(body.favorite);
        if (body.descriptionLocked !== undefined) {
          if (typeof body.descriptionLocked !== "boolean") {
            return json({ error: "Invalid descriptionLocked" }, 400);
          }
          item.descriptionLocked = body.descriptionLocked;
        }
        if (body.hidden !== undefined) {
          if (typeof body.hidden !== "boolean") return json({ error: "Invalid hidden" }, 400);
          // Hiding a worn item takes it off. Equipping a hidden one (a location
          // change above, without hiding it in the same request) is allowed:
          // it's shown while worn -- see visibleToModel.
          if (body.hidden && item.hidden !== true && isEquipped(item)) item.location = "bag";
          item.hidden = body.hidden;
        }

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      route("POST", "/inventory/:chatId/:ownerId/unequip-all", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        for (const item of state.items) {
          if (item.location.startsWith("equipped:")) item.location = "bag";
        }
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, null);
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      // Reverts items+outfits to the snapshot captured just before the LAST
      // tracker-agent turn (reconcileTrackerOutput's own previousSnapshot
      // write) — the "Restore Inventory" safety net in Settings, for when a
      // bad agent response wipes or badly mangles the inventory and there's
      // nothing to re-import. Single-level: restoring consumes the snapshot
      // (set to null) rather than leaving it in place, so clicking it twice
      // can't ping-pong between the same two states.
      route("POST", "/inventory/:chatId/:ownerId/restore", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        if (!state.previousSnapshot) return json({ error: "Nothing to restore" }, 409);

        state.items = state.previousSnapshot.items;
        state.outfits = state.previousSnapshot.outfits;
        state.previousSnapshot = null;

        const active = activeOutfit(state);
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, active ?? null);

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits, previousSnapshot: state.previousSnapshot });
      });

      // Per-item undo, additive to the whole-inventory /restore above — for
      // "one specific thing from the last turn is wrong," not "everything's
      // a mess." Matches strictly by id against lastTrackerChange's own
      // self-contained before/after values (never falls back to name, so a
      // stale entry can never land on an unrelated item that happens to
      // reuse a name later) and refuses rather than overwrites if the item
      // has moved on since — something else (a manual edit, a later turn)
      // changed it again after this record was made. See
      // reconcileTrackerOutput's own comment on why lastTrackerChange is a
      // fresh diff every turn, not a rolling history.
      route("POST", "/inventory/:chatId/:ownerId/revert-item", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const itemId = typeof body.itemId === "string" ? body.itemId : "";
        if (!itemId) return json({ error: "itemId is required" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const change = state.lastTrackerChange;
        if (!change) return json({ error: "Nothing to revert" }, 409);

        const fieldsMatch = (item, fields) =>
          item.description === fields.description && item.quantity === fields.quantity && item.location === fields.location;

        const addedIndex = change.addedItems.findIndex((entry) => entry.id === itemId);
        const updatedIndex = change.updatedItems.findIndex((entry) => entry.id === itemId);
        const removedIndex = change.removedItems.findIndex((entry) => entry.id === itemId);

        if (addedIndex !== -1) {
          // "Before" an add is "didn't exist" — reverting just removes it,
          // but only while it's still exactly what the turn created.
          const item = state.items.find((candidate) => candidate.id === itemId);
          if (!item) return json({ error: "Item no longer exists" }, 409);
          state.items = state.items.filter((candidate) => candidate.id !== itemId);
          change.addedItems.splice(addedIndex, 1);
        } else if (updatedIndex !== -1) {
          const entry = change.updatedItems[updatedIndex];
          const item = state.items.find((candidate) => candidate.id === itemId);
          if (!item) return json({ error: "Item no longer exists" }, 409);
          if (!fieldsMatch(item, entry.after)) {
            return json({ error: "This item has changed since -- can't safely revert" }, 409);
          }
          item.description = entry.before.description;
          item.quantity = entry.before.quantity;
          const location = normalizeLocation(entry.before.location, state);
          if (location !== null) applyLocation(state.items, item, location);
          change.updatedItems.splice(updatedIndex, 1);
        } else if (removedIndex !== -1) {
          const entry = change.removedItems[removedIndex];
          if (state.items.some((candidate) => candidate.id === itemId)) {
            return json({ error: "Item already exists again -- can't safely revert" }, 409);
          }
          // Fresh id, not the dead one — nothing else references an item's
          // id across a deletion (outfits keep their own name/description
          // slot snapshot, not a live item reference), so there's no reason
          // to reclaim it. Entries from 0.1.29 on carry the whole item, so the
          // rebuilt one keeps its default slot, hidden state and lock.
          const saved = entry.item && typeof entry.item === "object" ? entry.item : {};
          const item = {
            id: globalThis.crypto.randomUUID(),
            name: entry.name,
            description: entry.before.description,
            quantity: entry.before.quantity,
            location: "bag",
            defaultSlot: normalizeDefaultSlot(saved.defaultSlot) ?? null,
            favorite: saved.favorite === true,
            hidden: saved.hidden === true,
            descriptionLocked: saved.descriptionLocked === true,
            ...itemImageFields(saved),
          };
          const location = normalizeLocation(entry.before.location, state);
          if (location !== null) applyLocation(state.items, item, location);
          state.items.push(item);
          change.removedItems.splice(removedIndex, 1);
        } else {
          return json({ error: "Nothing to revert for this item" }, 404);
        }

        state.lastTrackerChange = change;
        const active = activeOutfit(state);
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, active ?? null);

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits, lastTrackerChange: state.lastTrackerChange });
      });

      route("DELETE", "/inventory/:chatId/:ownerId/items/:itemId", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const nextItems = state.items.filter((candidate) => candidate.id !== itemId);
        if (nextItems.length === state.items.length) return json({ error: "Item not found" }, 404);
        state.items = nextItems;

        // Saved outfits keep their own name/description snapshot per slot
        // now (not just the id), so a deleted item's slot is NOT pruned —
        // re-equipping that outfit later recreates it fresh. See
        // applyOutfitEquip's own comment for why this is deliberate.
        state.pendingHiddenChanges = state.pendingHiddenChanges.filter((entry) => entry.itemId !== itemId);

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits, pendingHiddenChanges: state.pendingHiddenChanges });
      });

      // Settles one pending agent change to a hidden item (see
      // queuePendingHiddenChange). Body: { decision: "accept" | "keep", show,
      // override }. "accept" applies the agent's change -- even to a locked
      // description, since the user is choosing it; "keep" just drops it.
      // `show` unhides the item either way. If the item changed since the
      // agent's change was made, "accept" answers 409 with { stale, before,
      // current, after } so the user can compare, and applies only with
      // `override` -- then just the fields the agent changed, on top of the
      // item as it is now. A deleted item can only be kept (dropped). An
      // accepted change joins lastTrackerChange so it can be reverted.
      route("POST", "/inventory/:chatId/:ownerId/pending/:pendingId/resolve", async (request, { params }) => {
        const { chatId, ownerId, pendingId } = params;
        const body = await readBody(request);
        if (body.decision !== "accept" && body.decision !== "keep") {
          return json({ error: "Invalid decision" }, 400);
        }
        const state = await loadInventoryState(documents, chatId, ownerId);
        const entry = state.pendingHiddenChanges.find((candidate) => candidate.id === pendingId);
        if (!entry) return json({ error: "Nothing pending" }, 404);
        const item = state.items.find((candidate) => candidate.id === entry.itemId);

        if (body.decision === "accept") {
          if (!item) return json({ error: "This item no longer exists", gone: true }, 409);
          const now = pendingFieldsOf(item);
          if (body.override !== true && Object.keys(now).some((key) => now[key] !== entry.before[key])) {
            return json(
              {
                error: "This item has changed since the agent's change",
                stale: true,
                before: entry.before,
                current: now,
                after: entry.after,
              },
              409,
            );
          }
          const change = (state.lastTrackerChange ??= {
            appliedAt: new Date().toISOString(),
            reasoning: "",
            addedItems: [],
            updatedItems: [],
            removedItems: [],
            equippedOutfitName: null,
            hiddenOutcomes: [],
          });
          const fieldsOf = ({ description, quantity, location }) => ({ description, quantity, location });
          if (entry.remove) {
            state.items = state.items.filter((candidate) => candidate.id !== item.id);
            change.removedItems.push({ id: item.id, name: item.name, before: fieldsOf(item), item: { ...item } });
          } else {
            const before = fieldsOf(item);
            const agentChanged = (key) => entry.after[key] !== entry.before[key];
            if (agentChanged("description")) {
              item.description = normalizeText(entry.after.description, MAX_ITEM_DESCRIPTION_LENGTH);
            }
            if (agentChanged("quantity")) item.quantity = normalizeQuantity(entry.after.quantity);
            if (agentChanged("location")) {
              const location = normalizeLocation(entry.after.location, state);
              if (location !== null) applyLocation(state.items, item, location);
            }
            change.updatedItems = change.updatedItems.filter((candidate) => candidate.id !== item.id);
            change.updatedItems.push({ id: item.id, name: item.name, before, after: fieldsOf(item) });
          }
        }
        if (item && body.show === true && state.items.includes(item)) item.hidden = false;
        state.pendingHiddenChanges = state.pendingHiddenChanges.filter((candidate) => candidate.id !== pendingId);

        const active = activeOutfit(state);
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, active ?? null);
        await persistState(chatId, ownerId, state);
        return json({
          items: state.items,
          outfits: state.outfits,
          pendingHiddenChanges: state.pendingHiddenChanges,
          lastTrackerChange: state.lastTrackerChange,
        });
      });

      // Marks pending changes as already shown to the user, so the popup only
      // opens for new ones; the rest wait in the dock. Body: { ids }.
      route("POST", "/inventory/:chatId/:ownerId/pending/seen", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const ids = Array.isArray(body.ids) ? new Set(body.ids) : new Set();
        const state = await loadInventoryState(documents, chatId, ownerId);
        for (const entry of state.pendingHiddenChanges) {
          if (ids.has(entry.id)) entry.seen = true;
        }
        await persistState(chatId, ownerId, state);
        return json({ pendingHiddenChanges: state.pendingHiddenChanges });
      });

      // Serves an item's image: its saved file, else its name match (see
      // resolveItemImage). 404 only when there really is no image; the client
      // remembers that for the session. A disk error is a 500, which the
      // client retries.
      route("GET", "/inventory/:chatId/:ownerId/items/:itemId/image", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);

        try {
          const shown = await resolveItemImage(files, item);
          if (!shown.path) return json({ error: "No matching image" }, 404);
          const ext = shown.file.slice(shown.file.lastIndexOf(".") + 1).toLowerCase();
          // The client keeps its own cache (QM.setImageSrc); a rename can change
          // which file this same URL serves, so the browser mustn't keep one.
          // A file gone since resolveItemImage answers 404.
          return await files.serve(shown.path, request, {
            contentType: ITEM_IMAGE_EXT_TO_CONTENT_TYPE[ext] ?? "application/octet-stream",
            cacheControl: "no-store",
          });
        } catch (error) {
          logger?.warn("[quartermaster] could not read an item image: %s", error instanceof Error ? error.message : String(error));
          return json({ error: "Couldn't read the image" }, 500);
        }
      });

      // What the item editor's "Image file" line and a bag card's [i] show:
      // { file, source: "uploaded" | "generated" | "name" | null, savedFile,
      // savedMissing, deletable }. Image-pack files aren't deletable here.
      route("GET", "/inventory/:chatId/:ownerId/items/:itemId/image/info", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);
        let shown;
        try {
          shown = await resolveItemImage(files, item);
        } catch {
          return json({ error: "Couldn't read the image folder" }, 500);
        }
        return json({
          file: shown.file,
          source: shown.source,
          savedFile: itemImageFields(item).imageFile ?? null,
          savedMissing: shown.savedMissing,
          deletable: Boolean(shown.path) && !shown.pack,
        });
      });

      // Saves an uploaded or generated image (body.source) for this item,
      // straight into items/ (never a subfolder: those are
      // hand-placed image packs, never touched by upload or delete), under a new
      // name that never overwrites another file (writeNewItemImage), and saves
      // that filename on the item so it keeps the image if renamed.
      // ponytail: a replaced image's old file stays on disk, since another
      // chat's item may still have it saved; × in the editor deletes on purpose.
      route("POST", "/inventory/:chatId/:ownerId/items/:itemId/image", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const body = await readBody(request);
        const decoded = decodePortraitDataUrl(body.imageDataUrl);
        if (!decoded) return json({ error: "Invalid or oversized image" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);

        const filename = await writeNewItemImage(files, itemImageStem(item.name), decoded.ext, decoded.buffer);
        setItemImageFields(item, { imageFile: filename, imageSource: body.source === "generated" ? "generated" : "uploaded" });
        syncOutfitSnapshotImages(state, item);
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      // Cheap: fills the saved (or default) item-image prompt template with
      // this item's own name/description -- no LLM/image-gen cost, so safe
      // to call every time "Generate" is opened. Shares buildItemImagePrompt
      // with /generate below so the review textarea always starts from
      // exactly what would be sent.
      route("POST", "/inventory/:chatId/:ownerId/items/:itemId/image/prompt-preview", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);
        return json({ prompt: buildItemImagePrompt(state.itemImagePromptTemplate, item) });
      });

      // The paid call. Body: { prompt } -- the review-step text (possibly
      // edited). Returns { imageDataUrl }, UNSAVED -- mirrors Build
      // Wardrobe's generate/confirm split: the client hands this data URL
      // to the ALREADY-EXISTING POST .../items/:itemId/image route above to
      // actually persist it, exactly like an upload would. This route never
      // writes to storage.
      route("POST", "/inventory/:chatId/:ownerId/items/:itemId/image/generate", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const body = await readBody(request);
        const prompt = normalizeText(body.prompt, MAX_REVIEW_PROMPT_LENGTH);
        if (!prompt) return json({ error: "A prompt is required" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);

        let connection;
        try {
          connection = await resolveImageConnection(state.imageConnectionId);
        } catch (error) {
          logger?.warn(
            "[quartermaster] could not reach the Engine's own connections list: %s",
            error instanceof Error ? error.message : String(error),
          );
          return json({ error: "engine-unreachable" }, 502);
        }
        if (!connection) return json({ error: "no-image-connection" }, 400);

        try {
          const imageDataUrl = await generateImageViaEngine({
            connectionId: connection.id,
            name: item.name,
            prompt,
            width: ITEM_IMAGE_GEN_WIDTH,
            height: ITEM_IMAGE_GEN_HEIGHT,
            logger,
          });
          return json({ imageDataUrl });
        } catch (error) {
          logger?.warn(
            "[quartermaster] item image generation failed: %s",
            error instanceof Error ? error.message : String(error),
          );
          return json({ error: "generation-failed", detail: normalizeText(error?.detail, 300) }, 502);
        }
      });

      // Deletes the image file this item shows (its saved file, else a
      // top-level name match) and clears its saved filename. The file is shared:
      // every item using it, in any chat, loses the image, which the editor's
      // × window says before calling this. Image-pack files (in a subfolder)
      // are never deleted. Another name match may show afterward.
      route("DELETE", "/inventory/:chatId/:ownerId/items/:itemId/image", async (request, { params }) => {
        const { chatId, ownerId, itemId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const item = state.items.find((candidate) => candidate.id === itemId);
        if (!item) return json({ error: "Item not found" }, 404);

        let shown;
        try {
          shown = await resolveItemImage(files, item);
        } catch {
          return json({ error: "Couldn't read the image folder" }, 500);
        }
        if (shown.pack) return json({ error: "Image pack files can't be deleted here" }, 400);
        if (shown.path) await removeStoredFile(files, shown.path);
        setItemImageFields(item, {});
        syncOutfitSnapshotImages(state, item);
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      route("POST", "/inventory/:chatId/:ownerId/outfits", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const name = normalizeText(body.name, MAX_OUTFIT_NAME_LENGTH);
        if (!name) return json({ error: "Outfit name is required" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = {
          id: globalThis.crypto.randomUUID(),
          name,
          description: normalizeText(body.description, MAX_OUTFIT_DESCRIPTION_LENGTH),
          slots: currentEquippedSlots(state.items),
          portraitFile: null,
        };
        state.outfits.push(outfit);
        chooseOutfit(state, outfit); // saved from what is worn, so it is the one worn
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, activeOutfit(state));
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      route("PATCH", "/inventory/:chatId/:ownerId/outfits/:outfitId", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const body = await readBody(request);
        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        if (body.name !== undefined) {
          const name = normalizeText(body.name, MAX_OUTFIT_NAME_LENGTH);
          if (!name) return json({ error: "Outfit name is required" }, 400);
          outfit.name = name;
        }
        if (body.description !== undefined) {
          outfit.description = normalizeText(body.description, MAX_OUTFIT_DESCRIPTION_LENGTH);
        }
        // "Update" in the extension's sense — resave the currently-equipped
        // items into this outfit without changing its name/description.
        if (body.resnapshot === true) {
          outfit.slots = currentEquippedSlots(state.items);
          chooseOutfit(state, outfit);
          await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, activeOutfit(state));
        }
        // A hidden outfit is never offered to the agent (agentVisibleOutfits)
        // or used by the outfit appearance feeds; the user can still equip it.
        if (body.hidden !== undefined) {
          if (typeof body.hidden !== "boolean") return json({ error: "Invalid hidden" }, 400);
          outfit.hidden = body.hidden;
        }

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      // Build Wardrobe: a one-shot, user-triggered LLM call (not the
      // recurring post_processing tracker agent) that proposes new items +
      // outfits from a free-text style direction. This route never writes
      // to storage -- it only returns the parsed proposal for the client to
      // preview; /wardrobe/confirm below is the separate step that actually
      // persists, mirroring hierarchical-maps' own generate-then-save split
      // for its "World Maps" AI builder.
      route("POST", "/inventory/:chatId/:ownerId/wardrobe/generate", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const direction = normalizeText(body.direction, Infinity);
        if (!direction) return json({ error: "A style direction is required" }, 400);
        const includePersonaContext = body.includePersonaContext !== false;
        // The host's Debug Mode toggle only rides along on the normal
        // per-turn chat-generation request -- a plain custom route like this
        // one has no other way to see it, so the client forwards its own
        // live copy (QM.state.debugMode, synced from capabilityProps). Still
        // OR'd with isDebugAgentsEnabled() (the server-env override) so a
        // forced-on env var keeps working regardless of what the client
        // sends, same fallback chain hierarchical-maps uses for its own
        // on-demand generation routes.
        const debugMode = body.debugMode === true || (api.runtime.isDebugAgentsEnabled?.() ?? false);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const personaContext = includePersonaContext
          ? await resolvePersonaWardrobeContext(persistence, resources, chatId)
          : null;
        const chat = await persistence.getChat(chatId);
        // The tracker agent's own configured connection (editable in the
        // Agents menu) takes priority, so switching it there also moves
        // wardrobe generation -- falls back to the chat's default connection
        // only when the agent has none set.
        const agentConfig = await api.runtime.getAgentConfig();

        const result = await generateWardrobeProposal({
          runtime: api.runtime,
          logger,
          debugMode,
          agentConnectionId: agentConfig?.connectionId ?? null,
          chatConnectionId: chat?.connectionId ?? null,
          direction,
          personaContext,
          // Wearable only (a real defaultSlot) -- a phone/wallet/book with no
          // equip slot must never be offered as outfit material in the first
          // place, not just discouraged by the prompt's own rules. Hidden
          // items only when the user lets Build Wardrobe use them.
          existingItems: state.items
            .filter((item) => item.defaultSlot && (state.wardrobeUsesHidden || visibleToModel(item)))
            .map((item) => ({ name: item.name, description: item.description, defaultSlot: item.defaultSlot })),
        });
        if (!result.ok) return json({ error: result.error }, 502);
        // Hidden items the proposal would use, for the client's confirm window.
        return json({ proposal: result.proposal, hiddenMatches: wardrobeHiddenMatches(state, result.proposal) });
      });

      // The confirm step for Build Wardrobe. The client echoes back exactly
      // what /generate returned (unedited -- no per-item editing yet);
      // this re-validates it server-side via the same parseWardrobeProposal
      // used on the raw LLM text, rather than trusting the client's copy.
      route("POST", "/inventory/:chatId/:ownerId/wardrobe/confirm", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const proposal = parseWardrobeProposal(JSON.stringify(body.proposal ?? {}), (value) => JSON.parse(value), logger);
        if (!proposal) return json({ error: "Invalid wardrobe proposal" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        // Choices only count for hidden items this proposal actually uses, as
        // they are NOW -- recomputed here, not trusted from the client.
        // Body: { proposal, hiddenChoices: { [itemId]: { action, show } } }.
        const rawChoices = body.hiddenChoices && typeof body.hiddenChoices === "object" ? body.hiddenChoices : {};
        const hiddenChoices = {};
        for (const match of wardrobeHiddenMatches(state, proposal)) {
          const choice = rawChoices[match.itemId];
          if (choice && typeof choice === "object") {
            hiddenChoices[match.itemId] = { action: choice.action, show: choice.show === true };
          }
        }
        const summary = applyGeneratedWardrobe(state, proposal, hiddenChoices);
        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits, summary });
      });

      route("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        // Equipping an outfit replaces the whole equipped set in one step —
        // everything currently worn comes off first, then the outfit's items
        // go on, recreating anything that's gone missing since it was saved.
        // See applyOutfitEquip's own comment.
        applyOutfitEquip(state, outfit);
        await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, outfit);

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      route("DELETE", "/inventory/:chatId/:ownerId/outfits/:outfitId", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);
        const wasActive = activeOutfit(state) === outfit;
        state.outfits = state.outfits.filter((candidate) => candidate.id !== outfitId);

        // Another saved outfit may still match what is worn; the avatar follows the dock's choice.
        const avatarUpdated =
          wasActive && (await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, activeOutfit(state)));

        // The portrait file goes only once the outfit is gone from the saved sheet.
        if (!(await persistState(chatId, ownerId, state, doc))) return outfitConflict(avatarUpdated);
        if (outfit.portraitFile) await removeStoredFile(files, portraitPath(chatId, outfit.portraitFile));
        return json({ items: state.items, outfits: state.outfits });
      });

      // Upload/replace an outfit's portrait. Body: { imageDataUrl }, a
      // data:image/(png|jpeg|webp);base64,... string — resizing/compressing
      // is the client's job (QM.state), this route only validates and
      // decodes. The old file (if replacing) is removed after the new one is
      // written successfully, never before — a failed write must never leave
      // the outfit pointing at a file that no longer exists. If this outfit
      // is the currently-equipped one and the real-avatar toggle is on, the
      // new portrait also becomes the persona's real avatar immediately.
      route("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const body = await readBody(request);
        const decoded = decodePortraitDataUrl(body.imageDataUrl);
        if (!decoded) return json({ error: "Invalid or oversized portrait image" }, 400);

        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        const filename = `${outfitId}-${globalThis.crypto.randomUUID().slice(0, 8)}.${decoded.ext}`;
        await files.write(portraitPath(chatId, filename), decoded.buffer);
        const previousFile = outfit.portraitFile;
        outfit.portraitFile = filename;

        const avatarUpdated =
          activeOutfit(state) === outfit && (await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, outfit));

        // The old file goes only once the outfit is saved pointing at the new one.
        if (!(await persistState(chatId, ownerId, state, doc))) {
          await removeStoredFile(files, portraitPath(chatId, filename));
          return outfitConflict(avatarUpdated);
        }
        if (previousFile) await removeStoredFile(files, portraitPath(chatId, previousFile));
        return json({ items: state.items, outfits: state.outfits });
      });

      // Cheap: fills the saved (or default) outfit-portrait prompt template
      // from the persona's name + its OWN Appearance field only (never
      // description/personality/backstory, no fallback between them -- see
      // buildOutfitPortraitPrompt's own comment) plus this SPECIFIC outfit's
      // own saved description (falling back to its own saved item names,
      // never live equip state -- see outfitVisualDescriptionText).
      route("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait/prompt-preview", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        const personaData = await resolveChatPersonaData(persistence, resources, chatId);
        const personaName = (personaData && typeof personaData.name === "string" && personaData.name.trim()) || "the character";
        const rawPersonaAppearance =
          typeof personaData?.appearance === "string"
            ? personaData.appearance.trim()
            : typeof personaData?.extensions?.appearance === "string"
              ? personaData.extensions.appearance.trim()
              : "";
        const personaAppearance = stripAppearanceMacroToken(rawPersonaAppearance, ownerId);

        return json({
          prompt: buildOutfitPortraitPrompt(state.outfitPortraitPromptTemplate, {
            personaName,
            personaAppearance,
            equippedItemsText: outfitPortraitItemsText(outfit, state.appearanceFeedMode),
          }),
        });
      });

      // The paid call, same shape as the item one above -- body: { prompt },
      // returns { imageDataUrl } UNSAVED. The client hands this to the
      // ALREADY-EXISTING POST .../outfits/:outfitId/portrait route above to
      // actually persist it.
      route("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait/generate", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const body = await readBody(request);
        const prompt = normalizeText(body.prompt, MAX_REVIEW_PROMPT_LENGTH);
        if (!prompt) return json({ error: "A prompt is required" }, 400);

        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        let connection;
        try {
          connection = await resolveImageConnection(state.imageConnectionId);
        } catch (error) {
          logger?.warn(
            "[quartermaster] could not reach the Engine's own connections list: %s",
            error instanceof Error ? error.message : String(error),
          );
          return json({ error: "engine-unreachable" }, 502);
        }
        if (!connection) return json({ error: "no-image-connection" }, 400);

        try {
          const imageDataUrl = await generateImageViaEngine({
            connectionId: connection.id,
            name: outfit.name,
            prompt,
            width: OUTFIT_PORTRAIT_GEN_WIDTH,
            height: OUTFIT_PORTRAIT_GEN_HEIGHT,
            logger,
          });
          return json({ imageDataUrl });
        } catch (error) {
          logger?.warn(
            "[quartermaster] outfit portrait generation failed: %s",
            error instanceof Error ? error.message : String(error),
          );
          return json({ error: "generation-failed", detail: normalizeText(error?.detail, 300) }, 502);
        }
      });

      route("DELETE", "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit) return json({ error: "Outfit not found" }, 404);

        if (outfit.portraitFile) {
          await removeStoredFile(files, portraitPath(chatId, outfit.portraitFile));
          outfit.portraitFile = null;
        }

        if (activeOutfit(state) === outfit) {
          await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, outfit);
        }

        await persistState(chatId, ownerId, state);
        return json({ items: state.items, outfits: state.outfits });
      });

      // Serves the raw image bytes for an outfit's portrait — the dock's
      // <img src> points directly here, never at a file path. The
      // filename always changes on replace (see decodePortraitDataUrl's own
      // comment above), so this can be cached aggressively: the URL itself
      // only ever refers to one immutable set of bytes.
      route("GET", "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait", async (request, { params }) => {
        const { chatId, ownerId, outfitId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        const outfit = state.outfits.find((candidate) => candidate.id === outfitId);
        if (!outfit || !outfit.portraitFile) return json({ error: "No portrait set" }, 404);

        const ext = outfit.portraitFile.slice(outfit.portraitFile.lastIndexOf(".") + 1);
        try {
          return await files.serve(portraitPath(chatId, outfit.portraitFile), request, {
            contentType: PORTRAIT_EXT_TO_CONTENT_TYPE[ext] ?? "application/octet-stream",
            cacheControl: "public, max-age=31536000, immutable",
          });
        } catch {
          return json({ error: "Portrait file missing" }, 404);
        }
      });

      // Portable export/import (to carry a character sheet between chats
      // without needing the tracker agent enabled at the destination — the
      // original extension's own export/import, ported). Item/outfit ids are
      // reissued on import rather than kept as-is: importing the same file
      // twice, or into a chat that already has data with colliding ids,
      // should never silently merge two unrelated items that happen to share
      // an id. Outfit slot references are remapped through the old->new id
      // map so an imported outfit still points at ITS OWN freshly-issued
      // items instead of falling back to applyOutfitEquip's by-name
      // recreation (which would work, but would leave the freshly-imported
      // item sitting unused in the bag as a duplicate).
      // The chat's played card as a kit link key, or null.
      const chatPlayerKey = async (chatId) => {
        const player = chatPlayer(await persistence.getChat(chatId));
        return player ? `${player.library === "character" ? "character" : "persona"}:${player.id}` : null;
      };
      // Kits (0.5.0): see KIT_KIND. A kit's pictures are its own copies in
      // kits/<kitId>/, so deleting a chat's item or portrait never takes one
      // from a kit, and an import copies them in again.
      // ponytail: pictures a kit edit or replace drops, and copies made by an
      // import or save that then loses a revision race, stay as unused files.
      // Ceiling: disk only, nothing shows them. Upgrade: sweep kits/ and items/
      // for files no kit or sheet names, as the avatar copies are swept.
      const kitDocId = () => `kit-${globalThis.crypto.randomUUID()}`;
      const listKits = async () => (await documents.list(PACKAGE_ID, KIT_KIND)).map(normalizeKit);
      const loadKit = async (kitId) => {
        if (typeof kitId !== "string" || !kitId.startsWith("kit-")) return null;
        const doc = await documents.getById(PACKAGE_ID, kitId);
        return doc && doc.kind === KIT_KIND ? { doc, kit: normalizeKit(doc) } : null;
      };
      const kitData = (kit) => ({ name: kit.name, items: kit.items, outfits: kit.outfits, links: kit.links });
      const saveKit = async (loaded, kit) => {
        const saved = await documents.update({
          id: loaded.doc.id,
          packageId: PACKAGE_ID,
          expectedRevision: loaded.doc.revision,
          name: kit.name,
          description: "Quartermaster kit.",
          data: kitData(kit),
          updatedAt: new Date().toISOString(),
        });
        return saved !== null && saved !== false;
      };
      const kitConflict = () => json({ error: "The kit changed at the same time. Try again." }, 409);
      const extOf = (file) => file.slice(file.lastIndexOf(".") + 1).toLowerCase();
      // Copies one picture file; null when the source is gone or unreadable.
      const copyPicture = async (from, toFolderPath) => {
        try {
          const bytes = await files.read(from);
          // Larger pictures would be lost on a kit file's way back in.
          if (!bytes || bytes.length > MAX_PORTRAIT_BYTES) return null;
          const name = `${globalThis.crypto.randomUUID()}.${extOf(from)}`;
          await files.write(toFolderPath(name), bytes);
          return name;
        } catch {
          return null;
        }
      };

      route("GET", "/kits", async () => json({ kits: await listKits() }));

      // The personas and characters a kit can be linked to, for the picker.
      route("GET", "/kits/cards", async () => {
        const personas = (await resources.listPersonas()).map((persona) => ({
          id: persona.id,
          library: "persona",
          name: normalizeText(persona.data?.name, MAX_KIT_NAME_LENGTH) || "Persona",
          avatar: typeof persona.avatarPath === "string" ? persona.avatarPath : null,
        }));
        const characterIds = (await resources.listCharacters()).map((character) => character.id);
        const summaries = characterIds.length > 0 ? ((await resources.listCharacterSummaries?.(characterIds).catch(() => [])) ?? []) : [];
        const characters = summaries.map((summary) => ({
          id: summary.id,
          library: "character",
          name: normalizeText(summary.name, MAX_KIT_NAME_LENGTH) || "Character",
          avatar: typeof summary.avatarUrl === "string" ? summary.avatarUrl : null,
        }));
        const byName = (a, b) => a.name.localeCompare(b.name);
        return json({ personas: personas.sort(byName), characters: characters.sort(byName) });
      });

      route("POST", "/kits", async (request) => {
        const body = await readBody(request);
        const name = normalizeText(body.name, MAX_KIT_NAME_LENGTH);
        if (!name) return json({ error: "A kit needs a name." }, 400);
        const id = kitDocId();
        const now = new Date().toISOString();
        const kit = { name, items: [], outfits: [], links: normalizeKitLinks(body.links) };
        await documents.create({ id, packageId: PACKAGE_ID, kind: KIT_KIND, name, description: "Quartermaster kit.", data: kit, createdAt: now, updatedAt: now });
        return json({ kit: normalizeKit(await documents.getById(PACKAGE_ID, id)) });
      });

      // Edits a kit: name, links, and its items and outfits as the kit
      // editor sends them (ids kept; pictures stay the kit's own).
      route("PATCH", "/kits/:kitId", async (request, { params }) => {
        const loaded = await loadKit(params.kitId);
        if (!loaded) return json({ error: "Kit not found" }, 404);
        const body = await readBody(request);
        if (Number.isInteger(body.revision) && body.revision !== loaded.doc.revision) return kitConflict();
        const kit = { ...loaded.kit };
        if (body.name !== undefined) {
          kit.name = normalizeText(body.name, MAX_KIT_NAME_LENGTH);
          if (!kit.name) return json({ error: "A kit needs a name." }, 400);
        }
        if (body.links !== undefined) kit.links = normalizeKitLinks(body.links);
        if (body.items !== undefined) {
          if (!Array.isArray(body.items)) return json({ error: "items must be a list" }, 400);
          const before = new Map(loaded.kit.items.map((item) => [item.id, item]));
          const used = new Set();
          kit.items = body.items
            .map((item) => {
              const known = typeof item?.id === "string" && before.has(item.id) && !used.has(item.id);
              const id = known ? item.id : globalThis.crypto.randomUUID();
              used.add(id);
              // The picture is never set from the request, only kept.
              const { imageFile, imageSource, ...rest } = item ?? {};
              return kitItemFrom({ ...rest, ...itemImageFields(before.get(id)) }, id);
            })
            .filter((item) => item.name);
        }
        if (body.items !== undefined) {
          const was = new Map(loaded.kit.items.map((item) => [item.id, item.name]));
          const renames = new Map();
          for (const item of kit.items) {
            const old = was.get(item.id);
            if (old && old !== item.name) renames.set(qmNormalizeMatchKey(old), item.name);
          }
          if (renames.size > 0) {
            kit.outfits = kit.outfits.map((outfit) => {
              const slots = {};
              for (const [slot, snapshot] of Object.entries(outfit.slots)) {
                const to = renames.get(qmNormalizeMatchKey(snapshot.name));
                slots[slot] = to ? { ...snapshot, name: to } : snapshot;
              }
              return { ...outfit, slots };
            });
          }
        }
        if (body.outfits !== undefined) {
          if (!Array.isArray(body.outfits)) return json({ error: "outfits must be a list" }, 400);
          // From the kit as edited so far, so an item rename above reaches its outfits.
          const before = new Map(kit.outfits.map((outfit) => [outfit.id, outfit]));
          kit.outfits = body.outfits
            .filter((outfit) => typeof outfit?.id === "string" && before.has(outfit.id))
            .map((outfit) => {
              const kept = { ...before.get(outfit.id), name: normalizeText(outfit.name, MAX_OUTFIT_NAME_LENGTH) || before.get(outfit.id).name };
              delete kept.equip;
              return outfit.equip === true ? { ...kept, equip: true } : kept;
            });
        }
        if (!(await saveKit(loaded, kit))) return kitConflict();
        return json({ kit: normalizeKit(await documents.getById(PACKAGE_ID, loaded.doc.id)) });
      });

      route("DELETE", "/kits/:kitId", async (request, { params }) => {
        const loaded = await loadKit(params.kitId);
        if (!loaded) return json({ error: "Kit not found" }, 404);
        const removed = await documents.remove(PACKAGE_ID, loaded.doc.id, loaded.doc.revision);
        if (removed === false) return kitConflict();
        for (const entry of await files.list(`${KITS_FOLDER}/${loaded.doc.id}/`).catch(() => [])) {
          await removeStoredFile(files, entry.path);
        }
        return json({ ok: true });
      });

      // Saves chosen chat items and outfits into a new kit ({ name, links })
      // or an existing one ({ kitId }). Body: { itemIds?, outfitIds? }; with
      // neither, the whole inventory. An item or outfit the kit already has by
      // name is replaced by the chat's.
      route("POST", "/inventory/:chatId/:ownerId/kits/save", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const state = await loadInventoryState(documents, chatId, ownerId);
        const pick = (list, ids) => (Array.isArray(ids) ? list.filter((entry) => ids.includes(entry.id)) : list);
        const items = pick(state.items, body.itemIds);
        const outfits = pick(state.outfits, body.outfitIds);
        let loaded;
        if (body.kitId !== undefined) {
          loaded = await loadKit(body.kitId);
          if (!loaded) return json({ error: "Kit not found" }, 404);
        } else {
          const name = normalizeText(body.name, MAX_KIT_NAME_LENGTH);
          if (!name) return json({ error: "A kit needs a name." }, 400);
          const id = kitDocId();
          const now = new Date().toISOString();
          await documents.create({
            id,
            packageId: PACKAGE_ID,
            kind: KIT_KIND,
            name,
            description: "Quartermaster kit.",
            data: { name, items: [], outfits: [], links: normalizeKitLinks(body.links) },
            createdAt: now,
            updatedAt: now,
          });
          loaded = await loadKit(id);
        }
        const kit = { ...loaded.kit, items: [...loaded.kit.items], outfits: [...loaded.kit.outfits] };
        const kitId = loaded.doc.id;
        // The name each chat item got in the kit, by its id, for the outfits
        // saved with it (two worn items can share a name).
        const kitName = new Map();
        const pairs = pairKitItems(kit.items, items);
        for (const item of items) {
          const copy = kitItemFrom(item);
          delete copy.imageFile;
          delete copy.imageSource;
          const existing = pairs.get(item.id);
          const choice = body.choices?.[item.id];
          if (existing && choice === "kit") {
            kitName.set(item.id, existing.name);
            continue;
          }
          const shown = await resolveItemImage(files, item).catch(() => ({ path: null }));
          const file = shown.path ? await copyPicture(shown.path, (name) => kitFilePath(kitId, name)) : null;
          if (file) Object.assign(copy, { imageFile: file, imageSource: item.imageSource === "generated" ? "generated" : "uploaded" });
          if (existing && choice !== "both") {
            // This chat's replaces the kit item it pairs with, under that item's name.
            copy.name = existing.name;
            kit.items = kit.items.filter((entry) => entry.id !== existing.id).concat(copy);
          } else {
            // New to the kit, or Keep both: a name the kit doesn't have yet.
            if (kit.items.some((entry) => qmNormalizeMatchKey(entry.name) === qmNormalizeMatchKey(copy.name))) {
              copy.name = distinctName(kit.items, copy.name);
            }
            kit.items.push(copy);
          }
          kitName.set(item.id, copy.name);
        }
        const worn = activeOutfit(state);
        for (const outfit of outfits) {
          const copy = kitOutfitFrom({ ...outfit, equip: worn?.id === outfit.id });
          for (const [slot, snapshot] of Object.entries(copy.slots)) {
            const raw = normalizeOutfitSlotSnapshot(outfit.slots?.[slot]);
            const byName = items.find((entry) => qmNormalizeMatchKey(entry.name) === qmNormalizeMatchKey(raw.name ?? ""));
            const to = kitName.get(raw.itemId) ?? kitName.get(byName?.id);
            if (to) snapshot.name = to;
          }
          copy.portraitFile = outfit.portraitFile
            ? await copyPicture(portraitPath(chatId, outfit.portraitFile), (name) => kitFilePath(kitId, name))
            : null;
          const key = qmNormalizeMatchKey(copy.name);
          const choice = body.choices?.[outfit.id];
          const has = kit.outfits.some((existing) => qmNormalizeMatchKey(existing.name) === key);
          if (has && choice === "kit") continue;
          const existing = kit.outfits.find((entry) => qmNormalizeMatchKey(entry.name) === key);
          if (has && choice === "both") copy.name = distinctName(kit.outfits, copy.name, MAX_OUTFIT_NAME_LENGTH);
          else {
            // Replacing the kit's outfit keeps its equip setting when you aren't wearing this one.
            if (existing?.equip && !copy.equip) copy.equip = true;
            kit.outfits = kit.outfits.filter((entry) => qmNormalizeMatchKey(entry.name) !== key);
          }
          if (copy.equip) kit.outfits = kit.outfits.map((other) => (other.equip ? { ...other, equip: false } : other));
          kit.outfits.push(copy);
        }
        if (!(await saveKit(loaded, kit))) {
          if (body.kitId === undefined) await documents.remove(PACKAGE_ID, kitId, loaded.doc.revision).catch(() => false);
          return kitConflict();
        }
        return json({ kit: normalizeKit(await documents.getById(PACKAGE_ID, kitId)) });
      });

      route("GET", "/inventory/:chatId/:ownerId/kits/:kitId/preview", async (request, { params }) => {
        const loaded = await loadKit(params.kitId);
        if (!loaded) return json({ error: "Kit not found" }, 404);
        const state = await loadInventoryState(documents, params.chatId, params.ownerId);
        const kit = kitForChat(loaded.kit, state);
        return json({ kit, plan: planKitImport(state, kit), items: state.items, outfits: state.outfits });
      });

      // Imports a kit into this chat only. Body: applyKitImport's choices.
      // The inventory before it is kept as the Restore inventory snapshot,
      // so "Undo kit import" is the /restore route.
      route("POST", "/inventory/:chatId/:ownerId/kits/:kitId/apply", async (request, { params }) => {
        const { chatId, ownerId, kitId } = params;
        const loaded = await loadKit(kitId);
        if (!loaded) return json({ error: "Kit not found" }, 404);
        const body = await readBody(request);
        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);
        const snapshot = structuredClone({ items: state.items, outfits: state.outfits });
        const before = structuredClone({ items: state.items, outfits: state.outfits });
        if (body.dryRun === true) {
          // The confirm list: exactly what this import would do, nothing saved.
          const trial = structuredClone(state);
          const trialReport = applyKitImport(trial, loaded.kit, body);
          return json({ diff: kitDiff(before, trial, trialReport.outfit), revision: doc?.revision ?? 0, kitRevision: loaded.doc.revision });
        }
        const kitChanged = Number.isInteger(body.kitRevision) && body.kitRevision !== loaded.doc.revision;
        if (kitChanged || (Number.isInteger(body.revision) && body.revision !== (doc?.revision ?? 0))) {
          return json({ error: "This chat changed since the list was made. Check the changes again.", stale: true }, 409);
        }
        const report = applyKitImport(state, loaded.kit, body);
        for (const copy of report.copies) {
          if (copy.item) {
            // Named after the item, as an upload is, so name matching finds it too.
            const bytes = await files.read(kitFilePath(kitId, copy.from)).catch(() => null);
            const file = bytes ? await writeNewItemImage(files, itemImageStem(copy.item.name), extOf(copy.from), bytes).catch(() => null) : null;
            if (file) {
              Object.assign(copy.item, { imageFile: file, imageSource: copy.imageSource === "generated" ? "generated" : "uploaded" });
              syncOutfitSnapshotImages(state, copy.item);
            }
          } else if (copy.outfit) {
            copy.outfit.portraitFile = await copyPicture(kitFilePath(kitId, copy.from), (name) => portraitPath(chatId, name));
          }
        }
        // Nothing changed: the undo of the last real change stays.
        const changed = kitInventoryKey(state) !== kitInventoryKey(before);
        let avatarUpdated = false;
        if (changed) {
          state.previousSnapshot = snapshot;
          state.kitUndo = { kind: "import", kitName: loaded.kit.name, at: new Date().toISOString(), ...structuredClone(snapshot) };
          avatarUpdated = await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, activeOutfit(state) ?? null);
        }
        markKitHandled(state, await chatPlayerKey(chatId), [kitId]);
        if (!(await persistState(chatId, ownerId, state, doc))) return outfitConflict(avatarUpdated);
        const { copies, outfit, ...counts } = report;
        void outfit;
        return json({
          items: state.items,
          outfits: state.outfits,
          previousSnapshot: state.previousSnapshot,
          pendingHiddenChanges: state.pendingHiddenChanges,
          report: counts,
        });
      });

      // The last kit import's undo, if there is one: { kitName, at }.
      route("GET", "/inventory/:chatId/:ownerId/kits/undo", async (request, { params }) => {
        const undoDoc = await loadInventoryDoc(documents, params.chatId, params.ownerId);
        const state = inventoryStateFromDoc(undoDoc);
        const undo = state.kitUndo;
        return json({
          undo: undo
            ? {
                kind: undo.kind === "reset" ? "reset" : "import",
                revision: undoDoc?.revision ?? 0,
                kitName: undo.kitName,
                at: undo.at,
                items: undo.items.map((item) => ({ id: item.id, name: item.name, quantity: item.quantity, location: item.location })),
                outfits: undo.outfits.map((outfit) => ({ id: outfit.id, name: outfit.name })),
                diff: (() => {
                  const was = activeOutfit(state)?.id ?? null;
                  const back = activeOutfit({ ...state, items: undo.items, outfits: undo.outfits })?.id ?? null;
                  return kitDiff(state, undo, back !== was ? back : null);
                })(),
              }
            : null,
        });
      });

      // Undo kit import: the inventory as it was before the last import.
      // Changes made since are lost, which the Kits window says.
      route("POST", "/inventory/:chatId/:ownerId/kits/undo", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);
        if (!state.kitUndo) return json({ error: "There's nothing to undo." }, 409);
        const body = await readBody(request);
        if (Number.isInteger(body.revision) && body.revision !== (doc?.revision ?? 0)) {
          return json({ error: "This chat changed since the list was made. Open Kits… again.", stale: true }, 409);
        }
        state.previousSnapshot = { items: state.items, outfits: state.outfits };
        state.items = state.kitUndo.items;
        state.outfits = state.kitUndo.outfits;
        state.kitUndo = null;
        for (const outfit of state.outfits) {
          if (outfit.portraitFile && (await files.stat(portraitPath(chatId, outfit.portraitFile)).catch(() => null))?.kind !== "file") {
            outfit.portraitFile = null;
          }
        }
        const present = new Set(state.items.map((item) => item.id));
        state.pendingHiddenChanges = state.pendingHiddenChanges.filter((entry) => present.has(entry.itemId));
        state.lastTrackerChange = null;
        const avatarUpdated = await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, activeOutfit(state) ?? null);
        if (!(await persistState(chatId, ownerId, state, doc))) return outfitConflict(avatarUpdated);
        return json({
          items: state.items,
          outfits: state.outfits,
          previousSnapshot: state.previousSnapshot,
          pendingHiddenChanges: state.pendingHiddenChanges,
          lastTrackerChange: state.lastTrackerChange,
        });
      });

      // Reset inventory (Settings): no items and no outfits, as in a new
      // chat. Settings stay; Restore inventory brings the items back.
      route("POST", "/inventory/:chatId/:ownerId/reset", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);
        // The items the confirmation listed: anything added since means it's stale.
        const body = await readBody(request);
        if (Array.isArray(body.itemIds)) {
          const listed = new Set(body.itemIds);
          if (state.items.length !== listed.size || state.items.some((item) => !listed.has(item.id))) {
            return json({ error: "This chat changed since you confirmed. Check its items and reset again.", stale: true }, 409);
          }
        }
        if (state.items.length === 0 && state.outfits.length === 0) {
          // Nothing to delete, but Recent item updates and pending changes still go;
          // the undo and Restore stay as they were.
          if (state.lastTrackerChange || state.pendingHiddenChanges.length > 0) {
            state.lastTrackerChange = null;
            state.pendingHiddenChanges = [];
            if (!(await persistState(chatId, ownerId, state, doc))) return outfitConflict();
          }
          return json({
            items: state.items,
            outfits: state.outfits,
            previousSnapshot: state.previousSnapshot,
            pendingHiddenChanges: state.pendingHiddenChanges,
            lastTrackerChange: state.lastTrackerChange,
          });
        }
        const before = { items: state.items, outfits: state.outfits };
        state.previousSnapshot = structuredClone(before);
        state.kitUndo = { kind: "reset", kitName: "Reset inventory", at: new Date().toISOString(), ...structuredClone(before) };
        state.items = [];
        state.outfits = [];
        state.pendingHiddenChanges = [];
        state.lastTrackerChange = null;
        const avatarUpdated = await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, null);
        if (!(await persistState(chatId, ownerId, state, doc))) return outfitConflict(avatarUpdated);
        return json({
          items: state.items,
          outfits: state.outfits,
          previousSnapshot: state.previousSnapshot,
          pendingHiddenChanges: state.pendingHiddenChanges,
          lastTrackerChange: state.lastTrackerChange,
        });
      });

      // A kit as a file to share, with its pictures inside.
      route("GET", "/kits/:kitId/export", async (request, { params }) => {
        const loaded = await loadKit(params.kitId);
        if (!loaded) return json({ error: "Kit not found" }, 404);
        const picture = async (file) => {
          if (!file) return null;
          const bytes = await files.read(kitFilePath(loaded.doc.id, file)).catch(() => null);
          const type = ITEM_IMAGE_EXT_TO_CONTENT_TYPE[extOf(file)];
          return bytes && type ? `data:${type};base64,${Buffer.from(bytes).toString("base64")}` : null;
        };
        const { kit } = loaded;
        return json({
          quartermasterKit: 1,
          name: kit.name,
          items: await Promise.all(kit.items.map(async ({ imageFile, ...item }) => ({ ...item, image: await picture(imageFile) }))),
          outfits: await Promise.all(kit.outfits.map(async ({ portraitFile, ...outfit }) => ({ ...outfit, portrait: await picture(portraitFile) }))),
        });
      });

      // A kit file from Export becomes a new kit (no links: those name this
      // install's personas).
      route("POST", "/kits/import", async (request) => {
        const body = await readBody(request);
        if (body.quartermasterKit !== 1 || !Array.isArray(body.items)) return json({ error: "That isn't a Quartermaster kit file." }, 400);
        const id = kitDocId();
        const write = async (dataUrl) => {
          const gif = typeof dataUrl === "string" && /^data:image\/gif;base64,([a-zA-Z0-9+/=]+)$/u.exec(dataUrl.trim());
          const gifBytes = gif ? Buffer.from(gif[1], "base64") : null;
          const decoded = gifBytes && gifBytes.length > 0 && gifBytes.length <= MAX_PORTRAIT_BYTES ? { buffer: gifBytes, ext: "gif" } : decodePortraitDataUrl(dataUrl);
          if (!decoded) return null;
          const name = `${globalThis.crypto.randomUUID()}.${decoded.ext}`;
          await files.write(kitFilePath(id, name), decoded.buffer);
          return name;
        };
        const items = [];
        for (const raw of body.items.slice(0, 2000)) {
          const kitItem = kitItemFrom({ ...raw, imageFile: undefined });
          if (!kitItem.name) continue;
          const file = await write(raw?.image);
          items.push(file ? { ...kitItem, imageFile: file, imageSource: "uploaded" } : kitItem);
        }
        const outfits = [];
        for (const raw of (Array.isArray(body.outfits) ? body.outfits : []).slice(0, 500)) {
          const kitOutfit = kitOutfitFrom({ ...raw, portraitFile: null });
          if (!kitOutfit.name) continue;
          outfits.push({ ...kitOutfit, portraitFile: await write(raw?.portrait) });
        }
        const name = normalizeText(body.name, MAX_KIT_NAME_LENGTH) || "Kit";
        const now = new Date().toISOString();
        await documents.create({
          id,
          packageId: PACKAGE_ID,
          kind: KIT_KIND,
          name,
          description: "Quartermaster kit.",
          data: { name, items, outfits, links: [] },
          createdAt: now,
          updatedAt: now,
        });
        return json({ kit: normalizeKit(await documents.getById(PACKAGE_ID, id)) });
      });

      // The played card's linked kits this chat hasn't handled yet, when the
      // chat is empty or who you play changed in it.
      route("GET", "/inventory/:chatId/:ownerId/kits/offer", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const key = await chatPlayerKey(chatId);
        if (!key) return json({ kits: [], playerKey: null });
        const state = await loadInventoryState(documents, chatId, ownerId);
        const handled = state.kitOffers?.playerKey === key ? new Set(state.kitOffers.handled) : new Set();
        const kits = (await listKits()).filter(
          (kit) => !handled.has(kit.id) && kit.links.some((link) => `${link.library}:${link.id}` === key),
        );
        const empty = state.items.length === 0 && state.outfits.length === 0;
        const known = state.kitOffers?.playerKey ?? null;
        // A chat where you played someone else, and that still has their things.
        const playerChanged = known !== null && known !== key && !empty;
        return json({
          // Offered only in an empty chat, or after a switch: an ongoing chat is left alone.
          kits: empty || playerChanged ? kits.map((kit) => ({ id: kit.id, name: kit.name })) : [],
          empty,
          playerChanged,
          // Nothing recorded for who you play yet: the client records it.
          unrecorded: known !== key,
          playerKey: key,
        });
      });

      // "Not now" on the offer: these kits aren't offered again in this chat
      // until its played card changes.
      route("POST", "/inventory/:chatId/:ownerId/kits/offer/dismiss", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const key = await chatPlayerKey(chatId);
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const doc = await loadInventoryDoc(documents, chatId, ownerId);
          const state = inventoryStateFromDoc(doc);
          markKitHandled(state, key, Array.isArray(body.kitIds) ? body.kitIds : []);
          if (await persistState(chatId, ownerId, state, doc)) return json({ ok: true });
        }
        return outfitConflict();
      });

      route("GET", "/inventory/:chatId/:ownerId/export", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const state = await loadInventoryState(documents, chatId, ownerId);
        // Informational only — the import route never reads this back. It's
        // here so the client can put a real name on the downloaded file
        // instead of just a date, for a user juggling exports from several
        // personas.
        const personaName = await resolvePersonaName(persistence, resources, chatId);
        // portraitFile is a filename in THIS chat's own portraits folder — meaningless
        // (and a dead reference) once exported, so it's replaced with the actual image
        // bytes (base64) instead, which travel with the file and get re-saved as a real
        // file again on import, under whatever chat it lands in.
        const outfits = await Promise.all(
          state.outfits.map(async ({ portraitFile, ...outfit }) => {
            if (!portraitFile) return outfit;
            try {
              const bytes = await files.read(portraitPath(chatId, portraitFile));
              if (!bytes) return outfit;
              const ext = portraitFile.slice(portraitFile.lastIndexOf(".") + 1);
              const contentType = PORTRAIT_EXT_TO_CONTENT_TYPE[ext] ?? "image/png";
              return { ...outfit, portraitDataUrl: `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}` };
            } catch {
              return outfit; // Portrait record exists but the file's missing — export without it.
            }
          }),
        );
        return json({
          formatVersion: QM_EXPORT_FORMAT_VERSION,
          exportedAt: new Date().toISOString(),
          personaName,
          items: state.items,
          outfits,
          showUnderwear: state.showUnderwear,
          showArmor: state.showArmor,
          showWeapons: state.showWeapons,
          appearanceFeedMode: state.appearanceFeedMode,
          replaceRealAvatarOnEquip: state.replaceRealAvatarOnEquip,
          // imageConnectionId deliberately NOT exported -- it's a reference to
          // a connection configured on THIS Engine installation, not portable
          // data (same reasoning as originalAvatarCaptured/lastAvatarNpcFile
          // below, just for a different reason: those are chat-history-
          // specific, this one is installation-specific). The two prompt
          // templates ARE portable plain text, so those travel.
          itemImagePromptTemplate: state.itemImagePromptTemplate,
          outfitPortraitPromptTemplate: state.outfitPortraitPromptTemplate,
          // Items/outfits already carry hidden/descriptionLocked themselves.
          // pendingHiddenChanges is deliberately not exported: it's waiting on
          // a decision in this chat, not part of the character sheet.
          askBeforeHiddenChanges: state.askBeforeHiddenChanges,
          hiddenItemAccess: state.hiddenItemAccess,
          wardrobeUsesHidden: state.wardrobeUsesHidden,
          hiddenOnlyInHiddenTab: state.hiddenOnlyInHiddenTab,
        });
      });

      route("POST", "/inventory/:chatId/:ownerId/import", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        if (!Array.isArray(body.items) || !Array.isArray(body.outfits)) {
          return json({ error: "Import file is missing items or outfits" }, 400);
        }

        const state = await loadInventoryState(documents, chatId, ownerId);
        // A whole new inventory: an older kit undo would delete it again.
        state.kitUndo = null;
        state.appearanceFeedMode = APPEARANCE_FEED_MODES.has(body.appearanceFeedMode)
          ? body.appearanceFeedMode
          : "off";
        state.showUnderwear = typeof body.showUnderwear === "boolean" ? body.showUnderwear : SLOT_GROUP_DEFAULTS.underwear;
        state.showArmor = typeof body.showArmor === "boolean" ? body.showArmor : SLOT_GROUP_DEFAULTS.armor;
        state.showWeapons = typeof body.showWeapons === "boolean" ? body.showWeapons : SLOT_GROUP_DEFAULTS.weapons;
        // Plain preference carry-over, not a full toggle-on sync (an import
        // is generally into a fresh/empty state with nothing yet equipped to
        // reflect) — originalAvatarCaptured/originalPersonaAvatarPath/
        // lastAvatarNpcFile are deliberately NOT importable; they're specific
        // to this chat's own persona history, not portable data.
        state.replaceRealAvatarOnEquip =
          typeof body.replaceRealAvatarOnEquip === "boolean" ? body.replaceRealAvatarOnEquip : false;
        // imageConnectionId is deliberately NOT imported -- see the export
        // route's own comment; a connection id from another chat/installation
        // wouldn't necessarily exist here. The two prompt templates ARE
        // portable plain text, so those carry over (empty string, same as a
        // fresh chat, when the export file doesn't have them -- e.g. one
        // exported before this feature existed).
        state.itemImagePromptTemplate = normalizeText(body.itemImagePromptTemplate, MAX_PROMPT_TEMPLATE_LENGTH);
        state.outfitPortraitPromptTemplate = normalizeText(body.outfitPortraitPromptTemplate, MAX_PROMPT_TEMPLATE_LENGTH);
        // Same defaults as a fresh chat when the file predates hidden items.
        state.askBeforeHiddenChanges =
          typeof body.askBeforeHiddenChanges === "boolean" ? body.askBeforeHiddenChanges : true;
        state.hiddenItemAccess = HIDDEN_ITEM_ACCESS_MODES.has(body.hiddenItemAccess)
          ? body.hiddenItemAccess
          : "userHidden";
        state.wardrobeUsesHidden = typeof body.wardrobeUsesHidden === "boolean" ? body.wardrobeUsesHidden : false;
        state.hiddenOnlyInHiddenTab =
          typeof body.hiddenOnlyInHiddenTab === "boolean" ? body.hiddenOnlyInHiddenTab : true;
        state.pendingHiddenChanges = [];

        const idMap = new Map();
        const nextItems = [];
        for (const raw of body.items) {
          if (!raw || typeof raw !== "object") continue;
          const name = normalizeText(raw.name, MAX_ITEM_NAME_LENGTH);
          if (!name) continue;
          const location = normalizeLocation(raw.location, state) ?? "bag";
          const item = {
            id: globalThis.crypto.randomUUID(),
            name,
            description: normalizeText(raw.description, MAX_ITEM_DESCRIPTION_LENGTH),
            quantity: normalizeQuantity(raw.quantity),
            location: "bag",
            defaultSlot: normalizeDefaultSlot(raw.defaultSlot) || null,
            favorite: Boolean(raw.favorite),
            hidden: raw.hidden === true,
            descriptionLocked: raw.descriptionLocked === true,
            ...itemImageFields(raw),
          };
          applyLocation(nextItems, item, location);
          nextItems.push(item);
          if (typeof raw.id === "string") idMap.set(raw.id, item.id);
        }

        const nextOutfits = [];
        for (const raw of body.outfits) {
          if (!raw || typeof raw !== "object") continue;
          const name = normalizeText(raw.name, MAX_OUTFIT_NAME_LENGTH);
          if (!name) continue;
          const slots = {};
          for (const [slot, snapshot] of Object.entries(raw.slots ?? {})) {
            if (!EQUIP_SLOT_SET.has(slot) || !snapshot || typeof snapshot !== "object") continue;
            const snapshotName = normalizeText(snapshot.name, MAX_ITEM_NAME_LENGTH);
            if (!snapshotName) continue;
            slots[slot] = {
              itemId: idMap.get(snapshot.itemId) ?? null,
              name: snapshotName,
              description: normalizeText(snapshot.description, MAX_ITEM_DESCRIPTION_LENGTH),
              defaultSlot: normalizeDefaultSlot(snapshot.defaultSlot) ?? null,
              descriptionLocked: snapshot.descriptionLocked === true,
              ...itemImageFields(snapshot),
            };
          }
          const outfitId = globalThis.crypto.randomUUID();
          let portraitFile = null;
          const decodedPortrait = decodePortraitDataUrl(raw.portraitDataUrl);
          if (decodedPortrait) {
            const filename = `${outfitId}-${globalThis.crypto.randomUUID().slice(0, 8)}.${decodedPortrait.ext}`;
            await files.write(portraitPath(chatId, filename), decodedPortrait.buffer);
            portraitFile = filename;
          }
          nextOutfits.push({
            id: outfitId,
            name,
            description: normalizeText(raw.description, MAX_OUTFIT_DESCRIPTION_LENGTH),
            slots,
            portraitFile,
            hidden: raw.hidden === true,
          });
        }

        state.items = nextItems;
        state.outfits = nextOutfits;
        await persistState(chatId, ownerId, state);
        return json({
          items: state.items,
          outfits: state.outfits,
          appearanceFeedMode: state.appearanceFeedMode,
          showUnderwear: state.showUnderwear,
          showArmor: state.showArmor,
          showWeapons: state.showWeapons,
          replaceRealAvatarOnEquip: state.replaceRealAvatarOnEquip,
          askBeforeHiddenChanges: state.askBeforeHiddenChanges,
          hiddenItemAccess: state.hiddenItemAccess,
          wardrobeUsesHidden: state.wardrobeUsesHidden,
          hiddenOnlyInHiddenTab: state.hiddenOnlyInHiddenTab,
          pendingHiddenChanges: state.pendingHiddenChanges,
        });
      });

      route("PATCH", "/inventory/:chatId/:ownerId/settings", async (request, { params }) => {
        const { chatId, ownerId } = params;
        const body = await readBody(request);
        const doc = await loadInventoryDoc(documents, chatId, ownerId);
        const state = inventoryStateFromDoc(doc);

        if (body.appearanceFeedMode !== undefined) {
          if (!APPEARANCE_FEED_MODES.has(body.appearanceFeedMode)) {
            return json({ error: "Invalid appearanceFeedMode" }, 400);
          }
          state.appearanceFeedMode = body.appearanceFeedMode;
        }
        for (const key of [
          "showUnderwear",
          "showArmor",
          "showWeapons",
          "askBeforeHiddenChanges",
          "wardrobeUsesHidden",
          "hiddenOnlyInHiddenTab",
        ]) {
          if (body[key] === undefined) continue;
          if (typeof body[key] !== "boolean") return json({ error: `Invalid ${key}` }, 400);
          state[key] = body[key];
        }
        if (body.hiddenItemAccess !== undefined) {
          if (!HIDDEN_ITEM_ACCESS_MODES.has(body.hiddenItemAccess)) {
            return json({ error: "Invalid hiddenItemAccess" }, 400);
          }
          state.hiddenItemAccess = body.hiddenItemAccess;
        }

        if (body.imageConnectionId !== undefined) {
          if (body.imageConnectionId !== null && typeof body.imageConnectionId !== "string") {
            return json({ error: "Invalid imageConnectionId" }, 400);
          }
          state.imageConnectionId = body.imageConnectionId || null;
        }
        for (const key of ["itemImagePromptTemplate", "outfitPortraitPromptTemplate"]) {
          if (body[key] === undefined) continue;
          if (typeof body[key] !== "string") return json({ error: `Invalid ${key}` }, 400);
          state[key] = normalizeText(body[key], MAX_PROMPT_TEMPLATE_LENGTH);
        }

        const toggle = body.replaceRealAvatarOnEquip;
        if (toggle !== undefined && typeof toggle !== "boolean") {
          return json({ error: "Invalid replaceRealAvatarOnEquip" }, 400);
        }
        if (toggle !== undefined && toggle !== state.replaceRealAvatarOnEquip) {
          // A new portrait must never take over a shared persona until the
          // sheet accepts the setting that lets this chat restore it.
          let saved;
          const saveSettings = async () => {
            if (!toggle) {
              state.originalAvatarCaptured = false;
              state.originalPersonaAvatarPath = null;
              state.lastAvatarNpcFile = null;
            }
            state.replaceRealAvatarOnEquip = toggle;
            saved = await saveInventoryState(documents, chatId, ownerId, state, doc);
            return saved;
          };
          const restore = async () => {
            // Keep unrelated edits. Revert only this swap, against the current
            // revision, including the only original path on older sheets.
            const latest = await loadInventoryDoc(documents, chatId, ownerId);
            if (!latest) return;
            const before = inventoryStateFromDoc(doc);
            const current = inventoryStateFromDoc(latest);
            const keys = ["replaceRealAvatarOnEquip", "originalAvatarCaptured", "originalPersonaAvatarPath", "lastAvatarNpcFile"];
            if (keys.some((key) => current[key] !== state[key])) return;
            const restored = { ...latest.data };
            for (const key of keys) restored[key] = before[key];
            if (!(await saveInventoryState(documents, chatId, ownerId, restored, latest))) {
              throw new Error("The sheet changed while restoring portrait settings. Reload Marinara and check your avatar.");
            }
          };
          const outfit = toggle ? activeOutfit(state) : null;
          try {
            await syncRealAvatarForOutfit(persistence, resources, storage, chatId, state, outfit, !toggle, {
              save: saveSettings,
              restore,
            });
            // No persona or no copy to restore. The setting still needs a save.
            if (saved === undefined) await saveSettings();
          } finally {
            // The swap holds the chat lock, including any recovery attempt.
            if (saved) await syncAppearanceMacro(persistence, chatId, ownerId);
          }
          if (!saved) return outfitConflict(false);
        } else if (!(await persistState(chatId, ownerId, state, doc))) {
          return outfitConflict(false);
        }
        return json({
          appearanceFeedMode: state.appearanceFeedMode,
          showUnderwear: state.showUnderwear,
          showArmor: state.showArmor,
          showWeapons: state.showWeapons,
          replaceRealAvatarOnEquip: state.replaceRealAvatarOnEquip,
          imageConnectionId: state.imageConnectionId,
          itemImagePromptTemplate: state.itemImagePromptTemplate,
          outfitPortraitPromptTemplate: state.outfitPortraitPromptTemplate,
          askBeforeHiddenChanges: state.askBeforeHiddenChanges,
          hiddenItemAccess: state.hiddenItemAccess,
          wardrobeUsesHidden: state.wardrobeUsesHidden,
          hiddenOnlyInHiddenTab: state.hiddenOnlyInHiddenTab,
        });
      });
    }),
    { prefix: `/api/${PACKAGE_ID}` },
  );

  return () => {
    releaseRoutes();
    releaseAgentRuntime();
    releasePromptContext();
  };
}
