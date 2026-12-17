// A stand-in for the Engine's api.files (Capability API 1.866) over a real folder, for Slurp's server tests:
// data-folder/package-data/slurp2, paths with "/" that refuse what the Engine refuses, byte ranges and HEAD as `serve`
// answers them, and each adopted folder recorded in .marinara/legacy-folders.json so it is copied once. With
// `failCheck` naming a folder, its copy fails the check: as in the Engine, the copy is removed, the call throws and the
// old folder stays as it was.
import { appendFile, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

type Data = Uint8Array | string;

export const slurpPackageFilesRoot = (dataDir: string) => join(dataDir, "package-data", "slurp2");

/** Every file under `folder`, relative to it with "/", sorted; none when it does not exist. */
export async function listFolderFiles(folder: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await listFolderFiles(join(folder, entry.name), path)));
    else if (entry.isFile()) found.push(path);
  }
  return found.sort();
}

export function slurpPackageFiles(dataDir: string, { failCheck }: { failCheck?: string } = {}) {
  const root = slurpPackageFilesRoot(dataDir);
  const at = (path: string) => {
    const parts = typeof path === "string" && path && !path.startsWith("/") ? path.split("/") : [""];
    if (parts.some((part) => !/^[^\\:\0]+$/u.test(part) || part === "." || part === "..")) {
      throw new Error(`Package file path ${JSON.stringify(path)} is refused`);
    }
    if (parts[0]!.toLowerCase() === ".marinara") throw new Error(`Package file path ${path} names the Engine's folder`);
    return join(root, ...parts);
  };
  const recordsPath = join(root, ".marinara", "legacy-folders.json");
  /** Every adoptLegacyFolder call, in order. */
  const adoptions: Array<{ folder: string; into: string }> = [];
  const info = async (path: string) => {
    const found = await stat(at(path)).catch(() => null);
    if (!found) return null;
    const folder = found.isDirectory();
    return { path, kind: folder ? "folder" : "file", size: folder ? 0 : found.size, lastModified: found.mtimeMs };
  };
  const read = async (path: string) =>
    (await info(path))?.kind === "file" ? new Uint8Array(await readFile(at(path))) : null;
  const write = async (path: string, data: Data) => {
    await mkdir(dirname(at(path)), { recursive: true });
    await writeFile(at(path), data);
  };
  return {
    adoptions,
    read,
    write,
    stat: info,
    async readText(path: string) {
      const bytes = await read(path);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    async append(path: string, data: Data) {
      await mkdir(dirname(at(path)), { recursive: true });
      await appendFile(at(path), data);
    },
    async move(from: string, to: string) {
      if (!(await info(from))) throw new Error(`Package file path ${JSON.stringify(from)} names nothing to move`);
      await mkdir(dirname(at(to)), { recursive: true });
      await rename(at(from), at(to));
    },
    async remove(path: string) {
      const existed = await lstat(at(path)).then(
        () => true,
        () => false,
      );
      await rm(at(path), { recursive: true, force: true });
      return existed;
    },
    async list(prefix = "") {
      const paths = (await listFolderFiles(root)).filter(
        (path) => path.startsWith(prefix) && !path.startsWith(".marinara/"),
      );
      return Promise.all(paths.map(async (path) => (await info(path))!));
    },
    async serve(path: string, request: Request, options: { contentType?: string; cacheControl?: string } = {}) {
      const bytes = await read(path);
      if (!bytes) return new Response(null, { status: 404 });
      const headers = new Headers({
        "Cache-Control": options.cacheControl ?? "private, max-age=0",
        "Content-Type": options.contentType ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Accept-Ranges": "bytes",
      });
      const head = request.method === "HEAD";
      const range = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.get("range") ?? "");
      if (!range) return new Response(head || bytes.length === 0 ? null : bytes, { status: 200, headers });
      const start = Number(range[1]);
      const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
      if (start > end) {
        headers.set("Content-Range", `bytes */${bytes.length}`);
        return new Response(null, { status: 416, headers });
      }
      headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
      return new Response(head ? null : bytes.slice(start, end + 1), { status: 206, headers });
    },
    async adoptLegacyFolder(folder: string, { into = "" }: { into?: string } = {}) {
      adoptions.push({ folder, into });
      const records = JSON.parse(await readFile(recordsPath, "utf8").catch(() => "{}")) as Record<
        string,
        { files: number; bytes: number }
      >;
      const done = records[folder];
      if (done) return { status: "already-done" as const, files: done.files, bytes: done.bytes, skipped: [] };
      const source = join(dataDir, ...folder.split("/"));
      const exists = await stat(source).then(
        (found) => found.isDirectory(),
        () => false,
      );
      const sources = exists ? await listFolderFiles(source) : [];
      const destination = into ? at(into) : root;
      if (exists && (await listFolderFiles(destination)).some((path) => into || !path.startsWith(".marinara/"))) {
        throw new Error(`Package slurp2 already keeps files in ${into || "its folder"}; adopt into an empty folder`);
      }
      let bytes = 0;
      try {
        for (const path of sources) {
          const data = await readFile(join(source, ...path.split("/")));
          await write(into ? `${into}/${path}` : path, data);
          if (failCheck === folder) throw new Error(`The copy of ${folder}/${path} does not match the original`);
          bytes += data.byteLength;
        }
      } catch (error) {
        await rm(destination, { recursive: true, force: true });
        throw error;
      }
      records[folder] = { files: sources.length, bytes };
      await mkdir(dirname(recordsPath), { recursive: true });
      await writeFile(recordsPath, JSON.stringify(records));
      const status = exists ? ("copied" as const) : ("nothing-to-copy" as const);
      return { status, files: sources.length, bytes, skipped: [] };
    },
  };
}
