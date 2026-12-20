// A stand-in for the Engine's api.files (Capability API 1.866) for the Long-Term Memory regressions, over real folders.
//
// It follows the Engine's store (packages/server/src/platform/package-file-store.ts): a path relative to the package's
// folder, data-folder/package-data/long-term-memory, uses "/" and is refused when it is empty or has an empty, ".",
// "..", "\" or ":" part, or starts with the Engine's ".marinara" folder; write replaces a file in one step; list returns
// the files below a prefix, sorted. adoptLegacyFolder copies a data-folder folder into the store once, records it in
// .marinara/legacy-folders.json and leaves the old folder as it was; with `failCheck` a copy fails its check, so it
// removes what it copied and throws, as the Engine does.
//
// A regression that calls the package with a folder of its own (an absolute path) gets that path on disk as it is, so
// the many suites that keep a memory root in a temporary folder need not know where the store is.
import { appendFile, lstat, mkdir, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";

type FileInfo = { path: string; kind: "file" | "folder"; size: number; lastModified: number };

const ENGINE_FOLDER = ".marinara";
const missing = (error: unknown) => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException)?.code ?? "");

export function ltmStoreRoot(dataDir: string) {
  return join(dataDir, "package-data", "long-term-memory");
}

async function walk(folder: string, prefix: string, skipTop?: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
    if (missing(error)) return [];
    throw error;
  });
  const found: string[] = [];
  for (const entry of entries) {
    if (entry.name === skipTop) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await walk(join(folder, entry.name), path)));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

/** api.files over `storeRoot` for relative paths, and over the disk for absolute ones. */
export function ltmPackageFiles(dataDir: string, { failCheck = false }: { failCheck?: boolean } = {}) {
  const storeRoot = ltmStoreRoot(dataDir);
  const at = (path: string) => {
    if (isAbsolute(path)) return path;
    const parts = typeof path === "string" && path ? path.split("/") : [""];
    if (parts.some((part) => !/^[^\\:\0]+$/u.test(part) || part === "." || part === ".."))
      throw new Error(
        `Package file path ${JSON.stringify(path)} must use "/" and no empty, ".", "..", "\\" or ":" part`,
      );
    if (parts[0]!.toLowerCase() === ENGINE_FOLDER)
      throw new Error(`Package file path ${path} names the Engine's folder`);
    return join(storeRoot, ...parts);
  };
  const statOf = (path: string) =>
    lstat(at(path)).catch((error: unknown) => {
      if (missing(error)) return null;
      throw error;
    });
  const info = async (path: string): Promise<FileInfo | null> => {
    const stats = await statOf(path);
    if (!stats) return null;
    const folder = stats.isDirectory();
    return {
      path,
      kind: folder ? "folder" : "file",
      size: folder ? 0 : stats.size,
      lastModified: Math.trunc(stats.mtimeMs),
    };
  };
  const read = async (path: string) =>
    (await statOf(path))?.isFile() ? new Uint8Array(await readFile(at(path))) : null;
  const write = async (path: string, data: Uint8Array | string) => {
    const target = at(path);
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${globalThis.crypto.randomUUID()}.tmp`;
    try {
      await writeFile(temporary, data, { flag: "wx" });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  };
  const clear = async (folder: string, keep?: string) => {
    for (const name of await readdir(folder).catch(() => [] as string[]))
      if (name !== keep) await rm(join(folder, name), { recursive: true, force: true });
  };
  return {
    read,
    async readText(path: string) {
      const bytes = await read(path);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    write,
    async append(path: string, data: Uint8Array | string) {
      const target = at(path);
      await mkdir(dirname(target), { recursive: true });
      await appendFile(target, data);
    },
    async move(from: string, to: string) {
      if (!(await statOf(from))) throw new Error(`Package file path ${JSON.stringify(from)} names nothing to move`);
      await mkdir(dirname(at(to)), { recursive: true });
      await rename(at(from), at(to));
    },
    async remove(path: string) {
      if (!(await statOf(path))) return false;
      await rm(at(path), { recursive: true, force: true });
      return true;
    },
    async list(prefix = "") {
      const folder = prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "";
      const paths = folder
        ? (await walk(at(folder), "")).map((path) => `${folder}/${path}`)
        : await walk(storeRoot, "", ENGINE_FOLDER);
      const found = await Promise.all(
        paths
          .filter((path) => path.startsWith(prefix))
          .sort()
          .map(info),
      );
      return found.filter((entry): entry is FileInfo => entry !== null);
    },
    stat: info,
    async adoptLegacyFolder(folder: string, { into = "" }: { into?: string } = {}) {
      const recordsPath = join(storeRoot, ENGINE_FOLDER, "legacy-folders.json");
      const records = JSON.parse(await readFile(recordsPath, "utf8").catch(() => "{}"));
      const done = records[folder];
      if (done) return { status: "already-done" as const, files: done.files, bytes: done.bytes, skipped: [] };
      const finish = async (files: number, bytes: number) => {
        await mkdir(dirname(recordsPath), { recursive: true });
        await writeFile(recordsPath, JSON.stringify({ ...records, [folder]: { state: "done", into, files, bytes } }));
      };
      const source = join(dataDir, ...folder.split("/"));
      if (!(await lstat(source).catch(() => null))) {
        await finish(0, 0);
        return { status: "nothing-to-copy" as const, files: 0, bytes: 0, skipped: [] };
      }
      const destination = into ? at(into) : storeRoot;
      if ((await readdir(destination).catch(() => [] as string[])).some((name) => name !== ENGINE_FOLDER))
        throw new Error(
          `Package long-term-memory already keeps files in ${into || "its folder"}; adopt into an empty folder`,
        );
      const sources = await walk(source, "");
      try {
        let bytes = 0;
        for (const path of sources) {
          const data = await readFile(join(source, ...path.split("/")));
          const target = join(destination, ...path.split("/"));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, data, { flag: "wx" });
          const stats = await lstat(join(source, ...path.split("/")));
          await utimes(target, stats.atime, stats.mtime);
          bytes += data.byteLength;
        }
        if (failCheck) throw new Error(`The copy of ${folder}/${sources.at(-1)} does not match the original`);
        await finish(sources.length, bytes);
        return { status: "copied" as const, files: sources.length, bytes, skipped: [] };
      } catch (error) {
        await clear(destination, ENGINE_FOLDER);
        throw error;
      }
    },
  };
}

/** The `root` and `files` a Long-Term Memory regression configures the package runtime with: a vault in `dataDir`. */
export function ltmTestRuntime(dataDir: string) {
  return { root: join(dataDir, "long-term-memory"), files: ltmPackageFiles(dataDir) };
}
