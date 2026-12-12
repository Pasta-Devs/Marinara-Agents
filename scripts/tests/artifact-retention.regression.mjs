import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { uncataloguedArtifacts, writeCatalogFamily } from "../catalog-lanes.mjs";

// artifacts/ keeps the zips a catalog on the branch or on main names, plus each held-back package's current
// build (pixelforge, from scripts/catalog-incomplete.mjs). validate-catalog.mjs fails on any other file, and
// writeCatalogFamily deletes them, so a release leaves only what the Engine can ask for.

function entry(version) {
  return {
    manifest: {
      schemaVersion: 1,
      id: "alpha",
      name: "Alpha",
      version,
      engine: { min: "2.3.0", maxExclusive: "3.0.0" },
    },
    artifact: {
      url: `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/alpha-${version}.zip`,
    },
  };
}

async function writeCatalog(root, version) {
  await mkdir(join(root, "catalog"), { recursive: true });
  const catalog = { schemaVersion: 1, generatedAt: "2026-01-01T00:00:00.000Z", packages: [entry(version)] };
  await writeFile(join(root, "catalog/catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);
}

const root = await mkdtemp(join(tmpdir(), "agents-artifact-retention-"));
try {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
  git("init", "-q");
  // main's catalog names alpha 1.0.0.
  await writeCatalog(root, "1.0.0");
  git("add", "catalog");
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "-m",
    "main",
  );
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  // The branch's own catalog names alpha 1.0.1.
  await writeCatalog(root, "1.0.1");
  await mkdir(join(root, "packages/pixelforge"), { recursive: true });
  await writeFile(
    join(root, "packages/pixelforge/manifest.json"),
    JSON.stringify({ id: "pixelforge", version: "0.2.0" }),
  );
  await mkdir(join(root, "artifacts"));
  for (const name of [
    "alpha-0.9.0.zip",
    "alpha-1.0.0.zip",
    "alpha-1.0.1.zip",
    "pixelforge-0.1.0.zip",
    "pixelforge-0.2.0.zip",
  ]) {
    await writeFile(join(root, "artifacts", name), "zip");
  }

  // Named by main, named by the branch, or the held-back package's current build: kept. The rest fails.
  assert.deepEqual(await uncataloguedArtifacts(root), {
    unnamed: ["alpha-0.9.0.zip", "pixelforge-0.1.0.zip"],
    mainChecked: true,
  });

  // A release of alpha 1.0.2 deletes the zips nothing names any more and keeps the one main still serves.
  await writeFile(join(root, "artifacts/alpha-1.0.2.zip"), "zip");
  await writeCatalogFamily(root, {
    schemaVersion: 1,
    generatedAt: "2026-01-01T00:00:00.000Z",
    packages: [entry("1.0.2")],
  });
  assert.deepEqual((await readdir(join(root, "artifacts"))).sort(), [
    "alpha-1.0.0.zip",
    "alpha-1.0.2.zip",
    "pixelforge-0.2.0.zip",
  ]);

  // Without origin/main the files only main names cannot be judged: they are listed, and a build deletes nothing.
  git("update-ref", "-d", "refs/remotes/origin/main");
  await writeFile(join(root, "artifacts/alpha-0.9.0.zip"), "zip");
  assert.deepEqual(await uncataloguedArtifacts(root), {
    unnamed: ["alpha-0.9.0.zip", "alpha-1.0.0.zip"],
    mainChecked: false,
  });
  await writeCatalogFamily(root, {
    schemaVersion: 1,
    generatedAt: "2026-01-01T00:00:00.000Z",
    packages: [entry("1.0.2")],
  });
  assert.equal((await readdir(join(root, "artifacts"))).length, 4);
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log("artifact retention regression passed");
