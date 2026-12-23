// The server bundle gates in scripts/server-host-gates.mjs, on fixture metafiles (Pasta-Devs/Marinara-Agents#1487):
// an overlay file passes only while it is the overlay's own copy, a vendored Tier A module or a bundled host library
// fails, and the Tier B list is a ratchet that needs a written reason per module. Then the phone server files of
// scripts/phone-server.mjs (#3085): no package loses its file, or keeps a place on the list of those without one, unseen.
// Run: node scripts/tests/server-host-gates.regression.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertPhoneServer,
  assertPhoneServers,
  buildPhoneServer,
  PACKAGES_WITHOUT_PHONE_SERVER,
  PHONE_SERVER_API,
  withPhoneServer,
} from "../phone-server.mjs";
import { classifyServerMetafile, serverHostGateFailures } from "../server-host-gates.mjs";

const scratch = await realpath(await mkdtemp(join(tmpdir(), "server-host-gates-")));
try {
  const buildRoot = join(scratch, "build");
  const overlayRoot = join(scratch, "overlay");
  const packageRoot = join(scratch, "package");
  const write = async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  };
  const server = "packages/server/src";
  await write(join(overlayRoot, server, "lib/logger.ts"), "export const logger = hostLogger;\n");
  await write(join(buildRoot, server, "lib/logger.ts"), "export const logger = hostLogger;\n");
  await write(join(overlayRoot, server, "services/llm/provider-registry.ts"), "overlay\n");
  await write(join(buildRoot, server, "services/llm/provider-registry.ts"), "vendored copy\n");
  await write(join(buildRoot, server, "services/sidecar/sidecar-model.service.ts"), "vendored\n");
  await write(join(buildRoot, server, "services/storage/chats.storage.ts"), "reads\n");
  await write(join(buildRoot, server, "services/storage/noodle.storage.ts"), "package-owned\n");
  await write(join(packageRoot, server, "services/storage/noodle.storage.ts"), "package-owned\n");
  await write(join(buildRoot, server, "db/schema/chats.ts"), "table\n");
  await write(join(buildRoot, "node_modules/.pnpm/zod@3.25.76/node_modules/zod/index.js"), "zod\n");
  await write(join(buildRoot, "node_modules/lucide-react/index.js"), "icons\n");

  const input = (path) => join(buildRoot, path);
  const metafile = {
    inputs: {
      [input(`${server}/lib/logger.ts`)]: { imports: [{ path: "pino", external: true }] },
      [input(`${server}/services/llm/provider-registry.ts`)]: { imports: [] },
      [input(`${server}/services/sidecar/sidecar-model.service.ts`)]: { imports: [] },
      [input(`${server}/services/storage/chats.storage.ts`)]: { imports: [{ path: "zod", external: true }] },
      [input(`${server}/services/storage/noodle.storage.ts`)]: { imports: [] },
      [input(`${server}/db/schema/chats.ts`)]: { imports: [] },
      [input("node_modules/.pnpm/zod@3.25.76/node_modules/zod/index.js")]: { imports: [] },
      [input("node_modules/lucide-react/index.js")]: { imports: [] },
    },
  };
  const classified = classifyServerMetafile({
    metafile,
    cwd: scratch,
    buildRoot,
    overlayRoot,
    packageSourceRoot: packageRoot,
  });
  assert.deepEqual(classified.overlay, [`${server}/lib/logger.ts`], "the overlay's own copy passes");
  assert.deepEqual(
    classified.tierA,
    [`${server}/services/llm/provider-registry.ts`, `${server}/services/sidecar/sidecar-model.service.ts`],
    "a vendored copy, or an overlay path whose content drifted, is Tier A",
  );
  assert.deepEqual(classified.tierB, [`${server}/db/schema/chats.ts`, `${server}/services/storage/chats.storage.ts`]);
  assert.deepEqual(classified.libraries, ["lucide-react", "zod"]);
  assert.deepEqual(classified.bareImports, ["pino", "zod"]);

  const baseline = {
    reasons: {
      [`${server}/db/schema/chats.ts`]: "stateless: verified",
      [`${server}/services/storage/chats.storage.ts`]: "",
    },
    packages: { noodle: [`${server}/db/schema/chats.ts`, `${server}/services/storage/chats.storage.ts`] },
  };
  const failures = serverHostGateFailures("noodle", classified, baseline);
  assert.equal(failures.length, 5, failures.join("\n"));
  assert.ok(failures.some((failure) => failure.includes("bundles the Engine's packages/server/src/services/sidecar/")));
  assert.ok(failures.some((failure) => failure.includes("bundles zod")));
  assert.ok(failures.some((failure) => failure.includes("imports pino")));
  assert.ok(
    failures.some((failure) =>
      failure.includes("chats.storage.ts in scripts/server-engine-modules-baseline.json needs a written reason"),
    ),
  );
  assert.ok(!failures.some((failure) => failure.includes("lucide-react")), "lucide-react may stay bundled");

  // The ratchet: a module not listed fails, and so does a listed one that is no longer bundled.
  const ratchet = serverHostGateFailures(
    "noodle",
    {
      ...classified,
      tierA: [],
      libraries: [],
      bareImports: [],
      tierB: [`${server}/db/schema/chats.ts`, `${server}/utils/data-dir.ts`],
    },
    {
      reasons: { [`${server}/db/schema/chats.ts`]: "ok", [`${server}/services/storage/chats.storage.ts`]: "ok" },
      packages: baseline.packages,
    },
  );
  assert.deepEqual(
    ratchet.map((failure) => failure.split(":")[1].trim().split(" ").slice(0, 3).join(" ")),
    ["bundles the Engine's", "packages/server/src/services/storage/chats.storage.ts is no"],
  );

  // A package outside Calls, Noodle and Slurp has no Tier B list, but the Tier A and library gates apply to it.
  const game = serverHostGateFailures(
    "chess",
    { ...classified, tierA: [], bareImports: ["pino"] },
    { reasons: {}, packages: {} },
  );
  assert.deepEqual(game, ["chess: bundles zod; it must come from the Engine (or not be imported at all)"]);

  // A package-owned file at a Tier A path is still a copy of the Engine's service: the package exemption never hides
  // it. A package-owned storage module stays exempt from Tier B.
  await write(join(buildRoot, server, "services/llm/local-sidecar.ts"), "package copy\n");
  await write(join(packageRoot, server, "services/llm/local-sidecar.ts"), "package copy\n");
  const packageCopy = classifyServerMetafile({
    metafile: {
      inputs: {
        [input(`${server}/services/llm/local-sidecar.ts`)]: { imports: [] },
        [input(`${server}/services/storage/noodle.storage.ts`)]: { imports: [] },
      },
    },
    cwd: scratch,
    buildRoot,
    overlayRoot,
    packageSourceRoot: packageRoot,
  });
  assert.deepEqual(packageCopy.tierA, [`${server}/services/llm/local-sidecar.ts`]);
  assert.deepEqual(packageCopy.tierB, []);

  // The phone server file, with a stand-in for the Engine's tool: this check has no Engine checkout.
  const listed = "noodle";
  assert.ok(PACKAGES_WITHOUT_PHONE_SERVER.has(listed));
  const finding = "sharp (imported by pictures.ts): a phone never loads this package";
  const works = async () => ({ text: "phone();  \n" });
  const fails = async () => {
    throw Object.assign(new Error(`A phone cannot run server.mjs:\n${finding}`), { problems: [finding] });
  };
  const phoneFile = join(scratch, "phone-server.js");
  const build = (packageId, tool) => buildPhoneServer({ tool, packageId, packageRoot: scratch, entry: "server.mjs" });
  assert.equal(String(await build("chess", works)), "phone();\n", "no trailing whitespace, as in server.mjs");
  assert.equal(await readFile(phoneFile, "utf8"), "phone();\n");
  await assert.rejects(build("chess", fails), (error) => {
    assert.match(error.message, /^chess would lose its phone server file/u);
    return error.message.includes(finding);
  });
  await assert.rejects(build(listed, works), /^Error: noodle is listed as unable to run on a phone .* now builds/u);
  assert.equal(await build(listed, fails), null);
  assert.ok(!existsSync(phoneFile), "a listed package keeps no file from an earlier build");
  await assert.rejects(
    build(listed, async () => {
      throw new Error("esbuild is not installed");
    }),
    /esbuild is not installed/u,
    "only the tool's findings excuse a listed package",
  );

  // What the manifest says of it.
  const manifest = (id, capabilityApi) => ({
    schemaVersion: 2,
    id,
    capabilityApi,
    builtAgainst: { engineVersion: "2.5.0", engineCommit: "own" },
    entrypoints: { agents: "agents.json", server: "server.mjs", client: "client.js" },
    files: ["agents.json", "server.mjs", "client.js"].map((path) => ({ path })),
  });
  const shipped = withPhoneServer(manifest("chess", { major: 1, minor: 341 }), Buffer.from("phone();\n"));
  assert.deepEqual(Object.keys(shipped.entrypoints), ["agents", "server", "phoneServer", "client"]);
  assert.deepEqual(shipped.files[2], {
    path: "phone-server.js",
    sha256: "2f11b098e135fd1a59089d7d81f99f1a4e1533614b8aa41b51d84cab0cb79d87",
    bytes: 9,
  });
  assert.deepEqual([shipped.capabilityApi, shipped.builtAgainst], Object.values(PHONE_SERVER_API));
  const newer = withPhoneServer(manifest("chess", { major: 1, minor: 900 }), Buffer.from("phone();\n"));
  assert.equal(newer.capabilityApi.minor, 900, "a package's own newer API stays");
  assert.equal(newer.builtAgainst.engineCommit, "own");
  const without = manifest(listed, { major: 1, minor: 867 });
  assert.deepEqual(withPhoneServer(without, null), without);
  assertPhoneServer(shipped);
  assertPhoneServer(without);
  assert.throws(
    () => assertPhoneServer({ ...without, id: "chess" }),
    /chess has server code and no phone server file/u,
  );
  assert.throws(() => assertPhoneServer({ ...shipped, id: listed }), /noodle ships a phone server file and is listed/u);
  assert.throws(
    () => assertPhoneServer({ ...shipped, capabilityApi: { major: 1, minor: 876 } }),
    /Capability API 1\.877 or newer/u,
  );
  assert.throws(() => assertPhoneServers([shipped]), /lists no package: .*noodle/u);

  // An Engine checkout without the tool stops every builder of a server.mjs before it writes.
  const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  const builders = {
    chess: ["build-feature-packages.mjs", "chess"],
    "gacha-forge": ["build-gacha-forge-package.mjs"],
    "modern-life-sim": ["build-modern-life-sim-package.mjs"],
    quartermaster: ["build-quartermaster-package.mjs"],
    "relationship-tracker": ["build-relationship-tracker-package.mjs"],
  };
  const outputs = Object.keys(builders).flatMap((id) =>
    ["manifest.json", "client.js", "server.mjs"].map((file) => join(repoRoot, "packages", id, file)),
  );
  const written = () => Promise.all(outputs.map(async (path) => (await stat(path)).mtimeMs));
  const before = await written();
  for (const [builder, ...ids] of Object.values(builders)) {
    const run = spawnSync(process.execPath, [join(repoRoot, "scripts", builder), ...ids], {
      env: { ...process.env, MARINARA_ENGINE_ROOT: scratch },
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0, builder);
    assert.ok(run.stderr.includes(`The Engine checkout at ${scratch} has no scripts/`), run.stderr);
    assert.match(run.stderr, /staging from 2026-12-23 or newer \(Capability API 1\.877\)/u);
  }
  assert.deepEqual(await written(), before);

  console.log("server host gates regression passed");
} finally {
  await rm(scratch, { recursive: true, force: true });
}
