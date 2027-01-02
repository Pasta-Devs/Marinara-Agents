import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runRegressionToCompletion, runWithSafeCleanup } from "./regression-helpers.ts";
import {
  LTM_ONBOARDING_SPRITES,
  ltmOnboardingSpriteUrl,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/onboarding/assets.ts";

type App = {
  listen: (options: { port: number; host: string }) => Promise<unknown>;
  inject: (options: unknown) => Promise<{ statusCode: number; body: string; rawPayload: Buffer }>;
  close: () => Promise<void>;
};

const repoRoot = resolve(dirname(process.argv[1] ?? process.cwd()), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));
const catalogUrl = "https://1.1.1.1/catalog/catalog.json";
const packageManifest = JSON.parse(readFileSync(join(repoRoot, "packages/long-term-memory/manifest.json"), "utf8")) as {
  version: string;
};
const artifactPath = join(repoRoot, `artifacts/long-term-memory-${packageManifest.version}.zip`);
const artifactUrl = `https://1.1.1.1/artifacts/long-term-memory-${packageManifest.version}.zip`;
const artifactBytes = readFileSync(artifactPath);
const originalFetch = globalThis.fetch;
let catalogOnline = true;

process.env.AUTO_CREATE_DEFAULT_CONNECTION = "false";
process.env.LOG_DISABLE_REQUEST_LOGGING = "true";
process.env.LOG_LEVEL = "silent";
process.env.MARINARA_AGENT_CATALOG_URL = catalogUrl;
process.env.MARINARA_LITE = "true";
process.env.NODE_ENV = "test";

function sha256(value: Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

function unzip(args: string[], purpose: string) {
  try {
    return execFileSync("unzip", args, { encoding: "utf8" });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      throw new Error(`Cannot ${purpose}: unzip executable was not found; install unzip and retry.`);
    throw new Error(`Could not ${purpose}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

function snapshot(root: string) {
  const result = new Map<string, Buffer>();
  const visit = (current: string) => {
    if (!existsSync(current)) return;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) visit(path);
      else result.set(relative(root, path), readFileSync(path));
    }
  };
  visit(root);
  return result;
}

function assertSnapshot(root: string, expected: Map<string, Buffer>) {
  const actual = snapshot(root);
  assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort());
  for (const [path, bytes] of expected) assert.deepEqual(actual.get(path), bytes, path);
}

function catalog(artifactManifest: Record<string, unknown>) {
  return {
    schemaVersion: 1,
    generatedAt: "2026-07-18T00:00:00.000Z",
    packages: [
      {
        manifest: artifactManifest,
        category: "misc",
        artifact: { url: artifactUrl, sha256: sha256(artifactBytes), bytes: artifactBytes.byteLength },
      },
    ],
  };
}

async function importEngine<T>(relativePath: string): Promise<T> {
  return import(pathToFileURL(join(engineRoot, relativePath)).href) as Promise<T>;
}

/** The Engine loads packages once its server listens, and answers 503 for a package that is still starting. */
async function startPackages(app: App) {
  await app.listen({ port: 0, host: "127.0.0.1" });
  for (let tries = 0; tries < 300; tries += 1) {
    const status = await app.inject({ method: "GET", url: "/api/long-term-memory/status" });
    if (status.statusCode !== 503) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Long-Term Memory was still starting after 30 seconds");
}

async function main() {
  const artifactManifest = JSON.parse(
    unzip(["-p", artifactPath, "manifest.json"], `read ${artifactPath}/manifest.json`),
  ) as Record<string, unknown>;
  const dataDir = mkdtempSync(join(tmpdir(), "marinara-ltm-installation-"));
  process.env.DATA_DIR = dataDir;
  process.env.MARINARA_ENV_FILE = join(dataDir, ".env");
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!catalogOnline) throw new Error("LTM installation fixture is offline");
    if (url === catalogUrl)
      return new Response(JSON.stringify(catalog(artifactManifest)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    if (url === artifactUrl) return new Response(artifactBytes, { status: 200 });
    throw new Error(`Unexpected installation URL: ${url}`);
  }) as typeof fetch;
  // An install that already has memories: 1.7.0 and older kept them in the data folder's long-term-memory folder.
  const legacyRoot = join(dataDir, "long-term-memory");
  const legacyNotePath = join(legacyRoot, "vault/world/world_before_update.json");
  mkdirSync(dirname(legacyNotePath), { recursive: true });
  writeFileSync(
    legacyNotePath,
    `${JSON.stringify({
      id: "world_before_update",
      title: "Before the update",
      type: "world",
      status: "active",
      modes: ["roleplay"],
      scope: { characterIds: ["character-a"] },
      tags: [],
      keywords: ["update"],
      links: [],
      sections: { facts: { text: "This memory was saved before the update.", updatedAt: "2026-07-17T00:00:00.000Z" } },
      createdAt: "2026-07-17T00:00:00.000Z",
      updatedAt: "2026-07-17T00:00:00.000Z",
      version: 1,
    })}\n`,
  );
  const legacyBefore = snapshot(legacyRoot);
  let app: App | null = null;
  await runWithSafeCleanup(
    "LTM installation",
    async () => {
      const { capabilityPackageManager } = await importEngine<{
        capabilityPackageManager: {
          install(id: string, expectedVersion: string, expectedArtifactSha256: string): Promise<{ version: string }>;
          uninstall(id: string): Promise<unknown>;
        };
      }>("packages/server/src/services/capability-packages/package-manager.service.ts");
      const { buildApp } = await importEngine<{ buildApp(): Promise<App> }>("packages/server/src/app.ts");
      assert.equal(artifactManifest.id, "long-term-memory");
      assert.equal(artifactManifest.version, packageManifest.version);
      const installed = await capabilityPackageManager.install(
        "long-term-memory",
        packageManifest.version,
        sha256(artifactBytes),
      );
      assert.equal(installed.version, artifactManifest.version);
      catalogOnline = false;
      app = await buildApp();
      await startPackages(app);
      assert.equal((await app.inject({ method: "GET", url: "/api/long-term-memory/status" })).statusCode, 200);
      // The first start copied the old folder into the package's own folder and left the old folder as it was.
      const durableRoot = join(dataDir, "package-data/long-term-memory/long-term-memory");
      assert.deepEqual(
        readFileSync(join(durableRoot, "vault/world/world_before_update.json")),
        legacyBefore.get(join("vault", "world", "world_before_update.json")),
      );
      assert.equal(
        (await app.inject({ method: "GET", url: "/api/long-term-memory/notes/world_before_update" })).statusCode,
        200,
        "a memory saved before the update must still be there",
      );
      assertSnapshot(legacyRoot, legacyBefore);
      // The client names exactly the pictures the package ships, and the Engine serves each one byte for byte.
      const spriteDir = join(repoRoot, "packages/long-term-memory/assets/onboarding");
      assert.deepEqual(readdirSync(spriteDir).sort(), LTM_ONBOARDING_SPRITES.map((sprite) => `${sprite}.webp`).sort());
      for (const sprite of LTM_ONBOARDING_SPRITES) {
        const served = await app.inject({
          method: "GET",
          url: ltmOnboardingSpriteUrl(sprite, packageManifest.version),
        });
        assert.equal(served.statusCode, 200, sprite);
        assert.deepEqual(served.rawPayload, readFileSync(join(spriteDir, `${sprite}.webp`)), sprite);
      }
      // agents.json is in the archive but is not a declared asset, so the Engine refuses to serve it.
      assert.equal(
        (
          await app.inject({
            method: "GET",
            url: "/api/capability-packages/long-term-memory/assets/agents.json",
          })
        ).statusCode,
        404,
      );
      const note = {
        id: "world_artifact_lifecycle",
        title: "Artifact lifecycle fixture",
        type: "world",
        status: "active",
        modes: ["roleplay"],
        scope: { characterIds: ["character-a"] },
        tags: ["artifact_lifecycle"],
        keywords: ["artifact", "lifecycle"],
        links: [],
        sections: {
          facts: {
            text: "Exact artifact lifecycle fact survives uninstall and reinstall.",
            updatedAt: "2026-07-18T00:00:00.000Z",
          },
        },
      };
      const created = await app.inject({
        method: "POST",
        url: "/api/long-term-memory/notes",
        headers: { "x-marinara-csrf": "1" },
        payload: note,
      });
      assert.equal(created.statusCode, 201, created.body);
      assertSnapshot(legacyRoot, legacyBefore);
      const beforeRestart = snapshot(durableRoot);
      await app.close();
      app = null;
      app = await buildApp();
      await startPackages(app);
      assert.equal(
        (await app.inject({ method: "GET", url: "/api/long-term-memory/notes/world_artifact_lifecycle" })).statusCode,
        200,
      );
      assertSnapshot(durableRoot, beforeRestart);
      const legacyStatePath = join(durableRoot, "indexes/state.json");
      const legacyState = JSON.parse(readFileSync(legacyStatePath, "utf8"));
      writeFileSync(
        legacyStatePath,
        JSON.stringify({ ...legacyState, lastPublishedGenerationId: "legacy-generation" }),
      );
      const backup = await app.inject({
        method: "POST",
        url: "/api/backup/download",
        headers: { "x-marinara-csrf": "1" },
      });
      assert.equal(backup.statusCode, 200, backup.body);
      const backupPath = join(dataDir, "ltm-installation-backup.zip");
      mkdirSync(dirname(backupPath), { recursive: true });
      writeFileSync(backupPath, backup.rawPayload);
      assert.match(
        unzip(["-Z1", backupPath], `inspect ${backupPath}`),
        /package-data\/long-term-memory\/long-term-memory\/vault\/world\/world_artifact_lifecycle\.json/u,
      );
      await app.close();
      app = null;
      const afterMigration = snapshot(durableRoot);
      await capabilityPackageManager.uninstall("long-term-memory");
      assert.ok(!existsSync(join(dataDir, "capability-packages/versions/long-term-memory")));
      assertSnapshot(durableRoot, afterMigration);
      catalogOnline = true;
      const reinstalled = await capabilityPackageManager.install(
        "long-term-memory",
        packageManifest.version,
        sha256(artifactBytes),
      );
      assert.equal(reinstalled.version, artifactManifest.version);
      catalogOnline = false;
      app = await buildApp();
      await startPackages(app);
      assert.equal((await app.inject({ method: "GET", url: "/api/long-term-memory/status" })).statusCode, 200);
      assertSnapshot(durableRoot, afterMigration);
      assertSnapshot(legacyRoot, legacyBefore);
    },
    [
      () => app?.close(),
      () => {
        globalThis.fetch = originalFetch;
      },
      () => rmSync(dataDir, { recursive: true, force: true }),
    ],
  );
  console.log(
    `Long-Term Memory ${packageManifest.version} installation: install, copy of the old memory folder, served pictures, offline restart, backup inclusion, uninstall, reinstall, and durable-byte preservation ok`,
  );
}

export const completion = runRegressionToCompletion("long-term-memory-installation", main);
void completion.catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
});
