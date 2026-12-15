import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertPackagePrivateImportBoundary,
  findPackagePrivateEngineImports,
  readPackageEngineBoundary,
} from "../scripts/package-engine-boundary.mjs";

let root = null;
let outside = null;
let packageTree = null;
try {
  root = await mkdtemp(join(tmpdir(), "marinara-boundary-"));
  outside = await mkdtemp(join(tmpdir(), "marinara-boundary-outside-"));
  await writeFile(
    join(root, "entry.ts"),
    [
      'import value = require("./outside");',
      'const dynamic = import("./outside");',
      'const common = require("./outside");',
      "const dynamicTemplate = import(`./dynamic-template`);",
      "const commonTemplate = require(`./common-template`);",
      "const ignoredDynamic = import(`./${name}`);",
      "const ignoredCommon = require(`./${name}`);",
    ].join("\n"),
  );
  await symlink(join(outside, "outside.ts"), join(root, "outside.ts"));
  await symlink(join(outside, "dynamic-template.ts"), join(root, "dynamic-template.ts"));
  await symlink(join(outside, "common-template.ts"), join(root, "common-template.ts"));
  assert.deepEqual(await findPackagePrivateEngineImports(root), [
    { source: "entry.ts", specifier: "./common-template" },
    { source: "entry.ts", specifier: "./dynamic-template" },
    { source: "entry.ts", specifier: "./outside" },
  ]);
  const boundaryPath = join(root, "boundary.json");
  await writeFile(
    boundaryPath,
    JSON.stringify({
      schemaVersion: 1,
      capabilityApi: { major: 1, minor: 3 },
      builtAgainst: {
        engineVersion: "2.3.3",
        engineCommit: "0".repeat(40),
      },
      privateEngineImports: [
        { source: "entry.ts", specifier: "./common-template" },
        { source: "entry.ts", specifier: "./dynamic-template" },
        { source: "entry.ts", specifier: "./outside" },
      ],
    }),
  );
  await assertPackagePrivateImportBoundary({
    sourceRoot: root,
    boundaryPath,
    displayName: "Fixture",
    capabilityApi: { major: 1, minor: 3 },
  });
  // World Maps records no private import at all, even one its source still has.
  await assert.rejects(
    assertPackagePrivateImportBoundary({
      sourceRoot: root,
      boundaryPath,
      displayName: "Fixture",
      capabilityApi: { major: 1, minor: 3 },
      requireEmptyInventory: true,
    }),
    /Fixture must not record private Engine imports/u,
  );
  await assert.rejects(
    readPackageEngineBoundary({
      boundaryPath,
      displayName: "Fixture",
      capabilityApi: { major: 1, minor: 377 },
    }),
    /must target capability API 1\.377/u,
  );
  await writeFile(
    join(root, "boundary.json"),
    JSON.stringify({
      schemaVersion: 1,
      capabilityApi: { major: 1, minor: 3 },
      builtAgainst: {
        engineVersion: "2.3.3",
        engineCommit: "0".repeat(40),
      },
      privateEngineImports: [{ source: "removed.ts", specifier: "./gone" }],
    }),
  );
  await assert.rejects(
    assertPackagePrivateImportBoundary({
      sourceRoot: root,
      boundaryPath,
      displayName: "Fixture",
      capabilityApi: { major: 1, minor: 3 },
    }),
    /Inventory diff:[\s\S]*added entry\.ts: \.\/outside[\s\S]*removed removed\.ts: \.\/gone/u,
  );
  await assert.rejects(
    readPackageEngineBoundary({
      boundaryPath: join(root, "missing-boundary.json"),
      displayName: "Fixture",
    }),
    /must declare its capability API/u,
  );

  // The build stacks the host client overlay and the package tree into one root, so a package file reaches the
  // overlay's public adapters (the API client and the UI controls) by a path into its own tree. Those are the host
  // contract. The overlay's stores, hooks and bridge, the Engine's files, a look-alike path elsewhere, and a package
  // file at an adapter path that links outside the package stay private.
  packageTree = await mkdtemp(join(tmpdir(), "marinara-boundary-tree-"));
  const feature = join(packageTree, "packages/client/src/features/maps");
  await mkdir(feature, { recursive: true });
  await mkdir(join(packageTree, "packages/client/src/components/ui"), { recursive: true });
  await writeFile(join(outside, "Popover.tsx"), "export const Popover = null;\n");
  await symlink(join(outside, "Popover.tsx"), join(packageTree, "packages/client/src/components/ui/Popover.tsx"));
  await writeFile(
    join(feature, "entry.tsx"),
    [
      'import { Select } from "../../components/ui/Select";',
      'import { Modal } from "../../components/ui/Modal.tsx";',
      'import { api } from "../../lib/api-client";',
      'import { Popover } from "../../components/ui/Popover";',
      'import { useUIStore } from "../../stores/ui.store";',
      'import { useCharacters } from "../../hooks/use-characters";',
      'import { marinaraHost } from "../../lib/marinara-host-bridge";',
      'import { cn } from "../../lib/utils";',
      'import { Vendored } from "../../../../../vendor/components/ui/Select";',
      'import { LookAlike } from "../../../../../../look-alike/packages/client/src/components/ui/Select.tsx";',
    ].join("\n"),
  );
  assert.deepEqual(
    await findPackagePrivateEngineImports(packageTree),
    [
      "../../../../../../look-alike/packages/client/src/components/ui/Select.tsx",
      "../../../../../vendor/components/ui/Select",
      "../../components/ui/Popover",
      "../../hooks/use-characters",
      "../../lib/marinara-host-bridge",
      "../../lib/utils",
      "../../stores/ui.store",
    ].map((specifier) => ({ source: "packages/client/src/features/maps/entry.tsx", specifier })),
  );
  process.stdout.write(
    "Package boundary regression: symlink, ESM, CommonJS, import assignment and host adapter checks ok\n",
  );
} finally {
  if (root) await rm(root, { recursive: true, force: true });
  if (outside) await rm(outside, { recursive: true, force: true });
  if (packageTree) await rm(packageTree, { recursive: true, force: true });
}
