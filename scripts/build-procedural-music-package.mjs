// Build the Procedural Music package: concatenate its plain-JS client modules
// into one self-contained client.js, stamp manifest/agents/locales, write a
// reproducible artifact zip, and update the catalog family. The package is
// client-only (no server entrypoint), so its build lives here rather than in
// build-agent-catalog.mjs or build-feature-packages.mjs.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { catalogArtworkUrl } from "./catalog-artwork.mjs";
import { readCatalogFamily, writeCatalogFamily } from "./catalog-lanes.mjs";
import { withPackageActivationGuidance } from "./catalog-package-guidance.mjs";
import { readPackageEngineBoundary } from "./package-engine-boundary.mjs";
import { writeEnglishPackageLocale } from "./package-locales.mjs";
import { createDeterministicZip } from "./deterministic-zip.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageRoot = join(repoRoot, "packages/procedural-music");
const artifactsDir = join(repoRoot, "artifacts");

const VERSION = "0.1.0";
const CAPABILITY_API = Object.freeze({ major: 1, minor: 857 });
const ENGINE_MIN = "2.5.3";
const MAX_ENGINE_EXCLUSIVE = "4.0.0";
const BASE_DESCRIPTION =
  "A music player that composes its own soundtrack instead of playing files. Music DJ picks its mood, energy, tension, tempo, mode and palette, and Game Mode moves it through combat and calm scenes; every chat gets its own seeded melody.";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const boundary = await readPackageEngineBoundary({
  boundaryPath: join(packageRoot, "engine-boundary.json"),
  displayName: "Procedural Music",
  capabilityApi: CAPABILITY_API,
});

// ── Client bundle: src/*.js in filename order, wrapped in one strict IIFE ────
const srcDir = join(packageRoot, "src");
const parts = (await readdir(srcDir)).filter((name) => name.endsWith(".js")).sort();
if (parts.length === 0) throw new Error("Procedural Music has no client source modules");
const banner =
  `// Procedural Music ${VERSION} — Marinara Engine music source (single-file client bundle)\n` +
  `// Built from packages/procedural-music/src (${parts.length} modules) by scripts/build-procedural-music-package.mjs. Do not edit; edit src/ and rebuild.\n`;
const body = [];
for (const part of parts) {
  body.push(`// ===== ${part} =====\n${await readFile(join(srcDir, part), "utf8")}`);
}
const clientBuffer = Buffer.from(`${banner}(() => {\n"use strict";\n${body.join("\n")}\n})();\n`, "utf8");

const syntaxCheckDir = await mkdtemp(join(tmpdir(), "procedural-music-syntax-"));
try {
  const syntaxCheckPath = join(syntaxCheckDir, "client.check.mjs");
  await writeFile(syntaxCheckPath, clientBuffer);
  const checked = spawnSync(process.execPath, ["--check", syntaxCheckPath], { encoding: "utf8" });
  if (checked.status !== 0) {
    throw new Error(checked.stderr || checked.stdout || "Procedural Music client bundle failed the syntax check");
  }
} finally {
  await rm(syntaxCheckDir, { recursive: true, force: true });
}

// ── Agent definition stub: satisfies the catalog loader; runtime-inert ───────
const description = withPackageActivationGuidance("procedural-music", BASE_DESCRIPTION);
const agentDefinition = {
  id: "procedural-music",
  name: "Procedural Music",
  description,
  author: "Pasta Devs",
  phase: "post_processing",
  enabledByDefault: false,
  category: "misc",
  runtimeDisabled: true,
  libraryHidden: true,
  modeAllowlist: ["conversation", "roleplay", "game"],
  defaultTools: [],
  defaultSettings: {},
  defaultPromptTemplate: "",
  execution: "feature",
};
const agentsBuffer = Buffer.from(`${JSON.stringify([agentDefinition], null, 2)}\n`);

const manifest = {
  schemaVersion: 2,
  capabilityApi: boundary.capabilityApi,
  builtAgainst: boundary.builtAgainst,
  id: "procedural-music",
  name: "Procedural Music",
  version: VERSION,
  description,
  engine: { min: ENGINE_MIN, maxExclusive: MAX_ENGINE_EXCLUSIVE },
  kind: ["agent"],
  entrypoints: { agents: "agents.json", client: "client.js" },
  files: [
    { path: "agents.json", sha256: sha256(agentsBuffer), bytes: agentsBuffer.byteLength },
    { path: "client.js", sha256: sha256(clientBuffer), bytes: clientBuffer.byteLength },
  ],
  // The source plays package-owned Web Audio; the Engine shows the player and
  // routes intents. No chat data is read and nothing is stored, but a client
  // entrypoint still needs `ui`.
  permissions: ["ui"],
  restartRequired: false,
};

await writeFile(join(packageRoot, "client.js"), clientBuffer);
await writeFile(join(packageRoot, "agents.json"), agentsBuffer);
await writeFile(join(packageRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await writeEnglishPackageLocale(packageRoot, manifest, [agentDefinition]);

// ── Reproducible artifact ────────────────────────────────────────────────────
const manifestBuffer = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
const archive = createDeterministicZip([
  { name: "manifest.json", data: manifestBuffer },
  { name: "agents.json", data: agentsBuffer },
  { name: "client.js", data: clientBuffer },
]);
await mkdir(artifactsDir, { recursive: true });
const artifactName = `procedural-music-${VERSION}.zip`;
const artifactPath = join(artifactsDir, artifactName);
await writeFile(artifactPath, archive);

// ── Catalog family ───────────────────────────────────────────────────────────
const { catalog } = await readCatalogFamily(repoRoot);
catalog.packages = catalog.packages.filter((entry) => entry.manifest.id !== "procedural-music");
catalog.packages.push({
  manifest,
  category: "misc",
  iconUrl: catalogArtworkUrl("procedural-music"),
  artifact: {
    url: `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/${basename(artifactPath)}`,
    sha256: sha256(archive),
    bytes: archive.byteLength,
  },
  documentationUrl: "https://github.com/Pasta-Devs/Marinara-Agents/blob/main/packages/procedural-music/README.md",
});
catalog.packages.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name));
await writeCatalogFamily(repoRoot, catalog);

if (!existsSync(join(repoRoot, "artwork/agent-covers/procedural-music.png"))) {
  console.warn(
    "Missing artwork/agent-covers/procedural-music.png — run node packages/procedural-music/build/cover.mjs",
  );
}
console.log(`built procedural-music ${VERSION}`);
console.log(`  client.js ${clientBuffer.byteLength} bytes, artifact ${archive.byteLength} bytes`);
console.log(
  `  builtAgainst ${boundary.builtAgainst.engineVersion} @ ${boundary.builtAgainst.engineCommit.slice(0, 9)}`,
);
