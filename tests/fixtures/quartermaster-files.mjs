// A stand-in for the Engine's api.files (Capability API 1.866) over a real folder, for Quartermaster's server tests:
// data-folder/package-data/quartermaster, paths with "/" that refuse what the Engine refuses, and each adopted folder
// recorded in .marinara/legacy-folders.json so it is copied once. With `failCheck` a copy fails its check: the Engine
// then removes what it copied and throws, and the old folder stays as it was.
import { lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Every file under `folder`, relative to it with "/", sorted; none when it does not exist. */
export async function listFiles(folder, prefix = "") {
  const found = [];
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await listFiles(join(folder, entry.name), path)));
    else found.push(path);
  }
  return found.sort();
}

export function packageFilesRoot(dataDir) {
  return join(dataDir, "package-data", "quartermaster");
}

export function fakePackageFiles(dataDir, { failCheck = false } = {}) {
  const root = packageFilesRoot(dataDir);
  const at = (path) => {
    const parts = typeof path === "string" && path && !path.startsWith("/") ? path.split("/") : [""];
    if (parts.some((part) => !/^[^\\:\0]+$/u.test(part) || part === "." || part === "..")) {
      throw new Error(`Package file path ${JSON.stringify(path)} is refused`);
    }
    if (parts[0].toLowerCase() === ".marinara") throw new Error(`Package file path ${path} names the Engine's folder`);
    return join(root, ...parts);
  };
  const recordsPath = join(root, ".marinara", "legacy-folders.json");
  async function read(path) {
    try {
      return new Uint8Array(await readFile(at(path)));
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") return null;
      throw error;
    }
  }
  async function write(path, data) {
    const target = at(path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
  }
  async function writeRecords(records) {
    await mkdir(dirname(recordsPath), { recursive: true });
    await writeFile(recordsPath, JSON.stringify(records));
  }
  return {
    read,
    write,
    async remove(path) {
      const target = at(path);
      const existed = await lstat(target).then(
        () => true,
        () => false,
      );
      await rm(target, { recursive: true, force: true });
      return existed;
    },
    async list(prefix = "") {
      return (await listFiles(root))
        .filter((path) => path.startsWith(prefix) && !path.startsWith(".marinara/"))
        .map((path) => ({ path, kind: "file", size: 0, lastModified: 0 }));
    },
    async stat(path) {
      return (await read(path)) ? { path, kind: "file", size: 0, lastModified: 0 } : null;
    },
    async serve(path, _request, { contentType, cacheControl }) {
      const bytes = await read(path);
      if (!bytes) return new Response(null, { status: 404 });
      return new Response(bytes, { headers: { "Content-Type": contentType, "Cache-Control": cacheControl } });
    },
    async adoptLegacyFolder(folder) {
      const records = JSON.parse(await readFile(recordsPath, "utf8").catch(() => "{}"));
      if (records[folder]) return { status: "already-done", files: records[folder].files, bytes: 0, skipped: [] };
      const sources = await listFiles(join(dataDir, ...folder.split("/")));
      if (failCheck) throw new Error(`The copy of ${folder}/${sources[0]} does not match the original`);
      for (const path of sources) await write(path, await readFile(join(dataDir, ...folder.split("/"), path)));
      await writeRecords({ ...records, [folder]: { files: sources.length } });
      return { status: sources.length ? "copied" : "nothing-to-copy", files: sources.length, bytes: 0, skipped: [] };
    },
  };
}
