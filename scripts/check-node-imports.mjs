#!/usr/bin/env node
// Keeps Node's built-in modules where they are known (#2740): Marinara Engine is to become a native app, where package
// code may run without Node. Code that ends up in a package's client.js, or in both of its bundles, may import none. A
// package server file may import only the built-ins scripts/server-node-imports.txt lists for it, and a file that stops
// importing one leaves the list, so the list names what the native app has to replace and only shrinks.
// Checked: package sources and the sources/ folders the builders bundle. Scripts, tests and package build files run on
// CI's Node, and the generated bundles are built from the files checked here.
// ponytail: covers import and export statements, import() and require(). Node globals (process, Buffer), createRequire
// and the prebuilt Gacha Forge and Modern Life Sim bundle bodies (no source here) are not covered. Upgrade path: also
// read the imports in each server build's esbuild metafile, next to scripts/server-host-gates.mjs.
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { serverFiles } from "../eslint.config.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIST_FILE = "scripts/server-node-imports.txt";
// Hand-written server modules the builders ship as they are.
const HAND_WRITTEN_SERVERS = ["packages/quartermaster/server.mjs", "packages/relationship-tracker/*.mjs"];
// Where package server code runs in the Engine's Node process: ESLint's server files, the vendored Engine copy (which
// ESLint skips) and the hand-written modules. Every other file checked here ends up in client.js or in both bundles.
const SERVER = [...serverFiles, "sources/engine/packages/server/**", ...HAND_WRITTEN_SERVERS];
const SOURCE = /\.(?:[cm]?[jt]sx?|js\.template)$/u;

/**
 * The Node built-ins the source file `text` imports, each with the node: prefix ("fs" and "node:fs" are one module).
 * `path` tells TypeScript how to parse it (.tsx and .jsx read JSX). Imports are read from the syntax tree, type-only ones
 * included: a comment, string, regular expression or JSX text that mentions an import is not one, and none hides one.
 */
export function nodeImports(text, path = "source.ts") {
  const specifiers = [];
  const add = (node) => {
    if (node && ts.isStringLiteralLike(node)) specifiers.push(node.text);
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
      add(node.moduleReference.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    )
      add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest));
  const builtins = specifiers
    .filter((specifier) => specifier.startsWith("node:") || isBuiltin(specifier))
    .map((specifier) => (specifier.startsWith("node:") ? specifier : `node:${specifier}`));
  return [...new Set(builtins)].sort();
}

const isServer = (path) => SERVER.some((pattern) => posix.matchesGlob(path, pattern));

/**
 * The problems with a set of source files. `files` holds `{ path, text }` with repository-relative `/` paths; `listed`
 * is the lines of scripts/server-node-imports.txt, each a path and the built-ins it may import. Returns readable
 * messages; none means every Node import is known.
 */
export function checkNodeImports(files, listed) {
  const problems = [];
  const known = new Map();
  for (const line of listed) {
    const [path, ...builtins] = line.trim().split(/\s+/u);
    known.set(path, builtins);
  }
  const importing = new Set();
  for (const { path, text } of files) {
    const imports = nodeImports(text, path);
    if (imports.length === 0) continue;
    if (!isServer(path)) {
      problems.push(
        `${path}: imports ${imports.join(", ")}. This file ends up in a package's client.js, or in both of its ` +
          `bundles, and runs in the browser, where Node does not exist. Use a web-standard API, or move the Node ` +
          `part into a server file.`,
      );
      continue;
    }
    importing.add(path);
    const allowed = known.get(path);
    if (!allowed) {
      problems.push(
        `${path}: imports ${imports.join(", ")} but is not in ${LIST_FILE}. The list names every package server ` +
          `file that needs Node and is meant to shrink, because the native app may run package code without Node. ` +
          `Use a web-standard API (globalThis.crypto, TextEncoder, fetch) or a helper in a listed file. If this file ` +
          `has to use Node itself, add the line "${[path, ...imports].join(" ")}" to the list and give the reason ` +
          `in the pull request.`,
      );
      continue;
    }
    const added = imports.filter((builtin) => !allowed.includes(builtin));
    if (added.length > 0) {
      problems.push(
        `${path}: imports ${added.join(", ")}, which ${LIST_FILE} does not list for it. The list is meant to ` +
          `shrink, because the native app may run package code without Node. Use a web-standard API, or add ` +
          `${added.join(" ")} to the file's line and give the reason in the pull request.`,
      );
    }
    const dropped = allowed.filter((builtin) => !imports.includes(builtin));
    if (dropped.length > 0) {
      problems.push(`${LIST_FILE}: "${path}" no longer imports ${dropped.join(", ")}; remove it from its line.`);
    }
  }
  for (const path of known.keys()) {
    if (!importing.has(path)) {
      problems.push(
        `${LIST_FILE}: "${path}" is gone, is not a server file, or no longer imports a Node built-in; remove its line.`,
      );
    }
  }
  const tidy = [...known]
    .map(([path, builtins]) => [path, ...[...new Set(builtins)].sort()].join(" "))
    .sort((a, b) => (a < b ? -1 : 1));
  if (listed.join("\n") !== tidy.join("\n")) {
    problems.push(`${LIST_FILE}: keep one line per file, sorted by path, with its built-ins sorted after a space.`);
  }
  return problems;
}

/** The source files the check covers, with their text. */
export function readSourceFiles(root = repositoryRoot) {
  const folders = ["sources", ...readdirSync(join(root, "packages")).map((id) => `packages/${id}/src`)];
  const paths = folders
    .filter((folder) => existsSync(join(root, folder)))
    .flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && SOURCE.test(entry.name))
        .map((entry) => relative(root, join(entry.parentPath, entry.name))),
    );
  paths.push(...globSync(HAND_WRITTEN_SERVERS, { cwd: root }));
  return paths.map((path) => ({ path: path.split(sep).join("/"), text: readFileSync(join(root, path), "utf8") }));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const listed = readFileSync(join(repositoryRoot, LIST_FILE), "utf8").split(/\r?\n/u).filter(Boolean);
  const problems = checkNodeImports(readSourceFiles(), listed);
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`Node imports OK: ${listed.length} package server files import Node built-ins, client code none.`);
}
