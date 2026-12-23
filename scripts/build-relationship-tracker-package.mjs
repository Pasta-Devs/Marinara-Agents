// Build the Relationship Tracker package: re-derive its manifest hashes and
// English locale from the committed sources, write a reproducible artifact
// zip, and update the catalog family. client.js is generated from this package's
// src/client.js.template, its canonical UI English catalog and the helper kit's
// host-controls.js; the remaining payloads are committed runtime modules
// maintained inside this package.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogArtworkUrl } from "./catalog-artwork.mjs";
import { readCatalogFamily, writeCatalogFamily } from "./catalog-lanes.mjs";
import { withPackageActivationGuidance } from "./catalog-package-guidance.mjs";
import { resolveContainedPortablePath } from "./catalog-path-safety.mjs";
import { writeEnglishPackageLocale } from "./package-locales.mjs";
import { createDeterministicZip } from "./deterministic-zip.mjs";
import { buildPhoneServer, loadPhoneServerTool, withPhoneServer } from "./phone-server.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageRoot = join(repoRoot, "packages/relationship-tracker");
const artifactsDir = join(repoRoot, "artifacts");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
// Asked for before anything is written: a checkout without the tool stops the build.
const phoneServerTool = await loadPhoneServerTool();

const uiEnglish = JSON.parse(await readFile(join(packageRoot, "src/locales/en.json"), "utf8"));
for (const key of [
  "ui.relationshipTracker.open",
  "ui.relationshipTracker.close",
  "ui.relationshipTracker.web.relationshipLine",
  "ui.relationshipTracker.web.perceptionLine",
  "ui.relationshipTracker.web.unnamedRelationship",
  "ui.relationshipTracker.web.unnamedPerception",
  "ui.relationshipTracker.web.unsavedSwitch",
]) {
  if (typeof uiEnglish[key] !== "string" || !uiEnglish[key].trim()) throw new Error(`Missing UI English: ${key}`);
}
const clientTemplate = await readFile(join(packageRoot, "src/client.js.template"), "utf8");
const uiPlaceholder = "__RELATIONSHIP_TRACKER_UI_ENGLISH__";
if (clientTemplate.split(uiPlaceholder).length !== 2) throw new Error("Expected one client UI English placeholder");
// sources/helper-kit/host-controls.js goes inside the client's scope: the view renders the Engine's Modal and
// controls with it. CRLF from a Windows checkout is normalized so the bundle is the same everywhere.
const hostControlsPlaceholder = "__RELATIONSHIP_TRACKER_HOST_CONTROLS__";
if (clientTemplate.split(hostControlsPlaceholder).length !== 2)
  throw new Error("Expected one host controls placeholder");
const hostControlsSource = (await readFile(join(repoRoot, "sources/helper-kit/host-controls.js"), "utf8")).replace(
  /\r\n/g,
  "\n",
);
await writeFile(
  join(packageRoot, "client.js"),
  clientTemplate
    .replace(uiPlaceholder, () => JSON.stringify(uiEnglish))
    .replace(
      hostControlsPlaceholder,
      () => `// ===== sources/helper-kit/host-controls.js =====\n${hostControlsSource}`,
    ),
);

const phoneServer = await buildPhoneServer({
  tool: phoneServerTool,
  packageId: "relationship-tracker",
  packageRoot,
  entry: join(packageRoot, "server.mjs"),
});
const manifest = withPhoneServer(JSON.parse(await readFile(join(packageRoot, "manifest.json"), "utf8")), phoneServer);
manifest.description = withPackageActivationGuidance(manifest.id, manifest.description);

const agentDefinitions = JSON.parse(await readFile(join(packageRoot, "agents.json"), "utf8"));
const agentsBuffer = Buffer.from(`${JSON.stringify(agentDefinitions, null, 2)}\n`);
await writeFile(join(packageRoot, "agents.json"), agentsBuffer);

const category = ["writer", "tracker", "misc"].includes(agentDefinitions[0]?.category)
  ? agentDefinitions[0].category
  : "misc";

// The declared payload paths are the contract; their hashes and sizes are re-derived
// from the committed bytes so they can never drift from what actually ships.
const payloads = [];
for (const declared of manifest.files) {
  const path = await resolveContainedPortablePath(packageRoot, declared.path, `Payload for ${manifest.id}`);
  const buffer = declared.path === "agents.json" ? agentsBuffer : await readFile(path);
  payloads.push({ name: declared.path, buffer });
}
manifest.files = payloads.map(({ name, buffer }) => ({ path: name, sha256: sha256(buffer), bytes: buffer.byteLength }));

const manifestBuffer = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(join(packageRoot, "manifest.json"), manifestBuffer);
await writeEnglishPackageLocale(packageRoot, manifest, agentDefinitions);

const archive = createDeterministicZip([
  { name: "manifest.json", data: manifestBuffer },
  ...payloads.map(({ name, buffer }) => ({ name, data: buffer })),
]);
await mkdir(artifactsDir, { recursive: true });
const artifactPath = join(artifactsDir, `relationship-tracker-${manifest.version}.zip`);
await writeFile(artifactPath, archive);

const { catalog } = await readCatalogFamily(repoRoot);
catalog.packages = catalog.packages.filter((entry) => entry.manifest.id !== "relationship-tracker");
catalog.packages.push({
  manifest,
  category,
  iconUrl: catalogArtworkUrl("relationship-tracker"),
  artifact: {
    url: `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/${basename(artifactPath)}`,
    sha256: sha256(archive),
    bytes: archive.byteLength,
  },
  documentationUrl: "https://github.com/Pasta-Devs/Marinara-Agents/blob/main/packages/relationship-tracker/README.md",
});
catalog.packages.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name));
// generatedAt is resolved centrally in writeCatalogFamily (preserved by
// default; refreshed only when MARINARA_CATALOG_STAMP_GENERATED_AT=1).
await writeCatalogFamily(repoRoot, catalog);

console.log(`built relationship-tracker ${manifest.version}`);
console.log(`  ${payloads.length} payload files, artifact ${archive.byteLength} bytes`);
