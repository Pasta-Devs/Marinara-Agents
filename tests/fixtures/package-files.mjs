// Stand-ins for the Engine's api.files and api.registerRoutes (Capability API 1.866) in package server tests.
//
// createPackageFiles keeps a package's files in a real folder, data-folder/package-data/<package id>, and follows the
// Engine's contract (packages/server/src/platform/package-file-store.ts): paths use "/" and refuse what the Engine
// refuses (absolute, empty, ".", "..", "\", ":", a top ".marinara" folder) and any link from package-data down; write
// replaces a file in one step; list skips links. adoptLegacyFolder copies a folder once and records it in
// .marinara/legacy-folders.json, never touching the old folder; with `failCheck` the copy fails its check, so it
// removes what it copied and throws. serve sends the whole file with the given headers: byte ranges and 304 answers
// are the Engine's, tested there. collectWebRoutes keeps what api.registerRoutes gets and calls a route the way the
// Engine does since Capability API 1.868: a Request, with the parsed body and query beside the path's parameters.
import { appendFile, lstat, mkdir, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const ENGINE_FOLDER = ".marinara";

export function packageFilesRoot(dataDir, packageId = "gacha-forge") {
  return join(dataDir, "package-data", packageId);
}

/** Every file under `folder` with its stats and its path relative to it; links go to `skipped`. */
async function walk(folder, prefix = "", skipped = [], skipTop = undefined) {
  const found = [];
  const entries = await readdir(folder, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  });
  for (const entry of entries) {
    if (entry.name === skipTop) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(absolute, path, skipped)));
    else if (entry.isFile()) found.push({ path, absolute, stats: await lstat(absolute) });
    else skipped.push(path);
  }
  return found;
}

export function createPackageFiles(dataDir, { packageId = "gacha-forge", failCheck = false } = {}) {
  const rootSegments = ["package-data", packageId];
  const root = join(dataDir, ...rootSegments);
  const records = join(root, ENGINE_FOLDER, "legacy-folders.json");
  const refuse = (path, reason) => new Error(`Package file path ${JSON.stringify(path)} ${reason}`);
  const segmentsOf = (path) => {
    const parts = typeof path === "string" && path && !path.startsWith("/") ? path.split("/") : [""];
    if (parts.some((part) => !/^[^\\:\0]+$/u.test(part) || part === "." || part === ".."))
      throw refuse(path, 'must use "/" between names and contain no empty, ".", "..", "\\" or ":" parts');
    if (parts[0].toLowerCase() === ENGINE_FOLDER) throw refuse(path, "names the Engine's own folder");
    return parts;
  };
  const statsOf = (path) =>
    lstat(path).catch((error) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw error;
    });
  /** The absolute path and the stats of what is there, after refusing a link on the way. */
  const locate = async (path) => {
    const segments = segmentsOf(path);
    let current = dataDir;
    let stats = null;
    for (const segment of [...rootSegments, ...segments]) {
      current = join(current, segment);
      stats = await statsOf(current);
      if (!stats) break;
      if (stats.isSymbolicLink()) throw refuse(path, "passes through a link, which the Engine does not follow");
    }
    return { absolute: join(root, ...segments), stats };
  };
  const info = (path, stats) => ({
    path,
    kind: stats.isDirectory() ? "folder" : "file",
    size: stats.isDirectory() ? 0 : stats.size,
    lastModified: Math.trunc(stats.mtimeMs),
  });
  const read = async (path) => {
    const { absolute, stats } = await locate(path);
    return stats?.isFile() ? new Uint8Array(await readFile(absolute)) : null;
  };
  const clear = async (destination) => {
    for (const name of await readdir(destination).catch(() => [])) {
      if (destination !== root || name !== ENGINE_FOLDER)
        await rm(join(destination, name), { recursive: true, force: true });
    }
  };
  return {
    read,
    async readText(path) {
      const bytes = await read(path);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    async write(path, data) {
      const { absolute } = await locate(path);
      await mkdir(dirname(absolute), { recursive: true });
      const temporary = `${absolute}.${globalThis.crypto.randomUUID()}.tmp`;
      try {
        await writeFile(temporary, data, { flag: "wx" });
        await rename(temporary, absolute);
      } finally {
        await rm(temporary, { force: true });
      }
    },
    async append(path, data) {
      const { absolute } = await locate(path);
      await mkdir(dirname(absolute), { recursive: true });
      await appendFile(absolute, data);
    },
    async move(from, to) {
      const source = await locate(from);
      const target = await locate(to);
      if (!source.stats) throw refuse(from, "names nothing to move");
      await mkdir(dirname(target.absolute), { recursive: true });
      await rename(source.absolute, target.absolute);
    },
    async remove(path) {
      const { absolute, stats } = await locate(path);
      if (!stats) return false;
      await rm(absolute, { recursive: true, force: true });
      return true;
    },
    async list(prefix = "") {
      const folder = prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "";
      const start = folder ? await locate(folder) : { absolute: root, stats: await statsOf(root) };
      if (!start.stats?.isDirectory()) return [];
      return (await walk(start.absolute, folder, [], folder ? undefined : ENGINE_FOLDER))
        .filter((file) => file.path.startsWith(prefix))
        .map((file) => info(file.path, file.stats))
        .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
    },
    async stat(path) {
      const { stats } = await locate(path);
      return stats ? info(path, stats) : null;
    },
    async serve(path, request, { contentType = "application/octet-stream", cacheControl = "private, max-age=0" } = {}) {
      const bytes = await read(path);
      if (!bytes) return new Response(null, { status: 404 });
      const headers = {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
      };
      return new Response(request.method === "HEAD" ? null : bytes, { headers });
    },
    async adoptLegacyFolder(folder, { into = "" } = {}) {
      const done = JSON.parse(await readFile(records, "utf8").catch(() => "{}"));
      if (done[folder])
        return { status: "already-done", files: done[folder].files, bytes: done[folder].bytes, skipped: [] };
      const destination = into ? (await locate(into)).absolute : root;
      const finish = async (files, bytes) => {
        await mkdir(dirname(records), { recursive: true });
        await writeFile(records, JSON.stringify({ ...done, [folder]: { into, files, bytes } }));
      };
      const source = join(dataDir, ...folder.split("/"));
      if (!(await statsOf(source))) {
        await finish(0, 0);
        return { status: "nothing-to-copy", files: 0, bytes: 0, skipped: [] };
      }
      if ((await readdir(destination).catch(() => [])).some((name) => destination !== root || name !== ENGINE_FOLDER))
        throw new Error(
          `Package ${packageId} already keeps files in ${into || "its folder"}; adopt into an empty folder`,
        );
      const skipped = [];
      const sources = await walk(source, "", skipped);
      try {
        let bytes = 0;
        for (const file of sources) {
          const data = await readFile(file.absolute);
          const target = join(destination, ...file.path.split("/"));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, data, { flag: "wx" });
          await utimes(target, file.stats.atime, file.stats.mtime);
          bytes += data.byteLength;
        }
        if (failCheck) throw new Error(`The copy of ${folder}/${sources.at(-1)?.path} does not match the original`);
        await finish(sources.length, bytes);
        return { status: "copied", files: sources.length, bytes, skipped };
      } catch (error) {
        await clear(destination);
        throw error;
      }
    },
  };
}

/** api.files and api.registerRoutes for a test that keeps no package files: an empty folder that takes no writes. */
export const emptyPackageFileApi = Object.freeze({
  files: Object.freeze({
    read: async () => null,
    readText: async () => null,
    write: async (path) => {
      throw new Error(`This test keeps no package files, so ${path} cannot be written`);
    },
    append: async (path) => {
      throw new Error(`This test keeps no package files, so ${path} cannot be written`);
    },
    move: async (from) => {
      throw new Error(`This test keeps no package files, so ${from} cannot be moved`);
    },
    remove: async () => false,
    list: async () => [],
    stat: async () => null,
    serve: async () => new Response(null, { status: 404 }),
    adoptLegacyFolder: async () => ({ status: "nothing-to-copy", files: 0, bytes: 0, skipped: [] }),
  }),
  registerRoutes: async () => () => {},
});

/**
 * api.registerRoutes that keeps each route in `routes` under "METHOD /path" (or "/path" with `byPath`), as a call the
 * tests make like a Fastify route's: `call({ body, query, params })` runs the handler with a Request carrying that body
 * as JSON and the parsed context beside it, and returns its answer.
 */
export function collectWebRoutes(routes, { byPath = false } = {}) {
  return async (list) => {
    for (const route of list) {
      const call = ({ body, query = {}, params = {} } = {}) => {
        const url = new URL(`http://127.0.0.1${route.path}`);
        for (const [name, value] of Object.entries(query)) url.searchParams.append(name, value);
        const request = new Request(url, {
          method: route.method,
          ...(route.method === "GET" || body === undefined
            ? {}
            : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        });
        return route.handler(request, { params, query, body });
      };
      routes.set(byPath ? route.path : `${route.method} ${route.path}`, call);
    }
    return () => {};
  };
}
