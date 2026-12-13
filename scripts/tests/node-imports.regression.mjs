// scripts/check-node-imports.mjs: no Node built-in in code that ends up in a package's client.js, and in a package
// server file only the built-ins scripts/server-node-imports.txt lists for it.
// Run: node scripts/tests/node-imports.regression.mjs
import assert from "node:assert/strict";
import { checkNodeImports, nodeImports, readSourceFiles } from "../check-node-imports.mjs";

// Every way of importing a Node built-in is found, spelled with the node: prefix, once per file.
for (const [text, expected] of [
  ['import fs from "node:fs";', ["node:fs"]],
  ["import type { Stats } from 'fs';", ["node:fs"]],
  ['import {\n  readFile, // kept\n  writeFile,\n} from "node:fs/promises";', ["node:fs/promises"]],
  ['import { readFile /* file access */ } from "fs";\nimport { stat } from "node:fs";', ["node:fs"]],
  ["const quote = /'/; const fs = require('fs');", ["node:fs"]],
  ['import os = require("os");\nconst zlib = require(`zlib`);', ["node:os", "node:zlib"]],
  ['import * as os from "node:os";\nexport { sep } from "path";', ["node:os", "node:path"]],
  ['import "node:process";', ["node:process"]],
  ['  const { rm } = await import("fs/promises");', ["node:fs/promises"]],
  ['let child: typeof import("node:child_process");', ["node:child_process"]],
  ['export * from "node:test";', ["node:test"]],
]) {
  assert.deepEqual(nodeImports(text), expected, text);
}

// Packages, relative files and text that only mentions an import are not Node imports.
for (const text of [
  'import { z } from "zod";\nimport { join } from "./path.js";\nexport * from "../fs/index.js";',
  'const { default: sharp } = await import("sharp");\nconst kind = "path" in entry ? "fs" : "url";',
  '// The reply is read from "stream" and saved under "path".\nconst hint = `import fs from "fs"`;',
  '// require("node:fs") was here once.\n/* await import("fs") */\nexport const kept = 1;',
  "const hint = 'require(\"zlib\")';\nconst other = \"import('node:os')\";",
  'const pattern = /require("node:fs")/u;',
]) {
  assert.deepEqual(nodeImports(text), [], text);
}
const jsx = 'export const Hint = () => <p>require("node:fs")</p>;';
assert.deepEqual(nodeImports(jsx, "packages/demo/src/engine/packages/client/src/Hint.tsx"), [], jsx);

const usesFs = 'import { readFile } from "node:fs/promises";\n';
const usesFsAndPath = `${usesFs}import { join } from "node:path";\n`;
const server = "packages/demo/src/engine/packages/server/src/services/demo/store.ts";
const listed = [`${server} node:fs/promises`];
assert.deepEqual(checkNodeImports([{ path: server, text: usesFs }], listed), []);

// Code that ends up in client.js, or in both bundles, may import none, listed or not.
for (const path of [
  "packages/demo/src/engine/packages/client/src/lib/thing.ts",
  "packages/demo/src/engine/packages/shared/src/thing.ts",
  "packages/beholder/src/40-ui.js",
  "packages/gacha-forge/src/audio-client.mjs",
  "packages/gacha-forge/src/formation-combat-shared.mjs",
  "packages/relationship-tracker/src/client.js.template",
  "sources/engine/packages/client/src/lib/thing.ts",
  "sources/forge-kit/voice-picking.mjs",
  "sources/host-client-overlay/packages/client/src/lib/thing.ts",
]) {
  const problems = checkNodeImports([{ path, text: usesFs }], []);
  assert.equal(problems.length, 1, path);
  assert.ok(problems[0].startsWith(`${path}: imports node:fs/promises. This file ends up in`), problems[0]);
  const listedClient = checkNodeImports([{ path, text: usesFs }], [`${path} node:fs/promises`]);
  assert.match(listedClient.join("\n"), /is gone, is not a server file, or no longer imports a Node built-in/u, path);
}

// Server files include ESLint's, the vendored Engine copy's and the hand-written ones. A new one must be listed.
for (const path of [
  server,
  "packages/gacha-forge/src/animation-server.mjs",
  "packages/quartermaster/server.mjs",
  "packages/relationship-tracker/state.mjs",
  "sources/engine/packages/server/src/utils/thing.ts",
  "sources/forge-kit/story-memory.mjs",
  "sources/host-runtime-overlay/packages/server/src/lib/thing.ts",
]) {
  assert.deepEqual(checkNodeImports([{ path, text: usesFs }], [`${path} node:fs/promises`]), [], path);
  const [unlisted, ...rest] = checkNodeImports([{ path, text: usesFs }], []);
  assert.deepEqual(rest, [], path);
  assert.ok(unlisted.includes("is not in scripts/server-node-imports.txt"), unlisted);
  assert.ok(unlisted.includes(`add the line "${path} node:fs/promises" to the list`), unlisted);
  assert.ok(unlisted.includes("the native app may run package code without Node"), unlisted);
}

// A listed file may not take another built-in.
const [added, ...more] = checkNodeImports([{ path: server, text: usesFsAndPath }], listed);
assert.deepEqual(more, []);
assert.ok(added.startsWith(`${server}: imports node:path, which scripts/server-node-imports.txt does not list`), added);

// The list stays true: a built-in the file stopped importing, and a file that is gone or imports none, leave it.
const [dropped, ...extra] = checkNodeImports(
  [{ path: server, text: usesFs }],
  [`${server} node:fs/promises node:path`],
);
assert.deepEqual(extra, []);
assert.equal(
  dropped,
  `scripts/server-node-imports.txt: "${server}" no longer imports node:path; remove it from its line.`,
);
for (const files of [[{ path: server, text: 'import { z } from "zod";\n' }], []]) {
  const problems = checkNodeImports(files, listed);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /store\.ts" is gone, is not a server file, or no longer imports a Node built-in/u);
}

// One line per file, sorted by path, with sorted built-ins.
const other = "packages/demo/src/engine/packages/server/src/services/demo/other.ts";
const both = [
  { path: other, text: usesFsAndPath },
  { path: server, text: usesFsAndPath },
];
const tidy = [`${other} node:fs/promises node:path`, `${server} node:fs/promises node:path`];
assert.deepEqual(checkNodeImports(both, tidy), []);
for (const untidy of [
  tidy.toReversed(),
  [tidy[0], tidy[1], tidy[1]],
  [`${other} node:path node:fs/promises`, tidy[1]],
  [`${other}  node:fs/promises node:path`, tidy[1]],
]) {
  assert.deepEqual(checkNodeImports(both, untidy), [
    "scripts/server-node-imports.txt: keep one line per file, sorted by path, with its built-ins sorted after a space.",
  ]);
}

// The check reads package and sources/ code, and the hand-written servers, but not scripts, tests or built bundles.
const paths = readSourceFiles().map((file) => file.path);
for (const path of [
  "packages/quartermaster/server.mjs",
  "packages/relationship-tracker/server.mjs",
  "packages/relationship-tracker/src/client.js.template",
  "sources/package-shared.ts",
]) {
  assert.ok(paths.includes(path), path);
}
for (const path of paths) {
  assert.match(path, /^(?:sources\/|packages\/[^/]+\/(?:src\/|[^/]+\.mjs$))/u, path);
  assert.ok(!/^packages\/(?!quartermaster\/|relationship-tracker\/)[^/]+\/server\.mjs$/u.test(path), path);
}

console.log("node-imports regression passed");
