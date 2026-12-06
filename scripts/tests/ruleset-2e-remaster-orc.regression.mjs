// Regression for the 2e Remaster (ORC) ruleset generator: it rebuilds byte-identically, refuses
// reserved names, and stays inside the Engine's catalog count and file size limits.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoReservedNames, buildPackage } from "../build-2e-remaster-orc-catalogs.mjs";

const sourceDir = join(dirname(fileURLToPath(import.meta.url)), "..", "ruleset-2e-remaster-orc-source");

async function filesOf(root, prefix = "") {
  const out = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await filesOf(root, path)));
    else out.push(path);
  }
  return out.sort();
}

const temp = await mkdtemp(join(tmpdir(), "orc-2e-"));
try {
  const first = join(temp, "first");
  const second = join(temp, "second");
  const built = await buildPackage({ sourceDir, packageRoot: first });
  await buildPackage({ sourceDir, packageRoot: second });

  // deterministic rebuild
  const names = await filesOf(first);
  assert.deepEqual(names, await filesOf(second));
  assert.ok(names.includes("ruleset.json"));
  for (const name of names) {
    assert.ok((await readFile(join(first, name))).equals(await readFile(join(second, name))), `${name} differs`);
  }

  // reserved names stop the build
  assert.throws(() => assertNoReservedNames("Blessing of Pathfinder", "x"), /x/);
  assert.throws(() => assertNoReservedNames("a Cayden Cailean shrine", "y"), /y/);
  assert.doesNotThrow(() => assertNoReservedNames("A plain shrine to nobody", "z"));
  const badSource = await mkdtemp(join(temp, "bad-"));
  await cp(sourceDir, badSource, { recursive: true });
  const rulesPath = join(badSource, "rules.json");
  await writeFile(rulesPath, (await readFile(rulesPath, "utf8")).replace("Standard", "Absalom"));
  await assert.rejects(() => buildPackage({ sourceDir: badSource, packageRoot: join(temp, "bad-out") }), /rules\.json/);

  // catalog count
  assert.ok(Object.keys(built.catalogs).length <= 12);
  assert.ok((built.ruleset.catalogs ?? []).length <= 12);

  // ruleset size
  assert.ok((await readFile(join(first, "ruleset.json"))).byteLength < 524288);

  console.log("ruleset-2e-remaster-orc regression passed");
} finally {
  await rm(temp, { recursive: true, force: true });
}
