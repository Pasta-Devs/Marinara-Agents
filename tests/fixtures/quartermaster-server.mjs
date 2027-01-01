// A fake Engine host for Quartermaster's real server: documents, routes, services, media and chats.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPackageFiles } from "./package-files.mjs";

export function fakeMedia() {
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

// A fake card Wardrobe host shaped like the Engine's (capability-wardrobe.service.ts): cards map a card id to its
// items ({ id, name, kind, description, summary?, default?, pictures? }), picks map "<chatId>|<cardId>" to
// { outfitId?, formId?, outfitOff? }. active() resolves as resolveActiveWardrobe does: the pick, then outfitOff
// (nothing), then the default, which a worn Form with prose hides. setActive checks its options as the Engine does.
// Every call is logged in `calls` as [method, ...args]; setTags, addItem and updateItem are card writes and are
// logged too (Quartermaster must never make them). `delay` (ms) slows active and setActive; `failSetActive` makes
// setActive throw that message.
export function fakeWardrobe({ cards = {}, picks = {}, delay = 0, failSetActive = null } = {}) {
  const calls = [];
  const wait = () => (delay ? new Promise((resolve) => setTimeout(resolve, delay)) : Promise.resolve());
  const itemsOf = (cardId) => cards[cardId] ?? [];
  const view = (item) => ({
    summary: "",
    pictures: [],
    tags: [],
    triggerTags: [],
    spriteFolder: null,
    ...structuredClone(item),
  });
  const write = (method) =>
    async function (...args) {
      calls.push([method, ...args]);
      throw new Error(`[capability] wardrobe.${method}: a fake card write`);
    };
  return {
    calls,
    cards,
    picks,
    async list(cardId) {
      calls.push(["list", cardId]);
      return itemsOf(cardId).map(view);
    },
    async readPicture(cardId, itemId, index) {
      calls.push(["readPicture", cardId, itemId, index]);
      const item = itemsOf(cardId).find((entry) => entry.id === itemId);
      return item?.pictures?.[index]
        ? { mimeType: "image/png", base64: Buffer.from(`picture ${itemId} ${index}`).toString("base64") }
        : null;
    },
    async active(cardId, { chatId }) {
      calls.push(["active", cardId, { chatId }]);
      await wait();
      const pick = picks[`${chatId}|${cardId}`] ?? {};
      const items = itemsOf(cardId);
      const form = items.find((item) => item.kind === "form" && item.id === pick.formId) ?? null;
      let outfit = null;
      let isDefault = false;
      // A pick naming a deleted outfit falls back to the default, as resolveActiveWardrobe does.
      if (pick.outfitId) outfit = items.find((item) => item.kind === "outfit" && item.id === pick.outfitId) ?? null;
      if (!outfit && !pick.outfitOff && !(form && form.description)) {
        outfit = items.find((item) => item.kind === "outfit" && item.default === true) ?? null;
        isDefault = Boolean(outfit);
      }
      return {
        outfit: outfit && view(outfit),
        form: form && view(form),
        ...(isDefault && { outfitIsDefault: true }),
        ...(pick.outfitOff && { outfitOff: true }),
      };
    },
    async setActive(cardId, options) {
      calls.push(["setActive", cardId, structuredClone(options)]);
      await wait();
      if (failSetActive) throw new Error(failSetActive);
      const items = itemsOf(cardId);
      if (!items.length && !cards[cardId])
        throw new Error(`[capability] wardrobe.setActive: owner ${cardId} was not found`);
      for (const [field, kind] of [
        ["outfitId", "outfit"],
        ["formId", "form"],
      ]) {
        const id = options[field];
        if (id != null && !items.some((item) => item.id === id && item.kind === kind)) {
          throw new Error(`[capability] wardrobe.setActive: ${field} must name an existing ${kind} item`);
        }
      }
      if (options.outfitOff !== undefined && options.outfitOff !== true) {
        throw new Error("[capability] wardrobe.setActive: outfitOff must be true when given");
      }
      if (options.outfitOff && typeof options.outfitId === "string") {
        throw new Error("[capability] wardrobe.setActive: pass outfitOff or an outfitId, not both");
      }
      const key = `${options.chatId}|${cardId}`;
      const pick = { ...(picks[key] ?? {}) };
      if (options.outfitOff) {
        delete pick.outfitId;
        pick.outfitOff = true;
      } else if (options.outfitId !== undefined) {
        delete pick.outfitOff;
        if (options.outfitId === null) delete pick.outfitId;
        else pick.outfitId = options.outfitId;
      }
      if (options.formId !== undefined) {
        if (options.formId === null) delete pick.formId;
        else pick.formId = options.formId;
      }
      picks[key] = pick;
    },
    setTags: write("setTags"),
    addItem: write("addItem"),
    updateItem: write("updateItem"),
  };
}

// Activates the real server, with no data folder. `log` records the order of adoption and registrations; `media: null`
// is an Engine without api.media.
export async function startQuartermaster({
  files,
  media = fakeMedia(),
  inventory = {},
  log = [],
  chats = {},
  resources = {},
  // Return false to have the next documents.update lose a revision race (the Engine answers null).
  acceptUpdate = () => true,
  // Extra api.runtime members (languageModels, getAgentConfig, json) for routes that call a model.
  runtime = {},
  // Collects every logger.warn line, formatted like the Engine's ("%s" and "%d" filled in).
  warnings = [],
  // Collects every logger.debug line, as warnings does.
  debugs = [],
  // Extra api.runtime.persistence members (patchChatMetadata).
  persistenceExtra = {},
}) {
  const documents = new Map(
    Object.entries(inventory).map(([id, data]) => [id, { id, revision: 1, data: structuredClone(data) }]),
  );
  const routes = new Map();
  const services = new Map();
  // The narrator feed contributor (api.registerPromptContext), for tests that read it.
  const promptContexts = [];
  const { activate } = await import("../../packages/quartermaster/server.mjs");
  const release = await activate({
    api: {
      runtime: {
        persistence: {
          documents: {
            // A copy, as a real store returns: a route's edits never reach another reader's state.
            getById: async (_packageId, id) => structuredClone(documents.get(id) ?? null),
            list: async (_packageId, kind) =>
              [...documents.values()]
                .filter((doc) => kind === undefined || doc.kind === kind)
                .map((doc) => structuredClone(doc)),
            // JSON copies, as the Engine stores them: no two fields share one array.
            create: async (doc) => void documents.set(doc.id, JSON.parse(JSON.stringify({ ...doc, revision: 1 }))),
            update: async (doc) => {
              if (doc.expectedRevision !== documents.get(doc.id).revision || !acceptUpdate(doc)) return null;
              // An update keeps the record's kind, as the Engine's does.
              const next = JSON.parse(
                JSON.stringify({
                  kind: documents.get(doc.id).kind,
                  ...doc,
                  revision: documents.get(doc.id).revision + 1,
                }),
              );
              documents.set(doc.id, next);
              return next;
            },
            // As the Engine's: false when the revision given is no longer the record's.
            remove: async (_packageId, id, expectedRevision) => {
              if (expectedRevision !== undefined && documents.get(id)?.revision !== expectedRevision) return false;
              return documents.delete(id);
            },
          },
          withChatLock: (_chatId, operation) => operation(),
          getChat: async (chatId) => chats[chatId] ?? null,
          updateChatMetadata: async ({ chatId, metadata }) => void (chats[chatId].metadata = metadata),
          ...persistenceExtra,
        },
        resources,
        ...runtime,
        logger: {
          debug: (format, ...args) => void debugs.push(String(format).replace(/%[sd]/gu, () => String(args.shift()))),
          info() {},
          warn: (format, ...args) => void warnings.push(String(format).replace(/%[sd]/gu, () => String(args.shift()))),
          error() {},
        },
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
      registerPromptContext: (contributor) => {
        promptContexts.push(contributor);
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
  return { call, release, documents, services, chats, promptContext: (input) => promptContexts[0](input) };
}

// Runs `run` with a started Quartermaster that has its own package folder and one chat, "c".
export async function withQuartermaster(options, run) {
  const dataDir = await mkdtemp(join(tmpdir(), "quartermaster-slots-"));
  const qm = await startQuartermaster({
    files: createPackageFiles(dataDir, { packageId: "quartermaster" }),
    chats: { c: { id: "c", personaId: "aria", metadata: {} } },
    ...options,
  });
  try {
    await run(qm);
  } finally {
    qm.release();
    await rm(dataDir, { recursive: true, force: true });
  }
}

// One tracker turn on chat "c": prepareContext, then finalizeResult with `data` as the model's reply. `text` is the
// latest message the model read (the Engine's mainResponse).
export async function trackerTurn(qm, data, text = "") {
  const tracker = qm.services.get("agent-runtime:quartermaster");
  const context = { chatId: "c", chatMode: "roleplay", recentMessages: [], mainResponse: text };
  const preparedContext = await tracker.prepareContext({ context });
  await tracker.finalizeResult({
    context,
    preparedContext,
    result: { success: true, data },
  });
  return preparedContext;
}
