// Quartermaster's server against a fake Engine host; the server itself is real.
// - Item picture route on an Android app install (#2358). The Engine there refuses the device's own requests without
//   the app's local secret, so reading the connections and painting failed with 401. Only the Engine's two loopback
//   answers are faked.
// - Pictures in the package's own folder (0.2.0). activate() copies gallery/quartermaster into api.files once, before
//   anything reads it, keeps the old folder, and refuses to start when the copy fails rather than start without them.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fakePackageFiles as fakeFiles, listFiles } from "./fixtures/quartermaster-files.mjs";

const SECRET = "e5".repeat(32);
const LEGACY_FOLDER = "gallery/quartermaster";
const manifest = JSON.parse(
  await readFile(new URL("../packages/quartermaster/manifest.json", import.meta.url), "utf8"),
);

async function readTree(folder) {
  const tree = {};
  for (const path of await listFiles(folder)) tree[path] = await readFile(join(folder, path), "utf8");
  return tree;
}

// Activates the real server. `log` records the order of adoption and registrations.
async function startQuartermaster({ files, inventory = {}, log = [] }) {
  const documents = new Map(
    Object.entries(inventory).map(([id, data]) => [id, { id, revision: 1, data: structuredClone(data) }]),
  );
  const routes = new Map();
  const { activate } = await import("../packages/quartermaster/server.mjs");
  const release = await activate({
    dataDir: "unused",
    api: {
      runtime: {
        persistence: {
          documents: {
            getById: async (_packageId, id) => documents.get(id) ?? null,
            create: async (doc) => void documents.set(doc.id, { ...doc, revision: 1 }),
            update: async (doc) => void documents.set(doc.id, { ...doc, revision: documents.get(doc.id).revision + 1 }),
          },
          withChatLock: (_chatId, operation) => operation(),
          getChat: async () => null,
        },
        resources: {},
        logger: { debug() {}, info() {}, warn() {}, error() {} },
      },
      files: files && {
        ...files,
        adoptLegacyFolder: (...args) => {
          log.push("adopt");
          return files.adoptLegacyFolder(...args);
        },
      },
      registerService: () => {
        log.push("service");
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
  return { call, release, documents };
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
  assert.ok(manifest.capabilityApi.major === 1 && manifest.capabilityApi.minor >= 866);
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
    // An Engine without api.files is refused too, with the reason.
    await assert.rejects(startQuartermaster({ files: undefined }), /Capability API 1\.866/);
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
