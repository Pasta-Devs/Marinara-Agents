// Every package's phone server file on the phone apps' own Engine (#3085). A phone has no Node: the Engine's phone core
// runs in a web view's worker and loads phone-server.js there, not server.mjs. This puts the committed packages on the
// Engine's test bed for that core (e2e/web-core-bed in an Engine checkout at staging) in WebKit, the iPhone's engine,
// and in Chromium, Android's. Each package must activate, and one of its routes must answer. The bed keeps the
// core's files in memory and lets it reach no address but the bed's own stand-in provider.
//   MARINARA_ENGINE_ROOT=<Engine checkout> node --test tests/package-phone-servers.regression.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, webkit } from "playwright";
import { buildPhoneServer, loadPhoneServerTool, PACKAGES_WITHOUT_PHONE_SERVER } from "../scripts/phone-server.mjs";

const packagesRoot = join(dirname(dirname(fileURLToPath(import.meta.url))), "packages");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(packagesRoot, "../../Marinara-Engine"));
const tool = await loadPhoneServerTool(engineRoot);
const { buildCoreBundle, startBed } = await import(pathToFileURL(join(engineRoot, "e2e/web-core-bed/bed.ts")).href);

const packages = [];
for (const id of (await readdir(packagesRoot)).sort()) {
  const path = join(packagesRoot, id, "manifest.json");
  const manifest = existsSync(path) ? JSON.parse(await readFile(path, "utf8")) : null;
  if (manifest?.entrypoints.server) packages.push(manifest);
}

// One route of each package that ships a phone file, and what it answers on an empty install with one character. A turn
// game has no route of its own: the Engine's runs the package's game.
const game = (id) => ({
  method: "POST",
  path: ({ conversation }) => `/api/turn-games/${conversation}/start`,
  body: { gameType: id, seed: 1 },
  check: ({ ok, view }) => assert.deepEqual([ok, view.gameType], [true, id]),
});
const route = (path, check) => ({ method: "GET", path: typeof path === "string" ? () => path : path, check });
const ROUTES = {
  ...Object.fromEntries(
    ["blackjack", "chess", "eightball", "poker", "rock-paper-scissors", "tic-tac-toe", "uno", "wordle"].map((id) => [
      id,
      game(id),
    ]),
  ),
  "gacha-forge": route("/api/gacha-forge/state", (answer) => assert.deepEqual([answer.ok, answer.runs], [true, []])),
  "hierarchical-maps": route("/api/chats/spatial-context/templates", (answer) => assert.deepEqual(answer, [])),
  "long-term-memory": route("/api/long-term-memory/status", (answer) => assert.equal(answer.initialized, true)),
  "memory-nag": route(
    ({ roleplay }) => `/api/memory-nag/participants/${roleplay}`,
    (answer) => assert.equal(answer[0].name, "Bed character"),
  ),
  // Its server asks the Engine's own API for the characters, at the port the Engine answers on.
  "modern-life-sim": route("/api/modern-life-sim/resources", (answer) => {
    assert.deepEqual(answer.problems, []);
    assert.deepEqual(
      answer.cards.map(({ name }) => name),
      ["Bed character"],
    );
  }),
  "otome-forge": route("/api/otome-forge/index", (answer) => assert.deepEqual(answer.index.runs, [])),
  quartermaster: route(
    ({ roleplay }) => `/api/quartermaster/inventory/${roleplay}/persona`,
    (answer) => assert.deepEqual(answer.items, []),
  ),
  "relationship-tracker": route(
    ({ roleplay }) => `/api/relationship-tracker/v1/chats/${roleplay}/relationships`,
    (answer) => assert.deepEqual(answer.relationships, []),
  ),
  saucelings: route("/api/saucelings/state", (answer) => assert.equal(answer.world.schemaVersion, 1)),
  "story-writer": route("/api/story-writer/stories", (answer) => assert.deepEqual(answer, [])),
};

/** Puts the packages into the bed's data folder as the Engine keeps installed ones. */
async function install(files) {
  const put = (path, bytes) => {
    const folders = path.split("/").slice(0, -1);
    folders.forEach((_, index) => files.folders.add(folders.slice(0, index + 1).join("/")));
    files.files.set(path, new Uint8Array(bytes));
  };
  const installed = [];
  for (const manifest of packages) {
    const { id, version } = manifest;
    for (const path of ["manifest.json", ...manifest.files.map((file) => file.path)]) {
      put(`capability-packages/versions/${id}/${version}/${path}`, await readFile(join(packagesRoot, id, path)));
    }
    const state = { status: "active", readiness: "pending", error: null, legacy: false };
    installed.push({ id, version, manifest, installedAt: "2026-12-23T00:00:00.000Z", ...state });
  }
  put("capability-packages/installed.json", Buffer.from(JSON.stringify({ schemaVersion: 1, packages: installed })));
}

const scratch = await realpath(await mkdtemp(join(tmpdir(), "package-phone-servers-")));
after(() => rm(scratch, { recursive: true, force: true }));
before(async () => {
  buildCoreBundle();
  // The bed serves a client build beside the core. Nothing here opens it.
  await writeFile(join(scratch, "index.html"), "<!doctype html><head></head>");
});

for (const browserType of [webkit, chromium]) {
  describe(`the packages on the Engine's phone core in ${browserType.name()}`, () => {
    let bed;
    let browser;
    const chats = {};
    const ask = async (method, path, body) => {
      const response = await fetch(new URL(path, bed.interfaceUrl), {
        method,
        headers: { "x-marinara-csrf": "1", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await response.text();
      assert.equal(response.status, 200, `${method} ${path}: ${text.slice(0, 500)}`);
      return JSON.parse(text);
    };

    before(async () => {
      bed = await startBed({ clientDist: scratch });
      await install(bed.files);
      browser = await browserType.launch();
      const page = await browser.newPage();
      await page.goto(bed.coreUrl);
      const state = page.locator("#state");
      await state.filter({ hasText: /^The Engine's core is ready /u }).waitFor({ timeout: 60_000 });
      const character = await ask("POST", "/api/characters", { data: { name: "Bed character" } });
      for (const mode of ["conversation", "roleplay"]) {
        chats[mode] = (await ask("POST", "/api/chats/", { name: mode, mode, characterIds: [character.id] })).id;
      }
    });
    after(async () => {
      await browser?.close();
      await bed?.close();
    });

    test("every package with server code starts, but the ones listed as unable to", async () => {
      const installed = await ask("GET", "/api/capability-packages/installed");
      assert.deepEqual(
        Object.fromEntries(installed.map(({ id, readiness, error }) => [id, error ?? readiness])),
        Object.fromEntries(packages.map(({ id }) => [id, PACKAGES_WITHOUT_PHONE_SERVER.has(id) ? "pending" : "ready"])),
      );
    });

    for (const { id, entrypoints } of packages) {
      if (!entrypoints.phoneServer) continue;
      test(`${id} answers`, async () => {
        const { method, path, body, check } = ROUTES[id] ?? assert.fail(`Give ${id} a route in this test`);
        check(await ask(method, path(chats), body));
      });
    }
  });
}

test("the Engine's tool makes the same bytes on every build, and its findings stop an unlisted package", async () => {
  // Built where the package builders build: from an entry in a new folder each time.
  const build = async (packageId, source) => {
    const packageRoot = await mkdtemp(join(scratch, "build-"));
    await cp(join(packagesRoot, source, "server.mjs"), join(packageRoot, "server.mjs"));
    return buildPhoneServer({ tool, packageId, packageRoot, entry: join(packageRoot, "server.mjs") });
  };
  for (const id of ["chess", "otome-forge"]) assert.ok((await build(id, id)).equals(await build(id, id)), id);
  await assert.rejects(
    build("not-listed", "slurp2"),
    /not-listed would lose its phone server file[^]*sharp \(imported/u,
  );
  await assert.rejects(build("slurp2", "chess"), /slurp2 is listed as unable to run on a phone/u);
});
