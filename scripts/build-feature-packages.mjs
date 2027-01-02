import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { analyze } from "eslint-scope";
import { latestEcmaVersion, parse } from "espree";
import { catalogArtworkUrl } from "./catalog-artwork.mjs";
import { createDeterministicZip } from "./deterministic-zip.mjs";
import { readCatalogFamily, writeCatalogFamily } from "./catalog-lanes.mjs";
import { assertPackagePrivateImportBoundary } from "./package-engine-boundary.mjs";
import { withPackageActivationGuidance } from "./catalog-package-guidance.mjs";
import { writeEnglishPackageLocale } from "./package-locales.mjs";
import {
  HOST_CAPABILITY_API,
  hostModulesPlugin,
  runEsbuild,
  sharedTreeShakingPlugin,
} from "./esbuild-host-plugins.mjs";
import { assertClientHostGates } from "./client-host-gates.mjs";
import {
  assertPhoneServer,
  buildPhoneServer,
  loadPhoneServerTool,
  PHONE_SERVER_FILE,
  withPhoneServer,
} from "./phone-server.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine"));
// Asked for before anything is written: a checkout without the tool stops the build.
const phoneServerTool = await loadPhoneServerTool(engineRoot);

// Tool binaries run as JS entrypoints under the current Node instead of via
// `pnpm exec`: pnpm is a .cmd on Windows that bare spawnSync cannot start, and
// shell-mode spawning would mangle arguments that contain spaces (the esbuild
// banner). Resolution goes through the engine workspace that declares each
// tool, so the pnpm strict layout still applies.
const engineClientRequire = createRequire(pathToFileURL(join(engineRoot, "packages/client/package.json")));
// esbuild honors NODE_PATH; `pnpm exec` used to provide the module paths, so
// list every workspace node_modules a vendored source can import from (pnpm's
// strict layout keeps each package's deps in its own node_modules symlinks).
// This repo's own node_modules comes FIRST so a package pinned in BOTH repos
// (zod) resolves to a single copy everywhere — the vendored shared dist
// already reaches it by directory walk-up, and two distinct realpaths would
// bundle twice (review finding: doubled zod bloated every bundle ~6-20%).
const engineNodePathDirs = [
  join(repoRoot, "node_modules"),
  join(engineRoot, "node_modules"),
  join(engineRoot, "packages/server/node_modules"),
  join(engineRoot, "packages/shared/node_modules"),
  join(engineRoot, "packages/client/node_modules"),
];
let engineNodePath = engineNodePathDirs.join(process.platform === "win32" ? ";" : ":");

const artifactsDir = join(repoRoot, "artifacts");
const packagesDir = join(repoRoot, "packages");
const sourcesRoot = join(repoRoot, "sources/engine");
const hierarchicalMapsSourceRoot = join(packagesDir, "hierarchical-maps/src/engine");
const sourceRoot = process.env.MARINARA_ENGINE_SOURCE_ROOT
  ? resolve(process.env.MARINARA_ENGINE_SOURCE_ROOT)
  : existsSync(sourcesRoot)
    ? sourcesRoot
    : engineRoot;
// An external MARINARA_ENGINE_SOURCE_ROOT tree carries its own dependency
// installs; without these entries its bare imports (e.g. chess.js) cannot
// resolve (review finding).
if (process.env.MARINARA_ENGINE_SOURCE_ROOT && sourceRoot !== engineRoot && sourceRoot !== sourcesRoot) {
  engineNodePath = [
    ...engineNodePathDirs.slice(0, 1),
    join(sourceRoot, "node_modules"),
    join(sourceRoot, "packages/server/node_modules"),
    join(sourceRoot, "packages/shared/node_modules"),
    join(sourceRoot, "packages/client/node_modules"),
    ...engineNodePathDirs.slice(1),
  ].join(process.platform === "win32" ? ";" : ":");
}
const packageSharedEntry = join(repoRoot, "sources/package-shared.ts");
const sharedBundleEntry = process.env.MARINARA_ENGINE_SHARED_ROOT
  ? join(resolve(process.env.MARINARA_ENGINE_SHARED_ROOT), "packages/shared/dist/index.js")
  : packageSharedEntry;
const MIN_ENGINE_VERSION = "2.3.0";
const MAX_ENGINE_EXCLUSIVE = "4.0.0";
// Every package built here takes the Engine's own code through its host (`__MARINARA_HOST__` and api.runtime), so each
// one requires the capability API that provides it. That, not engine.min, gates them: an Engine without it never
// installs these versions and keeps the one it has (Pasta-Devs/Marinara-Agents#1487).
const [hostApiMajor, hostApiMinor] = HOST_CAPABILITY_API.split(".").map(Number);
const PACKAGE_CAPABILITY_API = Object.freeze({ major: hostApiMajor, minor: hostApiMinor });
// Default Engine baseline for the host namespace and api.runtime members (Engine#7869 and #7868).
// A feature's engine-boundary.json may require a newer public contract and source baseline.
const PACKAGE_BUILT_AGAINST = Object.freeze({
  engineVersion: "2.5.0",
  engineCommit: "25f8df7b0a388fe36f657d69c6fcaa9f27e066ed",
});
// Capability API 1.387 ships Engine E2 (no built-in recall where Long-Term Memory is on) with E3, so only an Engine
// that leaves recall to this package installs the version that learns from chat messages (Pasta-Devs/Marinara-Agents#1744).
// Capability API 1.390 lets the Engine draw the agent page header (agentDetail.header: "engine"); 1.820 adds the
// chat-activity slot, so an Engine without it refuses the manifest instead of dropping the Agent activity card.
// 1.864 is past Engine 2.5.3 (1.837), whose API client sends the CSRF header on writes only; the package's requests go
// through the Engine's client and use its Switch (1.830) and Tabs (1.832), so an older Engine keeps the version it has
// (Pasta-Devs/Marinara-Agents#2740, decision 11). 1.866 gives it its own folder (api.files, with adoptLegacyFolder for
// the data folder's long-term-memory) and routes on standard Request and Response (Pasta-Devs/Marinara-Engine#11001).
const LONG_TERM_MEMORY_CAPABILITY_API = Object.freeze({ major: 1, minor: 866 });
// The host resolves the chat's World Maps reference lorebook through its normal triggers (#1603), and from 1.865 its
// dropdowns open above the full-screen editor (Pasta-Devs/Marinara-Engine#10997), which uses the host's Select.
const HIERARCHICAL_MAPS_CAPABILITY_API = Object.freeze({ major: 1, minor: 865 });
// Capability API 1.819 gives packages characters on api.runtime.resources and the `character-write` permission
// (Pasta-Devs/Marinara-Engine#9043), so Calls, Noodle and Slurp stop bundling the Engine's characters storage
// (Pasta-Devs/Marinara-Agents#2242). Built against the Engine commit that added it.
const HOST_CHARACTERS_CAPABILITY_API = Object.freeze({ major: 1, minor: 819 });
const HOST_CHARACTERS_BUILT_AGAINST = Object.freeze({
  engineVersion: "2.5.2",
  engineCommit: "c18c1af639cd2c253c13f8ca392ac450065025d3",
});
// Capability API 1.866 gives packages their own folder (api.files, with adoptLegacyFolder for the folders a manifest
// lists in `legacyDataFolders`) and routes on standard Request and Response (api.registerRoutes)
// (Pasta-Devs/Marinara-Engine#11001). An older Engine refuses the manifest. Built against the commit that added it.
const PACKAGE_FILES_CAPABILITY_API = Object.freeze({ major: 1, minor: 866 });
const PACKAGE_FILES_BUILT_AGAINST = Object.freeze({
  engineVersion: "2.5.3",
  engineCommit: "c3f389846a760472995c3c6891ca047a0b646d8c",
});
// Capability API 1.867 gives packages api.media, the Engine's pictures by the URL it serves them at, so Noodle reads
// gallery pictures and Calls reads avatars without node:fs (Pasta-Devs/Marinara-Engine#11037). Built against the commit
// that added it.
const ENGINE_MEDIA_CAPABILITY_API = Object.freeze({ major: 1, minor: 867 });
const ENGINE_MEDIA_BUILT_AGAINST = Object.freeze({
  engineVersion: "2.5.3",
  engineCommit: "6f22299d98c2c0e6a0f73d2c938dcb255ecf82b6",
});
// Capability API 1.868: web routes get the parsed body and query, send a returned value as JSON and take a body of any
// type, such as a .zip (Pasta-Devs/Marinara-Engine#11052). It includes 1.867, the Engine's pictures by URL (api.media)
// and private package files (#11037). Built against the commit that added 1.868.
const ROUTE_CONTRACT_CAPABILITY_API = Object.freeze({ major: 1, minor: 868 });
const ROUTE_CONTRACT_BUILT_AGAINST = Object.freeze({
  engineVersion: "2.5.3",
  engineCommit: "20e3323d400299504ead4432eb2e79b7a3f8ce62",
});
const hierarchicalMapsOwnedSourcePaths = [
  "packages/server/src/routes/spatial-context.routes.ts",
  "packages/server/src/services/spatial-context",
  "packages/server/src/services/storage/spatial-context.storage.ts",
  "packages/client/src/features/spatial-context",
  "packages/client/src/hooks/use-spatial-context.ts",
  "packages/client/src/components/game/GameWorldMap.tsx",
  "packages/maps-shared",
];
const longTermMemoryOwnedSourcePaths = [
  "packages/shared/src/features/agents/long-term-memory",
  "packages/server/src/services/long-term-memory",
  "packages/client/src/features/long-term-memory",
];
const longTermMemorySourceRoot = join(packagesDir, "long-term-memory/src/engine");
// The archivist pictures for setup and the tour. The package ships every picture in the folder; the client names
// them in features/long-term-memory/onboarding/assets.ts.
const longTermMemoryServedAssetPaths = readdirSync(join(packagesDir, "long-term-memory/assets/onboarding"))
  .filter((filename) => filename.endsWith(".webp"))
  .sort()
  .map((filename) => `assets/onboarding/${filename}`);
const memoryNagSourceRoot = join(packagesDir, "memory-nag/src/engine");
const memoryNagOwnedSourcePaths = [
  "packages/shared/src/features/agents/memory-nag",
  "packages/server/src/services/memory-nag",
  "packages/client/src/features/memory-nag",
];
const saucelingsSourceRoot = join(packagesDir, "saucelings/src/engine");
const saucelingsOwnedSourcePaths = [
  "packages/shared/src/features/agents/saucelings",
  "packages/server/src/services/saucelings",
  "packages/client/src/features/saucelings",
];
// The sprite pipeline writes sprites/atlas.json with every species sheet, effect and scene it made; the package
// ships exactly those, so a new species or view needs no edit here.
const saucelingsAtlas = JSON.parse(readFileSync(join(packagesDir, "saucelings/sprites/atlas.json"), "utf8"));
const saucelingsSpritePaths = [
  "sprites/atlas.json",
  ...Object.values(saucelingsAtlas.sheets),
  ...Object.values(saucelingsAtlas.effects).map((effect) => effect.path),
  ...Object.values(saucelingsAtlas.scenes),
  saucelingsAtlas.extras.path,
  saucelingsAtlas.auras.path,
  saucelingsAtlas.moves.path,
  ...Object.values(saucelingsAtlas.live.sheets).map((sheet) => sheet.path),
];
const noodleSourceRoot = join(packagesDir, "noodle/src/engine");
const noodleOwnedSourcePaths = [
  "packages/client/src/components/noodle",
  "packages/client/src/hooks/use-noodle.ts",
  "packages/client/src/hooks/use-noodle-custom-emojis.ts",
  "packages/client/src/lib/noodle-custom-emojis.ts",
  "packages/client/src/localization/locales",
  "packages/client/src/noodle-package-entry.tsx",
  "packages/client/src/stores/noodle-package.store.ts",
  "packages/server/src/db/schema/noodle.ts",
  "packages/server/src/routes/noodle.routes.ts",
  "packages/server/src/services/noodle/noodle-ambient-profile-generation.service.ts",
  "packages/server/src/services/noodle/noodle-ambient-profiles.ts",
  "packages/server/src/services/noodle/noodle-context.ts",
  "packages/server/src/services/noodle/noodle-generated-activity.service.ts",
  "packages/server/src/services/noodle/noodle-generated-profiles.ts",
  "packages/server/src/services/noodle/noodle-generated-refresh.ts",
  "packages/server/src/services/noodle/noodle-generation-log.ts",
  "packages/server/src/services/noodle/noodle-handle.ts",
  "packages/server/src/services/noodle/noodle-image-prompt-rewrite.ts",
  "packages/server/src/services/noodle/noodle-image-format.ts",
  "packages/server/src/services/noodle/noodle-image-prompt.ts",
  "packages/server/src/services/noodle/noodle-image-retry.ts",
  "packages/server/src/services/noodle/noodle-interaction-policy.ts",
  "packages/server/src/services/noodle/noodle-ltm-recall.ts",
  "packages/server/src/services/noodle/noodle-model-capabilities.ts",
  "packages/server/src/services/noodle/noodle-operation-lock.ts",
  "packages/server/src/services/noodle/noodle-participant-selection.ts",
  "packages/server/src/services/noodle/noodle-post-target.ts",
  "packages/server/src/services/noodle/noodle-profile-selection.ts",
  "packages/server/src/services/noodle/noodle-prompt.ts",
  "packages/server/src/services/noodle/noodle-public-generation.service.ts",
  "packages/server/src/services/noodle/noodle-public-images.service.ts",
  "packages/server/src/services/noodle/noodle-public-profiles.service.ts",
  "packages/server/src/services/noodle/noodle-public-prompt.service.ts",
  "packages/server/src/services/noodle/noodle-public-support.ts",
  "packages/server/src/services/noodle/noodle-prompt-safety.ts",
  "packages/server/src/services/noodle/noodle-refresh-schedule.ts",
  "packages/server/src/services/noodle/noodle-refresh-scheduler.service.ts",
  "packages/server/src/services/noodle/noodle-response-format.ts",
  "packages/server/src/services/noodle/noodle-vision.ts",
  "packages/server/src/services/noodle/server-entry.ts",
  "packages/server/src/services/prompt-overrides/registry/noodle.ts",
  "packages/server/src/services/storage/noodle.storage.ts",
];
const slurp2SourceRoot = join(packagesDir, "slurp2/src/engine");
const slurp2LazyLocalePaths = ["de", "ko", "pl"].map(
  (language) => `src/engine/packages/client/src/slp/locales/${language}.json`,
);
// The Engine serves a package asset only when `contributions.assets.paths` names it. The Basic setup demo
// post's teaser pictures ship with Slurp: the Engine never had them.
const slurp2ServedAssetPaths = [
  "assets/mari/Mari_noodler_teaser_locked.webp",
  "assets/mari/Mari_noodler_teaser_unlocked.webp",
  ...slurp2LazyLocalePaths,
];
const slurp2OwnedSourcePaths = [
  "packages/client/src/slp",
  "packages/server/src/slp",
  "packages/shared/src/slp",
  "packages/server/src/services/garnish-ads",
  "packages/server/src/db/schema/slurp.ts",
];
// Calls owns these files.
const conversationCallsSourceRoot = join(packagesDir, "conversation-calls/src/engine");
const conversationCallsOwnedSourcePaths = [
  "packages/client/src/components/chat/ConversationCallSurface.tsx",
  "packages/client/src/lib/call-audio-session.ts",
  "packages/client/src/lib/call-mic-segmenter.ts",
  "packages/client/src/lib/call-reply-stream.ts",
  "packages/client/src/lib/call-speech-queue.ts",
  "packages/server/src/routes/conversation-calls.routes.ts",
  "packages/server/src/services/conversation/call-character-videos.service.ts",
  "packages/server/src/services/conversation/call-command.ts",
  "packages/server/src/services/conversation/call-files.ts",
  "packages/server/src/services/conversation/call-model-pick.ts",
  "packages/server/src/services/conversation/call-transcription.ts",
  "packages/server/src/services/conversation/call-turn-stream.ts",
  "packages/server/src/services/conversation/call-upload.ts",
  // Replaces the vendored host shim, which rang nothing when registered as the [call] service.
  "packages/server/src/services/generation/conversation-call-command-runtime.ts",
];
// Blackjack is the first turn game written here rather than extracted from the Engine: its engine, board, setup,
// hook and store are package-owned and stack over the vendored turn-game framework (and Poker's deck and RNG).
const blackjackSourceRoot = join(packagesDir, "blackjack/src/engine");
const blackjackOwnedSourcePaths = [
  "packages/shared/src/features/turn-games/blackjack",
  "packages/client/src/components/chat/BlackjackBoard.tsx",
  "packages/client/src/components/chat/BlackjackSetup.tsx",
  "packages/client/src/hooks/use-blackjack.ts",
  "packages/client/src/stores/blackjack-game.store.ts",
];
// Wordle is written here in Blackjack's layout. Its server entry also keeps each chat's daily results through
// api.runtime.persistence, so it needs no host runtime overlay. Offered to staging testers only until the maintainer
// promotes it (STAGING_ONLY_PACKAGE_IDS in scripts/catalog-incomplete.mjs).
const wordleSourceRoot = join(packagesDir, "wordle/src/engine");
const wordleOwnedSourcePaths = [
  "packages/shared/src/features/turn-games/wordle",
  "packages/server/src/services/wordle",
  "packages/client/src/components/chat/WordleBoard.tsx",
  "packages/client/src/components/chat/WordleSetup.tsx",
  "packages/client/src/hooks/use-wordle.ts",
  "packages/client/src/stores/wordle-game.store.ts",
];
// Story Writer is written here too. Its server keeps stories through api.runtime.persistence, so it needs no host
// runtime overlay. A directory entry owns everything under it (ownedCapturePaths matches by prefix).
const storyWriterSourceRoot = join(packagesDir, "story-writer/src/engine");
const storyWriterOwnedSourcePaths = [
  "packages/client/src/story-writer-package-entry.tsx",
  "packages/client/src/components/story-writer",
  "packages/client/src/hooks/use-story-writer.ts",
  "packages/client/src/hooks/use-engine-resources.ts",
  "packages/client/src/hooks/use-story-generation.ts",
  "packages/client/src/lib/story-writer",
  "packages/client/src/localization",
  "packages/server/src/services/story-writer",
];
// The reader's artwork and textures, fetched by URL from the package asset route.
const storyWriterServedAssetPaths = ["story-writer-mari.webp", "wood-desk.webp", "paper-light.webp", "paper-dark.webp"];
// Otome Forge is written here in Story Writer's layout and keeps its saves through api.runtime.persistence, so it
// needs no host runtime overlay. Offered to staging testers only until the maintainer promotes it
// (STAGING_ONLY_PACKAGE_IDS in scripts/catalog-incomplete.mjs).
const otomeForgeSourceRoot = join(packagesDir, "otome-forge/src/engine");
const otomeForgeOwnedSourcePaths = [
  "packages/client/src/features/otome-forge",
  "packages/server/src/services/otome-forge",
];
// Kitty Cards' 20 pre-made kittens, one per colour and value (C/lib/kitty-cards.ts kittyCardUrl).
const otomeForgeServedAssetPaths = ["rose", "sky", "lemon", "mint"].flatMap((colour) =>
  [1, 2, 3, 4, 5].map((value) => `kitty/${colour}-${value}.webp`),
);
// The forge kit: plain .mjs modules Gacha Forge pastes into its bundles and Otome Forge imports as
// `@forge-kit/<module>.mjs`. Package sources are copied into a temporary build root, so a relative import out of it
// cannot resolve; both bundles alias the name instead. The gates and source capture skip files outside the build root.
const forgeKitRoot = join(repoRoot, "sources/forge-kit");
// The helper kit: typed, Node-free readers any package may import as `@helper-kit/<module>`, aliased the same way.
const helperKitRoot = join(repoRoot, "sources/helper-kit");
// The social kit: typed, Node-free server code Noodle and Slurp both carry, imported as `@social-kit/<module>`.
const socialKitRoot = join(repoRoot, "sources/social-kit");
// Package clients use the Engine's stores, services and components through `__MARINARA_HOST__` (capability API 1.341):
// every feature build stacks these adapters over the vendored modules, so no client bundles a copy that keeps its own
// state (#1478: the UI store copy reset Engine settings; #1487). scripts/client-host-gates.mjs holds each bundle to it.
const hostClientOverlayRoot = join(repoRoot, "sources/host-client-overlay");
// Package-owned overlays stacked over sources/engine in feature build roots. Their files are never captured into
// sources/engine. Each exists only while its work does, hence the guard.
const OVERLAY_ROOTS = [
  join(repoRoot, "sources/host-client-overlay"),
  join(repoRoot, "sources/host-runtime-overlay"),
].filter((root) => existsSync(root));
/** Every file the overlays stack, relative to a build root. */
function stackedOverlayPaths() {
  return OVERLAY_ROOTS.flatMap((root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/")),
  );
}
// Calls, Noodle and Slurp reach the Engine's live services through api.runtime instead of bundling copies of
// them (Pasta-Devs/Marinara-Agents#1487): this overlay replaces each such vendored module at the same path.
// The generated server entry binds api.runtime first in activate(); see bundleServer().
const hostRuntimeOverlayRoot = join(repoRoot, "sources/host-runtime-overlay");
const HOST_RUNTIME_FEATURES = new Set(["conversation-calls", "noodle", "slurp2"]);
// Libraries every package server loads from the Engine's own install instead of bundling a second copy. A
// snapshot's node_modules links to the Engine's packages/server/node_modules, and pnpm's strict layout resolves
// only that package's direct dependencies there, so each name must be one.
const HOST_SERVER_EXTERNALS = [
  "@huggingface/transformers",
  "onnxruntime-node",
  "onnxruntime-web",
  "sharp",
  "pino",
  "pino-pretty",
  // Bundling undici gives the package a second copy whose dispatcher shape does not match the Engine's. Handing
  // one to the other's fetch fails with "invalid onRequestStart method", which broke every outbound request.
  "undici",
  "zod",
  "adm-zip",
  "dotenv",
  "nanoid",
  "jsonrepair",
];
async function assertHostServerExternals() {
  const manifest = JSON.parse(await readFile(join(engineRoot, "packages/server/package.json"), "utf8"));
  const direct = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const missing = HOST_SERVER_EXTERNALS.filter((name) => !direct.has(name));
  if (missing.length) {
    throw new Error(
      `Server externals must be direct dependencies of the Engine's packages/server (${engineRoot}): ${missing.join(", ")}`,
    );
  }
}
// Release builds must bundle the current source; runtime reuse is for explicit non-release verification builds.
const releaseBuild = process.env.MARINARA_RELEASE_BUILD !== "0";
const reuseExistingRuntime = !releaseBuild && process.env.MARINARA_REUSE_FEATURE_RUNTIME === "1";
const rebuiltFeatureClients = new Set(
  String(process.env.MARINARA_REBUILD_FEATURE_CLIENTS || "")
    .split(",")
    .filter(Boolean),
);
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const capabilityApiAtLeast = (api, needed) =>
  Boolean(api) && (api.major > needed.major || (api.major === needed.major && api.minor >= needed.minor));
/**
 * A feature's manifest permissions: its own, plus each optional one whose Capability API the feature
 * already declares. An Engine refuses a permission it does not know, so an optional permission waits
 * until the feature asks for an Engine new enough to have it.
 */
function featurePermissions(feature) {
  const optional = (feature.optionalPermissions ?? [])
    .filter((entry) => capabilityApiAtLeast(feature.capabilityApi, entry.capabilityApi))
    .map((entry) => entry.permission);
  return optional.length ? [...new Set([...feature.permissions, ...optional])].sort() : feature.permissions;
}

/**
 * A temporary build root for one feature: the vendored Engine sources (for features that build from them), the shared
 * overlays, then the package's own sources. Every feature gets the host client overlay, and nothing is built in place
 * in sources/engine.
 */
async function prepareFeatureBuildRoot(feature) {
  const ownRoot = feature.id === "hierarchical-maps" ? hierarchicalMapsSourceRoot : (feature.packageSourceRoot ?? null);
  if (ownRoot && !existsSync(ownRoot)) throw new Error(`Missing package-owned ${feature.name} source`);
  // Long-Term Memory, Memory Nag, Saucelings and World Maps carry every Engine file they build from.
  const fromVendoredEngine =
    feature.id !== "long-term-memory" &&
    feature.id !== "memory-nag" &&
    feature.id !== "saucelings" &&
    feature.id !== "hierarchical-maps";
  const buildRoot = await mkdtemp(join(tmpdir(), `marinara-${feature.id}-source-`));
  try {
    if (fromVendoredEngine) await cp(sourceRoot, buildRoot, { recursive: true, force: true });
    await cp(hostClientOverlayRoot, buildRoot, { recursive: true, force: true });
    if (ownRoot) await cp(ownRoot, buildRoot, { recursive: true, force: true });
  } catch (error) {
    await rm(buildRoot, { recursive: true, force: true });
    throw error;
  }
  return {
    buildRoot,
    cleanup: () => rm(buildRoot, { recursive: true, force: true }),
  };
}

async function captureEngineSources(metafilePath, buildRoot = sourceRoot, excludedPaths = []) {
  const metafile = JSON.parse(await readFile(metafilePath, "utf8"));
  const normalizedBuildRoot = resolve(buildRoot);
  for (const input of Object.keys(metafile.inputs || {})) {
    const absolute = resolve(engineRoot, input);
    // Separator-aware like capturePackageSources: resolve() yields \-delimited
    // paths on Windows, and the old /-based prefix check silently captured
    // nothing there (review finding).
    if (!absolute.startsWith(`${normalizedBuildRoot}${sep}`) || absolute.includes(`${sep}node_modules${sep}`)) continue;
    const relativePath = relative(normalizedBuildRoot, absolute);
    if (!relativePath || relativePath.startsWith(`..${sep}`) || relativePath === "..") continue;
    const normalizedRelativePath = relativePath.split(sep).join("/");
    if (excludedPaths.some((path) => normalizedRelativePath === path || normalizedRelativePath.startsWith(`${path}/`)))
      continue;
    const destination = join(sourcesRoot, normalizedRelativePath);
    if (absolute === destination) continue;
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(absolute, destination);
  }
}

async function capturePackageSources(metafilePath, buildRoot, excludedPaths) {
  const metafile = JSON.parse(await readFile(metafilePath, "utf8"));
  const normalizedBuildRoot = resolve(buildRoot);
  for (const input of Object.keys(metafile.inputs || {})) {
    const absolute = resolve(engineRoot, input);
    let realAbsolute;
    try {
      realAbsolute = realpathSync(absolute);
    } catch {
      continue;
    }
    if (!realAbsolute.startsWith(`${normalizedBuildRoot}${sep}`) || realAbsolute.includes(`${sep}node_modules${sep}`))
      continue;
    const relativePath = relative(normalizedBuildRoot, realAbsolute);
    if (!relativePath || relativePath.startsWith(`..${sep}`) || relativePath === "..") continue;
    const normalizedRelativePath = relativePath.split(sep).join("/");
    if (excludedPaths.some((path) => normalizedRelativePath === path || normalizedRelativePath.startsWith(`${path}/`)))
      continue;
    const destination = join(sourcesRoot, relativePath);
    if (absolute === destination) continue;
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(absolute, destination);
  }
}

/** Owned paths stay out of sources/engine; so does every stacked overlay file. */
function ownedCapturePaths(feature) {
  const owned =
    feature.ownedSourcePaths ?? (feature.id === "hierarchical-maps" ? hierarchicalMapsOwnedSourcePaths : []);
  return [...owned, ...stackedOverlayPaths()];
}

async function removeOwnedSourceSnapshots(excludedPaths) {
  for (const path of excludedPaths) {
    await rm(join(sourcesRoot, path), { recursive: true, force: true });
  }
}

const features = [
  {
    id: "noodle",
    version: "1.8.3",
    // Gallery pictures through api.media (1.867) and routes on api.registerRoutes (1.866). 1.867 also covers the
    // Engine's Switch, Checkbox and Spinner (1.830, Pasta-Devs/Marinara-Engine#9383) and its Tabs and SearchInput
    // (1.832, Pasta-Devs/Marinara-Engine#9455) that Noodle draws.
    minEngineVersion: ENGINE_MEDIA_BUILT_AGAINST.engineVersion,
    capabilityApi: ENGINE_MEDIA_CAPABILITY_API,
    builtAgainst: ENGINE_MEDIA_BUILT_AGAINST,
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Noodle",
    description: "A pretend social network where your characters post, share photos, and talk about your chats.",
    localizations: {
      de: {
        name: "Noodle",
        description:
          "Entdecke die öffentliche Noodle-Timeline als optionale lokale soziale Welt. Installiere das Paket, starte Marinara Engine nach Aufforderung neu und öffne dann unter Home den Tab Noodle.",
        homeBrowserTab: {
          label: "Noodle",
          ariaLabel: "Noodle öffnen",
        },
      },
      ko: {
        name: "Noodle",
        description:
          "Noodle 공개 타임라인을 선택형 로컬 소셜 세계로 만나 보세요. 패키지를 설치하고 안내에 따라 Marinara Engine을 다시 시작한 다음 홈 → Noodle을 여세요.",
        homeBrowserTab: {
          label: "Noodle",
          ariaLabel: "Noodle 열기",
        },
      },
      pl: {
        name: "Noodle",
        description:
          "Poznaj publiczną oś czasu Noodle jako opcjonalny lokalny świat społecznościowy. Zainstaluj pakiet, uruchom ponownie Marinara Engine po wyświetleniu monitu, a następnie otwórz zakładkę Noodle na stronie głównej.",
        homeBrowserTab: {
          label: "Noodle",
          ariaLabel: "Otwórz Noodle",
        },
      },
    },
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    permissions: ["chat-read", "chat-write", "network", "routes", "storage", "ui"],
    serverImport: "packages/server/src/services/noodle/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/noodle-package-entry.tsx",
    packageSourceRoot: noodleSourceRoot,
    ownedSourcePaths: noodleOwnedSourcePaths,
    libraryHidden: true,
    assetPaths: ["noodle-klusek.png"],
    contributions: {
      slots: ["home-browser-tab", "home-widget"],
      homeBrowserTab: {
        label: "Noodle",
        ariaLabel: "Open Noodle",
        iconPaths: ["noodle-klusek.png"],
      },
      homeWidgets: [
        {
          id: "latest-posts",
          label: "Latest posts",
          description: "The newest twenty posts on Noodle",
          size: "large",
          icon: "sparkles",
          accent: "cyan",
          surface: "soft",
          header: "banner",
        },
        {
          id: "latest-posts-compact",
          label: "Noodle snapshot",
          description: "A compact view of recent Noodle posts",
          size: "compact",
          icon: "message",
          accent: "cyan",
          surface: "soft",
          header: "compact",
        },
      ],
    },
  },
  {
    id: "slurp2",
    version: "0.7.11",
    minEngineVersion: ROUTE_CONTRACT_BUILT_AGAINST.engineVersion,
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Slurp",
    description:
      "A private social app for your characters. Turn characters and personas into creators, post public or locked photos, and watch a simulated audience follow, subscribe, unlock, comment, and message them. By default, it is tuned for an adult experience.",
    localizations: {
      de: {
        name: "Slurp",
        description:
          "Eine private Social-App f\u00fcr deine Charaktere. Mache Charaktere und Personas zu Creators, poste \u00f6ffentliche oder gesperrte Fotos und sieh zu, wie ein simuliertes Publikum ihnen folgt, sie abonniert, Inhalte freischaltet, kommentiert und ihnen schreibt. Standardm\u00e4\u00dfig ist sie auf ein Erlebnis f\u00fcr Erwachsene abgestimmt.",
        homeBrowserTab: {
          label: "Slurp",
          ariaLabel: "Slurp \u00f6ffnen",
        },
      },
      ko: {
        name: "Slurp",
        description:
          "\uce90\ub9ad\ud130\ub97c \uc704\ud55c \ube44\uacf5\uac1c \uc18c\uc15c \uc571\uc785\ub2c8\ub2e4. \uce90\ub9ad\ud130\uc640 \ud398\ub974\uc18c\ub098\ub97c \ud06c\ub9ac\uc5d0\uc774\ud130\ub85c \ub9cc\ub4e4\uace0, \uacf5\uac1c \ub610\ub294 \uc7a0\uae34 \uc0ac\uc9c4\uc744 \uac8c\uc2dc\ud558\uace0, \uc2dc\ubbac\ub808\uc774\uc158\ub41c \uccad\uc911\uc774 \ud314\ub85c\uc6b0\ud558\uace0 \uad6c\ub3c5\ud558\uace0 \uc7a0\uae08\uc744 \ud574\uc81c\ud558\uace0 \ub313\uae00\uacfc \uba54\uc2dc\uc9c0\ub97c \ub0a8\uae30\ub294 \ubaa8\uc2b5\uc744 \uc9c0\ucf1c\ubcf4\uc138\uc694. \uae30\ubcf8\uc801\uc73c\ub85c \uc131\uc778\uc6a9 \uacbd\ud5d8\uc5d0 \ub9de\ucdb0\uc838 \uc788\uc2b5\ub2c8\ub2e4.",
        homeBrowserTab: {
          label: "Slurp",
          ariaLabel: "Slurp \uc5f4\uae30",
        },
      },
      pl: {
        name: "Slurp",
        description:
          "Prywatna aplikacja spo\u0142eczno\u015bciowa dla Twoich postaci. Zamieniaj postacie i persony w tw\u00f3rc\u00f3w, publikuj publiczne lub zablokowane zdj\u0119cia i patrz, jak symulowana publiczno\u015b\u0107 je obserwuje, subskrybuje, odblokowuje posty, komentuje i pisze do nich wiadomo\u015bci. Domy\u015blnie jest dostrojona do tre\u015bci dla doros\u0142ych.",
        homeBrowserTab: {
          label: "Slurp",
          ariaLabel: "Otw\u00f3rz Slurp",
        },
      },
    },
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    // `character-write`: the creator schedule refresh saves the schedule on the character card. `storage`: api.files.
    permissions: ["character-write", "chat-read", "network", "prompt-context", "routes", "storage", "ui"],
    // Copied into api.files at activation (slp-package-files.ts); the Engine lets Slurp adopt the second, an Engine folder.
    legacyDataFolders: ["slurp2-checkpoints", "gallery/slurp2-media"],
    // Professor Mari may list and run Slurp's actions (`mari-actions:slurp2`, Engine PR #6800). The
    // Engine accepts that permission only with capabilityApi 1.50, and an older Engine refuses a
    // manifest that names it, so it is emitted once `capabilityApi` below reaches 1.50. Until then
    // Slurp loads everywhere and registers only `slurp2:actions` (the server feature-detects it).
    // Roleplay scenes from DM threads (packages/slurp2/docs/SCENES.md) need Engine PR #7119, Capability
    // API 1.66; the server registers its scene origin only when the manifest holds `scenes`.
    optionalPermissions: [
      { permission: "mari-actions", capabilityApi: { major: 1, minor: 50 } },
      { permission: "scenes", capabilityApi: { major: 1, minor: 66 } },
    ],
    serverImport: "packages/server/src/slp/slp-server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/slp/slp-client-entry.tsx",
    packageSourceRoot: slurp2SourceRoot,
    ownedSourcePaths: slurp2OwnedSourcePaths,
    // 1.868: Slurp's routes are web routes (api.registerRoutes), it reads the Engine's avatars, gallery pictures and
    // Professor Mari's sprites through api.media, and writes backups and checkpoints as private files (see
    // ROUTE_CONTRACT_CAPABILITY_API). Its pictures, checkpoints and backups live in its own folder (api.files, 1.866), and
    // it needs 1.865, the Engine's Tabs scrolling only its own row (Pasta-Devs/Marinara-Engine#10997). An older Engine
    // refuses the manifest and keeps the Slurp it has.
    capabilityApi: ROUTE_CONTRACT_CAPABILITY_API,
    builtAgainst: ROUTE_CONTRACT_BUILT_AGAINST,
    libraryHidden: true,
    // `slurpcoin.svg` is deliberately not shipped: the Engine keeps SVG out of its servable
    // package-asset content types, so the route 404s it whatever the manifest declares. The coin
    // is inlined as a data URI in SlurpCoin.tsx instead, from the same file kept as source.
    // The UI catalogs other than English are served as package assets and fetched on demand, so
    // client.js carries one language instead of four (slp-client-entry.tsx).
    assetPaths: ["slurp2-logo.png", "slurp2agent.png", ...slurp2ServedAssetPaths],
    contributions: {
      slots: ["home-browser-tab"],
      homeBrowserTab: {
        label: "Slurp",
        ariaLabel: "Open Slurp",
        iconPaths: ["slurp2-logo.png"],
      },
      assets: { paths: slurp2ServedAssetPaths },
    },
  },
  {
    id: "long-term-memory",
    version: "1.8.19",
    // ponytail: Engine 2.5.3 is the newest release and predates Capability API 1.866, so a version cannot tell an Engine
    // with it from one without; the capabilityApi declaration is what makes an older Engine refuse this package. Raise
    // minEngineVersion to the first Engine release that carries 1.866 once it exists.
    minEngineVersion: "2.5.3",
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Long-Term Memory",
    description:
      "Remembers important things from your chats, characters, and lorebooks, and brings them back when they matter.",
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    // `storage`: api.files.
    permissions: ["agent-runtime", "chat-read", "chat-write", "routes", "storage", "ui"],
    // Copied into api.files at activation (maintenance/legacy-adoption.ts); the Engine lets Long-Term Memory adopt it.
    legacyDataFolders: ["long-term-memory"],
    serverImport: "packages/server/src/services/long-term-memory/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/features/long-term-memory/client-entry.tsx",
    packageSourceRoot: longTermMemorySourceRoot,
    ownedSourcePaths: longTermMemoryOwnedSourcePaths,
    engineBoundaryPath: join(packagesDir, "long-term-memory/engine-boundary.json"),
    boundaryDisplayName: "Long-Term Memory",
    capabilityApi: LONG_TERM_MEMORY_CAPABILITY_API,
    assetPaths: longTermMemoryServedAssetPaths,
    contributions: {
      agentDetail: { agentIds: ["long-term-memory"], header: "engine" },
      // The conversation surface only holds the pop-up for a branch's hand-hidden latest messages.
      slots: ["chat-settings", "conversation-surface", "chat-activity"],
      assets: { paths: longTermMemoryServedAssetPaths },
    },
  },
  {
    id: "memory-nag",
    version: "1.3.2",
    minEngineVersion: "2.4.4",
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Memory Nag",
    description:
      "Remembers loose ends from your roleplay, like promises and open questions, and reminds the AI when they matter.",
    category: "tracker",
    kind: ["agent"],
    modes: ["roleplay"],
    permissions: ["agent-runtime", "chat-read", "prompt-context", "routes", "storage", "ui"],
    serverImport: "packages/server/src/services/memory-nag/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/features/memory-nag/client-entry.tsx",
    packageSourceRoot: memoryNagSourceRoot,
    ownedSourcePaths: memoryNagOwnedSourcePaths,
    engineBoundaryPath: join(packagesDir, "memory-nag/engine-boundary.json"),
    boundaryDisplayName: "Memory Nag",
    capabilityApi: PACKAGE_CAPABILITY_API,
    agent: {
      description:
        "Remembers loose ends from your roleplay, like promises and open questions, and reminds the AI when they matter.",
      phase: "post_processing",
      runtimeDisabled: false,
      execution: "pipeline",
      defaultInjectAsSection: false,
      defaultSettings: {
        resultType: "memory_nag",
        contextSize: 5,
        maxTokens: 4096,
        temperature: 0,
        contextSources: {
          chatHistory: true,
          characters: false,
          persona: false,
          activatedLorebookEntries: false,
          chatSummary: false,
          authorNotes: false,
          trackerData: false,
          recalledMemories: false,
        },
      },
      defaultPromptTemplate: [
        "Decide whether one of the supplied vault memories should nag the roleplay characters after the latest turn.",
        "Choose only IDs listed in allowedMemoryIds inside <agent_runtime_context>. Participant IDs are character IDs, never memory IDs. Never create, rewrite, or combine a memory.",
        "A nag should fit what is happening now: an unresolved promise, past harm, relationship strain, warning, debt, or relevant admission. Quiet or unrelated moments usually need none.",
        "Do not select a memory that only repeats the immediate scene or an action happening now. Recall relevant events from earlier in the story.",
        'Return JSON only. If no nag fits: {"nags_needed":false}. If nags fit: {"nags_needed":true,"memoryIds":["exact-id"]}.',
      ].join("\n"),
    },
    contributions: {
      slots: ["chat-settings", "roleplay-tracker", "tracker-panel"],
    },
  },
  {
    id: "saucelings",
    version: "0.23.6",
    // Home widgets need capability API 1.35+, first released in Engine 2.5.0 (2.4.6 shipped 1.18).
    minEngineVersion: "2.5.0",
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Saucelings",
    description:
      "A Tamagotchi-style pet in Home: pick a character to look after an egg, let their personality drive their care schedule, cover the gaps they miss, watch its sauce temperament shift, retire elders to a Menagerie, and let the caretaker find eggs of their own invention while you chat.",
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    // prompt-context only rolls for egg hunting on each chat reply; it adds nothing to the prompt.
    permissions: ["prompt-context", "routes", "storage", "ui"],
    serverImport: "packages/server/src/services/saucelings/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/features/saucelings/client-entry.tsx",
    packageSourceRoot: saucelingsSourceRoot,
    ownedSourcePaths: saucelingsOwnedSourcePaths,
    engineBoundaryPath: join(packagesDir, "saucelings/engine-boundary.json"),
    boundaryDisplayName: "Saucelings",
    capabilityApi: PACKAGE_CAPABILITY_API,
    libraryHidden: true,
    assetPaths: ["saucelings-icon.png", ...saucelingsSpritePaths],
    contributions: {
      slots: ["home-browser-tab", "home-widget"],
      homeBrowserTab: {
        label: "Saucelings",
        ariaLabel: "Open Saucelings",
        iconPaths: ["saucelings-icon.png"],
      },
      homeWidgets: [
        {
          id: "sauceling-compact",
          label: "Sauceling",
          description: "Compact view of your sauceling's meters and caretaker status",
          size: "compact",
          icon: "heart",
          accent: "orange",
          surface: "soft",
          header: "compact",
        },
        {
          id: "sauceling-nook",
          label: "Sauceling Nook",
          description: "Quick Feed and Play actions plus the latest caretaker remark",
          size: "large",
          icon: "sparkles",
          accent: "orange",
          surface: "soft",
          header: "banner",
        },
      ],
      assets: {
        paths: saucelingsSpritePaths,
      },
    },
  },
  {
    id: "hierarchical-maps",
    version: "1.10.0",
    minEngineVersion: "2.5.1",
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "World Maps",
    description:
      "Adds world maps to Roleplay and Game, from whole regions down to single rooms, with art and travel between places.",
    category: "tracker",
    kind: ["agent", "maps"],
    modes: ["roleplay", "game"],
    permissions: ["agent-runtime", "chat-read", "chat-write", "network", "prompt-context", "routes", "storage", "ui"],
    serverImport: "packages/server/src/routes/spatial-context.routes.ts",
    serverExport: "spatialContextRoutes",
    prefix: "/api/chats",
  },
  {
    id: "conversation-calls",
    name: "Calls",
    version: "1.6.3",
    // Avatars through api.media (1.867), files in api.files and routes on api.registerRoutes (1.866).
    minEngineVersion: ENGINE_MEDIA_BUILT_AGAINST.engineVersion,
    capabilityApi: ENGINE_MEDIA_CAPABILITY_API,
    builtAgainst: ENGINE_MEDIA_BUILT_AGAINST,
    description: "Adds live audio and video calls with Conversation characters.",
    kind: ["agent", "conversation-calls"],
    modes: ["conversation"],
    // `character-write`: the [memory] command saves a memory on the character it names. `storage`: api.files.
    permissions: ["agent-runtime", "character-write", "chat-read", "chat-write", "network", "routes", "storage", "ui"],
    // Copied into api.files at activation (call-files.ts); the Engine lets Calls adopt the first, an Engine folder.
    legacyDataFolders: ["conversation-call-character-videos", "conversation-call-sounds"],
    serverImport: "packages/server/src/routes/conversation-calls.routes.ts",
    serverExport: "conversationCallsRoutes",
    prefix: "/api/conversation-calls",
    packageSourceRoot: conversationCallsSourceRoot,
    ownedSourcePaths: conversationCallsOwnedSourcePaths,
  },
  ...[
    [
      "uno",
      "Last Card",
      "Play Last Card with Conversation characters: match the color or the number and empty your hand first.",
      "Uno",
      "/lastcard",
      // Not shown anywhere: the command this game had first still opens it.
      ["uno"],
      "Group card game",
    ],
    ["chess", "Chess", "Play Chess with a Conversation character.", "Chess", "/chess", ["chess"], "1v1 strategy"],
    [
      "poker",
      "Poker",
      "Play Texas Hold’em Poker with Conversation characters.",
      "Poker",
      "/poker",
      ["poker", "hold'em", "texas hold'em"],
      "Table game",
    ],
    [
      "eightball",
      "8-Ball Pool",
      "Play 8-Ball Pool with a Conversation character.",
      "EightBall",
      "/8ball",
      ["8-ball", "8 ball", "eightball", "pool", "billiards"],
      "1v1 table sport",
    ],
    [
      "tic-tac-toe",
      "Tic-Tac-Toe",
      "Play Tic-Tac-Toe with a Conversation character.",
      "TicTacToe",
      "/tictactoe",
      ["tic-tac-toe", "tic tac toe", "noughts and crosses", "ttt"],
      "1v1 strategy",
    ],
    [
      "rock-paper-scissors",
      "Rock-Paper-Scissors",
      "Play Rock-Paper-Scissors with a Conversation character.",
      "RockPaperScissors",
      "/rps",
      ["rock paper scissors", "rock-paper-scissors", "rps"],
      "1v1 quick game",
    ],
  ].map(([id, name, description, clientName, command, aliases, playerLabel]) => ({
    id,
    name,
    version: id === "uno" ? "1.1.1" : "1.0.11",
    maxEngineExclusive: "4.0.0",
    capabilityApi: PACKAGE_CAPABILITY_API,
    builtAgainst: PACKAGE_BUILT_AGAINST,
    description,
    agent: { description: withPackageActivationGuidance(id, description) },
    kind: ["agent", "turn-game"],
    modes: ["conversation"],
    permissions: ["agent-runtime", "chat-read", "chat-write", "storage", "ui"],
    engineImport: `packages/shared/src/features/turn-games/${id}/engine.ts`,
    engineExport:
      id === "eightball"
        ? "eightBallEngine"
        : id === "tic-tac-toe"
          ? "ticTacToeEngine"
          : id === "rock-paper-scissors"
            ? "rockPaperScissorsEngine"
            : `${id}Engine`,
    clientName,
    command,
    aliases,
    playerLabel,
    commandType: id.replaceAll("-", "_"),
  })),
  {
    id: "blackjack",
    name: "Blackjack",
    version: "1.0.7",
    maxEngineExclusive: "4.0.0",
    capabilityApi: PACKAGE_CAPABILITY_API,
    builtAgainst: PACKAGE_BUILT_AGAINST,
    description: "Play Blackjack against the house with Conversation characters.",
    agent: {
      description: withPackageActivationGuidance(
        "blackjack",
        "Play Blackjack against the house with Conversation characters.",
      ),
    },
    kind: ["agent", "turn-game"],
    modes: ["conversation"],
    permissions: ["agent-runtime", "chat-read", "chat-write", "storage", "ui"],
    engineImport: "packages/shared/src/features/turn-games/blackjack/engine.ts",
    engineExport: "blackjackEngine",
    clientName: "Blackjack",
    command: "/blackjack",
    aliases: ["blackjack", "black jack", "twenty-one"],
    playerLabel: "Table game",
    commandType: "blackjack",
    packageSourceRoot: blackjackSourceRoot,
    ownedSourcePaths: blackjackOwnedSourcePaths,
  },
  {
    id: "wordle",
    name: "Five Letters",
    version: "1.2.1",
    // Package storage and routes (api.runtime.persistence, registerPrivilegedRoutes) arrived in capability API 1.386.
    minEngineVersion: "2.5.1",
    capabilityApi: Object.freeze({ major: 1, minor: 386 }),
    builtAgainst: { engineVersion: "2.5.1", engineCommit: "54e6848c818ae4150f108ab9614986bb7610891d" },
    maxEngineExclusive: "4.0.0",
    description: "A daily five-letter word race with Conversation characters.",
    agent: {
      description: withPackageActivationGuidance(
        "wordle",
        "A daily five-letter word race with Conversation characters.",
      ),
    },
    kind: ["agent", "turn-game"],
    modes: ["conversation"],
    permissions: ["agent-runtime", "chat-read", "chat-write", "routes", "storage", "ui"],
    serverImport: "packages/server/src/services/wordle/server-entry.ts",
    serverEntry: true,
    engineImport: "packages/shared/src/features/turn-games/wordle/engine.ts",
    engineExport: "wordleEngine",
    clientName: "Wordle",
    command: "/fiveletters",
    aliases: ["wordle", "word of the day", "daily word"],
    playerLabel: "Daily word game",
    commandType: "wordle",
    packageSourceRoot: wordleSourceRoot,
    ownedSourcePaths: wordleOwnedSourcePaths,
  },
  {
    id: "story-writer",
    version: "0.10.4",
    minEngineVersion: "2.5.1",
    // The browser tab's openConnection prop and the debugMode field of /generate/raw arrived in capability API 1.386.
    capabilityApi: Object.freeze({ major: 1, minor: 386 }),
    builtAgainst: { engineVersion: "2.5.1", engineCommit: "54e6848c818ae4150f108ab9614986bb7610891d" },
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Story Writer",
    description:
      "A co-writing book. Pick a connection, your characters, personas and lorebooks, describe the story, and the model writes it chapter by chapter while you guide it with an author's note and edit anything on the page.",
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    permissions: ["routes", "storage", "ui"],
    serverImport: "packages/server/src/services/story-writer/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/story-writer-package-entry.tsx",
    packageSourceRoot: storyWriterSourceRoot,
    ownedSourcePaths: storyWriterOwnedSourcePaths,
    libraryHidden: true,
    assetPaths: ["story-writer-icon.png", ...storyWriterServedAssetPaths],
    contributions: {
      slots: ["home-browser-tab"],
      homeBrowserTab: {
        label: "Story Writer",
        ariaLabel: "Open Story Writer",
        iconPaths: ["story-writer-icon.png"],
      },
      assets: { paths: storyWriterServedAssetPaths },
    },
  },
  {
    id: "otome-forge",
    version: "0.100.0",
    minEngineVersion: "2.5.1",
    // The browser tab's openConnection prop and the debugMode field of /generate/raw arrived in capability API 1.386.
    capabilityApi: Object.freeze({ major: 1, minor: 386 }),
    builtAgainst: { engineVersion: "2.5.1", engineCommit: "a3ceb0162b1629c6b99885759b11794aa6274869" },
    maxEngineExclusive: MAX_ENGINE_EXCLUSIVE,
    name: "Otome Hearth",
    description:
      "An otome game in its own Home tab, made from your own characters: love interests who remember what you chose, their messages to you, dates and mini-games, and wishes for outfits and memories paid for only with Starlight you earn.",
    category: "misc",
    kind: ["agent"],
    modes: ["conversation", "roleplay", "game"],
    // `network` for the Engine's haptics (api.runtime.integrations.haptics, Capability API 1.341).
    permissions: ["network", "routes", "storage", "ui"],
    serverImport: "packages/server/src/services/otome-forge/server-entry.ts",
    serverEntry: true,
    clientImport: "packages/client/src/features/otome-forge/client-entry.tsx",
    packageSourceRoot: otomeForgeSourceRoot,
    ownedSourcePaths: otomeForgeOwnedSourcePaths,
    // The fonts are embedded in client.js as data: URIs; their licence ships beside them.
    assetPaths: ["otome-hearth-icon.png", "otome-hearth-tab-heart.png", "fonts/OFL.txt", ...otomeForgeServedAssetPaths],
    libraryHidden: true,
    contributions: {
      slots: ["home-browser-tab"],
      homeBrowserTab: {
        label: "Otome Hearth",
        ariaLabel: "Open Otome Hearth",
        iconPaths: ["otome-hearth-tab-heart.png"],
      },
      assets: { paths: otomeForgeServedAssetPaths },
    },
  },
];

const requestedFeatureIds = new Set(process.argv.slice(2));
const selectedFeatures =
  requestedFeatureIds.size > 0 ? features.filter((feature) => requestedFeatureIds.has(feature.id)) : features;
if (selectedFeatures.length !== requestedFeatureIds.size && requestedFeatureIds.size > 0) {
  const knownIds = new Set(features.map((feature) => feature.id));
  const unknownIds = [...requestedFeatureIds].filter((id) => !knownIds.has(id));
  throw new Error(`Unknown feature package${unknownIds.length === 1 ? "" : "s"}: ${unknownIds.join(", ")}`);
}
// The Slurp2 splash reads its version from the client bundle; a stale copy hides the release dialog.
for (const feature of selectedFeatures.filter((entry) => entry.id === "slurp2")) {
  const release = await readFile(
    join(repoRoot, "packages/slurp2/src/engine/packages/client/src/slp/features/onboarding/slp-release.ts"),
    "utf8",
  );
  const clientVersion = release.match(/SLURP2_VERSION = "([^"]+)"/u)?.[1];
  if (clientVersion !== feature.version) {
    throw new Error(`slurp2: SLURP2_VERSION ${clientVersion} does not match package version ${feature.version}`);
  }
}
const hierarchicalMapsBoundary = selectedFeatures.some((feature) => feature.id === "hierarchical-maps")
  ? await assertPackagePrivateImportBoundary({
      sourceRoot: hierarchicalMapsSourceRoot,
      boundaryPath: join(packagesDir, "hierarchical-maps/engine-boundary.json"),
      displayName: "Hierarchical Maps",
      capabilityApi: HIERARCHICAL_MAPS_CAPABILITY_API,
      requireEmptyInventory: true,
    })
  : null;
const longTermMemoryBoundary = selectedFeatures.some((feature) => feature.id === "long-term-memory")
  ? await assertPackagePrivateImportBoundary({
      sourceRoot: longTermMemorySourceRoot,
      boundaryPath: join(packagesDir, "long-term-memory/engine-boundary.json"),
      displayName: "Long-Term Memory",
      capabilityApi: LONG_TERM_MEMORY_CAPABILITY_API,
    })
  : null;
const memoryNagBoundary = selectedFeatures.some((feature) => feature.id === "memory-nag")
  ? await assertPackagePrivateImportBoundary({
      sourceRoot: memoryNagSourceRoot,
      boundaryPath: join(packagesDir, "memory-nag/engine-boundary.json"),
      displayName: "Memory Nag",
      capabilityApi: PACKAGE_CAPABILITY_API,
    })
  : null;
const saucelingsBoundary = selectedFeatures.some((feature) => feature.id === "saucelings")
  ? await assertPackagePrivateImportBoundary({
      sourceRoot: saucelingsSourceRoot,
      boundaryPath: join(packagesDir, "saucelings/engine-boundary.json"),
      displayName: "Saucelings",
      capabilityApi: PACKAGE_CAPABILITY_API,
    })
  : null;

/** Relative paths of every file under an overlay root, with forward slashes. */
async function overlayFilePaths(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/**
 * Stacks sources/host-runtime-overlay over a feature's temporary build root, after its own sources. An overlay
 * replaces vendored Engine modules only: a path the package owns is a build error, never silently replaced.
 */
async function stackHostRuntimeOverlay(feature, buildRoot) {
  if (resolve(buildRoot) === resolve(sourceRoot)) {
    throw new Error(`${feature.id}: the host runtime overlay needs a temporary build root`);
  }
  const paths = await overlayFilePaths(hostRuntimeOverlayRoot);
  const owned = paths.filter(
    (path) =>
      (feature.ownedSourcePaths ?? []).some((ownedPath) => path === ownedPath || path.startsWith(`${ownedPath}/`)) ||
      (feature.packageSourceRoot && existsSync(join(feature.packageSourceRoot, path))),
  );
  if (owned.length) {
    throw new Error(`${feature.id}: host runtime overlay paths are package-owned: ${owned.join(", ")}`);
  }
  await cp(hostRuntimeOverlayRoot, buildRoot, { recursive: true, force: true });
  return paths;
}

// esbuild's ESM output has no `require`, so a server bundle that reads one gets it from node:module through this
// banner. esbuild's __require helper reads it when bundled CommonJS code requires a Node built-in or a host external.
const REQUIRE_BANNER =
  "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);";

/**
 * Whether bundled code reads a `require` it does not declare, by ESLint's parser and scope analysis: a text search would
 * also match the word in strings and property names.
 */
function readsUndeclaredRequire(code) {
  const options = { ecmaVersion: latestEcmaVersion, sourceType: "module", range: true };
  return analyze(parse(code, options), options).globalScope.through.some(
    (reference) => reference.identifier.name === "require",
  );
}

async function bundleServer(feature, output) {
  await assertHostServerExternals();
  const temporary = await mkdtemp(join(tmpdir(), `marinara-feature-entry-${feature.id}-`));
  const prepared = await prepareFeatureBuildRoot(feature);
  try {
    const hostRuntime = HOST_RUNTIME_FEATURES.has(feature.id);
    const hostRuntimeOverlayPaths = hostRuntime ? await stackHostRuntimeOverlay(feature, prepared.buildRoot) : [];
    const hostRuntimeModule = JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/lib/host-runtime.ts"));
    const target = resolve(prepared.buildRoot, feature.serverImport || feature.engineImport);
    // A host runtime package binds api.runtime before its own activate() runs and unbinds in its cleanup.
    const source = feature.serverEntry
      ? hostRuntime
        ? `import { activate as activatePackage, selfCheck } from ${JSON.stringify(target)};
import { bindHostRuntime } from ${hostRuntimeModule};
export { selfCheck };
export async function activate(context) {
  const unbind = bindHostRuntime(context.api.runtime);
  try {
    const cleanup = await activatePackage(context);
    return async () => { try { if (typeof cleanup === "function") await cleanup(); } finally { unbind(); } };
  } catch (error) {
    unbind();
    throw error;
  }
}\n`
        : `export { activate, selfCheck } from ${JSON.stringify(target)};\n`
      : feature.id === "hierarchical-maps"
        ? `import { ${feature.serverExport} as register } from ${JSON.stringify(target)};
import * as projection from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/spatial-context/projection.ts"))};
import * as stateResolution from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/spatial-context/state-resolution.ts"))};
import * as ownerTurn from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/spatial-context/owner-turn.ts"))};
import * as gameMapBinding from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/spatial-context/game-map-binding.ts"))};
import { configurePackageRuntime } from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/spatial-context/package-runtime.ts"))};
import { createSpatialContextStorage } from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/storage/spatial-context.storage.ts"))};
import { forgeEngineInjectHeaders } from "@forge-kit/engine-local-auth.mjs";
let readinessStorage = null;
export async function activate({ app, api }) {
  // app.inject arrives from 127.0.0.1, so on an Android app install it carries the app's local secret (#2358).
  const cleanupRuntime = configurePackageRuntime(
    api.runtime,
    async (agentType) => {
      const response = await app.inject({ method: "GET", url: "/api/agents", headers: forgeEngineInjectHeaders() });
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error("Could not read global agent settings (" + response.statusCode + ")");
      }
      const configs = response.json();
      const config = Array.isArray(configs)
        ? configs.find((candidate) => candidate && typeof candidate === "object" && candidate.type === agentType)
        : null;
      return config ?? null;
    },
    async (agentType, patch) => {
      const response = await app.inject({
        method: "PATCH",
        url: "/api/agents/type/" + encodeURIComponent(agentType),
        headers: { "x-marinara-csrf": "1", ...forgeEngineInjectHeaders() },
        payload: patch,
      });
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error("Could not update global agent configuration (" + response.statusCode + ")");
      }
      return response.json();
    },
  );
  try {
    await app.register(register, { prefix: ${JSON.stringify(feature.prefix)} });
    readinessStorage = createSpatialContextStorage();
    const cleanups = [
      cleanupRuntime,
      api.registerService("hierarchical-maps:projection", projection),
      api.registerService("hierarchical-maps:state-resolution", stateResolution),
      api.registerService("hierarchical-maps:owner-turn", ownerTurn),
      api.registerService("hierarchical-maps:game-map-binding", gameMapBinding),
      api.registerService("hierarchical-maps:storage", { create: () => createSpatialContextStorage() }),
    ];
    return () => { readinessStorage = null; for (const cleanup of cleanups.reverse()) cleanup(); };
  } catch (error) {
    readinessStorage = null;
    cleanupRuntime();
    throw error;
  }
}
export async function selfCheck({ api }) {
  if (!readinessStorage) throw new Error("World Maps storage did not initialize");
  if (typeof api.runtime.resources?.listCharacters !== "function") throw new Error("World Maps character resources are unavailable");
  if (typeof api.runtime.resources?.listEligibleLorebookEntries !== "function") throw new Error("World Maps lore resources are unavailable");
  if (typeof api.runtime.languageModels?.resolve !== "function") throw new Error("World Maps language model host is unavailable");
  if (typeof api.runtime.json?.parseJsonish !== "function") throw new Error("World Maps JSON parser is unavailable");
  await readinessStorage.listForChat("__marinara_capability_self_check__");
  await api.runtime.resources.listCharacters([]);
  await api.runtime.resources.listEligibleLorebookEntries({ lorebookIds: [], entryIds: [] });
  const parsed = api.runtime.json.parseJsonish('Preface\\n{"ready":true}');
  if (!parsed || typeof parsed !== "object" || parsed.ready !== true) throw new Error("World Maps JSON parser self-check failed");
}\n`
        : feature.id === "conversation-calls"
          ? `import { ${feature.serverExport} as register } from ${JSON.stringify(target)};
import * as commandRuntime from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/generation/conversation-call-command-runtime.ts"))};
import * as characterVideos from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/conversation/call-character-videos.service.ts"))};
import { createConversationCallsStorage } from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/storage/conversation-calls.storage.ts"))};
import { bindCallMedia, startCallFiles } from ${JSON.stringify(resolve(prepared.buildRoot, "packages/server/src/services/conversation/call-files.ts"))};
import { bindHostRuntime } from ${hostRuntimeModule};
let readinessStorage = null;
export async function activate({ app, api }) {
  const unbind = bindHostRuntime(api.runtime);
  const cleanups = [];
  const stop = () => { readinessStorage = null; try { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); } finally { unbind(); } };
  try {
    // Before anything reads a clip or a sound: copy the old folders into api.files. A copy that fails its check
    // throws here, so Calls does not start without its files, and the old folders stay as they were.
    cleanups.push(await startCallFiles(api.files));
    cleanups.push(bindCallMedia(api.media));
    cleanups.push(await api.registerRoutes(register(app.db, { runtime: api.runtime }), { prefix: ${JSON.stringify(feature.prefix)} }));
    readinessStorage = createConversationCallsStorage(app.db);
    cleanups.push(api.registerService("conversation-calls:command", commandRuntime));
    cleanups.push(api.registerService("conversation-calls:character-videos", characterVideos));
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
export async function selfCheck() {
  if (!readinessStorage) throw new Error("Conversation Calls storage did not initialize");
  await readinessStorage.getActiveForChat("__marinara_capability_self_check__");
}\n`
          : feature.serverImport
            ? `import { ${feature.serverExport} as register } from ${JSON.stringify(target)};\nexport async function activate({ app }) { await app.register(register, { prefix: ${JSON.stringify(feature.prefix)} }); }\n`
            : `import { ${feature.engineExport} as engine } from ${JSON.stringify(target)};\nexport async function activate({ api }) { const cleanups = [api.registerTurnGameEngine(engine), api.registerConversationCommand({ commandType: ${JSON.stringify(feature.commandType)}, tags: [${JSON.stringify(feature.commandType)}] })]; return () => { for (const cleanup of cleanups.reverse()) cleanup(); }; }\n`;
    const entry = join(temporary, "entry.mjs");
    const metafile = join(temporary, "meta.json");
    await writeFile(entry, source);
    // Where the bundle takes its sources from, the same for the computer's file and the phone's.
    const sources = {
      absWorkingDir: engineRoot,
      minify: true,
      alias: {
        "@marinara-engine/shared": sharedBundleEntry,
        "@forge-kit": forgeKitRoot,
        "@helper-kit": helperKitRoot,
        "@social-kit": socialKitRoot,
      },
      nodePaths: engineNodePath.split(delimiter),
      // Only the vendored shared modules the server uses, as on the client (contract C6).
      plugins: [sharedTreeShakingPlugin({ roots: sharedRoots, files: [packageSharedEntry] })],
    };
    const result = await runEsbuild({
      ...sources,
      entryPoints: [entry],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      external: HOST_SERVER_EXTERNALS,
      metafile: true,
      outfile: output,
      write: false,
    });
    const [bundle] = result.outputFiles;
    // The two server files are of one build. A build that stops before the phone file is made leaves none, so that a run
    // that reuses the files (MARINARA_REUSE_FEATURE_RUNTIME) fails instead of shipping an old one beside this server.
    await rm(join(dirname(output), PHONE_SERVER_FILE), { force: true });
    await writeFile(output, readsUndeclaredRequire(bundle.text) ? `${REQUIRE_BANNER}\n${bundle.text}` : bundle.text);
    await writeFile(metafile, JSON.stringify(result.metafile));
    const { assertServerHostGates } = await import("./server-host-gates.mjs");
    assertServerHostGates({
      packageId: feature.id,
      metafilePath: metafile,
      cwd: engineRoot,
      buildRoot: prepared.buildRoot,
      overlayRoot: hostRuntime ? hostRuntimeOverlayRoot : null,
      packageSourceRoot:
        feature.packageSourceRoot ?? (feature.id === "hierarchical-maps" ? hierarchicalMapsSourceRoot : null),
    });
    // The phone has no Engine install to take HOST_SERVER_EXTERNALS from, so the tool bundles those too.
    await buildPhoneServer({
      tool: phoneServerTool,
      packageId: feature.id,
      packageRoot: dirname(output),
      entry,
      ...sources,
    });
    if (feature.ownedSourcePaths?.length) {
      await capturePackageSources(metafile, prepared.buildRoot, [
        ...ownedCapturePaths(feature),
        ...hostRuntimeOverlayPaths,
      ]);
      if (feature.id === "slurp2") {
        await removeOwnedSourceSnapshots([
          "packages/client/src/localization/locales",
          // Captured as generic Engine material before Slurp2 claimed it; only Slurp2 imports it.
          "packages/server/src/services/garnish-ads",
        ]);
      }
    } else {
      await captureEngineSources(metafile, prepared.buildRoot, ownedCapturePaths(feature));
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
    await prepared.cleanup();
  }
}

// Package clients bundle with the Engine's host: its libraries through hostModulesPlugin, its stores, services and
// components through sources/host-client-overlay, and only the vendored shared modules they use. Both client gates
// run on every bundle (scripts/client-host-gates.mjs).
const sharedRoots = [
  join(sourcesRoot, "packages/shared/dist"),
  ...(process.env.MARINARA_ENGINE_SHARED_ROOT ? [dirname(sharedBundleEntry)] : []),
];

async function bundleClientEntry(feature, entry, output, metafilePath, buildRoot) {
  const boundary =
    feature.id === "hierarchical-maps"
      ? hierarchicalMapsBoundary
      : feature.id === "long-term-memory"
        ? longTermMemoryBoundary
        : feature.id === "memory-nag"
          ? memoryNagBoundary
          : null;
  const hostModules = hostModulesPlugin({
    engineRoot,
    // Boundary packages emit this same validated API in their manifest below; a feature override
    // must not unlock host imports that the installable manifest does not require.
    capabilityApi: boundary?.capabilityApi ?? feature.capabilityApi ?? PACKAGE_CAPABILITY_API,
  });
  // The other games reach UNO's query keys through the vendored game hooks, and with them UNO's game store, which only
  // UNO may carry (scripts/client-host-gates.mjs).
  const sharedTreeShaking = sharedTreeShakingPlugin({
    roots: sharedRoots,
    files: [
      packageSharedEntry,
      ...(feature.id === "uno" ? [] : [join(buildRoot, "packages/client/src/stores/uno-game.store.ts")]),
    ],
  });
  const result = await runEsbuild({
    absWorkingDir: engineRoot,
    entryPoints: [entry],
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2020",
    minify: true,
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.DEV": "false",
      "import.meta.env.PROD": "true",
      "import.meta.env.MODE": '"production"',
    },
    alias: {
      "@marinara-engine/shared": sharedBundleEntry,
      "@forge-kit": forgeKitRoot,
      "@helper-kit": helperKitRoot,
      "@social-kit": socialKitRoot,
    },
    nodePaths: engineNodePath.split(delimiter),
    metafile: true,
    outfile: output,
    plugins: [hostModules, sharedTreeShaking],
  });
  await writeFile(metafilePath, JSON.stringify(result.metafile));
  // For size reports: keeps each client metafile (`<id>.client.json`) in this directory.
  if (process.env.MARINARA_CLIENT_METAFILE_DIR) {
    await copyFile(metafilePath, join(process.env.MARINARA_CLIENT_METAFILE_DIR, `${feature.id}.client.json`));
  }
  assertClientHostGates({
    packageId: feature.id,
    metafile: result.metafile,
    workingDir: engineRoot,
    overlayRoot: hostClientOverlayRoot,
  });
}

async function bundleGameClient(feature, output) {
  const temporary = await mkdtemp(join(tmpdir(), `marinara-feature-client-${feature.id}-`));
  const prepared = await prepareFeatureBuildRoot(feature);
  try {
    const board = resolve(prepared.buildRoot, `packages/client/src/components/chat/${feature.clientName}Board.tsx`);
    const setup = resolve(prepared.buildRoot, `packages/client/src/components/chat/${feature.clientName}Setup.tsx`);
    const tag = `marinara-capability-${feature.id}`;
    // The Engine's QueryClient and toasts: one cache, and toasts where the user put them.
    const source = `
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient as client } from "marinara:host";
import { ${feature.clientName}Board as Board } from ${JSON.stringify(board)};
import { ${feature.clientName}Setup as Setup } from ${JSON.stringify(setup)};
window.addEventListener("marinara-capability-server-event", (event) => { if (event.detail?.packageId === ${JSON.stringify(feature.id)}) void client.invalidateQueries({ queryKey: ["turn-games"] }); });

function PackageRoot({ element }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const update = () => redraw((value) => value + 1);
    element.addEventListener("marinara-capability-props", update);
    return () => element.removeEventListener("marinara-capability-props", update);
  }, [element]);
  const props = element.capabilityProps || {};
  const chatId = typeof props.chatId === "string" ? props.chatId : "";
  if (!chatId) return null;
  if (element.getAttribute("view") === "setup") {
    return <Setup chatId={chatId} open={props.open !== false} onClose={() => props.onClose?.()} />;
  }
  return <Board chatId={chatId} />;
}

class MarinaraCapabilityElement extends HTMLElement {
  connectedCallback() {
    if (!this.__root) {
      this.__root = createRoot(this);
    }
    this.__root.render(<QueryClientProvider client={client}><PackageRoot element={this} /></QueryClientProvider>);
  }
  disconnectedCallback() {
    queueMicrotask(() => { if (!this.isConnected && this.__root) { this.__root.unmount(); this.__root = null; } });
  }
}
if (!customElements.get(${JSON.stringify(tag)})) customElements.define(${JSON.stringify(tag)}, MarinaraCapabilityElement);
`;
    const entry = join(temporary, "entry.tsx");
    const metafile = join(temporary, "meta.json");
    await writeFile(entry, source);
    await bundleClientEntry(feature, entry, output, metafile, prepared.buildRoot);
    await captureEngineSources(metafile, prepared.buildRoot, ownedCapturePaths(feature));
  } finally {
    await rm(temporary, { recursive: true, force: true });
    await prepared.cleanup();
  }
}

async function buildPackageStyles(buildRoot, temporary, capabilityId) {
  const input = join(temporary, `${capabilityId}.css`);
  const outputDir = join(temporary, `${capabilityId}-css`);
  const config = join(temporary, `vite.${capabilityId}.config.mjs`);
  const globals = join(engineRoot, "packages/client/src/styles/globals.css");
  const packageClientSources = join(buildRoot, "packages/client/src").split(sep).join("/");
  // Only the utilities the package's own client sources use. The Engine's stylesheet is already on the page, so its
  // theme, variants and components come by @reference and none of it is emitted again: the package follows the live
  // Engine theme instead of a copy taken at build time (#1487; Noodle carried 903 KB of mostly Engine CSS).
  await writeFile(
    input,
    [
      `@reference ${JSON.stringify(globals)};`,
      `@import "tailwindcss/utilities.css" layer(utilities) source(none);`,
      `@source ${JSON.stringify(`${packageClientSources}/**/*.{ts,tsx}`)};`,
      "",
    ].join("\n"),
  );
  const viteModule = pathToFileURL(
    realpathSync(join(engineRoot, "packages/client/node_modules/vite/dist/node/index.js")),
  ).href;
  const tailwindModule = pathToFileURL(
    realpathSync(join(engineRoot, "packages/client/node_modules/@tailwindcss/vite/dist/index.mjs")),
  ).href;
  await writeFile(
    config,
    `import { defineConfig } from ${JSON.stringify(viteModule)};
import tailwindcss from ${JSON.stringify(tailwindModule)};
export default defineConfig({
  root: ${JSON.stringify(join(engineRoot, "packages/client"))},
  publicDir: false,
  plugins: [tailwindcss()],
  build: {
    emptyOutDir: true,
    outDir: ${JSON.stringify(outputDir)},
    rollupOptions: { input: ${JSON.stringify(input)} },
  },
});
`,
  );
  const result = spawnSync(
    process.execPath,
    [join(dirname(engineClientRequire.resolve("vite/package.json")), "bin/vite.js"), "build", "--config", config],
    { cwd: join(engineRoot, "packages/client"), encoding: "utf8", env: { ...process.env, SKIP_PWA: "1" } },
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${capabilityId} stylesheet build failed`);
  const assets = join(outputDir, "assets");
  const cssFiles = (await readdir(assets)).filter((filename) => filename.endsWith(".css")).sort();
  if (cssFiles.length !== 1) {
    throw new Error(`${capabilityId} stylesheet build produced ${cssFiles.length} CSS assets; expected exactly one`);
  }
  const [cssFile] = cssFiles;
  const styles = await readFile(join(assets, cssFile), "utf8");
  const scopedStyles = styles
    .replaceAll(":root", ":scope")
    .replaceAll("[data-theme=dark]", ":scope:where([data-theme=dark] *)")
    .replaceAll("[data-theme=light]", ":scope:where([data-theme=light] *)");
  // The Engine's Modal overlay wraps the package's scoped content, so panelClassName/contentClassName apply too (a scope root itself never matches).
  const scopeAttribute = `[data-marinara-capability-scope=${JSON.stringify(capabilityId)}]`;
  return `@scope (marinara-capability-${capabilityId}, ${scopeAttribute}, .mari-modal:has(${scopeAttribute})){${scopedStyles}}`;
}

async function bundleSpecialClient(feature, output) {
  const temporary = await mkdtemp(join(tmpdir(), `marinara-feature-client-${feature.id}-`));
  const prepared = await prepareFeatureBuildRoot(feature);
  try {
    let source = "";
    const tag = `marinara-capability-${feature.id}`;
    if (feature.id === "hierarchical-maps") {
      const settings = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/SpatialContextSettingsSection.tsx",
      );
      const home = resolve(prepared.buildRoot, "packages/client/src/features/spatial-context/SpatialMapsHome.tsx");
      const workspace = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/SpatialMapWorkspace.tsx",
      );
      const library = resolve(prepared.buildRoot, "packages/client/src/features/spatial-context/SpatialMapLibrary.tsx");
      const runtimeBar = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/components/SpatialContextRuntimeBar.tsx",
      );
      const worldMap = resolve(prepared.buildRoot, "packages/client/src/components/game/GameWorldMap.tsx");
      const settingsPage = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/world-maps-settings.ts",
      );
      const spatialHooks = resolve(prepared.buildRoot, "packages/client/src/hooks/use-spatial-context.ts");
      const packageApi = resolve(prepared.buildRoot, "packages/client/src/features/spatial-context/package-api.ts");
      const localization = resolve(prepared.buildRoot, "packages/client/src/features/spatial-context/localization.tsx");
      const pendingTransitions = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/pending-spatial-transitions.ts",
      );
      const routePlans = resolve(
        prepared.buildRoot,
        "packages/client/src/features/spatial-context/spatial-route-plans.ts",
      );
      const workspaceStyles = `
[data-marinara-maps-workspace-overlay] {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  isolation: isolate;
  pointer-events: auto;
  touch-action: manipulation;
}

[data-marinara-maps-workspace-overlay] > .mari-editor-shell,
[data-marinara-maps-workspace-root] {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex: 1 1 0%;
  pointer-events: auto;
}

[data-marinara-maps-workspace-overlay] .mari-editor-header,
[data-marinara-maps-workspace-overlay] .mari-editor-header button {
  pointer-events: auto;
  touch-action: manipulation;
}

[data-marinara-maps-workspace-overlay] [data-marinara-maps-editor-canvas] {
  aspect-ratio: 1 / 1;
  height: auto;
  width: 100%;
}

[data-marinara-maps-workspace-overlay] .mari-editor-action,
[data-marinara-maps-workspace-overlay] .mari-chrome-control {
  min-width: 2.75rem;
  min-height: 2.75rem;
}

[data-marinara-maps-workspace-overlay] [data-marinara-map-selected-location="true"] {
  border-color: var(--marinara-chat-chrome-accent) !important;
  background: color-mix(in srgb, var(--marinara-chat-chrome-accent) 16%, var(--background) 84%) !important;
  color: var(--marinara-chat-chrome-panel-title) !important;
  box-shadow:
    0 0 0 0.125rem var(--background),
    0 0 0 0.25rem var(--marinara-chat-chrome-accent),
    0 0.5rem 1.25rem rgba(0, 0, 0, 0.32);
}

[data-marinara-maps-runtime-popover] [data-marinara-map-selected-location="true"] {
  border-color: var(--marinara-chat-chrome-accent) !important;
  background-color: Canvas !important;
  background-color: rgb(from var(--background) r g b) !important;
  background-image: linear-gradient(
    color-mix(in srgb, var(--marinara-chat-chrome-accent) 16%, transparent),
    color-mix(in srgb, var(--marinara-chat-chrome-accent) 16%, transparent)
  ) !important;
  color: var(--marinara-chat-chrome-panel-title) !important;
  box-shadow:
    0 0 0 0.125rem Canvas,
    0 0 0 0.25rem var(--marinara-chat-chrome-accent),
    0 0.5rem 1.25rem rgba(0, 0, 0, 0.32);
}

@media (max-width: 47.999rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-header-actions] {
    display: contents;
  }

  [data-marinara-maps-workspace-overlay] [data-marinara-map-more-control] {
    flex: 0 0 auto;
    width: auto;
  }

  [data-marinara-maps-workspace-overlay] [data-marinara-map-more-control] > button {
    position: relative;
    width: 2.75rem;
    padding-inline: 0;
  }

  [data-marinara-maps-workspace-overlay] [data-marinara-map-more-label],
  [data-marinara-maps-workspace-overlay] [data-marinara-map-more-chevron],
  [data-marinara-maps-workspace-overlay] [data-marinara-map-save-label] {
    display: none !important;
  }

  [data-marinara-maps-workspace-overlay] [data-marinara-map-notice-count] {
    position: absolute;
    top: -0.3125rem;
    right: -0.3125rem;
  }

  [data-marinara-maps-workspace-overlay] [data-marinara-map-header-status] {
    flex: 0 0 auto;
    margin-right: 0;
  }
}

@media (max-width: 21.25rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-header-title] {
    display: none !important;
  }
}

@media (max-width: 79.999rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-status-label] {
    display: none !important;
  }
}

@media (min-width: 64rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-compact-only],
  [data-marinara-maps-workspace-overlay] [data-marinara-map-notice-count] {
    display: none !important;
  }

  .mari-maps-workspace-grid {
    grid-template-columns: minmax(15rem, 18rem) minmax(20rem, 1fr) minmax(18rem, 22rem);
  }

  .mari-maps-ai-grid {
    grid-template-columns: minmax(20rem, 0.9fr) minmax(22rem, 1.1fr);
  }
}

@media (min-width: 64rem) and (max-width: 79.999rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-wide-only] {
    display: none !important;
  }
}

@media (min-width: 80rem) {
  [data-marinara-maps-workspace-overlay] [data-marinara-map-mid-overflow] {
    display: none !important;
  }
}
`;
      const worldMapStyles = `
[data-marinara-maps-world-canvas] {
  aspect-ratio: 1 / 1;
  height: auto;
  width: 100%;
}
`;
      const runtimeStyles = `
@media (max-width: 39.999rem) {
  marinara-capability-hierarchical-maps[view="runtime"] {
    display: block;
  }

  [data-marinara-maps-runtime-root][data-runtime-layout="compact"] {
    width: 2.75rem;
    height: 2.75rem;
    margin-left: auto;
    overflow: visible;
    border: 0;
    background: transparent;
    box-shadow: none;
  }

  [data-marinara-maps-runtime-root][data-runtime-layout="compact"][data-runtime-mode="game"] {
    height: 0;
    margin-bottom: 0;
    transform: translateY(-2.75rem);
    pointer-events: none;
    z-index: 110;
  }

  [data-marinara-maps-runtime-root][data-runtime-layout="compact"][data-runtime-mode="game"] [data-marinara-maps-runtime-mobile] {
    pointer-events: auto;
  }

  [data-marinara-maps-runtime-root][data-runtime-layout="compact"][data-runtime-mode="game"] [data-marinara-maps-runtime-options] {
    pointer-events: auto;
  }

  [data-marinara-maps-runtime-desktop] {
    display: none !important;
  }

  [data-marinara-maps-runtime-mobile] {
    display: flex !important;
  }

  [data-marinara-maps-runtime-popover] {
    position: absolute;
    right: 0;
    bottom: calc(100% + 0.375rem);
    z-index: 100;
    width: min(22rem, calc(100vw - 1.5rem));
    max-height: min(70dvh, 36rem);
    background-color: var(--background) !important;
    background-image: linear-gradient(
      var(--marinara-chat-chrome-highlight-bg),
      var(--marinara-chat-chrome-highlight-bg)
    );
    backdrop-filter: none;
  }

  [data-marinara-maps-runtime-options] {
    position: absolute;
    right: 0;
    bottom: calc(100% + 0.375rem);
    z-index: 100;
    width: min(22rem, calc(100vw - 1.5rem));
    max-height: min(70dvh, 36rem);
    overflow-y: auto;
    border: 1px solid var(--marinara-chat-chrome-panel-border);
    border-radius: 0.75rem;
    background-color: var(--background);
    background-image: linear-gradient(
      var(--marinara-chat-chrome-highlight-bg),
      var(--marinara-chat-chrome-highlight-bg)
    );
    backdrop-filter: none;
    box-shadow: 0 1.5rem 3rem rgb(0 0 0 / 45%);
  }
}

@media (min-width: 40rem) {
  [data-marinara-maps-runtime-mobile] {
    display: none !important;
  }
}
`;
      source = `
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient as client } from "marinara:host";
import { SpatialContextSettingsSection } from ${JSON.stringify(settings)};
import { SpatialMapsHome } from ${JSON.stringify(home)};
import { SpatialMapWorkspace } from ${JSON.stringify(workspace)};
import { canOpenWorldMapsSettings, openWorldMapsSettings } from ${JSON.stringify(settingsPage)};
import { SpatialMapLibrary } from ${JSON.stringify(library)};
import { SpatialContextRuntimeBar } from ${JSON.stringify(runtimeBar)};
import { GameWorldMap } from ${JSON.stringify(worldMap)};
import { useSpatialContext } from ${JSON.stringify(spatialHooks)};
import { packageApi } from ${JSON.stringify(packageApi)};
import { SpatialMapLocalizationProvider } from ${JSON.stringify(localization)};
import { clearPendingSpatialTransition, getPendingSpatialTransition, reconcileCommittedSpatialTravel, setPendingSpatialTransition, setPendingSpatialTransitionStatus, usePendingSpatialTransition } from ${JSON.stringify(pendingTransitions)};
import { findSpatialRoute } from ${JSON.stringify(routePlans)};
const workspaceStyles = ${JSON.stringify(workspaceStyles)};
const worldMapStyles = ${JSON.stringify(worldMapStyles)};
const runtimeStyles = ${JSON.stringify(runtimeStyles)};
class CapabilityClientErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  componentDidCatch(error, info) {
    const message = error instanceof Error && error.message ? error.message : "Capability client runtime failed";
    this.props.element.capabilityRuntimeError = message;
    this.props.element.dispatchEvent(new CustomEvent("marinara-capability-runtime-error", { detail: { message }, bubbles: true }));
    console.error("World Maps client capability stopped", error, info);
  }
  retry() {
    this.props.element.capabilityRuntimeError = null;
    this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <div role="alert" className="m-3 flex items-start gap-3 rounded-lg border border-[var(--destructive)]/25 bg-[var(--destructive)]/10 p-3"><span className="min-w-0 flex-1 text-xs text-[var(--foreground)]">World Maps stopped.</span><button type="button" onClick={() => this.retry()} className="min-h-11 min-w-11 rounded-md border border-[var(--border)] bg-[var(--secondary)] px-3 text-xs font-medium text-[var(--foreground)]">Try again</button></div>;
  }
  static getDerivedStateFromError(error) { return { error }; }
}
const spatialEventSequence = new Map();
const spatialTransitionReviewMessages = new Map([
  ["spatial_transition_stale_definition", "The world map changed. Review the available destinations."],
  ["spatial_transition_stale_location", "The current location changed. Review the available destinations."],
]);
async function reconcileSpatialCapabilityEvent(detail) {
  if (detail?.packageId !== "hierarchical-maps" || typeof detail.chatId !== "string") return;
  const chatId = detail.chatId;
  const sequence = (spatialEventSequence.get(chatId) || 0) + 1;
  spatialEventSequence.set(chatId, sequence);
  const data = detail.data && typeof detail.data === "object" ? detail.data : null;
  const commandId = typeof data?.commandId === "string" ? data.commandId : null;
  if (detail.type === "spatial_transition_rejected") {
    const pending = getPendingSpatialTransition(chatId);
    if (commandId && pending?.transition.commandId === commandId) {
      const reviewMessage =
        typeof data?.message === "string" && data.message.trim()
          ? data.message.trim()
          : typeof data?.code === "string"
            ? spatialTransitionReviewMessages.get(data.code)
            : undefined;
      setPendingSpatialTransitionStatus(chatId, "needs_review", reviewMessage);
    }
    void client.invalidateQueries({ queryKey: ["spatial-context", chatId] });
    return;
  }
  let spatial;
  try {
    spatial = await packageApi.get("/chats/" + encodeURIComponent(chatId) + "/spatial-context");
  } catch {
    void client.invalidateQueries({ queryKey: ["spatial-context", chatId] });
    return;
  }
  if (!spatial || spatialEventSequence.get(chatId) !== sequence) return;
  client.setQueryData(["spatial-context", chatId], spatial);
  if (detail.type === "spatial_transition_committed" && commandId) {
    const pending = getPendingSpatialTransition(chatId);
    let travel = data?.travel;
    if (!travel && pending?.transition.commandId === commandId && pending.transition.travelMode === "step_by_step") {
      const currentLocationId = spatial.currentLocationId;
      const targetLocationId = pending.transition.destinationId;
      const remainingRoute = spatial.definition
        ? findSpatialRoute(spatial.definition, currentLocationId, targetLocationId)
        : null;
      if (currentLocationId === targetLocationId) {
        travel = {
          mode: "step_by_step",
          fromLocationId: pending.transition.expectedCurrentLocationId,
          targetLocationId,
          routeLocationIds: [targetLocationId],
          remainingLocationIds: [],
          complete: true,
        };
      } else if (currentLocationId && remainingRoute) {
        travel = {
          mode: "step_by_step",
          fromLocationId: pending.transition.expectedCurrentLocationId,
          targetLocationId,
          routeLocationIds: remainingRoute.locationIds,
          remainingLocationIds: remainingRoute.locationIds.slice(1),
          complete: false,
        };
      } else {
        setPendingSpatialTransitionStatus(chatId, "needs_review", "The accepted route could not be reconstructed.");
        return;
      }
    }
    if (travel?.mode === "step_by_step" && travel.complete === false) {
      reconcileCommittedSpatialTravel(chatId, spatial, travel);
    } else {
      clearPendingSpatialTransition(chatId, commandId);
    }
  }
}
window.addEventListener("marinara-capability-server-event", (event) => { void reconcileSpatialCapabilityEvent(event.detail); });
function PendingBridge({ chatId, onChange }) { const pending = usePendingSpatialTransition(chatId); const onChangeRef = useRef(onChange); useEffect(() => { onChangeRef.current = onChange; }, [onChange]); useEffect(() => { if (typeof onChangeRef.current === "function") onChangeRef.current(pending); }, [pending]); return null; }
function WorldMapView({ props, chatId, onOpenEditor, useParentScroll = false }) {
  const spatial = useSpatialContext(chatId);
  if (spatial.isLoading) return <div className="h-full min-h-32 space-y-2 rounded-lg border border-[var(--marinara-chat-chrome-panel-border)] p-3" aria-label="Loading world map"><span role="status" className="sr-only">Loading world map</span><div className="h-3 w-28 animate-pulse rounded bg-[var(--muted)]" /><div className="h-24 animate-pulse rounded-lg bg-[var(--muted)]/55" /></div>;
  if (spatial.isError) return <div role="alert" className="flex min-h-32 items-center gap-3 rounded-lg border border-[var(--destructive)]/25 bg-[var(--destructive)]/10 p-3 text-xs"><span className="min-w-0 flex-1">The world map could not be loaded.</span><button type="button" onClick={() => void spatial.refetch()} className="min-h-11 rounded-lg px-3 font-semibold text-[var(--destructive)] hover:bg-[var(--destructive)]/10">Retry</button></div>;
  if (!spatial.data?.definition) return <div className="flex min-h-32 items-center justify-center rounded-lg border border-dashed border-[var(--marinara-chat-chrome-panel-border)] px-4 text-center text-xs text-[var(--marinara-chat-chrome-accent)]">No world map yet. Create one from Agents → World Maps.</div>;
  if (!spatial.data.definition.enabled) return <div className="flex min-h-32 items-center justify-center rounded-lg border border-dashed border-[var(--marinara-chat-chrome-panel-border)] px-4 text-center text-xs text-[var(--marinara-chat-chrome-accent)]">World map disabled. Its saved hierarchy and history are preserved.</div>;
  return <><style data-marinara-maps-world-styles>{worldMapStyles}</style><GameWorldMap chatId={chatId} spatial={spatial.data} disabled={props.disabled === true} compact={props.compact === true} useParentScroll={useParentScroll} onOpenEditor={onOpenEditor} /><PendingBridge chatId={chatId} onChange={props.onPendingTransitionChange} /></>;
}
// Presses inside the editor and library do not reach the page's listeners, except pointerdown: the host's dropdown
// closes when a pointerdown outside it reaches the document, as a native select closes on a press elsewhere.
function stopOverlayEvent(event) { event.stopPropagation(); }
function WorkspaceOverlay({ chatId, props, stagedTemplate, onClose, onOpenTemplates, onOpenSettings }) { return createPortal(<div data-chat-floating-panel data-marinara-maps-workspace-overlay className="fixed inset-0 isolate flex min-h-0 flex-col overflow-hidden bg-[var(--background)]" style={{ zIndex: 10020, backgroundColor: "var(--background)" }} onMouseDown={stopOverlayEvent} onTouchStart={stopOverlayEvent} onClick={stopOverlayEvent}><style data-marinara-maps-workspace-styles>{workspaceStyles}</style><SpatialMapWorkspace chatId={chatId} debugMode={props.debugMode === true} stagedTemplate={stagedTemplate} pendingDraftReview={props.pendingDraftReview?.mode === "template" ? null : props.pendingDraftReview || null} onClearPendingDraftReview={() => props.onClearPendingDraftReview?.()} onDirtyChange={(dirty) => props.onDirtyChange?.(dirty)} onOpenLorebook={(lorebookId) => props.onOpenLorebook?.(lorebookId)} onLorebooksChanged={() => props.onLorebooksChanged?.()} onOpenTemplates={onOpenTemplates} onOpenSettings={onOpenSettings} onClose={onClose} /></div>, document.body); }
function LibraryOverlay({ chatId, props, setupSelection, startOverReplacement, onClose, onAppliedToChat, onSelectForSetup, onSelectSharedWorldForSetup }) { const sharedWorldSetupSupported = Array.isArray(props.supportedSelectionKinds) && props.supportedSelectionKinds.includes("shared-world"); return createPortal(<div data-chat-floating-panel data-marinara-maps-workspace-overlay className="fixed inset-0 isolate flex min-h-0 flex-col overflow-hidden bg-[var(--background)]" style={{ zIndex: 10020, backgroundColor: "var(--background)" }} onMouseDown={stopOverlayEvent} onTouchStart={stopOverlayEvent} onClick={stopOverlayEvent}><style data-marinara-maps-workspace-styles>{workspaceStyles}</style><SpatialMapLibrary chatId={chatId || null} chatName={typeof props.chatName === "string" ? props.chatName : null} chatMode={typeof props.chatMode === "string" ? props.chatMode : null} enabledForChat={props.enabledForChat === true} startOverReplacement={startOverReplacement} onOpenLorebook={(lorebookId) => props.onOpenLorebook?.(lorebookId)} onLorebooksChanged={() => props.onLorebooksChanged?.()} onEnabledForChatChange={typeof props.onEnabledForChatChange === "function" ? props.onEnabledForChatChange : undefined} onAppliedToChat={onAppliedToChat} onSelectForSetup={setupSelection ? onSelectForSetup : undefined} onSelectSharedWorldForSetup={setupSelection && sharedWorldSetupSupported ? onSelectSharedWorldForSetup : undefined} onClose={onClose} /></div>, document.body); }
function SetupSharedWorldApply({ chatId, props }) {
  const attemptRef = useRef("");
  const onAppliedRef = useRef(props.onApplied);
  const onErrorRef = useRef(props.onError);
  onAppliedRef.current = props.onApplied;
  onErrorRef.current = props.onError;
  const selection = props.selection && typeof props.selection === "object" ? props.selection : null;
  const payload = selection?.payload && typeof selection.payload === "object" ? selection.payload : null;
  const worldId = typeof payload?.worldId === "string" ? payload.worldId.trim() : "";
  const worldName = typeof selection?.label === "string" ? selection.label.trim() : "";
  const expectedWorldRevision = Number.isSafeInteger(payload?.expectedWorldRevision) && payload.expectedWorldRevision > 0 ? payload.expectedWorldRevision : null;
  const valid = Boolean(payload?.kind === "shared-world" && worldId && worldName && selection?.id === worldId && expectedWorldRevision !== null);
  const attemptKey = valid ? chatId + ":" + worldId + ":" + expectedWorldRevision : chatId + ":invalid";
  useEffect(() => {
    if (attemptRef.current === attemptKey) return;
    attemptRef.current = attemptKey;
    if (!valid) {
      onErrorRef.current?.("The selected shared world could not be read. Return to the library and choose it again.");
      return;
    }
    let cancelled = false;
    void packageApi.get("/chats/" + encodeURIComponent(chatId) + "/spatial-context").then((spatial) => {
      if (cancelled) return null;
      return packageApi.post("/chats/" + encodeURIComponent(chatId) + "/spatial-context/shared-world/link", {
        worldId,
        expectedWorldRevision,
        expectedRevision: spatial?.definition?.revision ?? 0,
        expectedCurrentLocationId: spatial?.currentLocationId ?? null,
      });
    }).then((spatial) => {
      if (cancelled || !spatial) return;
      if (spatial.sharedWorld?.mode !== "linked" || spatial.sharedWorld?.worldId !== worldId) throw new Error("World Maps did not confirm the shared-world link.");
      client.setQueryData(["spatial-context", chatId], spatial);
      onAppliedRef.current?.({ worldId, worldName, worldRevision: spatial.sharedWorld.worldRevision });
    }).catch((error) => {
      if (!cancelled) onErrorRef.current?.(error instanceof Error ? error.message : "The shared world could not be linked.");
    });
    return () => { cancelled = true; };
  }, [attemptKey, chatId, expectedWorldRevision, valid, worldId, worldName]);
  return null;
}
function WorldMapOverlay({ chatId, props, onClose, onOpenEditor }) {
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  return createPortal(<div data-chat-floating-panel data-marinara-maps-world-overlay className="fixed inset-0 isolate flex min-h-0 flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)]" style={{ zIndex: 10020, backgroundColor: "var(--background)" }}>
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--background)] px-3 sm:px-5">
      <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-semibold text-[var(--marinara-chat-chrome-accent)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" aria-label="Back to World Maps">Back</button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">World map</h1>
        <p className="truncate text-[0.625rem] text-[var(--marinara-chat-chrome-accent)]">{typeof props.chatName === "string" ? props.chatName : "Current story"}</p>
      </div>
      <button type="button" onClick={onOpenEditor} className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] bg-[var(--secondary)] px-3 text-xs font-semibold hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Edit map</button>
    </header>
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto w-full max-w-5xl">
        <p className="mb-4 max-w-2xl text-xs leading-relaxed text-[var(--marinara-chat-chrome-accent)]">Browse nested places and linked routes. Choose step-by-step travel for one hop per turn, or travel now along the full route.</p>
        <WorldMapView props={props} chatId={chatId} useParentScroll />
      </div>
    </main>
  </div>, document.body);
}
function Root({ element }) {
  const [, redraw] = useState(0);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryStartOver, setLibraryStartOver] = useState(false);
  const [stagedTemplate, setStagedTemplate] = useState(null);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const previousPendingRef = useRef({ chatId: "", pending: null });
  useEffect(() => {
    const update = () => redraw((value) => value + 1);
    element.addEventListener("marinara-capability-props", update);
    return () => element.removeEventListener("marinara-capability-props", update);
  }, [element]);
  const props = element.capabilityProps || {};
  const chatId = typeof props.chatId === "string" ? props.chatId : "";
  const view = element.getAttribute("view");
  const setupTemplatePending = props.pendingDraftReview?.mode === "template";
  const pendingSetupTemplate = setupTemplatePending && props.pendingDraftReview?.selection?.payload && typeof props.pendingDraftReview.selection.payload === "object" ? props.pendingDraftReview.selection.payload : null;
  const setupTemplateNeedsSelection = setupTemplatePending && !pendingSetupTemplate;
  useEffect(() => {
    if (!chatId || !setupTemplateNeedsSelection) return;
    setWorkspaceOpen(false);
    setLibraryOpen(true);
  }, [chatId, setupTemplateNeedsSelection]);
  useEffect(() => {
    if (!chatId) return;
    const previous = previousPendingRef.current;
    const nextPending = props.pendingTransition && typeof props.pendingTransition === "object" ? props.pendingTransition : null;
    if (nextPending) setPendingSpatialTransition(chatId, nextPending);
    else {
      const previousCommandId = previous.chatId === chatId ? previous.pending?.transition?.commandId : undefined;
      clearPendingSpatialTransition(chatId, previousCommandId);
      if (previous.chatId === chatId && previous.pending) void client.invalidateQueries({ queryKey: ["spatial-context", chatId] });
    }
    previousPendingRef.current = { chatId, pending: nextPending };
  }, [chatId, props.pendingTransition]);
  const closeWorkspace = () => {
    props.onClearPendingDraftReview?.();
    setStagedTemplate(null);
    setWorkspaceOpen(false);
    if (view !== "detail") props.onClose?.();
  };
  // On the settings page the editor lies on top of it, so closing the editor is enough.
  const openSettings = view === "detail" ? closeWorkspace : canOpenWorldMapsSettings() ? () => {
    if (view !== "workspace") closeWorkspace();
    openWorldMapsSettings(chatId);
  } : undefined;
  const editFromWorldMap = () => {
    setWorldMapOpen(false);
    setWorkspaceOpen(true);
  };
  const closeLibrary = () => {
    if (setupTemplateNeedsSelection) {
      props.onClearPendingDraftReview?.();
      props.onClose?.();
      return;
    }
    setLibraryOpen(false);
    setLibraryStartOver(false);
  };
  const selectTemplateForSetup = (template) => {
    if (view === "setup") {
      props.onSelect?.({ kind: "template", id: template.id, label: template.name, payload: template });
      props.onClose?.();
      return;
    }
    setStagedTemplate(template);
    props.onClearPendingDraftReview?.();
    setLibraryOpen(false);
    setWorkspaceOpen(true);
  };
  const selectSharedWorldForSetup = (world) => {
    props.onSelect?.({
      kind: "shared-world",
      id: world.id,
      label: world.name,
      payload: { kind: "shared-world", worldId: world.id, expectedWorldRevision: world.revision },
    });
    props.onClose?.();
  };
  let content = null;
  if (view === "setup-apply") content = chatId ? <SetupSharedWorldApply chatId={chatId} props={props} /> : null;
  else if (view === "setup") content = <LibraryOverlay chatId="" props={props} setupSelection onSelectForSetup={selectTemplateForSetup} onSelectSharedWorldForSetup={selectSharedWorldForSetup} onClose={() => props.onClose?.()} />;
  else if (libraryOpen) content = <LibraryOverlay chatId={chatId} props={props} setupSelection={setupTemplateNeedsSelection} startOverReplacement={libraryStartOver} onSelectForSetup={selectTemplateForSetup} onClose={closeLibrary} onAppliedToChat={() => { setLibraryOpen(false); setLibraryStartOver(false); setWorkspaceOpen(true); }} />;
  else if (workspaceOpen && chatId) content = <WorkspaceOverlay chatId={chatId} props={props} stagedTemplate={stagedTemplate || pendingSetupTemplate} onClose={closeWorkspace} onOpenSettings={openSettings} onOpenTemplates={(options) => { setLibraryStartOver(options?.startOver === true); setLibraryOpen(true); }} />;
  else if (worldMapOpen && chatId) content = <WorldMapOverlay chatId={chatId} props={props} onClose={() => setWorldMapOpen(false)} onOpenEditor={editFromWorldMap} />;
  else if (view === "detail") content = <><SpatialMapsHome chatId={chatId || null} chatName={typeof props.chatName === "string" ? props.chatName : null} chatMode={typeof props.chatMode === "string" ? props.chatMode : null} enabledForChat={props.enabledForChat === true} packageInfo={props.package || null} agentInfo={props.agent || null} onEnabledForChatChange={typeof props.onEnabledForChatChange === "function" ? props.onEnabledForChatChange : undefined} onOpenMap={() => setWorldMapOpen(true)} onOpenEditor={() => setWorkspaceOpen(true)} onOpenLibrary={() => setLibraryOpen(true)} onManagePackage={typeof props.onManagePackage === "function" ? props.onManagePackage : undefined} confirmAction={typeof props.confirmAction === "function" ? props.confirmAction : undefined} onDirtyChange={typeof props.onDirtyChange === "function" ? props.onDirtyChange : undefined} onClose={typeof props.onClose === "function" ? props.onClose : undefined} /></>;
  else if (chatId && view === "runtime") content = <><style data-marinara-maps-world-styles>{worldMapStyles}</style><style data-marinara-maps-runtime-styles>{runtimeStyles}</style><SpatialContextRuntimeBar chatId={chatId} disabled={props.disabled === true} onOpenEditor={() => setWorkspaceOpen(true)} /><PendingBridge chatId={chatId} onChange={props.onPendingTransitionChange} /></>;
  else if (chatId && view === "world-map") content = <WorldMapView props={props} chatId={chatId} onOpenEditor={() => setWorkspaceOpen(true)} />;
  else if (chatId && view === "workspace") content = <WorkspaceOverlay chatId={chatId} props={props} stagedTemplate={stagedTemplate || pendingSetupTemplate} onClose={closeWorkspace} onOpenSettings={openSettings} onOpenTemplates={(options) => { setLibraryStartOver(options?.startOver === true); setLibraryOpen(true); }} />;
  else if (chatId) content = <><SpatialContextSettingsSection chatId={chatId} style={props.style} enabledForChat={props.enabledForChat === true} onEnabledForChatChange={typeof props.onEnabledForChatChange === "function" ? props.onEnabledForChatChange : undefined} onOpenEditor={() => setWorkspaceOpen(true)} /></>;
  return <SpatialMapLocalizationProvider localization={props.localization}>{content}</SpatialMapLocalizationProvider>;
}
class Element extends HTMLElement { connectedCallback() { if (!this.__root) this.__root = createRoot(this); this.__root.render(<QueryClientProvider client={client}><CapabilityClientErrorBoundary element={this}><Root element={this} /></CapabilityClientErrorBoundary></QueryClientProvider>); } disconnectedCallback() { queueMicrotask(() => { if (!this.isConnected && this.__root) { this.__root.unmount(); this.__root = null; } }); } }
if (!customElements.get(${JSON.stringify(tag)})) customElements.define(${JSON.stringify(tag)}, Element);`;
    } else if (feature.id === "conversation-calls") {
      const surface = resolve(prepared.buildRoot, "packages/client/src/components/chat/ConversationCallSurface.tsx");
      const hooks = resolve(prepared.buildRoot, "packages/client/src/hooks/use-conversation-calls.ts");
      const ttsHooks = resolve(prepared.buildRoot, "packages/client/src/hooks/use-tts.ts");
      const select = resolve(prepared.buildRoot, "packages/client/src/components/ui/Select.tsx");
      source = `
import React, { useEffect, useId, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient as client } from "marinara:host";
import { ChevronRight, Loader2, Phone, PhoneIncoming, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { Select } from ${JSON.stringify(select)};
import { ConversationCallSurface } from ${JSON.stringify(surface)};
import { useAcceptConversationCall, useConversationCallStatus, useDeclineConversationCall, useStartConversationCall } from ${JSON.stringify(hooks)};
import { useTTSConfig, useUpdateTTSConfig } from ${JSON.stringify(ttsHooks)};
window.addEventListener("marinara-capability-server-event", (event) => { if (event.detail?.packageId === "conversation-calls") void client.invalidateQueries({ queryKey: ["conversation-calls"] }); }); let expandedChatId = null; const listeners = new Set(); function setExpanded(chatId) { expandedChatId = chatId; for (const listener of listeners) listener(); } function useExpanded(chatId) { const [, redraw] = useState(0); useEffect(() => { const fn = () => redraw((v) => v + 1); listeners.add(fn); return () => listeners.delete(fn); }, []); return expandedChatId === chatId; }
function Toggle({ label, description, enabled, disabled, pending, compact, onClick }) {
  return <button type="button" disabled={disabled} onClick={onClick} className={(compact ? "mari-chat-option-field " : "") + "flex w-full items-center justify-between gap-3 rounded-lg bg-[var(--background)]/35 px-2.5 py-2 text-left transition-all hover:bg-[var(--secondary)]/50" + (enabled && compact ? " mari-chat-option-field--active" : "") + (disabled ? " cursor-not-allowed opacity-60" : "")}>
    <span className="min-w-0 flex-1">
      <span className="block text-[0.6875rem] font-medium text-[var(--foreground)]">{label}</span>
      {description ? <span className="mt-0.5 block text-[0.59375rem] leading-snug text-[var(--muted-foreground)]">{description}</span> : null}
    </span>
    <span className="flex shrink-0 items-center gap-2">
      {pending ? <Loader2 size="0.75rem" className="animate-spin" /> : null}
      <span className={"mari-chat-option-switch h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors" + (enabled ? " mari-chat-option-switch--active" : "")}>
        <span className={"block h-4 w-4 rounded-full bg-white shadow-sm transition-transform" + (enabled ? " translate-x-3.5" : "")} />
      </span>
    </span>
  </button>;
}
// Call reasoning levels; each provider sends its own value for the level (the Engine maps them), and "" keeps the chat's.
const CALL_REASONING_OPTIONS = [{ value: "", label: "Same as this chat" }, { value: "none", label: "Off" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "xhigh", label: "Extra high" }, { value: "maximum", label: "Maximum" }];
const CALL_AUDIO_INPUT_MODE_OPTIONS = [{ value: "local_whisper", label: "Mic recording + Local Whisper" }, { value: "transcribe", label: "Browser speech recognition" }, { value: "system", label: "Manual system dictation" }, { value: "auto", label: "Provider-native audio/video" }];
const callFieldClass = "w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-xs text-[var(--foreground)] outline-none transition-colors focus:border-[var(--primary)]/50";
function connectionLabel(connection) { return (connection.name || "Connection") + (connection.model ? " · " + connection.model : ""); }
function Settings({ props }) {
  const metadata = props.metadata && typeof props.metadata === "object" ? props.metadata : {};
  const updateMetadata = typeof props.updateMetadata === "function" ? props.updateMetadata : () => {};
  const config = useTTSConfig();
  const updateConfig = useUpdateTTSConfig();
  // The hint under a dropdown describes it, as the <label> around it once did.
  const hintId = useId();
  const value = config.data;
  const disabled = !value || updateConfig.isPending;
  const patch = (next) => {
    if (!value) return toast.error("Conversation call settings are still loading.");
    updateConfig.mutate({ ...value, callSttConnectionId: "", callSttModel: "", ...next });
  };
  const callsEnabled = metadata.conversationCallsEnabled === true;
  const connectionsKnown = Array.isArray(props.connections);
  const connections = connectionsKnown ? props.connections.filter((connection) => connection && typeof connection.id === "string") : [];
  const summaryConnectionId = typeof metadata.conversationCallSummaryConnectionId === "string" ? metadata.conversationCallSummaryConnectionId : "";
  // A saved connection the list does not have yet, or no longer has, stays picked under a stand-in label.
  const summaryConnectionOptions = [{ value: "", label: "Agent default (falls back to chat connection)" }, ...(summaryConnectionId && !connections.some((connection) => connection.id === summaryConnectionId) ? [{ value: summaryConnectionId, label: connectionsKnown ? "Missing connection" : "Loading connection…" }] : []), ...connections.map((connection) => ({ value: connection.id, label: connectionLabel(connection) }))];
  // The Call model answers during calls (Pasta-Devs/Marinara-Agents#2798); unset, the chat's own connection does.
  const callConnectionId = typeof metadata.conversationCallConnectionId === "string" ? metadata.conversationCallConnectionId : "";
  const callConnection = connections.find((connection) => connection.id === callConnectionId);
  const callConnectionText = !callConnectionId ? "Same as this chat" : callConnection ? connectionLabel(callConnection) : connectionsKnown ? "Missing connection" : "Loading connection…";
  // The Engine's connection picker; every Engine from capability API 1.813 passes it, and Calls needs 1.819.
  const chooseCallConnection = async () => {
    try {
      const result = await props.ui.pickConnection({ kind: "chat", value: callConnectionId || null, title: "Call model", defaultLabel: "Same as this chat", includeDefault: true });
      if (result?.status === "selected") updateMetadata({ conversationCallConnectionId: result.value || null });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the connection picker.");
    }
  };
  const callReasoning = typeof metadata.conversationCallReasoningEffort === "string" ? metadata.conversationCallReasoningEffort : "";
  const setCallReasoning = (next) => updateMetadata({ conversationCallReasoningEffort: next || null });
  const audio = value?.callAudioEnabled === true;
  const videoInput = value?.callVideoInputEnabled === true;
  const videoPresence = value?.callCharacterVideoEnabled === true;
  const automaticClips = videoPresence && value?.callAutomaticVideoClipsEnabled === true;
  const customClips = videoPresence && value?.callCustomVideoClipsEnabled === true;
  const open = props.expanded === true;
  const setOpen = typeof props.onExpandedChange === "function" ? props.onExpandedChange : () => {};
  return <section style={props.style} className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/70">
    <div className="flex items-start p-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-m-1 flex min-w-0 flex-1 items-start gap-2 rounded-lg p-1 text-left transition-colors hover:bg-[var(--accent)]/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)]/60">
        <Phone size="0.75rem" className="mt-0.5 text-[var(--primary)]" />
        <span className="min-w-0 flex-1">
          <span className="block text-[0.6875rem] font-medium text-[var(--foreground)]">Calls</span>
          <span className="mt-1 block text-[0.625rem] text-[var(--muted-foreground)]">Per-chat call access.</span>
        </span>
        <ChevronRight size="0.75rem" className={"mt-0.5 shrink-0 text-[var(--muted-foreground)] transition-transform" + (open ? " rotate-90" : "")} />
      </button>
    </div>
    {open ? <div className="space-y-3 px-3 pb-2">
    <Toggle label="Audio/video calls" description="Show the call button for you in this conversation." enabled={callsEnabled} onClick={() => updateMetadata({ conversationCallsEnabled: !callsEnabled })} />
    {callsEnabled ? <>
      <div className="space-y-1.5 border-t border-[var(--border)]/60 pt-3">
        <Toggle label="Generate voice cues in [tags]" description="Ask call models for cues like [whispering], [laughing], and [sighs] for TTS/video timing." enabled={metadata.conversationCallVoiceCues !== false} onClick={() => updateMetadata({ conversationCallVoiceCues: metadata.conversationCallVoiceCues === false })} />
        <div className="flex flex-col gap-1.5 rounded-lg bg-[var(--background)]/35 px-2.5 py-2">
          <span className="text-[0.6875rem] font-medium text-[var(--foreground)]">Call model</span>
          <button type="button" aria-label={"Call model: " + callConnectionText} onClick={() => void chooseCallConnection()} className={callFieldClass + " text-left"}>{callConnectionText}</button>
          <span className="text-[0.55rem] leading-snug text-[var(--muted-foreground)]">Answers during calls. A faster model makes the characters reply sooner.</span>
          <span className="pt-1 text-[0.6875rem] font-medium text-[var(--foreground)]">Call reasoning</span>
          <Select label="Call reasoning" value={callReasoning} options={CALL_REASONING_OPTIONS} onChange={setCallReasoning} className={callFieldClass} />
          <span className="text-[0.55rem] leading-snug text-[var(--muted-foreground)]">How long the call model thinks before it answers. Off or Low answers fastest where the model allows it.</span>
        </div>
        <div className="flex flex-col gap-1.5 rounded-lg bg-[var(--background)]/35 px-2.5 py-2">
          <span className="text-[0.6875rem] font-medium text-[var(--foreground)]">Call summary connection</span>
          <Select label="Call summary connection" aria-describedby={hintId + "summary"} value={summaryConnectionId} options={summaryConnectionOptions} onChange={(next) => updateMetadata({ conversationCallSummaryConnectionId: next || null })} className={callFieldClass} />
          <span id={hintId + "summary"} className="text-[0.55rem] leading-snug text-[var(--muted-foreground)]">Used after a call ends. Connection custom parameters and reasoning settings are preserved.</span>
        </div>
        <Toggle label="Call audio pipeline" description="Request microphone access, listen while unmuted, and transcribe speech into the call." enabled={audio} disabled={disabled} pending={updateConfig.isPending} onClick={() => patch({ callAudioEnabled: !audio, ...(!audio ? { callAudioInputMode: "local_whisper" } : {}) })} />
      </div>
      {audio ? <div className="space-y-2 border-t border-[var(--border)]/60 pt-3">
        <div className="flex flex-col gap-1">
          <span className="text-[0.625rem] font-medium text-[var(--foreground)]">Audio input mode</span>
          <Select label="Audio input mode" aria-describedby={hintId + "audio"} value={value?.callAudioInputMode || "local_whisper"} options={CALL_AUDIO_INPUT_MODE_OPTIONS} disabled={disabled} onChange={(next) => patch({ callAudioInputMode: next })} className={callFieldClass + " disabled:cursor-not-allowed disabled:opacity-60"} />
          <span id={hintId + "audio"} className="text-[0.55rem] leading-snug text-[var(--muted-foreground)]">Local Whisper records mic audio while you are unmuted and transcribes speech locally. Browser speech uses Web Speech where supported. Manual system dictation focuses the call input. Provider-native mode sends media to the selected conversation model.</span>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-4">
          <Toggle compact label="Camera and screen input" enabled={videoInput} disabled={disabled} onClick={() => patch({ callVideoInputEnabled: !videoInput })} />
          <Toggle compact label="Character video presence" enabled={videoPresence} disabled={disabled} onClick={() => patch({ callCharacterVideoEnabled: !videoPresence, ...(!videoPresence ? {} : { callAutomaticVideoClipsEnabled: false, callCustomVideoClipsEnabled: false }) })} />
          {videoPresence ? <Toggle compact label="Automatic video clips generation" enabled={automaticClips} disabled={disabled} onClick={() => patch({ callAutomaticVideoClipsEnabled: !automaticClips })} /> : null}
          {videoPresence ? <Toggle compact label="Custom clips" enabled={customClips} disabled={disabled} onClick={() => patch({ callCustomVideoClipsEnabled: !customClips })} /> : null}
        </div>
        {videoPresence ? <p className="text-[0.55rem] leading-snug text-[var(--muted-foreground)]">Character video presence uses clips from Character sprites. Automatic clips generate cached idle and talking clips from character avatars; Custom clips let characters sparsely create one-off requested clips.</p> : null}
      </div> : <p className="rounded-lg border border-dashed border-[var(--border)] px-2.5 py-2 text-[0.59375rem] leading-snug text-[var(--muted-foreground)]">Turn on the call audio pipeline here to use local mic transcription, browser speech recognition, manual system dictation, optional provider-native audio/video input, and call controls.</p>}
    </> : null}
    </div> : null}
  </section>;
}
function Root({ element }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const update = () => redraw((value) => value + 1);
    element.addEventListener("marinara-capability-props", update);
    return () => element.removeEventListener("marinara-capability-props", update);
  }, [element]);
  const props = element.capabilityProps || {};
  const chatId = typeof props.chatId === "string" ? props.chatId : "";
  const callsEnabled = props.metadata?.conversationCallsEnabled === true;
  const status = useConversationCallStatus(chatId, !!chatId);
  const start = useStartConversationCall(chatId);
  const accept = useAcceptConversationCall(chatId);
  const decline = useDeclineConversationCall(chatId);
  const expanded = useExpanded(chatId);
  const active = status.data?.activeCall || null;
  const ringing = status.data?.ringingCall || null;
  const toolbarButtonClass = typeof props.toolbarButtonClass === "string" ? props.toolbarButtonClass : "mari-chrome-control flex h-8 w-8 items-center justify-center p-0 max-md:h-9 max-md:w-9";
  if (!chatId) return null;
  if (element.getAttribute("view") === "settings") return <Settings props={props} />;
  if (element.getAttribute("view") === "toolbar") {
    if (!callsEnabled && !active) return null;
    return <button type="button" className={toolbarButtonClass} title={active ? "Open call" : "Start call"} onClick={async () => {
      if (active) return setExpanded(chatId);
      try {
        await start.mutateAsync();
        setExpanded(chatId);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not start the call.");
      }
    }}>{start.isPending ? <Loader2 size="0.875rem" className="animate-spin" /> : active ? <PhoneIncoming size="0.875rem" /> : <Phone size="0.875rem" />}</button>;
  }
  if (expanded && active) return <div className="absolute inset-0 z-40 flex min-h-0 bg-[var(--background)]"><ConversationCallSurface chatId={chatId} session={active} characterMap={props.characterMap || new Map()} chatCharIds={props.chatCharIds || []} personaInfo={props.personaInfo} onEnded={() => setExpanded(null)} embedded /></div>;
  if (ringing && !active) return <div className="px-3 pb-2"><div className="flex w-full items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--popover)] p-3 shadow-xl"><div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400"><PhoneIncoming size="1rem" /></div><div className="min-w-0 flex-1 text-sm font-semibold">Incoming call</div><button type="button" className="mari-chrome-control h-9 w-9 p-0 text-[var(--destructive)]" onClick={() => void decline.mutateAsync(ringing.id)}><PhoneOff size="0.875rem" /></button><button type="button" className="mari-chrome-control h-9 w-9 p-0 text-emerald-400" onClick={async () => { await accept.mutateAsync(ringing.id); setExpanded(chatId); }}><Phone size="0.875rem" /></button></div></div>;
  return null;
}
class Element extends HTMLElement { connectedCallback() { if (!this.__root) this.__root = createRoot(this); this.__root.render(<QueryClientProvider client={client}><Root element={this} /></QueryClientProvider>); } disconnectedCallback() { queueMicrotask(() => { if (!this.isConnected && this.__root) { this.__root.unmount(); this.__root = null; } }); } }
if (!customElements.get(${JSON.stringify(tag)})) customElements.define(${JSON.stringify(tag)}, Element);`;
    } else if (feature.clientImport) {
      if (feature.id === "noodle" || feature.id === "slurp2") {
        const setterName = feature.id === "noodle" ? "setNoodlePackageStyles" : "setSlurpPackageStyles";
        source = `import { ${setterName} } from ${JSON.stringify(resolve(prepared.buildRoot, feature.clientImport))};`;
        const styles = await buildPackageStyles(prepared.buildRoot, temporary, feature.id);
        source += `\n${setterName}(${JSON.stringify(styles)});\n`;
      } else source = `import ${JSON.stringify(resolve(prepared.buildRoot, feature.clientImport))};`;
    } else return;
    const entry = join(temporary, "entry.tsx");
    const metafile = join(temporary, "meta.json");
    await writeFile(entry, source);
    await bundleClientEntry(feature, entry, output, metafile, prepared.buildRoot);
    if (feature.ownedSourcePaths?.length) {
      await capturePackageSources(metafile, prepared.buildRoot, ownedCapturePaths(feature));
    } else {
      await captureEngineSources(metafile, prepared.buildRoot, ownedCapturePaths(feature));
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
    await prepared.cleanup();
  }
}

const { catalog } = await readCatalogFamily(repoRoot);
const featureIds = new Set(selectedFeatures.map((feature) => feature.id));
const nonDownloadableCoreFeatures = new Set(["about-me-keeper"]);
catalog.packages = catalog.packages.filter(
  (entry) => !featureIds.has(entry.manifest.id) && !nonDownloadableCoreFeatures.has(entry.manifest.id),
);

for (const feature of selectedFeatures) {
  const version = feature.version ?? "1.0.0";
  const description = withPackageActivationGuidance(feature.id, feature.description);
  const sourceDir = join(packagesDir, feature.id);
  await mkdir(sourceDir, { recursive: true });
  const agentDefinition = {
    id: feature.id,
    name: feature.name,
    description: feature.agent?.description ?? feature.description,
    author: "Pasta Devs",
    phase: feature.agent?.phase ?? "pre_generation",
    enabledByDefault: false,
    category: feature.category ?? "misc",
    runtimeDisabled: feature.agent?.runtimeDisabled ?? true,
    ...(feature.agent?.defaultInjectAsSection === undefined
      ? {}
      : { defaultInjectAsSection: feature.agent.defaultInjectAsSection }),
    ...(feature.libraryHidden ? { libraryHidden: true } : {}),
    modeAllowlist: feature.modes,
    defaultTools: [],
    defaultSettings: feature.agent?.defaultSettings ?? {},
    defaultPromptTemplate: feature.agent?.defaultPromptTemplate ?? "",
    execution: feature.agent?.execution ?? "feature",
  };
  const agentsBuffer = Buffer.from(`${JSON.stringify([agentDefinition], null, 2)}\n`);
  const serverPath = join(sourceDir, "server.mjs");
  const serverSourceRoot =
    feature.id === "hierarchical-maps" ? hierarchicalMapsSourceRoot : (feature.packageSourceRoot ?? sourceRoot);
  const serverSource = resolve(serverSourceRoot, feature.serverImport || feature.engineImport);
  if (!reuseExistingRuntime && existsSync(serverSource)) {
    await bundleServer(feature, serverPath);
    const bundledServer = await readFile(serverPath, "utf8");
    await writeFile(serverPath, bundledServer.replace(/[\t ]+$/gmu, ""));
  } else if (!existsSync(serverPath)) {
    throw new Error(`Missing package-owned server source for ${feature.id}`);
  }
  const serverBuffer = await readFile(serverPath);
  const phoneServerPath = join(sourceDir, PHONE_SERVER_FILE);
  const phoneServerBuffer = existsSync(phoneServerPath) ? await readFile(phoneServerPath) : null;
  const hasClient = Boolean(
    feature.clientName ||
    feature.clientImport ||
    feature.id === "hierarchical-maps" ||
    feature.id === "conversation-calls",
  );
  const clientPath = hasClient ? join(sourceDir, "client.js") : null;
  if (clientPath && (!reuseExistingRuntime || rebuiltFeatureClients.has(feature.id))) {
    if (feature.clientName) await bundleGameClient(feature, clientPath);
    else await bundleSpecialClient(feature, clientPath);
  } else if (clientPath && !existsSync(clientPath)) {
    throw new Error(`Missing package-owned client source for ${feature.id}`);
  }
  const clientBuffer = clientPath ? await readFile(clientPath) : null;
  const assetPaths = feature.assetPaths ?? [];
  const assetPayloads = await Promise.all(
    assetPaths.map(async (assetPath) => {
      const assetFile = resolve(sourceDir, assetPath);
      if (assetFile !== sourceDir && !assetFile.startsWith(`${sourceDir}${sep}`)) {
        throw new Error(`Unsafe package asset path for ${feature.id}: ${assetPath}`);
      }
      return { path: assetPath, buffer: await readFile(assetFile) };
    }),
  );
  await writeFile(join(sourceDir, "agents.json"), agentsBuffer);
  const boundary =
    feature.id === "hierarchical-maps"
      ? hierarchicalMapsBoundary
      : feature.id === "long-term-memory"
        ? longTermMemoryBoundary
        : feature.id === "memory-nag"
          ? memoryNagBoundary
          : feature.id === "saucelings"
            ? saucelingsBoundary
            : null;
  const serverManifest = {
    schemaVersion: boundary || feature.capabilityApi ? 2 : 1,
    ...(boundary
      ? {
          capabilityApi: boundary.capabilityApi,
          builtAgainst: boundary.builtAgainst,
        }
      : {}),
    ...(feature.capabilityApi && !boundary
      ? { capabilityApi: feature.capabilityApi, builtAgainst: feature.builtAgainst }
      : {}),
    id: feature.id,
    name: feature.name,
    version,
    description,
    ...(feature.localizations ? { localizations: feature.localizations } : {}),
    engine: {
      min: feature.minEngineVersion ?? MIN_ENGINE_VERSION,
      maxExclusive: feature.maxEngineExclusive ?? MAX_ENGINE_EXCLUSIVE,
    },
    kind: feature.kind,
    entrypoints: {
      agents: "agents.json",
      server: "server.mjs",
      ...(clientBuffer ? { client: "client.js" } : {}),
    },
    ...(feature.clientName
      ? {
          contributions: {
            slots: ["conversation-surface"],
            conversationGame: {
              command: feature.command,
              aliases: feature.aliases,
              playerLabel: feature.playerLabel,
            },
          },
        }
      : feature.contributions
        ? {
            contributions: feature.contributions,
          }
        : feature.id === "hierarchical-maps"
          ? {
              contributions: {
                agentDetail: { agentIds: ["hierarchical-maps"] },
                slots: ["chat-settings", "spatial-workspace", "chat-runtime", "game-world-map"],
              },
            }
          : feature.id === "conversation-calls"
            ? {
                contributions: {
                  slots: ["conversation-toolbar", "conversation-surface", "chat-settings"],
                },
              }
            : {}),
    files: [
      {
        path: "agents.json",
        sha256: sha256(agentsBuffer),
        bytes: agentsBuffer.byteLength,
      },
      {
        path: "server.mjs",
        sha256: sha256(serverBuffer),
        bytes: serverBuffer.byteLength,
      },
      ...(clientBuffer
        ? [
            {
              path: "client.js",
              sha256: sha256(clientBuffer),
              bytes: clientBuffer.byteLength,
            },
          ]
        : []),
      ...assetPayloads.map((asset) => ({
        path: asset.path,
        sha256: sha256(asset.buffer),
        bytes: asset.buffer.byteLength,
      })),
    ],
    permissions: featurePermissions(feature),
    ...(feature.legacyDataFolders ? { legacyDataFolders: feature.legacyDataFolders } : {}),
    restartRequired: true,
  };
  const manifest = withPhoneServer(serverManifest, phoneServerBuffer);
  assertPhoneServer(manifest);
  await writeFile(join(sourceDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeEnglishPackageLocale(sourceDir, manifest, [agentDefinition]);

  const temporary = await mkdtemp(join(tmpdir(), `marinara-feature-${feature.id}-`));
  try {
    await writeFile(join(temporary, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(join(temporary, "agents.json"), agentsBuffer);
    await writeFile(join(temporary, "server.mjs"), serverBuffer);
    if (phoneServerBuffer) await writeFile(join(temporary, PHONE_SERVER_FILE), phoneServerBuffer);
    if (clientBuffer) await writeFile(join(temporary, "client.js"), clientBuffer);
    for (const asset of assetPayloads) {
      const destination = resolve(temporary, asset.path);
      if (destination !== temporary && !destination.startsWith(`${temporary}${sep}`)) {
        throw new Error(`Unsafe package asset path for ${feature.id}: ${asset.path}`);
      }
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, asset.buffer);
    }
    const artifactFiles = [
      "manifest.json",
      "agents.json",
      "server.mjs",
      ...(phoneServerBuffer ? [PHONE_SERVER_FILE] : []),
      ...(clientBuffer ? ["client.js"] : []),
      ...assetPayloads.map((asset) => asset.path),
    ];
    const artifactName = `${feature.id}-${version}.zip`;
    const artifactPath = join(artifactsDir, artifactName);
    await rm(artifactPath, { force: true });
    // Deterministic store-only zip (same module the Pixelforge build uses):
    // byte-stable across machines and requires no system `zip` binary, so the
    // feature build runs on Windows dev machines too.
    const artifact = createDeterministicZip(
      await Promise.all(
        artifactFiles.map(async (artifactFile) => ({
          name: artifactFile,
          data: await readFile(join(temporary, artifactFile)),
        })),
      ),
    );
    await writeFile(artifactPath, artifact);
    catalog.packages.push({
      manifest,
      category: feature.category ?? "misc",
      iconUrl: catalogArtworkUrl(feature.id),
      artifact: {
        url: `https://raw.githubusercontent.com/Pasta-Devs/Marinara-Agents/main/artifacts/${basename(artifactPath)}`,
        sha256: sha256(artifact),
        bytes: artifact.byteLength,
      },
      documentationUrl:
        feature.id === "hierarchical-maps"
          ? "https://github.com/Pasta-Devs/Marinara-Engine/blob/main/docs/agents/hierarchical-maps.md"
          : feature.id === "noodle"
            ? "https://github.com/Pasta-Devs/Marinara-Agents/blob/main/packages/noodle/README.md"
            : feature.id === "slurp2" || feature.id === "story-writer" || feature.id === "otome-forge"
              ? `https://github.com/Pasta-Devs/Marinara-Agents/blob/main/packages/${feature.id}/README.md`
              : `https://github.com/Pasta-Devs/Marinara-Agents#${feature.id}`,
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

catalog.packages.sort((left, right) => left.manifest.name.localeCompare(right.manifest.name));
// generatedAt is resolved centrally in writeCatalogFamily (preserved by
// default; refreshed only when MARINARA_CATALOG_STAMP_GENERATED_AT=1).
await writeCatalogFamily(repoRoot, catalog);
