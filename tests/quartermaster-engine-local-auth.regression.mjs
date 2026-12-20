// Quartermaster's server against a fake Engine host; the server itself is real.
// - Item picture route on an Android app install (#2358). The Engine there refuses the device's own requests without
//   the app's local secret, so reading the connections and painting failed with 401. Only the Engine's two loopback
//   answers are faked.
// - Pictures in the package's own folder. activate() copies gallery/quartermaster into api.files once, before
//   anything reads it, keeps the old folder, and refuses to start when the copy fails rather than start without them.
// - The persona's real avatar. The outfit portrait's copy is saved and removed through api.media; activate()
//   gets no data folder.
// - A chat that plays a Characters card (Capability API 1.844): personaId is empty and chat.player names the
//   card, so its name, appearance and avatar come from the character, and the real-avatar swap leaves it alone.
// - The real-avatar swap with two chats on one persona, an avatar the user picks, and a repeated equip.
// - A save the Engine refuses keeps the old portrait file and refuses the upload.
// - The persona keeps no outfit picture after the chat switches to playing a character card.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { createPackageFiles } from "./fixtures/package-files.mjs";

const SECRET = "e5".repeat(32);
const LEGACY_FOLDER = "gallery/quartermaster";
const manifest = JSON.parse(
  await readFile(new URL("../packages/quartermaster/manifest.json", import.meta.url), "utf8"),
);

const fakeFiles = (dataDir, options) => createPackageFiles(dataDir, { packageId: "quartermaster", ...options });

/** Every file under `folder` by its path with "/", sorted, with its text. */
async function readTree(folder) {
  const paths = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
  const tree = {};
  for (const path of paths) tree[path] = await readFile(join(folder, path), "utf8");
  return tree;
}

// api.media as the Engine keeps chat avatars (Capability API 1.867), in memory: a saved copy is named
// quartermaster_<32 hex digits>, and removing any other picture throws.
function fakeMedia() {
  const saved = new Map();
  const removed = [];
  return {
    saved,
    removed,
    async saveChatAvatar(chatId, bytes) {
      assert.ok(bytes instanceof Uint8Array, "the portrait's bytes");
      const name = `quartermaster_${globalThis.crypto.randomUUID().replaceAll("-", "")}.png`;
      const url = `/api/avatars/npc/${encodeURIComponent(chatId)}/${name}`;
      saved.set(url, new TextDecoder().decode(bytes));
      return url;
    },
    async removeChatAvatar(url) {
      if (!/^\/api\/avatars\/npc\/[^/]+\/quartermaster_[0-9a-f]{32}\.png$/u.test(url))
        throw new Error("Capability package quartermaster can remove only a chat avatar it saved");
      removed.push(url);
      return saved.delete(url);
    },
  };
}

// Activates the real server, with no data folder. `log` records the order of adoption and registrations; `media: null`
// is an Engine without api.media.
async function startQuartermaster({
  files,
  media = fakeMedia(),
  inventory = {},
  log = [],
  chats = {},
  resources = {},
  // Return false to have the next documents.update lose a revision race (the Engine answers null).
  acceptUpdate = () => true,
}) {
  const documents = new Map(
    Object.entries(inventory).map(([id, data]) => [id, { id, revision: 1, data: structuredClone(data) }]),
  );
  const routes = new Map();
  const services = new Map();
  const { activate } = await import("../packages/quartermaster/server.mjs");
  const release = await activate({
    api: {
      runtime: {
        persistence: {
          documents: {
            // A copy, as a real store returns: a route's edits never reach another reader's state.
            getById: async (_packageId, id) => structuredClone(documents.get(id) ?? null),
            create: async (doc) => void documents.set(doc.id, { ...doc, revision: 1 }),
            update: async (doc) => {
              if (!acceptUpdate(doc)) return null;
              const next = { ...doc, revision: documents.get(doc.id).revision + 1 };
              documents.set(doc.id, next);
              return next;
            },
          },
          withChatLock: (_chatId, operation) => operation(),
          getChat: async (chatId) => chats[chatId] ?? null,
          updateChatMetadata: async ({ chatId, metadata }) => void (chats[chatId].metadata = metadata),
        },
        resources,
        logger: { debug() {}, info() {}, warn() {}, error() {} },
      },
      ...(media && { media }),
      files: files && {
        ...files,
        adoptLegacyFolder: (...args) => {
          log.push("adopt");
          return files.adoptLegacyFolder(...args);
        },
      },
      registerService: (key, service) => {
        log.push("service");
        services.set(key, service);
        return () => {};
      },
      registerPromptContext: () => {
        log.push("prompt-context");
        return () => {};
      },
      async registerRoutes(list, { prefix }) {
        log.push("routes");
        assert.equal(prefix, "/api/quartermaster");
        for (const route of list) routes.set(`${route.method} ${route.path}`, route.handler);
        return () => {};
      },
    },
  });
  async function call(method, path, params, body) {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path}`);
    const init =
      body === undefined
        ? { method }
        : { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } };
    return handler(new Request("http://127.0.0.1/api/quartermaster", init), { params });
  }
  return { call, release, documents, services };
}

async function generateItemImage(dataDir) {
  const qm = await startQuartermaster({
    files: fakeFiles(dataDir),
    inventory: { "c:persona": { items: [{ id: "apple", name: "Apple", location: "bag" }] } },
  });
  const sent = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), headers: { ...init.headers } });
    if (String(url).endsWith("/api/connections"))
      return Response.json([{ id: "images", provider: "image_generation", isDefault: true }]);
    return Response.json({ image: "data:image/png;base64,AAAA", prompt: "an apple" });
  };
  try {
    const response = await qm.call(
      "POST",
      "/inventory/:chatId/:ownerId/items/:itemId/image/generate",
      { chatId: "c", ownerId: "persona", itemId: "apple" },
      { prompt: "an apple" },
    );
    const result = await response.json();
    assert.equal(result.imageDataUrl, "data:image/png;base64,AAAA", JSON.stringify(result));
    return sent;
  } finally {
    globalThis.fetch = originalFetch;
    qm.release();
  }
}

test("on an Android app install the connection read and the paint carry the local secret", async () => {
  const saved = { secret: process.env.MARINARA_ANDROID_SECRET, file: process.env.MARINARA_ANDROID_SECRET_FILE };
  const directory = await mkdtemp(join(tmpdir(), "quartermaster-local-auth-"));
  process.env.MARINARA_ANDROID_SECRET = SECRET;
  try {
    const sent = await generateItemImage(directory);
    assert.deepEqual(
      sent.map(({ url }) => new URL(url).pathname),
      ["/api/connections", "/api/characters/avatar-generation"],
    );
    for (const { url, headers } of sent) {
      assert.equal(new URL(url).hostname, "127.0.0.1");
      assert.equal(headers["x-marinara-android-secret"], SECRET, url);
    }
    assert.equal(sent[1].headers["Content-Type"], "application/json", "the paint keeps its own header");
    // An invalid secret is never sent.
    process.env.MARINARA_ANDROID_SECRET = "not-a-secret";
    for (const { headers } of await generateItemImage(directory))
      assert.equal(headers["x-marinara-android-secret"], undefined);
    // Without the variable, the secret file's first line.
    delete process.env.MARINARA_ANDROID_SECRET;
    process.env.MARINARA_ANDROID_SECRET_FILE = join(directory, "android-secret");
    await writeFile(process.env.MARINARA_ANDROID_SECRET_FILE, `${SECRET.toUpperCase()}\r\nnext line\r\n`);
    for (const { headers } of await generateItemImage(directory))
      assert.equal(headers["x-marinara-android-secret"], SECRET.toUpperCase());
  } finally {
    for (const [name, value] of [
      ["MARINARA_ANDROID_SECRET", saved.secret],
      ["MARINARA_ANDROID_SECRET_FILE", saved.file],
    ]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});

// An install from before 0.2.0: an item image at the top of items/, an image pack, and one chat's outfit portrait.
async function legacyDataFolder() {
  const dataDir = await mkdtemp(join(tmpdir(), "quartermaster-files-"));
  const legacy = join(dataDir, ...LEGACY_FOLDER.split("/"));
  await mkdir(join(legacy, "items", "pack"), { recursive: true });
  await mkdir(join(legacy, "portraits", "c"), { recursive: true });
  await writeFile(join(legacy, "items", "Apple.png"), "apple");
  await writeFile(join(legacy, "items", "pack", "apple.webp"), "pack apple");
  await writeFile(join(legacy, "items", "pack", "pear.gif"), "pack pear");
  await writeFile(join(legacy, "portraits", "c", "travel-1.png"), "travel portrait");
  return { dataDir, legacy };
}

const INVENTORY = {
  "c:persona": {
    items: [
      { id: "apple", name: "apple", location: "bag" },
      { id: "pear", name: "Pear", location: "bag" },
    ],
    outfits: [{ id: "travel", name: "Travel", slots: {}, portraitFile: "travel-1.png" }],
  },
};
const CHAT = { chatId: "c", ownerId: "persona" };

test("an update copies gallery/quartermaster into the package's folder once and keeps the old folder", async () => {
  assert.deepEqual(manifest.legacyDataFolders, [LEGACY_FOLDER]);
  assert.ok(manifest.permissions.includes("storage"), "api.files needs the storage permission");
  assert.ok(manifest.capabilityApi.major === 1 && manifest.capabilityApi.minor >= 867);
  const { dataDir, legacy } = await legacyDataFolder();
  try {
    const before = await readTree(legacy);
    const files = fakeFiles(dataDir);
    const log = [];
    let qm = await startQuartermaster({ files, inventory: INVENTORY, log });
    assert.equal(log[0], "adopt", "the copy runs before any service, prompt feed or route");
    assert.deepEqual(
      (await files.list()).map(({ path }) => path),
      Object.keys(before),
    );

    // The pictures are read from the copy: a top-level file before an image pack's, a pack's own, the portrait.
    const apple = await qm.call("GET", "/inventory/:chatId/:ownerId/items/:itemId/image", { ...CHAT, itemId: "apple" });
    assert.equal(apple.headers.get("Cache-Control"), "no-store");
    assert.equal(await apple.text(), "apple");
    const pear = await qm.call("GET", "/inventory/:chatId/:ownerId/items/:itemId/image/info", {
      ...CHAT,
      itemId: "pear",
    });
    assert.deepEqual(await pear.json(), {
      file: "pack/pear.gif",
      source: "name",
      savedFile: null,
      savedMissing: false,
      deletable: false,
    });
    const portraitRoute = "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait";
    const portrait = await qm.call("GET", portraitRoute, { ...CHAT, outfitId: "travel" });
    assert.equal(portrait.headers.get("Content-Type"), "image/png");
    assert.equal(await portrait.text(), "travel portrait");

    // Removing the portrait and the apple image in Quartermaster removes the copies, never the originals.
    assert.equal((await qm.call("DELETE", portraitRoute, { ...CHAT, outfitId: "travel" })).status, 200);
    const deleteApple = await qm.call("DELETE", "/inventory/:chatId/:ownerId/items/:itemId/image", {
      ...CHAT,
      itemId: "apple",
    });
    assert.equal(deleteApple.status, 200);
    qm.release();
    assert.deepEqual(await readTree(legacy), before);

    // The next start does not copy again, so what Quartermaster removed stays removed, even for a record that still
    // names it.
    qm = await startQuartermaster({ files, inventory: INVENTORY, log });
    assert.equal(log.filter((entry) => entry === "adopt").length, 2, "each start asks; the Engine copies once");
    assert.equal((await qm.call("GET", portraitRoute, { ...CHAT, outfitId: "travel" })).status, 404);
    const appleAgain = await qm.call("GET", "/inventory/:chatId/:ownerId/items/:itemId/image", {
      ...CHAT,
      itemId: "apple",
    });
    assert.equal(await appleAgain.text(), "pack apple");
    qm.release();
    assert.deepEqual(await readTree(legacy), before);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a copy that fails its check stops Quartermaster instead of starting without its pictures", async () => {
  const { dataDir, legacy } = await legacyDataFolder();
  try {
    const before = await readTree(legacy);
    const log = [];
    await assert.rejects(
      startQuartermaster({ files: fakeFiles(dataDir, { failCheck: true }), inventory: INVENTORY, log }),
      /did not start: copying its pictures from gallery\/quartermaster failed, and that folder was left as it was/,
    );
    assert.deepEqual(log, ["adopt"], "nothing was registered");
    assert.deepEqual(await readTree(legacy), before);
    // An Engine without api.files or api.media is refused too, with the reason.
    await assert.rejects(startQuartermaster({ files: undefined }), /Capability API 1\.867/);
    await assert.rejects(startQuartermaster({ files: fakeFiles(dataDir), media: null }), /Capability API 1\.867/);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a new item picture never replaces a file, even two saved at once", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const inventory = {
      "c:persona": {
        items: [
          { id: "apple", name: "Apple", location: "bag" },
          { id: "plum", name: "Plum", location: "bag" },
          { id: "plum-2", name: "plum", location: "bag" },
        ],
      },
    };
    const qm = await startQuartermaster({ files, inventory });
    const upload = (itemId, text) =>
      qm.call(
        "POST",
        "/inventory/:chatId/:ownerId/items/:itemId/image",
        { ...CHAT, itemId },
        {
          imageDataUrl: `data:image/png;base64,${Buffer.from(text).toString("base64")}`,
        },
      );
    assert.equal((await upload("apple", "new apple")).status, 200);
    await Promise.all([upload("plum", "first plum"), upload("plum-2", "second plum")]);
    qm.release();
    assert.equal(new TextDecoder().decode(await files.read("items/Apple.png")), "apple");
    assert.equal(new TextDecoder().decode(await files.read("items/apple (1).png")), "new apple");
    const plums = [await files.read("items/plum.png"), await files.read("items/plum (1).png")].map((bytes) =>
      new TextDecoder().decode(bytes),
    );
    assert.deepEqual(plums.sort(), ["first plum", "second plum"]);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("replace persona's real avatar on equip saves the portrait's copy through api.media, never in the data folder", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const media = fakeMedia();
    const persona = { name: "Aria", avatarPath: "/api/avatars/file/aria.png" };
    const inventory = {
      "c:persona": {
        items: [
          { id: "hat", name: "Hat", location: "bag" },
          { id: "crown", name: "Crown", location: "bag" },
        ],
        outfits: [
          { id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: "travel-1.png" },
          { id: "court", name: "Court", slots: { head: "crown" }, portraitFile: "court-1.png" },
        ],
        replaceRealAvatarOnEquip: true,
        // The copy 0.2.0 wrote itself, which the Engine doesn't remove for a package.
        lastAvatarNpcFile: "qm-travel-1a2b3c4d.png",
      },
    };
    const qm = await startQuartermaster({
      files,
      media,
      inventory,
      chats: { c: { id: "c", personaId: "aria", metadata: {} } },
      resources: {
        listPersonas: async (ids) => ids.map((id) => ({ id, data: { ...persona } })),
        updatePersona: async (id, patch) => {
          assert.equal(id, "aria");
          Object.assign(persona, patch);
        },
      },
    });
    await files.write("portraits/c/court-1.png", "court portrait");
    const equip = async (outfitId) => {
      const response = await qm.call("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", {
        ...CHAT,
        outfitId,
      });
      assert.equal(response.status, 200, await response.clone().text());
    };
    const lastCopy = () => qm.documents.get("c:persona").data.lastAvatarNpcFile;

    await equip("travel");
    assert.deepEqual([...media.saved.values()], ["travel portrait"]);
    const [travelUrl] = media.saved.keys();
    assert.equal(persona.avatarPath, travelUrl);
    assert.equal(lastCopy(), travelUrl.slice(travelUrl.lastIndexOf("/") + 1));
    assert.deepEqual(media.removed, [], "the copy from before 0.3.0 stays");

    await equip("court");
    assert.deepEqual(media.removed, [travelUrl]);
    assert.deepEqual([...media.saved.values()], ["court portrait"]);
    const [courtUrl] = media.saved.keys();
    assert.equal(persona.avatarPath, courtUrl);

    const off = await qm.call("PATCH", "/inventory/:chatId/:ownerId/settings", CHAT, {
      replaceRealAvatarOnEquip: false,
    });
    assert.equal(off.status, 200);
    assert.equal(persona.avatarPath, "/api/avatars/file/aria.png", "the avatar from before Quartermaster is back");
    assert.deepEqual(media.removed, [travelUrl, courtUrl]);
    assert.equal(media.saved.size, 0);
    assert.equal(lastCopy(), null);
    qm.release();
    assert.deepEqual((await readdir(dataDir)).sort(), ["gallery", "package-data"], "nothing in the Engine's folders");
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("the persona avatar follows a newly saved outfit and the agent's equip, and an unreadable portrait never leaves it on a removed copy", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const media = fakeMedia();
    const original = "/api/avatars/file/aria.png";
    const persona = { name: "Aria", avatarPath: original };
    const inventory = {
      "c:persona": {
        items: [{ id: "hat", name: "Hat", location: "bag", defaultSlot: "head" }],
        outfits: [
          { id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: "travel-1.png" },
          { id: "ghost", name: "Ghost", slots: { head: "hat" }, portraitFile: "ghost-1.png" },
        ],
        replaceRealAvatarOnEquip: true,
      },
    };
    const qm = await startQuartermaster({
      files,
      media,
      inventory,
      chats: { c: { id: "c", personaId: "aria", metadata: {} } },
      resources: {
        listPersonas: async (ids) => ids.map((id) => ({ id, data: { ...persona } })),
        updatePersona: async (_id, patch) => Object.assign(persona, patch),
      },
    });
    const ok = async (response) => assert.equal(response.status, 200, await response.clone().text());
    const equip = (outfitId) =>
      qm.call("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", { ...CHAT, outfitId }).then(ok);

    await equip("travel");
    const [travelUrl] = media.saved.keys();
    assert.equal(persona.avatarPath, travelUrl);

    // Saved from the same items, the new outfit is the one worn; it has no portrait yet.
    await ok(await qm.call("POST", "/inventory/:chatId/:ownerId/outfits", CHAT, { name: "Twin" }));
    assert.equal(persona.avatarPath, original, "the avatar follows the outfit the dock marks");
    assert.deepEqual(media.removed, [travelUrl]);

    await equip("travel");
    const [againUrl] = media.saved.keys();
    // Ghost's portrait file is missing: the persona's own avatar comes back, not a removed copy.
    await equip("ghost");
    assert.equal(persona.avatarPath, original);
    assert.ok(media.removed.includes(againUrl));
    assert.equal(qm.documents.get("c:persona").data.lastAvatarNpcFile, null);

    // The tracker agent equips Travel (tag A) during a turn: the avatar follows it too.
    await qm.services.get("agent-runtime:quartermaster").finalizeResult({
      context: { chatId: "c", chatMode: "roleplay" },
      result: { success: true, data: { addItem: [], updateItem: [], removeItem: [], equipOutfit: "A" } },
    });
    assert.equal(persona.avatarPath, [...media.saved.keys()].at(-1));
    assert.equal(media.saved.get(persona.avatarPath), "travel portrait");
    qm.release();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a chat that plays a character card shows that card, and the avatar swap leaves it alone", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const media = fakeMedia();
    const card = {
      name: "Bram",
      extensions: { appearance: "Broad, red-bearded. {{getvar::quartermaster_appearance_persona}}" },
    };
    const qm = await startQuartermaster({
      files,
      media,
      inventory: {
        "c:persona": {
          items: [{ id: "hat", name: "Hat", location: "bag", defaultSlot: "head" }],
          outfits: [{ id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: "travel-1.png" }],
          replaceRealAvatarOnEquip: true,
        },
      },
      chats: { c: { id: "c", personaId: null, player: { id: "bram", library: "character" }, metadata: {} } },
      resources: {
        listPersonas: async () => assert.fail("a character card is not looked up as a persona"),
        listCharacters: async (ids) => ids.map((id) => ({ id, data: JSON.stringify(card), comment: "" })),
        listCharacterSummaries: async (ids) =>
          ids.map((id) => ({ id, name: "Bram", avatarUrl: "/api/avatars/file/bram.png" })),
        updatePersona: async () => assert.fail("a character card's avatar is never written"),
      },
    });
    const ok = async (response) => {
      assert.equal(response.status, 200, await response.clone().text());
      return response.json();
    };

    const sheet = await ok(await qm.call("GET", "/inventory/:chatId/:ownerId", CHAT));
    assert.equal(sheet.personaAvatarUrl, "/api/avatars/file/bram.png");
    assert.equal(sheet.playerIsCharacter, true);

    await ok(
      await qm.call("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", { ...CHAT, outfitId: "travel" }),
    );
    assert.equal(media.saved.size, 0);

    const { prompt } = await ok(
      await qm.call(
        "POST",
        "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait/prompt-preview",
        { ...CHAT, outfitId: "travel" },
        {},
      ),
    );
    assert.match(prompt, /Bram/);
    assert.match(prompt, /red-bearded/);
    assert.doesNotMatch(prompt, /getvar/);
    qm.release();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("two chats sharing a persona, an avatar the user picked, and an outfit equipped twice never leave a broken or stale avatar", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const media = fakeMedia();
    const original = "/api/avatars/file/aria.png";
    const persona = { name: "Aria", avatarPath: original };
    const writes = [];
    const sheet = (portrait) => ({
      items: [{ id: "hat", name: "Hat", location: "bag", defaultSlot: "head" }],
      outfits: [{ id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: portrait }],
      replaceRealAvatarOnEquip: true,
    });
    const qm = await startQuartermaster({
      files,
      media,
      inventory: { "a:persona": sheet("a-1.png"), "b:persona": sheet("b-1.png") },
      chats: {
        a: { id: "a", personaId: "aria", metadata: {} },
        b: { id: "b", personaId: "aria", metadata: {} },
      },
      resources: {
        listPersonas: async (ids) => ids.map((id) => ({ id, data: { ...persona } })),
        updatePersona: async (_id, patch) => {
          writes.push(patch.avatarPath);
          Object.assign(persona, patch);
        },
      },
    });
    await files.write("portraits/a/a-1.png", "a portrait");
    await files.write("portraits/b/b-1.png", "b portrait");
    const ok = async (response) => assert.equal(response.status, 200, await response.clone().text());
    const at = (chatId) => ({ chatId, ownerId: "persona" });
    const equip = (chatId) =>
      qm
        .call("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", { ...at(chatId), outfitId: "travel" })
        .then(ok);
    const unequip = (chatId) => qm.call("POST", "/inventory/:chatId/:ownerId/unequip-all", at(chatId)).then(ok);
    const isLive = (path) => path === original || (media.saved.has(path) && !media.removed.includes(path));

    // Equipping the outfit already worn adds no persona version.
    await equip("a");
    await equip("a");
    assert.equal(writes.length, 1);

    // Chat B puts its outfit up over A's, then A and B take theirs off in that order.
    await equip("b");
    await unequip("a");
    assert.equal(writes.length, 2, "A leaves B's avatar alone");
    await unequip("b");
    assert.equal(persona.avatarPath, original, "B puts back the real original, not A's removed copy");
    assert.ok(isLive(persona.avatarPath));

    // The user picks a new avatar while an outfit is worn; taking it off keeps their choice.
    await equip("a");
    persona.avatarPath = "/api/avatars/file/aria-new.png";
    await unequip("a");
    assert.equal(persona.avatarPath, "/api/avatars/file/aria-new.png");
    qm.release();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a portrait upload or an outfit delete that doesn't save keeps the old portrait file", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    let refuse = false;
    const qm = await startQuartermaster({
      files,
      inventory: {
        "c:persona": {
          items: [{ id: "hat", name: "Hat", location: "bag", defaultSlot: "head" }],
          outfits: [{ id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: "travel-1.png" }],
        },
      },
      chats: { c: { id: "c", personaId: "aria", metadata: {} } },
      resources: { listPersonas: async (ids) => ids.map((id) => ({ id, data: {} })) },
      acceptUpdate: () => !refuse,
    });
    await files.write("portraits/c/travel-1.png", "old portrait");
    const png = `data:image/png;base64,${Buffer.from("new portrait").toString("base64")}`;
    const kept = async () => (await files.read("portraits/c/travel-1.png").catch(() => null)) !== null;

    refuse = true;
    const upload = await qm.call(
      "POST",
      "/inventory/:chatId/:ownerId/outfits/:outfitId/portrait",
      { ...CHAT, outfitId: "travel" },
      { imageDataUrl: png },
    );
    assert.equal(upload.status, 409, "the upload says it didn't save");
    assert.ok(await kept(), "the saved outfit still points at the old file");
    assert.deepEqual(
      (await readdir(join(dataDir, "package-data", "quartermaster", "portraits", "c"))).sort(),
      ["travel-1.png"],
      "the new file isn't left behind",
    );
    await qm.call("DELETE", "/inventory/:chatId/:ownerId/outfits/:outfitId", { ...CHAT, outfitId: "travel" });
    assert.ok(await kept(), "the outfit is still saved, so its portrait stays");

    refuse = false;
    await qm.call("DELETE", "/inventory/:chatId/:ownerId/outfits/:outfitId", { ...CHAT, outfitId: "travel" });
    assert.ok(!(await kept()), "once the delete saves, the file goes");
    qm.release();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("a persona left on an outfit picture gets its own avatar back once the chat plays a character card", async () => {
  const { dataDir } = await legacyDataFolder();
  try {
    const files = fakeFiles(dataDir);
    const media = fakeMedia();
    const original = "/api/avatars/file/aria.png";
    const persona = { name: "Aria", avatarPath: original };
    const chats = { c: { id: "c", personaId: "aria", player: { id: "aria", library: "persona" }, metadata: {} } };
    const qm = await startQuartermaster({
      files,
      media,
      inventory: {
        "c:persona": {
          items: [{ id: "hat", name: "Hat", location: "bag", defaultSlot: "head" }],
          outfits: [{ id: "travel", name: "Travel", slots: { head: "hat" }, portraitFile: "travel-1.png" }],
          replaceRealAvatarOnEquip: true,
        },
      },
      chats,
      resources: {
        listPersonas: async (ids) => ids.map((id) => ({ id, data: { ...persona } })),
        listCharacters: async (ids) => ids.map((id) => ({ id, data: JSON.stringify({ name: "Bram" }), comment: "" })),
        updatePersona: async (id, patch) => {
          assert.equal(id, "aria");
          Object.assign(persona, patch);
        },
      },
    });
    await files.write("portraits/c/travel-1.png", "travel portrait");
    const at = { ...CHAT, outfitId: "travel" };
    const ok = async (response) => assert.equal(response.status, 200, await response.clone().text());

    await ok(await qm.call("POST", "/inventory/:chatId/:ownerId/outfits/:outfitId/equip", at));
    assert.notEqual(persona.avatarPath, original);
    chats.c.personaId = null;
    chats.c.player = { id: "bram", library: "character" };
    await ok(await qm.call("POST", "/inventory/:chatId/:ownerId/unequip-all", CHAT));
    assert.equal(persona.avatarPath, original, "Aria isn't left on the outfit picture");
    qm.release();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
