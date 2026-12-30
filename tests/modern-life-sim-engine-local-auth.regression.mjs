// Modern Life Sim on an Android app install (#2358). The Engine there refuses the device's own requests without the
// app's local secret, so the loopback client's reads and paints failed with 401. The committed server.mjs runs with a
// fake host; only the Engine's answers are faked. HOST can point the client at another address, which never gets it.
// The committed bundle must also be what its bundle-patches.json replays, so a forge kit change is rebuilt into it.
// The Engine's port comes from PORT, as the Engine reads it, and never from the request.
// The client's own requests carry the header the Engine wants beside admin access saved in a browser, and the loading
// screen shows why the game could not load, with a way to try again (#3155).
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { rebuildGachaBundles } from "../scripts/gacha-forge-bundle-patches.mjs";

const SECRET = "a7".repeat(32);
const names = ["MARINARA_ANDROID_SECRET", "MARINARA_ANDROID_SECRET_FILE", "ADMIN_SECRET", "PORT", "HOST"];
const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
const directory = await mkdtemp(join(tmpdir(), "modern-life-sim-local-auth-"));
after(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await rm(directory, { recursive: true, force: true });
});
const { createService } = await import("../packages/modern-life-sim/server.mjs");

/** The `GET /resources` route's Engine requests, with the environment the package reads. */
async function resourceRequests(env) {
  for (const name of names) delete process.env[name];
  process.env.MARINARA_ANDROID_SECRET_FILE = join(directory, "no-secret-file");
  Object.assign(process.env, env);
  const sent = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: new URL(url), headers: { ...init.headers } });
    return Response.json([]);
  };
  try {
    const quiet = () => {};
    const service = createService({
      runtime: { persistence: { documents: {} }, logger: { debug: quiet, info: quiet, warn: quiet, error: quiet } },
    });
    const handlers = new Map();
    service.routes(
      Object.fromEntries(
        ["get", "post", "put", "patch", "delete"].map((method) => [
          method,
          (path, handler) => handlers.set(path, handler),
        ]),
      ),
    );
    // On a phone a request's socket names port 80, and the Engine still answers its own API on PORT (#3085).
    const request = { headers: {}, url: "/resources", raw: { socket: { localPort: 80 } } };
    const resources = await handlers.get("/resources")(request, { code() {} });
    assert.deepEqual(resources.problems, [], JSON.stringify(resources.problems));
    return sent;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("every Engine request carries the local secret beside the admin secret, and only on this device", async () => {
  const local = await resourceRequests({ PORT: "7860", MARINARA_ANDROID_SECRET: SECRET, ADMIN_SECRET: "admin" });
  assert.ok(local.length >= 5, "personas, cards, groups, connections and the style profiles");
  assert.ok(local.some(({ url }) => url.pathname === "/api/app-settings/ui"));
  for (const { url, headers } of local) {
    assert.equal(url.origin, "http://127.0.0.1:7860");
    assert.equal(headers["x-marinara-android-secret"], SECRET, url.pathname);
    assert.equal(headers["X-Admin-Secret"], "admin", url.pathname);
    assert.equal(headers.accept, "application/json");
  }
  const lan = await resourceRequests({ PORT: "7860", HOST: "192.168.1.20", MARINARA_ANDROID_SECRET: SECRET });
  assert.ok(lan.length >= 5);
  for (const { url, headers } of lan) {
    assert.equal(url.origin, "http://192.168.1.20:7860");
    assert.equal(headers["x-marinara-android-secret"], undefined, "another address never gets the secret");
  }
  const [{ url }] = await resourceRequests({});
  assert.equal(url.origin, "http://127.0.0.1:7860", "the Engine's port when PORT is not set");
  // Without a secret the requests are as they were.
  for (const { headers } of await resourceRequests({ PORT: "7860" }))
    assert.deepEqual(headers, { accept: "application/json" });
});

/** The committed client.js in a page with only what loading the title and drawing the loading screen touch. */
async function openClient(respond) {
  const sent = [];
  const context = vm.createContext({
    AbortController,
    AbortSignal,
    addEventListener() {},
    HTMLElement: class {},
    clearInterval,
    clearTimeout,
    customElements: { define() {}, get() {} },
    document: { addEventListener() {}, documentElement: {}, head: { appendChild() {} }, visibilityState: "visible" },
    fetch: async (url, init) => {
      sent.push({ url, method: init.method, headers: { ...init.headers } });
      return respond(url);
    },
    localStorage: { getItem: () => null, setItem() {} },
    setInterval,
    setTimeout,
  });
  context.window = context;
  vm.runInContext(await readFile(new URL("../packages/modern-life-sim/client.js", import.meta.url), "utf8"), context);
  const run = (code) => vm.runInContext(code, context);
  const loading = () => {
    context.page = { isNarrow: () => false, renderOverlay() {}, classList: { toggle() {} } };
    run("ModernLifeSimElement.prototype.renderView.call(page)");
    return context.page.innerHTML;
  };
  return { sent, run, loading };
}

test("reads from another device carry the header that admin access needs, and a refusal is shown with a retry", async () => {
  let refused = true;
  const client = await openClient((url) =>
    refused
      ? Response.json({ error: "Invalid or missing X-Admin-Secret header" }, { status: 403 })
      : Response.json(url.endsWith("/lives") ? { lives: [] } : {}),
  );
  assert.doesNotMatch(client.loading(), /TRY AGAIN/, "only the logo while it loads");
  await client.run("loadTitle()");
  assert.ok(client.sent.some(({ method, url }) => method === "GET" && url === "/api/modern-life-sim/lives"));
  for (const { url, headers } of client.sent) assert.equal(headers["x-marinara-csrf"], "1", url);
  assert.match(client.loading(), /needs Marinara.{1,5}s admin secret/);
  assert.match(client.loading(), /<button[^>]*data-do="title">TRY AGAIN/);
  refused = false;
  await client.run("loadTitle()");
  assert.equal(client.run("S.view"), "title", "trying again opens the title screen");
});

test("a server that is gone, has no routes for the game or sends a web page ends in an error", async () => {
  for (const [respond, shown] of [
    [() => Promise.reject(new TypeError("Failed to fetch")), /Marinara isn.{1,5}t answering/],
    [() => new Response("", { status: 502 }), /Marinara isn.{1,5}t answering/],
    [() => Response.json({ error: "Not Found" }, { status: 404 }), /server part isn.{1,5}t running/],
    [() => new Response("<html>Sign in</html>"), /something else instead of your lives/],
  ]) {
    const client = await openClient(respond);
    await client.run("loadTitle()");
    assert.equal(client.run("S.view"), "loading");
    assert.match(client.loading(), shown);
    assert.match(client.loading(), /TRY AGAIN/);
  }
});

test("the committed bundles are the replay of bundle-patches.json on the current forge kit", async () => {
  const root = join(directory, "replay");
  const packageRoot = join(root, "packages/modern-life-sim");
  await mkdir(packageRoot, { recursive: true });
  const bundles = ["client.js", "server.mjs"];
  for (const file of [...bundles, "bundle-patches.json"]) {
    await cp(new URL(`../packages/modern-life-sim/${file}`, import.meta.url), join(packageRoot, file));
  }
  await cp(new URL("../sources/forge-kit/", import.meta.url), join(root, "sources/forge-kit"), { recursive: true });
  const committed = await Promise.all(bundles.map((file) => readFile(join(packageRoot, file))));
  await rebuildGachaBundles(pathToFileURL(`${packageRoot}/`));
  for (const [index, file] of bundles.entries())
    assert.ok((await readFile(join(packageRoot, file))).equals(committed[index]), `rebuild Modern Life Sim: ${file}`);
});
