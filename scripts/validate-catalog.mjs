import {
  assertRulesetFileCapability,
  isRulesetManifest,
  packageFileBuffer,
  RULESET_FILE_FORMAT,
  rulesetArtifactName,
} from "./package-file.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AVATAR_PACKAGE_IDS, assertAvatarPackageContract } from "./avatar-package-checks.mjs";
import { CATALOG_ARTWORK_SIZE, catalogArtworkRelativePath, catalogArtworkUrl } from "./catalog-artwork.mjs";
import { buildStoreDocument } from "./catalog-store.mjs";
import { buildDocumentationDocument } from "./catalog-documentation.mjs";
import {
  LEGACY_CATALOG_MAJOR,
  assertManifestBuildProvenance,
  compareEngineVersions,
  createCatalogLanes,
  artifactRetentionReport,
  readCatalogFamily,
} from "./catalog-lanes.mjs";
import { buildReleaseNotesDocument, listPackagesWithChangelogs } from "./catalog-release-notes.mjs";
import { INCOMPLETE_PACKAGE_IDS, STAGING_ONLY_PACKAGE_IDS } from "./catalog-incomplete.mjs";
import { assertPackagePrivateImportBoundary } from "./package-engine-boundary.mjs";
import { assertPhoneServers, phoneServerApi } from "./phone-server.mjs";
import {
  assertDeclaredFilesMatchManifest,
  assertEveryPackageManifestIntegrity,
  readZip,
} from "./package-manifest-integrity.mjs";
import {
  OFFICIAL_PACKAGE_GUIDANCE,
  withPackageActivationGuidance,
  withoutPackageActivationGuidance,
} from "./catalog-package-guidance.mjs";
import {
  assertPortableFilenameComponent,
  assertPortableRelativePath,
  packageArtifactName,
  resolveContainedPortablePath,
} from "./catalog-path-safety.mjs";
import {
  RULESET_ASSET_PATH,
  assertRulesetStartingGear,
  assertRulesetAssetDocument,
  assertRulesetCapabilityApiKept,
  assertRulesetCatalogs,
  assertRulesetPackageContract,
  assertRulesetReferences,
  isRulesetPackage,
  assertRulesetLanguagePacks,
  RULESET_LANGUAGE_PACK_DESCRIPTION_MAX,
  RULESET_LANGUAGE_PACK_NAME_MAX,
  rulesetLanguagePackName,
  rulesetCatalogAssetPaths,
} from "./ruleset-package-checks.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { catalog, catalogsByMajor, legacyCatalog, previewCatalogsByMajor, previewLegacyCatalog } =
  await readCatalogFamily(repoRoot);
const MIN_ENGINE_VERSION = "2.3.0";
const REQUIRED_MAX_ENGINE_EXCLUSIVE = "4.0.0";
const ENGINE_CAPABILITY_API = Object.freeze({ major: 1, minor: 9 });
if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.packages)) throw new Error("Invalid catalog envelope");
// Held-back packages (catalog-incomplete.mjs) keep their source, payload, and
// artifact in the tree, but each tier must land in exactly one place: an
// incomplete package in no catalog at all, a staging-only package in the
// preview overlay and never in the published lanes that stable users read and
// promotion copies verbatim. These also catch a stale committed entry that
// predates marking the id.
const publishedIds = new Set();
for (const lane of [legacyCatalog, ...catalogsByMajor.values()]) {
  for (const entry of lane?.packages ?? []) publishedIds.add(entry.manifest.id);
}
const previewIds = new Set();
for (const lane of [previewLegacyCatalog, ...previewCatalogsByMajor.values()]) {
  for (const entry of lane?.packages ?? []) previewIds.add(entry.manifest.id);
}
for (const id of publishedIds) {
  if (INCOMPLETE_PACKAGE_IDS.has(id)) {
    throw new Error(
      `${id} is marked incomplete (scripts/catalog-incomplete.mjs) and must not appear in any catalog — rebuild the catalog to drop it`,
    );
  }
  if (STAGING_ONLY_PACKAGE_IDS.has(id)) {
    throw new Error(
      `${id} is marked staging-only (scripts/catalog-incomplete.mjs) and must not appear in the published lanes — rebuild the catalog to move it to the preview overlay`,
    );
  }
}
for (const id of previewIds) {
  if (INCOMPLETE_PACKAGE_IDS.has(id)) {
    throw new Error(`${id} is marked incomplete and must not appear in the preview overlay either`);
  }
  if (!STAGING_ONLY_PACKAGE_IDS.has(id)) {
    throw new Error(`${id} is in the preview overlay but is not marked staging-only — rebuild the catalog`);
  }
}
for (const id of STAGING_ONLY_PACKAGE_IDS) {
  if (!previewIds.has(id)) {
    throw new Error(`${id} is marked staging-only but is missing from the preview overlay — rebuild its package`);
  }
}
// Lane derivation is checked per family: published lanes against the packages
// stable users receive, preview lanes against the staging-only overlay.
const publishedCatalog = {
  ...catalog,
  packages: catalog.packages.filter((entry) => !STAGING_ONLY_PACKAGE_IDS.has(entry.manifest.id)),
};
const previewCatalog = {
  ...catalog,
  packages: catalog.packages.filter((entry) => STAGING_ONLY_PACKAGE_IDS.has(entry.manifest.id)),
};
if (previewCatalog.packages.length > 0) {
  const expectedPreviewLanes = createCatalogLanes(previewCatalog);
  for (const [major, expectedLane] of expectedPreviewLanes) {
    if (JSON.stringify(previewCatalogsByMajor.get(major)) !== JSON.stringify(expectedLane)) {
      throw new Error(
        `catalog/preview/v${major}/catalog.json does not match its packages' Engine compatibility ranges`,
      );
    }
  }
  if (JSON.stringify(previewLegacyCatalog) !== JSON.stringify(expectedPreviewLanes.get(LEGACY_CATALOG_MAJOR))) {
    throw new Error(
      `catalog/preview/catalog.json must remain an exact alias of catalog/preview/v${LEGACY_CATALOG_MAJOR}/catalog.json`,
    );
  }
} else if (previewCatalogsByMajor.size > 0 || previewLegacyCatalog) {
  throw new Error("catalog/preview exists with no staging-only packages — rebuild the catalog to remove it");
}
const expectedCatalogsByMajor = createCatalogLanes(publishedCatalog);
if (JSON.stringify([...catalogsByMajor.keys()].sort()) !== JSON.stringify([...expectedCatalogsByMajor.keys()].sort())) {
  throw new Error("Versioned catalog lane set does not match package Engine compatibility ranges");
}
for (const [major, expectedCatalog] of expectedCatalogsByMajor) {
  const actualCatalog = catalogsByMajor.get(major);
  if (JSON.stringify(actualCatalog) !== JSON.stringify(expectedCatalog)) {
    throw new Error(`catalog/v${major}/catalog.json does not match package Engine compatibility ranges`);
  }
}
if (JSON.stringify(legacyCatalog) !== JSON.stringify(catalogsByMajor.get(LEGACY_CATALOG_MAJOR))) {
  throw new Error(`catalog/catalog.json must remain an exact alias of catalog/v${LEGACY_CATALOG_MAJOR}/catalog.json`);
}

// Release-notes sidecars get the same treatment as the lanes they sit beside: a
// committed notes.json must be exactly what a rebuild produces, and a lane whose
// packages publish no notes must carry no sidecar at all. Anything else means a
// notes.json was hand-edited, or a changelog changed without a rebuild, and the
// text users read in the update prompt would no longer match the repository.
async function readCommittedNotes(path) {
  let raw;
  try {
    raw = await readFile(join(repoRoot, path), "utf8");
  } catch (error) {
    // Only a missing file counts as "no sidecar". Mapping a parse failure or a
    // permission error to absent would let a corrupt notes.json pass validation
    // for any lane that is expected to have none.
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path} is not valid JSON`, { cause: error });
  }
}

async function assertNotesSidecar(path, entries) {
  const expected = await buildReleaseNotesDocument(repoRoot, entries);
  const committed = await readCommittedNotes(path);
  const wanted = Object.keys(expected.packages).length > 0 ? expected : null;
  if (JSON.stringify(committed) !== JSON.stringify(wanted)) {
    throw new Error(`${path} does not match the committed package changelogs — rebuild the catalog`);
  }
}

// The store sidecar gets the same treatment, and building it is also the store check:
// it fails when a published package has no section, tagline, banner or (non-app) icon.
async function assertStoreSidecar(path, entries) {
  const expected = entries.length > 0 ? await buildStoreDocument(repoRoot, dirname(path), entries) : null;
  if (JSON.stringify(await readCommittedNotes(path)) !== JSON.stringify(expected)) {
    throw new Error(`${path} does not match store/store.json and the store images — run node scripts/build-store.mjs`);
  }
}

async function assertDocumentationSidecar(path, entries) {
  const document = await buildDocumentationDocument(repoRoot, dirname(path), entries);
  const expected = Object.keys(document.packages).length > 0 ? document : null;
  if (JSON.stringify(await readCommittedNotes(path)) !== JSON.stringify(expected)) {
    throw new Error(`${path} does not match package documentation — run node scripts/build-documentation.mjs`);
  }
}

for (const [major, lane] of expectedCatalogsByMajor) {
  await assertNotesSidecar(`catalog/v${major}/notes.json`, lane.packages);
  await assertStoreSidecar(`catalog/v${major}/store.json`, lane.packages);
  await assertDocumentationSidecar(`catalog/v${major}/docs.json`, lane.packages);
}
await assertNotesSidecar("catalog/notes.json", expectedCatalogsByMajor.get(LEGACY_CATALOG_MAJOR).packages);
await assertStoreSidecar("catalog/store.json", expectedCatalogsByMajor.get(LEGACY_CATALOG_MAJOR).packages);
await assertDocumentationSidecar("catalog/docs.json", expectedCatalogsByMajor.get(LEGACY_CATALOG_MAJOR).packages);
if (previewCatalog.packages.length > 0) {
  const expectedPreviewLanes = createCatalogLanes(previewCatalog);
  for (const [major, lane] of expectedPreviewLanes) {
    await assertNotesSidecar(`catalog/preview/v${major}/notes.json`, lane.packages);
    await assertStoreSidecar(`catalog/preview/v${major}/store.json`, lane.packages);
    await assertDocumentationSidecar(`catalog/preview/v${major}/docs.json`, lane.packages);
  }
  await assertNotesSidecar("catalog/preview/notes.json", expectedPreviewLanes.get(LEGACY_CATALOG_MAJOR).packages);
  await assertStoreSidecar("catalog/preview/store.json", expectedPreviewLanes.get(LEGACY_CATALOG_MAJOR).packages);
  await assertDocumentationSidecar(
    "catalog/preview/docs.json",
    expectedPreviewLanes.get(LEGACY_CATALOG_MAJOR).packages,
  );
} else if (
  (await readCommittedNotes("catalog/preview/notes.json")) !== null ||
  (await readCommittedNotes("catalog/preview/store.json")) !== null ||
  (await readCommittedNotes("catalog/preview/docs.json")) !== null
) {
  // The overlay directory is removed when nothing is staging-only, so a surviving
  // sidecar means a stale generated payload that no rebuild would produce.
  throw new Error("catalog/preview sidecars exist with no staging-only packages — rebuild the catalog to remove them");
}
const packagesWithChangelogs = await listPackagesWithChangelogs(repoRoot);
console.log(
  `Release notes: ${packagesWithChangelogs.length}/${publishedCatalog.packages.length} published packages ship a CHANGELOG.md.`,
);
const hierarchicalMapsBoundary = await assertPackagePrivateImportBoundary({
  sourceRoot: join(repoRoot, "packages/hierarchical-maps/src/engine"),
  boundaryPath: join(repoRoot, "packages/hierarchical-maps/engine-boundary.json"),
  displayName: "Hierarchical Maps",
  capabilityApi: { major: 1, minor: 865 },
  requireEmptyInventory: true,
});

const hierarchicalMapsOwnedSourcePaths = [
  "packages/server/src/routes/spatial-context.routes.ts",
  "packages/server/src/services/spatial-context",
  "packages/server/src/services/storage/spatial-context.storage.ts",
  "packages/client/src/features/spatial-context",
  "packages/client/src/hooks/use-spatial-context.ts",
  "packages/client/src/components/game/GameWorldMap.tsx",
];
for (const relativePath of hierarchicalMapsOwnedSourcePaths) {
  const packageOwnedPath = join(repoRoot, "packages/hierarchical-maps/src/engine", relativePath);
  const capturedEnginePath = join(repoRoot, "sources/engine", relativePath);
  if (!existsSync(packageOwnedPath)) {
    throw new Error(`Hierarchical Maps package source is missing: ${relativePath}`);
  }
  if (existsSync(capturedEnginePath)) {
    throw new Error(`Hierarchical Maps source must not be captured as generic Engine material: ${relativePath}`);
  }
}

// Must equal slurp2OwnedSourcePaths in the builder: the three slp roots and two permanent exceptions.
const slurp2OwnedSourcePaths = [
  "packages/client/src/slp",
  "packages/server/src/slp",
  "packages/shared/src/slp",
  "packages/server/src/services/garnish-ads",
  "packages/server/src/db/schema/slurp.ts",
];
for (const relativePath of slurp2OwnedSourcePaths) {
  if (!existsSync(join(repoRoot, "packages/slurp2/src/engine", relativePath))) {
    throw new Error(`slurp2 package source is missing: ${relativePath}`);
  }
}

// Hierarchical Maps and Long-Term Memory have always asserted this; Slurp never did, which is how
// ten stale copies of package-owned files survived in sources/engine long after the split. A
// captured copy is worse than dead weight now: the remaster's slurp2_* table names would become
// build input for Noodle, and tests that read the snapshot would check the wrong tree.
for (const relativePath of ["packages/server/src/db/schema/slurp.ts", ...slurp2OwnedSourcePaths]) {
  if (existsSync(join(repoRoot, "sources/engine", relativePath))) {
    throw new Error(`Slurp source must not be captured as generic Engine material: ${relativePath}`);
  }
}

const longTermMemorySourceRoot = join(repoRoot, "packages/long-term-memory/src/engine");
const longTermMemoryBoundary = await assertPackagePrivateImportBoundary({
  sourceRoot: longTermMemorySourceRoot,
  boundaryPath: join(repoRoot, "packages/long-term-memory/engine-boundary.json"),
  displayName: "Long-Term Memory",
  capabilityApi: { major: 1, minor: 866 },
});
for (const relativePath of [
  "packages/shared/src/features/agents/long-term-memory",
  "packages/server/src/services/long-term-memory",
  "packages/client/src/features/long-term-memory",
]) {
  if (!existsSync(join(longTermMemorySourceRoot, relativePath))) {
    throw new Error(`Long-Term Memory package source is missing: ${relativePath}`);
  }
  if (existsSync(join(repoRoot, "sources/engine", relativePath))) {
    throw new Error(`Long-Term Memory source must not be captured as generic Engine material: ${relativePath}`);
  }
}

const pixelforgeBoundary = await assertPackagePrivateImportBoundary({
  sourceRoot: join(repoRoot, "packages/pixelforge/src"),
  boundaryPath: join(repoRoot, "packages/pixelforge/engine-boundary.json"),
  displayName: "Pixelforge",
  capabilityApi: { major: 1, minor: 18 },
});

const hierarchicalMapsClientSourceRoot = join(repoRoot, "packages/hierarchical-maps/src/engine/packages/client/src");
const forbiddenHierarchicalMapsPinkText =
  /text-(?:pink|rose|fuchsia)-|text-\[var\(--(?:primary|muted-foreground)\)\](?:\/\d+)?|#(?:d4acfb|d4adfc|7a64a0)\b/iu;
async function assertHierarchicalMapsUsesChromaText(path) {
  const entries = await readdir(path, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(path, entry.name);
    if (entry.isDirectory()) {
      await assertHierarchicalMapsUsesChromaText(entryPath);
      continue;
    }
    if (!entry.name.endsWith(".tsx")) continue;
    const contents = await readFile(entryPath, "utf8");
    if (forbiddenHierarchicalMapsPinkText.test(contents)) {
      throw new Error(
        `Hierarchical Maps text must use the configured chroma accent instead of pink theme defaults: ${entryPath}`,
      );
    }
  }
}
await assertHierarchicalMapsUsesChromaText(hierarchicalMapsClientSourceRoot);

const forbiddenAboutMeKeeperPaths = [
  "packages/about-me-keeper/manifest.json",
  "packages/about-me-keeper/agents.json",
  "artifacts/about-me-keeper-1.0.0.zip",
  "sources/engine/packages/shared/dist/features/agents/about-me-keeper/manifest.js",
];
for (const relativePath of forbiddenAboutMeKeeperPaths) {
  if (existsSync(join(repoRoot, relativePath))) {
    throw new Error(`About Me is a core Conversation feature and must not ship as an agent package: ${relativePath}`);
  }
}

const aboutMeKeeperMarkers = ["about-me-keeper", "About Me Keeper", "aboutMeKeeper"];
const textExtensions = new Set([".js", ".json", ".md", ".mjs", ".ts", ".tsx"]);
async function assertNoAboutMeKeeperReferences(path) {
  const entries = await readdir(path, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(path, entry.name);
    if (entry.isDirectory()) {
      await assertNoAboutMeKeeperReferences(entryPath);
      continue;
    }
    if (!textExtensions.has(extname(entry.name))) continue;
    const contents = await readFile(entryPath, "utf8");
    if (aboutMeKeeperMarkers.some((marker) => contents.includes(marker))) {
      throw new Error(`About Me is a core Conversation feature and must not be bundled as an agent: ${entryPath}`);
    }
  }
}
for (const relativePath of ["packages", "sources/engine", "catalog"]) {
  await assertNoAboutMeKeeperReferences(join(repoRoot, relativePath));
}
const readme = await readFile(join(repoRoot, "README.md"), "utf8");
if (aboutMeKeeperMarkers.some((marker) => readme.includes(marker))) {
  throw new Error("README.md must not describe About Me as an agent package");
}

const ids = new Set();
const agentDefinitionIds = new Set();
const expectedCategories = new Map([
  ["card-evolution-auditor", "writer"],
  ["hierarchical-maps", "tracker"],
  // A ruleset is neither a writer nor a tracker; it is data the Game Mode setup
  // wizard offers, so it belongs in misc.
  ["ruleset-5e-2014", "misc"],
  ["ruleset-2e-remaster-orc", "misc"],
]);

function assertLocalizedField(value, maximum, label) {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum) {
    throw new Error(
      `${label} does not match capability API ${ENGINE_CAPABILITY_API.major}.${ENGINE_CAPABILITY_API.minor}`,
    );
  }
}

async function validateTurnGameRuntime(manifest, packageRoot) {
  const serverPath = await resolveContainedPortablePath(
    packageRoot,
    manifest.entrypoints.server,
    `Server entrypoint for ${manifest.id}`,
  );
  const runtime = await import(`${pathToFileURL(serverPath).href}?validation=${Date.now()}`);
  if (typeof runtime.activate !== "function") {
    throw new Error(`${manifest.id} server runtime does not export activate()`);
  }

  const gameEngines = new Map();
  const conversationCommands = new Map();
  const unregister = (registry, key) => {
    if (registry.has(key)) throw new Error(`${manifest.id} registered duplicate runtime contribution: ${key}`);
    return () => registry.delete(key);
  };
  const api = {
    // A turn game may keep its own records (Wordle's daily results): an empty store and a route sink stand in for
    // the host's api.runtime.persistence and registerPrivilegedRoutes, which every Engine it installs on provides.
    runtime: {
      persistence: {
        documents: {
          getById: async () => null,
          create: async (document) => ({ ...document, revision: 1 }),
          update: async () => null,
        },
      },
      logger: { error() {} },
    },
    registerPrivilegedRoutes: async () => () => {},
    registerTurnGameEngine(engine) {
      if (!engine?.gameType) throw new Error(`${manifest.id} registered an invalid turn-game engine`);
      const cleanup = unregister(gameEngines, engine.gameType);
      gameEngines.set(engine.gameType, engine);
      return cleanup;
    },
    registerConversationCommand(command) {
      if (!command?.commandType) throw new Error(`${manifest.id} registered an invalid Conversation command`);
      const cleanup = unregister(conversationCommands, command.commandType);
      conversationCommands.set(command.commandType, command);
      return cleanup;
    },
  };

  const cleanup = await runtime.activate({ api });
  if (typeof cleanup !== "function") throw new Error(`${manifest.id} activate() did not return cleanup()`);

  const commandType = manifest.id.replaceAll("-", "_");
  const engine = gameEngines.get(manifest.id);
  const command = conversationCommands.get(commandType);
  if (gameEngines.size !== 1 || !engine) {
    throw new Error(`${manifest.id} did not register its turn-game engine`);
  }
  if (conversationCommands.size !== 1 || !command || !command.tags?.includes(commandType)) {
    throw new Error(`${manifest.id} did not register its Conversation command`);
  }

  const seats = [
    { seatId: "human", displayName: "Human", kind: "human" },
    { seatId: "character", displayName: "Character", kind: "character" },
  ];
  const state = engine.setup(engine.defaultConfig(), seats, 17);
  if (!state || typeof state !== "object") throw new Error(`${manifest.id} could not create initial game state`);
  const currentSeatId = engine.currentSeat(state);
  if (currentSeatId !== null && !seats.some((seat) => seat.seatId === currentSeatId)) {
    throw new Error(`${manifest.id} returned an unknown current seat`);
  }
  if (currentSeatId !== null && !Array.isArray(engine.legalMoves(state, currentSeatId))) {
    throw new Error(`${manifest.id} did not return legal moves for its opening state`);
  }
  if (!engine.publicView(state, "human") || !engine.spectatorSummary(state)) {
    throw new Error(`${manifest.id} could not render its opening state`);
  }

  await cleanup();
  if (gameEngines.size || conversationCommands.size) {
    throw new Error(`${manifest.id} cleanup left runtime contributions registered`);
  }
}

// The Capability API each ruleset package is listed with on the staging and main catalogs, which its
// manifest may never go below (assertRulesetCapabilityApiKept). A ref git cannot read (a shallow clone,
// an offline run) is skipped.
const shippedRulesetApis = new Map();
for (const ref of new Set([`origin/${process.env.GITHUB_BASE_REF || "staging"}`, "origin/main"])) {
  const listed = spawnSync("git", ["-C", repoRoot, "ls-tree", "-r", "--name-only", ref, "--", "catalog"], {
    encoding: "utf8",
  });
  if (listed.status !== 0) {
    console.log(`Ruleset Capability API: ${ref} could not be read, so it was not compared.`);
    continue;
  }
  for (const path of listed.stdout.split("\n").filter((name) => name.endsWith("/catalog.json"))) {
    const shown = spawnSync("git", ["-C", repoRoot, "show", `${ref}:${path}`], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (shown.status !== 0) throw new Error(`Could not read ${path} on ${ref}: ${shown.stderr}`);
    for (const { manifest } of JSON.parse(shown.stdout).packages ?? []) {
      if (!isRulesetPackage(manifest)) continue;
      shippedRulesetApis.set(manifest.id, [...(shippedRulesetApis.get(manifest.id) ?? []), manifest.capabilityApi]);
    }
  }
}

const packagesRoot = join(repoRoot, "packages");
const packageManifests = (await readdir(packagesRoot)).map((id) => join(packagesRoot, id, "manifest.json"));
assertPhoneServers(
  await Promise.all(packageManifests.filter(existsSync).map(async (path) => JSON.parse(await readFile(path, "utf8")))),
);

for (const entry of catalog.packages) {
  const { manifest, category, artifact, iconUrl, documentationUrl } = entry;
  if (!manifest?.id || ids.has(manifest.id)) throw new Error(`Duplicate or missing package id: ${manifest?.id}`);
  assertPortableFilenameComponent(manifest.id, "Package id");
  packageArtifactName(manifest.id, manifest.version);
  if (!Array.isArray(manifest.files)) throw new Error(`Missing file declarations for ${manifest.id}`);
  const declaredPaths = new Set();
  for (const [index, declared] of manifest.files.entries()) {
    const declaredPath = assertPortableRelativePath(declared?.path, `Declared file ${index + 1} for ${manifest.id}`);
    if (declaredPaths.has(declaredPath)) {
      throw new Error(`Duplicate declared file ${declaredPath} for ${manifest.id}`);
    }
    declaredPaths.add(declaredPath);
  }
  for (const [name, entrypoint] of Object.entries(manifest.entrypoints ?? {})) {
    if (entrypoint) assertPortableRelativePath(entrypoint, `${name} entrypoint for ${manifest.id}`);
  }
  if (manifest.id === "about-me-keeper") {
    throw new Error("About Me is a core Conversation feature and must not appear in the agent catalog");
  }
  if (manifest.id === "hierarchical-maps") {
    if (manifest.schemaVersion !== 2) {
      throw new Error("Hierarchical Maps must use capability package manifest v2");
    }
    // The boundary records what the package's own code needs; its phone server file may need a newer API.
    const declared = phoneServerApi(hierarchicalMapsBoundary);
    if (JSON.stringify(manifest.capabilityApi) !== JSON.stringify(declared.capabilityApi)) {
      throw new Error("Hierarchical Maps capability API does not match engine-boundary.json");
    }
    if (JSON.stringify(manifest.builtAgainst) !== JSON.stringify(declared.builtAgainst)) {
      throw new Error("Hierarchical Maps build provenance does not match engine-boundary.json");
    }
  }
  if (manifest.id === "long-term-memory") {
    if (manifest.schemaVersion !== 2) {
      throw new Error("Long-Term Memory must use capability package manifest v2");
    }
    // The boundary records what the package's own code needs; its phone server file may need a newer API.
    const declared = phoneServerApi(longTermMemoryBoundary);
    if (JSON.stringify(manifest.capabilityApi) !== JSON.stringify(declared.capabilityApi)) {
      throw new Error("Long-Term Memory capability API does not match engine-boundary.json");
    }
    if (JSON.stringify(manifest.builtAgainst) !== JSON.stringify(declared.builtAgainst)) {
      throw new Error("Long-Term Memory build provenance does not match engine-boundary.json");
    }
    // The Agent activity card is a Capability API 1.820 slot; a manifest that lost it would drop the card silently.
    if (!manifest.contributions?.slots?.includes("chat-activity")) {
      throw new Error("Long-Term Memory must declare the chat-activity slot");
    }
  }
  if (manifest.id === "pixelforge") {
    if (manifest.schemaVersion !== 2) {
      throw new Error("Pixelforge must use capability package manifest v2");
    }
    if (JSON.stringify(manifest.capabilityApi) !== JSON.stringify(pixelforgeBoundary.capabilityApi)) {
      throw new Error("Pixelforge capability API does not match engine-boundary.json");
    }
    if (JSON.stringify(manifest.builtAgainst) !== JSON.stringify(pixelforgeBoundary.builtAgainst)) {
      throw new Error("Pixelforge build provenance does not match engine-boundary.json");
    }
  }
  if (manifest.id === "noodle") {
    const expectedLocales = ["de", "ko", "pl"];
    const actualLocales = Object.keys(manifest.localizations ?? {}).sort();
    if (JSON.stringify(actualLocales) !== JSON.stringify(expectedLocales)) {
      throw new Error(`Noodle must provide maintained display metadata for ${expectedLocales.join(", ")}`);
    }
    for (const locale of expectedLocales) {
      const localization = manifest.localizations[locale];
      if (
        !localization ||
        JSON.stringify(Object.keys(localization).sort()) !== JSON.stringify(["description", "homeBrowserTab", "name"])
      ) {
        throw new Error(`Noodle ${locale} must contain only package and Home tab display metadata`);
      }
      if (
        JSON.stringify(Object.keys(localization.homeBrowserTab ?? {}).sort()) !== JSON.stringify(["ariaLabel", "label"])
      ) {
        throw new Error(`Noodle ${locale} must localize its Home tab label and accessibility label`);
      }
      assertLocalizedField(localization.name, 120, `Noodle ${locale} name`);
      assertLocalizedField(localization.description, 2_000, `Noodle ${locale} description`);
      assertLocalizedField(localization.homeBrowserTab.label, 40, `Noodle ${locale} Home tab label`);
      assertLocalizedField(localization.homeBrowserTab.ariaLabel, 100, `Noodle ${locale} Home tab accessibility label`);
      if (
        localization.description === manifest.description ||
        localization.homeBrowserTab.ariaLabel === manifest.contributions?.homeBrowserTab?.ariaLabel
      ) {
        throw new Error(`Noodle ${locale} must not copy untranslated English display metadata`);
      }
    }
  }
  if (manifest.id === "slurp2") {
    const expectedLocales = ["de", "ko", "pl"];
    const actualLocales = Object.keys(manifest.localizations ?? {}).sort();
    if (JSON.stringify(actualLocales) !== JSON.stringify(expectedLocales)) {
      throw new Error(`Slurp must provide maintained display metadata for ${expectedLocales.join(", ")}`);
    }
    for (const locale of expectedLocales) {
      const localization = manifest.localizations[locale];
      if (
        !localization ||
        JSON.stringify(Object.keys(localization).sort()) !== JSON.stringify(["description", "homeBrowserTab", "name"])
      ) {
        throw new Error(`Slurp ${locale} must contain only package and Home tab display metadata`);
      }
      if (
        JSON.stringify(Object.keys(localization.homeBrowserTab ?? {}).sort()) !== JSON.stringify(["ariaLabel", "label"])
      ) {
        throw new Error(`Slurp ${locale} must localize its Home tab label and accessibility label`);
      }
      assertLocalizedField(localization.name, 120, `Slurp ${locale} name`);
      assertLocalizedField(localization.description, 2_000, `Slurp ${locale} description`);
      assertLocalizedField(localization.homeBrowserTab.label, 40, `Slurp ${locale} Home tab label`);
      assertLocalizedField(localization.homeBrowserTab.ariaLabel, 100, `Slurp ${locale} Home tab accessibility label`);
      if (
        localization.description === manifest.description ||
        localization.homeBrowserTab.ariaLabel === manifest.contributions?.homeBrowserTab?.ariaLabel
      ) {
        throw new Error(`Slurp ${locale} must not copy untranslated English display metadata`);
      }
    }
  }
  ids.add(manifest.id);
  const readmePackageLink = `](packages/${manifest.id}/manifest.json)`;
  if (!readme.includes(readmePackageLink)) {
    throw new Error(`README.md must list package ${manifest.id} in the official catalog`);
  }
  if (!manifest.engine?.min || !manifest.engine?.maxExclusive) {
    throw new Error(`${manifest.id} must declare an Engine compatibility range`);
  }
  if (compareEngineVersions(manifest.engine.min, MIN_ENGINE_VERSION) < 0) {
    throw new Error(`${manifest.id} cannot support Engine versions below ${MIN_ENGINE_VERSION}`);
  }
  if (compareEngineVersions(manifest.engine.maxExclusive, manifest.engine.min) <= 0) {
    throw new Error(`${manifest.id} Engine compatibility range must be increasing`);
  }
  if (compareEngineVersions(manifest.engine.maxExclusive, REQUIRED_MAX_ENGINE_EXCLUSIVE) < 0) {
    throw new Error(
      `${manifest.id} must accept supported higher Engine versions below ${REQUIRED_MAX_ENGINE_EXCLUSIVE}`,
    );
  }
  assertManifestBuildProvenance(manifest);
  if (!OFFICIAL_PACKAGE_GUIDANCE[manifest.id]) {
    throw new Error(`Missing activation guidance and mode metadata for ${manifest.id}`);
  }
  if (manifest.description !== withPackageActivationGuidance(manifest.id, manifest.description)) {
    throw new Error(`Manifest description is missing activation guidance for ${manifest.id}`);
  }
  if (!["writer", "tracker", "misc"].includes(category)) {
    throw new Error(`Missing or invalid category for ${manifest.id}`);
  }
  const expectedCategory = expectedCategories.get(manifest.id);
  if (expectedCategory && category !== expectedCategory) {
    throw new Error(`Expected ${manifest.id} in ${expectedCategory}, found ${category}`);
  }
  if (!documentationUrl) throw new Error(`Missing documentation URL for ${manifest.id}`);
  if (iconUrl !== catalogArtworkUrl(manifest.id)) {
    throw new Error(`Missing or invalid catalog artwork URL for ${manifest.id}`);
  }
  // A ruleset ships as a ruleset file (held Engine catalog work, number given when it lands upstream), never a package zip.
  const isRuleset = isRulesetManifest(manifest);
  if (isRuleset) {
    assertRulesetFileCapability(manifest);
    for (const shipped of shippedRulesetApis.get(manifest.id) ?? []) assertRulesetCapabilityApiKept(manifest, shipped);
  }
  const expectedArtifactName = isRuleset
    ? rulesetArtifactName(manifest.id, manifest.version)
    : packageArtifactName(manifest.id, manifest.version);
  const expectedArtifactUrl = `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/${expectedArtifactName}`;
  if (artifact.url !== expectedArtifactUrl) {
    throw new Error(`Artifact URL for ${manifest.id} must be ${expectedArtifactUrl}`);
  }
  const artworkPath = await resolveContainedPortablePath(
    repoRoot,
    catalogArtworkRelativePath(manifest.id),
    `Catalog artwork for ${manifest.id}`,
  );
  const artwork = await readFile(artworkPath);
  const pngSignature = artwork.subarray(0, 8).toString("hex");
  if (pngSignature !== "89504e470d0a1a0a" || artwork.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error(`Catalog artwork for ${manifest.id} must be a valid PNG`);
  }
  const artworkWidth = artwork.readUInt32BE(16);
  const artworkHeight = artwork.readUInt32BE(20);
  if (artworkWidth !== CATALOG_ARTWORK_SIZE || artworkHeight !== CATALOG_ARTWORK_SIZE) {
    throw new Error(
      `Catalog artwork for ${manifest.id} must be ${CATALOG_ARTWORK_SIZE}x${CATALOG_ARTWORK_SIZE}, found ${artworkWidth}x${artworkHeight}`,
    );
  }
  const packageRoot = await resolveContainedPortablePath(
    join(repoRoot, "packages"),
    manifest.id,
    `Package directory for ${manifest.id}`,
  );
  const sourceManifestPath = await resolveContainedPortablePath(
    packageRoot,
    "manifest.json",
    `Manifest for ${manifest.id}`,
  );
  const sourceManifest = JSON.parse(await readFile(sourceManifestPath, "utf8"));
  if (JSON.stringify(sourceManifest) !== JSON.stringify(manifest)) {
    throw new Error(`Catalog manifest does not match packages/${manifest.id}/manifest.json`);
  }
  const artifactPath = await resolveContainedPortablePath(
    join(repoRoot, "artifacts"),
    expectedArtifactName,
    `Artifact for ${manifest.id}`,
  );
  const archive = await readFile(artifactPath);
  if (archive.byteLength !== artifact.bytes) throw new Error(`Artifact size mismatch for ${manifest.id}`);
  if (createHash("sha256").update(archive).digest("hex") !== artifact.sha256) {
    throw new Error(`Artifact checksum mismatch for ${manifest.id}`);
  }
  if (isRuleset) {
    // The file must be exactly what the build writes from the package source: its manifest, then every
    // declared file in order, so its file list, manifest and bytes are all checked at once.
    const sources = [];
    for (const declared of manifest.files) {
      sources.push({
        path: declared.path,
        data: await readFile(
          await resolveContainedPortablePath(packageRoot, declared.path, `Declared file for ${manifest.id}`),
        ),
      });
    }
    if (!packageFileBuffer(RULESET_FILE_FORMAT, manifest, sources).equals(archive)) {
      throw new Error(`Ruleset file for ${manifest.id} is not the one its package source builds`);
    }
    // Its language packs (Capability API 1.803): each the package's own locales/<language>.json byte for
    // byte, committed beside the ruleset file, its size and checksum as the entry lists them, and its store
    // card text the pack's own.
    const locales = entry.locales ?? {};
    if (!locales || typeof locales !== "object" || Array.isArray(locales))
      throw new Error(`Language packs for ${manifest.id} are not a map`);
    const packTexts = new Map();
    for (const [locale, pack] of Object.entries(locales)) {
      const packName = rulesetLanguagePackName(manifest.id, manifest.version, locale);
      const extraKeys = Object.keys(pack ?? {}).filter(
        (key) => !["url", "sha256", "bytes", "name", "description"].includes(key),
      );
      if (extraKeys.length) throw new Error(`Language pack ${locale} for ${manifest.id} holds "${extraKeys[0]}"`);
      if (pack.url !== `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/${packName}`) {
        throw new Error(`Language pack URL for ${manifest.id} ${locale} must name artifacts/${packName}`);
      }
      const packBytes = await readFile(
        await resolveContainedPortablePath(join(repoRoot, "artifacts"), packName, `Language pack for ${manifest.id}`),
      );
      if (packBytes.byteLength !== pack.bytes)
        throw new Error(`Language pack size mismatch for ${manifest.id} ${locale}`);
      if (createHash("sha256").update(packBytes).digest("hex") !== pack.sha256) {
        throw new Error(`Language pack checksum mismatch for ${manifest.id} ${locale}`);
      }
      const source = await readFile(
        await resolveContainedPortablePath(packageRoot, `locales/${locale}.json`, `Translation for ${manifest.id}`),
      );
      if (!source.equals(packBytes))
        throw new Error(`Language pack ${packName} is not packages/${manifest.id}/locales/${locale}.json`);
      const listing = JSON.parse(packBytes.toString("utf8")).package ?? {};
      if (pack.name !== listing.name || pack.description !== listing.description) {
        throw new Error(
          `Language pack ${locale} for ${manifest.id} lists a name or description its pack does not hold`,
        );
      }
      if (typeof pack.name !== "string" || pack.name.length < 1 || pack.name.length > RULESET_LANGUAGE_PACK_NAME_MAX) {
        throw new Error(
          `Language pack ${locale} for ${manifest.id} has a name the Engine refuses (1 to ${RULESET_LANGUAGE_PACK_NAME_MAX} characters)`,
        );
      }
      if (typeof pack.description !== "string" || pack.description.length > RULESET_LANGUAGE_PACK_DESCRIPTION_MAX) {
        throw new Error(
          `Language pack ${locale} for ${manifest.id} has a ${pack.description?.length}-character description, over the Engine's ${RULESET_LANGUAGE_PACK_DESCRIPTION_MAX}: the Engine would drop the ruleset from the catalog`,
        );
      }
      packTexts.set(locale, packBytes.toString("utf8"));
    }
    assertRulesetLanguagePacks(manifest, packTexts);
  } else {
    const listed = readZip(["-Z1", artifactPath], {
      packageId: manifest.id,
      artifactPath,
      purpose: "inspect",
    });
    const actualFiles = listed.stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((path) => assertPortableRelativePath(path, `Archived file for ${manifest.id}`))
      .sort();
    const declaredFiles = ["manifest.json", ...manifest.files.map((file) => file.path)].sort();
    if (JSON.stringify(actualFiles) !== JSON.stringify(declaredFiles)) {
      throw new Error(`Artifact file list mismatch for ${manifest.id}`);
    }

    const archivedManifest = readZip(["-p", artifactPath, "manifest.json"], {
      packageId: manifest.id,
      artifactPath,
      member: "manifest.json",
      purpose: "read",
    });
    if (JSON.stringify(JSON.parse(archivedManifest.stdout.toString("utf8"))) !== JSON.stringify(manifest)) {
      throw new Error(`Archived manifest does not match the catalog for ${manifest.id}`);
    }
  }

  for (const entrypoint of Object.values(manifest.entrypoints)) {
    if (entrypoint && !declaredPaths.has(entrypoint)) {
      throw new Error(`Undeclared entrypoint ${entrypoint} for ${manifest.id}`);
    }
  }
  const browserTabIconPaths = manifest.contributions?.homeBrowserTab?.iconPaths ?? [];
  if (browserTabIconPaths.length > 2) {
    throw new Error(`${manifest.id} declares more than two Home browser tab icons`);
  }
  for (const iconPath of browserTabIconPaths) {
    assertPortableRelativePath(iconPath, `Home browser tab icon for ${manifest.id}`);
    if (!declaredPaths.has(iconPath)) {
      throw new Error(`Undeclared Home browser tab icon ${iconPath} for ${manifest.id}`);
    }
    if (!/\.(?:gif|jpe?g|png|webp)$/iu.test(iconPath)) {
      throw new Error(`Unsupported Home browser tab icon format ${iconPath} for ${manifest.id}`);
    }
  }
  await assertDeclaredFilesMatchManifest({ manifest, packageRoot, artifactPath });

  const { server, phoneServer, client } = manifest.entrypoints;
  for (const entrypoint of [server, phoneServer, client].filter(Boolean)) {
    const syntax = spawnSync(
      process.execPath,
      ["--check", await resolveContainedPortablePath(packageRoot, entrypoint, `Runtime entrypoint for ${manifest.id}`)],
      { encoding: "utf8" },
    );
    if (syntax.status !== 0) {
      throw new Error(syntax.stderr || syntax.stdout || `Invalid ${entrypoint} syntax for ${manifest.id}`);
    }
  }
  if (manifest.kind.includes("turn-game")) await validateTurnGameRuntime(manifest, packageRoot);

  // A `ruleset` package ships a validated data asset instead of an Agent, so the
  // agent-definition contract below cannot apply to it; the ruleset contract takes
  // its place. Everything else in this loop still applies to both shapes. The
  // contract check itself runs for every package, because the binding between the
  // kind and the reserved asset has to hold in both directions.
  if (assertRulesetPackageContract(manifest)) {
    const document = assertRulesetAssetDocument(
      await readFile(
        await resolveContainedPortablePath(packageRoot, RULESET_ASSET_PATH, `Ruleset asset for ${manifest.id}`),
        "utf8",
      ),
      manifest.id,
    );
    // Catalogs ship beside the ruleset file, so the checks below read every entry from them too.
    const catalogSources = new Map();
    for (const catalogPath of rulesetCatalogAssetPaths(manifest)) {
      const path = await resolveContainedPortablePath(packageRoot, catalogPath, `Catalog asset for ${manifest.id}`);
      catalogSources.set(catalogPath, await readFile(path, "utf8"));
    }
    assertRulesetCatalogs(manifest, document, catalogSources);
    // What the Engine does not resolve at install: names given to entries of catalog files, and the
    // items starting gear names.
    assertRulesetReferences(manifest, document, catalogSources);
    assertRulesetStartingGear(manifest, document, catalogSources);
  } else {
    if (!manifest.entrypoints.agents) throw new Error(`Missing agent definition entrypoint for ${manifest.id}`);
    const agentDefinitions = JSON.parse(
      await readFile(
        await resolveContainedPortablePath(
          packageRoot,
          manifest.entrypoints.agents,
          `Agent entrypoint for ${manifest.id}`,
        ),
        "utf8",
      ),
    );
    if (!Array.isArray(agentDefinitions) || agentDefinitions.length === 0) {
      throw new Error(`Missing agent definitions for ${manifest.id}`);
    }
    if (!agentDefinitions.some((definition) => definition.id === manifest.id)) {
      throw new Error(`Package ${manifest.id} does not define its matching agent id`);
    }
    const matchingDefinitions = agentDefinitions.filter((definition) => definition.id === manifest.id);
    const activeAgentDescription = withoutPackageActivationGuidance(manifest.id, manifest.description);
    if (
      matchingDefinitions.some(
        (definition) =>
          definition.description !== manifest.description && definition.description !== activeAgentDescription,
      )
    ) {
      throw new Error(`Package ${manifest.id} agent description does not match its manifest description`);
    }
    for (const definition of agentDefinitions) {
      if (!definition?.id || agentDefinitionIds.has(definition.id)) {
        throw new Error(`Duplicate or missing agent definition id: ${definition?.id}`);
      }
      if (!["writer", "tracker", "misc"].includes(definition.category)) {
        throw new Error(`Invalid agent category for ${definition.id}`);
      }
      if (typeof definition.defaultPromptTemplate !== "string") {
        throw new Error(`Missing default prompt template for ${definition.id}`);
      }
      agentDefinitionIds.add(definition.id);
    }
    if (manifest.id === "beholder") {
      // Canonical GENERAL_PROMPT from GetBeholder/Beholder-ME at ecee80e57cb84ad54c02c9c1b3d081e8cbd2799b.
      const prompt = matchingDefinitions[0]?.defaultPromptTemplate ?? "";
      const promptSha256 = createHash("sha256").update(prompt).digest("hex");
      if (
        prompt.length !== 3_709 ||
        promptSha256 !== "03fd72e0569a389c9cf6241fb61ee6fd8e9ed9f26a9b1cc7ed5ef61f073c5002"
      ) {
        throw new Error("Beholder must ship the canonical benchmarked 3,709-character delta prompt");
      }
      if (compareEngineVersions(manifest.engine.min, "2.4.3") < 0) {
        throw new Error("Beholder's delta prompt requires Engine 2.4.3 or newer");
      }
    }
  }

  const hasServer = Boolean(manifest.entrypoints.server);
  const hasClient = Boolean(manifest.entrypoints.client);
  if (hasServer !== Boolean(manifest.restartRequired)) {
    throw new Error(`${manifest.id} restart requirement does not match its server runtime`);
  }
  if (hasClient && !manifest.permissions.includes("ui")) {
    throw new Error(`${manifest.id} client runtime is missing the ui permission`);
  }
  if (manifest.kind.includes("turn-game")) {
    if (!hasServer || !hasClient || !manifest.contributions?.conversationGame) {
      throw new Error(`${manifest.id} does not provide the complete Conversation game contract`);
    }
  }
  if (manifest.kind.includes("maps")) {
    if (!manifest.permissions.includes("routes")) throw new Error(`${manifest.id} is missing the routes permission`);
    const slots = new Set(manifest.contributions?.slots ?? []);
    for (const slot of ["chat-settings", "spatial-workspace", "chat-runtime", "game-world-map"]) {
      if (!slots.has(slot)) throw new Error(`${manifest.id} is missing the ${slot} contribution`);
    }
    const clientSource = await readFile(
      await resolveContainedPortablePath(
        packageRoot,
        manifest.entrypoints.client,
        `Client entrypoint for ${manifest.id}`,
      ),
      "utf8",
    );
    if (forbiddenHierarchicalMapsPinkText.test(clientSource)) {
      throw new Error(`${manifest.id} generated client still contains pink-default text styling`);
    }
    if (/\bReact\.createElement\b/u.test(clientSource)) {
      throw new Error(`${manifest.id} client runtime references an undefined classic React JSX global`);
    }
    if (/\bcreatePortal\s*\(/u.test(clientSource)) {
      throw new Error(`${manifest.id} client runtime references an undefined createPortal global`);
    }
    if (!clientSource.includes("data-marinara-maps-workspace-overlay")) {
      throw new Error(`${manifest.id} client runtime is missing the viewport workspace overlay contract`);
    }
    if (!clientSource.includes("data-chat-floating-panel")) {
      throw new Error(`${manifest.id} client runtime is missing the chat floating panel contract`);
    }
    for (const marker of [
      "data-marinara-maps-workspace-styles",
      "data-marinara-maps-world-canvas",
      "data-marinara-maps-world-styles",
      "mari-maps-workspace-grid",
      "mari-maps-ai-grid",
    ]) {
      if (!clientSource.includes(marker)) {
        throw new Error(`${manifest.id} client runtime is missing the ${marker} layout contract`);
      }
    }
  }
  const packageAssetPaths = manifest.contributions?.assets?.paths;
  if (packageAssetPaths !== undefined) {
    if (!Array.isArray(packageAssetPaths) || packageAssetPaths.length === 0 || packageAssetPaths.length > 256) {
      throw new Error(`${manifest.id} must declare between 1 and 256 package asset paths`);
    }
    for (const assetPath of packageAssetPaths) {
      assertPortableRelativePath(assetPath, `Package asset for ${manifest.id}`);
      if (!declaredPaths.has(assetPath)) {
        throw new Error(`Undeclared package asset ${assetPath} for ${manifest.id}`);
      }
      if (!/\.(?:gif|jpe?g|json|png|webp)$/iu.test(assetPath)) {
        throw new Error(`Unsupported package asset format ${assetPath} for ${manifest.id}`);
      }
    }
  }
  if (manifest.contributions?.slots?.includes("game-surface")) {
    if (!hasClient) {
      throw new Error(`${manifest.id} declares the game-surface slot without a client entrypoint`);
    }
    const surfaceClass = manifest.contributions?.gameSurface?.surfaceClass;
    if (typeof surfaceClass !== "string" || surfaceClass.trim().length === 0) {
      throw new Error(`${manifest.id} game-surface contribution is missing its surface class`);
    }
    const clientSource = await readFile(
      await resolveContainedPortablePath(
        packageRoot,
        manifest.entrypoints.client,
        `Client entrypoint for ${manifest.id}`,
      ),
      "utf8",
    );
    // surfaceClass is a host-side styling hook (the Engine applies it to its own
    // mount container), so the client contract is the custom element the module
    // loader instantiates for this package.
    const elementTag = `marinara-capability-${manifest.id}`;
    if (!clientSource.includes(elementTag)) {
      throw new Error(`${manifest.id} client runtime is missing the ${elementTag} game-surface contract`);
    }
  }
  if (manifest.kind.includes("conversation-calls")) {
    if (!manifest.permissions.includes("routes")) throw new Error(`${manifest.id} is missing the routes permission`);
    const slots = new Set(manifest.contributions?.slots ?? []);
    for (const slot of ["conversation-toolbar", "conversation-surface", "chat-settings"]) {
      if (!slots.has(slot)) throw new Error(`${manifest.id} is missing the ${slot} contribution`);
    }
    if (manifest.entrypoints?.server) {
      const serverSource = await readFile(
        await resolveContainedPortablePath(
          packageRoot,
          manifest.entrypoints.server,
          `Server entrypoint for ${manifest.id}`,
        ),
        "utf8",
      );
      if (serverSource.includes("I lost the thread for a second. Could you repeat that?")) {
        throw new Error(`${manifest.id} server runtime still contains the hardcoded generation fallback`);
      }
    }
    if (manifest.entrypoints?.client) {
      const clientSource = await readFile(
        await resolveContainedPortablePath(
          packageRoot,
          manifest.entrypoints.client,
          `Client entrypoint for ${manifest.id}`,
        ),
        "utf8",
      );
      for (const marker of ["data-marinara-call-video-fit", "data-marinara-call-stage", "data-marinara-call-chat"]) {
        if (!clientSource.includes(marker)) {
          throw new Error(`${manifest.id} client runtime is missing the ${marker} layout contract`);
        }
      }
    }
  }
}

// The loop above only ever sees `catalog.packages`, so a package held out of
// every catalog by INCOMPLETE_PACKAGE_IDS had no byte check at all — which is
// how pixelforge shipped a manifest, artifact, and source that disagreed
// (#544). Sweep the rest of packages/ with the same assertions.
const uncataloguedIntegrity = await assertEveryPackageManifestIntegrity({ repoRoot, cataloguedIds: ids });

// The avatar packages are checked from source whether or not they are listed yet, because they are
// built ahead of the Engine surfaces that read them (scripts/avatar-package-checks.mjs).
for (const id of AVATAR_PACKAGE_IDS) {
  const packageRoot = await resolveContainedPortablePath(join(repoRoot, "packages"), id, `Package directory for ${id}`);
  const manifest = JSON.parse(
    await readFile(await resolveContainedPortablePath(packageRoot, "manifest.json", `Manifest for ${id}`), "utf8"),
  );
  const agentDefinitions = JSON.parse(
    await readFile(
      await resolveContainedPortablePath(packageRoot, manifest.entrypoints?.agents, `Agent entrypoint for ${id}`),
      "utf8",
    ),
  );
  assertAvatarPackageContract(manifest, agentDefinitions);
}

// Guidance may be authored ahead of listing for an incomplete package (its id
// is absent from the catalog by design), so exempt those ids from exactness.
const guidanceIds = Object.keys(OFFICIAL_PACKAGE_GUIDANCE)
  .filter((id) => !INCOMPLETE_PACKAGE_IDS.has(id))
  .sort();
if (JSON.stringify(guidanceIds) !== JSON.stringify([...ids].sort())) {
  throw new Error("Official package activation guidance must cover exactly the downloadable catalog");
}

// artifacts/ keeps only what a catalog on this branch or on main names (CONTRIBUTING.md § Repository Layout).
const artifactRetention = await artifactRetentionReport(repoRoot, `origin/${process.env.GITHUB_BASE_REF || "staging"}`);
if (artifactRetention.unreadRef) {
  console.log(`artifacts/: ${artifactRetention.unreadRef} could not be read, so retention was not checked.`);
} else if (artifactRetention.added.length > 0) {
  throw new Error(
    `This branch adds ${artifactRetention.added.length} file(s) to artifacts/ that no catalog on this branch or on origin/main names. ` +
      `Delete them (git rm for a committed file): ${artifactRetention.added.map((name) => `artifacts/${name}`).join(" ")}`,
  );
}
if (!artifactRetention.unreadRef && artifactRetention.leftover.length > 0) {
  console.log(
    `artifacts/: no catalog names these any more, and the next build deletes them: ${artifactRetention.leftover.join(", ")}`,
  );
}

// Counted over the PUBLISHED lanes — what a stable user actually receives.
// Staging-only packages live in the preview overlay and are counted separately.
// A ruleset ships neither a server runtime nor an Agent, so the agent/feature
// split does not describe it: "no server entrypoint" would silently file it under
// agents. It gets its own count instead of being miscounted as one.
const rulesets = publishedCatalog.packages.filter((entry) => isRulesetPackage(entry.manifest)).length;
const agentOnly = publishedCatalog.packages.filter(
  (entry) => !isRulesetPackage(entry.manifest) && !entry.manifest.entrypoints.server,
).length;
const features = publishedCatalog.packages.length - agentOnly - rulesets;
if (publishedCatalog.packages.length !== 47 || agentOnly !== 27 || features !== 20 || rulesets !== 0) {
  throw new Error(`Expected 27 agents, 20 features, and 0 rulesets, found ${agentOnly}, ${features}, and ${rulesets}`);
}
console.log(
  `Catalog valid: ${publishedCatalog.packages.length} packages (${agentOnly} agents, ${features} features, ${rulesets} rulesets).`,
);
if (uncataloguedIntegrity.checked.length > 0) {
  const withoutArtifact = uncataloguedIntegrity.withoutArtifact;
  console.log(
    `Uncatalogued package manifests valid: ${uncataloguedIntegrity.checked.join(", ")}` +
      `${withoutArtifact.length > 0 ? ` (source only, no committed artifact: ${withoutArtifact.join(", ")})` : ""}.`,
  );
}
if (previewCatalog.packages.length > 0) {
  console.log(
    `Preview overlay valid: ${previewCatalog.packages.length} staging-only package(s) (${previewCatalog.packages
      .map((entry) => entry.manifest.id)
      .sort()
      .join(", ")}) — hidden from stable users.`,
  );
}
console.log(
  `Catalog lanes valid: ${[...catalogsByMajor.entries()]
    .map(([major, lane]) => `v${major}=${lane.packages.length}`)
    .join(", ")}; legacy=v${LEGACY_CATALOG_MAJOR}.`,
);
