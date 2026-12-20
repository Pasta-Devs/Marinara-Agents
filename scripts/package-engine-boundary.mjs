import { existsSync, realpathSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { PUBLIC_HOST_CLIENT_PATHS } from "./client-host-gates.mjs";

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
// The feature build copies the host client overlay and then the package's tree into one build root, so a package file
// reaches an overlay adapter by a relative path into its own tree.
const publicHostClientPaths = new Set(PUBLIC_HOST_CLIENT_PATHS.map((path) => `packages/client/src/${path}`));

function isWithin(root, path) {
  const pathFromRoot = relative(root, path);
  return pathFromRoot === "" || (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== "..");
}

async function listSourceFiles(root) {
  const files = [];
  const realRoot = realpathSync(root);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = resolve(root, entry.name);
    let realPath;
    try {
      realPath = realpathSync(path);
    } catch {
      continue;
    }
    if (!isWithin(realRoot, realPath)) continue;
    if (entry.isDirectory()) files.push(...(await listSourceFiles(realPath)));
    else if (sourceExtensions.includes(extname(entry.name))) files.push(realPath);
  }
  return files;
}

/** The files a relative import may resolve to: the path itself, its other source extensions, or its index file. */
function importCandidates(target) {
  const candidates = new Set([target]);
  const extension = extname(target);
  if (extension) {
    const withoutExtension = target.slice(0, -extension.length);
    for (const candidateExtension of sourceExtensions) candidates.add(`${withoutExtension}${candidateExtension}`);
  } else {
    for (const candidateExtension of sourceExtensions) {
      candidates.add(`${target}${candidateExtension}`);
      candidates.add(resolve(target, `index${candidateExtension}`));
    }
  }
  return [...candidates];
}

function packageOwnedTargetExists(candidates, sourceRoot) {
  return candidates.some((candidate) => {
    if (!existsSync(candidate)) return false;
    try {
      return isWithin(sourceRoot, realpathSync(candidate));
    } catch {
      return false;
    }
  });
}

/** A public host client adapter the build takes from the overlay. A package file at that path is not one. */
function publicHostClientTarget(candidates, sourceRoot) {
  return (
    !candidates.some((candidate) => existsSync(candidate)) &&
    candidates.some((candidate) => publicHostClientPaths.has(relative(sourceRoot, candidate).split(sep).join("/")))
  );
}

function importSpecifiers(source) {
  const specifiers = new Set();
  const staticImport = /\b(?:import|export)\s+(?:type\s+)?(?:[^"'`;]*?\s+from\s*)?["']([^"']+)["']/gsu;
  const dynamicImport = /\bimport\s*\(\s*(?:["']([^"']+)["']|`((?:(?!\$\{)[^`])+)`)\s*\)/gu;
  const commonJs = /\brequire\s*\(\s*(?:["']([^"']+)["']|`((?:(?!\$\{)[^`])+)`)\s*\)/gu;
  const importAssignment = /\bimport\s+[^=;]+\s*=\s*require\s*\(\s*["']([^"']+)["']\s*\)/gu;
  for (const pattern of [staticImport, dynamicImport, commonJs, importAssignment]) {
    for (const match of source.matchAll(pattern)) specifiers.add(match[1] ?? match[2]);
  }
  return [...specifiers];
}

export async function findPackagePrivateEngineImports(packageSourceRoot) {
  // Source files are listed by their real paths, so the root is compared by its real path too.
  const sourceRoot = realpathSync(packageSourceRoot);
  const imports = [];
  for (const file of await listSourceFiles(sourceRoot)) {
    const source = await readFile(file, "utf8");
    for (const specifier of importSpecifiers(source)) {
      if (!specifier.startsWith(".")) continue;
      const target = resolve(dirname(file), specifier);
      const candidates = isWithin(sourceRoot, target) ? importCandidates(target) : [];
      if (packageOwnedTargetExists(candidates, sourceRoot) || publicHostClientTarget(candidates, sourceRoot)) continue;
      imports.push({
        source: relative(sourceRoot, file).split(sep).join("/"),
        specifier,
      });
    }
  }
  return imports.sort((left, right) =>
    `${left.source}\0${left.specifier}`.localeCompare(`${right.source}\0${right.specifier}`),
  );
}

export async function readPackageEngineBoundary({ boundaryPath, displayName, capabilityApi }) {
  if (!capabilityApi) throw new Error(`${displayName} must declare its capability API`);
  const boundary = JSON.parse(await readFile(boundaryPath, "utf8"));
  if (boundary.schemaVersion !== 1) throw new Error(`Unsupported ${displayName} boundary schema`);
  if (boundary.capabilityApi?.major !== capabilityApi.major || boundary.capabilityApi?.minor !== capabilityApi.minor) {
    throw new Error(`${displayName} must target capability API ${capabilityApi.major}.${capabilityApi.minor}`);
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(boundary.builtAgainst?.engineVersion ?? "")) {
    throw new Error(`${displayName} boundary is missing a valid Engine version`);
  }
  if (!/^[a-f0-9]{40}$/u.test(boundary.builtAgainst?.engineCommit ?? "")) {
    throw new Error(`${displayName} boundary is missing a full Engine commit`);
  }
  if (!Array.isArray(boundary.privateEngineImports)) {
    throw new Error(`${displayName} boundary is missing its private Engine import inventory`);
  }
  return boundary;
}

/** With `requireEmptyInventory`, the boundary file may not record a private import even when the source still has it. */
export async function assertPackagePrivateImportBoundary({
  sourceRoot,
  boundaryPath,
  displayName,
  capabilityApi,
  requireEmptyInventory = false,
}) {
  const [boundary, actual] = await Promise.all([
    readPackageEngineBoundary({ boundaryPath, displayName, capabilityApi }),
    findPackagePrivateEngineImports(sourceRoot),
  ]);
  const expected = boundary.privateEngineImports;
  if (requireEmptyInventory && expected.length > 0) {
    throw new Error(`${displayName} must not record private Engine imports after package isolation`);
  }
  const key = (entry) => `${entry.source}\0${entry.specifier}`;
  const actualKeys = new Set(actual.map(key));
  const expectedKeys = new Set(expected.map(key));
  const added = actual.filter((entry) => !expectedKeys.has(key(entry)));
  const removed = expected.filter((entry) => !actualKeys.has(key(entry)));
  if (added.length === 0 && removed.length === 0) return boundary;
  const detail = [
    ...added.map((entry) => `added ${entry.source}: ${entry.specifier}`),
    ...removed.map((entry) => `removed ${entry.source}: ${entry.specifier}`),
  ].join("\n");
  throw new Error(
    `${displayName} private Engine import inventory is invalid. New imports are forbidden; removals must update engine-boundary.json.\nInventory diff:\n${detail}`,
  );
}
