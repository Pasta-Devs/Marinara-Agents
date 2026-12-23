// The phone server file (#3085): a second build of a package's server for the phone apps, which run the Engine in their
// web view, without Node, and keep a package that has only a server.mjs switched off. The Engine's own tool makes it, from
// the entry and with the options server.mjs gets. What a server can use on a phone is in the Engine's guide,
// docs/development/optional-agent-packages.md, "Capability API 1.877: a server file for phones".
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PHONE_SERVER_FILE = "phone-server.js";
export const PHONE_SERVER_TOOL = "scripts/build-package-phone-server.mjs";

/**
 * Every package with server code and no phone file, with what it waits for. A package whose phone build fails must be
 * listed here, and one that builds must not be: the build and validate-catalog.mjs hold both.
 */
export const PACKAGES_WITHOUT_PHONE_SERVER = new Map([
  ["conversation-calls", "needs sharp for pictures and node:vm for lorebook patterns, and a phone has neither"],
  ["noodle", "needs sharp for pictures, undici and node:dns for downloads, and node:vm for lorebook patterns"],
  ["slurp2", "needs sharp for pictures, undici and node:dns for downloads, and node:vm for lorebook patterns"],
]);

// ponytail: Engine 2.5.4 is the newest release and predates Capability API 1.877, so a version cannot tell an Engine
// with it from one without; the capabilityApi declaration is what makes an older Engine refuse a package with a phone
// file. Raise engine.min of those packages to the first Engine release that carries 1.877 once it exists.
/**
 * What a manifest that names a phone file declares. Built against the merge of Pasta-Devs/Marinara-Engine#11426, which
 * gave phones the Node calls and the Engine address these files use, on the same day #11418 added the API.
 */
export const PHONE_SERVER_API = Object.freeze({
  capabilityApi: Object.freeze({ major: 1, minor: 877 }),
  builtAgainst: Object.freeze({
    engineVersion: "2.5.4",
    engineCommit: "63f7652897f57867a85f2adf73eb2d3f4f7546f0",
  }),
});

const hasPhoneServerApi = ({ capabilityApi: api }) => {
  const { major, minor } = PHONE_SERVER_API.capabilityApi;
  return Boolean(api) && (api.major > major || (api.major === major && api.minor >= minor));
};

/** What a package with a phone file declares, from what its own code needs: that, or PHONE_SERVER_API when it is newer. */
export const phoneServerApi = ({ capabilityApi, builtAgainst }) =>
  hasPhoneServerApi({ capabilityApi }) ? { capabilityApi, builtAgainst } : PHONE_SERVER_API;

/**
 * The Engine's phone server tool, from the checkout the build uses. Every builder of a package with server code asks for
 * it before it writes anything: without the tool the package would lose its phone file, so the build stops instead.
 */
export async function loadPhoneServerTool(
  engineRoot = resolve(process.env.MARINARA_ENGINE_ROOT || join(repoRoot, "../Marinara-Engine")),
) {
  const tool = join(engineRoot, PHONE_SERVER_TOOL);
  if (!existsSync(tool)) {
    throw new Error(
      `The Engine checkout at ${engineRoot} has no ${PHONE_SERVER_TOOL}, which makes the packages' phone server files. ` +
        "Building a package with server code needs the Engine's staging from 2026-12-23 or newer (Capability API 1.877): " +
        "update that checkout, or set MARINARA_ENGINE_ROOT to one that has it.",
    );
  }
  return (await import(pathToFileURL(tool).href)).buildPackagePhoneServer;
}

/**
 * Builds the phone file of one package into its folder with `tool` and returns it, or null for a listed package.
 * `options` are the tool's: the server's entry, and what its own esbuild build gets. Throws when a package that is not
 * listed cannot run on a phone, with everything the tool found, and when a listed one can.
 */
export async function buildPhoneServer({ tool, packageId, packageRoot, ...options }) {
  const reason = PACKAGES_WITHOUT_PHONE_SERVER.get(packageId);
  const file = join(packageRoot, PHONE_SERVER_FILE);
  let text;
  try {
    ({ text } = await tool({ absWorkingDir: repoRoot, ...options }));
  } catch (error) {
    // Only what the tool found in the package is an answer. Anything else is a broken build, for a listed package too.
    if (!error.problems) throw error;
    if (reason) {
      await rm(file, { force: true });
      return null;
    }
    throw new Error(
      `${packageId} would lose its phone server file, because the Engine's tool cannot build it. Change its server, or ` +
        `list the package with its reason in PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs).\n${error.message}`,
      { cause: error },
    );
  }
  if (reason) {
    throw new Error(
      `${packageId} is listed as unable to run on a phone (${reason}), but its phone server file now builds. Take it off ` +
        "PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs) and raise its version, so that it ships the file.",
    );
  }
  // Trailing whitespace goes, as from server.mjs: CI's whitespace check refuses it.
  const buffer = Buffer.from(text.replace(/[\t ]+$/gmu, ""));
  await writeFile(file, buffer);
  return buffer;
}

/**
 * `manifest` with the phone file named beside its server and listed after it in `files`, and with the Capability API that
 * takes, unless the package declares a newer one of its own. With no `phoneServer` (a listed package) it names none.
 */
export function withPhoneServer(manifest, phoneServer) {
  const { server } = manifest.entrypoints;
  const entrypoints = Object.entries(manifest.entrypoints).filter(([name]) => name !== "phoneServer");
  const files = manifest.files.filter(({ path }) => path !== PHONE_SERVER_FILE);
  if (phoneServer) {
    entrypoints.splice(entrypoints.findIndex(([name]) => name === "server") + 1, 0, ["phoneServer", PHONE_SERVER_FILE]);
    files.splice(files.findIndex(({ path }) => path === server) + 1, 0, {
      path: PHONE_SERVER_FILE,
      sha256: createHash("sha256").update(phoneServer).digest("hex"),
      bytes: phoneServer.byteLength,
    });
  }
  return {
    ...manifest,
    ...(phoneServer ? phoneServerApi(manifest) : {}),
    entrypoints: Object.fromEntries(entrypoints),
    files,
  };
}

/** A manifest with server code names a phone file or its package is listed, never both and never neither. */
export function assertPhoneServer(manifest) {
  const { id, schemaVersion } = manifest;
  const { server, phoneServer } = manifest.entrypoints ?? {};
  const listed = PACKAGES_WITHOUT_PHONE_SERVER.has(id);
  if (server && !phoneServer && !listed) {
    throw new Error(
      `${id} has server code and no phone server file, and PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs) ` +
        "does not say why: rebuild the package",
    );
  }
  if (phoneServer && listed) {
    throw new Error(
      `${id} ships a phone server file and is listed in PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs)`,
    );
  }
  if (listed && !server) {
    throw new Error(`PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs) lists ${id}, which has no server code`);
  }
  if (phoneServer && !(server && schemaVersion === 2 && hasPhoneServerApi(manifest))) {
    throw new Error(`${id} names a phone server file, which takes a server and Capability API 1.877 or newer`);
  }
}

/** assertPhoneServer for every package of the repository, and every listed package is one of them. */
export function assertPhoneServers(manifests) {
  for (const manifest of manifests) assertPhoneServer(manifest);
  const ids = new Set(manifests.map(({ id }) => id));
  const gone = [...PACKAGES_WITHOUT_PHONE_SERVER.keys()].filter((id) => !ids.has(id));
  if (gone.length > 0) {
    throw new Error(`PACKAGES_WITHOUT_PHONE_SERVER (scripts/phone-server.mjs) lists no package: ${gone.join(", ")}`);
  }
}
