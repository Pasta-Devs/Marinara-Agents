// Builds the 2e Remaster (ORC) ruleset package's data files from plain JSON sources in
// scripts/ruleset-2e-remaster-orc-source/ (see the README there):
//
//   packages/ruleset-2e-remaster-orc/ruleset.json
//   packages/ruleset-2e-remaster-orc/catalogs/<id>.json   (one per source file that has entries)
//
// The manifest, artifact and catalog entry are not written here: `npm run build:rulesets` derives
// them from these files. The build is deterministic, so a rebuild leaves the tree byte-identical.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "prettier";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const defaultSourceDir = join(repoRoot, "scripts", "ruleset-2e-remaster-orc-source");
const defaultPackageRoot = join(repoRoot, "packages", "ruleset-2e-remaster-orc");

// The ruleset file takes at most 12 catalogs, and its own size limit is 512 KB.
const MAX_CATALOGS = 12;
const MAX_RULESET_BYTES = 524288;

// Source files that become catalogs, in the order the ruleset lists them.
const CATALOG_SOURCES = ["ancestries", "heritages", "backgrounds", "classes"];

// Names that are Paizo Reserved Material (or the publisher's own setting words) and may not appear in
// anything this package ships: the setting, its capital, and the core deities. Whole words, any case.
// The source README points here; extend this list, not the README.
export const RESERVED_NAMES = Object.freeze(
  [
    "pathfinder",
    "golarion",
    "absalom",
    "abadar",
    "asmodeus",
    "calistria",
    "cayden cailean",
    "desna",
    "erastil",
    "gorum",
    "gozreh",
    "iomedae",
    "irori",
    "lamashtu",
    "nethys",
    "norgorber",
    "pharasma",
    "rovagug",
    "sarenrae",
    "shelyn",
    "torag",
    "urgathoa",
    "zon-kuthon",
  ].map((name) => new RegExp(`\\b${name.replace(/[-\s]/gu, "[-\\s]")}\\b`, "iu")),
);

/** Throws, naming `where`, when `text` holds a reserved name. */
export function assertNoReservedNames(text, where) {
  for (const pattern of RESERVED_NAMES) {
    const match = pattern.exec(text);
    if (match) throw new Error(`Reserved name "${match[0]}" in ${where}`);
  }
}

function assertStringsClean(value, where) {
  if (typeof value === "string") assertNoReservedNames(value, where);
  else if (Array.isArray(value)) value.forEach((item, index) => assertStringsClean(item, `${where}[${index}]`));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      assertNoReservedNames(key, `${where} (key)`);
      assertStringsClean(item, `${where}.${key}`);
    }
  }
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])]),
    );
  }
  return value;
}

// Resolved from the repository root, never from the output directory, so a build into a temporary
// folder is formatted exactly like the committed one.
const prettierOptions = await prettier.resolveConfig(join(defaultPackageRoot, "ruleset.json"));

async function format(value) {
  return prettier.format(JSON.stringify(value), { ...prettierOptions, parser: "json" });
}

async function readSource(sourceDir, name) {
  const path = join(sourceDir, `${name}.json`);
  const document = JSON.parse(await readFile(path, "utf8"));
  assertStringsClean(document, `${name}.json`);
  return document;
}

// The Game Master reference is one line of text: rules.json gives its parts, and "$dcTable" stands for
// the DC-by-level table, every level's DCs written out step by step so the Game Master picks a number
// and never works one out.
function renderGmReference(parts, dcByLevel, steps) {
  if (!Array.isArray(parts) || !Array.isArray(dcByLevel) || !Array.isArray(steps)) {
    throw new Error("rules.json needs gmReference, $dcByLevel and $dcSteps arrays");
  }
  const table = dcByLevel
    .map((dc, level) => `Level ${level}: ${steps.map(([label, by]) => `${label} ${dc + by}`).join(", ")}.`)
    .join(" ");
  return parts.map((part) => (part === "$dcTable" ? table : part)).join(" ");
}

async function writeOut(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

/**
 * Reads every source file, checks it, and writes ruleset.json and catalogs/*.json under `packageRoot`.
 * Returns what it wrote, as objects.
 */
export async function buildPackage({ sourceDir = defaultSourceDir, packageRoot = defaultPackageRoot } = {}) {
  const { $comment: _comment, $dcByLevel, $dcSteps, gmReference, ...body } = await readSource(sourceDir, "rules");
  const ruleset = { schemaVersion: 1, ...body, gmReference: renderGmReference(gmReference, $dcByLevel, $dcSteps) };
  ruleset.catalogs = [];
  const catalogs = {};
  const files = [];

  for (const name of CATALOG_SOURCES) {
    const { catalog, entries } = await readSource(sourceDir, name);
    if (!catalog?.id || !Array.isArray(entries))
      throw new Error(`${name}.json needs a "catalog" with an id and an "entries" array`);
    if (entries.length === 0) continue;
    const ids = new Set();
    for (const entry of entries) {
      if (typeof entry?.id !== "string") throw new Error(`${name}.json has an entry with no id`);
      if (ids.has(entry.id)) throw new Error(`${name}.json repeats the id ${entry.id}`);
      ids.add(entry.id);
    }
    const asset = `catalogs/${catalog.id}.json`;
    ruleset.catalogs.push({ ...catalog, asset });
    catalogs[catalog.id] = {
      schemaVersion: 1,
      catalog: catalog.id,
      entries: sortKeys([...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
    };
    files.push([asset, catalogs[catalog.id]]);
  }
  if (ruleset.catalogs.length === 0) delete ruleset.catalogs;
  if (files.length > MAX_CATALOGS) throw new Error(`${files.length} catalogs, over the limit of ${MAX_CATALOGS}`);
  assertStringsClean(ruleset, "ruleset.json");

  const rulesetText = await format(ruleset);
  if (Buffer.byteLength(rulesetText) >= MAX_RULESET_BYTES) {
    throw new Error(`ruleset.json is ${Buffer.byteLength(rulesetText)} bytes, over the ${MAX_RULESET_BYTES} limit`);
  }
  await writeOut(join(packageRoot, "ruleset.json"), rulesetText);
  for (const [asset, document] of files) await writeOut(join(packageRoot, asset), await format(document));
  return { ruleset, catalogs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { ruleset, catalogs } = await buildPackage();
  console.log(`built ruleset ${ruleset.id} with ${Object.keys(catalogs).length} catalog(s)`);
}
