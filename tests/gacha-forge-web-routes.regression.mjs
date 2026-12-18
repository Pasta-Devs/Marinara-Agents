// Gacha Forge 1.29.0 moved its JSON routes from registerPrivilegedRoutes (Fastify) onto api.registerRoutes, which since
// Capability API 1.868 hands a web route the parsed body and query and sends a returned value as JSON. Rebuilt from the
// bundle ledger, 1.28.0 and 1.28.0 with only that move must register the same routes and answer each one the same way.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { loadGachaBundlePatches, swapGachaBundleText } from "../scripts/gacha-forge-bundle-patches.mjs";
import { emptyPackageFileApi } from "./fixtures/package-files.mjs";

const packageRoot = new URL("../packages/gacha-forge/", import.meta.url);
const { patches } = (await loadGachaBundlePatches(packageRoot)).files["server.mjs"];
const move = patches.findIndex((patch) => patch.version === "1.29.0");
assert.notEqual(move, -1, "the ledger records the 1.29.0 route move");
// Undo every edit from the move on, newest first, to reach 1.28.0, then redo only the move.
let fastifyServer = await readFile(new URL("server.mjs", packageRoot), "utf8");
for (const { edits } of patches.slice(move).toReversed())
  for (const edit of edits.toReversed()) fastifyServer = swapGachaBundleText(fastifyServer, edit.replace, edit.find);
let webServer = fastifyServer;
for (const edit of patches[move].edits) webServer = swapGachaBundleText(webServer, edit.find, edit.replace);

const directory = await mkdtemp(join(tmpdir(), "gacha-forge-web-routes-"));
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => {
  throw new Error("This regression contacts no Engine or provider");
};
// Answers carry times, such as the Vigor clock, and the servers keep Date.now from activation: both read one instant.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-18T12:00:00Z") });
const cleanups = [];
after(async () => {
  for (const cleanup of cleanups) cleanup();
  mock.timers.reset();
  globalThis.fetch = originalFetch;
  await rm(directory, { recursive: true, force: true });
});

/** Activates a server.mjs on a store holding one world, with the given route registration members. */
async function activate(name, source, routeApi) {
  const file = join(directory, `${name}.mjs`);
  await writeFile(file, source);
  const docs = new Map();
  const seed = (id, kind, data) => docs.set(id, { id, packageId: "gacha-forge", kind, name: id, revision: 1, data });
  seed("index", "index", {
    activeRunId: "world",
    runs: [{ runId: "world", name: "Fixture", scenario: "A harbour town.", protagonist: { name: "Mari" } }],
  });
  seed("world:session", "session", {
    account: { level: 20, xp: 0 },
    roster: {},
    wallet: { funds: 1000, aether: 1000, vigor: 60 },
    progress: {},
  });
  const documents = {
    getById: async (_packageId, id) => structuredClone(docs.get(id) ?? null),
    list: async (_packageId, kind) => structuredClone([...docs.values()].filter((doc) => !kind || doc.kind === kind)),
    create: async (doc) => {
      docs.set(doc.id, { ...structuredClone(doc), revision: 1 });
      return structuredClone(docs.get(doc.id));
    },
    update: async (doc) => {
      const old = docs.get(doc.id);
      if (!old || old.revision !== doc.expectedRevision) return null;
      const saved = { ...old, ...structuredClone(doc), revision: old.revision + 1 };
      delete saved.expectedRevision;
      docs.set(doc.id, saved);
      return structuredClone(saved);
    },
    remove: async (_packageId, id, revision) => docs.get(id)?.revision === revision && docs.delete(id),
  };
  const { activate: start } = await import(pathToFileURL(file).href);
  const silent = () => {};
  cleanups.push(
    await start({
      package: { id: "gacha-forge", version: "fixture" },
      api: {
        runtime: {
          persistence: { documents, transaction: (operation) => operation({ documents }) },
          logger: { info: silent, warn: silent, error: silent, debug: silent },
          json: { parseJsonish: JSON.parse },
          languageModels: {
            resolveForRequest: async () => {
              throw new Error("This regression makes no model call");
            },
          },
        },
        ...emptyPackageFileApi,
        ...routeApi,
      },
    }),
  );
}

// 1.28.0: two file routes on api.registerRoutes, the JSON routes on Fastify, called with (request, reply).
const fastifyRoutes = [];
await activate("fastify", fastifyServer, {
  registerRoutes: async (list) => {
    for (const route of list) fastifyRoutes.push({ method: route.method, path: route.path, web: true });
    return () => {};
  },
  registerPrivilegedRoutes: async (register, { prefix }) => {
    assert.equal(prefix, "/api/gacha-forge");
    const add = (method) => (path, handler) =>
      fastifyRoutes.push({ method, path, call: (request) => handler(request, {}) });
    await register({ get: add("GET"), post: add("POST") });
    return () => {};
  },
});

// 1.29.0: one api.registerRoutes call, and no Fastify; the Engine calls a web route with a Request and the context.
const webRoutes = [];
let webRegistrations = 0;
await activate("web", webServer, {
  registerRoutes: async (list, { prefix }) => {
    assert.equal(prefix, "/api/gacha-forge");
    webRegistrations += 1;
    for (const route of list)
      webRoutes.push({
        method: route.method,
        path: route.path,
        call: ({ body, query, params }) =>
          route.handler(new Request(`http://127.0.0.1/api/gacha-forge${route.path}`, { method: route.method }), {
            params,
            query,
            body,
          }),
      });
    return () => {};
  },
});

test("every route keeps its method, path and place, and all of them are web routes", () => {
  assert.equal(webRegistrations, 1, "one api.registerRoutes call registers every route");
  assert.deepEqual(
    webRoutes.map(({ method, path }) => `${method} ${path}`),
    fastifyRoutes.map(({ method, path }) => `${method} ${path}`),
  );
  assert.ok(fastifyRoutes.filter((route) => !route.web).length > 100, "the JSON routes were on Fastify");
});

test("each JSON route answers what its Fastify route answered, for every body and query", async () => {
  const requests = [
    { query: {} },
    { query: { light: "1", timeZone: "Asia/Tokyo" } },
    { query: {}, body: {} },
    { query: {}, body: { runId: "missing", timeZone: "Europe/Warsaw" } },
    { query: { timeZone: "Pacific/Kiritimati" }, body: { runId: "missing" } },
    { query: {}, body: { runId: "world", timeZone: "Pacific/Kiritimati" } },
    { query: {}, body: "plain text" },
  ];
  const settle = async (call) => {
    try {
      return { answer: await call() };
    } catch (error) {
      return { error: String(error?.message ?? error) };
    }
  };
  let compared = 0;
  for (const [index, route] of fastifyRoutes.entries()) {
    if (route.web) continue;
    for (const shape of requests) {
      if (route.method === "GET" && "body" in shape) continue;
      const request = () => ({ params: {}, ...structuredClone(shape) });
      const before = await settle(() => route.call(request()));
      const now = await settle(() => webRoutes[index].call(request()));
      const label = `${route.method} ${route.path} ${JSON.stringify(shape)}`;
      // Fastify sent a string as text and the Engine sends it as JSON, so no route may answer with one.
      assert.notEqual(typeof now.answer, "string", label);
      assert.ok(!(now.answer instanceof Response) && !ArrayBuffer.isView(now.answer), label);
      assert.deepEqual(now, before, label);
      compared += 1;
    }
  }
  assert.ok(compared > 500, `compared ${compared} answers`);
});
